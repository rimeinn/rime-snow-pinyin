"""隔离测试发布控制流；不调用真实 Git、不写报告。"""
import ast
from pathlib import Path
from types import SimpleNamespace
import unittest

source = Path(__file__).with_name("finalize-ckt-bench.py")
tree = ast.parse(source.read_text(encoding="utf-8"))
publish_node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "publish")

class PublishTests(unittest.TestCase):
    def prepare(self, changes="docs/long-corpus-current.md", staged="", branch="main", remote_head="abc", enabled=True):
        self.commands = []
        def git(*args):
            if args == ("branch", "--show-current"): return branch
            if args == ("diff", "--cached", "--name-only"): return staged
            if "--others" in args: return ""
            if "--name-only" in args: return changes
            if args == ("rev-parse", "HEAD"): return "abc"
            if args[0] == "ls-remote": return remote_head + "\trefs/heads/main"
            raise AssertionError(args)
        env = {"git": git, "run": lambda *a: self.commands.append(a), "state": lambda *a, **kw: None, "args": SimpleNamespace(publish=enabled), "remotes": ["github", "gitee"]}
        exec(compile(ast.Module(body=[publish_node], type_ignores=[]), str(source), "exec"), env)
        return lambda: env["publish"]("test", lambda p: p == "docs/long-corpus-current.md")

    def test_unrelated_edits_block_before_mutation(self):
        action = self.prepare(changes="snow_landao.schema.yaml")
        with self.assertRaises(AssertionError): action()
        self.assertEqual(self.commands, [])

    def test_staged_edits_block(self):
        action = self.prepare(staged="other.txt")
        with self.assertRaises(AssertionError): action()
        self.assertEqual(self.commands, [])

    def test_branch_change_blocks(self):
        action = self.prepare(branch="other")
        with self.assertRaises(AssertionError): action()
        self.assertEqual(self.commands, [])

    def test_review_only_never_commits(self):
        self.assertFalse(self.prepare(enabled=False)())
        self.assertEqual(self.commands, [("git", "diff", "--check")])

    def test_publish_exact_paths_and_remote_verification(self):
        self.assertTrue(self.prepare()())
        self.assertEqual(self.commands, [("git", "diff", "--check"), ("git", "swap", "auto"), ("git", "add", "--", "docs/long-corpus-current.md"), ("git", "commit", "-m", "test"), ("git", "swap", "auto"), ("git", "push", "origin", "main")])

    def test_remote_mismatch_fails(self):
        action = self.prepare(remote_head="different")
        with self.assertRaises(AssertionError): action()

    def test_no_changes_still_verifies_push(self):
        self.assertTrue(self.prepare(changes="")())
        self.assertFalse(any(c[:2] == ("git", "commit") for c in self.commands))

if __name__ == "__main__":
    unittest.main()
