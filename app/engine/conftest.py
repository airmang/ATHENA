"""확장이 헤르메스에서 가져다 쓰는 두 함수의 흉내. 시험하는 파이썬에는 헤르메스가 없다. 진짜와 같은 일 가운데 시험에 드는 것만 한다."""
import json
import re
import sys
from types import SimpleNamespace

import pytest


def _coerce(name, args):
    """글(JSON)로 적은 목록을 풀고, 목록이어야 하는데 하나만 온 것은 목록으로 감싼다."""
    def read(value):
        try:
            return json.loads(value) if isinstance(value, str) and value.strip()[:1] in ("[", "{") else value
        except ValueError:
            return value
    for key in {"tasks", "operations"} & args.keys():
        many = read(args[key])
        args[key] = [read(one) for one in (many if isinstance(many, list) else [many])]
    return args


def _matches(entries, old):
    fold = lambda text: " ".join(re.sub(r"\\n", " ", text).split())
    return [n for n, entry in enumerate(entries) if old in entry] or [n for n, entry in enumerate(entries) if fold(old) in fold(entry)]


@pytest.fixture(autouse=True)
def _hermes(monkeypatch):
    monkeypatch.setitem(sys.modules, "tools.arg_coercion", SimpleNamespace(coerce_tool_args=_coerce))
    monkeypatch.setitem(sys.modules, "tools.memory_tool_store", SimpleNamespace(_substring_matches=_matches))
