"""서식(school_look.py의 look)으로 견본을 만들고, 한글 문서에서 서식의 값을 읽는다. app/school.cjs가 app/hwpx-tools의 파이썬으로 부른다.

python paper.py sample <만들 폴더>   [[서식의 값, 견본의 종류], …](JSON)을 표준 입력으로 받아 0.hwpx, 1.hwpx, …를 만든다
python paper.py read <문서>          문서에서 읽은 값과 읽지 못한 것의 이름을 JSON으로 적는다. 문서의 글은 내보내지 않는다
"""
import json
import re
import sys
import zipfile
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree

SAMPLES = json.loads((Path(__file__).parent / "samples.json").read_text(encoding="utf-8"))  # 종류마다 화면에 보일 이름과 지어낸 문서의 계획


def sample(look, target, kind="rubric"):
    import school_look
    from hwpx_automation.office.authoring import create_document_from_plan
    with school_look.using(look):
        create_document_from_plan(SAMPLES[kind]["plan"]).save(str(target))


def tag(element):
    return element.tag.rsplit("}", 1)[-1]


def kids(element, name):
    return [one for one in element.iter() if tag(one) == name]


def color(value):
    value = str(value or "").upper()
    return value if re.fullmatch(r"#[0-9A-F]{6}", value) else None


def light(value):
    r, g, b = bytes.fromhex(value[1:])
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255


def most(counter):
    return counter.most_common(1)[0][0] if counter else None


