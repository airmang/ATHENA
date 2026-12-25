"""제출 전 검산 시험. 자료는 모두 가상이다."""
from datetime import date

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
        ("옛값", "통신문.hwpx", "0.0", "\"계획서.hwpx\"에서는 58명입니다. 62명에서 바뀌었습니다."), ("옛값", "기안문", "", "\"계획서.hwpx\"에서는 58명입니다. 62명에서 바뀌었습니다.")]


def test_one_document_restored_alone_is_told_once(tmp_path):
    paper = lambda name, line: _paper(tmp_path / f"{name}.hwpx", [line], [["구분", "값"], ["가", "1"]])
    texts = {"계획서.hwpx": "참가 학생은 모두 {}명이다.", "통신문.hwpx": "이번에는 2학년 {}명이 갑니다.", "안내.hwpx": "버스는 {}명이 나눠 탑니다."}
    many, few = ({name: paper(f"{n}-{name}", text.format(n)) for name, text in texts.items()} for n in (96, 88))
    docs, before = {**few, "통신문.hwpx": many["통신문.hwpx"]}, {**{name: [many[name]] for name in texts}, "통신문.hwpx": [many["통신문.hwpx"], few["통신문.hwpx"]]}
    dated = {"docs": {name: f"2026-12-0{2 if name == '통신문.hwpx' else 1}T00:00:00Z" for name in texts}}
    out = verify.verify(docs, {}, before, {}, 2026, dated)
    assert [(d["name"], d["why"]) for d in out["list"]] == [(name, "\"통신문.hwpx\"에서는 96명입니다. 88명에서 바뀌었습니다.") for name in ("계획서.hwpx", "안내.hwpx")]


def test_broken_document_does_not_stop_the_others(tmp_path):
    old, new = (_paper(tmp_path / f"{n}.hwpx", [f"참가 학생은 모두 {n}명이다."], BUDGET) for n in (62, 58))
    letter = _paper(tmp_path / "통신문.hwpx", ["이번 체험학습에는 2학년 62명이 갑니다."], [["구분", "값"], ["가", "1"]])
    broken = tmp_path / "깨짐.hwpx"
    broken.write_bytes(b"PK\x03\x04 broken")
    out = verify.verify({"계획서.hwpx": new, "깨짐.hwpx": str(broken), "통신문.hwpx": letter}, {}, {"계획서.hwpx": [old, str(broken)]}, {}, 2026)
    assert out["broken"] == ["깨짐.hwpx"] and [(d["kind"], d["name"]) for d in out["list"]] == [("옛값", "통신문.hwpx")]


def test_old_value_from_earlier_versions(tmp_path):
    paper = lambda n, count, end="귀교": _paper(tmp_path / f"{n}.hwpx", [f"참가 학생은 모두 {count}명이다.", end], BUDGET)
    first, second, third, fourth = paper(1, 70), paper(2, 62), paper(3, 58), paper(4, 58, "학교 도착")
    letter = _paper(tmp_path / "통신문.hwpx", ["이번 체험학습에는 2학년 62명이 갑니다."], [["구분", "값"], ["가", "1"]])
    old = lambda new, before: [d["why"] for d in verify.verify({"계획서.hwpx": new, "통신문.hwpx": letter}, {}, {"계획서.hwpx": before}, {}, 2026)["list"] if d["kind"] == "옛값"]
    told = ["\"계획서.hwpx\"에서는 58명입니다. 62명에서 바뀌었습니다."]
    assert old(fourth, [first, second, third]) == told
    assert old(fourth, [second, first, second, third]) == told  # 여러 판에 있던 옛값도 한 번만
    assert old(second, [first, second, third]) == []  # 되돌린 값은 옛값이 아니다


