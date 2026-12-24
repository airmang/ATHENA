"""제출 전 검산. 결과 문서의 요일, 표의 합계와 산출식, 자료나 다른 문서와 같은 줄의 값, 고치고 남은 옛값을 PC에서 다시 맞춰 본다. AI에게 묻지 않는다.

찾은 것은 "어긋난 것 같은 곳"이지 틀렸다는 판정이 아니다. 무엇을 몇 곳 보았는지도 함께 돌려주어, 본 것만 말하게 한다.
"""
from __future__ import annotations

import re
from datetime import date, datetime
from pathlib import Path

from facts import FACT, NUMBER, differ, facts, look, same

DAY = re.compile(r"(?<![\d.])(?:(20\d\d)\s*[년.]\s*)?(\d{1,2})\s*[월.]\s*(\d{1,2})\s*[일.]?\s*\(\s*([월화수목금토일])(?:요일)?\s*[)~,]")
YEAR = re.compile(r"(?<!\d)(20\d\d)\s*(?:년|학년도|\.\s*\d)")
WHOLE = re.compile(r"(-?(?:\d{1,3}(?:,\d{3})+|\d+))\s*[가-힣]{0,2}")
TOTAL = re.compile(r"(?:합|총|소|누)?계|총액|총합계?")
MONEY = re.compile(rf"{NUMBER}\s*(?:(?:만\s*)?원)?")
QUANTITY = re.compile(rf"{NUMBER}\s*(?:명|개)?")
EXTRA_NUMBER = re.compile(r"[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*(?:%|[가-힣]{0,2}|만\s*원)")
SPOT = re.compile(r"\[(\d+\.\d+)\] ?")
WEEK = "월화수목금토일"


def _whole(text: str) -> int | None:
    """칸에 수 하나만 있을 때 그 값. "1만 원"은 10000이다. 소수나 %는 반올림해 적은 것일 수 있어 셈하지 않는다."""
    text, found = text.strip(), facts(text.strip())
    if len(found) == 1 and found[0][0] in ("인원", "금액", "") and found[0][2] == text:
        return int(found[0][1])
    m = None if found else WHOLE.fullmatch(text)
    return int(m[1].replace(",", "")) if m else None


def _grids(path: str, seen: dict[str, str], name: str, titles: list[str], skipped: list[dict]) -> list[list[list[tuple[str, str]]]]:
    """문서의 표를 (자리, 글)의 격자로. 엑셀은 시트 하나가 표 하나다."""
    if path.lower().endswith(".hwpx"):
        import spots
        cell = lambda text: ((SPOT.search(text) or [None, ""])[1], SPOT.sub("", text).strip())
        return [[[cell(text) for text in row] for row in table] for table in spots.tables(Path(path).read_bytes())]
    if not path.lower().endswith(".xlsx"):
        return []
    from openpyxl.utils.cell import coordinate_from_string, column_index_from_string
    sheets: dict[str, dict] = {}
    for key, text in seen.items():
        letters, row = coordinate_from_string(key.split("!")[1])
        sheets.setdefault(key.split("!")[0], {})[row, column_index_from_string(letters)] = (key, text.strip())
    grids = []
    for n, cells in sheets.items():
        rows, columns = max(r for r, _ in cells), max(c for _, c in cells)
        if rows * columns > 200_000:
            skipped.append({"file": name, "sheet": titles[int(n)], "reason": "표 범위가 20만 칸을 넘어 검산하지 못했습니다."})
            continue
        grids.append([[cells.get((r, c), ("", "")) for c in range(1, columns + 1)] for r in range(1, rows + 1)])
    return grids


def _days(text: str, years: list[int]) -> str:
    """괄호 안 요일이 달력과 다르면 그 까닭. 연도를 적지 않은 날짜는 문서의 어느 해로도 맞지 않을 때만 말한다."""
    out = []
    for m in DAY.finditer(text):
        real = {}
        for year in [int(m[1])] if m[1] else years:
            try:
                real[year] = WEEK[date(year, int(m[2]), int(m[3])).weekday()]
            except ValueError:  # 2월 29일은 해에 따라 있다
                pass
        if not real:
            out.append(f"{int(m[2])}월 {int(m[3])}일은 없는 날짜입니다.")
        elif m[4] not in real.values():
            out.append(", ".join(f"{year}년 {int(m[2])}월 {int(m[3])}일은 {day}요일입니다" for year, day in real.items()) + ".")
    return " ".join(out)


def _total(row: list) -> str:
    for _, text in row:
        if text and TOTAL.fullmatch(label := re.sub(r"\s", "", text)):
            return label
    return ""


