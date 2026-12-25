"""엑셀 파일을 미리보기 HTML로 그리고 칸마다 자리를 적는다. 지정한 칸만 바꾼 새 파일도 만든다.

자리(spot)는 "시트번호!칸"이다. 시트번호는 0부터 센다. 예: 0!C4
"""
from __future__ import annotations

import colorsys
import io
import re
import zipfile
from copy import deepcopy
from datetime import date, datetime, time, timedelta
from html import escape

from lxml import etree
from openpyxl import load_workbook
from openpyxl.cell.cell import MergedCell
from openpyxl.styles.colors import COLOR_INDEX
from openpyxl.styles.numbers import is_date_format, is_datetime, is_timedelta_format
from openpyxl.utils import coordinate_to_tuple, get_column_letter, quote_sheetname, range_boundaries
from openpyxl.utils.datetime import from_excel, to_excel

import calc
import cells
from edit import EditError

ROWS, COLUMNS = 600, 60  # 한 시트에서 보여 주는 줄과 칸


def plain(value, style: str = "") -> str:
    """칸의 값이나 수식을 글로. 날짜만 있으면 시각은 뺀다. 엑셀의 고치는 칸처럼 시각은 10:00, 표시 형식(style)이 %인 수는 20%로 적는다."""
    if value is None:
        return ""
    if isinstance(value, datetime) and value.time() == time():
        return value.date().isoformat()
    if isinstance(value, (datetime, time)):
        return value.isoformat(*[" "] * isinstance(value, datetime), timespec="seconds" if value.second else "minutes")
    if isinstance(value, timedelta):  # 누적 시간은 엑셀에 보이는 대로 26:30
        minutes, seconds = divmod(round(value.total_seconds()), 60)
        return f"{minutes // 60}:{minutes % 60:02}" + (f":{seconds:02}" if seconds else "")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return f"{value * 100:.12g}%" if _percent(style) else f"{value:.15g}" if isinstance(value, float) else str(value)
    if isinstance(value, str) and value.startswith("="):
        return value.replace("_xlfn.", "")
    return str(getattr(value, "text", value) or "") if not isinstance(value, (str, int, float, datetime, date, time)) else str(value)


def dated(value, cell):
    """수식을 계산한 수를 칸의 표시 형식대로 날짜나 시간으로. 빈칸만 읽어 0이 된 날짜는 수로 둔다."""
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not is_date_format(cell.number_format) or value < 1 and is_datetime(cell.number_format) == "date":
        return value
    try:
        return from_excel(value, cell.parent.parent.epoch, is_timedelta_format(cell.number_format))
    except (ValueError, OverflowError):  # 날짜가 될 수 없는 수
        return value


def _percent(style: str) -> bool:
    return "%" in (style or "") and "%" in re.sub(r'"[^"]*"|\\.', "", style)


def read(data: bytes) -> dict[str, str]:
    """글이 있는 칸과, 그 둘레의 빈칸."""
    return _spots(load_workbook(io.BytesIO(data)))


def _spots(book) -> dict[str, str]:
    spots = {}
    for n, sheet in enumerate(book.worksheets):
        near = [cell for row in sheet.iter_rows(max_row=min(sheet.max_row, ROWS), max_col=min(sheet.max_column, COLUMNS)) for cell in row]
        far = [cell for (r, c), cell in sorted(sheet._cells.items()) if (r > ROWS or c > COLUMNS) and cell.value is not None]
        for cell in near + far:
            if not isinstance(cell, MergedCell):
                spots[f"{n}!{cell.coordinate}"] = plain(cell.value, cell.number_format)
    return spots


