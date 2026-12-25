"""플러그인을 살피는 글(hermes/athena-plugins.py). 헤르메스는 시험 환경에 없어 부르는 함수만 흉내 낸다."""
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest


@pytest.fixture
def plugins(monkeypatch):
    spec = importlib.util.spec_from_file_location("athena_plugins", Path(__file__).parents[1] / "hermes" / "athena-plugins.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setitem(sys.modules, "hermes_cli", SimpleNamespace())
    monkeypatch.setitem(sys.modules, "pm", SimpleNamespace())
    return module


@pytest.mark.parametrize("member, missing, want", [(False, (), []), (True, ("numpy>9",), ["numpy>9"]), (True, (), ["이 플러그인의 파이썬 패키지"])])
def test_켤_수_없는_플러그인은_살필_때도_설치할_수_없다고_한다(plugins, monkeypatch, member, missing, want):
    monkeypatch.setitem(sys.modules, "pm.plugin_declarations", SimpleNamespace(
        read_python_declaration=lambda root: root, needs_workspace_member=lambda declared: member, unsatisfied_requirements=lambda declared: missing))
    assert plugins.lacks(Path("a")) == want


def test_묶음의_명령에서_임시_폴더를_가리고_필요한_키를_찾는다(plugins, monkeypatch, tmp_path):
    root = tmp_path.resolve()
    (root / "plugin.json").write_text("{}", "utf-8")
    (root / "mcp.json").write_text('{"mcpServers": {}}', "utf-8")
    servers = {"안": {"command": "python3", "args": [f"{root}/server.py"], "env": {"TOKEN": "${NOTE_TOKEN}"}}, "밖": {"url": "https://a.kr/mcp", "headers": {"x": "${env:WEB_KEY}", "y": "${ OTHER-KEY }"}}}
    monkeypatch.setitem(sys.modules, "hermes_cli.agent_plugins", SimpleNamespace(load_agent_plugin=lambda *_: SimpleNamespace(skills=[], mcp_servers=servers, diagnostics=[])))
    monkeypatch.setitem(sys.modules, "hermes_cli.plugin_capabilities", SimpleNamespace(capability_disclosure=lambda manifest: {}))
    monkeypatch.setitem(sys.modules, "hermes_cli.plugins_cmd", SimpleNamespace(_read_manifest=lambda root: {}))
    got = plugins.contents(tmp_path)
    assert [s["run"] for s in got["servers"]] == ["python3 (플러그인 폴더)/server.py", "https://a.kr/mcp"]
    assert str(root) not in json.dumps(got, ensure_ascii=False)
    assert got["keys"] == ["NOTE_TOKEN", "OTHER-KEY", "WEB_KEY"] and got["mcp"] == '{"mcpServers": {}}'
