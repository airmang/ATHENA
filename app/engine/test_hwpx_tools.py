"""python-hwpx-automation의 한글 문서 도구 전부(hwpx_tools.py)를 그 파이썬(app/hwpx-tools)으로 켜서 불러 본다. 그 환경이 없으면 건너뛴다."""
import json
import os
import subprocess
import zipfile
from pathlib import Path

import pytest
import spots
from hwpx import HwpxDocument

HERE = Path(__file__).parent
PYTHON = (HERE.parent / "hwpx-tools" / ".venv").resolve() / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
pytestmark = pytest.mark.skipif(not PYTHON.exists(), reason="app/hwpx-tools 환경이 없다 (uv sync --project app/hwpx-tools)")

CALL = """
import asyncio, json, sys
sys.path.insert(0, sys.argv[1])
import hwpx_tools
from mcp import types
handlers = hwpx_tools.server.mcp._mcp_server.request_handlers
async def go():
    out = {"tools": sorted(t.name for t in await hwpx_tools.server.mcp.list_tools())}
    for name, args in json.loads(sys.argv[2]):
        # AI가 부를 때 지나는 자리로 부른다. 도구를 바로 부르면 앞뒤의 검사와 오류 바꾸기를 건너뛴다. 오류는 ErrorData나 isError로 온다
        got = await handlers[types.CallToolRequest](types.CallToolRequest(method="tools/call", params={"name": name, "arguments": args}))
        failed = isinstance(got, types.ErrorData) or got.root.isError
        text = got.message if isinstance(got, types.ErrorData) else got.root.content[0].text
        out[name + " 답"] = text
        out[name] = "ok" if not failed else "하지 않았다" if text.startswith("하지 않았다") else "오류: " + text
    print(json.dumps(out, ensure_ascii=False))
asyncio.run(go())
"""


def call(work: Path, *calls, **env) -> dict:
    done = subprocess.run([str(PYTHON), "-X", "utf8", "-c", CALL, str(HERE), json.dumps(calls, ensure_ascii=False)], capture_output=True, text=True,
                          encoding="utf-8", env={**os.environ, "SCHOOL_WORK_DIR": str(work), **env}, timeout=120)
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_한글_문서_도구_전부를_일_폴더_안에서만_쓰고_되돌리기_사본을_남기지_않는다(tmp_path):
    for name in ("결과", "자료"):
        (tmp_path / name).mkdir()
    document = HwpxDocument.new()
    document.add_paragraph("제목")
    document.add_paragraph("본문 글")
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    (tmp_path / "자료" / "받은.hwpx").write_bytes((tmp_path / "결과" / "a.hwpx").read_bytes())
    (tmp_path.parent / "밖.hwpx").write_bytes((tmp_path / "결과" / "a.hwpx").read_bytes())
    out = call(tmp_path,
               ["format_text", {"filename": "결과/a.hwpx", "paragraph_index": 0, "start_pos": 0, "end_pos": 2, "bold": True, "underline": True, "font_size": 20}],
               ["set_paragraph_format", {"filename": "결과/a.hwpx", "paragraph_index": 0, "alignment": "CENTER"}],
               ["set_page_number", {"filename": "결과/a.hwpx"}],
               ["copy_document", {"source_filename": str(tmp_path.parent / "밖.hwpx"), "destination_filename": "결과/b.hwpx"}],
               ["hwpx_to_markdown", {"url": "https://example.com/a.hwpx"}],
               ["set_page_setup", {"filename": "자료/받은.hwpx", "orientation": "LANDSCAPE"}],
               ["get_document_info", {"filename": "자료/받은.hwpx"}])
    # 글자 모양, 문단 모양, 쪽 번호, 표, 그림, 차례, 메모, 누름틀 같은 도구가 다 들어 있고, 이 PC에 없는 렌더 큐와 되돌리기는 빠진다
    assert {"format_text", "set_paragraph_format", "format_table", "set_page_setup", "set_header_footer", "set_page_number", "add_toc", "add_memo",
            "insert_picture", "add_equation", "add_chart", "fill_form_field", "mail_merge", "merge_table_cells"} <= set(out["tools"])
    assert not {"render_submit", "start_workflow", "undo_last_edit", "render_preview"} & set(out["tools"])
    assert "build_meeting_nameplates" not in out["tools"]  # 크기도 큰 글씨도 없는 작은 이름 표를 낸다
    assert [out[k] for k in ("format_text", "set_paragraph_format", "set_page_number")] == ["ok"] * 3
    assert out["copy_document"].startswith("오류") and out["hwpx_to_markdown"] == "하지 않았다"
    assert call(tmp_path, ["copy_document", {"source_filename": "결과/a.hwpx", "destination_filename": "../c.hwpx"}])["copy_document"].startswith("오류")
    # 받은 자료의 사본은 읽기만 하고 고치지 않는다
    assert out["set_page_setup"] == "하지 않았다" and out["get_document_info"] == "ok"
    assert (tmp_path / "자료" / "받은.hwpx").read_bytes() == (tmp_path.parent / "밖.hwpx").read_bytes()
    assert not (tmp_path / "결과" / "b.hwpx").exists() and not (tmp_path.parent / "c.hwpx").exists()
    assert sorted(p.name for p in (tmp_path / "결과").iterdir()) == ["a.hwpx"]  # .bak이 남지 않는다
    title = HwpxDocument.open(str(tmp_path / "결과" / "a.hwpx")).paragraphs[0]
    assert [(r.text, r.bold, r.size) for r in title.runs if r.text] == [("제목", True, 20.0)]


