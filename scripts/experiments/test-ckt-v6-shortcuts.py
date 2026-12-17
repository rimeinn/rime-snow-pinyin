"""Regression tests for shortcut-family ambiguities found in production routes."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("audit",Path(__file__).with_name("audit-ckt-v6-shortcuts.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class RouteTest(unittest.TestCase):
    def family(self, word, code, source="普通码", group="21x26"):
        return audit.observed_family(group,word,dict(rawCode=code,source=source,keyCost=len(code)))

    def test_vowel_final_is_not_automatically_shape_auxiliary(self):
        self.assertEqual(audit.fixed_family("给","gi","aeuio"),"声韵固顶单字")
        self.assertEqual(audit.fixed_family("给","gi","avuio"),"声辅单字")

    def test_sbs_by_output_length(self):
        self.assertEqual(self.family("输入法","vuf"),"声辅声三字及补辅")
        self.assertEqual(self.family("输入法","vufeoa"),"声辅声三字及补辅")
        self.assertEqual(self.family("人工智能","resnia"),"声辅声声四字及补辅")
        self.assertEqual(self.family("测试","vuf"),"声韵声二字")
        self.assertIsNone(self.family("输入法","vufeoaa"))

    def test_vacant_pair_and_ambiguous_third_pair(self):
        self.assertEqual(self.family("不到","bdeuea"),"声声空桶二字及补辅")
        self.assertEqual(self.family("房地产","fdx"),"三声简拼")
        self.assertIn("待细分",self.family("房地产","fdxe"))

    def test_connector_is_not_long_initial_continuation(self):
        self.assertEqual(self.family("网上","jn]","大写连接"),"右括号单字连接")
        self.assertEqual(self.family("版权所有","bequaWu","大写连接"),"大写连接")
        self.assertEqual(self.family("科学发展观","kyfsG"),"长词显式大写续写")
        self.assertEqual(self.family("科学发展观","kyfs"),"长词声母截短")
        self.assertIsNone(self.family("科学发展观","vufG"))
        self.assertIsNone(self.family("输入法","vuf",group="21x21"))


if __name__ == "__main__":
    unittest.main()
