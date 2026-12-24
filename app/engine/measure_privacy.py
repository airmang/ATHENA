"""가상 글로 놓치는 비율을 잰다. 값은 ⟦종류:값⟧으로 표시되어 있고 글은 =====로 나뉜다.

python measure_privacy.py <가상 글.txt ...> [--half 0|1]   짝수 번째(0)로 다듬고 홀수 번째(1)로 잰다.
"""
import argparse
import collections
import re
from pathlib import Path

import privacy

MARK = re.compile(r"⟦([^:⟧]+):([^⟧]*)⟧")

ask = argparse.ArgumentParser()
ask.add_argument("files", nargs="+")
ask.add_argument("--half", type=int)
ask = ask.parse_args()
states = collections.Counter()
total, missed, wrong, docs, leaky, broken = collections.Counter(), collections.defaultdict(list), [], 0, 0, 0
for name in ask.files:
    for i, marked in enumerate(Path(name).read_text(encoding="utf-8").split("=====")):
        if not marked.strip() or ask.half is not None and i % 2 != ask.half:
            continue
        docs += 1
        text, spans = "", []
        last = 0
        for m in MARK.finditer(marked):
            text += marked[last:m.start()]
            spans.append((len(text), len(text) + len(m[2]), m[1], m[2]))
            text += m[2]
            last = m.end()
        text += marked[last:]
        path = Path(f"{name}.{i}.tmp.md")
        path.write_text(text, encoding="utf-8", newline="")
        lines, tables = privacy.extract(path)
        path.unlink()
        book = privacy.Book()
        book.taken = text
        privacy.find(book, lines, tables)
        states[privacy.more(book, lines, tables)] += 1
        # 온전히 가려진 자리만 가린 것으로 센다.
        hits = book.spans(text)
        bad = False
        for a, b, kind, value in spans:
            total[kind] += 1
            covered = {p for x, y in hits for p in range(max(a, x), min(b, y))}
            if any(p not in covered and (text[p].isdigit() if kind == "계좌" else text[p].isalnum()) for p in range(a, b)):
                missed[kind].append(value + " ← " + text[max(0, a - 12):b + 12].replace("\n", "/"))
                bad = True
        leaky += bad
        for x, y in hits:
            if not any(x < b and a < y for a, b, *_ in spans):
                wrong.append(text[x:y] + " ← " + text[max(0, x - 12):y + 12].replace("\n", "/"))
        if re.sub(r"\s", "", book.unmask(book.mask(text))) != re.sub(r"\s", "", text):
            broken += 1
print(f"글 {docs}편, 하나라도 놓친 글 {leaky}편, 되돌린 글이 원문과 다른 것 {broken}편")
for kind, n in total.most_common():
    print(f"  {kind}: {n}개 중 {len(missed[kind])}개 놓침 ({len(missed[kind]) / n:.1%})")
print(f"학교 안 AI: {dict(states)}")
print(f"잘못 바꾼 곳 {len(wrong)}군데")
for kind in missed:
    print(f"[놓침 {kind}]", *missed[kind], sep="\n  ")
print("[잘못 바꿈]", *wrong, sep="\n  ")
