import hashlib
import importlib.util
import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('build_enemy_equipment', ROOT / 'tools/data/build-enemy-equipment.py')
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)


def record(source):
    return {'rawSource': source, 'sha256': hashlib.sha256(source.encode('utf-8')).hexdigest(),
            'url': 'https://example.test/enemy', 'retrievedAt': '2026-12-02T00:00:00Z'}


def row(anchor='first', category='中口径主砲'):
    return f'|試験砲&aname({anchor});|{category}|+8|-|-|2|-|-|-1|-|-|中|備考|'


class EnemyEquipmentImporterTest(unittest.TestCase):
    def test_preserves_distinct_anchors_and_numeric_fields(self):
        data = builder.build(record(row() + '\n' + row('second')))
        self.assertEqual([item['anchor'] for item in data['equipment']], ['first', 'second'])
        first = data['equipment'][0]
        self.assertEqual(first['stats'], {'firepower': 8, 'antiAir': 2, 'accuracy': -1})
        self.assertEqual(first['range'], '中')

    def test_rejects_changed_source_duplicate_anchors_and_unknown_categories(self):
        changed = record(row())
        changed['rawSource'] += 'x'
        with self.assertRaisesRegex(ValueError, 'checksum'):
            builder.build(changed)
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            builder.build(record(row() + '\n' + row()))
        with self.assertRaisesRegex(ValueError, 'category'):
            builder.build(record(row(category='未確認')))


if __name__ == '__main__':
    unittest.main()
