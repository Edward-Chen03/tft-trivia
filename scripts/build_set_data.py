"""Build per-set TFT data (champions, traits, items, augments) plus icons.

Sources
  * CommunityDragon (raw.communitydragon.org): for each set, the tft/en_us.json and
    icons from that set's own final patch, so text and art match what was live then.
  * Riot Data Dragon: the newest set, until CommunityDragon has it (names and art only).

Output (served by Vite from client/public):
  client/public/data/sets/index.json     list of sets for the set picker
  client/public/data/highroll.json       cross-set index for the Highroll game
  client/public/data/sets/<id>.json      one file per set
  client/public/data/icons/<id>/...      icons used during that set

Usage:  python scripts/build_set_data.py [--only 4.5 10 ...] [--no-icons]
Only the standard library is used. Downloads are cached in scripts/.cache.
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from set_meta import LEGACY, SETS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / 'scripts' / '.cache'
OUT = ROOT / 'client' / 'public' / 'data'
CDRAGON = 'https://raw.communitydragon.org'
DDRAGON = 'https://ddragon.leagueoflegends.com/cdn'
USER_AGENT = 'tft-rolldown-data-builder/1.0'

# Patch whose json carries per-set item/augment lists for Sets 6-8.5
# (setData item lists only start existing in 13.11).
ITEM_LIST_PATCH = '13.11'

COMPONENTS = {
    'TFT_Item_BFSword', 'TFT_Item_RecurveBow', 'TFT_Item_NeedlesslyLargeRod',
    'TFT_Item_TearOfTheGoddess', 'TFT_Item_ChainVest', 'TFT_Item_NegatronCloak',
    'TFT_Item_GiantsBelt', 'TFT_Item_Spatula', 'TFT_Item_SparringGloves',
    'TFT_Item_FryingPan',
}


# --------------------------------------------------------------------------- download

def _open(url: str, timeout: int = 60):
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    return urllib.request.urlopen(req, timeout=timeout)


def fetch_bytes(url: str, retries: int = 3) -> bytes | None:
    """Returns None on 404/403; retries transient errors."""
    for attempt in range(retries):
        try:
            with _open(url) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
            err = e
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            err = e
        time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f'failed to fetch {url}: {err}')


def cached_json(url: str, name: str):
    path = CACHE / name
    if not path.exists():
        print(f'  downloading {url}')
        data = fetch_bytes(url)
        if data is None:
            raise RuntimeError(f'not found: {url}')
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return json.loads(path.read_text(encoding='utf-8'))


def cdragon_json(patch: str):
    return cached_json(f'{CDRAGON}/{patch}/cdragon/tft/en_us.json', f'cdragon-{patch}.json')


def cdragon_asset_url(patch: str, asset_path: str | None) -> str | None:
    """'ASSETS/UX/Foo.TFT_Set4.dds' -> https://raw.communitydragon.org/<patch>/game/assets/ux/foo.tft_set4.png"""
    if not asset_path:
        return None
    p = asset_path.strip().lower()
    p = re.sub(r'\.(dds|tex)$', '.png', p)
    return f'{CDRAGON}/{patch}/game/{p}'


# --------------------------------------------------------------------------- text

def fnv1a(name: str) -> str:
    """Riot's bin files store some field names as FNV-1a hashes of the lowercased name."""
    h = 0x811C9DC5
    for b in name.lower().encode():
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return '{%08x}' % h


def fmt_num(v) -> str:
    if isinstance(v, (int, float)):
        r = round(float(v), 2)
        return str(int(r)) if r == int(r) else f'{r:g}'
    return str(v)


class Vars:
    """Case-insensitive variable lookup that also understands hashed names."""

    def __init__(self, *dicts):
        self.map: dict[str, object] = {}
        for d in dicts:
            for k, v in (d or {}).items():
                if v is not None:
                    self.map[k.lower()] = v

    def get(self, name: str):
        key = name.lower()
        for candidate in (key, fnv1a(name)):
            if candidate in self.map:
                return self.map[candidate]
        if key.startswith('modified'):
            return self.get(name[len('modified'):])
        return None


