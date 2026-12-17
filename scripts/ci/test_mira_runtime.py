import copy
import importlib.util
from pathlib import Path
import os
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("runtime", Path(__file__).with_name("mira-runtime.py"))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class RuntimeIdentityTest(unittest.TestCase):
    def setUp(self):
        self.lock = runtime.lock()
        self.info = {"rime_version": "1.13.1", "lua_module": True, "lua_version": "Lua 5.4",
                     "mira_commit": self.lock["miraCommit"], "rime_commit": self.lock["runtimes"]["1.13.1"],
                     "rime_library": str(Path("runtime/lib/librime.so").resolve())}

    def test_actual_process_identity(self):
        runtime.validate_identity(self.info, "1.13.1", self.info["rime_library"], self.lock)
        for field, wrong in [("rime_version", "1.17.0"), ("lua_module", False), ("lua_version", "Lua 5.3"),
                             ("mira_commit", "0" * 40), ("rime_commit", "1" * 40),
                             ("rime_library", str(Path("system/librime.so").resolve()))]:
            with self.subTest(field=field), self.assertRaises(AssertionError):
                runtime.validate_identity({**self.info, field: wrong}, "1.13.1", self.info["rime_library"], self.lock)

    def test_pair_rejects_duplicate_core_and_missing_version(self):
        manifests = []
        for i, (version, commit) in enumerate(self.lock["runtimes"].items()):
            manifests.append({"version": version, "miraCommit": self.lock["miraCommit"],
                              "rimeCommit": commit, "luaCommit": self.lock["luaCommit"], "librarySha256": str(i) * 64,
                              "identity": {**self.info, "rime_version": version, "rime_commit": commit}})
        runtime.validate_pair(manifests)
        with self.assertRaises(AssertionError):
            runtime.validate_pair(manifests[:1])
        duplicate = copy.deepcopy(manifests)
        duplicate[1]["librarySha256"] = duplicate[0]["librarySha256"]
        with self.assertRaisesRegex(AssertionError, "Identical cores"):
            runtime.validate_pair(duplicate)

    def test_instrumentation_keeps_candidate_query_unchanged(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            (path / "src").mkdir()
            main = '#include "rime.h"\nint main(int argc, char *argv[]) {\n    argparse::ArgumentParser program(PROJECT_NAME, PROJECT_VERSION);\n}\n'
            (path / "src/main.cpp").write_text(main)
            (path / "src/meson.build").write_text("executable('mira', install: true, link_args: '-no-pie')")
            (path / "src/rime.cpp").write_text("candidate iterator; unchanged")
            runtime.instrument_mira(path, "1.13.1", self.lock)
            patched = (path / "src/main.cpp").read_text()
            self.assertIn('std::quoted(api->get_version())', patched)
            self.assertIn('lua_getglobal(state, "_VERSION")', patched)
            self.assertIn('std::quoted(lua_version)', patched)
            self.assertNotIn('std::quoted(LUA_VERSION)', patched)
            self.assertIn('api->find_module("lua")', patched)
            self.assertIn('dlsym(RTLD_DEFAULT, "rime_get_api")', patched)
            self.assertIn('dladdr(entry, &loaded)', patched)
            self.assertIn('"{\\"rime_version\\":"', patched)
            self.assertEqual((path / "src/rime.cpp").read_text(), "candidate iterator; unchanged")
            self.assertIn("'$ORIGIN/lib'", (path / "src/meson.build").read_text())
            with self.assertRaises(AssertionError):
                runtime.instrument_mira(path, "1.13.1", self.lock)

    def test_build_and_execution_refused_outside_linux_actions(self):
        with patch.object(runtime, "run") as execute:
            for environment, system in [({}, "Linux"), ({"GITHUB_ACTIONS": "true"}, "Windows")]:
                with patch.dict(os.environ, environment, clear=True), patch.object(runtime.platform, "system", return_value=system):
                    for action in (runtime.build, runtime.verify):
                        with self.subTest(action=action.__name__, system=system), self.assertRaisesRegex(RuntimeError, "Linux GitHub Actions"):
                            action("1.13.1", Path("this-path-must-not-be-touched"))
            execute.assert_not_called()


if __name__ == "__main__":
    unittest.main()
