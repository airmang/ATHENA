"""엑셀 칸의 시간, 날짜, 수를 읽고 고치고 줄 세울 때 엑셀에 보이는 값과 같은지 본다. 자료는 모두 가상이다."""
import base64
import io
from datetime import datetime, time, timedelta

import pytest
from openpyxl import Workbook, load_workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.drawing.image import Image
from openpyxl.drawing.spreadsheet_drawing import AnchorMarker, TwoCellAnchor

import edit
import office
import privacy
import sheets
import tables
import tool

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


@pytest.fixture
def results(tmp_path, monkeypatch):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir()
    return tmp_path / "결과"


def save(file, rows, **looks):
    book = Workbook()
    book.active.title = "표"
    for row in rows:
        book.active.append(row)
    for ref, look in looks.items():
        book.active[ref].number_format = look
    book.save(file)


def test_누적_시간은_24시간을_넘어도_시간으로_보이고_고쳐진다(results, tmp_path):
    file, made = results / "봉사.xlsx", tmp_path / "고침.xlsx"
    save(file, [["누적"], [timedelta(hours=26, minutes=30)], [timedelta(hours=3)], [None], [timedelta(minutes=45, seconds=5)]], **{f"A{n}": "[h]:mm" for n in range(2, 6)})
    assert list(sheets.read(file.read_bytes()).values()) == ["누적", "26:30", "3:00", "", "0:45:05"]
    assert "2 | 26:30" in office.file_read("결과", "봉사.xlsx")["text"] and office.sheet_read("봉사.xlsx")["표"]["A2"] == "26:30"
    assert tool.rows(str(file))["sheets"]["표"][1] == ["26:30"]
    for ref, text, value in (("A2", "28:00", timedelta(hours=28)), ("A3", "2:30", timedelta(hours=2, minutes=30)), ("A4", "28:00", timedelta(hours=28)), ("A4", "0:20:10", timedelta(minutes=20, seconds=10))):
        edit.quick(file, made, "0!" + ref, "replace", text)
        cell = load_workbook(made).active[ref]
        assert (cell.value, cell.number_format) == (value, "[h]:mm")
        made.unlink()
    edit.quick(file, made, "0!A2", "replace", "미정")
    assert load_workbook(made).active["A2"].value == "미정"


def test_누적_시간은_긴_차례로_줄_세운다(results):
    file = results / "봉사.xlsx"
    save(file, [["이름", "누적"], ["가", timedelta(hours=26, minutes=30)], ["나", time(3)], ["다", timedelta(hours=100)], ["라", timedelta(minutes=45)], ["마", "미정"]], B2="[h]:mm", B4="[h]:mm", B5="[h]:mm")
    tables.run("", False, str(file), {"do": "sort", "sheet": "표", "header_row": 1, "columns": ["누적"], "descending": True})
    assert [cell.value for cell in load_workbook(file).active["A"]] == ["이름", "다", "가", "나", "라", "마"]


@pytest.mark.parametrize("look, was, text, value, shown", [
    ("General", 80, "100", 100, "General"), ("#,##0", 800000, "1,500,000", 1500000, "#,##0"), ("0%", 0.25, "30%", 0.3, "0%"),
    ("General", None, "100", 100, "General"), ("General", None, "1,500,000", 1500000, "#,##0"), ("General", None, "30%", 0.3, "0%"), ("General", None, "12.5%", 0.125, "0.00%"),
    ("[h]:mm", timedelta(hours=3), "28:00", timedelta(hours=28), "[h]:mm"), ("yyyy-mm-dd", None, "2026-05-20", datetime(2026, 5, 20), "yyyy-mm-dd"), ("h:mm", None, "9:30", time(9, 30), "h:mm")])
def test_AI가_글로_준_수와_날짜도_수와_날짜로_들어간다(results, look, was, text, value, shown):
    save(results / "a.xlsx", [["값"], [was]], A2=look)
    office.sheet_edit("a.xlsx", "표", {"A2": text})
    cell = load_workbook(results / "a.xlsx").active["A2"]
    assert (cell.value, cell.number_format) == (value, shown)


