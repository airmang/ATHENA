"""가려진 값이 있어야 하는 표 일. AI는 가명만 보므로 앱이 PC에서 원래 값으로 견준다.
파일은 가려진 채로 둔다. 기준 열의 원래 값은 견주는 동안 메모리에만 있고, 파일에는 줄의 차례와 학년·반만 남는다.
줄 세우기는 수식이나 메모가 얽힌 표면 제자리에서 하지 않고, 줄 세운 값을 새 시트에 적는다. 줄을 옮겨도 되는 수식인지 가려내려 하지 않는다."""
import io
import re
from datetime import date, time, timedelta
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.styles.numbers import is_date_format
from openpyxl.utils import get_column_letter
from openpyxl.utils.datetime import to_excel

import calc
import cells
import office
import privacy
import roster
import sheets
from edit import EditError


DAY = re.compile(r"(\d{4}|\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?![\d,])\s*[.일]?\s*")


def run(book_path: str, protect: bool, path: str, ask: dict) -> str:
    file, book = Path(path), privacy.Book(book_path)
    data = file.read_bytes()
    workbook = load_workbook(io.BytesIO(data))
    if ask.get("sheet") not in workbook.sheetnames:
        raise EditError(f"없는 시트입니다. 있는 시트: {', '.join(workbook.sheetnames)}")
    sheet, top = workbook[ask["sheet"]], int(ask.get("header_row") or 0)
    head, (row, groups) = top, _heads(sheet, top, top)
    own = {c for group in groups if {row[c] for c in group} & {*ask["columns"]} for c in group}
    # 아래로 합친 머리 칸이 있으면 머리글이 여러 줄이다. 머리 칸의 이름은 위아래를 이은 것이고 자료는 그 아래부터다
    if tall := [area for area in sheet.merged_cells.ranges if area.min_row <= head <= area.max_row and area.min_row < area.max_row and (not own or area.min_col in own)]:
        head, top = min(area.min_row for area in tall), max(area.max_row for area in tall)
        row, groups = _heads(sheet, head, top)
    # 아래로 합치지 않고 비워 두기도 한다. 옆으로 합친 머리 칸이 있고 합치지 않은 머리 칸의 바로 아래가 모두 비었으면 그 줄도 머리글이다. 기준 열만 비었으면 점수가 없는 학생이다
    elif (wide := {c for area in sheet.merged_cells.ranges if area.min_row == top and area.min_col in own for c in range(area.min_col, area.max_col + 1)}) and all(sheet.cell(top + 1, c).value in (None, "") for c in own if c not in wide or row[c] in ask["columns"]):
        top += 1
        row, groups = _heads(sheet, head, top)
    fits = [group for group in groups if set(ask["columns"]) <= {row[c] for c in group}]
    if len(fits) > 1:
        raise EditError(f"{top}줄에 '{', '.join(ask['columns'])}' 머리 칸이 있는 표가 둘 이상이라 어느 표인지 알 수 없습니다. 머리 칸 이름을 서로 다르게 고친 뒤 다시 불러 주세요.")
    span = next(iter(fits or [group for group in groups if ask["columns"][0] in {row[c] for c in group}]), [])
    names = [row[c] for c in span]
    missing = [name for name in ask["columns"] if name not in names]
    if missing:
        raise EditError(f"{top}줄의 이 표에 이런 머리 칸이 없습니다: {', '.join(missing)}. 그 줄의 머리 칸: {', '.join(names or row.values()) or '없음'}")
    if twice := [name for name in ask["columns"] if names.count(name) > 1]:
        raise EditError(f"{top}줄에 '{twice[0]}' 머리 칸이 둘 이상이라 어느 열인지 알 수 없습니다. 머리 칸 이름을 서로 다르게 고친 뒤 다시 불러 주세요.")
    heads = {name: c for c, name in zip(span, names) if name in ask["columns"]}
    first = heads[ask["columns"][0]]
    last = top  # 표의 끝. 기준 열이 비는 줄 앞까지
    while last < sheet.max_row and sheet.cell(last + 1, first).value not in (None, ""):
        last += 1
    if ask.get("last_row"):
        if not top < int(ask["last_row"]) <= sheet.max_row:
            raise EditError("last_row가 표 밖입니다.")
        last = int(ask["last_row"])
    if last == top:
        raise EditError("머리 줄 아래에 줄이 없습니다.")
    numbers = {p["fake"]: int(p["real"]) for p in book.pairs if p.get("number") and p["real"].isdigit()} if protect else {}
    real = lambda v: v if not isinstance(v, str) else numbers[v.strip()] if v.strip() in numbers else book.unmask(v, False) if protect else v
    if ask["do"] == "split" and protect and any(isinstance(v := sheet.cell(row, first).value, str) and v.strip() != real(v) and book._fake.get(v.strip(), {}).get("kind") != "학번" for row in range(top + 1, last + 1)):
        raise EditError("학번 열이 아닙니다. 학번이 아닌 가려진 값은 나누지 않습니다.")
    line = lambda row: f"{row}줄 '{' | '.join(sheets.plain(v, sheet.cell(row, c).number_format) for c in span if (v := sheet.cell(row, c).value) not in (None, ''))[:40]}'"  # 어느 줄이 합계인지는 앱이 정하지 않고 AI가 보고 안다
    more = [r for r in range(last + 1, sheet.max_row + 1) if any(sheet.cell(r, c).value not in (None, "") for c in span)]
    if more and not ask.get("last_row"):  # 고치기 전에 묻는다. 고친 뒤에 알리면 빠진 줄이 남는다
        raise EditError(f"표가 {last}줄에서 끝났는지 알 수 없어 고치지 않았습니다. 그 아래 {more[0]}~{more[-1]}줄에도 값이 있습니다. last_row에 표의 마지막 자료 줄을 적어 다시 불러 주세요. 합계, 평균, 안내 줄은 빼고 셉니다. 지금 {line(last)}, {line(more[0])}입니다.")
    if ask["do"] == "sort" and (nameless := next((get_column_letter(c) for c in (span[0] - 1, span[-1] + 1) if c and any(sheet.cell(r, c).value not in (None, "") for r in range(top + 1, last + 1))), None)):
        raise EditError(f"표 옆 {nameless}열에 값이 있는데 {top}줄의 머리 칸이 비어 있습니다. 머리 칸을 채운 뒤 다시 불러 주세요.")
    made, told = _sort(data, workbook, sheet, heads, span, top, last, ask, real, names if head < top else None, line) if ask["do"] == "sort" else _split(data, workbook, sheet, heads, span, top, last, ask, real)
    try:
        office._put(made, file, data)
    except ValueError as error:
        raise EditError(str(error)) from error
    return told


