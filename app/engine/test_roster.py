"""등록한 학생 명단: 읽기, 보낼 때 가리기, 보통 낱말과 같은 이름."""
import json
import random
import re

import pytest
from hwpx import HwpxDocument
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font

import edit
import privacy
import roster
import spots
from edit import EditError


def _attendance(path, rows, head=("번호", "성명", "3/2", "3/3", "3/4"), title="2학년 3반 출석부"):
    book = Workbook()
    sheet = book.active
    sheet.append([title])
    sheet.merge_cells("A1:E1")
    sheet.append([])
    sheet.append(list(head))
    sheet.append([None, None, "월", "화", "수"])
    for row in rows:
        sheet.append(list(row))
    book.save(path)
    return str(path)


def _listed(tmp_path, people, words=()):
    file = tmp_path / "명단.json"
    file.write_text(json.dumps({"lists": [{"people": [p if isinstance(p, dict) else {"name": p} for p in people]}], "words": list(words)}, ensure_ascii=False), encoding="utf-8")
    return str(file)


def _send(tmp_path, text, listed, **more):
    return privacy.send(str(tmp_path / "이름표.json"), True, {"text": text}, [], roster=listed, **more)


@pytest.fixture
def lists(tmp_path):
    path = tmp_path / "등록.json"
    path.write_text(json.dumps({"lists": [
        {"id": "가", "people": [{"name": "별하", "number": "00123", "no": 7}, {"name": "나래", "no": None}]},
        {"id": "나", "people": [{"name": "별하", "number": "B1234"}]},
    ], "words": ["직접 넣은 말"]}), encoding="utf-8")
    return str(path)


def test_엑셀_모든_시트에서_명단_줄만_늘리고_서식과_병합을_유지한다(tmp_path, lists):
    source, target = tmp_path / "양식.xlsx", tmp_path / "새로" / "결과.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.append(["번호", "성명", "학번", "서명"])
    sheet.append(["[명단:번호]", "[명단:성명]", "[명단:학번]", None, "고정"])
    sheet.row_dimensions[2].height = 31
    sheet["B2"].font = Font(bold=True)
    sheet.merge_cells("E2:F2")
    sheet.append(["확인", "담임"])
    sheet.merge_cells("B3:C3")
    sheet.append(["[명단:번호]번 [명단:이름] ([명단:성명])"])
    book.create_sheet("둘").append(["[명단:이름]"])
    book.save(source)
    before = source.read_bytes()
    assert roster.fill(str(source), str(target), lists, "가") == {"filled": 2}
    assert source.read_bytes() == before
    made = load_workbook(target)
    sheet = made.active
    assert [row[:5] for row in sheet.values][1:] == [
        (7, "별하", "00123", None, "고정"),
        (2, "나래", None, None, "고정"),
        ("확인", "담임", None, None, None),
        ("7번 별하 (별하)", None, None, None, None),
        ("2번 나래 (나래)", None, None, None, None),
    ]
    assert sheet["B3"].font.bold and sheet.row_dimensions[3].height == 31
    assert {str(area) for area in sheet.merged_cells.ranges} == {"E2:F2", "E3:F3", "B4:C4"}
    assert list(made["둘"].values) == [("별하",), ("나래",)]


