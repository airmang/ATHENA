"""세특 초안 엑셀을 점검하고, 교사가 확인한 학생만 내보낸다. 문장은 고치지 않는다.
점검 항목은 교사가 쓰던 setuk-writing 스킬의 audit_setuk.py에서 왔다. 낱말은 글자만 보므로 걸리면 문맥을 본다."""
import collections
import io
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font

import sheets
from edit import EditError

HEAD = ["학번", "이름", "세특", "근거 수준", "근거", "검토할 점"]
GUIDE_YEAR = "2026"  # 제목에 빠졌을 때 쓰는 앱 내장 세특 기재요령 학년도
BAN = ["대회", "출품", "본선", "수상", "자격증", "인증", "모의고사", "전국연합", "연구보고서", "소논문", "논문", "출간", "특허", "장학", "방과후", "MOOC",
       "대학교", "성적", "등급", "석차", "만점", "1등", "나의"]
ENGLISH = {"AI", "SNS", "PPT", "UCC", "IT", "CEO", "PD", "TV", "CF", "POP", "PAPS"}


def read(data: bytes) -> dict | None:
    """모든 세특 시트의 학생을 모은다. 세특 시트가 없으면 None."""
    found = None
    for at, sheet in enumerate(load_workbook(io.BytesIO(data)).worksheets):
        for head in sheet.iter_rows(max_row=5):
            columns = {str(cell.value).strip(): cell.column for cell in head if cell.value is not None}
            if not set(HEAD) <= set(columns):
                continue
            title = str(sheet.cell(1, 1).value or "") if head[0].row > 1 else ""
            size = re.search(r"(\d[\d,]*)\s*바이트", title)
            limit = int(size[1].replace(",", "")) if size else 1500
            year = re.search(r"(\d{4})\s*학년도\s*기재요령", title)
            if found is None:
                found = {"title": title, "limit": limit, "rows": []}
            ranges = sheets.array_ranges(sheet)
            for r in range(head[0].row + 1, sheet.max_row + 1):
                row = {name: str(sheet.cell(r, columns[name]).value or "").strip() for name in HEAD}
                if row["세특"].startswith("="):  # 수식은 가리키는 칸이 바뀌면 글도 바뀌어 확인받을 수 없다
                    row["세특"] = ""
                if sheets._formula(sheet.cell(r, columns["근거"]), ranges):
                    row["근거"] = ""
                if row["학번"] or row["이름"]:
                    found["rows"].append({**row, "spot": f"{at}!{sheet.cell(r, columns['세특']).coordinate}",
                                          "noEvidence": not row["근거"], "limit": limit,
                                          "year": year[1] if year else GUIDE_YEAR})
            break
    return found


def _grams(text: str) -> set[str]:
    words = re.sub(r"[^\w\s]", " ", text).split()
    return {" ".join(words[i:i + 6]) for i in range(len(words) - 5)}


def check(data: bytes) -> dict | None:
    """학생마다 바이트와 볼 곳을 더한다."""
    found = read(data)
    if not found:
        return None
    _judge(found["rows"])
    return found


def _judge(rows: list[dict]) -> None:
    shared = collections.Counter(gram for row in rows for gram in _grams(row["세특"]))
    for row in rows:
        text = row["세특"]
        row["bytes"] = len(text.encode("utf-8"))
        row["issues"] = [] if text else ["초안이 없거나 수식입니다."]
        if text and row["noEvidence"]:
            row["issues"].append("근거가 비어 있거나 수식이어서 확인하거나 내보낼 수 없습니다.")
        if row["bytes"] > row["limit"]:
            row["issues"].append(f"{row['limit']}바이트를 넘었습니다.")
        if "\n" in text:
            row["issues"].append("줄이 바뀌어 있습니다.")
        for label, words in (("쓰면 안 되는 말일 수 있습니다", [w for w in BAN if w in text]),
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


def save(data: bytes, spots: list[str], target: str) -> None:
    """확인한 학생만 새 엑셀에 담는다."""
    found, book = read(data), Workbook()
    sheet = book.active
    sheet.title = "세특"
    sheet.append(["학번", "이름", "세특", "바이트", "기재요령"])
    for row in found["rows"]:
        if row["spot"] in spots and row["세특"] and not row["noEvidence"]:
            sheet.append([row["학번"], row["이름"], row["세특"], len(row["세특"].encode("utf-8")),
                          f"{row['year']}학년도 기재요령 적용"])
    for line in sheet.iter_rows():
        for cell in line:
            cell.font, cell.alignment = Font(name="맑은 고딕", size=10.5, bold=cell.row == 1), Alignment(vertical="top", wrap_text=True)
            if cell.data_type == "f":
                cell.data_type = "s"
    for column, width in zip("ABCDE", (12, 12, 100, 10, 28)):
        sheet.column_dimensions[column].width = width
    sheet.freeze_panes = "A2"
    temp = NamedTemporaryFile(dir=Path(target).parent, delete=False)
    try:
        with temp:
            book.save(temp)
        os.replace(temp.name, target)
    finally:
        Path(temp.name).unlink(missing_ok=True)
