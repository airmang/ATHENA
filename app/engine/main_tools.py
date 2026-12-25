"""메인 대화의 도구. 일을 직접 하지 않고 앱에 부탁한다. 어느 일에 시킬 수 있는지, 이름을 어떻게 바꿀지는 앱이 정한다."""
from mcp.server.mcpserver import MCPServer

import office

server = MCPServer("school-main")


_app = office._app


@office.tool(server)
def works_list(work: str = "", find: str = "", at: int = 0) -> str:
    """교사가 맡긴 일을 본다. 비우면 모든 일의 번호, 프로젝트, 제목, 상태, 문서 이름, 맡긴 날~마지막으로 손댄 날을 한 줄씩 준다.
    "작년 이맘때 뭐 했지?"처럼 때로 물으면 여기서 맡긴 날이 그 앞뒤 2주쯤인 것을 골라 답한다.
    work에 일의 번호를 주면 그 일에서 교사가 한 말과 최근에 나눈 말을 준다.
    find에 낱말을 띄어 적으면 그 낱말이 든 일과 맞은 대목을 자리 번호와 함께 준다. 오래된 말과 에이전트의 답까지 모두 찾는다. 문장이 아니라 거기 적혔을 낱말 한두 개를 적고, [학생1] 같은 표시도 넣을 수 있다. work도 주면 그 일에서만 찾는다. 이 메인 대화에서 전에 나눈 말도 찾으며, 그 번호는 main이다.
    at에 그 자리 번호를 work와 함께 주면 그 말과 앞뒤에 나눈 말을 준다."""
    return _app({"do": "list", "work": work, "find": find, "at": at})


@office.tool(server)
def work_tell(text: str, work: str = "", files: list[str] = [], agent: str = "", plan: bool = False, project: str = "", then: str = "") -> str:
    """일 하나에 할 말을 전해 시킨다. work는 works_list에 나온 일의 번호이고, 새 일이면 비운다.
    그 일을 하는 에이전트는 이 대화를 보지 못하므로 text에 교사의 말을 빠짐없이 옮긴다. files는 교사가 이 대화에 넣은 자료의 번호(f1)다.
    agent는 새 일을 맡길 에이전트의 이름이다. 교사의 말과 함께 온 에이전트 목록에 있을 때만 쓰고 아니면 비운다.
    교사가 계획부터 보여 달라고 했으면 plan을 true로 준다. 계획만 세운 일은 교사가 화면에서 "이대로 시작"을 눌러야 시작하고, 그 전에 시키는 말로는 계획만 고친다.
    지금 하는 중인 일에 보내면 하던 일을 멈추지 않고 끼워 넣는다. 그때는 files를 줄 수 없다.
    있는 프로젝트에 딸린 새 일이면 project에 works_list의 프로젝트 이름을 그대로 적는다. 그 프로젝트의 지침을 처음부터 따른다. 아니면 비운다.
    시키면 바로 돌아온다. 결과는 나중에 앱이 교사에게 보여 준다.
    then에는 이 일이 끝난 뒤 네가 그 결과로 이어서 할 것을 적는다. 이번에 시킨 일이 모두 끝나면 앱이 결과와 함께 너를 부른다. 교사가 그것까지 시켰을 때만 적고, 없으면 비운다."""
    return _app({"do": "tell", "work": work, "text": text, "files": files, "agent": agent, "plan": plan, "project": project, "then": then})


@office.tool(server)
def work_stop(work: str) -> str:
    """지금 하는 중인 일을 멈춘다. work는 works_list에 나온 일의 번호다. 교사가 그 일을 멈추거나 그만두라고 했을 때만 쓴다.
    방향을 바꾸거나 덧붙일 것이 있으면 멈추지 말고 work_tell로 전한다."""
    return _app({"do": "stop", "work": work})


@office.tool(server)
def duties_read(since: str = "", until: str = "") -> str:
    """교사가 맡은 일 화면에 직접 적어 둔 일과 마감 가운데 아직 끝내지 않은 것을 본다. since와 until을 둘 다 비우면 교사가 적어 둔 업무분장도 함께 온다.
    마감이 since(2027-03-15)부터 until(2027-03-19)까지인 일만 준다. 두 날을 포함한다. since를 비우면 마감이 지난 일도 함께 오고, 둘 다 비우면 마감을 정하지 않은 일까지 남은 일을 모두 준다.
    교사가 맡은 일, 마감, 업무분장을 물었거나 맡은 업무를 알아야 할 때만 부르고, 물은 기간에 맞게 좁혀서 본다. 어느 날 하루를 물었으면 since와 until을 같은 날로 준다."""
    return _app({"do": "duties", "since": since, "until": until})


office.tool(server)(office.app_read)
office.tool(server)(office.app_change)
office.tool(server)(office.timetable_read)
office.tool(server)(office.timetable_swap)
office.tool(server)(office.school_calendar)

if __name__ == "__main__":
    server.run()
