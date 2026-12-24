"""두 판의 바뀐 곳을 찾고, 여러 문서에 똑같이 적히는 사실(날짜, 시각, 인원, 금액)을 견준다."""
from __future__ import annotations

import re
from difflib import SequenceMatcher
from pathlib import Path

NUMBER = r"(?<![\d.,-])(?:\d{1,3}(?:,\d{3})+|\d+)(?![\d,.]*\d)"
FACT = re.compile(
    r"(?:(?<!\d)(?P<y1>20\d\d)\s*년\s*)?(?<!\d)(?P<m1>\d{1,2})\s*월\s*(?P<d1>\d{1,2})\s*일"
    r"|(?<!\d)(?P<y2>20\d\d)\s*[.-]\s*(?P<m2>\d{1,2})\s*[.-]\s*(?P<d2>\d{1,2})(?!\d)"
    r"|(?:(?P<half>오전|오후|낮)\s*)?(?<![\d:])(?P<h>\d{1,2})(?::(?P<min1>\d{2})(?![\d:])|\s*시(?!간)(?:\s*(?P<min2>\d{1,2})\s*분|\s*(?P<mid>반)(?=에|부터|까지|[^가-힣]|$))?)"
    rf"|(?P<count>{NUMBER})\s*명|(?P<won>{NUMBER})\s*(?P<man>만)?\s*원|(?P<comma>(?<![\d.,-])\d{{1,3}}(?:,\d{{3}})+(?![\d,]|\.\d))")


def _fact(m: re.Match) -> tuple[str, str]:
    g = m.groupdict()
    if month := g["m1"] or g["m2"]:
        return "날짜", f"{g['y1'] or g['y2'] or ''}-{int(month)}-{int(g['d1'] or g['d2'])}"
    if g["h"]:
        hour = int(g["h"]) % 12 + 12 * (g["half"] != "오전") if g["half"] else int(g["h"])
        return "시각", f"{hour}:{30 if g['mid'] else int(g['min1'] or g['min2'] or 0)}"
    if g["count"]:
        return "인원", str(int(g["count"].replace(",", "")))
    return "금액", str(int((g["won"] or g["comma"]).replace(",", "")) * (10000 if g["man"] else 1))


def facts(text: str) -> list[tuple[str, str, str]]:
    """글에 나온 차례로 (종류, 값, 적힌 글). 칸에 숫자만 있으면 무엇의 수인지 모르므로 종류를 비운다."""
    if re.fullmatch(r"\d{2,}|\d{1,3}(?:,\d{3})+", text.strip()):
        return [("", str(int(text.replace(",", ""))), text.strip())]
    out = []
    for m in FACT.finditer(text):
        if m["comma"]:
            if not re.search(r"(?:금액|단가|예산|비용|가격|요금|총액|[가-힣]+비)\s*[:：=]?\s*$", text[:m.start()]):
                continue
            if re.match(r"\s*(?:개|권|건|장|대|회|쪽|[a-zA-Z])", text[m.end():]):
                continue
        out.append((*_fact(m), m[0]))
    return out


def same(a: tuple, b: tuple) -> bool:
    """적는 모양이 달라도 값이 같으면 같은 사실이다. 한쪽에만 연도가 있으면 월일로 보고, 둘 다 종류를 모르는 수는 견주지 않는다."""
    if a[0] != b[0]:
        return a[1] == b[1] and "" in (a[0], b[0]) and {a[0], b[0]} & {"인원", "금액"} != set()
    return a[0] != "" and (a[1] == b[1] or a[0] == "날짜" and a[1].split("-", 1)[1] == b[1].split("-", 1)[1] and "" in (a[1].split("-")[0], b[1].split("-")[0]))


def _all(texts) -> set[tuple[str, str]]:
    return {fact[:2] for text in texts for fact in facts(text)}


