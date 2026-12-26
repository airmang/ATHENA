"""스킬을 파일 하나로 주고받는다. 글로 된 것만 다룬다."""
import re
import stat
import zipfile
from pathlib import Path, PurePosixPath

import privacy
from edit import EditError

TEXT = {".md", ".txt", ".json", ".csv", ".yaml", ".yml"}
MAX = 2_000_000


def _found(files: dict[str, str], roster: str = "") -> list[str]:
    """사람 이름이나 연락처로 보이는 말. 설명글에서는 흔한 말도 걸리므로 막지 않고 교사에게 보여 준다.

    AI는 스킬 안의 폴더와 파일 이름도 보므로 자리 전체를 글과 함께 살핀다."""
    return privacy.check([re.sub(r"[/._-]+", " ", name) + "\n" + text for name, text in files.items()], roster=roster)["found"]


def _head(text: str) -> tuple[dict, str, str]:
    """머리말의 값, 머리말 글, 본문. 엔진과 같은 방식(YAML)으로 읽는다."""
    import yaml
    text = text.lstrip("\ufeff").replace("\r", "")
    head = re.match(r"---[ \t]*\n(.*?\n)---[ \t]*(\n|$)", text, re.S)
    if not head:
        return {}, "", text
    try:
        if any(isinstance(event, yaml.AliasEvent) for event in yaml.parse(head[1])):  # 겹쳐 적은 별명은 몇백 바이트로 PC의 메모리를 다 쓴다
            raise yaml.YAMLError("별명")
        keys = yaml.safe_load(head[1])
    except yaml.YAMLError as error:  # 엔진은 이럴 때 줄마다 다시 읽는다. 무엇으로 읽힐지 알 수 없으니 받지 않는다
        raise EditError("스킬의 머리말을 읽지 못했습니다.") from error
    return keys if isinstance(keys, dict) else {}, head[1], text[head.end():]


def _installs(text: str) -> bool:
    """엔진은 스킬을 읽을 때 머리말 맨 위의 deps에 적힌 프로그램을 깔려고 한다."""
    return bool(_head(text)[0].get("deps"))


INSTALLS = "프로그램을 깔라고 적힌 스킬입니다. 아테나는 글로 된 스킬만 씁니다."


def look(folder: str, roster: str = "") -> dict:
    """꺼 둔 스킬을 켜기 전에 살핀다. 받은 뒤 학생 명단이 바뀌었을 수 있고, 전에 받은 것은 머리말을 보지 않았다."""
    root, files, size = Path(folder), {}, 0
    for path in sorted(root.rglob("*")):
        if not path.is_file() or "__pycache__" in path.parts:
            continue
        name, text = path.relative_to(root).as_posix(), ""
        try:  # 스크립트에 적힌 글도 앱의 검사(vet)처럼 본다
            if size + path.stat().st_size <= MAX or name == "SKILL.md":
                text = path.read_text(encoding="utf-8", errors="replace" if path.suffix.lower() in TEXT else "strict")
                size += path.stat().st_size
        except UnicodeDecodeError:
            pass
        files[name] = text  # 글이 아닌 것은 이름만 본다
    if _installs(files.get("SKILL.md", "")):
        raise EditError(INSTALLS)
    return {"found": _found(files, roster)}


NAME = re.compile(r"^name:\s*[\"']?([a-z0-9][a-z0-9-]{0,60})[\"']?\s*$", re.M)


def _named(text: str) -> str:
    """헤르메스는 영문 소문자 이름의 스킬만 고친다(skill_manager_tool.py의 VALID_NAME_RE). 앱이 만드는 스킬도 이름은 영문, 설명은 한국어다.
    한글처럼 다른 이름은 설명 앞에 옮겨 교사와 AI가 알아보게 하고, 이름은 흔한 것으로 바꾼다."""
    keys, head, body = _head(text)
    said, about = (" ".join(str(keys.get(key) or "").split()) for key in ("name", "description"))
    if not said or NAME.search(head):
        return text
    about = (about if said in about else f"{said} - {about}" if about else said)[:1024].replace("'", "’")  # 헤르메스가 받는 설명의 길이
    rest = re.sub(r"^[\"']?(?:name|description)[\"']?[ \t]*:.*\n(?:[ \t].*\n|\n)*", "", head, flags=re.M)
    return f"---\nname: shared-skill\ndescription: '{about}'\n{rest}---\n{body}"


def _check_path(name: str) -> None:
    """경로를 정리하기 전에 원래 조각을 검사한다. 윈도에서는 장치 이름과 끝의 점·공백도 쓸 수 없다."""
    for part in name.split("/"):
        if (not part or part.startswith(".") or part.endswith((".", " "))
                or re.search(r'[\\:*?"<>|\x00-\x1f]', part)
                or re.match(r"^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(\.|$)", part, re.I)):
            raise EditError("스킬에 쓸 수 없는 파일이나 폴더 이름이 있습니다.")


