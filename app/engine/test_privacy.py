"""정해진 글로 하는 회귀 확인이다. 놓치는 비율은 measure_privacy.py로 잰다."""
import io
import json
import os
import re
import socket
import sys
import time
import zipfile
from contextlib import contextmanager
from copy import deepcopy
from html import unescape
from pathlib import Path
from unittest.mock import Mock

import pytest
from hwpx import HwpxDocument
from openpyxl import Workbook, load_workbook
from openpyxl.worksheet.datavalidation import DataValidation
from pptx import Presentation

import privacy
from edit import EditError, _nodes
from spots import own_text


def test_추출한_64개_파일은_다시_읽거나_해시하지_않는다(tmp_path, monkeypatch):
    files = [tmp_path / f"{n}.txt" for n in range(65)]
    for path in files:
        path.write_text(path.name, encoding="utf-8")
    if sys.platform == "linux":
        # 막 저장한 파일과 같은 틱의 덮어쓰기는 구별할 수 없다. 성긴 시계가 파일 시각을 지난 뒤부터 재사용을 잰다.
        # 새 커널은 파일 시각을 더 촘촘히 찍어, 시계가 한 번 바뀌어도 파일 시각보다 앞일 수 있다.
        saved = max(path.stat().st_ctime_ns for path in files)
        while time.clock_gettime_ns(5) <= saved:  # CLOCK_REALTIME_COARSE
            os.sched_yield()
    read = []
    original = Path.open

    @contextmanager
    def counted(path, *args, **kwargs):
        with original(path, *args, **kwargs) as stream:
            yield stream
            if stream.tell():
                read.append(path)

    monkeypatch.setattr(Path, "open", counted)
    digest = Mock(wraps=privacy.sha256)
    monkeypatch.setattr(privacy, "sha256", digest)
    for _ in range(2):
        for path in files[:64]:
            assert privacy.extract(path)[0] == [path.name]
    assert read == files[:64]
    assert digest.call_count == 64
    privacy.extract(files[64])
    privacy.extract(files[0])
    assert digest.call_count == 66


def test_추출한_파일과_같은_크기와_시각이라도_바뀐_내용을_읽는다(tmp_path):
    path = tmp_path / "자료.txt"
    path.write_text("김하나", encoding="utf-8")
    before = path.stat()
    assert privacy.extract(path)[0] == ["김하나"]
    path.write_text("박서준", encoding="utf-8")
    os.utime(path, ns=(before.st_atime_ns, before.st_mtime_ns))
    assert privacy.extract(path)[0] == ["박서준"]
    assert privacy.extract(path, "김하나".encode())[0] == ["김하나"]
    assert privacy.extract(path)[0] == ["박서준"]


def test_추출한_파일을_열어둔_채로_덮어써도_바뀐_내용을_읽는다(tmp_path):
    path = tmp_path / "기록.txt"
    path.write_text("김하나", encoding="utf-8")
    before = path.stat()
    with path.open("r+b") as editor:
        for name in ("김하나", "박서준", "이서연"):
            editor.seek(0)
            editor.write(name.encode())
            editor.flush()
            os.utime(path, ns=(before.st_atime_ns, before.st_mtime_ns))
            assert privacy.extract(path)[0] == [name]


def masked(*texts, tables=()):
    book = privacy.Book()
    book.taken = "".join(texts).replace(" ", "")
    privacy.find(book, list(texts), list(tables))
    return book, [book.mask(t) for t in texts]


def test_같은_사람은_한_가명이고_조사를_맞춰_되돌린다():
    book, (a, b) = masked("김민준 학생이 이서연과 다퉜다. 담임 박지후 선생님이 상담함.", "민준이가 먼저 사과했다.")
    fake = next(p["fake"] for p in book.pairs if p["real"] == "김민준")
    assert not any(n in a + b for n in ("민준", "서연", "지후"))
    assert book.unmask(a).startswith("김민준 학생이 이서연과") and book.unmask(b) == "민준이가 먼저 사과했다."
    assert book.unmask(f"{fake}는 왔다. {fake}를 불렀다.") == "김민준은 왔다. 김민준을 불렀다."


def test_이름에_붙인_이는_받침_없는_이름으로_되돌릴_때_뺀다():
    book = privacy.Book()
    book.add("김지우", "이름"); book.add("김민준", "이름"); book.link_given()
    assert book.unmask("[학생이름1]이가 먼저 왔고 [학생이름1]이는 [학생이름2]이를 기다렸다. [학생이름1]이도 [학생이름2]이한테 [학생이름1]이와 간다고 했다.") \
        == "지우가 먼저 왔고 지우는 민준이를 기다렸다. 지우도 민준이한테 지우와 간다고 했다."
    assert book.unmask("[학생이름2]이가 [학생이름2]이랑 [학생이름1]이랑 [학생1]이가") == "민준이가 민준이랑 지우랑 김지우가"
    assert book.unmask("[학생이름1]이 왔다. [학생이름2]이 왔다. [학생1] 이는 사실이다.") == "지우가 왔다. 민준이 왔다. 김지우 이는 사실이다."
    assert book.unmask("[학생1]이의신청서, [학생1]이야기, [학생이름1]이한테는, [학생이름1]이가.") == "김지우이의신청서, 김지우이야기, 지우한테는, 지우가."


def test_두_꼴을_나란히_적은_조사는_고르지_않는다():
    book = privacy.Book()
    book.add("김하나", "이름"); book.add("박서준", "이름")
    for text in ("김하나은(는) 김하나이(가) 김하나을(를) 김하나과(와) 김하나은/는 김하나으로(로)", "박서준은(는) 박서준는(은) 박서준가/이"):
        assert book.unmask(book.mask(text)) == text
    assert book.unmask("[학생1]은 (는개가 내린 날) 왔다. [학생1]을/[학생2]를") == "김하나는 (는개가 내린 날) 왔다. 김하나를/박서준을"
    assert book.unmask("[학생1]이 (가) 문항을 풀었다. [학생1]은(는개가) [학생1]이 (이 반 반장)") == "김하나가 (가) 문항을 풀었다. 김하나는(는개가) 김하나가 (이 반 반장)"


def test_AI가_손대지_않은_글은_조사가_틀렸어도_원래대로_돌아온다(tmp_path):
    from hwpx import HwpxDocument
    lines = ["학생 김하나을 불렀다.", "학생 김하나은 왔다.", "김하나은(는) 확인함", "학생 박서준은 갔다."]
    paper, note, sheet = tmp_path / "기록.hwpx", tmp_path / "기록.txt", tmp_path / "기록.xlsx"
    document = HwpxDocument.new()
    for line in lines:
        document.add_paragraph(line)
    document.save(str(paper)); note.write_text("\n".join(lines), encoding="utf-8")
    book = Workbook()
    for line in lines:
        book.active.append([line])
    book.save(sheet)
    desk, pairs = tmp_path / "desk", str(tmp_path / "b.json")
    desk.mkdir()
    out = privacy.send(pairs, True, {}, [{"path": str(f), "name": f.name, "folder": str(desk)} for f in (paper, note, sheet)])
    placed = [desk / f["name"] for f in out["files"]]
    assert not any("김하나" in line or "박서준" in line for file in placed for line in privacy.extract(file)[0])
    fake = next(p["fake"] for p in privacy.Book(pairs).pairs if p["real"] == "김하나")
    # AI가 한 줄만 고쳤다. 고친 줄의 조사는 이름에 맞추고 나머지는 그대로 둔다.
    placed[1].write_text(placed[1].read_text(encoding="utf-8").replace("왔다.", "늦게 왔다."), encoding="utf-8")
    privacy.receive(pairs, {}, [{"path": str(f), "target": str(tmp_path / ("결과" + f.suffix))} for f in placed])
    for ext in (".hwpx", ".xlsx"):
        assert [line for line in privacy.extract(tmp_path / ("결과" + ext))[0] if "김하나" in line or "박서준" in line] == lines
    assert (tmp_path / "결과.txt").read_text(encoding="utf-8").split("\n") == [lines[0], "학생 김하나는 늦게 왔다.", *lines[2:]]
    assert privacy.receive(pairs, {"text": f"{fake}을 만났다."}, [])["texts"]["text"] == "김하나를 만났다."


def test_조사가_달라져도_글_조각마다의_글자_모양을_지킨다(tmp_path):
    from openpyxl.cell.rich_text import CellRichText, TextBlock
    from openpyxl.cell.text import InlineFont
    from pptx import Presentation
    bold = lambda text: TextBlock(InlineFont(b=True), text)
    deck, sheet, desk, pairs = tmp_path / "발표.pptx", tmp_path / "표.xlsx", tmp_path / "desk", str(tmp_path / "b.json")
    desk.mkdir()
    slides = Presentation()
    paragraph = slides.slides.add_slide(slides.slide_layouts[0]).shapes[0].text_frame.paragraphs[0]
    for text in ("학생 ", "김하나은", " 왔다."):
        run = paragraph.add_run(); run.text = text; run.font.bold = text == "김하나은"
    slides.save(deck)
    book = Workbook()
    book.active["A1"] = CellRichText("학생 ", bold("김하나은"), " 왔다.")
    book.save(sheet)
    out = privacy.send(pairs, True, {}, [{"path": str(f), "name": f.name, "folder": str(desk)} for f in (deck, sheet)])
    first, second = (desk / f["name"] for f in out["files"])
    slides = Presentation(first)
    runs = slides.slides[0].shapes[0].text_frame.paragraphs[0].runs
    runs[2].text = " 늦게 왔다."; slides.save(first)
    fake = runs[1].text.removesuffix("은")
    book = load_workbook(second, rich_text=True)
    book.active["A1"] = CellRichText("학생 ", bold(fake + "은"), " 늦게 왔다.")
    book.active["A2"] = CellRichText(bold(fake + "은"), "(는) 발표했다.")
    book.save(second)
    privacy.receive(pairs, {}, [{"path": str(f), "target": str(tmp_path / ("결과" + f.suffix))} for f in (first, second)])
    runs = Presentation(tmp_path / "결과.pptx").slides[0].shapes[0].text_frame.paragraphs[0].runs
    assert [(r.text, r.font.bold) for r in runs] == [("학생 ", False), ("김하나는", True), (" 늦게 왔다.", False)]
    cells = load_workbook(tmp_path / "결과.xlsx", rich_text=True).active
    shown = lambda cell: [(str(part), isinstance(part, TextBlock) and bool(part.font.b)) for part in cell.value]
    assert shown(cells["A1"]) == [("학생 ", False), ("김하나는", True), (" 늦게 왔다.", False)]
    assert shown(cells["A2"]) == [("김하나은", True), ("(는) 발표했다.", False)]


def test_보통_낱말은_그대로_둔다():
    text = "안전교육 이수 현황과 예산표를 제출한다. 신청한 학생은 서울 과학관으로 이동하기로 했으며 선생님께 말한다."
    assert masked(text)[1] == [text]


def test_짧은_말과_자료에서_보통_낱말과_이름을_구분한다():
    for word in ("이어서", "확인란"):
        assert masked(word)[1] == [word]
    assert "김민준" not in masked("김민준")[1][0]
    for word in ("용건만", "김민준"):
        book = privacy.Book()
        privacy.find(book, [word], [], (["말"], []))
        assert (book.mask(word) == word) == (word == "용건만")


def test_짧은_지시와_드문_이름도_가린다():
    for text, name in (("김연희부터", "김연희"), ("연희선생님", "연희"), ("한옥분", "한옥분")):
        book = privacy.Book()
        privacy.find(book, [text], [], (["말"], []))
        assert name not in book.mask(text)
        assert book.unmask(book.mask(text)) == text


def test_이름_모델이_여러_글을_한꺼번에_받아도_결과를_섞지_않는다():
    import numpy as np
    import ner

    tokenizer, model = ner._model()
    ids = np.array([tokenizer.encode(word).ids for word in ("병결", "김민준")], dtype=np.int64)
    logits = model.run(None, {"input_ids": ids, "attention_mask": np.ones_like(ids)})[0]
    assert logits.shape[:2] == ids.shape
    exp = np.exp(logits - logits.max(axis=-1, keepdims=True))
    names = (exp / exp.sum(axis=-1, keepdims=True))[:, 1:-1, ner.BEGIN:ner.INSIDE + 1].sum(axis=-1)
    assert names[0].max() < privacy.SURE <= names[1].min()


