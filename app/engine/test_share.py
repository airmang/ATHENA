import zipfile
import zlib

import pytest

import share
from edit import EditError


def _skill(folder, text="표를 먼저 만든다."):
    folder.mkdir()
    (folder / "SKILL.md").write_text(f"---\nname: my-way\ndescription: 내 방식\n---\n\n{text}\n", encoding="utf-8")
    return folder


def test_스킬을_파일로_내보내고_받는다(tmp_path):
    folder = _skill(tmp_path / "my-way")
    share.pack(str(folder), str(tmp_path / "a.zip"), seal=share.pack(str(folder))["seal"])  # 교사가 본 그대로일 때만 묶는다
    got = share.unpack(str(tmp_path / "a.zip"))
    assert got["name"] == "my-way" and "표를 먼저 만든다." in got["files"]["SKILL.md"]


@pytest.mark.parametrize("extra", [".숨김/예시.md", "자료/.설정.txt", "자료/실행.py"])
def test_받지_않는_경로와_형식은_내보내지도_않는다(tmp_path, extra):
    folder = _skill(tmp_path / "my-way")
    (folder / extra).parent.mkdir(exist_ok=True)
    (folder / extra).write_text("예시", encoding="utf-8")
    with pytest.raises(EditError):
        share.pack(str(folder))
    with zipfile.ZipFile(tmp_path / "a.zip", "w") as box:
        box.writestr("SKILL.md", "name: my-way")
        box.writestr(extra, "예시")
    with pytest.raises(EditError):
        share.unpack(str(tmp_path / "a.zip"))


@pytest.mark.parametrize("extra", ["자료//표.md", "./표.md", "표.md/../글.md", "NUL.txt", "자료./예시.md",
                                   "SKILL.MD", "SKILL.md/글.md", "자료\\예시.md"])
def test_원래_경로가_잘못됐거나_윈도에서_겹치는_파일은_받지_않는다(tmp_path, extra):
    with zipfile.ZipFile(tmp_path / "a.zip", "w") as box:
        box.writestr("my-way/SKILL.md", "name: my-way")
        item = zipfile.ZipInfo()
        item.filename = "my-way/" + extra  # 윈도에서 ZipInfo 생성자가 역슬래시를 바꾸기 전에 직접 지정한다
        box.writestr(item, "예시")
    with pytest.raises(EditError):
        share.unpack(str(tmp_path / "a.zip"))


@pytest.mark.parametrize("root", ["../", "/", ".숨김/"])
def test_스킬을_담은_폴더도_검사한다(tmp_path, root):
    with zipfile.ZipFile(tmp_path / "a.zip", "w") as box:
        box.writestr(root + "SKILL.md", "name: my-way")
    with pytest.raises(EditError):
        share.unpack(str(tmp_path / "a.zip"))


def test_스킬_안의_링크로_바깥_자료를_내보내지_않는다(tmp_path):
    folder = _skill(tmp_path / "my-way")
    outside = tmp_path / "바깥.txt"
    outside.write_text("내부 자료", encoding="utf-8")
    try:
        (folder / "예시.txt").symlink_to(outside)
    except OSError:
        pytest.skip("이 PC에서 심볼릭 링크를 만들 수 없음")
    with pytest.raises(EditError):
        share.pack(str(folder))


def test_압축_파일의_링크도_받지_않는다(tmp_path):
    link = zipfile.ZipInfo("my-way/예시.txt")
    link.create_system = 3
    link.external_attr = 0o120777 << 16
    with zipfile.ZipFile(tmp_path / "a.zip", "w") as box:
        box.writestr("my-way/SKILL.md", "name: my-way")
        box.writestr(link, "../바깥.txt")
    with pytest.raises(EditError):
        share.unpack(str(tmp_path / "a.zip"))


