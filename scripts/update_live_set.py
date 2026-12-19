"""Refresh the live set from the newest patch. Run daily by .github/workflows/update-data.yml.

Leaves the files alone if nothing but the patch number changed, and fails (so nothing gets
published) if the new data looks broken. Older sets are never touched.

  python scripts/update_live_set.py
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import build_set_data as b  # noqa: E402
from set_meta import SETS  # noqa: E402

KINDS = ('champions', 'traits', 'items', 'augments')


def content(data: dict) -> dict:
    """The parts players can see: not the patch number, nor the download links that contain it."""
    drop = ('iconSource', 'splashSource')
    out = {k: v for k, v in data.items() if k != 'source'}
    for kind in KINDS:
        out[kind] = [{k: v for k, v in e.items() if k not in drop} for e in data[kind]]
    return out


def problems(old: dict, new: dict) -> list[str]:
    """Reasons not to trust the new data."""
    found = []
    for kind in KINDS:
        before, after = len(old[kind]), len(new[kind])
        if after < before * 0.7:
            found.append(f'{kind} dropped from {before} to {after}')

        def missing(entries):
            return sum(not e.get('icon') for e in entries) / max(1, len(entries))
        if missing(new[kind]) > missing(old[kind]) + 0.05:
            found.append(f'{missing(new[kind]):.0%} of {kind} have no icon')
    return found


def output(**values):
    """Pass results to the next workflow steps (printed when run by hand)."""
    lines = ''.join(f'{k}={v}\n' for k, v in values.items())
    if path := os.environ.get('GITHUB_OUTPUT'):
        with open(path, 'a', encoding='utf-8') as f:
            f.write(lines)
    print(lines, end='')


def main():
    live = next(m for m in SETS if m.get('live'))
    newest = b.set_number(b.ddragon_champions(b.newest_ddragon()))
    if newest != live['set']:
        return output(
            changed='false', dailies='false', title=f'New TFT set: Set {newest}',
            body=f"Riot's data now has Set {newest}, so Set {live['id']} is no longer being updated. In scripts/set_meta.py, "
                 f"give Set {live['id']} its final patch and add Set {newest} (name, release month, accent colour, mechanic) as the live set.")

    path = b.OUT / 'sets' / f"{live['id']}.json"
    files = [path, b.OUT / 'sets' / 'index.json', b.OUT / 'highroll.json']
    before = {f: f.read_bytes() for f in files}
    b.build([live['id']])
    old, new = json.loads(before[path]), json.loads(path.read_text(encoding='utf-8'))

    if content(old) == content(new):
        for f, data in before.items():
            f.write_bytes(data)
        return output(changed='false', dailies='false', title='', body='')

    if bad := problems(old, new):
        sys.exit('Not publishing the new data: ' + '; '.join(bad))

    filled_in = old['partial'] and not new['partial']
    output(
        changed='true',
        dailies=str(not new['partial']).lower(),  # partial sets aren't used in the daily games
        title=f"Full data for Set {live['id']} has arrived" if filled_in else '',
        body=f"Set {live['id']} now has traits, stats and abilities, and has joined the daily games. Have a look through it, "
             'and add its mechanic to scripts/set_meta.py if it is still missing.' if filled_in else '',
    )


if __name__ == '__main__':
    main()
