"""Extract only hull identity and evasion endpoints from the pinned Jervis file."""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'data/sortie'


def main(path):
    raw = Path(path).read_bytes()
    source = json.loads((ROOT / 'enemy_evasion.json').read_bytes())['sources']['jervisOR']
    if hashlib.sha256(raw).hexdigest() != source['sha256']:
        raise ValueError('Unreviewed Jervis snapshot')
    rows = {}
    for ship in json.loads(raw)['ships']:
        key, pair = ship['ship_id'], ship.get('evasion')
        if not 0 < key < 1500 or not pair or len(pair) != 2:
            continue
        if not all(type(v) is int and v >= 0 for v in pair) or pair[0] > pair[1]:
            continue
        if key in rows:
            raise ValueError('Duplicate ship ID')
        rows[key] = [ship['name'], ship['stype'], *pair]
    output = {'source': source, 'fields': ['name', 'stype', 'base', 'lv99'], 'ships': rows}
    (ROOT / 'practice_evasion.json').write_text(json.dumps(output, ensure_ascii=False, sort_keys=True,
                                                          separators=(',', ':')) + '\n', encoding='utf8')
    print(len(rows), 'practice hull references')


if __name__ == '__main__':
    main(sys.argv[1])