def _product_columns(grid: list) -> tuple[int, int, int, int] | None:
    """머리글 줄과 단가, 수량, 금액 열. 각 역할이 하나씩만 있어야 한다."""
    for r, row in enumerate(grid):
        if sum(bool(t) and t not in ("←", "↑") for _, t in row) < 3:
            continue
        labels = [re.sub(r"\((?:원|명|개)\)$", "", re.sub(r"\s", "", t)) for _, t in row]
        price, count, amount = [[i for i, t in enumerate(labels) if t in names] for names in (("단가",), ("수량", "인원"), ("금액", "합계", "소계"))]
        if len(price) == len(count) == len(amount) == 1:
            return r, price[0], count[0], amount[0]
        break
    return None


def _suggest_number(text: str, value: int) -> str:
    """계산한 값을 칸의 단위로 적되 만 원으로 나누어떨어지지 않으면 원으로 적는다."""
    unit = re.sub(r"^-?[\d,]+", "", text)
    if re.fullmatch(r"\s*만\s*원", unit):
        if value % 10000:
            return f"{value:,}원"
        value //= 10000
    return f"{value:,}{unit}"


def _products(grid: list, columns: tuple[int, int, int, int]) -> tuple[int, list[tuple[str, str, str, int]]]:
    header, price_col, count_col, amount_col = columns
    other_cols = [c for c in range(len(grid[header])) if c not in (price_col, count_col, amount_col)]
    checked, wrong = 0, []
    for row in grid[header + 1:]:
        if _total(row):
            continue
        if any(EXTRA_NUMBER.fullmatch(row[c][1]) for c in other_cols):
            return 0, []  # 다른 숫자가 산출식에 쓰일 수 있으므로 앞줄까지 표 전체를 건너뛴다.
        terms = (row[price_col][1], row[count_col][1], row[amount_col][1])
        if not all(pattern.fullmatch(t) for pattern, t in zip((MONEY, QUANTITY, MONEY), terms)):
            continue
        price, count, amount = map(_whole, terms)
        if any(n is None or n <= 0 for n in (price, count, amount)):
            continue
        checked += 1
        if price * count != amount:
            spot, text = row[amount_col]
            wrong.append((spot, text, f"단가 {price:,} × {grid[header][count_col][1]} {count:,} = {price * count:,}입니다.", price * count))
    return checked, wrong


def _sums(grid: list, across: bool, product_col: int | None = None) -> tuple[int, list[tuple[str, str, str, int]]]:
    """마지막 합계는 전체 합을 요구하고, 중간 합계는 직전 합계 뒤부터의 합도 인정한다.
    옆으로 더한 표(across)는 "단가, 수량, 계"처럼 곱한 것일 수 있어, 다른 줄에서 더한 것이 맞을 때만 말한다."""
    if across:
        grid = [list(column) for column in zip(*grid)]
    total = [_total(row) for row in grid]
    sum_rows = [r for r, label in enumerate(total) if label and not (across and r == product_col)]
    right, wrong = 0, []
    for r in sum_rows:
        for c, (spot, text) in enumerate(grid[r]):
            above = [(total[k], _whole(grid[k][c][1]), grid[k][c][1]) for k in range(1, r)]  # 첫 줄은 "1반", "2026"이어도 머리글이다
            if not c or (mine := _whole(text)) is None or any(t.startswith("=") or t in ("계산 불가", "←", "↑") for _, _, t in above):  # 계산하지 못한 수식, 합친 칸
                continue
            while above and above[0][1] is None:
                above.pop(0)
            if len(above) < 2 or any(n is None and t for _, n, t in above):  # 글이 섞인 열은 더한 것이 아니다
                continue
            near = []
            for is_total, n, _ in reversed(above):
                if is_total:
                    break
                near.append(n or 0)
            every = sum(n or 0 for is_total, n, _ in above if not is_total)
            expected = sum(near) if (total[r] == "소계" or r < sum_rows[-1]) and near else every
            if mine in (every, expected):
                right += 1
            else:
                wrong.append((spot, text, f"{'왼쪽' if across else '위'} 칸을 더하면 {expected:,}입니다.", expected))
    wrong = wrong if right or not across else []
    return right + len(wrong), wrong


def _label(text: str) -> str:
    made = re.sub(r"[\W_]+", "", FACT.sub("\0", text)).replace("\0", "#")
    return made if len(re.findall(r"[가-힣]", made)) >= 2 else ""


