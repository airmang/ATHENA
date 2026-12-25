"""엑셀 계산. 계산은 Formualizer가 하고, 여기서는 믿을 수 있는 칸만 고르고 한국어 엑셀처럼 보여 준다."""

import calendar
import math
import re
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal, ROUND_HALF_UP, localcontext

from openpyxl.formula import Tokenizer
from openpyxl.utils import range_boundaries
from openpyxl.utils.datetime import WINDOWS_EPOCH, to_excel


class Error(str):
    pass


ERRORS = {"Div": "#DIV/0!", "Na": "#N/A", "Value": "#VALUE!", "Ref": "#REF!", "Num": "#NUM!"}
# 실제 엑셀과 답을 맞춰 본 함수만 계산한다. 새 함수는 excel_answers.json에 엑셀의 답을 더한 뒤에 넣는다.
# 여러 칸을 받는 함수와, 범위를 넣어도 되는 자리(0이 첫째). 다른 자리에 범위를 넣으면 엑셀은 한 칸만 골라 계산해 값이 달라진다.
MANY = {name: places for places, names in {
    "0123456789": """SUM AVERAGE COUNT COUNTA COUNTBLANK PRODUCT MIN MAX MEDIAN STDEV STDEVP STDEV.P STDEV.S VAR VAR.P MODE MODE.SNGL
        AVERAGEA CORREL SUMSQ AND OR CONCAT ROWS COLUMNS""",
    "0": "COUNTIF LARGE SMALL PERCENTILE PERCENTILE.INC PERCENTRANK PERCENTRANK.INC QUARTILE QUARTILE.INC TRIMMEAN INDEX",
    "1": "RANK RANK.EQ RANK.AVG VLOOKUP HLOOKUP MATCH XMATCH", "12": "XLOOKUP", "123456789": "SUBTOTAL", "23456789": "TEXTJOIN",
    "02": "SUMIF AVERAGEIF", "02468": "COUNTIFS", "013579": "SUMIFS AVERAGEIFS MAXIFS MINIFS",
}.items() for name in names.split()}
# SUMPRODUCT 안에서는 범위끼리 곱하거나 견줄 수 있고, 그때 함께 써도 되는 함수
ARRAY = {"SUMPRODUCT", "COUNTIF", "SUMIF", "ROUND", "LEFT", "MONTH", "MAX"}
ONE = set("""ROUND ROUNDUP ROUNDDOWN INT TRUNC MOD QUOTIENT ABS SIGN POWER SQRT MROUND IF IFS IFERROR IFNA SWITCH CHOOSE NOT
ISBLANK ISNUMBER ISTEXT ISERROR TEXT LEFT RIGHT MID LEN CONCATENATE SUBSTITUTE REPLACE TRIM FIND SEARCH VALUE REPT EXACT UPPER
DATE YEAR MONTH DAY WEEKDAY TODAY DATEDIF EDATE EOMONTH NETWORKDAYS WORKDAY WEEKNUM DAYS TIME HOUR MINUTE ROW COLUMN""".split())
KNOWN = ONE | ARRAY | MANY.keys()


def _need(ok):
    if not ok:
        raise ValueError


def _serial(x):
    if isinstance(x, (date, time, timedelta)):
        return to_excel(x)
    return x


def _general(x):
    """칸에 보이는 대로 11글자까지 적는다."""
    if x is None:
        return ""
    if isinstance(x, bool):
        return str(x).upper()
    x = _serial(x)
    if isinstance(x, str):
        return x
    power = lambda: re.sub(r"\.?0+E", "E", format(x, ".5E"))
    if abs(x) >= 1e11:
        return power()
    short = format(x, f".{max(10 - len(str(int(abs(x)))), 0)}f")
    short = short.rstrip("0").rstrip(".") if "." in short else short
    return power() if 0 < abs(x) < 1e-4 and float(short) != x else short


def _round(x, n, mode=ROUND_HALF_UP):
    _need(-308 <= n <= 308)
    with localcontext() as ctx:
        ctx.prec = 640
        return Decimal(format(x, ".15g")).quantize(
            Decimal(1).scaleb(-n), rounding=mode
        )


def _parts(x):
    n = math.floor(x)
    _need(0 <= n <= 2958465)
    # 엑셀의 1900년 2월 29일과 일련번호 0을 따로 처리한다.
    if n in (0, 60):
        return (1900, 1, 0) if not n else (1900, 2, 29)
    d = WINDOWS_EPOCH + timedelta(days=n + (n < 60))
    return d.year, d.month, d.day


