"""python-hwpx-automation이 내주는 한글 문서 도구(MCP) 전부를 지금 작업의 폴더 안에서만 움직이게 띄운다.

글자 모양, 문단 모양, 표 서식, 쪽 설정, 머리말, 쪽 번호, 차례, 메모, 그림, 수식, 차트, 누름틀, 메일머지 같은 것을
앱이 따로 만들지 않고 이 라이브러리의 도구를 그대로 쓴다. app/hwpx-tools의 파이썬(MCP 1.x)으로 실행한다.
앱이 하지 않는 것만 뺀다: 한컴 렌더 큐와 지속 작업(이 PC에 없다), 브라우저 미리보기(앱이 보여 준다),
.bak 되돌리기(앱이 판을 남긴다), 인터넷 주소 읽기(작업 폴더의 파일만 다룬다).
"""
import functools
import json
import os
import re
import sys
import tempfile
import warnings
from contextvars import ContextVar
from pathlib import Path

WORK = Path(os.environ.get("SCHOOL_WORK_DIR", ""))
if not WORK.is_absolute() or not WORK.is_dir():
    sys.exit("SCHOOL_WORK_DIR이 없어 띄우지 않습니다.")
WORK = WORK.resolve()
# 라이브러리가 읽는 설정. 파일은 이 일의 폴더 안에서만 찾고 쓴다.
os.environ["HWPX_AUTOMATION_WORKSPACE_ROOTS"] = json.dumps([str(WORK)])
os.environ["HWPX_AUTOMATION_AUTOBACKUP"] = "0"
os.environ["HWPX_AUTOMATION_ALLOW_PRIVATE_NETWORK"] = "0"
os.environ["HWPX_AUTOMATION_PROFILE"] = "full"
os.environ.pop("HWPX_AUTOMATION_TRANSPORT", None)
# 라이브러리는 가정통신문과 공문을 임시 폴더에 먼저 만드는데, 그 자리도 이 일의 폴더 안이어야 쓴다.
if (WORK / "작업").is_dir():
    tempfile.tempdir = str(WORK / "작업")

import schemas  # noqa: F401 - 켜지며 준비를 끝낸다
import edit  # noqa: E402
import school_look
from calc import show  # noqa: E402
from hwpx import HwpxDocument  # noqa: E402
from hwpx._document import layout  # noqa: E402
from hwpx._document.ns import page  # noqa: E402
from hwpx_automation import mail_merge, markdown_plan, workspace  # noqa: E402
from openpyxl.utils import get_column_letter  # noqa: E402

# 고치는 도구는 위 설정과 상관없이 되돌리기용 사본(.bak)을 문서 옆에 만든다. 앱이 판을 따로 남기고, 결과 폴더에 있으면 교사의 문서로 잡히므로
# 사본을 만드는 두 함수가 만들지 않고 없다고 답하게 한다. 만든 뒤 이름으로 찾아 지우면 교사가 비슷한 이름으로 둔 문서까지 지운다.
workspace.backup_replaced_output = lambda *args, **given: workspace.BackupReport(None)  # 다른 모듈이 가져가기 전에 바꾼다
from hwpx_automation import server  # noqa: E402 - 위 설정을 읽으며 켜진다
from hwpx_automation.core import content  # noqa: E402
from hwpx_automation.handlers import content_edit  # noqa: E402
from hwpx_automation.office.authoring import validate_document_plan  # noqa: E402
from hwpx_automation.ops_services import save_policy  # noqa: E402
from mcp import types  # noqa: E402


def _no_copy(self, target, *, target_bytes=None, **given):
    """사본만 만들지 않는다. 덮어쓸 자리에 있던 파일이 온전한 한글 문서인지 보는 일은 원래 함수처럼 한다. 아니면 쓰기 전에 멈춘다."""
    if target_bytes is not None and not self._report_for_bytes(target_bytes, file_path=target)["openSafety"]["ok"]:
        raise self._context._new_error("BACKUP_SOURCE_OPEN_SAFETY_FAILED", "덮어쓸 자리에 있던 파일이 온전한 한글 문서가 아니다.")
    return save_policy._ExactBackupResult(workspace.BackupReport(None))


