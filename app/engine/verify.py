"""제출 전 검산. 결과 문서의 요일, 표의 합계와 산출식, 자료나 다른 문서와 같은 줄의 값, 고치고 남은 옛값을 PC에서 다시 맞춰 본다. AI에게 묻지 않는다.

찾은 것은 "어긋난 것 같은 곳"이지 틀렸다는 판정이 아니다. 무엇을 몇 곳 보았는지도 함께 돌려주어, 본 것만 말하게 한다.
"""
from __future__ import annotations

import re
from datetime import date, datetime
from pathlib import Path

from facts import FACT, NUMBER, differ, facts, look, same

DAY = re.compile(r"(?<![\d./])(?<!\d:)(?:(20\d\d)\s*[년./-]\s*)?(?!(?:00?|1[3-9]|[2-9]\d)\s*/)(\d{1,2})\s*(?(1)[월./-]|[월./])\s*(\d{1,2})\s*[일.]?(?:\s*[(\[]\s*([월화수목금토일])(?:요일)?\s*(?:[)\]]|[~,](?!\s*[월화수목금토일](?:요일)?\s*[)\]~,]))|\s*([월화수목금토일])요일|(?<=\.)([월화수목금토일])(?![가-힣]))")
UNTIL = re.compile(r"((?:20\d\d\s*[년.]\s*)?\d{1,2}\s*[월./]\s*)(\d{1,2}[^\d~]*~\s*)(?=(\d{1,2})\s*[일.]?\s*[(\[])")  # "5월 13일(수)~14일(금)"의 뒤 날짜에는 달이 없다
YEAR = re.compile(r"(?<!\d)(20\d\d)\s*(?:년|학년도|\.\s*\d)")
WHOLE = re.compile(r"(-?(?:\d{1,3}(?:,\d{3})+|\d+))\s*(?![억만천백])[가-힣]{0,2}")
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


def _one_unit(cells: list[str], total: str) -> bool:
    """더한 것이라고 볼 만큼 단위가 한 가지인가. 교실 번호와 횟수, 분과 시간처럼 섞이면 무엇을 더했는지 몰라 틀렸다고 하지 않는다. 명과 원은 몇 칸에만 적기도 한다."""
    def unit(text):
        found = facts(text.strip())
        return found[0][0] if found else re.sub(r"^-?[\d,]+\s*", "", text.strip())
    units, last = {unit(t) for t in cells}, unit(total)
    named = units - {""}
    if len(named) > 1 or "" in units and named - {"인원", "금액"} or named and last and last not in named:
        return False
    return not (named - {"인원", "금액"} and not last and _whole(total) == len(cells))  # "1반, 3반, 합계 2"는 칸을 센 것이다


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


def _dates(text: str) -> list[tuple[str, int, int, str]]:
    """요일을 함께 적은 날짜마다 (연도, 월, 일, 요일)."""
    month = lambda m: m[0] + m[1] if int(m[3]) >= int(re.match(r"\d+", m[2])[0]) else m[0]  # "5월 30일(토)~2일(화)"은 다음 달이라 견주지 않는다
    return [(m[1], int(m[2]), int(m[3]), m[4] or m[5] or m[6]) for m in DAY.finditer(UNTIL.sub(month, text))]


def _days(text: str, years: list[int], now: date | None = None) -> str:
    """함께 적은 요일이 달력과 다르면 그 까닭. 연도를 적지 않은 날짜는 문서의 어느 해로도 맞지 않을 때만 말한다. now를 주면 그날에서 가장 가까운 해도 본다(거리가 같으면 앞으로 올 해)."""
    out = []
    for written, month, number, week in _dates(text):
        real = {}
        near = [min((now.year + 1, now.year, now.year - 1), key=lambda y: abs((y - now.year) * 12 + month - now.month))] if now else []
        for year in [int(written)] if written else sorted({*years, *near}):
            try:
                real[year] = WEEK[date(year, month, number).weekday()]
            except ValueError:  # 2월 29일은 해에 따라 있다
                pass
        if not real:
            out.append(f"{month}월 {number}일은 없는 날짜입니다.")
        elif week not in real.values():
            out.append(", ".join(f"{year}년 {month}월 {number}일은 {day}요일입니다" for year, day in real.items()) + ".")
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
    elif re.search(r"[억만천백]", unit):
        return f"{value:,}원"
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


