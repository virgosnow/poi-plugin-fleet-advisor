import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('enemy_evasion_import', ROOT / 'tools/data/import_enemy_evasion.py')
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class EnemyEvasionImportTest(unittest.TestCase):
    def setUp(self):
        self.row = {'_api_id': 1548, '_id': 1548, '_japanese_name': '南方棲戦姫', '_hp': 380,
                    '_speed': 5, '_type': 10, '_evasion': 30, '_luck': 50}
        self.ship = {'ship_id': 1548, 'name': '南方棲戦姫', 'yomi': '', 'stype': 10,
                     'max_hp': [380, 380], 'evasion': [30, 30], 'luck': [50, 50],
                     'stock': [{'gear_id': 1531}]}
        self.gear = {'gear_id': 1531, 'name': '深海水上レーダー', 'evasion': 3}
        self.enemy = {'apiId': 1548, 'apiIdStatus': 'verified', 'name': '南方棲戦姫',
                      'stats': {'耐久': 380}, 'equipment': [{'name': '深海水上レーダー', 'wikiAnchor': 'radar'}]}
        self.item = {'anchor': 'radar', 'name': '深海水上レーダー', 'stats': {'evasion': 3}}

    def extract(self, **extra):
        return MODULE.extract({'entry': self.row, **extra}, {'ships': [self.ship], 'gears': [self.gear]},
                              {'enemies': [self.enemy]}, {'equipment': [self.item]})

    def test_equipment_counted_once_per_slot_and_luck_optional(self):
        self.assertEqual(self.extract(), {'1548': {'evasion': 33, 'luck': 50}})
        self.ship['stock'] *= 2
        self.enemy['equipment'] *= 2
        self.ship['luck'] = [50, 51]
        self.assertEqual(self.extract(), {'1548': {'evasion': 36}})

    def test_wrong_identity_or_unconfirmed_stats_excluded(self):
        self.assertEqual(self.extract(duplicate=dict(self.row)), {})
        for obj, key, wrong in ((self.row, '_api_id', 1549), (self.row, '_id', 1549),
                                (self.ship, 'ship_id', '1548'), (self.ship, 'yomi', 'elite'),
                                (self.enemy, 'apiIdStatus', 'nameDisagreement'),
                                (self.row, '_japanese_name', '南方棲戦姫-壊'), (self.row, '_hp', 381),
                                (self.row, '_installation', True), (self.row, '_evasion', None),
                                (self.row, '_evasion', 31), (self.ship, 'evasion', [30, 31]),
                                (self.ship, 'stock', []), (self.gear, 'gear_id', 1532),
                                (self.item, 'name', '別装備'), (self.gear, 'evasion', 2)):
            with self.subTest(key=key, wrong=wrong):
                original = obj.get(key)
                obj[key] = wrong
                self.assertEqual(self.extract(), {})
                obj[key] = original
        self.row['_type'] = self.ship['stype'] = 13
        self.assertEqual(self.extract(), {})

    def test_no_usable_slots_distinct_from_unknown_equipment(self):
        self.enemy['equipment'] = [{'notEquippable': True}] * 4
        self.ship['stock'] = []
        self.assertEqual(self.extract(), {})
        self.ship['slotnum'] = 0
        self.assertEqual(self.extract()['1548']['evasion'], 30)
        self.ship.pop('stock')
        self.assertEqual(self.extract(), {})

    def test_only_reviewed_1576_conflict_is_accepted(self):
        catalog = json.loads((MODULE.DATA / 'enemy_catalog.json').read_bytes())
        equipment = json.loads((MODULE.DATA / 'enemy_equipment.json').read_bytes())
        enemy = next(e for e in catalog['enemies'] if e.get('apiId') == 1576)
        row = {'_api_id': 1576, '_id': 1576, '_japanese_name': '駆逐ロ級後期型', '_hp': 37,
               '_speed': 10, '_type': 2, '_evasion': 48, '_luck': 36}
        ship = {'ship_id': 1576, 'name': '駆逐ロ級後期型', 'yomi': '', 'stype': 2, 'speed': 10,
                'max_hp': [37, 37], 'evasion': [52, 52], 'luck': [36, 36],
                'stock': [{'gear_id': 1502}, {'gear_id': 1545}, {'gear_id': 1542}]}
        gears = [{'gear_id': 1502, 'name': '5inch連装砲'}, {'gear_id': 1545, 'name': '深海ソナー Mk.II'},
                 {'gear_id': 1542, 'name': '深海爆雷投射機'}]

        def extract():
            return MODULE.extract({'ro': row}, {'ships': [ship], 'gears': gears}, {'enemies': [enemy]}, equipment)

        self.assertEqual(extract(), {'1576': {'evasion': 52, 'luck': 36}})
        for obj, change in ((row, {'_evasion': 49}), (row, {'_evasion': 48.0}), (row, {'_evasion': 52}),
                            (ship, {'evasion': [48, 48]}), (ship, {'evasion': [52, 53]}),
                            (ship, {'evasion': [53, 53]}), (ship, {'luck': [36, 37]}),
                            (row, {'_luck': None}), (ship, {'stock': []}), (gears[0], {'name': '別装備'}),
                            (enemy, {'apiIdStatus': 'nameDisagreement'})):
            with self.subTest(change=change), patch.dict(obj, change):
                self.assertEqual(extract(), {})
        with patch.dict(row, _luck=37), patch.dict(ship, luck=[37, 37]):
            self.assertEqual(extract(), {})
        with patch.dict(row, _evasion=52), patch.dict(ship, evasion=[48, 48]):
            self.assertEqual(extract(), {})
        with patch.dict(row, _api_id=1577, _id=1577), patch.dict(ship, ship_id=1577), patch.dict(enemy, apiId=1577):
            self.assertEqual(extract(), {})
        with patch.dict(row, _japanese_name='別艦'), patch.dict(ship, name='別艦'), patch.dict(enemy, name='別艦'):
            self.assertEqual(extract(), {})
        with patch.dict(row, _hp=38), patch.dict(ship, max_hp=[38, 38]), patch.dict(enemy['stats'], 耐久=38):
            self.assertEqual(extract(), {})
        gun = next(g for g in equipment['equipment'] if g['anchor'] == 'i5_two_gun')
        with patch.dict(gears[0], evasion=1), patch.dict(gun['stats'], evasion=1):
            self.assertEqual(extract(), {})

    def test_changed_source_stops_before_writing(self):
        with patch.object(Path, 'read_bytes', return_value=b'{}'), patch.object(Path, 'write_text') as write:
            with self.assertRaisesRegex(ValueError, 'kcwiki.*1576'):
                MODULE.main('wiki', 'master')
            write.assert_not_called()

    def test_practice_hulls_and_enemy_search_keep_separate_identities(self):
        practice = json.loads((MODULE.DATA / 'practice_evasion.json').read_bytes())
        self.assertEqual(practice['source'], MODULE.SOURCES['jervisOR'])
        self.assertEqual(practice['fields'], ['name', 'stype', 'base', 'lv99'])
        self.assertEqual(practice['ships']['1'], ['睦月', 2, 37, 79])
        self.assertEqual(len(practice['ships']), 869)
        for key, (name, stype, base, limit) in practice['ships'].items():
            self.assertTrue(0 < int(key) < 1500 and name and stype > 0 and 0 <= base <= limit)
        data = json.loads((MODULE.DATA / 'enemy_evasion.json').read_bytes())
        self.assertEqual(data['hullLos']['1527'], 20)
        self.assertEqual(len(data['hullLos']), 84)
        self.assertTrue(data['hullLos'].keys() <= data['enemies'].keys())
        self.assertTrue(all(type(v) is int and v >= 0 for v in data['hullLos'].values()))

    def test_committed_surface_reference(self):
        data = json.loads((MODULE.DATA / 'enemy_evasion.json').read_bytes())
        entries = data['enemies']
        self.assertIs(data['includesEquipmentEvasion'], True)
        self.assertEqual(entries['1501'], {'evasion': 14, 'luck': 1})
        self.assertEqual(entries['1513'], {'evasion': 1, 'luck': 1})
        self.assertEqual(entries['1548']['evasion'], 33)
        self.assertEqual(entries['1586']['evasion'], 55)
        self.assertEqual(entries['1595']['evasion'], 68)
        self.assertEqual(entries['1621']['evasion'], 68)
        self.assertEqual(entries['1576'], {'evasion': 52, 'luck': 36})
        self.assertEqual(data['sources'], MODULE.SOURCES)
        self.assertEqual(set(data['provisionalOverrides']), {'1576'})
        review = data['provisionalOverrides']['1576']
        self.assertEqual((review['kcwiki'], review['jervisOR'], review['selectedSource']), (48, 52, 'jervisOR'))
        self.assertIn('需复核', review['reason'])
        catalog = json.loads((MODULE.DATA / 'enemy_catalog.json').read_bytes())['enemies']
        surface = {str(r['apiId']) for r in catalog if r.get('apiIdStatus') == 'verified'
                   and r['shipType'] not in ('潜水艦', '潜水空母', '陸上施設')}
        subs = {'1530', '1531', '1532', '1533', '1534', '1535', '1570', '1571', '1572'}
        ground = {'1573', '1581', '1582', '1587', '1588', '1589', '1613'}
        self.assertEqual(entries.keys() - surface, subs | ground)
        self.assertEqual(entries['1535'], {'evasion': 10, 'luck': 20})
        self.assertEqual(entries['1587'], {'evasion': 15, 'luck': 40})
        self.assertNotIn('1590', entries)  # conflicting evasion
        self.assertNotIn('1653', entries)  # single source
        self.assertFalse({key for key in surface - entries.keys() if 1501 <= int(key) <= 1595})
        accuracy = json.loads((MODULE.DATA / 'enemy_accuracy.json').read_bytes())['enemies']
        for key, row in entries.items():
            self.assertIs(type(row['evasion']), int)
            self.assertGreaterEqual(row['evasion'], 0)
            if 'luck' in row:
                self.assertIs(type(row['luck']), int)
                self.assertEqual(row['luck'], accuracy[key]['luck'])


if __name__ == '__main__':
    unittest.main()
