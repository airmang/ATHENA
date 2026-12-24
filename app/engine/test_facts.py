"""문서 사이에 같은 사실을 견주는 시험. 자료는 모두 가상이다."""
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