def test_가명은_더_긴_가명을_깨지_않는다():
    book = privacy.Book()
    for i in range(30):
        book.add(f"김{chr(0xAC00 + i * 28)}나", "이름")
    assert book.unmask(book.mask("김가나")) == "김가나"
    first, last = book.pairs[0], book.pairs[10]
    assert (first["fake"], last["fake"]) == ("[학생1]", "[학생11]") and book.unmask("[학생11]과 [학생1]") == f"{last['real']}와 {first['real']}"


def test_엑셀의_숫자_학번은_숫자로_돌아온다(tmp_path):
    source, desk = tmp_path / "명단.xlsx", tmp_path / "desk"
    book = Workbook()
    book.active.append(["학번", "성명", "금액"])
    book.active.append([20315, "김민준", 15000])
    book.save(source)
    out = privacy.send(str(tmp_path / "b.json"), True, {}, [{"path": str(source), "name": source.name, "folder": str(desk)}])
    row = [c.value for c in load_workbook(desk / out["files"][0]["name"]).active[2]]
    assert row[2] == 15000 and 20315 not in row and "김민준" not in row
    privacy.receive(str(tmp_path / "b.json"), {}, [{"path": str(desk / out["files"][0]["name"]), "target": str(tmp_path / "out.xlsx")}])
    assert [c.value for c in load_workbook(tmp_path / "out.xlsx").active[2]] == [20315, "김민준", 15000]


def test_숨은_값을_찾은_결과가_하나씩_찾을_때와_같다():
    import random
    import zipfile

    def packed(parts):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in parts.items():
                z.writestr(name, data)
        return out.getvalue()

    rng = random.Random(237)
    names = ["김민", "김민준", "민준", "김 민 준", "20315", "010-1234-5678", "가" * 45]
    pool = [s.encode(code) for s in names for code in ("utf-8", "utf-16-le", "cp949")]
    for value in [*pool, b"aab", b"!", b""]:
        data = rng.randbytes(2 * rng.randrange(10)) + b"a" + value  # 홀수 자리, aaab 안의 aab
        xml = f"<p>{rng.choice(names)}</p>".encode()
        inner = packed({"data.bin": data, "image.PNG": b"picture"})
        archive = packed({"text.xml": xml, "inner.zip": inner})
        for words in ([], [value], [b"picture"], rng.sample(pool, 12), pool + [value]):
            assert privacy._hidden(data, words) == any(w in data for w in words)
            assert privacy._hidden(archive, words) == any(w in part for part in (xml, data) for w in words)
    assert not privacy._hidden(packed({"only.jpg": b""}), [b""])


def test_한글_문서의_숨은_미리보기_글까지_바꾼다(tmp_path):
    source, desk = tmp_path / "기록.hwpx", tmp_path / "desk"
    document = HwpxDocument.new()
    document.add_paragraph("김민준 학생 010-1234-5678")
    document.save(str(source))
    out = privacy.send(str(tmp_path / "b.json"), True, {}, [{"path": str(source), "name": source.name, "folder": str(desk)}])
    import zipfile
    with zipfile.ZipFile(desk / out["files"][0]["name"]) as z:
        everything = b"".join(z.read(n) for n in z.namelist()).decode("utf-8", "ignore")
    assert "김민준" not in everything and "1234-5678" not in everything


def test_성에_선생님만_붙인_말은_그_성의_교사가_한_사람이면_같은_사람으로_잇는다(tmp_path):
    say = lambda name, text: privacy.send(str(tmp_path / f"{name}.json"), True, {"text": text}, [])["texts"]["text"]
    assert say("하나", "수학 선생님 노은결 말에 소리를 질렀다. 노 선생님은 상담을 원한다.") == "수학 선생님 [교사1] 말에 소리를 질렀다. [교사이름1] 선생님은 상담을 원한다."
    two = say("둘", "노은결 선생님과 노아람 선생님이 왔다. 노 선생님은 상담을 원한다.")
    assert "이름" not in two and "노" not in two
    # 나중에 같은 성의 교사가 더 나오면 그때부터는 누구인지 모른다. 먼저 보낸 표시는 그대로 되돌린다
    later = say("하나", "노아람 선생님도 왔다. 노 선생님은 노트북을 켰다.")
    assert "[교사이름1]" not in later and "노트북을" in later
    assert privacy.receive(str(tmp_path / "하나.json"), {"t": "[교사이름1] 선생님"}, [])["texts"]["t"] == "노 선생님"
    assert privacy.receive(str(tmp_path / "하나.json"), {"t": "[교사이름1]가 교감에게 알림. 담당 [교사이름1]"}, [])["texts"]["t"] == "노은결이 교감에게 알림. 담당 노은결"
    # 성만 같고 구실이 다른 사람(학생)을 부른 말이면 교사로 잇지 않는다. 이으면 결석한 사람이 교사로 적힌다
    say("셋", "수학 선생님 노은결 말에 소리를 질렀다. 노 선생님은 상담을 원한다.")
    assert "교사이름" not in say("셋", "노아람 학생이 전학 왔다. 노 학생은 오늘 결석했다.")
    assert "교사이름" not in say("넷", "수학 선생님 노은결 말에 소리를 질렀다. 노 선생님은 상담을 원한다. 노 학생은 결석했다.")
    assert say("을", "노은결 선생님과 노을 선생님이 왔다. 노 선생님은 쉰다.").count("이름") == 0


def test_보낼_때_이미_살핀_지난_대화와_일_이름에서는_새_이름을_찾지_않는다(tmp_path):
    book, line = str(tmp_path / "이름표.json"), "우리 학교 빈 원안지야. 시험지 양식으로 등록해 줘. 강솔빛 학생 상담도."
    privacy.send(book, True, {"text": line}, [], hints={"text": "typed"})
    out = privacy.send(book, True, {"text": "시험지 만들어 줘", "said": "교사: " + line, "label": line[:18]}, [],
                       hints={"text": "typed", "said": "seen", "label": "seen"})
    assert "원안지야" in out["texts"]["said"] and "원안지야" in out["texts"]["label"] and "강솔빛" not in out["texts"]["said"] and out["added"] == []


def test_이미_가린_이름에_붙은_말은_새_이름이_아니다(tmp_path):
    path = str(tmp_path / "책.json")
    book = privacy.Book(path)
    book.add("김민준", "이름")
    book.link_given()
    book.save()
    text = "[학생이름1]이가"
    out = privacy._send(path, True, {"m": text}, [], [], [], [], [], marked=True)
    assert out["texts"]["m"] == text
    assert out["added"] == []


def test_이미_살핀_글에서는_아는_이름의_다른_표기까지_가리고_크기를_적은_수는_둔다(tmp_path):
    book = str(tmp_path / "이름표.json")
    privacy.send(book, True, {"text": "강솔빛 학생 상담 기록"}, [])
    out = privacy._send(book, True, {"t": "강   솔   빛, 단 너비 30726, 문항 코드 A-01-02, 원안지, 010-1234-5678, 학번: 20315"}, [], [], [], [], [], marked=True, hints={"t": "seen"})
    assert "빛" not in out["texts"]["t"] and "단 너비 30726, 문항 코드 A-01-02, 원안지, [전화1], 학번: [학번1]" in out["texts"]["t"]


def test_바탕쪽과_그림_설명과_메모_쓴_사람에만_있는_이름도_넣을_때_찾는다(tmp_path):
    import zipfile
    source, room = tmp_path / "원본.hwpx", tmp_path / "자료"
    room.mkdir()
    HwpxDocument.new().save(str(tmp_path / "빈.hwpx"))
    note = ('<hp:shapeComment>그림입니다. 원본 그림의 이름: 담임 노은결.jpg</hp:shapeComment>'
            '<hp:stringParam name="Command">MEMO/65535/1/0/0/도예린/;</hp:stringParam><hp:stringParam name="Author">도예린</hp:stringParam>'
            '<hp:fieldBegin id="1" type="CLICK_HERE" name="담임 교사: 마채원"><hp:stringParam name="Direction">담임 교사: 류태경</hp:stringParam></hp:fieldBegin><hp:fieldBegin id="2" type="CLICK_HERE" name="20315"></hp:fieldBegin>')
    with zipfile.ZipFile(tmp_path / "빈.hwpx") as old, zipfile.ZipFile(source, "w") as new:
        for info in old.infolist():
            part = old.read(info)
            new.writestr(info, part.replace(b"</hs:sec>", note.encode() + b"</hs:sec>") if info.filename == "Contents/section0.xml" else part)
        new.writestr("Contents/masterpage0.xml", '<masterPage xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"><hp:t>담임 교사: 맹하랑 010-1234-5678</hp:t><hp:t>30417</hp:t></masterPage>')
    out = privacy.send(str(tmp_path / "이름표.json"), True, {}, [{"path": str(source), "name": "원본.hwpx", "folder": str(room)}])
    with zipfile.ZipFile(room / out["files"][0]["name"]) as copy:
        whole = "".join(copy.read(n).decode("utf-8") for n in copy.namelist() if n.endswith(".xml"))
    assert [word for word in ("노은결", "도예린", "마채원", "류태경", "맹하랑", "010-1234-5678", "30417") if word in whole] == []
    assert "그림입니다. 원본 그림의 이름" in whole


def test_가린_사본에_원본을_찍은_미리보기_그림을_남기지_않는다(tmp_path):
    import zipfile
    from pptx import Presentation
    paper, deck, desk = tmp_path / "기록.hwpx", tmp_path / "발표.pptx", tmp_path / "desk"
    document = HwpxDocument.new()
    document.add_paragraph("김민준 학생 상담 기록")
    made = io.BytesIO()
    document.save(made)
    with zipfile.ZipFile(made) as old, zipfile.ZipFile(paper, "w") as new:  # 본문에서 지운 글이 미리보기 글에 남아 있는 문서
        for info in old.infolist():
            new.writestr(info, "박서윤 010-9999-8888" if info.filename == "Preview/PrvText.txt" else old.read(info))
    slides = Presentation()
    slides.slides.add_slide(slides.slide_layouts[0]).shapes.title.text = "김민준 학생 상담 기록"
    slides.save(deck)
    pictures = lambda path: [n for n in zipfile.ZipFile(path).namelist() if re.search(r"(?i)prvimage|thumbnail", n)]
    assert pictures(paper) and pictures(deck)  # 한글과 파워포인트는 첫 쪽을 찍은 그림을 파일 안에 넣어 둔다
    out = privacy.send(str(tmp_path / "b.json"), True, {}, [{"path": str(f), "name": f.name, "folder": str(desk)} for f in (paper, deck)])
    copies = [desk / f["name"] for f in out["files"]]
    assert not pictures(copies[0]) and not pictures(copies[1])
    assert b"thumbnail" not in zipfile.ZipFile(copies[1]).read("_rels/.rels")  # 없는 그림을 가리키면 파워포인트가 고치겠냐고 묻는다
    assert "[학생1]" in "".join(privacy.extract(copies[0])[0]) and Presentation(copies[1]).slides[0].shapes.title.text.startswith("[학생1]")
    assert "박서윤" not in b"".join(zipfile.ZipFile(copies[0]).read(n) for n in zipfile.ZipFile(copies[0]).namelist()).decode("utf-8", "ignore")
    assert pictures(paper) and pictures(deck)  # 원본은 그대로다


def test_막히면_만들던_사본을_남기지_않는다(tmp_path):
    good, bad = tmp_path / "a.txt", tmp_path / "b.xlsx"
    good.write_text("김민준 학생", encoding="utf-8")
    bad.write_bytes(b"PK broken")
    with pytest.raises(Exception):
        privacy.send(str(tmp_path / "b.json"), True, {}, [{"path": str(f), "name": f.name, "folder": str(tmp_path / "desk")} for f in (good, bad)])
    assert not list((tmp_path / "desk").glob("*")) if (tmp_path / "desk").exists() else True
    # 보호를 끈 일은 학생 정보가 보여도 멈추지 않고 바꾸지 않은 채 보낸다
    out = privacy.send(str(tmp_path / "b.json"), False, {"text": "김민준 학생 010-1234-5678"}, [{"path": str(good), "name": good.name, "folder": str(tmp_path / "desk")}])
    assert out["texts"]["text"] == "김민준 학생 010-1234-5678" and out["count"] == {}
    assert (tmp_path / "desk" / good.name).read_text(encoding="utf-8") == "김민준 학생"  # 학생 이름이 든 자료도 그대로 놓인다


