"""파일 화면의 PDF 미리보기: 앞쪽만 그림으로 그리고, 열지 못하면 까닭을 말한다."""
import pypdfium2
import pytest

import cli
import edit
import pdfpages


def test_pages(tmp_path, monkeypatch):
    file = tmp_path / "안내.pdf"
    with pypdfium2.PdfDocument.new() as pdf:
        for _ in range(3):
            pdf.new_page(300, 400)
        pdf.save(file)
    before = file.read_bytes()
    assert cli.answer({"do": "pages", "path": str(file)})["html"].count("data:image/jpeg") == 3
    monkeypatch.setattr(pdfpages, "MOST", 2)
    html = pdfpages.html(str(file))
    assert html.count("data:image/jpeg") == 2 and "앞 2쪽만" in html
    assert file.read_bytes() == before
    file.write_bytes(b"%PDF-1.4 broken")
    with pytest.raises(edit.EditError, match="PDF"):
        pdfpages.html(str(file))
