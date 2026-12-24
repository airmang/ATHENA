"""제출 전 검산 시험. 자료는 모두 가상이다."""
from hwpx import HwpxDocument

import facts
import office
import verify


def _paper(path, lines, rows):
    document = HwpxDocument.new()
    for line in lines:
        document.add_paragraph(line)
    table = document.add_table(len(rows), len(rows[0]))
    for r, row in enumerate(rows):
        for c, text in enumerate(row):
            table.set_cell_text(r, c, str(text))
    document.save(str(path))
    return str(path)


def _book(tmp_path, monkeypatch, name, snack):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir(exist_ok=True)
    rows = [["입장료", 7000, 58, "=B2*C2"], ["간식", 3000, 58, snack], ["합계", "", "", "=SUM(D2:D3)"]]
    office.sheet_build(name, [office.Sheet(name="예산", header=["항목", "단가", "인원", "금액"], rows=rows, money=["단가", "금액"])])
    return str(tmp_path / "결과" / name)


BUDGET = [["항목", "단가", "인원", "금액"], ["입장료", "7,000원", "58명", "406,000원"], ["간식", "3,000원", "58명", "174,000원"], ["합계", "", "", "580,000원"]]


def _found(out):
    return sorted((d["kind"], d["name"], d["shown"]) for d in out["list"])


def test_clean_documents_say_what_was_looked_at(tmp_path, monkeypatch):
    plan = _paper(tmp_path / "계획서.hwpx", ["일시: 2027년 5월 14일(금) 09:00", "참가 인원: 2학년 학생 58명"], BUDGET)
    out = verify.verify({"계획서.hwpx": plan, "예산표.xlsx": _book(tmp_path, monkeypatch, "예산표.xlsx", 174000)}, {}, {}, {}, 2026)
    assert out["list"] == [] and out["looked"] == {"요일": 1, "합계": 2, "같은 줄": 7, "산출식": 4}


def test_weekday_sum_and_same_line(tmp_path, monkeypatch):
    wrong = [*BUDGET[:2], ["간식", "3,000원", "58명", "184,000원"], ["합계", "", "", "580,000원"]]
    plan = _paper(tmp_path / "계획서.hwpx", ["일시: 2027년 5월 14일(목) 09:00", "참가 인원: 2학년 학생 58명", "사전 답사 2월 30일(월), 모임 5월 13일(목)"], wrong)
    letter = _paper(tmp_path / "통신문.hwpx", ["참가 인원: 2학년 학생 62명", "학생 58명, 인솔 5명"], [["구분", "남", "여", "계"], ["1반", "15", "14", "29"], ["2반", "16", "13", "30"]])
    source = _paper(tmp_path / "작년.hwpx", ["참가 인원: 2학년 학생 60명"], [["구분", "남", "여"], ["1반", "15", "14"], ["2반", "16", "14"]])
    out = verify.verify({"계획서.hwpx": plan, "통신문.hwpx": letter, "예산표.xlsx": _book(tmp_path, monkeypatch, "예산표.xlsx", 174000)}, {"작년.hwpx": source}, {}, {}, 2026)
    assert _found(out) == [
        ("같은 줄", "계획서.hwpx", "184,000원"),  # 예산표에는 174,000
        ("같은 줄", "계획서.hwpx", "참가 인원: 2학년 학생 58명"), ("같은 줄", "계획서.hwpx", "참가 인원: 2학년 학생 58명"),  # 받은 자료 60명, 통신문 62명
        ("같은 줄", "통신문.hwpx", "13"),  # 받은 자료의 2반 여 14
        ("같은 줄", "통신문.hwpx", "참가 인원: 2학년 학생 62명"),
        ("산출식", "계획서.hwpx", "184,000원"),
        ("요일", "계획서.hwpx", "사전 답사 2월 30일(월), 모임 5월 13일(목)"), ("요일", "계획서.hwpx", "일시: 2027년 5월 14일(목) 09:00"),
        ("합계", "계획서.hwpx", "580,000원"), ("합계", "통신문.hwpx", "30")]
    sums = {d["shown"]: d["why"] for d in out["list"] if d["kind"] == "합계"}
    assert sums == {"580,000원": "위 칸을 더하면 590,000입니다.", "30": "왼쪽 칸을 더하면 29입니다."}
    assert all(d["spot"] for d in out["list"]) and any("받은 자료 \"작년.hwpx\"에는" in d["why"] for d in out["list"])


