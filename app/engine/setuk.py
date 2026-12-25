"""세특 초안 엑셀을 점검하고, 교사가 확인한 학생만 내보낸다. 문장은 고치지 않는다.
점검 항목은 교사가 쓰던 setuk-writing 스킬의 audit_setuk.py에서 왔다. 낱말은 글자만 보므로 걸리면 문맥을 본다."""
import collections
import hashlib
import io
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter

import sheets
from edit import EditError

HEAD = ["학번", "이름", "세특", "근거 수준", "근거", "검토할 점"]
DRAFT = ("세특", "행동특성 및 종합의견", "특기사항")  # 초안 칸의 머리. 행발과 창체도 같은 표에 쓰고, 읽은 줄에서는 모두 "세특"으로 부른다
PARTS = {"자율·자치": "자율·자치", "자율": "자율·자치", "동아리": "동아리", "진로": "진로"}  # 창체의 시트 이름과 나이스 "영역 구분" 값
GUIDE_YEAR = "2026"  # 제목에 빠졌을 때 쓰는 앱 내장 세특 기재요령 학년도
BAN = ["대회", "출품", "본선", "수상", "자격증", "인증", "모의고사", "전국연합", "연구보고서", "소논문", "논문", "출간", "특허", "장학", "방과후", "MOOC",
       "대학교", "성적", "등급", "석차", "만점", "1등", "나의"]
# 다른 낱말 속에도 흔한 말은 이 꼴로 찾는다. 감성적과 하나의, 1등성을 빼고, 현장학습과 특수상대성처럼 앞뒤가 모두 다른 글자로 이어지면 보지 않는다
_WORD = r"(?<![가-힣]){0}|{0}(?:[을를이가은는의에과와도로]|(?![가-힣]))"
SHAPE = {"성적": "(?<![가-힣])성적", "나의": "(?<![가-힣])나의", "1등": "1등(?!성)", "장학": _WORD.format("장학"), "수상": _WORD.format("수상")}
ENGLISH = {"AI", "SNS", "PPT", "UCC", "IT", "CEO", "PD", "TV", "CF", "POP", "PAPS"}


def opened(data):
    """엑셀 내용(bytes)이나 이미 연 엑셀. 한 파일을 세특과 채점표로 함께 볼 때 두 번 열지 않는다."""
    return load_workbook(io.BytesIO(data)) if isinstance(data, bytes) else data


def head(sheet, names: list[str]) -> tuple[int, dict[str, int]] | None:
    """앞 다섯 줄에서 names가 모두 있는 머리 줄을 찾아 (줄, {이름: 열})로."""
    for line in sheet.iter_rows(max_row=5):
        columns = {str(cell.value).strip(): cell.column for cell in line if cell.value is not None}
        if set(names) <= set(columns):
            return line[0].row, columns
    return None


def read(data) -> dict | None:
    """모든 세특(행발, 창체) 시트의 학생을 모은다. 그런 시트가 없으면 None."""
    found = None
    for at, sheet in enumerate(opened(data).worksheets):
        places = ((kind, head(sheet, [kind if name == "세특" else name for name in HEAD])) for kind in DRAFT)
        if place := next((p for p in places if p[1]), None):
            kind, (top, columns) = place
            columns["세특"] = columns[kind]
            title = str(sheet.cell(1, 1).value or "") if top > 1 else ""
            size = re.search(r"(\d[\d,]*)\s*바이트", title)
            limit = int(size[1].replace(",", "")) if size else 900 if kind == DRAFT[1] else 1500
            # 창체는 세 영역의 칸 이름이 같아 시트 이름으로만 안다. 모르면 짐작하지 않고 양식에 채우지 않는다.
            area = PARTS.get(re.sub(r"\s|활동", "", sheet.title), "영역 모름") if kind == "특기사항" else kind
            year = re.search(r"(\d{4})\s*학년도\s*기재요령", title)
            if found is None:
                found = {"title": title, "limit": limit, "rows": []}
            ranges = sheets.array_ranges(sheet)
            for r in range(top + 1, sheet.max_row + 1):
                row = {name: str(sheet.cell(r, columns[name]).value or "").strip() for name in HEAD}
                if row["세특"].startswith("="):  # 수식은 가리키는 칸이 바뀌면 글도 바뀌어 확인받을 수 없다
                    row["세특"] = ""
                if sheets._formula(sheet.cell(r, columns["근거"]), ranges):
                    row["근거"] = ""
                if row["학번"] or row["이름"]:
                    found["rows"].append({**row, "spot": f"{at}!{sheet.cell(r, columns['세특']).coordinate}",
                                          "noEvidence": not row["근거"], "limit": limit, "area": area,
                                          "year": year[1] if year else GUIDE_YEAR})
    return found


