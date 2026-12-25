"""엑셀과 발표 자료를 새로 만들 때 엑셀이 열지 못할 파일이나 화면을 넘는 장이 나오지 않는지 본다. 자료는 모두 가상이다."""
import datetime as dt
import io

import pytest
from openpyxl import Workbook, load_workbook
from openpyxl.worksheet.table import Table

import cells
import office
import tables


@pytest.fixture
def results(tmp_path, monkeypatch):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir()
    return tmp_path / "결과"


def sheet(name="s", **given):
    return office.Sheet(**{"name": name, "header": ["항목", "값"], "rows": [["가", 1]]} | given)


@pytest.mark.parametrize("names", [["가" * 32], ["1/2반"], ["1반", "1반"], ["a", "A"], [" "]])
def test_엑셀이_받지_않는_시트_이름은_만들기_전에_거절한다(results, names):
    with pytest.raises(ValueError, match="시트 이름은 31자까지"):
        office.sheet_build("a.xlsx", [sheet(name) for name in names])
    assert not list(results.iterdir())


@pytest.mark.parametrize("formula, why", [
    ("=SUM(B2:B3", "수식"), ("=합계(B2:B3)", "합계"), ("=IF(B2>1;1;2)", "수식"), ("=== 끝 ===", "수식"), ("=SUM(없는시트!A1:A2)", "없는시트"), ("='3 반'!A1", "3 반"), ("=CEILING(B2,10)", "CEILING.*ROUNDUP")])
def test_엑셀이_읽지_못할_수식은_까닭을_알리고_거절한다(results, formula, why):
    with pytest.raises(ValueError, match=why):
        office.sheet_build("a.xlsx", [sheet(rows=[["가", formula]])])
    office.sheet_build("a.xlsx", [sheet()])
    with pytest.raises(ValueError, match=why):
        office.sheet_edit("a.xlsx", "s", {"C2": formula})


def test_앱이_계산하는_함수는_모두_쓰고_새_함수에는_엑셀의_표시를_붙인다(results):
    office.sheet_build("a.xlsx", [sheet("1반"), sheet(rows=[["가", "=TRIM(\"MAXIFS(\")"], ["나", "=MAXIFS(B2:B3,A2:A3,\"가\")"], ["다", "=1반!B2&'1반'!B2&\"1반!\""], ["라", "=stdev.s(B2:B3)"]])])
    made = load_workbook(results / "a.xlsx")["s"]
    assert [made[f"B{n}"].value for n in range(2, 6)] == ["=TRIM(\"MAXIFS(\")", "=_xlfn.MAXIFS(B2:B3,A2:A3,\"가\")", "='1반'!B2&'1반'!B2&\"1반!\"", "=_xlfn.stdev.s(B2:B3)"]


def test_시트_이름은_괄호나_점이_들어도_고치지_않고_부른다(results):
    names = ["Sheet1 (2)", "3월 A(1)", 'a"b', "2026.3", "1반", "2반"]
    asked = {"='Sheet1 (2)'!B2": None, "=SUM('3월 A(1)'!B2:B3)": None, "=IF('a\"b'!B1=\"x\",\" \",'a\"b'!B2)": None, "=1반!B2/2반!B2": "='1반'!B2/'2반'!B2", "=2026.3!B2": "='2026.3'!B2", "=IFERROR(B2/0,#N/A)": None, "=SUM('1반'!B2:'1반'!B3)": None, "=SUM('1반'!B2:1반!B3)": "=SUM('1반'!B2:'1반'!B3)"}
    office.sheet_build("a.xlsx", [*map(sheet, names), sheet(rows=[["가", formula] for formula in asked])])
    made = load_workbook(results / "a.xlsx")["s"]
    assert [made[f"B{n}"].value for n in range(2, 2 + len(asked))] == [want or formula for formula, want in asked.items()]
    office.sheet_edit("a.xlsx", "s", {"D2:D3": "='Sheet1 (2)'!B2*2"})
    for formula, why in (("=B2/없는!B1", "없는"), ("=SUM(1반:2반!B2)", "여러 시트"), ("=SUM('1반:2반'!B2)", "여러 시트"), ("=SUM('1반':'2반'!B2)", "쓸 수 없는 수식")):
        with pytest.raises(ValueError, match=why):
            office.sheet_edit("a.xlsx", "s", {"D2": formula})