def _lines(path: str, seen: dict[str, str], grids: list) -> dict[str, tuple[str, str, tuple]]:
    """이름표마다 (자리, 적힌 글, 값). 숫자만 든 표 칸은 줄 머리와 열 머리가 이름표다. 한 파일에서 같은 이름표에 값이 둘이면 무엇인지 몰라 뺀다."""
    found: dict[str, tuple | None] = {}
    def put(label, spot, shown, values):
        if label and values:
            found[label] = (spot, shown, values) if label not in found or found[label] and found[label][2] == values else None
    inside = set()
    for grid in grids:
        # 표 맨 위에 제목 줄(한 칸만 채웠거나 옆으로 합친 줄)이 있으면 열 머리는 그 아래, 칸이 둘 넘게 찬 첫 줄이다.
        # 한 칸만 찬 첫 줄이 제목인지 왼쪽 위가 빈 표의 열 머리인지는 가르지 않고, 두 줄을 모두 열 머리로 삼아 이름표를 둘 다 만든다.
        tops = sorted({0, next((r for r, row in enumerate(grid) if sum(1 for _, t in row if t and t not in ("←", "↑")) >= 2), 0)})
        for r, row in enumerate(grid):
            for c, (spot, shown) in enumerate(row):
                inside.add(spot)
                heads = ["|".join(_label(t) or re.sub(r"\W+", "", t) for t in (row[0][1] if c else "", grid[top][c][1] if r > top else "")) for top in tops]
                if (n := _whole(shown)) is not None and r and c:
                    for top, head in zip(tops, heads):
                        if r > top and len(re.findall(r"[가-힣]", head)) >= 2:
                            put(head, spot, shown, (("", str(n)),))
                elif shown:
                    put(_label(shown) and f"{heads[0]}|{_label(shown)}", spot, shown, tuple(fact[:2] for fact in facts(shown)))
    for spot, shown in seen.items():
        if spot not in inside and not path.lower().endswith(".xlsx"):
            put(_label(shown), spot, shown, tuple(fact[:2] for fact in facts(shown)))
    return {key: value for key, value in found.items() if value}


def _extra_lines(source: dict) -> list[str]:
    """원본의 글자 또는 이미 읽어 둔 사진의 글만 쓴다. 검산 중에는 OCR을 실행하지 않는다."""
    if "text" in source:
        return source["text"].splitlines()
    path = Path(source["path"])
    ext = path.suffix.lower()
    if ext in (".txt", ".md", ".csv"):
        import privacy
        lines, tables = privacy.extract(path)
        if ext == ".csv":
            return [" ".join(row) for row in tables[0]]
        return lines
    if ext == ".docx":
        import word
        return word.read(str(path)).splitlines()
    if ext == ".pdf":
        import pypdfium2
        lines = []
        with pypdfium2.PdfDocument(path) as pdf:
            for page in pdf:
                lines.extend(page.get_textpage().get_text_bounded().splitlines())
                page.close()
        return lines
    return []


def _differs(a: tuple, b: tuple) -> bool:
    """값이 다른가. 한쪽에만 연도가 있는 날짜는 월일이 같으면 같다."""
    def alike(x, y):
        return x[1] == y[1] or x[0] == y[0] == "날짜" and x[1].split("-", 1)[1] == y[1].split("-", 1)[1] and "" in (x[1].split("-")[0], y[1].split("-")[0])
    return len(a) != len(b) or not all(alike(x, y) for x, y in zip(a, b))


def _suggest_line(shown: str, values: tuple, other: str, theirs: tuple) -> str | None:
    """화면은 shown 전체를 교체한다. 양쪽 모두 값이 하나일 때만 원문에서 그 값만 바꾼다."""
    if len(values) != 1 or len(theirs) != 1 or values[0][0] != theirs[0][0]:
        return None
    if not values[0][0]:  # 표에서 숫자 하나가 든 칸
        return other
    old, new = facts(shown)[0][2], facts(other)[0][2]
    if re.search(r"\d", shown.replace(old, "", 1) + other.replace(new, "", 1)):
        return None  # 단위 없이 한 번 더 적은 숫자도 있다.
    return shown.replace(old, new, 1)


def _where(seen: dict[str, str], value: str) -> str:
    wanted = facts(value)
    return next((spot for spot, text in seen.items() if wanted and any(same(wanted[0], fact) for fact in facts(text))), "")


def _dated(dated: dict, here: str, there: str, given: bool) -> str:
    """어긋난 두 쪽이 각각 언제 것인지. 받은 자료는 넣을 때 그 파일의 수정일, 문서는 최신 판을 앱에 등록한 때다. 자료와 문서는 이름이 같을 수 있어 따로 받는다. 한쪽이라도 모르면 말하지 않는다."""
    try:
        mine, theirs = (datetime.fromisoformat(book[name].replace("Z", "+00:00")).astimezone() for book, name in ((dated.get("docs", {}), here), (dated.get("sources" if given else "docs", {}), there)))
    except (KeyError, ValueError):
        return ""
    day = lambda at: f"{at.year}년 {at.month}월 {at.day}일"
    return f" {'받은 자료의 파일 수정일은 ' + day(theirs) if given else '그 문서의 최신 판은 ' + day(theirs) + '에 등록했'}{'이' if given else ''}고, 이 문서의 최신 판은 {day(mine)}에 등록했습니다."