def _used(src, home, sheets, hidden):
    """수식이 읽는 범위 [(시트, 왼쪽, 위, 오른쪽, 아래)]. 엑셀과 같다고 믿을 수 없는 수식이면 ValueError를 낸다."""
    tokens = [t for t in Tokenizer(src).items if t.type != "WHITE-SPACE"]
    inside, found = [], []
    for before, t, after in zip([None, *tokens], tokens, [*tokens[1:], None]):
        _need(t.type != "ARRAY")
        if t.type in ("FUNC", "PAREN"):
            if t.subtype == "OPEN":
                name = t.value[:-1].upper().removeprefix("_XLFN.")
                _need(not name or name in KNOWN and not (hidden and name == "SUBTOTAL"))  # 엔진은 필터로 숨긴 줄까지 더한다.
                inside.append([name, len(found), 0])
                continue
            name, first, commas = inside.pop()
            if name in ("SUMIF", "AVERAGEIF") and commas == 2:  # 더할 범위는 조건 범위와 같은 크기로 늘어난다.
                (_, a, b, c, d), (tab, left, top, _, _) = found[first], found[-1]
                found.append((tab, left, top, left + c - a, top + d - b))
            elif name == "XLOOKUP":  # 여러 줄과 칸을 한꺼번에 찾으면 엑셀은 판에 따라 오류를 내거나 옆 칸까지 채운다.
                _need(all(a == c or b == d for _, a, b, c, d in found[first:]))
            elif name == "TEXT":
                _need(before.type == "OPERAND" and before.subtype == "TEXT" and before.value != '""')
                for sample in (1.5, "글"):
                    _shown(sample, before.value[1:-1].replace('""', '"'))
        elif t.type == "SEP":
            _need(inside)
            inside[-1][2] += 1
        elif t.type == "OPERAND" and t.subtype == "RANGE" and t.value.upper() not in ("TRUE", "FALSE"):
            tab, _, place = t.value.rpartition("!")
            tab = tab[1:-1].replace("''", "'") if tab.startswith("'") else tab
            _need(re.search(r"\d|:", place))  # Fee 같은 이름은 열 이름으로 읽힌다.
            left, top, right, bottom = range_boundaries(place)
            (left, right), (top, bottom) = sorted((left or 1, right or 16384)), sorted((top or 1, bottom or 1048576))
            area, around = ((tab or home).casefold(), left, top, right, bottom), [name for name, _, _ in inside if name]
            _need(area[0] in sheets)
            alone = all(n is None or n.type in ("FUNC", "SEP") for n in (before, after))
            _need(area[1:3] == area[3:] or "SUMPRODUCT" in around and ARRAY.issuperset(around) or alone and inside and str(inside[-1][2]) in MANY.get(inside[-1][0], ""))
            found.append(area)
    return found


def _value(x):
    if isinstance(x, dict):
        return Error(ERRORS[x["kind"]]) if x.get("kind") in ERRORS else None
    if isinstance(x, (time, timedelta)):
        return _serial(x)
    if isinstance(x, date) and not isinstance(x, datetime):
        return datetime.combine(x, time())
    return 0 if x is None else None if isinstance(x, list) else x