def test_unclear_tables_are_left_alone(tmp_path):
    # 글이 섞인 열, 소수와 %, 연도를 적지 않았고 어느 해에는 맞는 요일, 한 문서에 두 번 나와 값이 다른 줄
    rows = [["구분", "점수", "비율", "비고"], ["지필", "62.5", "60%", "3"], ["수행", "30", "40%", "없음"], ["계", "90", "100%", "5"]]
    paper = _paper(tmp_path / "평가.hwpx", ["평가일 5월 14일(금)", "2027학년도 졸업식 2월 29일(화)", "1반 학생 28명", "1반 학생 30명", "지원금 1만 원"], rows)
    # 옆으로 곱한 "계" 열, 만 원과 쉼표로 적은 같은 금액
    other = _paper(tmp_path / "안내.hwpx", ["1반 학생 29명", "지원금 10,000원"], [["항목", "단가", "수량", "계"], ["입장료", "7,000", "58", "406,000"], ["간식", "1만 원", "58", "580,000"]])
    out = verify.verify({"평가.hwpx": paper, "안내.hwpx": other}, {}, {}, {}, 2026)
    assert out["list"] == [] and out["looked"]["합계"] == 0


def test_subtotals_and_formulas_not_calculated(tmp_path):
    rows = [["항목", "금액", "비고"], ["가", "10", "=A1"], ["나", "20", "5"], ["소계", "30", "9"], ["다", "5", "1"], ["소계", "5", "1"], ["합계", "0", "9"]]
    out = verify.verify({"표.hwpx": _paper(tmp_path / "표.hwpx", ["없는 날 2월 30일(월), 맞는 날 2027년 5월 14일(금), 틀린 날 2027년 5월 13일(금)"], rows)}, {}, {}, {}, 2026)
    assert [(d["kind"], d["shown"], d["why"]) for d in out["list"]][1:] == [("합계", "0", "위 칸을 더하면 35입니다.")] and out["looked"]["합계"] == 3
    assert out["list"][0]["why"] == "2월 30일은 없는 날짜입니다. 2027년 5월 13일은 목요일입니다."


def test_old_value_left_in_other_documents(tmp_path, monkeypatch):
    old = _paper(tmp_path / "1.hwpx", ["참가 학생은 모두 62명이다."], BUDGET)
    new = _paper(tmp_path / "2.hwpx", ["참가 학생은 모두 58명이다."], BUDGET)
    letter = _paper(tmp_path / "통신문.hwpx", ["이번 체험학습에는 2학년 62명이 갑니다."], [["구분", "값"], ["가", "1"]])
    out = verify.verify({"계획서.hwpx": new, "통신문.hwpx": letter}, {}, {"계획서.hwpx": old}, {"기안문": "학생 62명 참가"}, 2026)
    assert [(d["kind"], d["name"], d["spot"], d["why"]) for d in out["list"]] == [
        ("옛값", "통신문.hwpx", "0.0", "\"계획서.hwpx\"에서는 62명에서 58명(으)로 바뀌었습니다."), ("옛값", "기안문", "", "\"계획서.hwpx\"에서는 62명에서 58명(으)로 바뀌었습니다.")]


