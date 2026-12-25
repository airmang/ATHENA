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


def _steady(folder: Path, job):
    """job(교사 이름들)을 부른다. 알리미가 20분쯤마다 파일을 지웠다가 다시 쓰므로, 읽는 사이 바뀌었으면 다시 읽는다. (결과, 받은 때)를 준다."""
    for last in (False, False, False, True):
        try:
            stamp = lambda: [(folder / name).stat().st_mtime_ns for name in ("dayhour_t.kim", "dayhour.kim", "주간일자.kim", "기본교사시간표.kim", "교사명.kim", "과목명.kim")]
            before = stamp()
            out = job(_teachers(folder))
            if stamp() != before:
                raise ValueError("읽는 사이 바뀐 파일")
            return out, before[0] // 1_000_000
        except (OSError, ValueError, struct.error) as error:
            if last:
                raise EditError(BUSY) from error
            time.sleep(.5)


def read(picked: str = "", teacher: str = "") -> dict:
    folder = find(picked)
    if not folder:
        return {"found": False, "teachers": [], "weeks": [], "at": None}
    (teachers, weeks), at = _steady(folder, lambda names: (names, _weeks(folder, names.index(teacher) + 1) if teacher and teacher in names else []))
    return {"found": True, "teachers": [name for name in teachers if name], "weeks": weeks, "at": at}


def _school(folder: Path, first: date, last: date) -> tuple[dict, dict]:
    """first부터 last까지 모든 교사의 수업. ({(날, 교시): {교사 차례: 칸 값}}, {(날, 학년): 교시 수}). 받지 못한 주는 넣지 않는다."""
    dates, mine = _bytes(folder / "주간일자.kim"), _bytes(folder / "dayhour_t.kim")
    if not dates or len(dates) % WEEK or not mine or len(mine) % RECORD:
        raise ValueError("덜 쓰인 파일")
    slots, hours = {}, {}
    for at in range(0, len(dates), WEEK):
        week, serial = struct.unpack_from("<h", dates, at)[0], struct.unpack_from("<d", dates, at + 2)[0]
        if week < 1 or not 30000 <= serial <= 80000 or not any(mine[(week - 1) * 400 * RECORD:week * 400 * RECORD]):
            continue
        monday = date(1899, 12, 30) + timedelta(days=int(serial))
        for day in range(1, 6):
            when = monday + timedelta(days=day - 1)
            if not first <= when <= last:
                continue
            for grade in (1, 2, 3):
                hours[when, grade] = max(0, min(PERIODS, struct.unpack_from("<h", dates, at + 10 + (grade + 4 * day) * 2)[0]))
            if any(hours[when, grade] for grade in (1, 2, 3)):
                for period in range(1, PERIODS + 1):
                    slots[when, period] = {n: value for n in range(200) if (value := _cell(mine, (week - 1) * 400 + n * 2, day, period))}
    return slots, hours