def test_합친_칸의_값은_줄_세운_새_시트의_줄마다_적는다(tmp_path):
    import privacy
    made = Workbook()
    for row in (["반", "이름", "점수"], ["1반", "가", 90], [None, "나", 70], ["2반", "다", 80], [None, "라", 85]):
        made.active.append(row)
    made.active.merge_cells("A2:A3")
    made.active.merge_cells("A4:A5")
    made.active["D1"], made.active["D2"], made.active["D2"].number_format = "제출", dt.datetime(2026, 3, 2), "yyyy-mm-dd"
    made.active.merge_cells("D2:D5")
    made.save(tmp_path / "표.xlsx")
    tables.run(str(privacy.Book(tmp_path / "book.json").path), False, str(tmp_path / "표.xlsx"), {"do": "sort", "sheet": "Sheet", "header_row": 1, "columns": ["점수"], "descending": True, "to_sheet": "성적순"})
    sorted_sheet = load_workbook(tmp_path / "표.xlsx")["성적순"]
    assert [sorted_sheet[f"D{row}"].value for row in range(2, 6)] == [dt.datetime(2026, 3, 2)] * 4
    assert [tuple(cell.value for cell in row) for row in sorted_sheet.iter_rows(min_row=2, max_col=3)] == [("1반", "가", 90), ("2반", "라", 85), ("2반", "다", 80), ("1반", "나", 70)]


def test_마지막_줄이_합계일_때만_굵게_한다(results):
    office.sheet_build("a.xlsx", [sheet("부서", rows=[["교무부", 1], ["총무부", 2]]), sheet("합", rows=[["가", 1], ["합 계", 1]])])
    book = load_workbook(results / "a.xlsx")
    assert (book["부서"]["A3"].font.bold, book["합"]["A3"].font.bold) == (False, True)


def test_엑셀_표의_머리_칸을_바꾸면_표의_열_이름도_바꾼다():
    book = Workbook()
    for row in (["이름", "점수"], ["가", 1]):
        book.active.append(row)
    book.active.add_table(Table(displayName="표1", ref="A1:B2"))
    out = io.BytesIO()
    book.save(out)
    made = load_workbook(io.BytesIO(cells.patch(out.getvalue(), {"Sheet": {"B1": 2026, "B2": 3}})))["Sheet"]
    assert ([c.name for c in made.tables["표1"].tableColumns], made["B1"].value, made["B2"].value) == (["이름", "2026"], "2026", 3)
    for bad in ("이름", None, "=A2"):  # 같은 이름이나 빈 이름, 수식이면 엑셀이 파일을 고치겠다고 한다
        with pytest.raises(cells.EditError, match="표의 머리 칸"):
            cells.patch(out.getvalue(), {"Sheet": {"B1": bad}})
    swapped = load_workbook(io.BytesIO(cells.patch(out.getvalue(), {"Sheet": {"A1": "점수", "B1": "이름"}})))["Sheet"]
    assert [c.name for c in swapped.tables["표1"].tableColumns] == ["점수", "이름"]
    book.active["D2"] = "=SUM(표1[점수])"
    out = io.BytesIO()
    book.save(out)
    with pytest.raises(cells.EditError, match="수식"):
        cells.patch(out.getvalue(), {"Sheet": {"B1": "중간고사"}})