save_policy.SavePolicy._rotate_and_backup_exact = _no_copy


LEFT_OUT = {"render_submit", "render_status", "render_cancel", "render_health", "render_preview", "verify_question_splits",
            "start_workflow", "get_workflow", "get_workflow_result", "continue_workflow", "approve_workflow_decision",
            "cancel_workflow", "resume_workflow", "undo_last_edit", "mcp_server_health",
            "build_meeting_nameplates"}  # 받은 크기를 쓰지 않고 보통 글씨의 작은 이름 표를 낸다. 명패는 표를 만드는 도구로 만든다
HINT = (" 파일은 '결과/이름.hwpx'처럼 일 폴더 안의 자리로 적는다. 교사에게 줄 문서는 결과 폴더에 같은 이름으로 저장한다."
        " 받은 자료(자료 폴더)와 학교 양식(양식 폴더)은 고치지 말고 copy_document로 결과 폴더에 사본을 만들어 고친다.")


# 이 도구들의 찾기와 바꾸기는 본문과 본문 표의 칸만 본다. 나머지 자리에 남은 수는 outOfScopeMatches로 온다. 그 자리는 앱의 hwpx_edit가 고친다.
ELSEWHERE = "글상자, 머리말, 꼬리말, 각주, 캡션의 글은 이 도구가 바꾸지 않는다. school_office 묶음의 hwpx_spots에 find로 찾아 hwpx_edit로 고친다. 고칠 수 없다고 답하지 않는다."
# 받은 자료, 학교 양식, 공통 자료의 사본은 앱이 놓은 그대로 두어야 다음 말에도 AI가 같은 원본을 본다. 앱은 결과 폴더의 문서만 교사에게 보인다.
# 저장할 자리는 도구마다 다르게 적고(계획 안의 output, 적지 않으면 원본 옆) 인자 이름으로는 다 가릴 수 없다.
# 그래서 인자를 보지 않고, 파이썬이 파일을 쓰고 옮기고 지우기 직전에 부르는 감사 훅에서 실제 자리를 본다.
WRITABLE = ("결과", "작업", ".hwpx")  # .hwpx는 라이브러리가 등록한 템플릿을 적어 두는 자리
WRITES = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND
CHANGES = {"open": 1, "os.mkdir": 1, "os.remove": 1, "os.rmdir": 1, "os.truncate": 1, "os.rename": 2, "os.link": 2, "_winapi.CopyFile2": 2}  # 일과 자리의 수
OWN = {form for root in (WORK, tempfile.gettempdir(), Path(workspace.__file__).parents[1]) for form in (Path(os.path.abspath(root)), Path(root).resolve())}
refused = ContextVar("refused", default=None)  # 지금 부른 도구를 막은 까닭


def _watch(event: str, args: tuple) -> None:
    # 인자의 자리는 라이브러리가 보지만, 템플릿 목록처럼 파일 안에 적힌 자리는 그대로 연다. 임시 폴더와 라이브러리의 견본은 연다. 설치판은 부품을 다른 파이썬의 폴더와 함께 써서 sys.prefix 안에 없다
    if event == "open" and isinstance(args[0], (str, bytes)) and (path := os.fsdecode(args[0])).lower().endswith((".hwpx", ".hwp")):
        place = Path(os.path.abspath(path))  # \\서버\…는 풀어 보기만 해도 접속하므로 글자로 먼저 본다
        if not any(place.is_relative_to(root) for root in OWN) or not any(Path(os.path.realpath(path)).is_relative_to(root) for root in OWN):
            if (found := refused.get()) is not None:
                found.append("지금 작업 폴더 밖의 파일은 쓸 수 없다. 파일 안에 적는 자리도 이 일의 폴더에 있는 것만 적는다.")
            raise PermissionError("이 일의 폴더 밖의 문서는 열지 않는다.")
    if event not in CHANGES or event == "open" and not (args[2] or 0) & WRITES:
        return
    # 옮기기는 원래 자리도 없애므로 둘 다 본다. 베끼기와 잇기는 새 자리만 본다.
    for path in args[:2] if event == "os.rename" else args[CHANGES[event] - 1:CHANGES[event]]:
        if isinstance(path, int):  # 이미 연 파일
            continue
        place = Path(os.path.realpath(os.fsdecode(path)))
        if WORK not in place.parents or place.relative_to(WORK).parts[0] in WRITABLE or event == "os.mkdir" and place.is_dir():
            continue
        if (found := refused.get()) is not None:
            found.append(f"받은 자료, 학교 양식, 공통 자료의 폴더에는 쓰지 않는다(쓰려던 자리: {place.relative_to(WORK).as_posix()}). 저장할 자리를 '결과/이름.hwpx'처럼 결과 폴더로 "
                         "적거나, copy_document로 결과 폴더에 사본을 만들어 그것을 고친다.")
        raise PermissionError("받은 자료의 폴더에는 쓰지 않는다.")