def read(path):
    """제목, 표의 선과 칠, 글꼴에서 가장 흔한 값을 고른다. 찾지 못한 값은 넣지 않는다."""
    with zipfile.ZipFile(path) as file:
        if sum(one.file_size for one in file.infolist() if one.filename.endswith(".xml")) > 60_000_000:
            raise ValueError("글이 너무 크다")  # 작은 파일이 풀리며 메모리를 다 쓰지 않게 한다
        parts = sorted((name for name in file.namelist() if re.fullmatch(r"Contents/section\d+\.xml", name)), key=lambda name: int(re.search(r"\d+", name)[0]))
        head = ElementTree.fromstring(file.read("Contents/header.xml"))
        roots = [ElementTree.fromstring(file.read(name)) for name in parts[:3]]
    faces = {one.get("id"): one.get("face") for group in kids(head, "fontface") if group.get("lang") == "HANGUL" for one in kids(group, "font")}
    chars = {}
    for one in kids(head, "charPr"):
        font = next(iter(kids(one, "fontRef")), None)
        chars[one.get("id")] = (int(one.get("height", 1000)) / 100, color(one.get("textColor")) or "#000000", faces.get(font.get("hangul")) if font is not None else None)
    aligns = {one.get("id"): next((a.get("horizontal") for a in kids(one, "align")), None) for one in kids(head, "paraPr")}
    fills = {}
    for one in kids(head, "borderFill"):
        sides = {side: next(((b.get("type"), float(re.sub(r"[^\d.]", "", b.get("width", "")) or 0.12), color(b.get("color")) or "#000000") for b in kids(one, f"{side}Border")), ("NONE", 0.12, "#000000")) for side in ("left", "right", "top", "bottom")}
        fills[one.get("id")] = (sides, next((color(b.get("faceColor")) for b in kids(one, "winBrush")), None))

    rows, tables, rules = [], [], []  # rules: 가로줄 도형 앞에 있던 글의 수
    # rows: (글, 글자 모양, 문단 자리, 든 표 칸, 든 표)

    def walk(element, cell=None, table=None):
        if tag(element) == "tbl":
            table = element
            tables.append(element)
        elif tag(element) == "line":
            rules.append(len(rows))
        elif tag(element) == "tc":
            cell = element
        elif tag(element) == "p":
            said = Counter()
            for run in (one for one in element if tag(one) == "run"):
                for t in (one for one in run if tag(one) == "t"):
                    said[run.get("charPrIDRef")] += len("".join(t.itertext()).strip())
            text = "".join("".join(t.itertext()) for run in element if tag(run) == "run" for t in run if tag(t) == "t").strip()
            if text:
                rows.append((text, chars.get(most(said), (10, "#000000", None)), aligns.get(element.get("paraPrIDRef")), cell, table))
        for one in element:
            walk(one, cell, table)

    for root in roots:
        walk(root)
    look, missed = {}, []
    fill = lambda cell: fills.get(cell.get("borderFillIDRef"), ({}, None)) if cell is not None else ({}, None)  # noqa: E731

    titled = None
    if rows:
        first = max(rows[:12], key=lambda row: row[1][0])
        _, (size, ink, _), align, cell, titled = first
        look.update(size=round(size), align="left" if align in ("LEFT", "JUSTIFY") else "center")
        paint = fill(cell)[1]
        across = len({c.get("colAddr") for c in kids(titled, "cellAddr")}) if titled is not None else 0
        if paint and light(paint) < 0.5:
            look.update(head="band", ink=paint)
        else:
            sides = {side: line[0] != "NONE" for side, line in fill(cell)[0].items()}
            if titled is None:
                look["head"] = "line" if rows.index(first) + 1 in rules else "plain"
            elif across == 3 and titled.get("rowCnt") == "1":
                look["head"] = "letter" if sides.get("left") else "exam"
            else:
                look["head"] = "plain" if across != 1 else "box" if sides.get("left") else "rails" if sides.get("top") and sides.get("bottom") else "line" if sides.get("bottom") else "plain"
            if light(ink) < 0.6:
                look["ink"] = ink
        if titled is not None and len(kids(titled, "tc")) > 4:  # 제목이 큰 양식 표의 한 칸이면 그 표도 살핀다
            titled = None
    else:
        missed.append("제목")

    outer, inner, shades, open_sides, label = Counter(), Counter(), Counter(), Counter(), Counter()
    for table in (one for one in tables if one is not titled):
        last = int(table.get("colCnt", 1))
        for cell in (c for c in kids(table, "tc")):
            at, span = next(iter(kids(cell, "cellAddr")), None), next(iter(kids(cell, "cellSpan")), None)
            sides, paint = fill(cell)
            if at is None or not sides:
                continue
            column, row = int(at.get("colAddr", 0)), int(at.get("rowAddr", 0))
            across = int(span.get("colSpan", 1)) if span is not None else 1
            if row == 0:
                outer[sides["top"][1:]] += sides["top"][0] != "NONE"
            else:
                inner[sides["top"][2]] += sides["top"][0] != "NONE"
            if column + across < last:
                inner[sides["right"][2]] += sides["right"][0] != "NONE"
            if column == 0:
                open_sides[sides["left"][0] == "NONE"] += 1
            if row == 0 or column == 0:
                shades[paint if paint and paint != "#FFFFFF" else None] += 1
    outer, inner = +outer, +inner
    if outer:
        look["frame"], edge = most(outer)
        look.setdefault("ink", edge)
    if inner:
        look["line"] = most(inner)
    if shades:
        painted = Counter({key: count for key, count in shades.items() if key})
        look["shade"] = most(painted) if sum(painted.values()) * 4 >= sum(shades.values()) else None
        look["open"] = open_sides[True] > open_sides[False]
        stacked = any(table.get("colCnt") == "1" and [bool(fill(cell)[1]) for cell in kids(table, "tc")] == [True, False] for table in tables)
        look["note"] = "open" if look["open"] else "stack" if stacked else "side"
    else:
        missed.append("표")

    body, colors, marks = Counter(), Counter(), Counter()
    for text, (size, ink, face), _, cell, table in rows:
        if table is not None and table is titled:
            continue
        paint = fill(cell)[1]
        (label if paint and paint != "#FFFFFF" else body)[face] += len(text)
        colors[ink] += len(text)
        if cell is None and (found := re.match(r"(■|□|○|1\.|가\.)\s*\S", text)):
            marks[found[1]] += 1
    look.update({key: value for key, value in (("body", most(body)), ("label", most(label) or most(body)), ("text", most(colors))) if value})
    if marks:
        look["mark"] = next(mark for mark in ("1.", "■", "□", "가.", "○") if marks[mark])
    return {"look": look, "missed": missed}


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    if sys.argv[1] == "sample":
        for at, (look, kind) in enumerate(json.load(sys.stdin)):
            sample(look, Path(sys.argv[2]) / f"{at}.hwpx", kind)
    else:
        print(json.dumps(read(sys.argv[2]), ensure_ascii=False))