def snapshot(data: bytes, *, formula_ranges: dict | None = None) -> dict[str, dict[str, dict]]:
    """시트 이름과 칸 주소로 맞춘다. 요청하면 빈칸까지 포함하는 수식 범위도 시트별로 모은다."""
    book = load_workbook(io.BytesIO(data))
    made = calc.values(book)
    found = {}
    for sheet in book.worksheets:
        formulas = made[sheet.title]
        if formula_ranges is not None:
            formula_ranges.setdefault(sheet.title, []).extend(array_ranges(sheet))
        seen = found[sheet.title] = {}
        for _, cell in sorted(sheet._cells.items()):
            if cell.value is None or isinstance(cell, MergedCell):
                continue
            ref, kind = cell.coordinate, cell.data_type
            text = raw = plain(cell.value, cell.number_format)
            if ref in formulas:
                kind, result = "f", formulas[ref]
                if cell.data_type == "f":
                    raw = getattr(cell.value, "text", None) or (cell.value if isinstance(cell.value, str) else str(dict(cell.value)))
                if result is None:
                    text = "계산 불가"
                else:
                    if isinstance(result, float) and result.is_integer():
                        result = int(result)
                    text = f"{result:,}" if type(result) is int and "," in cell.number_format else plain(dated(result, cell), cell.number_format)
            seen[ref] = {"type": kind, "raw": raw, "text": text}
            if text != "계산 불가":  # text는 고칠 때 견주는 글이라, 미리보기에 보이는 글은 따로 적는다
                seen[ref]["shown"] = calc.show(result if ref in formulas else cell.value, cell.number_format) or text
    return found


def days(book) -> dict[str, dict[str, str]]:
    """날짜를 계산하는데 모양을 정하지 않은 수식 칸과, 줄 표시 형식. 엑셀은 이런 칸을 46448 같은 수로 보인다."""
    return {title: {ref: "yyyy-mm-dd hh:mm" if isinstance(value, datetime) and value.time() != time() else "yyyy-mm-dd" for ref, value in made.items()
                    if book[title][ref].number_format == "General" and (isinstance(value, datetime) or isinstance(value, float) and DAYS.fullmatch(book[title][ref].value))}
            for title, made in calc.values(book).items()}


DAYS = re.compile(r"=(?:EDATE|EOMONTH|WORKDAY)\((?:[^()]|\([^()]*\))*\)", re.I)  # 계산기가 날짜가 아니라 수로 돌려주는 함수


DAY = re.compile(r"(?:(\d{4})\s*[-./년]\s*)?(\d{1,2})\s*[-./월]\s*(\d{1,2})(?:\s*[일.])?")
NUMBER = re.compile(r"([-+]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)\s*(%|원)?")
CLOCK = re.compile(r"(\d{1,2}):(\d{2})(?::(\d{2}))?")


def _when(cell, text: str):
    """날짜와 시각 칸에 적은 글을 엑셀의 날짜 수로. 연도를 적지 않으면 앞 값의 연도로, 시각만 적으면 앞 값의 날짜로 둔다. 칸에 보이지 않을 날짜나 시각이면 글로 두려고 None을 준다."""
    if is_timedelta_format(cell.number_format):  # 누적 시간은 24시간을 넘는다
        length = re.fullmatch(r"(\d+):([0-5]\d)(?::([0-5]\d))?", text)
        return length and to_excel(timedelta(**{unit: int(n or 0) for unit, n in zip(("hours", "minutes", "seconds"), length.groups())}))
    day = DAY.match(text)
    clock = CLOCK.fullmatch(text[day.end() if day else 0:].strip())
    if not (day or clock) or day and not clock and text[day.end():].strip():
        return None
    was, shows = cell.value if isinstance(cell.value, datetime) else None, is_datetime(cell.number_format) or "datetime"
    try:
        at = time(*(int(n or 0) for n in clock.groups())) if clock else time()
        if day and "date" not in shows or at != time() and "time" not in shows:
            return None
        if not day and was is None:
            return to_excel(at)
        on = date(int(day[1] or (was or datetime.now()).year), int(day[2]), int(day[3])) if day else was.date()
    except ValueError:
        raise EditError("없는 날짜나 시각입니다. 2027-04-09나 10:30처럼 적어 주세요.") from None
    return to_excel(datetime.combine(on, at), cell.parent.parent.epoch)