def _check_files(entries) -> None:
    """묶기 전과 가린 뒤, 압축을 풀기 전에 같은 기준으로 살핀다."""
    size, names, folders, heads = 0, set(), set(), []
    for name, length in entries:
        size += length
        if len(names) >= 100 or size > MAX:
            raise EditError("스킬 파일이 너무 큽니다.")
        _check_path(name)
        path = PurePosixPath(name)
        if path.suffix.lower() not in TEXT:
            raise EditError(f"글이 아닌 파일이 들어 있습니다: {path.name}")
        key = name.casefold()
        folders.update(str(parent).casefold() for parent in path.parents)
        if key in names or key in folders or names & folders:
            raise EditError("스킬 안에 이름이 겹치는 파일이 있습니다.")
        names.add(key)
        if path.name == "SKILL.md":
            heads.append(name)
    if heads != ["SKILL.md"]:
        raise EditError("스킬이 하나 든 파일이 아닙니다.")


def _paths(folder: Path):
    if folder.is_symlink() or folder.is_junction():
        raise EditError("스킬에 바로 가기나 링크가 있습니다.")
    for path in sorted(folder.iterdir()):
        if path.name == "__pycache__":
            continue
        if path.is_symlink() or path.is_junction() or not (path.is_file() or path.is_dir()):
            raise EditError("스킬에 바로 가기나 링크가 있습니다.")
        if path.is_dir():
            yield from _paths(path)
        else:
            yield path


def _skill_name(head: str) -> str:
    name = NAME.search(head)
    if not name:
        raise EditError("스킬의 이름을 찾지 못했습니다.")
    _check_path(name[1])
    if _installs(head):
        raise EditError(INSTALLS)
    return name[1]


def _as(name: str) -> Path:
    """privacy가 읽고 바꾸는 형식으로 본다. yaml은 글로 본다."""
    ext = PurePosixPath(name).suffix.lower()
    return Path("스킬" + (ext if ext in privacy.TEXT else ".txt"))


def _book(root: str, files: dict[str, bytes], roster: str) -> tuple[privacy.Book, list[str]]:
    """넘기기 전에 바꿀 말. 보낼 때처럼 파일마다 형식대로 읽어(표, json의 값) 폴더 이름까지 따로 찾되,
    한 이름표에 모아 같은 사람은 어느 파일에서나 같은 표시가 된다. 사람 이름이나 가명으로 보이는 말도 함께 돌려준다."""
    book, texts = privacy.Book(), []
    for name, data in files.items():
        lines, grids = privacy.extract(_as(name), data)
        # 파일과 폴더 이름은 그대로(010-1234-5678)와 띄어 읽은 것(학번 1234) 둘 다 본다. 바꿀 때도 두 모양 모두 바꾼다(_path).
        parts = PurePosixPath(root, name).parts
        said = [*parts, *(_spaced(part) for part in parts), *lines]
        whole = "\n".join([*said, *(str(v) for grid in grids for row in grid for v in row)])
        names = privacy.find(book, said, grids)
        if roster:
            import roster as listed
            listed.apply(book, names, roster, whole, grids)
        texts.append(whole)
    found = privacy.check(texts)["found"] if texts else []
    return book, sorted({*found, *(p["real"] for p in book.pairs if not p.get("given"))})


def _spaced(part: str) -> str:
    return part.replace("_", " ").replace("-", " ")


def _path(book: privacy.Book, name: str) -> str:
    """경로의 조각마다 그대로 한 번, 밑줄과 줄표를 띄어 읽은 모양으로 한 번 바꾼다. 이미 넣은 표시는 다시 바꾸지 않는다."""
    def one(part: str) -> str:
        part = book.mask(part)
        return book.mask(part.replace("_", "\u0001 ").replace("-", "\u0002 ")).replace("\u0001 ", "_").replace("\u0002 ", "-")
    return "/".join(map(one, name.split("/")))


def _seal(files: dict[str, bytes], listed: bytes) -> str:
    """교사가 본 것의 지문. 무엇을 바꿀지는 명단에도 달렸으므로 명단도 넣는다."""
    import hashlib
    sum = hashlib.sha256(listed)
    for name, data in sorted(files.items()):
        sum.update(name.encode("utf-8") + b"\0" + data + b"\0")
    return sum.hexdigest()


