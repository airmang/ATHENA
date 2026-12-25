"""hwpx-school 도구를 앱이 감싼 것(school.py)을 직접 불러 본다. hwpx-school이 이 PC에 없으면 건너뛴다."""
import json
import os
import shutil
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest
from hwpx import HwpxDocument

ROOT = Path(os.environ.get("HWPX_SCHOOL_ROOT") or Path(__file__).parents[2] / "dist" / "engine" / "hwpx-school")
PYTHON = ROOT / "mcp" / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
pytestmark = pytest.mark.skipif(not PYTHON.exists(), reason="hwpx-school이 없다")
CALL = """import json, sys
sys.path.insert(0, sys.argv[1]); sys.stdout.reconfigure(encoding="utf-8")
import school
out = []
for name, args in json.loads(sys.stdin.read()):
    try: out.append(school.tools[name].fn(**args))
    except Exception as error: out.append({"오류": str(error)})
print(json.dumps(out, ensure_ascii=False, default=str))"""


@pytest.fixture
def work(tmp_path):
    for name in ("자료", "양식", "결과", "작업"):
        (tmp_path / name).mkdir()
    asked = []

    class App(BaseHTTPRequestHandler):
        def do_POST(self):
            asked.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            body = json.dumps({"ok": "학교 양식에도 넣었다."}).encode()
            self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

        def log_message(self, *args):
            pass

    app = HTTPServer(("127.0.0.1", 0), App)
    threading.Thread(target=app.serve_forever, daemon=True).start()
    (tmp_path / "앱.json").write_text(json.dumps({"port": app.server_port, "key": "k"}), encoding="utf-8")

    def call(*calls):
        done = subprocess.run([str(PYTHON), "-X", "utf8", "-c", CALL, str(Path(__file__).parent)], input=json.dumps(calls), capture_output=True, encoding="utf-8",
                              env={**os.environ, "SCHOOL_WORK_DIR": str(tmp_path), "HWPX_SCHOOL_ROOT": str(ROOT), "SCHOOL_PICTURES": str(tmp_path.parent / "그림")}, timeout=600)
        assert done.returncode == 0, done.stderr[-2000:]
        return json.loads(done.stdout)
    yield tmp_path, call, asked
    app.shutdown()


def form(path: Path, title: str = "출장 신청서") -> None:
    document = HwpxDocument.new()
    document.add_paragraph(title)
    table = document.add_table(2, 2)
    table.set_cell_text(0, 0, "성명"); table.set_cell_text(1, 0, "출장지")
    document.save(str(path))


