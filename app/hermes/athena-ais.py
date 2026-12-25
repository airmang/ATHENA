"""아테나가 헤르메스에 묻는 것: 연결할 수 있는 AI와 그 모델. 연결하고 끊는 일은 헤르메스의 설정 서버(hermes serve)가 한다.

목록과 이름, 모델은 헤르메스가 아는 그대로 준다(hermes model 이 보이는 것과 같다). 앱은 명단을 따로 두지 않는다.
  list            연결할 수 있는 AI를 JSON 한 줄로 적는다
  models <id>     그 AI의 모델 이름들
"""
import json
import os
import sys

from hermes_cli.auth import PROVIDER_REGISTRY
from hermes_cli.env_loader import load_hermes_dotenv
from hermes_cli.models import get_default_model_for_provider, list_available_providers, provider_model_ids

OWN = "athena"  # 주소를 직접 넣는 AI의 자리. 앱이 주소마다 custom:athena-<주소 표시> 라는 이름으로 헤르메스에 넣는다
SKIP = {"openai-codex", "moa"}  # ChatGPT 로그인은 앱이 따로 다루고, moa 는 연결할 곳이 아니라 여러 AI를 섞어 쓰는 방식이다


def local(address: str) -> bool:
    return "127.0.0.1" in address or "localhost" in address


def rows() -> list[dict]:
    out, seen = [], set()
    for p in list_available_providers():
        pid = p["id"]
        if pid in seen or pid in SKIP or pid.startswith("claude-subscription"):
            continue
        seen.add(pid)
        if pid == "custom":
            out.append({"id": f"custom:{OWN}", "name": "직접 넣는 주소", "kind": "address", "on": False, "model": "", "address": "", "ask": "need"})
            continue
        known = PROVIDER_REGISTRY.get(pid)
        how, base = getattr(known, "auth_type", "") or "", getattr(known, "inference_base_url", "") or ""
        # AWS Bedrock 과 Google Vertex 는 이 PC의 클라우드 계정으로 일하는데, 그 부품(boto3, google-auth)이 설치본에 없어 연결되지 않는다
        if how in ("aws_sdk", "vertex"):
            continue
        env = getattr(known, "base_url_env_var", "") or ""
        kind = "login" if how.startswith("oauth") else "key"
        # 주소가 정해져 있지 않거나 이 PC를 가리키는 곳은 주소도 묻는다. 이 PC에서 도는 것은 키가 없어도 된다
        ask = "" if kind != "key" or not env else "need" if not base else "may" if local(base) else ""
        out.append({"id": pid, "name": p["label"], "kind": kind, "on": bool(p["authenticated"]),
                    "model": get_default_model_for_provider(pid), "address": (os.environ.get(env) or base) if ask else "", "ask": ask})
    return out


if __name__ == "__main__":
    load_hermes_dotenv()  # hermes 명령이 켜질 때처럼 넣어 둔 키를 읽는다
    if sys.argv[1] == "list":
        print(json.dumps(rows()))
    elif sys.argv[1] == "models":
        print(json.dumps(provider_model_ids(sys.argv[2])))