@pytest.mark.parametrize("look, was, text", [
    ("General", None, "01012345678"), ("General", None, "010-1234-5678"), ("General", None, "+821012345678"), ("General", None, "+82 10-1234-5678"), ("General", None, "001"), ("General", None, "110123456789"),
    ("General", None, "1-3"), ("General", None, "2026-05-20"), ("@", None, "20301"), ("General", "20301", "20302"), ("General", 3, "010"), ("General", None, "1,2"), ("General", None, "15명")])
def test_전화와_번호처럼_글인_것은_글로_남는다(results, look, was, text):
    save(results / "a.xlsx", [["값"], [was]], A2=look)
    office.sheet_edit("a.xlsx", "표", {"A2": text})
    cell = load_workbook(results / "a.xlsx").active["A2"]
    assert (cell.value, cell.data_type, cell.number_format) == (text, "s", look)


@pytest.mark.parametrize("look, was, text", [
    ("yyyy-mm-dd", None, "20301"), ("yyyy-mm-dd", None, "20100305"), ("h:mm", None, "15"), ("[h]:mm", None, "26"),
    ("General", 1012345678, "+821012345678"), ("General", 3, "1234567890123456")])
def test_날짜_칸에_적은_번호와_숫자_칸에_적은_긴_번호는_다른_값이_되지_않는다(results, look, was, text):
    test_전화와_번호처럼_글인_것은_글로_남는다(results, look, was, text)


def test_끝이_0인_소수는_적은_모양대로_보인다(results):
    save(results / "a.xlsx", [["값"], [None], [3]])
    office.sheet_edit("a.xlsx", "표", {"A2": "3.10", "A3": "12.50"})
    sheet = load_workbook(results / "a.xlsx").active
    assert [(sheet[ref].value, sheet[ref].number_format) for ref in ("A2", "A3")] == [(3.1, "0.00"), (12.5, "0.00")]


def test_아직_열지_않은_파일의_수식도_날짜와_시간으로_보인다(results):
    save(results / "일정.xlsx", [["마감", "걸린 시간", "누적", "빈 날짜", "수"], [datetime(2026, 5, 13), time(9), timedelta(hours=26, minutes=30)], [datetime(2026, 6, 8), time(15, 30), timedelta(hours=3)],
                              ["=MAX(A2:A3)", "=B3-B2", "=SUM(C2:C3)", "=MAX(D2:D3)", "=SUM(A2:A2)"]],
         A2="yyyy-mm-dd", A3="yyyy-mm-dd", A4="yyyy-mm-dd", B4="h:mm", C2="[h]:mm", C3="[h]:mm", C4="[h]:mm", D4="yyyy-mm-dd")
    assert "4 | 2026-06-08 | 06:30:00 | 29:30 | 0 | 46155" in office.file_read("결과", "일정.xlsx")["text"]
    assert office.sheet_read("일정.xlsx")["표"]["계산값"] == {"A4": "2026-06-08", "B4": "06:30", "C4": "29:30", "D4": 0, "E4": 46155}
    seen = sheets.snapshot((results / "일정.xlsx").read_bytes())["표"]
    assert [seen[ref]["text"] for ref in ("A4", "B4", "C4")] == ["2026-06-08", "06:30", "29:30"]


def picture(sheet, first, end=None, column=3, name="사진"):
    """first줄 안에, end가 있으면 그 줄까지 걸치게 그림을 얹는다."""
    image = Image(io.BytesIO(PNG))
    image.anchor = TwoCellAnchor(_from=AnchorMarker(column - 1, 1000, first - 1, 1000), to=AnchorMarker(column, 0, end or first, 0)) if name == "사진" else f"{'ABCDEFGH'[column - 1]}{first}"
    sheet.add_image(image)