PLACEHOLDER = re.compile(r'@([A-Za-z0-9_.:{}]+?)(?:\*([0-9.]+)%?)?@')


def resolve(text: str, vars: Vars, star_values: bool = False) -> str:
    def sub(m):
        v = vars.get(m.group(1))
        if v is None:
            return '?'
        mult = float(m.group(2)) if m.group(2) else 1.0
        if isinstance(v, list):
            # Champion ability values are indexed by star level; 1-3 are the real ones.
            vals = v[1:4] if star_values and len(v) >= 4 else v
            vals = [fmt_num(x * mult) if isinstance(x, (int, float)) else str(x) for x in vals]
            return vals[0] if len(set(vals)) == 1 else '/'.join(vals)
        if isinstance(v, (int, float)):
            return fmt_num(v * mult)
        return str(v)

    return PLACEHOLDER.sub(sub, text)


# What the little pictures in tooltips stand for.
STAT_ICONS = {
    'scaleAP': 'Ability Power', 'scaleAD': 'Attack Damage', 'scaleHealth': 'Health', 'scaleArmor': 'Armor',
    'scaleMR': 'Magic Resist', 'scaleMana': 'Mana', 'scaleAS': 'Attack Speed', 'scaleRange': 'Range',
    'scaleCrit': 'Crit Chance', 'scaleCritMult': 'Crit Damage', 'scaleDA': 'Damage Amp', 'scaleSV': 'Omnivamp',
    'scaleDR': 'Durability', 'scaleHPRegen': 'Health Regen', 'TFTManaRegen': 'Mana Regen', 'goldCoins': 'gold',
    'scaleSouls': 'Souls', 'scaleSerpents': 'Silver Serpents',
}


def name_icons(m) -> str:
    """"gain 20% <icon>." has only the picture to say what is gained; "<icon> Attack Damage" says it anyway."""
    before, after = m.string[:m.start()].rstrip(), m.string[m.end():]
    lone = re.search(r'[\d%]$', before) and re.match(r'[.,;:)\n]|$|(?:and|per|for|until|while|when|if)\b', after)
    names = [STAT_ICONS[i] for i in re.findall(r'%i:(\w+)%', m.group()) if i in STAT_ICONS]
    return f" {' & '.join(names)} " if lone else ' '


def clean(text: str, icon_names: bool = True) -> str:
    """Turn Riot's tooltip markup into plain text. In champion abilities an icon only says which
    stat a number grows with, so those pass `icon_names=False`."""
    t = text or ''
    t = re.sub(r'<br\s*/?>', '\n', t, flags=re.I)
    if icon_names:
        t = re.sub(r'(?:%i:\w+%[ \t]*)+', name_icons, re.sub(r'<[^>]+>', '', t.replace('&nbsp;', ' ')))
    t = re.sub(r'%i:[A-Za-z0-9_]+%', '', t)
    t = re.sub(r'\{\{[^}]*\}\}', '', t)
    t = re.sub(r'<[^>]+>', '', t)
    t = t.replace('&nbsp;', ' ').replace('&amp;', '&')
    t = re.sub(r'\(\s*\)', '', t)
    t = re.sub(r'[ \t]+', ' ', t)
    t = re.sub(r' +([.,;:])(?=\s|$)', r'\1', t)
    t = re.sub(r' *\n *', '\n', t)
    t = re.sub(r'\n{3,}', '\n\n', t)
    t = t.strip()
    return '' if re.fullmatch(r'\w+_\w+', t) else t  # a text that was never written shows as its key


def trait_desc(trait: dict) -> str:
    effects = trait.get('effects') or []
    raw = trait.get('desc') or ''

    def effect_vars(e):
        extra = {'MinUnits': e.get('minUnits'), 'MaxUnits': e.get('maxUnits')}
        return Vars(e.get('variables'), extra)

    base_vars = effect_vars(effects[0]) if effects else Vars()

    def expand(m):
        tpl = m.group(1)
        return '\n'.join(resolve(tpl, effect_vars(e)) for e in effects)

    if '<expandRow>' in raw:
        raw = re.sub(r'<expandRow>(.*?)</expandRow>', expand, raw, flags=re.S)
    else:
        rows = re.findall(r'<row>(.*?)</row>', raw, flags=re.S)
        if rows and len(rows) == len(effects):
            it = iter(effects)
            raw = re.sub(r'<row>(.*?)</row>', lambda m: resolve(m.group(1), effect_vars(next(it))), raw, flags=re.S)
    return clean(resolve(raw, base_vars))


