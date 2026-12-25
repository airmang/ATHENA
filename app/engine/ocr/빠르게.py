"""받은 글자 모델을 하는 셈은 그대로 두고 빨리 도는 꼴로 다시 적는다. python 빠르게.py <받은.onnx> <나갈.onnx> [접기]

- 1.2e-38보다 작아 셈에 보탬이 없는 가중치를 0으로 적는다. CPU는 이런 수(denormal)를 곱할 때 몇 배 느려진다. 찾는 모델은 25만 개가 이렇다.
- 접기(읽는 모델): 합성곱 앞뒤에 따로 있는 상수 곱과 더하기를 합성곱의 가중치에 미리 셈해 넣는다. 가장자리를 0으로 채우는 합성곱 앞이라 넣지 못하는 것은 정규화 하나로 적는다.
  onnxruntime이 상수 하나를 곱하거나 더할 때마다 자료의 차례를 바꿨다 되돌리는 일이 함께 없어진다."""
import sys
import numpy as np
import onnx
from onnx import helper, numpy_helper

TINY = np.finfo(np.float32).tiny
model = onnx.load(sys.argv[1])
graph = model.graph
values = {t.name: numpy_helper.to_array(t) for t in graph.initializer}
values |= {n.output[0]: numpy_helper.to_array(n.attribute[0].t) for n in graph.node if n.op_type == "Constant"}


def put(array) -> str:
    name = f"folded_{len(values)}"
    values[name] = np.asarray(array, np.float32)
    return name


def split(node):
    """상수를 곱하거나 더하는 마디면 (상수, 나머지 입력)"""
    if node.op_type in ("Mul", "Add"):
        for const, other in (node.input, node.input[::-1]):
            if const in values:
                return values[const], other
    return None, None


def conv(node):
    weight = values[node.input[1]]
    return weight, values[node.input[2]] if len(node.input) > 2 else np.zeros(len(weight), np.float32)


def fold(nodes):
    last, same = {o.name for o in graph.output}, {}
    for node in nodes:  # 하는 일이 없는 Identity를 건너뛴다
        node.input[:] = [same.get(name, name) for name in node.input]
        if node.op_type == "Identity" and node.output[0] not in last:
            same[node.output[0]] = node.input[0]
    nodes = [n for n in nodes if n.output[0] not in same]
    made = {name: n for n in nodes for name in n.output}

    def users(name):
        return [n for n in nodes if name in n.input]

    for node in [*nodes]:  # 합성곱 → 상수 셈: 앞의 합성곱에 넣는다
        const, x = split(node)
        before = made.get(x)
        if const is None or not before or before.op_type != "Conv" or len(users(x)) > 1:
            continue
        weight, bias = conv(before)
        if const.size != 1 and const.shape != (1, len(weight), 1, 1):
            continue
        const = const.reshape(-1)
        weight, bias = (weight * const.reshape(-1, 1, 1, 1), bias * const) if node.op_type == "Mul" else (weight, bias + const)
        before.input[:] = [before.input[0], put(weight), put(bias)]
        before.output[0] = node.output[0]
        made[node.output[0]] = before
        nodes.remove(node)
    for node in nodes[::-1]:  # 상수 셈 → 합성곱: 뒤의 합성곱에 넣는다
        const, x = split(node)
        after = users(node.output[0])
        if const is None or const.size != 1 or not after or any(n.op_type != "Conv" for n in after):
            continue
        if node.op_type == "Add" and any(any(a.ints) or a.name == "auto_pad" for n in after for a in n.attribute if a.name in ("pads", "auto_pad")):
            continue
        for n in after:
            weight, bias = conv(n)
            weight, bias = (weight * const.item(), bias) if node.op_type == "Mul" else (weight, bias + const.item() * weight.sum((1, 2, 3)))
            n.input[:] = [x, put(weight), put(bias)]
        nodes.remove(node)
    made = {name: n for n in nodes for name in n.output}
    for node in [*nodes]:  # 합성곱 → HardSwish → 곱 → 더하기에 남은 곱과 더하기를 정규화 하나로
        const, x = split(node)
        if node.op_type != "Mul" or const is None or const.size != 1 or made[x].op_type != "HardSwish" or made[made[x].input[0]].op_type != "Conv":
            continue
        [add] = users(node.output[0])
        more, _ = split(add)
        assert add.op_type == "Add" and more.size == 1
        ones = np.ones(len(conv(made[made[x].input[0]])[0]))
        nodes[nodes.index(add)] = helper.make_node("BatchNormalization", [x, put(ones * const.item()), put(ones * more.item()), put(ones * 0), put(ones)], add.output, epsilon=0.0)
        nodes.remove(node)
    return nodes


nodes = fold([*graph.node]) if sys.argv[3:] else [*graph.node]
used = {name for n in nodes for name in n.input}
nodes = [n for n in nodes if n.op_type != "Constant" or n.output[0] in used]
kept = {o for n in nodes for o in n.output}
tensors = [numpy_helper.from_array(np.where(abs(a) < TINY, 0, a).astype(a.dtype) if a.dtype == np.float32 else a, name) for name, a in values.items() if name in used - kept]
nodes = [type(n).FromString(n.SerializeToString()) for n in nodes]
del graph.node[:], graph.initializer[:], graph.value_info[:]
graph.node.extend(nodes)
graph.initializer.extend(tensors)
onnx.checker.check_model(model)
onnx.save(model, sys.argv[2])
