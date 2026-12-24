"""스캔한 쪽과 사진의 글자를 이 PC에서 읽는다. 글자 찾기와 읽기는 공개 도구 RapidOCR(PP-OCR 모델)이 한다."""
import re
from functools import lru_cache
from pathlib import Path

MODELS = Path(__file__).with_name("ocr")
LONG = 4000  # 그림의 긴 쪽을 이 크기까지만 쓴다. 더 커도 읽는 데는 보탬이 없고 메모리만 쓴다.


@lru_cache(maxsize=1)
def _reader():
    from rapidocr import LangRec, ModelType, OCRVersion, RapidOCR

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

        with Image.open(path) as image:
            image.draft("RGB", (LONG, LONG))  # 큰 사진은 처음부터 작게 푼다
            return {1: _read(_reader(), ImageOps.exif_transpose(image))}
    import pypdfium2

    reader, out = _reader(), {}
    with pypdfium2.PdfDocument(path) as pdf:
        for number in pages or range(1, len(pdf) + 1):
            page = pdf[number - 1]
            out[number] = _read(reader, page.render(scale=min(200 / 72, LONG / max(page.get_size()))).to_pil())
    return out
