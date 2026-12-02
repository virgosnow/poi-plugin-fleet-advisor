"""Build the enemy equipment catalog from the staged Wiki source table.

The raw page is stored outside the package. Anchors, not names, identify rows:
the Wiki contains distinct equipment with the same displayed name.
"""
import hashlib
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
INPUT = ROOT.parent / 'tmp/sortie_sources/enemies/wikiwiki_enemy_equipment.json'
OUTPUT = ROOT / 'data/sortie/enemy_equipment.json'

# Game type and icon IDs used only for display, matched to the Wiki category.
TYPES = {
    '小口径主砲': (1, 1), '中口径主砲': (2, 2), '大口径主砲': (3, 3),
    '副砲': (4, 4), '魚雷': (5, 5), '艦上戦闘機': (6, 6),
    '艦上爆撃機': (7, 7), '艦上攻撃機': (8, 8), '水上偵察機': (10, 10),
    '水上爆撃機': (11, 7), '小型電探': (12, 11), '大型電探': (13, 11),
    'ソナー': (14, 18), '爆雷投射機': (15, 17), '対艦強化弾': (19, 13),
    '対空機銃': (21, 15), '特殊潜航艇': (22, 5), '回転翼機': (25, 21),
    '探照灯': (29, 24), '航空要員': (35, 29), '陸上攻撃機': (47, 37),
    '潜水艦装備': (51, 42), '艦載発煙装置': (None, 54),
}
FIELDS = ('firepower', 'torpedo', 'bomber', 'antiAir', 'antiSubmarine',
          'lineOfSight', 'accuracy', 'evasion', 'armor')


def build(record):
    source = record['rawSource']
    checksum = hashlib.sha256(source.encode('utf-8')).hexdigest()
    if record.get('sha256') != checksum:
        raise ValueError('staged source checksum mismatch')
    entries = []
    seen = set()
    for line in source.splitlines():
        if not line.startswith('|') or '&aname(' not in line:
            continue
        cells = line.split('|')[1:-1]
        if len(cells) != 13:
            raise ValueError('unexpected equipment table columns')
        match = re.search(r'&aname\(([^)]+)\);', cells[0])
        if not match or match.group(1) in seen:
            raise ValueError('missing or duplicate equipment anchor')
        anchor = match.group(1)
        seen.add(anchor)
        name = re.sub(r'^BGCOLOR\(#[0-9a-fA-F]+\):', '', cells[0].split('&aname(')[0]).strip()
        category = cells[1].strip()
        if category not in TYPES or not name:
            raise ValueError(f'unknown equipment category or name: {category}')
        stats = {}
        for key, text in zip(FIELDS, cells[2:11]):
            text = text.strip()
            if text in ('-', '－', '−', '―', '–', '—', ''):
                continue
            if not re.fullmatch(r'[+-]?\d+', text):
                raise ValueError(f'unknown numeric value {text!r} in {anchor}')
            stats[key] = int(text)
        distance = cells[11].strip()
        if distance == '-':
            distance = None
        elif distance not in ('短', '中', '長', '超長', '超長+'):
            raise ValueError(f'unknown range {distance!r} in {anchor}')
        type_id, icon_type = TYPES[category]
        entries.append({'anchor': anchor, 'name': name, 'category': category,
                        'equipmentTypeId': type_id, 'iconType': icon_type,
                        'stats': stats, 'range': distance})
    if not entries:
        raise ValueError('no enemy equipment found')
    return {'schemaVersion': 1, 'source': {'url': record['url'],
            'retrievedAt': record['retrievedAt'], 'sha256': checksum}, 'equipment': entries}


if __name__ == '__main__':
    data = build(json.loads(INPUT.read_text(encoding='utf-8')))
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f"Wrote {len(data['equipment'])} equipment entries to {OUTPUT}")