def test_old_value_follows_each_change_through_the_versions(tmp_path):
    n = iter(range(99))
    paper = lambda lines, rows: _paper(tmp_path / f"{next(n)}.hwpx", lines, [["구분", "학생", "교사"], *rows])
    letter = lambda text: _paper(tmp_path / f"{next(n)}.hwpx", [text], [["구분", "값"], ["가", "1"]])
    def old(papers, text):
        docs = {"계획서.hwpx": papers[-1], "통신문.hwpx": letter(text)}
        return [d["why"].split("에서는 ")[1] for d in verify.verify(docs, {}, {"계획서.hwpx": papers[:-1]}, {}, 2026)["list"] if d["kind"] == "옛값"]
    # 줄을 빼고 넣은 것을 판을 건너뛰어 견주면 버스 15가 보험 18로 바뀐 것처럼 보인다. 바뀐 적 없는 값은 알리지 않는다
    bus, snack, insure = ["버스", "15", "24"], ["간식", "31", "22"], ["보험", "18", "26"]
    assert old([paper(["계획"], [bus, snack]), paper(["계획"], [snack]), paper(["계획"], [insure, snack])], "위원 15명이 모입니다.") == []
    # 고친 문장을 나중에 다듬어도 다른 문서에 남은 옛값은 알린다
    told = ["58명입니다. 62명에서 바뀌었습니다."]
    first, second, third = (paper([line], [bus]) for line in ("참가 학생은 모두 62명이다.", "참가 학생은 모두 58명이다.", "이번에 함께 가는 2학년은 58명으로 정했다."))
    assert old([first, second, third], "2학년 62명이 갑니다.") == told
    # 두 번 고친 값은 지금 값으로 말하고, 지금 값과 나란히 적은 예전 값은 알리지 않는다
    zero = paper(["참가 학생은 모두 70명이다."], [bus])
    assert old([zero, first, second], "2학년 70명이 갑니다.") == ["58명입니다. 70명에서 바뀌었습니다."]
    assert old([zero, first, second], "작년 70명, 올해 58명") == []
    # 되돌린 줄은 다른 문서에 똑같이 있어도 옛값이 아니다
    assert old([first, second, first], "참가 학생은 모두 62명이다.") == []
    assert old([first, second, paper(["모두 62명이 간다."], [bus])], "참가 학생은 모두 62명이다.") == []


def test_dates_of_a_source_and_a_document_with_the_same_name_stay_apart(tmp_path):
    (tmp_path / "자료").mkdir()
    given = _paper(tmp_path / "자료" / "계획.hwpx", ["참가 학생 27명"], BUDGET)
    made = _paper(tmp_path / "계획.hwpx", ["참가 학생 30명"], BUDGET)
    dated = {"sources": {"계획.hwpx": "2026-03-02T03:00:00+00:00"}, "docs": {"계획.hwpx": "2026-06-05T03:00:00+00:00"}}
    why = verify.verify({"계획.hwpx": made}, {"계획.hwpx": given}, {}, {}, 2026, dated)["list"][0]["why"]
    assert "받은 자료의 파일 수정일은 2026년 3월 2일이고, 이 문서는 2026년 6월 5일에 마지막으로 바뀌었습니다." in why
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
    assert out["list"][-1]["source"] == {"name": "안내.hwpx", "text": "참가 학생 32명", "ocr": False} and "given" not in out["list"][-1]


def test_extra_sources_use_original_dates_and_skip_the_revised_source(tmp_path):
    plan = _paper(tmp_path / "계획.hwpx", ["행사일 2027년 5월 10일", "참가비 3만 원", "참가 학생 30명"], BUDGET)
    extra = {"초안.docx": {"text": "참가 학생 33명"},
             "안내.txt": {"text": "행사일 5월 10일\n참가비 30,000원\n참가 학생 31명"}}
    dated = {"sources": {"안내.txt": "2026-03-02T03:00:00+00:00"}, "docs": {"계획.hwpx": "2026-06-05T03:00:00+00:00"}}
    out = verify.verify({"계획.hwpx": plan}, {}, {}, {}, 2026, dated, {"계획.hwpx": "초안.docx"}, extra)
    assert out["unread"] == 0 and out["looked"]["같은 줄"] == 3
    item, = out["list"]
    assert item["source"] == {"name": "안내.txt", "text": "참가 학생 31명", "ocr": False} and item["given"] is True
    assert "파일 수정일은 2026년 3월 2일" in item["why"] and "사진에서" not in item["why"]