def test_등록한_서식은_칸이_다_맞으면_학교_양식에_넣고_시험지_양식과_이름을_나눠_쓴다(work):
    folder, call, asked = work
    form(folder / "자료" / "출장 신청서.hwpx"); form(folder / "양식" / "가정통신문.hwpx")
    kit = {"이름": "가온고-출장", "서식": {"출장신청서": {"파일": "출장신청서.hwpx", "칸": {"성명": "성명 > right", "출장지": "출장지 > right"}}}}
    out = call(["form_register", {"form_file": "자료/출장 신청서.hwpx", "kit": "가온고-출장", "name": "출장신청서"}],
               ["exam_kit_read", {"name": "가온고-출장", "file": "출장신청서.빈칸.json"}],
               ["form_check_mapping", {"kit": "가온고-출장"}],  # 아직 짝짓지 않았다
               ["exam_kit_write", {"name": "가온고-출장", "file": "kit.json", "content": '{"boxes": {}, "form": {}}'}],
               ["exam_kit_write", {"name": "가온고-출장", "file": "habits.json", "content": "{}"}],
               ["exam_kit_write", {"name": "가온고-출장", "file": "kit.json", "content": json.dumps(kit, ensure_ascii=False)}])
    assert out[0]["상태"] == "완성" and "성명 > right" in out[1]["글"] and out[2]["상태"] != "완성" and "오류" in out[3] and "오류" in out[4] and "오류" not in out[5]
    assert not asked  # 덜 맞춘 서식은 학교 양식에 넣어 달라고 하지 않는다
    out = call(["form_check_mapping", {"kit": "가온고-출장"}], ["form_check_mapping", {"kit": "학교폭력"}],
               ["exam_kit_draft", {"form_file": "자료/출장 신청서.hwpx", "name": "가온고-출장"}],
               ["exam_kit_draft", {"form_file": "자료/출장 신청서.hwpx", "name": "가온고-원안지"}],
               ["form_register", {"form_file": "자료/출장 신청서.hwpx", "kit": "가온고-원안지"}],
               ["list_school_forms", {}], ["exam_from_hwp", {"hwp_file": "자료/출장 신청서.hwpx"}])
    assert "학교 양식에도 넣었다" in out[0]["안내"] and [a["path"] for a in asked] == ["가온고-출장"]  # 앱에 든 견본(학교폭력)은 넣지 않는다
    assert out[2]["상태"] == "멈춤" and out[3]["상태"] == "완성" and out[4]["상태"] == "멈춤"  # 서식과 시험지 양식은 같은 이름을 쓰지 못한다
    assert "가온고-출장(서식)" in out[5]["안내"] and "원안지" not in out[5]["안내"] and "가정통신문.hwpx" in out[5]["안내"]  # 덜 끝낸 원안지는 등록된 양식이 아니다
    assert "--kit" not in json.dumps(out[6], ensure_ascii=False) and "TODO" not in json.dumps(out[6], ensure_ascii=False)
    assert json.loads((folder / "학교양식" / ".초안" / "가온고-원안지" / "kit.json").read_text(encoding="utf-8"))["kit"] == "가온고-원안지"


def test_가린_표시가_든_이름으로는_등록을_시작하지_않는다(work):
    folder, call, asked = work
    form(folder / "자료" / "[학생1].hwpx")
    out = call(["exam_kit_draft", {"form_file": "자료/[학생1].hwpx", "name": "가온고-[학생1]"}],
               ["form_register", {"form_file": "자료/[학생1].hwpx", "kit": "가온고-[학생1]"}],
               ["form_register", {"form_file": "자료/[학생1].hwpx", "kit": "가온고-출장", "name": "[학생1]"}])
    assert all(o["상태"] == "멈춤" and "다른 이름" in o["안내"] for o in out) and not asked
    assert not list((folder / "학교양식").rglob("*.hwpx"))


def test_한_줄_본문은_글이고_실제로_있는_파일만_경로로_본다(work):
    folder, call, _ = work
    (folder / "작업" / "본문.txt").write_text("1. 관련: 계획.hwpx  끝.", encoding="utf-8")
    (folder.parent / "밖.txt").write_text("밖", encoding="utf-8")
    out = call(["gian_check", {"text": "1. 관련: 계획.hwpx"}], ["gian_check", {"text": "작업/없는 본문.txt"}], ["gian_check", {"text": "작업/본문.txt"}], ["gian_check", {"text": "../밖.txt"}])
    assert (folder / "작업" / "기안" / "검사할_본문.txt").read_text(encoding="utf-8") == "작업/없는 본문.txt"  # 일 폴더의 자리를 붙여 검사하지 않는다
    assert any("끝" in line for line in out[0]["고칠_곳"]) and out[2]["상태"] == "완성" and out[3]["상태"] == "멈춤" and "밖의 파일" in out[3]["안내"]


