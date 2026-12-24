"""선생 모델로 글의 자리마다 이름 확률을 매긴다. python 매기기.py <선생 폴더> <글 jsonl> <나갈 jsonl>
나가는 줄: {"id", "text", "t": [[시작, 끝, P(B), P(I)], ...]}  선생 토큰의 글자 범위. 확률이 0.001 미만인 토큰은 뺀다(=0). 창은 앱의 ner.py와 같다."""
import json
import sys
from pathlib import Path

import torch
from transformers import AutoModelForTokenClassification, AutoTokenizer

SIZE, STEP = 400, 200
tok = AutoTokenizer.from_pretrained(sys.argv[1])
model = AutoModelForTokenClassification.from_pretrained(sys.argv[1]).cuda().eval()
rows = [json.loads(l) for l in Path(sys.argv[2]).read_text(encoding="utf-8").splitlines()]
with open(sys.argv[3], "w", encoding="utf-8") as f, torch.inference_mode():
    for n, row in enumerate(rows):
        code = tok(row["text"], add_special_tokens=False, return_offsets_mapping=True)
        ids, offsets, best = code["input_ids"], code["offset_mapping"], {}
        for start in range(0, max(1, len(ids) - (SIZE - STEP)), STEP) if ids else ():
            part = torch.tensor([[tok.cls_token_id, *ids[start:start + SIZE], tok.sep_token_id]]).cuda()
            p = torch.softmax(model(input_ids=part).logits[0, 1:-1].float(), -1).cpu()
            edge = (SIZE - STEP) // 2
            for k in range(p.shape[0]):
                if start and k < edge or start + SIZE < len(ids) and k >= SIZE - edge:
                    continue
                best[start + k] = (float(p[k, 1]), float(p[k, 2]))
        marks = [[a, b, round(best[i][0], 4), round(best[i][1], 4)] for i, (a, b) in enumerate(offsets) if i in best and a < b and sum(best[i]) >= 0.001]
        f.write(json.dumps({"id": row["id"], "text": row["text"], "t": marks}, ensure_ascii=False) + "\n")
        if n % 2000 == 0:
            print(n, len(rows), flush=True)