def test_줄에_얹은_사진은_줄_세울_때_함께_옮긴다(results):
    def make(*pictures, chart=None):
        book = Workbook()
        book.active.title = "표"
        for row in (["이름", "점수", "사진"], ["가", 70], ["나", 90], ["다", 80]):
            book.active.append(row)
        for at in range(2, 5):
            book.active.row_dimensions[at].height = 40
        for one in pictures:
            picture(book.active, **one)
        if chart:
            bar = BarChart()
            bar.add_data(Reference(book.active, min_col=2, min_row=chart[0], max_row=chart[1]))
            book.active.add_chart(bar, "F2")
        book.save(results / "명렬표.xlsx")
        return results / "명렬표.xlsx"
    run = lambda file, **ask: tables.run(str(results / "없음.json"), False, str(file), {"do": "sort", "sheet": "표", "header_row": 1, "columns": ["점수"], "descending": True} | ask)
    tops = lambda file: [one.anchor._from.row + 1 for one in load_workbook(file)["표"]._images]

    file = make({"first": 2}, {"first": 3}, {"first": 4}, {"first": 4, "name": "한 칸 틀"})  # 읽으면 한 칸 틀이 맨 앞에 온다
    told = run(file)
    assert tops(file) == [3, 4, 2, 3] and "4개도 그 줄과 함께" in told  # 가 70, 나 90, 다 80
    assert [one.anchor.to.row for one in load_workbook(file)["표"]._images[1:]] == [4, 2, 3]
    assert "3개는 새 시트에 가져오지 않았습니다" in run(make({"first": 2}, {"first": 3}, {"first": 4}), to_sheet="점수순")

    file = make({"first": 2, "end": 3})  # 어느 학생의 사진인지 알 수 없다
    before = file.read_bytes()
    with pytest.raises(edit.EditError, match="2~3줄.*to_sheet"):
        run(file)
    assert file.read_bytes() == before
    file = make({"first": 1}, {"first": 7, "end": 9}, {"first": 2, "end": 3, "column": 6}, chart=(2, 4))  # 줄과 상관없는 로고, 도장, 표 옆의 그림과 모두를 그린 차트
    assert "2개는 제자리에" in run(file) and tops(file) == [1, 7, 2]
    with pytest.raises(edit.EditError, match="차트"):  # 한 학생만 그린 차트
        run(make(chart=(2, 2)))


def test_가려진_값으로_셈한_수식은_새_시트에_적지_않는다(results):
    book = privacy.Book(results / "book.json")
    for number in (20301, 20402, 20303):
        book.add(str(number), "학번", number=True)
    for born in ("2010-03-05", "2010-10-05", "2009-12-30"):
        book.add(born, "생년월일")
    book.save()
    rows = [(20301, "2010-03-05", 70), (20402, "2010-10-05", 90), (20303, "2009-12-30", 80)]
    def make(formula):
        save(results / "명단.xlsx", [["학번", "생년월일", "점수", "셈"]] + [[book.mask(str(a)), book.mask(b), c, formula.format(r=r)] for r, (a, b, c) in enumerate(rows, 2)], B2="yyyy-mm-dd", B3="yyyy-mm-dd", B4="yyyy-mm-dd")
        return results / "명단.xlsx"
    run = lambda file: tables.run(str(book.path), True, str(file), {"do": "sort", "sheet": "표", "header_row": 1, "columns": ["점수"], "to_sheet": "점수순"})
    for wrong in ('=IF(A{r}>=20400,"4반","3반")', "=LEFT(A{r},3)", "=MOD(A{r},100)", "=YEAR(B{r})"):
        file = make(wrong)
        before = file.read_bytes()
        with pytest.raises(edit.EditError, match="셈 열의 수식") as error:
            run(file)
        assert file.read_bytes() == before and not any(str(a) in str(error.value) for a, _, _ in rows)
    for right in ("=RANK(C{r},$C$2:$C$4)", "=A{r}", "=B{r}", '=A{r}&"번"', "=COUNTIF($A$2:$A$4,A{r})"):  # 가려진 값을 그대로 옮기거나 같은지만 보는 수식
        assert "점수순 시트를 새로" in run(make(right)), right


