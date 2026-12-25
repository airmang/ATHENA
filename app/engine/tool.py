"""교사가 말로 만든 화면 도구(작은 웹앱). 코드에는 학생 자료를 넣지 않는다. 도구가 앱 안에서 돌 때 앱이 연결한 자료만 건넨다."""
import csv
import html
import io
import json
import re
from datetime import date, datetime, time
from pathlib import Path

# 앱도 같은 정책을 머리로 한 번 더 건다(main.cjs). 도구는 인터넷과 다른 파일에 닿지 못한다. 보호를 끈 일에서 인터넷을 쓴다고 적은 도구에만 넣지 않는다.
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; webrtc 'block'"
HEAD = '<script type="application/json" id="athena-tool">'
OPEN, CLOSE = "</head><body>\n", "\n</body></html>\n"
MARK = re.compile(r"\[[가-힣]{1,6}\d+\]")  # 앱이 이름 대신 넣은 표시
PRIVATE = re.compile(
    # 전화는 국내 식별 번호로 시작해야 한다. 좌표의 소수 부분은 제외한다.
    r"(?<![\d.])(?:0|\+82[-. ]?)(?:1[016789]|2|3[1-3]|4[1-4]|5[0-5]|6[1-4]|70)\)?[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)"
    r"|(?<!\d)\d{6}[ \t]?-[ \t]?\d{7}(?!\d)"
    r"|[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,63}(?![a-zA-Z0-9-])"
)
OUTSIDE = re.compile(r"""(?:src|href|action)\s*=\s*["']?\s*(?:[a-z]+:)?//|@import|\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b""", re.I)
# 따옴표나 괄호, 등호 바로 뒤에서 시작하는 주소. 인터넷을 쓰는 도구에서도 열리지 않는다. SVG의 이름공간은 주소가 아니라 이름이다.
PLAIN = re.compile(r"""["'`(=]\s*((?:http|ws)://(?!www\.w3\.org/)[\w\[$]|file:/)""", re.I)
XMLNS = re.compile(r"""\bxmlns(?::[\w-]+)?\s*=\s*(["']).*?\1""", re.I)
LIMIT, ROWS, COLUMNS = 400_000, 20_000, 80


def build(name: str, body: str, about: str, uses: list[dict], internet: bool = False, may: bool = False) -> str:
    """AI가 준 본문에 문서 틀을 씌운다. 거절할 까닭이 있으면 ValueError. internet: 인터넷을 쓰는 도구, may: 보호를 끈 일이라 쓸 수 있음"""
    body = USES.sub("", body)
    if not body.strip():
        raise ValueError("body가 비어 있습니다.")
    if len(body.encode("utf-8")) > LIMIT:
        raise ValueError("도구가 너무 큽니다. 400KB 안으로 줄이세요.")
    if re.search(r"<\s*/?\s*(?:html|head|body)\b", body, re.I):
        raise ValueError("body에는 <body> 안에 들어갈 것만 적습니다. <html>, <head>, <body> 태그를 빼세요.")
    found = MARK.search(body)
    if found:
        raise ValueError(f"코드에 학생 자료를 적지 않습니다({found[0]}). 자료는 uses에 적고 athena.rows로 읽으세요.")
    if PRIVATE.search(body) or PRIVATE.search(about):
        raise ValueError("코드나 설명에 연락처나 개인정보를 직접 적지 마세요. 자료는 uses에 적고 athena.rows로 읽으세요.")
    found = OUTSIDE.search(body)
    if found and not (internet and may):
        if may:
            raise ValueError(f"인터넷을 쓰는 도구({found[0].strip()})면 internet=true로 다시 만드세요.")
        raise ValueError(f"도구는 인터넷에 나가지 못합니다({found[0].strip()}). 밖의 스크립트, 글꼴, 그림, 링크, 서버 요청을 빼고 순수 HTML, CSS, JS로 만드세요.")
    internet = internet and may
    found = PLAIN.search(XMLNS.sub("", body)) if internet else None
    if found:
        raise ValueError(f"{found[1].split(':')[0]}: 주소는 열리지 않습니다. https 주소로 쓰세요(웹소켓은 wss).")
    meta = json.dumps({"about": about.strip()[:200], "uses": uses, **({"internet": True} if internet else {})}, ensure_ascii=False).replace("<", "\\u003c")
    policy = "" if internet else f'<meta http-equiv="Content-Security-Policy" content="{CSP}">'
    return (f'<!doctype html>\n<html lang="ko"><head><meta charset="utf-8">{policy}'
            f"<title>{html.escape(name)}</title>\n{HEAD}{meta}</script>\n{OPEN}{body.strip()}{CLOSE}")


