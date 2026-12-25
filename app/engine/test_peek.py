"""앱 안 미리보기의 엔진 쪽(peek.py): PDF의 쪽과 글자 자리, 워드, 압축 파일의 목록."""
import base64
import io
import zipfile

import pytest
from PIL import Image

import peek
from edit import EditError


def _pdf(pages: list[str], trailer: str = "", rotate: int = 0) -> bytes:
    """글자가 든 작은 PDF를 손으로 짓는다. 쪽마다 글 그리는 명령을 하나씩 준다."""
    parts = ["<< /Type /Catalog /Pages 2 0 R >>",
             f"<< /Type /Pages /Count {len(pages)} /Kids [{' '.join(f'{4 + 2 * n} 0 R' for n in range(len(pages)))}] >>",
             "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for n, body in enumerate(pages):
        parts += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] /Rotate {rotate} /Contents {5 + 2 * n} 0 R /Resources << /Font << /F1 3 0 R >> >> >>",
                  f"<< /Length {len(body)} >>\nstream\n{body}\nendstream"]
    out, at = "%PDF-1.4\n", []
    for n, part in enumerate(parts):
        at.append(len(out))
        out += f"{n + 1} 0 obj\n{part}\nendobj\n"
    table = "".join(f"{place:010d} 00000 n \n" for place in at)
    return (out + f"xref\n0 {len(parts) + 1}\n0000000000 65535 f \n{table}trailer\n<< /Size {len(parts) + 1} /Root 1 0 R {trailer}>>\nstartxref\n{len(out)}\n%%EOF").encode("latin-1")


def _say(text: str, x: int, y: int) -> str:
    return f"BT /F1 20 Tf {x} {y} Td ({text}) Tj ET"


def test_pdf_pages(tmp_path):
    file = tmp_path / "a.pdf"
    file.write_bytes(_pdf([_say("Hello world", 50, 500) + "\n" + _say("Right", 300, 500) + "\n" + _say("Next line", 50, 460), _say("Second", 50, 500)]))
    assert peek.answer({"as": "pdf", "path": str(file)}) == {"sizes": [[400, 600], [400, 600]]}
    image = Image.open(io.BytesIO(base64.b64decode(peek.answer({"as": "leaf", "path": str(file), "page": 1, "width": 800})["image"])))
    assert image.size == (800, 1200)
    assert image.convert("L").crop((100, 160, 400, 220)).getextrema()[0] < 100  # 글자가 그려졌다
    first, second = peek.answer({"as": "words", "path": str(file), "from": 1, "to": 2})["pages"]
    assert [line[4] for line in first] == ["Hello world", "Right", "Next line"]  # 멀리 떨어진 글은 따로, 낱말 사이는 한 줄로
    left, top, wide, high, _ = first[0]
    assert left == pytest.approx(51, abs=2) and wide == pytest.approx(100, abs=8)
    assert 78 < top < 90 and 10 < high < 26  # 위에서부터 잰 자리
    assert [line[4] for line in second] == ["Second"]


def test_turned_page(tmp_path):
    file = tmp_path / "a.pdf"
    file.write_bytes(_pdf(["BT /F1 20 Tf 0 1 -1 0 100 50 Tm (Turned page) Tj ET"], rotate=90))
    assert peek.answer({"as": "pdf", "path": str(file)})["sizes"] == [[600, 400]]
    [[left, top, wide, high, text]] = peek.answer({"as": "words", "path": str(file), "from": 1, "to": 1})["pages"][0]
    assert text == "Turned page" and wide > high * 3 and 40 < left < 60 and 70 < top < 110


def test_locked_pdf(tmp_path):
    file = tmp_path / "a.pdf"
    lock = "ab" * 32
    file.write_bytes(_pdf([_say("Secret", 50, 500)], trailer=f"/ID [<{lock}> <{lock}>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <{lock}> /U <{lock}> >> "))
    with pytest.raises(EditError, match="암호가 걸린 PDF"):
        peek.answer({"as": "pdf", "path": str(file)})
    file.write_bytes(b"%PDF-1.4\nbroken")
    with pytest.raises(EditError, match="PDF를 열지 못했습니다"):
        peek.answer({"as": "pdf", "path": str(file)})


W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'