def _grams(text: str) -> set[str]:
    words = re.sub(r"[^\w\s]", " ", text).split()
    return {" ".join(words[i:i + 6]) for i in range(len(words) - 5)}


def check(data) -> dict | None:
    """학생마다 바이트와 볼 곳을 더한다."""
    found = read(data)
    if not found:
        return None
    _judge(found["rows"])
    return found


def _judge(rows: list[dict]) -> None:
    shared = collections.Counter(gram for _, gram in {((row.get("학번"), row.get("이름")) if row.get("학번") else id(row), gram) for row in rows for gram in _grams(row["세특"])})
    for row in rows:
        text = row["세특"]
        row["bytes"] = len(text.encode("utf-8"))
        row["issues"] = [] if text else ["초안이 없거나 수식입니다."]
        if text and row["noEvidence"]:
            row["issues"].append("근거가 비어 있거나 수식이어서 확인하거나 내보낼 수 없습니다.")
        if row.get("area") == "영역 모름":
            row["issues"].append("시트 이름을 자율·자치, 동아리, 진로 가운데 하나로 바꿔야 어느 영역인지 압니다.")
        if row["bytes"] > row["limit"]:
            row["issues"].append(f"{row['limit']}바이트를 넘었습니다.")
        if "\n" in text:
            row["issues"].append("줄이 바뀌어 있습니다.")
        for label, words in (("쓰면 안 되는 말일 수 있습니다", [w for w in BAN if re.search(SHAPE.get(w, w), text)]),
                             ("영문을 썼습니다", [w for w in re.findall(r"[A-Za-z]+", text) if w not in ENGLISH])):
            if words:
                row["issues"].append(f"{label}: {', '.join(dict.fromkeys(words))}")
        if same := [gram for gram in _grams(text) if shared[gram] > 1]:
            row["issues"].append(f"다른 학생과 같은 표현이 있습니다: {min(same)}")


COLUMNS = {"줄": r"줄", "학번": r"학번", "반": r"반", "번호": r"번호", "이름": r"이름|성명|학생명", "과목": r"과목명?", "세특": r".*(세특|세부능력|특기사항).*", "검토할 점": r"검토할점"}


def written(path: str) -> dict:
    """이미 써 둔 세특의 표를 읽어 점검한다. 우리 초안과 달리 근거 칸이 없다. 이름 칸과 세특 칸만 있으면 읽는다.
    아테나의 점검 결과(줄, 이름, 검토할 점)도 같은 길로 읽는다."""
    import roster  # 엑셀(xlsx, xls, csv)과 한글의 표를 읽는 길은 명단과 같다
    rows = []
    for grid in roster._grids(Path(path))[1]:
        columns, last = {}, None  # last: 이 표에서 바로 앞에 읽은 줄
        for line in grid:
            cells = [str(int(v) if isinstance(v, float) and v.is_integer() else v).strip() if v is not None else "" for v in line]
            head = {}
            for at, cell in enumerate(cells):
                for name, shape in COLUMNS.items():
                    if name not in head and re.fullmatch(shape, re.sub(r"\s", "", cell)):
                        head[name] = at
                        break
            if "이름" in head and ("세특" in head or "검토할 점" in head):  # 쪽마다 머리 줄이 되풀이되기도 한다
                columns = head
                continue
            if not columns:
                continue
            row = {name: cells[at] if at < len(cells) else "" for name, at in columns.items()}
            text = row.get("세특") or row.get("검토할 점")
            if not row["이름"] and not text:
                continue
            # 누구인지가 모두 빈 줄은 앞 줄과 같은 학생이다. 과목까지 같으면 긴 글이 이어진 것이고, 다르면 칸을 합친 표의 다음 과목이다. 번호만 있고 이름이 빠진 줄은 빠진 채로 보인다
            if last and not any(row.get(k) for k in ("줄", "학번", "번호", "이름")):
                if row.get("과목", "") in ("", last.get("과목", "")):
                    name = "세특" if row.get("세특") else "검토할 점"
                    last[name] = f"{last.get(name, '')} {text}".strip()
                    continue
                row = {**row, **{k: last[k] for k in ("학번", "반", "번호", "이름") if k in last}}
            rows.append(row)
            last = row
    if not rows:
        raise EditError("이름 칸과 세특 칸이 있는 표를 찾지 못했습니다. 머리 줄에 이름(성명)과 세특(세부능력 및 특기사항)이 있는지 봐 주세요.")
    drafts = [{**row, "세특": row.get("세특", ""), "limit": 1500, "noEvidence": False} for row in rows]
    _judge(drafts)
    for row in drafts:
        if not row["세특"]:
            row["issues"] = []
        del row["limit"], row["noEvidence"]
    return {"rows": drafts}


