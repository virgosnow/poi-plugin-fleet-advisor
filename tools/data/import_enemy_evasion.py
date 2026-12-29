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

# Only the reviewed snapshots may be published under these versioned URLs.
SOURCES = {
    'kcwiki': {'url': WIKI, 'sha256': '7464fe2df58de2f81670119aab11f22ac3619f01d64255de1bd769910d0f6865'},
    'jervisOR': {'url': JERVIS, 'sha256': 'b15b34ab6296698bb78a5fd1780ee129463b72149c8705a1b9749a64c5147996'},
}
REVIEW_1576 = {
    'kcwiki': 48,
    'jervisOR': 52,
    'selectedSource': 'jervisOR',
    'reason': '駆逐ロ級後期型的舰体回避来源冲突，装备回避为 0，无法解释差异。暂取 52，尚未确证，需复核。',
}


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
        if type(api_id) is not int or api_id < 1501 or not enemy:
            continue
        # Older labels append a variant number. Only these reviewed installation
        # aliases may proceed to the same two-source name/HP/slot/stat checks.
        aliases = {1582: '北方棲姫2', 1587: '北方棲姫3', 1588: '北方棲姫4',
                   1589: '北方棲姫5', 1613: '港湾棲姫2'}
        if enemy.get('apiIdStatus') != 'verified' and not (
                api_id in aliases and enemy.get('apiIdStatus') == 'nameDisagreement'
                and enemy.get('shipType') == '陸上施設' and enemy.get('kcwikiNameJa') == aliases[api_id]):
            continue
        row, ship = records.get(api_id), ships.get(api_id)
        if not row or not ship or row.get('_id') != api_id:
            continue
        ground = enemy.get('shipType') in ('陸上施設', '沿岸砲台')
        if (bool(row.get('_installation')) != ground or row.get('_speed') not in ((0,) if ground else (5, 10))
                or (row.get('_type') in (13, 14)) != ('潜水' in enemy.get('shipType', ''))
                or row.get('_type') != ship['stype']
                or ship['yomi'] not in ('', '-', 'elite', 'flagship')):
            continue
        suffix = ship['yomi'] if ship['yomi'] != '-' else ''
        if not (enemy['name'] == row.get('_japanese_name') == ship['name'] + suffix
                and enemy['stats']['耐久'] == row.get('_hp')
                and fixed_stat(row.get('_hp'), ship.get('max_hp'))):
            continue
        base = row.get('_evasion')
        luck_verified = fixed_stat(row.get('_luck'), ship.get('luck'))
        if api_id == 1576:
            # Even a new consensus invalidates this review; never fall through to normal import.
            if not (enemy['name'] == '駆逐ロ級後期型' and row['_hp'] == 37 and row['_type'] == 2
                    and row['_speed'] == 10 and ship.get('speed') == 10
                    and luck_verified and row['_luck'] == 36
                    and type(base) is int and base == REVIEW_1576['kcwiki']
                    and fixed_stat(REVIEW_1576['jervisOR'], ship.get('evasion'))
                    and ship.get('stock') == [{'gear_id': 1502}, {'gear_id': 1545}, {'gear_id': 1542}]):
                continue
            base = REVIEW_1576['jervisOR']
        elif not fixed_stat(base, ship.get('evasion')):
            continue
        bonus = equipment_bonus(enemy, ship, items, gears)
        if bonus is None or (api_id == 1576 and bonus != 0):
            continue
        entry = {'evasion': base + bonus}
        if luck_verified:
            entry['luck'] = row['_luck']
        result[str(api_id)] = entry
    return dict(sorted(result.items(), key=lambda item: int(item[0])))


def main(wiki_file, master_file):
    wiki, master = Path(wiki_file).read_bytes(), Path(master_file).read_bytes()
    for source, raw in (('kcwiki', wiki), ('jervisOR', master)):
        if hashlib.sha256(raw).hexdigest() != SOURCES[source]['sha256']:
            raise ValueError(f'{source} snapshot changed; review 1576 before importing')
    entries = extract(json.loads(wiki), json.loads(master),
                      json.loads((DATA / 'enemy_catalog.json').read_bytes()),
                      json.loads((DATA / 'enemy_equipment.json').read_bytes()))
    if entries.get('1576') != {'evasion': REVIEW_1576['jervisOR'], 'luck': 36}:
        raise ValueError('Review 1576: identity, equipment, luck or source conflict changed')
    if (len(entries) < 50 or entries.get('1501') != {'evasion': 14, 'luck': 1}
            or entries.get('1548') != {'evasion': 33, 'luck': 50}
            or entries.get('1595') != {'evasion': 68, 'luck': 70}):
        raise ValueError('Enemy data coverage, identity or equipment checks failed')
    records = unique(json.loads(wiki).values(), '_api_id')
    ships = unique(json.loads(master)['ships'], 'ship_id')
    # Same vetted hull identities, separate field. Do not add equipment here.
    hull_los = {key: records[int(key)]['_los'] for key in entries
                if fixed_stat(records[int(key)].get('_los'), ships[int(key)].get('los'))}
    data = {
        'hullLos': hull_los,
        'schemaVersion': 1,
        'sourceGrade': 'community-cross-checked',
        'sources': SOURCES,
        'includesEquipmentEvasion': True,
        'notes': '社区参考值，非官方实测；两份资料可能同源。仅取 enemy_catalog 已核验的敌舰及复核过的陆上目标数字别名（含潜艇），按精确 API ID、日文名、耐久核对。除 provisionalOverrides 外，舰体回避仅取两表一致值。evasion 已加上逐槽与 enemy_equipment 核对的 stock 装备回避，请勿重复加算。运仅取两表一致值。',
        'provisionalOverrides': {'1576': REVIEW_1576},
        'enemies': entries,
    }
    (DATA / 'enemy_evasion.json').write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(f'Imported {len(entries)} reference enemies')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
