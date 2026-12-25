"""학교 문서 엔진을 이 일의 폴더 안에서만 파일을 열게 돌린다. school.py가 부른다: fence.py <임시 자리> <일 폴더> -m <모듈> ... (또는 -c <글> ...)

school.py는 AI가 준 인자만 볼 수 있다. 원고와 계획 안에 적은 그림의 자리, 서식 설정에 적은 문서의 자리는 엔진이 읽을 때에야 드러나고,
적을 수 있는 곳이 엔진마다 다르다. 그래서 파이썬이 파일을 열고 옮기고 지우기 직전에 부르는 감사 훅에서 실제 자리를 본다(hwpx_tools.py와 같은 방식)."""
import os
import runpy
import sys
import tempfile

AT = {"open": (0,), "os.mkdir": (0,), "os.remove": (0,), "os.rmdir": (0,), "os.truncate": (0,), "os.rename": (0, 1), "os.link": (0, 1), "_winapi.CopyFile2": (0, 1)}


def fence(*rooms: str) -> None:
    """rooms와 프로그램이 도는 데 드는 자리(파이썬, 이 폴더, 시스템 폴더, 한글을 부를 때 쓰는 잠금 파일의 자리) 밖은 열지 못한다."""
    system = [os.environ.get("SystemRoot") or r"C:\Windows"] if os.name == "nt" else ["/usr", "/etc", "/proc", "/dev", "/sys", "/System", "/Library"]
    tidy = lambda path: os.path.normcase(os.path.abspath(path))
    roots = {form for root in (*rooms, sys.prefix, sys.base_prefix, os.path.dirname(__file__), os.path.join(os.environ.get("LOCALAPPDATA") or rooms[0], "hwpx-automation"), *system) for form in (tidy(root), tidy(os.path.realpath(root)))}
    inside = lambda path: any(path == root or path.startswith(root.rstrip(os.sep) + os.sep) for root in roots)

    def watch(event: str, args: tuple) -> None:
        for n in AT.get(event, ()):
            if isinstance(args[n], int) or args[n] is None or (path := os.fsdecode(args[n])) == os.devnull:
                continue
            # \\서버\…는 풀어 보기만 해도 그 서버에 접속하므로 글자로 먼저 본다
            if not inside(tidy(path)) or not inside(tidy(os.path.realpath(path))):
                raise PermissionError(f"이 일의 폴더 밖의 파일은 쓸 수 없습니다: {os.path.basename(path)}")
    sys.addaudithook(watch)


if __name__ == "__main__":
    room, work, how, what, *rest = sys.argv[1:]
    tempfile.tempdir = room
    if not sys.flags.safe_path:  # 파이썬이 -m, -c에 하는 것과 같다. 설치판의 파이썬(_pth)은 맨 앞에 폴더를 넣지 않고, 거기에는 표준 라이브러리가 있다
        sys.path[0] = os.getcwd() if how == "-m" else ""
    fence(room, work, os.path.dirname(os.getcwd()))
    sys.argv = [how, *rest]
    if how == "-m":
        runpy.run_module(what, run_name="__main__", alter_sys=True)
    else:
        exec(compile(what, "<string>", "exec"), {"__name__": "__main__"})
