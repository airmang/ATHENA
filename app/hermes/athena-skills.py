"""아테나가 헤르메스의 스킬 찾기(hermes skills)에 맡기는 것: 공개된 스킬을 찾고, 받아서 살피고, 파일 하나로 묶는다. 엔진에 깔지는 않는다.

  find <말>          찾은 것을 JSON 한 줄로 적는다
  get <번호> <파일>  받아서 헤르메스의 안전 검사를 거친 뒤 파일로 묶는다. 헤르메스가 깔지 않을 것은 묶지 않는다
"""
import json
import sys
import zipfile

from rich.console import Console

from hermes_cli import skills_hub as hub


def find(words: str) -> list[dict]:
    from tools.skills_hub_search import unified_search
    return [hub._row(r, "name", "identifier", "source", "trust_level", "description") for r in unified_search(words, hub._sources(), limit=10)]


def get(identifier: str, target: str) -> dict:
    from tools.skills_guard import should_allow_install
    from tools.skills_hub_install import discard_quarantine, quarantine_bundle
    quiet = Console(quiet=True)
    identifier, meta, bundle, source = hub._resolve_identifier(identifier, hub._sources(), quiet)
    if not bundle:
        return {"why": "none"}
    try:
        place = quarantine_bundle(bundle)
    except ValueError:
        return {"why": "bad"}
    try:
        result = hub._scan_quarantined(quiet, place, bundle, meta, identifier, source)
        notes = [f"{f.file}:{f.line} {f.description}" for f in result.findings]
        if not should_allow_install(result)[0]:
            return {"why": "danger", "notes": notes}
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as box:
            for path in sorted(p for p in place.rglob("*") if p.is_file()):
                box.write(path, path.relative_to(place).as_posix())
    finally:
        discard_quarantine(place)
    return {"id": identifier, "source": bundle.source, "trust": result.trust_level, "notes": notes}


if __name__ == "__main__":
    print(json.dumps(find(sys.argv[2]) if sys.argv[1] == "find" else get(*sys.argv[2:4])))
