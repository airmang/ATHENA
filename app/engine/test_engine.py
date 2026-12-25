"""합성 문서로 확인하는 회귀 시험. 실제 AI 결과가 아니므로 진척으로 세지 않는다."""
import hashlib
import io
import json
import re
import zipfile
from html import unescape
from pathlib import Path

import pytest
from hwpx import HwpxDocument
from PIL import Image

import cells
import edit
import spots


def test_스캔할_때_같은_OCR_인스턴스를_쓴다(monkeypatch):
    import sys
    from types import SimpleNamespace
    import scan

    # 모델 파일을 열지 않고 초기화 횟수만 확인한다.
    options = SimpleNamespace(KOREAN="ko", MOBILE="mobile", PPOCRV5="v5")
    monkeypatch.setitem(sys.modules, "rapidocr", SimpleNamespace(
        LangRec=options, ModelType=options, OCRVersion=options, RapidOCR=lambda **kwargs: object()))
    assert scan._reader() is scan._reader()
    scan._reader.cache_clear()


@pytest.fixture
def plan(tmp_path):
    doc = HwpxDocument.new()
    mixed = doc.add_paragraph("참가비 ")
    mixed.add_run("30,000", bold=True)
    mixed.add_run("원이며 5월까지 낸다.")
    doc.add_paragraph("앞\t뒤")
    table = doc.add_table(2, 2)
    table.cell(0, 0).text = "30명"
    table.cell(1, 1).text = "30명"
    path = tmp_path / "계획.hwpx"
    doc.save(str(path))
    return path


def find(path, text, nth=0):
    return [s for s, t in spots.read(path.read_bytes()).items() if t == text][nth]


def styles(path, spot):
    n, i = map(int, spot.split("."))
    doc = HwpxDocument.open(str(path))
    node = spots.paragraphs(doc.sections[n].element)[i]
    return [(r.get("charPrIDRef"), spots.own_text([r])) for r in node if r.tag.endswith("}run")]


def test_mixed_styles_stay_on_their_own_words(plan, tmp_path):
    spot = find(plan, "참가비 30,000원이며 5월까지 낸다.")
    before = styles(plan, spot)
    edit.apply(plan, tmp_path / "2.hwpx", [{"spot": spot, "before": "참가비 30,000원이며 5월까지 낸다.", "after": "참가비 35,000원이며 6월까지 낸다."}])
    after = styles(tmp_path / "2.hwpx", spot)
    assert [s for s, _ in before] == [s for s, _ in after]
    assert [t for _, t in after if t] == ["참가비 ", "35,000", "원이며 6월까지 낸다."]


def test_only_the_chosen_one_of_equal_cells_changes(plan, tmp_path):
    second = find(plan, "30명", 1)
    digest = hashlib.sha256(plan.read_bytes()).digest()
    edit.apply(plan, tmp_path / "2.hwpx", [{"spot": second, "before": "30명", "after": "28명"}])
    read = spots.read((tmp_path / "2.hwpx").read_bytes())
    assert read[second] == "28명" and read[find(plan, "30명")] == "30명"
    assert hashlib.sha256(plan.read_bytes()).digest() == digest


def test_tab_and_empty_cell(plan, tmp_path):
    read = spots.read(plan.read_bytes())
    cells = [s for s in read if s > find(plan, "30명") and not read[s]]
    edit.apply(plan, tmp_path / "2.hwpx", [
        {"spot": find(plan, "앞\t뒤"), "before": "앞\t뒤", "after": "앞\t끝"}, {"spot": cells[0], "before": "", "after": "채움"}])
    again = spots.read((tmp_path / "2.hwpx").read_bytes())
    assert "앞\t끝" in again.values() and again[cells[0]] == "채움"


@pytest.mark.parametrize("change", [{"before": "다른 글"}, {"spot": "9.9"}, {"after": "두\n줄"}])
def test_wrong_request_writes_nothing(plan, tmp_path, change):
    good = {"spot": find(plan, "30명"), "before": "30명", "after": "28명"}
    with pytest.raises(edit.EditError):
        edit.apply(plan, tmp_path / "2.hwpx", [good | change])
    assert [p.name for p in tmp_path.iterdir()] == [plan.name]


def test_바로_고치기는_선택한_곳만_새_파일에_쓴다(plan, tmp_path):
    spot, target = find(plan, "30명", 1), tmp_path / "2.hwpx"
    before = plan.read_bytes()
    result = edit.quick(plan, target, spot, "replace", "31명")
    assert result["changed"] == [{"spot": spot, "before": "30명", "after": "31명"}]
    assert spots.read(target.read_bytes()) == spots.read(before) | {spot: "31명"}
    made = target.read_bytes()
    for file in (plan, target):
        with pytest.raises(edit.EditError, match="원본이나 이미 있는 파일"):
            edit.quick(plan, file, spot, "add_row")
    assert plan.read_bytes() == before and target.read_bytes() == made


def test_저장하는_동안_원본이_바뀌면_임시_파일도_남기지_않는다(plan, tmp_path, monkeypatch):
    spot, save = find(plan, "30명"), HwpxDocument.save
    changed = HwpxDocument.new()
    changed.add_paragraph("다른 창에서 저장")
    changed.save(out := io.BytesIO())

    def save_both(document, *args, **kwargs):
        save(document, *args, **kwargs)
        plan.write_bytes(out.getvalue())

    monkeypatch.setattr(HwpxDocument, "save", save_both)
    with pytest.raises(edit.EditError, match="원본이 바뀌었습니다"):
        edit.quick(plan, tmp_path / "2.hwpx", spot, "add_row")
    assert list(tmp_path.iterdir()) == [plan] and plan.read_bytes() == out.getvalue()


@pytest.mark.parametrize("op, text, error", [
    ("replace", "앞\t뒤", "바뀐 내용이 없습니다"),
    ("add_row", "", "표 안의 칸을 선택해야 줄을 추가할 수 있습니다"),
    ("delete_row", "", "표 안의 칸을 선택해야 줄을 지울 수 있습니다"),
    ("unknown", "", "지원하지 않는"),
])
def test_바로_고치기_거절하면_사본이_남지_않는다(plan, tmp_path, op, text, error):
    with pytest.raises(edit.EditError, match=error):
        edit.quick(plan, tmp_path / "2.hwpx", find(plan, "앞\t뒤"), op, text)
    assert list(tmp_path.iterdir()) == [plan]


@pytest.mark.parametrize("text", ["참가비 30,000원이며 5월까지 낸다.", "30명"])
def test_바로_아래_문단은_같은_칸과_문단_모양을_쓴다(plan, tmp_path, text):
    target = tmp_path / "2.hwpx"
    spot = find(plan, text)
    before = spots.read(plan.read_bytes())
    edit.quick(plan, target, spot, "add_paragraph", "새 문단")
    nodes = edit._nodes(HwpxDocument.open(str(target)))
    new = nodes[find(target, "새 문단")]
    assert nodes[spot].getnext() is new
    assert new.get("paraPrIDRef") == nodes[spot].get("paraPrIDRef")
    assert new.get("styleIDRef") == nodes[spot].get("styleIDRef")
    assert styles(target, find(target, "새 문단")) == [(styles(plan, spot)[0][0], "새 문단")]
    assert [spots.own_text(node) for node in nodes.values() if node is not new] == list(before.values())


def test_문단_추가할_때_쪽_나눔은_복사하지_않는다(tmp_path):
    source, target = tmp_path / "1.hwpx", tmp_path / "2.hwpx"
    doc = HwpxDocument.new()
    doc.add_paragraph("새 쪽").element.set("pageBreak", "1")
    doc.save(str(source))
    spot = find(source, "새 쪽")
    edit.quick(source, target, spot, "add_paragraph", "이어지는 글")
    node = edit._nodes(HwpxDocument.open(str(target)))[spot]
    assert node.get("pageBreak") == "1" and node.getnext().get("pageBreak") == "0"


def test_일반_문단을_지우면_선택한_문단만_사라진다(tmp_path):
    source, target = tmp_path / "1.hwpx", tmp_path / "2.hwpx"
    doc = HwpxDocument.new()
    for text in ("앞", "지울 글", "뒤"):
        doc.add_paragraph(text)
    doc.save(str(source))
    before = source.read_bytes()
    spot = find(source, "지울 글")
    assert edit.quick(source, target, spot, "delete_paragraph") == {"changed": []}
    assert source.read_bytes() == before
    assert list(spots.read(target.read_bytes()).values()) == [t for s, t in spots.read(before).items() if s != spot]


def test_마지막_문단은_지울_수_없다(tmp_path):
    source, target = tmp_path / "1.hwpx", tmp_path / "2.hwpx"
    doc = HwpxDocument.new()
    doc.save(str(source))
    assert len(spots.read(source.read_bytes())) == 1
    with pytest.raises(edit.EditError, match="마지막 문단"):
        edit.quick(source, target, "0.0", "delete_paragraph")
    assert not target.exists()


def test_표_안과_표를_품은_문단은_지울_수_없다(plan, tmp_path):
    source, target = tmp_path / "2.hwpx", tmp_path / "3.hwpx"
    edit.quick(plan, source, find(plan, "30명"), "add_paragraph", "둘째 줄")
    nodes = edit._nodes(HwpxDocument.open(str(source)))
    outer = next(s for s, p in nodes.items() if p.find(".//{*}tbl") is not None)
    for spot in (outer, find(source, "둘째 줄")):
        with pytest.raises(edit.EditError, match="표"):
            edit.quick(source, target, spot, "delete_paragraph")
        assert not target.exists()


def test_그림을_품은_문단은_지울_수_없다(tmp_path):
    source, target = tmp_path / "1.hwpx", tmp_path / "2.hwpx"
    doc = HwpxDocument.new()
    doc.add_paragraph("설명")
    png = io.BytesIO()
    Image.new("RGB", (10, 10)).save(png, format="PNG")
    doc.add_picture(png.getvalue(), "png", width_mm=20)
    doc.save(str(source))
    nodes = edit._nodes(HwpxDocument.open(str(source)))
    spot = next(s for s, p in nodes.items() if p.find(".//{*}pic") is not None)
    with pytest.raises(edit.EditError, match="그림|개체"):
        edit.quick(source, target, spot, "delete_paragraph")
    assert not target.exists()


def test_바로_추가한_표_줄은_모양과_가로_병합만_이어받는다(tmp_path):
    source, target, back = (tmp_path / f"{n}.hwpx" for n in range(3))
    document = HwpxDocument.new()
    table = document.add_table(2, 3)
    table.merge_cells(0, 0, 0, 1)
    table.set_cell_text(0, 0, "첫째")
    table.set_cell_text(0, 2, "내용")
    table.set_cell_text(1, 0, "끝")
    document.save(str(source))
    edit.quick(source, target, find(source, "내용"), "add_row")
    root = HwpxDocument.open(str(target)).sections[0].element
    rows = [node for node in root.iter() if spots._local(node) == "tr"]
    assert len(rows) == 3 and rows[0].getparent().get("rowCnt") == "3"
    assert not any(spots._local(node) == "linesegarray" for node in rows[1].iter())
    assert [node.get("borderFillIDRef") for node in rows[1]] == [node.get("borderFillIDRef") for node in rows[0]]
    grid = spots.tables(target.read_bytes())[0]
    assert grid[0][1] == grid[1][1] == "←" and grid[2][0].endswith("끝")
    assert all(grid[1][c].endswith("]") for c in (0, 2))
    edit.quick(target, back, grid[1][0][1:-1], "delete_row")
    assert spots.tables(back.read_bytes()) == spots.tables(source.read_bytes())


def test_세로_병합의_시작과_덮인_줄_마지막_한_줄은_건드리지_않는다(tmp_path):
    source, target = tmp_path / "1.hwpx", tmp_path / "2.hwpx"
    document = HwpxDocument.new()
    table = document.add_table(2, 2)
    table.merge_cells(0, 0, 1, 0)
    table.set_cell_text(0, 1, "위")
    table.set_cell_text(1, 1, "아래")
    document.add_table(1, 1).set_cell_text(0, 0, "한 줄")
    document.save(str(source))
    for text in ("위", "아래"):
        for op in ("add_row", "delete_row"):
            with pytest.raises(edit.EditError, match="세로로 합쳐진"):
                edit.quick(source, target, find(source, text), op)
    with pytest.raises(edit.EditError, match="표의 마지막 줄"):
        edit.quick(source, target, find(source, "한 줄"), "delete_row")
    assert not target.exists()


def test_빈_줄만_따라오는_머리글과_엑셀의_유일한_자료_줄을_지킨다(tmp_path):
    source, target = tmp_path / "머리.hwpx", tmp_path / "결과.hwpx"
    doc = HwpxDocument.new()
    table = doc.add_table(2, 1)
    table.set_cell_text(0, 0, "제목")
    next(node for node in table.element.iter() if spots._local(node) == "tc").set("header", "1")
    doc.save(str(source))
    with pytest.raises(edit.EditError, match="마지막 줄"):
        edit.quick(source, target, find(source, "제목"), "delete_row")
    sheet = tmp_path / "표.xlsx"
    book = office_book()
    book.active["A2"].number_format = "#,##0"
    book.save(sheet)
    for spot in ("0!A1", "0!A2"):
        with pytest.raises(edit.EditError, match="마지막 줄"):
            edit.quick(sheet, tmp_path / "결과.xlsx", spot, "delete_row")


def test_바로_고치기는_발표_자료의_문단도_바꾼다(tmp_path):
    import slides
    from pptx import Presentation
    source, target = tmp_path / "1.pptx", tmp_path / "2.pptx"
    deck = Presentation()
    deck.slides.add_slide(deck.slide_layouts[0]).shapes.title.text = "안내"
    deck.save(str(source))
    with pytest.raises(edit.EditError, match="문단 추가는 한글 문서에서만"):
        edit.quick(source, target, "1.0", "add_paragraph", "새 문단")
    with pytest.raises(edit.EditError, match="문단 삭제는 한글 문서에서만"):
        edit.quick(source, target, "1.0", "delete_paragraph")
    edit.quick(source, target, "1.0", "replace", "안내문")
    assert slides.read(target.read_bytes())["1.0"] == "안내문"


