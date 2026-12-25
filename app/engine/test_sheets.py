"""엑셀 칸을 바로 고칠 때 날짜, 시각, 퍼센트가 그대로 남는지 본다. 자료는 모두 가상이다."""
import datetime as dt

import pytest
from openpyxl import Workbook, load_workbook

import edit
import office
import sheets


@pytest.fixture
def book(tmp_path):
    made = Workbook()
    made.active.append([dt.date(2027, 4, 1), dt.time(10, 0), dt.datetime(2027, 4, 1, 9, 30), 0.2, 0.7000000000000001, 1000, None, None, "끝"])
    for ref, style in (("D1", "0%"), ("G1", "yyyy-mm-dd"), ("F1", '0"%"')):
        made.active[ref].number_format = style
    made.save(tmp_path / "1.xlsx")
    return tmp_path / "1.xlsx"


def test_cells_are_shown_the_way_a_teacher_writes_them(book):
    assert [sheets.read(book.read_bytes())[f"0!{c}1"] for c in "ABCDEF"] == ["2027-04-01", "10:00", "2027-04-01 09:30", "20%", "0.7", "1000"]


@pytest.mark.parametrize("ref, text, value", [
    ("A1", "2027-04-09", dt.datetime(2027, 4, 9)), ("A1", "2027. 4. 9.", dt.datetime(2027, 4, 9)), ("A1", "4/9", dt.datetime(2027, 4, 9)), ("A1", "4월 9일", dt.datetime(2027, 4, 9)),
    ("A1", "2027-04-09 00:00:00", dt.datetime(2027, 4, 9)), ("B1", "11:00", dt.time(11)), ("C1", "2027-04-02 10:30", dt.datetime(2027, 4, 2, 10, 30)), ("C1", "10:30", dt.datetime(2027, 4, 1, 10, 30)), ("G1", "2027-05-01", dt.datetime(2027, 5, 1)),
    ("D1", "25", 0.25), ("D1", "25%", 0.25), ("D1", "0.25", 0.25), ("F1", "1,500원", 1500), ("F1", "25", 25), ("H1", "1,500원", "1,500원"), ("H1", " 들여 쓴 글", " 들여 쓴 글"), ("A1", "4월 중", "4월 중"), ("B1", "10:00 ~ 12:00", "10:00 ~ 12:00")])
def test_direct_edits_keep_the_kind_of_the_cell(book, tmp_path, ref, text, value):
    edit.quick(book, tmp_path / "2.xlsx", f"0!{ref}", "replace", text)
    assert load_workbook(tmp_path / "2.xlsx").active[ref].value == value


def test_a_day_that_does_not_exist_is_refused(book, tmp_path):
    with pytest.raises(edit.EditError, match="없는 날짜"):
        edit.quick(book, tmp_path / "2.xlsx", "0!A1", "replace", "2/30")


def test_ai_edits_keep_dates_too(book, tmp_path, monkeypatch):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir()
    (tmp_path / "결과" / "표.xlsx").write_bytes(book.read_bytes())
    office.sheet_edit("표.xlsx", "Sheet", {"A1": "2027-04-09", "B1": "11:00"})
    made = load_workbook(tmp_path / "결과" / "표.xlsx").active
    assert (made["A1"].value, made["B1"].value) == (dt.datetime(2027, 4, 9), dt.time(11))


@pytest.mark.parametrize("ref, style, text", [("B1", None, "3-1"), ("B1", None, "1/2"), ("B1", None, "10:30까지"), ("H1", "h:mm", "3-1"), ("A1", None, "10:30"), ("A1", None, "3-1반"), ("H1", None, "3-1"), ("H1", None, "1/2"), ("I1", None, "3-1"), ("F1", None, "1/2")])
def test_words_that_only_look_like_a_day_stay_words(book, tmp_path, ref, style, text):
    """시각만 보이는 칸에 적은 3-1은 날짜로 바꾸면 0:00으로 보여 적은 글이 사라진다. 날짜만 보이는 칸의 시각도 그렇다."""
    if style:
        made = load_workbook(book)
        made.active[ref].number_format = style
        made.save(book)
    edit.quick(book, tmp_path / "2.xlsx", f"0!{ref}", "replace", text)
    assert load_workbook(tmp_path / "2.xlsx").active[ref].value == text


def test_결시처럼_수가_아닌_글이던_칸에_적은_점수는_합계에_든다(tmp_path):
    made = Workbook()
    made.active.append(["결시", "20301", "미정", "1,500원", "1조"])
    made.active["C1"].number_format = "yyyy-mm-dd"
    made.save(tmp_path / "1.xlsx")
    edit.apply(tmp_path / "1.xlsx", tmp_path / "2.xlsx", [{"spot": f"0!{ref}", "before": before, "after": after} for ref, before, after in
                                                        (("A1", "결시", "85"), ("B1", "20301", "20302"), ("C1", "미정", "2027-04-09"), ("D1", "1,500원", "1,600원"), ("E1", "1조", "010-1234-5678"))])
    assert [cell.value for cell in load_workbook(tmp_path / "2.xlsx").active[1]] == [85, "20302", dt.datetime(2027, 4, 9), "1,600원", "010-1234-5678"]


