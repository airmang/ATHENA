import io
import zipfile
from pathlib import Path

import pytest
from openpyxl import Workbook, load_workbook

import setuk


def _made(*rows, title="정보 세특 초안 · 2026학년도 기재요령 · 750바이트까지"):
    book, out = Workbook(), io.BytesIO()
    for row in ([title], [], setuk.HEAD, *rows):
        book.active.append(row)
    book.save(out)
    return out.getvalue()


def test_세특을_점검하고_확인한_학생만_내보낸다(tmp_path):
    data = _made(["20401", "이서연", "자료를 견주어 까닭을 설명함.", "강", "활동지", ""], ["20402", "김도윤", "탁월한 태도로 대회에 참여함." + "가" * 250, "중", "메모", ""], ["20403", "박하준", None, "성장형", "", "근거 없음"])
    found = setuk.check(data)
    assert found["limit"] == 750 and [r["spot"] for r in found["rows"]] == ["0!C4", "0!C5", "0!C6"]
    assert found["rows"][0]["issues"] == [] and found["rows"][0]["bytes"] == len("자료를 견주어 까닭을 설명함.".encode())
    assert [i.split(":")[0] for i in found["rows"][1]["issues"]] == ["750바이트를 넘었습니다.", "쓰면 안 되는 말일 수 있습니다"]
    assert found["rows"][2]["issues"] == ["초안이 없거나 수식입니다."]
    setuk.save(data, ["0!C4"], str(tmp_path / "확인.xlsx"))
    assert [row[1].value for row in load_workbook(tmp_path / "확인.xlsx").active] == ["이름", "이서연"]


def test_내보낼_파일이_엑셀에서_열려_있으면_닫으라고_알린다(tmp_path, monkeypatch):
    def locked(*_):
        raise PermissionError(13, "Access is denied")
    monkeypatch.setattr(setuk.os, "replace", locked)
    with pytest.raises(setuk.EditError, match="열려 있으면 닫고"):
        setuk.save(_made(["20401", "이서연", "견줌.", "강", "활동지", ""]), ["0!C4"], str(tmp_path / "확인.xlsx"))
    assert not list(tmp_path.iterdir())


def test_세특이_아닌_엑셀은_점검하지_않는다():
    book, out = Workbook(), io.BytesIO()
    book.active.append(["이름", "금액"])
    book.save(out)
    assert setuk.check(out.getvalue()) is None


def test_근거가_빈_초안은_표시하고_확인_목록에_있어도_내보내지_않는다(tmp_path):
    data = _made(["10101", "학생가", "관찰함.", "강", "  ", ""],
                 ["10102", "학생나", "발표함.", "중", None, ""],
                 ["10103", "학생다", "토론함.", "중", "토론 메모", ""],
                 ["10104", "학생라", "=C4", "중", "메모", ""])
    rows = setuk.check(data)["rows"]
    assert [row["noEvidence"] for row in rows] == [True, True, False, False]
    assert any("근거" in issue for issue in rows[0]["issues"])
    target = tmp_path / "확인.xlsx"
    setuk.save(data, [row["spot"] for row in rows], str(target))
    assert [row[1].value for row in load_workbook(target).active] == ["이름", "학생다"]


def test_근거가_수식이면_확인과_내보내기에서_제외한다(tmp_path):
    data = _made(["10101", "학생가", "관찰함.", "강", '=""', ""],
                 ["10102", "학생나", "발표함.", "중", "=E6", ""],
                 ["10103", "학생다", "토론함.", "중", "토론 메모", ""])
    rows = setuk.check(data)["rows"]
    assert [row["noEvidence"] for row in rows] == [True, True, False]
    assert all("수식" in row["issues"][0] for row in rows[:2])
    target = tmp_path / "확인.xlsx"
    setuk.save(data, [row["spot"] for row in rows], str(target))
    assert [row[1].value for row in load_workbook(target).active] == ["이름", "학생다"]


