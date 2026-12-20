"""python -m unittest discover scripts"""
import copy
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import build_set_data as b
import update_live_set as u

ENTRY = {'apiName': 'DA_19_Ahri', 'name': 'Ahri', 'cost': 4, 'traits': [], 'icon': 'x.png', 'iconSource': 'https://a/1'}
SET = {'id': '19', 'partial': True, 'source': {'patch': '1'}, **{k: [dict(ENTRY) for _ in range(20)] for k in u.KINDS}}


class AugmentTierTest(unittest.TestCase):
    def test_every_way_a_tier_is_written(self):
        for icon, tier in [('Flexible_II.tex', 2), ('Hexcore/PortableForge2.tex', 2), ('Backfoot-III-B.TFT_Set6_Stage2.dds', 3),
                           ('Tiniest-TitanIII.tex', 3), ('RichGetRicher3.tex', 3), ('TFT8_Senna.TFT_Set8.dds', None)]:
            self.assertEqual(b.augment_tier({'icon': icon}), tier, icon)

    def test_the_tag_wins_over_the_icon(self):
        self.assertEqual(b.augment_tier({'icon': 'DeadlierBlades_II.tex', 'tags': ['{cf1fd3af}', '{00000000}']}), 3)


class TextTest(unittest.TestCase):
    def test_a_picture_is_named_only_when_the_text_does_not(self):
        for raw, text in [('gain 20% %i:scaleDA%.', 'gain 20% Damage Amp.'),
                          ('(2) 10&nbsp;%i:scaleAD%%i:scaleAP%<br>(4) 20', '(2) 10 Attack Damage & Ability Power\n(4) 20'),
                          ('gain 20% %i:scaleAD% Attack Damage', 'gain 20% Attack Damage'),
                          ('deal 330 (%i:scaleAD%%i:scaleAP%) damage', 'deal 330 damage')]:
            self.assertEqual(b.clean(raw), text)
        self.assertEqual(b.clean('heals 170/190/220 %i:scaleHealth%.', icon_names=False), 'heals 170/190/220.')

    def test_text_that_was_never_written(self):
        self.assertFalse(b.good_name('TFT6_Augment_Overclock_Name'))
        self.assertEqual(b.clean('TFT15_HiddenTech_ShopData_Description'), '')

    def test_same_item_spelled_twice(self):
        item = {'apiName': 'a', 'desc': 'x', 'category': 'combined', 'composition': ['S', 'S']}
        names = ["Tactician's Crown", 'Tacticians Crown', 'Buckshot', 'Buckshot+']
        self.assertEqual(len(b.tidy_items([{**item, 'name': n} for n in names])), 3)


class UpdateTest(unittest.TestCase):
    def test_set_number(self):
        self.assertEqual(b.set_number(['DA_19_Ahri', 'DA_Akali_TrueDamage19', 'DA_18_Old']), 19)
        with self.assertRaises(RuntimeError):
            b.set_number(['Ahri'])

    def test_problems(self):
        new = copy.deepcopy(SET)
        self.assertEqual(u.problems(SET, new), [])
        new['champions'] = new['champions'][:10]
        for e in new['items'][:5]:
            e['icon'] = None
        self.assertEqual(len(u.problems(SET, new)), 2)

    def run_main(self, new, newest=19):
        """Run main() on a scratch folder, with `new` as the freshly built set. Returns outputs and the file left."""
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            (out / 'sets').mkdir()
            path = out / 'sets' / '19.json'
            for f in (path, out / 'sets' / 'index.json', out / 'highroll.json'):
                f.write_text(json.dumps(SET), encoding='utf-8')
            results = {}
            with mock.patch.object(b, 'OUT', out), mock.patch.object(b, 'newest_ddragon', lambda: 'v'), \
                    mock.patch.object(b, 'ddragon_champions', lambda v: [f'DA_{newest}_Ahri']), \
                    mock.patch.object(u, 'SETS', [{'id': '19', 'set': 19, 'live': True}]), \
                    mock.patch.object(b, 'build', lambda only: path.write_text(json.dumps(new), encoding='utf-8')), \
                    mock.patch.object(u, 'output', lambda **v: results.update(v)):
                u.main()
            return results, json.loads(path.read_text(encoding='utf-8'))

    def test_patch_number_alone_is_not_a_change(self):
        new = copy.deepcopy(SET)
        new['source']['patch'] = '2'
        new['champions'][0]['iconSource'] = 'https://a/2'
        results, left = self.run_main(new)
        self.assertEqual((results['changed'], left), ('false', SET))

    def test_real_change(self):
        new = copy.deepcopy(SET)
        new['champions'][0]['cost'] = 5
        results, left = self.run_main(new)
        self.assertEqual((results['changed'], results['title'], left), ('true', '', new))

    def test_full_data_is_announced(self):
        results, _ = self.run_main({**SET, 'partial': False})
        self.assertEqual(results['changed'], 'true')
        self.assertIn('Full data', results['title'])

    def test_broken_data_stops_the_run(self):
        with self.assertRaises(SystemExit):
            self.run_main({**SET, 'champions': []})

    def test_new_set_leaves_the_old_one_alone(self):
        results, left = self.run_main({}, newest=20)
        self.assertEqual((results['changed'], results['title'], left), ('false', 'New TFT set: Set 20', SET))


if __name__ == '__main__':
    unittest.main()
