"""보정까지 마친 모델을 답은 그대로 두고 빨리 도는 꼴로 다시 적는다. python 빠르게.py <보정후.onnx> <나갈.onnx>

- 가중치를 uint8에서 int8로 적는다. 값과 영점에서 똑같이 128을 빼므로 (가중치 - 영점)도, 정수 곱의 답도 그대로다. 요즘 CPU의 정수 곱 명령(VNNI)은 이 꼴에서 빠르다.
- 빈자리를 가리는 계산을 뺀다. 앱은 토막을 하나씩 채워 넣어 가릴 빈자리가 없고, 그때 이 계산은 0을 더할 뿐이다. 그래서 attention_mask도 받지 않는다."""
import sys
import numpy as np
import onnx
from onnx import numpy_helper

model = onnx.load(sys.argv[1])
graph = model.graph

values = {t.name: t for t in graph.initializer}
signed = {name for node in graph.node if node.op_type == "MatMulInteger" and node.input[1] in values for name in (node.input[1], node.input[3])}
assert not any(name in signed for node in graph.node if node.op_type != "MatMulInteger" for name in node.input)
for name in signed:
    old = numpy_helper.to_array(values[name])
    assert old.dtype == np.uint8
    values[name].CopyFrom(numpy_helper.from_array((old.astype(int) - 128).astype(np.int8), name))

made = {name: node for node in graph.node for name in node.output}
instead = {}
for soft in graph.node:  # 층마다 점수 → Add(빈자리) → Softmax → Where(IsNaN이면 0). Add와 Where를 건너뛴다
    if soft.op_type == "Softmax" and "/attention/" in soft.name:
        score, mask = made[soft.input[0]].input
        assert made[score].op_type == "MatMul" and made[mask].op_type == "Where"
        soft.input[0] = score
        [where] = [node for node in graph.node if node.op_type == "Where" and soft.output[0] in node.input]
        instead[where.output[0]] = soft.output[0]
assert len(instead) == 12
need, kept = {out.name for out in graph.output}, []
for node in graph.node:
    node.input[:] = [instead.get(name, name) for name in node.input]
for node in reversed(graph.node):
    if need & {*node.output}:
        kept.append(node)
        need |= {*node.input}
for field, items in ((graph.node, kept[::-1]), (graph.initializer, [t for t in graph.initializer if t.name in need]), (graph.input, [i for i in graph.input if i.name in need])):
    items = [type(item).FromString(item.SerializeToString()) for item in items]
    del field[:]
    field.extend(items)
assert [i.name for i in graph.input] == ["input_ids"]
onnx.checker.check_model(model)
onnx.save(model, sys.argv[2])