def test_dates_of_a_source_and_a_document_with_the_same_name_stay_apart(tmp_path):
    (tmp_path / "자료").mkdir()
    given = _paper(tmp_path / "자료" / "계획.hwpx", ["참가 학생 27명"], BUDGET)
    made = _paper(tmp_path / "계획.hwpx", ["참가 학생 30명"], BUDGET)
    dated = {"sources": {"계획.hwpx": "2026-03-02T03:00:00+00:00"}, "docs": {"계획.hwpx": "2026-06-05T03:00:00+00:00"}}
    why = verify.verify({"계획.hwpx": made}, {"계획.hwpx": given}, {}, {}, 2026, dated)["list"][0]["why"]
    assert "받은 자료의 파일 수정일은 2026년 3월 2일이고, 이 문서의 최신 판은 2026년 6월 5일에 등록했습니다." in why
    assert "수정일" not in verify.verify({"계획.hwpx": made}, {"계획.hwpx": given}, {}, {}, 2026, {"docs": dated["docs"]})["list"][0]["why"]


def test_title_row_above_the_header_still_pairs_with_the_source(tmp_path, monkeypatch):
    # 받은 엑셀은 첫 줄이 제목, 한 줄 비우고 머리글이다. 옮겨 적은 한글 표는 제목 줄을 옆으로 합쳤다.
    from openpyxl import Workbook
    book = Workbook()
    sheet = book.active
    for row in (["2학년 3반 1학기 성적"], [], ["번호", "국어", "수학"], [1, 88, 92], [2, 75, 64], [3, 91, 80]):
        sheet.append(row)
    sheet.merge_cells("A1:C1")
    book.save(tmp_path / "성적.xlsx")
    document = HwpxDocument.new()
    rows = [["2학년 3반 1학기 성적", "", ""], ["번호", "국어", "수학"], ["1", "88", "92"], ["2", "75", "46"], ["3", "91", "80"]]
    table = document.add_table(len(rows), 3)
    for r, row in enumerate(rows):
        for c, text in enumerate(row):
            table.set_cell_text(r, c, text)
    table.merge_cells(0, 0, 0, 2)
    document.save(str(tmp_path / "성적표.hwpx"))
    out = verify.verify({"성적표.hwpx": str(tmp_path / "성적표.hwpx")}, {"성적.xlsx": str(tmp_path / "성적.xlsx")}, {}, {}, 2026)
    assert out["looked"]["같은 줄"] >= 6 and [(d["kind"], d["shown"]) for d in out["list"]] == [("같은 줄", "46")]
    assert '"64"' in out["list"][0]["why"]


def test_blank_corner_header_and_a_title_in_the_middle_both_pair(tmp_path):
    # 왼쪽 위가 빈 표의 첫 줄은 열 머리이고, 가운데 칸에만 적은 첫 줄은 제목이다. 어느 쪽인지 가르지 않고 둘 다 짝짓는다.
    given = _paper(tmp_path / "자료.hwpx", [], [["", "인원"], ["1반", "25"], ["2반", "26"]])
    made = _paper(tmp_path / "문서.hwpx", [], [["", "인원"], ["1반", "28"], ["2반", "26"]])
    marks = _paper(tmp_path / "성적 자료.hwpx", [], [["", "성적표", ""], ["번호", "국어", "수학"], ["1번", "88", "92"], ["2번", "75", "64"]])
    card = _paper(tmp_path / "성적표.hwpx", [], [["번호", "국어", "수학"], ["1번", "88", "29"], ["2번", "75", "64"]])
    out = verify.verify({"문서.hwpx": made, "성적표.hwpx": card}, {"자료.hwpx": given, "성적 자료.hwpx": marks}, {}, {}, 2026)
    assert [(d["kind"], d["name"], d["shown"]) for d in out["list"]] == [("같은 줄", "문서.hwpx", "28"), ("같은 줄", "성적표.hwpx", "29")]
    # 머리글이 없는 표의 합계는 전과 같이 본다
    plain = _paper(tmp_path / "예산.hwpx", [], [["예산", ""], ["버스", "100"], ["식비", "20"], ["보험", "10"], ["합계", "130"]])
    assert verify.verify({"예산.hwpx": plain}, {}, {}, {}, 2026) == {"list": [], "looked": {"요일": 0, "합계": 1, "같은 줄": 0, "산출식": 0}, "skipped": []}


