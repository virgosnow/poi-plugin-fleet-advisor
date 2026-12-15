"""Offline checks for reviewed encounter generation; no external Wiki cache required."""
import contextlib
import importlib.util
import io
import json
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('update_encounters', ROOT / 'tools/data/update-encounters.py')
gate = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(gate)
parser = gate.load_tool('parse-wiki-encounters')


def reviewed(area):
    return json.loads((ROOT / 'data/sortie/encounters' / f'{area}.json').read_text(encoding='utf-8'))


def rows(doc, node):
    return doc['nodes'][node]['phases']['base']['patterns']


def wiki_input(area):
    """Undo just the known decisions, so an exact comparison also covers unrelated fields."""
    doc = reviewed(area)
    if area == '7-4':
        rows(doc, 'E')[0]['airSupremacy'] = 343
        p = rows(doc, 'P')[5]
        p['airSuperiority'] = 234
        del p['airSource']
        for node, power, sup, max_air in [('P', 154, 231, 462), ('M', 366, 549, 1098)]:
            r = rows(doc, node)[4]
            r.update(enemyAirPower=power, airSuperiority=sup, airSupremacy=max_air, airStatus='verified')
            del r['airPowerEstimated']
    elif area == '7-5':
        r = rows(doc, 'R')[3]
        r['airSuperiority'] = 394
        del r['airSuperioritySourceNote']
    elif area == '6-4':
        rows(doc, 'H')[0].update(formation=['単縦'], formationStatus='verified', airStatus='absent',
                                 enemyAirPower=None, airSuperiority=None, airSupremacy=None)
        del rows(doc, 'K')[5:]
        doc['apiIdBackfill']['resolved'] = 299
    elif area == '5-6':
        r = rows(doc, 'K1')[2]
        r.update(formation=['輪形'], formationStatus='inherited')
        r['enemyShips'][1] = dict(name='軽母ヌ級flagship(C)(艦載機赤)', apiId=1764,
                                  wikiTarget='軽母ヌ級flagship#c', apiIdStatus='verified(wikiTarget)',
                                  raw='[[軽母ヌ級flagship(C)(艦載機赤)>軽母ヌ級flagship#c]]')
    doc['validation'] = parser.validate_nodes(doc['nodes'])
    return doc


class ReviewTest(unittest.TestCase):
    def test_rebuild_matches_reviewed_rows_and_replays_without_changes(self):
        for area in ('7-4', '7-5', '5-6', '6-4', '2-5', '1-1'):
            with self.subTest(area=area):
                doc = wiki_input(area)
                expected = reviewed(area)
                for _ in range(2):
                    gate.apply_reviewed(doc)
                    self.assertEqual(doc, expected)
        self.assertEqual(reviewed('6-4')['apiIdBackfill']['resolved'], 311)

    def test_superseded_160_is_an_explicit_input_not_an_arbitrary_old_value(self):
        doc = wiki_input('7-4')
        p = rows(doc, 'P')[4]
        p.update(enemyAirPower=160, airSuperiority=240, airSupremacy=480,
                 airSource='https://m.kcwiki.cn/wiki/7-4')
        gate.apply_reviewed(doc)
        self.assertEqual(doc, reviewed('7-4'))

    def test_rejects_source_drift_including_mixed_or_partially_repaired_states(self):
        for area, node, index, change in [
            ('7-4', 'P', 4, {'airSuperiority': 240}), ('7-4', 'M', 4, {'finalForm': None}),
            ('7-4', 'P', 5, {'airSuperiority': 235}), ('7-4', 'E', 0, {'airSupremacy': 342}),
            ('7-5', 'R', 3, {'enemyAirPower': 263}), ('5-6', 'K1', 2, {'formation': ['複縦']}),
            ('6-4', 'H', 0, {'enemyAirPower': 0}), ('6-4', 'H', 4, {'availability': 'afterClear'}),
            ('2-5', 'C', 0, {'enemyAirPower': 23}),
        ]:
            with self.subTest(area=area, node=node, change=change):
                doc = wiki_input(area)
                rows(doc, node)[index].update(change)
                with self.assertRaisesRegex(ValueError, area):
                    gate.apply_reviewed(doc)

    def test_checks_order_node_phase_and_unique_pattern(self):
        for area, node, index in [('7-4', 'P', 4), ('6-4', 'K', 1), ('6-4', 'J', 3),
                                  ('5-6', 'K1', 2), ('2-5', 'L', 0)]:
            doc = wiki_input(area)
            rows(doc, node)[index]['enemyShips'].reverse()
            with self.assertRaisesRegex(ValueError, area):
                gate.apply_reviewed(doc)
        doc = wiki_input('7-4')
        phases = doc['nodes']['M']['phases']
        phases['afterClear'] = phases.pop('base')
        with self.assertRaisesRegex(ValueError, 'M/base'):
            gate.apply_reviewed(doc)
        doc = wiki_input('6-4')
        rows(doc, 'H').append(deepcopy(rows(doc, 'H')[0]))
        with self.assertRaisesRegex(ValueError, 'H/base#1'):
            gate.apply_reviewed(doc)
        doc = wiki_input('2-5')
        doc['crossCheck']['nodes']['L']['kcwikiVariants'][0]['air'] = 53
        with self.assertRaisesRegex(ValueError, 'kcwiki'):
            gate.apply_reviewed(doc)

    def test_observed_patterns_have_no_guessed_stage_and_never_overwrite_wiki_slots(self):
        doc = wiki_input('6-4')
        gate.apply_reviewed(doc)
        for i in (5, 6):
            row = rows(doc, 'K')[i]
            self.assertTrue(row['stageUncertain'])
            self.assertIsNone(row['finalForm'])
            self.assertIsNone(row['availability'])
            self.assertTrue(all(s['apiIdStatus'] == 'verified(kcnav)' for s in row['enemyShips']))
            conflict = deepcopy(doc)
            rows(conflict, 'K')[i]['rowRef'] = 48
            with self.assertRaisesRegex(ValueError, 'K/base'):
                gate.apply_reviewed(conflict)
        rows(doc, 'K')[2]['enemyShips'] = deepcopy(rows(doc, 'K')[6]['enemyShips'])
        with self.assertRaisesRegex(ValueError, 'already present'):
            gate.apply_reviewed(doc)

    def test_legacy_compound_conflict_requires_exact_remaining_values(self):
        entries = gate.load_ledger_entries()
        conflict = {'wikiwikiPattern': 5, 'fieldConflicts': [{'field': 'exp', 'wikiwiki': 220, 'kcwiki': 210}]}
        self.assertIn(gate.field_key(entries, '6-4', 'A', conflict), entries)
        conflict['fieldConflicts'][0]['kcwiki'] += 1
        self.assertNotIn(gate.field_key(entries, '6-4', 'A', conflict), entries)


class StagedGenerationTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.maps = self.base / 'encounters'
        self.maps.mkdir()
        self.ledger = self.base / 'ledger.json'
        self.report = self.base / 'report.md'
        self.ledger.write_text('{"entries": []}', encoding='utf-8')
        self.report.write_text('old', encoding='utf-8')
        self.inputs = self.base / 'inputs'
        self.inputs.mkdir()
        self.routes = self.base / 'routes'
        self.routes.mkdir()
        self.banner = self.inputs / 'banner.json'
        self.banner.write_text('{"url":"banner","rawSource":""}', encoding='utf-8')
        load = gate.load_tool

        def isolated(script):
            module = load(script)
            module.STAGED, module.ROUTES, module.BANNER = self.inputs, self.routes, self.banner
            return module

        p = patch.multiple(gate, ENCOUNTERS=self.maps, LEDGER=self.ledger, REPORT=self.report, load_tool=isolated)
        p.start()
        self.addCleanup(p.stop)
        for area in ('1-1', '5-6'):
            (self.maps / f'{area}.json').write_text('old', encoding='utf-8')
            (self.routes / f'{area}.json').write_text('{"bossNodes":["K1"]}', encoding='utf-8')
            data = dict(rawSource='', url='test', sha256='test', retrievedAt='now', sourceUrl='test')
            (self.inputs / f'{area}.kcwiki.json').write_text(json.dumps(data), encoding='utf-8')
            fold = '|~出現場所|~パターン|~EXP|~出現艦船|~陣形|~敵制空値|~優勢|~確保|\n'
            for i, r in enumerate(rows(wiki_input('5-6'), 'K1')[1:3]):
                ships = '、'.join(s['raw'] for s in r['enemyShips'])
                fold += f"|{'~' if i else 'K1：敵'}|パターン{i+2}||{ships}|{'~' if i else '輪形'}|"
                fold += f"{r['enemyAirPower']}|{r['airSuperiority']}|{r['airSupremacy']}|\n"
            data['folds'] = {'敵編成': {'section': fold, 'sha256': 'test'}}
            (self.inputs / f'{area}.json').write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')

    def generate(self):
        with contextlib.redirect_stdout(io.StringIO()):
            return gate.generate(['1-1', '5-6'], sync=True)

    def assert_not_published(self):
        self.assertEqual(self.ledger.read_text(encoding='utf-8'), '{"entries": []}')
        for path in (self.report, self.maps / '1-1.json', self.maps / '5-6.json'):
            self.assertEqual(path.read_text(encoding='utf-8'), 'old')

    def test_tools_write_only_staged_outputs_and_publish_after_review(self):
        failures, _ = self.generate()
        self.assertFalse(failures)
        for area, ship in [('1-1', 1764), ('5-6', 1762)]:
            doc = json.loads((self.maps / f'{area}.json').read_text(encoding='utf-8'))
            self.assertEqual(rows(doc, 'K1')[1]['enemyShips'][1]['apiId'], ship)
        self.assertIn('5-6', self.report.read_text(encoding='utf-8'))

    def test_late_source_drift_leaves_entire_batch_untouched(self):
        path = self.inputs / '5-6.json'
        path.write_text(path.read_text(encoding='utf-8').replace('|177|266|531|', '|179|269|537|'), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '5-6 K1'):
            self.generate()
        self.assert_not_published()

    def test_gate_failure_does_not_publish_even_with_pending_ledger_sync(self):
        (self.routes / '5-6.json').write_text('{"bossNodes":["Z"]}', encoding='utf-8')
        failures, pending = self.generate()
        self.assertTrue(failures)
        self.assertTrue(pending)
        self.assert_not_published()
