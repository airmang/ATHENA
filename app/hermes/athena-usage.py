"""아테나가 헤르메스에 묻는 것: 언제부터 AI마다 얼마나 썼는지. 헤르메스가 대화마다 적어 둔 표(session_model_usage)를 읽기만 하고 따로 세지 않는다.

  <초> <초> ...   때마다 그때부터 쓴 것을 [{id, address, name, calls, tokens, cost, unknown}]의 목록으로(cost와 unknown은 로그인으로 쓰는 AI에는 없다), 모두 JSON 한 줄로 적는다

hermes insights 는 대화를 연 날로만 묶어, 며칠씩 이어지는 메인 대화가 통째로 연 날에 들어간다. 그래서 같은 표를 쓴 때로 읽는다.
대화의 제목과 글, 번호는 주지 않는다.
"""
import json
import os
import pathlib
import sys

from hermes_cli.auth import PROVIDER_REGISTRY
from hermes_cli.models import provider_label
from persistence_assembly import open_persistence_reader

# 표에는 대화마다 처음과 마지막 때와 합계만 있다. 그 사이에 걸친 대화는 그때부터 AI가 한 답의 비율만큼으로 어림한다.
# 한 대화에서 AI를 바꿨을 수 있으므로 그 AI를 쓴 동안의 답만 센다(답을 적는 때와 쓴 것을 적는 때가 조금 다르다).
# 값을 모르는 부름은 cost 가 0이고 cost_status 가 값을 안다고 하지 않는다(보조로 부른 것은 비어 있다).
SINCE = """
SELECT billing_provider, CASE WHEN billing_provider LIKE 'custom%' THEN RTRIM(billing_base_url, '/') ELSE '' END AS address,
       SUM(api_call_count * part), SUM((input_tokens + output_tokens + cache_read_tokens + cache_write_tokens) * part), SUM(estimated_cost_usd * part),
       MAX(estimated_cost_usd = 0 AND COALESCE(cost_status, '') NOT IN ('estimated', 'actual', 'included'))
FROM (SELECT u.*, CASE WHEN u.first_seen >= :since THEN 1.0 ELSE COALESCE(
        (SELECT AVG(m.timestamp >= :since) FROM messages m WHERE m.session_id = u.session_id AND m.role = 'assistant'
           AND m.timestamp BETWEEN u.first_seen - 60 AND u.last_seen + 60), 1.0) END AS part
      FROM session_model_usage u WHERE u.last_seen >= :since)
WHERE part > 0 GROUP BY 1, 2 ORDER BY 4 DESC
"""


def row(provider, address, calls, tokens, cost, unknown):
    # 로그인으로 쓰는 AI는 구독이거나 요금을 따로 정해, 여기 적힌 값(정가로 친 값)이 내는 돈과 다르다. 값은 API 키나 주소로 쓰는 AI만 준다
    paid = not provider.startswith("claude-subscription") and getattr(PROVIDER_REGISTRY.get(provider), "auth_type", "api_key") == "api_key"
    return {"id": provider, "address": address, "name": provider_label(provider) if provider else "알 수 없는 AI", "calls": max(1, round(calls)), "tokens": round(tokens),
            **({"cost": cost, "unknown": bool(unknown)} if paid else {})}


home = pathlib.Path(os.environ["HERMES_HOME"])
if (home / "state.db").exists():
    with open_persistence_reader(home) as store, store.sessions._store.holder()._read_ctx() as db:
        print(json.dumps([[row(*r) for r in db.execute(SINCE, {"since": float(at)})] for at in sys.argv[1:]]))
else:
    print(json.dumps([[] for _ in sys.argv[1:]]))  # 아직 AI와 말한 적이 없다
