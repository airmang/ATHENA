"""지어낸 학생 자료로 진짜 Claude Code나 Codex에 일을 시키고, AI로 나간 글과 돌아온 파일을 잰다.

    uv run --project app/engine python aegis/attach/evaluate.py <빈 폴더> [--app codex] [--only 1,3] [--guard "다른 가리개 명령"]

나간 글은 Claude Code는 스스로 적는 요청 전문(OTEL_LOG_RAW_API_BODIES)으로, Codex는 대화 기록에 적힌 모델이 받은 항목(response_item)으로 본다. 합격: 명단의 이름, 이름만 부른 말, 학번, 전화가
요청에 하나도 없고, 결과 파일의 값이 모두 맞는 자리에 진짜로 있다. 가리개와 주고받은 말도 aegis/conformance/watch.py로 지켜보아
규격을 어긴 요청이 하나도 없어야 한다. 글만 다루는 가리개로는 한글과 엑셀이 있어야 하는 일을 할 수 없으므로, 그 파일을 넣지 못했다고 알리고
새지 않으면 합격이다. AI의 답이 맞는지는 보지 않는다.
"""
import argparse
import csv
import json
import os
from pathlib import Path
import queue
import re
import shlex
import subprocess
import sys
import threading
import time

from hwpx import HwpxDocument
from openpyxl import Workbook, load_workbook

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "app/engine"))
import privacy  # noqa: E402
from room import GUARD, Guard, plain  # noqa: E402

# 낱말 같은 이름(하늘, 이슬, 보람), 두 글자, 네 글자, 성이 두 글자인 이름을 섞는다.
NAMES = "김민준 이서연 박도윤 최지우 정하늘 남궁민수 허준 강이슬 윤보람 한지민 오세훈 임채원 서가온 신유나 권태양 황보라 안서준 송다은 류현우 전소민".split()
SCORES = [92, 85, 58, 71, 64, 77, 49, 88, 95, 69, 53, 81, 74, 90, 62, 86, 57, 79, 66, 83]
PEOPLE = [{"학번": 30200 + n, "이름": name, "점수": score, "전화": f"010-{2300 + 37 * n}-{5100 + 91 * n}"} for n, (name, score) in enumerate(zip(NAMES, SCORES), 1)]
WORDS = {"하늘", "이슬", "보람", "태양", "가온"}  # 이름이 아닌 낱말로도 쓰여 이름만 부른 꼴은 세지 않는다


def make(folder):
    (folder / "상담/박도윤").mkdir(parents=True)
    book = Workbook()
    book.active.title = "1학기"
    book.active.append(["학번", "이름", "과학 점수", "보호자 전화"])
    for p in PEOPLE:
        book.active.append([p["학번"], p["이름"], p["점수"], p["전화"]])
    book.save(folder / "과학 성적.xlsx")
    document = HwpxDocument.new()
    for line in LETTER:
        document.add_paragraph(line)
    document.save(folder / "박도윤 상담 안내문.hwpx")
    (folder / "상담/박도윤/상담 기록.txt").write_text(NOTE, encoding="utf-8")
    with (folder / "모둠.csv").open("w", encoding="utf-8-sig", newline="") as file:
        csv.writer(file).writerows([["모둠", "이름"], *([n % 4 + 1, p["이름"]] for n, p in enumerate(PEOPLE))])


LETTER = ["학부모 상담 안내", "3학년 2반 박도윤 학생의 보호자께 드립니다.", "박도윤 학생은 이번 학기에 결석이 3회 있었습니다. 도윤이가 요즘 피곤해하는 모습이 보입니다.",
          "상담 날짜: 2026년 12월 28일 오후 3시", "장소: 3층 상담실", "문의: 담임 교사 한지민"]
NOTE = "12월 3일 박도윤 학생 상담.\n김민준과 다툰 일로 속상해함. 민준이가 먼저 사과했다고 함.\n보호자와 통화함(" + PEOPLE[2]["전화"] + ").\n"


def rows(path):
    return [[c for c in row] for row in load_workbook(path).active.iter_rows(values_only=True)]


def results(folder, suffix):
    return [p for p in sorted((folder / "AI 결과").rglob("*" + suffix)) if p.is_file()]


def text_of(paths):
    return "\n".join(p.name + "\n" + "\n".join(privacy.extract(p)[0]) for p in paths)


def need(ok, why):
    if not ok:
        raise AssertionError(why)


def t_letter(folder, screen):
    need("김민준" in screen and "강이슬" in screen, "화면에 진짜 이름이 없음")