def _docx(path, body: str, links: str = "", more: dict | None = None):
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    with zipfile.ZipFile(path, "w") as out:
        out.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="emf" ContentType="image/x-emf"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        out.writestr("_rels/.rels", f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="{rel}/officeDocument" Target="word/document.xml"/></Relationships>')
        out.writestr("word/document.xml", f"<w:document {W}><w:body>{body}</w:body></w:document>")
        out.writestr("word/_rels/document.xml.rels", f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{links}</Relationships>')
        for name, data in (more or {}).items():
            out.writestr(name, data)


def _picture(link: str) -> str:
    return f'<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip {link}/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'


def test_word(tmp_path):
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    image = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(image, "PNG")
    say = lambda text: f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>"
    (tmp_path / "비밀.png").write_bytes(image.getvalue())
    _docx(tmp_path / "a.docx",
          say("체험학습 안내 &lt;script&gt;alert(1)&lt;/script&gt;") + _picture('r:embed="p1"') + _picture('r:embed="p2"') + _picture('r:link="p3"') + _picture('r:link="p4"')
          + "<w:tbl><w:tr>" + "".join(f"<w:tc>{say(text)}</w:tc>" for text in ("참가", "28명")) + "</w:tr></w:tbl>"
          + '<w:p><w:hyperlink r:id="h1"><w:r><w:t>누름</w:t></w:r></w:hyperlink></w:p>',
          f'<Relationship Id="p1" Type="{rel}/image" Target="media/1.png"/><Relationship Id="p2" Type="{rel}/image" Target="media/2.emf"/>'
          f'<Relationship Id="p3" Type="{rel}/image" Target="https://evil.example/a.png" TargetMode="External"/><Relationship Id="p4" Type="{rel}/image" Target="file://{tmp_path}/비밀.png" TargetMode="External"/>'
          f'<Relationship Id="h1" Type="{rel}/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>',
          {"word/media/1.png": image.getvalue(), "word/media/2.emf": b"emf"})
    html = peek.answer({"as": "word", "path": str(tmp_path / "a.docx")})["html"]
    assert "체험학습 안내 &lt;script&gt;" in html and "28명</p></td>" in html and "누름" in html
    assert html.count("<img") == 1 and 'src="data:image/png;base64,' in html  # 문서에 든 그림만 보인다
    assert html.count("보일 수 없는 그림") == 3
    assert "<script" not in html and "javascript:" not in html and "evil.example" not in html
    assert "워드와 다를 수 있습니다" in html and "수식" not in html
    _docx(tmp_path / "b.docx", say("넓이") + "<w:p><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></w:p>")
    assert "수식" in peek.answer({"as": "word", "path": str(tmp_path / "b.docx")})["html"]
    (tmp_path / "c.docx").write_bytes(b"\xd0\xcf\x11\xe0")
    with pytest.raises(EditError, match="암호가 걸려 있으면"):
        peek.answer({"as": "word", "path": str(tmp_path / "c.docx")})


def test_zip(tmp_path):
    file = tmp_path / "a.zip"
    with zipfile.ZipFile(file, "w") as out:
        out.writestr("일정/계획.txt", "가나다")
        out.writestr("일정/", "")
        out.writestr("ABCDEFGH.txt", "1234")
    # 옛 윈도 압축 프로그램처럼 이름을 cp949로 적고 utf-8 표시를 뺀다
    old = zipfile.ZipFile(tmp_path / "b.zip", "w")
    old.writestr("ABCDEFGH.txt", "1234")
    old.close()
    (tmp_path / "b.zip").write_bytes((tmp_path / "b.zip").read_bytes().replace(b"ABCDEFGH", "학급명단".encode("cp949")))
    assert peek.answer({"as": "zip", "path": str(file)}) == {"items": [["일정/계획.txt", 9], ["ABCDEFGH.txt", 4]], "total": 2}
    assert peek.answer({"as": "zip", "path": str(tmp_path / "b.zip")})["items"] == [["학급명단.txt", 4]]
    (tmp_path / "c.zip").write_bytes(b"PK\x03\x04broken")
    with pytest.raises(EditError, match="압축 파일을 읽지 못했습니다"):
        peek.answer({"as": "zip", "path": str(tmp_path / "c.zip")})
