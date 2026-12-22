#!/usr/bin/env python3
"""Offline import: python -I tools/data/import_enemy_evasion.py enemy.json master_data.json

Use the public kcwiki and Jervis OR URLs below. Save decoded UTF-8 JSON (e.g.
curl --compressed for Jervis). No JavaScript, live API or account input is used.
"""
import hashlib
import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / 'data/sortie'
WIKI = 'https://raw.githubusercontent.com/kcwiki/kancolle-data/6ad0d810ca256da1e550ab76b0a4cb45ff315097/wiki/enemy.json'
JERVIS = 'https://storage.googleapis.com/kcfleethub/data/master_data.json?generation=1797599037613648'


def unique(rows, field):
    """Do not let a later duplicate silently replace a variant."""
    index = {}
    for row in rows:
        key = row.get(field)
        if type(key) in (int, str):
            index[key] = row if key not in index else None
    return index


def equipment_bonus(enemy, ship, equipment, gears):
    # Compare equipped slots one by one; empty slots are not in Jervis stock.
    slots = [slot for slot in enemy['equipment'] if slot.get('name')]
    stock = ship.get('stock')
    if not slots:
        # Unarmed Wa-Class (1513) explicitly has no usable slots, not missing data.
        if (ship.get('slotnum') == 0 and stock == [] and enemy['equipment']
                and all(s.get('notEquippable') is True for s in enemy['equipment'])):
            return 0
        return None
    if not stock or len(slots) != len(stock):
        return None
    total = 0
    for slot, item in zip(slots, stock):
        local = equipment.get(slot.get('wikiAnchor'))
        gear = gears.get(item.get('gear_id'))
        if not local or not gear or not (slot['name'].replace('―', 'ー') == local['name']
                                         == gear['name'].replace('―', 'ー')):
            return None
        # Both equipment tables are sparse: absent stat = no bonus on a known item.
        bonus = gear.get('evasion', 0)
        check = local['stats'].get('evasion', 0)
        if type(bonus) is not int or type(check) is not int or check != bonus:
            return None
        total += bonus
    return total


def fixed_stat(value, pair):
    return (type(value) is int and value >= 0 and pair == [value, value]
            and all(type(n) is int for n in pair))


def extract(wiki, master, catalog, equipment):
    records = unique(wiki.values(), '_api_id')
    ships = unique(master['ships'], 'ship_id')
    gears = unique(master['gears'], 'gear_id')
    items = unique(equipment['equipment'], 'anchor')
    result = {}
    for api_id, enemy in unique(catalog['enemies'], 'apiId').items():
        if type(api_id) is not int or api_id < 1501 or not enemy or enemy.get('apiIdStatus') != 'verified':
            continue
        row, ship = records.get(api_id), ships.get(api_id)
        if not row or not ship or row.get('_id') != api_id:
            continue
        if (row.get('_installation') or row.get('_speed') not in (5, 10)
                or row.get('_type') in (13, 14) or row.get('_type') != ship['stype']
                or ship['yomi'] not in ('', '-', 'elite', 'flagship')):
            continue
        suffix = ship['yomi'] if ship['yomi'] != '-' else ''
        if not (enemy['name'] == row.get('_japanese_name') == ship['name'] + suffix
                and enemy['stats']['耐久'] == row.get('_hp')
                and fixed_stat(row.get('_hp'), ship.get('max_hp'))):
            continue
        base = row.get('_evasion')
        if not fixed_stat(base, ship.get('evasion')):
            continue
        bonus = equipment_bonus(enemy, ship, items, gears)
        if bonus is None:
            continue
        entry = {'evasion': base + bonus}
        if fixed_stat(row.get('_luck'), ship.get('luck')):
            entry['luck'] = row['_luck']
        result[str(api_id)] = entry
    return dict(sorted(result.items(), key=lambda item: int(item[0])))


def main(wiki_file, master_file):
    wiki, master = Path(wiki_file).read_bytes(), Path(master_file).read_bytes()
    entries = extract(json.loads(wiki), json.loads(master),
                      json.loads((DATA / 'enemy_catalog.json').read_bytes()),
                      json.loads((DATA / 'enemy_equipment.json').read_bytes()))
    if (len(entries) < 50 or entries.get('1501') != {'evasion': 14, 'luck': 1}
            or entries.get('1548') != {'evasion': 33, 'luck': 50}
            or entries.get('1595') != {'evasion': 68, 'luck': 70}):
        raise ValueError('Enemy data coverage, identity or equipment checks failed')
    data = {
        'schemaVersion': 1,
        'sourceGrade': 'community-cross-checked',
        'sources': {
            'kcwiki': {'url': WIKI, 'sha256': hashlib.sha256(wiki).hexdigest()},
            'jervisOR': {'url': JERVIS, 'sha256': hashlib.sha256(master).hexdigest()},
        },
        'includesEquipmentEvasion': True,
        'notes': '社区参考值，非官方实测；两份资料可能同源。仅取 enemy_catalog 已核验的水面敌舰，按精确 API ID、日文名、耐久核对。evasion 为百科 _evasion 与作战室舰体 evasion 一致值，加上逐槽与 enemy_equipment 核对的 stock 装备回避，请勿重复加算。运仅取两表一致值。未知、冲突（如 1576）不补值。',
        'enemies': entries,
    }
    (DATA / 'enemy_evasion.json').write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(f'Imported {len(entries)} reference surface enemies')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