@pytest.mark.parametrize("case", ["학생 줄", "합계", "아래 줄", "다른 시트", "인쇄 영역", "자동 필터", "유효성", "다른 시트 목록", "차트"])
def test_명단을_늘리면_수식이나_범위가_어긋나는_파일은_저장하지_않는다(tmp_path, lists, case):
    from openpyxl.chart import BarChart, Reference
    from openpyxl.worksheet.datavalidation import DataValidation
    source, target = tmp_path / "양식.xlsx", tmp_path / "결과.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.append(["번호", "성명", "점수", "가점"])
    sheet.append(["[명단:번호]", "[명단:성명]", 10, 1])
    sheet.append(["기준", 2, 8])
    if case == "학생 줄":
        sheet["E2"] = "=C2+D2"
    elif case == "합계":
        # 두 명을 채우고도 B2:B2를 그대로 두면 첫 학생만 센다. 수식 문자열 보존만으로는 틀린 결과다.
        sheet["B3"] = "=COUNTA(B2:B2)"
    elif case == "아래 줄":
        sheet["E3"] = "=C3/B3"
    elif case == "다른 시트":
        book.create_sheet("집계")["A1"] = "=Sheet!C3"
    elif case == "인쇄 영역":
        sheet.print_area = "A1:E3"
    elif case == "자동 필터":
        sheet.auto_filter.ref = "A1:E2"
    elif case == "유효성":
        rule = DataValidation(type="whole", operator="greaterThan", formula1="0")
        rule.add("C2")
        sheet.add_data_validation(rule)
    elif case == "다른 시트 목록":
        rule = DataValidation(type="list", formula1="Sheet!$B$2:$B$3")
        rule.add("A1")
        book.create_sheet("선택").add_data_validation(rule)
    elif case == "차트":
        chart = BarChart()
        chart.add_data(Reference(sheet, min_col=3, min_row=2, max_row=3))
        book.create_sheet("집계").add_chart(chart, "A1")
    book.save(source)
    before = source.read_bytes()
    with pytest.raises(EditError, match="수식|범위|차트"):
        roster.fill(str(source), str(target), lists, "가")
    assert not target.exists() and source.read_bytes() == before


def test_한_명은_줄을_늘리지_않고_수식과_범위를_그대로_둔다(tmp_path, lists):
    source, target = tmp_path / "양식.xlsx", tmp_path / "결과.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.append(["번호", "성명"])
    sheet.append(["[명단:번호]", "[명단:성명]", '="[명단:이름]"'])
    sheet.append(["합계", "=COUNTA(B2:B2)"])
    sheet.auto_filter.ref = "A1:B2"
    book.save(source)
    assert roster.fill(str(source), str(target), lists, "나") == {"filled": 1}
    saved = load_workbook(target).active
    assert list(saved.values)[1:] == [(1, "별하", '="[명단:이름]"'), ("합계", "=COUNTA(B2:B2)", None)]
    assert saved.auto_filter.ref == "A1:B2"


def test_명단을_고르지_않으면_같은_이름도_등록한_차례대로_전부_넣는다(tmp_path, lists):
    source, target = tmp_path / "양식.xlsx", tmp_path / "결과.xlsx"
    book = Workbook()
    book.active.append(["[명단:명칭]", "[명단:번호]", "[명단:이름]", "[명단:학번]"])
    book.save(source)
    assert roster.fill(str(source), str(target), lists) == {"filled": 3}
    assert list(load_workbook(target).active.values) == [
        ("[명단:명칭]", 7, "별하", "00123"), ("[명단:명칭]", 2, "나래", None), ("[명단:명칭]", 3, "별하", "B1234")]


def test_엑셀에서_등호로_시작하는_값도_글로_채운다(tmp_path):
    source, target = tmp_path / "양식.xlsx", tmp_path / "결과.xlsx"
    book = Workbook()
    book.active.append(["[명단:이름]"])
    book.save(source)
    roster.fill(str(source), str(target), _listed(tmp_path, ["=1+1"]))
    cell = load_workbook(target).active["A1"]
    assert cell.data_type == "s" and cell.value == "=1+1"