def typed(cell, text: str):
    """고친 글을 칸의 값으로. 숫자이던 칸은 숫자로, 날짜나 시각이던 칸은 날짜나 시각으로 둔다."""
    before, bare = cell.value, text.strip()
    if isinstance(before, str) and not before.startswith("=") and not NUMBER.fullmatch(before.strip()):
        before = None  # "결시"나 "미정"이던 칸은 빈칸처럼 본다. 수로 읽히는 글은 학번처럼 일부러 글로 둔 것이다
    if text == "":
        return None
    if text.startswith("="):
        from office import _value as allowed  # 도구 서버까지 딸려 와 0.5초쯤 든다. 수식일 때만 부른다
        return allowed(text)
    if (isinstance(before, (datetime, date, time, timedelta)) or before is None and is_date_format(cell.number_format)) and (when := _when(cell, bare)) is not None:
        return when
    if before is None or isinstance(before, (int, float)) and not isinstance(before, bool) or isinstance(before, str) and before.startswith("="):
        number = NUMBER.fullmatch(bare)
        # 010처럼 0으로 시작하거나 +82로 시작하는 전화, 엑셀이 끝자리를 잃는 긴 번호는 글이다.
        # 빈칸에는 계좌처럼 긴 번호가 올 수도 있고, 글로 정해 둔 칸(@)과 수를 적으면 엉뚱한 날짜로 보이는 날짜 칸도 있다
        if number and not re.match(r"[-+]?0\d|\+\d{9}|\d{16}", bare) and not (before is None and (number[2] == "원" or cell.number_format == "@" or is_date_format(cell.number_format) or re.match(r"\+|\d{12}", bare))):
            digits = number[1].replace(",", "")
            value = float(digits) if "." in digits else int(digits)
            # %로 보이는 칸은 25라고만 적어도 25%다. 1보다 작은 수는 엑셀처럼 값 그대로 본다.
            value = round(value / 100, 12) if number[2] == "%" or not number[2] and _percent(cell.number_format) and abs(value) >= 1 else value
            # 모양을 정하지 않은 칸은 엑셀처럼 적은 모양대로 보이게 한다
            point = ".00" if "." in digits else ""
            style = f"0{point}%" if number[2] == "%" else f"#,##0{point}" if "," in number[1] else "0." + "0" * len(digits.split(".")[1]) if "." in digits and digits[-1] == "0" else ""
            return cells.Constant(value, "n", style) if style and cell.number_format == "General" else value
    return text


def array_ranges(sheet) -> list[tuple]:
    return [range_boundaries(cell.value.ref) for cell in sheet._cells.values()
            if cell.data_type == "f" and getattr(cell.value, "ref", None)]


def in_formula_range(ref: str, ranges) -> bool:
    if not ranges:
        return False
    row, col = coordinate_to_tuple(ref)
    return any(top <= row <= bottom and left <= col <= right for left, top, right, bottom in ranges)


def _formula(cell, ranges=None) -> bool:
    """배열 수식은 첫 칸 이외에도 계산한 값을 써 둔다."""
    return cell.data_type == "f" or in_formula_range(cell.coordinate, array_ranges(cell.parent) if ranges is None else ranges)


def _direct_cell(book, spot):
    if spot not in _spots(book):
        raise EditError(f"{spot} 자리가 없습니다.")
    index, ref = spot.split("!")
    return book.worksheets[int(index)][ref]


def direct_value(data: bytes, spot: str, text: str) -> str:
    cell = _direct_cell(load_workbook(io.BytesIO(data)), spot)
    if _formula(cell) or text.startswith("="):
        raise EditError("수식은 직접 적거나 고칠 수 없습니다. 말로 시켜 주세요.")
    return plain(cell.value, cell.number_format)