def meta_of(text: str) -> dict:
    try:
        return json.loads(text[text.index(HEAD) + len(HEAD):].split("</script>", 1)[0])
    except ValueError:
        return {}


USES = re.compile(r"\A\s*<!-- athena\.rows .*?-->\s*", re.S)


def body_of(text: str) -> str:
    """AI가 고칠 때 다시 읽는 본문. 맨 위에 지금 연결한 자료와 그 번호를 한 줄로 알린다(build가 다시 떼어 낸다)."""
    start, end = text.find(OPEN), text.rfind(CLOSE.strip())
    uses = meta_of(text).get("uses") or []
    note = "<!-- athena.rows 번호: " + (", ".join(f"{k}={u['file']}" + (f"[{u['sheet']}]" if u.get("sheet") else "") for k, u in enumerate(uses)) or "연결한 자료 없음") + ". uses를 주지 않으면 그대로 둔다 -->\n"
    return note + text[start + len(OPEN):end].strip() if 0 <= start < end else text


def pick(names: list[str], sheet: str) -> None:
    import edit
    if sheet not in names:
        raise edit.EditError(f"'{sheet}' 시트가 없습니다. 있는 시트: {', '.join(names)}")


def rows(path: str, sheet: str = "") -> dict:
    """엑셀이나 csv의 줄을 실제 값 그대로. 도구에 건네므로 글, 숫자, 참거짓, 빈 칸만 남긴다."""
    def plain(value):
        if isinstance(value, (datetime, date, time)):
            text = value.isoformat()
            return text[:10] if isinstance(value, datetime) and text.endswith("T00:00:00") else text
        return value if value is None or isinstance(value, (str, int, float, bool)) else sheets.plain(value)

    import edit
    import sheets
    file, out, left = Path(path), {}, ROWS
    if file.suffix.lower() == ".csv":
        import privacy
        grids = {file.stem: csv.reader(io.StringIO(privacy._decode(file.read_bytes())))}
    else:
        # 수식 칸은 앱의 미리보기와 같은 값으로 준다: 앱이 계산한 값, 계산하지 못했으면 파일에 저장된 값
        from openpyxl import load_workbook
        data = file.read_bytes()
        book = load_workbook(io.BytesIO(data))
        if sheet:
            pick(book.sheetnames, sheet)
        made, saved = sheets.values(data, book)

        def grid_of(s):
            found, kept = made.get(s.title, {}), saved.get(s.title, {})
            for row in s.iter_rows():
                yield [(found[c.coordinate] if found[c.coordinate] is not None else kept.get(c.coordinate)) if c.coordinate in found else c.value for c in row]
        grids = {s.title: grid_of(s) for s in book.worksheets if not sheet or s.title == sheet}
    # 잘린 자료로 세면 틀린 수가 나온다. 넘치면 일부만 주지 않고 읽지 않는다.
    for name, grid in grids.items():
        out[name] = []
        for row in grid:
            cells = [plain(v) for v in row]
            while cells and cells[-1] in (None, ""):
                cells.pop()
            if len(cells) > COLUMNS:
                raise edit.EditError(f"자료의 열이 너무 많아 도구에 주지 못했습니다({COLUMNS}열까지).")
            out[name].append(cells)
        while out[name] and not out[name][-1]:
            out[name].pop()
        left -= len(out[name])
        if left < 0:
            raise edit.EditError(f"자료가 너무 커서 도구에 주지 못했습니다({ROWS:,}줄까지). 읽을 시트를 하나로 좁혀 다시 만들어 달라고 해 주세요.")
    return {"sheets": out}