# --------------------------------------------------------------------------- helpers

def slug(s: str) -> str:
    return re.sub(r'[^a-z0-9]+', '_', s.lower()).strip('_') or 'x'


def good_name(name: str | None) -> bool:
    if not name or not name.strip():
        return False
    n = name.strip()
    # Text that was never written shows as its key: "TFT6_Augment_Overclock_Name".
    return not re.match(r'(tft\d*|game)_|@', n, re.I) and not n.endswith(':')


def tidy_name(name: str) -> str:
    name = re.sub(r'(<br>)+$', '', name.strip())  # "Slayer Emblem<br>"
    return name.replace('B. F. Sword', 'B.F. Sword')  # the spelling up to Set 4


# From Set 13 on, augments carry their tier as a hashed tag: Silver, Gold, Prismatic.
TIER_TAGS = {'{d11fd6d5}': 1, '{ce1fd21c}': 2, '{cf1fd3af}': 3}
ROMAN = {'I': 1, 'II': 2, 'III': 3}


def augment_tier(entry: dict) -> int | None:
    tagged = {TIER_TAGS[t] for t in entry.get('tags') or [] if t in TIER_TAGS}
    if len(tagged) == 1:
        return tagged.pop()
    # Otherwise it's in the icon's file name, written in one of several ways.
    icon = (entry.get('icon') or '').split('/')[-1].split('.')[0]
    hay = f"{entry.get('icon') or ''} {entry.get('apiName') or ''}"
    if m := re.search(r'[-_](III|II|I)(?=[._\s]|$)', hay, flags=re.I):
        return ROMAN[m.group(1).upper()]
    if m := re.search(r'[-_]?T([123])(?=[._\s]|$)', hay) or re.search(r'(?<!\d)([123])$', icon):  # PortableForge2
        return int(m.group(1))
    if m := re.search(r'-(III|II|I)-[A-Z]$', icon) or re.search(r'[a-z](III|II)$', icon):  # Meditation-II-A, TitanIII
        return ROMAN[m.group(1)]
    return None


def is_component(api: str, all_components: set[str]) -> bool:
    return api in all_components or api.startswith('DA_Component_')


def item_category(api: str, name: str, comp: list[str], all_components: set[str], icon: str = '') -> str:
    # Older patches have no apiName, so the icon file name carries the hints too.
    a = f"{api} {icon.split('/')[-1]}".lower()
    if is_component(api, all_components):
        return 'component'
    if '/zaps/' in icon.lower() or '_zap_' in a or 'xerathzap' in a:
        # Set-mechanic pickups: Charms in Set 12, Wisps in Set 18.
        return 'mechanic'
    if 'consumable' in a:
        return 'consumable'
    if 'radiant' in a:
        return 'radiant'
    if 'tft5_' in a and 'shadow' in a or re.search(r'(^|/)s_[a-z_]+\.dds', icon.lower()):
        return 'shadow'
    if 'artifact' in a or 'ornn' in a:
        return 'artifact'
    if 'support' in a:
        return 'support'
    if 'shimmerscale' in a:
        return 'shimmerscale'
    # Set 6's mercenary loot ("JACKPOT") and two grab bags have "Spatula" or "Emblem" in their ids too.
    # Set 4.5's Spirit of the Dragon isn't named an emblem, so like the other trait items of its time it's a combined one.
    if ('spatula' in a or 'emblem' in a or name.endswith('Emblem')) and not re.search('merc|tomeoftraits|sentinelswarm|dragonsoul', a):
        return 'emblem'
    if len(comp) == 2 and all(is_component(c, all_components) for c in comp):
        return 'combined'
    return 'other'


# Reward/loot plumbing and leftovers that show up in set item lists but aren't items a
# player would recognise.
JUNK_ITEM = re.compile(
    r'(^TFT_Assist_|MarketOffering|_Gold_\d|Anvil|Debug|CypherArmoryItem|^TFT_Random_|Doodad|'
    r'Scoreboard|Tutorial|Deprecated|Placeholder|_\dStar$)', re.I)