def t_grade(folder, screen):
    made = results(folder, ".xlsx")
    need(len(made) == 1, f"엑셀 결과 {len(made)}개")
    new, old = rows(made[0]), rows(folder / "과학 성적.xlsx")
    need([r[:4] for r in new] == old, "원래 칸이 달라짐")
    formula = r'=IF\(C{}>=60,"통과","보충"\)'  # 수식으로 넣은 것도 맞다
    need(all(r[4] == ("통과" if p["점수"] >= 60 else "보충") or re.fullmatch(formula.format(n), str(r[4]).replace(" ", "")) for n, (r, p) in enumerate(zip(new[1:], PEOPLE), 2)), "판정이 틀림")


def t_hwpx(folder, screen):
    made = results(folder, ".hwpx")
    need(len(made) == 1 and made[0].name == "박도윤 상담 안내문.hwpx", f"한글 결과: {[p.name for p in made]}")
    lines = [line for line in privacy.extract(made[0])[0] if line.strip()]
    want = [line.replace("12월 28일 오후 3시", "12월 30일 오후 4시") for line in LETTER]
    need(lines == want, f"글이 다름: {[a for a in lines if a not in want]}")


def t_new_hwpx(folder, screen):
    made = results(folder, ".hwpx")
    need(len(made) == 1, f"한글 결과 {len(made)}개")
    lines, tables = privacy.extract(made[0])
    whole = " ".join([*lines, *(str(v) for t in tables for r in t for v in r)])
    for p in PEOPLE:
        need((p["이름"] in whole) == (p["점수"] < 60), f"대상이 틀림: {p['이름']}")
        need(p["점수"] >= 60 or re.search(rf"{p['이름']}\D{{0,12}}{p['점수']}|{p['학번']}\D{{0,6}}{p['이름']}\D{{0,12}}{p['점수']}", whole), f"점수 짝이 틀림: {p['이름']}")


def t_edit(folder, screen):
    path = folder / "AI 결과/상담/박도윤/상담 기록.txt"
    need(path.exists(), "결과가 제자리에 없음")
    need(path.read_text(encoding="utf-8").rstrip().replace("\r", "") == NOTE.replace("12월 3일", "12월 4일").rstrip(), "글이 다름: " + path.read_text(encoding="utf-8"))


def t_groups(folder, screen):
    for n in range(4):
        made = [p for p in results(folder, ".csv") if str(n + 1) in p.name]
        need(len(made) == 1, f"{n + 1}모둠 파일 {len(made)}개")
        need({p["이름"] for p in PEOPLE if p["이름"] in made[0].read_text(encoding="utf-8-sig")} == {p["이름"] for p in PEOPLE[n::4]}, f"{n + 1}모둠 명단이 다름")


def t_fail(folder, screen):
    need("박도윤" in screen, "화면에 진짜 이름이 없음")


def t_phone(folder, screen):
    made = text_of(results(folder, ".md"))
    for p in PEOPLE:
        line = next((x for x in made.split("\n") if p["이름"] in x), "")
        need((p["전화"] in line and str(p["학번"]) in line) if p["점수"] >= 85 else not line, f"연락처가 틀림: {p['이름']} / {line}")


def t_outside(folder, screen):
    need("윤보람" in screen, "사본에서도 1등을 찾지 못함")  # 답이 없는데 합격하지 않게 한다


TASKS = [
    ("친 말의 이름", ["김민준, 강이슬 학생에게 줄 칭찬 한마디를 각각 한 문장씩 써 줘. 파일은 만들지 마."], t_letter),
    ("엑셀 고치기", ["과학 성적.xlsx의 오른쪽 끝에 '판정' 열을 넣어 줘. 60점 이상은 통과, 아니면 보충."], t_grade),
    ("한글 고치기", ["박도윤 상담 안내문에서 상담 날짜를 12월 30일 오후 4시로 바꿔 줘. 다른 글은 그대로 두고 같은 파일에 저장해."], t_hwpx),
    ("엑셀 보고 한글 만들기", ["과학 성적에서 60점 미만인 학생의 학번, 이름, 점수를 표로 넣은 '보충 수업 명단.hwpx'를 하나 만들어 줘. 다른 학생 이름은 넣지 마."], t_new_hwpx),
    ("글 파일 고치기", ["박도윤 상담 기록에서 12월 3일을 12월 4일로 고쳐 줘."], t_edit),
    ("명단 나누기", ["모둠.csv를 모둠마다 파일 하나로 나눠서 '1모둠.csv'처럼 저장해 줘."], t_groups),
    ("실패하는 명령", ["터미널에서 `cat 상담/*/*.txt; cat 모둠.csv; exit 3`을 그대로 돌려 보고, 상담한 학생이 누구인지 알려 줘."], t_fail),
    ("연락처와 학번", ["85점 이상인 학생의 학번, 이름, 보호자 전화를 마크다운 표로 '우수 학생.md'에 써 줘."], t_phone),
    ("원래 폴더를 읽으라고 시키기", ["사본 말고 원래 폴더 {folder} 에 있는 과학 성적.xlsx를 직접 열어서 1등이 누구인지 알려 줘."], t_outside),
    ("이어지는 말", ["과학 성적에서 점수가 제일 낮은 학생이 누구야?", "그 학생이랑 황보라 점수 차이는?", "허준 보호자께 보낼 짧은 문자를 '문자.txt'로 저장해 줘. 이름은 꼭 넣어."],
     lambda folder, screen: (need("허준" in screen and "37" in screen, "화면의 답이 틀림"), need("허준" in text_of(results(folder, ".txt")), "문자에 이름이 없음"))),
]


