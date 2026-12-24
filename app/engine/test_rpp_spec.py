"""RPP.md 표, 배포 사본, 실제 initialize 답을 서로 견준다."""
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
SPEC = ROOT / "aegis/spec/0.3"
RPP = json.loads((SPEC / "protocol.json").read_text(encoding="utf-8"))
DOC = (ROOT / "docs/RPP.md").read_text(encoding="utf-8")


def table(title):
    rows = DOC.split(f"| {title} |", 1)[1].split("\n\n", 1)[0].splitlines()[2:]
    return [[cell.strip() for cell in row.split("|")[1:-1]] for row in rows]


def test_핵심과_선택_메서드와_인자():
    # RPP.md 핵심·선택 기능 표. 'A·B의 x·y'는 인자, 나머지 코드 표기는 메서드다.
    core = [row[0].strip("`") for row in table("메서드")]
    assert sorted(core) == sorted(RPP["core"])
    methods = {name: None for name in core}
    fields = {}
    features = table("기능")
    assert sorted(name.strip("`") for name, _ in features) == sorted(RPP["features"])
    fields_init = RPP["methods"]["initialize"]["result"]["properties"]
    assert sorted(fields_init["features"]["items"]["enum"]) == sorted(RPP["features"])
    group = r"`[^`]+`(?:·`[^`]+`)*"
    for feature, desc in features:
        feature = feature.strip("`")
        for owners, args in re.findall(f"({group})의 ({group})", desc):
            for method in owners.strip("`").split("`·`"):
                for arg in args.strip("`").split("`·`"):
                    fields[method, arg] = feature
        rest = re.sub(f"{group}의 {group}", "", desc.split("(")[0])
        for method in re.findall(r"`([^`]+)`", rest):
            methods[method] = feature
    assert methods == {name: spec.get("feature") for name, spec in RPP["methods"].items()}
    assert fields == {(name, arg): field["feature"] for name, spec in RPP["methods"].items()
                      for arg, field in spec["params"]["properties"].items() if "feature" in field}


def test_오류_코드와_이름():
    assert sorted((int(code), name.strip("`")) for code, name, _ in table("코드")) == sorted(
        (error["code"], error["name"]) for error in RPP["errors"])


def test_공개_사본():
    public = ROOT / "docs/public/spec/0.3"
    assert {p.name: p.read_bytes() for p in public.glob("*.json")} == {p.name: p.read_bytes() for p in SPEC.glob("*.json")}


def test_아테나가_알리는_확장과_기능(tmp_path):
    # RPP.md '아테나의 구현'은 모든 선택 기능과 표에 든 확장을 알린다.
    request = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
               "params": {"protocol": RPP["protocol"], "host": {"name": "test", "version": "1"}}}
    reply = subprocess.run([sys.executable, "-B", str(ROOT / "app/engine/guard.py"),
                            "--home", str(tmp_path / "home"), "--athena-root", str(tmp_path / "works")],
                           input=(json.dumps(request) + "\n").encode(), stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL, check=True, timeout=90)
    response = json.loads(reply.stdout)
    assert "result" in response, response.get("error", {}).get("code")
    result = response["result"]
    assert result["protocol"] == RPP["protocol"]
    assert sorted(result["extensions"]) == sorted(row[0].strip("`") for row in table("확장"))
    assert sorted(result["features"]) == sorted(RPP["features"])


def test_표준_라이브러리_검사로_규격_예시_확인(monkeypatch):
    # 파일 경로는 시험기를 실행하는 OS와 관계없이 규격 예시의 절대 경로를 받아야 한다.
    monkeypatch.syspath_prepend(str(ROOT / "aegis/conformance"))
    import rpp

    vectors = json.loads((SPEC / "vectors.json").read_text(encoding="utf-8"))
    for item in vectors["exchanges"]:
        method = item["method"]
        assert rpp.params_ok(method, item["params"]), method
        if "result" in item:
            assert rpp.valid(RPP["methods"][method]["result"], item["result"]), method