def test_the_source_a_document_was_revised_from_is_not_evidence_against_it(tmp_path):
    given = _paper(tmp_path / "받은 계획.hwpx", ["강사비 3,480만 원", "참가 학생 30명"], BUDGET)
    made = _paper(tmp_path / "고친 계획.hwpx", ["강사비 3,720만 원", "참가 학생 30명"], BUDGET)
    quote = _paper(tmp_path / "견적.hwpx", ["강사비 3,500만 원"], BUDGET)
    ask = lambda origin: verify.verify({"고친 계획.hwpx": made}, {"받은 계획.hwpx": given, "견적.hwpx": quote}, {}, {}, 2026, {}, origin)["list"]
    assert [d["why"].split('"')[1] for d in ask({"고친 계획.hwpx": "받은 계획.hwpx"})] == ["견적.hwpx"]
    assert [d["why"].split('"')[1] for d in ask({})] == ["받은 계획.hwpx", "견적.hwpx"]  # 옮겨 적어 새로 만든 문서는 받은 자료와 견준다


def test_products_need_clear_headers_and_three_positive_numbers(tmp_path):
    from openpyxl import Workbook
    book = Workbook()
    for title in ("소계", "합계"):
        sheet = book.active if title == "소계" else book.create_sheet()
        sheet.title = title
        for row in (["구입 목록"], ["품명", "수량", "단가(원)", title], ["가", 2, 2, 4], ["나", 3, "1,200원", 3500],
                    ["다", 0, 10, 20], ["라", -1, 30, 10], ["마", 3, 20, 0], ["바", 2, "미정", 40],
                    ["사", 2, "3명", 40], ["아", "3원", 10, 20]):
            sheet.append(row)
    book.save(tmp_path / "목록.xlsx")
    ambiguous = _paper(tmp_path / "미정.hwpx", [], [["단가", "수량", "인원", "금액"], ["100", "3", "4", "500"]])
    out = verify.verify({"목록.xlsx": str(tmp_path / "목록.xlsx"), "미정.hwpx": ambiguous}, {}, {}, {}, 2026)
    assert out["looked"]["산출식"] == 4
    assert [(d["kind"], d["spot"]) for d in out["list"]] == [("산출식", "0!D4"), ("산출식", "1!D4")]
    assert all("3,600" in d["why"] for d in out["list"])


def test_extra_numeric_column_skips_products_for_the_whole_table(tmp_path):
    for label, value, amount in (("횟수", 3, 6000), ("배수", "1.5", 3000), ("할인", "10%", 1800)):
        rows = [["단가", "수량", label, "금액"], [1000, 1, "", 1000], [1000, 2, value, amount]]
        paper = _paper(tmp_path / f"{label}.hwpx", [], rows)
        out = verify.verify({"예산.hwpx": paper}, {}, {}, {}, 2026)
        assert out["list"] == [] and out["looked"]["산출식"] == 0


def test_group_totals_before_a_grand_total_in_rows_and_columns(tmp_path):
    for label in ("계", "합계"):
        for grand in (58, 31):
            rows = [["구분", "인원"], ["1학년 남", 14], ["1학년 여", 13], [label, 27],
                    ["2학년 남", 16], ["2학년 여", 15], [label, 31], ["총계", grand]]
            for table, direction in ((rows, "위"), (list(zip(*rows)), "왼쪽")):
                paper = _paper(tmp_path / f"{label}-{grand}-{direction}.hwpx", [], table)
                out = verify.verify({"인원.hwpx": paper}, {}, {}, {}, 2026)
                assert out["looked"]["합계"] == 3
                expected = [] if grand == 58 else [("합계", "31", f"{direction} 칸을 더하면 58입니다.")]
                assert [(d["kind"], d["shown"], d["why"]) for d in out["list"]] == expected


