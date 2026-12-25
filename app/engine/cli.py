"""앱이 부르는 문서 명령. 표준 입력으로 JSON을 한 줄씩 받고 한 줄씩 돌려준다."""
import io
import json
import sys
import threading
import time
import warnings
import zipfile
from pathlib import Path

import edit
import spots


warnings.simplefilter("ignore")  # 가리개가 여러 일을 함께 하므로 부를 때마다 껐다 켜지 않는다


def _tool(path: str):
    """파일 형식에 맞는 도구."""
    if path.lower().endswith(".hwpx"):
        return spots
    import sheets
    import slides
    return sheets if path.lower().endswith(".xlsx") else slides


def _drafts(data) -> dict:
    """교사가 하나씩 보고 정해야 내보내는 엑셀인지. 세특 초안(setuk)이나 채점표(grade)가 아니면 None."""
    import grade
    import setuk
    book = setuk.opened(data)
    return {"setuk": setuk.check(book), "grade": grade.check(book)}


def answer(ask: dict) -> dict:
    if ask["do"] == "open":
        data = Path(ask["path"]).read_bytes()  # 한 번 읽은 내용으로 그림과 자리를 함께 만든다
        tool = _tool(ask["path"])
        if ask["path"].lower().endswith(".xlsx"):  # 큰 표는 읽는 데 오래 걸려 한 번 읽은 것을 함께 쓴다
            book = tool.load_workbook(io.BytesIO(data))
            out = {"html": tool.render(data, book), "spots": tool._spots(book), **_drafts(book)}
        else:
            out = {"html": spots.render(data, Path(ask["path"]).parent.stem) if tool is spots else tool.render(data), "spots": tool.read(data)}
    elif ask["do"] == "written":  # 이미 써 둔 세특을 점검한다
        import setuk
        out = setuk.written(ask["path"])
    elif ask["do"] == "sensitive":  # 상담, 학교폭력, 건강 같은 내용이 있는지
        import privacy
        lines, grids = privacy.extract(Path(ask["path"]))
        out = {"sensitive": bool(privacy.SENSITIVE.search("\n".join([Path(ask["path"]).stem, *lines, *(str(v) for g in grids for r in g for v in r)])))}
    elif ask["do"] in ("pack", "unpack"):
        import share
        out = share.pack(ask["folder"], ask.get("target", ""), ask.get("roster", ""), ask.get("seal", "")) if ask["do"] == "pack" else share.unpack(ask["path"])
    elif ask["do"] == "look":
        import share
        out = share.look(ask["folder"], ask.get("roster", ""))
    elif ask["do"] == "setuk":
        import setuk
        data = Path(ask["path"]).read_bytes()
        if "form" in ask:  # 나이스에서 받은 양식에 채운다. target이 없으면 무엇이 바뀔지만 본다
            out = setuk.fill(data, ask["spots"], Path(ask["form"]).read_bytes(), ask.get("target", ""), ask.get("mark", ""))
        else:
            out = _drafts(data) if "target" not in ask else setuk.save(data, ask["spots"], ask["target"]) or {}
    elif ask["do"] == "astray":  # AI 폴더의 채점표와 자료를 견주어, 자료의 글과 다르게 옮긴 답안의 자리
        import grade
        import office
        out = {"astray": grade.astray(grade.check(Path(ask["path"]).read_bytes())["rows"], office.texts_in(Path(ask["given"])), ask["said"])}
    elif ask["do"] == "grade":  # 정한 점수만 내보낸다
        import grade
        out = grade.save(Path(ask["path"]).read_bytes(), ask["scores"], ask["target"]) or {}
    elif ask["do"] == "text":  # AI 폴더에 놓인 가린 사본을 AI가 file_read로 읽을 때와 같은 글로
        import office
        file = Path(ask["path"])
        unsure = office._unsure(file.read_bytes()) if file.suffix.lower() == ".xlsx" else []
        out = {"text": office.text_of(file) + (f"\n\n확인 못 한 칸(다시 계산한 값과 다르거나 계산하지 못해 낡은 값일 수 있다. 이 값을 쓰면 엑셀에서 확인하라고 교사에게 알린다): {', '.join(unsure)}" if unsure else "")}
    elif ask["do"] == "read":
        out = {"spots": _tool(ask["path"]).read(Path(ask["path"]).read_bytes())}
    elif ask["do"] == "apply":
        out = edit.apply(ask["path"], ask["target"], ask["edits"], ask.get("formats"))
    elif ask["do"] == "quick":
        out = edit.quick(ask["path"], ask["target"], ask["spot"], ask["op"], ask.get("text", ""))
    elif ask["do"] == "roster_fill":
        import roster
        out = roster.fill(ask["path"], ask["target"], ask["roster"], ask.get("listId", ""))
    elif ask["do"] == "charges":  # 업무분장표의 자리와 업무. 이 PC에서만 읽는다
        import roster
        out = roster.charges(ask["path"])
    elif ask["do"] == "local":
        import local
        try:
            out = local.test(ask["url"], ask["key"], ask["model"])
        except local.LocalError as error:
            raise edit.EditError(f"학교 AI: {error}.") from error
    elif ask["do"] == "shown":  # 이미 확정하고 검사한 파일의 전송 기록
        import privacy
        out = {"shown": [privacy._shown(*privacy.extract(Path(file))) for file in ask["files"]]}
    elif ask["do"] == "plain":  # 보호를 끈 일. 글과 사본만 그대로 놓는다.
        import privacy
        out = privacy.send("", False, ask["texts"], ask["files"])
    elif ask["do"] in ("changes", "spread", "differ"):
        import facts
        out = {"list": facts.changes(ask["old"], ask["new"]) if ask["do"] == "changes" else facts.spread(ask["text"], ask["others"], ask["said"]) if ask["do"] == "spread"
               else facts.differ(ask["old"], ask["new"], ask["others"], ask["said"])}
    elif ask["do"] == "verify":
        from datetime import date
        import verify
        out = verify.verify(ask["docs"], ask["sources"], ask["before"], ask["said"], ask["year"],
                            ask.get("dated", {}), ask.get("from", {}), extra_sources=ask.get("textSources", {}), today=date.today())
    elif ask["do"] == "table":
        import tables
        out = {"text": tables.run(ask["book"], ask["protect"], ask["path"], ask["ask"])}
    elif ask["do"] == "form":
        import privacy
        out = privacy.form(ask["path"], ask["target"], ask.get("known", []))
    elif ask["do"] == "hwpx":
        from hwpx import HwpxDocument
        from hwpx.errors import Hwp5Error
        try:
            document = HwpxDocument.open(ask["path"])
        except Hwp5Error as error:
            raise edit.EditError("암호나 배포용 보호가 걸려 있어 읽지 못합니다. 보호를 풀어 다시 넣어 주세요." if error.code in ("hwp5-password", "hwp5-distribution", "hwp5-drm") else "한글 문서를 읽지 못했습니다.") from error
        if document.conversion_report and document.conversion_report.damaged:
            raise edit.EditError("파일이 손상되어 일부 내용을 읽지 못합니다. 한글에서 열어 다시 저장해 주세요.")
        document.save(ask["target"])
        out = {}
    elif ask["do"] == "docx":
        import word
        Path(ask["target"]).write_text(word.given(ask["path"]), encoding="utf-8")
        out = {}
    elif ask["do"] == "unread":  # 원본의 사본도 함께 놓을 워드에 살피지 못한 그림이 있는지
        import privacy
        out = {"unread": privacy.unread(Path(ask["path"]))}
    elif ask["do"] == "bundle":  # 결과 폴더에 폴더째 만든 것을 묶는다. 내용이 같으면 묶음도 같게 시각을 적지 않는다
        import zipfile
        folder = Path(ask["folder"])
        with zipfile.ZipFile(ask["target"], "x", zipfile.ZIP_DEFLATED) as file:
            for item in sorted(p for p in folder.rglob("*") if p.is_file()):
                file.writestr(zipfile.ZipInfo(item.relative_to(folder).as_posix()), item.read_bytes(), zipfile.ZIP_DEFLATED)
        out = {}
    elif ask["do"] == "modern":  # xls와 매크로가 든 문서를 읽을 수 있는 짝으로
        import unpack
        Path(ask["target"]).write_bytes(unpack.modern(Path(ask["path"]), Path(ask["target"]).suffix))
        out = {}
    elif ask["do"] == "unzip":
        import unpack
        out = unpack.unzip(Path(ask["path"]), Path(ask["target"]), ask["most"], ask["left"], ask["junk"])
    elif ask["do"] == "peek":  # 앱 안 미리보기. 읽기만 한다
        import peek
        out = peek.answer(ask)
    elif ask["do"] == "scan":
        import scan
        out = {"pages": scan.scan(ask["path"], ask.get("pages"))}
    elif ask["do"] == "pages":  # 파일 화면의 PDF 미리보기. 화면에만 간다
        import pdfpages
        out = {"html": pdfpages.html(ask["path"])}
    elif ask["do"] == "show":  # AI가 눈으로 볼 수 있게 줄인 그림
        import scan
        out = scan.show(ask["path"], ask["folder"])
    elif ask["do"] == "timetable":
        import timetable
        out = timetable.read(ask.get("folder", ""), ask.get("teacher", ""))
    elif ask["do"] == "swap":
        import timetable
        out = timetable.swap(**ask["ask"])
    elif ask["do"] == "mask":  # 설정 파일(json)의 글 값만 이름표가 아는 말로 가린다. back이면 되돌린다. 새로 찾지 않고 숫자와 키는 그대로 둔다
        import privacy
        book = privacy.Book(ask["book"])
        # 설정에 원래 적힌 "[학생1]"은 양식의 글과 같이 [표기1]로 바꿔 두어, 이 일의 [학생1]과 섞이지 않게 한다
        change = book.unmask if ask.get("back") else lambda text: book.mask(book.guard(text))
        walk = lambda data: privacy._strings(data, change)
        files = {file: json.loads(file.read_text(encoding="utf-8")) for file in map(Path, ask["files"])}
        if not ask.get("back"):  # 바꾸기 전에 모든 파일의 원래 표기를 먼저 적는다. 한 파일에서 준 [표기1]이 다음 파일에 원래 적힌 [표기1]과 겹치지 않는다
            found = []
            privacy._walk(list(files.values()), lambda text: found.append(text) or text)
            book.note("\n".join(found), True)
        for file, data in files.items():
            file.write_text(json.dumps(walk(data), ensure_ascii=False, indent=2), encoding="utf-8")
        if not ask.get("back"):
            book.save()
        out = {}
    elif ask["do"] == "again":  # 놓아 둔 양식 사본에 그 뒤에 안 이름을 마저 가린다
        import privacy
        out = {"changed": privacy.again(ask["book"], ask["files"])}
    elif ask["do"] == "roster":  # 명단 파일 읽기. books가 오면 새로 등록한 뒤라 전에 풀어 둔 말을 다시 가리게 한다
        import roster
        out = {"listed": roster.sweep(ask["books"], ask["roster"])} if "books" in ask else roster.read(ask["path"])
    elif ask["do"] == "rows":  # 화면 도구에 건넬 실제 값. AI에게는 가지 않는다
        import tool
        out = tool.rows(ask["path"], ask.get("sheet", ""))
    elif ask["do"] == "face":  # 아바타 그림을 자세별로 자른다
        import face
        try:
            out = {"poses": face.cut(ask["path"], ask["target"], ask["seat"])}
        except face.FaceError as error:
            raise edit.EditError(str(error)) from error
    elif ask["do"] == "check":
        import privacy
        out = privacy.check(ask["texts"], ask.get("before", []), ask.get("roster", ""))
    else:
        raise edit.EditError("모르는 명령입니다.")
    return out


