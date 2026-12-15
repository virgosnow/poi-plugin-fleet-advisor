"""Offline catalog import: stage only the reviewed rows, never write plugin data."""
import contextlib
import copy
import importlib.util
import io
import json
import pathlib
import tempfile
import unittest
from unittest.mock import patch


ROOT = pathlib.Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('build_enemy_catalog', ROOT / 'tools/data/build-enemy-catalog.py')
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)
CATALOG = json.loads(builder.OUT.read_text(encoding='utf-8'))
ROWS = {row['apiId']: row for row in CATALOG['enemies']}
# Original page values, including literal '?' and the missing 1905 air row.
PAGES = {1579: (96, '96', '32 32 27 5'), 1905: (0, None, '- - - -'),
         1971: (77, '93?', '22? 22? 22? 11?'), 1974: (90, '103?', '23? 23? 22? 22?'),
         2061: (70, '154', '22 32 8 8')}


def page(api_id):
    row = ROWS[api_id]
    total, air, counts = PAGES[api_id]
    lines = [f"#aname({row['anchor']})"] if row['anchor'] else []
    lines += [f"(No.{api_id}) {row['variantLabel']}", f'|>|>|>|>|~No.{api_id}|',
              f"|&ref(x);|>|{row['name']}|>|{row['shipType']}|",
              f"|~|~搭載|{total}|~射程|{row['stats']['射程']}|"]
    if air:
        lines.append(f'|~|~制空値|>|>|{air}|')
    for count, item in zip(counts.split(), row['equipment'], strict=True):
        prefix = '>' if count == '-' else count
        lines.append(f"|~|{prefix}|>|>|[[{item['name']}>敵艦船#{item['wikiAnchor']}]]|")
    return '\n'.join(lines)


class EnemyCatalogTest(unittest.TestCase):
    def test_page_and_table_import_match_checked_in_reviews_and_reject_changed_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            pages = root / 'pages'
            pages.mkdir()
            out = root / 'catalog.json'

            def stage(path, text, name='test'):
                data = dict(page=name, rawSource=text, url='test', retrievedAt='test', sha256='test')
                path.write_text(json.dumps(data), encoding='utf-8')

            for api_id in PAGES:
                stage(pages / f'{api_id}.json', page(api_id), ROWS[api_id]['sourcePage'])
            stage(root / 'wikiwiki_enemy_ships.json', '|軽巡ヘ級flagship|1|\n|ヒ船団棲姫-壊(7-4,A)|154|')
            stage(root / 'kcwiki_template_shinkai_banner.json', '|1905|轻巡|軽巡ヘ級改flagship =')
            with patch.multiple(builder, PAGES=pages, ENEMIES=root, OUT=out), contextlib.redirect_stdout(io.StringIO()):
                builder.main()
                saved = out.read_bytes()
                result = json.loads(saved)
                self.assertEqual(result['airPowerTable'], {'軽巡ヘ級flagship': 1, 'ヒ船団棲姫-壊(7-4,A)': 154})
                self.assertEqual([row['apiId'] for row in result['enemies']], sorted(PAGES))
                for row in result['enemies']:
                    expected = ROWS[row['apiId']]
                    for key in ('equipment', 'enemyAirPower', 'enemyAirPowerSource', 'rangeSourceNote'):
                        self.assertEqual(row.get(key), expected.get(key), (row['apiId'], key))
                    self.assertEqual(row['stats']['搭載'], expected['stats']['搭載'])
                self.assertEqual(result['enemies'][1]['apiIdStatus'], 'nameDisagreement')
                builder.apply_air_reviews(result['enemies'])
                self.assertEqual(result, json.loads(saved))
                # A donor with the same counts but a different aircraft is not a match.
                original = page(2061)
                for old, new in [('深海戦爆複座鷹改', '深海戦爆複座鷹'),
                                 ('night_cat_abyss_fighter2', 'night_cat_abyss_fighter'),
                                 ('|32|', '|32?|')]:
                    stage(pages / '2061.json', original.replace(old, new), ROWS[2061]['sourcePage'])
                    with self.assertRaisesRegex(ValueError, '2061.*equipment'):
                        builder.main()
                    self.assertEqual(out.read_bytes(), saved)
                stage(pages / '2061.json', original, ROWS[2061]['sourcePage'])
                stage(root / 'wikiwiki_enemy_ships.json', '|軽巡ヘ級flagship|2|')
                with self.assertRaisesRegex(ValueError, '1905.*enemyAirPower'):
                    builder.main()
                self.assertEqual(out.read_bytes(), saved)

    def test_rejects_ambiguous_ids_partial_changes_and_different_equipment(self):
        for change in ('missing', 'duplicate', 'name', 'wikiAnchor', 'slotCapacity',
                       'slotCapacityEstimated', 'total', 'source', 'mixed'):
            with self.subTest(change=change):
                rows = copy.deepcopy([ROWS[i] for i in PAGES])
                row = rows[-1]
                if change == 'missing':
                    row['apiId'] = 2062
                elif change == 'duplicate':
                    rows.append(copy.deepcopy(row))
                elif change == 'total':
                    row['stats']['搭載'] = 70
                elif change == 'source':
                    row['enemyAirPowerSource'] = 'other'
                elif change == 'mixed':
                    row['enemyAirPower'] = 154
                else:
                    del row['equipment'][0][change]
                before = copy.deepcopy(rows)
                with self.assertRaisesRegex(ValueError, '2061'):
                    builder.apply_air_reviews(rows)
                self.assertEqual(rows, before)


if __name__ == '__main__':
    unittest.main()