def test_한글_표_안은_줄마다_밖은_문단마다_명단을_채운다(tmp_path, lists):
    source, target = tmp_path / "양식.hwpx", tmp_path / "결과.hwpx"
    doc = HwpxDocument.new()
    title = doc.add_paragraph("확인 [명단:")
    title.add_run("이름] ([명단:학번])", bold=True)
    table = doc.add_table(4, 3)
    for r, row in enumerate([["이름", "학번", "번호"], ["[명단:성명]", "[명단:학번]", "[명단:번호]번"],
                             ["다시 [명단:이름]", "서명", ""], ["끝", "", ""]]):
        for c, text in enumerate(row):
            table.set_cell_text(r, c, text)
    doc.add_paragraph("마지막")
    doc.save(str(source))
    before = source.read_bytes()
    assert roster.fill(str(source), str(target), lists, "가") == {"filled": 2}
    assert source.read_bytes() == before
    data = target.read_bytes()
    assert [[cell.split("]", 1)[1].strip() for cell in row] for row in spots.tables(data)[0]] == [
        ["이름", "학번", "번호"], ["별하", "00123", "7번"], ["나래", "", "2번"],
        ["다시 별하", "서명", ""], ["다시 나래", "서명", ""], ["끝", "", ""]]
    lines = list(spots.read(data).values())
    assert [line for line in lines if line.startswith("확인")] == ["확인 별하 (00123)", "확인 나래 ()"]
    assert lines[-1] == "마지막"
    saved = HwpxDocument.open(str(target))
    table = next(node for node in saved.sections[0].element.iter() if edit._local(node) == "tbl")
    assert table.get("rowCnt") == "6"
    for row in edit._children(table, "tr")[1:-1]:
        assert not any(edit._local(part) == "linesegarray" for part in row.iter())
    for node in spots.paragraphs(saved.sections[0].element):
        if "별하" in spots.own_text(node) or "나래" in spots.own_text(node):
            assert not any(edit._local(part) == "linesegarray" for part in node)


@pytest.mark.parametrize("ext", [".hwpx", ".xlsx"])
def test_세로_병합한_자리에서는_학생을_겹쳐_넣지_않는다(tmp_path, lists, ext):
    source, target = tmp_path / ("양식" + ext), tmp_path / ("결과" + ext)
    if ext == ".hwpx":
        doc = HwpxDocument.new()
        table = doc.add_table(2, 2)
        table.merge_cells(0, 0, 1, 0)
        table.set_cell_text(0, 0, "[명단:이름]")
        doc.save(str(source))
    else:
        book = Workbook()
        book.active["A1"] = "[명단:이름]"
        book.active.merge_cells("A1:A2")
        book.save(source)
    before = source.read_bytes()
    with pytest.raises(EditError, match="세로로 합"):
        roster.fill(str(source), str(target), lists)
    assert not target.exists() and source.read_bytes() == before
    # 한 명이면 병합을 건드릴 필요가 없다.
    assert roster.fill(str(source), str(target), lists, "나") == {"filled": 1}


def test_명단을_채우는_동안_바뀐_원본을_보호하고_임시_파일도_정리한다(tmp_path, lists, monkeypatch):
    source, target = tmp_path / "양식.xlsx", tmp_path / "결과.xlsx"
    book = Workbook()
    book.active.append(["[명단:성명]"])
    book.save(source)
    files = set(tmp_path.iterdir())
    fill = roster._fill_xlsx

    def changed(data, people):
        result = fill(data, people)
        source.write_bytes(b"changed")
        return result

    monkeypatch.setattr(roster, "_fill_xlsx", changed)
    with pytest.raises(EditError, match="원본이 바뀌었습니다"):
        roster.fill(str(source), str(target), lists)
    assert set(tmp_path.iterdir()) == files and source.read_bytes() == b"changed"


def test_등록한_학생과_명단_자리가_있어야_새_파일에만_채운다(tmp_path, lists):
    source, target = tmp_path / "양식.xlsx", tmp_path / "결과.xlsx"
    book = Workbook()
    book.active.append(['="[명단:이름]"'])
    book.save(source)
    with pytest.raises(EditError, match="등록된 학생 명단이 없습니다"):
        roster.fill(str(source), str(target), "", "")
    with pytest.raises(EditError, match="등록된 학생 명단이 없습니다"):
        roster.fill(str(source), str(target), lists, "지운 명단")
    with pytest.raises(EditError, match="한글.*엑셀"):
        roster.fill("양식.hwp", str(target), lists)
    with pytest.raises(EditError, match="명단 자리가 없습니다"):
        roster.fill(str(source), str(target), lists)
    assert not target.exists()
    book.active.append(["[명단:이름]"])
    book.save(source)
    target.write_bytes(b"keep")
    for dest in (target, source):
        before = dest.read_bytes()
        with pytest.raises(EditError, match="원본"):
            roster.fill(str(source), str(dest), lists)
        assert dest.read_bytes() == before


