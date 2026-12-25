"""두 판의 바뀐 곳을 찾고, 여러 문서에 똑같이 적히는 사실(날짜, 시각, 인원, 금액)을 견준다."""
from __future__ import annotations

import re
from collections import Counter
from difflib import SequenceMatcher
from functools import cache
from pathlib import Path

NUMBER = r"(?<![\d.,-])(?:\d{1,3}(?:,\d{3})+|\d+)(?![\d,.]*\d)"
FACT = re.compile(
    r"(?:(?<!\d)(?P<y1>20\d\d)\s*년\s*)?(?<!\d)(?P<m1>\d{1,2})\s*월\s*(?P<d1>\d{1,2})\s*일"
    r"|(?<!\d)(?P<y2>20\d\d)\s*[.-]\s*(?P<m2>\d{1,2})\s*[.-]\s*(?P<d2>\d{1,2})(?!\d)"
    r"|(?:(?P<half>오전|오후|낮)\s*)?(?<![\d:])(?P<h>\d{1,2})(?::(?P<min1>\d{2})(?![\d:])|\s*시(?(half)(?!간)|(?=[^가-힣]|$|반|에|이|가|는|를|와|로|의|부터|까지|경|쯤|정각|입니|임|전|만))(?:\s*(?P<min2>\d{1,2})\s*분|\s*(?P<mid>반)(?=에|부터|까지|[^가-힣]|$))?)"
    rf"|(?P<count>{NUMBER})\s*명|(?P<won>(?:{NUMBER}\s*[억만천백]+\s*)+(?:{NUMBER}\s*)?원|{NUMBER}\s*원)|(?P<comma>(?<![\d.,-])\d{{1,3}}(?:,\d{{3}})+(?![\d,]|\.\d))")


def _fact(m: re.Match) -> tuple[str, str]:
    g = m.groupdict()
    if month := g["m1"] or g["m2"]:
        return "날짜", f"{g['y1'] or g['y2'] or ''}-{int(month)}-{int(g['d1'] or g['d2'])}"
    if g["h"]:
        hour = int(g["h"]) % 12 + 12 * (g["half"] != "오전") if g["half"] else int(g["h"])
        return "시각", f"{hour}:{30 if g['mid'] else int(g['min1'] or g['min2'] or 0)}"
    if g["count"]:
        return "인원", str(int(g["count"].replace(",", "")))
    return "금액", str(_won(g["won"] or g["comma"]))


def _won(text: str) -> int:
    """35,000원, 3만 5천원, 1억 2,000만 원을 수로."""
    total = part = number = 0  # 만과 억 앞까지 모은 것이 part다
    for word in re.findall(r"[\d,]+|[억만천백]", text):
        if word in "천백":
            part, number = part + (number or 1) * (1000 if word == "천" else 100), 0
        elif word in "억만":
            total, part, number = total + (part + number) * (10 ** 8 if word == "억" else 10000), 0, 0
        else:
            number = int(word.replace(",", ""))
    return total + part + number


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


def look(path: str, *, sheet_names: list[str] | None = None, formulas: set[str] | None = None) -> dict[str, str]:
    """화면에 보이는 글. 엑셀의 수식 칸은 계산한 값으로 보고, 요청하면 그 자리를 formulas에 모은다."""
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
    if formulas is not None:
        formulas.update(f"{n}!{ref}" for n, sheet in enumerate(book.values()) for ref, cell in sheet.items() if cell["type"] == "f")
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


def _grid(sheet: dict[str, dict]) -> dict[int, dict[int, dict]]:
    from openpyxl.utils import coordinate_to_tuple
    rows = {}
    for ref, cell in sheet.items():
        row, column = coordinate_to_tuple(ref)
        rows.setdefault(row, {})[column] = cell
    return rows


def _numbered(rows: dict) -> set[int]:
    """1, 2, 3처럼 차례대로 매긴 번호 열."""
    found = {}
    for n in sorted(rows):
        for column, cell in rows[n].items():
            if cell["type"] == "n":
                found.setdefault(column, []).append(cell["raw"])
    return {column for column, raws in found.items() if len(raws) > 2 and all(y == "1" or x.isdigit() and y == str(int(x) + 1) for x, y in zip(raws, raws[1:]))}