def check_row_shift_safe(sheet, root, parts, workbook, rows, *, delete=False):
    """줄 복제와 삭제 모두 주소를 안전하게 옮길 수 있는 시트에서만 한다."""
    for area in sheet.merged_cells.ranges:
        if area.min_row != area.max_row and any(area.min_row <= r <= area.max_row for r in rows):
            verb = "지울" if delete else "추가할"
            raise EditError(f"세로로 합쳐진 칸이 있는 줄은 바로 {verb} 수 없습니다. 엑셀에서 고쳐 주세요.")
    # 다른 시트의 수식도 움직이는 행을 가리킬 수 있다.
    if any(c.data_type == "f" for tab in sheet.parent.worksheets for c in tab._cells.values()):
        raise EditError("수식이 있는 파일은 줄을 바로 고칠 수 없습니다. 엑셀에서 고쳐 주세요.")
    names = {"autoFilter": "자동 필터", "tableParts": "표로 만든 범위", "dataValidations": "고르기 목록이나 입력 제한", "conditionalFormatting": "조건부 서식", "hyperlinks": "링크",
             "drawing": "그림이나 도형, 차트", "legacyDrawing": "메모", "rowBreaks": "쪽 나누기", "extLst": "엑셀의 확장 기능",
             "Print_Area": "인쇄 영역", "Print_Titles": "인쇄 제목", "_FilterDatabase": "자동 필터"}
    found = [tag for tag in names if root.find(cells.MAIN + tag) is not None] + [n.get("name").removeprefix("_xlnm.") for n in cells._xml(parts[workbook]).iter(cells.MAIN + "definedName")]
    if found:
        raise EditError(f"줄을 옮기면 범위나 개체가 어긋날 수 있습니다({', '.join(dict.fromkeys(names.get(tag, '이름을 붙인 범위') for tag in found))}). 그것을 빼거나 엑셀에서 고쳐 주세요.")
    # 다른 시트의 차트·목록·조건부 서식은 셀 수식에 잡히지 않는다. 불연속 범위의 각 참조를
    # 원본 XML에서 찾아 openpyxl이 읽지 못한 차트도 검사한다.
    title, quoted = re.escape(sheet.title), re.escape(quote_sheetname(sheet.title))
    reference = re.compile(rf"(?<![\w.])(?:{title}|{quoted})!", re.IGNORECASE)
    for part in cells._xml(parts["[Content_Types].xml"]):
        kind = part.get("ContentType", "").lower()
        if not kind.endswith((".chart+xml", ".chartex+xml", ".worksheet+xml")):
            continue
        xml = parts[part.get("PartName").lstrip("/")]
        if b"!" not in xml:
            continue
        formulas = cells._xml(xml).iter("{*}f", "{*}formula", "{*}formula1", "{*}formula2")
        if any(reference.search(f.text or "") for f in formulas):
            raise EditError("다른 시트의 차트나 범위가 이 시트를 참조해 줄을 옮길 수 없습니다. 엑셀에서 고쳐 주세요.")


def _shift_merges(root, at, delete):
    merges = root.find(cells.MAIN + "mergeCells")
    if merges is None:
        return
    for merge in list(merges):
        left, top, right, bottom = range_boundaries(merge.get("ref"))
        if top < at:
            continue
        if top == at:
            if delete:
                merges.remove(merge)
                continue
            merge = deepcopy(merge)
            merges.append(merge)
        offset = -1 if delete else 1
        merge.set("ref", f"{get_column_letter(left)}{top + offset}:{get_column_letter(right)}{bottom + offset}")
    if len(merges):
        merges.set("count", str(len(merges)))
    else:
        root.remove(merges)


def change_row(data: bytes, spot: str, *, delete: bool) -> bytes:
    """한 줄을 비우고 복사하거나 지운다. openpyxl로 다시 저장하면 없어지는 부품이 있어 시트만 고친다."""
    book = load_workbook(io.BytesIO(data))
    cell = _direct_cell(book, spot)
    sheet, at = cell.parent, cell.row
    if delete and len({c.row for c in sheet._cells.values() if c.value is not None}) < 2:
        raise EditError("표의 마지막 줄은 지울 수 없습니다.")
    if not delete and sheet.max_row >= 1048576:
        raise EditError("시트의 마지막 줄을 넘어 추가할 수 없습니다.")
    parts = cells._parts(data)
    workbook, files = cells._book(parts)
    root = cells._xml(parts[files[sheet.title]])
    check_row_shift_safe(sheet, root, parts, workbook, [at], delete=delete)
    _shift_merges(root, at, delete)
    cells._number_rows(root)
    rows = root.find(cells.MAIN + "sheetData")
    # 값이 없는 줄에는 XML 요소 자체가 없을 수도 있다.
    if not delete:
        selected = cells._cell(root, cell.coordinate).getparent()
        blank = deepcopy(selected)
        for c in blank.findall(cells.MAIN + "c"):
            ref, style = c.get("r"), c.get("s")
            c.clear()
            c.set("r", ref)
            if style is not None:
                c.set("s", style)
    for row in list(rows):
        number = int(row.get("r"))
        if number == at and delete:
            rows.remove(row)
        elif number > at:
            _move_row(row, number + (-1 if delete else 1))
    if not delete:
        _move_row(blank, at + 1)
        selected.addnext(blank)
    size = root.find(cells.MAIN + "dimension")
    if size is not None:
        root.remove(size)
    parts[files[sheet.title]] = cells._bytes(root)
    made = cells._pack(parts)
    saved = load_workbook(io.BytesIO(made))[sheet.title]
    expected = {(r if r <= at else r + (-1 if delete else 1), c): (v.data_type, v.value)
                for (r, c), v in sheet._cells.items() if v.value is not None and not (delete and r == at)}
    if expected != {key: (v.data_type, v.value) for key, v in saved._cells.items() if v.value is not None}:
        raise EditError("다른 칸까지 바뀌어 저장하지 않았습니다.")
    return made


