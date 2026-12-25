"""작은 모델(학생)을 정답 있는 학교 글 + 선생이 매긴 글 + 일반 글로 학습한다. GPU.

python 증류.py <바탕 폴더> <학교 jsonl> <선생이 매긴 jsonl> <일반 jsonl> <나갈 폴더> --held 검증틀.txt [--lr 3e-5] [--epochs 3] [--neg 10] [--hot 5]
- 학교 글(정답): 이름 자리는 B/I, 나머지는 원래 모델의 분포에서 NAME 몫을 O로.
- 선생이 매긴 글: 이름 몫은 선생의 확률, 나머지 표지끼리의 비율은 원래 모델(NAME을 뺀 로짓의 softmax). 선생 판정이 한 학생 토큰 안에서 갈리면 손실에서 뺀다.
- 일반 글: 원래 모델의 분포 그대로.
"""
import argparse
import json
import random
import time
from pathlib import Path

import torch
from tokenizers import Tokenizer
from transformers import AutoModelForTokenClassification

B, I, O, SIZE, STEP = 31, 32, 0, 400, 200
ask = argparse.ArgumentParser()
for a in ("base", "school", "taught", "general_file", "out"):
    ask.add_argument(a)
ask.add_argument("--held"); ask.add_argument("--lr", type=float, default=3e-5); ask.add_argument("--epochs", type=int, default=3)
ask.add_argument("--neg", type=float, default=10.0); ask.add_argument("--hot", type=float, default=5.0); ask.add_argument("--general", type=int, default=1000); ask.add_argument("--batch", type=int, default=32)
ask.add_argument("--seed", type=int, default=0); ask.add_argument("--taught-n", type=int, default=0)  # 0이면 전부
ask = ask.parse_args()
torch.manual_seed(ask.seed); random.seed(ask.seed)
dev = "cuda"
tok = Tokenizer.from_file(str(Path(ask.base) / "tokenizer.json")); tok.no_truncation()
CLS, SEP, PAD = tok.token_to_id("[CLS]"), tok.token_to_id("[SEP]"), tok.token_to_id("[PAD]")
first = AutoModelForTokenClassification.from_pretrained(ask.base).to(dev).eval()
model = AutoModelForTokenClassification.from_pretrained(ask.base).to(dev)


def logits(ids):
    with torch.no_grad():
        return first(input_ids=torch.tensor([[CLS, *ids, SEP]], device=dev)).logits[0, 1:-1].float().cpu()  # noqa: F821 - 다 쓴 뒤 아래에서 지운다


def cut(n):
    return range(0, max(1, n - (SIZE - STEP)), STEP) if n else ()


def school_items(rows):
    items = []
    for row in rows:
        text, spans = row["text"], row["spans"]
        code = tok.encode(text, add_special_tokens=False)
        gold = []
        for a, b in code.offsets:
            tag = None
            for s, e, kind in spans:
                if kind not in ("이름", "모름") or b <= s or e <= a:
                    continue
                tag = -1 if kind == "모름" or a < s or b > e else B if a == s or not text[s:a].strip() else I
            gold.append(tag)
        for start in cut(len(code.ids)):
            ids, g = code.ids[start:start + SIZE], gold[start:start + SIZE]
            target = torch.softmax(logits(ids), -1); weight = torch.ones(len(ids))
            was = target[:, B] + target[:, I]
            target[:, O] += was; target[:, B] = target[:, I] = 0
            weight[was >= 0.3] = ask.neg
            for k, tag in enumerate(g):
                if tag == -1:
                    weight[k] = 0
                elif tag is not None:
                    target[k] = 0; target[k, tag] = 1; weight[k] = 1
            items.append((ids, target, weight, g, row["틀"]))
    return items


def taught_items(rows):
    items = []
    for row in rows:
        text = row["text"]
        pb, pi, begins, span = [0.0] * len(text), [0.0] * len(text), set(), {}
        for a, b, x, y in row["t"]:
            for c in range(a, min(b, len(text))):
                pb[c], pi[c] = x, y
                span[c] = (a, b)
            begins.add(a)
        code = tok.encode(text, add_special_tokens=False)
        for start in cut(len(code.ids)):
            ids, offs = code.ids[start:start + SIZE], code.offsets[start:start + SIZE]
            raw = logits(ids)
            was = torch.softmax(raw, -1)[:, [B, I]].sum(-1)
            raw[:, [B, I]] = -1e9
            rest = torch.softmax(raw, -1)  # NAME을 뺀 나머지 표지끼리의 비율
            target, weight = torch.zeros_like(rest), torch.ones(len(ids))
            for k, (a, b) in enumerate(offs):
                chars = [c for c in range(a, b) if not text[c].isspace()]
                if not chars:
                    weight[k] = 0; target[k] = rest[k]; continue
                each = [pb[c] + pi[c] for c in chars]
                q = sum(each) / len(each)
                if max(each) - min(each) > 0.5:  # 선생 판정이 이 토큰 안에서 갈린다(이름+조사가 한 토큰 등)
                    weight[k] = 0
                if q >= 0.1 and any(c in span and (span[c][0] < a or span[c][1] > b) for c in chars):  # 선생 토큰이 더 커서(이름+조사) 어느 글자가 이름인지 모른다
                    weight[k] = 0
                share = pb[a] / (pb[a] + pi[a]) if a in begins and pb[a] + pi[a] > 0 else 0.0
                target[k] = rest[k] * (1 - q); target[k, B] = q * share; target[k, I] = q * (1 - share)
                if weight[k] and (q >= 0.3 or float(was[k]) >= 0.3):
                    weight[k] = ask.hot if q >= 0.3 else ask.neg if q < 0.1 else 1.0
            items.append((ids, target, weight, None, None))
    return items