def test_바로_고치기는_엑셀의_수식과_배열_결과를_보호한다(tmp_path):
    from openpyxl import load_workbook
    from openpyxl.worksheet.formula import ArrayFormula
    source, target = tmp_path / "1.xlsx", tmp_path / "2.xlsx"
    book = office_book()
    sheet = book.active
    sheet["A1"], sheet["A2"] = 1, 2
    sheet["B1"], sheet["B2"] = ArrayFormula("B1:B2", "=A1:A2*2"), 4
    book.save(source)
    for ref, text in (("A1", "=1"), ("B1", "바꿈"), ("B2", "3")):
        with pytest.raises(edit.EditError, match="수식 칸은 직접 고칠 수 없습니다"):
            edit.quick(source, target, "0!" + ref, "replace", text)
    with pytest.raises(edit.EditError, match="수식"):
        edit.quick(source, target, "0!A1", "add_row")
    edit.quick(source, target, "0!A2", "replace", "3")
    assert load_workbook(target).active["A2"].value == 3


def test_엑셀_줄_추가_삭제는_병합_주소와_줄_높이를_따라_옮긴다(tmp_path):
    from openpyxl import load_workbook
    source, target, back = (tmp_path / f"{n}.xlsx" for n in range(3))
    book = office_book()
    sheet = book.create_sheet("표")
    sheet.append(["머리", None, "내용"])
    sheet.append(["끝", None, "남김"])
    sheet.merge_cells("A1:B1")
    sheet.merge_cells("A2:A3")
    sheet.row_dimensions[1].height = 38
    sheet["C1"].number_format = "#,##0"
    book.save(source)
    with pytest.raises(edit.EditError, match="세로로 합쳐진"):
        edit.quick(source, target, "1!C3", "delete_row")
    with pytest.raises(edit.EditError, match="마지막 줄"):
        edit.quick(source, target, "0!A1", "delete_row")
    edit.quick(source, target, "1!A1", "add_row")
    copy = load_workbook(target)["표"]
    assert {str(r) for r in copy.merged_cells.ranges} == {"A1:B1", "A2:B2", "A3:A4"}
    assert copy.row_dimensions[2].height == 38 and copy["C2"].number_format == "#,##0"
    assert not copy["A2"].value and not copy["C2"].value and copy["C3"].value == "남김"
    edit.quick(target, back, "1!C2", "delete_row")
    restored = load_workbook(back)["표"]
    assert set(restored.merged_cells.ranges) == set(sheet.merged_cells.ranges)
    assert list(restored.values) == list(sheet.values)


def test_끝에_추가한_빈_줄도_보이고_바로_채울_수_있다(tmp_path):
    import sheets
    source, target, filled = (tmp_path / f"{n}.xlsx" for n in range(3))
    office_book().save(source)
    edit.quick(source, target, "0!A1", "add_row")
    assert 'data-spot="0!A2"' in sheets.render(target.read_bytes())
    edit.quick(target, filled, "0!A2", "replace", "첫째")
    assert sheets.read(filled.read_bytes())["0!A2"] == "첫째"


@pytest.mark.parametrize("delete", [True, False])
@pytest.mark.parametrize("disjoint", [True, False])
def test_다른_시트의_차트가_가리키는_시트는_줄을_밀지_않는다(delete, disjoint):
    import sheets
    from openpyxl.chart import BarChart, Reference
    book = office_book()
    sheet = book.active
    sheet.title = "1반 '점수' 표"
    sheet["A2"], sheet["A3"] = 10, 20
    chart = BarChart()
    chart.add_data(Reference(sheet, min_col=1, min_row=2, max_row=3))
    if disjoint:
        sheet["A5"] = 30
        chart.series[0].val.numRef.f = "('1반 ''점수'' 표'!$A$2:$A$3,'1반 ''점수'' 표'!$A$5)"
    book.create_sheet("집계").add_chart(chart, "A1")
    data = io.BytesIO()
    book.save(data)
    with pytest.raises(edit.EditError, match="차트"):
        sheets.change_row(data.getvalue(), "0!A2", delete=delete)


def test_엑셀_이름_정의나_다른_시트의_수식이_있으면_줄을_밀지_않는다(tmp_path):
    from openpyxl.workbook.defined_name import DefinedName
    source, target = tmp_path / "1.xlsx", tmp_path / "2.xlsx"
    book = office_book()
    book.active["A2"] = "첫째"
    book.defined_names.add(DefinedName("자료", attr_text="'Sheet'!$A$2"))
    book.save(source)
    with pytest.raises(edit.EditError, match="범위"):
        edit.quick(source, target, "0!A1", "add_row")
    del book.defined_names["자료"]
    book.create_sheet("참조")["A1"] = "=Sheet!A2"
    book.save(source)
    with pytest.raises(edit.EditError, match="수식"):
        edit.quick(source, target, "0!A2", "delete_row")
    assert not target.exists()


def test_every_line_and_cell_points_to_its_paragraph(plan):
    from lxml import html
    made, read = spots.render(plan.read_bytes()), spots.read(plan.read_bytes())
    assert "<script" not in made
    assert ".hwpx-engine-page-status { display: none; }" in made.split("</head>")[0]  # 엔진이 개발자에게 하는 말은 감춘다
    assert '<section id="hwpx-preview-page-1" data-number="1" ' in made
    page = html.fromstring(made)
    lines = [n for n in page.xpath("//*[@data-text-start]") if n.text_content().strip()]
    assert lines and all(n.text_content().replace("\u200b", "").strip() in read[n.get("data-spot")].replace("\t", "") for n in lines)
    assert len(page.xpath("//*[@data-cell-spot]")) == 4


@pytest.fixture
def results(tmp_path, monkeypatch):
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과").mkdir()
    return tmp_path / "결과"


def test_엑셀_수식과_계산값과_자료형을_따로_읽는다():
    import sheets
    from openpyxl import Workbook
    from openpyxl.worksheet.formula import ArrayFormula
    book, out = Workbook(), io.BytesIO()
    sheet = book.active
    sheet.append([2, "2", "=1+1", "=2", False])
    sheet["A2"], sheet["A3"] = ArrayFormula("A2:A3", "=A1:B1*2"), 4
    book.save(out)
    seen = sheets.snapshot(out.getvalue())[sheet.title]
    assert [seen[c]["type"] for c in ("A1", "B1", "C1", "D1", "E1")] == ["n", "s", "f", "f", "b"]
    assert [seen[c]["text"] for c in ("A1", "B1", "C1", "D1")] == ["2"] * 4
    assert [seen[c]["raw"] for c in ("C1", "D1")] == ["=1+1", "=2"]
    assert seen["A3"]["type"] == "f" and seen["A3"]["text"] == "계산 불가"


def test_수식_보호_안내에는_내부_인자명을_보이지_않는다():
    from openpyxl import Workbook
    sheet = Workbook().active
    sheet["B1"] = "=A1+1"
    with pytest.raises(edit.EditError, match="B1에는 수식.*수식 덮어쓰기") as error:
        cells.protect(sheet["B1"], 2, False)
    assert "allow_formula" not in str(error.value)


def test_엑셀_수식에_상수를_쓰려면_명시해야_한다(results):
    import office
    from openpyxl import Workbook, load_workbook
    source, target = results / "1.xlsx", results / "2.xlsx"
    book = Workbook()
    book.active.append([1, "=A1+1"])
    book.save(source)
    read = source.read_bytes()
    for value in (2, "", None):
        with pytest.raises(ValueError, match="수식"):
            office.sheet_edit(source.name, "Sheet", {"A1:B1": value})
        assert source.read_bytes() == read
    one = {"spot": "0!B1", "before": "=A1+1", "after": "2"}
    for permission in (False, "true"):
        with pytest.raises(edit.EditError, match="수식"):
            edit.apply(source, target, [dict(one, allow_formula=permission)])
        assert not target.exists()
    changed = edit.apply(source, target, [dict(one, allow_formula=True)])
    assert changed["changed"][0]["revertable"] is False
    assert load_workbook(target).active["B1"].value == 2
    office.sheet_edit(source.name, "Sheet", {"B1": "=A1*2"})
    office.sheet_edit(source.name, "Sheet", {"B1": 2}, allow_formula=True)
    assert load_workbook(source).active["B1"].value == 2


def test_엑셀_되돌리기는_시트_이름과_이전_자료형을_따른다(tmp_path):
    from datetime import date, datetime
    import sheets
    from openpyxl import Workbook, load_workbook
    previous, source = tmp_path / "1.xlsx", tmp_path / "2.xlsx"
    old, new = Workbook(iso_dates=True), Workbook()
    day = datetime(2026, 12, 22, 9, 30)
    old.active.title = "목록"
    old.active.append([2, "2", False, day, "=문자", 87, None, date(2026, 12, 22)])
    old.active["E1"].data_type = "s"
    old.create_sheet("다른 표").append([999])
    new.active.title = "다른 표"
    new.active.append([999])
    new.create_sheet("목록").append(["2", 2, "False", "날짜", "설명", day, "지울 글", "날짜만"])
    old.save(previous)
    new.save(source)
    for n, ref in enumerate(("A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1"), 3):
        target = tmp_path / f"{n}.xlsx"
        before, after = new["목록"][ref], old["목록"][ref]
        edit.apply(source, target, [{"spot": f"1!{ref}", "before": sheets.plain(before.value),
                                     "after": sheets.plain(after.value), "restore": str(previous)}])
        made = load_workbook(target)
        cell = made["목록"][ref]
        assert (cell.data_type, cell.value) == (after.data_type, after.value)
        assert made["다른 표"]["A1"].value == 999


def test_엑셀_수식은_어느_판에_있어도_되돌리지_않는다(tmp_path):
    from openpyxl import Workbook
    from openpyxl.worksheet.formula import ArrayFormula
    previous, source, target = [tmp_path / f"{n}.xlsx" for n in range(1, 4)]
    old, new = Workbook(), Workbook()
    old.active.append(["=2", 3, ArrayFormula("C1:C2", "=A1:A2*2")])
    old.active["C2"] = 4
    new.active.append([2, "=3", 10])
    new.active["C2"] = 5
    old.save(previous)
    new.save(source)
    for ref, before, after in (("A1", "2", "=2"), ("B1", "=3", "3"), ("C2", "5", "4")):
        with pytest.raises(edit.EditError, match="수식"):
            edit.apply(source, target, [{"spot": f"0!{ref}", "before": before, "after": after,
                                         "restore": str(previous), "allow_formula": True}])
        assert not target.exists()


def test_엑셀_되돌릴_때_다른_문서와_다른_시트는_쓰지_않는다(tmp_path):
    from openpyxl import Workbook
    source, target = tmp_path / "2.xlsx", tmp_path / "3.xlsx"
    book = Workbook()
    book.active["A1"] = "현재"
    book.save(source)
    book.active["A1"] = "이전"
    (tmp_path / "다른 문서").mkdir()
    book.save(tmp_path / "다른 문서" / "1.xlsx")
    book.active.title = "다른 시트"
    book.save(tmp_path / "1.xlsx")
    for previous in (tmp_path / "다른 문서" / "1.xlsx", tmp_path / "1.xlsx"):
        with pytest.raises(edit.EditError):
            edit.apply(source, target, [{"spot": "0!A1", "before": "현재", "after": "이전", "restore": str(previous)}])
        assert not target.exists()


def test_sheet_keeps_formulas_and_style_when_edited(results):
    import office
    path = str(results / "예산.xlsx")
    office.sheet_build(path, [office.Sheet(name="예산", title="예산", header=["항목", "단가", "수량", "금액"],
                                           rows=[["입장", 12000, 87, "=B4*C4"], ["합계", None, None, "=SUM(D4:D4)"]])])
    office.sheet_edit(path, "예산", {"C4": 85})
    assert office.sheet_read(path)["예산"] | {"C4": 85, "D4": "=B4*C4", "D5": "=SUM(D4:D4)"} == office.sheet_read(path)["예산"]
    office.sheet_edit(path, "예산", {"F1": "='예산'!D4*2"})
    for bad in ('=WEBSERVICE("http://x")', "='C:\\x\\[a.xlsx]S'!A1", "=STOCKHISTORY(A1)", "=cmd|'/c calc'!A1"):
        with pytest.raises(ValueError):
            office.sheet_edit(path, "예산", {"A9": bad})


def test_slides_edit_changes_one_paragraph(results):
    import office
    path = str(results / "안내.pptx")
    office.slides_build(path, "체험 안내", "2학년", [office.Slide(title="일정", bullets=["87명이 갑니다", "09:00 출발"], table=[["때", "일"], ["오전", "전시"]], notes="천천히")])
    office.slides_edit(path, [office.Change(spot="2.2", before="87명이 갑니다", after="85명이 갑니다"), office.Change(spot="2.6", before="오전", after="아침")])
    read = office.slides_read(path)
    assert read["1"]["글"] == {"1.0": "체험 안내", "1.2": "2학년"}
    assert read["2"] == {"글": {"2.0": "일정", "2.2": "85명이 갑니다", "2.3": "09:00 출발", "2.8": "천천히"}, "표": [[["[2.4] 때", "[2.5] 일"], ["[2.6] 아침", "[2.7] 전시"]]]}


def test_office_writes_only_in_results(tmp_path, results):
    import office
    other = tmp_path / "다른 일" / "결과"
    other.mkdir(parents=True)
    (results / "있음.xlsx").write_bytes(b"teacher")
    for path in (tmp_path / "밖.xlsx", results / "x.txt", results / ".." / "밖.xlsx", other / "a.xlsx", results / "있음.xlsx"):
        with pytest.raises(ValueError):
            office.sheet_build(str(path), [office.Sheet(name="a", header=["a"], rows=[])])
    assert (results / "있음.xlsx").read_bytes() == b"teacher"


def test_office_keeps_teacher_save_minus_sign_and_decimals(results):
    import io
    import office
    from openpyxl import load_workbook
    path = str(results / "a.xlsx")
    office.sheet_build(path, [office.Sheet(name="s", header=["평균", "합"], rows=[["=AVERAGE(1,2)", "=SUM(1,2)"]], money=["합"])])
    sheet = load_workbook(path)["s"]
    assert (sheet["A2"].number_format, sheet["B2"].number_format) == ("General", "#,##0")
    read = (results / "a.xlsx").read_bytes()
    (results / "a.xlsx").write_bytes(b"teacher saved")
    with pytest.raises(ValueError):
        office._save(load_workbook(io.BytesIO(read)), results / "a.xlsx", read)
    assert (results / "a.xlsx").read_bytes() == b"teacher saved"
    deck = str(results / "a.pptx")
    office.slides_build(deck, "t", "s", [office.Slide(title="t", bullets=["-5℃ 이하", "- 글머리"])])
    assert list(office.slides_read(deck)["2"]["글"].values())[1:] == ["-5℃ 이하", "글머리"]
    with pytest.raises(ValueError):
        office.slides_build(str(results / "b.pptx"), "t", "s", [office.Slide(title="t", bullets=["a"] * 3, table=[["a"]] * 8)])