def test_자료와_같던_값을_고친_것은_자료의_값으로_되돌리기를_권하지_않는다(tmp_path):
    head, given = ["강좌", "정원", "확정"], _paper(tmp_path / "강좌표.hwpx", [], [["강좌", "정원"], ["로봇 만들기", "10"], ["통기타 반", "8"], ["합창 반", "7"], ["독서 반", "6"]])
    first = _paper(tmp_path / "1.hwpx", [], [head, ["로봇 만들기", "10", "10"], ["통기타 반", "9", "9"], ["합창 반", "7", "7"], ["독서 반", "6", "6"]])
    now = _paper(tmp_path / "2.hwpx", [], [head, ["로봇 만들기", "12", "12"], ["통기타 반", "9", "9"], ["합창 반", "7", "7"], ["독서 반", "6", "6"]])
    ask = lambda before: {d["shown"]: d for d in verify.verify({"편성.hwpx": now}, {"강좌표.hwpx": given}, before, {}, 2027)["list"]}
    found = ask({"편성.hwpx": [first]})
    assert "suggest" not in found["12"] and "앞 버전에서는 자료와 같았고" in found["12"]["why"]
    assert found["9"]["suggest"] == "8" and "앞 버전" not in found["9"]["why"]  # 처음부터 다르던 것은 그대로 권한다
    assert ask({})["12"]["suggest"] == "10"
    # 순번만 같은 다른 줄의 값이면 같았던 것이 아니다
    head = ["순번", "강좌", "정원"]
    given = _paper(tmp_path / "순번.hwpx", [], [head, ["1", "로봇 만들기", "10"], ["2", "통기타 반", "8"]])
    first = _paper(tmp_path / "3.hwpx", [], [head, ["1", "통기타 반", "10"], ["2", "로봇 만들기", "9"]])
    now = _paper(tmp_path / "4.hwpx", [], [head, ["1", "로봇 만들기", "12"], ["2", "통기타 반", "8"]])
    assert verify.verify({"편성.hwpx": now}, {"강좌표.hwpx": given}, {"편성.hwpx": [first]}, {}, 2027)["list"][0]["suggest"] == "10"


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


def _checked(tmp_path, rows, name="표.xlsx"):
    """표 하나를 검산한 (본 합계 수, [(적힌 글, 까닭, 맞출 값)])."""
    from openpyxl import Workbook
    book = Workbook()
    for row in rows:
        book.active.append(row)
    book.save(tmp_path / name)
    out = verify.verify({"표": str(tmp_path / name)}, {}, {}, {}, 2026)
    return out["looked"]["합계"], [(d["shown"], d["why"], d.get("suggest")) for d in out["list"] if d["kind"] == "합계"]


def test_a_total_that_is_not_a_sum_is_not_called_wrong(tmp_path):
    # 버스를 탄 60명과 점심을 먹는 60명은 같은 사람이다
    budget = [["항목", "단가", "인원", "금액"], ["전세버스", "25,000원", "60명", "1,500,000원"], ["점심", "9,000원", "60명", "540,000원"], ["합계", "34,000원", "60명", "2,040,000원"]]
    assert _checked(tmp_path, budget) == (2, [])
    assert _checked(tmp_path, [*budget[:3], ["합계", "", "120명", "1,500,000원"]])[1] == [("1,500,000원", "위 칸을 더하면 2,040,000입니다.", "2,040,000원")]  # 금액은 늘 더한 것이다
    parts = [["항목", "인원"], ["버스", 60], ["소계", 60], ["점심", 60], ["간식", 60], ["소계", 60], ["총계", 60]]
    assert _checked(tmp_path, parts)[1] == []
    assert _checked(tmp_path, [["활동", "횟수", "참가 인원"], ["봄", 1, 60], ["가을", 1, 60], ["계", 2, 60]]) == (1, [])
    assert _checked(tmp_path, [["차시", "시간", "누적 시간"], ["1", 2, 2], ["2", 3, 5], ["계", 5, 5]]) == (1, [])
    assert _checked(tmp_path, [["과목", "평균"], ["국어", 71], ["수학", 64], ["계", 67]]) == (0, [])
    # 반올림해 적은 비율은 더해도 100이 아닐 수 있다. 배점처럼 반올림할 까닭이 없으면 말한다
    assert _checked(tmp_path, [["응답", "비율(%)"], ["좋음", 33], ["보통", 33], ["나쁨", 33], ["계", 100]]) == (0, [])
    assert _checked(tmp_path, [["응답", "인원", "비율"], ["좋음", 10, 33], ["보통", 10, 33], ["나쁨", 10, 33], ["계", 30, 100]]) == (1, [])
    assert _checked(tmp_path, [["응답", "비율(%)"], ["좋음", 33], ["보통", 33], ["나쁨", 23], ["계", 100]])[1] == [("100", "위 칸을 더하면 89입니다.", "89")]
    assert _checked(tmp_path, [["문항", "배점"], ["1번", 33], ["2번", 33], ["3번", 33], ["계", 100]])[1] == [("100", "위 칸을 더하면 99입니다.", "99")]