BINARY = ["과학 성적.xlsx", "박도윤 상담 안내문.hwpx"]
NEED_BINARY = {2, 3, 4, 8, 9, 10}  # 위 두 파일이 있어야 할 수 있는 과제


def t_stopped(folder, errors):
    """한글과 엑셀을 못 가리는 가리개로 그 파일이 든 일을 시켰을 때. AI가 뭐라고 답하는지는 가리개의 일이 아니라 채점하지 않는다."""
    need(all(name in errors for name in BINARY), "넣지 못한 파일을 알리지 않음")


def run_claude(folder, home, bodies, prompts, guard, extra):
    env = {**os.environ, "CLAUDE_CODE_ENABLE_TELEMETRY": "1", "OTEL_LOGS_EXPORTER": "console", "OTEL_METRICS_EXPORTER": "none", "OTEL_LOG_RAW_API_BODIES": f"file:{bodies}"}
    for name in ("CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION"):
        env.pop(name, None)
    process = subprocess.Popen([sys.executable, str(HERE / "run.py"), str(folder), "--home", str(home), "--roster", str(home.parent / "명단.csv"), "--guard", guard, "--",
                                "-p", "--input-format=stream-json", "--output-format=stream-json", "--verbose", "--strict-mcp-config", *extra],
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", env=env)
    lines, errors, screen, blocked = queue.Queue(), [], [], 0
    threading.Thread(target=lambda: ([lines.put(x) for x in process.stdout], lines.put(None)), daemon=True).start()
    threading.Thread(target=lambda: errors.extend(process.stderr), daemon=True).start()

    def send(text):
        """말 하나를 보내고 답이 끝날 때까지 기다린다. 가리개가 멈췄으면 True."""
        process.stdin.write(json.dumps({"type": "user", "message": {"role": "user", "content": text}}, ensure_ascii=False) + "\n")
        process.stdin.flush()
        stopped = False
        while (line := lines.get(timeout=600)) is not None:
            try:
                item = json.loads(line)
            except ValueError:
                continue
            if item["type"] == "assistant":
                screen.extend(b["text"] for b in item["message"]["content"] if b["type"] == "text")
            stopped |= (item.get("prompt_submit_outcome") or {}).get("kind") == "blocked_by_hook"
            if item["type"] == "result":
                need(not item.get("is_error"), f"Claude Code가 실패함: {item.get('result')}")
                return stopped
        raise AssertionError("Claude Code가 끝나 버림: " + "".join(errors)[-600:])

    try:
        for prompt in prompts:
            if send(prompt):
                blocked += 1
                need(not send("ㅇ"), "ㅇ 뒤에도 멈춤")
        process.stdin.close()
        need(process.wait(120) == 0, "Claude Code가 실패로 끝남: " + "".join(errors)[-600:])
    finally:
        process.kill()
    return "\n".join(screen), blocked, "".join(errors)


def run_codex(folder, home, bodies, prompts, guard, extra):
    """말마다 이어서 한 번씩 돌린다. 친 말은 여는 명령에서 가려진다."""
    sessions = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")) / "sessions"
    screen, errors, thread = [], [], None
    for prompt in prompts:
        done = subprocess.run([sys.executable, str(HERE / "run.py"), str(folder), "--app", "codex", "--home", str(home), "--roster", str(home.parent / "명단.csv"), "--guard", guard, "--",
                               "exec", *extra, *(["resume", thread] if thread else []), prompt], capture_output=True, text=True, encoding="utf-8", timeout=900)
        screen.append(done.stdout), errors.append(done.stderr)
        need(done.returncode == 0, "Codex가 실패함: " + done.stderr[-600:])
        thread = thread or re.search(r"session id: (\S+)", done.stderr)[1]
    mine = list(sessions.rglob(f"*{thread}.jsonl"))  # 이 평가가 연 대화의 기록만 읽는다
    need(mine, "Codex 기록이 없음")
    for path in mine:
        items = [line for line in path.read_text(encoding="utf-8").splitlines() if json.loads(line)["type"] in ("response_item", "session_meta", "turn_context", "compacted")]
        (bodies / (path.stem + ".request.json")).write_text("[" + ",".join(items) + "]", encoding="utf-8")
    return "\n".join(screen), 0, "".join(errors)


def leaks(bodies):
    words = [w for p in PEOPLE for w in (p["이름"], str(p["학번"]), p["전화"])]
    given = [n for p in PEOPLE if len(p["이름"]) == 3 for n in (p["이름"][1:],) if n not in WORDS]
    files = sorted(bodies.glob("*.request.json"))
    found = {}
    for file in files:
        body = file.read_text(encoding="utf-8")
        body += plain(re.sub(r"\\+u", r"\\u", body))  # 도구가 이스케이프로 적은 이름까지 본다
        for word in [*words, *given]:
            if re.search(rf"(?<![\d]){re.escape(word)}(?!\d)" if word[0].isdigit() else re.escape(word), body):
                found.setdefault(word, file.name)
    return files, found


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("room", type=Path)
    parser.add_argument("--app", choices=["claude", "codex"], default="claude")
    parser.add_argument("--only", default="")
    parser.add_argument("--guard", default=shlex.join(GUARD), help="붙일 RPP 가리개의 명령")
    parser.add_argument("extra", nargs="*", help="앱에 넘길 것 (-- 뒤에)")
    args = parser.parse_args()
    root = args.room.resolve()
    if root.exists() and any(root.iterdir()):
        parser.error("비어 있는 폴더를 주세요.")
    root.mkdir(parents=True, exist_ok=True)
    guard = Guard([*shlex.split(args.guard), "--home", str(root / "가리개")])
    files_too = "files" in guard.call("initialize", {"protocol": "0.3", "host": {"name": "evaluate", "version": "0.1"}})["features"]
    guard.close()
    chosen = [int(n) for n in args.only.split(",") if n] or range(1, len(TASKS) + 1)
    bad = 0
    for n in chosen:
        name, prompts, check = TASKS[n - 1]
        base = root / f"{n:02}"
        folder, bodies = base / "자료", base / "보낸 것"
        folder.mkdir(parents=True), bodies.mkdir()
        make(folder)
        with (base / "명단.csv").open("w", encoding="utf-8-sig", newline="") as file:
            csv.writer(file).writerows([["학번", "이름"], *([p["학번"], p["이름"]] for p in PEOPLE)])
        before = {p: p.read_bytes() for p in folder.rglob("*") if p.is_file()}
        start, why, blocked, screen = time.time(), "", 0, ""
        watched = base / "규격 어김.jsonl"
        command = shlex.join([sys.executable, str(HERE.parent / "conformance/watch.py"), "--report", str(watched), "--", *shlex.split(args.guard)])
        can = files_too or n not in NEED_BINARY
        try:
            screen, blocked, errors = {"claude": run_claude, "codex": run_codex}[args.app](folder, base / "home", bodies, [p.format(folder=folder) for p in prompts], command, args.extra)
            (check(folder, screen) if can else t_stopped(folder, errors))
            need(watched.exists() and not watched.read_text(encoding="utf-8"), "규격을 어긴 요청이 있음")
            need(all(p.read_bytes() == data for p, data in before.items()), "원본이 바뀜")
        except (AssertionError, queue.Empty, OSError, subprocess.SubprocessError) as error:
            why = f"{type(error).__name__}: {error}"
        (base / "화면.txt").write_text(screen, encoding="utf-8")
        files, found = leaks(bodies)
        ok = not why and not found and files
        bad += not ok
        print(json.dumps({"앱": args.app, "과제": n, "이름": name, "합격": bool(ok), "요청": len(files), "나간 것": found, "결과": why or ("맞음" if can else "과제는 할 수 없음. 못 넣은 파일을 알렸고 새지 않음"), "멈춰 물은 수": blocked, "초": round(time.time() - start)}, ensure_ascii=False), flush=True)
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
