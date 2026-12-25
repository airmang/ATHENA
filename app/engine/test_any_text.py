"""확장자를 모르는 파일도 내용이 글이면 이름, 전화, 학번을 가린다."""
import xml.dom.minidom
from pathlib import Path

import pytest

import athena_guard
import guard
import privacy

CASES = {
    "상담.html": '<!DOCTYPE html><html><head><title>상담</title></head><body><p>10월 3일 김민준 학생과 상담함. 010-1234-5678</p><table><tr><th>이름</th><th>학번</th></tr><tr><td>이서연</td><td>20315</td></tr></table><p>&#44608;&#54616;&#xB298; 학생은 결석함.</p></body></html>',
    "명단.xml": '<?xml version="1.0" encoding="UTF-8"?>\n<반><학생 학번="20315"><이름>김민준</이름><전화>010-1234-5678</전화></학생><학생 학번="20316" 이름="이서연"/></반>',
    "출석.py": '# 담당: 김민준 학생\nroster = {"이서연": 20315, "박지호": 20316}\nphone = "010-1234-5678"\nfor name, no in roster.items():\n    print(name, no)\n',
    "출석.js": 'const list = [{이름: "이서연", 학번: 20315}]\nconsole.log("김민준 학생", "010-1234-5678")\n',
    "명단.tsv": "번호\t이름\t학번\n1\t이서연\t20315\n2\t박지호\t20316\n3\t김민준\t20317\n",
    "접속.log": "2026-10-03 09:00 김민준 학생 로그인 010-1234-5678\n2026-10-03 09:01 이서연(20315) 결석\n",
    "반.yaml": "학생:\n  - 이름: 김민준\n    학번: 20315\n    전화: 010-1234-5678\n",
    "반.ini": "[학생]\n이름=김민준\n전화=010-1234-5678\n학번=20315\n",
    "일정.ics": "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:김민준 학생 상담\r\nDESCRIPTION:어머니 010-1234-5678\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
    "발표.srt": "1\n00:00:01,000 --> 00:00:03,000\n김민준 학생이 발표합니다.\n\n2\n00:00:04,000 --> 00:00:05,000\n이서연 학생도 나와 주세요.\n",
    "상담.tex": "\\documentclass{article}\n\\begin{document}\n\\section{김민준 학생 상담}\n이서연 학생의 연락처는 010-1234-5678이다.\n\\end{document}\n",
    "분석.R": 'd <- data.frame(이름=c("김민준", "이서연"))\n# 박지호 학생은 전학\n',
    "넣기.sql": "INSERT INTO student (no, name, phone) VALUES (20315, '김민준', '010-1234-5678');\n",
    "확장자 없음": "김민준 학생 010-1234-5678",
}
WORDS = ("김민준", "이서연", "박지호", "김하늘", "010-1234-5678", "20315", "20316", "20317", "44608")


def _athena(tmp_path):
    (tmp_path / "일").mkdir()
    one = athena_guard.Athena(tmp_path / "가리개", tmp_path / "일")
    one.call("initialize", {"protocol": "0.3", "host": {"name": "t", "version": "1"}, "profiles": ["ko-school"]})
    one.call("scope/open", {"scope": "가"})
    return one


def _mask(one, tmp_path, name, data):
    (tmp_path / name).write_bytes(data)
    out, = one.call("mask", {"scope": "가", "files": [{"id": "f", "path": str(tmp_path / name), "out": str(tmp_path / "나감")}]})["files"]
    return Path(out["path"]), out


@pytest.mark.parametrize("code", ["utf-8", "cp949", "utf-16"])
def test_글로_된_파일은_형식을_몰라도_가리고_되돌린다(tmp_path, code):
    one = _athena(tmp_path)
    for name, text in CASES.items():
        made, _ = _mask(one, tmp_path, name, text.encode(code))
        got = made.read_bytes().decode("utf-8")
        assert not [w for w in WORDS if w in got], (name, got)
        assert made.suffix == Path(name).suffix
        if name.endswith(".py"):
            compile(got, name, "exec")
        if name.endswith(".xml"):
            xml.dom.minidom.parseString(got.encode())
        assert one.call("check", {"scope": "가", "files": [{"id": "f", "path": str(made)}]})["clean"]
        back, = one.call("restore", {"scope": "가", "files": [{"id": "f", "path": str(made), "out": str(tmp_path / "돌아옴")}]})["files"]
        assert Path(back["path"]).read_bytes().decode("utf-8") == privacy._decode(text.encode(code)), name