def test_numbers_in_the_header_are_not_added(tmp_path):
    document = HwpxDocument.new()
    rows = [["구분", "1학년", "", "2학년"], ["", "1반", "2반", "1반"], ["남", "10", "11", "13"], ["여", "10", "10", "10"], ["계", "20", "21", "25"]]
    table = document.add_table(5, 4)
    for r, row in enumerate(rows):
        for c, text in enumerate(row):
            table.set_cell_text(r, c, text)
    table.merge_cells(0, 0, 1, 0)
    table.merge_cells(0, 1, 0, 2)
    document.save(str(tmp_path / "표.hwpx"))
    out = verify.verify({"표": str(tmp_path / "표.hwpx")}, {}, {}, {}, 2026)
    assert out["looked"]["합계"] == 3 and [(d["shown"], d["suggest"]) for d in out["list"]] == [("25", "23")]
    # 엑셀에서는 합친 칸인지 알 수 없다. 머리글로 볼 때와 자료로 볼 때 모두 어긋날 때만 말하고, 어느 값이 맞는지는 말하지 않는다
    assert _checked(tmp_path, [["구분", "1학년", None], [None, "1반", "2반"], ["남", 10, 11], ["여", 10, 10], ["계", 20, 29]]) == (2, [("29", "위 칸을 더한 값과 다릅니다.", None)])
    years = [["예산표"], [], ["항목", 2025, 2026], ["버스", 100, 200], ["식비", 50, 70], ["합계", 150, 270]]
    assert _checked(tmp_path, years) == (2, [])
    assert _checked(tmp_path, [["현황"], ["구분", "1학년", "2학년"], ["남", "10명", "20명"], ["여", "10명", "20명"], ["합계", "20명", "44명"]]) == (2, [("44명", "위 칸을 더한 값과 다릅니다.", None)])
    # 제목을 옆으로 합친 표도 옆으로 더한 합계를 첫 칸부터 본다
    document = HwpxDocument.new()
    rows = [["학급 현황", "", "", ""], ["구분", "남", "여", "계"], ["1반", "15", "14", "29"], ["2반", "16", "13", "30"]]
    table = document.add_table(4, 4)
    for r, row in enumerate(rows):
        for c, text in enumerate(row):
            table.set_cell_text(r, c, text)
    table.merge_cells(0, 0, 0, 3)
    document.save(str(tmp_path / "제목.hwpx"))
    assert [(d["shown"], d["suggest"]) for d in verify.verify({"표": str(tmp_path / "제목.hwpx")}, {}, {}, {}, 2026)["list"]] == [("30", "29")]
    # 제목 아래 머리글 없이 자료가 바로 오는 표의 합계는 그대로 본다
    assert _checked(tmp_path, [["예산"], ["버스", 100], ["식비", 20], ["보험", 10], ["합계", 130]]) == (1, [])


def test_weekdays_written_in_other_shapes(tmp_path):
    wrong = ["2026-05-13(화)", "5/13(화)", "2026년 5월 13일 화요일", "2026.5.13.화", "5월 13일(수)~14일(토)", "2026. 5. 13.[화]", "2026. 5. 13.(화)"]
    right = ["2026-05-13(수)", "5/13(수)", "5월 13일 수요일", "2026.5.13.수", "5월 13일(수) ~ 14일(목)", "5월 31일(일)~6월 1일(월)", "5월 13일 화장실 청소", "학번 1-5-13(화)", "2026. 5. 13. 일정표"]
    out = verify.verify({"표": _paper(tmp_path / "표.hwpx", [*wrong, *right], [["가"]])}, {}, {}, {}, 2026)
    assert [d["shown"] for d in out["list"]] == wrong and out["looked"]["요일"] == 8 + 8


def test_amounts_mixed_with_words_are_suggested_in_won(tmp_path):
    rows = [["항목", "금액"], ["버스", "3만 5천원"], ["식비", "5천원"], ["합계", "3만 5천원"]]
    assert _checked(tmp_path, rows) == (1, [("3만 5천원", "위 칸을 더하면 40,000입니다.", "40,000원")])
    assert _checked(tmp_path, [["항목", "금액"], ["버스", "5천"], ["식비", "5천"], ["합계", "1만"]]) == (0, [])  # 5와 1이 아니다