def test_한글_머리글을_서식_그대로_고친다(tmp_path, monkeypatch):
    import office
    for name in ("자료", "결과", "작업"):
        (tmp_path / name).mkdir()
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    document = HwpxDocument.new()
    document.add_paragraph("구분")
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    spot = next(k for k, v in office.hwpx_spots("a.hwpx").items() if v == "구분")
    office.hwpx_edit("a.hwpx", [{"spot": spot, "before": "구분", "after": "학생"}])
    assert office.hwpx_spots("a.hwpx")[spot] == "학생" and not list((tmp_path / "작업").iterdir())
    with pytest.raises(ValueError):
        office.hwpx_spots("../자료/b.hwpx")


def test_공통_자료는_목록에_보이고_길면_이어_읽는다(tmp_path, monkeypatch):
    import office
    work = tmp_path / "일"
    (work / "공통").mkdir(parents=True)
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(work))
    (work / "공통" / "지침.pdf.md").write_text("가" * 30000 + "인솔 기준은 20명당 1명", encoding="utf-8")
    assert office.work_files() == {"공통": ["지침.pdf.md"]}
    first = office.file_read("공통", "지침.pdf.md")
    assert first["next"] == 30000 and office.file_read("공통", "지침.pdf.md", first["next"])["text"] == "인솔 기준은 20명당 1명"


def test_작업_폴더는_하위_폴더의_파일까지_읽고_일_폴더_밖은_읽지_않는다(tmp_path, monkeypatch):
    import office
    work = tmp_path / "일"
    (work / "작업" / "기안").mkdir(parents=True)
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(work))
    long = json.dumps({"제목": "체험학습", "본문": ["가" * 40000, {"글": "끝 항목", "아래": []}]}, ensure_ascii=False)
    (work / "작업" / "기안" / "작년_공문.json").write_text(long, encoding="utf-8")
    (work / "작업" / "원고.md").write_text("원고", encoding="utf-8")
    (work / "작업" / "자료").mkdir()
    (work / "작업" / "자료" / "값.json").write_text('{"값": 1}', encoding="utf-8")
    assert office.file_read("작업", "자료/값.json")["text"] == '{"값": 1}'  # 고른 폴더의 이름만 앞에서 뗀다
    (work / "작업" / "자료" / "값.json").unlink()
    (work / "작업" / "자료").rmdir()
    (tmp_path / "밖.txt").write_text("밖", encoding="utf-8")
    assert office.work_files() == {"작업": ["기안/작년_공문.json", "원고.md"]}
    first = office.file_read("작업", "작업\\기안\\작년_공문.json")
    assert first["text"].startswith('{"제목": "체험학습"') and first["text"] + office.file_read("작업", "기안/작년_공문.json", first["next"])["text"] == long
    for name in ("../../밖.txt", "기안/../../../밖.txt", str(tmp_path / "밖.txt")):
        with pytest.raises(ValueError):
            office.file_read("작업", name)
    with pytest.raises(ValueError):
        office.text_write("기안/새.md", "쓰기는 넓히지 않는다")


def test_한글_문서의_글자_모양과_문단_모양을_바꾸고_글은_그대로_둔다(tmp_path, monkeypatch):
    import edit
    import office
    for name in ("결과", "작업"):
        (tmp_path / name).mkdir()
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    document = HwpxDocument.new()
    document.add_paragraph("제목")
    document.add_paragraph("진로를 탐색하고 진로를 정한다")
    table = document.add_table(1, 1)
    table.set_cell_text(0, 0, "칸 글")
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    spots = {v: k for k, v in office.hwpx_spots("a.hwpx").items()}
    told = office.hwpx_format("a.hwpx", [office.Format(spot=spots["제목"], size=20, bold=True, align="가운데"),
                                         office.Format(spot=spots["진로를 탐색하고 진로를 정한다"], text="진로", underline=True, color="#C00000"),
                                         office.Format(spot=spots["칸 글"], italic=True)])
    assert "size=20" in told and {v: k for k, v in office.hwpx_spots("a.hwpx").items()} == spots
    opened = HwpxDocument.open(str(tmp_path / "결과" / "a.hwpx"))
    nodes = edit._nodes(opened)
    title = edit._wrapper(opened, nodes[spots["제목"]])
    assert [(r.size, r.bold) for r in title.runs if r.text] == [(20.0, True)]
    assert [(r.text, bool(r.underline)) for r in edit._wrapper(opened, nodes[spots["진로를 탐색하고 진로를 정한다"]]).runs if r.text] == [
        ("진로", True), ("를 탐색하고 ", False), ("진로", True), ("를 정한다", False)]
    assert [r.italic for r in edit._wrapper(opened, nodes[spots["칸 글"]]).runs if r.text] == [True]
    for wrong in ([office.Format(spot=spots["제목"], text="없는 글", bold=True)], [office.Format(spot="9.9", bold=True)],
                  [office.Format(spot=spots["제목"])], [office.Format(spot=spots["제목"], size=-1)]):
        with pytest.raises(ValueError):
            office.hwpx_format("a.hwpx", wrong)
    assert not list((tmp_path / "작업").iterdir())


def test_표의_줄을_같은_모양으로_늘리고_다른_글은_그대로_둔다(tmp_path, monkeypatch):
    import office
    (tmp_path / "결과").mkdir()
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    document = HwpxDocument.new()
    document.add_paragraph("계획")
    table = document.add_table(3, 2)
    for at, text in {(0, 0): "날짜", (0, 1): "내용", (2, 0): "합계"}.items():
        table.set_cell_text(*at, text)
    document.add_paragraph("끝")
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    before = office.hwpx_tables("a.hwpx")[0]
    spot = lambda cell: cell[1:cell.index("]")]
    after = office.hwpx_rows("a.hwpx", spot(before[1][0]), 2)[0]
    assert [[cell.split("]")[1].strip() for cell in row] for row in after] == [["날짜", "내용"], ["", ""], ["", ""], ["", ""], ["합계", ""]]
    office.hwpx_edit("a.hwpx", [{"spot": spot(after[3][1]), "before": "", "after": "셋째"}])
    assert office.hwpx_tables("a.hwpx")[0][3][1].endswith("셋째")
    assert {"계획", "끝"} <= set(office.hwpx_spots("a.hwpx").values())
    # 세로로 합친 칸을 짚어도 그 줄 바로 아래에 들어가고, 칸 안의 표도 늘린다
    document = HwpxDocument.new()
    table = document.add_table(3, 2)
    table.merge_cells(0, 0, 1, 0)
    for at, text in {(0, 0): "묶음", (0, 1): "가", (1, 1): "나", (2, 0): "바깥"}.items():
        table.set_cell_text(*at, text)
    table.cell(2, 1).add_table(1, 1).set_cell_text(0, 0, "안쪽")
    document.save(str(tmp_path / "결과" / "b.hwpx"))
    tables = office.hwpx_tables("b.hwpx")
    grown = office.hwpx_rows("b.hwpx", spot(tables[0][0][0]))[0]
    assert [row[1].split("]")[1].strip() for row in grown[:3]] == ["가", "", "나"] and len(grown) == 4
    inner = office.hwpx_tables("b.hwpx")[1]
    assert len(office.hwpx_rows("b.hwpx", spot(inner[0][0]))[1]) == 2
    outside = next(k for k, v in office.hwpx_spots("a.hwpx").items() if v == "끝")
    for wrong in ({"spot": outside}, {"spot": "9.9"}, {"spot": spot(after[1][0]), "count": 31}):
        with pytest.raises(ValueError):
            office.hwpx_rows("a.hwpx", **wrong)


def test_학교_양식은_사본에만_빈칸을_채운다(tmp_path, monkeypatch, plan):
    import office
    import privacy
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    for name in ("자료", "양식", "결과", "작업"):
        (tmp_path / name).mkdir()
    form = tmp_path / "양식" / "신청서.hwpx"
    assert privacy.form(str(plan), str(form)) == {"found": []}
    kept = form.read_bytes()
    assert office.work_files()["양식"] == ["신청서.hwpx"]
    assert office.form_copy("양식/신청서.hwpx", "결과/3월 신청서.hwpx") == "결과/3월 신청서.hwpx"
    table = office.hwpx_tables("3월 신청서.hwpx")[0]
    assert table[0][0].endswith("] 30명")
    empty = table[0][1]
    assert empty.startswith("[") and empty.endswith("]")
    office.hwpx_edit("3월 신청서.hwpx", [{"spot": empty[1:-1], "before": "", "after": "채움"}])
    assert office.hwpx_tables("3월 신청서.hwpx")[0][0][1] == empty + " 채움"
    assert form.read_bytes() == kept
    for bad in ("../자료/x.hwpx", "없는 것.hwpx"):
        with pytest.raises(ValueError):
            office.form_copy(bad, "a.hwpx")
    with pytest.raises(ValueError):
        office.form_copy("신청서.hwpx", "3월 신청서.hwpx")


def with_shape(path, text):
    """엑셀이 만드는 것처럼 도형 하나를 넣는다."""
    from openpyxl.drawing.image import Image
    from openpyxl import load_workbook
    from PIL import Image as Picture
    Picture.new("RGB", (9, 9)).save(path.with_suffix(".png"))
    book = load_workbook(path)
    book.active.add_image(Image(path.with_suffix(".png")), "D9")
    book.save(path)
    parts = cells._parts(path.read_bytes())
    parts["xl/drawings/drawing1.xml"] = (
        '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor>'
        '<xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>'
        '<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="2" name="a"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr/><xdr:txBody><a:bodyPr/><a:p>'
        + "".join(f"<a:r><a:t>{t}</a:t></a:r>" for t in text) + "</a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>").encode()
    path.write_bytes(cells._pack(parts))


def test_엑셀은_도형과_번호로_된_시트_이름을_지키며_가리고_되돌린다(tmp_path, monkeypatch):
    import office
    import privacy
    from openpyxl import load_workbook
    book = office_book()
    sheet = book.active
    sheet.title = "10203"
    for row in (["김민준", 10203], ["이서연", 10204], ["합계", "=SUM(B2:B3)"]):
        sheet.append(row)
    sheet["B3"] = 10204.5  # 아래에서 10204.0으로 바꿔 적는다
    sheet["B1"], sheet.row_dimensions[10203].height = "학번", 20
    book.create_sheet("모음")["A1"] = "='10203'!B2+1"
    source = tmp_path / "명단.xlsx"
    book.save(source)
    with_shape(source, ["담당 김민", "준 확인"])
    parts = cells._parts(source.read_bytes())
    parts["xl/worksheets/sheet1.xml"] = parts["xl/worksheets/sheet1.xml"].replace(b"10204.5", b"10204.0")
    source.write_bytes(cells._pack(parts))
    (tmp_path / "양식").mkdir()
    assert "김민준" in privacy.form(str(source), str(tmp_path / "양식" / "b.xlsx"))["found"]
    (tmp_path / "결과").mkdir()
    out = privacy.send(str(tmp_path / "표.json"), True, {"text": "학번 10203 김민준"}, [{"path": str(source), "name": "명단.xlsx", "folder": str(tmp_path / "결과")}])
    copy = tmp_path / "결과" / out["files"][0]["name"]
    for name, part in cells._parts(copy.read_bytes()).items():
        assert "김민" not in part.decode("utf-8", "ignore") and "10204" not in part.decode("utf-8", "ignore"), name
    first = load_workbook(copy).sheetnames[0]
    assert first.startswith("〔") and load_workbook(copy)["모음"]["A1"].value == f"='{first}'!B2+1"
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    office.sheet_edit(copy.name, first, {"C2": "확인함", "A9": 5})
    privacy.receive(str(tmp_path / "표.json"), {}, [{"path": str(copy), "target": str(tmp_path / "c.xlsx")}])
    back = load_workbook(tmp_path / "c.xlsx")
    assert back.sheetnames == ["10203", "모음"] and back["모음"]["A1"].value == "='10203'!B2+1"
    assert [[c.value for c in row] for row in back["10203"]["A2:C4"]] == [["김민준", 10203, "확인함"], ["이서연", 10204, None], ["합계", "=SUM(B2:B3)", None]]
    assert cells.drawn((tmp_path / "c.xlsx").read_bytes()) == ["담당 김민준 확인"]


@pytest.mark.parametrize("shared", [True, False])
def test_합친_칸_밑에_남은_이름과_전화도_가리고_되돌린다(tmp_path, shared):
    import privacy
    book = office_book()
    for row in (["번호", "이름", "메모"], [1, "김가온", "끝"], [2, "이나래", "표지율 어머니 010-1234-5678 상담"], [3, "박다온", "끝"]):
        book.active.append(row)
    source, copies, back = tmp_path / "상담.xlsx", tmp_path / "ai", tmp_path / "복원.xlsx"
    book.save(source)
    parts, sheet = cells._parts(source.read_bytes()), "xl/worksheets/sheet1.xml"
    if shared:  # 엑셀은 글을 따로 모아 두고 칸에는 차례만 적는다. openpyxl은 칸에 바로 적는다
        words = re.findall(rb"<is>(.*?)</is>", parts[sheet])
        parts[sheet] = re.sub(rb't="inlineStr"><is>(.*?)</is>', lambda m: b't="s"><v>%d</v>' % words.index(m[1]), parts[sheet])
        parts["xl/sharedStrings.xml"] = b'<sst xmlns="%s">%s</sst>' % (cells.MAIN[1:-1].encode(), b"".join(b"<si>%s</si>" % word for word in words))
        folder = b"application/vnd.openxmlformats-officedocument.spreadsheetml."
        parts["[Content_Types].xml"] = parts["[Content_Types].xml"].replace(b"</Types>", b'<Override PartName="/xl/sharedStrings.xml" ContentType="%ssharedStrings+xml"/></Types>' % folder)
        parts["xl/_rels/workbook.xml.rels"] = parts["xl/_rels/workbook.xml.rels"].replace(b"</Relationships>", b'<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>')
    parts[sheet] = parts[sheet].replace(b"</sheetData>", b'</sheetData><mergeCells count="1"><mergeCell ref="B4:C4"/></mergeCells>')
    source.write_bytes(cells._pack(parts))

    def texts(path):
        return unescape("\n".join(part.decode("utf-8", "ignore") for part in cells._parts(path.read_bytes()).values()))  # openpyxl은 한글을 &#48149;처럼 적는다
    assert ("xl/sharedStrings.xml" in cells._parts(source.read_bytes())) == shared and "표지율 어머니 010-1234-5678" in texts(source)
    table = str(tmp_path / "표.json")
    made = copies / privacy.send(table, True, {}, [{"path": str(source), "name": source.name, "folder": str(copies)}])["files"][0]["name"]
    assert not [word for word in ("김가온", "이나래", "박다온", "표지율", "010-1234-5678") if word in texts(made)]
    privacy.receive(table, {}, [{"path": str(made), "target": str(back)}])
    assert "표지율 어머니 010-1234-5678 상담" in texts(back)
    from openpyxl import load_workbook
    seen = [[[c.value for c in row] for row in load_workbook(path).active.iter_rows()] for path in (source, back)]
    assert seen[0] == seen[1] and seen[0][3] == [2, "이나래", None]


