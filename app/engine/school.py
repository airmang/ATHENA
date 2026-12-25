"""hwpx-school MCP를 지금 작업의 폴더 안에서만 움직이게 띄운다. hwpx-school의 파이썬으로 실행한다."""
import functools
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from contextvars import ContextVar
from pathlib import Path

from hwpx_school_mcp import engines, server
from hwpx_school_mcp.friendly import Answer, stopped


WORK = Path(os.environ.get("SCHOOL_WORK_DIR", ""))
if not WORK.is_absolute() or not WORK.is_dir():
    sys.exit("SCHOOL_WORK_DIR이 없어 띄우지 않습니다.")
WORK = WORK.resolve()
FILES = {"manuscript", "hwp_file", "previous_dir", "edited_hwpx", "form_file", "plan_json", "fill_json", "names_file", "source_file",
         "last_result_file", "rules_json", "first_file", "second_file", "body_json", "last_year_json", "source", "blank_form", "plan_md",
         "document", "out_file", "out_dir"}
# 교사가 넣은 사진의 원본(사진1.jpg). 앱의 자리라 AI의 도구로는 읽지 못한다. 엔진은 그림을 원고나 계획 파일 옆에서 찾는다.
PICTURES = Path(os.environ.get("SCHOOL_PICTURES") or WORK.parent / "그림 없음")
PLANS = {"manuscript", "plan_json"}  # 그림을 받는 인자: 시험지·학습지·수행평가의 원고, 보고서의 계획
WAIT = 60 * 45  # 앱의 답을 기다리는 시간(초). office.py의 WAIT와 같다.
NAMES = {"kit", "form", "name", "standard"}  # 등록된 양식 이름. 경로로는 받지 않는다.
# 실명 대응은 앱이 맡는다. AI가 부르면 대응표 자리가 드러난다.
# exam_form_check는 등록 중인 양식(.초안)을 찾지 못해 없다고 하거나 다른 양식을 보고 다 됐다고 한다. 같은 점검은 exam_kit_finish가 한다.
HIDDEN = {"pseudonymize_document", "restore_real_names", "exam_form_check"}
engines.output_dir = lambda: WORK / "작업"
# 학교 양식 설정은 이 일의 폴더에 두고 쓴다. 작업 폴더 안에 두면 앱이 이름을 가리며 파일을 고쳐, 내용으로 고정한 원안지가 달라진다.
# 모든 일에서 쓸 것은 등록을 마칠 때 앱이 가져가 다음 일의 이 자리에 놓는다. PC의 공용 양식 폴더는 건드리지 않는다.
engines.home_dir = lambda: WORK / "작업"
engines.forms_dir = lambda: WORK / "학교양식"
KIT_FILES = ("kit.json", "habits.json", "rules.json", "결정표.md")  # 등록하며 AI가 쓰는 파일. 해부.md는 읽기만 한다.
# 등록을 마치기 전에 kit.json을 본다. 값의 꼴(묶음·목록·수·글)을 이 양식의 초안과 엔진의 합성 견본에 견준다.
# 꼴이 틀린 값은 양식 검사를 그냥 지나가고 시험지를 만들 때에야 파이썬 오류로 멈춘다. 읽다가 난 오류도 까닭 한 줄로 준다.
# 양식 검사까지 지나면 짧은 원고로 시험지를 한 번 짜 본다(렌더 없이, 한글 없이 1초 안쪽). 등록을 마쳤다고 조판이 되는 것은 아니어서,
# 번호 견본이나 세트 표지처럼 조판할 때에야 읽는 값은 여기서만 걸린다. 조판이 멈추거나 문항 머리를 못 찾을 때만 막는다.
# 머리 값으로 채운 자리와 문서 검사 결과는 알리기만 한다. 양식마다 적는 것이 달라, 값으로 따져 막으면 맞는 양식을 막는다(두 번 그랬다).
CHECK = """import json, sys, traceback
from pathlib import Path
from exam_kit import kit, onboard
root = Path(sys.argv[1])
HEAD = {"양식": "확인", "학년도": "2099", "학년": "1", "학기": "1", "차": "1", "과목": "조판확인과목", "과목코드": "77", "시행": "3.9.(월) 1교시",
        "대상": "1학년 1반~2반", "인쇄": "10매 * 1묶음", "출제교사": "조판확인교사", "만점": "100", "논술형": "false", "답항": "2행부터"}
# 첫 문항은 답지 자리를 엔진이 고르게 두고(탭 자리를 읽는다) 둘째는 다섯 줄로 둔다. 글은 양식의 견본 글과 겹치지 않을 말로 쓴다
BODY = "".join(f"\\n## {n}. [50점]{mark}\\n조판확인용 {n}번 물음글\\n\\n*① 조판확인 ㄱ\\n② 조판확인 ㄴ\\n③ 조판확인 ㄷ\\n④ 조판확인 ㄹ\\n⑤ 조판확인 ㅁ\\n" for n, mark in ((1, ""), (2, " {답항=5행}")))
def trial(k, form):
    # build()가 렌더 앞에서 하는 차례 그대로다. 쪽수는 렌더가 정하므로 아무 수나 넣어 그 자리가 있는지만 본다
    from exam_kit.compose import compose
    from exam_kit.prepare import finalize_form, prepare_document
    from exam_kit.scan import scan_markdown
    from exam_kit.slots import fill_slots, fill_total_pages
    from exam_kit.verify import errors, question_heads, verify_document
    keys = set(k.front_matter["required"]) | set(k.front_matter["optional"])
    scan = scan_markdown("---\\n" + "".join(f"{key}: {value}\\n" for key, value in HEAD.items() if key in keys) + "---\\n" + BODY, k.front_matter)
    doc, prepared = prepare_document(form, k)
    filled = fill_slots(doc, k, scan.front, question_count=len(scan.questions), total_points=sum(q.points or 0.0 for q in scan.questions))
    prepared = prepared.refresh(doc)
    compose(doc, scan, k, answer_key=False, image_root=form.parent, flow=k.pack == "flow")
    finalize_form(doc, k, prepared)
    if len(question_heads(doc)) != len(scan.questions):
        return [f"원고는 {len(scan.questions)}문항인데 조판한 문서에서 문항 머리를 {len(question_heads(doc))}개 찾았다. number와 leftover_prefix, styles를 본다."], filled, []
    fill_total_pages(doc, k, 3)
    # 문서 검사는 막지 않고 알리기만 한다. 시험용 값이 양식의 자리표시와 같으면 채우고도 미확정으로 읽히는 등, 이 원고라서 걸리는 것이 섞인다
    return [], filled, [f"{f.code} {f.msg}" for f in errors(verify_document(doc, k, expect_answers=None, answer_key=False, draft=False))]
step = "kit.json을 읽다"
kind = lambda v: {dict: "{ } 묶음", list: "[ ] 목록", str: "글", bool: "true/false", int: "수", float: "수"}.get(type(v), "null")
def shape(want, eg, got, at, loose=False):
    loose = loose or want == onboard.TODO  # 초안이 정하지 않은 값은 견본의 꼴을 따른다. 견본은 한 학교의 보기라 그 안에서 null(쓰지 않음)은 막지 않는다
    want = eg if want == onboard.TODO else want
    if want is None or loose and got is None:
        return []
    if kind(want) != kind(got):
        return [f"{at}: {kind(want)}이어야 하는데 {kind(got)}이다"]
    if not isinstance(want, dict):
        return []
    # 빠진 열쇠는 여기서 따지지 않는다. 엔진이 기본값으로 채우는 것이 있고, 꼭 있어야 하는 것은 아래에서 읽다가 걸린다.
    return [line for key, value in want.items() if key in got for line in shape(value, eg.get(key) if isinstance(eg, dict) else None, got[key], f"{at}{key}.", loose)]
try:
    d = json.loads((root / "kit.json").read_text(encoding="utf-8"))
    if not isinstance(d, dict) or not isinstance(d.get("form"), dict) or not (root / str(d["form"].get("basename"))).is_file():
        sys.exit("kit.json은 초안의 꼴 그대로여야 하고 form.basename은 초안에 적힌 양식 파일 이름 그대로 둔다.")
    todo = onboard.todo_paths(d)
    if todo:
        sys.exit(f"아직 TODO인 곳: {', '.join(todo)}")
    form, example = root / d["form"]["basename"], Path("kits/synthetic/kit.json")
    wrong = [line.replace(".:", ":") for line in shape(onboard.draft_kit(form, str(d.get("kit", ""))), json.loads(example.read_text(encoding="utf-8")) if example.is_file() else {}, d, "")]
    if wrong:
        sys.exit("값의 꼴이 틀린 곳(초안과 exam 스킬의 학교-등록 안내의 꼴대로 고친다): " + "; ".join(wrong))
    loaded = kit.load_kit(root)
    wrong = kit.verify_kit(loaded, form_path=form)
    if not wrong:
        step = "짧은 원고로 시험 조판을 하다"
        wrong, filled, seen = trial(loaded, form)
        wrong = [f"짧은 원고로 시험 조판을 했더니 걸렸다. {line}" for line in wrong]
        if not wrong:
            print("짧은 원고로 시험 조판을 해 보았습니다. 원고 머리의 값으로 채운 자리: " + (", ".join(filled) or "없음") + "(출제교사 칸과 총쪽수는 따로 채워 여기에 안 나올 수 있습니다). 양식의 머리에 시험마다 바뀌는 글인데 채우는 자리로 적지 않은 곳이 있으면 kit.json에 더 적고 다시 마칩니다."
                  + (" 시험 조판한 문서의 검사에서 나온 것(시험용 값 때문일 수 있으니 까닭을 살핍니다): " + "; ".join(seen)[:600] if seen else ""))
except Exception as error:
    last = traceback.extract_tb(error.__traceback__)[-1]
    wrong = [" ".join(f"{step} 멈췄다. {type(error).__name__}: {error}".split()) + ("" if (last.line or "raise").startswith("raise") else f" ({Path(last.filename).name}의 {last.name}: {last.line})")]
sys.exit("\\n".join(wrong) or 0)
"""
os.environ["HWPX_SCHOOL_HOME"] = str(WORK / "작업")


