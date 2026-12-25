"""스캔한 쪽과 사진의 글자를 이 PC에서 읽는다. 글자 찾기와 읽기는 공개 도구 RapidOCR(PP-OCR 모델)이 한다."""
import re
from functools import lru_cache
from pathlib import Path

from edit import EditError

MODELS = Path(__file__).with_name("ocr")
LONG = 4000  # 그림의 긴 쪽을 이 크기까지만 쓴다. 더 커도 읽는 데는 보탬이 없고 메모리만 쓴다.


@lru_cache(maxsize=1)
def _reader():
    import onnxruntime
    from rapidocr import LangRec, ModelType, OCRVersion, RapidOCR

    onnxruntime.disable_telemetry_events()  # ner.py와 같다

    # 모델의 자리를 바로 적어야 파일이 없을 때 인터넷에서 받으려 하지 않는다.
    # 줄마다 위아래가 뒤집혔는지 보는 단계(cls)는 끈다. 바로 선 숫자 줄도 뒤집어 전화번호와 금액이 틀린다.
    return RapidOCR(params={
        "Global.use_cls": False, "Global.text_score": 0.3, "Global.log_level": "error",
        "Det.model_path": str(MODELS / "PP-OCRv6_det_small.onnx"), "Rec.model_path": str(MODELS / "korean_PP-OCRv5_rec_mobile.onnx"),
        "Rec.ocr_version": OCRVersion.PPOCRV5, "Rec.lang_type": LangRec.KOREAN, "Rec.model_type": ModelType.MOBILE})


def _words(reader, image) -> tuple[float, list]:
    """읽은 글과 그 믿음의 평균. 글줄이 서 있으면 글자는 읽혀도 줄을 잇지 못하므로 믿지 않는다."""
    import numpy as np

    found = reader(np.asarray(image)[:, :, ::-1])
    if found.boxes is None or not len(found.txts):
        return 0, []
    words = [(box[:, 1].mean(), box[:, 0].min(), box[:, 0].max(), box[:, 1].max() - box[:, 1].min(), text) for box, text in zip(found.boxes, found.txts)]
    lying = [right - left > high for _, left, right, high, text in words if len(text) > 2]
    return sum(found.scores) / len(found.scores) if sum(lying) * 2 >= len(lying) else 0, words


def _read(reader, image) -> str:
    image = image.convert("RGB")
    image.thumbnail((LONG, LONG))
    sure, words = _words(reader, image)
    if words and sure < 0.8:  # 옆으로 눕거나 거꾸로 찍은 사진일 수 있다
        sure, words = max([(sure, words), *(_words(reader, image.rotate(turn, expand=True)) for turn in (90, 180, 270))], key=lambda w: w[0])
    # 같은 높이에 있는 글은 한 줄로 잇는다. 붙어 있으면 띄어쓰기로, 떨어져 있으면 표의 칸으로 본다.
    rows = []
    for word in sorted(words):
        if rows and word[0] - rows[-1][-1][0] < min(word[3], rows[-1][-1][3]) * 0.5:
            rows[-1].append(word)
        else:
            rows.append([word])
    lines = []
    for row in rows:
        row.sort(key=lambda w: w[1])
        line = row[0][4]
        for left, right in zip(row, row[1:]):
            line += (" " if right[1] - left[2] < right[3] else " | ") + right[4]
        lines.append(f"| {line} |" if " | " in line else line)
    text = re.sub(r"(?<=\d)[Oo]|[Oo](?=\d)", "0", "\n".join(lines))  # 숫자 옆의 O는 0이다
    return re.sub(r"(?<!\d)(0\d{1,2})[ |]+(\d{3,4})[ |]+(\d{4})(?!\d)", r"\1-\2-\3", text)  # 칸마다 나눠 적은 전화번호를 이어야 가릴 수 있다


def scan(path: str, pages: list[int] | None = None) -> dict[int, str]:
    """쪽마다 읽은 글. pages는 1부터 센 쪽 번호이고, 없으면 모두 읽는다. 사진은 1쪽이다."""
    if not path.lower().endswith(".pdf"):
        from PIL import Image, ImageOps

        try:
            with Image.open(path) as image:
                image.draft("RGB", (LONG, LONG))  # 큰 사진은 처음부터 작게 푼다
                image = ImageOps.exif_transpose(image).convert("RGB")
        except OSError as error:
            if error.errno is not None:  # 디스크 등 PC의 탓이다
                raise
            raise EditError("망가진 사진이라 읽지 못했습니다.") from error
        return {1: _read(_reader(), image)}
    import pypdfium2

    reader, out = _reader(), {}
    try:
        opened = pypdfium2.PdfDocument(path)
    except pypdfium2.PdfiumError as error:
        raise EditError("암호가 걸렸거나 망가진 PDF라 읽지 못했습니다.") from error
    with opened as pdf:
        for number in pages or range(1, len(pdf) + 1):
            page = pdf[number - 1]
            out[number] = _read(reader, page.render(scale=min(200 / 72, LONG / max(page.get_size()))).to_pil())
    return out


SIDE, HEAVY, FEW = 2000, 4 * 2**20, 3  # AI에게 보내는 그림의 긴 쪽, 한 장의 크기, 여러 쪽을 담은 tiff에서 보내는 앞 쪽의 수


def show(path: str, folder: str) -> dict:
    """AI가 눈으로 볼 그림을 folder에 만든다. 찍은 방향대로 세우고, 찍은 곳과 때 같은 덧붙은 정보는 새 그림에 옮기지 않는다."""
    from PIL import Image, ImageOps

    out = []
    with Image.open(path) as image:
        total = getattr(image, "n_frames", 1) if image.format == "TIFF" else 1  # 움직이는 그림은 첫 장면만 본다
        sharp = image.format != "JPEG" and image.format != "MPO"  # 갈무리와 스캔은 글자가 번지지 않게 PNG로 둔다
        image.draft("RGB", (SIDE, SIDE))
        for number in range(min(total, FEW)):
            if number:
                image.seek(number)
            page = ImageOps.exif_transpose(image)
            page = page.convert("RGBA" if page.has_transparency_data else "RGB")
            page.thumbnail((SIDE, SIDE))
            clean = Image.new("RGB", page.size, "white")
            clean.paste(page, mask=page if page.mode == "RGBA" else None)
            file = Path(folder) / f"{number + 1}.png"
            if sharp:
                clean.save(file)
            if not sharp or file.stat().st_size > HEAVY // 3:
                file.unlink(missing_ok=True)
                file = file.with_suffix(".jpg")
                for quality in (90, 75, 50):
                    clean.save(file, quality=quality)
                    if file.stat().st_size <= HEAVY:
                        break
            out.append(str(file))
    return {"files": out, "total": total}