# 리눅스에서는 라이브러리가 폴더를 먼저 열고 이름만으로 쓰는 길이 있어 훅이 자리를 알 수 없다. 윈도와 같은 길로 쓰게 한다.
workspace._descriptor_cas_supported = lambda: False
sys.addaudithook(_watch)


def _refusal(why: str) -> types.ServerResult:
    """AI가 읽을 거절. 도구 안에서 오류로 내면 라이브러리가 까닭을 지우고, 답으로 내면 답의 꼴을 정해 둔 도구에서 깨진다."""
    return types.ServerResult(types.CallToolResult(content=[types.TextContent(type="text", text="하지 않았다: " + why)], isError=True))


async def handle(request: types.CallToolRequest):
    """모든 도구가 지나는 자리. 인터넷 주소는 읽지 않고, 훅이 막아 못 한 일은 까닭을 알린다.
    막힌 쓰기가 있어도 도구가 일을 마쳤으면 그 답을 그대로 준다. 검증 도구는 덤으로 하는 확인에 쓸 임시 사본을 일 폴더에 만들려다 못 만들면 건너뛴다."""
    if (request.params.arguments or {}).get("url"):
        return _refusal("인터넷 주소는 읽지 않는다. 작업 폴더의 파일 자리를 적는다.")
    found = []
    mark = refused.set(found)
    try:
        answer = await library(request)
    finally:
        refused.reset(mark)
    if found and getattr(getattr(answer, "root", answer), "isError", True):  # 인자가 틀리면 isError가 없는 오류(ErrorData)로 온다
        return _refusal(found[0])
    return answer


handlers = server.mcp._mcp_server.request_handlers
library, handlers[types.CallToolRequest] = handlers[types.CallToolRequest], handle


def pointing(function):
    """찾거나 바꾸지 못한 자리가 남았으면 고칠 도구를 알린다."""
    @functools.wraps(function)
    def wrapped(*args, **given):
        made = function(*args, **given)
        return {**made, "남은 곳": ELSEWHERE} if isinstance(made, dict) and made.get("outOfScopeMatches") else made
    return wrapped


BOTH = ("있던 머리말이나 꼬리말의 글이나 쪽 번호가 지워지는 일이다. 함께 두려면 set_header_footer에 text 대신 "
        'content=[{"align": "CENTER", "children": [{"type": "run", "text": "있던 글 "}, {"type": "page_number"}]}]처럼 둘을 한 번에 적는다. '
        '지우는 것이 맞으면 먼저 set_header_footer에 text를 ""로 주어 비운 뒤 다시 부른다.')


def keeping(function):
    """라이브러리는 머리말이나 꼬리말을 새로 쓰면서 있던 글이나 쪽 번호를 지우고, 지운 뒤에 경고만 한다. 비우라고 부른 것이 아니면 저장하지 않고 먼저 불러 보아 멈춘다."""
    @functools.wraps(function)
    def wrapped(*args, **given):
        number = function.__name__ == "set_page_number"
        if number or given.get("text") or given.get("content"):
            with warnings.catch_warnings(record=True) as lost:
                warnings.simplefilter("always")
                # 있던 글은 쪽 번호의 앞뒤 글(prefix, suffix)로 바뀌며 지워지기도 하는데, 라이브러리는 글이 남은 것으로 본다
                function(*args, **{**given, **({"prefix": "", "suffix": ""} if number else {}), "dry_run": True})
            if any("새로 쓰면서" in str(one.message) for one in lost):
                refused.get().append(BOTH)
                raise ValueError(BOTH)
        return function(*args, **given)
    return wrapped


