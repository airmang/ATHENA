"""앱 안 미리보기(app/peek.cjs)가 부르는 것. PDF의 쪽 그림과 글자 자리, 워드를 HTML로, 압축 파일의 목록. 파일은 읽기만 한다."""
import base64
import ctypes
import io
import zipfile

from edit import EditError

ITEMS = 2000  # 압축 파일의 목록은 이만큼까지만 보인다


def _open(path: str):
    import pypdfium2

    try:
        return pypdfium2.PdfDocument(path)
    except pypdfium2.PdfiumError as error:
        locked = error.err_code == pypdfium2.raw.FPDF_ERR_PASSWORD
        raise EditError("암호가 걸린 PDF라 여기서 볼 수 없습니다." if locked else "PDF를 열지 못했습니다. 파일이 손상됐을 수 있습니다.") from error


def leaf(path: str, number: int, width: int) -> str:
    """한 쪽을 그림으로. 적어 넣은 양식 칸과 주석도 그린다."""
    with _open(path) as pdf:
        pdf.init_forms()
        page = pdf[number - 1]
        out = io.BytesIO()
        page.render(scale=width / page.get_width()).to_pil().convert("RGB").save(out, "JPEG", quality=88)
        return base64.b64encode(out.getvalue()).decode()


def _lines(page) -> list[list]:
    """쪽의 글줄 [왼쪽, 위, 너비, 높이, 글]. 그림 위에 투명하게 얹어 글자를 고르고 찾게 한다.
    한 줄이라도 표의 칸처럼 글자 높이보다 멀리 떨어진 글은 따로 준다. 자리는 쪽의 왼쪽 위에서 잰 포인트다."""
    import pypdfium2.raw as raw

    text, (wide, high) = page.get_textpage(), page.get_size()
    x, y, box = ctypes.c_int(), ctypes.c_int(), [ctypes.c_double() for _ in range(4)]

    def place(left: float, top: float) -> tuple[float, float]:  # 돌려 둔 쪽과 잘라 낸 가장자리를 PDFium이 셈한다. 0.1포인트까지 본다
        raw.FPDF_PageToDevice(page, 0, 0, round(wide * 10), round(high * 10), 0, left, top, x, y)
        return x.value / 10, y.value / 10

    lines, now = [], None
    for n in range(text.count_chars()):
        code = raw.FPDFText_GetUnicode(text, n)
        if code in (10, 13):
            now = None
            continue
        letter = chr(code) if code and not 0xD800 <= code < 0xE000 else ""
        if not letter.strip():
            if now and letter:
                now[4] += " "
            continue
        raw.FPDFText_GetCharBox(text, n, *box)
        left, right, low, top = (value.value for value in box)
        (a, b), (c, d) = place(left, top), place(right, low)
        a, b, c, d = min(a, c), min(b, d), max(a, c), max(b, d)
        if now and (a - now[2] > max(d - b, now[3] - now[1]) or a < now[0] - 1 or b > now[3] or d < now[1]):
            now = None
        if now:
            now[:] = [min(now[0], a), min(now[1], b), max(now[2], c), max(now[3], d), now[4] + letter]
        else:
            now = [a, b, c, d, letter]
            lines.append(now)
    return [[round(a, 1), round(b, 1), round(c - a, 1), round(d - b, 1), said.rstrip()] for a, b, c, d, said in lines]


def words(path: str, first: int, last: int) -> list[list]:
    with _open(path) as pdf:
        return [_lines(pdf[n]) for n in range(first - 1, min(last, len(pdf)))]


def _name(item: zipfile.ZipInfo) -> str:
    """utf-8이라고 적지 않은 이름은 옛 윈도 압축 프로그램이 cp949로 적은 것이 많다."""
    if item.flag_bits & 0x800:
        return item.filename
    raw = item.orig_filename.encode("cp437", "replace")
    for code in ("utf-8", "cp949"):
        try:
            return raw.decode(code)
        except UnicodeDecodeError:
            pass
    return item.filename


def listed(path: str) -> dict:
    try:
        with zipfile.ZipFile(path) as file:
            items = [item for item in file.infolist() if not item.is_dir()]
    except (zipfile.BadZipFile, NotImplementedError) as error:
        raise EditError("압축 파일을 읽지 못했습니다. 파일이 손상됐을 수 있습니다.") from error
    return {"items": [[_name(item), item.file_size] for item in items[:ITEMS]], "total": len(items)}


def answer(ask: dict) -> dict:
    path = ask["path"]
    if ask["as"] == "pdf":
        with _open(path) as pdf:
            return {"sizes": [[round(side, 1) for side in pdf.get_page_size(n)] for n in range(len(pdf))]}
    if ask["as"] == "leaf":
        return {"image": leaf(path, ask["page"], ask["width"])}
    if ask["as"] == "words":
        return {"pages": words(path, ask["from"], ask["to"])}
    if ask["as"] == "zip":
        return listed(path)
    import word
    return {"html": word.show(path)}
