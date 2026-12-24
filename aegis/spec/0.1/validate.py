"""vectors.json의 주고받기가 protocol.json의 꼴에 맞는지 본다. python validate.py"""
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

here = Path(__file__).parent
protocol = json.loads((here / "protocol.json").read_text(encoding="utf-8"))
vectors = json.loads((here / "vectors.json").read_text(encoding="utf-8"))
codes = {e["code"]: e["name"] for e in protocol["errors"]}
bad = 0
for n, x in enumerate(vectors["exchanges"]):
    method = protocol["methods"][x["method"]]
    checks = [("params", x["params"])] + ([("result", x["result"])] if "result" in x else [])
    for part, value in checks:
        schema = {**method[part], "$defs": protocol["$defs"]}
        for error in Draft202012Validator(schema).iter_errors(value):
            bad += 1
            print(f"{n} {x['method']} {part}: {error.message}")
    if "error" in x and codes.get(x["error"]["code"]) != x["error"]["message"]:
        bad += 1
        print(f"{n} {x['method']} error: 모르는 오류 코드")
    # 모델 쪽으로 갈 수 있는 답에는 실제 값이 없어야 한다. 예시에서 실제 값은 review의 real에만 있다.
    if method["side"] != "person" and "result" in x:
        reals = [p["real"] for y in vectors["exchanges"] if y["method"] == "review" for p in y["result"]["pairs"]]
        text = json.dumps(x["result"], ensure_ascii=False)
        for real in reals:
            if real in text:
                bad += 1
                print(f"{n} {x['method']}: 답에 실제 값이 있다")
print(f"{len(vectors['exchanges'])}개 주고받기, 어긋남 {bad}")
sys.exit(1 if bad else 0)