def test_periods_with_a_span_of_weekdays_are_not_called_wrong(tmp_path):
    right = ["2026년 운영 기간: 5월 4일~8일(월~금)", "2026-05-04~2026-05-08(월~금)", "5/4~5/8(월~금)", "5월 4일~5월 8일(월~금)", "5월 4일~29일(월, 수)", "5월 30일(토)~2일(화)", "5월 13일(수) 10:00~12:00 / 15일(금) 09:00", "출석 18/20(월)"]
    wrong = ["5월 4일~8일(목)", "13월 5일(수)", "일시:5월 13일(월)", "일시:2026.5.13.(월)", "기간:5/13(월)", "5월 13일(월, 수업 후)"]
    out = verify.verify({"표": _paper(tmp_path / "표.hwpx", [*right, *wrong], [["가"]])}, {}, {}, {}, 2026)
    assert [d["shown"] for d in out["list"]] == wrong


def test_a_wrong_cell_in_the_total_row_is_found_by_its_row(tmp_path):
    head, rows = ["구분", "남", "여", "계"], [["1반", 15, 14, 29], ["2반", 16, 13, 29]]
    assert _checked(tmp_path, [head, *rows, ["계", 31, 27, 58]])[1] == []
    assert [(shown, value) for shown, _, value in _checked(tmp_path, [head, *rows, ["계", 16, 27, 58]])[1]] == [("16", "31"), ("58", None)]  # 맞는 58에는 고칠 값을 권하지 않는다
    assert [(shown, value) for shown, _, value in _checked(tmp_path, [head, ["1반", 15, 14, 28], rows[1], ["계", 31, 27, 58]])[1]] == [("58", None), ("28", "29")]
    assert {value for _, _, value in _checked(tmp_path, [head, ["1반", 14, 14, 29], rows[1], ["계", 31, 27, 58]])[1]} == {None}
    assert _checked(tmp_path, [["구분", "참가"], ["버스", 60], ["점심", 60], ["합계", 60]])[1] == []


def test_a_wrong_formula_total_points_at_its_cells_instead_of_a_value_to_overwrite(tmp_path):
    from openpyxl import Workbook
    import sheets
    book = Workbook()
    for row in (["반", "인원"], ["1반", 18], ["2반", 14], ["3반", "19명"], ["합계", "=SUM(B2:B4)"]):
        book.active.append(row)
    path = tmp_path / "정산.xlsx"
    book.save(path)
    found = [d for d in verify.verify({"정산": str(path)}, {}, {}, {}, 2026)["list"] if d["spot"] == "0!B5"]
    assert found and "suggest" not in found[0] and "글로 들어간 숫자" in found[0]["why"]
    changed = []
    sheets.change(path.read_bytes(), [{"spot": "0!B2", "before": "18", "after": "19명"}], changed=changed)
    assert changed[0]["loose"] is True
    for after in ("19", "", "19원"):
        changed = []
        sheets.change(path.read_bytes(), [{"spot": "0!B2", "before": "18", "after": after}], changed=changed)
        assert "loose" not in changed[0]


def test_numbers_that_name_a_row_are_not_added_across(tmp_path):
    def wrong(rows):
        paper = _paper(tmp_path / "a.hwpx", [], rows)
        return [(d["shown"], d["why"]) for d in verify.verify({"a.hwpx": paper}, {}, {}, {}, 2026)["list"]]
    rooms = [["학년", "반", "남", "여", "계"], ["1", "1", "13", "15", "28"], ["1", "2", "14", "14", "28"], ["1", "3", "12", "15", "27"], ["계", "", "39", "44", "83"]]
    fees = [["번호", "학번", "교재비", "간식비", "계"], ["1", "10101", "10,000", "5,000", "15,000"], ["2", "10102", "10,000", "3,000", "13,000"], ["합계", "", "20,000", "8,000", "28,000"]]
    assert wrong(rooms) == wrong(fees) == []
    # 틀린 줄은 번호를 빼고 더한 값으로 그 줄만 알린다
    rooms[3][4] = "26"
    assert [d for d in wrong(rooms) if "왼쪽" in d[1]] == [("26", "왼쪽 칸을 더하면 27입니다.")]
    # 대부분의 줄이 첫 칸부터 더해 맞으면 빠뜨린 첫 칸을 번호로 보지 않는다
    clubs = [["동아리", "1학년", "2학년", "3학년", "계"], ["독서", "0", "5", "4", "9"], ["과학", "0", "6", "3", "9"], ["미술", "2", "5", "5", "10"]]
    assert wrong(clubs) == [("10", "왼쪽 칸을 더하면 12입니다.")]
    # 첫 칸을 빠뜨린 줄이 절반이 넘어도, 맨 아래 합계가 첫 칸까지 더해 맞으면 번호가 아니다
    budget = [["항목", "국비", "도비", "시비", "계"], ["강사비", "100", "200", "300", "500"], ["재료비", "100", "200", "300", "500"], ["간식비", "50", "20", "30", "50"], ["합계", "250", "420", "630", "1,300"]]
    assert [d for d in wrong(budget) if "왼쪽" in d[1]] == [("500", "왼쪽 칸을 더하면 600입니다.")] * 2 + [("50", "왼쪽 칸을 더하면 100입니다.")]