def _top(grid: list) -> int:
    """제목 줄(한 칸만 채웠거나 옆으로 합친 줄)을 지나 칸이 둘 넘게 찬 첫 줄."""
    return next((r for r, row in enumerate(grid) if sum(bool(t) and t not in ("←", "↑") for _, t in row) >= 2), 0)


def _starts(grid: list) -> list[int]:
    """자료가 시작할 수 있는 줄. 첫 줄은 늘 머리글이다. 그 아래에 제목 밑의 머리글이나 둘째 머리글이 더 있는지 알 수 없으면 둘 다 준다."""
    top = _top(grid)
    below = grid[top + 1][0][1] if top + 1 < len(grid) else "-"
    if below in ("←", "↑"):  # 머리글의 첫 칸이 아랫줄까지 합쳐져 있다
        return [top + 2]
    return sorted({1, top + 1, *([] if below else [top + 2])})


def _rounded(grid: list, r: int, c: int, rows: list[int], short: int) -> bool:
    """반올림한 백분율이라 더해도 100이 아닌 열인가. %라고 적었거나, 다른 열의 비율과 맞는다."""
    share = lambda k, whole: all(abs(100 * (_whole(grid[i][k][1]) or 0) / whole - _whole(grid[i][c][1])) <= 0.5 for i in rows)
    return any("%" in row[c][1] for row in grid[:r]) and abs(short) <= len(rows) / 2 or any(whole and share(k, whole) for k in range(1, len(grid[r])) if k != c for whole in [_whole(grid[r][k][1])])


def _fits_across(grid: list, r: int, c: int, value: int, rows: list[int]) -> bool:
    """옆으로 더한 계 열이 있어 다른 줄은 모두 맞고 이 줄만 어긋나는데, 이 칸을 value로 바꾸면 이 줄도 맞는가."""
    def adds(i, t, swap=None):
        row = [swap if k == c and swap is not None else _whole(grid[i][k][1]) for k in range(1, t + 1)]
        return len(row) > 2 and None not in row and sum(row[:-1]) == row[-1]
    return any(adds(r, t, value) and not adds(r, t) and all(adds(i, t) for i in rows)
               for t in range(c + 1, len(grid[r])) if any(TOTAL.fullmatch(re.sub(r"\s", "", grid[i][t][1])) for i in range(rows[0])))


def _sums(grid: list, across: bool, product_col: int | None = None) -> tuple[int, list[tuple[str, str, str, int | None]]]:
    """마지막 합계는 전체 합을 요구하고, 중간 합계는 직전 합계 뒤부터의 합도 인정한다. 어디부터 더할지 모르면 어떻게 더해도 어긋날 때만 말하고 맞는 값은 비운다.
    옆으로 더한 표(across)는 "단가, 수량, 계"처럼 곱한 것일 수 있어, 다른 줄에서 더한 것이 맞을 때만 말한다.
    아래로 더한 표에서 합계가 위 칸들의 크기를 넘지 않으면 같은 사람이나 평균, 누적일 수 있어, 금액이거나 그 열에서 더한 것이 확실한 소계가 있을 때만 말한다."""
    if not across:
        return _tally(grid, False, product_col, _starts(grid))
    grid = [list(column) for column in zip(*grid[_top(grid):])]
    starts = _starts(grid)
    found = _tally(grid, True, product_col, starts)
    if len(found[1]) * 2 >= found[0]:  # "학년, 반, 남, 여, 계"처럼 앞의 몇 열이 번호인 표. 그 뒤부터 더한 것이 줄의 절반 넘게 맞으면 거기가 자료의 시작이다
        for start in range(2, len(grid) - 2):
            if len((made := _tally(grid, True, product_col, [start]))[1]) * 2 < made[0]:
                # 합계 줄이 첫 칸까지 더해 맞으면 앞의 열도 자료다. 번호는 합계 줄에서 비어 있다
                bottom = {row[c][0] for c in range(len(grid[0])) if _total([row[c] for row in grid]) for row in grid}
                if not bottom & ({w[0] for w in made[1]} - {w[0] for w in found[1]}):
                    found, starts = made, [start]
                break
    if len(found[1]) == found[0]:
        return 0, []
    for r in range(starts[0], len(grid) - 1):  # 감점처럼 빼는 열. 그 열을 뺐을 때 어긋나는 줄이 줄면 표가 그렇게 셈한 것이다
        if found[1] and not _total(grid[r]):
            count, wrong = _tally([*grid[:r], [(spot, f"-{text}" if _whole(text) else text) for spot, text in grid[r]], *grid[r + 1:]], True, product_col, starts)
            if count >= found[0] and len(wrong) < len(found[1]):
                found = count, [(spot, text, why.replace("더하면", "더하고 빼면").replace("더한", "더하고 뺀"), value) for spot, text, why, value in wrong]
    return found