MAIN = {"hw": "Contents/header.xml", "do": "word/document.xml", "xl": "xl/workbook.xml", "pp": "ppt/presentation.xml", "po": "ppt/presentation.xml"}


def _ruined(ask: dict) -> bool:
    """까닭을 모르게 실패한 문서가 정말 망가졌는지. 묶음과 그 안의 조각이 멀쩡하면 문서가 아니라 엔진의 탓이다."""
    from lxml import etree
    path = ask["files"][0] if ask["do"] == "shown" else ask.get("path", "")
    main = MAIN.get(Path(path).suffix.lower()[1:3]) if ask["do"] in ("shown", "modern", "hwpx", "docx") else None
    if not main:
        return False
    try:
        if Path(path).read_bytes()[:4] == b"\xd0\xcf\x11\xe0":  # 옛 hwp. 망가진 것은 라이브러리가 알려 준다
            return False
        with zipfile.ZipFile(path) as box:
            for name in box.namelist():
                data = box.read(name)
                if name.endswith((".xml", ".rels")):
                    etree.fromstring(data, etree.XMLParser(huge_tree=True))
            return main not in box.namelist()
    except (OSError, MemoryError):
        return False
    except Exception:  # noqa: BLE001 - 어디가 깨졌든 읽을 수 없다
        return True


