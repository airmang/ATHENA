"""python-hwpx-automation의 한글 문서 도구 전부(hwpx_tools.py)를 그 파이썬(app/hwpx-tools)으로 켜서 불러 본다. 그 환경이 없으면 건너뛴다."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from hwpx import HwpxDocument

HERE = Path(__file__).parent
PYTHON = HERE.parent / "hwpx-tools" / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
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


def call(work: Path, *calls) -> dict:
    done = subprocess.run([str(PYTHON), "-X", "utf8", "-c", CALL, str(HERE), json.dumps(calls, ensure_ascii=False)], capture_output=True, text=True,
                          encoding="utf-8", env={**os.environ, "SCHOOL_WORK_DIR": str(work)}, timeout=120)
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