def _heads(sheet, first: int, last: int) -> tuple[dict[int, str], list[list[int]]]:
    """머리 줄의 열마다 이름과, 이어진 열의 묶음. 합친 칸에 덮인 자리는 그 칸의 글이다. 표는 머리 칸이 이어진 데까지고, 빈 머리 칸 너머는 옆에 놓인 다른 표다."""
    covered = {(r, c): (area.min_row, area.min_col) for area in sheet.merged_cells.ranges for r in range(max(first, area.min_row), min(last, area.max_row) + 1) for c in range(area.min_col, area.max_col + 1)}
    row, groups = {}, []
    for c in range(1, sheet.max_column + 1) if 1 <= first <= sheet.max_row else ():
        values = [sheet.cell(*at).value for at in dict.fromkeys(covered.get((r, c), (r, c)) for r in range(first, last + 1))]
        if words := [str(v).strip() for v in values if v not in (None, "")]:
            row[c] = " ".join(words)
            groups[-1].append(c) if groups and groups[-1][-1] == c - 1 else groups.append([c])
    return row, groups


def _in_place(data, workbook, sheet, span, top: int, last: int, floats) -> str | None:
    """제자리에서 줄을 옮겨도 아무것도 어긋나지 않는 표인가. 아니면 까닭. 수식이 옮겨도 되는 것인지는 가려내지 않는다."""
    if formula := next((f"{other.title} 시트 {cell.coordinate}" for other in workbook.worksheets for row in other.iter_rows() for cell in row if cell.data_type == "f"), None):
        return f"이 파일에는 수식이 있습니다({formula})"
    if any(area.max_row > top and area.min_row <= last for area in sheet.merged_cells.ranges):
        return "줄 사이에 합친 칸이 있습니다"
    marks = [area for rule in sheet.conditional_formatting for area in rule.sqref.ranges] + [area for rule in sheet.data_validations.dataValidation for area in rule.sqref.ranges]
    if any(area.max_row > top and area.min_row <= last and not (area.min_row <= top + 1 and area.max_row >= last) for area in marks):
        return "일부 줄에만 걸린 조건부 서식이나 입력 제한이 있습니다"
    if sheet.defined_names or any(sheet.title in (name.attr_text or "") for name in workbook.defined_names.values()):
        return "이 파일에는 이름을 붙인 범위가 있습니다"
    for row in sheet.iter_rows(min_row=top + 1, max_row=last):
        for cell in row:
            if cell.comment or cell.hyperlink:
                return f"{cell.coordinate}에 메모나 링크가 붙어 있습니다"
            if cell.value not in (None, "") and cell.column not in span:
                return f"표 옆({cell.coordinate})에 다른 값이 있습니다"
    some = lambda first, end: first <= last and end > top and not (first <= top + 1 and end >= last)  # 줄 세울 줄의 일부에만 걸렸나
    if crossed := next((f"{first}~{end}줄" for first, end, left, right, _ in floats if first < end and some(first, end) and left <= span[-1] and right >= span[0]), None):
        return f"표 위에 여러 줄({crossed})에 걸친 그림이나 도형이 있어 어느 줄의 것인지 알 수 없습니다. 그림을 한 줄 안에 들게 줄이면 줄과 함께 옮깁니다"
    if any(tab == sheet.title and some(first, end) for tab, first, end in cells.charted(data)):
        return "일부 줄만 그린 차트가 있습니다"
    return None


