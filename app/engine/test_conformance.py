"""npm test에서도 다른 가리개와 같은 절차로 참조 구현을 시험한다."""
from pathlib import Path
import subprocess
import sys


def test_가리기_규격_적합성(tmp_path):
    here = Path(__file__).resolve().parent
    runner = here.parents[1] / "aegis/conformance/run.py"
    subprocess.run([sys.executable, "-X", "utf8", str(runner), "--protocol", "0.3", "--no-extensions",
                    "--", sys.executable, "-B",
                    str(here / "guard.py"), "--home", str(tmp_path)], check=True, timeout=180)


def test_글_전용_가리개_규격_적합성(tmp_path):
    # RPP.md 맞는지 보는 법. 시험기와 예제 모두 외부 꾸러미 없이 돈다.
    aegis = Path(__file__).resolve().parents[2] / "aegis"
    subprocess.run([sys.executable, "-B", "-S", "-X", "utf8", str(aegis / "conformance/run.py"),
                    "--", sys.executable, "-B", "-S", str(aegis / "examples/text_guard.py"),
                    "--home", str(tmp_path)], check=True, timeout=180)
