"""아테나가 플러그인을 다루려고 헤르메스를 부르는 자리. 찾고 살피고 설치하는 일은 모두 헤르메스의 함수가 하고, 앱은 설치기를 따로 두지 않는다.

  list            설치된 플러그인과 그 안에 든 것을 JSON 한 줄로 적는다
  catalog         헤르메스가 모아 둔 플러그인 목록에서 찾기에 쓸 것만 적는다
  look <json>     설치하지 않고 받아 보아 무엇이 들었는지, 헤르메스의 검사에 무엇이 걸렸는지 적는다. {"id": 주소} 또는 {"name": 목록의 이름}
  serve ...       헤르메스의 설정 서버(hermes serve)를 켠다. 플러그인을 바꿀 때 엔진을 켜거나 새로 짓지 않는 것만 다르다
"""
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

CATALOG = ("name", "title", "description", "maintainer", "tier", "category", "platforms", "version", "repo", "known_issues", "capabilities")


def lacks(root: Path) -> list[str]:
    """엔진에 없어 켤 수 없게 하는 파이썬 부품. 살필 때와 켤 때 같은 것을 본다. 부품은 다 있어도 플러그인을 패키지로 설치해야 하면(build-system) 엔진을 새로 지어야 한다."""
    from pm.plugin_declarations import needs_workspace_member, read_python_declaration, unsatisfied_requirements

    declared = read_python_declaration(root)
    return (list(unsatisfied_requirements(declared)) or ["이 플러그인의 파이썬 패키지"]) if needs_workspace_member(declared) else []


def contents(root: Path) -> dict:
    """플러그인 폴더에 든 것. 안의 코드는 부르지 않고 적힌 글만 읽는다. 무엇을 돌리는지는 맨 위에 있는 파일의 이름(files)과 연결을 적은 글(mcp)로 앱이 정한다(hermes.cjs running)."""
    from hermes_cli.agent_plugins import load_agent_plugin
    from hermes_cli.plugin_capabilities import capability_disclosure
    from hermes_cli.plugins_cmd import _read_manifest

    root = root.resolve()
    files, mcp = sorted(p.name for p in root.iterdir()), root / "mcp.json"
    manifest = _read_manifest(root)
    names = lambda key: [str(x.get("name", "") if isinstance(x, dict) else x) for x in manifest.get(key) or []]
    out = {"files": files, "mcp": mcp.read_text("utf-8", "replace") if mcp.is_file() else "", "version": str(manifest.get("version") or ""), "description": str(manifest.get("description") or ""),
           "tools": names("provides_tools"), "hooks": names("provides_hooks") or names("hooks"), "middleware": names("provides_middleware"),
           "keys": names("requires_env"), "capabilities": capability_disclosure(manifest), "skills": [], "servers": [], "notes": []}
    if "plugin.json" in files:
        try:
            package = load_agent_plugin(root, root)
        except Exception as error:  # 헤르메스가 읽지 못하는 묶음이다. 까닭은 그대로 보인다
            out["notes"].append(str(error))
            return out
        out["skills"] = [s.name for s in package.skills]
        # 살필 때의 폴더는 곧 지울 임시 폴더라 그 자리를 보이지 않는다
        out["servers"] = [{"name": name, "run": " ".join([s["command"], *s["args"]]).replace(str(root), "(플러그인 폴더)") if s.get("command") else s.get("url", ""),
                           "missing": bool(s.get("command")) and shutil.which(s["command"]) is None} for name, s in package.mcp_servers.items()]
        # 묶음에는 키를 적는 자리가 따로 없고, 연결 설정에 ${이름}으로 적는다. PLUGIN_ROOT 같은 헤르메스의 자리는 이미 채워져 있다
        out["keys"] += sorted(set(re.findall(r"\$\{\s*(?:env:)?\s*([^}]+?)\s*\}", json.dumps(dict(package.mcp_servers)))))
        out["notes"] += [d.message for d in package.diagnostics]
    return out


def installed() -> list[dict]:
    from hermes_cli import plugins_cmd as pc
    from hermes_cli.plugins_cmd_catalog import catalog_install_record

    on, off, home, records, rows = pc._get_enabled_set(), pc._get_disabled_set(), pc._plugins_dir().resolve(), pc._read_install_metadata(), []
    for name, version, description, source, where, key in pc._discover_all_plugins():
        root = Path(where)
        if source == "bundled" or not root.is_dir() or home not in root.resolve().parents:
            continue
        record, catalog = records.get(root.name) or {}, catalog_install_record(root) or {}
        rows.append({**contents(root), "key": key, "name": name, "folder": root.name, "version": version or "", "description": description or "",
                     "on": pc._plugin_status(name, on, off, key=key, source=source, dir_path=where) == "enabled",
                     "source": record.get("source", ""), "sha": record.get("revision", ""), "catalog": catalog.get("catalog_name", "")})
    return rows