def test_이름만_부른_자리와_확률이_글_전체를_찾을_때와_같다(monkeypatch):
    rng = random.Random(413)
    words = ["민", "민준", "민준이", "준이", "하늘", "지우", "김 민 준", "AA", "A.A", "Lee Su", "20315", "010-1234-5678", "가" * 41]
    tails = ["", "아", "아침", "야", "야말로", "이가", "이한테", "에게", "네", " 학생", "어머니", " 보호자"]
    monkeypatch.setattr(privacy.ner.Names, "_read", lambda self, group: None)
    monkeypatch.setattr(roster, "load", lambda path: ([{"name": "김하늘"}], []))
    for _ in range(40):
        text = "AAA 학생 " + " ".join(rng.choice(["김", "1", ".", "\n", ""]) + rng.choice(words) + rng.choice(tails) for _ in range(30))
        names = privacy.ner.Names([text])
        names.chances[:] = rng.choices([0, 0.09, 0.1, 0.7], k=len(text))
        names.chances[:3] = [0, 0, 1]  # AA의 확률은 겹치지 않게, 부름은 둘째 A에서도 찾는다.
        for word in words:
            head = r"(?<![가-힣])" + re.escape(word)
            tail = (r"이(?:가|는|를|랑|도|와|한테|에게|의|네|만|야)|아(?![가-힣])" if (ord(word[-1]) - 0xAC00) % 28 else r"야(?![가-힣])|(?:한테|에게|네)(?![가-힣])") + r"| ?(?:학생|어머니|아버지)| (?:엄마|아빠|보호자|학부모)"
            called = bool(re.search(head + "(?:" + tail + ")", text))
            likely = max((float(names.chances[m.start():m.end()].max()) for m in re.finditer(head, text)), default=0.0)
            assert roster._called(word, text) == called
            assert roster._called(word, text, names.word_starts) == called
            assert roster._likely(names, word) == likely
            assert privacy._person_somewhere(names, word) == (called or likely >= roster.LIKELY)
            if word == "하늘":
                old = rng.choice(["", "하늘", "하늘아", "밤하늘 학생"])
                book = privacy.Book()
                roster.apply(book, names, "", "", old=old)
                assert bool(book.pairs) == (word in old and (bool(re.search(head + "(?:" + tail + ")", old)) or likely >= roster.LIKELY))


def test_출석부에서_이름_열만_읽고_출결_표시는_버린다(tmp_path):
    out = roster.read(_attendance(tmp_path / "출석부.xlsx", [(1, "김하늘", "/", None, None), (2, "이 한 결", None, "◎", None), (3, "남궁민수", None, None, None), (None, "계", 1, 1, 0)]))
    assert out["people"] == [{"name": "김하늘", "no": 1}, {"name": "이한결", "no": 2}, {"name": "남궁민수", "no": 3}]
    assert out["skipped"] == [] and out["group"] == "2학년 3반"


def test_학번_열이_있으면_이름과_묶고_읽지_못한_칸은_알려_준다(tmp_path):
    out = roster.read(_attendance(tmp_path / "명렬표.xlsx", [(20301, "김하늘", "여"), (20302, "미정(전입 예정)", "남"), (20303, "박지수", "여")], head=("학번", "성명", "성별"), title="명렬표"))
    assert out["people"] == [{"name": "김하늘", "number": "20301"}, {"name": "박지수", "number": "20303"}]
    assert out["skipped"] == ["미정(전입 예정)"]