def test_직함에_붙은_이름과_원래_있던_익명_표기():
    _, (text,) = masked("김민준이 결석했다. 보호자김민준, 확인자김민준")
    assert "민준" not in text
    book, (text,) = masked("학생 A는 가해, 김민준은 피해")
    assert book.unmask(text) == "학생 A는 가해, 김민준은 피해"


def test_서류가_사람을_부르는_학생_A는_가명이_아니다(tmp_path):
    # 학교폭력 서류는 사람을 "피해학생 A", "가해 관련 학생 B"로 부른다. 앱의 가명은 [학생1] 꼴이라 이런 말은 그냥 글이다.
    book = privacy.Book(str(tmp_path / "b.json"))
    for name in ("김민준", "이서연"):
        book.add(name, "이름")
    book.save()
    text = "피해학생 A와 가해 관련 학생 B, 학생A와 A학생, 학생1과 학생 1, 담임교사 A가 만났다."
    assert book.unmask(text) == text and book.guard(text) == text and book.unknown(text) == []
    assert book.unmask("[학생1]와 관련 [학생2], 피해학생 [학생1], 보호자[학생2]") == "김민준과 관련 이서연, 피해학생 김민준, 보호자이서연"
    (tmp_path / "보고.txt").write_text(text + " [학생1]가 말했다.", encoding="utf-8")
    back = privacy.receive(str(tmp_path / "b.json"), {"text": text}, [{"path": str(tmp_path / "보고.txt"), "target": str(tmp_path / "out.txt")}])
    assert back["texts"]["text"] == text and (tmp_path / "out.txt").read_text(encoding="utf-8") == text + " 김민준이 말했다."


def test_json은_풀어서_바꾸고_뒤늦게_안_이름은_전에_놓은_사본에서도_바꾼다(tmp_path):
    source, desk, book = tmp_path / "a.json", tmp_path / "자료", str(tmp_path / "b.json.book")
    source.write_text(r'{"이름": "\uae40\ubbfc\uc900 학생", "메모": "Alex 도움"}', encoding="utf-8")
    out = privacy.send(book, True, {}, [{"path": str(source), "name": "Alex 기록.json", "folder": str(desk)}])
    roster = tmp_path / "명단.csv"
    roster.write_text("번호,성명\n1,Alex\n2,이서연\n", encoding="utf-8")
    placed = desk / out["files"][0]["name"]
    assert "민준" not in placed.read_text(encoding="utf-8") and "uae40" not in placed.read_text(encoding="utf-8")
    out = privacy.send(book, True, {"text": "성명: 이서연"}, [{"path": str(roster), "name": "명단.csv", "folder": str(desk)}], [str(placed)])
    name = out["moved"].get(str(placed), placed.name)
    assert "Alex" not in name + (desk / name).read_text(encoding="utf-8")


def test_발표_자료에서_조각난_가명도_제_사람으로_돌아온다(tmp_path):
    from pptx import Presentation
    from pptx.util import Inches
    book = privacy.Book(str(tmp_path / "book"))
    for i in range(11):
        book.add(f"김{chr(0xAC00 + i * 28)}나", "이름")
    book.save()
    deck = Presentation()
    box = deck.slides.add_slide(deck.slide_layouts[6]).shapes.add_textbox(0, 0, Inches(3), Inches(1))
    for piece in ("[학생1", "1]"):
        box.text_frame.paragraphs[0].add_run().text = piece
    deck.save(tmp_path / "a.pptx")
    privacy.receive(str(tmp_path / "book"), {}, [{"path": str(tmp_path / "a.pptx"), "target": str(tmp_path / "b.pptx")}])
    assert Presentation(tmp_path / "b.pptx").slides[0].shapes[0].text_frame.text == book.pairs[10]["real"]


def test_이름에_붙은_이를_떼어_보낸다(tmp_path):
    out = privacy.send(str(tmp_path / "b"), True, {"text": "김민준 일이야. 민준이 보호자께 보낼 글, 민준이는 우유 알레르기"}, [], hints={"text": "typed"})
    assert "[학생이름1] 보호자께" in out["texts"]["text"] and "[학생이름1]는" in out["texts"]["text"] and out["sensitive"]


def test_글_속_유니코드_표기도_풀어서_바꾼다(tmp_path):
    (tmp_path / "a.txt").write_text(r'{"본문": "\uae40\ubbfc\uc900 학생"}', encoding="utf-8")
    out = privacy.send(str(tmp_path / "b"), True, {}, [{"path": str(tmp_path / "a.txt"), "name": "a.txt", "folder": str(tmp_path / "자료")}])
    assert "[학생1]" in out["files"][0]["text"] and "uae40" not in (tmp_path / "자료" / "a.txt").read_text(encoding="utf-8")


def test_서연이는_이서연과_같은_사람이다():
    book, (a, b) = masked("김민준(20315): 이서연과 말다툼.", "정하늘: 서연이가 발표 자료를 만든 것은 맞다고 함. 서연이는 편해졌다고 함.")
    fake = next(p["fake"] for p in book.pairs if p["real"] == "이서연")
    assert "서연이" not in [p["real"] for p in book.pairs] and b.count(fake.replace("학생", "학생이름") + "이") == 2


def test_기억에_넣을_수_없는_말을_찾는다():
    assert privacy.check(["올해 2학년 안전 업무와 현장체험학습을 맡았다. 기안문 날짜는 2026. 12. 16. 모양으로 쓴다. 표는 간단하게."]) == {"found": [], "bad": []}
    assert privacy.check(["학생A는 땅콩 알레르기", "날짜는 점으로", "[전화1]로 연락", "[학생1]과 [교사이름2]"]) == {"found": ["[교사이름2]", "[전화1]", "[학생1]", "학생A"], "bad": [0, 2, 3]}
    assert "김민준" in privacy.check(["김민준은 천식이 있다"])["found"]
    assert privacy.check(["안전 수칙 준수", "학생 AI 교육", "학생 A4 용지", "교사 업무 분장과 예산 기안", "학생AI 교육", "AI교사 연수", "Padlet 학생용 화면"])["bad"] == []
    assert privacy.check(["Alex Kim 학생은 조심", "A 학생은 조심", "학생AAA는 앞자리", "Alex 어머니", "학생 AB는", "Young Kim 학생"])["bad"] == [0, 1, 2, 3, 4, 5]


def test_머리글_없는_숫자_학번도_찾는다():
    book = privacy.Book()
    privacy.find(book, [], [[[20315, "김민준"], [20316, "이서연"], [20317, "박지후"]]])
    assert {"20315", "20316", "20317"} <= {p["real"] for p in book.pairs}
    book = privacy.Book()
    privacy.find(book, [], [[["이름", "참가비"], ["김민준", 15000], ["이서연", 12500], ["박지후", 11500]]])
    privacy.find(book, [], [[["이름", "정산액"], ["김민준", 10120], ["이서연", 10230], ["박지후", 10340]]])
    assert not [p for p in book.pairs if p["kind"] == "학번"]


def test_check_counts_only_what_an_edit_adds():
    old = "담당 김민준 교사가 쓰던 양식"
    assert privacy.check([old])["bad"] == [0]
    assert privacy.check([old + "\n조를 먼저 나눈다"], [old])["bad"] == []
    assert privacy.check([old + "\n이서연 학생은 1조"], [old])["found"] == ["이서연"]
    assert privacy.check(["`통신문제목`, `인사말`, `안내본문`", "기안은 기안기에 붙여 넣는다", "명령어, 파일 경로"])["bad"] == []


def test_누구의_보호자인지와_보호자_이름을_가린다():
    def kind(text, name):
        book = privacy.Book()
        privacy.find(book, [text], [])
        return next(p["kind"] for p in book.pairs if p["real"] == name)
    for text in ("박도윤 어머니 전화옴", "박도윤 엄마 전화옴", "박도윤이 어머니랑 다툼", "어머니가 박도윤 걱정하심", "박도윤 학부모 상담"):
        assert kind(text, "박도윤") == "학생", text
    for text in ("어머니 박영희 전화옴", "박영희(어머니) 통화", "보호자 성명: 박영희"):
        assert kind(text, "박영희") == "보호자", text
    book = privacy.Book()
    privacy.find(book, ["담임 상담 학생 박도윤 3215"], [])
    assert book.mask("담임 상담 학생 박도윤 3215") == "담임 상담 학생 [학생1] [학번1]"


@pytest.fixture
def school_posts(monkeypatch):
    import local
    sent = []

    def call(server, path, body, left):
        if path == "/models":
            return {"data": [{"id": "m"}]}
        sent.append(body["messages"][1]["content"])
        return {"choices": [{"message": {"content": '{"found":[]}'}}]}

    monkeypatch.setattr(local, "_call", call)
    monkeypatch.setattr(local, "_checked", {})
    monkeypatch.setenv("SCHOOL_LLM_URL", "http://127.0.0.1/v1")
    monkeypatch.setenv("SCHOOL_LLM_MODEL", "m")
    return sent


def test_학교_AI에도_다른_대화에서_배운_이름_옆의_학번을_가린다(school_posts, tmp_path):
    other = privacy.Book(tmp_path / "지난.json")
    other.add("가을", "이름", given="[학생이름1]")
    other.save()
    out = privacy.send(str(tmp_path / "새.json"), True, {"text": "가을 3107"}, [], known=[str(other.path)])
    assert out["texts"]["text"] == "[학생1] [학번1]"
    assert school_posts == ["<글>\n[학생1] [학번1]\n</글>"]


@pytest.mark.parametrize("error", [False, True])
def test_학교_AI에_보낼_조각에서_이름이_남거나_검사에_실패하면_전송하지_않는다(monkeypatch, school_posts, error):
    import local
    book = privacy.Book()
    book.add("꿈별", "이름")
    # 낱말 안에서는 가리지 않은 두 글자가 조각의 첫머리에서는 이름으로 읽힌다.
    text = "글" * local.CHUNK + "꿈별 상담"
    assert book.mask(text) == text and book.mask("꿈별 상담") == "[학생1] 상담"
    if error:
        mask = book.mask

        def broken(piece):
            if piece == "꿈별 상담":
                raise ValueError(piece)
            return mask(piece)

        monkeypatch.setattr(book, "mask", broken)
    state = privacy.more(book, [text], [])
    assert not school_posts and not local._checked
    assert state != "ok" and "꿈별" not in state


def test_학교_안_AI는_보태기만_하고_학교_밖으로는_보내지_않는다(monkeypatch):
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer
    import local
    seen = []

    class Fake(BaseHTTPRequestHandler):
        def do_GET(self):
            self.reply({"data": [{"id": "m"}]})

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            seen.append(body["messages"][1]["content"])
            if "response_format" in body:
                self.send_error(400)
                return
            found = [{"text": "꿈별", "kind": "이름"}, {"text": "없는이", "kind": "이름"}, {"text": "아미르 칸", "kind": "이름"}, {"text": "민준 학생", "kind": "이름"}, {"text": "학생A", "kind": "이름"}, {"text": "85,000원", "kind": "전화"}]
            self.reply({"choices": [{"message": {"content": "<think>{}</think>" + json.dumps({"found": found})}}]})

        def reply(self, data):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(json.dumps(data).encode())

        def log_message(self, *_):
            pass

    server = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("SCHOOL_LLM_URL", f"http://127.0.0.1:{server.server_port}/v1")
    monkeypatch.setattr(local, "_checked", {})
    text = "김민준 학생이랑 꿈별 학생이 85,000원을 냈다. 아미르 칸(안내 담당)도 냈다"
    book = privacy.Book()
    privacy.find(book, [text], [])
    book.pairs = [p for p in book.pairs if p["real"] not in ("꿈별", "아미르 칸")]
    book._make()
    assert privacy.more(book, [text], []) == "ok"
    assert "김민준" not in "".join(seen)
    assert "꿈별" not in book.mask(text) and "아미르" not in book.mask(text) and "85,000원" in book.mask(text) and book.unmask(book.mask(text)) == text
    assert not {"없는이", "85,000원"} & {p["real"] for p in book.pairs}
    # 다른 일에서 같은 글을 다시 보내도 찾은 이름을 또 가린다.
    local._checked.clear()
    first, second = privacy.Book(), privacy.Book()
    for each in (first, second):
        privacy.more(each, ["꿈별 발표"], [])
        assert "꿈별" not in each.mask("꿈별 발표")
    # 이름을 찾지 못하는 모델은 받지 않는다.
    with pytest.raises(local.LocalError, match="잘 찾지 못합니다"):
        local.test(f"http://127.0.0.1:{server.server_port}", "", "")
    # 확인한 뒤에 이름이 밖의 주소로 바뀌면 연결하지 않는다.
    local._checked.clear()
    real, turns = socket.getaddrinfo, []

    def rebind(host, port, *rest, **more):
        turns.append(host)
        return real("127.0.0.1" if len(turns) == 1 else "8.8.8.8", port, *rest, **more)

    monkeypatch.setattr(socket, "getaddrinfo", rebind)
    count = len(seen)
    assert privacy.more(privacy.Book(), ["꿈별 노래"], []) != "ok" and len(seen) == count
    monkeypatch.setattr(socket, "getaddrinfo", real)
    server.shutdown()
    server.server_close()
    monkeypatch.setattr(local, "_checked", {})
    assert "연결하지 못했습니다" in privacy.more(privacy.Book(), [text], [])
    monkeypatch.setenv("SCHOOL_LLM_URL", "http://8.8.8.8/v1")
    assert privacy.more(privacy.Book(), [text], []) == "학교 안 주소가 아닙니다"
    monkeypatch.delenv("SCHOOL_LLM_URL")
    assert privacy.more(privacy.Book(), [text], []) == "off"