def tidy_items(items: list[dict]) -> list[dict]:
    """Drop junk and collapse variants (_Upgrade, _Prismatic, old/new engine copies) by name."""
    keep = []
    for i in items:
        if JUNK_ITEM.search(i['apiName']):
            continue
        # Generic items with no recipe in the 'other' bucket are retired leftovers.
        if i['category'] == 'other' and i['apiName'].startswith('TFT_Item_') and not i['composition']:
            continue
        keep.append(i)
    best: dict[tuple[str, str], dict] = {}
    for i in keep:
        key = (re.sub(r"['.]", '', i['name'].lower()), i['category'])  # "Tacticians Crown" too
        cur = best.get(key)
        # Prefer the copy with a description, then one with a recipe, then the shortest id.
        rank = (not i['desc'], not i['composition'], len(i['apiName']))
        if cur is None or rank < (not cur['desc'], not cur['composition'], len(cur['apiName'])):
            best[key] = i
    return list(best.values())


# --------------------------------------------------------------------------- builders

def build_champions(raw_champs: list[dict], patch: str) -> list[dict]:
    out, seen = [], set()
    for c in raw_champs:
        traits = [t.strip() for t in (c.get('traits') or []) if t]  # Set 6 has 'Academy '
        if not traits or not good_name(c.get('name')):
            continue
        api = c.get('apiName') or f"Legacy_{slug(c['name'])}"
        if api in seen:
            continue
        seen.add(api)
        ab = c.get('ability') or {}
        ab_vars = Vars({v['name']: v.get('value') for v in (ab.get('variables') or []) if v.get('name')})
        stats = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in (c.get('stats') or {}).items() if v is not None}
        icon_path = c.get('tileIcon') or c.get('icon')
        out.append({
            'apiName': api,
            'name': c['name'].strip(),
            'cost': c.get('cost'),
            'traits': traits,
            'role': c.get('role'),
            'stats': stats,
            'ability': {
                'name': (ab.get('name') or '').strip(),
                'desc': clean(resolve(ab.get('desc') or '', ab_vars, star_values=True), icon_names=False),
                'iconSource': cdragon_asset_url(patch, ab.get('icon')),
            },
            'iconSource': cdragon_asset_url(patch, icon_path),
            'splashSource': cdragon_asset_url(patch, c.get('icon')),
        })
    return sorted(out, key=lambda c: (c['cost'] or 0, c['name']))


def build_traits(raw_traits: list[dict], champions: list[dict], patch: str, extra: list[str]) -> list[dict]:
    """Traits with no champions are leftovers or other mechanics, except the ones named in `extra`."""
    by_trait: dict[str, list[str]] = {name: [] for name in extra}
    for c in champions:
        for t in c['traits']:
            by_trait.setdefault(t, []).append(c['name'])
    out, seen = [], set()
    for t in raw_traits:
        name = (t.get('name') or '').strip()
        if name not in by_trait or name in seen:
            continue
        seen.add(name)
        out.append({
            'apiName': t.get('apiName') or f'Legacy_{slug(name)}',
            'name': name,
            'desc': trait_desc(t),
            'breakpoints': [
                {'minUnits': e.get('minUnits'), 'maxUnits': e.get('maxUnits') if (e.get('maxUnits') or 0) < 25000 else None, 'style': e.get('style')}
                for e in (t.get('effects') or [])
            ],
            'champions': sorted(set(by_trait[name])),
            'iconSource': cdragon_asset_url(patch, t.get('icon')),
        })
    return sorted(out, key=lambda t: t['name'])


def item_entry(i: dict, patch: str, id_to_api: dict, components: set[str], names: dict[str, str]) -> dict:
    """`composition` holds component *names* (apiNames differ between engine versions)."""
    api = i.get('apiName') or f"Legacy_{slug(i['name'])}_{i.get('id')}"
    comp = i.get('composition') or [id_to_api.get(x) for x in (i.get('from') or [])]
    comp = [c for c in comp if c]
    name = tidy_name(i['name'])
    return {
        'apiName': api,
        'name': name,
        'desc': clean(resolve(i.get('desc') or '', Vars(i.get('effects')))),
        'category': item_category(api, name, comp, components, i.get('icon') or ''),
        'composition': [names.get(c, c) for c in comp],
        'unique': bool(i.get('unique')),
        'iconSource': cdragon_asset_url(patch, i.get('icon')),
    }