def test_저장할_자리를_어떻게_적든_받은_자료의_폴더에는_쓰지_않는다(tmp_path):
    for name in ("결과", "자료", "작업"):
        (tmp_path / name).mkdir()
    document = HwpxDocument.new()
    document.add_paragraph("{{이름}} 안내")
    document.save(str(tmp_path / "자료" / "받은.hwpx"))
    before = (tmp_path / "자료" / "받은.hwpx").read_bytes()
    plan = {"schemaVersion": "hwpx.edit-plan/v1", "source": "자료/받은.hwpx",
            "steps": [{"id": "1", "op": "paragraph_patch", "args": {"patches": [{"section_path": "Contents/section0.xml", "paragraph_index": 0, "text": "바뀐 글"}]}}]}
    merge = {"template_filename": "자료/받은.hwpx", "data_rows": [{"이름": "[학생1]"}]}
    for name, given in (("run_edit_plan", {"plan": {**plan, "output": "자료/받은.hwpx"}}),  # 저장할 자리를 계획 안에 적는다
                        ("mail_merge", merge),  # 적지 않으면 원본 옆에 폴더를 만든다
                        ("copy_document", {"source_filename": "자료/받은.hwpx"}),
                        ("format_text", {"filename": "자료/받은.hwpx", "paragraph_index": 0, "start_pos": 0, "end_pos": 2, "bold": True})):
        out = call(tmp_path, [name, given])
        assert out[name] == "하지 않았다" and "자료/" in out[name + " 답"], out[name]
        assert [p.name for p in (tmp_path / "자료").iterdir()] == ["받은.hwpx"] and (tmp_path / "자료" / "받은.hwpx").read_bytes() == before
    # 같은 원본으로 결과 폴더에 만드는 것은 된다
    out = call(tmp_path, ["run_edit_plan", {"plan": {**plan, "output": "결과/새.hwpx"}}], ["mail_merge", {**merge, "output_dir": "결과/나눠 줄 것"}],
               ["document_to_markdown", {"filename": "자료/받은.hwpx"}])
    assert [out[k] for k in ("run_edit_plan", "mail_merge", "document_to_markdown")] == ["ok"] * 3, out
    assert "안내" in out["document_to_markdown 답"]  # output은 저장할 자리가 아니라 내보내는 방식이다
    assert "바뀐 글" in [p.text for p in HwpxDocument.open(str(tmp_path / "결과" / "새.hwpx")).paragraphs]
    assert len(list((tmp_path / "결과" / "나눠 줄 것").glob("*.hwpx"))) == 1


def test_글상자처럼_바꾸지_못한_자리가_남으면_고칠_도구를_알린다(tmp_path):
    (tmp_path / "결과").mkdir()
    document = HwpxDocument.new()
    document.add_paragraph("2026 본문")
    document.shapes.add_rectangle().set_draw_text("2026 제목")
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    ask = {"filename": "결과/a.hwpx"}
    out = call(tmp_path, ["find_text", {**ask, "text_to_find": "2026"}],
               ["search_and_replace", {**ask, "find_text": "2026", "replace_text": "2027"}],
               ["batch_replace", {**ask, "replacements": [{"find": "2026", "replace": "2028"}]}])
    assert all("hwpx_spots" in out[name + " 답"] and "hwpx_edit" in out[name + " 답"] for name in ("find_text", "search_and_replace", "batch_replace"))
    clean = call(tmp_path, ["find_text", {**ask, "text_to_find": "2027"}])
    assert "hwpx_edit" not in clean["find_text 답"]