def test_꼴이_섞인_날짜도_날짜_차례로_줄_세운다(results):
    born = [datetime(2010, 10, 5), "2010. 3. 5.", "2009.12.30", "10년 1월 9일", "2010.11.02", "98.5.7."]
    def run(values):
        save(results / "생일.xlsx", [["번호", "생년월일"]] + [[n, value] for n, value in enumerate(values, 1)])
        told = tables.run(str(results / "없음.json"), False, str(results / "생일.xlsx"), {"do": "sort", "sheet": "표", "header_row": 1, "columns": ["생년월일"], "last_row": len(values) + 1})
        return told, [row[0].value for row in load_workbook(results / "생일.xlsx").active.iter_rows(min_row=2)]
    told, order = run(born)
    assert order == [6, 3, 4, 2, 1, 5] and "읽지 못해" not in told
    assert "'생년월일' 열의 1칸은 날짜로 읽지 못해" in run([*born, "모름", None])[0]
    assert run(["10반", "2반", "1.5점"])[1] == [3, 2, 1]


def test_옆_줄을_살짝_스친_사진과_로고는_걸친_것이_아니다(results):
    book = Workbook()
    book.active.title = "표"
    for row in (["이름", "점수", "사진"], ["가", 70], ["나", 90], ["다", 80]):
        book.active.append(row)
    for first, start, end, over in ((1, 0, 2, 9525), (2, 5000, 3, 9525), (3, 15 * 12700 - 9525, 4, 90000)):  # 머리 줄의 로고, 아래로 넘친 사진, 위로 넘친 사진
        image = Image(io.BytesIO(PNG))
        image.anchor = TwoCellAnchor(_from=AnchorMarker(2, 0, first - 1, start), to=AnchorMarker(2, 9525, end - 1, over))
        book.active.add_image(image)
    book.save(results / "명렬표.xlsx")
    told = tables.run(str(results / "없음.json"), False, str(results / "명렬표.xlsx"), {"do": "sort", "sheet": "표", "header_row": 1, "columns": ["점수"], "descending": True})
    assert "2개도 그 줄과 함께" in told and [one.anchor._from.row + 1 for one in load_workbook(results / "명렬표.xlsx")["표"]._images] == [1, 4, 3]  # 가는 4줄로, 다는 3줄로. 위로 스친 사진은 제 줄에 맞춘다. 윗줄에 두면 줄 높이가 다를 때 윗줄 학생의 칸을 덮는다


def test_글로_적은_낮_열두_시는_오후_한_시보다_앞이다(results):
    save(results / "신청.xlsx", [["번호", "낸 때"], [1, "2027. 3. 5. 오후 1:20"], [2, "2027. 3. 5. 오후 12:40"], [3, "2027. 3. 5. 오전 9:05"], [4, "2027. 3. 5. 오전 12:10"]])
    tables.run(str(results / "없음.json"), False, str(results / "신청.xlsx"), {"do": "sort", "sheet": "표", "header_row": 1, "columns": ["낸 때"]})
    assert [row[0].value for row in load_workbook(results / "신청.xlsx").active.iter_rows(min_row=2)] == [4, 3, 2, 1]


def test_숨긴_줄과_시트는_숨겼다고_알린다(results):
    book = Workbook()
    book.active.title = "명단"
    for row in (["이름"], ["하나"], ["전출"], ["둘"]):
        book.active.append(row)
    book.active.row_dimensions[3].hidden = True
    book.create_sheet("작년").append(["옛것"])
    book["작년"].sheet_state = "hidden"
    book.save(results / "명단.xlsx")
    text, found = office.file_read("결과", "명단.xlsx")["text"], office.sheet_read("명단.xlsx")
    assert "숨긴 줄 3(" in text and "숨긴 시트" in text
    assert found["명단"]["숨김"].startswith("숨긴 줄 3(") and found["작년"]["숨김"] == "숨긴 시트"