def renumbering(function):
    """한글의 "쪽 번호 매기기"로 넣은 번호는 머리말이나 꼬리말이 아니라 본문에 있어 라이브러리가 보지 않는다. 쪽 번호를 새로 넣거나 그쪽 머리말, 꼬리말을 비울 때 함께 뺀다."""
    @functools.wraps(function)
    def wrapped(doc, *, kind, text=None, content=None, section=None, **given):
        numbered = layout._spec_has(content or [], "number")
        if numbered or not text and not content:
            place = layout._resolve_section(doc, section=section)
            for number, _ in page._controls(place, "pageNum"):
                if numbered or ("TOP" if kind == "header" else "BOTTOM") in number.get("pos", ""):
                    number.getparent().getparent().remove(number.getparent())
                    place.mark_dirty()
        return function(doc, kind=kind, text=text, content=content, section=section, **given)
    return wrapped


layout.set_header_footer = renumbering(layout.set_header_footer)


def filling(function):
    """칸에 글을 쓰거나 찾아 바꾸는 도구는 누름틀 안의 글만 바꾼다. 채운 것으로 적지 않으면 한글은 그 글을 인쇄하지 않는 안내문으로 보므로, 저장할 때 안내문과 달라진 누름틀을 hwpx_edit와 같게 적는다."""
    @functools.wraps(function)
    def wrapped(document, *args, **given):
        for section in document.sections:
            for node in {mark.getparent().getparent().getparent() for mark in section.element.iter("{*}fieldBegin") if mark.get("type") == "CLICK_HERE"}:
                fields = edit.fields(node)
                if edit.fill(node, [[mark, shape, edit.prompt(mark) if mark.get("dirty") != "1" and text else text] for mark, shape, text, *_ in fields]):
                    section.mark_dirty()
        return function(document, *args, **given)
    return wrapped


HwpxDocument.save, HwpxDocument.to_bytes = filling(HwpxDocument.save), filling(HwpxDocument.to_bytes)  # 고치는 도구, 메일머지, 틀 채우기가 모두 여기로 저장한다


def owning(function):
    """합친 칸에 덮인 자리에 쓰면 라이브러리는 합친 칸의 글을 바꾼다. 엑셀처럼 쓰지 않고 알린다."""
    @functools.wraps(function)
    def wrapped(document, table_index, row, col, *args, **given):
        for spot in (spot for table in list(content._iter_tables(document))[table_index:table_index + 1] for spot in table.iter_grid()):
            if (spot.row, spot.column) == (row, col) and not spot.is_anchor:
                refused.get().append(f"row {row}, col {col}은 합친 칸에 덮여 있다. 합친 칸의 글을 바꾸려면 row {spot.anchor[0]}, col {spot.anchor[1]}에 쓴다.")
                raise ValueError("합친 칸에 덮인 자리")
        return function(document, table_index, row, col, *args, **given)
    return wrapped


content_edit.set_cell_text = owning(content_edit.set_cell_text)


# 앱은 결과 폴더 바로 아래의 문서만 교사에게 보인다. 이 도구는 저장할 자리를 적지 않으면 원본 옆에 폴더를 새로 만든다.
MERGE = "output_dir는 꼭 '결과'로 적는다. 결과 폴더 안의 하위 폴더에 만든 문서는 교사에게 보이지 않는다. 문서 이름은 filename_pattern에 '{이름} 가정통신문.hwpx'처럼 적는다. 엑셀 명단은 열어 둔 시트의 첫 줄이 머리 줄이어야 한다. 제목이 위에 있거나 csv 명단을 읽지 못하면 file_read로 읽어 data_rows로 준다."
mail_merge._SAFE_FILENAME_RE = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')  # 라이브러리는 문서 이름의 [학생1]을 _학생1_로 바꿔 앱이 이름을 되돌리지 못한다. 파일 이름에 못 쓰는 글자만 뺀다
# 라이브러리는 {{학생 이름}}, {{반/번호}}, {{1희망}}처럼 띄어쓰기나 빗금이 있거나 숫자로 시작하는 이름을 자리로 보지 않아, 채우지 않고 남았다고도 하지 않는다.
mail_merge._PLACEHOLDER_RE = re.compile(mail_merge._PLACEHOLDER_RE.pattern.replace(f"<brace_key>{mail_merge._KEY}", r"<brace_key>[^\s{}](?:[^{}\n]*[^\s{}])?"))