def legacy_items(data: dict, patch: str, set_num: int, trait_names: list[str], drop_shadow: bool) -> list[dict]:
    """Sets 1-5.5: the json has one item pool for every set ever, with no per-set list.

    Keep the standard items, drop retired ones (negative ids), modes/placeholders
    (ids >= 10000, 999, 100), and keep set-specific items only for this set. Trait items
    (Spatula combinations) are kept only if they mention one of this set's traits.
    """
    trait_re = re.compile(r'\b(' + '|'.join(re.escape(t) for t in sorted(trait_names, key=len, reverse=True)) + r')\b', re.I) if trait_names else None

    def set_tag(i) -> int | None:
        api = i.get('apiName') or ''
        icon = (i.get('icon') or '').split('/')[-1]
        m = re.match(r'TFT(\d+)_', api) or re.match(r'TFT(\d+)_', icon) or re.search(r'Set(\d+)', icon)
        return int(m.group(1)) if m else None

    pool = []
    for i in data['items']:
        iid = i.get('id')
        api = i.get('apiName') or ''
        if iid is None or iid <= 0 or iid >= 10000 or iid in (100, 149, 529, 541, 999):
            continue
        if 'Tutorial' in api or not good_name(i.get('name')):
            continue
        if drop_shadow and 'Shadow' in api:
            continue
        frm = i.get('from') or []
        # Spatula + component = an item that grants a trait (Force of Nature is Spatula + Spatula).
        is_trait_item = 'SpatulaItem' in api or i['name'].endswith('Emblem') or (8 in frm and frm != [8, 8])
        # Shroud of Stillness kept its Set 3 picture: two normal components always make a normal item.
        is_standard = len(frm) == 2 and all(1 <= c <= 9 and c != 8 for c in frm)
        tag = set_tag(i)
        if tag is not None and tag != set_num and not is_trait_item and not is_standard:
            continue  # another set's special item (Ornn artifacts, Kayn's forms, ...)
        if is_trait_item:
            if not (trait_re and trait_re.search(f"{i['name']} {i.get('desc', '')}")):
                continue
        pool.append(i)

    # Several sets reuse a recipe for their trait items; keep this set's version.
    by_recipe: dict[tuple, list[dict]] = {}
    for i in pool:
        frm = i.get('from') or []
        if 8 in frm and frm != [8, 8]:
            by_recipe.setdefault(tuple(sorted(frm)), []).append(i)
    drop = set()
    for group in by_recipe.values():
        if len(group) > 1:
            best = min(group, key=lambda i: 0 if set_tag(i) == set_num else 1 if set_tag(i) is None else 2)
            drop |= {id(i) for i in group if i is not best}
    pool = [i for i in pool if id(i) not in drop]

    id_to_api = {}
    for i in pool:
        if i['id'] < 10:
            id_to_api.setdefault(i['id'], i.get('apiName') or f"Legacy_{slug(i['name'])}_{i['id']}")
    components = set(id_to_api.values()) | COMPONENTS
    names = {(i.get('apiName') or f"Legacy_{slug(i['name'])}_{i['id']}"): tidy_name(i['name']) for i in pool}
    out, seen = [], set()
    for i in pool:
        e = item_entry(i, patch, id_to_api, components, names)
        key = (e['name'], tuple(e['composition']))
        if key in seen:
            continue
        seen.add(key)
        out.append(e)
    return out