def test_되돌리기_사본을_만들지_않고_교사가_둔_비슷한_이름의_문서도_그대로_둔다(tmp_path):
    (tmp_path / "결과").mkdir()
    document = HwpxDocument.new()
    document.add_paragraph("본문 글")
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    mine = ["a.hwpx.bak", "a.hwpx.bak.수정본.hwpx"]
    for name in mine:
        (tmp_path / "결과" / name).write_bytes(name.encode())
    patch = {"patches": [{"section_path": "Contents/section0.xml", "paragraph_index": 0, "text": "바뀐 글"}]}
    out = call(tmp_path, ["get_document_info", {"filename": "결과/a.hwpx"}],
               ["format_text", {"filename": "결과/a.hwpx", "paragraph_index": 0, "start_pos": 0, "end_pos": 2, "bold": True}],
               ["search_and_replace", {"filename": "결과/a.hwpx", "find_text": "본문", "replace_text": "새"}],
               ["run_edit_plan", {"plan": {"schemaVersion": "hwpx.edit-plan/v1", "source": "결과/a.hwpx", "output": "결과/a.hwpx",
                                           "steps": [{"id": "1", "op": "paragraph_patch", "args": patch}]}}],
               ["byte_preserving_patch", {"filename": "결과/a.hwpx", "output": "결과/a.hwpx", **patch}])
    assert set(v for k, v in out.items() if k != "tools" and not k.endswith(" 답")) == {"ok"}, out
    assert sorted(p.name for p in (tmp_path / "결과").iterdir()) == ["a.hwpx", *mine]
    assert all((tmp_path / "결과" / name).read_bytes() == name.encode() for name in mine)
    # 사본을 만들며 하던 검사는 남는다. 한글 문서가 아닌 파일을 한글 문서로 덮어쓰지 않는다
    (tmp_path / "결과" / "명단.csv").write_text("번호,이름", encoding="utf-8")
    assert call(tmp_path, ["byte_preserving_patch", {"filename": "결과/a.hwpx", "output": "결과/명단.csv", **patch}])["byte_preserving_patch"].startswith("오류")
    assert (tmp_path / "결과" / "명단.csv").read_text(encoding="utf-8") == "번호,이름"


def test_양식_채우기는_자료에_쓰지_않고_채운_뒤_검증하는_답도_그대로_준다(tmp_path):
    for name in ("결과", "자료"):
        (tmp_path / name).mkdir()
    document = HwpxDocument.new()
    document.add_paragraph("{{이름}} 안내")
    document.save(str(tmp_path / "자료" / "받은.hwpx"))
    fill = {"schemaVersion": "hwpx.mixed-form-plan/v1", "source": "자료/받은.hwpx", "expectedRevision": None, "idempotencyKey": None, "dryRun": False,
            "overwrite": False, "quality": None, "verificationRequirements": [],
            "operations": [{"operationId": "a", "value": "[학생1]",
                            "target": {"kind": "bodyAnchor", "sectionPath": "/section[1]", "anchor": "{{이름}}", "expectedCount": 1}}]}
    assert call(tmp_path, ["apply_form_fill", {"plan": {**fill, "output": "자료/채운.hwpx"}}])["apply_form_fill"] == "하지 않았다"
    assert [p.name for p in (tmp_path / "자료").iterdir()] == ["받은.hwpx"]
    looked = call(tmp_path, ["analyze_form_fill", {"plan": {**fill, "output": "결과/채운.hwpx"}}])
    assert looked["analyze_form_fill"] == "ok", looked["analyze_form_fill"]
    plan = json.loads(looked["analyze_form_fill 답"])["compiledPlan"]
    # 검증 도구는 덤으로 하는 렌더 확인에 쓸 임시 사본을 일 폴더에 만들려 한다. 그것이 막혀도 검증한 답은 온다
    out = call(tmp_path, ["apply_form_fill", {"plan": plan}], ["verify_form_fill", {"plan": plan}])
    assert (out["apply_form_fill"], out["verify_form_fill"]) == ("ok", "ok"), out
    assert json.loads(out["verify_form_fill 답"])["status"] == "structurally-verified"
    assert sorted(p.name for p in tmp_path.iterdir()) == ["결과", "자료"]


def test_엑셀_명단으로_메일머지를_하고_교사에게_보이지_않는_폴더에_두면_알린다(tmp_path):
    from openpyxl import Workbook
    for name in ("결과", "자료"):
        (tmp_path / name).mkdir()
    document = HwpxDocument.new()
    document.add_paragraph("{{이름}} 학생 {{반}}반 안내")
    document.save(str(tmp_path / "자료" / "양식.hwpx"))
    book = Workbook()
    for row in (["이름", "반"], ["[학생1]", 1], ["[학생2]", 2]):
        book.active.append(row)
    book.save(tmp_path / "자료" / "명단.xlsx")
    ask = {"template_filename": "자료/양식.hwpx", "data_filename": "자료/명단.xlsx", "filename_pattern": "{이름} 안내.hwpx"}
    out = call(tmp_path, ["mail_merge", {**ask, "output_dir": "결과"}])
    assert out["mail_merge"] == "ok", out["mail_merge"]
    assert "보이지 않는다" not in out["mail_merge 답"]
    assert sorted(p.name for p in (tmp_path / "결과").iterdir()) == ["[학생1] 안내.hwpx", "[학생2] 안내.hwpx"]
    assert "[학생2] 학생 2반 안내" in [p.text for p in HwpxDocument.open(str(tmp_path / "결과" / "[학생2] 안내.hwpx")).paragraphs]
    out = call(tmp_path, ["mail_merge", {**ask, "output_dir": "결과/나눠 줄 것"}])
    assert out["mail_merge"] == "ok" and "보이지 않는다" in out["mail_merge 답"]