def test_머리글이_없어도_이름이_많은_열을_읽고_이름이_없으면_넣지_않는다(tmp_path):
    (tmp_path / "명단.csv").write_text("1,김민준\n2,이서연\n3,박도윤\n", encoding="utf-8")
    assert [p["name"] for p in roster.read(str(tmp_path / "명단.csv"))["people"]] == ["김민준", "이서연", "박도윤"]
    (tmp_path / "예산.csv").write_text("항목,금액\n버스,300000\n", encoding="utf-8")
    with pytest.raises(EditError):
        roster.read(str(tmp_path / "예산.csv"))
    (tmp_path / "명단.pdf").write_bytes(b"%PDF")
    with pytest.raises(EditError):
        roster.read(str(tmp_path / "명단.pdf"))


def test_옆으로_나란히_적은_명단과_옛_엑셀도_읽고_번호가_다른_같은_이름은_따로_둔다(tmp_path):
    xlwt = pytest.importorskip("xlwt")
    book = xlwt.Workbook()
    sheet = book.add_sheet("1반")
    for r, row in enumerate([("1학년 1반 명렬표",), ("번호", "성명", "번호", "성명"), (1, "김하늘", 3, "김솔"), (2, "이한결", 4, "김하늘"), ("", "계", "", "인원")]):
        for c, value in enumerate(row):
            sheet.write(r, c, value)
    book.save(str(tmp_path / "명렬표.xls"))
    out = roster.read(str(tmp_path / "명렬표.xls"))
    assert sorted((p["no"], p["name"]) for p in out["people"]) == [(1, "김하늘"), (2, "이한결"), (3, "김솔"), (4, "김하늘")] and out["skipped"] == []


def test_두_글자_이름은_늘_가리고_등록한_이름을_지우지_않는다(tmp_path):
    listed = _listed(tmp_path, ["김솔", "이한결", "한결이"])
    out = _send(tmp_path, "김솔 건. 한결이 건 정리.", listed)
    assert "김솔" not in out["texts"]["text"] and "한결이" not in out["texts"]["text"]
    assert {"김솔", "한결이"} <= {p["real"] for p in out["pairs"]}


def test_같은_일에서_명단을_다시_살피면_이미_아는_이름도_먼저_놓은_자료에서_마저_가린다(tmp_path):
    listed, placed = _listed(tmp_path, ["편소이"]), tmp_path / "자료" / "기록.txt"
    _send(tmp_path, "편소이 건", listed)
    placed.parent.mkdir()
    placed.write_text("편소이 건 정리", encoding="utf-8")
    _send(tmp_path, "이어서", listed, placed=[str(placed)], rescan=True)
    assert "편소이" not in placed.read_text(encoding="utf-8")


def test_이름만_xls인_xlsx도_읽는다(tmp_path):
    made = _attendance(tmp_path / "출석부.xlsx", [(1, "김하늘")], head=("번호", "성명"))
    (tmp_path / "출석부.xls").write_bytes(open(made, "rb").read())
    assert roster.read(str(tmp_path / "출석부.xls"))["people"] == [{"name": "김하늘", "no": 1}]


def test_등록한_이름과_학번은_자동으로_못_찾아도_가린다(tmp_path):
    listed = _listed(tmp_path, [{"name": "편소이", "number": "20317"}, "김민준"], words=["쭈니"])
    text = "편소이 20317 건은 쭈니와 다시 이야기하기로 함. 버스 20317원 아님."
    out = _send(tmp_path, text, listed)
    assert not any(word in out["texts"]["text"] for word in ("편소이", "쭈니")) and "20317 건" not in out["texts"]["text"]
    assert {p["real"] for p in out["pairs"]} >= {"편소이", "20317", "쭈니"} and "김민준" not in out["added"]  # 글에 나온 것만 이름표에 든다
    assert privacy.receive(str(tmp_path / "이름표.json"), {"a": out["texts"]["text"]}, [])["texts"]["a"] == text