def _misled(data, sheet, span, top: int, last: int, values: dict, real) -> list[str]:
    """가려진 값으로 셈해 원래 값으로 셈한 것과 결과가 다른 수식 열의 머리글. 원래 값으로 셈한 결과는 견주기만 하고 적지 않는다."""
    book, days, hidden = load_workbook(io.BytesIO(data)), {}, False
    for tab in book.worksheets:
        for cell in list(tab._cells.values()):
            if cell.data_type == "s" and (value := real(cell.value)) != cell.value:
                cell.value, hidden = value, True
                try:  # 날짜 칸이던 것은 날짜로 셈한다
                    if is_date_format(cell.number_format):
                        cell.value = to_excel(date.fromisoformat(value), book.epoch)
                        days[cell.value] = value
                except (TypeError, ValueError):
                    pass
    if not hidden:
        return []
    serial = lambda v: to_excel(v, book.epoch) if isinstance(v, date) else int(v) if isinstance(v, float) and v.is_integer() else v
    true = {ref: days.get(serial(v), serial(v)) for ref, v in calc.values(book).get(sheet.title, {}).items()}
    return [str(sheet.cell(top, c).value or get_column_letter(c)) for c in span if any((ref := f"{get_column_letter(c)}{row}") in values and str(real(serial(values[ref]))) != str(true[ref]) for row in range(top + 1, last + 1))]