def test_날짜를_계산한_칸은_날짜로_보인다(tmp_path, monkeypatch):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir()
    office.sheet_build("일정.xlsx", [office.Sheet(name="일정", header=["날", "앞", "뒤", "사이"], rows=[["=DATE(2027,3,2)", "=A2-7", "=EDATE(A2,1)", "=A2-B2"]])])
    office.sheet_edit("일정.xlsx", "일정", {"A3": "=A2+1", "B3": "=WORKDAY(A2,5)", "C3": "=YEAR(A2)", "D3": "=A2+TIME(10,30,0)", "A4": 5})
    sheet = load_workbook(tmp_path / "결과" / "일정.xlsx").active
    assert [[cell.number_format for cell in row] for row in sheet["A2:D3"]] == [["yyyy-mm-dd"] * 3 + ["General"], ["yyyy-mm-dd"] * 2 + ["General", "yyyy-mm-dd hh:mm"]]
    assert sheet["A3"].value == "=A2+1" and sheet["A4"].value == 5
    assert office.sheet_read("일정.xlsx")["일정"]["계산값"] == {"A2": "2027-03-02", "B2": "2027-02-23", "C2": "2027-04-02", "D2": 7, "A3": "2027-03-03", "B3": "2027-03-09", "C3": 2027, "D3": "2027-03-02 10:30"}


def test_새_엑셀에_글로_준_비율은_수로_들어가고_확장자가_없는_이름은_붙여_준다(tmp_path, monkeypatch):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir()
    office.sheet_build("설문", [office.Sheet(name="집계", header=["답", "비율"], rows=[["만족", "20%"], ["보통", "79.5%"], ["합계", "=SUM(B2:B3)"]])])
    cells = load_workbook(tmp_path / "결과" / "설문.xlsx").active
    assert [(cells[ref].value, cells[ref].number_format) for ref in ("B2", "B3")] == [(0.2, "0%"), (0.795, "0.00%")]
    with pytest.raises(ValueError, match=".xlsx 파일만"):
        office.sheet_read("설문.hwpx")


def test_엑셀이_날짜로_보이지_못하는_옛날과_0으로_시작하는_비율은_글로_둔다(tmp_path, monkeypatch):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir()
    office.sheet_build("연표.xlsx", [office.Sheet(name="연표", header=["일", "날"], rows=[["갑오개혁", "1894-07-27"], ["05%", "1945-08-15"]])])
    sheet = load_workbook(tmp_path / "결과" / "연표.xlsx").active
    assert [sheet[ref].value for ref in ("B2", "A3", "B3")] == ["1894-07-27", "05%", dt.datetime(1945, 8, 15)]


def test_long_text_stops_before_the_next_value(tmp_path):
    """긴 글은 옆 빈칸 위로 넘치되 다음 값 앞에서 멈춘다. 오른쪽 맞춤은 왼쪽으로 넘치고, 선택 영역의 가운데로 한 글은 그 칸들의 가운데에 선다."""
    from openpyxl.styles import Alignment
    made = Workbook()
    sheet, long = made.active, "※ 안내 " * 20
    for row in ([long, None, None, "담당: 학년부"], [None, "값", None, long], [long, None, None, None], ["제목", None, None, None]):
        sheet.append(row)
    sheet["D2"].alignment = Alignment(horizontal="right")
    for ref in ("A4", "B4", "C4"):
        sheet[ref].alignment = Alignment(horizontal="centerContinuous")
    made.save(tmp_path / "1.xlsx")
    page = sheets.render((tmp_path / "1.xlsx").read_bytes())
    column = 65  # 모양을 정하지 않은 열의 너비
    assert f'<div class="r" style="margin-right:-{column * 2}px;padding-right:{column * 2}px">{long}</div>' in page
    assert f'<div class="r" style="margin-left:-{column}px">{long}</div>' in page
    assert f'<div class="r" style="margin-right:-{column * 2}px">제목</div>' in page
    assert page.count(f'text-align:left;vertical-align:bottom;">{long}</td>') == 1  # 옆에 값이 없으면 끝까지 넘친다


def test_a_date_formula_is_shown_as_a_date(tmp_path, monkeypatch):
    """=DATE나 =B2-7을 넣은 칸은 엑셀에서 46448이 아니라 날짜로 보인다. 날짜 사이의 날수나 정해 둔 표시 형식은 그대로다."""
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir()
    office.sheet_build("일정.xlsx", [office.Sheet(name="일정", header=["행사", "날짜", "계산"], rows=[["개학", "=DATE(2027,3,2)", "=B2-7"], ["총회", "2027-03-18", "=B3-7"], ["시험", "=EDATE(B2,1)", "=B4-B2"], ["없는 날", "2027-02-30", "=1/3"]])])
    office.sheet_edit("일정.xlsx", "일정", {"D2": "=WORKDAY(B2,5)", "D3": "=B3+0.5", "D4": "=YEAR(B2)"})
    file = tmp_path / "결과" / "일정.xlsx"
    shown = {ref: cell.get("shown", cell["text"]) for ref, cell in sheets.snapshot(file.read_bytes())["일정"].items()}
    assert {ref: shown[ref] for ref in ("B2", "C2", "B3", "C3", "B4", "C4", "B5", "D2", "D3", "D4")} == {
        "B2": "2027-03-02", "C2": "2027-02-23", "B3": "2027-03-18", "C3": "2027-03-11", "B4": "2027-04-02", "C4": "31", "B5": "2027-02-30", "D2": "2027-03-09", "D3": "2027-03-18 12:00", "D4": "2027"}
    assert load_workbook(file).active["B2"].value == "=DATE(2027,3,2)"