def _lines(old: dict, new: dict) -> tuple[list[tuple], int]:
    """두 판의 시트에서 같은 줄끼리 짝지은 [(앞 판 줄, 새 판 줄)]과, 내용은 그대로 자리만 옮긴 줄 수. 넣은 줄은 앞이, 지운 줄은 뒤가 None이다."""
    size = max([*old, *new], default=0) + 1
    order = _numbered(old) & _numbered(new)  # 두 판 모두 차례대로 매긴 번호는 자리일 뿐이라 같은 줄이라는 근거가 못 된다
    # 줄이 밀리면 수식 속 줄 번호도 바뀌므로 번호는 빼고 견준다.
    whole = [[tuple((c, cell["type"], re.sub(r"\d+", "", cell["raw"]) if cell["type"] == "f" else cell["raw"]) for c, cell in rows.get(n, {}).items()) for n in range(size)] for rows in (old, new)]
    a, b = ([tuple(item for item in line if item[0] not in order) for line in side] for side in whole)
    often = Counter(item for line in a for item in line) | Counter(item for line in b for item in line)
    share = lambda x, y: round(sum(1 / often[item] for item in {*x} & {*y}), 9)  # 여러 줄에 흔한 값(출석의 O)은 같아도 조금만 닮은 것이다
    like = lambda x, y: 2 * share(x, y) >= max(share(x, x), share(y, y))
    pairs, left, came, where, alike, moved = [], {}, {}, {}, set(), 0
    for kind, i, j, k, m in SequenceMatcher(None, a, b).get_opcodes():
        if kind == "equal":
            pairs += zip(range(i, j), range(k, m))
            continue
        left.update(dict.fromkeys(range(i, j)))
        came.update(dict.fromkeys(range(k, m)))
        if j - i == m - k:
            alike.update(zip(range(i, j), range(k, m)))  # 닮은 줄이 없으면 같은 자리의 줄과 짝짓는다
    for n in left:
        for item in a[n]:
            where.setdefault(item, []).append(n)
    near = {(i, n) for n in came for item in b[n] if len(where.get(item, ())) <= 50 for i in where.get(item, ())}
    alike |= {(i, n) for i, n in near if like(a[i], b[n])}  # 아주 흔한 값(성별)만 같은 줄은 보지 않는다
    for twin, n in sorted(alike, key=lambda p: (-share(a[p[0]], b[p[1]]), abs(p[0] - p[1]), p)):  # 가장 닮은 줄부터 짝짓는다
        if twin in left and n in came:
            del left[twin], came[n]
            pairs.append((twin, n))
            moved += (not order or twin != n) and whole[0][twin] == whole[1][n] != ()
    pairs += [(n, None) for n in left if n <= max(old, default=0)] + [(None, n) for n in came if n <= max(new, default=0)]
    still = [(n, n) for n in range(size)]
    many = lambda lines: sum(1 if None in p or not whole[0][p[0]] or not whole[1][p[1]] else len({item[0] for item in {*whole[0][p[0]]} ^ {*whole[1][p[1]]}}) for p in lines if None in p or whole[0][p[0]] != whole[1][p[1]])
    if many(still) <= many(pairs) + (moved > 0):  # 줄이 밀렸다고 보아도 바뀐 칸이 줄지 않으면 제자리에서 고친 것이다
        return still, 0
    return sorted(pairs, key=lambda p: (p[1] or p[0], not p[1])), moved


def _shifted(grids: list[dict]) -> bool:
    """열을 넣거나 빼서 뒤의 열이 밀렸나. 줄 차례와 상관없이 같은 값이 모인 열끼리 짝지어 본다."""
    sides = {}, {}
    for side, grid in zip(sides, grids):
        for row in grid.values():
            for column, cell in row.items():
                side.setdefault(column, {})[cell["raw"]] = cell
    return any(None not in pair and pair[0] != pair[1] for pair in _lines(*sides)[0])


def _cells(old: str, new: str, *, display: bool) -> list[dict]:
    """시트 이름으로 짝을 찾고 밀린 줄을 맞춰 칸끼리 견준다. 자리 번호는 각 판의 미리보기 기준으로 돌려준다."""
    import sheets
    from openpyxl.utils import get_column_letter
    # 어느 판에서든 배열 수식에 속하면 저장된 계산값이 없는 칸도 되돌릴 수 없다.
    areas = {}, {}
    books = [sheets.snapshot(Path(path).read_bytes(), formula_ranges=area) for path, area in zip((old, new), areas)]
    number = [{name: n for n, name in enumerate(book)} for book in books]
    empty = {"text": "", "raw": "", "type": ""}
    out = []
    for name in dict.fromkeys([*books[1], *books[0]]):
        grids = [_grid(book.get(name, {})) for book in books]
        pairs, moved = _lines(*grids)
        shifted = _shifted(grids)  # 열이 밀렸으면 같은 열의 앞 판 값은 다른 항목이라, 앞 판에 자리가 없는 것으로 두어 되돌리지 않게 한다
        if moved:  # 옮긴 줄은 칸마다 되돌리면 자료가 섞이므로 한 군데로만 알린다
            out.append({"spot": None, "was": None, "before": "이전 버전의 줄 차례", "after": f"줄 {moved}개의 자리가 바뀜"})
        for lines in pairs:
            xs, ys = (grid.get(n, {}) for grid, n in zip(grids, lines))
            place = lambda k, column: f"{number[k][name]}!{get_column_letter(column)}{lines[k]}" if name in number[k] and lines[k] else None
            if None in lines:
                column, text = min(xs or ys, default=1), " · ".join(cell["text"] for cell in (xs or ys).values()) or "빈 줄"
                was, now = (n and f"{n}행 {text}" or "" for n in lines)
                out.append({"spot": place(1, column), "was": place(0, column), "before": was, "after": now})
                continue
            for column in sorted({*xs, *ys}):
                x, y = xs.get(column, empty), ys.get(column, empty)
                if {**x, "shown": ""} == {**y, "shown": ""} or lines[0] != lines[1] and x["type"] == y["type"] == "f" and x["text"] == y["text"] and re.sub(r"\d+", "", x["raw"]) == re.sub(r"\d+", "", y["raw"]):  # 줄이 밀려 번호만 달라진 수식
                    continue
                c = {"spot": place(1, column), "was": None if shifted else place(0, column), "before": x["text"], "after": y["text"]}
                if display:
                    shown = [cell.get("shown", cell["text"]) for cell in (x, y)]
                    if shown[0] != shown[1] or x["type"] != y["type"]:  # 같은 갈래인데 보이는 자릿수로는 같으면 온 값을 적는다
                        c.update(before=shown[0], after=shown[1])
                if "f" in (x["type"], y["type"]) or any(sheets.in_formula_range(f"{get_column_letter(column)}{n}", area.get(name, ())) for n, area in zip(lines, areas)):
                    c["revertable"] = False
                    if display and (x["type"], x["raw"]) != (y["type"], y["raw"]):
                        c.update(before=x["raw"], after=y["raw"])
                if display and c["before"] == c["after"] and x["type"] != y["type"]:
                    types = {"n": "숫자", "s": "문자", "b": "참·거짓", "d": "날짜", "f": "수식", "e": "오류", "": "빈칸"}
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