def test_AI가_지어낸_사람_표시를_찾는다():
    book = privacy.Book()
    book.add("김민준", "이름")
    assert book.unknown("[학생1]는 왔고 [학생9]에게 [교사이름3]과 [전화99]입니다. [붙임1] 학생Z와 A학생") == ["[교사이름3]", "[전화99]", "[학생9]"]


def test_보호를_끈_일은_교사가_알려_준_이름이_보여도_멈추지_않고_그대로_보낸다(tmp_path):
    book = str(tmp_path / "b.json")
    assert privacy.send(book, False, {"text": "오늘 일정은?"}, [], [], ["푸른솔"])["texts"]["text"] == "오늘 일정은?"
    assert privacy.send(book, False, {"text": "푸른솔 일정은?"}, [], [], ["푸른솔"])["texts"]["text"] == "푸른솔 일정은?"
    (tmp_path / "a.txt").write_text("푸른 솔 참가", encoding="utf-8")
    (tmp_path / "명단.txt").write_text("담임 김민준 010-1234-5678", encoding="utf-8")
    (tmp_path / "desk").mkdir()
    out = privacy.send(book, False, {"text": "다시 읽어 줘"}, [{"path": str(tmp_path / "명단.txt"), "name": "명단.txt", "folder": str(tmp_path / "desk")}], [str(tmp_path / "a.txt")], ["푸른솔"])
    assert out["texts"]["text"] == "다시 읽어 줘" and out["count"] == {} and "김민준 010-1234-5678" in out["files"][0]["text"]
    assert (tmp_path / "desk" / "명단.txt").read_text(encoding="utf-8") == "담임 김민준 010-1234-5678"  # 새로 놓는 사본도 원문 그대로다
    assert (tmp_path / "a.txt").read_text(encoding="utf-8") == "푸른 솔 참가"  # 먼저 놓은 자료도 건드리지 않는다


def test_보낸_내용에_숫자_칸도_보인다():
    assert privacy._shown(["과목", "국어"], [[["과목", "점수"], ["국어", 91]]]) == "과목\n국어\n국어 | 91"


def test_쌤과_괄호_속_학번도_가린다():
    text = "혜진쌤이랑 얘기함. 보건쌤, 국어선생님께 전달. 은지샘 부재. 황예준하고 송지안 자리. 최유나(회계정보과, 3106), 김민준 (20261013), 농협 000-0000-4821-35, 000-000000-00-000. 피아노를 연주하고 예산(2026) 확인. 일정은 미정이고 예산은 그대로"
    book = privacy.Book()
    privacy.find(book, [text], [])
    masked = book.mask(text)
    assert not re.search("혜진|은지|황예준|송지안|최유나|20261013|4821|000-", masked), masked
    assert "보건쌤, 국어선생님" in masked and "연주하고 예산(2026)" in masked and "일정은 미정이고" in masked and book.unmask(masked) == text


def test_여러_줄이_든_문단에서도_이름이_제자리에_들어간다(tmp_path):
    lines = "1. 비율은 40%\n2. 3월에 학생A 선생님이 함.\n3. 정리는 학생B 선생님이 함.\n4. 끝"
    document = HwpxDocument.new()
    document.add_paragraph("").text = lines
    path = tmp_path / "회의록.hwpx"
    document.save(path)
    swap = lambda text: text.replace("학생A", "정다은").replace("학생B", "한지민")
    (tmp_path / "다음.hwpx").write_bytes(privacy.convert(path, swap))
    assert swap(lines) in privacy.extract(tmp_path / "다음.hwpx")[0] or swap(lines) in "\n".join(privacy.extract(tmp_path / "다음.hwpx")[0])
    (tmp_path / "그다음.hwpx").write_bytes(privacy.convert(path, lambda text: text.replace("40%\n2. 3월에", "절반,\t")))
    assert "1. 비율은 절반,\t 학생A 선생님이 함.\n3." in "\n".join(privacy.extract(tmp_path / "그다음.hwpx")[0])


@pytest.mark.parametrize("mark, sign", [("lineBreak", "\n"), ("tab", "\t")])
def test_줄바꿈과_탭이_글_조각_밖에_있어도_글이_옮겨지지_않는다(tmp_path, mark, sign):
    # 한글은 이 표시를 글 조각 안에 적지만 다른 프로그램은 바로 옆에 적기도 한다
    document, path = HwpxDocument.new(), tmp_path / "명단.hwpx"
    node = document.add_paragraph("담당자").element
    piece = next(t for t in node.iter() if t.tag.endswith("}t") and t.text == "담당자"); run = piece.getparent()
    run.append(run.makeelement(piece.tag[:-1] + mark, {}))
    run.append(run.makeelement(piece.tag, {})); run[-1].text = "홍길동"
    document.save(path)
    node_of = lambda p: next(n for n in _nodes(HwpxDocument.open(str(p))).values() if "담당" in own_text(n))
    text = lambda p: own_text(node_of(p))
    shape = lambda p: [[c.tag.rsplit("}")[-1] for c in r] for r in node_of(p) if r.tag.endswith("}run")]
    assert text(path) == f"담당자{sign}홍길동"
    for name, old, new, final in [("가림", "홍길동", "[학생1]", False), ("되돌림", "[학생1]", "홍길동", True)]:
        made = tmp_path / f"{name}.hwpx"
        made.write_bytes(privacy.convert(path, lambda t: t.replace(old, new), final=final))
        assert text(made) == f"담당자{sign}{new}" and shape(made) == shape(path)
        path = made
    # 표시 자리까지 바뀌어 한 조각에 모아 넣을 때도 표시가 두 번 들어가지 않는다
    made = tmp_path / "모음.hwpx"
    made.write_bytes(privacy.convert(path, lambda t: t.replace(f"자{sign}홍", f"{sign}가{sign}")))
    assert text(made) == f"담당{sign}가{sign}길동"


def test_대학_줄임말은_두고_학생만_가린다():
    _, (a, b, c) = masked("윤서진은 국민대, 인천대 간호랑 성결대를 생각하고 있대. 조민석 학생은 남서울대.", "뭐가 더 좋을지 봐줘", "한서대 원서는 윤서진만")
    assert all(word in a + c for word in ("국민대", "인천대", "성결대", "남서울대", "한서대"))
    assert not any(name in a + b + c for name in ("윤서진", "조민석"))


def test_대학과_같은_이름도_이름_칸에_있으면_가린다():
    book, _ = masked(tables=[[["성명", "희망 대학"], ["한영대", "국민대"], ["서영대", "인천대"]]])
    found = {p["real"] for p in book.pairs}
    assert {"한영대", "서영대"} <= found and not {"국민대", "인천대"} & found
    book, _ = masked(tables=[[[20315, "이서연"], [20316, "김민준"], [20317, "한영대"]]])
    assert {"한영대", "20315", "20317"} <= {p["real"] for p in book.pairs}


def test_읽지_못한_글자와_표_곁의_번호도_가린다():
    assert not any(word in masked("📝김민준 4321")[1][0] for word in ("김민준", "4321"))
    for text in ("김민준 학생 4321", "김민준,4321", "상담한 학생은 Alex Kim 4321"):
        assert "4321" not in masked(text)[1][0]
    masked(tables=[[["학번", "성명", None], [20315, "김민준", None]]])  # 옆 칸이 비어도 멈추지 않는다
    book, _ = masked(tables=[[["성명", "Alex Kim"], ["학년반", "2-1"], ["학번", 4321], [2026, "학년도"]]])
    assert {"Alex Kim", "4321"} <= {p["real"] for p in book.pairs}
    book, _ = masked(tables=[[["번호", "이름", "사물함"], [1, "김하은", 12], [2, "이서연", 13]]])
    assert "사물함" not in book._real


def test_나이스_표의_학생개인번호를_가린다(tmp_path):
    source, desk = tmp_path / "나이스.xlsx", tmp_path / "desk"
    desk.mkdir()
    book = Workbook()
    for row in (["학년", "학생개인번호", "과목코드", "반/번호", "성명"], ["2", "1000000001", "9000000001", "1/3", "강하늘"], ["2", "1000000002", "9000000001", "1/12", "박서연"]):
        book.active.append(row)
    book.save(source)
    privacy.send(str(tmp_path / "b.json"), True, {}, [{"path": str(source), "name": source.name, "folder": str(desk)}])
    sent = " ".join(str(v) for row in load_workbook(desk / source.name).active.iter_rows(values_only=True) for v in row)
    assert not [v for v in ("1000000001", "1000000002", "강하늘", "박서연") if v in sent] and "9000000001" in sent


def test_나란한_두_이름을_따로_찾고_그대로_되돌린다():
    book, (text,) = masked("오늘 김민준 김 솔 두 명이 결석")
    assert "민준" not in text and "솔" not in text and book.unmask(text) == "오늘 김민준 김 솔 두 명이 결석"
    book, _ = masked("함유나와 도경환이 준비물을 챙긴다.")
    assert {"함유나", "도경환"} <= {p["real"] for p in book.pairs}


def test_학교_이름처럼_끝나는_사람도_가린다():
    assert "김현중" not in masked("김현중 학생이 조퇴했다.")[1][0]
    assert "이용대" not in masked("담임: 이용대")[1][0]


def test_이름_끝의_은과_이를_조사로_잘라_내지_않는다():
    assert {"남궁하은"} <= {p["real"] for p in masked("남궁하은 4321")[0].pairs}
    _, (text,) = masked("김송이가 결석했다. 송이도 확인해 줘")
    assert "송이" not in text
    assert "4321" not in masked("김송희 결석. 김송이 4321")[1][0] and "4321" not in masked("김솔학생 4321")[1][0]
    assert "4321" not in masked("김하은 결석. 김하이 4321")[1][0]


def test_이어받은_이름_옆의_학번도_가린다(tmp_path):
    privacy.send(str(tmp_path / "a"), True, {"text": "김민준 학생 상담"}, [])
    assert "4321" not in privacy.send(str(tmp_path / "b"), True, {"text": "민준 4321 확인"}, [], known=[str(tmp_path / "a")])["texts"]["text"]


def test_드문_성과_낱말_같은_이름도_문맥을_보고_가린다():
    _, (text,) = masked("팽소연 학생이 오늘 지각했고, 체육교사 강건이 경기를 중단하고 두 학생을 살폈다.")
    assert "팽소연" not in text and "강건" not in text


def test_지명과_가게는_문맥을_보고_둔다():
    _, (text,) = masked("2학년은 경포대와 강화도를 둘러보고 성심당에 들른다.")
    assert all(word in text for word in ("경포대", "강화도", "성심당"))


