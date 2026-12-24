"""따로 까는 묶음을 만든다. 코드는 아테나와 붙이기 폴더의 것을 그대로 옮기고, 여기에는 까는 데 필요한 것만 둔다.

    python aegis/package/make.py <내려받은 ai-privacy-mask 폴더>

README는 그 저장소에서 바로 고친다. 여기서는 덮지 않는다.
"""
from pathlib import Path
import shutil
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ENGINE = "guard privacy roster schemas edit spots cells slides local ner"
ATTACH = "room run post"

out = Path(sys.argv[1]).resolve()
if not (out / ".git").is_dir():
    sys.exit("ai-privacy-mask 저장소를 내려받은 폴더를 주세요.")
shutil.copytree(HERE, out, dirs_exist_ok=True, ignore=shutil.ignore_patterns("make.py", "__pycache__", ".pytest_cache"))
code = out / "ai_privacy_mask"
(code / "names").mkdir(exist_ok=True)
for folder, names in ((ROOT / "app/engine", ENGINE), (ROOT / "aegis/attach", ATTACH)):
    for name in names.split():
        shutil.copyfile(folder / f"{name}.py", code / f"{name}.py")
shutil.copyfile(ROOT / "aegis/spec/0.3/protocol.json", code / "protocol.json")
for name in ("model.onnx", "tokenizer.json", "LICENSE"):
    shutil.copyfile(ROOT / "app/engine/names" / name, code / "names" / name)
shutil.copytree(ROOT / "rpp-public", out / "rpp", dirs_exist_ok=True, ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache", ".github", "pairs"))
shutil.copyfile(ROOT / "LICENSE.txt", out / "LICENSE")