def test_배열_수식의_두번째_근거도_비우고_내보내지_않는다(tmp_path):
    from openpyxl.worksheet.formula import ArrayFormula
    data = _made(["10101", "학생가", "관찰함.", "강", ArrayFormula("E4:E5", "=F4:F5"), "관찰 메모"],
                 ["10102", "학생나", "발표함.", "중", "저장된 옛 근거", "발표 메모"],
                 ["10103", "학생다", "토론함.", "중", "토론 메모", ""])
    rows = setuk.check(data)["rows"]
    assert [(row["근거"], row["noEvidence"]) for row in rows] == [("", True), ("", True), ("토론 메모", False)]
    target = tmp_path / "확인.xlsx"
    setuk.save(data, [row["spot"] for row in rows], str(target))
    assert [row[1].value for row in load_workbook(target).active] == ["이름", "학생다"]


def test_학급별_세특_시트를_모두_점검하고_적용한_기재요령을_내보낸다(tmp_path):
    book = load_workbook(io.BytesIO(_made(["10101", "학생가", "분석함.", "강", "발표 자료", ""])))
    book.create_sheet("기타").append(["이름", "금액"])
    sheet = book.create_sheet("2반")
    sheet.append(["정보 세특 초안 · 2027학년도 기재요령 · 10바이트까지"])
    sheet.append(setuk.HEAD)
    sheet.append(["10201", "학생나", "토론에 참여함.", "중", "토론 메모", ""])
    out = io.BytesIO()
    book.save(out)
    data = out.getvalue()
    rows = setuk.check(data)["rows"]
    assert [row["spot"] for row in rows] == ["0!C4", "2!C3"]
    assert rows[0]["issues"] == [] and rows[1]["issues"] == ["10바이트를 넘었습니다."]
    target = tmp_path / "확인.xlsx"
    setuk.save(data, ["0!C4", "2!C3"], str(target))
    saved = list(load_workbook(target).active.values)
    assert [row[1] for row in saved[1:]] == ["학생가", "학생나"]
    assert "2026학년도 기재요령 적용" in saved[1]
    assert "2027학년도 기재요령 적용" in saved[2]


def test_제목에_기재요령이_없으면_앱에_담긴_학년도를_적는다(tmp_path):
    data = _made(["10101", "학생가", "분석함.", "강", "발표 자료", ""], title="정보 세특")
    target = tmp_path / "확인.xlsx"
    setuk.save(data, ["0!C4"], str(target))
    assert load_workbook(target).active["E2"].value == "2026학년도 기재요령 적용"


def test_엑셀_저장_도중_실패해도_기존_파일만_남는다(tmp_path, monkeypatch):
    data = _made(["10101", "학생가", "분석함.", "강", "발표 자료", ""])
    target = tmp_path / "확인.xlsx"
    target.write_bytes(b"previous")

    def fail(book, file):
        if hasattr(file, "write"):
            file.write(b"incomplete")
        else:
            Path(file).write_bytes(b"incomplete")
        raise OSError("저장 실패")

    monkeypatch.setattr(Workbook, "save", fail)
    with pytest.raises(OSError, match="저장 실패"):
        setuk.save(data, ["0!C4"], str(target))
    assert target.read_bytes() == b"previous"
    assert list(tmp_path.iterdir()) == [target]