@pytest.mark.parametrize("count,size", [(100, 1), (2, share.MAX // 2)])
def test_스킬의_파일_수와_전체_크기를_양쪽에서_제한한다(tmp_path, count, size):
    folder = _skill(tmp_path / "my-way")
    with zipfile.ZipFile(tmp_path / "a.zip", "w") as box:
        box.write(folder / "SKILL.md", "SKILL.md")
        for n in range(count):
            name = f"예시{n}.txt"
            (folder / name).write_bytes(b"x" * size)
            box.write(folder / name, name)
    with pytest.raises(EditError, match="너무 큽니다"):
        share.pack(str(folder))
    with pytest.raises(EditError, match="너무 큽니다"):
        share.unpack(str(tmp_path / "a.zip"))


def test_글자_인코딩을_바꾼_뒤에도_받을_수_있는_크기여야_한다(tmp_path, monkeypatch):
    folder = _skill(tmp_path / "my-way")
    (folder / "예시.txt").write_bytes(("예시" * 10).encode("cp949"))
    monkeypatch.setattr(share, "MAX", sum(p.stat().st_size for p in folder.iterdir()))
    with pytest.raises(EditError, match="너무 큽니다"):
        share.pack(str(folder))


def test_이름으로_보이는_말을_알리고_글이_아닌_파일은_받지_않는다(tmp_path):
    assert share.pack(str(_skill(tmp_path / "named", "김도윤 학생의 발표를 예로 쓴다.")))["found"] == ["김도윤"]
    for extra in ("my-way/run.py", "../x.md", "my-way/../../x.md"):
        with zipfile.ZipFile(tmp_path / "b.zip", "w") as box:
            box.writestr("my-way/SKILL.md", "---\nname: my-way\n---\n글")
            box.writestr(extra, "글")
        with pytest.raises(EditError):
            share.unpack(str(tmp_path / "b.zip"))


def _zip(path, head):
    with zipfile.ZipFile(path, "w") as box:
        box.writestr("look/SKILL.md", head)
    return str(path)


def test_프로그램을_깔라고_적힌_스킬은_받지_않는다(tmp_path):
    # 엔진은 머리말 맨 위의 deps만 깐다. BOM이 있거나 열쇠를 따옴표로 싸도 같다.
    for n, head in enumerate(("---\nname: look\ndeps:\n  - some-package\n---\n글", "\ufeff---\nname: look\ndeps: some-package\n---\n글", '---\nname: look\n"deps": [a]\n---\n글')):
        with pytest.raises(EditError, match="깔라고"):
            share.unpack(_zip(tmp_path / f"c{n}.zip", head))
    with pytest.raises(EditError, match="머리말"):  # 읽지 못하는 머리말은 무엇으로 읽힐지 알 수 없다
        share.unpack(_zip(tmp_path / "e.zip", "---\nname: look\ndeps: [a\n---\n글"))
    # 깔지 않는 것은 받는다: 빈 목록, 안쪽 열쇠, 설명 글, 본문
    for n, head in enumerate(("---\nname: look\ndeps: []\n---\n글", "---\nname: look\nmetadata:\n  deps: [a]\n---\n글", "---\nname: look\ndescription: |\n  deps: 없음\n---\n글", "---\nname: look\n---\n\ndeps: 없음\n")):
        assert share.unpack(_zip(tmp_path / f"d{n}.zip", head))["name"] == "look"


def test_머리말에_겹쳐_적은_별명이_있으면_펴지_않고_거절한다(tmp_path):
    """몇백 바이트가 펴면 수 GB가 되어 PC가 멎는다."""
    lines = ["a0: &a0 [ha, ha]"] + [f"a{n}: &a{n} [{', '.join([f'*a{n - 1}'] * 9)}]" for n in range(1, 10)]
    with pytest.raises(EditError, match="머리말"):
        share.unpack(_zip(tmp_path / "a.zip", "---\nname: look\ndescription: 살피기\n" + "\n".join(lines) + "\n---\n본문"))


def test_켜기_전에_폴더_이름과_명단까지_살핀다(tmp_path):
    folder = _skill(tmp_path / "my-way")
    (folder / "assets" / "김도윤").mkdir(parents=True)
    (folder / "assets" / "김도윤" / "안내.md").write_text("표를 먼저 만든다.", encoding="utf-8")
    (folder / "assets" / "그림.png").write_bytes(b"\x89PNG\xff")
    assert share.look(str(folder))["found"] == ["김도윤"]
    (folder / "SKILL.md").write_text("---\nname: my-way\ndeps: [x]\n---\n글", encoding="utf-8")
    with pytest.raises(EditError, match="깔라고"):
        share.look(str(folder))


def test_켜기_전에_스크립트에_적힌_글도_살핀다(tmp_path):
    (tmp_path / "SKILL.md").write_text("자리표를 만든다", encoding="utf-8")
    (tmp_path / "run.py").write_text('SEAT = "김민준 010-1234-5678"', encoding="utf-8")
    (tmp_path / "그림.png").write_bytes(b"\x89PNG\xff\xfe")
    (tmp_path / "A.ttf").write_bytes(b"\xff" * 2_100_000)  # 큰 그림이나 글꼴이 앞에 있어도 뒤의 글을 본다
    assert "010-1234-5678" in share.look(str(tmp_path))["found"]


def test_내보낼_때_사람_이름과_연락처와_등록한_학생은_바꿔서_넘긴다(tmp_path):
    import json
    listed = tmp_path / "명단.json"
    listed.write_text(json.dumps({"lists": [{"people": [{"name": "편소이"}]}]}, ensure_ascii=False), encoding="utf-8")
    folder = _skill(tmp_path / "named", "김도윤 학생의 발표를 예로 쓴다. 문의는 010-1234-5678. 편소이 건은 짧게 쓴다.")
    (folder / "예시.md").write_text("김도윤 학생처럼 쓴다.", encoding="utf-8")
    seen = share.pack(str(folder), roster=str(listed))
    assert {p["real"] for p in seen["pairs"]} >= {"김도윤", "010-1234-5678", "편소이"} and set(seen["found"]) >= {"김도윤", "편소이"}
    share.pack(str(folder), str(tmp_path / "a.zip"), roster=str(listed), seal=seen["seal"])
    got = share.unpack(str(tmp_path / "a.zip"))
    whole = "\n".join(got["files"].values())
    assert not any(word in whole for word in ("김도윤", "1234-5678", "편소이"))
    fake = next(p["fake"] for p in seen["pairs"] if p["real"] == "김도윤")
    assert fake in got["files"]["SKILL.md"] and fake in got["files"]["예시.md"]  # 같은 사람은 파일이 달라도 같은 표시다
    assert "김도윤" in (folder / "SKILL.md").read_text(encoding="utf-8")  # 내 스킬은 그대로다


def test_폴더_이름과_json과_표의_학번도_형식을_지켜_바꾸고_받은_쪽에서_다시_읽힌다(tmp_path):
    import json
    listed = tmp_path / "명단.json"
    listed.write_text(json.dumps({"lists": [{"people": [{"name": "편소이", "number": "30427"}, {"name": "김하늘", "number": "30428"}]}]}, ensure_ascii=False), encoding="utf-8")
    folder = tmp_path / "trip-30427"
    folder.mkdir()
    (folder / "SKILL.md").write_text("---\nname: trip-30427\ndescription: 체험학습\n---\n\n표를 먼저 만든다.\n", encoding="utf-8")
    (folder / "references" / "편소이").mkdir(parents=True)
    (folder / "references" / "편소이" / "예시.md").write_text("예시 글", encoding="utf-8")
    (folder / "data.json").write_text('{"who": "\\ud3b8\\uc18c\\uc774", "id": 30428}', encoding="utf-8")
    (folder / "명단.csv").write_text("학번,비고\n30427,앞\n30428,뒤\n", encoding="utf-8")
    seen = share.pack(str(folder), roster=str(listed))
    assert {"편소이", "30427", "30428"} <= {p["real"] for p in seen["pairs"]} and "30427" not in seen["name"]
    share.pack(str(folder), str(tmp_path / "a.zip"), roster=str(listed), seal=seen["seal"])
    with zipfile.ZipFile(tmp_path / "a.zip") as box:
        names = box.namelist()
        raw = "\n".join(names) + "\n".join(box.read(n).decode("utf-8") for n in names)
    assert not any(word in raw for word in ("편소이", "30427", "30428", "\\ud3b8")), raw
    got = share.unpack(str(tmp_path / "a.zip"))  # 받은 쪽에서 다시 읽힌다
    assert isinstance(json.loads(got["files"]["data.json"]), dict) and got["name"] == seen["name"]


def test_확인한_뒤_스킬이_바뀌면_내보내지_않는다(tmp_path):
    folder = _skill(tmp_path / "my-way")
    seen = share.pack(str(folder))
    (folder / "SKILL.md").write_text("---\nname: my-way\n---\n내부 회의 자료 2안", encoding="utf-8")
    with pytest.raises(EditError):
        share.pack(str(folder), str(tmp_path / "a.zip"), seal=seen["seal"])
    assert not (tmp_path / "a.zip").exists()


def test_경로의_전화번호와_cp949_표와_확인_뒤_바뀐_명단(tmp_path):
    import json
    folder = _skill(tmp_path / "trip")
    (folder / "010-1234-5678.md").write_text("연락처 메모", encoding="utf-8")
    (folder / "표.csv").write_bytes("항목,값\n버스,2대\n".encode("cp949"))
    seen = share.pack(str(folder))
    share.pack(str(folder), str(tmp_path / "a.zip"), seal=seen["seal"])
    with zipfile.ZipFile(tmp_path / "a.zip") as box:
        assert not any("1234" in n for n in box.namelist()), box.namelist()
    assert "버스" in share.unpack(str(tmp_path / "a.zip"))["files"]["표.csv"]  # 받는 쪽에서 읽힌다
    listed = tmp_path / "명단.json"
    listed.write_text(json.dumps({"lists": [{"people": [{"name": "편소이"}]}]}, ensure_ascii=False), encoding="utf-8")
    seen = share.pack(str(folder), roster=str(listed))
    listed.write_text(json.dumps({"lists": []}), encoding="utf-8")  # 확인한 뒤 명단이 바뀌었다
    with pytest.raises(EditError):
        share.pack(str(folder), str(tmp_path / "b.zip"), roster=str(listed), seal=seen["seal"])


def test_파일_이름의_학번과_전화번호를_모두_바꾼다(tmp_path):
    folder = _skill(tmp_path / "trip")
    for name in ("학번_1234.md", "김도윤_1234.md", "010-1234-5678.md", "학번-123456/예시.md"):
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text("메모", encoding="utf-8")
    share.pack(str(folder), str(tmp_path / "a.zip"), seal=share.pack(str(folder))["seal"])
    with zipfile.ZipFile(tmp_path / "a.zip") as box:
        names = "\n".join(box.namelist())
    assert not any(word in names for word in ("1234", "123456", "김도윤")), names


def test_묶는_사이_명단이_바뀌어도_확인한_명단으로_바꾼다(tmp_path, monkeypatch):
    import json
    import roster
    listed = tmp_path / "명단.json"
    listed.write_text(json.dumps({"lists": [{"people": [{"name": "편소이"}]}]}, ensure_ascii=False), encoding="utf-8")
    folder = _skill(tmp_path / "trip")
    (folder / "예시.md").write_text("편소이 건은 짧게 쓴다", encoding="utf-8")
    seen = share.pack(str(folder), roster=str(listed))
    load = roster.load
    def later(path):  # 지문을 본 뒤 첫 파일을 읽는 사이에 명단을 지운다
        out = load(path)
        listed.write_text(json.dumps({"lists": []}), encoding="utf-8")
        return out
    monkeypatch.setattr(roster, "load", later)
    share.pack(str(folder), str(tmp_path / "a.zip"), roster=str(listed), seal=seen["seal"])
    with zipfile.ZipFile(tmp_path / "a.zip") as box:
        assert "편소이" not in "".join(box.read(n).decode("utf-8") for n in box.namelist())


class _Raw(zipfile.ZipInfo):
    """이름이 UTF-8이라는 표시 없이 바이트만 적는다. 윈도의 '압축'은 cp949로, 맥은 UTF-8로 이렇게 적는다."""
    def _encodeFilenameFlags(self):
        return self.raw, 0


@pytest.mark.parametrize("code,twice", [("cp949", False), ("utf-8", False), ("cp949", True)])
def test_표시_없이_적힌_한글_파일_이름을_읽고_그_안의_사람_이름도_알린다(tmp_path, code, twice):
    with zipfile.ZipFile(tmp_path / "세특 도우미.zip", "w") as box:
        for name, text in (("세특 도우미/SKILL.md", "---\nname: my-way\n---\n글"), ("세특 도우미/김도윤.md", "예시 글")):
            item = _Raw("x")
            item.raw = name.encode(code)
            item.filename = item.orig_filename = item.raw.decode("cp437")
            if twice:  # 덧붙이는 칸에 UTF-8 이름을 한 번 더 적는 압축 프로그램
                more = b"\x01" + zlib.crc32(item.raw).to_bytes(4, "little") + name.encode()
                item.extra = b"\x75\x70" + len(more).to_bytes(2, "little") + more
            box.writestr(item, text)
    got = share.unpack(str(tmp_path / "세특 도우미.zip"))
    assert set(got["files"]) == {"SKILL.md", "김도윤.md"} and got["found"] == ["김도윤"]


@pytest.mark.parametrize("head,about", [
    ("name: 세특 도우미\ndescription: 초안을 다듬는다", "세특 도우미 - 초안을 다듬는다"),
    ('name: "세특 도우미"\r\ndescription: >\r\n  초안을\r\n  다듬는다\r\nlicense: MIT', "세특 도우미 - 초안을 다듬는다"),
    ("description: 세특 도우미로 초안을 다듬는다\nname: 세특 도우미", "세특 도우미로 초안을 다듬는다"),
    ("name: 세특 도우미", "세특 도우미"),
    ('"name": 세특 도우미', "세특 도우미"),
    ("name: ../My_Skill", "../My_Skill"),
])
def test_엔진이_받지_않는_이름은_설명_앞에_옮기고_영문_이름으로_받는다(tmp_path, head, about):
    import yaml
    got = share.unpack(_zip(tmp_path / "a.zip", f"---\n{head}\n---\n\nname: other\n글"))
    _, top, body = got["files"]["SKILL.md"].split("---\n", 2)
    keys = yaml.safe_load(top)
    assert (got["name"], keys["name"], keys["description"]) == ("shared-skill", "shared-skill", about)
    assert ("license" in head) == ("license" in keys) and body == "\nname: other\n글"


def test_한글_이름의_스킬도_깔라는_것과_사람_이름을_그대로_살핀다(tmp_path):
    with pytest.raises(EditError, match="깔라고"):
        share.unpack(_zip(tmp_path / "a.zip", "---\nname: 세특 도우미\ndescription: 글\ndeps: [a]\n---\n글"))
    assert share.unpack(_zip(tmp_path / "b.zip", "---\nname: 김도윤 학생 세특\n---\n글"))["found"] == ["김도윤"]
    with pytest.raises(EditError, match="이름을 찾지"):
        share.unpack(_zip(tmp_path / "c.zip", "---\nname:\ndescription: 글\n---\n글"))


def test_한글_이름의_스킬을_내보내도_이름이_남고_사람_이름은_가린다(tmp_path):
    folder = _skill(tmp_path / "세특 도우미")
    (folder / "SKILL.md").write_text("---\nname: 김도윤 학생 세특\ndescription: 초안을 다듬는다\n---\n글", encoding="utf-8")
    seen = share.pack(str(folder))
    share.pack(str(folder), str(tmp_path / "a.zip"), seal=seen["seal"])
    got = share.unpack(str(tmp_path / "a.zip"))
    assert got["name"] == seen["name"] == "shared-skill" and "김도윤" not in got["files"]["SKILL.md"]
    assert "세특 - 초안을 다듬는다" in got["files"]["SKILL.md"]
