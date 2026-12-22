import importlib.util
import json
from pathlib import Path
import unittest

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
        self.assertNotIn('1576', entries)  # kcwiki 48 vs Jervis OR 52; no gear bonus.
        catalog = json.loads((MODULE.DATA / 'enemy_catalog.json').read_bytes())['enemies']
        surface = {str(r['apiId']) for r in catalog if r.get('apiIdStatus') == 'verified'
                   and r['shipType'] not in ('潜水艦', '潜水空母', '陸上施設')}
        self.assertTrue(entries.keys() <= surface)
        self.assertEqual({key for key in surface - entries.keys() if 1501 <= int(key) <= 1595}, {'1576'})
        accuracy = json.loads((MODULE.DATA / 'enemy_accuracy.json').read_bytes())['enemies']
        for key, row in entries.items():
            self.assertIs(type(row['evasion']), int)
            self.assertGreaterEqual(row['evasion'], 0)
            if 'luck' in row:
                self.assertIs(type(row['luck']), int)
                self.assertEqual(row['luck'], accuracy[key]['luck'])


if __name__ == '__main__':
    unittest.main()