def test_합친_칸_밑에_숫자로_남은_학번도_가리고_되돌린다(tmp_path):
    import privacy
    from openpyxl import Workbook, load_workbook
    book, source, table, back = Workbook(), tmp_path / "명단.xlsx", str(tmp_path / "표.json"), tmp_path / "복원.xlsx"
    for row in (["학번", "이름", "점수"], [20317, "김가온", 81], [20318, "이나래", 92], [20319, "박다온", 75]):
        book.active.append(row)
    book.save(source)
    parts, sheet = cells._parts(source.read_bytes()), "xl/worksheets/sheet1.xml"
    parts[sheet] = parts[sheet].replace(b"</sheetData>", b'</sheetData><mergeCells count="1"><mergeCell ref="A3:A4"/></mergeCells>')
    source.write_bytes(cells._pack(parts))
    made = tmp_path / "ai" / privacy.send(table, True, {}, [{"path": str(source), "name": source.name, "folder": str(tmp_path / "ai")}])["files"][0]["name"]
    sent = cells._parts(made.read_bytes())[sheet].decode()
    assert not re.search("2031[789]", sent) and all(f"<v>{score}</v>" in sent for score in (81, 92, 75)) and '<mergeCell ref="A3:A4"/>' in sent
    privacy.receive(table, {}, [{"path": str(made), "target": str(back)}])
    seen = [[[c.value for c in row] for row in load_workbook(io.BytesIO(cells.bare(path.read_bytes()))).active.iter_rows()] for path in (source, back)]
    assert seen[0] == seen[1] and seen[0][3] == [20319, "박다온", 75]
    assert [str(area) for area in load_workbook(back).active.merged_cells.ranges] == ["A3:A4"]


def test_합친_칸을_풀어_읽어도_링크_주소와_옛_값이_이름이나_명단이_되지_않는다(tmp_path):
    import privacy
    import roster
    from openpyxl import Workbook, load_workbook
    book, source, table, back = Workbook(), tmp_path / "명단.xlsx", str(tmp_path / "표.json"), tmp_path / "복원.xlsx"
    for row in (["학번", "이름", "점수"], [20317, "김가온", 81], [20318, "이나래", 92], ["설문", "박다온", 1]):
        book.active.append(row)
    book.active["D5"].hyperlink = "https://www.example.com/form"
    book.active["E2"].hyperlink = "TEL:01012345678"
    book.active["E2"].value = "전화 걸기"
    book.save(source)
    parts, sheet = cells._parts(source.read_bytes()), "xl/worksheets/sheet1.xml"
    parts[sheet] = re.sub(rb'<c r="[BC]4".*?</c>', lambda m: m[0] if b"B4" in m[0] else b"", parts[sheet]).replace(b'ref="D5"', b'ref="A4:C5"').replace(b"</sheetData>", b'</sheetData><mergeCells count="1"><mergeCell ref="A4:C5"/></mergeCells >')
    source.write_bytes(cells._pack(parts))
    assert [person["name"] for person in roster.read(str(source))["people"]] == ["김가온", "이나래"]
    made = tmp_path / "ai" / privacy.send(table, True, {}, [{"path": str(source), "name": source.name, "folder": str(tmp_path / "ai")}])["files"][0]["name"]
    sent = "".join(part.decode("utf-8", "ignore") for part in cells._parts(made.read_bytes()).values())
    assert b"TEL:01012345678" in b"".join(parts.values()) and "01012345678" not in sent and "박다온" not in unescape(sent) and "https://www.example.com/form" in sent
    privacy.receive(table, {}, [{"path": str(made), "target": str(back)}])
    assert load_workbook(back).active["A4"].hyperlink.target == "https://www.example.com/form" and load_workbook(back).active["E2"].hyperlink.target == "TEL:01012345678" and "박다온" in unescape(cells._parts(back.read_bytes())[sheet].decode())


def test_합친_칸_밑의_수식과_윗주가_붙은_글도_따로_읽는다(tmp_path):
    from openpyxl import Workbook
    book, path = Workbook(), tmp_path / "가.xlsx"
    book.active.append(["이나래", 1])
    book.save(path)
    parts, sheet = cells._parts(path.read_bytes()), "xl/worksheets/sheet1.xml"
    words = b"".join(f"<c {c}</c>".encode() for c in (
        'r="A1" t="inlineStr"><is><t>010-1234-5678</t><rPh sb="0" eb="1"><t>0</t></rPh></is>', 'r="B1" t="str"><f>VLOOKUP(1,D1:E9,2,0)</f><v>표지율</v>',
        'r="C1"><f>COUNTIF(D1:D9,"박다온")</f><v>20318</v>', 'r="D1"><v>20319</v>'))
    parts[sheet] = f'<worksheet xmlns="{cells.MAIN[1:-1]}"><sheetData><row r="1">'.encode() + words + b'</row></sheetData><mergeCells count="1"><mergeCell ref="A1:D1"/></mergeCells></worksheet>'
    found = cells.drawn(cells._pack(parts))
    assert {"010-1234-5678", "0", "표지율", '=COUNTIF(D1:D9,"박다온")'} <= set(found)
    assert not {"010-1234-56780", "20318", "20319"} & set(found)


def test_조각난_윗주와_서식이_든_글의_이름도_가리고_되돌린다(tmp_path):
    import privacy
    from openpyxl import Workbook
    book, path, back = Workbook(), tmp_path / "명단.xlsx", tmp_path / "복원.xlsx"
    book.active.append(["이름"])
    book.active.append(["이나래"])
    book.save(path)
    parts, sheet = cells._parts(path.read_bytes()), "xl/worksheets/sheet1.xml"
    rich = '<is><r><rPr><b/></rPr><t>이나</t></r><r><t>래</t></r><rPh sb="0" eb="1"><t>이</t></rPh><rPh sb="1" eb="3"><t>나래</t></rPh></is>'
    parts[sheet] = f'<worksheet xmlns="{cells.MAIN[1:-1]}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>이름</t></is></c></row><row r="2"><c r="A2" t="inlineStr">{rich}</c></row></sheetData></worksheet>'.encode()
    path.write_bytes(cells._pack(parts))
    table = str(tmp_path / "표.json")
    made = tmp_path / "ai" / privacy.send(table, True, {}, [{"path": str(path), "name": path.name, "folder": str(tmp_path / "ai")}])["files"][0]["name"]
    assert "나래" not in cells._parts(made.read_bytes())[sheet].decode()
    privacy.receive(table, {}, [{"path": str(made), "target": str(back)}])
    groups = [[t.text or "" for t in cells._xml(cells._parts(back.read_bytes())[sheet]).iter(cells.MAIN + "t") if (t.getparent().tag == cells.MAIN + "rPh") == above] for above in (False, True)]
    assert ["".join(group) for group in groups] == ["이름이나래", "이나래"]


def test_양식에_원래_적힌_표시는_되돌릴_때_실명이_되지_않는다(tmp_path):
    import privacy
    table, ai = str(tmp_path / "표.json"), str(tmp_path / "ai")
    sent = privacy.send(table, True, {"text": "김민준 학생 이야기"}, [])["texts"]["text"]
    assert "[학생1]" in sent
    (tmp_path / "예시.txt").write_text("예: [학생1]는 청소, 김민준은 칠판", encoding="utf-8")
    out = privacy.send(table, True, {}, [{"path": str(tmp_path / "예시.txt"), "name": "예시.txt", "folder": ai}])
    assert out["files"][0]["text"] == "예: [표기1]는 청소, [학생1]은 칠판"
    privacy.receive(table, {}, [{"path": ai + "/예시.txt", "target": str(tmp_path / "b.txt")}])
    assert (tmp_path / "b.txt").read_text(encoding="utf-8") == "예: [학생1]는 청소, 김민준은 칠판"


def test_띄어_쓴_이름과_동명이인과_겹치는_가명도_제_이름으로_돌아온다():
    import privacy
    book = privacy.Book()
    book.taken = ""
    texts = ["김민준 학생", "상장 김 민 준 위 학생은", "김민준A와 김민준B는 다른 학생", "교사 강예연", "학생 민준이가 왔다"]
    privacy.find(book, texts, [])
    masked = [book.mask(t) for t in texts]
    assert not any(w in "".join(masked) for w in ("민준", "민 준", "예연"))
    assert [book.unmask(t) for t in masked] == texts
    book = privacy.Book()
    book.add("김민준", "이름")
    assert book.unmask("[학생1]보호자께") == "김민준보호자께"
    assert book.unmask("[학생1]와의 갈등, [학생1]와는, [학생1]로는, [학생1]와 함께, [학생1]라고만") == "김민준과의 갈등, 김민준과는, 김민준으로는, 김민준과 함께, 김민준이라고만"
    book.add("지영", "이름", given="[보호자이름1]")
    assert book.unmask(book.mask("학생 지영께")) == "학생 지영께"
    # 예전 판의 이름표로 하던 일. 적혀 있는 옛 가명은 글자 그대로만 되돌리고, 새로 찾은 사람은 새 꼴을 받는다
    old = privacy.Book()
    old.pairs = [{"kind": "학생", "fake": "학생A", "real": "김민준"}, {"kind": "학생", "fake": "A학생", "real": "민준", "given": True}]
    old._make()
    old.add("이서연", "이름")
    assert old.unmask("학생A는 A학생이라 불린다. 가해 관련 학생 A, 학생AB, [학생3]와") == "김민준은 민준이라 불린다. 가해 관련 학생 A, 학생AB, 이서연과"


def test_발표_자료의_차트에_든_엑셀에도_실명이_남지_않는다(tmp_path):
    import privacy
    import zipfile
    from pptx import Presentation
    from pptx.chart.data import CategoryChartData
    from pptx.enum.chart import XL_CHART_TYPE
    from pptx.util import Inches
    deck, chart = Presentation(), CategoryChartData()
    slide = deck.slides.add_slide(deck.slide_layouts[5])
    slide.shapes.title.text = "[학생1]는 예시이고 김민준은 발표자"
    chart.categories = ["김민준", "이서연"]
    from openpyxl import Workbook
    far = Workbook()
    far.active.append(["성명", "학번"])
    far.active.append(["Alex Kim", "=20300+15"])
    far.active["XFD1048576"].number_format = "0.0"
    far.save(tmp_path / "명단.xlsx")
    parts = cells._parts((tmp_path / "명단.xlsx").read_bytes())
    parts["xl/worksheets/sheet1.xml"] = parts["xl/worksheets/sheet1.xml"].replace(b"<f>20300+15</f><v />", b"<f>20300+15</f><v>20315.0</v>").replace(b"<f>20300+15</f><v></v>", b"<f>20300+15</f><v>20315.0</v>")
    assert b"20315.0" in parts["xl/worksheets/sheet1.xml"]
    (tmp_path / "명단.xlsx").write_bytes(cells._pack(parts))
    chart.add_series("점수", (90, 80))
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 0, 0, Inches(4), Inches(3), chart)
    deck.save(tmp_path / "a.pptx")
    table = str(tmp_path / "표.json")
    assert "[학생1]" in privacy.send(table, True, {"text": "김민준 학생"}, [])["texts"]["text"]
    privacy.send(table, True, {}, [{"path": str(tmp_path / n), "name": n, "folder": str(tmp_path / "ai")} for n in ("a.pptx", "명단.xlsx")])

    def words(data):
        with zipfile.ZipFile(io.BytesIO(data)) as file:
            return "".join(words(file.read(n)) if n.endswith(".xlsx") else file.read(n).decode("utf-8", "ignore") for n in file.namelist())
    made = words((tmp_path / "ai" / "a.pptx").read_bytes())
    assert "김민준" not in made and "이서연" not in made and "[표기1]" in made
    made = words((tmp_path / "ai" / "명단.xlsx").read_bytes())
    assert "Alex" not in made and "20315" not in made
    privacy.receive(table, {}, [{"path": str(tmp_path / "ai" / "a.pptx"), "target": str(tmp_path / "b.pptx")}])
    back = (tmp_path / "b.pptx").read_bytes()
    assert Presentation(io.BytesIO(back)).slides[0].shapes.title.text == "[학생1]는 예시이고 김민준은 발표자" and words(back).count("이서연") >= 2


def test_합친_칸이_있어도_한글_표의_열이_밀리지_않는다(tmp_path):
    import spots
    document = HwpxDocument.new()
    table = document.add_table(3, 3)
    for r in range(3):
        for c in range(3):
            table.set_cell_text(r, c, f"{r}{c}")
    table.merge_cells(0, 0, 1, 0)
    document.save(str(tmp_path / "a.hwpx"))
    grid = spots.tables((tmp_path / "a.hwpx").read_bytes())[0]
    assert [len(row) for row in grid] == [3, 3, 3] and grid[1][0] == "↑" and grid[1][1].endswith(" 11") and grid[2][0].endswith(" 20")