def test_써_둔_세특은_근거_칸이_없어도_점검한다(tmp_path):
    head, file = ["반", "번호", "성 명", "과목", "세부능력 및 특기사항"], tmp_path / "나이스.xlsx"
    book = Workbook()
    for row in (["2학년 1학기"], [], head, ["1", 3, "강하늘", "정보", "정렬 방법을 견주어 발표함."], [None, None, None, None, "표로 정리함."], head, ["1", 4, "박서연", "정보", "대회에 나가 상을 받음."], ["1", 5, "이도윤", "정보", None]):
        book.active.append(row)
    book.save(file)
    rows = setuk.written(str(file))["rows"]
    assert [(r["번호"], r["이름"], r["세특"]) for r in rows] == [("3", "강하늘", "정렬 방법을 견주어 발표함. 표로 정리함."), ("4", "박서연", "대회에 나가 상을 받음."), ("5", "이도윤", "")]
    assert [r["issues"] for r in rows] == [[], ["쓰면 안 되는 말일 수 있습니다: 대회"], []] and rows[0]["bytes"] == len(rows[0]["세특"].encode())


def test_이름_칸이_빈_줄도_버리거나_남에게_붙이지_않는다(tmp_path):
    head, file = ["번호", "성명", "과목", "세특"], tmp_path / "합친 칸.xlsx"
    book = Workbook()
    for row in (head, [1, "강하늘", "국어", "시를 읽고 씀."], [None, None, "수학", "그래프로 풀이함."], [None, None, None, "보기를 듦."], [2, None, "국어", "이름이 빠진 줄."]):
        book.active.append(row)
    second = book.create_sheet()
    for row in (head, [None, None, None, "둘째 시트의 글."], [1, "박서연", "국어", "토론함."]):
        second.append(row)
    book.save(file)
    assert [(r["번호"], r["이름"], r["과목"], r["세특"]) for r in setuk.written(str(file))["rows"]] == [
        ("1", "강하늘", "국어", "시를 읽고 씀."), ("1", "강하늘", "수학", "그래프로 풀이함. 보기를 듦."), ("2", "", "국어", "이름이 빠진 줄."), ("", "", "", "둘째 시트의 글."), ("1", "박서연", "국어", "토론함.")]
    book = Workbook()
    for row in (["줄", "이름", "검토할 점"], [1, "강하늘", "첫 의견"], [2, None, "이름이 빠진 의견"]):
        book.active.append(row)
    book.save(file)
    assert [(r["줄"], r["이름"], r["검토할 점"]) for r in setuk.written(str(file))["rows"]] == [("1", "강하늘", "첫 의견"), ("2", "", "이름이 빠진 의견")]


def test_아테나의_점검_결과도_읽고_표가_없으면_알린다(tmp_path):
    book, file = Workbook(), tmp_path / "세특 점검 결과.xlsx"
    book.active.append(["줄", "이름", "검토할 점"])
    book.active.append([2, "박서연", "근거보다 센 말"])
    book.save(file)
    assert [(r["줄"], r["검토할 점"]) for r in setuk.written(str(file))["rows"]] == [("2", "근거보다 센 말")]
    book = Workbook()
    book.active.append(["품목", "금액"])
    book.save(file)
    with pytest.raises(setuk.EditError):
        setuk.written(str(file))


NEIS = ["학년도", "학기", "학년", "학생개인번호", "과목", "과목코드", "반/번호", "성명", "학적변동\r\n구분", "세부능력 및 특기사항", "영재·발명교육 기록사항"]