def test_grand_totals_cannot_match_only_the_last_group(tmp_path):
    for title in ("총계", "합계"):
        rows = [["항목", "금액"], ["가", 10], ["나", 20], ["소계", 30], ["다", 5], [title, 5]]
        paper = _paper(tmp_path / f"{title}.hwpx", [], rows)
        out = verify.verify({"목록.hwpx": paper}, {}, {}, {}, 2026)
        assert [(d["kind"], d["shown"], d["why"]) for d in out["list"]] == [("합계", "5", "위 칸을 더하면 35입니다.")]


def test_commas_alone_do_not_mean_money():
    for text in ("1,200", "물품 1,200개", "이동 거리 1,200m"):
        assert all(kind != "금액" for kind, _, _ in facts.facts(text))
    assert [fact[:2] for fact in facts.facts("학생 1,200명, 단가 1,200원")] == [("인원", "1200"), ("금액", "1200")]


def test_old_value_with_the_same_number_left_in_an_unrelated_line(tmp_path):
    old = _paper(tmp_path / "전.hwpx", ["참가 학생 62명", "대기 학생 62명"], BUDGET)
    new = _paper(tmp_path / "후.hwpx", ["참가 학생 58명", "대기 학생 62명"], BUDGET)
    letter = _paper(tmp_path / "안내.hwpx", ["참가 학생 62명"], BUDGET)
    out = verify.verify({"계획": new, "안내": letter}, {}, {"계획": old}, {"대기": "대기 학생 62명"}, 2026)
    assert [(d["name"], d["shown"]) for d in out["list"] if d["kind"] == "옛값"] == [("안내", "62명")]


def test_skipped_sheets_in_documents_and_sources_are_named_once(tmp_path):
    from openpyxl import Workbook
    book = Workbook()
    for row in (["항목", "금액"], ["가", 1], ["나", 2], ["합계", 4]):
        book.active.append(row)
    book.create_sheet("먼 칸")["C70000"] = 1
    book.save(tmp_path / "표.xlsx")
    path = str(tmp_path / "표.xlsx")
    out = verify.verify({"문서.xlsx": path}, {"자료.xlsx": path}, {}, {}, 2026)
    assert _found(out) == [("합계", "문서.xlsx", "4")]
    assert [(s["file"], s["sheet"]) for s in out["skipped"]] == [("문서.xlsx", "먼 칸"), ("자료.xlsx", "먼 칸")]
    assert all(s["reason"] for s in out["skipped"])


def test_saved_array_results_are_not_seen_as_facts(tmp_path):
    from openpyxl import Workbook
    from openpyxl.worksheet.formula import ArrayFormula
    book = Workbook()
    sheet = book.active
    sheet["A1"], sheet["A2"] = 1, 3
    sheet["B1"], sheet["B2"] = ArrayFormula("B1:B2", "=A1:A2*2"), 12345
    book.save(tmp_path / "배열.xlsx")
    path = str(tmp_path / "배열.xlsx")
    assert facts.look(path)["0!A2"] == "3"
    assert facts.spread("12,345원", {"배열": path}, {}) == []


def test_unknown_first_formula_prevents_partial_sum_warning(tmp_path):
    from openpyxl import Workbook
    book = Workbook()
    for row in (["항목", "금액"], ["가", "=NOSUCH(5)"], ["나", 10], ["다", 20], ["합계", 35]):
        book.active.append(row)
    path = str(tmp_path / "부분합.xlsx")
    book.save(path)
    assert facts.look(path)["0!B2"] == "계산 불가"
    out = verify.verify({"부분합.xlsx": path}, {}, {}, {}, 2026)
    assert out["list"] == [] and out["looked"]["합계"] == 0