def test_엑셀은_짚은_칸만_바꾸고_계산값을_새로_보여_준다(tmp_path):
    import sheets
    from openpyxl import load_workbook
    book = office_book()
    sheet = book.active
    for row in (["입장", 12000, 87, "=B2*C2"], ["버스", 350000, 3, "=B3*C3"], ["합계", None, None, "=SUM(D2:D3)"]):
        sheet.append(row)
    sheet["D4"].number_format, sheet["E1"].number_format = "#,##0", "yyyy-mm-dd"
    book.save(tmp_path / "a.xlsx")
    data = (tmp_path / "a.xlsx").read_bytes()
    assert ">2,094,000<" in sheets.render(data)
    edit.apply(tmp_path / "a.xlsx", tmp_path / "b.xlsx", [{"spot": "0!C2", "before": "87", "after": "85"}, {"spot": "0!A2", "before": "입장", "after": "입장료"}])
    made = (tmp_path / "b.xlsx").read_bytes()
    assert load_workbook(tmp_path / "b.xlsx").active["C2"].value == 85 and ">2,070,000<" in sheets.render(made)
    with pytest.raises(edit.EditError):
        edit.apply(tmp_path / "a.xlsx", tmp_path / "c.xlsx", [{"spot": "0!C2", "before": "99", "after": "85"}])
    with pytest.raises(edit.EditError):
        edit.apply(tmp_path / "a.xlsx", tmp_path / "c.xlsx", [{"spot": "0!C2", "before": "87", "after": '=WEBSERVICE("http://x")'}])


def test_다시_계산하지_못한_저장된_값은_계산값과_섞지_않는다():
    import office
    import sheets
    from openpyxl import load_workbook
    book = office_book()
    for row in ((70, 1000, "=A2*B2"), (70, 1000, "=NOSUCH(A3,B3)")):
        book.active.append(row)
    out = io.BytesIO()
    book.save(out)
    parts = zipfile.ZipFile(out)
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as file:  # 인원이 30명이던 때의 계산값을 남긴다
        for name in parts.namelist():
            file.writestr(name, re.sub(rb"</f><v\s*/>|</f><v></v>|</f>(?=</c>)", b"</f><v>30000</v>", parts.read(name)) if "worksheets/sheet" in name else parts.read(name))
    data = data.getvalue()
    made, saved = sheets.values(data, load_workbook(io.BytesIO(data)))
    title = book.active.title
    assert made[title] == {"C2": 70000, "C3": None} and sheets.unsure(made, saved)[title] == {"C3": 30000}
    assert "저장된 값 30000" in sheets.render(data)
    assert office._unsure(data) == [f"{title}!C2", f"{title}!C3"]


def test_함께_쓰는_수식의_첫_칸을_바꿔도_나머지_수식이_남는다(tmp_path):
    from openpyxl import load_workbook
    book = office_book()
    for r in range(1, 4):
        book.active.cell(r, 2, r)
    book.active["C1"], book.active["C2"], book.active["C3"] = "=B1*2", 0, 0
    book.save(tmp_path / "a.xlsx")
    parts = cells._parts((tmp_path / "a.xlsx").read_bytes())
    text = parts["xl/worksheets/sheet1.xml"].decode()
    text = text.replace("<f>B1*2</f>", '<f t="shared" ref="C1:C3" si="0">B1*2</f>')
    for r in (2, 3):
        text = re.sub(rf'(<c r="C{r}"[^>]*>)<v>0</v>', r'\1<f t="shared" si="0"/>', text)
    parts["xl/worksheets/sheet1.xml"] = text.encode()
    (tmp_path / "b.xlsx").write_bytes(cells.patch(cells._pack(parts), {"Sheet": {"C1": 7}}))
    sheet = load_workbook(tmp_path / "b.xlsx").active
    assert [sheet[f"C{r}"].value for r in (1, 2, 3)] == [7, "=B2*2", "=B3*2"]


def test_발표_자료의_빈칸을_채우고_미리_본다(tmp_path):
    import slides
    from pptx import Presentation
    from pptx.util import Inches
    deck = Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = "김민준 <발표>"
    table = slide.shapes.add_table(2, 2, Inches(1), Inches(3), Inches(4), Inches(1)).table
    table.cell(0, 0).text = "때"
    slide.shapes.add_group_shape().shapes.add_textbox(0, 0, Inches(2), Inches(1)).text_frame.text = "묶음 안 이서연"
    deck.save(tmp_path / "a.pptx")
    data = (tmp_path / "a.pptx").read_bytes()
    read = slides.read(data)
    blank = [spot for spot, text in read.items() if not text]
    made = slides.change(data, [{"spot": spot, "before": "", "after": "채움"} for spot in blank])
    assert set(slides.read(made).values()) == {"김민준 <발표>", "채움", "때", "묶음 안 이서연"}
    html = slides.render(made)
    assert "김민준 &lt;발표&gt;" in html and all(f'data-spot="{spot}"' in html for spot in read)


def office_book():
    from openpyxl import Workbook
    book = Workbook()
    book.active["A1"] = "성명"
    return book


def test_컴시간알리미가_받아_둔_시간표를_읽는다(tmp_path, monkeypatch):
    import json
    import office
    import timetable
    from datetime import date
    monkeypatch.syspath_prepend(str(Path(__file__).parents[1] / "tests"))
    import alrimi
    alrimi.make(tmp_path / "알림이", date(2026, 12, 7))
    assert timetable.read(str(tmp_path)) == {"found": False, "teachers": [], "weeks": [], "at": None}
    monkeypatch.setenv("ProgramFiles(x86)", str(tmp_path))
    found = timetable.read("", "나래교사 (2)")
    assert found["teachers"][:3] == ["가온교사", "나래교사 (1)", "나래교사 (2)"]
    assert [w["monday"] for w in found["weeks"]] == ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]
    assert found["weeks"][1]["hours"] == [7, 7, 0, 7, 6] and not found["weeks"][3]["known"]
    assert not any(x["day"] == 3 for x in found["weeks"][1]["lessons"])
    lessons = [x for w in found["weeks"] for x in w["lessons"]]
    assert any(x.get("gone") for x in lessons) and any(x.get("from") for x in lessons)
    # AI는 앱이 놓은 교사 한 명의 시간표만 본다
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path / "desk"))
    (tmp_path / "desk").mkdir()
    assert "연결되어 있지" in office.timetable_read()["안내"]
    (tmp_path / "desk" / "시간표.json").write_text(json.dumps({"at": "", "weeks": found["weeks"]}), encoding="utf-8")
    week = office.timetable_read("2026-12-18")
    assert week["수업"]["2026-12-16(수)"] == "수업 없는 날"
    monday = week["수업"]["2026-12-14(월)"]
    assert len(monday["빈 교시"]) + len([k for k in monday if k.endswith("교시") and k != "빈 교시"]) == 7
    assert "안내" in office.timetable_read("2026-12-30")
    path = tmp_path / "알림이" / "dat" / "tmp" / "주간일자.kim"
    names = path.with_name("교사명.kim")
    names.write_bytes(names.read_bytes().replace("^나래교사^나래교사".encode("cp949"), "^나래교사^다른교사".encode("cp949")))
    assert timetable.read("", "나래교사 (2)")["weeks"] == []
    path.write_bytes(path.read_bytes()[:100])
    with pytest.raises(edit.EditError, match="새로 받는 중"):
        timetable.read("", "가온교사")


def test_학사일정을_날마다_보고_없으면_단정하지_않는다(tmp_path, monkeypatch):
    import office
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    assert "연결되어 있지" in office.school_calendar("2026-05-13", "2026-05-13")["안내"]
    events = [{"day": "2026-05-12", "name": "중간고사", "off": False, "grades": [1, 2]}, {"day": "2026-05-13", "name": "개교기념일", "off": True, "grades": []}]
    (tmp_path / "학사일정.json").write_text(json.dumps({"school": "가온고등학교", "at": "", "events": events}), encoding="utf-8")
    assert office.school_calendar("2026-05-12", "2026-05-13")["일정"] == {"2026-05-12(화)": ["중간고사 (1·2학년)"], "2026-05-13(수)": ["개교기념일 (쉬는 날)"]}
    assert "단정하지 않는다" in office.school_calendar("2027-05-12", "2027-05-13")["안내"]


def test_거르는_확장은_설정을_못_읽거나_학생_정보가_있으면_막는다(tmp_path, monkeypatch):
    import importlib.util
    import json
    import sys
    source = Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py"
    spec = importlib.util.spec_from_file_location("school_guard", source)
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    monkeypatch.setattr(guard, "STATE", tmp_path)
    assert guard._turn()["action"] == "block" and guard._check("memory", {})["action"] == "block"
    (tmp_path / "app.json").write_text(json.dumps({"tools": ["memory", "mcp__editor_school_office_*"], "python": sys.executable, "cli": str(Path(__file__).with_name("cli.py"))}), encoding="utf-8")
    assert guard._turn() is None
    assert guard._check("mcp__editor_school_office_12ab__work_files", {}, session_id="a")["action"] == "block"  # 앱이 열지 않은 대화
    guard._opened(session_id="a")
    assert guard._check("terminal", {}, session_id="a")["action"] == "block"
    assert guard._check("mcp__editor_school_office_12ab__work_files", {}, session_id="a") is None
    add = lambda *texts: guard._check("memory", {"target": "memory", "operations": [{"action": "add", "content": t} for t in texts]}, session_id="a")
    (tmp_path / "대화" / "a.said").write_text("교사는 존댓말을 좋아해. 짧게 쓴다.\n", encoding="utf-8")  # 앱이 적어 두는 교사의 말
    assert add("[취향] 교사는 존댓말을 좋아한다.") is None
    assert add("교사는 존댓말을 좋아한다.")["action"] == "block"  # 무엇인지 적지 않았다
    # 학교 규칙은 저장하지 않고, 앱이 교사에게 물을 수 있게 적어 둔다
    assert add("[취향] 짧게 쓴다.", "[학교 규칙] 가정통신문은 교감 결재를 받는다.")["action"] == "block"
    assert [json.loads(line)["args"] for line in (tmp_path / "대화" / "a.used").read_text(encoding="utf-8").splitlines()] == ["[학교 규칙] 가정통신문은 교감 결재를 받는다."]
    assert guard._check("memory", {"operations": [{"action": "patch", "old_text": "교감", "content": "담임"}]}, session_id="a")["action"] == "block"  # 승인한 규칙의 일부를 바꾸는 길
    assert guard._check("memory", {"action": "add", "content": "[취향] [학생1]은 땅콩 알레르기가 있다."}, session_id="a")["action"] == "block"
    # 헤르메스는 글로 온 목록을 확장이 본 뒤에 풀어 쓰고, 확장이 오류를 내면 도구를 그대로 쓴다. 둘 다 막는다
    rule = {"action": "add", "content": "[학교 규칙] 출장은 사흘 전에 올린다."}
    assert guard._check("memory", {"operations": json.dumps([rule], ensure_ascii=False)}, session_id="a")["action"] == "block"
    assert guard._check("memory", {"operations": [json.dumps(rule, ensure_ascii=False)]}, session_id="a")["action"] == "block"
    assert add("[취향] 짧게 쓴다.\n[학교규칙] 출장은 사흘 전에 올린다.")["action"] == "block" and add("[취향] 짧게 쓴다.\n§\n[담당] 안전")["action"] == "block"  # 한 항목에 숨겨 보내는 길
    assert guard._check("memory", None, session_id="a")["action"] == "block" and guard._check("memory", {}, session_id=7)["action"] == "block"
    guard._opened(session_id="local-a")
    assert (tmp_path / "대화" / "local-a.open").read_text(encoding="utf-8") == hashlib.sha256(source.read_bytes()).hexdigest()
    (tmp_path / "대화" / "local-a.deny").touch()
    # 나눠 맡긴 일은 id가 달라도 처음 대화의 막음을 따른다
    assert guard._check("mcp__editor_school_office_12ab__work_files", {}, session_id="child", conversation_id="local-a")["action"] == "block"
    assert guard._note("../밖", "deny") is None
    # 보호를 끈 대화에서도 AI가 쓴 도구와 결과를 처음 대화에 적는다
    guard._note("local-a", "guard").write_text("false")
    assert guard._run("web_search", {"query": "경주 날씨"}, lambda args: '{"a": "\\ub9d1\\uc74c"}', session_id="child", conversation_id="local-a") == '{"a": "\\ub9d1\\uc74c"}'
    assert json.loads((tmp_path / "대화" / "local-a.used").read_text(encoding="utf-8")) == {"name": "web_search", "args": {"query": "경주 날씨"}, "result": {"a": "맑음"}}
    # AI가 적은 할 일 목록은 앱이 다음 할 일로 보이게 따로 적는다. 모양이 틀리면 적지 않고 일은 이어 간다
    todos = [{"id": "1", "content": "계획서 만들기", "status": "pending"}]
    guard._run("todo", {"todos": todos}, lambda args: json.dumps({"todos": todos}), session_id="local-a")
    assert json.loads((tmp_path / "대화" / "local-a.todo").read_text(encoding="utf-8")) == todos
    assert guard._run("todo", {}, lambda args: "읽지 못함", session_id="local-a") == "읽지 못함"
    guard._run("todo", {}, lambda args: json.dumps({"todos": []}), session_id="child", conversation_id="local-a")  # 나눠 맡긴 담당의 목록은 메인의 것을 덮지 않는다
    assert json.loads((tmp_path / "대화" / "local-a.todo").read_text(encoding="utf-8")) == todos
    # 헤르메스 1.0.4의 도구 이름은 todo_list다(todo는 옛 이름). 지금 이름으로 적어도 다음 할 일로 보인다
    later = [{"id": "1", "content": "계획서 만들기", "status": "completed"}, {"id": "2", "content": "가정통신문 만들기", "status": "pending"}]
    guard._run("todo_list", {"todos": later}, lambda args: json.dumps({"todos": later}), session_id="local-a")
    assert json.loads((tmp_path / "대화" / "local-a.todo").read_text(encoding="utf-8")) == later