def outcome(ask: dict) -> dict:
    """답하거나 까닭을 알린다. broken은 암호가 걸렸거나 망가져 정말 읽을 수 없는 파일이다. 앱은 그것만 가리지 않은 원본으로 보내고, 까닭을 모르는 실패는 넣지 않는다."""
    try:
        return answer(ask)
    except edit.EditError as error:
        return {"error": str(error), "broken": True}
    except Exception as error:  # noqa: BLE001 - 앱에는 한 줄로 알리고 자세한 것은 기록에 남긴다
        print(repr(error), file=sys.stderr, flush=True)
        broken = not isinstance(error, (OSError, MemoryError)) and _ruined(ask)
        return {"error": "문서를 처리하지 못했습니다.", **({"broken": True} if broken else {})}


BEAT = 5  # 초. 앱은 이 소식이 오는 동안 기다린다(document.cjs)


def main() -> None:
    """한 줄에 명령 하나를 받아 한 줄로 답한다. 이름 찾기 모델를 켜는 데 몇 초가 걸려 앱이 켜 둔 채로 쓴다."""
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    reply, sys.stdout = sys.stdout, sys.stderr  # 다른 곳에서 찍는 글이 답에 섞이지 않게 한다
    turn, writing = [None], threading.Lock()

    def beat() -> None:
        """일하는 동안 앱에 소식을 보낸다. 시간만 가고 CPU를 쓰지 않으면 멎은 것이라 보내지 않는다."""
        spent = time.process_time()
        while True:
            time.sleep(BEAT)
            before, spent = spent, time.process_time()
            with writing:
                if turn[0] is not None and spent - before > BEAT / 50:
                    reply.write(json.dumps({"beat": turn[0]}) + "\n")
                    reply.flush()

    threading.Thread(target=beat, daemon=True).start()
    for line in sys.stdin:
        if not line.strip():
            continue
        ask = json.loads(line)
        turn[0] = ask.get("id", 0)
        out = outcome(ask)
        answered = json.dumps({**out, "id": ask.get("id")}, ensure_ascii=False) + "\n"
        with writing:
            turn[0] = None
            reply.write(answered)
            reply.flush()


if __name__ == "__main__":
    main()