def test_만든_문서만_결과_폴더에_두고_낱장과_확인본은_작업_폴더에_남긴다(work):
    folder, call, _ = work
    document = HwpxDocument.new()
    for line in ("상 장", "{{상명}}", "{{수상자}}", "위 학생은 2026학년도 교내 대회에서 우수한 성적을 거두었기에 이 상장을 줌"):
        document.add_paragraph(line)
    document.save(str(folder / "자료" / "상장.hwpx"))
    (folder / "자료" / "수상자.csv").write_text("이름,상명\n학생A,최우수상\n학생B,우수상\n학생C,장려상\n", encoding="utf-8")
    (folder / "작업" / "규칙.json").write_text(json.dumps({"바꾸기": [{"찾기": "2026학년도", "바꿀글": "2027학년도"}]}, ensure_ascii=False), encoding="utf-8")
    out = call(["form_register", {"form_file": "자료/상장.hwpx", "kit": "가온고-상장", "name": "상장"}],
               ["form_merge", {"names_file": "자료/수상자.csv", "kit": "가온고-상장", "form": "상장", "out_dir": "결과"}],
               ["renew_document", {"source_file": "자료/상장.hwpx", "rules_json": "작업/규칙.json", "out_file": "결과/2027 상장.hwpx"}],
               ["renew_document", {"source_file": "자료/상장.hwpx", "rules_json": "작업/규칙.json", "out_file": "결과/2027 상장.hwpx"}])
    assert "3장" in out[1]["안내"], out[1]
    results = sorted(f.name for f in (folder / "결과").iterdir())
    assert results == ["2027 상장.hwpx", "상장_수상자 모아찍기.hwpx"], results  # 낱장 세 장, 확인본, 다시 만들 때의 .bak은 없다
    assert out[1]["파일"]["한 번에 인쇄할 파일"] == "결과\\상장_수상자 모아찍기.hwpx".replace("\\", os.sep) and "상장_수상자 모아찍기.hwpx" in out[1]["안내"]
    assert len(list((folder / "작업" / "상장_수상자").glob("*.hwpx"))) == 4 and (folder / "작업" / "2027 상장_확인본.hwpx").exists()
    # 한 사람 것만 만들면 모아 찍을 파일이 없어 낱장이 결과다. 폴더 없이 적은 자리도 작업 폴더에서 만든다
    (folder / "자료" / "한명.csv").write_text("이름,상명\n학생D,공로상\n", encoding="utf-8")
    one = call(["form_merge", {"names_file": "자료/한명.csv", "kit": "가온고-상장", "form": "상장", "out_dir": "공로상"}])[0]
    assert (folder / "작업" / "공로상").is_dir() and not (folder / "공로상").exists(), one
    assert len(list((folder / "결과").iterdir())) == 3 and "결과 폴더에 둔 문서" in one["안내"], one
    draft = call(["renew_document", {"source_file": "자료/상장.hwpx", "rules_json": "작업/규칙.json", "out_file": "작업/끼워 넣을 것.hwpx"}])[0]
    assert (folder / "작업" / "끼워 넣을 것.hwpx").exists() and len(list((folder / "결과").iterdir())) == 3 and "교사에게는 보이지 않는다" in draft["안내"], draft  # 작업 폴더를 짚어 만든 것은 결과에 올리지 않는다
    assert out[3]["파일"] == {"제출본": "결과\\2027 상장.hwpx".replace("\\", os.sep), "확인본(바뀐 곳 형광펜)": "작업\\2027 상장_확인본.hwpx".replace("\\", os.sep)}


