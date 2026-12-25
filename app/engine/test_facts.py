"""문서 사이에 같은 사실을 견주는 시험. 자료는 모두 가상이다."""
import pytest

import facts
import office


def _book(tmp_path, monkeypatch, name, people):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir(exist_ok=True)
    office.sheet_build(name, [office.Sheet(name="예산", header=["항목", "단가", "인원", "금액"], rows=[["입장료", 7000, people, "=B2*C2"]], money=["단가", "금액"])])
    return str(tmp_path / "결과" / name)


def _kinds(text):
    return [fact[:2] for fact in facts.facts(text)]


def test_same_fact_in_other_words():
    pairs = list(zip(facts.facts("10월 22일(목) 오후 3시 반, 학생 58명, 입장료 40만 원"), facts.facts("2027. 10. 22. 15:30 / 58 명 / 400,000원")))
    assert len(pairs) == 4 and all(facts.same(a, b) for a, b in pairs)
    for a, b in [("2026년 5월 14일", "2027년 5월 14일"), ("오전 12시", "낮 12시"), ("오후 3시 반", "15:00"), ("58명", "58원"), ("20315", "20315")]:
        assert not facts.same(facts.facts(a)[0], facts.facts(b)[0])
    assert facts.same(facts.facts("58")[0], facts.facts("58명")[0])
    assert facts.same(facts.facts("오후 3시 반에 도착")[0], facts.facts("15:30")[0]) and _kinds("1,000.50원") == []
    assert facts.spread("58", {}, {"기안문": "학생 58명"}) == [{"name": "기안문", "kinds": []}]
    assert _kinds("7,000원 × 58명") == [("금액", "7000"), ("인원", "58")] and _kinds("2시간, 1.5배, 3-2반, 010-1234-5678") == []


def test_exam_rooms_are_not_times_and_amounts_mixed_with_words_are_whole():
    for text in ("제3시험장", "제1시험실", "2시안 검토", "1시기 접종", "3시간"):
        assert _kinds(text) == [], text
    assert _kinds("오전 9시등교") == [("시각", "9:0")] and _kinds("오전 3시간") == []
    for text in ("3시에 모임", "3시부터", "3시까지", "3시, 강당", "3시", "3시로 바꿈", "3시 이후", "3시경"):
        assert _kinds(text) == [("시각", "3:0")], text
    for text, won in (("2만5000원", 25000), ("2만 5천원", 25000), ("5천원", 5000), ("1억 2,000만원", 120000000), ("3천만 원", 30000000), ("2천5백만원", 25000000), ("40만 원", 400000), ("1인당 5,000원씩", 5000)):
        assert _kinds(text) == [("금액", str(won))], text
    assert facts.spread("제1시험실", {}, {"안내": "입실 1시"}) == []
    assert [d["name"] for d in facts.spread("1인당 2만5000원", {}, {"예산": "교통비 5,000원", "계획": "1인당 25,000원"})] == ["계획"]


@pytest.mark.parametrize("text", ["9시입니다.", "9시임", "9시전까지", "9시만 됩니다", "9시 이전", "오전 9시입니다.", "오전 9시도 됩니다."])
def test_오전을_적지_않은_시각도_문장_끝에서_읽는다(text):
    assert _kinds("입실은 " + text) == [("시각", "9:0")]
    assert _kinds("전국 17시도 교육청, 1시험실, 2시안") == []