def _moved(old: str, new: str, read) -> list[tuple]:
    """판 하나를 고칠 때 바뀐 사실. (옛것, 새것, 고치기 전 글)."""
    changed = _cells(old, new, display=False) if new.lower().endswith(".xlsx") else compare(read(old), read(new), False)
    return [(x, y, c["before"]) for c in changed for x, y in _swapped(c["before"], c["after"])]


def differ(old: str | list[str], new: str, others: dict[str, str], said: dict[str, str]) -> list[dict]:
    """한 문서의 판을 바꿔서 다른 문서와 어긋난 사실. old는 바꾸기 전, new는 바꾼 뒤 판이다.
    old가 여럿이면(옛것부터) 이어진 판끼리 견준다. 멀리 떨어진 판을 바로 견주면 그 사이 넣고 뺀 줄이 서로 바뀐 것처럼 짝지어진다."""
    read = cache(look)
    def opens(path):
        try:
            read(path)
        except OSError:
            raise
        except Exception:  # 깨진 판에서 되돌린 문서. 나머지 판끼리 견준다
            return False
        return True
    steps = [*filter(opens, [old] if isinstance(old, str) else old), new]
    after = read(new)
    left, lines = _all(after.values()), set(after.values())
    pairs, final = [], {}
    for a, b in reversed(list(zip(steps, steps[1:]))):
        # 새것은 지금 판의 값이다. 그 뒤에 또 고쳤으면 따라가고, 그 뒤에 빠졌거나 되돌렸으면 견주지 않는다.
        moved = [(was, now if any(now[:2] == f or same(now, f) for f in left) else final.get(now[:2]), line) for was, now, line in _moved(a, b, read)]
        moved = [(was, now, line) for was, now, line in moved if now and now[:2] != was[:2] and (b == new or line not in lines)]
        pairs += moved
        final.update({was[:2]: now for was, now, _ in moved})
    if not pairs:
        return []
    texts = {name: list(look(path).values()) for name, path in others.items()} | {name: [text] for name, text in said.items()}
    bare, out = lambda text: re.sub(r"\s+", "", text), {}
    seen = {name: _all(lines) for name, lines in texts.items()}
    for was, now, line in pairs:
        # 같은 수가 다른 항목에도 쓰였다면 바뀐 항목의 문맥까지 같거나, 그대로 남은 항목의 글이 아닌 곳에 적힌 것만 경고한다. 단위 없는 수는 문맥이 같아야 한다.
        context = bare(line)
        explicit = re.search(r"[가-힣]{2,}", FACT.sub("", line))
        staying = [bare(text) for text in after.values() if any(same(was, fact) for fact in facts(text))]
        remains = bool(staying)
        for name, has in seen.items():
            kind = next((fact[0] or was[0] for fact in has if same(was, fact)), "")
            told = [text for text in map(bare, texts[name]) if any(same(was, fact) for fact in facts(text))] if remains else []
            if any(same(now, fact) for fact in has) or remains and not (was[0] and any(not any(text in rest or rest in text for rest in staying) for text in told)):
                if not (explicit and any(context in bare(text) for text in texts[name])):
                    continue
            if kind:
                unit = {"인원": "명", "금액": "원"}.get(kind)
                show = lambda fact: f"{int(fact[1]):,}{unit}" if unit else fact[2]
                out.setdefault((kind, show(now), show(was)), []).append(name)
    return [{"kind": kind, "mine": mine, "theirs": theirs, "names": list(dict.fromkeys(names))} for (kind, mine, theirs), names in out.items()]
