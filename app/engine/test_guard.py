"""합성 자료로 가리개가 초안과 범위를 분리하는지 확인한다."""
import json
import os

import pytest

from guard import Fault, Guard


@pytest.fixture
def school_guard(tmp_path):
    import importlib.util
    from pathlib import Path

    source = Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py"
    spec = importlib.util.spec_from_file_location("school_guard", source)
    plugin = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(plugin)
    plugin.STATE = tmp_path
    return plugin


def test_검토_담당이_다른_담당에게_일을_넘기지_못한다(school_guard, monkeypatch):
    monkeypatch.setattr(school_guard, "_goal", lambda task: "[검토] 예산표 확인")
    ask = {"goal": "[문서] 예산표 수정"}
    assert school_guard._review("delegate_task", ask, "검토자")["action"] == "block"
    assert school_guard._review("delegate_task", ask, None) is None


@pytest.mark.parametrize("tool", ["delegate_task", "mcp__editor_school_office_12ab__sheet_edit"])
def test_담당을_확인하지_못하면_읽기만_한다(school_guard, monkeypatch, tool):
    def unavailable(task):
        raise RuntimeError

    monkeypatch.setattr(school_guard, "_goal", unavailable)
    assert school_guard._review("mcp__editor_school_office_12ab__sheet_read", {}, "담당") is None
    assert school_guard._review(tool, {"goal": "[문서] 예산표 수정"}, "담당")["action"] == "block"


@pytest.mark.parametrize("goal", [None, "", "   "])
@pytest.mark.parametrize("tool", ["delegate_task", "mcp__editor_school_office_12ab__sheet_edit"])
def test_하위_담당의_목표가_비어_있으면_읽기만_한다(school_guard, monkeypatch, goal, tool):
    monkeypatch.setattr(school_guard, "_goal", lambda task: goal)
    assert school_guard._review("sheet_read", {}, "담당") is None
    assert school_guard._review(tool, {"goal": "[문서] 예산표 수정"}, "담당")["action"] == "block"
    assert school_guard._review(tool, {}, "담당", "담당", "메인")["action"] == "block"


@pytest.mark.parametrize("conversation", ["", "메인"])
@pytest.mark.parametrize("error", [False, True])
def test_메인_호출은_담당_목록을_못_읽어도_쓰기와_위임이_된다(school_guard, monkeypatch, conversation, error):
    def unavailable(task):
        if error:
            raise RuntimeError
        return None

    monkeypatch.setattr(school_guard, "_goal", unavailable)
    monkeypatch.setattr(school_guard, "_settings", lambda: {"tools": ["sheet_edit", "delegate_task"]})
    opened = school_guard._note("메인", "open")
    opened.parent.mkdir()
    opened.touch()
    call = dict(task_id="메인", session_id="메인", conversation_id=conversation)
    assert school_guard._decide("sheet_edit", {}, **call) is None
    assert school_guard._decide("delegate_task", {"goal": "[문서] 예산표 수정"}, **call) is None
    school_guard._started(child_subagent_id="메인", child_goal="[검토] 예산표 확인")
    assert school_guard._decide("sheet_edit", {}, **call)["action"] == "block"


@pytest.mark.parametrize("guard, allowed", [("false", True), ('{"port": 1}', False), ("0", False), (None, False)])
def test_PC의_도구는_보호를_끈_말에서만_쓴다(school_guard, monkeypatch, guard, allowed):
    monkeypatch.setattr(school_guard, "_settings", lambda: {"tools": ["sheet_edit"], "open": {"tools": ["terminal"], "sets": ["terminal"]}})
    monkeypatch.setattr(school_guard, "_goal", lambda task: "[문서] 정리")
    opened = school_guard._note("메인", "open")
    opened.parent.mkdir()
    opened.touch()
    if guard:
        school_guard._note("메인", "guard").write_text(guard, encoding="utf-8")
    for call in (dict(task_id="메인", session_id="메인"), dict(task_id="담당", session_id="담당", conversation_id="메인")):
        assert (school_guard._decide("terminal", {"command": "ls"}, **call) is None) == allowed
    assert school_guard._decide("computer_use", {}, task_id="메인", session_id="메인")["action"] == "block"


@pytest.mark.parametrize("guard", ["false", '{"port": 1, "key": "x"}'])
def test_그림과_소리는_작업_폴더로_옮기고_보호를_켜면_일_폴더_밖의_그림을_보내지_않는다(school_guard, tmp_path, monkeypatch, guard):
    monkeypatch.setattr(school_guard, "_mask", lambda place, value, *_, **__: value)  # 앱의 가리개는 켜지 않았다
    desk, cache = tmp_path / "일", tmp_path / "캐시"
    (desk / "작업").mkdir(parents=True)
    cache.mkdir()
    (tmp_path / "밖.png").write_bytes(b"x")
    school_guard._note("메인", "open").parent.mkdir()
    for kind, text in (("open", ""), ("guard", guard), ("desk", str(desk))):
        school_guard._note("메인", kind).write_text(text, encoding="utf-8")
    asked = []

    def call(name, args, told):
        def engine(args):
            asked.append(args)
            for file in cache.glob("*"):
                file.unlink()
            for file in told:
                (cache / file).write_bytes(b"new")
            files = [str(cache / file) for file in told]
            return json.dumps({"success": True, "image": files[0]} if name == "image_generate" else {"success": True, "file_paths": files})
        return school_guard._run(name, args, engine, session_id="메인")
    assert json.loads(call("image_generate", {"prompt": "운동회", "image_url": "작업/밑.png"}, ["a.png"])) == {"files": ["작업/만든 것/그림 1.png"]}
    assert asked[-1]["image_url"] == str((desk / "작업" / "밑.png").resolve())
    assert json.loads(call("image_generate", {"prompt": "하나 더"}, ["a.png"])) == {"files": ["작업/만든 것/그림 2.png"]}
    out = json.loads(call("text_to_speech", {"text": "안녕하세요", "output_path": str(tmp_path / "밖.mp3")}, ["a.mp3", "b.mp3"]))
    assert out == {"files": ["작업/만든 것/소리 1.mp3", "작업/만든 것/소리 2.mp3"]} and asked[-1] == {"text": "안녕하세요"}
    before = len(asked)
    call("image_generate", {"prompt": "고쳐", "reference_image_urls": ["../밖.png"]}, ["a.png"])
    assert (len(asked) > before) == (guard == "false")  # 보호를 끈 일은 막지 않는다