def _tally(grid: list, across: bool, product_col: int | None, starts: list[int]) -> tuple[int, list[tuple[str, str, str, int | None]]]:
    """starts의 줄부터 더해 (본 합계의 수, 어긋난 것)을 준다."""
    total = [_total(row) for row in grid]
    sum_rows = [r for r, label in enumerate(total) if label and not (across and r == product_col)]
    right, wrong, added = 0, [], set()  # added: 더한 것이 확실한 소계가 있는 열
    for r in sum_rows:
        for c, (spot, text) in enumerate(grid[r]):
            above = [(k, _whole(grid[k][c][1]), grid[k][c][1]) for k in range(starts[0], r)]
            if not c or (mine := _whole(text)) is None or any(t.startswith("=") or t in ("계산 불가", "←", "↑") for _, _, t in above):  # 계산하지 못한 수식, 합친 칸
                continue
            while above and above[0][1] is None:
                above.pop(0)
            if len(above) < 2 or any(n is None and t for _, n, t in above):  # 글이 섞인 열은 더한 것이 아니다
                continue
            sums, every, clear = [], [], False
            for part in filter(None, ([a for a in above if a[0] >= start] for start in starts)):
                near = []
                clear |= _one_unit([t for k, n, t in part if n is not None and not total[k]], text)
                for k, n, _ in reversed(part):
                    if total[k]:
                        break
                    near.append(n or 0)
                every.append(sum(n or 0 for k, n, _ in part if not total[k]))
                sums.append(sum(near) if (total[r] == "소계" or r < sum_rows[-1]) and near else every[-1])
            rows = [k for k, n, _ in above if n is not None and not total[k]]
            size, expected = [_whole(grid[k][c][1]) for k in rows], sums[0]
            within = bool(size) and min(size) <= mine <= max(size)
            if mine in sums + every:
                right += 1
                added |= set() if within else {c}
            elif not across and mine == len(size) and all(a < b for a, b in zip(size, size[1:])):
                continue  # 번호나 학번 아래에 적은 사람 수
            elif clear and not (within and not across and c not in added and not _fits_across(grid, r, c, expected, rows) and not (text.endswith("원") if product_col is None else c == product_col)
                      or mine == 100 and _rounded(grid, r, c, rows, expected - 100)):
                wrong.append((spot, text, f"{'왼쪽' if across else '위'} 칸을 더하면 {expected:,}입니다.", expected) if len({*sums}) == 1 else
                             (spot, text, f"{'왼쪽' if across else '위'} 칸을 더한 값과 다릅니다.", None))
    return right + len(wrong), wrong


def _adds_other_way(grid: list, spot: str) -> bool:
    """이 칸이 든 다른 방향의 합계가 맞는가. 맞으면 틀린 것은 이 칸이 아니라 함께 더한 다른 칸이라, 이 칸을 고치라고 하지 않는다."""
    r, c = next((r, c) for r, row in enumerate(grid) for c, (at, _) in enumerate(row) if at == spot)
    first = _starts(grid)[-1]
    for t in (t for t in range(max(r, first), len(grid)) if _total(grid[t])):
        rows = [i for i in range(first, t) if not _total(grid[i])]
        numbers = [_whole(grid[i][c][1]) for i in (*rows, t)]
        if len(rows) > 1 and r in (*rows, t) and None not in numbers and sum(numbers[:-1]) == numbers[-1]:
            return True
    return False


def _label(text: str) -> str:
    made = re.sub(r"[\W_]+", "", FACT.sub("\0", text)).replace("\0", "#")
    return made if len(re.findall(r"[가-힣]", made)) >= 2 else ""