def test_extra_sources_compare_each_line_of_word_and_text_files(tmp_path):
    import zipfile

    plan = _paper(tmp_path / "계획.hwpx", ["지원금 1만 원", "행사일 2027년 5월 10일", "신청 인원 30명"], BUDGET)
    lines = ["지원금 20,000원", "행사일 2027-05-11", "신청 인원 30명"]
    body = "".join(f"<w:p><w:r><w:t>{line}</w:t></w:r></w:p>" for line in lines)
    with zipfile.ZipFile(tmp_path / "안내.docx", "w") as file:
        file.writestr("word/document.xml", f'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>')
    (tmp_path / "안내.TXT").write_text("\n".join(lines), encoding="cp949")
    (tmp_path / "안내.md").write_text("\n".join(f"- {line}" for line in lines), encoding="utf-8")
    (tmp_path / "안내.csv").write_text('지원금,"20,000원"\n행사일,2027-05-11\n신청 인원,30명', encoding="utf-8-sig")
    extra = {name: {"path": str(tmp_path / name)} for name in ("안내.docx", "안내.TXT", "안내.md", "안내.csv")}
    out = verify.verify({"계획.hwpx": plan}, {}, {}, {}, 2026, extra_sources=extra)
    assert out["unread"] == 0 and out["looked"]["같은 줄"] == 12
    assert len(out["list"]) == 8
    for name in extra:
        items = [item for item in out["list"] if item["source"]["name"] == name]
        assert {item["shown"]: item["suggest"] for item in items} == {"지원금 1만 원": "지원금 20,000원", "행사일 2027년 5월 10일": "행사일 2027-05-11"}
        assert all(item["source"]["ocr"] is False and item["suggest"] in item["source"]["text"] for item in items)


def test_ocr_uses_only_existing_text_and_reports_unread_files(tmp_path, monkeypatch):
    import pypdfium2
    import pytest
    import scan

    monkeypatch.setattr(scan, "_reader", lambda: pytest.fail("검산할 때 사진을 다시 읽지 않는다"))
    with pypdfium2.PdfDocument.new() as blank:
        blank.new_page(210, 297)
        blank.save(str(tmp_path / "빈.pdf"))
    plan = _paper(tmp_path / "계획.hwpx", ["참가 학생 30명", "모임 5월 10일 09:00"], BUDGET)
    (tmp_path / "사진.txt").write_text("참가 학생 28명\n모임 5월 10일 09:30", encoding="utf-8")
    (tmp_path / "손상.docx").write_bytes(b"broken")
    extra = {"사진.jpg": {"path": str(tmp_path / "사진.txt"), "ocr": True},
             "스캔.pdf": {"text": "참가 학생 29명", "ocr": True},
             "내용.md": {"text": "참고할 글은 있으나 숫자가 없음"},
             "중복.txt": {"text": "참가 학생 21명\n참가 학생 22명"},
             "빈.txt": {"text": " \n\t"}, "빈.pdf": {"path": str(tmp_path / "빈.pdf")},
             "손상.docx": {"path": str(tmp_path / "손상.docx")}, "없음.txt": {"path": str(tmp_path / "없음.txt")},
             "다른.png": {"path": str(tmp_path / "다른.png")}}
    out = verify.verify({"계획.hwpx": plan}, {}, {}, {}, 2026, extra_sources=extra)
    assert out["unread"] == 5 and out["looked"]["같은 줄"] == 3
    assert [item["source"] for item in out["list"]] == [
        {"name": "사진.jpg", "text": "참가 학생 28명", "ocr": True},
        {"name": "스캔.pdf", "text": "참가 학생 29명", "ocr": True},
        {"name": "사진.jpg", "text": "모임 5월 10일 09:30", "ocr": True}]
    assert [item.get("suggest") for item in out["list"]] == ["참가 학생 28명", "참가 학생 29명", None]
    assert all(item["why"].endswith(" (사진에서 읽은 글이라 틀리게 읽었을 수 있습니다)") for item in out["list"])