def test_양식의_이름표는_이름이_아니고_머리글이_빈_명단은_가린다():
    def found(*grid):
        book = privacy.Book()
        privacy.find(book, [], [[list(row) for row in grid]])
        return [p["real"] for p in book.pairs if not p.get("given")]
    assert found(("성명", None), ("기간", None), ("사유", None)) == found(("성명", "기간", "사유"), (None, None, None)) == []
    assert found(("성명", "김하늘"), ("기간", "5.1.~5.3."), ("장소", "가상과학관")) == ["김하늘"]
    assert found(("성명", "비고"), ("  ", "확인")) == []
    assert found(("성명", None), ("정보은", None)) == ["정보은"]
    assert found(("성명", "Alex"), (None, None)) == ["Alex"]
    assert set(found(("성명", None), ("김하늘", None), ("이서연", None), ("기온", None))) == {"김하늘", "이서연", "기온"}


def test_하는_일과_조사가_붙은_흔한_말은_이름이_아니다():
    def found(text):
        book = privacy.Book()
        privacy.find(book, [text], [])
        return [p["real"] for p in book.pairs if not p.get("given")]
    for text in ("ㅇ 인솔교사: 차량·모둠별 인원 확인, 응급 대응", "아래 기안문을 학생 43명에 맞췄습니다.", "기안문의 `관련: ○○`에 근거 문서를 넣어 주세요.", "기안 전 `관련: ○○`에 근거 문서를 넣어 주세요."):
        assert found(text) == []
    assert found("ㅇ 인솔교사: 한가온·김하늘") == ["한가온", "김하늘"] and found("성명: 송금") == ["송금"] and found("정보은 학생이 발표했다.") == ["정보은"]


def test_단위는_한_글자_이름이_아니다():
    def found(grid, *lines):
        book = privacy.Book()
        privacy.find(book, list(lines), [grid])
        return book.mask("학생 47명, 교사 4명")
    assert found([["구분", "수량", "단위", "비고"], ["인솔교사", 4, "명", "교사 입장료 무료"]], "학생 47명이 명 학생과 간다.") == "학생 47명, 교사 4명"


def test_흔한_말을_빼다가_이름을_놓치지_않는다():
    def masked(text):
        book = privacy.Book()
        privacy.find(book, text.split("\n"), [])
        return book.mask(text)
    assert "유월" not in (out := masked("학생: 유월 / 4215")) and "4215" not in out
    assert "준 학생" not in masked("1 준비물\n3반 준 학생이 발표했다.")
    assert "이상 현" not in masked("이상 현 학생")


def test_옛_날짜는_생일일_때만_가린다():
    _, (a, b) = masked("2015 개정 교육과정은 2015. 9. 23. 고시되었고 3·1 운동은 1919년 3월 1일이다.", "정하윤(2009. 3. 4.생), 생년월일: 2010-05-06, 출생 2009년 7월 8일, 임도현(2009. 8. 9.) 생년월일은 2010-01-02이고 서지안은 2010년 5월 6일생으로 적혀 있다.")
    assert "2015. 9. 23." in a and "1919년 3월 1일" in a
    assert not re.search(r"2009|2010", b)


def test_명단의_이름을_머리글로_보지_않고_가린_표시를_다시_가리지_않는다():
    rows = [["학번", "이름", "지필", "수행"], [10101, "김민준", 61, 70], [10102, "주소담", 61, 56], [10103, "이서연", 88, 61], [10104, "박지후", 56, 90], [10105, "최하은", 77, 41]]
    book, _ = masked(tables=[rows])
    real = {p["real"] for p in book.pairs}
    assert "주소담" in real and not real & {"61", "56", "70", "41"}
    book.add("41", "학번", number=True)
    fake = book._real["41"]["fake"]
    book.add(re.search(r"\d+", fake)[0], "번호")  # 표시 안의 숫자와 같은 값도 가릴 값일 때
    once = book.mask(f"학생 41과 {fake}")
    assert once.count(fake) == 2 and book.mask(once) == once
    assert book.mask("[붙임1] [자료41]") == f"[붙임1] [자료{fake}]"
    other = privacy.Book()
    other.learn(book, "[붙임1]과 김민준", False)  # 표시처럼 생긴 말이 있어도 다른 대화의 이름표에서 배운다
    assert "김민준" in other._real
    form = rows[:4] + [[None, "현주소", "경기도 수원시 팔달구 효원로 1", None], [None, "전화", "010-1234-5678", None]]  # 명단 아래 이름 열에 이어진 다른 이름표
    book, _ = masked(tables=[form])
    assert {"경기도 수원시 팔달구 효원로 1", "010-1234-5678", "주소담"} <= {p["real"] for p in book.pairs}
    book, _ = masked(tables=[[["이름", "비고"], ["김민준", "회장"], ["이서연", "부회장"], ["현주소", "서울시 [가동1] 효원로 1"]]])  # 꼴이 같은 두 칸짜리 명단 아래
    assert "서울시 [가동1] 효원로 1" in book._real and "효원로" not in book.mask("집은 서울시 [가동1] 효원로 1")


def test_한_학생의_이름과_학번은_같은_차례의_표시를_받는다(tmp_path):
    from openpyxl import Workbook
    book = Workbook()
    for row in (("학번", "이름"), (20402, "김도윤"), (20401, "이서연"), (20405, "박하준")):
        book.active.append(row)
    book.save(tmp_path / "명단.xlsx")
    (tmp_path / "메모.txt").write_text("20402 발표는 이서연이 도왔다.\n20405 발표 잘함", encoding="utf-8")
    (tmp_path / "자료").mkdir()
    privacy.send(str(tmp_path / "book.json"), True, {"text": "박하준 20405 것부터"}, [{"path": str(tmp_path / n), "name": n, "folder": str(tmp_path / "자료")} for n in ("메모.txt", "명단.xlsx")])
    seen = privacy.Book(str(tmp_path / "book.json"))
    for name, number in (("김도윤", "20402"), ("이서연", "20401"), ("박하준", "20405")):
        assert seen.mask(name)[3:-1] == seen.mask(number)[3:-1]
        assert seen.unmask(seen.mask(number)) == number


def test_기계가_지은_번호와_받는_이_없는_주소는_그냥_둔다():
    text = "8b1c8329-0483-4963-83ea-0123456789ab, noreply@anthropic.com"
    assert masked(text + ", kim@school.kr")[1][0].startswith(text + ", [전자우편")


def test_이름_바로_뒤의_오래된_날짜는_생일로_본다():
    this = time.localtime().tm_year
    _, (old, new) = masked("김하늘 2009.03.04 / 이서준 09-11-20 / 박도윤 (2010년 5월 6일) 남", f"김하늘 {this}.03.04 전입 / 이서준 1/2/3 / 박도윤 9.5/10 점")
    assert not re.search(r"2009|09-11|2010", old) and old.count("[생년월일") == 3
    for plain in ("김하늘 10/5/8", "김하늘 90/10/20 점", "홍길동 2015.3.1 임용", "홍길동, 2010년 3월 2일 전입", "교장 홍길동\n2019. 3. 4."):
        assert "[생년월일" not in masked(plain)[1][0]
    for birth in ("김하늘 2009.3.4. 남학생", "김하늘 2009년 3월 4일 출생", "김하늘\t2009-03-04\t부산광역시"):
        assert "[생년월일" in masked(birth)[1][0]
    assert masked("김하늘 09.03.04", "번호 109.03.045")[1][1] == "번호 109.03.045"
    assert f"{this}.03.04 전입" in new and "1/2/3" in new and "9.5/10 점" in new


def test_날짜_서식인_생년월일_칸도_가린다(tmp_path):
    from datetime import datetime
    from openpyxl import Workbook, load_workbook
    made = Workbook()
    for row in (("이름", "생년월일", "입학일"), ("김도윤", datetime(2009, 3, 4), datetime(2025, 3, 2)), ("이서연", datetime(2009, 11, 20), datetime(2025, 3, 2))):
        made.active.append(row)
    made.save(tmp_path / "명단.xlsx")
    (tmp_path / "자료").mkdir()
    privacy.send(str(tmp_path / "book.json"), True, {"text": "정리해 줘"}, [{"path": str(tmp_path / "명단.xlsx"), "name": "명단.xlsx", "folder": str(tmp_path / "자료")}])
    sheet = load_workbook(tmp_path / "자료" / "명단.xlsx").active
    assert [str(sheet.cell(r, 2).value).startswith("[생년월일") for r in (2, 3)] == [True, True] and sheet["C2"].value == datetime(2025, 3, 2)
    assert privacy.Book(str(tmp_path / "book.json")).unmask(sheet["B2"].value) == "2009-03-04"
    privacy.receive(str(tmp_path / "book.json"), {}, [{"path": str(tmp_path / "자료" / "명단.xlsx"), "target": str(tmp_path / "돌아온 것.xlsx")}])
    assert load_workbook(tmp_path / "돌아온 것.xlsx").active["B2"].value == datetime(2009, 3, 4)  # 글이 아니라 날짜로 돌아온다


def test_말로_친_학생개인번호도_가리고_다른_숫자는_두다():
    for text in ("학생개인번호 1000000001", "학생개인번호는 1000000001이야", "학생 개인번호 1000000001", "학생 개인 번호: 1000000001", "학생번호 20315"):
        book, _ = masked(text)
        assert "[학번1]" in book.mask(text) and not re.search(r"\d{4}", book.mask(text)), text
    for text in ("학생번호 24명까지", "학생번호 순서대로 1000장 인쇄"):
        book, _ = masked(text)
        assert book.mask(text) == text


def test_학생번호는_조사와_괄호와_쉼표로_이어_적어도_가리고_연도와_개수는_두다():
    for text in ("학생개인번호가 1000000001인 학생", "학생개인번호를 1000000001로 고쳐", "학생개인번호(1000000001)", "학생개인번호=1000000001", "학생의 개인번호는 1000000001",
                 "학생개인번호 1000000001, 1000000002", "학번 1912 확인", "학번 20315 명재현", "학번 20315 학년 2", "학번 1912 학년 1", "학번은 20315. 3반이다"):
        book, _ = masked(text)
        assert not re.search(r"\d{4}", book.mask(text)) and book.unmask(book.mask(text)) == text, book.mask(text)
    for text in ("학생번호 2026학년도 기준", "학번은 2026년에 새로 매긴다", "학번 2026 학년도 기준", "학생번호 2026. 3. 2. 기준", "학번은 2026년, 2027년에 매긴다", "학생번호 1000개를 출력", "학생번호 1000명분"):
        book, _ = masked(text)
        assert book.mask(text) == text  # 연도를 학번으로 보면 그 일의 다른 글에 적힌 2026까지 모두 가려진다


def test_긴_학번과_숫자로_적은_전화번호와_띄어_쓴_생일도_가린다():
    _, text = masked("김가람 (2009. 3. 4.) 상담, 출생 날짜: 2008-01-02, 사고 발생일: 2026-03-02")
    assert "2009" not in text[0] and "2008" not in text[0] and "2026-03-02" in text[0]
    book, _ = masked(tables=[[["학번", "모바일(010-0000-0000)"], [202601023, 1012345678]]])
    assert {"202601023", "1012345678"} <= {p["real"] for p in book.pairs}
    book, _ = masked(tables=[[["모바일 응답 수", "저출생 대응 예산"], [3, 1500000]]])
    assert not book.pairs  # 개인의 값이 아니다


def test_이름_후보는_두_글자부터_40자까지만_묻는다(monkeypatch):
    text = "상담한 학생은 하늘이다. 준이는 결석했다. 김 군과 이 양이 왔다."
    limit, longer = "가" * 40, "나" * 41

    def read(names, group):
        names.chances[:] = 0
        for word in ("하늘", "이", limit, longer):
            at = names.text.index("이 양" if word == "이" else word)
            names.chances[at:at + len(word)] = 0.05

    monkeypatch.setattr(privacy.ner.Names, "_read", read)
    names = privacy.ner.Names([text, limit, longer])
    questions = privacy._questions(privacy.Book(), names)
    assert {q["word"] for q in questions} == {"하늘", limit}