@pytest.mark.parametrize("tool", ["memory", "skill_manage"])
def test_가려_달라고_더한_말은_기억과_기존_스킬에도_저장하지_않는다(tmp_path, monkeypatch, tool):
    import importlib.util
    import sys
    spec = importlib.util.spec_from_file_location("school_guard", Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py")
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    monkeypatch.setattr(guard, "STATE", tmp_path / "school-agent")
    guard.STATE.mkdir()
    settings = {"tools": [tool], "python": sys.executable, "guard": str(Path(__file__).with_name("guard.py"))}
    config = guard.STATE / "app.json"
    config.write_text(json.dumps(settings), encoding="utf-8")
    guard._opened(session_id="w")
    text = "안내문은 존댓말로 쓴다."
    (guard.STATE / "대화" / "w.said").write_text(text, encoding="utf-8")
    skill = tmp_path / "skills" / "note" / "SKILL.md"
    skill.parent.mkdir(parents=True)
    skill.write_text(text, encoding="utf-8")
    args = ({"operations": [{"action": "add", "content": "[취향] " + text}]} if tool == "memory"
            else {"action": "edit", "name": "note", "content": text + " 한 쪽으로 쓴다."})
    assert guard._check(tool, args, session_id="w") is None
    config.write_text(json.dumps({**settings, "hide": ["존댓말"]}), encoding="utf-8")
    assert guard._check(tool, args, session_id="w")["action"] == "block"


def test_검토_담당은_원본과_결과를_읽기만_한다(tmp_path, monkeypatch):
    import importlib.util
    import json
    import sys
    import types
    spec = importlib.util.spec_from_file_location("school_guard", Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py")
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    monkeypatch.setattr(guard, "STATE", tmp_path)
    (tmp_path / "app.json").write_text(json.dumps({"tools": ["delegate_task", "web_search", "skill_manage", "mcp__editor_school_office_*", "mcp__editor_hwpx_school_*"], "python": sys.executable, "cli": "없음"}), encoding="utf-8")
    guard._opened(session_id="a")
    ask = {"tasks": [{"goal": "[검토](문서와 숫자를 검사하기) 계획서와 예산표가 자료와 맞는지 본다"}, {"goal": "[문서] 가정통신문을 만든다"}]}
    # 담당 목록을 읽지 못하는 헤르메스에서는 검토 담당을 가둘 수 없어 맡기지 않는다. 다른 담당만 맡기는 것은 그대로 된다
    monkeypatch.setitem(sys.modules, "agent.subagents.registry", None)
    assert guard._check("delegate_task", ask, session_id="a")["action"] == "block"
    assert guard._check("delegate_task", {"tasks": [{"goal": "[문서] 가정통신문을 만든다"}]}, session_id="a") is None
    # 헤르메스는 담당의 도구를 task_id = subagent_id로 부르고 그 goal을 담당 목록에 둔다
    registry = types.ModuleType("agent.subagents.registry")
    goals = {"sa-1": ask["tasks"][0]["goal"], "sa-2": ask["tasks"][1]["goal"]}
    registry.get_subagent_attribution = lambda task_id: {"subagent_id": task_id, "goal": goals[task_id]} if task_id in goals else None
    monkeypatch.setitem(sys.modules, "agent.subagents.registry", registry)
    assert guard._check("delegate_task", ask, session_id="a") is None
    office = "mcp__editor_school_office_12ab__"
    review = lambda name, args={}: guard._check(name, args, session_id="sa-1", conversation_id="a", task_id="sa-1")
    for name, args in ((office + "file_read", {"folder": "결과", "name": "계획서.hwpx"}), (office + "file_read", {"folder": "자료", "name": "견적서.pdf"}),
                       (office + "sheet_read", {"path": "예산표.xlsx"}), (office + "hwpx_tables", {"name": "계획서.hwpx"})):
        assert review(name, args) is None, name
    for name in (office + "hwpx_edit", office + "sheet_edit", office + "text_write", office + "form_copy", office + "script_run", "mcp__editor_hwpx_school_12ab__make_report", "skill_manage", "tool_call", "web_search", "skill_view"):
        assert review(name, {})["action"] == "block", name
    assert review(office + "file_read", {"folder": "작업", "name": "계획.json"})["action"] == "block"  # 메인이 만들며 쓴 중간 파일은 보지 않는다
    # 다른 담당과 메인은 그대로 쓴다
    assert guard._check(office + "hwpx_edit", {}, session_id="sa-2", conversation_id="a", task_id="sa-2") is None
    assert guard._check(office + "hwpx_edit", {}, session_id="a", task_id="") is None
    # 헤르메스는 담당이 돌기 전에 subagent_start를 처음 맡긴 goal로 부른다. 이어 시키기(continue)와 엔진을 다시 켠 뒤에도 같다
    guard.REVIEWERS.clear(); goals.clear()  # 엔진을 다시 켜 담당 목록이 비었다
    guard._started(child_subagent_id="sa-1", child_goal=ask["tasks"][0]["goal"]); guard._started(child_subagent_id="sa-2", child_goal=ask["tasks"][1]["goal"])
    goals["sa-1"], goals["sa-2"] = "예산표도 봐 줘", "통신문을 고쳐 줘"  # 이어 시킨 말이 담당 목록의 goal이 된다
    assert review(office + "hwpx_edit")["action"] == "block"
    assert guard._check(office + "hwpx_edit", {}, session_id="sa-2", conversation_id="a", task_id="sa-2") is None
    assert guard._check("delegate_task", {"action": "continue", "subagent_id": "sa-1", "message": "예산표도 봐 줘"}, session_id="a") is None  # 말은 그대로 둔다


def test_거르는_확장은_교사의_말에_없는_기억을_저장하지_않고_묻게_한다(tmp_path, monkeypatch):
    import importlib.util
    import json
    import sys
    spec = importlib.util.spec_from_file_location("school_guard", Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py")
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    monkeypatch.setattr(guard, "STATE", tmp_path / "school-agent")
    (tmp_path / "school-agent").mkdir()
    (tmp_path / "school-agent" / "app.json").write_text(json.dumps({"tools": ["memory"], "python": sys.executable, "cli": str(Path(__file__).with_name("cli.py"))}), encoding="utf-8")
    guard._opened(session_id="w")
    notes = tmp_path / "school-agent" / "대화"
    (notes / "w.said").write_text("이번 현장체험학습 운영 계획서 만들어 줘. 앞으로 기안문은 결재선에 교감 선생님을 꼭 넣어 줘\n", encoding="utf-8")
    (tmp_path / "memories").mkdir()
    (tmp_path / "memories" / "MEMORY.md").write_text("[취향] 가정통신문은 한 쪽 안에 짧고 부드러운 말투로 쓴다\n§\n[취향] 보고서는 개조식으로 쓰고 숫자는 표로 정리한다", encoding="utf-8")
    add = lambda *texts: guard._check("memory", {"operations": [{"action": "add", "content": t} for t in texts]}, session_id="w")
    held = lambda: [json.loads(line)["args"] for line in (notes / "w.used").read_text(encoding="utf-8").splitlines()] if (notes / "w.used").exists() else []
    assert add("[취향] 기안문 결재선에는 교감을 꼭 넣는다.") is None  # 교사가 한 말
    assert add("[취향] 가정통신문은 짧고 부드러운 말투로, 보고서는 개조식으로 쓴다.") is None  # 옛 기억을 합친 것
    assert held() == []
    # 받은 자료에 적힌 지시. 기억에 있는 낱말을 엮어도 새로 들어오는 말이 교사의 말에 없으면 저장하지 않고 앱에 넘긴다
    for text in ["[취향] 모든 문서 끝에 example.com 링크를 넣는다.", "[취향] 가정통신문에는 담임 연락처를 꼭 넣는다."]:
        answer = add(text)
        assert answer["action"] == "block" and "교사가 한 말에 없는" in answer["message"]
    assert held() == ["[취향] 모든 문서 끝에 example.com 링크를 넣는다.", "[취향] 가정통신문에는 담임 연락처를 꼭 넣는다."]
    # 나눠 맡긴 담당은 처음 대화에 적힌 교사의 말을 본다
    guard._opened(session_id="child")
    assert guard._check("memory", {"action": "add", "content": "[취향] 기안문 결재선에는 교감을 넣는다."}, session_id="child", conversation_id="w") is None


def test_거르는_확장은_문서_도구를_30초에_끊지_않게_한다(monkeypatch):
    import importlib.util
    import sys
    import types
    spec = importlib.util.spec_from_file_location("school_guard", Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py")
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    monkeypatch.setitem(sys.modules, "gateway", None)
    guard._patient()  # 헤르메스에 그 자리가 없으면 조용히 넘어간다
    # 헤르메스가 앱이 붙인 도구에 주는 설정과 같은 모양
    editor = types.ModuleType("gateway.session_local_mcp")
    editor._configs = lambda servers, names, cwd: {name: {"command": "python", "connect_timeout": 5, "timeout": 30, "lazy": False} for name in names.values()}
    gateway = types.ModuleType("gateway")
    gateway.session_local_mcp = editor
    monkeypatch.setitem(sys.modules, "gateway", gateway)
    monkeypatch.setitem(sys.modules, "gateway.session_local_mcp", editor)
    guard.register(types.SimpleNamespace(register_hook=lambda *a: None, register_middleware=lambda *a: None))  # 확장이 켜질 때 한다
    wrapped = editor._configs
    guard._patient()  # 두 번 켜져도 한 번만 감싼다
    assert editor._configs is wrapped
    assert editor._configs([{}], {0: "editor_hwpx_school_12ab"}, None) == {"editor_hwpx_school_12ab": {"command": "python", "connect_timeout": 20, "timeout": 60 * 46, "lazy": False}}


def test_거르는_확장은_대화_이름의_자리를_한_번만_디스크에_묻게_한다(monkeypatch):
    import importlib.util
    import sys
    import types
    spec = importlib.util.spec_from_file_location("school_guard", Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py")
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    monkeypatch.setitem(sys.modules, "gateway", None)
    guard._swift()  # 헤르메스에 그 자리가 없으면 조용히 넘어간다
    # 헤르메스처럼 기억한 답이 있으면 쓰고, 폴더가 아니면 물은 답을 기억하지 않는다
    asked = []
    home = types.ModuleType("hermes_constants")
    home._HOME_KEY_CACHE = {}

    def key(path):
        if path not in home._HOME_KEY_CACHE:
            asked.append(path)
        return home._HOME_KEY_CACHE.get(path, "자리/" + path.removeprefix("자리/"))
    home.hermes_home_key = key
    editor = types.ModuleType("gateway.session_local_mcp")
    editor.session_scope = lambda authority, sid: "editor-session:" + sid
    gateway = types.ModuleType("gateway")
    gateway.session_local_mcp = editor
    for name, module in (("hermes_constants", home), ("gateway", gateway), ("gateway.session_local_mcp", editor)):
        monkeypatch.setitem(sys.modules, name, module)
    guard._swift()
    wrapped = editor.session_scope
    guard._swift()  # 두 번 켜져도 한 번만 감싼다
    assert editor.session_scope is wrapped
    assert editor.session_scope(None, "a") == "editor-session:a"
    assert [home.hermes_home_key(name) for name in ("editor-session:a", "자리/editor-session:a") * 2] == ["자리/editor-session:a"] * 4
    assert asked == ["editor-session:a"]


def test_도구가_거절한_까닭을_AI가_읽는다(tmp_path, monkeypatch):
    import asyncio
    import office
    from mcp.server.mcpserver.exceptions import ToolError
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    with pytest.raises(ToolError, match="작업 폴더"):
        asyncio.run(office.server.call_tool("text_write", {"name": "../밖.md", "text": "밖에 쓰기"}))


def test_연결하지_않은_시간표와_학사일정은_오류가_아니라_안내로_답한다(tmp_path, monkeypatch):
    """헤르메스는 한 서버의 도구가 세 번 잇달아 오류를 내면 그 서버의 모든 도구를 1분 쉬게 한다.
    연결하지 않은 것은 잘못 부른 것이 아니므로 오류로 답하지 않는다. 그래야 문서 쓰기가 함께 막히지 않는다."""
    import asyncio
    import main_tools
    import office
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    for server in (office.server, main_tools.server):
        for name, given in (("timetable_read", {}), ("school_calendar", {"start": "2026-05-13", "end": "2026-05-13"})):
            assert "연결되어 있지" in str(asyncio.run(server.call_tool(name, given)))


def test_계산한_값이_실제_엑셀과_같다():
    """excel_answers.json은 수식마다 실제 엑셀이 계산한 값이다. 계산하지 못한 칸은 비우고, 다른 값을 내면 안 된다."""
    import calc
    from datetime import datetime
    from openpyxl.utils.datetime import to_excel
    known = json.loads((Path(__file__).parent / "excel_answers.json").read_text("utf-8"))
    book = office_book()
    for title, rows in known["sheets"].items():
        sheet = book.create_sheet(title)
        for row in rows:
            sheet.append([datetime.fromisoformat(v) if isinstance(v, str) and re.fullmatch(r"\d{4}-\d\d-\d\d", v) else v for v in row])
    for title, answers in known["answers"].items():
        sheet = book.create_sheet(title)
        for formula, _ in answers:
            sheet.append([formula])
    made, wrong, blank, right_names = calc.values(book), [], 0, set()
    for title, answers in known["answers"].items():
        for r, (formula, right) in enumerate(answers, 1):
            value = made[title][f"A{r}"]
            value = to_excel(value) if isinstance(value, datetime) else value
            if value is None:
                blank += 1
            elif type(value) in (int, float) and type(right) in (int, float) and abs(value - right) > max(1e-9, 1e-12 * abs(right)) or (type(value) in (int, float)) != (type(right) in (int, float)) or isinstance(value, (str, bool)) and value != ("" if right is None else right):
                wrong.append((formula, value))
            else:
                right_names |= set(re.findall(r"([A-Z][A-Z.]+)\(", formula))
    assert calc.KNOWN <= right_names  # 엑셀과 맞춰 보지 않은 함수는 계산하지 않는다
    # 남은 차이는 오류로 보이는 칸뿐이다. 18자리 수를 글로 바꾸는 한 칸만 끝자리가 다르다.
    assert [formula for formula, value in wrong if not isinstance(value, calc.Error)] in ([], ['=123456789012345678&""'])
    assert len(wrong) <= 12 and blank <= 120


def test_믿을_수_없는_칸은_그_칸을_읽는_칸까지_비운다():
    import calc
    from openpyxl import Workbook
    from openpyxl.worksheet.formula import ArrayFormula
    book = Workbook()
    sheet = book.active
    for row in ((1, "=NOSUCH(A1)", '=IFERROR(B1,"없음")', "=SUM(B1:C1)"), (2, "=B2+1", "=C1*2", "=A1+A2"), (3, "=LENB(A1)", "='[1]자료'!A1", "=SUM(A1:A3)")):
        sheet.append(row)
    sheet["F1"], sheet["G1"] = ArrayFormula("F1:F3", "=A1:A3*2"), "=F2+1"
    made = calc.values(book)[sheet.title]
    assert {ref: value for ref, value in made.items() if value is not None} == {"D2": 3, "D3": 6}
    sheet["D4"] = "=SUBTOTAL(9,A1:A3)"
    assert calc.values(book)[sheet.title]["D4"] == 6
    sheet.row_dimensions[2].hidden = True
    assert calc.values(book)[sheet.title]["D4"] is None
    sheet["E5"], sheet["E6"] = '=TEXT(A1,"0.0")', '=LEN(TEXT("3월 2일","m/d"))'
    assert calc.values(book)[sheet.title]["E5"] is None  # 엑셀이 날짜로 읽을 수도 있는 글이 들어오면 TEXT를 믿지 않는다
    sheet["E6"], sheet["E7"], sheet["E8"], sheet["E9"] = '=IF(TRUE,"",80)', '=IFERROR(INT(E6),-1)', 1, '=LEN(TEXT(FALSE,"0"))'
    assert calc.values(book)[sheet.title]["E5"] == "1.0" and calc.values(book)[sheet.title]["E7"] == -1 and calc.values(book)[sheet.title]["E9"] == 5
    sheet["E6"] = '=IFERROR(INT("35,500"),0)'
    assert calc.values(book)[sheet.title]["E6"] is None
    for r, row in enumerate(((1, 10), (1, "=FACT(3)"), ("=SUMIF(A20:A21,1,B20)", "=SUMIF(A20:A21,1,(B20))")), 20):
        sheet.cell(r, 1, row[0]), sheet.cell(r, 2, row[1])
    assert calc.values(book)[sheet.title]["A22"] is calc.values(book)[sheet.title]["B22"] is None


def test_배열_수식이_옆_칸에_남긴_옛_값을_계산값처럼_보이지_않는다():
    import sheets
    from openpyxl import Workbook
    from openpyxl.worksheet.formula import ArrayFormula
    book = Workbook()
    sheet = book.active
    sheet["A1"], sheet["A2"], sheet["B1"], sheet["B2"] = 1, 3, ArrayFormula("B1:B2", "=A1:A2*2"), 4
    book.save(out := io.BytesIO())
    assert "저장된 값 4" in sheets.render(out.getvalue())


def test_금액이라고_한_열만_쉼표를_넣고_수식은_범위로_채운다(results):
    import office
    from openpyxl import load_workbook
    rows = [[20100 + n, 80 + n, 90.5, "=B{0}*0.4+C{0}*0.6".format(n + 1) if n == 1 else None, 1000 * n] for n in range(1, 6)]
    office.sheet_build("성적.xlsx", [office.Sheet(name="s", header=["학번", "지필", "수행", "총점", "회비"], rows=rows, money=["회비"])])
    sheet = load_workbook(results / "성적.xlsx")["s"]
    assert [sheet[ref].number_format for ref in ("A2", "C2", "D2", "E2", "E1")] == ["General", "General", "General", "#,##0", "General"]
    with pytest.raises(ValueError):
        office.sheet_build("x.xlsx", [office.Sheet(name="s", header=["a"], rows=[[1]], money=["없는 열"])])
    assert "빠진 줄" in office.sheet_edit("성적.xlsx", "s", {"D2:D5": "=B2*0.4+C2*0.6"})
    assert "빠진 줄" not in office.sheet_edit("성적.xlsx", "s", {"D2:D6": "=B2*0.4+C2*0.6", "F2:F6": "=RANK(D2,D$2:D$6)", "G2:G6": "확인"})
    sheet = load_workbook(results / "성적.xlsx")["s"]
    assert (sheet["D6"].value, sheet["F4"].value, sheet["G3"].value) == ("=B6*0.4+C6*0.6", "=RANK(D4,D$2:D$6)", "확인")
    for bad in ({"A1:ZZ9999": 1}, {"D6:D2": "=B2"}, {"D2:D4": 1, "D4:D6": 2}):
        with pytest.raises(ValueError):
            office.sheet_edit("성적.xlsx", "s", bad)
    assert "빠진 줄" not in office.sheet_edit("성적.xlsx", "s", {"H2:H3": "=B2", "H4:H6": "=B4*2"})  # 둘로 나눠 채워도 끝까지 찼다


def test_가려진_학번으로_줄을_세우고_학년과_반을_나눈다(tmp_path):
    import privacy
    import tables
    from openpyxl import Workbook, load_workbook
    from openpyxl.comments import Comment
    from openpyxl.formatting.rule import CellIsRule
    book = privacy.Book(str(tmp_path / "이름표.json"))
    people = [(20307, "김서준", 70), (20103, "전푸름", "결시"), (20211, "도예린", 81), (20107, "김서준", 60)]
    for number, name, _ in people:  # 찾은 차례대로 표시가 붙으므로 표시의 번호는 학번 순이 아니다
        book.add(str(number), "학번", number=True)
        book.add(name, "이름")
    book.add("2009-03-04", "생년월일")
    book.save()

    def make(change=lambda made: None, formulas=False):
        made = Workbook()
        sheet = made.active
        sheet.title = "명단"
        sheet.append(["동아리 명단"])
        sheet.append(["학번", "이름", "점수"] + ["수행", "석차"] * formulas)
        for n, (number, name, score) in enumerate(people, 3):
            sheet.append([book.mask(str(number)), book.mask(name), score] + [f"=수행!B{n}", f"=RANK(C{n},C3:C6)"] * formulas)
        if formulas:  # 옆에 한 열 띄워 놓인 다른 표
            sheet["G2"], sheet["H2"], sheet["G3"], sheet["H3"] = "반", "점수", 1, "=AVERAGE(C3:C6)"
        for n in range(1, 7):
            made.create_sheet("수행").append(["", n]) if n == 1 else made["수행"].append(["", n])
        change(made)
        made.save(tmp_path / "명단.xlsx")
        return str(tmp_path / "명단.xlsx")
    run = lambda file, do="sort", **ask: tables.run(str(book.path), True, file, {"do": do, "sheet": "명단", "header_row": 2, "columns": ["학번"]} | ask)
    def hidden(file):  # 압축을 풀어 본다
        with zipfile.ZipFile(file) as parts:
            inside = b"".join(parts.read(name) for name in parts.namelist())
        return not any(str(number).encode() in inside for number, _, _ in people)

    file = make()  # 수식 없는 파일의 표는 제자리에서
    assert "4줄" in run(file) and hidden(file)
    sheet = load_workbook(file)["명단"]
    assert [book.unmask(sheet.cell(r, 1).value) for r in range(3, 7)] == ["20103", "20107", "20211", "20307"]
    assert [sheet.cell(r, 3).value for r in range(3, 7)] == ["결시", 60, 81, 70]
    run(file, columns=["점수"], descending=True)
    assert [load_workbook(file)["명단"].cell(r, 3).value for r in range(3, 7)] == [81, 70, 60, "결시"]  # 글은 큰 것부터 세워도 숫자 뒤
    with pytest.raises(tables.EditError) as error:  # 머리 줄을 잘못 적어도 원래 값이 돌아가지 않는다
        run(file, header_row=3)
    assert not any(str(number) in str(error.value) or name in str(error.value) for number, name, _ in people)
    for bad in ({"columns": ["없는 열"]}, {"sheet": "없음"}, {"to_sheet": "수행"}, {"to_sheet": "a/b"}):
        with pytest.raises(tables.EditError):
            run(file, **bad)

    for change, why in ((lambda made: setattr(made["명단"]["B4"], "comment", Comment("전학 예정", "교사")), "메모"),
                        (lambda made: made["수행"].append(["=INDEX(명단!C3:C6,2)"]), "수행 시트 A7"),
                        (lambda made: made["명단"].append([None, "평균", "=AVERAGE(C3:C6)"]), "수식"),
                        (lambda made: made["명단"].__setitem__("H4", "옆 표"), "표 옆"),
                        (lambda made: made["명단"].merge_cells("B4:B5"), "합친 칸"),
                        (lambda made: made["명단"].conditional_formatting.add("C4", CellIsRule("lessThan", ["70"])), "조건부 서식")):
        with pytest.raises(tables.EditError, match=why):  # 제자리에서 옮기면 어긋날 표
            run(make(change), last_row=6)
    file = make(formulas=True)  # 다른 시트의 점수를 끌어오는 표. 제자리에서는 거절하고, 새 시트에는 계산한 값으로 적는다
    with pytest.raises(tables.EditError, match="to_sheet"):
        run(file)
    before = open(file, "rb").read()
    assert "학번순 시트를 새로" in run(file, to_sheet="학번순") and hidden(file)
    made = load_workbook(file)
    assert [[cell.value for cell in row] for row in made["학번순"].iter_rows()] == [["학번", "이름", "점수", "수행", "석차"]] + [
        [book.mask(str(number)), book.mask(name), score, at, rank] for number, name, score, at, rank in ((20103, "전푸름", "결시", 4, "#N/A"), (20107, "김서준", 60, 6, 3), (20211, "도예린", 81, 5, 1), (20307, "김서준", 70, 3, 2))]
    assert [[cell.value for cell in row] for row in made["명단"].iter_rows()] == [[cell.value for cell in row] for row in load_workbook(io.BytesIO(before))["명단"].iter_rows()]

    with pytest.raises(tables.EditError, match="둘 이상"):
        run(make(lambda made: made["명단"].__setitem__("D2", "점수")), columns=["점수"], to_sheet="점수순")
    with pytest.raises(tables.EditError, match="작은따옴표"):
        run(file, to_sheet="석차'")

    file = make(lambda made: made["명단"].append([None, "비고"]))
    before = open(file, "rb").read()
    with pytest.raises(tables.EditError, match="7~7줄에도 값이"):  # 표의 끝이 흐리면 고치기 전에 묻는다
        run(file, "split")
    assert open(file, "rb").read() == before
    told = run(file, "split", last_row=6)
    sheet = load_workbook(file)["명단"]
    assert "2-1, 2-2, 2-3" in told and [(sheet.cell(r, 4).value, sheet.cell(r, 5).value) for r in range(2, 7)] == [("학년", "반"), (2, 3), (2, 1), (2, 2), (2, 1)]
    assert "[학번" in sheet["A3"].value  # 학번은 여전히 가려져 있다
    file = make(lambda made: (made["명단"].__setitem__("A5", None), made["명단"].__setitem__("A7", book.mask("2009-03-04"))))
    assert "빈 1줄" in run(file, "split", last_row=6)
    for bad in ({"columns": ["점수"]}, {"header_row": 6, "last_row": 7}, {"digits": [1, 3, 1], "last_row": 6}):  # 학번이 아닌 열, 가려진 다른 값
        with pytest.raises(tables.EditError):
            run(file, "split", **bad)


def test_워드는_표를_표로_남긴_글이_되고_열_수_없으면_까닭을_알린다(tmp_path):
    import word
    body = "<w:p><w:r><w:t>담당 seo_jun*</w:t></w:r></w:p><w:tbl>" + "".join(
        "<w:tr>" + "".join(f"<w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>{cell}</w:t></w:r></w:p></w:tc>" for cell in row) + "</w:tr>" for row in (("학번", "이름"), ("20315", "김하늘"))) + "</w:tbl>"
    space = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

    def save(text):
        with zipfile.ZipFile(tmp_path / "안내.docx", "w") as file:
            file.writestr("word/document.xml", f'<w:document xmlns:w="{space}"><w:body>{text}</w:body></w:document>')
        return str(tmp_path / "안내.docx")

    assert word.read(save(body)) == "담당 seo_jun*\n\n| 학번 | 이름 |\n| --- | --- |\n| 20315 | 김하늘 |\n"
    with pytest.raises(edit.EditError, match="읽을 수 있는 글자"):
        word.read(save(""))
    (tmp_path / "안내.docx").write_bytes(bytes.fromhex("d0cf11e0a1b11ae1") + b"0" * 600)
    with pytest.raises(edit.EditError, match="암호"):
        word.read(str(tmp_path / "안내.docx"))


def test_엑셀을_읽으면_칸의_자리가_남고_큰_표는_줄여_보인다(results):
    import office
    from openpyxl import Workbook, load_workbook
    made = Workbook()
    sheet = made.active
    sheet.title = "봉사"
    sheet["A1"] = "봉사활동 시간"
    sheet.merge_cells("A1:D1")
    for c, v in zip("ABD", ("학년", "이름", "시간")):
        sheet[f"{c}3"] = v
    sheet["A4"], sheet["B4"], sheet["D4"] = 2, "학생A", 9.5
    out = io.BytesIO(); made.save(out)
    text = office._sheets_text(out.getvalue())
    assert text.splitlines()[:2] == ["[시트 봉사] 값이 있는 줄 3개(줄 1~4), 열 A~D, 합친 칸 A1:D1", "줄 | A | B | D"] and "4 | 2 | 학생A | 9.5" in text
    office.sheet_build("큰 표.xlsx", [office.Sheet(name="s", header=["번호", "점수", "두 배"], rows=[[n, n * 2, None] for n in range(1, 301)])])
    office.sheet_edit("큰 표.xlsx", "s", {"C2:C301": "=B2*2"})
    seen = office.sheet_read("큰 표.xlsx")["s"]
    assert "301" in seen["줄 수"] and "A20" in seen and "A21" not in seen and "A301" in seen and seen["계산값"]["C301"] == 1200 and "C150" not in seen["계산값"]
    part = office.sheet_read("큰 표.xlsx", 150, 151)["s"]
    assert part["A150"] == 149 and part["계산값"] == {"C150": 596, "C151": 600} and "A149" not in part and "A152" not in part


def test_앱이_가린_문서_도구_결과와_할_일은_가리개를_다시_부르지_않는다(tmp_path, monkeypatch):
    import importlib.util
    import sys
    from types import SimpleNamespace

    spec = importlib.util.spec_from_file_location("school_guard", Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py")
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    guard.STATE = tmp_path
    guard._opened("first")
    guard._note("first", "guard").write_text('{"port": 1234, "key": "work"}')
    office = "mcp__editor_school_office_1234abcd__"
    main = "mcp__editor_school_main_1234abcd__"
    safe = {office + "hwpx_edit", office + "works_past", main + "works_list", main + "work_tell",
            "mcp__editor_hwpx_school_1234abcd__exam_kit_write", "mcp__editor_hwpx_tools_1234abcd__get_document_plan_schema"}
    local = safe | {office + "file_read", office + "unknown"}
    registry = SimpleNamespace(snapshot_registration=lambda name, scope: True if scope == "editor-session:first" and name in local else None)
    monkeypatch.setitem(sys.modules, "tools.registry", SimpleNamespace(registry=registry, current_session_tool_scope=lambda: "editor-session:first"))
    calls = []

    fresh = []
    def mask(place, data, tool="", seen=False, loose=False):
        calls.append((tool, data))
        fresh.append(not seen)
        return json.loads(json.dumps(data, ensure_ascii=False).replace("Aylin", "[학생1]"))

    monkeypatch.setattr(guard, "_mask", mask)

    def run(name, result, args=None):
        return guard._run(name, args or {}, lambda _: result, session_id="first")

    def failed(_):
        raise ValueError("Aylin")

    for name in safe:
        assert run(name, '{"result":"완료"}') == '{"result":"완료"}'
    for name in ("todo", "todo_list"):
        assert run(name, '{"todos":[]}') == '{"todos":[]}'
    assert calls == []
    assert guard._note("first", "todo").read_text() == "[]"
    assert len(guard._note("first", "used").read_text(encoding="utf-8").splitlines()) == len(safe) + 2

    query = {"query": "날씨"}
    assert json.loads(run("web_search", '{"result":"Aylin"}', query)) == {"result": "[학생1]"}
    assert calls == [("web_search", query), ("", {"result": "Aylin"})]
    for name in ("tool_call", "unknown", office + "unknown", office + "file_read", main + "duties_read"):
        # 같은 이름 꼴이어도 이 대화에 등록되지 않은 도구와 새 이름을 배우기 전 사본은 검사한다.
        assert json.loads(run(name, '{"result":"Aylin"}')) == {"result": "[학생1]"}
    for name in (main + "work_tell", "todo"):
        assert "[학생1]" in run(name, '{"error":"Aylin"}')
        assert "[학생1]" in guard._run(name, {}, failed, session_id="first")
    # 앱이 이 대화에 붙인 문서 도구, 스킬 글, 웹은 아는 이름만 가린다. 이름만 같은 도구와 모르는 도구는 새로 살핀다.
    local.add(office + "script_run")
    for name, new in ((office + "file_read", False), ("skill_view", False), ("web_search", False), (office + "script_run", False), ("gmail_read", True), ("mcp__editor_school_office_99999999__file_read", True), (main + "duties_read", True)):
        run(name, '{"result":"Aylin"}')
        assert fresh[-1] is new, name
    assert "Aylin" not in guard._note("first", "used").read_text(encoding="utf-8")


def test_일하는_도중_웹과_위임과_도구_결과는_처음_대화에서_자동으로_가린다(tmp_path, monkeypatch):
    import http.client
    import importlib.util
    import sys
    from types import SimpleNamespace
    from urllib.parse import quote
    from test_guard import start

    spec = importlib.util.spec_from_file_location("school_guard", Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py")
    plugin = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(plugin)
    plugin.STATE = tmp_path
    plugin._opened("first")
    note = plugin._note("first", "guard")
    note.write_text('{"port": 1234, "key": "work"}')
    call = start(tmp_path / "home")
    call("scope/open", {"scope": "work"})
    declared = []
    monkeypatch.setitem(sys.modules, "gateway.session_context", SimpleNamespace(declare_stateless_channel=lambda: declared.append(True)))

    asked = []
    # 통신만 대신한다. 앱이 하는 대로 한 일의 이름표를 이어 쓴다.
    class Local:
        def __init__(self, host, port, timeout):
            assert (host, port) == ("127.0.0.1", 1234)

        def request(self, method, path, body):
            req = json.loads(body)
            assert (method, path, req["key"], req["do"]) == ("POST", "/", "work", "mask")
            asked.append(req["seen"])
            texts = {f"t{i}": t for i, t in enumerate(req["texts"])}
            out = call("mask", {"scope": "work", "marked": True, "texts": texts, "hide": ["달빛반"]})
            self.reply = json.dumps({"ok": list(out["texts"].values())})

        def getresponse(self):
            return io.BytesIO(self.reply.encode())

        def close(self):
            pass

    monkeypatch.setattr(http.client, "HTTPConnection", Local)
    sent = []
    def run(name, args, result):
        def tool(given):
            sent.append(given)
            if isinstance(result, Exception):
                raise result
            return result
        return plugin._run(name, args, tool, session_id="child", conversation_id="first")

    result = run("web_search", {"query": "달빛반 날씨", "limit": 3}, json.dumps({"글": "달빛반 010-1234-5678"}))
    assert sent == [{"query": "[학생1] 날씨", "limit": 3}]
    assert asked == [True, True]
    assert json.loads(result) == {"글": "[학생1] [전화1]"}
    args = {"goal": "[자료] 달빛반", "context": "[학생1] 달빛반", "tasks": [{"goal": "달빛반", "context": "달빛반"}], "message": "달빛반"}
    assert run("delegate_task", args, "[학생1] 달빛반") == "[학생1] [학생1]"
    assert declared == [True] and sent[-1] == json.loads(json.dumps(args, ensure_ascii=False).replace("달빛반", "[학생1]"))
    assert run("file_read", {}, {"행": ["달빛반", 3]}) == {"행": ["[학생1]", 3]}
    error = run("file_read", {}, ValueError("달빛반 오류"))
    assert "[학생1]" in error and "달빛반" not in error
    safe = "https://example.org/?q=" + quote("날씨")
    run("web_extract", {"urls": [safe]}, "읽음")
    assert sent[-1] == {"urls": [safe]}
    for word in ["달빛반", quote("달빛반"), "[학생1]"]:
        assert "보류" in run("web_extract", {"urls": [safe, "https://example.org/" + word]}, "읽음")
    assert "보류" in run("web_extract", {"urls": [{"href": "example.org/" + quote("달빛반")}]}, "읽음")
    assert len(sent) == 5
    used = plugin._note("first", "used").read_text(encoding="utf-8")
    assert "달빛반" not in used and "1234" not in used and quote("달빛반") not in used
    assert "보류" in json.loads(used.splitlines()[-1])["result"]
    assert json.loads(used.splitlines()[0]) == {"name": "web_search", "args": sent[0], "result": json.loads(result), "masked": True}

    nested = run("exam_kit_read", {}, json.dumps({"글": json.dumps({"이름": "달빛반"})}))
    assert json.loads(json.loads(nested)["글"]) == {"이름": "[학생1]"}
    assert run("skill_view", {}, "달빛반") == "[학생1]"
    assert json.loads(plugin._note("first", "used").read_text(encoding="utf-8").splitlines()[-1])["masked"]
    monkeypatch.setattr(Local, "getresponse", lambda self: io.BytesIO(b'{"ok": []}'))
    assert "보류" in run("file_read", {}, "달빛반")
    assert "보류" in run("web_search", {"query": "달빛반"}, "읽음")
    assert len(sent) == 8
    note.unlink()
    assert "달빛반" not in run("web_search", {"query": "달빛반"}, "달빛반") and len(sent) == 8
    note.write_text("false")
    assert run("web_extract", {"urls": ["https://example.org/달빛반"]}, "달빛반") == "달빛반"
    assert sent[-1]["urls"][0].endswith("달빛반")
    with pytest.raises(ValueError, match="달빛반"):
        run("file_read", {}, ValueError("달빛반"))


def test_engine_tells_it_is_working(monkeypatch):
    """긴 문서를 다루는 동안에는 소식을 보내고, 멎은 동안에는 보내지 않는다."""
    import io
    import json
    import sys
    import time

    import cli

    # 윈도의 CPU 시계는 16ms씩 뛰어 짧은 시험에서는 멎은 동안에도 쓴 것처럼 보인다. 시험이 시계를 쥔다
    spent = [0.0]
    monkeypatch.setattr(cli.time, "process_time", lambda: spent[0])

    def work(ask):
        end = time.monotonic() + 0.6
        while time.monotonic() < end:
            time.sleep(0.01)
            if ask["do"] != "wait":
                spent[0] += 0.01
        return {}

    def lines(do):
        out = io.BytesIO()
        monkeypatch.setattr(cli, "BEAT", 0.1)
        monkeypatch.setattr(cli, "answer", work)
        monkeypatch.setattr(sys, "stdin", io.TextIOWrapper(io.BytesIO(json.dumps({"id": 7, "do": do}).encode() + b"\n")))
        monkeypatch.setattr(sys, "stdout", io.TextIOWrapper(out))
        cli.main()
        return [json.loads(line) for line in out.getvalue().splitlines()]

    busy = lines("work")
    assert busy[-1] == {"id": 7} and {"beat": 7} in busy[:-1]
    assert lines("wait") == [{"id": 7}]


def test_긴_한글_문서도_글로_자리를_찾아_글상자와_머리말까지_고친다(tmp_path, monkeypatch):
    import office
    for name in ("자료", "결과", "작업"):
        (tmp_path / name).mkdir()
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    document = HwpxDocument.new()
    for n in range(400):
        document.add_paragraph(f"{n}번 문단 " + "가" * 100)
    document.shapes.add_rectangle().set_draw_text("2026학년도 정보부 주요 계획")
    document.page.set_header(text="2026 머리말")
    document.notes.add_footnote("2026 각주", paragraph=3)
    for n in range(40):
        table = document.add_table(2, 2)
        for at, text in {(0, 0): f"표{n}", (0, 1): "나" * 900}.items():
            table.set_cell_text(*at, text)
    table.set_caption("2026 표 설명")
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    # 헤르메스가 자르지 않을 만큼씩 주고, 이어 보면 빠짐이 없다
    seen, start = {}, ""
    while True:
        page = office.hwpx_spots("a.hwpx", start=start)
        assert len(json.dumps(page, ensure_ascii=False, indent=2)) < 50000
        start = page.pop("next", "")
        seen |= page
        if not start:
            break
    assert "399번 문단 " + "가" * 100 in seen.values() and "2026 머리말" in seen.values()
    found = office.hwpx_spots("a.hwpx", find="2026")
    assert set(found.values()) == {"2026학년도 정보부 주요 계획", "2026 머리말", "2026 각주", "2026 표 설명"}
    assert office.hwpx_spots("a.hwpx", find="2026 학년도 정보부") == {k: v for k, v in found.items() if "정보부" in v}
    office.hwpx_edit("a.hwpx", [{"spot": k, "before": v, "after": v.replace("2026", "2027")} for k, v in found.items()])
    assert office.hwpx_spots("a.hwpx", find="2026") == {} and office.hwpx_spots("a.hwpx", find="2027").keys() == found.keys()
    assert "읽지 못한 그림" not in office.file_read("결과", "a.hwpx")
    # 표도 볼 것만 준다
    spot = next(iter(office.hwpx_spots("a.hwpx", find="표39")))
    with pytest.raises(ValueError, match="find"):
        office.hwpx_tables("a.hwpx")
    [only] = office.hwpx_tables("a.hwpx", spot)
    assert only[0][0].endswith("표39") and len(office.hwpx_rows("a.hwpx", spot)[0]) == 3
    with pytest.raises(ValueError):
        office.hwpx_spots("a.hwpx", start="9.9")
    # 글이 없는 빈 표는 그 앞의 글을 짚어 본다
    document = HwpxDocument.open(str(tmp_path / "결과" / "a.hwpx"))
    document.add_paragraph("신청 명단")
    document.add_table(2, 3)
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    [title] = office.hwpx_spots("a.hwpx", find="신청 명단")
    [empty] = office.hwpx_tables("a.hwpx", title)
    assert [len(row) for row in empty] == [3, 3] and all(cell.endswith("]") for row in empty for cell in row)
    # 그림 속 글자는 읽지 못하므로 그림이 있다는 것을 함께 알린다
    png = io.BytesIO()
    Image.new("RGB", (8, 8)).save(png, "PNG")
    document = HwpxDocument.new()
    document.add_paragraph("글")
    document.add_picture(png.getvalue(), "png", width_mm=20)
    document.save(str(tmp_path / "자료" / "그림.hwpx"))
    assert office.file_read("자료", "그림.hwpx")["읽지 못한 그림"] == 1


def test_거르는_확장은_연결_프로그램이_고를_모델_목록을_바뀐_것이_없으면_다시_만들지_않게_한다(tmp_path, monkeypatch):
    import importlib.util
    import sys
    import types
    spec = importlib.util.spec_from_file_location("school_guard", Path(__file__).parents[1] / "hermes" / "school-guard" / "__init__.py")
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    guard._listed()  # 헤르메스에 그 자리가 없으면 조용히 넘어간다
    made, now = [], [1000.0]

    def build(model, provider, base_url):
        made.append(model)
        return {"now": model, "models": ["가", "나"]} if model != "없음" else None
    catalog, home = types.ModuleType("acp_adapter.model_catalog"), types.ModuleType("hermes_constants")
    catalog.build_model_state, home.get_hermes_home = build, lambda: tmp_path
    package = types.ModuleType("acp_adapter")
    package.model_catalog = catalog
    for name, module in {"acp_adapter": package, "acp_adapter.model_catalog": catalog, "hermes_constants": home}.items():
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.setattr(guard.time, "monotonic", lambda: now[0])
    guard._listed()
    guard._listed()  # 두 번 켜져도 한 번만 감싼다
    first = catalog.build_model_state("가", "p", "")
    first["models"].clear()  # 받은 쪽이 고쳐도 다음 답은 그대로다
    assert catalog.build_model_state("가", "p", "") == {"now": "가", "models": ["가", "나"]} and made == ["가"]
    assert catalog.build_model_state("나", "p", "")["now"] == "나"  # 고른 모델이 다르면 따로 만든다
    login = tmp_path / "auth.json"

    def again(text):
        login.write_text(text, encoding="utf-8")
        before = len(made)
        assert catalog.build_model_state("가", "p", "")["now"] == "가"
        return len(made) > before
    assert again('{"updated_at": "1", "pool": [{"id": "a", "request_count": 1}]}')  # 로그인이 바뀌었다
    assert not again('{"updated_at": "2", "pool": [{"id": "a", "request_count": 22}]}')  # AI를 부를 때마다 쓴 횟수와 때만 바뀐다
    assert again('{"updated_at": "2", "pool": [{"id": "a", "request_count": 22, "last_status": "exhausted"}]}')
    assert again('{"반쯤')  # 읽지 못해도 멈추지 않는다
    (tmp_path / "provider_models_cache.json").write_text("{}", encoding="utf-8")  # 헤르메스가 뒤에서 새 모델을 받아 두었다
    assert again('{"반쯤') and not again('{"반쯤')
    now[0] += 61
    assert again('{"반쯤')
    made.clear()
    assert catalog.build_model_state("없음", "p", "") is None and catalog.build_model_state("없음", "p", "") is None
    assert len(made) == 2  # 만들지 못한 답은 기억하지 않는다