def test_뒤늦게_안_이름도_놓인_사본에서_다시_가린다(tmp_path):
    one = _athena(tmp_path)
    made, _ = _mask(one, tmp_path, "메모.py", 'word = "솔빛마루"\n'.encode())
    assert "솔빛마루" in made.read_text(encoding="utf-8")
    one.call("mask", {"scope": "가", "texts": {"t": "솔빛마루"}, "hide": ["솔빛마루"]})
    ask = {"scope": "가", "files": [{"id": "f", "path": str(made)}]}
    assert one.call("check", ask)["left"] == ["f"]
    again, = one.call("mask", {"scope": "가", "marked": True, "reapply": True, "files": [{"id": "f", "path": str(made), "out": str(tmp_path / "다시")}]})["files"]
    assert "솔빛마루" not in Path(again["path"]).read_text(encoding="utf-8")


def test_글이_아니거나_한글을_부호로_적은_파일은_받지_않는다(tmp_path):
    one = _athena(tmp_path)
    for name, data in {"a.mp4": b"\0\0\0 ftyp", "b.rtf": rb"{\rtf1\ansi \'b1\'e8}", "c.eml": b"Subject: x\r\nContent-Transfer-Encoding: base64\r\n\r\n6rmA", "d.vcf": b"BEGIN:VCARD\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=EA=B9=80\r\n",
                       "e.bin": b"\xff\x01\x02", "f.dat": b"%PDF-1.4 abc"}.items():
        with pytest.raises(guard.Fault) as fault:
            _mask(one, tmp_path, name, data)
        assert fault.value.code == -32004, name


def test_웹_문서에_적어_넣은_그림은_살피지_못했다고_알린다(tmp_path):
    _, out = _mask(_athena(tmp_path), tmp_path, "a.html", b'<p>x</p><img src="data:image/png;base64,' + b"iVBOR" * 900 + b'">')
    assert out["unread"] == ["image"]


@pytest.mark.parametrize("name", ["2026.12.24 김민준 학생 상담", "3.5 김민준 상담", "v1.010-1234-5678", "가.김민준", "상담.20315", "3.5_김민준_상담.txt", "010.1234.5678"])
def test_점이_든_이름은_확장자_자리의_글도_가린다(tmp_path, name):
    one = _athena(tmp_path)
    one.call("mask", {"scope": "가", "texts": {"t": "김민준 학생 학번 20315"}})
    made, _ = _mask(one, tmp_path, name, "오늘 상담했다".encode())
    assert not [w for w in ("김민준", "1234", "20315") if w in made.name], made.name
    assert one.call("check", {"scope": "가", "files": [{"id": "f", "path": str(made)}]})["clean"]
    # 뒤늦게 안 말이 확장자 자리에 있어도 다시 가린다
    late, _ = _mask(one, tmp_path, "모둠.솔빛마루", "오늘 상담했다".encode())
    again, = one.call("mask", {"scope": "가", "marked": True, "reapply": True, "hide": ["솔빛마루"], "files": [{"id": "f", "path": str(late), "out": str(tmp_path / "다시")}]})["files"]
    assert "솔빛마루" not in again["name"]


def test_진짜_확장자만_뗀다():
    assert [privacy.parted(n) for n in ("a.b.hwpx", "소리.mp4", "묶음.7z", "3.5 상담", "가.김민준", "자료.20315", ".env", "글")] == [
        ("a.b", ".hwpx"), ("소리", ".mp4"), ("묶음", ".7z"), ("3.5 상담", ""), ("가.김민준", ""), ("자료.20315", ""), (".env", ""), ("글", "")]


@pytest.mark.parametrize("text", ['{"이름":"김민준",}', '{"이름":"김민준"}\n{"이름":"이서연", "학번":20315}\n', '{"이름":"김민준", 쓰다 만'])
def test_문법이_틀리거나_한_줄에_하나씩_적은_json은_글로_보고_가린다(tmp_path, text):
    one = _athena(tmp_path)
    made, _ = _mask(one, tmp_path, "자료.json", text.encode())
    got = made.read_text(encoding="utf-8")
    assert not [w for w in WORDS if w in got], got
    ask = {"scope": "가", "files": [{"id": "f", "path": str(made)}]}
    assert one.call("check", ask)["clean"]
    back, = one.call("restore", {"scope": "가", "files": [{**ask["files"][0], "out": str(tmp_path / "돌아옴")}]})["files"]
    assert Path(back["path"]).read_text(encoding="utf-8") == text
    late, = one.call("mask", {"scope": "가", "marked": True, "reapply": True, "hide": ["이름"], "files": [{**ask["files"][0], "out": str(tmp_path / "다시")}]})["files"]
    assert '"이름"' not in Path(late["path"]).read_text(encoding="utf-8")