def listed_items(api_names: list[str], sources: list[tuple[str, dict]]) -> tuple[list[dict], list[dict]]:
    """Look up item/augment apiNames in each source json in order (own patch first)."""
    lookup: dict[str, tuple[str, dict]] = {}
    for patch, data in reversed(sources):
        for i in data['items']:
            if i.get('apiName'):
                lookup[i['apiName']] = (patch, i)
    names = {k: tidy_name(v[1]['name']) for k, v in lookup.items() if v[1].get('name')}
    # Patches before 12.22 write recipes as component ids ('from': [1, 9]).
    id_to_api = {v[1]['id']: k for k, v in lookup.items() if k in COMPONENTS and v[1].get('id')}
    items, augments, seen = [], [], set()
    for api in api_names:
        if api in seen or api not in lookup:
            continue
        seen.add(api)
        patch, i = lookup[api]
        if not good_name(i.get('name')) or re.search(r'(Tutorial|Debug|Deprecated|Placeholder|_\dStar$)', api):
            continue
        if i.get('isAugment') or '_Augment_' in api or '/augments/' in (i.get('icon') or '').lower():
            augments.append({
                'apiName': api,
                'name': i['name'].strip(),
                'desc': clean(resolve(i.get('desc') or '', Vars(i.get('effects')))),
                'tier': augment_tier(i),
                'iconSource': cdragon_asset_url(patch, i.get('icon')),
            })
        else:
            items.append(item_entry(i, patch, id_to_api, COMPONENTS, names))
    return items, augments


def prefix_augments(data: dict, patch: str, set_num: int) -> list[dict]:
    """Set 6/6.5 have no augment lists anywhere; take this set's augments by apiName prefix."""
    out = []
    for i in data['items']:
        api = i.get('apiName') or ''
        if api.startswith((f'TFT{set_num}_Augment_', 'TFT_Augment_')) and good_name(i.get('name')):
            out.append({
                'apiName': api, 'name': i['name'].strip(),
                'desc': clean(resolve(i.get('desc') or '', Vars(i.get('effects')))),
                'tier': augment_tier(i), 'iconSource': cdragon_asset_url(patch, i.get('icon')),
            })
    return out


def build_cdragon_set(meta: dict) -> dict:
    patch, mutator = meta['patch'], meta['mutator']
    data = cdragon_json(patch)
    if mutator == LEGACY:
        raw = data['sets'][meta['legacyKey']]
    else:
        matches = [s for s in data['setData'] if s['mutator'] == mutator]
        if not matches:
            raise RuntimeError(f"{meta['id']}: mutator {mutator} not in patch {patch}")
        raw = matches[0]

    # Cost 11 is for summons that come with a trait: Tibbers, the Disco Ball.
    champions = [c for c in build_champions(raw['champions'], patch) if (c['cost'] or 0) <= 10]
    # "Choose Trait" (Set 17) is what Miss Fortune shows until you pick one.
    stand_ins = {(t.get('name') or '').strip() for t in raw['traits'] if not t.get('effects')}
    for c in champions:
        c['traits'] = [t for t in c['traits'] if t not in stand_ins]
    traits = build_traits(raw['traits'], champions, patch, meta.get('extraTraits', []))
    trait_names = [t['name'] for t in traits]

    if raw.get('items'):
        items, augments = listed_items(raw['items'] + (raw.get('augments') or []), [(patch, data)])
    elif meta.get('itemListMutator'):
        ref = cdragon_json(ITEM_LIST_PATCH)
        lst = [s for s in ref['setData'] if s['mutator'] == meta['itemListMutator']][0]
        names = lst['items'] + (lst.get('augments') or [])
        # Only keep entries that already existed in this set's own patch.
        own = {i.get('apiName') for i in data['items']}
        names = [n for n in names if n in own]
        items, augments = listed_items(names, [(patch, data)])
        if not augments:
            augments = prefix_augments(data, patch, meta['set'])
    else:
        items = legacy_items(data, patch, meta['set'], trait_names, drop_shadow=meta['id'] == '5.5')
        augments = []

    items = tidy_items(items)
    items.sort(key=lambda i: (CATEGORY_ORDER.get(i['category'], 99), i['name']))
    augments = list({(a['name'].lower(), a['tier']): a for a in reversed(augments)}.values())
    augments.sort(key=lambda a: (a['tier'] or 9, a['name']))
    return {
        'champions': champions, 'traits': traits, 'items': items, 'augments': augments,
        'source': {'name': 'CommunityDragon', 'patch': patch, 'url': f'{CDRAGON}/{patch}/cdragon/tft/en_us.json'},
    }