def test_사진은_이름표로만_적고_원본은_작업_폴더_밖에_두어도_문서에_들어간다(work):
    import zipfile
    folder, call, _ = work
    kit, pictures = ROOT / "report" / "kits" / "standard", folder.parent / "그림"
    pictures.mkdir()
    for n in (1, 2, 3):
        shutil.copy2(kit / "예시그림" / f"활동{n}.png", pictures / f"사진{n}.png")
    plan = (kit / "예시_결과보고.json").read_text(encoding="utf-8")
    for n in (1, 2, 3):
        plan = plan.replace(f"예시그림/활동{n}.png", f"사진{n}.png")
    (folder / "작업" / "결과보고.json").write_text(plan, encoding="utf-8")
    (folder / "작업" / "문제.md").write_text("---\nkit: standard\ntitle: 그림 문항\ntotal: 2\n---\n\n## 그림을 보고 답하시오. {2점}\n![수업 장면](사진1.png){width=6cm}\n:::서술칸 2줄\n:::정답\n모둠 토의\n:::\n", encoding="utf-8")
    out = call(["report_build", {"plan_json": "작업/결과보고.json", "out_file": "결과/결과보고.hwpx"}], ["assessment_build", {"manuscript": "작업/문제.md"}],
               ["form_scan", {"form_file": str(pictures / "사진1.png")}], ["form_scan", {"form_file": "../그림/사진1.png"}], ["gian_check", {"text": "../그림/사진1.png"}])
    assert out[0]["상태"] in ("완성", "확인할 곳 있음") and "사진" not in json.dumps(out[0].get("확인할_곳", ""), ensure_ascii=False), out[0]
    originals = {(pictures / f"사진{n}.png").read_bytes() for n in (1, 2, 3)}
    inside = lambda file: {z.read(name) for z in [zipfile.ZipFile(file)] for name in z.namelist() if name.startswith("BinData/")}
    assert originals <= inside(folder / "결과" / "결과보고.hwpx")  # 세 장이 문서에 들어갔다
    made = [file for file in (folder / "결과").glob("문제*.hwpx")]
    assert made and all((pictures / "사진1.png").read_bytes() in inside(file) for file in made), out[1]
    # 원본과 그 자리는 AI 쪽에 남지 않는다. 사본으로 둔 계획과 원고도 치운다
    import tempfile
    said = json.dumps(out, ensure_ascii=False)
    assert not any(place in said for root in (pictures, Path(tempfile.gettempdir())) for place in (str(root), str(root).replace("\\", "/"), json.dumps(str(root))[1:-1])), out
    assert sorted(f.name for f in pictures.iterdir()) == ["사진1.png", "사진2.png", "사진3.png"]
    assert not [f for f in folder.rglob("*") if f.is_file() and f.suffix != ".hwpx" and (f.read_bytes() in originals or str(pictures).encode() in f.read_bytes())]
    assert out[2]["상태"] == out[3]["상태"] == "멈춤" and "밖의 파일" in out[3]["안내"] and "PNG" not in json.dumps(out[4])  # 도구로는 원본을 읽지 못한다


