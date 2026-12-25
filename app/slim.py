"""설치 묶음의 파이썬 자리를 줄인다. bundle.mjs가 부품을 모두 깔고 라이선스 글을 모은 뒤, 담긴 것과 같은 판의 다른 파이썬으로 부른다.

python slim.py <파이썬 자리>     예: runtime/docs

파이썬 부품은 작은 파일 수만 개라 설치할 때도 켤 때도 백신이 하나씩 살핀다. 파이썬이 스스로 읽을 수 있는 zip으로 모은다.
- 표준 라이브러리는 python3xx.zip에, 파이썬 파일로만 된 부품은 Lib/site.zip에 번역한 것(.pyc)만 넣는다. 파이썬 공식 embeddable 묶음과 같은 짜임이다.
- 자료 파일이나 dll이 함께 있는 부품은 폴더에 두되 .py 대신 .pyc만 둔다.
- 개발할 때만 쓰는 것(형 정보, C 머리글, 시험)은 뺀다.
헤르메스와 우리 코드는 .py를 스스로 찾아 읽는 곳이 있어 건드리지 않는다. 뺀 소스는 bundle.mjs가 소스 묶음에 넣는다.
"""
import importlib.util
import marshal
import re
import shutil
import sys
import zipfile
from pathlib import Path

# 파일 자리(__file__)를 묻는 부품은 폴더에 둔다. 아래는 물어도 자료를 읽는 데 쓰지 않거나, zip에서도 읽는 것을 확인한 부품이다.
ZIP = {"openai", "pydantic", "mcp", "fastapi", "anyio", "rich", "prompt_toolkit", "tzdata", "pygments", "markdown_it", "wcwidth", "tqdm", "huggingface_hub", "omegaconf", "click", "bs4"}
WHOLE = {"cv2"}  # 켤 때 제 폴더의 config.py를 글로 읽는다
PLACE = re.compile(rb"__file__|__path__|importlib.resources|importlib_resources|pkg_resources|iter_modules|walk_packages|get_data\(")
EXTRA = {".pyi", ".h", ".hpp", ".c", ".cpp", ".pxd", ".pyx", ".lib", ".a", ".f90", ".f", ".chm"}  # 켜서 쓸 때는 읽지 않는다
CODE = {".py", ".typed", ".md", ".rst"}
DROP = {  # 어느 기능도 부르지 않는 것
    "cv2": ["opencv_videoio_ffmpeg*.dll"],  # 동영상 읽기. 글자 읽기(rapidocr)는 그림만 쓴다
    "win32com": ["demos", "test", "HTML"], "win32comext": ["*/demos", "*/test"], "win32": ["Demos", "test"],
    "pymupdf": ["mupdf-devel"], "onnxruntime": ["transformers", "quantization", "tools", "datasets"],  # 모델을 만들고 고치는 도구
}


def compiled(file: Path, name: str) -> bytes | None:
    """옆 파일을 보지 않는 .pyc. 다른 판의 파이썬용으로 적힌 예제는 번역하지 못한다."""
    try:
        code = compile(file.read_bytes(), name, "exec", dont_inherit=True)
    except (SyntaxError, ValueError):
        return None
    return importlib.util.MAGIC_NUMBER + (1).to_bytes(4, "little") + b"\0" * 8 + marshal.dumps(code)


def files(item: Path) -> list[Path]:
    return [f for f in sorted(item.rglob("*")) if f.is_file()] if item.is_dir() else [item]


def pure(item: Path) -> bool:
    """zip에 넣어도 되는 부품인지."""
    inside = files(item)
    if item.name in ZIP:
        return not any(f.suffix in (".pyd", ".dll", ".exe") for f in inside)
    code = [f for f in inside if f.suffix == ".py"]
    return bool(code) and all(f.suffix in CODE | EXTRA or not f.suffix for f in inside) and not any(PLACE.search(f.read_bytes()) for f in code)


def bare(root: Path, item: Path) -> None:
    """폴더에 두는 부품. .py를 같은 자리의 .pyc로 바꾸고 개발용 파일을 뺀다."""
    for file in files(item):
        if file.suffix in EXTRA:
            file.unlink()
        elif file.suffix == ".py" and (made := compiled(file, file.relative_to(root).as_posix())):
            file.with_suffix(".pyc").write_bytes(made)
            file.unlink()


def frozen(name: Path) -> str:
    """표준 라이브러리 코드에 적을 자리. 파이썬에 박혀 있는 모듈처럼 적는다. 부른 쪽 코드인지 자리로 가르는 부품(python-hwpx)이 표준 라이브러리로 알아본다."""
    parts = name.with_suffix("").parts
    return f"<frozen {'.'.join(parts[:-1] if parts[-1] == '__init__' else parts)}>"


def gather(root: Path, items: list[Path], archive: Path, called=Path.as_posix) -> None:
    """items를 번역해 zip 하나로 옮긴다. 압축하지 않는다. 설치 파일이 한 번에 누르고, 켤 때는 풀지 않아 빠르다."""
    with zipfile.ZipFile(archive, "w") as out:
        for item in items:
            for folder in [item, *sorted(d for d in item.rglob("*") if d.is_dir())] if item.is_dir() else []:
                out.writestr(folder.relative_to(root).as_posix() + "/", b"")  # __init__.py가 없는 폴더(opentelemetry)는 폴더 이름이 적혀 있어야 찾는다
            for file in files(item):
                name = file.relative_to(root)
                if file.suffix == ".py":
                    if made := compiled(file, called(name)):
                        out.writestr(zipfile.ZipInfo(name.with_suffix(".pyc").as_posix()), made)
                elif file.suffix not in EXTRA:
                    out.writestr(zipfile.ZipInfo(name.as_posix()), file.read_bytes())
    for item in items:
        shutil.rmtree(item) if item.is_dir() else item.unlink()


def slim(home: Path) -> None:
    lib, site = home / "Lib", home / "Lib" / "site-packages"
    for name, patterns in DROP.items():
        for found in [f for pattern in patterns for f in (site / name).glob(pattern)]:
            shutil.rmtree(found) if found.is_dir() else found.unlink()
    for folder in [d for name in ("tests", "__pycache__") for d in lib.rglob(name) if d.is_dir()]:
        shutil.rmtree(folder, ignore_errors=True)  # tests 안의 것은 앞에서 이미 지워졌을 수 있다
    for info in site.glob("*.dist-info"):  # 부품의 판과 켜는 자리를 묻는 곳이 있어 그 둘만 남긴다. 라이선스 글은 NOTICES.txt에 있다
        for file in files(info):
            if file.name not in ("METADATA", "entry_points.txt"):
                file.unlink()
    parts = [item for item in sorted(site.iterdir()) if item.suffix != ".dist-info"]
    if (lib / "os.py").exists():  # 본체를 docs와 같이 쓰는 자리에는 없다
        [pth] = home.glob("python3*._pth")
        gather(lib, [item for item in sorted(lib.iterdir()) if item != site], home / (pth.stem + ".zip"), frozen)
    zipped = [item for item in parts if pure(item)]
    gather(site, zipped, lib / "site.zip")
    for item in parts:
        if item not in zipped and item.name not in WHOLE:
            bare(site, item)
    for folder in sorted((d for d in lib.rglob("*") if d.is_dir()), reverse=True):
        if not any(folder.iterdir()):
            folder.rmdir()


if __name__ == "__main__":
    slim(Path(sys.argv[1]).resolve())
