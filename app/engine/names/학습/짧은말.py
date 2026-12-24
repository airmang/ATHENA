"""짧은 한 낱말의 과잉 가림을 줄이는 보정기를 학습해 기존 ONNX에 붙인다. names/README.md 참고."""

import argparse
import json
import random
import re
from collections import Counter
from functools import reduce
from itertools import pairwise
from pathlib import Path

import numpy as np
import onnx
from onnx import helper as H
from onnx import numpy_helper as NH
from sklearn.neural_network import MLPClassifier
from threadpoolctl import threadpool_limits
from tokenizers import Tokenizer
from 채우기 import GIVEN, SUR, SYL, VIET_GIVEN, WEST, WEST_SUR, WORD

HERE = Path(__file__).parent
PARTICLES = ["만", "은", "는", "도", "가", "이", "와", "과", "을", "를", "랑", "에게", "부터", "한테", "까지"]


def samples(rows, extended):
    """학교 글에서 다른 개인정보와 겹치지 않는 낱말을 떼고 짧은 양성·음성 예시를 만든다."""
    names, words = set(), set()
    for row in rows:
        text = row["text"]
        spans = row["spans"]
        for a, b, k in spans:
            if k == "이름":
                names.add(text[a:b])
        for m in re.finditer(r"[가-힣]{2,8}", text):
            if not any(a < m.end() and b > m.start() for a, b, k in spans):
                words.add(m[0])
    rng = random.Random(23)
    foreign = "".join(WEST + WEST_SUR + VIET_GIVEN)
    names.update(WORD + GIVEN)
    for i in range(3500):
        names.add("".join(rng.choices(foreign, k=rng.choice([2, 3, 3, 4]))))
        names.add("".join(rng.choices(SYL, k=2)))
        names.add(rng.choice(SUR) + rng.choice(SYL))
    words -= {p for n in names for p in (n, n[1:], *n.split())}
    for w in sorted(words):
        if len(w) == 2:
            words.add(w + rng.choice(["만", "도", "로", "까지", "부터", "처럼", "보다", "에서"]))
    if extended:
        for i in range(8000):
            name = rng.choice(GIVEN + WORD)
            if i % 2:
                name = rng.choice(SUR) + name
            names.add(name + rng.choice(["만", "도", "부터", "까지", "한테", "에게", "이", "랑", "와", "과"]))
        for w in sorted(words):
            if len(w) == 2:
                words.add(
                    w
                    + rng.choice(
                        ["해", "합니다", "하는", "할", "해줘", "해봐", "문", "서", "용", "중", "전", "후", "표", "시", "자"]
                    )
                )
    words -= names
    return [(s, y) for y, group in enumerate((words, names)) for s in sorted(group) if re.fullmatch("[가-힣]{2,8}", s)]


def features(model, strings):
    w = {
        i.name.split("word_embeddings.weight_")[-1]: NH.to_array(i)
        for i in model.graph.initializer
        if "word_embeddings.weight_" in i.name
    }
    emb = (w["quantized"].astype("f") - w["zero_point"]) * w["scale"]
    return np.stack([np.concatenate([emb[ids].mean(0), emb[ids[0]], emb[ids[-1]]]) for ids in strings]) * 20


def train(m, t, rows):
    """기존 INT8 임베딩의 평균·첫 조각·끝 조각에서 이름 여부를 배운다. 네 초기값의 로짓을 평균한다."""
    pairs = [(t.encode(s, add_special_tokens=False).ids, y) for s, y in rows]
    ids, y = zip(*[(i, y) for i, y in pairs if 1 <= len(i) <= 4])
    print("학습", len(y), sum(y), flush=True)
    x = features(m, ids)
    nets = []
    for seed in [23, 47, 73, 83]:
        clf = MLPClassifier(
            hidden_layer_sizes=(64,), batch_size=256, random_state=seed, max_iter=20, learning_rate_init=0.003
        )
        with threadpool_limits(1):
            for _ in range(20):
                clf.partial_fit(x, y, classes=[0, 1])
        nets.append(clf)
    return [
        np.concatenate([net.coefs_[0] for net in nets], axis=1),
        np.concatenate([net.intercepts_[0] for net in nets]),
        np.concatenate([net.coefs_[1] for net in nets], axis=0) / len(nets),
        np.mean([net.intercepts_[1] for net in nets], axis=0),
    ]