def values(book) -> dict[str, dict[str, object]]:
    """수식 칸만 계산한다. 믿을 수 없는 칸과 그 칸을 읽는 칸은 None으로 둔다."""
    out = {w.title: {c.coordinate: None for c in w._cells.values() if c.data_type == "f"} for w in book.worksheets}
    names = {w.title.casefold() for w in book.worksheets}
    hidden = any(row.hidden for w in book.worksheets for row in w.row_dimensions.values())
    trusted, cells, areas, lost, strange = [], defaultdict(list), [], [], set()

    def read(x, name):
        """글로 적힌 수를 읽는다. "35,500"이나 "3월 2일"은 엑셀이 수로 읽을 수도 있으니, 이런 글이 오면 그 함수를 쓴 칸을 모두 비운다."""
        if not isinstance(x, str):
            return 0 if x is None else _serial(x)
        if re.fullmatch(r"-?\d+(\.\d+)?", x):
            return float(x)
        if re.search(r"\d", x):
            strange.add(name)
        return x

    def integer(x):
        return math.floor(float(format(float(read(x, "INT(")), ".15g")))  # 엑셀은 434.99999999999994를 435로 본다.

    for sheet in book.worksheets:
        home = sheet.title.casefold()
        for (row, column), cell in list(sheet._cells.items()):
            if cell.data_type != "f":
                continue
            here = sheet.title, cell.coordinate, (home, column, row)
            try:
                if not isinstance(cell.value, str):  # 배열 수식의 결과는 옆 칸에 값으로 적혀 있다. 그 값은 낡았을 수 있다.
                    left, top, right, bottom = range_boundaries(cell.value.ref)
                    for r in range(top, min(bottom, top + 99_999) + 1):
                        for c in range(left, right + 1):
                            lost.append((home, c, r))
                            if (r, c) in sheet._cells:
                                out[sheet.title][sheet._cells[r, c].coordinate] = None
                    continue
                used = _used(cell.value, home, names, hidden)
            except Exception:
                lost.append(here[2])
                continue
            trusted.append(here)
            for tab, left, top, right, bottom in used:
                if (left, top) == (right, bottom):
                    cells[tab, left, top].append(here)
                else:
                    areas.append((tab, left, top, right, bottom, here))
    if book.epoch != WINDOWS_EPOCH or not trusted:
        return out
    try:
        import formualizer  # 표시 형식만 쓰는 한글 도구의 파이썬에는 없다
        made = formualizer.Workbook()
        made.register_function("TEXT", lambda x, shape: _shown(read(x, "TEXT("), shape), min_args=2, max_args=2, allow_override_builtin=True)
        made.register_function("INT", integer, min_args=1, max_args=1, allow_override_builtin=True)
        for sheet in book.worksheets:
            made.add_sheet(sheet.title)
            for (row, column), cell in sheet._cells.items():
                if cell.coordinate in out[sheet.title]:
                    continue
                if cell.data_type == "e":
                    kind = next((k for k, v in ERRORS.items() if v == cell.value), "Name")
                    made.set_value(sheet.title, row, column, formualizer.LiteralValue.error(kind))
                elif cell.value is not None:
                    made.set_value(sheet.title, row, column, cell.value)
        for title, ref, (_, column, row) in trusted:
            made.set_formula(title, row, column, book[title][ref].value)
        made.evaluate_all()
        for title, ref, (_, column, row) in trusted:
            out[title][ref] = None if any(name in book[title][ref].value.upper() for name in strange) else _value(made.get_value(title, row, column))
    except BaseException as error:  # 엔진이 멈추면 Exception이 아닌 오류가 온다.
        if isinstance(error, (KeyboardInterrupt, SystemExit)):
            raise
        return {title: dict.fromkeys(found) for title, found in out.items()}

    lost += [place for title, ref, place in trusted if out[title][ref] is None]
    while lost:
        tab, column, row = spot = lost.pop()
        reach = [a[0] == tab and a[1] <= column <= a[3] and a[2] <= row <= a[4] for a in areas]
        hit = cells.pop(spot, []) + [a[5] for a, near in zip(areas, reach) if near]
        areas = [a for a, near in zip(areas, reach) if not near]
        for title, ref, place in hit:
            if out[title][ref] is not None:
                out[title][ref] = None
                lost.append(place)
    return out


_FMT = re.compile(
    r'"[^"]*"|\\.|_.|\*.|\[[^]]*\]|AM/PM|오전/오후|General|'
    r'y+|m+|d+|a+|h+|s+|[#0][#0,]*(?:\.[#0]+)?,*|.',
    re.I | re.S,
)


# [$-412]가 붙은 표시 형식의 영어 자리를 엑셀은 한국어로 보여 준다.
KOREAN = {"am/pm": "오전/오후", "ddd": "aaa", "dddd": "aaaa"}


def _sections(fmt):
    parts, korean = [[]], False
    for s in _FMT.findall(fmt):
        t = s.lower()
        if s == ";":
            parts.append([])
            korean = False
            continue
        if s[0] in "_*":
            _need(len(s) == 2)
            continue
        if s.startswith('"'):
            _need(len(s) >= 2)
            kind, s = "lit", s[1:-1]
        elif s.startswith("\\"):
            _need(len(s) == 2)
            kind, s = "lit", s[1:]
        elif t == "[h]":
            kind = "date"
        elif s.startswith("[$"):
            korean = t.endswith(("-412]", "-ko-kr]"))
            kind, s = "lit", s[2:-1].split("-")[0]
        elif s.startswith("["):
            _need(re.fullmatch(
                r"\[(black|blue|cyan|green|magenta|red|white|yellow|color\d+)\]", t
            ))
            continue
        elif t == "general" or s in ("@", "%"):
            kind = t
        elif s[0] in "0#":
            kind = "num"
        elif t[0] in "ymdhas" or s == "오전/오후":
            kind, s = "date", KOREAN.get(t, t) if korean else t
        else:
            _need(s not in "[]?,")
            _need(not re.match("[a-z]", t))
            kind = "lit"
        parts[-1].append((kind, s))
    _need(len(parts) <= 4)
    return parts


