import io

import pytest
from openpyxl import Workbook, load_workbook

import grade
import setuk

RUBRIC = [["1번", 5, "까닭을 두 가지 쓰면 5점, 하나면 3점"], ["2번", 2.5, "식이 맞으면 2.5점"]]


def _made(*rows, rubric=RUBRIC, title=()):
    book, out = Workbook(), io.BytesIO()
    book.active.title = "기준"
    for row in (*title, grade.RUBRIC, *rubric):
        book.active.append(row)
    sheet = book.create_sheet("채점")
    for row in (*title, grade.HEAD, *rows):
        sheet.append(row)
    book.save(out)
    return out.getvalue()


def _issues(row):
    return " ".join(row["issues"])


def test_채점표를_머리_줄로_알아보고_배점과_기준을_줄마다_잇는다():
    found = grade.check(_made([20301, "강하늘", "1번", "빛이 필요해서", 0, "근거", ""], ["20301", "강하늘", "2번", "=x+1", 2.5, "", ""], title=(["정보 채점표"], [])))
    assert found["rubric"] == [{"항목": "1번", "배점": 5, "채점 기준": RUBRIC[0][2]}, {"항목": "2번", "배점": 2.5, "채점 기준": RUBRIC[1][2]}]
    first, second = found["rows"]
    assert (first["학번"], first["제안 점수"], first["배점"], first["채점 기준"], first["spot"]) == ("20301", "0", 5, RUBRIC[0][2], "1!D4")
    assert second["답안"] == "=x+1" and [first["issues"], second["issues"], first["blocked"], found["issues"]] == [[], [], "", []]
    book, out = Workbook(), io.BytesIO()
    book.active.append(["학번", "이름", "점수"])
    book.save(out)
    assert grade.check(out.getvalue()) is None


def test_제안_점수와_항목과_근거의_인용을_점검한다():
    rows = grade.check(_made(["1", "가", "1번", "햇빛이  필요하다", 6, "", ""], ["2", "나", "1번", "답", -1, "", ""], ["3", "다", "1번", "답", "상", "", ""],
                             ["4", "라", "3번", "답", 1, "", ""], ["5", "마", "1번", None, 1, "", ""], ["6", "바", "1번", None, 0, "", "백지"],
                             ["7", "사", "1번", "햇빛이\n필요하다", 3, "“햇빛이 필요하다”와 \"물이 필요하다\"", ""], ["8", "아", "1번", "답", None, "", ""]))["rows"]
    assert ["배점" in _issues(rows[0]), "0보다 작" in _issues(rows[1]), "숫자" in _issues(rows[2]), "기준" in rows[3]["blocked"], "비어" in _issues(rows[4])] == [True] * 5
    assert rows[5]["issues"] == [] and rows[7]["issues"] == []
    assert "물이 필요하다" in _issues(rows[6]) and "햇빛" not in _issues(rows[6])
    assert rows[3]["blocked"] and not rows[0]["blocked"]  # 제안이 틀렸어도 교사는 정할 수 있다


def test_빠진_칸과_겹친_학생을_알리고_겹친_줄은_정할_수_없다():
    found = grade.check(_made(["1", "가", "1번", "답", 1, "", ""], ["1", "가", "1번", "다른 답", 2, "", ""], ["1", "가", "2번", "답", 1, "", ""], ["2", "나", "2번", "답", 1, "", ""], [None, None, "1번", "누구의 답", 1, "", ""]))
    assert [bool(r["blocked"]) for r in found["rows"]] == [True, True, False, False, True]
    assert found["issues"] == ["2 나: 1번 줄이 없습니다."]
    twice = grade.check(_made(["1", "가", "1번", "답", 1, "", ""], rubric=[["1번", 5, "ㄱ"], ["1번", 3, "ㄴ"]]))
    assert twice["rows"][0]["blocked"] and "1번" in twice["issues"][0]


def test_정한_점수만_내보내고_빠진_칸이_있으면_합계를_비운다(tmp_path):
    data = _made(["20301", "=강하늘", "1번", "답", 3, "", ""], ["20301", "=강하늘", "2번", "답", 2, "", ""], ["20302", "박서연", "1번", "답", 5, "", ""], ["20302", "박서연", "2번", "답", 2, "", ""])
    spots, target = [row["spot"] for row in grade.check(data)["rows"]], tmp_path / "점수.xlsx"
    grade.save(data, {spots[0]: {"score": 4, "hint": "3", "at": "2026-12-25 10:00"}, spots[1]: {"score": 1.5, "hint": "2", "at": "때"}, spots[2]: {"score": 0, "hint": "5", "at": "때"}}, str(target))
    book = load_workbook(target)
    assert list(book["점수"].values) == [("학번", "이름", "1번", "2번", "합계"), ("20301", "=강하늘", 4, 1.5, 5.5), ("20302", "박서연", 0, None, None)]
    assert book["점수"]["B2"].data_type == "s"
    assert list(book["기록"].values)[:2] == [("학번", "이름", "항목", "제안", "정한 점수", "정한 때", "배점", "채점 기준"), ("20301", "=강하늘", "1번", 3, 4, "2026-12-25 10:00", 5, RUBRIC[0][2])]
    assert book["기록"].max_row == 4