def test_보호를_켠_일은_그림_설명과_소리로_바꿀_글도_가리고_이_PC의_그림을_보낼_때_앱에_알린다(school_guard, tmp_path, monkeypatch):
    desk = tmp_path / "일"
    (desk / "작업").mkdir(parents=True)
    school_guard._note("메인", "open").parent.mkdir()
    for kind, text in (("open", ""), ("guard", '{"port": 1, "key": "x"}'), ("desk", str(desk))):
        school_guard._note("메인", kind).write_text(text, encoding="utf-8")
    asked, told, sent = [], [], []

    class Local:
        def __init__(self, *_, **__):
            pass

        def request(self, method, path, body):
            asked.append(json.loads(body))

        def getresponse(self):
            import io
            return io.BytesIO(json.dumps({"ok": [t.replace("김가람", "[학생1]") for t in asked[-1]["texts"]]}).encode())

        def close(self):
            pass

    monkeypatch.setattr(school_guard.http.client, "HTTPConnection", Local)

    def call(name, args):
        asked.clear()
        school_guard._run(name, args, lambda given: sent.append(given) or "{}", session_id="메인")
        told.append(asked[0]["picture"])
        return sent[-1]
    assert call("text_to_speech", {"text": "김가람 축하합니다"}) == {"text": "[학생1] 축하합니다"}
    assert call("image_generate", {"prompt": "김가람이 달리는 모습"}) == {"prompt": "[학생1]이 달리는 모습"}
    assert told == [False, False]
    drawn, made = tmp_path / "a.png", desk / "작업" / "만든 것"
    drawn.write_bytes(b"new")
    school_guard._run("image_generate", {"prompt": "운동회"}, lambda _: json.dumps({"success": True, "image": str(drawn)}), session_id="메인")
    (made / "사진1.jpg").write_bytes(b"photo")  # code_run이 교사의 사진을 AI가 그린 그림 옆에 둔 것
    (desk / "작업" / "사진1.jpg").write_bytes(b"photo")
    told.clear()
    for names in ({"image_url": "작업/만든 것/그림 1.png"}, {"image_url": str(made / "그림 1.png")}, {"reference_image_urls": ["https://example.com/a.png"]}):
        call("image_generate", {"prompt": "고쳐", **names})
    assert told == [False] * 3  # AI가 그린 그림과 웹의 그림
    told.clear()
    for name in ("작업/사진1.jpg", "작업/만든 것/사진1.jpg", "작업/만든 것/../사진1.jpg", str(desk / "작업" / "사진1.jpg")):
        call("image_generate", {"prompt": "고쳐", "image_url": name})
        call("image_generate", {"prompt": "고쳐", "reference_image_urls": ["작업/만든 것/그림 1.png", name]})
    assert told == [True] * 8
    sent.clear()  # file:// 주소는 파일로 열리지 않는다. 윈도에서는 아예 보내지 않는다
    school_guard._run("image_generate", {"prompt": "고쳐", "image_url": (desk / "작업" / "사진1.jpg").as_uri()}, lambda given: sent.append(given) or "{}", session_id="메인")
    assert not any(os.path.isfile(given["image_url"]) for given in sent)


def test_명단_등록_응답을_확인하기_전에_검사할_글을_보내지_않는다(tmp_path, school_guard):
    import sys

    roster = tmp_path / "명단.json"
    roster.write_text('{"words":["Aylin"]}', encoding="utf-8")
    script = tmp_path / "guard.py"
    script.write_text("""
import json, sys
from pathlib import Path
results = {"initialize": {"protocol": "0.3", "profile": "ko-school", "guard": {"name": "test", "version": "1"},
                          "kinds": ["학생", "표기"], "literal_kind": "표기", "features": ["teach", "scan"]},
           "teach": {"refused": [0]}, "scan": {"clean": True, "bad": []}}
for line in sys.stdin:
    request = json.loads(line)
    with Path(__file__).with_suffix(".log").open("a") as log:
        print(request["method"], file=log)
    print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "result": results[request["method"]]}), flush=True)
""", encoding="utf-8")
    settings = {"python": sys.executable, "guard": str(script), "roster": str(roster)}
    with pytest.raises(ValueError):
        school_guard._clean(settings, ["Aylin"], "")
    assert script.with_suffix(".log").read_text().splitlines() == ["initialize", "teach"]