def statistics(t, rows, folder):
    """학교 합성 글과 공개 사전에서 토큰 쌍·끝 토큰의 학습 빈도를 센다. 범주별로 따로 센다."""
    seen, names, words = set(), Counter(), Counter()
    for row in rows:
        text = row["text"]
        for a, b, kind in row["spans"]:
            if kind == "이름":
                value = text[a:b]
                names[value] += 1
                if len(value) > 2:
                    names[value[1:]] += 1
        # 같은 틀에 여러 이름을 채웠어도 주변 낱말은 처음 한 번만 센다.
        if row["틀"] in seen:
            continue
        seen.add(row["틀"])
        for m in re.finditer("[가-힣]{2,}", text):
            if not any(a < m.end() and b > m.start() for a, b, _ in row["spans"]):
                words[m[0]] += 1

    def pieces(word):
        ids = t.encode(word, add_special_tokens=False).ids
        return list(pairwise(ids)) if len(ids) > 1 else [(ids[0], 0)]

    def counts(group):
        hist = Counter()
        for word, number in group.items():
            if re.fullmatch("[가-힣]{2,12}", word):
                for pair in pieces(word):
                    hist[pair] += number
        return hist

    def entries(kind):
        for line in (folder / (kind + ".csv")).read_text(encoding="utf8").splitlines():
            yield line.split(",")[0]

    public = Counter(word for kind in ("NNG", "MAG") for word in entries(kind) if re.fullmatch("[가-힣]{2,6}", word))
    endings = Counter()
    for word in entries("EC"):
        if len(word) == 2:
            x, y = [t.token_to_id("##" + c) for c in word]
            if x and y:
                endings[x, y] += 1

    def tails(group):
        return Counter(t.encode(s, add_special_tokens=False).ids[-1] for s in group if re.fullmatch("[가-힣]{2,8}", s))

    name_tail = tails(names)
    generated = Counter()
    for given in GIVEN + WORD:
        for suffix in PARTICLES:
            name_tail[t.encode(given + suffix, add_special_tokens=False).ids[-1]] += 1
    for given in set(GIVEN + WORD):
        for suffix in ["", *PARTICLES]:
            if len(given + suffix) > 1:
                generated.update(pieces(given + suffix))
        for surname in set(SUR):
            generated.update(pieces(surname + given))
    return counts(words), counts(names), counts(public), endings, generated, tails(words), name_tail


def make(t, stats):
    """추론에 필요한 범주만 저장한다. 뒤에서 참조하지 않을 상태는 내보내지 않는다."""
    school, names, public, endings, generated, word_tail, name_tail = stats
    n = t.get_vocab_size()
    lex = [t.id_to_token(i) for i in range(n)]

    def syllables(i):
        return lex[i].removeprefix("##")

    def token(i):
        raw = lex[i]
        s = syllables(i)
        if not re.fullmatch("[가-힣]{1,4}", s):
            return [0, 0, 0, 0]
        first = (i, 0)
        known = not names[first] and not generated[first]
        stable = known and school[first] > 0 and public[first] > 0 and (len(s) >= 3 or school[first] >= 10)
        tail = word_tail[i] >= 10 * (name_tail[i] + 1) and word_tail[i] >= 20
        # 글자 수, 이어지는 조각인지, 첫 조각의 두 특징, 일반어에 흔한 끝맺음인지
        return [len(s), int(raw.startswith("##")), int(stable) + 2 * int(known and s[0] not in SUR), int(tail)]

    V = np.array([token(i) for i in range(n)], np.int8)
    pairs = {}
    roots = {i for (i, j) in endings if school[i, j] > names[i, j] and public[i, j]}
    for x in sorted(school.keys() | public.keys() | names.keys() | generated.keys()):
        i, j = x
        if V[i, 0] == 0 or j and (not V[j, 1] or V[i, 0] + V[j, 0] > 4):
            continue
        common = (
            school[x] > names[x]
            and not generated[x]
            and (public[x] and (school[x] >= 2 or not j) or syllables(i)[0] not in SUR or V[i, 1])
        )
        evidence = public[x] >= 2 and not names[x] and not generated[x] and not school[x]
        suffix = endings[x] and school[x] > names[x] and public[x]
        noun = j in roots and public[x] and not V[i, 1] and V[i, 0] == V[j, 0] == 1
        conflict = (names[x] or generated[x]) and not V[i, 1]
        if not j:
            evidence = conflict = False
        elif not V[i, 1]:
            evidence = evidence and V[i, 2] >= 2 and V[i, 0] + V[j, 0] >= 2
            conflict = conflict and V[i, 2] > 0
        if V[i, 0] + V[j, 0] > 3:
            common = False
        flags = sum((1 << k) for k, val in enumerate([common, evidence, suffix, noun, conflict]) if val)
        if flags:
            pairs[n * i + j] = flags
    return V, pairs