@pytest.mark.parametrize("text, hidden", [
    ("하늘이 맑아서 체험학습 가기 좋겠다.", False), ("하늘이가 어제 결석했어요.", True), ("오늘 하늘이 흐려서 운동장 수업을 못 했다.", False),
    ("한결같이 성실한 태도를 보임.", False), ("한결이는 발표를 잘함.", True), ("지수 함수 단원 평가 결과", False), ("지수는 수학을 좋아한다.", True),
    ("가을 운동회 계획", False), ("가을이가 전학 왔다.", True), ("정원 초과로 추첨함", False), ("정원이는 반장이다.", True), ("보람 학생 상담", True), ("하늘 엄마와 통화", True), ("하늘아 이리 와", True)])
def test_보통_낱말과_같은_이름은_사람을_가리킬_때만_가린다(tmp_path, text, hidden):
    listed = _listed(tmp_path, ["김하늘", "이한결", "박지수", "최가을", "한정원", "윤보람"])
    out = _send(tmp_path, text, listed)
    assert (out["texts"]["text"] != text) == hidden, out["texts"]["text"]
    if hidden:
        assert len(out["pairs"]) == 1 and not any(name in out["texts"]["text"] for name in ("하늘", "한결", "지수", "가을", "정원", "보람"))


def test_이름이_겹치면_잇지_않고_따로_가리고_온전한_이름과_함께_나오면_같은_사람이다(tmp_path):
    listed = _listed(tmp_path, ["김민준", "이민준", "박서연"])
    out = _send(tmp_path, "민준이가 숙제를 안 냈다.", listed)
    assert "민준" not in out["texts"]["text"] and [p["real"] for p in out["pairs"]] == ["민준"]
    out = privacy.send(str(tmp_path / "둘.json"), True, {"text": "박서연 상담. 서연이는 요즘 밝다."}, [], roster=listed)
    assert "서연" not in out["texts"]["text"]
    assert [p["real"] for p in out["pairs"]] == ["박서연"]


def test_풀어_둔_이름은_그_일에서_가리지_않고_새로_등록하면_다시_가린다(tmp_path):
    listed, book = _listed(tmp_path, ["김하늘"]), str(tmp_path / "이름표.json")
    assert [p["real"] for p in privacy.preview(book, True, {"text": "김하늘 건 정리"}, [], roster=listed)["pairs"]] == ["김하늘"]
    assert privacy.preview(book, True, {"text": "김하늘 건 정리"}, [], free=["김하늘"], roster=listed)["pairs"] == []
    assert _send(tmp_path, "김하늘 건 정리", listed, free=["김하늘"])["texts"]["text"] == "김하늘 건 정리"
    assert "김하늘" in roster.sweep([book], listed)
    assert "김하늘" not in _send(tmp_path, "김하늘 건", listed)["texts"]["text"]


def test_보호를_끈_일은_등록한_이름이_보여도_그대로_보내고_켠_일은_먼저_놓은_자료도_다시_살핀다(tmp_path):
    listed = _listed(tmp_path, ["편소이"])
    assert privacy.send(str(tmp_path / "끈.json"), False, {"text": "편소이 건"}, [], roster=listed)["texts"]["text"] == "편소이 건"
    placed = tmp_path / "자료" / "기록.txt"
    placed.parent.mkdir()
    placed.write_text("편소이 면담 기록", encoding="utf-8")
    assert privacy.send(str(tmp_path / "끈.json"), False, {"text": "이어서 정리"}, [], placed=[str(placed)], roster=listed, rescan=True)["texts"]["text"] == "이어서 정리"
    assert placed.read_text(encoding="utf-8") == "편소이 면담 기록"  # 보호를 끈 일은 먼저 놓은 자료도 바꾸지 않는다
    out = privacy.send(str(tmp_path / "켠.json"), True, {"text": "이어서 정리"}, [], placed=[str(placed)], roster=listed, rescan=True)
    assert "편소이" not in placed.read_text(encoding="utf-8") and out["added"][0] == "편소이"


