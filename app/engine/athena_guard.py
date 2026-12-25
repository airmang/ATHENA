"""아테나 전용 연결부. 규격에 없는 양식·표 작업도 같은 범위의 이름표로 처리한다."""
import json
from pathlib import Path
import shutil
import tempfile
from threading import Lock

import local
import privacy
import roster
from edit import EditError
from guard import Fault, Guard, digest, save

EXTENSIONS = ("athena/legacy", "athena/export", "athena/table", "athena/mask",
              "athena/local-status", "athena/copy", "athena/underline", "athena/swap", "athena/free", "athena/text")  # text: 모르는 확장자도 내용이 글이면 가린다


class Athena(Guard):
    stuck = True  # 규격의 unknown은 내준 적 없는 표기만이다. 아테나는 AI가 새로 쓴 링크에 되돌리지 않고 남긴 표시도 교사에게 알린다

    def __init__(self, home, root):
        super().__init__(home)
        self.root = root.resolve()
        self.status = {}
        self.setting = Lock()
        self.legacy = {}

    def accepts(self, path):
        return super().accepts(path) or path.is_file() and privacy.readable(path)

    def marker(self, scope):
        if Path(scope).name == scope and scope not in (".", "..") and (self.root / scope / "work.json").is_file():
            return self.root / scope / "이름표.json"

    def migrate(self, scope):
        """구판의 실제 짝을 옮긴다. 옛 자리에는 동기 승인 때 비교할 판 표시만 남긴다."""
        old = self.legacy.get(scope) or self.marker(scope)
        if not old or not old.exists():
            return
        target = self.book(scope)
        try:
            data = json.loads(old.read_text(encoding="utf-8"))
        except ValueError:  # 이름표가 있으면 여기에는 판 표시만 있었으므로 다시 만든다. 없으면 옮기지 않은 옛 이름표일 수 있어 멈춘다
            if not target.exists():
                raise
            return self.mark(scope)
        if "pairs" not in data:
            if data.get("scope") != scope or not target.exists():
                raise Fault(-32009)
            return
        if target.exists() and digest(target) != digest(old):
            raise Fault(-32009)
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_suffix(".tmp")
        shutil.copyfile(old, temp)
        # teach 때 아직 옮기지 않은 구판의 풀기도 지금 명단에 맞춘다.
        with tempfile.TemporaryDirectory(dir=self.home) as room:
            if path := self.roster(scope, Path(room)):
                roster.sweep([temp], path)
        temp.replace(target)
        if scope in self.legacy:
            old.unlink()
        else:
            self.mark(scope)

    def mark(self, scope):
        if marker := self.marker(scope):
            save(marker, {"scope": scope, "revision": digest(self.book(scope))})

    def dispatch(self, method, p):
        scope = p.get("scope")
        if method == "scope/open" and scope not in self.opened:
            self.migrate(scope)
        if method == "mask":
            file = self.root.parent / "학교 AI.json"
            with self.setting:  # 먼저 온 요청이 읽어 둔 옛 설정으로 되돌리지 않는다
                local.use(**(json.loads(file.read_text(encoding="utf-8")) if file.exists() else {"url": ""}))
        result = super().dispatch(method, p)
        if method in ("scope/close", "scope/delete"):
            self.status.pop(scope, None)
        elif method in ("discard", "commit") and scope in self.status and scope not in self.drafts:
            self.status[scope]["questions"] = []
        if method == "initialize":
            result["extensions"] = [name + "@1" for name in EXTENSIONS]
        if method == "commit" or method == "mask" and not p.get("draft"):
            self.mark(scope)
        return result

    def masked(self, scope, out):
        self.status[scope] = {"local": out["local"], "unsure": out.get("unsure", []),
                              "questions": out.get("questions", [])}

    def underline(self, p):
        def read(name, book=privacy.Book):
            if not name:
                return privacy.Book()
            path = self.book(name)
            if not path.exists():
                path = self.marker(name)
                if old := p["old"].get(name):
                    if Path(old).parent != self.root.parent / "학교 양식/자료/이름표":
                        raise Fault(-32602)
                    path = old
            return book(path)

        book = read(p["id"])
        others = [read(name, privacy.Book.other) for name in p["known"]]
        draft = self.drafts.get(p.get("at"))
        if draft and draft.token == p["draft"]:
            others.append(privacy.Book(draft.room / "book.json"))
        path = self.root.parent / "학생 명단.json"
        if book.keep and (p.get("relist", True) or book.path != self.book(p["id"])):
            listed = set(roster.sweep([], str(path)))
            book.keep = [word for word in book.keep if word not in listed]
        spans = privacy.underline(book, p["text"], p["hide"], p["free"], others, str(path))
        blocked = privacy.choices(read(p["id"]), p["hide"], [w for _, _, w in spans if w],
                                  others[:len(p["known"])], ())
        return {"spans": [[a, b, None if w in blocked else w] for a, b, w in spans]}

    def call(self, method, p):
        if method not in EXTENSIONS:
            return super().call(method, p)
        if not self.ready:
            raise Fault(-32001)
        if method == "athena/underline":
            return self.underline(p)
        scope = p["scope"]
        if method == "athena/export":
            # 이동 파일에는 아직 확인하지 않은 초안, 옛 PC의 명단 경로, 지운 일은 담지 않는다.
            target = Path(p["target"])
            if target.parent.resolve() != self.root or not target.name.startswith(".옮김-"):
                raise Fault(-32602)
            for name in p["scopes"]:
                if name not in self.opened:
                    raise Fault(-32003)
                dest = target / self.folder(name).name
                dest.mkdir(exist_ok=True)
                shutil.copyfile(self.book(name), dest / "book.json")
            return {}
        if method == "athena/legacy":
            path = Path(p["path"])
            if path.parent != self.root.parent / "학교 양식/자료/이름표":
                raise Fault(-32602)
            self.legacy[scope] = path
            return {}
        if scope not in self.opened:
            raise Fault(-32003)
        if method == "athena/copy":
            if p["from"] not in self.opened:
                raise Fault(-32003)
            target = self.book(scope)
            temp = target.with_suffix(".tmp")
            save(temp, {**json.loads(self.book(p["from"]).read_text(encoding="utf-8")), "commits": {}})
            temp.replace(target)
            self.mark(scope)
            return {}
        if method == "athena/local-status" and scope in self.status:
            return self.status[scope]
        if method == "athena/free":  # 교사가 묻는 상자에서 이 일에서만 풀겠다고 누른 이름
            book = privacy.Book(self.book(scope))
            marks = p["marks"]
            book.keep = list(dict.fromkeys([*book.keep, *(p["real"] for p in book.pairs if p["fake"] in marks and p["kind"] in privacy.PERSON)]))
            book.save()
            self.mark(scope)
            return {}
        if method == "athena/swap":
            import timetable
            try:
                text, names = timetable.swap(**p["ask"]).values()
            except EditError as exc:
                return {"problem": str(exc)}
            # 시간표에서 나온 이름은 교사의 이름이다. 교사가 가리라고 고른 말처럼 낱말 속까지 가리지는 않는다.
            book = privacy.Book(self.book(scope))
            before, book.taken = len(book.pairs), "".join(text.split())
            book.note(text)
            for name in names:
                book.add(name, "이름", "교사")
                if pair := book._real.get(name):  # 한 글자로 줄여 적은 이름은 글에서 따로 찾지 않으므로 이름의 자리에서 바로 바꾼다
                    text = text.replace(f"교사: {name} ", f"교사: {pair['fake']} ")
            text, added = book.mask(text), [pair["fake"] for pair in book.pairs[before:]]
            book.save()
            self.mark(scope)
            return {"text": text, "added": added}
        if method in ("athena/mask", "athena/table"):
            import cli
            path = str(self.book(scope))
            try:
                return cli.answer({**p, "do": method.split("/")[1], "book": path, "known": [path], "protect": True})
            except EditError as exc:
                if method == "athena/table":
                    return {"problem": privacy.Book(path).mask(str(exc))}
                raise Fault(-32005) from exc
        raise Fault(-32601)