def test_일괄_요청에서_명단을_등록한_뒤_검사한다(tmp_path, monkeypatch):
    import io
    import json
    import threading
    from types import SimpleNamespace
    import guard
    import ner

    roster = tmp_path / "명단.json"
    roster.write_text('{"words":["Aylin"]}', encoding="utf-8")
    calls = [("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}}),
             ("scan", {"texts": ["처음"]}), ("teach", {"roster": str(roster)}),
             ("scan", {"texts": ["Aylin"], "before": ["Aylin"]})]
    lines = "".join(json.dumps({"jsonrpc": "2.0", "id": i, "method": method, "params": params}) + "\n"
                    for i, (method, params) in enumerate(calls))
    out = io.TextIOWrapper(io.BytesIO())
    monkeypatch.setattr(guard, "sys", SimpleNamespace(stdin=io.TextIOWrapper(io.BytesIO(lines.encode())), stdout=out, stderr=None))
    monkeypatch.setattr("sys.argv", ["guard.py", "--home", str(tmp_path / "home")])
    monkeypatch.setattr(ner.Names, "_read", lambda names, group: names.chances.fill(0))
    dispatch, later = Guard.dispatch, threading.Event()

    def slow_first(self, method, params):
        if params.get("texts") == ["처음"]:
            later.wait(0.5)  # 앞선 검사가 끝나기 전 뒤의 검사가 먼저 실행될 기회를 준다
        result = dispatch(self, method, params)
        if params.get("texts") == ["Aylin"]:
            later.set()
        return result

    monkeypatch.setattr(Guard, "dispatch", slow_first)
    guard.main()
    replies = [json.loads(line) for line in out.buffer.getvalue().splitlines()]
    assert [r["id"] for r in replies] == [0, 1, 2, 3]
    assert replies[-1]["result"] == {"clean": False, "bad": [0]}


def test_첫_밑줄이_멈춰도_명단을_배우고_가린_뒤_검사한다(tmp_path, monkeypatch):
    import json
    import queue
    import sys
    import threading
    from types import SimpleNamespace
    import guard
    import ner
    from athena_guard import Athena

    started, release = threading.Event(), threading.Event()
    replies = queue.Queue()

    def stuck(self, params):
        started.set()
        assert release.wait(5), "가리기와 검사가 끝나기 전에 밑줄 대기가 만료됐다"
        return {"spans": []}

    def send(method, **params):
        return json.dumps({"jsonrpc": "2.0", "id": method, "method": method, "params": params}).encode() + b"\n"

    def receive(method):
        try:
            reply = replies.get(timeout=3)
        except queue.Empty:
            pytest.fail(f"밑줄이 {method} 응답을 막았다")
        assert reply["id"] == method
        return reply["result"]

    def requests():
        yield send("initialize", protocol="0.3", host={"name": "test", "version": "1"})
        receive("initialize")
        try:
            yield send("athena/underline", id="main", text="Aylin")
            assert started.wait(3)
            yield send("teach", roster=str(roster))
            assert receive("teach") == {"refused": []}
            yield send("scope/open", scope="main")
            receive("scope/open")
            yield send("mask", scope="main", hints={"m": "typed"}, texts={"m": "Aylin"})
            texts = receive("mask")["texts"]
            assert "Aylin" not in texts["m"]
            yield send("check", scope="main", texts=texts)
            assert receive("check") == {"clean": True, "left": []}
        finally:
            release.set()

    roster = tmp_path / "학생 명단.json"
    roster.write_text('{"words":["Aylin"]}', encoding="utf-8")
    out = SimpleNamespace(reconfigure=lambda **kw: None, flush=lambda: None,
                          write=lambda line: replies.put(json.loads(line)) if line.strip() else None)
    monkeypatch.setattr(guard, "sys", SimpleNamespace(stdin=SimpleNamespace(buffer=requests()), stdout=out,
                                                      stderr=None, modules=sys.modules))
    monkeypatch.setattr(sys, "argv", ["guard.py", "--home", str(tmp_path / "home"), "--athena-root", str(tmp_path / "works")])
    monkeypatch.setattr(ner.Names, "_read", lambda names, group: names.chances.fill(0))
    monkeypatch.setattr(Athena, "underline", stuck)
    guard.main()
    assert receive("athena/underline") == {"spans": []}


def start(home):
    call = Guard(home).call
    call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    return call


def test_다른_판은_스키마보다_먼저_거절하고_지원하는_판을_알린다(tmp_path):
    import json
    import subprocess
    import sys
    from pathlib import Path

    requests = [{"protocol": "9", "future": True},
                {"protocol": "0.3"}]
    lines = "".join(json.dumps({"jsonrpc": "2.0", "method": "initialize", "id": n, "params": p}) + "\n"
                    for n, p in enumerate(requests))
    out = subprocess.run([sys.executable, "-B", str(Path(__file__).with_name("guard.py")), "--home", str(tmp_path)],
                         input=lines, encoding="utf-8", stdout=subprocess.PIPE, check=True, timeout=30)
    errors = [json.loads(line)["error"] for line in out.stdout.splitlines()]
    assert errors == [{"code": -32002, "message": "unsupported_protocol", "data": {"id": i, "supported": ["0.3"]}}
                      for i in (0,)] + [{"code": -32602, "message": "Invalid params", "data": {"id": 1}}]


def test_가리개는_id가_아닌_귀띔을_쓴다(tmp_path):
    from athena_guard import Athena

    call = Athena(tmp_path / "home", tmp_path / "works").call
    init = call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    assert set(init["features"]) == {"review", "files", "known", "teach", "reapply", "scan", "hints"}
    assert init["literal_kind"] == "표기" and "표기" in init["kinds"]
    assert "athena/seen@1" not in init["extensions"]
    with pytest.raises(Fault) as unknown:
        call("athena/seen", {})
    assert unknown.value.code == -32601
    scope = {"scope": "일"}
    call("scope/open", scope)
    for key in ("text", "said", "label", "past", "title", "t0"):
        p = {**scope, "texts": {key: "상담"}}
        assert not call("mask", p)["sensitive"]
        assert call("mask", {**p, "hints": {key: "typed"}})["sensitive"]
        seen = call("mask", {**scope, "texts": {key: "성명: 강솔빛"}, "hints": {key: "seen"}})
        assert seen["texts"][key] == "성명: 강솔빛"
    for fields in ({"hints": {"x": "typed"}}, {"channel": "prompt"}):
        with pytest.raises(Fault) as error:
            call("mask", {**p, **fields})
        assert error.value.code == -32602
    assert "강솔빛" not in call("mask", {**scope, "texts": {"label": "성명: 강솔빛"}})["texts"]["label"]


def test_원문에_다시_나온_표기도_한_번만_되돌린다(tmp_path):
    call = start(tmp_path)
    scope = {"scope": "일"}
    call("scope/open", scope)
    text = "별빛반"
    for _ in range(3):
        out = call("mask", {**scope, "texts": {"m": text}, "hide": ["별빛반"]})
        assert out["texts"]["m"] != text
        assert call("restore", {**scope, "texts": out["texts"]})["texts"]["m"] == text
        text = out["texts"]["m"]


def test_밑줄은_명단을_다시_넣어도_사본에서만_살핀다(tmp_path, monkeypatch):
    import privacy
    import tempfile
    from athena_guard import Athena

    root = tmp_path / "works"
    (root / "일").mkdir(parents=True)
    (root / "일/work.json").write_text("{}", encoding="utf-8")
    old = root / "일/이름표.json"
    old.write_text('{"pairs": [], "keep": ["Aylin"]}', encoding="utf-8")
    (tmp_path / "학생 명단.json").write_text('{"words":["Aylin", "Zora"]}', encoding="utf-8")
    guard = Athena(tmp_path / "home", root)
    guard.call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    book = privacy.Book(guard.book("공통"))
    book.path.parent.mkdir(parents=True)
    book.add("Faye", "이름")
    book.save()

    def forbidden(*args, **kwargs):
        pytest.fail("밑줄이 디스크에 쓰거나 학교 안 AI에 물었다")

    monkeypatch.setattr(privacy, "more", forbidden)
    monkeypatch.setattr(privacy.Book, "save", forbidden)
    monkeypatch.setattr(tempfile, "mkdtemp", forbidden)
    monkeypatch.setattr(type(old), "write_text", forbidden)
    ask = {"id": "일", "text": "Aylin 안내, 자료는 Zora, 담당은 Faye", "known": ["공통"], "hide": [], "free": ["Zora"], "old": {}}
    out = guard.call("athena/underline", ask)
    assert out["spans"] == [[0, 5, "Aylin"], [24, 28, None]]
    assert not guard.opened and not guard.drafts and not guard.status and not guard.book("일").exists()
    assert old.read_text(encoding="utf-8") == '{"pairs": [], "keep": ["Aylin"]}'


@pytest.mark.parametrize("changed", ["입력", "명단", "다른 범위", "이 범위"])
def test_초안_뒤에_바뀌면_사본도_짝도_확정하지_않는다(tmp_path, changed):
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    call("scope/open", {"scope": "공통"})
    roster = tmp_path / "명단.json"
    roster.write_text('{"lists":[{"people":[{"name":"김하늘"}]}]}', encoding="utf-8")
    call("teach", {"roster": str(roster)})
    src, out = tmp_path / "글.txt", tmp_path / "사본"
    src.write_text("김하늘", encoding="utf-8")
    file = {"id": "f", "path": str(src), "out": str(out)}
    masked = call("mask", {**scope, "draft": True, "known": ["공통"], "files": [file]})
    draft = {**scope, "draft": masked["draft"]}
    assert any(p["real"] == "김하늘" for p in call("review", draft)["pairs"])
    assert not call("review", scope)["pairs"] and not list(out.glob("*"))
    if changed == "입력":
        src.write_text("김바다", encoding="utf-8")
    elif changed == "명단":
        roster.write_text('{"lists":[]}', encoding="utf-8")
    else:
        call("mask", {"scope": "공통" if changed == "다른 범위" else "일",
                      "texts": {"m": "별빛반"}, "hide": ["별빛반"]})
    with pytest.raises(Fault) as error:
        call("commit", draft)
    assert error.value.code == -32006 and not list(out.glob("*"))
    assert all(p["real"] != "김하늘" for p in call("review", scope)["pairs"])


def test_확정할_때_이미_있는_파일을_덮지_않고_앞선_사본도_치운다(tmp_path):
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    src, out = tmp_path / "글.txt", tmp_path / "사본"
    src.write_text("별빛반", encoding="utf-8")
    out.mkdir()
    files = [{"id": key, "path": str(src), "name": key + ".txt", "out": str(out)} for key in ("a", "b")]
    masked = call("mask", {**scope, "draft": True, "files": files, "hide": ["별빛반"]})
    existing = out / masked["files"][1]["name"]
    existing.write_bytes(b"original")
    with pytest.raises(Fault) as error:
        call("commit", {**scope, "draft": masked["draft"]})
    assert error.value.code == -32009
    assert list(out.iterdir()) == [existing] and existing.read_bytes() == b"original"
    assert src.read_text(encoding="utf-8") == "별빛반" and not call("review", scope)["pairs"]


def test_다른_범위에서_쓴_말만_빌리고_다시_켜도_짝이_남는다(tmp_path):
    home = tmp_path / "home"
    call = start(home)
    scope = {"scope": "../시험"}
    call("scope/open", {"scope": "공통"})
    call("mask", {"scope": "공통", "texts": {"m": "별빛반 달빛반"}, "hide": ["별빛반", "달빛반"]})
    call("scope/open", scope)
    assert not (home / "시험").exists()
    masked = call("mask", {**scope, "texts": {"m": "별빛반"}, "known": ["공통"], "free": ["별빛반"]})
    assert masked["refused"] == [0] and "별빛반" not in masked["texts"]["m"]
    call("scope/close", scope)
    call = start(home)
    assert not call("scope/open", scope)["created"]
    assert "달빛반" not in {p["real"] for p in call("review", scope)["pairs"]}
    assert call("restore", {**scope, "texts": masked["texts"]})["texts"] == {"m": "별빛반"}


def test_확정한_초안은_가르치고_다시_켜도_같은_답(tmp_path):
    call = start(tmp_path)
    scope = {"scope": "일"}
    call("scope/open", scope)
    masked = call("mask", {**scope, "draft": True, "texts": {"m": "별빛반"}, "hide": ["별빛반"]})
    draft = {**scope, "draft": masked["draft"]}
    first = call("commit", draft)
    assert call("teach", {**scope, "free": ["별빛반"]}) == {"refused": [0]}
    call = start(tmp_path)
    call("scope/open", scope)
    assert call("commit", draft) == first


def test_되돌린_이름에_빗금이_있어도_지정한_폴더에만_쓴다(tmp_path):
    from pathlib import Path
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    masked = call("mask", {**scope, "texts": {"m": "생년월일 2012/03/04"}})
    src = tmp_path / "글.txt"
    src.write_text("내용", encoding="utf-8")
    file = {"id": "f", "path": str(src), "out": str(tmp_path), "name": masked["texts"]["m"] + ".txt"}
    restored = call("restore", {**scope, "files": [file]})["files"][0]
    assert "2012/03/04" in restored["name"]
    assert Path(restored["path"]).parent == tmp_path


def test_파일명에_원래_적힌_표기는_실명으로_바뀌지_않는다(tmp_path):
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    masked = call("mask", {**scope, "texts": {"m": "별빛반"}, "hide": ["별빛반"]})
    name = masked["texts"]["m"] + " 사례.txt"
    src = tmp_path / name
    src.write_text("내용", encoding="utf-8")
    file = {"id": "f", "path": str(src), "out": str(tmp_path / "out")}
    made = call("mask", {**scope, "files": [file]})["files"][0]
    assert call("restore", {**scope, "texts": {"m": made["name"]}})["texts"]["m"] == name


def test_명단을_다시_가르치면_닫은_범위까지_풀기가_사라진다(tmp_path):
    call = start(tmp_path / "home")
    roster = tmp_path / "학생.csv"
    roster.write_text("학번,이름\n20315,Aylin\n", encoding="utf-8")
    params = {"roster": str(roster)}
    call("teach", params)
    for name in ["열림", "닫힘"]:
        scope = {"scope": name}
        call("scope/open", scope)
        assert not call("teach", {**scope, "free": ["Aylin", "20315", "Briar"]})["refused"]
        given = {**scope, "texts": {"m": "Aylin 20315 Briar"}}
        assert call("mask", given)["texts"] == given["texts"]
    call("scope/close", scope)
    call("teach", params)
    call("scope/open", scope)
    for name in ["열림", "닫힘"]:
        text = call("mask", {**given, "scope": name})["texts"]["m"]
        assert "Aylin" not in text and "20315" not in text and "Briar" in text


def test_판과_초안_옵션을_검사한다(tmp_path):
    call = start(tmp_path)
    for method, params, code in [
        ("initialize", {"protocol": "0.1", "host": {"name": "test", "version": "1"}}, -32002),
        ("review", {"scope": "일", "preview": True}, -32602),
        ("mask", {"scope": "일", "reapply": True, "draft": True,
                  "files": [{"id": "a", "path": "/a.txt", "out": "/out"}]}, -32602),
    ]:
        with pytest.raises(Fault) as error:
            call(method, params)
        assert error.value.code == code


def test_재적용은_새_값을_찾지_않고_명단과_가르친_말만_더_가린다(tmp_path):
    import json
    from pathlib import Path
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    fake = call("mask", {**scope, "texts": {"m": "별빛반"}, "hide": ["별빛반"]})["texts"]["m"]
    roster = tmp_path / "명단.csv"
    roster.write_text("학번,이름\n20315,Aylin\n", encoding="utf-8")
    call("teach", {"roster": str(roster), "hide": ["달빛관"]})
    src = tmp_path / f"{fake}_Aylin.json"
    data = [fake, "달빛관", "Aylin", 20315, 20315.0, 42, True, "010-0000-0000"]
    src.write_text(json.dumps(data), encoding="utf-8")
    file = {"id": "a", "path": str(src), "out": str(tmp_path)}
    out = call("mask", {**scope, "reapply": True, "files": [file]})
    made, = out["files"]
    changed = json.loads(Path(made["path"]).read_text(encoding="utf-8"))
    assert fake in made["name"] and "Aylin" not in made["name"]
    assert changed[0] == fake and changed[5:] == data[5:]
    assert changed[3] == changed[4] and set(changed[1:5]) == set(out["added"])
    assert json.loads(src.read_text(encoding="utf-8")) == data


def test_미리보기에는_초안_사본의_글만_파일별로_준다(tmp_path):
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    files = []
    for key in ("form1", "second"):
        src = tmp_path / f"{key}.txt"
        src.write_text(f"{key} 별빛반", encoding="utf-8")
        files.append({"id": key, "path": str(src), "out": str(tmp_path / "out")})
    out = call("mask", {**scope, "draft": True, "files": files, "hide": ["별빛반"]})
    draft = {**scope, "draft": out["draft"]}
    assert "previews" not in call("review", draft)
    previews = call("review", {**draft, "preview": True})["previews"]
    assert previews == {k: f"{k} {out['added'][0]}" for k in ("form1", "second")}
    assert not (tmp_path / "out").exists()
    call("discard", draft)
    with pytest.raises(Fault) as error:
        call("review", {**draft, "preview": True})
    assert error.value.code == -32006


@pytest.mark.parametrize("legacy", [False, True])
def test_아테나도_현재_명단을_이관과_재적용에_쓴다(tmp_path, legacy):
    from athena_guard import Athena
    folder = tmp_path / "works" / "일"
    folder.mkdir(parents=True)
    (folder / "work.json").write_text("{}", encoding="utf-8")
    if legacy:
        (folder / "이름표.json").write_text('{"pairs": [], "keep": ["Aylin"]}', encoding="utf-8")
    roster = tmp_path / "명단.json"
    roster.write_text('{"words":["Aylin"]}', encoding="utf-8")
    call = Athena(tmp_path / "home", folder.parent).call
    init = call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    assert "athena/local-status@1" in init["extensions"]
    call("teach", {"roster": str(roster)})
    scope = {"scope": "일"}
    call("scope/open", scope)
    if legacy:
        assert "Aylin" not in call("mask", {**scope, "texts": {"m": "Aylin"}})["texts"]["m"]
    else:
        src = tmp_path / "Aylin.txt"
        src.write_text("Aylin", encoding="utf-8")
        file = {"id": "a", "path": str(src), "out": str(tmp_path)}
        out = call("mask", {**scope, "reapply": True, "files": [file]})
        assert "Aylin" not in out["files"][0]["name"]


def test_마지막에_배운_짝도_띄어_쓴_이름과_곁의_학번까지_가린다(tmp_path, monkeypatch):
    import privacy

    def more(book, texts, tables):
        book.add("강솔빛", "이름")
        return "ok"

    monkeypatch.setattr(privacy, "more", more)
    monkeypatch.setattr(privacy.ner.Names, "_read", lambda names, group: names.chances.fill(0))
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    file = tmp_path / "자료.txt"
    file.write_text("강 솔 빛 3847", encoding="utf-8")
    out = call("mask", {**scope, "texts": {"m": "정리해 줘"}, "hints": {"m": "typed"},
                        "files": [{"id": "f", "path": str(file), "out": str(tmp_path / "out")}]})
    assert (tmp_path / "out" / out["files"][0]["name"]).read_text(encoding="utf-8").strip() == "[학생2] [학번1]"


def test_아테나는_자료를_다시_읽지_않고_가리지_않은_이름_후보만_묻는다(tmp_path, monkeypatch):
    import ner
    from athena_guard import Athena

    reads = []

    def read(names, group):
        reads.append(group)
        for at, text in group:
            names.chances[at:at + len(text)] = 0
            for word in ("솔비", "학생", "단비", "아람"):
                i = text.find(word)
                if i >= 0:
                    names.chances[at + i:at + i + len(word)] = 0.05

    monkeypatch.setattr(ner.Names, "_read", read)
    call = Athena(tmp_path / "home", tmp_path / "works").call
    call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    scope = {"scope": "일"}
    call("scope/open", scope)
    files = []
    for key in ("a", "b"):
        src = tmp_path / f"{key}.txt"
        src.write_text("앞 솔비 뒤, 학생, 단비, 아람, 하늘, 저하늘빛, 42, 8420", encoding="utf-8")
        files.append({"id": key, "path": str(src), "out": str(tmp_path / "out")})
    out = call("mask", {**scope, "draft": True, "files": files,
                        "hide": ["단비", "하늘", "42"], "free": ["아람"]})
    assert len(reads) == 2 and "questions" not in out
    status = call("athena/local-status", scope)
    assert not status["unsure"]
    questions = status["questions"]
    assert [q["word"] for q in questions] == ["솔비"]  # 직접 지정한 "하늘"은 "저하늘빛"에 붙어 있어도 가려져 물을 것이 없다
    assert "앞 솔비 뒤" in questions[0]["context"]
    call("discard", {**scope, "draft": out["draft"]})
    assert not call("athena/local-status", scope)["questions"]


def test_켠_뒤_처음으로_여러_문서를_함께_저장해도_탈이_없다():
    """libxml2의 스키마 준비가 스레드끼리 부딪히면 셋에 하나꼴로 저장이 실패하거나 프로그램이 꺼진다."""
    import subprocess
    import sys
    from pathlib import Path
    code = """
import {first}threading, sys
from lxml import etree
import hwpx.tools
from pathlib import Path
at, gate, bad = Path(hwpx.tools.__file__).parent / '_schemas/header.xsd', threading.Barrier(4), []
def go():
    tree = etree.parse(at)
    gate.wait()
    try: etree.XMLSchema(tree)
    except Exception as error: bad.append(error)
all_ = [threading.Thread(target=go) for _ in range(4)]
[t.start() for t in all_]; [t.join() for t in all_]
sys.exit(len(bad))
"""
    here = Path(__file__).parent
    for name in ("guard", "office", "hwpx_tools"):  # 스레드로 일하는 세 프로그램이 모두 켜질 때 준비한다
        assert "\nimport schemas" in (here / f"{name}.py").read_text(encoding="utf-8")
    runs = [subprocess.Popen([sys.executable, "-c", code.replace("{first}", "schemas, ")], cwd=here) for _ in range(12)]
    assert [run.wait() for run in runs] == [0] * 12


@pytest.mark.parametrize("ext,attached", [("hwpx", True), ("xlsx", True), ("pptx", True), ("pptx", False)])
def test_사본에_남긴_그림과_개체만_알린다(tmp_path, ext, attached):
    import io
    import zipfile
    from pathlib import Path
    from hwpx import HwpxDocument
    from openpyxl import Workbook
    from openpyxl.drawing.image import Image
    from PIL import Image as Picture
    from pptx import Presentation

    image = io.BytesIO()
    Picture.new("RGB", (6, 6), "green").save(image, format="PNG")
    src = tmp_path / f"자료.{ext}"
    if ext == "hwpx":
        doc = HwpxDocument.new()
        doc.add_picture(image.getvalue(), "png")
    elif ext == "xlsx":
        doc = Workbook()
        doc.active.add_image(Image(image), "A1")
        doc.properties.creator = doc.properties.lastModifiedBy = "CreatorXYZ"
    else:
        doc = Presentation()
        slide = doc.slides.add_slide(doc.slide_layouts[6])
        slide.shapes.add_picture(image, 0, 0)
        if attached:
            slide.shapes.add_ole_object(io.BytesIO(b"object"), "Package", 0, 0)
    doc.save(str(src))
    if ext != "pptx" or not attached:
        with zipfile.ZipFile(src, "a") as z:
            z.writestr({"hwpx": "BinData/item.ole", "xlsx": "xl/vbaProject.bin",
                        "pptx": "ppt/embeddings/item.bin"}[ext], b"object")
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    file = {"id": "a", "path": str(src), "out": str(tmp_path / "out")}
    draft = call("mask", {**scope, "files": [file], "draft": True})
    item, = draft["files"]
    assert not Path(item["path"]).exists()
    call("commit", {**scope, "draft": draft["draft"]})
    with zipfile.ZipFile(item["path"]) as z:
        parts = [z.read(n) for n in z.namelist()]
        assert not any("prvimage" in n.lower() or "thumbnail" in n.lower() for n in z.namelist())
        assert b"CreatorXYZ" not in b"".join(parts)
        if ext == "hwpx":
            from xml.etree import ElementTree
            metadata = ElementTree.fromstring(z.read("Contents/content.hpf"))
            assert not any(node.text for node in metadata.findall(".//{*}meta"))
        # python-pptx는 관계가 없어 저장 때 사라진 개체까지 알리면 안 된다.
        assert any(p.startswith(b"\x89PNG") for p in parts)
        assert (b"object" in parts) == attached
        expected = ["image", "object"] if attached else ["image"]
        assert item["unread"] == expected
    again, = call("mask", {**scope, "files": [{**file, "path": item["path"]}], "reapply": True})["files"]
    assert again["unread"] == expected


def test_이미_가린_파일과_글은_표기를_지키고_새_값만_바꾼다(tmp_path):
    from pathlib import Path

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    call("mask", {**scope, "texts": {"m": "김민준 학생 민준 학생"}, "hide": ["김민준"]})
    src = tmp_path / "[학생이름1]이가.txt"
    text = "📝 [학생이름1]이가 010-0000-0027, [학생1]과 [학생이름1]이가"
    src.write_text(text, encoding="utf-8")
    file = {"id": "f", "path": str(src), "out": str(tmp_path / "out")}
    out = call("mask", {**scope, "texts": {"x": text}, "files": [file], "marked": True})
    assert out["added"] == ["[전화1]"]
    assert out["texts"]["x"] == text.replace("010-0000-0027", "[전화1]")
    item, = out["files"]
    assert "unread" not in item and item["name"] == src.name
    assert Path(item["path"]).read_text(encoding="utf-8") == out["texts"]["x"]


def test_시트_이름에_원래_있던_표기도_예약하고_피한다(tmp_path):
    from openpyxl import Workbook, load_workbook

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    src = tmp_path / "표.xlsx"
    file = {"id": "f", "path": str(src), "out": str(tmp_path / "out")}
    for title in ("〔학생1〕", "〔학생2〕"):
        book = Workbook()
        book.active.title = title
        book.active["A1"] = "별빛반"
        book.save(src)
        item, = call("mask", {**scope, "files": [file], "hide": ["별빛반"]})["files"]
        assert load_workbook(item["path"]).active["A1"].value == "[학생2]"
        back, = call("restore", {**scope, "files": [{**file, "path": item["path"]}]})["files"]
        assert load_workbook(back["path"]).active.title == title


def test_재적용도_새로_생긴_미리보기와_속성을_지우고_인쇄_설정은_알리지_않는다(tmp_path):
    import zipfile
    from pptx import Presentation

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    deck = Presentation()
    deck.core_properties.author = "CreatorXYZ"
    src = tmp_path / "그림.pptx"
    deck.save(src)
    file = {"id": "f", "path": str(src), "out": str(tmp_path / "out")}
    item, = call("mask", {**scope, "files": [file], "reapply": True})["files"]
    assert "unread" not in item
    with zipfile.ZipFile(item["path"]) as z:
        assert any(n.endswith(".bin") for n in z.namelist())
        assert b"CreatorXYZ" not in z.read("docProps/core.xml")
        assert not any("thumbnail" in n.lower() for n in z.namelist())


def test_hide는_호칭이_없는_한_글자도_가리고_이미_적힌_표기는_지킨다(tmp_path):
    call = start(tmp_path)
    scope = {"scope": "일"}
    call("scope/open", scope)
    texts = {"m": "별 7 [학생1]"}
    result = call("mask", {**scope, "texts": texts, "hide": ["별", "7"]})
    assert result["texts"]["m"] == "[학생2] [학생3] [학생1]"
    assert call("check", {**scope, "texts": {"m": "별"}})["left"] == ["m"]
    back = call("restore", {**scope, "texts": result["texts"]})
    assert back == {"texts": texts, "files": [], "unknown": ["[학생1]"]}


@pytest.mark.parametrize("reapply", [False, True])
def test_재적용에서_JSON_키에_값이_남으면_사본을_내주지_않는다(tmp_path, monkeypatch, reapply):
    import privacy

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    src = tmp_path / "설정.json"
    data = '{"별빛반": "별빛반"}'
    src.write_text(data, encoding="utf-8")
    out = tmp_path / "out"
    file = {"id": "f", "path": str(src), "out": str(out)}
    # 변환기가 값만 바꾸고 키를 놓친 경우에도 저장된 사본을 검사해야 한다.
    monkeypatch.setattr(privacy, "convert", lambda source, change: '{"별빛반": "[학생1]"}'.encode())
    with pytest.raises(Fault) as error:
        call("mask", {**scope, "files": [file], "reapply": reapply, "hide": ["별빛반"]})
    assert error.value.code == -32005
    assert src.read_text(encoding="utf-8") == data and not list(out.glob("*"))
    assert not call("review", scope)["pairs"] and not list((tmp_path / "home").glob("draft-*"))


def test_가린_JSON에_나중에_배운_말을_키와_값에_같이_적용한다(tmp_path):
    import json
    from pathlib import Path

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    src = tmp_path / "자료.json"
    data = '{"운동장": 1, "메모": "운동장"}'
    src.write_text(data, encoding="utf-8")
    file = {"id": "f", "path": str(src), "out": str(tmp_path / "first")}
    first, = call("mask", {**scope, "files": [file]})["files"]
    old = Path(first["path"])
    before = old.read_bytes()
    assert json.loads(before) == json.loads(data)
    call("teach", {**scope, "hide": ["운동장"]})
    copy = {**file, "path": str(old), "out": str(tmp_path / "again")}
    result = call("mask", {**scope, "files": [copy], "marked": True, "reapply": True})
    fake, = result["added"]
    made, = result["files"]
    assert fake != "운동장"
    assert json.loads(Path(made["path"]).read_bytes()) == {fake: 1, "메모": fake}
    assert call("check", {**scope, "files": [{"id": "f", "path": made["path"]}]}) == {"clean": True, "left": []}
    restored, = call("restore", {**scope, "files": [{**file, "path": made["path"]}]})["files"]
    assert json.loads(Path(restored["path"]).read_bytes()) == json.loads(data)
    assert old.read_bytes() == before and src.read_text(encoding="utf-8") == data


@pytest.mark.parametrize("reapply", [False, True])
def test_JSON_키가_가린_뒤_겹치면_항목을_잃지_않고_거절한다(tmp_path, reapply):
    import json

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    fake = call("mask", {**scope, "texts": {"m": "운동장"}, "hide": ["운동장"]})["texts"]["m"]
    src = tmp_path / "자료.json"
    data = json.dumps([{"운동장": 1, fake: 2}])
    src.write_text(data, encoding="utf-8")
    out = tmp_path / "out"
    file = {"id": "f", "path": str(src), "out": str(out)}
    with pytest.raises(Fault) as error:
        call("mask", {**scope, "files": [file], "marked": True, "reapply": reapply})
    assert error.value.code == -32005
    assert src.read_text(encoding="utf-8") == data and not list(out.glob("*"))
    assert not list((tmp_path / "home").glob("draft-*"))


@pytest.mark.parametrize("reapply", [False, True])
def test_사본의_최종_파일명에_확정한_값이_생겨도_거절한다(tmp_path, reapply):
    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    call("mask", {**scope, "texts": {"m": "2"}, "hide": ["2"]})
    src = tmp_path / "자료.json"
    src.write_text("{}", encoding="utf-8")
    # 같은 폴더에 내놓으면 출력 이름이 '자료 (2).json'이 된다.
    file = {"id": "f", "path": str(src), "out": str(tmp_path)}
    with pytest.raises(Fault) as error:
        call("mask", {**scope, "files": [file], "reapply": reapply})
    assert error.value.code == -32005
    assert list(tmp_path.glob("*.json")) == [src] and src.read_bytes() == b"{}"


def test_아테나_학교_양식은_JSON_키를_지키고_값만_가렸다_되돌린다(tmp_path):
    import json
    from athena_guard import Athena

    call = Athena(tmp_path / "home", tmp_path / "works").call
    call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    scope = {"scope": "일"}
    call("scope/open", scope)
    fake = call("mask", {**scope, "texts": {"m": "운동장"}, "hide": ["운동장"]})["texts"]["m"]
    src = tmp_path / "kit.json"
    data = {"운동장": [{"운동장": "운동장"}]}
    src.write_text(json.dumps(data), encoding="utf-8")
    params = {**scope, "files": [str(src)]}
    call("athena/mask", params)
    assert json.loads(src.read_bytes()) == {"운동장": [{"운동장": fake}]}
    call("athena/mask", {**params, "back": True})
    assert json.loads(src.read_bytes()) == data


@pytest.mark.parametrize("reapply", [False, True])
def test_JSON에서_가리기로_한_소수도_검사하고_바꾼다(tmp_path, reapply):
    import json
    from pathlib import Path

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    fake = call("mask", {**scope, "texts": {"m": "87.5"}, "hide": ["87.5"]})["texts"]["m"]
    src = tmp_path / "점수.json"
    src.write_text('[87.5, 88.5, true]', encoding="utf-8")
    file = {"id": "f", "path": str(src)}
    assert call("check", {**scope, "files": [file]}) == {"clean": False, "left": ["f"]}
    made, = call("mask", {**scope, "files": [{**file, "out": str(tmp_path / "out")}], "reapply": reapply})["files"]
    assert json.loads(Path(made["path"]).read_bytes()) == [fake, 88.5, True]


@pytest.mark.parametrize("text,hide", [("민준상담 민준보고서", ["민준"]), ("Quorvexalind", ["Quorvexa", "vexalind"]),
                                       ("[학번20315] 확인", ["20315"]), ("점수 87.5", ["87.5"])])
def test_hide는_붙은_말과_원래_적힌_표기_속에서도_나가지_않는다(tmp_path, text, hide):
    call = start(tmp_path)
    scope = {"scope": "일"}
    call("scope/open", scope)
    texts = call("mask", {**scope, "texts": {"m": text}, "hide": hide})["texts"]
    assert not any(word in texts["m"] for word in hide)
    assert call("check", {**scope, "texts": {"m": text}})["left"] == ["m"]
    assert call("restore", {**scope, "texts": texts})["texts"] == {"m": text}


def test_열지_않은_범위는_지우지_않는다(tmp_path):
    start(tmp_path)("scope/open", {"scope": "일"})
    call = start(tmp_path)
    with pytest.raises(Fault) as error:
        call("scope/delete", {"scope": "일"})
    assert error.value.code == -32003
    assert not call("scope/open", {"scope": "일"})["created"]


def test_재적용은_사본에_원래_있던_표기를_새_값에_주지_않는다(tmp_path):
    from pathlib import Path

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    src = tmp_path / "[학생1].txt"
    src.write_text("[학생2] 여울반", encoding="utf-8")
    file = {"id": "f", "path": str(src), "out": str(tmp_path / "out")}
    item, = call("mask", {**scope, "files": [file], "reapply": True, "hide": ["여울반"]})["files"]
    back, = call("restore", {**scope, "files": [{"id": "f", "path": item["path"], "name": item["name"], "out": str(tmp_path / "back")}]})["files"]
    assert back["name"] == src.name and Path(back["path"]).read_text(encoding="utf-8") == "[학생2] 여울반"


def test_hide로_먼저_안_수도_숫자_칸에서는_숫자로_돌아온다(tmp_path):
    import json
    from pathlib import Path
    from openpyxl import Workbook, load_workbook

    call = start(tmp_path / "home")
    scope = {"scope": "일"}
    call("scope/open", scope)
    row, data = [20315, 87.5, 88.5, "020316"], {"학번": 20315, "점수": [87.5, 88.5, True]}
    book = Workbook()
    book.active.append(row)
    book.save(tmp_path / "표.xlsx")
    (tmp_path / "표.json").write_text(json.dumps(data), encoding="utf-8")
    for name, read, want in (("표.xlsx", lambda p: [c.value for c in load_workbook(p).active[1]], row),
                             ("표.json", lambda p: json.loads(Path(p).read_text(encoding="utf-8")), data)):
        file = {"id": "f", "path": str(tmp_path / name), "out": str(tmp_path / "out")}
        item, = call("mask", {**scope, "files": [file], "hide": ["20315", "87.5", "020316"]})["files"]
        assert "20315" not in str(read(item["path"])) and "87.5" not in str(read(item["path"]))
        back, = call("restore", {**scope, "files": [{**file, "path": item["path"], "out": str(tmp_path / "back")}]})["files"]
        assert read(back["path"]) == want


def test_수의_적는_법이나_이웃한_수와_상관없이_숫자로_되돌린다(tmp_path):
    """87.50으로 알려 준 점수를 놓치거나, 비슷한 다른 점수까지 글로 바꾸면 안 된다."""
    from pathlib import Path

    from openpyxl import Workbook, load_workbook
    guard = Guard(tmp_path / "home")
    guard.call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    row = [87.5, 87.55, 187.5, -87.5, 0.00001, 85, 185, 85.5, 1e-07]
    book = Workbook()
    book.active.append(row)
    book.save(tmp_path / "점수.xlsx")
    (tmp_path / "점수.json").write_text("[87.50, 87.55, 187.5, -87.5, 0.00001, 85, 185, 85.5, 1e-07]", encoding="utf-8")
    for n, name in enumerate(("점수.xlsx", "점수.json") * 2):
        scope = {"scope": f"s{n}"}
        guard.call("scope/open", scope)
        out = guard.call("mask", {**scope, "hide": ["87.50", "0.00001", "85"], **({"reapply": True} if n > 1 else {}),
                                  "files": [{"id": "f", "path": str(tmp_path / name), "out": str(tmp_path / f"o{n}")}]})
        copy = out["files"][0]["path"]

        def read(path):
            return [c.value for c in load_workbook(path).active[1]] if name.endswith("xlsx") else json.loads(Path(path).read_text(encoding="utf-8"))
        shown = read(copy)
        masked = [isinstance(v, str) for v in shown]
        del masked[3]  # -87.5는 다른 수라 가려도 두어도 된다. 되돌아오는지만 본다
        assert masked == [True, False, False, True, True, False, True, False], shown
        assert not guard.call("check", {**scope, "files": [{"id": "f", "path": str(tmp_path / name)}]})["clean"]
        assert guard.call("check", {**scope, "files": [{"id": "f", "path": copy}]})["clean"]
        back = guard.call("restore", {**scope, "texts": {}, "files": [{"id": "f", "path": copy, "out": str(tmp_path / f"b{n}")}]})
        assert read(back["files"][0]["path"]) == row


def test_표에_같은_이름이_되풀이돼도_글을_한_번만_훑는다(monkeypatch):
    """줄마다 글 전체를 다시 훑으면 줄이 열 배일 때 시간이 수십 배가 된다."""
    import ner
    looked = []
    spots = ner.Names._spots
    monkeypatch.setattr(ner.Names, "_read", lambda names, group: names.chances.fill(0.5))
    monkeypatch.setattr(ner.Names, "_spots", lambda names, word: looked.append(word) or spots(names, word))
    names = ner.Names(["여울반\n" * 50])
    assert {names.chance("여울반") for _ in range(50)} == {0.5} and looked == ["여울반"]
    names.recall("새말")
    assert names.chance("새말") == 0  # 글을 더한 뒤에는 다시 본다


def test_이_범위에서_읽은_글은_다시_읽지_않고_아는_값은_가린다(tmp_path, monkeypatch):
    """에이전트는 말마다 지난 대화를 통째로 다시 보낸다. 다시 읽으면 느리고, 보낸 말을 뒤늦게 이름으로 보면 대화가 끊긴다."""
    import ner
    reads = []

    def read(names, group):
        reads.append("\n".join(text for _, text in group))
        for at, text in group:
            names.chances[at:at + len(text)] = 0
    monkeypatch.setattr(ner.Names, "_read", read)
    for reopened in (False, True):
        guard = Guard(tmp_path / "home")
        guard.call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
        guard.call("scope/open", {"scope": "s"})
        texts = {"a": "들은 말을 적어 줘", "b": "여울반 자료"}
        reads.clear()
        guard.call("mask", {"scope": "s", "texts": texts})
        assert ("들은 말" in "".join(reads)) is not reopened
        reads.clear()
        out = guard.call("mask", {"scope": "s", "texts": {**texts, "c": f"새 말 {reopened}"}, "hide": ["여울반"]})
        assert out["texts"]["b"] == "[학생1] 자료"
        assert "새 말" in "".join(reads) and "들은 말" not in "".join(reads)


def test_파일을_읽어_준_줄_번호는_학번이_아니다():
    import privacy
    book = privacy.Book()
    book.add("김하늘", "이름")
    privacy._find_numbers(book, ["00002| 김하늘 상담\n01000| 김하늘 상담", "20315 김하늘", "001234| 김하늘"])
    assert [p["real"] for p in book.pairs] == ["김하늘", "20315", "001234"]


def test_표기를_펼쳐_읽을_글은_글자가_같아도_다시_읽는다(tmp_path):
    guard = Guard(tmp_path / "home")
    guard.call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    guard.call("scope/open", {"scope": "s"})
    guard.call("mask", {"scope": "s", "texts": {"t": "성명"}, "hide": ["성명"]})
    guard.call("mask", {"scope": "s", "texts": {"t": "[학생1] 정원"}})
    out = guard.call("mask", {"scope": "s", "marked": True, "texts": {"t": "[학생1] 정원"}})
    assert "정원" not in out["texts"]["t"]


def test_float에_다_담기지_않는_소수도_가린다(tmp_path):
    from pathlib import Path
    guard = Guard(tmp_path / "home")
    guard.call("initialize", {"protocol": "0.3", "host": {"name": "test", "version": "1"}})
    guard.call("scope/open", {"scope": "s"})
    (tmp_path / "수.json").write_text("[87.1234567890123456789, 1.50, 90.5, 90.50]", encoding="utf-8")
    out = guard.call("mask", {"scope": "s", "hide": ["87.1234567890123456789", "90.5"], "reapply": True,
                              "files": [{"id": "f", "path": str(tmp_path / "수.json"), "out": str(tmp_path / "out")}]})
    shown = json.loads(Path(out["files"][0]["path"]).read_text(encoding="utf-8"))
    assert isinstance(shown[0], str) and "87" not in shown[0] and shown[1] == 1.5
    assert all(isinstance(v, str) for v in shown[2:])  # 같은 수를 다르게 적어도 둘 다 가린다
    assert guard.call("check", {"scope": "s", "files": [{"id": "f", "path": str(tmp_path / "수.json")}]})["left"] == ["f"]


def test_가린_것이_없으면_풀어_적힌_한글도_받은_그대로다(tmp_path):
    from unicodedata import normalize
    call, address = start(tmp_path / "home"), normalize("NFD", "https://a.kr/급식 안내.pdf")
    call("scope/open", {"scope": "일"})
    texts = call("mask", {"scope": "일", "texts": {"url": address, "m": normalize("NFD", "별빛반")}, "hide": ["별빛반"]})["texts"]
    assert texts["url"] == address and "별빛반" not in normalize("NFC", texts["m"])
    assert call("restore", {"scope": "일", "texts": {"url": address}})["texts"]["url"] == address