def test_dates_of_this_year_in_a_document_for_next_year(tmp_path):
    def wrong(lines, year):
        paper = _paper(tmp_path / "a.hwpx", lines, [["가", "나"], ["", ""]])
        return [d["shown"] for d in verify.verify({"a.hwpx": paper}, {}, {}, {}, year)["list"]]
    plan = ["2027학년도 신입생 예비소집 계획", "12. 29.(화) 배정 발표", "1. 8.(금) 예비소집"]
    assert wrong(plan, 2026) == []
    assert wrong([*plan, "12. 30.(화) 안내"], 2026) == ["12. 30.(화) 안내"]
    assert wrong(["2026학년도 계획", "5. 13.(화) 체험학습"], 2026) == ["5. 13.(화) 체험학습"]  # 2025년에 맞던 요일


def test_dates_just_past_are_read_in_the_nearest_year(tmp_path):
    """2월에 정리한 지난 학기 장부의 날짜를 다음 12월로 읽어 맞는 요일을 틀렸다고 하지 않는다."""
    def wrong(lines, today):
        paper = _paper(tmp_path / "a.hwpx", lines, [["가", "나"], ["", ""]])
        return [d["shown"] for d in verify.verify({"a.hwpx": paper}, {}, {}, {}, today.year, today=today)["list"]]
    lost = ["주인 잃은 물건 (2027. 2. 1. 기준)", "12월 18일(금) 우산", "11/25(수) 장갑"]
    assert wrong(lost, date(2027, 2, 1)) == [] and wrong([*lost, "12월 19일(금) 모자"], date(2027, 2, 1)) == ["12월 19일(금) 모자"]
    assert wrong(["2027년 안내", "12월 18일(금) 축제"], date(2027, 6, 1)) == ["12월 18일(금) 축제"]  # 여섯 달로 같으면 앞으로 올 날이다
    assert wrong(["2027학년도 학사일정", "12월 18일(금) 축제"], date(2027, 2, 1)) == ["12월 18일(금) 축제"]  # 작년 계획에서 고치지 않은 요일


def test_room_numbers_beside_counts_are_not_added_up(tmp_path):
    """감독표의 줄에는 들어간 교실과 횟수가 함께 있다. 교실 번호까지 더해 합계가 틀렸다고 하지 않는다."""
    head = ["이름", "1교시", "2교시", "5일 횟수", "6일 횟수", "합계"]
    assert _checked(tmp_path, [head, ["가상가", "1반", "", 1, 1, 2], ["가상나", "3반", "2반", 2, 0, 2], ["가상다", "", "", 1, 1, 2]])[1] == []
    assert _checked(tmp_path, [["이름", "1교시", "2교시", "합계"], ["가상가", "1반", "3반", 2], ["가상나", "3반", "2반", 2]])[1] == []
    for a, b, c in (("30개", "20개", 60), (30, 20, "60개"), ("17시간", "17시간", "44시간"), ("19명", 20, 60), ("1명", "0명", 2)):  # 단위가 한 가지면 합계나 몇 칸에 빼고 적어도 틀린 합계를 알린다
        assert len(_checked(tmp_path, [["항목", "수량"], ["가", a], ["나", b], ["합계", c]])[1]) == 1, (a, b, c)
    for a, b, c in (("30분", "90분", "2시간"), ("6모둠", "7모둠", "52명"), ("30자루", "20권", "150,000원"), ("1학년", 17, 17)):
        assert _checked(tmp_path, [["항목", "수량"], ["가", a], ["나", b], ["합계", c]])[1] == [], (a, b, c)
    assert _checked(tmp_path, [head, ["가상가", "1반", "", 1, 1, "2회"], ["가상나", "3반", "2반", 2, 1, "3회"], ["가상다", "", "", 1, 1, 2]])[1] == []