class Uncounted(ValueError):
    pass


def writing(function):
    """라이브러리는 계획의 표에 수로 적은 0을 빈칸으로 쓴다. 수를 글로 바꿔 넘긴다."""
    @functools.wraps(function)
    def wrapped(block):
        if block.get("type") == "table":
            block = {**block, "rows": [{key: str(value) if type(value) in (int, float) else value for key, value in row.items()} for row in block.get("rows") or []]}
        return function(block)
    return wrapped


markdown_plan._block_markdown = writing(markdown_plan._block_markdown)


def _roster(path) -> list[dict]:
    """엑셀 명단을 칸에 보이는 대로 읽는다. 라이브러리는 날짜를 "2026-03-02 00:00:00", 001을 1, 50%를 0.5로 적는다."""
    from openpyxl import load_workbook
    sheet, written = load_workbook(path, data_only=True).active, load_workbook(path).active
    at = sorted({row for row, _ in sheet._cells})  # 멀리 떨어진 줄에 서식만 있어도 그 사이의 빈 줄을 만들지 않는다
    blank = {(row, column) for row, column in written._cells if written._cells[row, column].data_type == "f" and sheet._cells[row, column].value is None and sheet._cells[row, column].data_type != "str"}
    at = [row for row in at if any(cell.value is not None or (row, cell.column) in blank for cell in sheet[row])]
    mail_merge._check_row_count(max(0, len(at) - 1))
    heads = {cell.column: head for cell in sheet[at[0]] if (head := show(cell.value, cell.number_format).strip())} if at else {}
    if twice := next((head for head in heads.values() if list(heads.values()).count(head) > 1), None):  # 뒤의 열이 앞의 열을 덮는다
        raise Uncounted(f"명단에 머리글 '{twice}'이(가) 둘 이상 있어 어느 것을 쓸지 알 수 없습니다. file_read로 명단을 읽어 data_rows로 주세요.")
    if lost := next((f"{get_column_letter(column)}{row}" for row, column in sorted(blank) if column in heads), None):
        raise Uncounted(f"명단의 {lost}에 계산해 둔 값이 없는 수식이 있습니다. file_read로 명단을 읽어 data_rows로 주세요.")
    return [{head: show(sheet.cell(row, column).value, sheet.cell(row, column).number_format) for column, head in heads.items()} for row in at[1:]]


mail_merge._load_xlsx_rows = _roster


def merging(function):
    """메일머지로 만든 문서가 결과 폴더 바로 아래에 없으면 다시 만들라고 알린다. 빈칸이 있어도 문서를 만들었으면 실패가 아니므로, 어느 문서의 무엇이 비었는지 알린다."""
    @functools.wraps(function)
    def wrapped(*args, **given):
        try:
            made = function(*args, **given)
        except Uncounted as error:  # 오류로 던지면 라이브러리가 까닭을 지운다
            return {"createdCount": 0, "안내": f"문서를 만들지 않았다. {error}"}
        said = [] if (WORK / (given.get("output_dir") or "")).resolve() == WORK / "결과" else ["이 문서들은 아직 교사에게 보이지 않는다. " + MERGE + " 고쳐서 다시 부른다."]
        if made.get("createdCount") and made.get("ok") is False:  # ok가 False면 라이브러리가 만든 문서까지 모두 실패라고 답한다
            made = {key: value for key, value in made.items() if key != "ok"}
            said += [f"문서 {made['createdCount']}개는 만들었다. 다시 부르지 말고, 아래 문서를 교사에게 알린다."]
            said += [f"{row['filename']}: 빈칸 {', '.join(row['missingKeys'])}" if row.get("missingKeys") else f"{row['filename']}: 살펴볼 곳 {', '.join(row['reasons'])}" for row in made.get("needsReview", [])]
            said += [f"명단의 {row['rowIndex']}번째 사람은 만들지 못했다: 빈칸 {', '.join(row['missingKeys'])}" for row in made.get("skipped", [])]
        return {**made, "안내": " ".join(said)} if said else made
    return wrapped