def attach(model, t, params, stats):
    """한 글마다 보정 여부를 하나만 결정한다. 글 속 이름의 일부만 낮추면 실명이 남을 수 있다."""
    g = model.graph

    def const(name, value):
        key = "short_" + name
        g.initializer.append(NH.from_array(np.asarray(value), key))
        return key

    def node(op, *inputs, **kwargs):
        out = "short_" + str(len(g.node))
        g.node.append(H.make_node(op, list(inputs), [out], **kwargs))
        return out

    def scalar(n, x):
        return const(n, np.float32(x))

    one = const("start", [1])
    minus = const("end", [-1])
    idx = const("first", [0])

    def content(x):
        return node("Slice", x, one, minus, one)

    def at(x, i):
        return node("Gather", x, i, axis=1)

    def col(x, i):
        return node("Gather", x, i, axis=2)

    def both(*args):
        return reduce(lambda a, b: node("And", a, b), args)

    def either(*args):
        return reduce(lambda a, b: node("Or", a, b), args)

    z = scalar("zero", 0)
    # 같은 임베딩을 두 학습 조건에서 평가한다. 아래의 토큰 통계도 동의해야 낮춘다.
    word = content("/m/electra/embeddings/word_embeddings/Gather_output_0")
    x = node("Concat", node("ReduceMean", word, axes=[1]), at(word, idx), at(word, minus), axis=2)
    w, b, v, c = [node("Cast", const(key, arr.astype("float16")), to=1) for key, arr in zip(["w", "b", "v", "c"], params)]
    h = node("Relu", node("Add", node("MatMul", node("Mul", x, scalar("scale", 20)), w), b))
    score = node("ReduceMin", node("Add", node("MatMul", h, v), c), axes=[2])
    # 최대 세 토큰에서 첫 쌍과 끝 쌍을 본다. 한 토큰은 둘째 자리를 0으로 둔다.
    ids = content("input_ids")
    count = node("Sub", node("Gather", node("Shape", "input_ids"), one, axis=0), const("special", [2]))
    size = const("width", [t.get_vocab_size()])
    only = node("Equal", count, one)
    triple = node("Equal", count, const("three", [3]))
    second = node("Min", one, node("Sub", count, one))
    second_last = node("Max", idx, node("Sub", count, const("offset", [2])))
    left = node("Concat", at(ids, idx), at(ids, second_last), axis=1)
    right = node("Concat", at(ids, second), at(ids, minus), axis=1)
    keys = node("Add", node("Mul", left, size), node("Where", only, idx, right))
    V, pairs = make(t, stats)
    model.opset_import.append(H.make_opsetid("ai.onnx.ml", 2))
    flags = node(
        "LabelEncoder",
        keys,
        domain="ai.onnx.ml",
        keys_int64s=list(pairs),
        values_int64s=list(pairs.values()),
        default_int64=0,
    )
    two = const("two", [2])
    # [배치, 두 쌍, 1]로 맞춰 서로 다른 글의 조건이 섞이지 않게 한다.
    flags = node("Unsqueeze", flags, two)

    def bit(flag, k):
        n = flag if not k else node("Div", flag, const("bit" + str(k), [1 << k]))
        return node("Equal", node("Mod", n, two), one)

    obs, external, ending, noun, conflict = [bit(flags, i) for i in range(5)]

    def allpairs(x):
        return both(at(x, idx), at(x, minus))

    table = node("Cast", node("Gather", const("stats", V), ids), to=7)
    length = col(table, idx)
    axis = const("axis", [1])
    chars = node("ReduceSum", length, axis)
    cont = node("ReduceSum", col(table, one), axis)
    start = col(at(table, idx), two)
    last = col(at(table, minus), const("field", [3]))
    # 전부 한 낱말인 한글 2~4자만 대상으로 삼는다.
    valid = both(
        node("Greater", node("ReduceMin", length, axes=[1]), idx),
        node("Equal", cont, node("Sub", count, one)),
        node("LessOrEqual", count, const("maxwords", [3])),
        node("GreaterOrEqual", chars, two),
        node("LessOrEqual", chars, const("maxchars", [4])),
    )
    stable = node("Equal", node("Mod", start, two), one)
    free = node("GreaterOrEqual", start, two)
    observed = both(
        node("Less", chars, const("four", [4])), either(allpairs(obs), both(triple, at(noun, idx), at(ending, minus)))
    )
    suffix = both(
        node("Equal", at(length, minus), one),
        either(both(stable, node("Equal", count, two)), both(free, node("Equal", last, one))),
    )
    pattern = both(
        node("Greater", chars, two), node("Not", at(conflict, idx)), either(suffix, both(free, allpairs(external)))
    )
    old = "original_logits"
    for n in g.node:
        for i, name in enumerate(n.output):
            if name == "logits":
                n.output[i] = old
    p = node("ReduceSum", col(node("Softmax", old, axis=2), const("names", [31, 32])), const("outaxis", [2]))
    low = node("ReduceMin", content(p), axes=[1])
    high = node("ReduceMax", content(p), axes=[1])
    # 점수 높은 이름과, 조사나 지시 등이 섞여 일부만 이름으로 읽히는 입력은 보존한다.
    ok = both(
        valid,
        either(observed, pattern),
        node("Less", score, scalar("threshold", -1.5)),
        node("GreaterOrEqual", low, scalar("min", 0.3)),
        node("Less", high, scalar("max", 0.998)),
    )
    mask = np.zeros(59, dtype=np.float32)
    mask[31:33] = 1
    # 모든 토큰이 .3 이상이므로 이름 확률을 .15로 맞춘다.
    safe = node("Clip", p, scalar("eps", 0.15), scalar("almost", 0.999999))
    change = node("Log", node("Div", node("Mul", safe, scalar("odds", 0.85 / 0.15)), node("Sub", scalar("one", 1), safe)))
    penalty = node("Mul", node("Where", ok, change, z), const("mask", mask))
    g.node.append(H.make_node("Sub", [old, penalty], ["logits"]))
    onnx.checker.check_model(model)
    return model


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("base", "school", "dictionary", "output"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    held = set((HERE / "검증틀.txt").read_text(encoding="utf8").split())
    rows = [r for r in map(json.loads, args.school.read_text(encoding="utf8").splitlines()) if r["틀"] not in held]
    t = Tokenizer.from_file(str(HERE.parent / "tokenizer.json"))
    t.no_truncation()
    m = onnx.load(args.base)
    w, b, v, c = train(m, t, samples(rows, False))
    w2, b2, v2, c2 = train(m, t, samples(rows, True))
    params = [np.hstack([w, w2]), np.hstack([b, b2]), np.block([[v, v * 0], [v2 * 0, v2]]), np.hstack([c, c2])]
    onnx.save(attach(m, t, params, statistics(t, rows, args.dictionary)), args.output)


if __name__ == "__main__":
    main()