def _sort(data, workbook, sheet, heads, span, top, last, ask, real, names, line):
    titles = [next((k for part in (name, str(name or "").split(" ")[-1]) if roster.NAME.fullmatch(k := roster._key(part)) or roster.NUMBER.fullmatch(k)), "") for name in names or [sheet.cell(top, c).value for c in span]]  # 두 줄 머리글을 이은 "학생 정보 이름"은 끝 낱말로 본다
    who = {span[0], *(c for c, key in zip(span, titles) if key)}  # 첫 칸이 윗줄과 다르게 차 있으면('좌석 | 이름'의 빈 자리) 딸린 줄이 아니다
    under = {(r, c) for area in sheet.merged_cells.ranges for r in range(area.min_row + 1, area.max_row + 1) for c in range(area.min_col, area.max_col + 1)}
    empty = lambda r, c: sheet.cell(r, c).value in (None, "") and (r, c) not in under
    if any(titles) and (bare := next((r for r in range(top + 2, last + 1) if all(empty(r, c) or c == span[0] and sheet.cell(r, c).value == sheet.cell(r - 1, c).value for c in who) and not all(empty(r, c) for c in span)), None)):
        raise EditError(f"{line(bare)}에 이름과 학번이 비어 있어, 줄을 옮기면 누구의 것인지 알 수 없게 됩니다. 윗줄 학생에 딸린 줄이면 이름과 학번을 채운 뒤 다시 불러 주세요.")
    values = sheets.values(data, workbook)[0].get(sheet.title, {})

    joined = {f"{get_column_letter(area.min_col)}{r}": f"{get_column_letter(area.min_col)}{area.min_row}" for area in sheet.merged_cells.ranges if area.min_row > top for r in range(area.min_row, area.max_row + 1)}

    def seen(ref):  # 칸에 보이는 값. 수식은 계산한 값, 아래로 합친 칸은 그 칸에 적힌 값
        ref = joined.get(ref, ref)
        if sheet[ref].data_type != "f":
            return sheet[ref].value
        if values.get(ref) is None:
            raise EditError(f"{ref}의 수식을 계산하지 못해 줄 세우지 못합니다.")
        return values[ref]

    if ask.get("to_sheet") and (wrong := _misled(data, sheet, span, top, last, values, real)):
        raise EditError(f"{', '.join(wrong)} 열의 수식은 가려진 값으로 셈해서 틀린 값이 나옵니다. 줄 세우지 않았습니다. 그 열을 뺀 표를 따로 만들어 줄 세우고, 뺀 것을 교사에게 알리세요. 학번에서 뽑은 학년과 반이면 sheet_split_id로 값을 넣을 수 있습니다.")

    def key(row, name):  # 숫자, 글, 빈칸
        value = real(seen(f"{get_column_letter(heads[name])}{row}"))
        value = to_excel(value) if isinstance(value, (time, timedelta)) else privacy.day(value)  # 걸린 시간은 26:30이 3:00보다 크다
        if isinstance(value, str) and (found := DAY.match(value.strip())):  # 날짜 칸과 "2010. 3. 5.", "10년 3월 5일"은 적은 꼴이 달라도 날짜로 견준다
            year = int(found[1]) + (0 if len(found[1]) == 4 else 2000 if int(found[1]) < 30 else 1900)
            value = f"{year}-{found[2]}-{found[3]} {value.strip()[found.end():]}"
            days[name].add(row)
        if isinstance(value, str):  # "오후 12:40"은 "오후 1:20"보다 앞이다
            value = re.sub(r"(오전|오후)\s*(\d{1,2})(?=\s*[:시])", lambda m: str(int(m[2]) % 12 + 12 * (m[1] == "오후")), value)
        if isinstance(value, str) and re.fullmatch(r"-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?", value.strip()):
            value = float(value.replace(",", "")) if "." in value else int(value.replace(",", ""))
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return 0, value, []
        # 글 속의 수는 수로 견준다(2반이 10반 앞). 나누면 글과 수가 번갈아 나온다. 맨 앞의 수는 단위가 붙은 값이라 부호와 소수까지 본다(-5,000원, 90.25점). "3.10." 같은 날짜는 소수가 아니다
        number = r"(?:\d{1,3}(?:,\d{3})+|\d+)"
        return (2, 0, []) if value in (None, "") else (1, 0, [float(part.replace(",", "")) if n % 2 else part for n, part in enumerate(re.split(rf"(^-?{number}\.\d+(?=[가-힣a-zA-Z%℃])|^-?{number}|{number})", str(value).strip()))])
    days = {name: set() for name in ask["columns"]}  # 날짜로 읽은 줄
    order, down = list(range(top + 1, last + 1)), bool(ask.get("descending"))
    for name in reversed(ask["columns"]):  # 뒤 기준부터 차례로 세우면 앞 기준이 같은 줄끼리 뒤 기준의 차례가 남는다
        keys = {row: key(row, name) for row in order}
        order.sort(key=lambda row: keys[row][1:], reverse=down)
        order.sort(key=lambda row: keys[row][0])  # 큰 것부터 세워도 '결시' 같은 글과 빈칸은 숫자 뒤에 둔다
    odd = {name: n for name, rows in days.items() if rows and (n := sum(row not in rows and seen(f"{get_column_letter(heads[name])}{row}") not in (None, "") for row in order))}
    unread = "".join(f" '{name}' 열의 {n}칸은 날짜로 읽지 못해 날짜와 섞어 견주지 못했습니다. 교사에게 알리세요." for name, n in odd.items())
    how = f"{', '.join(ask['columns'])} {'큰' if down else '작은'} 것부터"
    ends = lambda first: f" 세운 줄은 원래 {line(top + 1)}부터 {line(last)}까지이고, 그 끝 줄은 지금 {first + order.index(last)}줄에 있습니다. 끝 줄이 합계나 평균이면 표에 섞인 것이니 바로잡으세요."
    floats = [spot for spot in cells.floats(data, sheet.title)[2] if spot[0] <= last and spot[1] > top]
    if not ask.get("to_sheet"):
        if why := _in_place(data, workbook, sheet, span, top, last, floats):
            raise EditError(f"{why}. 제자리에서 줄을 옮기면 값이 어긋날 수 있어 옮기지 않았습니다. to_sheet에 새 시트 이름을 적어 다시 부르면 이 표는 그대로 두고, 줄 세운 값을 새 시트에 만듭니다. ")
        return cells.reorder(data, sheet.title, top + 1, order), f"{sheet.title} 시트의 {top + 1}~{last}줄({last - top}줄)을 {how} 줄 세웠습니다. 가려진 값은 원래 값으로 견줬습니다." + unread + (
            f" 한 줄 안에 얹은 그림이나 도형 {moved}개도 그 줄과 함께 옮겼습니다." if (moved := sum(a == b for a, b, *_ in floats)) else "") + (
            f" 여러 줄에 걸친 그림, 도형, 차트 {still}개는 제자리에 두었습니다." if (still := len(floats) - moved) else "") + ends(top + 1)
    plain = lambda v: to_excel(v, workbook.epoch) if isinstance(v, (date, time, timedelta)) else int(v) if isinstance(v, float) and v.is_integer() else v
    edits = {}
    for at, row in enumerate([top, *order], 1):  # 머리 줄과 줄 세운 줄을 보이는 값으로 옮겨 적는다. 수식은 가져가지 않는다
        for n, column in enumerate(span, 1):
            ref = f"{get_column_letter(column)}{row}"
            if (value := names[n - 1] if names and at == 1 else plain(seen(ref))) not in (None, ""):  # 여러 줄이던 머리글은 한 줄로 잇는다
                edits[f"{get_column_letter(n)}{at}"] = cells.Constant(value, "s", sheet[joined.get(ref, ref)].number_format)  # 날짜, 001, %, 쉼표처럼 보이던 모양도 가져간다
    looks = {c: (d.width, d.hidden) for d in sheet.column_dimensions.values() for c in range(d.min or 0, (d.max or 0) + 1)}
    buried = sum(bool(sheet.row_dimensions[row].hidden) for row in order)
    return cells.patch(cells.add_sheet(data, ask["to_sheet"], [looks.get(c, (13, False)) for c in span]), {ask["to_sheet"]: edits}, lambda value: False), (
        f"{ask['to_sheet']} 시트를 새로 만들어 {sheet.title} 시트의 {top + 1}~{last}줄({last - top}줄)을 {how} 줄 세운 값을 적었습니다(1줄이 머리 줄). 가려진 값은 원래 값으로 견줬습니다." + unread + " "
        "수식은 계산한 값으로 옮겼으므로, 원래 표를 고치면 이 시트는 다시 만들어야 합니다."
        + (f" 원래 표에서 숨긴 {buried}줄도 새 시트에서는 보입니다. 교사에게 알리세요." if buried else "")
        + (f" 원래 표의 줄에 얹은 그림, 도형, 차트 {len(floats)}개는 새 시트에 가져오지 않았습니다. 교사에게 알리세요." if floats else "") + ends(2))


