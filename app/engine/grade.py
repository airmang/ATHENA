"""채점표 엑셀(시트 "기준"과 "채점")을 읽어 점검하고, 교사가 정한 점수만 내보낸다. 점수는 정하지 않는다.
정한 점수는 이 엑셀에 없다. AI가 고칠 수 없게 앱이 일 기록에 따로 둔다(work.cjs의 score)."""
import collections
import re

from openpyxl import Workbook

import setuk

RUBRIC = ["항목", "배점", "채점 기준"]
HEAD = ["학번", "이름", "항목", "답안", "제안 점수", "근거", "검토할 점"]
SCORE = re.compile(r"-?\d+(?:\.\d+)?")
QUOTED = re.compile(r'["“]([^"“”]+)["”]|‘([^‘’]+)’')


def _text(cell) -> str:
    """칸의 글. 답안은 =로 시작할 수 있어(=x+1) 수식으로 들어갔어도 적힌 그대로 읽는다."""
    import sheets
    value = cell.value
    return sheets.plain(int(value) if isinstance(value, float) and value.is_integer() else value, cell.number_format).strip()


def _bare(text: str) -> str:
    return re.sub(r"\s", "", text)


def _number(text: str) -> int | float | None:
    text = re.sub(r"\s*점$", "", text)
    if not SCORE.fullmatch(text):
        return None
    value = float(text)
    return int(value) if value.is_integer() else value


def read(data) -> dict | None:
    """기준 시트와 채점 시트를 머리 줄로 찾아 모은다. 채점 시트만 있어도 채점표다. AI의 제안이 통째로 나가지 않게 한다."""
    found = {}
    for at, sheet in enumerate(setuk.opened(data).worksheets):
        for key, names in (("rows", HEAD), ("rubric", RUBRIC)):
            if not (place := setuk.head(sheet, names)):
                continue
            top, columns = place
            lines = found.setdefault(key, [])
            for r in range(top + 1, sheet.max_row + 1):
                row = {name: _text(sheet.cell(r, columns[name])) for name in names}
                if row["항목"] or row.get("답안"):
                    lines.append({**row, "spot": f"{at}!{sheet.cell(r, columns['답안']).coordinate}"} if key == "rows" else row)
            break
    return {"rubric": [], **found} if "rows" in found else None


def check(data) -> dict | None:
    """줄마다 배점과 기준, 볼 곳(issues), 점수를 정할 수 없는 까닭(blocked)을 더한다. issues는 표 전체에서 볼 곳이다."""
    found = read(data)
    if not found:
        return None
    issues, items, rows = [], {}, found["rows"]
    if not found["rubric"]:
        issues.append(f"기준 시트가 없거나 비어 있어 점수를 정할 수 없습니다. 머리 칸이 {', '.join(RUBRIC)}인 시트를 채점표에 넣어 달라고 해 주세요.")
    for item in found["rubric"]:
        name, most = item["항목"], _number(item["배점"])
        item["배점"] = most if most and most > 0 else None
        if name in items:
            issues.append(f"기준에 {name} 항목이 두 번 있습니다.")
            item = {**item, "배점": None}  # 어느 배점인지 모른다
        elif not item["배점"]:
            issues.append(f"기준의 {name} 배점이 0보다 큰 숫자가 아닙니다.")
        items[name] = item
    seats = collections.Counter((row["학번"], row["이름"], row["항목"]) for row in rows)
    for row in rows:
        row["issues"], item, score = [], items.get(row["항목"], {}), _number(row["제안 점수"])
        row["배점"], row["채점 기준"] = item.get("배점"), item.get("채점 기준", "")
        if not row["학번"] and not row["이름"]:
            row["blocked"] = "학번과 이름이 비어 있어 누구의 답안인지 알 수 없습니다."
        elif seats[row["학번"], row["이름"], row["항목"]] > 1:
            row["blocked"] = f"학번과 이름, 항목이 같은 줄이 겹쳐 점수를 정할 수 없습니다. 채점표에서 {'겹친 줄을 고쳐' if row['학번'] else '학번을 채워'} 주세요."
        elif not row["배점"]:
            row["blocked"] = "기준에서 이 항목의 배점을 알 수 없어 점수를 정할 수 없습니다."
        else:
            row["blocked"] = ""
        if row["제안 점수"] and score is None:
            row["issues"].append("제안 점수가 숫자가 아닙니다.")
        elif score is not None and score < 0:
            row["issues"].append("제안 점수가 0보다 작습니다.")
        elif score and row["배점"] and score > row["배점"]:
            row["issues"].append(f"제안 점수가 배점 {row['배점']}점을 넘었습니다.")
        if not row["답안"] and score and score > 0:
            row["issues"].append("답안이 비어 있는데 점수를 제안했습니다.")
        for quote in filter(None, sum(QUOTED.findall(row["근거"]), ())):
            if _bare(quote) not in _bare(row["답안"]):
                row["issues"].append(f"근거에 옮긴 말이 답안에 없습니다: {quote}")
    for number, name in _students(rows):
        if gone := [item for item in items if not seats[number, name, item]]:
            issues.append(f"{f'{number} {name}'.strip()}: {', '.join(gone)} 줄이 없습니다.")
    return {**found, "issues": issues}


def astray(rows: list[dict], given: list[str], said: str = "") -> list[str]:
    """AI가 옮긴 답안이 넣은 자료의 글(given)에도 대화에 적은 글(said)에도 없는 줄의 자리. 읽은 자료가 없으면 견주지 않는다."""
    if not any(map(_bare, given)):
        return []
    source = _bare("\n".join([*given, said]))
    return [row["spot"] for row in rows if _bare(row["답안"]) not in source]


def _students(rows: list[dict]) -> list[tuple[str, str]]:
    return list(dict.fromkeys((row["학번"], row["이름"]) for row in rows if row["학번"] or row["이름"]))


def save(data, scores: dict[str, dict], target: str) -> None:
    """정한 점수만 담는다. scores는 줄의 자리(spot)마다 {score, hint(정할 때의 제안), at(정한 때)}이다."""
    found, book = check(data), Workbook()
    items = list(dict.fromkeys(item["항목"] for item in found["rubric"]))
    done = {(row["학번"], row["이름"], row["항목"]): scores[row["spot"]]["score"] for row in found["rows"] if row["spot"] in scores}
    sheet = book.active
    sheet.title = "점수"
    sheet.append(["학번", "이름", *items, "합계"])
    for who in _students(found["rows"]):
        line = [done.get((*who, item)) for item in items]
        sheet.append([*who, *line, None if None in line else round(sum(line), 6)])
    setuk.neat(sheet, [12, 12] + [12] * len(items) + [12])
    sheet = book.create_sheet("기록")
    sheet.append(["학번", "이름", "항목", "제안", "정한 점수", "정한 때", "배점", "채점 기준"])
    for row in found["rows"]:
        if mine := scores.get(row["spot"]):
            hint = _number(mine["hint"])
            sheet.append([row["학번"], row["이름"], row["항목"], mine["hint"] if hint is None else hint, mine["score"], mine["at"], row["배점"], row["채점 기준"]])
    setuk.neat(sheet, (12, 12, 16, 10, 10, 18, 10, 70))
    setuk._write(target, book.save)
