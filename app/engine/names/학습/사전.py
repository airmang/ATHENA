"""사전에서 보통 명사와 부사를 뽑아 ../nouns.txt.gz로 적는다. names/README.md 참고.

python 사전.py mecab-ko-dic-2.1.1-20180720
"""
import csv
import gzip
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parents[1]))
from privacy import _surname  # noqa: E402


def words(*names, size="2,4"):
    rows = (row[0] for name in names for row in csv.reader(open(Path(sys.argv[1], name + ".csv"), encoding="utf-8")))
    return {word for word in rows if re.fullmatch(f"[가-힣]{{{size}}}", word)}


people = {word for word in words("Person", "Person-actor", size="3") if _surname(word) == 1}
given = Counter(word[1:] for word in people)
# 사람 이름으로도 흔한 말('하늘', '보람', '이슬')과, 그런 이름을 부르는 꼴과 같은 말('지은이')은 이름으로 남긴다
kept = sorted(word for word in words("NNG", "MAG") if word not in people and max(given[word], given[word.removesuffix("이")]) < 3)
(HERE.parent / "nouns.txt.gz").write_bytes(gzip.compress("\n".join(["", *kept, ""]).encode(), 9, mtime=0))
print(len(kept), "낱말")