school = [json.loads(l) for l in Path(ask.school).read_text(encoding="utf-8").splitlines()]
held = set(Path(ask.held).read_text(encoding="utf-8").split())
t0 = time.time()
train = school_items([r for r in school if r["틀"] not in held])
valid = school_items([r for r in school if r["틀"] in held])
taught = [json.loads(l) for l in Path(ask.taught).read_text(encoding="utf-8").splitlines()] if ask.taught != "-" else []
random.Random(3).shuffle(taught)
extra = taught_items(taught[:ask.taught_n] if ask.taught_n else taught)
general = [json.loads(l) for l in Path(ask.general_file).read_text(encoding="utf-8").splitlines()]
random.Random(2).shuffle(general)
plain = []
for g in general[:ask.general]:
    code = tok.encode(g["source_text"], add_special_tokens=False)
    for start in cut(len(code.ids)):
        ids = code.ids[start:start + SIZE]
        plain.append((ids, torch.softmax(logits(ids), -1), torch.ones(len(ids)), None, None))
print(f"학습 창: 학교 {len(train)}, 선생이 매긴 글 {len(extra)}, 일반 {len(plain)} | 검증 {len(valid)} | 준비 {time.time() - t0:.0f}초", flush=True)
train = train + extra + plain
del first


def batch(items):
    n = max(len(i[0]) for i in items) + 2
    ids, mask = torch.full((len(items), n), PAD), torch.zeros((len(items), n), dtype=torch.long)
    target, weight = torch.zeros((len(items), n, 59)), torch.zeros((len(items), n))
    for r, (x, t, w, *_) in enumerate(items):
        ids[r, :len(x) + 2] = torch.tensor([CLS, *x, SEP]); mask[r, :len(x) + 2] = 1
        target[r, 1:len(x) + 1] = t; weight[r, 1:len(x) + 1] = w
    return ids.to(dev), mask.to(dev), target.to(dev), weight.to(dev)


def score():
    model.eval(); tp = fp = fn = 0
    with torch.no_grad():
        for x, t, w, gold, _ in valid:
            p = torch.softmax(model(input_ids=torch.tensor([[CLS, *x, SEP]], device=dev)).logits[0, 1:-1].float(), -1)
            for m, g in zip(((p[:, B] + p[:, I]) >= 0.3).tolist(), gold):
                if g == -1: continue
                tp += m and g is not None; fp += m and g is None; fn += (not m) and g is not None
    model.train()
    return f"정밀도 {tp / max(1, tp + fp):.3f} 재현율 {tp / max(1, tp + fn):.3f} (잘못 {fp}, 놓침 {fn})"


print("학습 전 |", score(), flush=True)
opt = torch.optim.AdamW(model.parameters(), lr=ask.lr, weight_decay=0.01)
steps = ask.epochs * ((len(train) + ask.batch - 1) // ask.batch)
plan = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min((s + 1) / max(1, steps // 10), max(0.0, (steps - s) / max(1, steps - steps // 10))))
model.train()
for epoch in range(ask.epochs):
    random.shuffle(train); t0 = time.time(); total = 0.0; n = 0
    for at in range(0, len(train), ask.batch):
        ids, mask, target, weight = batch(train[at:at + ask.batch])
        logp = torch.log_softmax(model(input_ids=ids, attention_mask=mask).logits.float(), -1)
        loss = (-(target * logp).sum(-1) * weight).sum() / weight.sum()
        loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0); opt.step(); plan.step(); opt.zero_grad()
        total += float(loss); n += 1
    print(f"에폭 {epoch + 1}: 손실 {total / n:.4f}, {time.time() - t0:.0f}초 | {score()}", flush=True)
out = Path(ask.out); out.mkdir(parents=True, exist_ok=True)
model.cpu().save_pretrained(out)
for name in ("tokenizer.json",):
    (out / name).write_bytes((Path(ask.base) / name).read_bytes())
(out / "설정.json").write_text(json.dumps(vars(ask), ensure_ascii=False), encoding="utf-8")