def build_ddragon_set(meta: dict) -> dict:
    ver = meta['ddragon']

    def load(name):
        return cached_json(f'{DDRAGON}/{ver}/data/en_US/{name}.json', f'ddragon-{ver}-{name}.json')['data']

    def img(group, file):
        return f'{DDRAGON}/{ver}/img/{group}/{urllib.parse.quote(file)}'

    champs = [{
        'apiName': c['id'], 'name': c['name'], 'cost': c.get('cost'), 'traits': [], 'role': None, 'stats': {},
        'ability': None,
        'iconSource': img('tft-champion', c['image'].get('icon') or c['image']['full']),
        'splashSource': img('tft-champion', c['image']['full']),
    } for c in load('tft-champion').values()]
    traits = [{
        'apiName': t['id'], 'name': t['name'], 'desc': '', 'breakpoints': [], 'champions': [],
        'iconSource': img('tft-trait', t['image']['full']),
    } for t in load('tft-trait').values()]
    items = []
    for i in load('tft-item').values():
        cat = item_category(i['id'], i['name'], [], set(), i['image']['full'])
        items.append({'apiName': i['id'], 'name': i['name'], 'desc': '', 'category': cat, 'composition': [],
                      'unique': False, 'iconSource': img('tft-item', i['image']['full'])})
    augments = [{
        'apiName': a['id'], 'name': a['name'], 'desc': clean(a.get('description') or ''), 'tier': None,
        'iconSource': img('tft-augment', a['image']['full']),
    } for a in load('tft-augments').values()]
    return {
        'champions': sorted(champs, key=lambda c: (c['cost'] or 0, c['name'])),
        'traits': sorted(traits, key=lambda t: t['name']),
        'items': sorted(tidy_items(items), key=lambda i: (CATEGORY_ORDER.get(i['category'], 99), i['name'])),
        'augments': sorted(augments, key=lambda a: a['name']),
        'source': {'name': 'Riot Data Dragon', 'patch': ver, 'url': f'{DDRAGON}/{ver}/data/en_US/'},
    }


def ddragon_champions(ver: str) -> dict:
    return cached_json(f'{DDRAGON}/{ver}/data/en_US/tft-champion.json', f'ddragon-{ver}-tft-champion.json')['data']


def newest_ddragon() -> str:
    return json.loads(fetch_bytes('https://ddragon.leagueoflegends.com/api/versions.json'))[0]


def set_number(api_names) -> int:
    """The set most of these ids belong to: DA_19_Ahri and DA_Akali_TrueDamage19 are both Set 19."""
    numbers = Counter(int(n) for name in api_names for n in set(re.findall(r'\d+', name)))
    if not numbers:
        raise RuntimeError("Can't tell which set these champions belong to")
    return numbers.most_common(1)[0][0]


def resolve_live(meta: dict) -> dict:
    """Point the live set at the newest patch of the best source that has it."""
    version = json.loads(fetch_bytes(f'{CDRAGON}/latest/content-metadata.json'))['version']
    patch = '.'.join(version.split('.')[:2])
    (CACHE / f'cdragon-{patch}.json').unlink(missing_ok=True)  # still changing while the patch is live
    raw = next((s for s in cdragon_json(patch)['setData'] if s['mutator'] == meta['mutator']), None)
    if raw and sum(bool(c['traits']) for c in raw['champions']) >= 40:
        return {**meta, 'patch': patch}

    ver = newest_ddragon()
    found = set_number(ddragon_champions(ver))
    if found != meta['set']:
        raise RuntimeError(f"Data Dragon {ver} has moved on to Set {found}: give Set {meta['id']} a final patch in set_meta.py")
    return {**meta, 'ddragon': ver, 'partial': True}


CATEGORY_ORDER = {c: n for n, c in enumerate(
    ['component', 'combined', 'emblem', 'radiant', 'shadow', 'artifact', 'support', 'shimmerscale', 'mechanic', 'consumable', 'other'])}


# --------------------------------------------------------------------------- icons