def test_기준_시트가_없어도_채점표로_보고_알린다():
    book, out = Workbook(), io.BytesIO()
    book.active.append(grade.HEAD)
    book.active.append(["1", "가", "1번", "답", 1, "", ""])
    book.save(out)
    found = grade.check(out.getvalue())
    assert found["rubric"] == [] and "기준 시트가 없" in found["issues"][0] and found["rows"][0]["blocked"]
    assert "기준 시트가 없" in grade.check(_made(["1", "가", "1번", "답", 1, "", ""], rubric=[]))["issues"][0]


def test_자료의_글과_다른_답안을_알린다(tmp_path, monkeypatch):
    import office
    for name in ("자료", "결과"):
        (tmp_path / name).mkdir()
    monkeypatch.setenv("SCHOOL_WORK_DIR", str(tmp_path))
    (tmp_path / "결과" / "채점표.xlsx").write_bytes(_made(["1", "가", "1번", "햇빛이 필요하다", 3, "", ""], ["2", "나", "1번", "햇빛과 물이 필요하다", 5, "“햇빛과 물”", ""], ["3", "다", "1번", None, 0, "", ""], rubric=RUBRIC[:1]))
    look = lambda: {row["이름"]: row["볼 곳"] for row in office.grade_check("채점표.xlsx")["줄마다 볼 곳"]}
    assert look() == {}  # 넣은 자료가 없으면 붙여 넣은 답안이라 견줄 것이 없다
    book = Workbook()
    book.active.append(["2", "나", "햇빛이 필요하다"])
    book.save(tmp_path / "자료" / "답안.xlsx")
    (tmp_path / "자료" / "답안.md").write_text("가: 햇빛이\n  필요하다", encoding="utf-8")
    assert look() == {"나": ["답안이 넣은 자료의 글과 다릅니다."]}
    before = look()
    (tmp_path / "자료" / "답안.pdf").write_bytes(b"%PDF\0")
    (tmp_path / "자료" / "답안.pdf.md").write_text("덧붙인 글", encoding="utf-8")
    assert before and look() == before  # 보호를 끈 일에는 원본과 옮긴 글이 함께 놓인다
    (tmp_path / "자료" / "그림.png").write_bytes(b"\x89PNG\0")
    assert look() == {}  # 읽지 못한 자료에 있던 답안일 수 있다
    (tmp_path / "자료" / "그림.png").unlink()
    (tmp_path / "자료" / "답안.jpg.md").write_text("헷빛이 필요하다", encoding="utf-8")
    assert look() == {}  # AI는 사진을 그림으로도 본다


@pytest.mark.parametrize("title", setuk.DRAFT)
def test_세특과_행발_창체_시트와_채점표는_서로를_잘못_알아보지_않는다(title):
    def data(*sheets):
        book = Workbook()
        book.remove(book.active)
        for lines in sheets:
            sheet = book.create_sheet()
            for line in lines:
                sheet.append(line)
        out = io.BytesIO()
        book.save(out)
        return out.getvalue()
    record = [["학번", "이름", title, "근거 수준", "근거", "검토할 점"], ["20301", "가상가", "글", "강", "관찰", ""]]
    marks = [[grade.RUBRIC, ["1번", 5, "까닭"]], [grade.HEAD, ["20301", "가상가", "1번", "답", 3, "", ""]]]
    assert grade.check(data(record)) is None and setuk.check(data(*marks)) is None
    both = data(record, *marks)
    assert [r["세특"] for r in setuk.check(both)["rows"]] == ["글"] and [r["답안"] for r in grade.check(both)["rows"]] == ["답"]


def test_퍼센트로_적은_답안을_적힌_대로_읽는다():
    book = load_workbook(io.BytesIO(_made(["1", "가", "1번", 0.625, 3, "“62.5%”", ""], ["2", "나", "1번", 1, 3, "", ""], ["3", "다", "1번", 0.625, 3, "", ""])))
    for spot, style in (("D2", "0.0%"), ("D3", "0%")):
        book["채점"][spot].number_format = style
    book.save(out := io.BytesIO())
    rows = grade.check(out.getvalue())["rows"]
    assert [row["답안"] for row in rows] == ["62.5%", "100%", "0.625"] and rows[0]["issues"] == []