def test_엑셀_명단을_보이는_대로_적고_빈칸이_있어도_만든_문서를_알린다(tmp_path):
    from datetime import datetime
    from openpyxl import Workbook
    for name in ("결과", "자료"):
        (tmp_path / name).mkdir()
    head = ["이름", "날짜", "비율", "번호", "금액", "점수"]
    document = HwpxDocument.new()
    document.add_paragraph(" ".join(f"{{{{{one}}}}}" for one in head))
    document.save(str(tmp_path / "자료" / "양식.hwpx"))
    book = Workbook()
    for row in (head, ["[학생1]", datetime(2026, 3, 2), 0.125, 1, 12000, 82.5], ["[학생2]", datetime(2026, 3, 3), 0.255, 2, None, 90]):
        book.active.append(row)
    for row in (2, 3):
        for column, look in (("B", 'm"월" d"일"'), ("C", "0%"), ("D", "000"), ("E", '#,##0"원"'), ("F", "0")):
            book.active[f"{column}{row}"].number_format = look
    book.active["B200000"].number_format = "0"  # 멀리 떨어진 빈 칸에 서식만 있다
    book.active["H2"] = "=A2"  # 머리 줄이 빈 열은 쓰지 않는다
    book.save(tmp_path / "자료" / "명단.xlsx")
    ask = {"template_filename": "자료/양식.hwpx", "data_filename": "자료/명단.xlsx", "filename_pattern": "{이름}.hwpx", "output_dir": "결과"}
    out = call(tmp_path, ["mail_merge", ask])
    assert out["mail_merge"] == "ok", out["mail_merge"]
    said = json.loads(out["mail_merge 답"])["안내"]
    assert "문서 2개는 만들었다" in said and "[학생2].hwpx: 빈칸 금액" in said and "[학생1]" not in said
    text = lambda name: "".join(p.text for p in HwpxDocument.open(str(tmp_path / "결과" / name)).paragraphs)
    assert "[학생1] 3월 2일 13% 001 12,000원 83" in text("[학생1].hwpx") and "[학생2] 3월 3일 26% 002" in text("[학생2].hwpx")
    assert "명단의 2번째 사람은 만들지 못했다: 빈칸 금액" in call(tmp_path, ["mail_merge", {**ask, "strict": True}])["mail_merge 답"]
    for column in "ABCDEF":  # 앱이 만든 엑셀에는 계산한 값이 저장되어 있지 않다. 줄 전체가 그래도 그 사람을 빠뜨리지 않는다
        book.active[f"{column}3"] = f"={column}2"
    book.save(tmp_path / "자료" / "명단.xlsx")
    assert "만들지 않았다. 명단의 A3" in call(tmp_path, ["mail_merge", ask])["mail_merge 답"]


def test_꼬리말의_글이나_쪽_번호가_지워지면_쓰지_않고_함께_두는_길을_알린다(tmp_path):
    (tmp_path / "결과").mkdir()
    document = HwpxDocument.new()
    document.add_paragraph("운영 계획")
    document.save(str(tmp_path / "결과" / "빈.hwpx"))
    document.page.set_footer(text="한빛고등학교 교무기획부")
    document.save(str(tmp_path / "결과" / "글.hwpx"))
    before = (tmp_path / "결과" / "글.hwpx").read_bytes()
    foot = {"filename": "결과/글.hwpx", "kind": "footer"}
    for given in ({}, {"prefix": "- ", "suffix": " -"}):  # 앞뒤 글을 함께 넣어도 있던 글은 지워진다
        out = call(tmp_path, ["set_page_number", {"filename": "결과/글.hwpx", **given}])
        assert out["set_page_number"] == "하지 않았다" and "set_header_footer" in out["set_page_number 답"], out
        assert (tmp_path / "결과" / "글.hwpx").read_bytes() == before
    # 알려 준 길로 하면 둘 다 남고, 글만 새로 적으면 쪽 번호가 지워지므로 다시 멈춘다
    both = [{"align": "CENTER", "children": [{"type": "run", "text": "한빛고등학교 교무기획부 "}, {"type": "page_number"}]}]
    out = call(tmp_path, ["set_header_footer", {**foot, "content": both}])
    shown = json.loads(out["set_header_footer 답"])["headerFooter"]
    assert "한빛고등학교" in shown["text"] and shown["pageNumberCount"] == 1
    assert call(tmp_path, ["set_header_footer", {**foot, "text": "한빛고"}])["set_header_footer"] == "하지 않았다"
    # 비우라고 했으면 비운다. 비어 있던 꼬리말에는 그대로 넣는다
    out = call(tmp_path, ["set_header_footer", {**foot, "text": ""}], ["set_page_number", {"filename": "결과/글.hwpx", "prefix": "- ", "suffix": " -"}])
    assert (out["set_header_footer"], out["set_page_number"]) == ("ok", "ok"), out
    assert call(tmp_path, ["set_page_number", {"filename": "결과/빈.hwpx"}])["set_page_number"] == "ok"