def test_원안지_등록은_값의_꼴이_틀리면_마치지_않고_까닭을_한_줄로_알린다(work):
    folder, call, asked = work
    kits = ROOT / "exam" / "kits" / "synthetic"
    shutil.copy2(kits / "synthetic_form.hwpx", folder / "자료" / "원안지.hwpx")
    assert call(["exam_kit_draft", {"form_file": "자료/원안지.hwpx", "name": "가온고"}])[0]["상태"] == "완성"
    draft = json.loads(call(["exam_kit_read", {"name": "가온고", "file": "kit.json"}])[0]["글"])
    # 학교-등록 안내가 완전한 예라고 가리키는 킷. 읽을 수 없으면 AI가 값의 꼴을 인터넷에서 찾는다
    assert json.loads(call(["exam_kit_read", {"name": "가온고", "file": "견본.json"}])[0]["글"])["kit"] == "synthetic"
    good = {**json.loads((kits / "kit.json").read_text(encoding="utf-8")), "kit": "가온고", "form": draft["form"]}
    finish = lambda change: call(["exam_kit_write", {"name": "가온고", "file": "kit.json", "content": json.dumps({**good, **change}, ensure_ascii=False)}], ["exam_kit_finish", {"name": "가온고"}])[1]
    # 꼴이 틀린 값은 양식 검사를 지나가 시험지를 만들 때 파이썬 오류로 멈췄다. 읽다 난 오류도 Traceback이 아니라 까닭으로 준다
    for change, why in (({"metrics": {**good["metrics"], "full": "1068"}}, "metrics.full: 수이어야 하는데 글이다"), ({"trim": "none"}, "trim: { } 묶음이어야 하는데 글이다"), ({"tailbox": None}, "tailbox: { } 묶음이어야 하는데 null이다"),
                        ({"styles": {"normal": "바탕글"}}, "KeyError"), ({"number": {"mode": "auto"}}, "number.mode 'auto'"), ({"form": "원안지.hwpx"}, "form.basename")):
        out = finish(change)
        assert out["상태"] == "확인할 곳 있음" and why in out["고칠_곳"][0] and "Traceback" not in out["고칠_곳"][0], out
    # 양식 검사는 지나가지만 조판할 때에야 읽는 값은 짧은 원고로 한 번 짜 봐서 잡는다. 문항 머리를 못 찾는 번호 꼴과 없는 총쪽수 자리도 여기서 걸린다
    for change, why in (({"number": {k: v for k, v in good["number"].items() if k != "sample_pattern"}}, "시험 조판을 하다 멈췄다. KeyError: 'sample_pattern'"),
                        ({"set_marker": {**good["set_marker"], "char_height": 1000}}, "시험 조판을 하다 멈췄다. ValueError: 양식이 바뀌었다: 세트 표지"),
                        ({"number": {**good["number"], "format": "({n}) "}}, "문항 머리를 0개 찾았다"),
                        ({"text_slots": [{**slot, "find": "없는 글"} if slot["name"] == "총쪽수" else slot for slot in good["text_slots"]]}, "총쪽수")):
        out = finish(change)
        assert out["상태"] == "확인할 곳 있음" and why in out["고칠_곳"][0] and "Traceback" not in out["고칠_곳"][0], out
    # hwpx-school의 등록 점검은 등록 중인 양식을 찾지 못해 숨긴다. 그 점검이 보는 모르는 칸 이름은 마치기가 잡는다(915f44c부터)
    assert call(["exam_form_check", {"kit": "가온고"}]) == [{"오류": "'exam_form_check'"}]
    if "def exam_form_check" in (ROOT / "mcp" / "hwpx_school_mcp" / "server.py").read_text(encoding="utf-8"):
        out = finish({"text_slots": [*good["text_slots"], {**good["text_slots"][0], "name": "인쇄", "fill": "{인쇄}"}]})
        assert out["상태"] == "확인할 곳 있음" and "모르는 칸 이름 {인쇄}" in out["고칠_곳"][0], out
    # 견본과 달리 제목이 없는 상자(null)는 엔진이 받는 값이라 꼴로 막지 않는다. 만점을 받지 않고 논술형이 꼭 있어야 하는 양식도 지나가고, 마치면 머리 값이 들어간 자리를 알린다
    assert not asked and "채운 자리: 학년도·학기·차, 학년, 과목" in finish({"boxes": {**good["boxes"], "보기": {**good["boxes"]["보기"], "title": None, "title_match": None}}, "front_matter": {"required": [*good["front_matter"]["required"], "논술형", "답항"], "optional": ["대상"]}})["안내"] and [a["path"] for a in asked] == ["가온고"]
    # 시험지 도구의 form은 원안지 파일이라 작업 폴더 안의 자리로 받고, 서식 도구의 form은 이름이라 자리를 받지 않는다
    (folder / "작업" / "시험.md").write_text("---\n---\n", encoding="utf-8")
    out = call(["exam_build", {"manuscript": "작업/시험.md", "kit": "가온고", "form": "자료/원안지.hwpx", "out_dir": "결과"}], ["exam_build", {"manuscript": "작업/시험.md", "kit": "가온고", "form": "../원안지.hwpx"}],
               ["form_merge", {"names_file": "작업/시험.md", "kit": "가온고", "form": "자료/원안지.hwpx"}])
    assert "밖의 파일" not in out[0]["안내"] and "이름만" not in out[0]["안내"] and "밖의 파일" in out[1]["안내"] and "이름만" in out[2]["안내"], out


