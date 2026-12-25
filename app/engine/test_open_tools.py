"""엔진의 기본 도구가 app/tests/engine-tools.json의 표와 같은지 진짜 헤르메스에 묻는다. 엔진 판을 올릴 때 돌린다.

HERMES_SOURCE=<헤르메스 Git 폴더> HERMES_PYTHON=<그 부품을 깐 파이썬> uv run --directory app/engine python -m pytest -q test_open_tools.py
"""
import json
import os
import subprocess
from pathlib import Path

import pytest

ASK = """
import json, sys
sys.path.insert(0, sys.argv[1])
from tools.toolsets import _get_platform_tools, resolve_toolset
print(json.dumps(sorted({tool for name in _get_platform_tools({}, "cli") for tool in resolve_toolset(name)})))
"""


@pytest.mark.skipif(not (os.environ.get("HERMES_SOURCE") and os.environ.get("HERMES_PYTHON")), reason="헤르메스 소스와 파이썬이 있어야 한다")
def test_엔진의_기본_도구가_정해_둔_표와_같다(tmp_path):
    source = os.environ["HERMES_SOURCE"]
    out = subprocess.run([os.environ["HERMES_PYTHON"], "-B", "-c", ASK, source], capture_output=True, text=True, encoding="utf-8", check=True,
                         env={**os.environ, "HERMES_HOME": str(tmp_path), "HERMES_DISABLE_LAZY_INSTALLS": "1"})
    table = json.loads((Path(__file__).parents[1] / "tests" / "engine-tools.json").read_text(encoding="utf-8"))["tools"]
    assert json.loads(out.stdout.splitlines()[-1]) == sorted(table)