def test_suggestions_keep_units_and_distinguish_other_documents(tmp_path):
    rows = [["항목", "단가", "인원", "금액"], ["입장료", "1만 원", "3명", "2만 원"],
            ["간식", "3,000원", "2명", "5,000원"], ["합계", "", "4명", "2만 원"]]
    plan = _paper(tmp_path / "계획.hwpx", ["참가 학생 30명"], rows)
    other = _paper(tmp_path / "안내.hwpx", ["참가 학생 32명"], [["항목", "금액"], ["기타", "8,000원"]])
    out = verify.verify({"계획.hwpx": plan, "안내.hwpx": other}, {}, {}, {}, 2026)
    assert [(d["kind"], d["shown"], d["suggest"]) for d in out["list"]] == [
        ("합계", "4명", "5명"), ("합계", "2만 원", "25,000원"), ("산출식", "2만 원", "3만 원"),
        ("산출식", "5,000원", "6,000원"), ("같은 줄", "참가 학생 30명", "참가 학생 32명")]
    assert out["list"][-1]["source"] == {"name": "안내.hwpx", "text": "참가 학생 32명", "ocr": False}


def test_extra_sources_use_original_dates_and_skip_the_revised_source(tmp_path):
    plan = _paper(tmp_path / "계획.hwpx", ["행사일 2027년 5월 10일", "참가비 3만 원", "참가 학생 30명"], BUDGET)
    extra = {"초안.docx": {"text": "참가 학생 33명"},
             "안내.txt": {"text": "행사일 5월 10일\n참가비 30,000원\n참가 학생 31명"}}
    dated = {"sources": {"안내.txt": "2026-03-02T03:00:00+00:00"}, "docs": {"계획.hwpx": "2026-06-05T03:00:00+00:00"}}
    out = verify.verify({"계획.hwpx": plan}, {}, {}, {}, 2026, dated, {"계획.hwpx": "초안.docx"}, extra)
    assert out["unread"] == 0 and out["looked"]["같은 줄"] == 3
    item, = out["list"]
    assert item["source"] == {"name": "안내.txt", "text": "참가 학생 31명", "ocr": False}
    assert "파일 수정일은 2026년 3월 2일" in item["why"] and "사진에서" not in item["why"]


def test_suggestion_replaces_only_one_unambiguous_value_in_the_original_line(tmp_path):
    lines = ["참가비는 20,000원입니다.", "학생 30명 중 30명", "준비비 10,000원 (10,000)"]
    other = ["참가비는: 30,000원입니다", "학생 31명 중 31명", "준비비 40,000원"]
    plan = _paper(tmp_path / "계획.hwpx", lines, [["항목", "금액"], ["식비", "3,000원"]])
    given = _paper(tmp_path / "자료.hwpx", other, [["항목", "금액"], ["식비", "4,000원"]])
    out = verify.verify({"계획.hwpx": plan}, {"자료.hwpx": given}, {}, {}, 2026)
    assert {d["shown"]: d.get("suggest") for d in out["list"]} == {
        "3,000원": "4,000원", "참가비는 20,000원입니다.": "참가비는 30,000원입니다.",
        "학생 30명 중 30명": None, "준비비 10,000원 (10,000)": None}


def test_a_broken_source_does_not_stop_the_check(tmp_path):
    # 보호를 끈 일에는 망가진 문서도 들어온다. 그것만 세고 나머지는 맞춰 본다
    plan = _paper(tmp_path / "계획서.hwpx", ["일시: 2027년 5월 14일(금) 09:00"], BUDGET)
    broken = tmp_path / "망가진.hwpx"
    broken.write_text("x", encoding="utf-8")
    out = verify.verify({"계획서.hwpx": plan}, {"망가진.hwpx": str(broken)}, {}, {}, 2026)
    assert out["unread"] == 1 and out["looked"]["요일"] == 1