NO_LOOK = "그런 서식이 없다. palette를 빼면 교사가 고른 서식으로 만든다. 다른 서식의 번호는 app_read의 문서 서식에서 본다."


def look_of(name):
    """서식의 번호로 모양 값을 찾는다. 기본 셋은 looks.json에, 교사가 만들거나 받은 것은 앱의 폴더에 있다(app/school.cjs papers)."""
    if name in school_look.BUILTIN:
        return school_look.BUILTIN[name]["look"]
    if re.fullmatch(r"[0-9a-f]{8}", str(name)):
        try:
            look = json.loads((Path(os.environ["SCHOOL_LOOKS"]) / f"{name}.json").read_text(encoding="utf-8"))["look"]
            return look if set(look) == set(school_look.BUILTIN["plain"]["look"]) else None
        except (KeyError, OSError, TypeError, ValueError):
            pass
    return None


def papering(function):
    """계획에 서식의 번호(palette)가 있으면 그것으로, 없으면 교사가 고른 서식으로 만든다. 고른 것은 부를 때마다 읽어 바꾼 뒤의 문서부터 달라진다."""
    @functools.wraps(function)
    def wrapped(*args, **given):
        plan = given.get("document_plan")
        if not isinstance(plan, dict) or not isinstance(plan.get("design"), dict):
            return function(*args, **given)
        if name := plan["design"].get("palette"):
            look = look_of(name)
            if look is None:
                refused.get().append(NO_LOOK)
                raise ValueError(NO_LOOK)
        else:
            try:
                look = look_of(json.loads(Path(os.environ["SCHOOL_PREFS"]).read_text(encoding="utf-8")).get("paper"))
            except (KeyError, OSError, ValueError):
                look = None
        given["document_plan"] = {**plan, "design": {**plan["design"], "palette": "mono"}}  # 라이브러리가 받는 이름. 모양은 using이 정한다
        if refused.get() is not None and (wrong := validate_document_plan(given["document_plan"]).errors):  # 라이브러리는 까닭 없이 안 된다고만 한다
            refused.get().append("계획에 틀린 곳이 있다. 고쳐서 다시 부르고, 고치며 뺀 것이 있으면 교사에게 알린다. " + " / ".join(wrong[:5]))
        with school_look.using(look or school_look.BUILTIN["plain"]["look"]):
            return function(*args, **given)
    return wrapped


tools = server.mcp._tool_manager._tools
for name in LEFT_OUT:
    tools.pop(name, None)
for tool in tools.values():
    if tool.name in {"copy_document", "create_document", "get_document_map"}:
        tool.description = (tool.description or "") + HINT
    if tool.name in {"find_text", "search_and_replace", "batch_replace"}:
        tool.fn = pointing(tool.fn)
        tool.description = (tool.description or "") + " " + ELSEWHERE
    if tool.name in {"set_page_setup", "set_header_footer", "set_page_number"}:  # 라이브러리의 알림은 파이썬에서 부르는 법(section='all')으로 적혀 있다
        tool.description = (tool.description or "") + " 구역이 여럿인 문서는 section_index(0부터)를 적지 않으면 마지막 구역만 바뀐다. 모두 바꾸려면 구역마다 한 번씩 부른다."
    if tool.name in {"set_header_footer", "set_page_number"}:
        tool.fn = keeping(tool.fn)
    if "document_plan" in tool.parameters.get("properties", {}):
        tool.fn = papering(tool.fn)
    if tool.name == "add_memo_by_anchor":
        tool.description = (tool.description or "") + " anchor는 find_text의 답에 든 anchor를 그대로 적는다. 글을 적으면 되지 않는다. 문단 번호를 알면 add_memo를 쓴다."
    if tool.name == "mail_merge":
        tool.fn = merging(tool.fn)
        tool.description = (tool.description or "") + " " + MERGE

if __name__ == "__main__":
    server.main(["--transport", "stdio", "--workspace-root", str(WORK)])
