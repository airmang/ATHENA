"""가리기 때문에 더해지는 시간을 잰다. AI는 부르지 않는다. 가리지 않고 쓸 때는 모두 0초다.

    uv run --project app/engine python aegis/attach/measure.py [--guard "다른 가리개 명령"]

작은 폴더는 평가에 쓰는 네 파일, 큰 폴더는 거기에 상담 글 60개, 300줄 엑셀 5개, 한글 1,500문단을 더한 것이다.
"""
import argparse
import json
from pathlib import Path
import shlex
import statistics
import tempfile
import time

from hwpx import HwpxDocument
from openpyxl import Workbook

from evaluate import NOTE, PEOPLE, make
from room import GUARD, Room


def grow(folder):
    for n in range(60):
        (folder / f"상담 {n}.txt").write_text(f"{n}번째 기록\n" + NOTE * 5, encoding="utf-8")
    for n in range(5):
        book = Workbook()
        for i in range(300):
            p = PEOPLE[i % 20]
            book.active.append([i, p["학번"], p["이름"], p["점수"], p["전화"], "수업 태도가 바르고 과제를 잘 냄"])
        book.save(folder / f"수행 {n}.xlsx")
    document = HwpxDocument.new()
    for i in range(1500):
        document.add_paragraph(f"{i}. {PEOPLE[i % 20]['이름']} 학생은 모둠 활동에서 자료를 찾아 정리하고 발표를 맡았다.")
    document.save(folder / "생활 기록.hwpx")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--guard", type=shlex.split, default=GUARD)
    args = parser.parse_args()
    for size in ("작은 폴더", "큰 폴더"):
        with tempfile.TemporaryDirectory() as base:
            base, took = Path(base), {}

            def timed(name, act, times=1):
                each = []
                for n in range(times):
                    start = time.perf_counter()
                    act(n)
                    each.append(time.perf_counter() - start)
                took[name] = round(statistics.median(each), 2)

            folder = base / "자료"
            folder.mkdir()
            make(folder)
            if size == "큰 폴더":
                grow(folder)
            roster = base / "명단.csv"
            roster.write_text("학번,이름\n" + "".join(f"{p['학번']},{p['이름']}\n" for p in PEOPLE), encoding="utf-8")

            def start(_):
                nonlocal room
                room = Room(folder, base / "home", "재기", args.guard)
                room.learn(roster)

            def ask(name, **more):
                return room.answer({"hook_event_name": name, "session_id": "재기", **more})

            def tool(text):
                ask("PostToolUse", tool_name="Bash", tool_input={}, tool_response=text)

            room = None
            timed("가리개 켜기", start)
            timed("처음 열기", lambda _: room.bring())
            timed("이름 없는 말", lambda n: ask("UserPromptSubmit", prompt=f"{n}번 표로 정리해 줘"), 5)
            timed("이름 든 말", lambda n: ask("UserPromptSubmit", prompt=f"{PEOPLE[n]['이름']} 학생 {n}번째 기록을 정리해 줘"), 5)
            timed("도구 결과 2천 자", lambda n: tool(f"{n} " + "[학생1]은 과제를 잘 냄. " * 125), 5)
            timed("도구 결과 5만 자", lambda n: tool(f"{n} " + "[학생1]은 과제를 잘 냄. " * 3100), 3)
            timed("긴 대화 뒤의 말", lambda n: ask("UserPromptSubmit", prompt=f"{n}번 다시 해 줘"), 3)
            timed("답 한 줄 되돌리기", lambda n: ask("MessageDisplay", delta=f"[학생1]은 {n}번"), 5)
            for n in range(3):
                (room.work / f"결과 {n}.md").write_text("[학생1]은 [학번1]\n" * 200, encoding="utf-8")
            timed("결과 셋 옮기기", lambda _: ask("Stop"))
            timed("새 이름을 안 때", lambda _: ask("UserPromptSubmit", prompt="가려: 운동장"))
            room.guard.close()
            timed("다시 켜기", start)
            timed("다시 열기", lambda _: room.bring())
            room.guard.close()
            print(json.dumps({"폴더": size, "초": took}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
