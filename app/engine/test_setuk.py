import io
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