def test_changes_follow_moved_lines_and_calculated_cells(tmp_path, monkeypatch):
    old = {"0.0": "제목", "0.1": "인원 62명", "0.2": "지울 문단", "0.3": "끝"}
    new = {"0.0": "제목", "0.1": "새로 넣은 줄", "0.2": "준비물과 유의 사항", "0.3": "인원 58명", "0.4": "끝"}
    assert facts.compare(old, new, False) == [{"spot": "0.1", "was": None, "before": "", "after": "새로 넣은 줄"}, {"spot": "0.2", "was": None, "before": "", "after": "준비물과 유의 사항"},
                                              {"spot": "0.3", "was": "0.1", "before": "인원 62명", "after": "인원 58명"}, {"spot": None, "was": "0.2", "before": "지울 문단", "after": ""}]
    assert [(c["spot"], c["was"]) for c in facts.compare({"0": "가", "1": "나"}, {"0": "다", "1": "라"}, False)] == [("0", "0"), ("1", "1")]
    assert [(c["spot"], c["was"]) for c in facts.compare({"A1": "1", "B1": "x"}, {"A1": "2"}, True)] == [("A1", "A1"), (None, "B1")]
    assert facts.compare({"0": "1. 96명\n2. 버스 3대\n3. 4,000원"}, {"0": "1. 88명\n2. 버스 3대\n3. 4,500원"}, False) == [{"spot": "0", "was": "0", "before": "1. 96명", "after": "1. 88명", "line": 0}, {"spot": "0", "was": "0", "before": "3. 4,000원", "after": "3. 4,500원", "line": 2}]
    a, b = _book(tmp_path, monkeypatch, "a.xlsx", 62), _book(tmp_path, monkeypatch, "b.xlsx", 58)
    assert [(c["before"], c["after"]) for c in facts.changes(a, b)] == [("62", "58"), ("434,000", "406,000")]


def test_same_spot_short_replacements_and_blank_fill():
    for before, after in [("강당", "운동장"), ("7", "9"), ("", "내용")]:
        assert facts.compare({"0.1": before}, {"0.1": after}, False) == [
            {"spot": "0.1", "was": "0.1", "before": before, "after": after}]


def test_unrelated_paragraphs_at_different_spots_stay_separate():
    assert facts.compare({"0.1": "준비물 안내"}, {"0.2": "귀가 시각"}, False) == [
        {"spot": "0.2", "was": None, "before": "", "after": "귀가 시각"},
        {"spot": None, "was": "0.1", "before": "준비물 안내", "after": ""}]


def test_array_formula_results_cannot_be_reverted_individually(tmp_path):
    from openpyxl import Workbook
    from openpyxl.worksheet.formula import ArrayFormula
    a, b = (str(tmp_path / name) for name in ("array.xlsx", "values.xlsx"))
    book = Workbook()
    sheet = book.active
    sheet["B1"], sheet["B2"] = ArrayFormula("B1:B3", "=A1:A3*2"), 4
    book.save(a)  # B3은 저장된 계산값도 없다.
    sheet["B1"], sheet["B2"], sheet["B3"] = 2, 5, 6
    book.save(b)
    for old, new in [(a, b), (b, a)]:
        changes = {item["spot"]: item for item in facts.changes(old, new)}
        for ref in ("0!B1", "0!B2", "0!B3"):
            assert changes[ref]["revertable"] is False


def test_pairs_only_what_is_clear():
    assert facts.compare({"0": "62명"}, {"0": "58명"}, False) == [{"spot": "0", "was": "0", "before": "62명", "after": "58명"}]
    pairs = lambda a, b: [(x[1], y[1]) for x, y in facts._swapped(a, b)]
    assert pairs("학생 58명, 인솔 5명", "학생 62명, 인솔 5명") == [("58", "62")]
    assert pairs("학생 58명, 인솔 5명", "인솔 4명, 학생 62명") == []
    assert pairs("학생 58명", "인솔 4명") == []


def test_formula_source_types_and_sheet_names(tmp_path):
    from openpyxl import Workbook
    book = Workbook()
    sheet = book.active
    sheet.title = "예산"
    sheet.append([7000, 58, "=A1*B1", 58, "=A1+B1", "유지"])
    a, b = (str(tmp_path / name) for name in ("1.xlsx", "2.xlsx"))
    book.save(a)
    book.create_sheet("표지", 0)["A1"] = "새 표지"
    sheet["C1"], sheet["D1"], sheet["E1"] = 406000, "58", "=B1+A1"
    book.save(b)
    changes = {item["spot"]: item for item in facts.changes(a, b)}
    assert set(changes) == {"0!A1", "1!C1", "1!D1", "1!E1"}
    assert changes["0!A1"]["was"] is None
    assert changes["1!D1"]["was"] == "0!D1"
    for key in ("1!C1", "1!E1"):
        assert changes[key]["revertable"] is False and "=" in changes[key]["before"]
    assert all(c["revertable"] is False for c in facts.changes(b, a) if c["spot"] in {"0!C1", "0!E1"})