def _lines(path: str, seen: dict[str, str], grids: list) -> dict[str, tuple[str, str, tuple, dict]]:
    """이름표마다 (자리, 적힌 글, 값, 줄의 글). 줄의 글은 첫 칸이 수뿐인 줄에만 열 머리마다 적는다. 추리거나 다시 줄 세우면 다른 줄에 같은 순번이 붙어, 같은 줄인지 이것으로 가른다(_other_row). 숫자만 든 표 칸은 줄 머리와 열 머리가 이름표다. 한 파일에서 같은 이름표에 값이 둘이면 무엇인지 몰라 뺀다."""
    found: dict[str, tuple | None] = {}
    def put(label, spot, shown, values, texts={}):
        if label and values:
            found[label] = (spot, shown, values, texts) if label not in found or found[label] and found[label][2] == values else None
    inside = set()
    for grid in grids:
        # 표 맨 위에 제목 줄(한 칸만 채웠거나 옆으로 합친 줄)이 있으면 열 머리는 그 아래, 칸이 둘 넘게 찬 첫 줄이다.
        # 한 칸만 찬 첫 줄이 제목인지 왼쪽 위가 빈 표의 열 머리인지는 가르지 않고, 두 줄을 모두 열 머리로 삼아 이름표를 둘 다 만든다.
        tops = sorted({0, _top(grid)})
        for r, row in enumerate(grid):
            texts = {_label(grid[top][c][1]): re.sub(r"\s", "", t) for top in tops if r > top for c, (_, t) in enumerate(row) if _label(grid[top][c][1]) and re.search(r"[A-Za-z가-힣]{2}", t) and not facts(t)} if re.fullmatch(r"\d+\.?", row[0][1]) else {}
            for c, (spot, shown) in enumerate(row):
                inside.add(spot)
                heads = ["|".join(_label(t) or re.sub(r"\W+", "", t) for t in (row[0][1] if c else "", grid[top][c][1] if r > top else "")) for top in tops]
                if (n := _whole(shown)) is not None and r and c:
                    for top, head in zip(tops, heads):
                        if r > top and len(re.findall(r"[가-힣]", head)) >= 2:
                            put(head, spot, shown, (("", str(n)),), texts)
                elif shown:
                    put(_label(shown) and f"{heads[0]}|{_label(shown)}", spot, shown, tuple(fact[:2] for fact in facts(shown)), texts)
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


def _other_row(a: dict, b: dict) -> bool:
    """순번이 같아도 이름처럼 같은 열에 적은 글이 다르면 같은 줄인지 알 수 없다."""
    return any(a[head] != b[head] for head in a.keys() & b.keys())


def _apart(mine: dict, theirs: dict) -> set[str]:
    """두 문서가 다른 반이나 다른 시험의 것이라 견줄 수 없는 표 칸의 이름표. 함께 가진 칸이 표 전체나 그 열에서 절반 넘게 다르면 같은 것을 적은 표로 보지 않는다.
    합계는 다른 칸을 따라 달라지므로 세지 않는다. 함께 가진 칸이 하나뿐이면 같은 것을 적은 칸으로 보고, 그 합계만 견주지 않는다."""
    cells = {label: _differs(line[2], theirs[label][2]) for label, line in mine.items() if label in theirs and not line[2][0][0] and not _other_row(line[3], theirs[label][3])}
    column = lambda label: label.rsplit("|", 1)[-1]
    marks, columns = [], {column(label): [] for label in cells}
    for label, differs in cells.items():
        if not _totals(label):
            marks.append(differs)
            columns[column(label)].append(differs)
    if len(marks) == 1:
        return {label for label in cells if _totals(label)}
    most = lambda marks: sum(marks) * 2 > len(marks) or not marks
    return {label for label in cells if most(marks) or len(columns[column(label)]) > 1 and most(columns[column(label)])}


def _totals(label: str) -> bool:
    return any(TOTAL.fullmatch(part) for part in label.split("|"))


def _gathered(label: str, values: tuple, others: list[dict]) -> bool:
    """여러 표를 하나로 모은 합계인가. 다른 문서들에 적힌 같은 이름표의 합계를 더한 값과 같다."""
    parts = [has[label][2] for has in others if label in has]
    return _totals(label) and len(parts) > 1 and all(len(p) == 1 and p[0][0] == values[0][0] and p[0][1].isdigit() for p in (values, *parts)) and sum(int(p[0][1]) for p in parts) == int(values[0][1])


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
    return f" {'받은 자료의 파일 수정일은 ' + day(theirs) + '이고, 이 문서는 ' + day(mine) + '에' if given else '그 문서는 ' + day(theirs) + '에, 이 문서는 ' + day(mine) + '에'} 마지막으로 바뀌었습니다."


