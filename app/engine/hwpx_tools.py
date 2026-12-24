"""python-hwpx-automation이 내주는 한글 문서 도구(MCP) 전부를 지금 작업의 폴더 안에서만 움직이게 띄운다.

글자 모양, 문단 모양, 표 서식, 쪽 설정, 머리말, 쪽 번호, 차례, 메모, 그림, 수식, 차트, 누름틀, 메일머지 같은 것을
앱이 따로 만들지 않고 이 라이브러리의 도구를 그대로 쓴다. app/hwpx-tools의 파이썬(MCP 1.x)으로 실행한다.
앱이 하지 않는 것만 뺀다: 한컴 렌더 큐와 지속 작업(이 PC에 없다), 브라우저 미리보기(앱이 보여 준다),
.bak 되돌리기(앱이 판을 남긴다), 인터넷 주소 읽기(작업 폴더의 파일만 다룬다).
"""
import functools
import json
import os
import sys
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

import schemas  # noqa: F401 - 켜지며 준비를 끝낸다
from hwpx_automation import workspace  # noqa: E402

# 고치는 도구는 위 설정과 상관없이 되돌리기용 사본(.bak)을 문서 옆에 만든다. 앱이 판을 따로 남기고, 결과 폴더에 있으면 교사의 문서로 잡히므로
# 사본을 만드는 두 함수가 만들지 않고 없다고 답하게 한다. 만든 뒤 이름으로 찾아 지우면 교사가 비슷한 이름으로 둔 문서까지 지운다.
workspace.backup_replaced_output = lambda *args, **given: workspace.BackupReport(None)  # 다른 모듈이 가져가기 전에 바꾼다
from hwpx_automation import server  # noqa: E402 - 위 설정을 읽으며 켜진다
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
            "cancel_workflow", "resume_workflow", "undo_last_edit", "mcp_server_health"}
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
refused = ContextVar("refused", default=None)  # 지금 부른 도구가 쓰려다 막힌 자리


def _watch(event: str, args: tuple) -> None:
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
            found.append(place.relative_to(WORK).as_posix())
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
        return _refusal(f"받은 자료, 학교 양식, 공통 자료의 폴더에는 쓰지 않는다(쓰려던 자리: {found[0]}). 저장할 자리를 '결과/이름.hwpx'처럼 결과 폴더로 "
                        "적거나, copy_document로 결과 폴더에 사본을 만들어 그것을 고친다.")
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


tools = server.mcp._tool_manager._tools
for name in LEFT_OUT:
    tools.pop(name, None)
for tool in tools.values():
    if tool.name in {"copy_document", "create_document", "get_document_map"}:
        tool.description = (tool.description or "") + HINT
    if tool.name in {"find_text", "search_and_replace", "batch_replace"}:
        tool.fn = pointing(tool.fn)
        tool.description = (tool.description or "") + " " + ELSEWHERE

if __name__ == "__main__":
    server.main(["--transport", "stdio", "--workspace-root", str(WORK)])
