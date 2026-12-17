"""Build/verify Actions-only Mira against pinned, independently identified cores.

No source or binary is fetched or executed when importing this module for tests.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[2]


def require_ci_runtime():
    if os.environ.get("GITHUB_ACTIONS") != "true" or platform.system() != "Linux":
        raise RuntimeError("Build and execute Mira only in Linux GitHub Actions; local identity/unit checks remain available")


def run(args, **kwargs):
    print("+", " ".join(map(str, args)), flush=True)
    return subprocess.run(list(map(str, args)), check=True, text=True, **kwargs)


def digest(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def lock():
    data = json.loads((ROOT / "config/mira-runtimes.json").read_text())
    assert data["luaVersion"] == "5.4"
    for commit in [data["miraCommit"], data["luaCommit"], *data["runtimes"].values()]:
        assert re.fullmatch("[0-9a-f]{40}", commit), commit
    return data


def validate_identity(info, version, library, config):
    assert info["rime_version"] == version, f"Wrong loaded librime: {info}"
    assert info["lua_module"] is True, "librime-lua module not registered"
    assert info["lua_version"] == "Lua " + config["luaVersion"], info
    assert info["mira_commit"] == config["miraCommit"], info
    assert info["rime_commit"] == config["runtimes"][version], info
    assert Path(info["rime_library"]).resolve() == Path(library).resolve(), info


def validate_pair(manifests):
    expected = lock()
    assert len(manifests) == len(expected["runtimes"]), "Incomplete runtime matrix"
    assert {m["version"] for m in manifests} == set(expected["runtimes"])
    assert len({m["librarySha256"] for m in manifests}) == len(manifests), "Identical cores"
    for m in manifests:
        validate_identity(m["identity"], m["version"], m["identity"]["rime_library"], expected)
        assert m["rimeCommit"] == expected["runtimes"][m["version"]]
        assert m["miraCommit"] == expected["miraCommit"]
        assert m["luaCommit"] == expected["luaCommit"]


def checkout(repository, commit, dest):
    assert not dest.exists(), f"Build source already exists: {dest}"
    run(["git", "init", dest])
    run(["git", "-C", dest, "remote", "add", "origin", "https://github.com/" + repository + ".git"])
    run(["git", "-C", dest, "fetch", "--depth=1", "origin", commit])
    run(["git", "-C", dest, "checkout", "--detach", "FETCH_HEAD"])
    actual = run(["git", "-C", dest, "rev-parse", "HEAD"], capture_output=True).stdout.strip()
    assert actual == commit, (repository, actual, commit)


def instrument_mira(mira, version, config):
    main = mira / "src/main.cpp"
    source = main.read_text()
    assert '"--runtime-info"' not in source, "Mira already instrumented"
    marker = "    argparse::ArgumentParser program(PROJECT_NAME, PROJECT_VERSION);"
    assert source.count(marker) == 1, "Pinned Mira main changed"
    # Actual version/module/library are read from this very process, before any spec.
    probe = '''    if (argc == 2 && std::string(argv[1]) == "--runtime-info") {
        auto* api = rime_get_api();
        Dl_info loaded{};
        void* entry = dlsym(RTLD_DEFAULT, "rime_get_api");
        if (!api || !api->get_version || !entry || !dladdr(entry, &loaded)) return 2;
        const bool lua = api->find_module && api->find_module("lua");
        lua_State* state = luaL_newstate();
        if (!state) return 4;
        luaL_openlibs(state);
        lua_getglobal(state, "_VERSION");
        const char* lua_version = lua_tostring(state, -1);
        if (!lua_version) { lua_close(state); return 4; }
        std::cout << "{\\"rime_version\\":" << std::quoted(api->get_version())
                  << ",\\"lua_version\\":" << std::quoted(lua_version)
                  << ",\\"lua_module\\":" << (lua ? "true" : "false")
                  << ",\\"rime_library\\":" << std::quoted(loaded.dli_fname)
                  << ",\\"mira_commit\\":\\"MIRA_COMMIT\\""
                  << ",\\"rime_commit\\":\\"RIME_COMMIT\\"}\\n";
        lua_close(state);
        return lua ? 0 : 3;
    }
'''.replace("MIRA_COMMIT", config["miraCommit"]).replace("RIME_COMMIT", config["runtimes"][version])
    main.write_text('#include <dlfcn.h>\n#include <iomanip>\n' + source.replace(marker, probe + marker))
    meson = mira / "src/meson.build"
    source = meson.read_text()
    assert source.count("install: true,") == 1
    meson.write_text(source.replace("install: true,", "install: true,\n           install_rpath: '$ORIGIN/lib',"))


def build(version, dest):
    require_ci_runtime()
    config = lock()
    assert version in config["runtimes"]
    assert not dest.exists(), f"Refusing to overwrite runtime: {dest}"
    work = dest.parent / (dest.name + "-build")
    work.mkdir(parents=True, exist_ok=False)
    rime, mira, prefix = work / "librime", work / "mira", work / "stage"
    checkout("rime/librime", config["runtimes"][version], rime)
    checkout("hchunhui/librime-lua", config["luaCommit"], rime / "plugins/lua")
    checkout("rimeinn/mira", config["miraCommit"], mira)
    cmake = work / "rime-build"
    run(["cmake", "-S", rime, "-B", cmake, "-G", "Ninja", "-DCMAKE_BUILD_TYPE=Release",
         "-DCMAKE_INSTALL_PREFIX=" + str(prefix), "-DCMAKE_INSTALL_LIBDIR=lib", "-DBUILD_TEST=OFF",
         "-DBUILD_MERGED_PLUGINS=ON", "-DENABLE_EXTERNAL_PLUGINS=OFF", "-DLUA_VERSION=lua5.4"])
    run(["cmake", "--build", cmake, "--parallel", "2"])
    run(["cmake", "--install", cmake])
    instrument_mira(mira, version, config)
    env = {**os.environ, "PKG_CONFIG_PATH": str(prefix / "lib/pkgconfig")}
    found = run(["pkg-config", "--modversion", "rime"], env=env, capture_output=True).stdout.strip()
    assert found == version, f"pkg-config selected {found}, expected {version}"
    run(["meson", "setup", work / "mira-build", mira, "--buildtype=release", "--prefix=" + str(prefix)], env=env)
    run(["meson", "compile", "-C", work / "mira-build", "-j", "2"], env=env)
    run(["meson", "install", "-C", work / "mira-build"], env=env)
    dest.mkdir()
    shutil.copy2(prefix / "bin/mira", dest / "mira")
    shutil.copytree(prefix / "lib", dest / "lib", symlinks=True)
    # Keep manifests compact; only the real libraries and executable form the runtime.
    verify(version, dest, create=True)


def verify(version, dest, create=False):
    require_ci_runtime()
    config = lock()
    binary = dest / "mira"
    binary.chmod(0o755)
    info = json.loads(run([binary, "--runtime-info"], capture_output=True).stdout)
    library = Path(info["rime_library"]).resolve()
    assert library.is_relative_to((dest / "lib").resolve()), f"Loaded external librime: {library}"
    validate_identity(info, version, library, config)
    manifest = dict(version=version, miraCommit=config["miraCommit"], rimeCommit=config["runtimes"][version],
                    luaCommit=config["luaCommit"], binarySha256=digest(binary), librarySha256=digest(library), identity=info)
    path = dest / "manifest.json"
    if create:
        path.write_text(json.dumps(manifest, indent=2) + "\n")
    else:
        previous = json.loads(path.read_text())
        # A cache restored in another workspace has a different absolute load path.
        previous["identity"]["rime_library"] = info["rime_library"]
        assert previous == manifest, "Runtime cache integrity/provenance mismatch"
        path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest, indent=2))
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["build", "verify", "compare"])
    parser.add_argument("--version", choices=list(lock()["runtimes"]))
    parser.add_argument("paths", nargs="+", type=Path)
    args = parser.parse_args()
    if args.command == "compare":
        validate_pair([json.loads(p.read_text()) for path in args.paths for p in path.rglob("manifest.json")])
        print("Verified distinct librime versions, commits and library hashes")
    else:
        assert args.version and len(args.paths) == 1
        (build if args.command == "build" else verify)(args.version, args.paths[0].resolve())