def _move_row(row, number):
    row.set("r", str(number))
    for cell in row.findall(cells.MAIN + "c"):
        cell.set("r", cell.get("r").rstrip("0123456789") + str(number))


def _restore(previous, cell, ref: str, after: str) -> cells.Constant:
    name = cell.parent.title
    if name not in previous.sheetnames:
        raise EditError("이전 버전에 같은 이름의 시트가 없습니다.")
    old = previous[name][ref]
    if isinstance(old, MergedCell) or plain(old.value, old.number_format) != after:
        raise EditError("이전 버전과 칸이 달라 되돌리지 못했습니다. 문서를 다시 열어 주세요.")
    if _formula(old) or _formula(cell):
        raise EditError("수식 칸은 하나씩 되돌릴 수 없습니다.")
    value, code = old.value, None
    if old.data_type == "d":
        if type(value) is not date:  # ISO 날짜만 든 칸은 시각을 붙이지 않고 그대로 쓴다.
            value = to_excel(value, cell.parent.parent.epoch)
        code = old.number_format if is_date_format(old.number_format) else "yyyy-mm-dd hh:mm:ss"
    elif old.data_type == "n" and value is not None and is_date_format(cell.number_format):
        code = old.number_format
    return cells.Constant(value, old.data_type, code if code != cell.number_format else None)


def change(data: bytes, edits: list[dict], allow_formula: bool = False, *, restore: bytes | None = None,
           changed: list[dict] | None = None) -> bytes:
    book, wanted = load_workbook(io.BytesIO(data)), {}
    previous = load_workbook(io.BytesIO(restore)) if restore is not None else None
    source = {}
    for edit in edits:
        place = re.fullmatch(r"(\d+)!([A-Z]{1,3}[1-9]\d{0,6})", edit["spot"])
        if not place or int(place[1]) >= len(book.worksheets):
            raise EditError(f"{edit['spot']} 자리가 없습니다.")
        sheet = book.worksheets[int(place[1])]
        cell = sheet[place[2]]
        if isinstance(cell, MergedCell) or plain(cell.value, cell.number_format) != edit["before"]:
            raise EditError(f"{edit['spot']} 자리의 글이 다릅니다. 다시 읽어 주세요.")
        try:
            if previous is not None:
                source[sheet.title, place[2]] = ref = (edit.get("was") or edit["spot"]).split("!")[1]  # 줄이 밀렸으면 앞 판에서는 다른 칸이다
                value = _restore(previous, cell, ref, edit["after"])
            else:
                value = typed(cell, edit["after"])
                cells.protect(cell, value, edit.get("allow_formula", allow_formula))
            wanted.setdefault(sheet.title, {})[place[2]] = value
            if changed is not None:
                item = {k: edit[k] for k in ("spot", "before", "after")}
                if cell.data_type == "f" or isinstance(value, str) and value.startswith("="):
                    item["revertable"] = False
                if cell.data_type in ("n", "d") and cell.value is not None and value and isinstance(value, str) and not value.startswith("="):
                    item["loose"] = True  # 수이던 칸에 글이 들어가 이 칸을 쓰는 계산이 어긋난다
                changed.append(item)
        except ValueError as error:
            raise EditError(str(error)) from None
    before = _spots(book)
    made = cells.patch(data, wanted)
    saved = load_workbook(io.BytesIO(made))
    if previous is not None:
        for name, refs in wanted.items():
            for ref in refs:
                old, new = previous[name][source[name, ref]], saved[name][ref]
                if old.value != new.value or old.value is not None and old.data_type != new.data_type:
                    raise EditError("이전 버전의 값을 그대로 되살릴 수 없어 저장하지 않았습니다.")
    spots = {e["spot"] for e in edits}
    if {k: v for k, v in _spots(saved).items() if k not in spots and v} != {k: v for k, v in before.items() if k not in spots and v}:
        raise EditError("다른 칸까지 바뀌어 저장하지 않았습니다.")
    return made


def values(data: bytes, book) -> tuple[dict[str, dict], dict[str, dict]]:
    """수식 칸의 (직접 계산한 값, 파일에 저장된 값). 직접 계산하지 못한 칸은 앞에서 None이다. 저장된 값은 낡았을 수 있다."""
    made = calc.values(book)
    return made, _saved(data, made)