def _sure(data: bytes, spots: list[str], rows: list[dict] = ()) -> list[dict]:
    return [row for row in rows or read(data)["rows"] if row["spot"] in spots and row["세특"] and not row["noEvidence"]]


def save(data: bytes, spots: list[str], target: str) -> None:
    """확인한 학생만 새 엑셀에 담는다."""
    book, rows = Workbook(), _sure(data, spots)
    book.remove(book.active)
    for area in dict.fromkeys(row["area"] for row in rows) or ["세특"]:
        sheet = book.create_sheet(area)
        sheet.append(["학번", "이름", area if area in DRAFT else "특기사항", "바이트", "기재요령"])
        for row in rows:
            if row["area"] == area:
                sheet.append([row["학번"], row["이름"], row["세특"], len(row["세특"].encode("utf-8")), f"{row['year']}학년도 기재요령 적용"])
        neat(sheet, (12, 12, 100, 10, 28))
    _write(target, book.save)


def neat(sheet, widths) -> None:
    """내보내는 시트의 모양을 맞춘다. =로 시작하는 글이 수식이 되지 않게 한다."""
    for line in sheet.iter_rows():
        for cell in line:
            cell.font, cell.alignment = Font(name="맑은 고딕", size=10.5, bold=cell.row == 1), Alignment(vertical="top", wrap_text=True)
            if cell.data_type == "f":
                cell.data_type = "s"
    for column, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(column)].width = width
    sheet.freeze_panes = "A2"


def _write(target: str, put) -> None:
    """다 쓴 뒤에 바꿔 놓는다. 쓰다 실패해도 있던 파일은 그대로다."""
    temp = NamedTemporaryFile(dir=Path(target).parent, delete=False)
    try:
        with temp:
            put(temp)
        os.replace(temp.name, target)
    except PermissionError as error:  # 윈도에서는 엑셀이 열어 둔 파일을 바꾸지 못한다
        raise EditError("저장하지 못했습니다. 같은 이름의 파일이 열려 있으면 닫고 다시 해 주세요.") from error
    finally:
        Path(temp.name).unlink(missing_ok=True)


FORM = {"학년": "학년", "반/번호": "자리", "반": "반", "번호": "번호", "성명": "이름", "과목": "과목", "동아리활동부서명": "과목", "학생개인번호": "개인번호",
        "세부능력및특기사항": "세특", "행동특성및종합의견": "세특", "특기사항": "세특"}


def _area(sheet, heads: dict[str, int]) -> str:
    """양식이 어느 영역인지. 창체 세 영역은 글 칸의 이름이 같아 "영역 구분" 칸의 값으로 가른다. 값을 모르거나 섞였으면 빈 글이다."""
    if "세부능력및특기사항" in heads:
        return "세특"
    if "행동특성및종합의견" in heads:
        return DRAFT[1]
    if "특기사항" not in heads or "영역구분" not in heads:
        return ""
    kinds = {re.sub(r"\s|활동", "", str(value).replace("ㆍ", "·").replace("･", "·")) for r in range(2, sheet.max_row + 1) if (value := sheet.cell(r, heads["영역구분"]).value)}
    return PARTS.get(kinds.pop(), "") if len(kinds) == 1 else ""


def _seat(text: str) -> tuple[int, ...]:
    """학번을 (학년, 반, 번호)로 읽는다. 20103, 2-1-3, 1/3, 3을 읽고, 그 밖의 꼴은 빈 값이다."""
    if whole := re.fullmatch(r"([1-6])(\d{1,2})(\d{2})", text):
        return tuple(map(int, whole.groups()))
    parts = re.findall(r"\d+", text)
    return tuple(map(int, parts)) if len(parts) <= 3 and all(len(part) <= 2 for part in parts) else ()


