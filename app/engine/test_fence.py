"""울타리(fence.py)는 파이썬이 찾는 자리를 바꾸지 않고, 정한 자리 밖의 파일만 막는다. hwpx-school이 없어도 본다."""
import json
import subprocess
import sys
from pathlib import Path

import pytest

FENCE = Path(__file__).with_name("fence.py")


def run(folder, code, *before, fenced=True):
    engine = folder / "엔진" / "exam"
    engine.mkdir(parents=True, exist_ok=True)
    (folder / "임시").mkdir(exist_ok=True); (folder / "일").mkdir(exist_ok=True)
    more = [str(FENCE), str(folder / "임시"), str(folder / "일")] if fenced else []
    return subprocess.run([sys.executable, "-X", "utf8", *before, *more, "-c", code, "가"], cwd=engine, capture_output=True, encoding="utf-8", timeout=60)


@pytest.mark.parametrize("before", [[], ["-P"]])  # 설치판의 파이썬(_pth)은 -P로 켠 것과 같다
def test_부품을_찾는_자리와_인자가_울타리가_없을_때와_같다(tmp_path, before):
    code = "import json, sys; print(json.dumps([sys.path, sys.argv]))"
    assert json.loads(run(tmp_path, code, *before).stdout) == json.loads(run(tmp_path, code, *before, fenced=False).stdout)


def test_일_폴더와_임시_자리와_한글의_잠금_파일_자리만_연다(tmp_path, monkeypatch):
    local = tmp_path / "Local"
    local.mkdir()
    monkeypatch.setenv("LOCALAPPDATA", str(local))
    inside = f"import os, tempfile; open({str(tmp_path / '일' / 'a')!r}, 'w').close(); tempfile.mkstemp(); os.makedirs({str(local / 'hwpx-automation')!r}); import sqlite3, zoneinfo"
    assert (done := run(tmp_path, inside)).returncode == 0, done.stderr
    (tmp_path / "밖").write_text("비밀", encoding="utf-8")
    for code in (f"open({str(tmp_path / '밖')!r})", "open('../../밖')", f"import os; os.remove({str(tmp_path / '밖')!r})", f"import shutil; shutil.copy2({str(tmp_path / '밖')!r}, {str(tmp_path / '일' / 'b')!r})"):
        assert "이 일의 폴더 밖의 파일" in run(tmp_path, code).stderr
    assert (tmp_path / "밖").exists()
