"""컴시간알리미가 이 PC에 받아 둔 시간표를 읽는다. 읽기만 한다.

파일 형식과 읽는 법은 airmang/teacher-notebook의 desktop/docs/컴시간알리미-캐시-형식.md와 TimetableCache.cs를 옮긴 것이다.
"""
import os
import struct
import time
from datetime import date, timedelta
from pathlib import Path

from edit import EditError

RECORD, WEEK, PERIODS = 252, 1452, 8
BUSY = "컴시간알리미가 시간표를 새로 받는 중이거나 파일 모양이 달라 읽지 못했습니다. 잠시 뒤 다시 열어 주세요."


def find(picked: str = "") -> Path | None:
    """교사가 고른 폴더(설치 폴더, dat, tmp 어느 것이든)나 흔히 설치되는 곳에서 찾는다."""
    if picked:
        places = [Path(picked), Path(picked, "tmp"), Path(picked, "dat", "tmp")]
    else:
        roots = [os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles")]
        places = [Path(root, name, "dat", "tmp") for root in roots if root for name in ("알림이", "알리미", "컴시간알리미")]
    return next((place for place in places if (place / "교사명.kim").is_file()), None)


def _bytes(path: Path) -> bytes:
    """읽는 동안에도 알리미가 파일을 지우고 다시 쓸 수 있게 연다. 파이썬의 open은 윈도에서 지우기를 막는다."""
    if os.name != "nt":
        return path.read_bytes()
    import ctypes
    import msvcrt
    create = ctypes.WinDLL("kernel32", use_last_error=True).CreateFileW
    create.restype, create.argtypes = ctypes.c_void_p, [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p]
    handle = create(str(path), 0x80000000, 1 | 2 | 4, None, 3, 0x80, None)  # 읽기만, 남의 읽기·쓰기·지우기 허용, 있는 파일만
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    with os.fdopen(msvcrt.open_osfhandle(handle, os.O_RDONLY), "rb") as file:
        return file.read()


def _teachers(folder: Path) -> list[str]:
    names = [name.strip() for name in _bytes(folder / "교사명.kim").decode("cp949", "replace").split("^")[1:]]
    while names and not names[-1]:
        names.pop()
    # 이름이 같은 교사는 모두 번호를 붙여 나눈다. 한 명이 빠지면 번호가 없어져, 남은 사람의 시간표로 저절로 바뀌지 않고 다시 고르게 된다.
    # 빈 이름은 고를 수 없지만 차례를 지키려고 남긴다.
    return [name if not name or names.count(name) == 1 else f"{name} ({names[:i + 1].count(name)})" for i, name in enumerate(names)]


def _subjects(folder: Path) -> list[str]:
    found = [""]
    for item in _bytes(folder / "과목명.kim").decode("cp949", "replace").split("$")[1:]:
        full, _, short = item.partition("^")
        found.append(short.strip() or full.strip())
    return found


def _cell(data: bytes, record: int, day: int, period: int) -> int:
    at = record * RECORD + (day + 7 * period) * 4
    return struct.unpack_from("<i", data, at)[0] if record >= 0 and at + 4 <= len(data) else 0


def _weeks(folder: Path, number: int) -> list[dict]:
    subjects = _subjects(folder)
    dates, mine, classes, usual = (_bytes(folder / name) for name in ("주간일자.kim", "dayhour_t.kim", "dayhour.kim", "기본교사시간표.kim"))
    if not dates or len(dates) % WEEK or not mine or len(mine) % RECORD or len(classes) % RECORD or len(usual) % RECORD:
        raise ValueError("덜 쓰인 파일")
    weeks = {}
    for at in range(0, len(dates), WEEK):
        week, serial = struct.unpack_from("<h", dates, at)[0], struct.unpack_from("<d", dates, at + 2)[0]
        if week < 1 or not 30000 <= serial <= 80000:
            continue
        monday = date(1899, 12, 30) + timedelta(days=int(serial))
        hours = lambda grade, day: struct.unpack_from("<h", dates, at + 10 + (grade + 4 * day) * 2)[0]
        record = (week - 1) * 400 + (number - 1) * 2
        any_lesson = any(_cell(mine, record, day, period) for day in range(1, 6) for period in range(1, PERIODS + 1))
        open_hours = [max(0, min(PERIODS, max(hours(grade, day) for grade in (1, 2, 3)))) for day in range(1, 6)]
        lessons = []
        for day in range(1, 6):
            today = monday + timedelta(days=day - 1)
            for period in range(1, PERIODS + 1):
                value, normal = _cell(mine, record, day, period), _cell(usual, number - 1, day, period)
                gone = not value
                if gone:  # 쉬는 날이나 자료가 없는 주는 빠진 수업으로 보지 않는다
                    if not any_lesson or not normal or period > hours(min(3, normal % 1000 // 100), day):
                        continue
                    value = normal
                subject, grade, group = value // 1000, value % 1000 // 100, value % 100
                lesson = {"day": day, "period": period, "subject": subjects[subject] if 0 < subject < len(subjects) else "", "class": f"{grade}-{group}"}
                if gone:
                    lesson["gone"] = True
                else:
                    origin = _cell(classes, ((week - 1) * 3 + grade - 1) * 60 + (group - 1) * 2 + 1, day, period)
                    if origin and (origin // 1000, origin % 1000 // 10, origin % 10) != (today.month, today.day, period):
                        lesson["from"] = [origin // 1000, origin % 1000 // 10, origin % 10]
                lessons.append(lesson)
        weeks[monday.isoformat()] = {"monday": monday.isoformat(), "known": any(mine[(week - 1) * 400 * RECORD:week * 400 * RECORD]), "hours": open_hours,
                                     "periods": max([*open_hours, *(x["period"] for x in lessons if "gone" not in x)]), "lessons": lessons}
    return [weeks[key] for key in sorted(weeks)]


def read(picked: str = "", teacher: str = "") -> dict:
    folder = find(picked)
    if not folder:
        return {"found": False, "teachers": [], "weeks": [], "at": None}
    for last in (False, False, False, True):  # 알리미가 20분쯤마다 파일을 지웠다가 다시 쓴다
        try:
            stamp = lambda: [(folder / name).stat().st_mtime_ns for name in ("dayhour_t.kim", "dayhour.kim", "주간일자.kim", "기본교사시간표.kim", "교사명.kim", "과목명.kim")]
            before, teachers = stamp(), _teachers(folder)
            weeks = _weeks(folder, teachers.index(teacher) + 1) if teacher and teacher in teachers else []
            if stamp() != before:
                raise ValueError("읽는 사이 바뀐 파일")
            return {"found": True, "teachers": [name for name in teachers if name], "weeks": weeks, "at": before[0] // 1_000_000}
        except (OSError, ValueError, struct.error) as error:
            if last:
                raise EditError(BUSY) from error
            time.sleep(.5)
