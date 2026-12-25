"""PDF 앞쪽을 그림으로 그린다. 파일 화면에서 훑어볼 때만 쓰고 원본은 읽기만 한다."""
import base64
import io

import edit

MOST = 20


def html(path: str) -> str:
    import pypdfium2

    try:
        pdf = pypdfium2.PdfDocument(path)
    except pypdfium2.PdfiumError as error:
        raise edit.EditError("암호가 걸려 있거나 깨진 PDF라 여기서 보지 못합니다.") from error
    with pdf:
        out = []
        for number in range(min(len(pdf), MOST)):
            page, data = pdf[number], io.BytesIO()
            page.render(scale=min(2, 1100 / page.get_width())).to_pil().convert("RGB").save(data, "JPEG", quality=80)
            out.append(f'<div class="hwpx-preview-page"><img alt="" src="data:image/jpeg;base64,{base64.b64encode(data.getvalue()).decode()}"></div>')
        more = f"<p>앞 {MOST}쪽만 보입니다. 나머지는 열어서 보세요.</p>" if len(pdf) > MOST else ""
    return f"<!doctype html><meta charset='utf-8'><style>body{{margin:0;font:14px sans-serif}}.hwpx-preview-page{{width:800px;margin:0 auto 12px;background:#fff}}img{{display:block;width:100%}}p{{text-align:center}}</style>{''.join(out)}{more}"