def test_changed_context_not_just_number(tmp_path, monkeypatch):
    docs = {"1.hwpx": {"0": "참가 학생 62명", "1": "대기 학생 62명"},
            "2.hwpx": {"0": "참가 학생 58명", "1": "대기 학생 62명"}}
    monkeypatch.setattr(facts, "look", docs.__getitem__)
    assert facts.differ("1.hwpx", "2.hwpx", {}, {"참가": "참가 학생 62명", "대기": "대기 학생 62명"}) == [
        {"kind": "인원", "mine": "58명", "theirs": "62명", "names": ["참가"]}]
    assert _kinds("금액 1,200") == [("금액", "1200")]
    assert not facts.spread("도서 1,200권", {}, {"예산": "금액 1,200원"})


def test_spread_and_differ(tmp_path, monkeypatch):
    a, b = _book(tmp_path, monkeypatch, "a.xlsx", 62), _book(tmp_path, monkeypatch, "b.xlsx", 58)
    said = {"기안문": "학생 58명, 입장료 406,000원", "안내": "준비물은 물"}
    assert facts.spread("2학년 학생 58명", {"예산표": b}, said) == [{"name": "예산표", "kinds": ["인원"]}, {"name": "기안문", "kinds": ["인원"]}]
    assert facts.spread("준비물을 챙긴다", {"예산표": b}, said) == []
    assert facts.differ(b, a, {}, said) == [{"kind": "인원", "mine": "62명", "theirs": "58명", "names": ["기안문"]}, {"kind": "금액", "mine": "434,000원", "theirs": "406,000원", "names": ["기안문"]}]
    assert facts.differ(b, a, {}, {"안내": "준비물은 물"}) == []


def _table(tmp_path, name, rows):
    from openpyxl import Workbook
    book = Workbook()
    for row in rows:
        book.active.append(row)
    book.save(tmp_path / name)
    return str(tmp_path / name)


def test_rows_put_in_or_taken_out_do_not_shift_the_rest(tmp_path):
    """줄을 넣거나 빼면 그 줄 하나만 바뀐 곳이다. 밀린 줄의 칸은 앞 판의 제 줄과 짝지어야 되돌려도 자료가 섞이지 않는다."""
    import edit
    from openpyxl import load_workbook
    rows = [["날짜", "행사", "인원", "두 배"]] + [[f"4월 {n}일", f"행사{n}", 20 + n, f"=C{n + 1}*2"] for n in range(1, 9)]
    a = _table(tmp_path, "1.xlsx", rows)
    more = [*rows[:4], [], *rows[4:]]
    b = _table(tmp_path, "2.xlsx", [[f"=C{n}*2" if str(v).startswith("=") else 99 if v == 26 else v for v in row] for n, row in enumerate(more, 1)])
    assert facts.changes(a, b) == [{"spot": "0!A5", "was": None, "before": "", "after": "5행 빈 줄"}, {"spot": "0!C8", "was": "0!C7", "before": "26", "after": "99"},
                                   {"spot": "0!D8", "was": "0!D7", "before": "=C7*2", "after": "=C8*2", "revertable": False}]
    assert [(c["spot"], c["was"], c["before"], c["after"]) for c in facts.changes(b, a)][0] == (None, "0!A5", "5행 빈 줄", "")
    edit.apply(b, tmp_path / "3.xlsx", [{"spot": "0!C8", "was": "0!C7", "before": "99", "after": "26", "restore": a}])
    assert [c.value for c in load_workbook(tmp_path / "3.xlsx").active[8]][:3] == ["4월 6일", "행사6", 26]
    # 앞에 번호가 있어 넣은 줄 뒤의 번호가 모두 바뀌어도 같은 줄을 찾는다
    list_ = lambda names: [["번호", "이름", "점수"], *([n, name, name * 2] for n, name in enumerate(names, 1))]
    c, d = _table(tmp_path, "4.xlsx", list_("가나다라")), _table(tmp_path, "5.xlsx", list_("가하나다라"))
    assert [(x["spot"], x["was"], x["before"], x["after"]) for x in facts.changes(c, d)] == [
        ("0!A3", None, "", "3행 2 · 하 · 하하"), ("0!A4", "0!A3", "2", "3"), ("0!A5", "0!A4", "3", "4"), ("0!A6", "0!A5", "4", "5")]


