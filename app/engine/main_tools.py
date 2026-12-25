"""메인 대화의 도구. 일을 직접 하지 않고 앱에 부탁한다. 어느 일에 시킬 수 있는지, 이름을 어떻게 바꿀지는 앱이 정한다."""
from mcp.server.mcpserver import MCPServer

import office

server = MCPServer("school-main")


_app = office._app


@office.tool(server)
def works_list(work: str = "") -> str:
    """교사가 맡긴 일을 본다. 비우면 모든 일의 번호, 프로젝트, 제목, 상태, 문서 이름을 한 줄씩 준다.
    work에 일의 번호를 주면 그 일에서 교사가 한 말과 최근에 나눈 말을 준다."""
    return _app({"do": "list", "work": work})


@office.tool(server)
def work_tell(text: str, work: str = "", files: list[str] = []) -> str:
    """일 하나에 할 말을 전해 시킨다. work는 works_list에 나온 일의 번호이고, 새 일이면 비운다.
    그 일을 하는 에이전트는 이 대화를 보지 못하므로 text에 교사의 말을 빠짐없이 옮긴다. files는 교사가 이 대화에 넣은 자료의 번호(f1)다.
    시키면 바로 돌아온다. 결과는 나중에 앱이 교사에게 보여 준다."""
    return _app({"do": "tell", "work": work, "text": text, "files": files})


@office.tool(server)
def duties_read(since: str = "", until: str = "") -> str:
    """교사가 맡은 일 화면에 직접 적어 둔 일과 마감 가운데 아직 끝내지 않은 것을 본다. since와 until을 둘 다 비우면 교사가 적어 둔 업무분장도 함께 온다.
    마감이 since(2027-03-15)부터 until(2027-03-19)까지인 일만 준다. 두 날을 포함한다. since를 비우면 마감이 지난 일도 함께 오고, 둘 다 비우면 마감을 정하지 않은 일까지 남은 일을 모두 준다.
    교사가 맡은 일, 마감, 업무분장을 물었거나 맡은 업무를 알아야 할 때만 부르고, 물은 기간에 맞게 좁혀서 본다. 어느 날 하루를 물었으면 since와 until을 같은 날로 준다."""
    return _app({"do": "duties", "since": since, "until": until})


office.tool(server)(office.app_read)
office.tool(server)(office.app_change)
office.tool(server)(office.timetable_read)
office.tool(server)(office.school_calendar)

if __name__ == "__main__":
    server.run()