def look(path: str, *, sheet_names: list[str] | None = None) -> dict[str, str]:
    """화면에 보이는 글. 엑셀의 수식 칸은 계산한 값으로 본다."""
    data = Path(path).read_bytes()
    if path.lower().endswith(".hwpx"):
        import spots
        return spots.read(data)
    if path.lower().endswith(".pptx"):
        import slides
        return slides.read(data)
    import sheets
    book = sheets.snapshot(data)
    if sheet_names is not None:
        sheet_names.extend(book)
    return {f"{n}!{ref}": cell["text"] for n, sheet in enumerate(book.values()) for ref, cell in sheet.items()}


def compare(old: dict[str, str], new: dict[str, str], sheet: bool) -> list[dict]:
    """바뀐 곳. 엑셀은 칸끼리, 글 문서는 늘거나 준 문단을 맞춰 가며 견준다. 지운 문단은 새 판에 자리가 없고(spot), 넣은 문단은 앞 판에 자리가 없다(was)."""
    if sheet:
        pairs = [(key if key in new else None, key if key in old else None, old.get(key, ""), new.get(key, "")) for key in {**new, **old}]
    else:
        keys, olds, left, right, pairs = list(new), list(old), list(old.values()), list(new.values()), []
        for kind, a, b, c, d in SequenceMatcher(None, left, right, autojunk=False).get_opcodes():
            if kind == "equal":
                continue
            even, first = b - a == d - c, a
            same_spots = even and olds[a:b] == keys[c:d]
            for k in range(c, d):  # 아니면 남은 앞 판 문단 가운데 처음 나오는 닮은 것과 짝짓는다
                like = k - c + first if even else next((n for n in range(a, b) if SequenceMatcher(None, left[n], right[k], autojunk=False).ratio() >= 0.5), None)
                if even and not same_spots and SequenceMatcher(None, left[like], right[k], autojunk=False).ratio() < 0.35 and not _swapped(left[like], right[k]):
                    like = None
                pairs += [(None, olds[n], left[n], "") for n in range(a, a if like is None else like)]
                pairs.append((keys[k], None if like is None else olds[like], "" if like is None else left[like], right[k]))
                a = a if like is None else like + 1
            pairs += [(None, olds[n], left[n], "") for n in range(a, b)]
    out = []
    for key, gone, was, now in pairs:
        if was.strip() == now.strip():
            continue
        a, b = was.split("\n"), now.split("\n")
        if not sheet and key and gone and len(a) == len(b) > 1:  # 한 문단에 줄이 여럿이면(표 칸 안의 항목들) 줄마다 따로 센다
            out += [{"spot": key, "was": gone, "before": x, "after": y, "line": n} for n, (x, y) in enumerate(zip(a, b)) if x.strip() != y.strip()]
        else:
            out.append({"spot": key, "was": gone, "before": was, "after": now})
    return out


def _cells(old: str, new: str, *, display: bool) -> list[dict]:
    """시트 이름으로 짝을 찾고, 자리 번호는 각 판의 미리보기 기준으로 돌려준다."""
    import sheets
    # 어느 판에서든 배열 수식에 속하면 저장된 계산값이 없는 칸도 되돌릴 수 없다.
    ranges = {}
    a, b = (sheets.snapshot(Path(path).read_bytes(), formula_ranges=ranges) for path in (old, new))
    first, last = ({name: n for n, name in enumerate(book)} for book in (a, b))
    empty = {"text": "", "raw": "", "type": ""}
    out = []
    for name in dict.fromkeys([*b, *a]):
        left, right = a.get(name, {}), b.get(name, {})
        for ref in dict.fromkeys([*right, *left]):
            x, y = left.get(ref, empty), right.get(ref, empty)
            if x == y:
                continue
            c = {"spot": f"{last[name]}!{ref}" if name in last else None,
                 "was": f"{first[name]}!{ref}" if name in first else None,
                 "before": x["text"], "after": y["text"]}
            if "f" in (x["type"], y["type"]) or sheets.in_formula_range(ref, ranges.get(name, ())):
                c["revertable"] = False
                if display and (x["type"], x["raw"]) != (y["type"], y["raw"]):
                    c.update(before=x["raw"], after=y["raw"])
            if display and c["before"] == c["after"] and x["type"] != y["type"]:
                types = {"n": "숫자", "s": "문자", "b": "불리언", "d": "날짜", "f": "수식", "e": "오류", "": "빈칸"}
                for key, cell in (("before", x), ("after", y)):
                    c[key] += f" ({types.get(cell['type'], cell['type'])})"
            out.append(c)
    return out