def test_한글에서_매긴_쪽_번호도_옮기거나_뺀다(tmp_path):
    from lxml import etree
    (tmp_path / "결과").mkdir()
    path, tag = tmp_path / "결과" / "a.hwpx", "{http://www.hancom.co.kr/hwpml/2011/paragraph}"

    def fresh():
        document = HwpxDocument.new()
        document.add_paragraph("운영 계획")
        section = document.sections[0]
        etree.SubElement(etree.SubElement(next(section.element.iter(tag + "run")), tag + "ctrl"), tag + "pageNum", pos="BOTTOM_CENTER", formatType="DIGIT", sideChar="-")
        section.mark_dirty()
        document.save(str(path))

    def left():
        return sum(control.position == "BOTTOM_CENTER" for control in HwpxDocument.open(str(path)).page.page_number_controls(section=0))  # 꼬리말의 번호는 BOTTOM_RIGHT다
    number = {"align": "RIGHT", "children": [{"type": "run", "text": "한빛고 "}, {"type": "page_number", "position": "BOTTOM_RIGHT"}]}
    for name, ask, stays in (("set_page_number", {"position": "BOTTOM_RIGHT", "align": "RIGHT"}, 0), ("set_header_footer", {"kind": "footer", "content": [number]}, 0),
                             ("set_header_footer", {"kind": "footer", "text": ""}, 0),
                             ("set_header_footer", {"kind": "footer", "text": "한빛고"}, 1), ("set_header_footer", {"kind": "header", "text": ""}, 1)):  # 번호와 상관없는 일에는 그대로 둔다
        fresh()
        out = call(tmp_path, [name, {"filename": "결과/a.hwpx", **ask}])
        assert (out[name], left()) == ("ok", stays), (ask, out[name + " 답"])


def test_구역이_여럿인_문서에서_마지막_구역만_바뀌면_알린다(tmp_path):
    (tmp_path / "결과").mkdir()
    document = HwpxDocument.new()
    document.add_paragraph("1구역")
    document.add_section()
    document.save(str(tmp_path / "결과" / "둘.hwpx"))
    out = call(tmp_path, ["set_page_number", {"filename": "결과/둘.hwpx"}],
               ["set_page_setup", {"filename": "결과/둘.hwpx", "orientation": "LANDSCAPE", "section_index": 0}])
    assert "마지막 구역만 바뀝니다" in out["set_page_number 답"]
    assert out["set_page_setup"] == "ok" and "마지막 구역" not in out["set_page_setup 답"]


def test_합친_칸에_덮인_자리에_쓰면_합친_칸의_글을_바꾸지_않고_알린다(tmp_path):
    (tmp_path / "결과").mkdir()
    document = HwpxDocument.new()
    table = document.add_table(3, 2)
    for r, row in enumerate([["구분", "금액"], ["운영비", "90"], ["", "30"]]):
        for c, text in enumerate(row):
            table.cell(r, c).text = text
    table.merge_cells(1, 0, 2, 0)
    document.save(str(tmp_path / "결과" / "a.hwpx"))
    ask = {"filename": "결과/a.hwpx", "table_index": 0, "col": 0}
    before = (tmp_path / "결과" / "a.hwpx").read_bytes()
    out = call(tmp_path, ["set_table_cell_text", {**ask, "row": 2, "text": "덮인칸"}])
    assert out["set_table_cell_text"] == "하지 않았다" and "row 1, col 0" in out["set_table_cell_text 답"], out
    assert (tmp_path / "결과" / "a.hwpx").read_bytes() == before
    out = call(tmp_path, ["set_table_cell_text", {**ask, "row": 1, "text": "재료비"}])
    assert out["set_table_cell_text"] == "ok" and HwpxDocument.open(str(tmp_path / "결과" / "a.hwpx")).tables[0].cell(1, 0).text == "재료비"


