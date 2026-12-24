"""가리개 앞에서 규격을 한 가지씩 어긴다. 원본은 그대로 둔다."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

AEGIS = Path(__file__).resolve().parents[2] / "aegis"
PYTHON = [sys.executable, "-B", "-S", "-X", "utf8"]


def wrap(fault, home):
    command = ([sys.executable, "-B", "-X", "utf8", str(Path(__file__).with_name("guard.py"))]
               if fault.startswith("json_") else [*PYTHON, str(AEGIS / "examples/text_guard.py")])
    # 재시작 때마다 빈 저장소를 주면 확정한 짝을 잊는다(RPP.md 가리개가 지킬 것).
    with tempfile.TemporaryDirectory() as empty, subprocess.Popen(
        [*command, "--home", empty if fault == "forget" else home],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    ) as guard:
        previous = {}
        for line in sys.stdin.buffer:
            request = json.loads(line)
            params = request["params"]
            key_value = None
            if fault.startswith("json_") and params.get("reapply") and params["files"][0]["name"].endswith(".json"):
                # 키만 따로 두면 실제 가리개가 키를 가리든 거절하든 세 가지 답을 만들 수 있다.
                file = params["files"][0]
                source = json.loads(Path(file["path"]).read_bytes())
                late = source[1]["data"][0]
                key_value = source[1].pop(late)
                if fault == "json_refuse":
                    error = {"code": -32005, "message": "unreadable_part", "data": {"id": request["id"]}}
                    print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "error": error}), flush=True)
                    continue
                temp = Path(empty) / "input.json"
                temp.write_text(json.dumps(source), encoding="utf-8")
                file["path"] = str(temp)
                line = (json.dumps(request) + "\n").encode()
            guard.stdin.write(line)
            guard.stdin.flush()
            reply = json.loads(guard.stdout.readline())
            result = reply.get("result", {})
            if key_value is not None:
                target = Path(result["files"][0]["path"])
                masked = json.loads(target.read_bytes())
                masked[1][late if fault == "json_leak" else masked[1]["data"][0]] = key_value
                target.write_text(json.dumps(masked), encoding="utf-8")
            if fault == "version" and reply.get("error", {}).get("code") == -32002:
                reply["error"]["data"].pop("supported")
            if fault == "ignore" and reply.get("error", {}).get("code") == -32010:
                del reply["error"]
                reply["result"] = {}
            if request["method"] == "mask" and result.get("texts"):
                # 이전 요청에 내준 번호를 새 값에 다시 주고 added까지 맞춘다.
                scope = params["scope"]
                if fault == "reuse" and scope in previous and result["added"] and params.get("hide"):
                    key = next(iter(params["texts"]))
                    result["texts"][key] = previous[scope]
                    result["added"] = [previous[scope]]
                for key, value in params["texts"].items():
                    if not value.startswith("["):
                        previous.setdefault(scope, result["texts"][key])
                    if fault == "leak" and value in params.get("hide", []):
                        result["texts"][key] = value
                    if fault == "literal" and value.startswith("[") and not params.get("marked"):
                        result["texts"][key] = value
            if fault == "unknown" and result.get("unknown"):
                for key, text in result["texts"].items():
                    result["texts"][key] = text.replace(result["unknown"][0], "Wrong")
            print(json.dumps(reply), flush=True)
        guard.stdin.close()


if __name__ == "__main__":
    wrap(*sys.argv[1:])
else:
    import pytest

    # 같은 껍데기의 정상 대조군과 실패 이유를 함께 본다. 실행 자체가 깨져도 통과할 수 없다.
    @pytest.mark.parametrize("fault,reason", [
        ("none", None), ("leak", "실제 값"), ("reuse", "번호 다시 쓰기"), ("forget", "재시작"),
        ("unknown", "미발급"), ("literal", "원래 적힌 표기"), ("ignore", "-32010"),
        ("version", "data.supported"),
        ("json_leak", "JSON 키에 실제 값이 남음"), ("json_mask", None), ("json_refuse", None),
    ])
    def test_가리개_고장_검출(tmp_path, fault, reason):
        run = subprocess.run([*PYTHON, str(AEGIS / "conformance/run.py"), "--", *PYTHON,
                              str(Path(__file__).resolve()), fault, str(tmp_path)],
                             stdout=subprocess.PIPE, encoding="utf-8", timeout=90)
        if reason:
            assert run.returncode == 1 and any(reason in line for line in run.stdout.splitlines()
                                               if line.startswith("실패")), run.stdout
        elif fault.startswith("json_"):
            assert run.returncode == 0 and "통과    .json 재적용" in run.stdout, run.stdout
        else:
            assert run.returncode == 0 and "건너뜀" in run.stdout, run.stdout