def _saved(data: bytes, made: dict) -> dict[str, dict]:
    saved = load_workbook(io.BytesIO(data), data_only=True)
    return {title: {ref: saved[title][ref].value for ref in found} for title, found in made.items()}


def unsure(made: dict, saved: dict) -> dict[str, dict]:
    """직접 계산하지 못해 저장된 값밖에 없는 칸. 계산하지 않고 0만 적어 두는 프로그램도 있어 0은 값으로 보지 않는다."""
    return {title: {ref: saved[title][ref] for ref, value in found.items() if value is None and saved[title][ref]} for title, found in made.items()}


# ── 그리기 ───────────────────────────────────────────────────────────────────

ACCENTS = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"]
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"


def _theme(book) -> list[str]:
    if not book.loaded_theme:
        return ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47"]
    scheme = etree.fromstring(book.loaded_theme, etree.XMLParser(resolve_entities=False, no_network=True)).find(f".//{A}clrScheme")
    return [(node := scheme.find(A + name))[0].get("lastClr") or node[0].get("val") for name in ACCENTS]


def _color(color, theme: list[str]) -> str | None:
    if color is None:
        return None
    if color.type == "rgb" and isinstance(color.rgb, str):
        value = color.rgb[-6:]
    elif color.type == "theme" and color.theme < len(theme):
        value = theme[color.theme]
    elif color.type == "indexed" and color.indexed < 64:
        value = COLOR_INDEX[color.indexed][-6:]
    else:
        return None
    if color.tint:
        h, l, s = colorsys.rgb_to_hls(*(int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)))
        l = l * (1 + color.tint) if color.tint < 0 else l + (1 - l) * color.tint
        value = "".join(f"{round(v * 255):02x}" for v in colorsys.hls_to_rgb(h, min(max(l, 0), 1), s))
    return "#" + value


EDGE = {"thin": "1px solid", "hair": "1px dotted", "dotted": "1px dotted", "dashed": "1px dashed", "medium": "2px solid", "mediumDashed": "2px dashed", "thick": "3px solid", "double": "3px double"}


def _look(cell, theme, number: bool) -> str:
    font, fill, at = cell.font, cell.fill, cell.alignment
    css = f"font-family:'{escape((font.name or '').replace(chr(39), ''))}','맑은 고딕',sans-serif;font-size:{font.sz or 11:g}pt;"
    css += "font-weight:700;" if font.b else ""
    css += "font-style:italic;" if font.i else ""
    marks = [m for on, m in ((font.u, "underline"), (font.strike, "line-through")) if on]
    css += f"text-decoration:{' '.join(marks)};" if marks else ""
    if tone := _color(font.color, theme):
        css += f"color:{tone};"
    if fill.fill_type == "solid" and (tone := _color(fill.fgColor, theme)):
        css += f"background:{tone};"
    side = {"center": "center", "centerContinuous": "center", "right": "right", "left": "left", "justify": "justify", "distributed": "center"}.get(at.horizontal)
    css += f"text-align:{side or ('right' if number else 'left')};vertical-align:{ {'center': 'middle', 'top': 'top', 'justify': 'middle', 'distributed': 'middle'}.get(at.vertical, 'bottom')};"
    if at.indent:
        css += f"padding-{'right' if side == 'right' else 'left'}:{at.indent * 9 + 2:g}px;"
    if at.textRotation == 255:
        css += "writing-mode:vertical-rl;text-orientation:upright;"
    return css


def _edges(sheet, span, theme) -> str:
    """합친 칸은 네 변의 선이 서로 다른 칸에 적혀 있다."""
    top, left, bottom, right = span
    css = ""
    for side, cell in (("top", sheet.cell(top, left)), ("left", sheet.cell(top, left)), ("bottom", sheet.cell(bottom, left)), ("right", sheet.cell(top, right))):
        edge = getattr(cell.border, side)
        if edge is not None and edge.style:
            css += f"border-{side}:{EDGE.get(edge.style, '1px dashed')} {_color(edge.color, theme) or '#000'};"
    return css