def _clock(x, items):
    _need(x >= 0)
    codes = [s for k, s in items if k == "date"]
    am = "am/pm" in codes or "오전/오후" in codes
    sec = math.floor(x * 86400 + 0.5)
    day = sec // 86400 if any(s in codes for s in ("h", "hh", "s", "ss")) else int(x)
    y, m, d = _parts(day)
    h, minute, second = sec // 3600 % 24, sec // 60 % 60, sec % 60
    en = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split()[(day - 2) % 7]
    ko = "월화수목금토일"[(day - 2) % 7]
    names = {
        "yyyy": f"{y:04}", "yy": f"{y % 100:02}",
        "d": str(d), "dd": f"{d:02}",
        "ddd": en[:3], "dddd": en, "aaa": ko, "aaaa": ko + "요일",
        "am/pm": "PM" if h >= 12 else "AM",
        "오전/오후": "오후" if h >= 12 else "오전",
        "[h]": str(sec // 3600), "s": str(second), "ss": f"{second:02}",
    }
    if am:
        h = h % 12 or 12
    names.update(h=str(h), hh=f"{h:02}")

    i = 0
    out = []
    for kind, s in items:
        if kind == "date":
            if s in ("m", "mm"):
                prev = codes[i - 1] if i else ""
                mins = prev in ("h", "hh", "[h]") or codes[i + 1:i + 2] in (["s"], ["ss"])
                s = str(minute if mins else m).zfill(len(s))
            elif s in ("mmm", "mmmm"):
                s = calendar.month_name[m][:3 if len(s) == 3 else None]
            else:
                s = names[s]
            i += 1
        else:
            _need(kind == "lit")
        out.append(s)
    return "".join(out)


def _digits(x, code, pct):
    core = code.rstrip(",")
    whole, dot, frac = core.partition(".")
    _need(re.fullmatch(r"[#,]*0*", whole) and re.fullmatch("0*#*", frac))
    scale = 2 * pct - 3 * (len(code) - len(core))
    val = Decimal(format(abs(x), ".15g")).scaleb(scale)
    a, _, b = format(_round(val, len(frac)), "f").partition(".")
    a = a.lstrip("0").zfill(whole.count("0"))
    if "," in whole:
        a = re.sub(r"(?<=\d)(?=(\d{3})+$)", ",", a)
    b = b.rstrip("0").ljust(frac.count("0"), "0")
    return a + (dot + b if b else "")


def show(value, number_format) -> str:
    """지원하는 엑셀 표시 형식을 적용하고 나머지는 General로 표시한다."""
    try:
        return _shown(value, number_format)
    except Exception:
        return value.strftime("%Y-%m-%d") if isinstance(value, date) else _general(value)


def _shown(value, number_format) -> str:
    if value is None:
        return ""
    if isinstance(value, (Error, bool)):
        return _general(value)
    if number_format == "mm-dd-yy":  # 엑셀의 기본 날짜. 한국어 엑셀은 이렇게 보여 준다.
        number_format = "yyyy-mm-dd"
    parts = _sections(number_format or "General")
    if isinstance(value, str):
        items = parts[3] if len(parts) == 4 else parts[0]
        if len(parts) != 4 and ("@", "@") not in items:
            return value
        _need(all(k in ("lit", "@", "general") for k, s in items))
        return "".join(s if k == "lit" else value for k, s in items)

    x = _serial(value)
    idx = 1 if x < 0 and len(parts) >= 2 else 2 if x == 0 and len(parts) >= 3 else 0
    items = parts[idx]
    if idx == 1:
        x = abs(x)
    kinds = [k for k, s in items]
    if "date" in kinds:
        return _clock(x, items)
    if kinds == ["%"]:
        items = [("num", "0")] + items
    _need(kinds.count("num") + kinds.count("@") <= 1)

    out = []
    for k, s in items:
        if k == "num":
            s = _digits(x, s, kinds.count("%"))
        elif k in ("general", "@"):
            s = _general(abs(x))
        out.append(s)
    out = "".join(out)
    return ("-" if x < 0 and items and re.search("[1-9]", out) else "") + out
