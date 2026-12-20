"""Build the compact cross-set index the Highroll game uses.

Highroll asks "name a champion who has been a Mage" style questions across every set, and
scores an answer by how rare it is. That needs every set at once, but the per-set files are
about 6 MB together, so this writes one small file with just what the prompts need:

  client/public/data/highroll.json

Run it after build_set_data.py (which calls it at the end), or on its own:

  python scripts/build_highroll_index.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'client' / 'public' / 'data'


SAME_CHAMPION = {'nunuwillump': 'nunu'}


def base_name(name):
    """'Lux (Blossom)' -> 'Lux': forms of one champion count as that champion."""
    return re.sub(r'\s*\(.*?\)\s*$', '', name).strip()


def key(name):
    return re.sub(r'[^a-z0-9]', '', name.lower())


def readable(name):
    """Some entries have raw game code for a name: '<b>Spend all %i:Set16Ixtal%'."""
    return not re.search(r'[<>@{}]|%i:', name)


def add_icon(entry, sid, icon):
    """Remember each set's picture. `icon` ends up as the newest one, for prompts about every set."""
    if icon:
        entry['icon'] = icon
        entry['icons'].setdefault(sid, icon)


def drop_repeated_icons(entries):
    """Keep a set's picture only where it looks different from the newest one."""
    def picture(path):
        return (ROOT / 'client' / 'public' / path).read_bytes()

    for e in entries:
        newest = picture(e['icon']) if e['icon'] else None
        e['icons'] = {sid: p for sid, p in e['icons'].items() if p != e['icon'] and picture(p) != newest}
        if not e['icons']:
            del e['icons']


def full_kinds(data):
    """What this set is complete enough for "name a ... from Set X" prompts, where a valid answer we
    don't know about would be marked wrong. A few augments without a tier are quests and other leftovers."""
    champs = [c for c in data['champions'] if 1 <= (c['cost'] or 0) <= 5]
    augments = [a for a in data['augments'] if readable(a['name'])]
    out = []
    if champs and all(c['traits'] for c in champs):
        out.append('champion')
    if augments and sum(not a.get('tier') for a in augments) <= len(augments) * 0.05:
        out.append('augment')
    return out


def main():
    summaries = json.loads((DATA / 'sets' / 'index.json').read_text(encoding='utf-8'))['sets']
    summaries.sort(key=lambda s: (s['released'], float(s['id'])))

    champions, traits, items, augments, full = {}, {}, {}, {}, {}
    for s in summaries:
        sid = s['id']
        data = json.loads((DATA / 'sets' / f'{sid}.json').read_text(encoding='utf-8'))
        full[sid] = full_kinds(data)

        for c in data['champions']:
            # A new set's champions count before their traits are known: they still have a name and a cost.
            if not c['cost'] or c['name'] == 'Tibbers':
                continue
            name = base_name(c['name'])
            # "Nunu & Willump" and plain "Nunu" (Set 12) are one champion. Other pairs
            # (Lucian & Senna, Xayah & Rakan) are their own units.
            entry = champions.setdefault(SAME_CHAMPION.get(key(name), key(name)), {'name': name, 'icon': None, 'icons': {}, 'sets': {}})
            entry['name'] = name  # latest set's spelling
            add_icon(entry, sid, c.get('icon'))
            per_set = entry['sets'].setdefault(sid, {'c': c['cost'], 't': []})
            per_set['t'] = sorted(set(per_set['t']) | set(c['traits']))

        # Not taken from the champions: Exalted (Set 11) has none of its own. A new set's traits wait for its champions'.
        for t in data['traits'] if 'champion' in full[sid] else []:
            entry = traits.setdefault(key(t['name']), {'name': t['name'], 'icon': None, 'icons': {}, 'sets': []})
            add_icon(entry, sid, t.get('icon'))
            if sid not in entry['sets']:
                entry['sets'].append(sid)

        for i in data['items']:
            if i['category'] != 'combined' or len(i['composition']) != 2:
                continue
            entry = items.setdefault(key(i['name']), {'name': i['name'], 'icon': None, 'icons': {}, 'components': [], 'sets': []})
            add_icon(entry, sid, i.get('icon'))
            # Every component it has ever been built with: some recipes changed (Youmuu's Ghostblade, Red Buff).
            for c in i['composition']:
                if c not in entry['components']:
                    entry['components'].append(c)
            if sid not in entry['sets']:
                entry['sets'].append(sid)

        for a in data['augments']:
            if not a.get('tier') or not a.get('desc') or not readable(a['name']) or 'MarketOffering' in a['apiName']:
                continue
            entry = augments.setdefault(key(a['name']), {'name': a['name'], 'icon': None, 'icons': {}, 'tiers': {}, 'sets': []})
            add_icon(entry, sid, a.get('icon'))
            tiers = entry['tiers'].setdefault(sid, [])  # a few come in two tiers: Pandora's Bench
            if a['tier'] not in tiers:
                tiers.append(a['tier'])
            if sid not in entry['sets']:
                entry['sets'].append(sid)

    for entries in (champions, traits, items, augments):
        drop_repeated_icons(entries.values())

    out = {
        'sets': [{'id': s['id'], 'name': s['name'], 'released': s['released'], 'full': full[s['id']]}
                 for s in summaries if full[s['id']]],
        'champions': sorted(champions.values(), key=lambda e: e['name']),
        'traits': sorted(traits.values(), key=lambda e: e['name']),
        'items': sorted(items.values(), key=lambda e: e['name']),
        'augments': sorted(augments.values(), key=lambda e: e['name']),
    }
    path = DATA / 'highroll.json'
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"Wrote {path.relative_to(ROOT)}: {len(champions)} champions, {len(traits)} traits, "
          f"{len(items)} items, {len(augments)} augments, {path.stat().st_size // 1024} KB")


if __name__ == '__main__':
    main()