CSS = """body{margin:0;padding:12px;background:#e9eae7;color:#1f2328;min-width:max-content}nav{position:sticky;left:12px;top:0;z-index:2;background:#e9eae7;display:flex;overflow-x:auto;gap:4px;width:fit-content;max-width:calc(100vw / var(--zoom,1) - 24px);margin:0 0 8px}
nav button{flex:none;white-space:nowrap;font:13px '맑은 고딕',sans-serif;border:0;border-radius:7px;padding:5px 12px;background:none;color:#50565e;cursor:pointer}nav button[aria-current=true]{background:#fff;color:#1f2328;font-weight:600}
.paper{width:max-content;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.18)}table{border-collapse:collapse;table-layout:fixed}
td,th{box-sizing:border-box;border:1px solid #e4e5e2;padding:1px 3px;line-height:1.25;overflow:hidden;white-space:pre}td.w{white-space:pre-wrap;word-break:break-all;overflow-wrap:anywhere}td.o{overflow:visible}.r{overflow:hidden;pointer-events:none}
th{background:#f4f4f2;color:#7b818a;font:11px '맑은 고딕',sans-serif;text-align:center}td i{color:#8a6100;font-style:normal;font-size:11px}
.note{max-width:calc(100vw / var(--zoom,1) - 24px);font:13px/1.6 '맑은 고딕',sans-serif;color:#50565e;margin:0 0 8px}"""


def _sheet(n: int, sheet, results: dict, saved: dict, theme) -> tuple[str, bool]:
    covered, spans = set(), {}
    for area in sheet.merged_cells.ranges:
        spans[area.min_row, area.min_col] = (area.min_row, area.min_col, area.max_row, area.max_col)
        covered.update((r, c) for r in range(area.min_row, min(area.max_row, ROWS) + 1) for c in range(area.min_col, min(area.max_col, COLUMNS) + 1) if (r, c) != (area.min_row, area.min_col))
    drawn = [(r, c) for (r, c), cell in sheet._cells.items() if cell.value is not None or cell.has_style and (cell.fill.fill_type or any(getattr(cell.border, s) is not None and getattr(cell.border, s).style for s in ("left", "right", "top", "bottom")))]
    height, width = max([r for r, _ in drawn] + [s[2] for s in spans.values()] + [1]), max([c for _, c in drawn] + [s[3] for s in spans.values()] + [1])
    # 마지막 자료 줄 바로 아래에 추가한 빈 줄도 클릭해 채울 수 있어야 한다.
    present = {r for r, _ in sheet._cells if height < r <= ROWS}
    while height + 1 in present:
        height += 1
    cut = height > ROWS or width > COLUMNS
    sizes, shown = {}, []
    for area in sheet.column_dimensions.values():
        for c in range(area.min or 0, min(area.max or 0, COLUMNS) + 1):
            sizes[c] = 0 if area.hidden else area.width
    base = sheet.sheet_format.defaultColWidth or (sheet.sheet_format.baseColWidth or 8) + .63
    columns = [c for c in range(1, min(width, COLUMNS) + 1) if sizes.get(c, base)]
    lines = [r for r in range(1, min(height, ROWS) + 1) if not sheet.row_dimensions[r].hidden]
    wide = {c: round(sizes.get(c, base) * 7 + 5) for c in columns}
    for r in lines:
        out, tall = [f"<th>{r}</th>"], sheet.row_dimensions[r].height or sheet.sheet_format.defaultRowHeight or 16.5
        for c in columns:
            if (r, c) in covered:
                continue
            cell, span = sheet.cell(r, c), spans.get((r, c), (r, c, r, c))
            value = cell.value
            formula = cell.coordinate in results
            result = results.get(cell.coordinate) if formula else value
            number = isinstance(result, (int, float, datetime, date, time)) and not isinstance(result, bool)
            text = escape("TRUE" if result is True else "FALSE" if result is False else calc.show(result, cell.number_format)) if result is not None else f"<i>저장된 값 {escape(calc.show(saved[cell.coordinate], cell.number_format))}</i>" if cell.coordinate in saved else f"<i>계산 전 {escape(plain(value))}</i>" if formula else ""
            if number and span[1] == span[3]:  # 잘린 숫자는 다른 수로 읽힌다. 엑셀은 ####로 보이지만 여기서는 열을 넓힌다.
                wide[c] = max(wide[c], round(len(text) * (cell.font.sz or 11) * (.82 if cell.font.b else .78) + 8))
            # 엑셀은 줄바꿈을 정하지 않은 긴 글을 옆 빈칸 위로 넘겨 보여 준다.
            kind = "w" if cell.alignment.wrap_text or "\n" in text else ""
            if text and not number and not kind:
                side = cell.alignment.horizontal
                step, x, room = (-1, c - 1, []) if side == "right" else (1, span[3] + 1, [])
                across = side == "centerContinuous" and x <= columns[-1] and sheet.cell(r, x).alignment.horizontal == side
                while 0 < x <= columns[-1] and (r, x) not in covered and sheet.cell(r, x).value is None and (not across or sheet.cell(r, x).alignment.horizontal == side):
                    room, x = [*room, x], x + step
                kind = "o" if room or x > columns[-1] else ""
                if room and (x <= columns[-1] or across):  # 다음 값 앞에서 자른다. 열의 너비는 줄을 다 본 뒤에 정해지므로 열 번호만 적어 둔다
                    wider = f"\x02{','.join(map(str, room))}\x02"
                    text = f'<div class="r" style="margin-{"left" if step < 0 else "right"}:-{wider}{"" if step < 0 or across else f";padding-right:{wider}"}">{text}</div>'
            area = "" if (r, c) not in spans else "".join(f' {k}="{v}"' for k, v in (("rowspan", sum(span[0] <= x <= span[2] for x in lines)), ("colspan", sum(span[1] <= x <= span[3] for x in columns))) if v > 1)
            title = f' title="{escape(plain(value))}"' if formula else ""
            out.append(f'<td data-spot="{n}!{cell.coordinate}"{f" class={kind}" if kind else ""}{area}{title} style="{_look(cell, theme, number)}{_edges(sheet, span, theme)}">{text}</td>')
        shown.append(f'<tr style="height:{tall:g}pt">{"".join(out)}</tr>')
    body = re.sub("\x02(.*?)\x02", lambda m: f"{sum(wide.get(int(x), 0) for x in m[1].split(','))}px", "".join(shown))
    head = "".join(f"<th>{get_column_letter(c)}</th>" for c in columns)
    cols = "<col style=width:38px>" + "".join(f'<col style="width:{wide[c]}px">' for c in columns)
    return f'<table style="width:{38 + sum(wide.values())}px"><colgroup>{cols}</colgroup><tr><th></th>{head}</tr>{body}</table>', cut