def following_patches(url: str, count: int = 3) -> list[str]:
    m = re.match(rf'{re.escape(CDRAGON)}/(\d+)\.(\d+)/(.*)', url)
    if not m:
        return []
    major, minor, rest = int(m.group(1)), int(m.group(2)), m.group(3)
    out = []
    for _ in range(count):
        major, minor = (major + 1, 1) if minor >= 24 else (major, minor + 1)
        out.append(f'{CDRAGON}/{major}.{minor}/{rest}')
    return out


def attach_icons(set_id: str, body: dict, download: bool) -> int:
    """Download every icon into icons/<set>/<kind>/ and point `icon` at the local copy."""
    jobs = []
    for kind in ('champions', 'traits', 'items', 'augments'):
        used = set()
        for e in body[kind]:
            e['icon'] = None
            src = e.get('iconSource')
            if not src:
                continue
            name = slug(e['apiName'])
            while name in used:
                name += '_'
            used.add(name)
            rel = f'icons/{slug(set_id)}/{kind}/{name}.png'
            jobs.append((e, src, rel))

    def run(job):
        e, src, rel = job
        dest = OUT / rel
        if dest.exists() and dest.stat().st_size > 0:
            return e, rel
        if not download:
            return e, None
        data = fetch_bytes(src)
        # A few CommunityDragon snapshots lack some files (e.g. Set 7 augments in 12.16);
        # the next patches usually have the same icon.
        for later in following_patches(src):
            if data:
                break
            data = fetch_bytes(later)
        if not data:
            return e, None
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return e, rel

    missing = 0
    with cf.ThreadPoolExecutor(8) as ex:
        for e, rel in ex.map(run, jobs):
            if rel:
                e['icon'] = f'data/{rel}'
            else:
                missing += 1
    return missing


# --------------------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--only', nargs='*', help='set ids to (re)build, e.g. 4.5 10')
    ap.add_argument('--no-icons', action='store_true', help='skip downloading icons')
    args = ap.parse_args()
    build(args.only, icons=not args.no_icons)


def build(only: list[str] | None = None, icons: bool = True):
    (OUT / 'sets').mkdir(parents=True, exist_ok=True)
    index_path = OUT / 'sets' / 'index.json'
    index = {s['id']: s for s in json.loads(index_path.read_text(encoding='utf-8'))['sets']} if index_path.exists() else {}

    for meta in SETS:
        if only and meta['id'] not in only:
            continue
        print(f"Set {meta['id']}: {meta['name']}")
        if meta.get('live'):
            meta = resolve_live(meta)
        body = build_ddragon_set(meta) if meta.get('ddragon') else build_cdragon_set(meta)
        missing = attach_icons(meta['id'], body, download=icons)
        out = {
            'id': meta['id'], 'set': meta['set'], 'name': meta['name'], 'released': meta['released'],
            'mechanic': meta['mechanic'], 'partial': bool(meta.get('partial')),
            **body,
        }
        (OUT / 'sets' / f"{meta['id']}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
        counts = {k: len(body[k]) for k in ('champions', 'traits', 'items', 'augments')}
        print(f"  {counts}  icons missing: {missing}")
        # Cover art for the set picker: the first top-cost champion that has an icon.
        with_icons = [c for c in body['champions'] if c.get('icon') and (c['cost'] or 0) <= 5]
        cover = max(with_icons, key=lambda c: c['cost'] or 0)['icon'] if with_icons else None
        index[meta['id']] = {
            'id': meta['id'], 'set': meta['set'], 'name': meta['name'], 'released': meta['released'],
            'accent': meta['accent'], 'cover': cover,
            'mechanic': meta['mechanic']['name'] if meta['mechanic'] else None,
            'partial': bool(meta.get('partial')), 'patch': body['source']['patch'], 'counts': counts,
        }

    order = {m['id']: n for n, m in enumerate(SETS)}
    sets = sorted(index.values(), key=lambda s: order.get(s['id'], 999))
    index_path.write_text(json.dumps({'sets': sets}, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'Wrote {len(sets)} sets to {index_path.relative_to(ROOT)}')

    # The Highroll game's cross-set index is derived from the files just written.
    import build_highroll_index
    build_highroll_index.main()


if __name__ == '__main__':
    main()