def verify(docs: dict[str, str], sources: dict[str, str], before: dict[str, str | list[str]], said: dict[str, str], year: int, dated: dict = {}, origin: dict[str, str] = {}, extra_sources: dict[str, dict] = {}, today: date | None = None) -> dict:
    """docs는 결과 문서의 최신 판, sources는 받은 자료 가운데 바로 읽을 수 있는 것, before는 앞선 판(여럿이면 옛것부터), said는 파일이 아닌 결과(기안문)다. {이름: 파일 또는 글}.
    origin은 받은 문서를 고쳐 만든 문서가 시작한 자료다. 다른 값은 시켜서 바꾼 것이라 견주지 않는다.
    extra_sources는 그 밖의 받은 자료로, 원래 이름마다 path 또는 text와 사진에서 읽었는지(ocr)를 받는다."""
    looked, out, skipped = {"요일": 0, "합계": 0, "같은 줄": 0, "산출식": 0}, [], []
    formulas = {name: set() for name in docs}
    def read(name, path, found=None):
        titles = []
        texts = look(path, sheet_names=titles, formulas=found)
        return texts, _grids(path, texts, name, titles, skipped)

    seen, lines, broken = {}, {}, []
    for name, path in docs.items():
        try:
            texts, grids = read(name, path, formulas[name])
        except OSError:  # 다른 프로그램이 잡고 있으면 앱이 잠시 뒤 다시 한다
            raise
        except Exception:  # 깨진 문서 하나 때문에 나머지 문서까지 못 보지 않는다
            broken.append(name)
            continue
        seen[name], lines[name] = texts, _lines(path, texts, grids)
        years = sorted({int(y) for text in seen[name].values() for y in YEAR.findall(text)})
        # 내년 문서를 올해 만들 때는 올해 날짜도 적는다("2027학년도 예비소집 계획"의 12. 29.). 앞 해를 늘 넣지는 않는다. 작년 문서에서 고치지 않은 요일을 놓친다
        years = sorted({*years, *(y + 1 for y in years), *([year] if year + 1 in years else [])}) or [year, year + 1]
        now = None if any(re.search(r"20\d\d\s*학년도", text) for text in seen[name].values()) else today  # 2월에 적은 "12/18(금)"은 두 달 전이다. 학년도를 적은 계획은 그 학년도의 날짜로만 본다
        for spot, shown in seen[name].items():
            looked["요일"] += len(_dates(shown))
            if why := _days(shown, years, now):
                out.append({"kind": "요일", "name": name, "spot": spot, "shown": shown, "why": why})
        for grid in grids:
            columns = _product_columns(grid)
            checks = [("합계", _sums(grid, across, columns[3] if columns else None)) for across in (False, True)]
            if columns:
                checks.append(("산출식", _products(grid, columns)))
            for (_, (_, wrong)), other in zip(checks, ([list(column) for column in zip(*grid[_top(grid):])], grid)):
                wrong[:] = [(spot, shown, why, None if value is not None and _adds_other_way(other, spot) else value) for spot, shown, why, value in wrong]
            for kind, (count, wrong) in checks:
                looked[kind] += count
                out += [{"kind": kind, "name": name, "spot": spot, "shown": shown, "why": why,
                         **({} if value is None else {"suggest": _suggest_number(shown, value)})} for spot, shown, why, value in wrong]
    docs = {name: path for name, path in docs.items() if name not in broken}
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
    past = {}  # 앞선 판의 이름표와 값. 자료와 다른 곳이 있을 때만 읽는다
    def changed(name, label, theirs, texts):
        """앞선 판에서는 자료와 같던 값인지. 그러면 자료를 넣은 뒤에 시켜서 바꾼 것이라, 옛 값으로 되돌리기를 권하지 않는다."""
        for path in [before[name]] if isinstance(before.get(name), str) else before.get(name, []):
            if path not in past:
                try:
                    titles = []
                    shown_then = look(path, sheet_names=titles)
                    past[path] = _lines(path, shown_then, _grids(path, shown_then, name, titles, []))  # 앞 판에서 뺀 시트는 알리지 않는다
                except Exception:  # 열지 못한 앞 판은 없는 것으로 본다
                    past[path] = {}
            if label in past[path] and not _differs(past[path][label][2], theirs) and not _other_row(texts, past[path][label][3]):
                return True
        return False
    for n, (name, path) in enumerate(docs.items()):
        others = [(other, has, True) for other, has in basis.items() if other != origin.get(name)] + [(other, has, False) for other, has in list(lines.items())[n + 1:]]  # 문서끼리는 한 번만 견준다. 자료와 문서는 이름이 같을 수 있다
        apart = {(other, given): _apart(lines[name], has) for other, has, given in others}
        made = [has for other, has in lines.items() if other != name]
        met = set()  # 열 머리 후보가 둘인 표는 같은 칸이 두 이름표로 짝지어질 수 있다. 한 번만 본다
        for label, (spot, shown, values, texts) in lines[name].items():
            gathered = {True: _gathered(label, values, [has for _, has, given in others if given]), False: _gathered(label, values, made)}
            for other, has, given in others:
                strange = label in apart[other, given]
                if strange and not given or gathered[given]:
                    continue
                if label in has and (spot, other, given) not in met and not _other_row(texts, has[label][3]):
                    met.add((spot, other, given))
                    looked["같은 줄"] += 1
                    _, other_shown, other_values, _ = has[label]
                    if _differs(values, other_values):
                        ocr = given and bool(extra_sources.get(other, {}).get("ocr"))
                        revised = given and changed(name, label, other_values, has[label][3])
                        why = f"{'받은 자료 ' if given else ''}\"{other}\"에는 \"{other_shown}\" 값이 적혀 있습니다.{_dated(dated, name, other, given)} {'앞 버전에서는 자료와 같았고 그 뒤에 고친 값입니다. 고치려던 값이 맞는지' if revised else '어느 쪽이 맞는지'} 확인해 주세요."
                        if ocr:
                            why += " (사진에서 읽은 글이라 틀리게 읽었을 수 있습니다)"
                        item = {"kind": "같은 줄", "name": name, "spot": spot, "shown": shown, "why": why,
                                "source": {"name": other, "text": other_shown, "ocr": ocr}, **({"given": True} if given else {})}
                        # 다른 문서의 합계로 맞추면 다시 셈한 합계가 틀린 옛 합계로 돌아간다. 합계는 그 줄들이 정하는 값이라 옮겨 적기를 권하지 않는다
                        if not strange and not revised and not _totals(label) and (suggestion := _suggest_line(shown, values, other_shown, other_values)):
                            item["suggest"] = suggestion
                        out.append(item)
    # 고친 값의 옛값이 다른 문서에 남았는지. 되돌릴 때 쓰는 견주기를 그대로 쓴다. 고친 뒤에 딴 곳을 더 고쳐도 남도록 앞선 판을 모두 본다.
    # 함께 고친 문서 하나만 되돌리면 두 문서가 서로를 옛값이라고 한다. 나중에 바뀐 문서부터 보고 뒤집힌 짝은 다시 말하지 않는다.
    pairs = set()
    for name in sorted(docs, key=lambda name: dated.get("docs", {}).get(name, ""), reverse=True):
        if before.get(name):
            rest, told = {other: file for other, file in docs.items() if other != name}, set()
            for d in differ(before[name], docs[name], rest, said):
                left = [other for other in d["names"] if (other, d["theirs"]) not in told and (other, d["theirs"], name, d["mine"]) not in pairs]  # 같은 옛값은 최근에 고친 것 하나만
                told |= {(other, d["theirs"]) for other in left}
                pairs |= {(name, d["mine"], other, d["theirs"]) for other in left}
                out += [{"kind": "옛값", "name": other, "spot": _where(seen.get(other, {}), d["theirs"]), "shown": d["theirs"],
                         "why": f"\"{name}\"에서는 {d['mine']}입니다. {d['theirs']}에서 바뀌었습니다."} for other in left]
    for item in out:
        if item["spot"] in formulas.get(item["name"], ()):  # 값을 적으면 수식이 없어진다. 고칠 곳은 계산에 쓴 칸이다
            item.pop("suggest", None)
            if item["kind"] in ("합계", "산출식"):
                item["why"] += " 수식 칸입니다. 계산에 쓴 칸에 글로 들어간 숫자가 있는지 봐 주세요."
    result = {"list": out, "looked": looked, "skipped": skipped}
    if broken:
        result["broken"] = broken
    if extra_sources or unread:
        result["unread"] = unread
    return result