def render(data: bytes, book=None) -> str:
    book = book or load_workbook(io.BytesIO(data))
    results, theme, notes = calc.values(book), _theme(book), []
    lost = any(value is None for found in results.values() for value in found.values())
    saved = unsure(results, _saved(data, results)) if lost else {}  # 저장된 값은 계산하지 못한 칸이 있을 때만 읽는다
    if any(saved.values()):
        notes.append("'저장된 값'은 앱이 다시 계산하지 못해 파일에 적혀 있던 값을 보인 것입니다. 엑셀에서 열어 확인해 주세요.")
    with zipfile.ZipFile(io.BytesIO(data)) as file:
        if any(re.match(r"xl/(?:drawings/drawing|charts/|ctrlProps/|drawings/vmlDrawing)", n) for n in file.namelist() if "comment" not in n.lower()) and any(re.search(rb"<(?:\w+:)?(?:twoCellAnchor|oneCellAnchor|absoluteAnchor)", file.read(n)) for n in file.namelist() if n.startswith("xl/drawings/drawing")):
            notes.append("그림, 도형, 차트는 앱에서 보여 주지 않습니다. 열기를 눌러 확인해 주세요.")
    tabs, pages = [], []
    for n, sheet in enumerate(book.worksheets):
        if sheet.sheet_state != "visible":
            continue
        made, cut = _sheet(n, sheet, results.get(sheet.title, {}), saved.get(sheet.title, {}), theme)
        if cut:
            notes.append(f"{sheet.title}: 앞의 {ROWS}줄, {COLUMNS}칸까지만 보여 줍니다.")
        first = not pages
        tabs.append(f'<button type="button" data-sheet="{n}" aria-current="{str(first).lower()}">{escape(sheet.title)}</button>')
        pages.append(f'<section class="paper" data-page="{n}"{"" if first else " hidden"}>{made}</section>')
    note = "".join(f'<p class="note">{escape(text)}</p>' for text in notes)
    return f'<!doctype html><html lang="ko"><meta charset="utf-8"><style>{CSS}</style><body>{note}<nav>{"".join(tabs)}</nav>{"".join(pages)}</body></html>'
