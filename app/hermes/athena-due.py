"""예약한 시간이 됐다고 아테나에 알리기만 한다. 헤르메스의 예약(cron)이 AI 없이 이 파일만 돌린다.

어느 일의 때인지, 할지 말지는 앱이 제 목록으로 가린다. 할 말과 자료는 여기에도 엔진에도 없다.
아무것도 적지 않아 엔진은 조용히 끝낸다. 앱이 꺼져 있으면 알리지 못하고, 앱은 다시 켜질 때 놓친 것을 스스로 찾는다.
"""
import http.client
import json
from pathlib import Path

try:
    place = json.loads((Path(__file__).resolve().parents[1] / "school-agent" / "예약.json").read_text(encoding="utf-8"))
    line = http.client.HTTPConnection("127.0.0.1", place["port"], timeout=20)
    line.request("POST", "/", json.dumps({"do": "due", "key": place["key"]}).encode("utf-8"))
    line.getresponse().read()
except Exception:  # noqa: BLE001 - 알리지 못해도 엔진에 오류를 남기지 않는다
    pass