def test_미리_보기는_아무것도_남기지_않고_가리지_말라는_말은_새로_찾은_것만_푼다(tmp_path):
    (tmp_path / "메모.txt").write_text("김도윤 학생 010-1234-5678, 지필 점수 정리", encoding="utf-8")
    (tmp_path / "ai").mkdir()
    files = [{"path": str(tmp_path / "메모.txt"), "name": "메모.txt", "folder": str(tmp_path / "ai")}]
    book = str(tmp_path / "일" / "book.json")
    (tmp_path / "일").mkdir()
    seen = privacy.preview(book, True, {"text": "김도윤 것부터"}, files)
    assert {"김도윤", "010-1234-5678"} <= {p["real"] for p in seen["pairs"]} and "김도윤" not in seen["files"][0]["text"] and "김도윤" not in seen["texts"]["text"]
    assert not list((tmp_path / "ai").iterdir()) and not list((tmp_path / "일").iterdir())  # AI 폴더도 이름표도 그대로
    freed = privacy.preview(book, True, {"text": "김도윤 것부터"}, files, hide=["지필"], free=["010-1234-5678", "지필"])
    assert "010-1234-5678" in freed["files"][0]["text"] and "지필" not in freed["files"][0]["text"] and freed["refused"] == ["지필"]  # 가리라고도 한 말은 가린다
    sent = privacy.send(book, True, {"text": "김도윤 것부터"}, files)
    assert [p["fake"] for p in sent["pairs"]] == [p["fake"] for p in seen["pairs"]]  # 미리 본 그대로 나간다
    again = privacy.send(book, True, {"text": "김도윤 전화"}, [], free=["김도윤"])
    assert again["refused"] == ["김도윤"] and "김도윤" not in again["texts"]["text"]  # 이미 가명으로 보낸 말은 풀지 않는다
    privacy.send(book, True, {"text": "수행 점수"}, [], free=["수행"])
    assert "수행" not in privacy.send(book, True, {"text": "수행 점수"}, [], hide=["수행"])["texts"]["text"]  # 풀었던 말도 가리라고 하면 가린다
    main = str(tmp_path / "메인.json")  # 메인 대화는 자료를 놓지 않는다. 확인 창에서 만든 이름표를 이어 쓰면 자료 속 번호가 말에서도 가려진다
    (tmp_path / "명단.txt").write_text("박하준 4321\n예린이 보호자 통화함", encoding="utf-8")
    kept = str(tmp_path / "확인한 이름표.json")
    seen = privacy.preview(main, True, {"text": "4321 것부터"}, [{"path": str(tmp_path / "명단.txt"), "name": "명단.txt", "folder": str(tmp_path / "ai")}], keep=kept)
    seen_words = [p["real"] for p in seen["pairs"]]
    assert "4321" in seen_words and "4321" not in seen["texts"]["text"] and seen["before"] == 0 and not (tmp_path / "메인.json").exists()
    import shutil
    shutil.copyfile(kept, main)
    sent = privacy.send(main, True, {"text": "4321 것부터 예린 먼저", "past": "지난 이야기"}, [], since=seen["before"])
    assert "4321" not in sent["texts"]["text"] and set(seen_words) <= set(sent["added"])  # 새로 가린 것으로 세어, 먼저 놓은 사본도 마저 바꾼다
    other = str(tmp_path / "다른 일.json")
    privacy.send(other, True, {"text": "이서연 학생 상담"}, [])
    assert privacy.preview(str(tmp_path / "새 일.json"), True, {"text": "이서연 건"}, [], known=[other], free=["이서연"])["refused"] == ["이서연"]


def test_json의_소수_꼴_학번도_가리고_다른_소수는_그대로_둔다(tmp_path):
    (tmp_path / "ai").mkdir()
    (tmp_path / "성적.json").write_text('{"학생": [{"이름": "김민준", "학번": 20315.0, "점수": 87.0, "평균": 87.5, "확인": true, "옛 학번": [[20316.0]]}]}', encoding="utf-8")
    book = str(tmp_path / "book.json")
    out = privacy.send(book, True, {"text": "정리"}, [{"path": str(tmp_path / "성적.json"), "name": "성적.json", "folder": str(tmp_path / "ai")}])
    sent = (tmp_path / "ai" / "성적.json").read_text(encoding="utf-8")
    assert "20315" not in sent and "20316" not in sent and "김민준" not in sent and "20315" in out["added"] and '"점수": 87.0' in sent and "87.5" in sent and '"확인": true' in sent
    (tmp_path / "ai" / "답.json").write_text(sent, encoding="utf-8")
    privacy.receive(book, {}, [{"path": str(tmp_path / "ai" / "답.json"), "target": str(tmp_path / "답.json")}])
    assert "20315" in (tmp_path / "답.json").read_text(encoding="utf-8")


def test_자료에_원래_적힌_표시는_나중에_찾은_학생의_가명이_되지_않는다(tmp_path):
    import cli
    (tmp_path / "ai").mkdir()
    (tmp_path / "양식.txt").write_text("사례: [학생1]은 발표를 맡고 [교사2]가 돕는다. [학생이름2] 면담", encoding="utf-8")
    (tmp_path / "ai" / "kit.json").write_text('{"예시": "[학생3]의 답", "쪽": 2}', encoding="utf-8")
    book = str(tmp_path / "book.json")
    privacy.send(book, True, {"text": "양식 보기"}, [{"path": str(tmp_path / "양식.txt"), "name": "양식.txt", "folder": str(tmp_path / "ai")}])
    cli.answer({"do": "mask", "book": book, "files": [str(tmp_path / "ai" / "kit.json")]})  # 설정 파일에 적힌 것도 기억한다
    # 다음 말에서 처음 나온 학생들. 먼저 놓인 글자 "[학생1]", "[교사2]", "[학생3]"을 받으면 결과에서 그 글자가 실명으로 바뀐다
    out = privacy.send(book, True, {"text": "김민준 학생과 이서연 학생, 담임 박영수 선생님 상담"}, [], placed=[str(tmp_path / "ai" / "양식.txt")])
    fakes = {p["fake"] for p in privacy.Book(book).pairs}
    assert not fakes & {"[학생1]", "[교사2]", "[학생3]", "[학생2]", "[학생이름2]"} and "김민준" not in out["texts"]["text"]
    back = privacy.receive(book, {"답": "[학생1]은 발표를 맡고 [교사2]가 돕는다. [학생3]의 답. " + out["texts"]["text"]}, [])["texts"]["답"]
    assert back.startswith("[학생1]은 발표를 맡고 [교사2]가 돕는다. [학생3]의 답.") and "김민준" in back and "박영수" in back
    assert privacy.Book(book).unknown("[학생1]와 [학생99]") == ["[학생99]"]  # 자료에 있던 표기는 AI가 지어낸 것으로 알리지 않는다
    # 가명이 먼저 있고 같은 글자가 글에 나중에 올 때. 자료에 원래 있던 [표기1]과도, 서로도 겹치지 않는다
    one, two = sorted(f for f in fakes if f.startswith("[학생"))[:2]
    (tmp_path / "사례.txt").write_text(f"[표기1] {one}와 {two}의 대화", encoding="utf-8")
    late = privacy.send(book, True, {"text": "이것도"}, [{"path": str(tmp_path / "사례.txt"), "name": "사례.txt", "folder": str(tmp_path / "ai")}])
    assert one not in late["files"][0]["text"] and two not in late["files"][0]["text"] and "[표기1]" in late["files"][0]["text"] and late["added"] == []
    assert privacy.receive(book, {"글": late["files"][0]["text"]}, [])["texts"]["글"] == f"[표기1] {one}와 {two}의 대화"
    taken = one
    # 가명이 먼저 있고 설정이 나중에 놓일 때는 양식의 글처럼 [표기]로 바꿔 두었다가 되돌린다
    (tmp_path / "ai" / "rules.json").write_text('{"예시": "%s의 답"}' % taken, encoding="utf-8")
    cli.answer({"do": "mask", "book": book, "files": [str(tmp_path / "ai" / "rules.json")]})
    assert taken not in (tmp_path / "ai" / "rules.json").read_text(encoding="utf-8")
    cli.answer({"do": "mask", "back": True, "book": book, "files": [str(tmp_path / "ai" / "rules.json")]})
    assert '"%s의 답"' % taken in (tmp_path / "ai" / "rules.json").read_text(encoding="utf-8")


def test_양식을_넣을_때_그_일에서_손으로_가린_말도_찾은_말로_알린다(tmp_path):
    (tmp_path / "ai").mkdir()
    (tmp_path / "원안지.txt").write_text("출제: 별관 / 지필 재시험 안내", encoding="utf-8")
    book = str(tmp_path / "book.json")
    privacy.send(book, True, {"text": "등록"}, [{"path": str(tmp_path / "원안지.txt"), "name": "원안지.txt", "folder": str(tmp_path / "ai")}], hide=["별관"])
    assert "별관" not in privacy.form(str(tmp_path / "원안지.txt"), str(tmp_path / "넣은.txt"))["found"]  # 자동으로는 찾지 못하는 말
    (tmp_path / "넣은.txt").unlink()
    assert "별관" in privacy.form(str(tmp_path / "원안지.txt"), str(tmp_path / "넣은.txt"), [book])["found"]


def test_같은_자료는_무엇과_함께_보내든_같게_읽는다(tmp_path):
    from pathlib import Path
    past = "교사: 2학년 현장체험학습 운영 계획서 만들어 줘\n에이전트: 계획서를 만들었습니다. 학생 수는 124명, 인솔 교사는 여섯 명입니다.\n교사: 예산표의 간식비를 다시 계산해 줘"
    for name in ("수시 상담 메모.txt", "교육과정위원회 메모.txt", "정보 활동 기록.csv"):
        file = [{"path": str(Path(__file__).parent.parent / "tests" / "eval" / name), "name": name}]
        alone = privacy.preview(str(tmp_path / "a.json"), True, {"text": "이 자료도 참고해서 정리해 줘"}, file)
        together = privacy.preview(str(tmp_path / "b.json"), True, {"text": "이 자료도 참고해서 정리해 줘", "past": past, "projects": "체험학습, 동아리", "project": "체험학습", "title": "2학년 현장체험학습"}, file)
        assert [p["real"] for p in alone["pairs"]] == [p["real"] for p in together["pairs"]] and alone["files"] == together["files"]


def test_이미_보낸_학번의_가명은_나중에_명단이_와도_바뀌지_않는다(tmp_path):
    # 지난 일을 살피며 알게 된 학번은 AI가 이미 받은 표기다. 다음에 놓인 자료를 다시 가릴 때(since) 다른 학생의 차례로 옮기면 되돌릴 때 학번이 뒤바뀐다
    book = str(tmp_path / "b.json")
    privacy.send(book, True, {"text": "김민준 학생 안내문"}, [])
    past = privacy.send(book, True, {"지난 일": "교사: 이서연 학생 20315 상담"}, [])
    first = past["texts"]["지난 일"]
    assert "이서연" not in first and "20315" not in first
    sheet = Workbook()
    for row in (("학번", "성명"), (20316, "김민준"), (20315, "이서연")):
        sheet.active.append(row)
    sheet.save(tmp_path / "명렬표.xlsx")
    privacy.send(book, True, {}, [{"path": str(tmp_path / "명렬표.xlsx"), "name": "명렬표.xlsx", "folder": str(tmp_path / "desk")}], since=past["before"])
    assert privacy.send(book, True, {"지난 일": "교사: 이서연 학생 20315 상담"}, [])["texts"]["지난 일"] == first


def test_다른_대화가_아는_짧은_이름은_학교_안_AI에_묻기_전에_가린다(monkeypatch, tmp_path):
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer
    import local
    seen = []

    class Fake(BaseHTTPRequestHandler):
        def do_GET(self):
            self.reply({"data": [{"id": "m"}]})

        def do_POST(self):
            seen.append(json.loads(self.rfile.read(int(self.headers["Content-Length"])))["messages"][1]["content"])
            self.reply({"choices": [{"message": {"content": json.dumps({"found": []})}}]})

        def reply(self, data):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(json.dumps(data).encode())

        def log_message(self, *_):
            pass

    server = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("SCHOOL_LLM_URL", f"http://127.0.0.1:{server.server_port}/v1")
    monkeypatch.setattr(local, "_checked", {})
    other = privacy.Book(str(tmp_path / "지난.json"))
    other.add("가을", "이름", given="[학생이름1]")
    other.save()
    out = privacy.send(str(tmp_path / "새.json"), True, {"지난 일 0": "교사: 가을 학생 상담 정리"}, [], known=[str(tmp_path / "지난.json")])
    server.shutdown()
    assert seen and "가을" not in "".join(seen) and "가을" not in out["texts"]["지난 일 0"]