def fill(data: bytes, spots: list[str], form: bytes, target: str = "", mark: str = "") -> dict:
    """교사가 나이스에서 받은 세특, 행동특성 및 종합의견, 창의적 체험활동 엑셀에 확인한 학생의 글을 채운다. target이 없으면 무엇이 바뀔지만 알려 준다.
    세특 칸만 바꾼다. 이름과 자리가 맞는 학생이 하나일 때만 채우고, 나머지는 짐작하지 않고 missing으로 알린다. mark는 교사가 확인한 때의 양식이다. 그 뒤 바뀌었으면 저장하지 않는다."""
    import cells
    now = hashlib.sha256(form).hexdigest()
    if mark and mark != now:
        raise EditError("확인하는 사이 양식 파일이 바뀌어 저장하지 않았습니다. 다시 채워 주세요.")
    try:
        sheet, *others = load_workbook(io.BytesIO(form)).worksheets
    except Exception as error:  # noqa: BLE001 - 암호가 걸렸거나 엑셀 파일이 아니다
        raise EditError("엑셀 파일을 읽지 못했습니다. 나이스에서 받은 파일을 그대로 골라 주세요.") from error
    heads = {re.sub(r"\s", "", str(cell.value or "")): cell.column for cell in sheet[1]}
    columns, area = {FORM[key]: at for key, at in heads.items() if key in FORM}, _area(sheet, heads)
    seated = {"자리"} <= set(columns) or {"반", "번호"} <= set(columns)
    if others or not seated or not {"학년", "이름", "개인번호", "세특", *(["과목"] if area == "세특" else [])} <= set(columns) or not area:  # 나이스는 시트 하나로 준다. 다른 시트가 있으면 확인하지 않은 초안이 딸려 나갈 수 있다
        raise EditError("나이스에서 받은 학생부 양식이 아닙니다. 나이스의 과목별 세부능력 및 특기사항, 행동특성 및 종합의견, 창의적 체험활동에서 엑셀로 내려받은 파일을 골라 주세요.")
    key, places = lambda name: re.sub(r"\s", "", name), []
    for r in range(2, sheet.max_row + 1):
        line = {name: str(sheet.cell(r, column).value or "").strip() for name, column in columns.items()}
        if line["이름"]:
            places.append({**line, "칸": sheet.cell(r, columns["세특"]).coordinate, "seat": _seat(f"{line['학년']}/{line['자리'] if '자리' in line else line['반'] + '/' + line['번호']}")})
    pairs, drafts = [], read(data)["rows"]
    kinds, drafts = list(dict.fromkeys(row["area"] for row in drafts)), [row for row in drafts if row["area"] == area]
    if not drafts:
        raise EditError(f"고른 양식은 {area} 양식인데 이 초안은 {', '.join(kinds)}입니다. 영역이 맞는 양식을 골라 주세요.")
    for row in _sure(data, spots, drafts):
        number, found = row["학번"], [p for p in places if key(p["이름"]) == key(row["이름"])]
        if seat := _seat(number):
            found = [p for p in found if p["seat"][-len(seat):] == seat]
        elif number:
            found = [p for p in found if p["개인번호"] == number]
        if sum(key(other["이름"]) == key(row["이름"]) and number in ("", other["학번"]) for other in drafts) > 1:
            found = []  # 확인하지 않은 학생까지 보아 초안의 누구인지 가릴 수 없다
        pairs.append((row, found[0] if len(found) == 1 else None))
    used = collections.Counter(place["칸"] for _, place in pairs if place)
    good = [(row, place) for row, place in pairs if place and used[place["칸"]] == 1]
    out = {"filled": len(good), "mark": now, "subject": ", ".join(dict.fromkeys(p["과목"] for p in places if p.get("과목"))) or area,
           "replaced": [p["이름"] for row, p in good if p["세특"] and p["세특"] != row["세특"]],
           "missing": [" ".join(filter(None, [row["학번"], row["이름"]])) for row, place in pairs if not place or used[place["칸"]] > 1]}
    if target and good:
        edits = {place["칸"]: row["세특"] for row, place in good}
        made = cells.patch(form, {sheet.title: {at: cells.Constant(text, "s") for at, text in edits.items()}})
        saved = load_workbook(io.BytesIO(made))[sheet.title]
        if any(saved[cell.coordinate].value != edits.get(cell.coordinate, cell.value) for line in sheet.iter_rows() for cell in line):
            raise EditError("양식이 요청과 다르게 채워져 저장하지 않았습니다.")
        _write(target, lambda file: file.write(made))
    return out