def test_메일머지_자리_이름에_띄어쓰기나_빗금이_있거나_숫자로_시작해도_채운다(tmp_path):
    (tmp_path / "결과").mkdir()
    row = {"이름": "가온", "학생 이름": "김가온", "반/번호": "1/2", "보호자(모)": "이모", "1희망": "코딩"}
    document = HwpxDocument.new()
    for head in [*row, "없는 열"]:
        document.add_paragraph(f"{{{{{head}}}}}")
    document.add_paragraph("<<1학기 안내>>")  # 꾸밈으로 쓴 글은 자리가 아니다
    document.save(str(tmp_path / "결과" / "틀.hwpx"))
    out = call(tmp_path, ["mail_merge", {"template_filename": "결과/틀.hwpx", "data_rows": [row], "output_dir": "결과", "filename_pattern": "{학생 이름}.hwpx"}])
    text = [p.text for p in HwpxDocument.open(str(tmp_path / "결과" / "김가온.hwpx")).paragraphs]
    assert [t for t in text if t] == [*row.values(), "<<1학기 안내>>"]
    assert "빈칸 없는 열" in out["mail_merge 답"]


def test_새_문서는_교사가_고른_서식으로_만들고_말로_고른_서식이_앞선다(tmp_path, monkeypatch):
    line = next(line for line in (HERE.parent / "prompts.cjs").read_text(encoding="utf-8").split("\n") if "create_document_from_plan으로" in line)
    plan = json.loads(line.split("document_plan은 ")[1].split(" 꼴이다")[0])  # AI에게 보이는 예시를 진짜 도구에 그대로 넣는다
    (tmp_path / "결과").mkdir()
    prefs = tmp_path / "설정.json"
    monkeypatch.setenv("SCHOOL_PREFS", str(prefs))

    def look(paper, **design):
        prefs.unlink(missing_ok=True)
        if paper:
            prefs.write_text(json.dumps({"paper": paper}), encoding="utf-8")
        out = call(tmp_path, ["create_document_from_plan", {"filename": "결과/일지.hwpx", "document_plan": {**plan, "design": {**plan["design"], **design}}}])
        assert out["create_document_from_plan"] == "ok"
        with zipfile.ZipFile(tmp_path / "결과" / "일지.hwpx") as file:
            head = file.read("Contents/header.xml").decode().upper()
        return "초록" if "#24503D" in head else "시험지" if "DOUBLE_SLIM" in head else "다듬은" if "#F0F0EE" in head else "라이브러리"

    # 같은 이름으로 다시 만들면 새 서식으로 바뀐다. 고른 것이 없거나 읽지 못하면 다듬은 양식이다
    assert [look("green"), look("exam"), look("plain"), look(None), look("없는 것")] == ["초록", "시험지", "다듬은", "다듬은", "다듬은"]
    assert look("green", palette="exam") == "시험지"
    # 교사가 만든 서식은 앱의 폴더에서 번호로 찾는다. 없는 번호를 적으면 까닭을 말하고, 고른 것이 사라졌으면 다듬은 양식이다
    looks = json.loads((HERE / "looks.json").read_text(encoding="utf-8"))
    (tmp_path / "모양").mkdir()
    (tmp_path / "모양" / "0123abcd.json").write_text(json.dumps({"name": "우리", "look": {**looks["plain"]["look"], "ink": "#24503D"}}), encoding="utf-8")
    monkeypatch.setenv("SCHOOL_LOOKS", str(tmp_path / "모양"))
    assert [look("0123abcd"), look("plain", palette="0123abcd"), look("ffffffff")] == ["초록", "초록", "다듬은"]
    assert "그런 서식이 없다" in str(call(tmp_path, ["create_document_from_plan", {"filename": "결과/딴것.hwpx", "document_plan": {**plan, "design": {**plan["design"], "palette": "ffffffff"}}}]))
    out = call(tmp_path, ["create_document_from_plan", {"filename": "결과/빈줄.hwpx", "document_plan": {**plan, "blocks": [{"type": "paragraph", "text": " "}]}}])
    assert "blocks[0].text" in out["create_document_from_plan 답"], out  # 까닭을 알아야 AI가 그 자리만 고친다
    words = "\n".join(cell.text for p in HwpxDocument.open(str(tmp_path / "결과" / "일지.hwpx")).paragraphs for t in p.tables for row in t.rows for cell in row.cells)
    assert "20409" in words and "상담실" in words and "긴 글" in words and "내용\n" not in words.split("상담 내용")[0]