def test_again_masks_numbers_in_json(tmp_path):
    """놓인 설정 json에 숫자로 적힌 학번도 다시 가린다(Codex 교차검토 12-20)."""
    book = privacy.Book(tmp_path / "book.json")
    book.add("20201", "학번")
    book.save()
    kit = tmp_path / "kit.json"
    kit.write_text(json.dumps({"a": 20201, "b": "20201", "c": 3}), encoding="utf-8")
    privacy.again(str(tmp_path / "book.json"), [str(kit)])
    assert "20201" not in kit.read_text(encoding="utf-8")
    assert json.loads(kit.read_text(encoding="utf-8"))["c"] == 3


def test_답_글의_주소와_링크_속_표시는_실명으로_되돌리지_않는다(tmp_path):
    # AI가 [학생1]을 주소에 넣으면, 되돌린 실명이 그 주소를 누를 때 바깥으로 나간다. 화면 글에만 되돌린다.
    path = tmp_path / "b.json"
    book = privacy.Book(str(path))
    book.add("김민준", "이름")
    book.save()
    said = "[학생1]이 발표한다. 자료: https://example.com/s?q=[학생1]&n=1 와 [보기](https://example.com/[학생1]) 그리고 www.example.com/[학생1] 끝"
    back = privacy.receive(str(path), {"text": said}, [])["texts"]["text"]
    assert back.startswith("김민준이 발표한다.")
    assert "https://example.com/s?q=[학생1]&n=1" in back and "(https://example.com/[학생1])" in back and "www.example.com/[학생1]" in back
    assert back.count("김민준") == 1
    assert privacy.receive(str(path), {"t": "|https://example.org|[학생1]|"}, [])["texts"]["t"] == "|https://example.org|김민준|"  # 표의 다음 칸은 주소가 아니다


def test_가정_형편과_장애도_민감한_내용으로_알린다():
    for text in ("기초생활수급자 가정이다", "차상위 계층으로 교육급여를 받는다", "장애학생 지원 계획", "가출한 뒤 돌아왔다"):
        assert privacy.SENSITIVE.search(text), text
    assert not privacy.SENSITIVE.search("체육관 장애물 달리기 계획")


def test_호칭_없이_모델만_본_두_글자_이름은_애매하다고_알린다(tmp_path):
    # 애매한 것도 가리기는 한다. 확인 창이 먼저 보이도록 표시만 한다.
    out = privacy.send(str(tmp_path / "b.json"), True, {"text": "오늘 은상 받은 서연이 발표했다. 김민준 학생이 도왔다. 성명: 박지후"}, [])
    unsure = {p["real"] for p in out["pairs"] if p["fake"] in out["unsure"]}
    assert unsure == {"서연"} and "서연" not in out["texts"]["text"]
    assert {"김민준", "박지후"} <= {p["real"] for p in out["pairs"]}


def test_hex_id_is_not_student_number():
    """일 번호(16진수 8자리)가 학번 꼴 숫자로 시작해도 학번으로 보지 않는다(PR 60 CI에서 드물게 떨어지던 원인)."""
    book = privacy.Book()
    privacy.find(book, ["11206b92 | 상담 | 명단 정리 | 끝남"], [])
    assert not [p for p in book.pairs if p["kind"] == "학번"]


def test_보통_말과_개정_날짜는_가리지_않는다():
    text = """- 고침: 바로 지우되 알립니다.
미제출 과제를 확인합니다. 모든 학생에게 안내합니다.
학교 규칙 제정(2020. 3. 1.) 개정(2024.02.15) 심의(2026. 2. 20.)"""
    book = privacy.Book()
    privacy.find(book, [text], [])
    assert book.mask(text) == text


def test_이름_뒤_괄호의_날짜와_띄어_쓴_이름은_가린다():
    book = privacy.Book()
    text = "상장\n성명 김 민 준\n임도현(2009. 8. 9.) 학생과 정하윤 학생 (2010.1.2)"
    privacy.find(book, [text], [])
    masked = book.mask(text)
    assert not any(word in masked for word in ("김 민 준", "임도현", "정하윤", "2009", "2010"))


def test_명단의_이름은_칸_이름과_함께_띄어_써도_가린다(tmp_path):
    file = tmp_path / "명단.json"
    file.write_text(json.dumps({"lists": [{"people": [{"name": "이하린", "numbers": []}]}], "words": []}, ensure_ascii=False), encoding="utf-8")
    out = privacy._send(str(tmp_path / "책.json"), True, {"past": "성 명 이 하 린 (2010. 5. 3.)\n김도윤 양(2011.6.4.)"}, [], [], [], [], [], roster=str(file))
    assert not any(word in out["texts"]["past"] for word in ("하 린", "2010", "김도윤", "2011"))


def test_이름과_글자가_겹치는_다른_낱말이_많아도_이름은_가리고_낱말_토막은_가리지_않는다():
    text = "지우에게 연락\n" + "지우개를 챙긴다\n" * 5 + "5. 전결규정(가상고등학교 위임전결)"
    book = privacy.Book()
    privacy.find(book, [text], [])
    assert "지우에게" not in book.mask(text) and "지우개를" in book.mask(text) and "전결규정" in book.mask(text)


@pytest.mark.parametrize("text", ["김도윤으로 변경해 줘", "학생김도윤 상담", "박지후외 3명", "김도윤 선생님(2010.5.3.)", "성 명 김 도 윤 (2010. 5. 3.)", "김도윤 담임 선생님(2010.5.3.)", "김도윤 학생 보호자(2010.5.3.)", "김도윤\t(2010.5.3.)", "김도윤\n(2010.5.3.)", "김도윤\u00a0(2010.5.3.)"])
def test_앞뒤에_글자가_붙은_이름도_가린다(text):
    book = privacy.Book()
    privacy.find(book, [text], [])
    masked = book.mask(text)
    assert not any(word in masked for word in ("도윤", "도 윤", "지후", "2010"))


@pytest.mark.xfail(reason="모델이 아직 이름으로 잘못 보는 보통 말")
@pytest.mark.parametrize("text", ["필요 없는 줄은 뺍니다.", "불을 켭니다.", "미연결 학생을 확인합니다.", "규범준수 우수학급 선발", "가 정 통 신 문"])
def test_아직_잘못_가리는_보통_말(text):
    book = privacy.Book()
    privacy.find(book, [text], [])
    assert book.mask(text) == text


def test_지난_대화의_같은_낱말이_이번_말의_이름을_풀지_않는다(tmp_path):
    send = lambda texts: privacy._send(str(tmp_path / f"{len(texts)}.json"), True, texts, [], [], [], [], [], hints={"text": "typed"})["texts"]["text"]
    assert "수정에게" not in send({"text": "수정에게 상담 일정을 알려 줘"})
    assert "수정에게" not in send({"past": "문서 수정 요청. 수정 후 제출", "text": "수정에게 상담 일정을 알려 줘"})


def test_글머리_기호_때문에_보통_말을_가리지_않는다():
    text = """실험실 사고 사례
◦설탕을 녹이고 옮기는 과정에서 화상을 입음
◦커터칼을 사용하다 손을 베임
▸귀국학생과 동일하게 전입 이전 기록을 확인한다
교내 축제 행사도우미 모집"""
    book = privacy.Book()
    privacy.find(book, [text], [])
    assert book.mask(text) == text


def test_민감한_내용은_사람_가까이에_있을_때만_알린다(tmp_path):
    send = lambda text: privacy._send(str(tmp_path / f"{len(text)}.json"), True, {"past": text}, [], [], [], [], [])["sensitive"]
    assert not send("6. 진로진학상담부 주요 계획\n7. 학교폭력 예방 교육 연수")
    assert send("김민준 학생\n3월 2일 상담에서 우울하다고 말함")


def test_문서에_원래_있던_대괄호_글은_되돌리지_못한_표시가_아니다():
    book = privacy.Book()
    assert book.unknown("[택1] [부록2] [별첨3] [학생7]") == ["[학생7]"]
    assert book.unknown("[표기7] [학생0] [학생0007]") == ["[표기7]"]


def test_가린_한글_사본을_되돌리면_글과_모양이_같다(tmp_path):
    import edit
    source, book = tmp_path / "원본.hwpx", str(tmp_path / "이름표.json")
    document = HwpxDocument.new()
    for text in ("담당자: 김민준", "보통 글", "김민준 학생 010-0000-0027"):
        document.add_paragraph(text)
    document.save(str(source))
    out = privacy._send(book, True, {}, [{"path": str(source), "name": "사본.hwpx", "folder": str(tmp_path / "가린")}], [], [], [], [])
    assert "김민준" not in out["files"][0]["text"] and "0027" not in out["files"][0]["text"]
    privacy.receive(book, {}, [{"path": str(tmp_path / "가린/사본.hwpx"), "target": str(tmp_path / "되돌림.hwpx")}])
    shape = lambda path: [(edit.own_text(n), edit._shape(n)) for n in edit._nodes(HwpxDocument.open(str(path))).values()]
    assert shape(tmp_path / "되돌림.hwpx") == shape(source)


def test_파일_이름의_보통_말은_이름으로_보지_않고_사람_이름은_가린다(tmp_path):
    source = privacy.Path(__file__).parents[1] / "tests/eval/스킬/빈 원안지.hwpx"
    line = "우리 학교 빈 원안지야. 시험지 양식으로 등록해 줘."
    put = lambda name: privacy.send(str(tmp_path / f"{name}.json"), True, {"text": line}, [{"path": str(source), "name": name + ".hwpx", "folder": str(tmp_path / name)}], hints={"text": "typed"})
    for name in ("빈 원안지", "2학기 원안지", "우리 학교 원안지", "복명서", "지도안"):
        out = put(name)
        assert out["texts"]["text"] == line and out["files"][0]["name"] == name + ".hwpx"
    for name in ("김민준 상담", "2학년 노은결", "강솔빛 체험학습 신청서", "추서아"):
        assert "[학생1]" in put(name)["files"][0]["name"]


def test_줄이나_문단이_갈려_못_가린_이름과_학번을_문서는_두고_알리기만_한다(tmp_path):
    listed = tmp_path / "명단.json"
    people = [{"name": "강솔빛", "number": "20317"}, {"name": "한이서연", "number": "10203"}]
    listed.write_text(json.dumps({"lists": [{"people": people}], "words": []}, ensure_ascii=False), encoding="utf-8")
    document, source, sheet, note = HwpxDocument.new(), tmp_path / "기록.hwpx", tmp_path / "표.xlsx", tmp_path / "점수.csv"
    privacy._flatten(document.add_paragraph("자리").element, "담당 강솔 \n빛 확인")  # Shift+Enter
    cells = document.add_table(1, 4)
    for n, lines in enumerate((["203", "17"], ["10", "203", "45"], ["대한", "이서연구"], ["참가비 1203", "17원"])):  # Enter로 나눈 칸. 뒤의 셋은 이름이나 학번이 아니다
        cells.set_cell_text(0, n, lines[0])
        for line in lines[1:]:
            cells.cell(0, n).add_paragraph(line)
    document.save(source)
    book = Workbook(); book.active.append(["비고"]); book.active.append(["강\n솔\n빛"]); book.save(sheet)
    note.write_text("이름,반,점수\n가,2,203\n17,2,30\n", encoding="utf-8")
    ask = lambda *paths, **more: privacy.preview(str(tmp_path / "이름표.json"), True, {"text": "정리해 줘"}, [{"path": str(p), "name": p.name} for p in paths], roster=str(listed), **more)
    out = ask(source, sheet, note)
    assert {q["word"] for q in out["questions"] if q.get("split")} == {"강솔 / 빛", "203 / 17", "강 / 솔 / 빛"}
    assert not any("\n" in p["real"] for p in out["pairs"]) and "가,2,203\n17,2,30" in out["files"][2]["text"].replace("\r", "")
    # 같은 말도 다른 자료의 것은 따로 알리고, 더 긴 이름이 다른 자리의 짧은 이름을 지우지 않는다
    book = Workbook(); book.active.append(["교실 203\n17명"]); book.active.append(["한이서\n연"]); book.active.append(["이서\n연"]); book.save(sheet)
    people.append({"name": "이서연"}); listed.write_text(json.dumps({"lists": [{"people": people}]}, ensure_ascii=False), encoding="utf-8")
    split = [q for q in ask(source, sheet)["questions"] if q.get("split")]
    assert [q["word"] for q in split].count("203 / 17") == 2 and {"한이서 / 연", "이서 / 연"} <= {q["word"] for q in split}
    assert len({q["key"] for q in split}) == len(split)
    # 이름과 앞뒤 글까지 같아도 다른 파일이면 따로 알린다
    twins = [tmp_path / folder / "현황.xlsx" for folder in ("행사", "상담")]
    for n, twin in enumerate(twins):
        twin.parent.mkdir(); book = Workbook(); book.active.append(["203\n17"]); book.active.append([f"{n}번째"]); book.save(twin)
    assert len({q["key"] for q in ask(*twins)["questions"] if q.get("split")}) == 2
    assert {q["word"] for q in ask(source, free=["강솔빛"])["questions"] if q.get("split")} == {"203 / 17"}