def test_새_시트에_줄_세워도_보이는_모양이_남고_숨긴_줄을_알린다(tmp_path):
    book = Workbook()
    page = book.active
    page.title = "명단"
    page.append(["번호", "날짜", "비율", "금액", "시각", "글", "두 배"])
    for n in (3, 1, 2):
        page.append([n, dt.datetime(2026, 5, n), n / 4, 1234567.5 * n, dt.time(10, 30), "=글", f"=D{page.max_row + 1}*2"])
    page["F2"].data_type = page["F3"].data_type = page["F4"].data_type = "s"
    styles = {"A": "000", "B": "yyyy-mm-dd", "C": "0.0%", "D": "#,##0", "E": "hh:mm", "G": "#,##0"}
    for column, style in styles.items():
        for n in (2, 3, 4):
            page[f"{column}{n}"].number_format = style
    page.row_dimensions[3].hidden = True
    page.column_dimensions["D"].width, page.column_dimensions["C"].hidden = 20, True
    file = tmp_path / "a.xlsx"
    book.save(file)
    told = tables.run(str(tmp_path / "없음.json"), False, str(file), {"do": "sort", "sheet": "명단", "header_row": 1, "columns": ["번호"], "to_sheet": "번호순"})
    made = load_workbook(file)["번호순"]
    assert "숨긴 1줄" in told
    assert [c.value for c in made[2]] == [1, dt.datetime(2026, 5, 1), 0.25, 1234567.5, dt.time(10, 30), "=글", 2469135]
    assert made["F2"].data_type == "s" and {c: made[f"{c}2"].number_format for c in styles} == styles
    assert (made.column_dimensions["D"].width, made.column_dimensions["C"].hidden) == (20, True)


def deck_boxes(file):
    """장마다 글상자와 표의 (위, 접힌 줄까지 센 아래)를 인치로."""
    from pptx import Presentation
    out = []
    for slide in list(Presentation(str(file)).slides)[1:]:
        boxes = []
        for shape in slide.shapes:
            top = shape.top / 914400
            if shape.has_table:
                wide = [column.width / 12700 - 14.4 for column in shape.table.columns]
                height = sum(max(row.height / 12700, *(folded(cell.text_frame, wide[c]) + 7.2 for c, cell in enumerate(row.cells))) for row in shape.table.rows)
            elif shape.text_frame.text:
                height = folded(shape.text_frame, shape.width / 12700 - 14.4 - 27) + 7.2
            else:
                continue
            boxes.append((top, top + height / 72))
        out.append(boxes)
    return out


def folded(frame, width):
    total = 0
    for paragraph in frame.paragraphs:
        size = paragraph.runs[0].font.size.pt if paragraph.runs else 18
        total += -(-sum(1 if ord(ch) > 0x2E7F else .5 for ch in paragraph.text) * size // width) * size * 1.33 + (paragraph.space_after.pt if paragraph.space_after else 0)
    return total


def test_긴_글도_화면_안에_들어가고_표와_겹치지_않는다(results):
    long, cell = "가" * 60, "나" * 40
    office.slides_build("a.pptx", "가" * 60, "나" * 80, [
        office.Slide(title="가" * 30, bullets=[long] * 6), office.Slide(title="표", bullets=[long] * 2, table=[["항목", "내용"], ["가", cell], ["나", cell]]), office.Slide(title="짧다", bullets=["하나"])])
    for boxes in deck_boxes(results / "a.pptx"):
        body = boxes[1:]
        assert body[-1][1] <= 7.5 and all(a[1] <= b[0] + .05 for a, b in zip(body, body[1:])), boxes
    from pptx import Presentation
    slides = Presentation(str(results / "a.pptx")).slides
    assert slides[0].shapes[2].text_frame.word_wrap and slides[3].shapes[2].text_frame.paragraphs[0].runs[0].font.size.pt == 32
    for bad in (dict(bullets=["하나"], table=[["가"], ["나" * 1500]]), dict(bullets=[long] * 3, table=[["가"]] * 7)):
        with pytest.raises(ValueError, match="2장.*나누"):
            office.slides_build("b.pptx", "t", "s", [office.Slide(title="t", **bad)])
    with pytest.raises(ValueError, match="표지 제목"):
        office.slides_build("b.pptx", "가" * 200, "s", [])


def test_발표_자료의_똑바른_줄도_미리보기에_보인다():
    from pptx import Presentation
    from pptx.enum.shapes import MSO_CONNECTOR

    import slides
    deck, out = Presentation(), io.BytesIO()
    deck.slides.add_slide(deck.slide_layouts[6]).shapes.add_connector(MSO_CONNECTOR.STRAIGHT, 914400, 914400, 4572000, 914400)
    deck.save(out)
    assert "height:0.0px;min-width:1px;min-height:1px;" in slides.render(out.getvalue())


def test_가린_표시로_적은_시트_이름은_돌아오는_꼴을_알려_준다(results):
    with pytest.raises(ValueError, match="〔학생1〕"):
        office.sheet_build("a.xlsx", [sheet("[학생1]")])
