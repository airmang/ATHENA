"""화면 도구에 건네는 자료와 틀. 가상 자료만 쓴다."""
import pytest
from openpyxl import Workbook

import edit
import tool


def test_수식_칸은_앱이_계산한_값으로_주고_넘치면_일부만_주지_않는다(tmp_path, monkeypatch):
    book = Workbook()
    first = book.active
    first.title = "예산"
    for row in (["항목", "금액"], ["간식", 30000], ["버스", 450000], ["합계", "=SUM(B2:B3)"]):
        first.append(row)
    book.create_sheet("빈 시트")
    file = tmp_path / "예산.xlsx"
    book.save(file)  # 엑셀에서 연 적이 없어 저장된 계산값이 없다
    assert tool.rows(str(file))["sheets"] == {"예산": [["항목", "금액"], ["간식", 30000], ["버스", 450000], ["합계", 480000]], "빈 시트": []}
    assert list(tool.rows(str(file), "예산")["sheets"]) == ["예산"]
    monkeypatch.setattr(tool, "ROWS", 3)
    with pytest.raises(edit.EditError, match="너무 커서"):
        tool.rows(str(file))
    monkeypatch.setattr(tool, "ROWS", 100)
    monkeypatch.setattr(tool, "COLUMNS", 1)
    with pytest.raises(edit.EditError, match="열이 너무 많아"):
        tool.rows(str(file))


def test_틀을_씌우고_본문을_되읽으며_자료와_밖_주소가_든_코드는_거절한다():
    body = "<h1>보기</h1><script>const s = '</scr' + 'ipt>'; athena.rows(0)</script>"
    made = tool.build("보기 <1>", body, "설명 </script><b>", [{"file": "자료/상담.csv", "sheet": ""}])
    assert made.count("</script>") == 2 and "<title>보기 &lt;1&gt;</title>" in made  # 설명과 이름이 틀을 깨지 못한다
    assert tool.meta_of(made) == {"about": "설명 </script><b>", "uses": [{"file": "자료/상담.csv", "sheet": ""}]}
    read = tool.body_of(made)
    assert read.endswith(body) and read.startswith("<!-- athena.rows 번호: 0=자료/상담.csv.")
    assert tool.build("보기", read, "", []) .count("athena.rows 번호") == 0  # 되읽은 것을 그대로 주어도 알림 줄은 쌓이지 않는다
    for bad, why in (("<p>[학생12]</p>", "학생 자료"), ("<img src='//a.example/x.png'>", "인터넷"), ("<script>fetch('/x')</script>", "인터넷"), ("</body><p>", "태그를 빼"), ("  ", "비어")):
        with pytest.raises(ValueError, match=why):
            tool.build("보기", bad, "", [])


@pytest.mark.parametrize("value", [
    "010-0000-1234", "01000001234", "010 0000 1234", "+82 10-0000-1234",
    "02-000-1234", "(02) 000-1234", "031.0000.1234",
    "100101-3000000", "test.student+1@school.example.org",
])
def test_본문과_설명에_직접_쓴_개인정보를_거절하고_오류에도_남기지_않는다(value):
    for body, about in ((f"<script>const value = '{value}'</script>", ""), ("<p>보기</p>", f"문의 {value}입니다.")):
        with pytest.raises(ValueError, match="코드나 설명에 연락처나 개인정보를 직접 적지 마세요") as error:
            tool.build("보기", body, about, [])
        assert value not in str(error.value)


def test_색상과_좌표와_일반_숫자는_개인정보로_보지_않는다():
    body = ('<style>@media (min-width: 640px) { p { color: #010123; background: #12345678 } }</style>'
            '<svg viewBox="0 0 1024 1024"><path d="M0.01012345678 0 L123 456"/></svg>'
            '<script>const id = 202701000001234;</script>')
    assert body in tool.build("보기", body, "예산 12345678901원, 2027-05-14", [])