def _split(data, workbook, sheet, heads, span, top, last, ask, real):
    column, digits = heads[ask["columns"][0]], [int(n) for n in ask.get("digits") or []]
    ids = {row: re.sub(r"\.0$", "", str(value).strip()) for row in range(top + 1, last + 1) if (value := real(sheet.cell(row, column).value)) not in (None, "")}
    if odd := next((row for row, v in ids.items() if not v.isdigit()), None):
        raise EditError(f"{odd}줄의 '{ask['columns'][0]}' 칸이 숫자가 아니어서 나누지 못했습니다. 합계나 안내 줄이면 last_row에 마지막 자료 줄을 적어 다시 불러 주세요. 학번이면 교사에게 학번을 어떻게 적는지 물어 주세요.")
    if not ids or len({len(v) for v in ids.values()}) != 1:
        raise EditError("학번이 비었거나 자릿수가 서로 달라 나누지 못했습니다. 교사에게 학번을 어떻게 적는지 물어 주세요.")
    size = len(next(iter(ids.values())))
    if not digits:
        if size != 5:
            raise EditError(f"학번이 {size}자리입니다. 학년, 반, 번호가 몇 자리씩인지 교사에게 물어 digits에 [학년, 반, 번호] 자릿수를 넣어 다시 불러 주세요.")
        digits = [1, 2, 2]
    if len(digits) != 3 or sum(digits) != size or min(digits) < 1 or max(digits[:2]) > 2:
        raise EditError("digits는 [학년, 반, 번호]의 자릿수이고 더하면 학번의 자릿수여야 합니다. 학년과 반은 두 자리까지입니다.")
    at = span[-1] + 1
    while any(area.min_col <= at + 1 and area.max_col >= at and area.max_row >= top and area.min_row <= last for area in sheet.merged_cells.ranges) or any(sheet.cell(row, at).value is not None or sheet.cell(row, at + 1).value is not None for row in range(top, last + 1)):
        at += 1
    grade, room = (lambda v: int(v[:digits[0]])), (lambda v: int(v[digits[0]:digits[0] + digits[1]]))
    edits = {f"{get_column_letter(at)}{top}": "학년", f"{get_column_letter(at + 1)}{top}": "반"}
    for row, value in ids.items():
        edits[f"{get_column_letter(at)}{row}"], edits[f"{get_column_letter(at + 1)}{row}"] = grade(value), room(value)
    empty = last - top - len(ids)
    return cells.patch(data, {sheet.title: edits}), (
        f"{sheet.title} 시트의 {get_column_letter(at)}열에 학년, {get_column_letter(at + 1)}열에 반을 넣었습니다({top + 1}~{last}줄). "
        f"학년: {', '.join(map(str, sorted(set(map(grade, ids.values())))))}. 학년-반: {', '.join(f'{g}-{c}' for g, c in sorted({(grade(v), room(v)) for v in ids.values()}))}."
        + (f" 학번이 빈 {empty}줄은 넣지 못했습니다." if empty else ""))