def verify(docs: dict[str, str], sources: dict[str, str], before: dict[str, str], said: dict[str, str], year: int, dated: dict = {}, origin: dict[str, str] = {}, extra_sources: dict[str, dict] = {}) -> dict:
    """docs는 결과 문서의 최신 판, sources는 받은 자료 가운데 바로 읽을 수 있는 것, before는 바로 앞 판, said는 파일이 아닌 결과(기안문)다. {이름: 파일 또는 글}.
    origin은 받은 문서를 고쳐 만든 문서가 시작한 자료다. 다른 값은 시켜서 바꾼 것이라 견주지 않는다.
    extra_sources는 그 밖의 받은 자료로, 원래 이름마다 path 또는 text와 사진에서 읽었는지(ocr)를 받는다."""
    looked, out, skipped = {"요일": 0, "합계": 0, "같은 줄": 0, "산출식": 0}, [], []
    def read(name, path):
        titles = []
        texts = look(path, sheet_names=titles)
        return texts, _grids(path, texts, name, titles, skipped)

    seen, lines = {}, {}
    for name, path in docs.items():
        seen[name], grids = read(name, path)
        lines[name] = _lines(path, seen[name], grids)
        years = sorted({int(y) for text in seen[name].values() for y in YEAR.findall(text)})
        years = sorted({*years, *(y + 1 for y in years)}) or [year, year + 1]
        for spot, shown in seen[name].items():
            looked["요일"] += len(DAY.findall(shown))
            if why := _days(shown, years):
                out.append({"kind": "요일", "name": name, "spot": spot, "shown": shown, "why": why})
        for grid in grids:
            columns = _product_columns(grid)
            checks = [("합계", _sums(grid, False)), ("합계", _sums(grid, True, columns[3] if columns else None))]
            if columns:
                checks.append(("산출식", _products(grid, columns)))
            for kind, (count, wrong) in checks:
                looked[kind] += count
                out += [{"kind": kind, "name": name, "spot": spot, "shown": shown, "why": why,
                         "suggest": _suggest_number(shown, value)} for spot, shown, why, value in wrong]
    basis, unread = {}, 0
    for name, path in sources.items():
        try:
            basis[name] = _lines(path, *read(name, path))
        except Exception:  # 보호를 끈 일에는 망가진 문서도 들어온다
            unread += 1
    for name, source in extra_sources.items():
        try:
            text = {str(i): line.strip() for i, line in enumerate(_extra_lines(source)) if line.strip()}
            if text:
                basis[name] = _lines("", text, [])
            else:
                unread += 1
        except Exception:  # 한 자료를 열거나 해석하지 못해도 나머지는 검산한다.
            unread += 1
    for n, (name, path) in enumerate(docs.items()):
        others = [(other, has, True) for other, has in basis.items() if other != origin.get(name)] + [(other, has, False) for other, has in list(lines.items())[n + 1:]]  # 문서끼리는 한 번만 견준다. 자료와 문서는 이름이 같을 수 있다
        met = set()  # 열 머리 후보가 둘인 표는 같은 칸이 두 이름표로 짝지어질 수 있다. 한 번만 본다
        for label, (spot, shown, values) in lines[name].items():
            for other, has, given in others:
                if label in has and (spot, other, given) not in met:
                    met.add((spot, other, given))
                    looked["같은 줄"] += 1
                    _, other_shown, other_values = has[label]
                    if _differs(values, other_values):
                        ocr = given and bool(extra_sources.get(other, {}).get("ocr"))
                        why = f"{'받은 자료 ' if given else ''}\"{other}\"에는 \"{other_shown}\"(으)로 적혀 있습니다.{_dated(dated, name, other, given)} 어느 쪽이 맞는지 확인해 주세요."
                        if ocr:
                            why += " (사진에서 읽은 글이라 틀리게 읽었을 수 있습니다)"
                        item = {"kind": "같은 줄", "name": name, "spot": spot, "shown": shown, "why": why,
                                "source": {"name": other, "text": other_shown, "ocr": ocr}}
                        if suggestion := _suggest_line(shown, values, other_shown, other_values):
                            item["suggest"] = suggestion
                        out.append(item)
        if name in before:  # 이 문서에서 고친 값의 옛값이 다른 문서에 남았는지. 되돌릴 때 쓰는 견주기를 그대로 쓴다
            rest = {other: file for other, file in docs.items() if other != name}
            for d in differ(before[name], path, rest, said):
                out += [{"kind": "옛값", "name": other, "spot": _where(seen.get(other, {}), d["theirs"]), "shown": d["theirs"],
                         "why": f"\"{name}\"에서는 {d['theirs']}에서 {d['mine']}(으)로 바뀌었습니다."} for other in d["names"]]
    result = {"list": out, "looked": looked, "skipped": skipped}
    if extra_sources or unread:
        result["unread"] = unread
    return result