def test_running_numbers_do_not_match_rows_whose_text_differs(tmp_path):
    """추려서 순번을 다시 매긴 명단을 순번으로 맞추면 다른 학생의 학번으로 바꾸라고 한다. 같은 줄인지 모르면 말하지 않는다."""
    def found(mine, theirs):
        out = verify.verify({"명단.hwpx": _paper(tmp_path / "명단.hwpx", [], mine)}, {"장부.hwpx": _paper(tmp_path / "장부.hwpx", [], theirs)}, {}, {}, 2026)
        return [(x["shown"], x["suggest"]) for x in out["list"]]
    head = ["순번", "학번", "성별", "이름", "빌린 개수"]
    source = [head, ["1", "30104", "남", "선다온", "1"], ["2", "30206", "남", "길단우", "2"], ["3", "30110", "여", "반유담", "3"]]
    assert found([head, ["1", "30206", "남", "길단우", "2"], ["2", "30110", "여", "반유담", "3"]], source) == []
    assert found([["순번", "이름", "빌린 개수"], ["1", "길단우", "9"]], source) == []
    # 같은 줄이면 전처럼 잡는다. 글이 한쪽에만 있거나 없어도 그렇다
    assert found([head, *source[1:3], ["3", "30110", "여", "반유담", "4"]], source) == [("4", "3")]
    assert found([["순번", "학번", "빌린 개수"], ["1", "30104", "7"]], source) == [("7", "1")]
    assert found([["이름", "수학 점수"], ["선다온", "8"]], [["이름", "국어 점수", "수학 점수"], ["선다온", "5", "9"]]) == [("8", "9")]
    assert found([["월", "출석 학생", "비고"], ["3", "25명", "전입 없음"], ["4", "27명", "전입 있음"]], [["월", "출석 학생", "비고"], ["3", "25명", "전입 있음"], ["4", "27명", "전출 있음"]]) == []


def test_번호와_학번_아래에_적은_사람_수는_틀렸다고_하지_않는다(tmp_path):
    people = [["번호", "학번", "이름"], *([n, str(20500 + n), "가나다"] for n in (1, 2, 4, 5))]  # 3번은 전출
    for number, student in ((None, "4명"), (4, None), (None, "=COUNTA(C2:C5)")):
        assert _checked(tmp_path, [*people, ["합계", student, None] if student else [number, None, "합계"]])[1] == []
    assert _checked(tmp_path, [["학년", "인원"], ["1학년", 20], ["2학년", 22], ["3학년", 24], ["합계", 60]])[1] == [("60", "위 칸을 더하면 66입니다.", "66")]


def test_받은_자료의_합계로_맞추기를_권하지_않는다(tmp_path):
    table = lambda two, total: [["", "남", "여"], ["1학년", "35", "35"], ["2학년", str(two), "37"], ["합계", str(35 + two if total is None else total), "72"]]
    old, new = _paper(tmp_path / "자료.hwpx", [], table(36, None)), _paper(tmp_path / "보고.hwpx", [], table(38, None))
    found = {item["shown"]: item for item in verify.verify({"보고.hwpx": new}, {"자료.hwpx": old}, {}, {}, 2026)["list"]}
    assert found["73"]["given"] and "suggest" not in found["73"]  # 줄을 고쳐 다시 셈한 합계를 옛 합계로 돌리지 않는다
    assert found["38"]["suggest"]


def _pair(tmp_path, mine, theirs):
    """만든 문서 둘을 검산한 (적힌 글, 맞출 값)."""
    papers = {f"{n}.hwpx": _paper(tmp_path / f"{n}.hwpx", [], rows) for n, rows in enumerate((mine, theirs))}
    return [(d["shown"], d.get("suggest")) for d in verify.verify(papers, {}, {}, {}, 2026)["list"] if d["kind"] == "같은 줄"]