def test_sorting_rows_changes_no_fact(tmp_path):
    rows = [["이름", "점수"], ["가", 27], ["나", 45], ["다", 31], ["라", 18]]
    a, b = _table(tmp_path, "a.xlsx", rows), _table(tmp_path, "b.xlsx", rows[:1] + sorted(rows[1:], key=lambda r: r[1]))
    assert facts.changes(a, b) == [{"spot": None, "was": None, "before": "이전 버전의 줄 차례", "after": "줄 2개의 자리가 바뀜"}]
    assert facts.differ(a, b, {}, {"통신문": "참가 학생 27명"}) == []
    # 번호 열만 그대로 두고 세운 줄은 이름으로 찾아 번호만 바뀐 것으로 본다
    c, d = ([[n, *row] for n, row in enumerate(r)] for r in (rows, rows[:1] + sorted(rows[1:], key=lambda r: r[1])))
    assert {(x["was"], x["spot"], x["before"], x["after"]) for x in facts.changes(_table(tmp_path, "d.xlsx", c), _table(tmp_path, "e.xlsx", d))} == {("0!A2", "0!A3", "1", "2"), ("0!A3", "0!A5", "2", "4"), ("0!A5", "0!A2", "4", "1")}
    assert facts.changes(a, _table(tmp_path, "c.xlsx", [["이름", "점수"], ["바", 1], ["사", 2], ["아", 3], ["자", 4]]))[0] == {"spot": "0!A2", "was": "0!A2", "before": "가", "after": "바"}


def test_attendance_rows_are_matched_by_what_sets_them_apart(tmp_path):
    """한 명을 빼고 번호를 다시 매기면 줄마다 번호와 O가 같아도 다른 학생의 줄이다. 남의 출석을 되돌려 넣지 않는다."""
    marks = ["OOOO", "OXOO", "OOOX", "OOXO", "XOOO"]
    table = lambda who: [["번호", "이름", *"월화수목"], *([n, f"학생{k}", *marks[k]] for n, k in enumerate(who, 1))]
    a, b = _table(tmp_path, "a.xlsx", table([0, 1, 2, 3, 4])), _table(tmp_path, "b.xlsx", table([0, 2, 3, 4]))
    assert [(c["was"], c["spot"], c["before"], c["after"]) for c in facts.changes(a, b)] == [
        ("0!A4", "0!A3", "3", "2"), ("0!A3", None, "3행 2 · 학생1 · O · X · O · O", ""), ("0!A5", "0!A4", "4", "3"), ("0!A6", "0!A5", "5", "4")]
    # 번호 말고는 똑같은 줄이 이어져도 제자리에서 고친 칸은 그 칸만 바뀐 곳이다
    same = [["번호", "월", "화"], *([n, "O", "O"] for n in range(1, 7))]
    c, d = _table(tmp_path, "c.xlsx", same), _table(tmp_path, "d.xlsx", [[*row[:2], "X"] if row[0] == 3 else row for row in same])
    assert facts.changes(c, d) == [{"spot": "0!C4", "was": "0!C4", "before": "O", "after": "X"}]