def catalog() -> list[dict]:
    from hermes_cli.plugins_cmd_catalog import installed_catalog_state

    return [{k: row.get(k) for k in CATALOG} for row in installed_catalog_state({})["entries"]]


def look(want: dict) -> dict:
    """헤르메스의 설치 창이 하는 살피기(plugins_cmd_inspect)와 같은 길로 받아, 설치할 때 하는 검사까지 미리 해 본다. 받은 것은 지운다."""
    from hermes_cli import plugins_cmd as pc, plugins_cmd_catalog as shelf
    from hermes_cli.plugins_install_scan import scan_plugin

    if not pc._resolve_git_executable():
        return {"error": "git"}
    identifier, revision, reviewed, names = want.get("id", ""), None, (), ()
    try:
        if want.get("name"):
            entry = shelf.get_live_catalog_entry(want["name"])
            if entry is None:
                return {"error": "gone"}
            identifier, revision, reviewed, names = entry.install_identifier, entry.sha or None, entry.reviewed_scan_findings, (entry.name,)
        url, subdir = pc._resolve_git_url(identifier)
        shelf.raise_if_removed(identifier, url, *names)
        with tempfile.TemporaryDirectory(prefix="athena-plugin-", ignore_cleanup_errors=True) as tmp:
            clone = Path(tmp) / "plugin"
            sha = pc._clone_plugin_repo(clone, url, revision, subdir)
            root = pc._resolve_subdir_within(clone, subdir) if subdir else clone
            manifest = pc._read_manifest(root)
            name = str(manifest.get("name") or (subdir.rstrip("/").rsplit("/", 1)[-1] if subdir else pc._repo_name_from_url(url)))
            if not pc._looks_like_plugin_dir(root):
                return {"error": "empty"}
            scan = scan_plugin(root, identifier, reviewed)
            return {**contents(root), "name": name, "sha": sha, "source": pc._canonical_source(url, subdir), "open": url.startswith(("http://", "file://")),
                    "needs": lacks(root), "verdict": scan.verdict,
                    "findings": [{k: getattr(f, k) for k in ("severity", "category", "file", "line", "description")} for f in scan.findings]}
    except (ValueError, OSError, pc.PluginOperationError) as error:
        return {"error": "failed", "why": str(error)}


def publish(extras=None, *, plugins=None, **_):
    """플러그인을 바꿀 때 헤르메스가 하는 '엔진 환경 새로 짓기'(pm sync_venv)의 자리. 짓지 않고 바꾼 것만 헤르메스의 방식으로 적는다.

    그대로 두면 켜거나 끌 때마다 수백 MB를 받아 새 환경을 만들고, 그 환경에는 앱이 쓰는 대화 기능(acp)이 없어 앱의 엔진이 켜지지 않는다.
    엔진에 없는 파이썬 부품이 필요한 플러그인은 켤 수 없다고 알린다. 이미 켜져 있던 것은 따지지 않아 다른 플러그인을 끄고 지울 수 있다.
    """
    from pm import install, paths
    from pm.plugin_inputs import Selection
    from pm.workspace import enabled_plugin_dirs
    from hermes_cli.runtime_state import recover_publication

    with install._venv_install_lock(patient=True):
        recover_publication(paths.repo_root())
        change = install._publication(plugins)
        if change is None:
            raise RuntimeError("Athena's engine is fixed: it cannot install Python packages")
        if isinstance(plugins, Selection):
            was = {p.resolve() for p in enabled_plugin_dirs()}
            fresh = [p for p in change.members if Path(p).resolve() not in was]
        else:
            fresh = [change.staged] if change.active else []
        needs = [need for p in fresh for need in lacks(Path(p))]
        if needs:
            raise RuntimeError(f"ATHENA_NEEDS {', '.join(needs)}")
        install._publish_unbuilt(change, "Athena keeps the bundled engine")


if __name__ == "__main__":
    if sys.argv[1] == "serve":
        import pm.client

        pm.client.sync_venv = publish
        from hermes_cli.main import main

        sys.exit(main())
    from hermes_cli.env_loader import load_hermes_dotenv

    load_hermes_dotenv()
    print(json.dumps({"list": installed, "catalog": catalog, "look": lambda: look(json.loads(sys.argv[2]))}[sys.argv[1]]()))