if PYTHON := os.environ.get("SCHOOL_PYTHON"):  # 설치한 앱에는 uv가 없다. 엔진을 앱에 든 파이썬으로 바로 돌린다
    def run(engine: str, args: list[str], *, timeout: int = engines.SHORT, module: bool = True) -> engines.Run:
        # module이 아니면 args는 "python"으로 시작한다
        try:
            done = subprocess.run([PYTHON, "-X", "utf8", "-W", "ignore", *(["-m", *args] if module else args[1:])], cwd=engines.repo_root() / engine,
                                  capture_output=True, encoding="utf-8", errors="replace", timeout=timeout, stdin=subprocess.DEVNULL)
        except subprocess.TimeoutExpired:
            return engines.Run(124, "", "TIMEOUT", timed_out=True)
        return engines.Run(done.returncode, done.stdout, done.stderr)
    engines.run, engines.uv_path, engines.sync = run, lambda: PYTHON, lambda engine: engines.Run(0, "", "")

ROOM = ContextVar("room")  # 이번 호출만 쓰는 임시 자리
AWAY = ContextVar("away")  # 이번 호출에서 일 폴더 밖의 파일을 열려다 막힌 엔진
if not os.environ.get("SCHOOL_OPEN"):  # 보호를 끈 일은 그대로 돌린다. 켠 일의 엔진은 일 폴더와 임시 자리의 파일만 연다(fence.py)
    def fenced(engine: str, args: list[str], *, timeout: int = engines.SHORT, module: bool = True, plain=engines.run) -> engines.Run:
        done = plain(engine, ["python", "-W", "ignore", str(Path(__file__).with_name("fence.py")), ROOM.get(), str(WORK), *(["-m", *args] if module else args[1:])], timeout=timeout, module=False)
        if "이 일의 폴더 밖의 파일" in done.text:  # 엔진은 권한 오류를 한글에서 열려 있는 것으로 알린다. confine이 까닭을 알리게 한다
            AWAY.get().append(engine)
        return done
    engines.run = fenced