def test_a_new_column_leaves_nothing_to_put_back_one_by_one(tmp_path):
    """열이 밀리면 같은 자리의 앞 판 값은 다른 항목이다. 줄까지 넣거나 세웠어도 하나씩 되돌리지 않게 한다."""
    rows = [["이름", "인원", "버스"], ["가반", 27, 2], ["나반", 31, 3], ["다반", 25, 1]]
    a = _table(tmp_path, "a.xlsx", rows)
    for n, made in enumerate(([rows[0], *rows[1:]], [rows[0], ["라반", 22, 4], *rows[1:]], [rows[0], *rows[:0:-1]])):
        b = _table(tmp_path, f"b{n}.xlsx", [[row[0], "담임", *row[1:]] for row in made])
        changes = facts.changes(a, b)
        assert changes and not [c for c in changes if c["spot"] and c["was"]], changes
    # 끝에 넣은 열은 아무것도 밀지 않는다
    last = facts.changes(a, _table(tmp_path, "c.xlsx", [[*row, "새"] if n != 1 else [row[0], 30, row[2], "새"] for n, row in enumerate(rows)]))
    assert ("0!B2", "0!B2", "27", "30") in [(c["was"], c["spot"], c["before"], c["after"]) for c in last]


def test_one_of_two_equal_facts_changed(tmp_path, monkeypatch):
    docs = {"1.hwpx": {"0": "참가 학생 45명", "1": "버스 탑승 인원 45명"}, "2.hwpx": {"0": "참가 학생 42명", "1": "버스 탑승 인원 45명"}}
    monkeypatch.setattr(facts, "look", docs.__getitem__)
    said = {"통신문": "2학년 학생 45명이 참가합니다.", "버스": "버스 탑승 인원 45명", "고친 것": "학생 42명"}
    assert facts.differ("1.hwpx", "2.hwpx", {}, said) == [{"kind": "인원", "mine": "42명", "theirs": "45명", "names": ["통신문"]}]


def test_changed_numbers_are_shown_with_the_commas_of_the_cell(tmp_path):
    from openpyxl import Workbook
    def book(name, value, style):
        made = Workbook()
        made.active.append(["금액", value, 7])
        made.active["B1"].number_format = style
        made.save(tmp_path / name)
        return str(tmp_path / name)
    old = book("a.xlsx", 15000, "#,##0")
    assert [(c["before"], c["after"]) for c in facts.changes(old, book("b.xlsx", 16500, "#,##0"))] == [("15,000", "16,500")]
    assert facts.changes(old, book("c.xlsx", 15000, "General")) == []


def test_long_decimals_are_told_as_the_cell_shows_them(tmp_path):
    """나눗셈의 긴 소수는 미리보기에 보이는 대로 적고, 보이는 글로는 같으면 온 값을 적는다."""
    from openpyxl import Workbook

    def book(name, total):
        made = Workbook(); made.active.append([total, "=A1/22"]); made.active["B1"].number_format = "#,##0"
        made.save(tmp_path / name); return str(tmp_path / name)
    a, b, c = book("a.xlsx", 869000), book("b.xlsx", 919000), book("c.xlsx", 919001)
    told = lambda old, new: next((x["before"], x["after"]) for x in facts.changes(old, new) if x["spot"] == "0!B1")
    assert told(a, b) == ("39,500", "41,773")
    assert told(b, c)[0] != told(b, c)[1]


def test_changes_are_told_as_the_cell_shows_them(tmp_path):
    """비율과 요일도 미리보기에 보이는 대로 적는다. 고치는 칸의 글은 줄이지 않는다."""
    from openpyxl import Workbook

    import sheets

    def book(name, rate, day, clock):
        made = Workbook(); made.active.append([rate, day, clock])
        for ref, style in (("A1", "0.0%"), ("B1", "aaaa"), ("C1", "[$-412]AM/PM h:mm")):
            made.active[ref].number_format = style
        made.save(tmp_path / name); return str(tmp_path / name)
    a, b = book("a.xlsx", 17 / 26, 46486, 0.4), book("b.xlsx", 18 / 26, 46487, 14.5 / 24)
    assert [(c["before"], c["after"]) for c in facts.changes(a, b)] == [("65.4%", "69.2%"), ("금요일", "토요일"), ("오전 9:36", "오후 2:30")]
    assert sheets.read(open(a, "rb").read())["0!A1"] == "65.3846153846%"
