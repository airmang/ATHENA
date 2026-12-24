"""KDPII(CC BY 4.0)를 우리 학습 글 꼴로 맞춘다. python 맞추기.py <train.json> <나갈 jsonl>
대화 하나를 줄로 이어 한 편으로. PS_NAME은 이름, PS_NICKNAME은 모름(손실에서 뺌), 나머지는 표시하지 않는다."""
import collections
import json
import sys

talks = collections.OrderedDict()
for x in json.load(open(sys.argv[1], encoding="utf-8")):
    talks.setdefault(x["sent_idx"].split("_")[0], []).append(x)
n = names = 0
with open(sys.argv[2], "w", encoding="utf-8") as f:
    for key, lines in talks.items():
        text, spans = "", []
        for x in lines:
            for p in x["PII_set"]:
                kind = {"PS_NAME": "이름", "PS_NICKNAME": "모름"}.get(p["label"])
                if kind and x["sentence"][p["begin"]:p["end"]] == p["form"]:
                    spans.append([len(text) + p["begin"], len(text) + p["end"], kind]); names += kind == "이름"
                elif kind:
                    spans.append([len(text), len(text) + len(x["sentence"]), "모름"])  # 자리가 안 맞으면 그 줄을 뺀다
            text += x["sentence"] + "\n"
        f.write(json.dumps({"id": "kdpii." + key, "틀": "kdpii." + key, "text": text.rstrip("\n"), "spans": spans}, ensure_ascii=False) + "\n"); n += 1
print(f"대화 {n}편, 이름 자리 {names}곳")