def inside(value: str) -> str:
    path = (WORK / os.path.expanduser(os.path.expandvars(value.strip()))).resolve()
    if path != WORK and WORK not in path.parents:
        raise PermissionError
    return str(path)


def clean(value, *more):
    """답에 든 이 컴퓨터의 폴더 자리를 지운다."""
    if isinstance(value, str):
        # 윈도는 같은 폴더를 c:/users처럼 적거나, 긴 계정 이름을 KIMGYU~1처럼 줄여 적기도 한다
        for root in (*more, str(WORK), str(engines.home_dir()), str(engines.repo_root()), os.path.expanduser("~")):
            value = re.sub(r"[\\/]+".join(map(re.escape, re.split(r"[\\/]+", root))) + r"[\\/]*", "", value, flags=re.I)
        return re.sub(r"[a-z]:[\\/]+users[\\/]+[^\\/\s]{1,6}~\d[\\/]*", "", value, flags=re.I)
    if isinstance(value, dict):
        return {clean(k, *more): clean(v, *more) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [clean(v, *more) for v in value]
    return value


def beside(given: dict, room: str) -> None:
    """사진 이름표가 적힌 원고나 계획은 이번 호출만 쓰는 임시 자리(room)에 그 사진과 함께 사본을 두고 거기서 만든다. 사진을 AI의 폴더로 가져오지 않는다."""
    for key in PLANS & given.keys():
        if isinstance(given[key], str) and Path(given[key]).is_file():
            text = Path(given[key]).read_text(encoding="utf-8", errors="ignore")
            if [shutil.copy2(picture, room) for picture in PICTURES.glob("사진*") if picture.name in text]:
                given[key] = shutil.copy2(given[key], room)


def confine(function, files=FILES):
    @functools.wraps(function)
    def wrapped(**given):
        try:
            for key, value in given.items():
                if not isinstance(value, str) or not value:
                    continue
                if key in files:
                    given[key] = inside(value)
                elif key in NAMES and (set(value) & set("/\\:") or ".." in value):  # 경로 탓으로 돌리면 AI가 엉뚱한 인자(out_dir)를 고친다
                    return Answer("멈춤", f"{key}에는 파일 자리가 아니라 등록한 양식의 이름만 적습니다(받은 값: {value}). 등록한 이름은 list_school_forms로 보고, 등록한 양식의 기본 서식을 쓰려면 {key}를 비웁니다.").as_dict()
                elif key == "text" and "\n" not in value.strip() and len(value) < 260 and (WORK / os.path.expanduser(os.path.expandvars(value.strip()))).is_file():
                    given[key] = inside(value)  # 실제로 있는 파일일 때만 경로다. "1. 관련: 계획.hwpx" 같은 한 줄 본문은 글이다.
            room = tempfile.mkdtemp()
            ROOM.set(room); AWAY.set([])
            try:
                beside(given, room)
                out = function(**given)
                if AWAY.get():
                    raise PermissionError
                return clean(out, room)
            finally:
                shutil.rmtree(room, ignore_errors=True)
        except PermissionError:
            return Answer("멈춤", "지금 작업 폴더 밖의 파일은 쓸 수 없습니다. '자료/이름', '작업/이름', '결과/이름'으로 적고, 원고와 계획, 서식 설정 안에 적는 그림과 문서도 이 폴더의 것만 적으세요.").as_dict()
    return wrapped


def _kit(name: str, file: str = "") -> Path:
    """등록 중인 원안지는 '.초안' 아래에 둔다. 덜 끝낸 설정이 등록된 양식으로 잡히면 다른 시험지 도구가 그것으로 일하다 깨진다."""
    if not name.strip() or file not in ("", "해부.md", *KIT_FILES) and not (file.endswith(".빈칸.json") and not set(file) & set("/\\:")):
        raise ValueError(f"양식 이름과 파일 이름({', '.join(KIT_FILES)}, 해부.md, 서식 이름.빈칸.json)을 확인하세요.")
    draft = engines.forms_dir() / ".초안" / name.strip()
    return (draft if draft.exists() else engines.forms_dir() / name.strip()) / file


def _is_form(name: str) -> bool:
    """form_register로 넣은 서식 설정인지. 시험지 양식과 같은 폴더와 kit.json을 쓰지만 내용은 서로 다르다."""
    try:
        return "서식" in json.loads(_kit(name, "kit.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False


def _keep(name: str) -> str:
    """다음 일에서도 쓰게 앱의 학교 양식에 넣어 달라고 한다. office.py의 _app과 같은 통로."""
    import http.client
    try:
        place = json.loads((WORK / "앱.json").read_text(encoding="utf-8"))
        line = http.client.HTTPConnection("127.0.0.1", place["port"], timeout=WAIT)
        line.request("POST", "/", json.dumps({"do": "kit", "path": name.strip(), "key": place["key"]}).encode("utf-8"))
        answer = json.loads(line.getresponse().read())
        return answer.get("ok") or "학교 양식에는 넣지 못했다: " + answer["error"]
    except (OSError, ValueError, KeyError):
        return "앱에 닿지 못해 학교 양식에는 넣지 못했다. 이 일에서만 쓴다."


def _marked(*names: str) -> dict | None:
    """가린 표시([학생1])는 이 일에서만 통해, 그런 이름의 양식은 다 등록해도 앱이 학교 양식에 넣지 않는다(school.cjs의 saveKit). 시작할 때 알린다."""
    if any(re.search(r"\[[가-힣]{1,6}\d+\]", name) for name in names):
        return Answer("멈춤", "양식 이름에 [학생1] 같은 가린 표시가 들어 있습니다. 표시가 없는 다른 이름(예: 가온고-지필평가)으로 등록합니다.").as_dict()


@server.mcp.tool(title="원안지 등록 시작")
def exam_kit_draft(form_file: str, name: str) -> dict:
    """학교의 빈 원안지 양식(.hwpx)을 시험지 양식으로 등록하기 시작한다. name은 양식 이름(예: 가온고-지필평가).
    양식을 해부한 보고(해부.md)와 설정 초안(kit.json)을 만든다. 초안에서 판단이 필요한 값은 "TODO"다.
    exam_kit_read로 둘과 견본.json(다 채운 보기)을 읽고, exam 스킬의 학교-등록 안내대로 값을 정해 exam_kit_write로 kit.json을 채운 뒤 exam_kit_finish로 마친다."""
    if marked := _marked(name):
        return marked
    folder = engines.forms_dir() / ".초안" / name.strip()
    if _kit(name).exists():
        return Answer("멈춤", f"'{name}'은 이미 있습니다. exam_kit_read로 이어서 하거나 다른 이름으로 시작합니다.").as_dict()
    folder.mkdir(parents=True)
    try:
        form = shutil.copy2(form_file, folder)
        for args in (["scan", form, "--out", str(folder / "해부.md")], ["draft", form, "--name", name.strip(), "--out", str(folder)]):
            done = engines.run("exam", ["exam_kit.onboard", *args])
            if done.code:
                raise OSError(done.text)
    except OSError as error:  # 이번에 만든 폴더만 치운다
        shutil.rmtree(folder)
        return stopped(str(error)).as_dict()
    return Answer("완성", "해부 보고와 설정 초안을 만들었습니다. " + done.text[-1500:], 파일={"해부 보고": "해부.md", "설정 초안": "kit.json"}).as_dict()


@server.mcp.tool(title="원안지 등록 파일 읽기")
def exam_kit_read(name: str, file: str, start: int = 0) -> dict:
    """등록 중이거나 등록한 시험지 양식의 파일을 읽는다. file은 해부.md, kit.json, habits.json, rules.json, 결정표.md, 견본.json 가운데 하나. 길면 start로 이어 읽는다.
    견본.json은 가상 양식 하나를 끝까지 채운 kit.json(학교-등록 안내의 합성 킷)이다. 값의 꼴은 여기서 보고, 값 자체는 받은 양식에서 정한다. 인터넷에서 찾지 않는다.
    form_register로 넣은 서식 설정의 kit.json과 빈칸 목록('서식 이름.빈칸.json')도 이것으로 읽는다."""
    text = (engines.repo_root() / "exam/kits/synthetic/kit.json" if file == "견본.json" else _kit(name, file)).read_text(encoding="utf-8")
    return {"글": text[start:start + 30000], **({"이어 읽을 start": start + 30000} if len(text) > start + 30000 else {})}


@server.mcp.tool(title="원안지 등록 파일 쓰기")
def exam_kit_write(name: str, file: str, content: str) -> str:
    """등록 중인 시험지 양식의 kit.json, habits.json, rules.json, 결정표.md를 통째로 쓴다. exam_kit_draft로 시작한 양식에만 쓴다.
    form_register로 넣은 서식 설정은 칸 이름을 짝지은 kit.json만 이것으로 쓴다."""
    if file not in KIT_FILES or not _kit(name, "kit.json").exists():
        raise ValueError(f"exam_kit_draft나 form_register로 시작한 양식의 {', '.join(KIT_FILES)}만 쓸 수 있습니다.")
    if file == "kit.json" and ("서식" in json.loads(content)) != _is_form(name) or _is_form(name) and file != "kit.json":
        raise ValueError("시험지 양식과 서식 설정은 서로 바꿔 쓸 수 없습니다. 서식 설정에는 \"서식\"이 든 kit.json만 씁니다.")
    if file.endswith(".json"):
        json.loads(content)
    _kit(name, file).write_text(content, encoding="utf-8")
    return f"{file}을 썼습니다."


@server.mcp.tool(title="원안지 등록 마치기")
def exam_kit_finish(name: str) -> dict:
    """등록을 마친다. kit.json에 TODO가 없고 양식과 맞는지 검사하고, 맞으면 다음 일에서도 쓰게 앱의 학교 양식에 넣어 달라고 한다.
    앱이 넣지 않았으면 그 까닭이 안내에 나온다. 그때도 이 일에서는 exam_build에 kit으로 이 이름을 적어 쓸 수 있다.
    form_register로 넣은 서식 설정은 form_check_mapping이 다 맞았다고 할 때 학교 양식 창에서 교사가 확인할 수 있다."""
    if _is_form(name):
        return tools["form_check_mapping"].fn(kit=name)
    done = engines.run("exam", ["python", "-c", CHECK, str(_kit(name))], module=False)
    if done.code:
        return Answer("확인할 곳 있음", "아직 등록을 마칠 수 없습니다. 값의 꼴은 exam_kit_read의 견본.json에서 보고, 고친 뒤 다시 부릅니다.", 고칠_곳=[done.text[:2000]]).as_dict()
    if _kit(name).parent.name == ".초안":
        if (engines.forms_dir() / name.strip()).exists():
            return Answer("멈춤", f"'{name.strip()}'은 이미 있는 다른 양식의 이름입니다. 다른 이름으로 다시 시작합니다.").as_dict()
        shutil.move(_kit(name), engines.forms_dir() / name.strip())
    return Answer("완성", f"'{name.strip()}' 등록을 마쳤습니다. {_keep(name)} {done.stdout.strip()}".strip()).as_dict()


def keep(function, check):
    """서식의 칸이 다 맞으면(form_check_mapping이 완성) 시험지 양식처럼 학교 양식에 넣는다. 보기 글을 자리로 바꾼 뒤(form_mark)에도 다시 본다."""
    @functools.wraps(function)
    def wrapped(**given):
        out = function(**given)
        if out.get("상태") == "완성" and (_kit(given["kit"]) / "kit.json").exists() and not (_kit(given["kit"]) / ".놓음").exists() \
                and (function is check or check(kit=given["kit"]).get("상태") == "완성"):
            out["안내"] += " " + _keep(given["kit"])
        return out
    return wrapped


def own(function):
    """시험지 양식이나 학교 양식에서 온 설정과 같은 이름으로는 서식을 등록하지 않는다. 그 설정의 kit.json을 고쳐 쓰게 되어 둘 다 깨진다."""
    @functools.wraps(function)
    def wrapped(**given):
        if marked := _marked(given["kit"], given.get("name") or ""):
            return marked
        folder = _kit(given["kit"])
        if (folder / "kit.json").exists() and not _is_form(given["kit"]) or (folder / ".놓음").exists():
            return Answer("멈춤", f"'{given['kit']}'은 이미 있는 다른 양식의 이름입니다. 다른 이름으로 등록합니다.").as_dict()
        return function(**given)
    return wrapped


def shelf(function):
    """교사가 '학교 양식' 창에 넣은 빈 양식은 양식 폴더에 있다. 등록한 설정만 세면 학교 양식이 없다고 답하게 된다."""
    @functools.wraps(function)
    def wrapped(**given):
        out = function(**given)
        forms = sorted(f.name for f in (WORK / "양식").glob("*") if f.is_file() and not f.name.startswith("."))
        if forms and "안내" in out:
            out["안내"] += f" 교사가 학교 양식 창에 넣어 둔 빈 양식(양식 폴더. form_copy로 사본을 만들어 채운다): {', '.join(forms)}."
        return out
    return wrapped


def deliver(function):
    """도구는 작업 폴더에서 만들고, 답의 '파일'에 적힌 문서만 결과 폴더 바로 아래에 사본으로 둔다. 앱은 거기 있는 문서만 교사에게 보인다.
    한 장씩 만든 낱장 폴더, 바뀐 곳을 칠한 확인본, 덮어쓸 때 남는 .bak은 작업 폴더에 남는다."""
    @functools.wraps(function)
    def wrapped(**given):
        draft = False  # AI가 작업 폴더를 짚어 만든 것은 다른 문서에 쓸 중간 파일이다. 결과에 올리면 교사에게 문서로 보인다
        for key in ("out_file", "out_dir"):  # 결과 폴더나 다른 곳에 만들라고 해도 작업 폴더에서 만든다
            if isinstance(given.get(key), str) and (path := Path(given[key])).is_relative_to(WORK / "작업"):
                draft = True
            elif isinstance(given.get(key), str):
                given[key] = None if path in (WORK, WORK / "결과") else str(WORK / "작업" / (path.relative_to(WORK / "결과") if path.is_relative_to(WORK / "결과") else path.name))
        out = function(**given)
        if draft:
            if out.get("파일"):
                out["안내"] = f"{out.get('안내', '')} 작업 폴더에 만들어 교사에게는 보이지 않는다. 교사에게 줄 문서면 out_file이나 out_dir 없이 다시 만든다."
            return out
        files, kept = out.get("파일") or {}, []
        for label, made in list(files.items()):
            if Path(made).is_absolute() and not Path(made).exists():
                del files[label]  # 만들지 않은 파일을 만들었다고 적는 도구가 있다
        if not any(Path(made).is_file() and made.lower().endswith(".hwpx") for made in files.values()):
            # 한 사람 것만 만들어 모아 찍을 파일이 없으면 폴더에 만든 낱장이 결과다
            files |= {file.stem: str(file) for made in files.values() if Path(made).is_dir() for file in sorted(Path(made).glob("*.hwpx"))}
        for label, made in list(files.items()):
            file = Path(made)
            if file.is_file() and file.suffix.lower() == ".hwpx" and "확인본" not in label:  # 한글과 함께 나온 워드 사본은 작업 폴더에 둔다. 교사가 바라면 AI가 결과로 옮긴다
                # '모아찍기.hwpx'처럼 어느 일에나 같은 이름은 만든 폴더 이름을 붙여, 다른 명단으로 만든 것을 덮지 않는다
                name = file.name if file.parent in (WORK / "작업", WORK / "결과") or file.parent.name in file.stem else f"{file.parent.name} {file.name}"
                files[label] = str(file if file.parent == WORK / "결과" else shutil.copy2(file, WORK / "결과" / name))
                kept.append(Path(files[label]).name)
        if kept:
            out["안내"] = f"{out.get('안내', '')} 결과 폴더에 둔 문서: {', '.join(kept)}. 교사에게는 이것만 보이고, 다른 파일은 작업 폴더에 있다."
        return out
    return wrapped


tools = server.mcp._tool_manager._tools
for name in HIDDEN:
    tools.pop(name, None)
for tool in tools.values():
    unknown = {k for k in tool.parameters.get("properties", {}) if k.endswith(("_file", "_dir", "_json", "_md", "_hwpx", "_path"))} - FILES
    if unknown:
        sys.exit(f"막을 줄 모르는 경로 인자가 있어 띄우지 않습니다: {tool.name} {unknown}")
check = tools["form_check_mapping"].fn
wraps = {"form_check_mapping": lambda fn: keep(fn, check), "form_mark": lambda fn: keep(fn, check), "form_register": own, "check_setup": shelf, "list_school_forms": shelf}
for tool in tools.values():
    made = wraps.get(tool.name, lambda fn: fn)(tool.fn)
    # 시험지 도구의 form은 양식 이름이 아니라 원안지 파일이다. 이름으로 보고 막으면 작업 폴더 안의 양식도 "폴더 밖"이라며 거절한다.
    tool.fn = confine(deliver(made) if {"out_file", "out_dir"} & set(tool.parameters.get("properties", {})) else made, FILES | {"form"} if tool.name.startswith("exam_") else FILES)
if __name__ == "__main__":
    server.main()