def _neis(*rows) -> bytes:
    """나이스에서 받은 양식과 같은 짜임. 모든 칸이 inlineStr 글이고 sharedStrings는 비어 있다. 사람과 글은 지어낸 것이다."""
    from xml.sax.saxutils import escape
    lines = [NEIS] + [["2026", "2", "2", f"100000{n:04}", "가상 과목", "9000000001", seat, name, "재학", text, None] for n, (seat, name, text) in enumerate(rows, 1)]
    cell = lambda at, r, v, s: f'<c r="{at}{r}" s="{s}"' + (f' t="inlineStr"><is><t>{escape(v, {chr(13): "&#xd;", chr(10): "&#xa;"})}</t></is></c>' if v else "></c>")
    body = "".join(f'<row r="{r}">' + "".join(cell(at, r, v, 1 if r == 1 else 2) for at, v in zip("ABCDEFGHIJK", line)) + "</row>\n" for r, line in enumerate(lines, 1))
    main, office, package = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", "http://schemas.openxmlformats.org/officeDocument/2006/relationships", "http://schemas.openxmlformats.org/package/2006"
    kind = "application/vnd.openxmlformats-officedocument.spreadsheetml."
    xf = lambda more: f'<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="true"><alignment wrapText="true" {more} vertical="center"/></xf>'
    parts = {
        "[Content_Types].xml": f'<Types xmlns="{package}/content-types"><Default ContentType="application/vnd.openxmlformats-package.relationships+xml" Extension="rels"/><Default ContentType="application/xml" Extension="xml"/>'
                               + "".join(f'<Override ContentType="{kind}{k}+xml" PartName="/xl/{p}.xml"/>' for k, p in (("sharedStrings", "sharedStrings"), ("styles", "styles"), ("sheet.main", "workbook"), ("worksheet", "worksheets/sheet1"))) + "</Types>",
        "_rels/.rels": f'<Relationships xmlns="{package}/relationships"><Relationship Id="rId1" Target="xl/workbook.xml" Type="{office}/officeDocument"/></Relationships>',
        "xl/sharedStrings.xml": f'<sst count="0" uniqueCount="0" xmlns="{main}"/>',
        "xl/styles.xml": f'<styleSheet xmlns="{main}"><numFmts count="0"/><fonts count="1"><font><sz val="11.0"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
                         f'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>{xf("horizontal=" + chr(34) + "center" + chr(34))}{xf("")}</cellXfs></styleSheet>',
        "xl/workbook.xml": f'<workbook xmlns="{main}" xmlns:r="{office}"><sheets><sheet name="과목별세부능력및특기사항" r:id="rId3" sheetId="1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{package}/relationships">' + "".join(f'<Relationship Id="rId{n}" Target="{t}.xml" Type="{office}/{k}"/>' for n, t, k in ((1, "sharedStrings", "sharedStrings"), (2, "styles", "styles"), (3, "worksheets/sheet1", "worksheet"))) + "</Relationships>",
        "xl/worksheets/sheet1.xml": f'<worksheet xmlns="{main}"><dimension ref="A1"/><sheetData>\n{body}</sheetData></worksheet>',
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as file:
        for name, part in parts.items():
            file.writestr(name, '<?xml version="1.0" encoding="UTF-8"?>\n' + part)
    return out.getvalue()


def _filled(tmp_path, draft, form):
    spots, target = [row["spot"] for row in setuk.check(draft)["rows"]], tmp_path / "채움.xlsx"
    plan = setuk.fill(draft, spots, form)
    assert not target.exists()
    assert setuk.fill(draft, spots, form, str(target), plan["mark"]) == plan
    plan.pop("mark")
    return plan, target


def test_나이스_양식의_세특_칸만_채우고_나머지는_그대로_둔다(tmp_path):
    draft = _made(["20103", "강하늘", "정렬을 <견줌> & 정리함.", "강", "활동지", ""], ["1/12", "박서연", "새로 씀.", "중", "메모", ""],
                  ["20205", "윤도현", "같은 글.", "중", "메모", ""], ["20206", "근거없음", "쓰지 않음.", "중", "", ""])
    form = _neis(("1/3", "강하늘", None), ("1/12", "박서연", "전에 쓴 글."), ("2/5", "윤도현", "같은 글."), ("2/6", "근거없음", "그대로."), ("2/7", "남은학생", "남긴 글."))
    plan, target = _filled(tmp_path, draft, form)
    assert plan == {"filled": 3, "subject": "가상 과목", "replaced": ["박서연"], "missing": []}
    before, after = load_workbook(io.BytesIO(form)).active, load_workbook(target).active
    assert [after.cell(r, 10).value for r in range(2, 7)] == ["정렬을 <견줌> & 정리함.", "새로 씀.", "같은 글.", "그대로.", "남긴 글."]
    for old, new in zip(before.iter_rows(), after.iter_rows()):
        for a, b in zip(old, new):
            assert (a.value == b.value or a.column == 10) and a.style_id == b.style_id and b.data_type != "f"
    with zipfile.ZipFile(io.BytesIO(form)) as a, zipfile.ZipFile(target) as b:  # 나이스가 만든 다른 부분은 바이트까지 그대로다
        assert a.namelist() == b.namelist() and [n for n in a.namelist() if a.read(n) != b.read(n)] == ["xl/worksheets/sheet1.xml"]
        assert b"<v>" not in b.read("xl/worksheets/sheet1.xml")  # 나이스처럼 글을 칸 안에 적는다


def test_나이스_양식에서_누구인지_분명하지_않으면_채우지_않는다(tmp_path):
    draft = _made(["20101", "김하나", "가.", "강", "메모", ""], ["20209", "이두리", "나.", "강", "메모", ""], ["", "박세나", "다.", "강", "메모", ""],
                  ["", "최네모", "라.", "강", "메모", ""], ["", "정다섯", "마.", "강", "메모", ""], ["20105", "정다섯", "바.", "강", "메모", ""], ["1000000007", "한일곱", "사.", "강", "메모", ""])
    form = _neis(("1/1", "김하나", None), ("2/8", "이두리", None), ("1/3", "박세나", None), ("2/3", "박세나", None), ("1/4", "최네모", None), ("1/5", "정다섯", None), ("1/7", "한일곱", None), ("2/7", "한일곱", None), ("2/1", "김하나", None))
    plan, target = _filled(tmp_path, draft, form)
    # 번호가 다른 이두리, 번호 없이 이름이 같은 박세나, 초안에 같은 이름이 또 있는데 번호가 없는 정다섯은 뺀다. 이름만 있어도 하나뿐이면 채운다
    assert plan["filled"] == 4 and plan["missing"] == ["20209 이두리", "박세나", "정다섯"]
    assert [load_workbook(target).active.cell(r, 10).value for r in range(2, 11)] == ["가.", None, None, None, "라.", "바.", "사.", None, None]


def test_나이스_양식에_번호가_다르거나_초안에_같은_이름이_있으면_이름만으로_채우지_않는다():
    form = _neis(("1/3", "강하늘", None))  # 개인번호 1000000001
    other = _made(["1000000002", "강하늘", "가.", "강", "메모", ""])
    twins = _made(["", "강하늘", "가.", "강", "메모", ""], ["20103", "강하늘", "나.", "강", "메모", ""])  # 둘째는 확인하지 않았다
    seats = _made(["3", "강하늘", "가.", "강", "메모", ""], ["3", "강하늘", "나.", "강", "메모", ""])  # 반 없이 번호만 적어 누구인지 모른다
    for draft in (other, twins, seats):
        assert setuk.fill(draft, ["0!C4"], form)["filled"] == 0


def test_시트가_더_있거나_확인한_뒤_바뀐_양식에는_채우지_않는다(tmp_path):
    draft, form, target = _made(["20103", "강하늘", "가.", "강", "메모", ""]), _neis(("1/3", "강하늘", None)), tmp_path / "채움.xlsx"
    book, out = load_workbook(io.BytesIO(form)), io.BytesIO()
    book.create_sheet("세특")
    book.save(out)
    with pytest.raises(setuk.EditError, match="양식이 아닙니다"):
        setuk.fill(draft, ["0!C4"], out.getvalue(), str(target))
    seen = setuk.fill(draft, ["0!C4"], form)["mark"]
    with pytest.raises(setuk.EditError, match="바뀌어"):
        setuk.fill(draft, ["0!C4"], _neis(("1/3", "강하늘", "그새 쓴 글.")), str(target), seen)
    assert not target.exists()


def test_나이스_양식이_아니면_알려_준다():
    draft = _made(["20101", "김하나", "가.", "강", "메모", ""])
    for form in (draft, b"not excel"):
        with pytest.raises(setuk.EditError, match="나이스"):
            setuk.fill(draft, ["0!C4"], form)


def test_나이스_양식을_자료로_넣으면_학생개인번호도_가린다(tmp_path):
    import privacy
    source, desk = tmp_path / "양식.xlsx", tmp_path / "desk"
    desk.mkdir()
    source.write_bytes(_neis(("1/3", "강하늘", "토론에서 근거를 들어 말함."), ("1/12", "박서연", None)))
    privacy.send(str(tmp_path / "b.json"), True, {}, [{"path": str(source), "name": source.name, "folder": str(desk)}])
    sent = " ".join(str(v) for row in load_workbook(desk / source.name).active.iter_rows(values_only=True) for v in row)
    assert not [v for v in ("1000000001", "1000000002", "강하늘", "박서연") if v in sent] and "9000000001" in sent


def _records(*sheets):
    """행발이나 창체 초안. (시트 이름, 초안 칸의 머리, 제목, 줄들)"""
    book, out = Workbook(), io.BytesIO()
    book.remove(book.active)
    for name, head, title, *rows in sheets:
        sheet = book.create_sheet(name)
        for row in ([title], [], ["학번", "이름", head, *setuk.HEAD[3:]], *rows):
            sheet.append(row)
    book.save(out)
    return out.getvalue()


def _plain(head, *rows):
    book, out = Workbook(), io.BytesIO()
    for row in (head, *rows):
        book.active.append(row)
    book.save(out)
    return out.getvalue()


def test_행발_초안도_분량을_재고_확인한_학생만_나이스_양식에_채운다(tmp_path):
    draft = _records(("행발", "행동특성 및 종합의견", "행동특성 및 종합의견 초안 · 2026학년도 기재요령", ["20103", "강하늘", "친구의 말을 끝까지 듣고 정리함.", "강", "3월 관찰", ""], ["20104", "박서연", "가" * 301, "중", "메모", ""]))
    rows = setuk.check(draft)["rows"]
    assert [r["limit"] for r in rows] == [900, 900] and rows[0]["issues"] == [] and rows[1]["issues"][0] == "900바이트를 넘었습니다."
    form = _plain(["영역 구분", "학년도", "학년", "반", "번호", "학생개인번호", "성명", "행동특성 및 종합의견"], ["행동특성 및 종합의견", "2026", "2", "1", "3", "1000000001", "강하늘", None], ["행동특성 및 종합의견", "2026", "2", "1", "4", "1000000002", "박서연", "전에 쓴 글."])
    target = tmp_path / "채움.xlsx"
    plan = setuk.fill(draft, ["0!C4"], form, str(target))
    assert plan["filled"] == 1 and plan["subject"] == "행동특성 및 종합의견" and plan["missing"] == []
    assert [load_workbook(target).active.cell(r, 8).value for r in (2, 3)] == ["친구의 말을 끝까지 듣고 정리함.", "전에 쓴 글."]
    setuk.save(draft, ["0!C4"], str(tmp_path / "확인.xlsx"))
    assert [c.value for c in load_workbook(tmp_path / "확인.xlsx")["행동특성 및 종합의견"][1]][2] == "행동특성 및 종합의견"


def test_창체_세_영역은_시트마다_나누고_영역이_맞는_양식에만_채운다(tmp_path):
    row = lambda text: ["20103", "강하늘", text, "강", "활동지", ""]
    draft = _records(*((name, "특기사항", f"{name} 특기사항 초안 · 2026학년도 기재요령 · 1500바이트까지", row(text)) for name, text in (("자율·자치", "자율 글."), ("동아리", "동아리 글."), ("진로", "진로 글."))))
    assert [r["area"] for r in setuk.check(draft)["rows"]] == ["자율·자치", "동아리", "진로"]
    spots, base = ["0!C4", "1!C4", "2!C4"], ["영역 구분", "학년도", "학년", "반", "번호", "학생개인번호", "성명"]
    who = ["2026", "2", "1", "3", "1000000001", "강하늘"]
    for form, text in ((_plain([*base, "특기사항"], ["자율ㆍ자치활동", *who, None]), "자율 글."), (_plain([*base, "동아리활동 부서명", "특기사항"], ["동아리활동", *who, "가상반", None]), "동아리 글."), (_plain([*base, "희망분야", "특기사항"], ["진로활동", *who, None, None]), "진로 글.")):
        target = tmp_path / "채움.xlsx"
        assert setuk.fill(draft, spots, form, str(target))["filled"] == 1
        assert [c.value for c in load_workbook(target).active[2]][-1] == text
    setuk.save(draft, spots, str(tmp_path / "확인.xlsx"))
    assert load_workbook(tmp_path / "확인.xlsx").sheetnames == ["자율·자치", "동아리", "진로"]
    with pytest.raises(setuk.EditError, match="영역이 맞는"):
        setuk.fill(draft, spots, _plain([*base, "행동특성 및 종합의견"], ["행발", *who, None]))
    for kinds in (["봉사활동"], ["진로활동", "동아리활동"]):  # 모르는 영역이거나 섞였으면 짐작하지 않는다
        with pytest.raises(setuk.EditError, match="학생부 양식이 아닙니다"):
            setuk.fill(draft, spots, _plain([*base, "특기사항"], *([kind, *who, None] for kind in kinds)))
    lost = _records(("특기사항", "특기사항", "진로탐색 동아리 특기사항 초안", row("글.")))
    assert setuk.check(lost)["rows"][0]["area"] == "영역 모름"
    with pytest.raises(setuk.EditError, match="영역 모름"):
        setuk.fill(lost, ["0!C4"], _plain([*base, "특기사항"], ["진로활동", *who, None]))
    with pytest.raises(setuk.EditError, match="학생부 양식이 아닙니다"):  # 출결 특기사항처럼 창체가 아닌 표
        setuk.fill(draft, spots, _plain([*base[1:], "특기사항"], [*who, None]))


def test_번호가_빈_줄이_있어도_나머지_학생은_채운다():
    draft = _made(["20103", "강하늘", "가.", "강", "메모", ""])
    assert setuk.fill(draft, ["0!C4"], _neis(("1/3", "강하늘", None), ("", "박서연", None)))["filled"] == 1


def test_다른_낱말_속의_나의와_성적은_걸지_않는다():
    row = lambda text: {"세특": text, "noEvidence": False, "limit": 1500}
    rows = [row("하나의 주제를 감성적으로 표현하고 이성적 판단을 내림."), row("나의 꿈을 발표하고 성적이 오름. 교내대회에 나감.")]
    setuk._judge(rows)
    assert rows[0]["issues"] == [] and rows[1]["issues"] == ["쓰면 안 되는 말일 수 있습니다: 대회, 성적, 나의"]


def test_다른_낱말_속의_장학과_수상과_1등은_걸지_않는다():
    found = lambda text: (row := {"세특": text, "noEvidence": False, "limit": 1500}, setuk._judge([row])) and row["issues"]
    for text in ("현장학습에서 관찰한 것을 정리함.", "특수상대성이론을 설명함.", "지수상승의 까닭을 밝힘.", "1등성과 6등성의 밝기를 견줌."):
        assert found(text) == [], text
    for text, word in (("교내수상을 함.", "수상"), ("수상작을 읽음.", "수상"), ("지역장학 대상이 됨.", "장학"), ("장학생으로 뽑힘.", "장학"), ("1등을 함.", "1등")):
        assert found(text) == [f"쓰면 안 되는 말일 수 있습니다: {word}"], text