def test_다른_반이나_다른_시험의_표를_서로_어긋났다고_하지_않는다(tmp_path):
    scores = lambda k: [["번호", "논술 점수", "발표 점수"], *([str(n), str(10 + n * k), str(20 - n * k)] for n in range(1, 5))]
    count = lambda k: [["점수대", "인원"], ["90점 이상", str(k)], ["80점대", str(k + 3)], ["합계", str(2 * k + 3)]]
    items = lambda k: [["문항", "정답률", "배점"], *([str(n), str(50 + n * k), "4"] for n in range(1, 5)), ["평균", str(60 + k), "4"]]
    for table in (scores, count, items):
        assert _pair(tmp_path, table(3), table(4)) == []
    # 같은 표를 옮겨 적다 한 칸만 틀린 것은 계속 알린다. 합계로 맞추기는 권하지 않는다
    wrong = count(3)
    wrong[1][1], wrong[3][1] = "5", "11"
    assert _pair(tmp_path, wrong, count(3)) == [("5", "3"), ("11", None)]
    slip = items(3)
    slip[2][1] = "65"
    assert _pair(tmp_path, slip, items(3)) == [("65", "56")]


def test_함께_적은_항목이_하나뿐이어도_값이_다르면_알린다(tmp_path):
    plan = [["항목", "금액"], ["버스 임차료", "900,000"], ["간식비", "100,000"], ["합계", "1,000,000"]]
    budget = [["항목", "금액"], ["버스 임차료", "800,000"], ["입장료", "470,000"], ["합계", "1,270,000"]]
    assert _pair(tmp_path, plan, budget) == [("900,000", "800,000")]  # 합계는 함께 적지 않은 항목이 달라 견주지 않는다


def test_다른_반의_받은_자료로_맞추기를_권하지_않는다(tmp_path):
    table = lambda k: [["번호", "논술 점수"], *([str(n), str(10 + n * k)] for n in range(1, 5))]
    mine, given = _paper(tmp_path / "4반.hwpx", [], table(4)), _paper(tmp_path / "3반.hwpx", [], table(3))
    out = verify.verify({"4반.hwpx": mine}, {"3반.hwpx": given}, {}, {}, 2026)["list"]
    assert len(out) == 4 and all(d["given"] and "suggest" not in d for d in out)


def test_감점을_뺀_합계를_틀렸다고_하지_않는다(tmp_path):
    head = ["이름", "내용", "표현", "감점", "합계"]
    rows = [["가나", 30, 20, 0, 50], ["다라", 31, 20, 3, 48], ["마바", 32, 20, 0, 52], ["사아", 33, 20, 5, 48]]
    assert _checked(tmp_path, [head, *rows]) == (4, [])
    assert _checked(tmp_path, [["번호", *head], *([n, *row] for n, row in enumerate(rows, 1))])[1] == []
    # 감점이 있는 표에서도 틀린 합계는 감점을 뺀 값으로 알린다
    assert _checked(tmp_path, [head, *rows[:3], ["사아", 33, 20, 5, 47]])[1] == [("47", "왼쪽 칸을 더하고 빼면 48입니다.", "48")]
    assert _checked(tmp_path, [head[:3] + ["태도", "합계"], *rows[:1], ["다라", 31, 20, 3, 54], rows[2], ["사아", 33, 20, 5, 48]])[1] == [("48", "왼쪽 칸을 더하면 58입니다.", "58")]


def test_여러_자료를_모은_합계를_자료마다_다르다고_하지_않는다(tmp_path):
    table = lambda name, *prices: [["품명", "금액"], *([f"{name} 물품 {'가나다'[n]}", str(p)] for n, p in enumerate(prices)), ["합계", str(sum(prices))]]
    parts = {f"{name}.hwpx": _paper(tmp_path / f"{name}.hwpx", [], table(name, *prices)) for name, prices in {"교무부": (210000, 300000), "연구부": (326000, 1000000), "학생부": (60000, 300000)}.items()}
    whole = lambda total: _paper(tmp_path / "모음.hwpx", [], [["부서", "금액"], ["교무부", "510000"], ["연구부", "1326000"], ["학생부", "360000"], ["합계", str(total)]])
    ask = lambda total: [(d["kind"], d["name"]) for d in verify.verify({"모음.hwpx": whole(total)}, parts, {}, {}, 2026)["list"]]
    assert ask(2196000) == []
    assert ask(1836000) == [("합계", "모음.hwpx")] + [("같은 줄", "모음.hwpx")] * 3  # 한 부서를 빠뜨린 합계
    assert verify.verify({**parts, "모음.hwpx": whole(2196000)}, {}, {}, {}, 2026)["list"] == []