def pack(folder: str, target: str = "", roster: str = "", seal: str = "") -> dict:
    """기준.md: 스킬은 개인정보를 빼고 넘긴다. 사람 이름, 연락처, 학번, 등록한 학생을 [학생1]처럼 바꿔서 묶는다. 내 스킬은 그대로 둔다.
    target이 없으면 내보내기 전에 보일 것을 돌려준다. pairs는 바꿀 말과 표시, found는 이름이나 가명으로 보이는 말, name은 받는 쪽에 갈 스킬 이름,
    seal은 교사가 본 내용의 지문이다. 묶을 때 seal이 다르면 그새 바뀐 것이라 묶지 않는다."""
    root = Path(folder)
    paths = {p.relative_to(root).as_posix(): p for p in _paths(root)}
    _check_files((name, p.stat().st_size) for name, p in paths.items())
    files = {name: p.read_bytes() for name, p in paths.items()}
    files["SKILL.md"] = _named(privacy._decode(files["SKILL.md"])).encode("utf-8")
    # 명단은 한 번 읽어 지문과 바꾸기에 함께 쓴다. 묶는 사이 명단이 바뀌어도 교사가 본 명단으로 바꾼다.
    listed = Path(roster).read_bytes() if roster and Path(roster).exists() else b""
    if target and seal != _seal(files, listed):
        raise EditError("확인한 뒤에 스킬이나 학생 명단이 바뀌었습니다. 다시 내보내 주세요.")
    import tempfile
    with tempfile.TemporaryDirectory() as room:
        kept = Path(room) / "명단.json"
        kept.write_bytes(listed)
        book, found = _book(root.name, files, str(kept) if listed else "")
    out = {}
    for name, data in files.items():
        lines, grids = privacy.extract(_as(name), data)
        changed = any(book.mask(str(v)) != str(v) for v in [*lines, *(v for grid in grids for row in grid for v in row if v is not None)])
        # 받는 쪽은 UTF-8로 읽는다. 바꿀 것이 없어도 읽은 글을 UTF-8로 넘긴다.
        at = _path(book, name)
        if at in out:
            raise EditError("개인정보를 가리면 이름이 겹치는 파일이 있습니다.")
        out[at] = privacy.convert(_as(name), book.mask, data=data) if changed else privacy._decode(data).encode("utf-8")
    # 받는 쪽은 SKILL.md의 이름으로 스킬을 넣는다. 바꾼 말이 이름에 들어가 이름 꼴이 깨졌으면 흔한 이름으로 넘긴다.
    head = out.get("SKILL.md", b"").decode("utf-8", "replace")
    mine = NAME.search(files.get("SKILL.md", b"").decode("utf-8", "replace"))
    named = NAME.search(head)
    name = named[1] if named and mine and named[1] == mine[1] else "shared-skill"
    if "SKILL.md" in out and not (named and named[1] == name):
        out["SKILL.md"] = (re.sub(r"^name:.*$", f"name: {name}", head, count=1, flags=re.M) if re.search(r"^name:", head, re.M) else head).encode("utf-8")
    _check_files((at, len(data)) for at, data in out.items())
    name = _skill_name(out["SKILL.md"].decode("utf-8"))
    if not target:
        return {"found": found, "pairs": [{"real": p["real"], "fake": privacy.shown_as(p)} for p in book.pairs if not p.get("given")], "name": name, "seal": _seal(files, listed)}
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as box:
        for at, data in out.items():
            box.writestr(f"{name}/{at}", data)
    return {}


def _open(path: str) -> zipfile.ZipFile:
    """UTF-8이라는 표시 없이 적힌 이름은 맥이면 UTF-8, 한글 윈도의 '압축'이면 cp949다. 그냥 읽으면 깨져서 사람 이름도 찾지 못한다."""
    try:
        return zipfile.ZipFile(path, metadata_encoding="utf-8")
    except UnicodeDecodeError:
        return zipfile.ZipFile(path, metadata_encoding="cp949")


def unpack(path: str) -> dict:
    """받은 파일을 풀지 않고 읽기만 한다. 이름과 글을 돌려준다."""
    try:
        with _open(path) as box:
            items = []
            for item in box.infolist():
                if item.orig_filename != item.filename or stat.S_ISLNK(item.external_attr >> 16):
                    raise EditError("스킬에 잘못된 경로나 링크가 있습니다.")
                if not item.is_dir():
                    items.append(item)
            heads = [PurePosixPath(i.filename) for i in items if PurePosixPath(i.filename).name == "SKILL.md"]
            if len(heads) != 1:
                raise EditError('스킬 파일이 아닙니다. 아테나에서 "내보내기"로 만든 스킬 파일을 골라 주세요.')
            for item in box.infolist():
                _check_path(item.filename.removesuffix("/"))
            root, entries = heads[0].parent, []
            for item in items:
                at = PurePosixPath(item.filename)
                name = at.relative_to(root).as_posix() if at.is_relative_to(root) else ""
                entries.append((name, item))
            _check_files((name, item.file_size) for name, item in entries)
            files = {name: box.read(item).decode("utf-8") for name, item in entries}
    except (OSError, zipfile.BadZipFile, UnicodeDecodeError, RuntimeError, NotImplementedError) as error:
        raise EditError("스킬 파일을 읽지 못했습니다.") from error
    files["SKILL.md"] = _named(files["SKILL.md"])
    return {"name": _skill_name(files["SKILL.md"]), "files": files, "found": _found(files)}