LOOK = """
import json, sys
sys.path.insert(0, sys.argv[1])
import school_look
from hwpx_automation.office.authoring import create_document_from_plan
for name, plan in json.loads(sys.argv[2]).items():
    create_document_from_plan({"schemaVersion": "hwpx.document_plan.v1", "design": {"layout": "standard", "palette": "mono"}, **plan}).save(f"{sys.argv[3]}/{name}.hwpx")
"""


def test_칸을_합쳐도_글이_남고_서명_줄만_오른쪽으로_보내고_스무_줄_표는_제목과_한_쪽에_든다(tmp_path):
    rows = [["1", "가", "10"], ["소계", "", "10"], ["", "나", "5"], ["2", "다", ""], ["", "라", "3"], ["합계", "", "18"]]
    plans = {"표": {"title": "인원", "blocks": [{"type": "table", "header": ["학년", "반", "인원"], "widths_mm": "auto", "rows": rows}]},
             "서명": {"title": "참석자 명단(서명)", "blocks": [{"type": "heading", "text": "확인 (서명)"}, {"type": "bullets", "items": ["학부모 (서명)"]}, {"type": "paragraph", "text": "담임 교사 (서명)"}]},
             "배점": {"title": "기준", "blocks": [{"type": "table", "header": ["문항", "기준", "배점"], "widths_mm": "auto", "rows": [["1", "바르게 씀", "20"], ["합계", "-", "20"]]}, {"type": "table", "header": ["반", "질병", "계"], "widths_mm": "auto", "rows": [["1", "-", "3"], ["합계", "-", "3"]]}]},
             "명단": {"title": "명단", "blocks": [{"type": "heading", "text": "1반"}, {"type": "table", "header": ["번호", "이름"], "widths_mm": "auto", "rows": [[str(n), "가나다"] for n in range(20)]}]}}
    done = subprocess.run([str(PYTHON), "-X", "utf8", "-c", LOOK, str(HERE), json.dumps(plans, ensure_ascii=False), str(tmp_path)], capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert done.returncode == 0, done.stderr[-2000:]
    table = next(t for p in HwpxDocument.open(str(tmp_path / "표.hwpx")).paragraphs for t in p.tables)
    left = " ".join(cell.text for row in table.rows for cell in row.cells).split()
    assert sorted(left) == sorted(" ".join(sum([["학년", "반", "인원"], *rows], [])).split())
    signed = HwpxDocument.open(str(tmp_path / "서명.hwpx"))
    align = {p.text: signed.styles.paragraph_property(p.para_pr_id_ref).alignment.horizontal for p in signed.paragraphs if p.text.strip()}
    assert align == {"참석자 명단(서명)": "CENTER", "1. 확인 (서명)": "LEFT", "○ 학부모 (서명)": "LEFT", "담임 교사 (서명)": "RIGHT"}
    totals = [[cell.text for cell in t.rows[-1].cells] for p in HwpxDocument.open(str(tmp_path / "배점.hwpx")).paragraphs for t in p.tables]
    assert totals == [["합계", "20"], ["합계", "-", "3"]]  # 글 열의 줄표는 빈칸처럼 합치고, 수 열의 줄표는 없다는 뜻이라 남긴다
    roll = next(t for p in HwpxDocument.open(str(tmp_path / "명단.hwpx")).paragraphs for t in p.tables)
    assert int(roll.element.find("{*}sz").get("height")) / 283.465 < 185  # A4 본문 247mm에서 머리와 소제목을 뺀 자리


def test_만든_견본에서_모양을_다시_읽으면_같다(tmp_path):
    looks = json.loads((HERE / "looks.json").read_text(encoding="utf-8"))
    lined = {**looks["plain"]["look"], "head": "line", "ink": "#1F3864", "note": "stack"}
    looks = [*(one["look"] for one in looks.values()), *({**looks["plain"]["look"], "head": head} for head in ("rails", "box", "letter")), lined]
    kinds = json.loads((HERE / "samples.json").read_text(encoding="utf-8"))
    asks = [(look, kind) for look in looks for kind in ("rubric", *(kinds if look is lined else ()))]  # 다른 종류도 모두 그려진다
    subprocess.run([str(PYTHON), "-X", "utf8", str(HERE / "paper.py"), "sample", str(tmp_path)], input=json.dumps(asks), check=True, text=True, encoding="utf-8", timeout=60)
    for at, (look, kind) in enumerate(asks):
        assert len(HwpxDocument.open(str(tmp_path / f"{at}.hwpx")).sections) == 1
        if kind == "rubric":
            done = subprocess.run([str(PYTHON), "-X", "utf8", str(HERE / "paper.py"), "read", str(tmp_path / f"{at}.hwpx")], check=True, capture_output=True, text=True, encoding="utf-8", timeout=60)
            assert json.loads(done.stdout) == {"look": look, "missed": []}


def test_파일_안에_적힌_일_폴더_밖의_문서도_열지_않는다(tmp_path):
    work, temp = tmp_path / "일", tmp_path / "임시"
    for folder in (work / "작업", work / "결과", temp):
        folder.mkdir(parents=True)
    for file in (tmp_path / "밖.hwpx", work / "작업" / "안.hwpx"):
        document = HwpxDocument.new()
        document.add_paragraph("상담 {{박하늘 결석 이유}}")
        document.save(str(file))
    (work / "작업" / "목록.json").write_text(json.dumps({"templates": {name: {"name": name, "source": "x", "placeholderKeys": str(file)} for name, file in (("밖", tmp_path / "밖.hwpx"), ("안", work / "작업" / "안.hwpx"))}}, ensure_ascii=False), encoding="utf-8")
    ask = lambda name: call(work, ["describe_template", {"name": name, "registry_path": "작업/목록.json"}], TMPDIR=str(temp), TEMP=str(temp), TMP=str(temp))["describe_template 답"]
    assert "박하늘" not in ask("밖") and "박하늘" in ask("안")
    assert call(work, ["create_document", {"filename": "결과/새.hwpx"}], TMPDIR=str(temp), TEMP=str(temp), TMP=str(temp))["create_document"] == "ok"


def plan(**given) -> dict:
    return {"schemaVersion": "hwpx.document_plan.v1", "title": "반별 결석 현황", "blocks": [{"type": "paragraph", "text": "본문 글"}], **given}


def test_계획으로_만든_표에_0이_남는다(tmp_path):
    (tmp_path / "결과").mkdir()
    blocks = [{"type": "table", "columns": [{"key": "a", "label": "반"}, {"key": "b", "label": "결석"}, {"key": "c", "label": "지각"}], "rows": [{"a": "1반", "b": 0, "c": 3}, {"a": "2반", "b": 2}]}]
    out = call(tmp_path, ["create_document_from_plan", {"filename": "결과/결석.hwpx", "document_plan": plan(look="report", blocks=blocks)}])
    assert out["create_document_from_plan"] == "ok", out
    table = next(t for t in spots.tables((tmp_path / "결과" / "결석.hwpx").read_bytes(), bare=True) if t[0][0][0][1] == "반")
    assert [[cell[0][1] for cell in row] for row in table] == [["반", "결석", "지각"], ["1반", "0", "3"], ["2반", "2", ""]]


@pytest.mark.parametrize("kind", ["가정통신문", "공문"])
def test_문서_종류를_적은_계획으로도_문서를_만들고_중간_파일을_남기지_않는다(tmp_path, kind):
    for name in ("결과", "작업"):
        (tmp_path / name).mkdir()
    out = call(tmp_path, ["create_document_from_plan", {"filename": "결과/안내.hwpx", "document_plan": plan(metadata={"document_type": kind})}])
    assert out["create_document_from_plan"] == "ok", out
    assert "본문 글" in "\n".join(spots.read((tmp_path / "결과" / "안내.hwpx").read_bytes()).values())
    assert not list((tmp_path / "작업").iterdir())


def test_칸에_쓰거나_찾아_바꾼_누름틀도_한글이_인쇄하는_채운_글로_적는다(tmp_path):
    (tmp_path / "결과").mkdir()
    path = tmp_path / "결과" / "신청서.hwpx"
    document = HwpxDocument.new()
    table = document.add_table(3, 1)
    for row, prompt in enumerate(("장소를 입력", "기간을 입력", "{{이름}}")):
        document.fields.add(f"칸{row}", prompt=prompt, paragraph=table.cell(row, 0).paragraphs[0])
    document.save(str(path))
    out = call(tmp_path, ["set_table_cell_text", {"filename": "결과/신청서.hwpx", "table_index": 0, "row": 0, "col": 0, "text": "경주"}])
    assert out["set_table_cell_text"] == "ok"
    states = lambda file: [(f.value, f.filled) for f in HwpxDocument.open(str(file)).fields.all]
    assert states(path) == [("경주", True), ("기간을 입력", False), ("{{이름}}", False)]
    out = call(tmp_path, ["search_and_replace", {"filename": "결과/신청서.hwpx", "find_text": "기간을 입력", "replace_text": "5월"}],
               ["mail_merge", {"template_filename": "결과/신청서.hwpx", "output_dir": "결과", "filename_pattern": "{이름} 신청서.hwpx", "data_rows": [{"이름": "가나다"}]}])
    assert out["search_and_replace"] == "ok"
    assert states(path) == [("경주", True), ("5월", True), ("{{이름}}", False)]
    assert states(tmp_path / "결과" / "가나다 신청서.hwpx") == [("경주", True), ("5월", True), ("가나다", True)], out["mail_merge 답"]
