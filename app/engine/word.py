"""워드 첨부를 글로 바꾼다. 표는 표로 남기고, 그림과 수식, 머리말은 읽지 않는다."""
import re
import zipfile

import mammoth
from markdownify import markdownify

from edit import EditError

PICTURE = "(그림이 있던 자리. 읽지 않았다.)"
MATH = "> 이 문서에는 수식이 있는데 읽지 않았다. 수식이 필요하면 교사에게 묻는다.\n\n"


def read(path: str) -> str:
    try:
        with open(path, "rb") as file:
            page = mammoth.convert_to_html(file, convert_image=lambda _: [mammoth.html.text(PICTURE)]).value
        math = b"<m:oMath" in zipfile.ZipFile(path).read("word/document.xml")
    except (zipfile.BadZipFile, KeyError) as error:
        raise EditError("워드 문서를 읽지 못했습니다. 암호가 걸려 있으면 풀고, 워드에서 다시 저장해 주세요.") from error
    page = re.sub(r"<input[^>]*>", lambda box: "☑" if "checked" in box[0] else "☐", page)
    # 굵은 글씨 표시가 이름이나 번호에 붙으면 가리지 못한다.
    text = markdownify(page, strip=["strong", "em", "s", "a"], heading_style="ATX", table_infer_header=True, escape_underscores=False, escape_asterisks=False).strip()
    if not re.search(r"\w", text.replace(PICTURE, "")):
        raise EditError("읽을 수 있는 글자를 찾지 못했습니다.")
    return (MATH if math else "") + text + "\n"