def changes(old: str, new: str) -> list[dict]:
    return _cells(old, new, display=True) if new.lower().endswith(".xlsx") else compare(look(old), look(new), False)


def _seen(others: dict[str, str], said: dict[str, str]) -> dict[str, set]:
    """others는 {문서 이름: 파일}, said는 파일 없이 답으로 준 글(기안문)이다."""
    return {name: _all(look(path).values()) for name, path in others.items()} | {name: _all([text]) for name, text in said.items()}


def spread(text: str, others: dict[str, str], said: dict[str, str]) -> list[dict]:
    """짚은 글의 사실이 적힌 다른 문서. 숫자만 있는 칸이면 무엇의 수인지 몰라 종류가 빈다."""
    mine = facts(text)
    found = {name: {a[0] for a in mine for b in has if same(a, b)} for name, has in _seen(others, said).items()} if mine else {}
    return [{"name": name, "kinds": sorted(kinds - {""})} for name, kinds in found.items() if kinds]


def _swapped(was: str, now: str) -> list[tuple]:
    """바뀐 글에서 무엇이 무엇으로 바뀌었는지. 숫자 말고는 글이 같을 때만 짝짓는다."""
    a, b = facts(was), facts(now)
    if len(a) == len(b) and all(x[0] == y[0] for x, y in zip(a, b)) and (a and not a[0][0] or FACT.sub("#", was) == FACT.sub("#", now)):
        return [(x, y) for x, y in zip(a, b) if x[1] != y[1]]
    return []


def differ(old: str, new: str, others: dict[str, str], said: dict[str, str]) -> list[dict]:
    """한 문서의 판을 바꿔서 다른 문서와 어긋난 사실. old는 바꾸기 전, new는 바꾼 뒤 판이다."""
    sheet = new.lower().endswith(".xlsx")
    after = look(new)
    changed = _cells(old, new, display=False) if sheet else compare(look(old), after, False)
    pairs = [(x, y, c["before"]) for c in changed for x, y in _swapped(c["before"], c["after"])]
    if not pairs:
        return []
    texts = {name: list(look(path).values()) for name, path in others.items()} | {name: [text] for name, text in said.items()}
    left, out = _all(after.values()), {}
    seen = {name: _all(lines) for name, lines in texts.items()}
    for was, now, line in pairs:
        # 같은 수가 다른 항목에도 쓰였다면 바뀐 항목의 문맥까지 같은 경우만 경고한다.
        context = re.sub(r"\s+", "", line)
        explicit = re.search(r"[가-힣]{2,}", FACT.sub("", line))
        remains = any(same(was, fact) for fact in left)
        for name, has in seen.items():
            kind = next((fact[0] or was[0] for fact in has if same(was, fact)), "")
            ambiguous = remains or any(same(now, fact) for fact in has)
            if ambiguous and not (explicit and any(context in re.sub(r"\s+", "", text) for text in texts[name])):
                continue
            if kind:
                unit = {"인원": "명", "금액": "원"}.get(kind)
                show = lambda fact: f"{int(fact[1]):,}{unit}" if unit else fact[2]
                out.setdefault((kind, show(now), show(was)), []).append(name)
    return [{"kind": kind, "mine": mine, "theirs": theirs, "names": list(dict.fromkeys(names))} for (kind, mine, theirs), names in out.items()]