def swap(picked: str, teacher: str, day: str, period: int = 0, first: str = "", last: str = "", today: date | None = None) -> dict:
    """teacher의 day 수업을 다른 교사와 바꿀 자리와 대신 들어갈 수 있는 교사를 찾는다. {"text": AI에게 줄 글, "names": 글에 나온 교사 이름}.

    맞바꾸기는 같은 반을 가르치는 교사끼리만 본다. 반의 수업은 그대로 있고 순서만 바뀌므로, 두 교사가 서로의 시간에 비기만 하면 된다.
    """
    today, asked = today or date.today(), date.fromisoformat(day)
    monday = asked - timedelta(days=asked.weekday())
    start = max(today, date.fromisoformat(first) if first else monday)
    end = date.fromisoformat(last) if last else monday + timedelta(days=11)
    folder = find(picked)
    if not folder:
        return {"text": "이 PC에서 컴시간알리미 시간표를 찾지 못했다. 짐작하지 말고 교사에게 앱의 '시간표'에서 확인해 달라고 알린다.", "names": []}
    if asked < today:
        return {"text": f"오늘은 {today}이다. 지난 날의 수업은 바꿀 자리를 찾지 않는다. 날짜를 확인한다.", "names": []}
    if end < start:
        return {"text": f"찾을 기간이 {start}부터 {end}까지로 거꾸로이거나 이미 지났다. first와 last를 확인한다.", "names": []}
    (teachers, subjects, slots, hours), at = _steady(folder, lambda names: (names, _subjects(folder), *_school(folder, min(start, asked), max(end, asked))))
    if teacher not in teachers:
        return {"text": "교사가 시간표에서 자기 이름을 고르지 않았다. 앱의 '시간표'에서 골라 달라고 알린다.", "names": []}
    me = teachers.index(teacher)
    if not any(when == asked for when, _ in slots):
        return {"text": f"{asked}의 시간표는 받지 못했거나 수업이 없는 날이다. 다른 주의 시간표로 짐작하지 않는다.", "names": []}
    mine = [p for p in range(1, PERIODS + 1) if me in slots.get((asked, p), {}) and period in (0, p)]
    if not mine:
        return {"text": f"{_when(asked)}{f' {period}교시' if period else ''}에는 이 교사의 수업이 없다.", "names": []}

    known = {n for n, name in enumerate(teachers) if name}
    label = lambda value: subjects[value // 1000] if 0 < value // 1000 < len(subjects) else "과목 모름"
    load = lambda n, when: sum(n in slots.get((when, p), {}) for p in range(1, PERIODS + 1))
    # 반마다 바꿀 만한 시간. 한 반에 교사가 둘 이상 들어가는 시간은 혼자 옮길 수 없으므로 뺀다. 하루를 통째로 비우려면 그날 안에서 옮겨서는 안 된다.
    alone = {}
    for (when, p), row in slots.items():
        if not start <= when <= end or not period and when == asked:
            continue
        for value in {v % 1000 for v in row.values()}:
            owners = [n for n, v in row.items() if v % 1000 == value]
            if len(owners) == 1 and owners[0] in known and p <= hours.get((when, min(3, value // 100)), 0):
                alone.setdefault(value, {})[when, p] = owners[0]
    few = not period and len(mine) > 1  # 여러 수업을 한꺼번에 물으면 하나에 조금씩만 준다
    names, lines = [], [f"받은 때 {time.strftime('%Y-%m-%d %H:%M', time.localtime(at / 1000))}, 찾은 기간 {start}부터 {end}까지"]
    days = [start + timedelta(days=n) for n in range((end - start).days + 1)]
    if lost := sorted({str(when - timedelta(days=when.weekday())) for when in days if when.weekday() < 5 and (when, 1) not in hours}):
        lines.append(f"월요일이 {', '.join(lost)}인 주의 시간표는 받지 않아 찾지 못했다. 그 주에 바꿀 자리가 없다고 답하지 않는다.")

    def who(n):
        name = teachers[n]
        names.append(name.split(" (")[0])
        return f"교사: {name}"

    for p in mine:
        spot, value = (asked, p), slots[asked, p][me]
        room, near = value % 1000, lambda t: (abs((t[0] - asked).days), t)
        lines.append(f"\n[{_when(asked)} {p}교시 {label(value)} {room // 100}-{room % 100}]")
        places = alone.get(room, {})
        if sum(v % 1000 == room for v in slots[spot].values()) > 1:
            lines.append("이 시간에는 그 반에 교사가 둘 이상 들어가 맞바꾸기는 찾지 않았다.")
        else:
            free = lambda n, t: n not in slots[t]
            direct = sorted((t for t, n in places.items() if n != me and free(me, t) and free(n, spot)), key=near)
            top = 4 if few else 12
            lines.append(f"맞바꾸기 {len(direct)}개" + (f" 가운데 가까운 {top}개" if len(direct) > top else ""))
            for t in direct[:top]:
                n = places[t]
                lines.append(f"- {who(n)} | {_when(t[0])} {t[1]}교시 {label(slots[t][n])} 수업과 바꿈 | 바꾸면 그 교사의 {asked.month}월 {asked.day}일 수업은 {load(n, asked) + (t[0] != asked)}시간")
            if len(direct) < 3:
                ring = sorted(((a, b) for a, n in places.items() if n != me and free(n, spot) for b, m in places.items() if m not in (me, n) and free(m, a) and free(me, b)),
                              key=lambda pair: (near(pair[0]), near(pair[1])))
                top = 2 if few else 5
                lines.append(f"셋이 돌려 바꾸기 {len(ring)}개" + (f" 가운데 {top}개" if len(ring) > top else ""))
                for a, b in ring[:top]:
                    n, m = places[a], places[b]
                    lines.append(f"- {who(n)} 수업({_when(a[0])} {a[1]}교시 {label(slots[a][n])})이 이 시간으로, {who(m)} 수업({_when(b[0])} {b[1]}교시 {label(slots[b][m])})이 {_when(a[0])} {a[1]}교시로, 이 수업은 {_when(b[0])} {b[1]}교시로")
        taught = {n: {v for row in slots.values() if (v := row.get(n))} for n in known}
        spare = [n for n in known if n != me and taught[n] and n not in slots[spot]]
        same = lambda n: any(v // 1000 == value // 1000 for v in taught[n])
        knows = lambda n: any(v % 1000 == room for v in taught[n])
        spare.sort(key=lambda n: (not load(n, asked), not same(n), not knows(n), load(n, asked)))
        top = 5 if few else 10
        lines.append(f"대신 들어갈 수 있게 비는 교사 {len(spare)}명" + (f" 가운데 {top}명" if len(spare) > top else ""))
        for n in spare[:top]:
            about = [*(["같은 과목"] if same(n) else []), *(["그 반을 가르침"] if knows(n) else []), f"그날 수업 {load(n, asked)}시간" if load(n, asked) else "그날 수업 없음(학교에 있는지 확인)"]
            lines.append(f"- {who(n)} | {', '.join(about)}")
    if start == today:
        lines.append("\n오늘 자리에는 이미 지난 교시도 들어 있을 수 있다. 지금 시각을 보고 지난 것은 권하지 않는다.")
    lines.append("\n시간표만 보고 찾았다. 권하는 날이 쉬는 날이거나 행사, 시험 날인지는 school_calendar로 본다. 교사들의 출장과 복무, 선택 과목 이동 수업, 특별실, 보결 순번은 시간표 파일에 없으니 확인해야 한다고 교사에게 알린다."
                 + (" 수업마다 따로 찾은 것이라 함께 바꾸면 겹칠 수 있다. 여럿을 고를 때는 같은 교사나 같은 시간이 두 번 나오지 않는지 본다." if few else ""))
    return {"text": "\n".join(lines), "names": sorted(set(names))}


def _when(day: date) -> str:
    return f"{day}({'월화수목금토일'[day.weekday()]})"
