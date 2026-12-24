"""가려진 값이 있어야 하는 표 일. AI는 가명만 보므로 앱이 PC에서 원래 값으로 견준다.
파일은 가려진 채로 둔다. 기준 열의 원래 값은 견주는 동안 메모리에만 있고, 파일에는 줄의 차례와 학년·반만 남는다.
줄 세우기는 수식이나 메모가 얽힌 표면 제자리에서 하지 않고, 줄 세운 값을 새 시트에 적는다. 줄을 옮겨도 되는 수식인지 가려내려 하지 않는다."""
import io
import re
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

import cells
import office
import privacy
import sheets
from edit import EditError


def run(book_path: str, protect: bool, path: str, ask: dict) -> str:
    file, book = Path(path), privacy.Book(book_path)
    data = file.read_bytes()
    workbook = load_workbook(io.BytesIO(data))
    if ask.get("sheet") not in workbook.sheetnames:
        raise EditError(f"없는 시트입니다. 있는 시트: {', '.join(workbook.sheetnames)}")
    sheet, top = workbook[ask["sheet"]], int(ask.get("header_row") or 0)
    row = {cell.column: str(cell.value).strip() for cell in sheet[top] if cell.value not in (None, "")} if 1 <= top <= sheet.max_row else {}
    groups = []  # 표는 머리 칸이 이어진 데까지. 빈 머리 칸 너머는 옆에 놓인 다른 표다
    for c in sorted(row):
        groups[-1].append(c) if groups and groups[-1][-1] == c - 1 else groups.append([c])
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
    more = [r for r in range(last + 1, sheet.max_row + 1) if any(sheet.cell(r, c).value not in (None, "") for c in span)]
    if more and not ask.get("last_row"):  # 고치기 전에 묻는다. 고친 뒤에 알리면 빠진 줄이 남는다
        raise EditError(f"표가 {last}줄에서 끝났는지 알 수 없어 고치지 않았습니다. 그 아래 {more[0]}~{more[-1]}줄에도 값이 있습니다. last_row에 표의 마지막 자료 줄을 적어 다시 불러 주세요(합계나 안내 줄이면 {last}).")
    if ask["do"] == "sort" and (nameless := next((get_column_letter(c) for c in (span[0] - 1, span[-1] + 1) if c and any(sheet.cell(r, c).value not in (None, "") for r in range(top + 1, last + 1))), None)):
        raise EditError(f"표 옆 {nameless}열에 값이 있는데 {top}줄의 머리 칸이 비어 있습니다. 머리 칸을 채운 뒤 다시 불러 주세요.")
    made, told = (_sort if ask["do"] == "sort" else _split)(data, workbook, sheet, heads, span, top, last, ask, real)
    try:
        office._put(made, file, data)
    except ValueError as error:
        raise EditError(str(error)) from error
    return told


def _in_place(workbook, sheet, span, top: int, last: int) -> str | None:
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
    return None


def _sort(data, workbook, sheet, heads, span, top, last, ask, real):
    values = sheets.values(data, workbook)[0].get(sheet.title, {})

    def seen(ref):  # 칸에 보이는 값. 수식은 계산한 값
        if sheet[ref].data_type != "f":
            return sheet[ref].value
        if values.get(ref) is None:
            raise EditError(f"{ref}의 수식을 계산하지 못해 줄 세우지 못합니다.")
        return values[ref]

    def key(row, name):  # 숫자, 글, 빈칸
        value = privacy.day(real(seen(f"{get_column_letter(heads[name])}{row}")))
        if isinstance(value, str) and re.fullmatch(r"-?\d+(?:\.\d+)?", value.strip()):
            value = float(value) if "." in value else int(value)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return 0, value, ""
        return (2, 0, "") if value in (None, "") else (1, 0, str(value))
    order, down = list(range(top + 1, last + 1)), bool(ask.get("descending"))
    for name in reversed(ask["columns"]):  # 뒤 기준부터 차례로 세우면 앞 기준이 같은 줄끼리 뒤 기준의 차례가 남는다
        keys = {row: key(row, name) for row in order}
        order.sort(key=lambda row: keys[row][1:], reverse=down)
        order.sort(key=lambda row: keys[row][0])  # 큰 것부터 세워도 '결시' 같은 글과 빈칸은 숫자 뒤에 둔다
    how = f"{', '.join(ask['columns'])} {'큰' if down else '작은'} 것부터"
    if not ask.get("to_sheet"):
        if why := _in_place(workbook, sheet, span, top, last):
            raise EditError(f"{why}. 제자리에서 줄을 옮기면 값이 어긋날 수 있어 옮기지 않았습니다. to_sheet에 새 시트 이름을 적어 다시 부르면 이 표는 그대로 두고, 줄 세운 값을 새 시트에 만듭니다. ")
        return cells.reorder(data, sheet.title, top + 1, order), f"{sheet.title} 시트의 {top + 1}~{last}줄({last - top}줄)을 {how} 줄 세웠습니다. 가려진 값은 원래 값으로 견줬습니다."
    plain = lambda v: int(v) if isinstance(v, float) and v.is_integer() else privacy.day(v)
    edits = {}
    for at, row in enumerate([top, *order], 1):  # 머리 줄과 줄 세운 줄을 보이는 값으로 옮겨 적는다. 수식은 가져가지 않는다
        for n, column in enumerate(span, 1):
            if (value := plain(seen(f"{get_column_letter(column)}{row}"))) not in (None, ""):
                edits[f"{get_column_letter(n)}{at}"] = "'" + value if isinstance(value, str) and value.startswith("=") else value
    return cells.patch(cells.add_sheet(data, ask["to_sheet"]), {ask["to_sheet"]: edits}, lambda value: False), (
        f"{ask['to_sheet']} 시트를 새로 만들어 {sheet.title} 시트의 {top + 1}~{last}줄({last - top}줄)을 {how} 줄 세운 값을 적었습니다(1줄이 머리 줄). 가려진 값은 원래 값으로 견줬습니다. "
        "수식은 계산한 값으로 옮겼으므로, 원래 표를 고치면 이 시트는 다시 만들어야 합니다.")


def _split(data, workbook, sheet, heads, span, top, last, ask, real):
    column, digits = heads[ask["columns"][0]], [int(n) for n in ask.get("digits") or []]
    ids = {row: re.sub(r"\.0$", "", str(value).strip()) for row in range(top + 1, last + 1) if (value := real(sheet.cell(row, column).value)) not in (None, "")}
    if not ids or not all(v.isdigit() for v in ids.values()) or len({len(v) for v in ids.values()}) != 1:
        raise EditError("학번이 숫자가 아니거나 자릿수가 서로 달라 나누지 못했습니다. 교사에게 학번을 어떻게 적는지 물어 주세요.")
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