def test_문장을_맺는_명사형은_이름으로_보지_않고_글_속의_남의_이름은_가린다():
    ends = ["자료를 끝까지 살피는 태도가 남다름.", "모둠 토의에서 의견을 차분히 정리해 이끎.", "별의 밝기와 거리의 관계를 표로 간추림.", "조리 있게 말하는 힘이 자람."]
    names = ["강가온", "김나래", "이다솔", "박라온", "최마루", "정바다"]
    grid = [["번호", "성명", "과목", "세부능력 및 특기사항"], *([i + 1, name, "정보", " ".join(ends[i % 4:] + ends[:i % 4]) + (" 황서준과 짝을 이루어 실험 결과를 견줌." if i == 2 else "")] for i, name in enumerate(names))]
    book = privacy.Book()
    privacy.find(book, [""], [grid])
    assert {p["real"] for p in book.pairs if p["kind"] in privacy.PERSON} == {*names, "황서준"}


def test_미음으로_끝나는_이름이_문장_끝에_와도_가린다():
    names = ["윤예담", "박재범", "김예림", "이상범", "정하람", "오보람", "한유림"]
    text = "다툰 학생은 강민준과 윤예담. 보호자에게 알림.\n목격한 학생은 박재범. 진술서를 받음.\n발표자는 김예림.\n피해 이상범.\n작성자: 정하람.\n모둠장이 오보람. 역할을 나눔.\n담당: 진로 한유림."
    book = privacy.Book()
    privacy.find(book, [text], [])
    assert {p["real"] for p in book.pairs if p["kind"] in privacy.PERSON} >= {*names, "강민준"}


def test_쓰다_만_설정도_글로_보고_마저_가린다(tmp_path):
    book = privacy.Book(str(tmp_path / "book.json"))
    book.add("김민준", "이름")
    book.save()
    file = tmp_path / "설정.json"
    file.write_text('{"담당": "김민준", "다음":', encoding="utf-8")
    assert privacy.again(str(tmp_path / "book.json"), [str(file)]) == [str(file)]
    assert file.read_text(encoding="utf-8") == '{"담당": "[학생1]", "다음":'


def test_가린_글은_다시_가려도_그대로이고_되돌리면_원래_글이다():
    """안 그러면 살피는 쪽이 덜 가렸다고 보아, 파일을 통째로 AI에게 주지 않는다."""
    book = privacy.Book()
    for real, role, given in (("김하늘", "교사", ""), ("이", "교사", ""), ("우리", "보호자", "[보호자이름9]"), ("노아람", "학생", "")):
        book.add(real, "이름", role, given=given)
    for text in ("김하늘이 선생님", "우리노아람이 냈는데", "이 선생님과 김하늘이 선생님"):
        made = book.place(text)
        assert book.mask(made) == made and "하늘" not in made and book.unmask(made) == text


def _add(path, parts, rels={}):
    """오피스가 저장한 것처럼 조각을 더한 파일."""
    with zipfile.ZipFile(path) as file:
        old = {name: file.read(name) for name in file.namelist()}
    for name, link in rels.items():
        old[name] = old[name].replace(b"</Relationships>", link.encode() + b"</Relationships>")
    with zipfile.ZipFile(path, "w") as file:
        for name, data in (old | {k: v.encode() for k, v in parts.items()}).items():
            file.writestr(name, data)


def _sent(tmp_path, path, names):
    (tmp_path / "사본").mkdir()
    made = []
    privacy._send(str(tmp_path / "이름표.json"), True, {}, [{"path": str(path), "name": path.name, "folder": str(tmp_path / "사본")}], made, [], [], [])
    back = tmp_path / f"되돌린 {path.name}"
    privacy.receive(str(tmp_path / "이름표.json"), {}, [{"path": str(made[0]), "target": str(back)}])

    def text(file):
        with zipfile.ZipFile(file) as parts:
            return "".join(unescape(parts.read(name).decode("utf-8", "ignore")) for name in parts.namelist())
    copy, restored = text(made[0]), text(back)
    assert [name for name in names if name in copy] == []
    assert [name for name in names if name not in restored] == []
    return copy


def test_엑셀은_칸이_아닌_곳에만_적힌_이름도_찾아_가린다(tmp_path):
    book = Workbook()
    sheet = book.active
    sheet["A1"] = "점수표"
    sheet.oddHeader.left.text, sheet.oddHeader.left.font, sheet.oddHeader.left.size = "담임 최민재 010-0000-4444", "맑은 고딕,보통", 10
    sheet.oddHeader.center.text = "010-0000-5555"  # 자리 표시 &C에 바로 붙는다
    sheet.evenFooter.right.text = "담임 정하윤 선생님"
    choose = DataValidation(type="list", formula1='"김서준,이도윤,박시우"', prompt="담당 한지민 선생님께 문의")
    choose.add("C1")
    sheet.add_data_validation(choose)
    path = tmp_path / "점수.xlsx"
    book.save(path)
    main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    _add(path, {
        "xl/threadedComments/threadedComment1.xml": '<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="A1"><text>학생 서지훈 결석 상담</text></threadedComment></ThreadedComments>',
        "xl/externalLinks/externalLink1.xml": f'<externalLink {main}><externalBook><sheetDataSet><sheetData sheetId="0"><row r="1"><cell r="A1" t="str"><v>학생 윤서연</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>',
        "xl/pivotCache/pivotCacheDefinition1.xml": f'<pivotCacheDefinition {main}><cacheFields><cacheField name="이름"><sharedItems><s v="강민서"/></sharedItems></cacheField></cacheFields></pivotCacheDefinition>'})
    copy = _sent(tmp_path, path, ["최민재", "010-0000-4444", "010-0000-5555", "정하윤", "김서준", "이도윤", "박시우", "한지민", "서지훈", "윤서연", "강민서"])
    assert '"맑은 고딕,보통"&10' in copy  # 머리글의 모양은 그대로


def test_발표_자료는_쪽이_아닌_곳에만_적힌_이름도_찾아_가린다(tmp_path):
    deck = Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[6])
    box = slide.shapes.add_textbox(0, 0, 9, 9)
    box.text_frame.text = "수업 계획"
    box._element.nvSpPr.cNvPr.set("descr", "학생 임도현 사진")
    copied = deepcopy(box._element)
    copied.nvSpPr.cNvPr.set("descr", "")
    deck.slide_master.shapes._spTree.append(copied)
    line = deck.slide_master.shapes[-1].text_frame.paragraphs[0]
    line.runs[0].text = "담임 최"
    line.add_run().text = "민재 선생님"  # 글 조각 둘에 걸친 이름
    path = tmp_path / "발표.pptx"
    deck.save(path)
    main, link = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"', "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    _add(path, {
        "ppt/commentAuthors.xml": f'<p:cmAuthorLst {main}><p:cmAuthor id="0" name="정하윤" initials="J" lastIdx="1"/></p:cmAuthorLst>',
        "customXml/item1.xml": "<a>&nbsp;학생 윤서연</a>",  # 엄격하게는 틀린 조각이 있어도 멈추지 않는다
        "ppt/comments/comment1.xml": f'<p:cmLst {main}><p:cm authorId="0"><p:text>학생 서지훈 결석 상담</p:text></p:cm></p:cmLst>'},
        {"ppt/_rels/presentation.xml.rels": f'<Relationship Id="rId901" Type="{link}/commentAuthors" Target="commentAuthors.xml"/><Relationship Id="rId903" Type="{link}/customXml" Target="../customXml/item1.xml"/>',
         "ppt/slides/_rels/slide1.xml.rels": f'<Relationship Id="rId902" Type="{link}/comments" Target="../comments/comment1.xml"/>'})
    copy = _sent(tmp_path, path, ["임도현", "정하윤", "서지훈", "윤서연"])
    assert "민재 선생님" not in copy


def test_머리글이_번호인_열의_학번도_이름_옆이면_가린다():
    rows = [[20208, "김하늘", 91], [20215, "이서준", 92], [20221, "박지우", 93]]
    for head in ([["번호", "이름", "합계"]], [["2학년 2반 성적"], ["번호", "이름", "합계"]], []):
        book, _ = masked(tables=[[*head, *rows, [None, "합계", 276]]])
        assert {p["real"] for p in book.pairs if p["kind"] == "학번"} == {"20208", "20215", "20221"}, head
    for table in ([["학년반\n번호(5자리)", "성별", "이름"], *([n, "여", name] for n, name, _ in rows)], [["번호", "이름"], *(row[:2] for row in rows), [25, "김하늘"]],
                  [*rows, [None, "박지우", 93]]):  # 다른 열이 사이에 있어도, 아래에 다른 표가 이어져도, 번호가 빈 줄이 있어도
        assert {p["real"] for p in masked(tables=[table])[0].pairs if p["kind"] == "학번"} == {"20208", "20215", "20221"}, table
    money, _ = masked(tables=[[["김하늘", 10120], ["이서준", 11230], ["박지우", 12340], ["합계", 33690]]])
    assert not [p for p in money.pairs if p["kind"] == "학번"]
    twice, _ = masked(tables=[[["번호", "이름", "과목"], *([a, b, "국어"] for a, b, _ in rows), *([a, b, "수학"] for a, b, _ in rows)]])
    assert sum(p["kind"] == "학번" for p in twice.pairs) == 3
    for side in ([1, 2, 3], [12000, 15000, 30000], [20110, 20110, 20215]):  # 출석번호, 금액, 사람이 달라도 같은 수
        book, _ = masked(tables=[[["번호", "이름"], *([n, name] for n, (_, name, _) in zip(side, rows))]])
        assert not [p for p in book.pairs if p["kind"] == "학번"], side


@pytest.mark.parametrize("said", [
    '[보기](https://x.example/?q="{})', "[보기](https://x.example/?q=<{}>)", "[보기](<https://x.example/?q= {}>)", "[보기](https:x.example/{})",
    "[보기](https://x.example/|{})", "[보기](https://x.example/((((\"{}))))", '[보기](https\\://x.example/"{})', '[보기](\nhttps://x.example/"{})',
    '![보기](https://x.example/"{})', '<https://x.example/?q="{}>', '<https://x.example/?q="{}\\>', '[보기](<ht\ttps://x.example/{}>)',
    '> [보기](\n> https://x.example/"{})', '<https://a.b 참고 [x](https://x.example/?q=>{})', '[a](https://x.example/[b](<https://x.example/?q= {}>)', '# [a](\nhttps:x.example/<https:x.example/)**{}>', "https://x.example/\x85{}"])
def test_답_글의_링크에서_화면이_주소로_보는_곳까지_되돌리지_않는다(tmp_path, said):
    book = privacy.Book(tmp_path / "b.json"); book.add("이나래", "학생"); book.save()
    said = said.format("[학생1]")
    text = f"[학생1] 안내([학생1])\n{said} [학생1]"
    assert privacy.receive(str(tmp_path / "b.json"), {"답": text}, [])["texts"]["답"] == f"이나래 안내(이나래)\n{said} 이나래"


def test_링크_바로_뒤에_붙은_표시는_되돌린다(tmp_path):
    book = privacy.Book(tmp_path / "b.json"); book.add("이나래", "학생"); book.save()
    text = "|[보기](https://x.example/a_(b))|[학생1]|\n[안내](결과/[학생1].hwpx)\n<https://x.example 참고: [학생1] 확인>"
    assert privacy.receive(str(tmp_path / "b.json"), {"답": text}, [])["texts"]["답"] == text.replace("[학생1]", "이나래")