def test_기억과_스킬_검사도_등록한_이름을_본다(tmp_path):
    listed = _listed(tmp_path, ["편소이"])
    assert privacy.check(["편소이 건은 짧게 쓴다"], roster=listed)["found"] == ["편소이"]
    assert privacy.check(["가정통신문은 두 쪽으로"], roster=listed)["bad"] == []
    # 이미 확인한 글에 있던 말이어도 등록한 학생 이름이면 건다. 명단을 넣기 전에 확인한 스킬을 다시 볼 때 쓴다.
    old = "편소이 건은 짧게 쓴다\n안전 업무"
    assert privacy.check([old], [old], roster=listed)["bad"] == [0] and privacy.check([old], [old])["bad"] == []
    # json에 \\u로 적은 이름도 AI가 읽는 대로 풀어서 본다
    assert privacy.check(['{"who": "\\ud3b8\\uc18c\\uc774"}'], roster=listed)["bad"] == [0]


def test_이름을_푼_뒤_명단에_넣으면_지난_대화에서_이름만_부른_말도_가린다(tmp_path):
    book, listed = str(tmp_path / "이름표.json"), tmp_path / "명단.json"
    said = "교사: 김민준 학생 상담 정리해 줘. 민준 학생은 요즘 밝아."
    privacy.send(book, True, {"text": said}, [], free=["김민준", "민준"])
    listed.write_text(json.dumps({"lists": [{"people": [{"name": "김민준"}]}]}, ensure_ascii=False), encoding="utf-8")
    roster.sweep([book], str(listed))
    assert "민준" not in privacy.send(book, True, {"text": "이어서 해 줘", "said": said}, [], roster=str(listed))["texts"]["said"]


def test_charges(tmp_path):
    """업무분장표: 합쳐진 부서 칸을 잇고, 머리글이 두 칸에 걸친 업무를 모두 읽는다."""
    from openpyxl import Workbook
    book = Workbook()
    sheet = book.active
    for row in (["2027학년도 업무 분장"], ["부서", "업무", "성명", "교과", "업무 분장", None, "대체자"],
                ["교육\n정보부", "부장", "김가온", "정보", "NEIS 권한, 홈페이지", "컴퓨터실 관리", "이나래"],
                [None, "정보방송계", None, None, "수능방송, 정보공시", None, None], ["1학년부", "부장", "박다온", "수학", "학년 업무 총괄", None, None]):
        sheet.append(row)
    sheet.merge_cells("E2:F2")
    sheet.merge_cells("A3:A4")
    book.save(tmp_path / "업무분장.xlsx")
    assert roster.charges(str(tmp_path / "업무분장.xlsx"))["rows"] == [
        {"place": "교육정보부 부장", "name": "김가온", "text": "NEIS 권한, 홈페이지, 컴퓨터실 관리"},
        {"place": "교육정보부 정보방송계", "name": "", "text": "수능방송, 정보공시"},
        {"place": "1학년부 부장", "name": "박다온", "text": "학년 업무 총괄"}]
    # 순번이 있고, 한 사람의 업무가 여러 줄이며, 업무 값이 머리글과 같은 표
    listed = tmp_path / "목록.csv"
    listed.write_text("업무분장,,,\n순번,부서,성명,담당업무\n\n1,교무부,김가온,시간표 작성\n2,,,업무분장\n3,,이나래,\"성적 처리\n고사 운영\"\n", encoding="utf-8", newline="\r\n")
    assert roster.charges(str(listed))["rows"] == [
        {"place": "교무부", "name": "김가온", "text": "시간표 작성"}, {"place": "교무부", "name": "김가온", "text": "업무분장"},
        {"place": "교무부", "name": "이나래", "text": "성적 처리\n고사 운영"}]
    empty = tmp_path / "빈.csv"
    empty.write_text("가,나\n1,2\n", encoding="utf-8")
    with pytest.raises(roster.EditError, match="업무분장 표"):
        roster.charges(str(empty))