def test_답에_든_윈도_계정_이름은_적는_꼴이_달라도_지운다(tmp_path):
    code = """import os, sys
os.path.expanduser = lambda path: r"C:\\Users\\KimGyuri"
sys.path.insert(0, sys.argv[1]); sys.stdout.reconfigure(encoding="utf-8")
import school
for text in (r"C:\\Users\\KimGyuri\\a.hwpx", "c:/users/kimgyuri/a.hwpx", r"c:\\\\users\\\\kimgyuri\\\\a.hwpx", r"C:\\Users\\KIMGYU~1\\a.hwpx", "c:/users/kimgyu~1/a.hwpx"):
    print(school.clean([text])[0])
print(school.clean("3/4쪽, 자료/users.xlsx"))"""
    done = subprocess.run([PYTHON, "-c", code, str(Path(__file__).parent)], cwd=tmp_path, env={**os.environ, "SCHOOL_WORK_DIR": str(tmp_path)}, capture_output=True, encoding="utf-8", timeout=60)
    assert done.stdout.splitlines() == ["a.hwpx"] * 5 + ["3/4쪽, 자료/users.xlsx"], done.stderr


def test_보호를_켠_일의_엔진은_원고와_설정_안에_적힌_일_폴더_밖의_파일을_열지_않는다(work, monkeypatch):
    import zipfile
    folder, call, _ = work
    kit, away = ROOT / "report" / "kits" / "standard", folder.parent / "교사 문서"
    away.mkdir()
    shutil.copy2(kit / "예시그림" / "활동1.png", away / "증명사진.png")
    form(away / "상담기록.hwpx", "비밀 상담 기록"); form(folder / "자료" / "신청서.hwpx")
    picture, record = (away / "증명사진.png").read_bytes(), (away / "상담기록.hwpx").read_bytes()
    (folder / "작업" / "값.json").write_text(json.dumps({"성명": "가", "출장지": "나"}, ensure_ascii=False), encoding="utf-8")
    kits = {"이름": "가온고-출장", "서식": {"출장신청서": {"파일": "../../../교사 문서/상담기록.hwpx", "칸": {"성명": "성명 > right", "출장지": "출장지 > right"}}}}

    def build(place):
        (folder / "작업" / "계획.json").write_text((kit / "예시_결과보고.json").read_text(encoding="utf-8").replace("예시그림/활동1.png", place), encoding="utf-8")
        (folder / "작업" / "문제.md").write_text(f"---\nkit: standard\ntitle: 그림 문항\ntotal: 2\n---\n\n## 그림을 보고 답하시오. {{2점}}\n![수업 장면]({place}){{width=6cm}}\n:::서술칸 2줄\n:::정답\n모둠 토의\n:::\n", encoding="utf-8")
        return call(["report_build", {"plan_json": "작업/계획.json", "out_file": "결과/보고.hwpx"}], ["assessment_build", {"manuscript": "작업/문제.md"}])
    inside = lambda: b"".join(z.read(name) for file in folder.rglob("*.hwpx") for z in [zipfile.ZipFile(file)] for name in z.namelist())
    for place in ("../../교사 문서/증명사진.png", (away / "증명사진.png").as_posix()):
        assert all(out["상태"] == "멈춤" and "폴더 밖의 파일" in out["안내"] for out in build(place))
    call(["form_register", {"form_file": "자료/신청서.hwpx", "kit": "가온고-출장", "name": "출장신청서"}])
    out = call(["exam_kit_write", {"name": "가온고-출장", "file": "kit.json", "content": json.dumps(kits, ensure_ascii=False)}], ["form_check_mapping", {"kit": "가온고-출장"}],
               ["form_fill", {"kit": "가온고-출장", "fill_json": "작업/값.json", "out_file": "결과/신청.hwpx"}],
               ["form_mark", {"kit": "가온고-출장", "name": "출장신청서", "pairs": {"비밀 상담 기록": "바꾼 글"}}])
    assert (away / "상담기록.hwpx").read_bytes() == record  # 교사의 원본을 고치지 않는다
    assert picture not in inside() and "비밀 상담 기록".encode() not in inside() and "비밀 상담" not in json.dumps(out, ensure_ascii=False)
    monkeypatch.setenv("SCHOOL_OPEN", "1")  # 보호를 끈 일에는 두지 않는다
    assert build((away / "증명사진.png").as_posix())[1]["상태"] in ("완성", "확인할 곳 있음") and picture in inside()
