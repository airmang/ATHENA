"""컴시간알리미 파일과 같은 모양의 가상 시간표를 만든다. 쓰는 법: python alrimi.py <폴더> [첫 주의 월요일]"""
import random
import struct
import sys
from datetime import date, timedelta
from pathlib import Path


def make(folder: Path, first: date, weeks: int = 4, teachers: int = 24, seed: int = 1) -> None:
    rnd, folder = random.Random(seed), Path(folder) / "dat" / "tmp"
    folder.mkdir(parents=True, exist_ok=True)
    names = ["가온교사", "나래교사", "나래교사"] + [f"교사{n:02}" for n in range(4, teachers + 1)]
    subjects = [("수학", "수"), ("국어", ""), ("통합과학", "과학"), ("정보", "정보")]
    (folder / "교사명.kim").write_bytes(("^" + "^".join(names) + "^").encode("cp949"))
    (folder / "과목명.kim").write_bytes("".join(f"${a}^{b}" for a, b in subjects).encode("cp949"))
    usual = [[0] * 63 for _ in range(teachers)]
    for day in range(1, 6):
        for period in range(1, 8):
            for n, group in enumerate(rnd.sample(range(1, 31), teachers)):
                if rnd.random() < .6:
                    usual[n][day + 7 * period] = rnd.randint(1, 4) * 1000 + ((group - 1) // 10 + 1) * 100 + (group - 1) % 10 + 1
    mine, classes, dates = [[0] * 63 for _ in range(weeks * 400)], [[0] * 63 for _ in range(weeks * 180)], b""
    for week in range(1, weeks + 1):
        monday, hours = first + timedelta(days=7 * (week - 1)), [0] * 721
        for day in range(1, 6):
            for grade in (1, 2, 3):
                hours[grade + 4 * day] = 0 if (week, day) == (2, 3) else 6 if day == 5 else 7
        dates += struct.pack("<hd", week, (monday - date(1899, 12, 30)).days) + struct.pack("<721h", *hours)
        if week == weeks:
            continue  # 아직 받지 못한 주
        for n in range(teachers):
            for day in range(1, 6):
                for period in range(1, 8):
                    value = usual[n][day + 7 * period]
                    if not value or period > hours[1 + 4 * day] or rnd.random() < .08:
                        continue
                    when, at = monday + timedelta(days=day - 1), period
                    if rnd.random() < .1:
                        when, at = when + timedelta(days=rnd.randint(-3, 3)), rnd.randint(1, 7)
                    mine[(week - 1) * 400 + n * 2][day + 7 * period] = value
                    place = (((week - 1) * 3 + value % 1000 // 100 - 1) * 60) + (value % 100 - 1) * 2
                    classes[place][day + 7 * period] = value // 1000 * 1000 + n + 1
                    classes[place + 1][day + 7 * period] = when.month * 1000 + when.day * 10 + at
    for name, rows in (("기본교사시간표", usual), ("dayhour_t", mine), ("dayhour", classes)):
        (folder / f"{name}.kim").write_bytes(b"".join(struct.pack("<63i", *row) for row in rows))
    (folder / "주간일자.kim").write_bytes(dates)


if __name__ == "__main__":
    today = date.today()
    make(Path(sys.argv[1]), date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else today - timedelta(days=today.weekday() + 7))
