"""큰 모델을 이름 찾기 선생으로 학습한다(B/I/O 3표지). GPU.

python 선생.py <바탕 모델 이름 또는 폴더> <학교 jsonl> <일반 jsonl 또는 -> <나갈 폴더> --held 검증틀.txt [--lr 2e-5] [--epochs 4] [--batch 32]
나가는 것: 가중치, tokenizer.json, model_fp32.onnx, model.onnx(INT8). onnx는 앱의 ner.py가 그대로 읽게 59표지 꼴(0=O, 31=B, 32=I)로 낸다.
"""
import argparse
import json
import random
import time
from pathlib import Path

import torch
from transformers import AutoModelForTokenClassification, AutoTokenizer

SIZE, STEP = 400, 200
ask = argparse.ArgumentParser()
ask.add_argument("base"); ask.add_argument("school"); ask.add_argument("general"); ask.add_argument("out")
ask.add_argument("--held"); ask.add_argument("--lr", type=float, default=2e-5); ask.add_argument("--epochs", type=int, default=4)
ask.add_argument("--batch", type=int, default=32); ask.add_argument("--general-n", type=int, default=1000); ask.add_argument("--revision", default=None); ask.add_argument("--seed", type=int, default=0)
ask = ask.parse_args()
torch.manual_seed(ask.seed); random.seed(ask.seed)
dev = "cuda"
tok = AutoTokenizer.from_pretrained(ask.base)
model = AutoModelForTokenClassification.from_pretrained(ask.base, num_labels=3, revision=ask.revision, use_safetensors=True).to(dev)
CLS, SEP, PAD = tok.cls_token_id, tok.sep_token_id, tok.pad_token_id


def windows(text, spans):
    code = tok(text, add_special_tokens=False, return_offsets_mapping=True)
    ids, gold = code["input_ids"], []
    for a, b in code["offset_mapping"]:
        tag = 0
        for s, e, kind in spans:
            if b <= s or e <= a:
                continue
            tag = -100 if kind != "이름" or a < s or b > e else 1 if a == s or not text[s:a].strip() else 2
        gold.append(tag)
    for start in range(0, max(1, len(ids) - (SIZE - STEP)), STEP) if ids else ():
        yield ids[start:start + SIZE], gold[start:start + SIZE]


def make(rows):
    return [w for r in rows for w in windows(r["text"], r["spans"])]


school = [json.loads(l) for l in Path(ask.school).read_text(encoding="utf-8").splitlines()]
for r in school:
    r["spans"] = [(s, e, kind) for s, e, kind in r["spans"] if kind in ("이름", "모름")]  # 모름: 이름인지 정하지 않은 자리(별명 등)는 손실에서 뺀다
held = set(Path(ask.held).read_text(encoding="utf-8").split())
train = make([r for r in school if r["틀"] not in held])
valid = make([r for r in school if r["틀"] in held])
if ask.general != "-":
    general = [json.loads(l) for l in Path(ask.general).read_text(encoding="utf-8").splitlines()]
    random.Random(2).shuffle(general)
    train += make([{"text": g["source_text"], "spans": [(m["start"], m["end"], "이름") for m in g["privacy_mask"] if m["label"] == "NAME"]} for g in general[:ask.general_n]])
print(f"학습 창 {len(train)}개, 검증 {len(valid)}개", flush=True)


def batch(items):
    n = max(len(x) for x, _ in items) + 2
    ids = torch.full((len(items), n), PAD); mask = torch.zeros((len(items), n), dtype=torch.long); gold = torch.full((len(items), n), -100)
    for r, (x, g) in enumerate(items):
        ids[r, :len(x) + 2] = torch.tensor([CLS, *x, SEP]); mask[r, :len(x) + 2] = 1; gold[r, 1:len(x) + 1] = torch.tensor(g)
    return ids.to(dev), mask.to(dev), gold.to(dev)


def score():
    model.eval(); tp = fp = fn = 0
    with torch.no_grad():
        for at in range(0, len(valid), 64):
            ids, mask, gold = batch(valid[at:at + 64])
            p = torch.softmax(model(input_ids=ids, attention_mask=mask).logits.float(), -1)
            mine = (p[..., 1] + p[..., 2]) >= 0.3
            ok = gold != -100
            tp += int((mine & (gold > 0) & ok).sum()); fp += int((mine & (gold == 0) & ok).sum()); fn += int((~mine & (gold > 0) & ok).sum())
    model.train()
    return f"정밀도 {tp / max(1, tp + fp):.3f} 재현율 {tp / max(1, tp + fn):.3f} (잘못 {fp}, 놓침 {fn})"


opt = torch.optim.AdamW(model.parameters(), lr=ask.lr, weight_decay=0.01)
steps = ask.epochs * ((len(train) + ask.batch - 1) // ask.batch)
plan = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min((s + 1) / max(1, steps // 10), max(0.0, (steps - s) / max(1, steps - steps // 10))))
model.train()
for epoch in range(ask.epochs):
    random.shuffle(train); t0 = time.time(); total = 0.0; n = 0
    for at in range(0, len(train), ask.batch):
        ids, mask, gold = batch(train[at:at + ask.batch])
        with torch.autocast("cuda", dtype=torch.bfloat16):
            logits = model(input_ids=ids, attention_mask=mask).logits
        loss = torch.nn.functional.cross_entropy(logits.float().view(-1, 3), gold.view(-1), ignore_index=-100)
        loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0); opt.step(); plan.step(); opt.zero_grad()
        total += float(loss); n += 1
    print(f"에폭 {epoch + 1}: 손실 {total / n:.4f}, {time.time() - t0:.0f}초 | {score()}", flush=True)

out = Path(ask.out); out.mkdir(parents=True, exist_ok=True)
model.save_pretrained(out); tok.save_pretrained(out)


class App(torch.nn.Module):  # 앱의 ner.py는 59표지 가운데 31(B-NAME), 32(I-NAME)만 읽는다
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, input_ids, attention_mask):
        three = self.m(input_ids=input_ids, attention_mask=attention_mask).logits
        full = torch.full((*three.shape[:2], 59), -30.0, dtype=three.dtype, device=three.device)
        full[..., 0] = three[..., 0]; full[..., 31] = three[..., 1]; full[..., 32] = three[..., 2]
        return full


from onnxruntime.quantization import QuantType, quantize_dynamic  # noqa: E402
cpu = model.float().cpu().eval()
ids = torch.randint(5, 1000, (1, 16))
torch.onnx.export(App(cpu), (ids, torch.ones_like(ids)), str(out / "model_fp32.onnx"), input_names=["input_ids", "attention_mask"], output_names=["logits"],
                  dynamic_axes={"input_ids": {0: "batch", 1: "length"}, "attention_mask": {0: "batch", 1: "length"}, "logits": {0: "batch", 1: "length"}}, opset_version=14, dynamo=False)
quantize_dynamic(str(out / "model_fp32.onnx"), str(out / "model.onnx"), weight_type=QuantType.QUInt8)
print({p.name: p.stat().st_size for p in out.glob("*.onnx")}, (out / "tokenizer.json").exists())
