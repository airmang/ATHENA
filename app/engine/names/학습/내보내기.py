"""학습 가능한 가중치 폴더를 onnx로 내보내고 동적 INT8(QUInt8)로 양자화한다. python 내보내기.py <모델 폴더> <나갈 폴더>"""
import shutil
import sys
import tempfile
from pathlib import Path
import torch
from transformers import AutoModelForTokenClassification
from onnxruntime.quantization import QuantType, quantize_dynamic

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
model = AutoModelForTokenClassification.from_pretrained(src).eval()


class Two(torch.nn.Module):  # 제품은 input_ids와 attention_mask만 넣는다
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, input_ids, attention_mask):
        return self.m(input_ids=input_ids, attention_mask=attention_mask).logits


ids = torch.randint(5, 1000, (1, 16))
tmp = Path(tempfile.mkdtemp(prefix="onnx_"))  # 양자화 도구가 한글 경로에서 중간 파일을 못 찾는다
torch.onnx.export(Two(model), (ids, torch.ones_like(ids)), str(tmp / "model_fp32.onnx"), input_names=["input_ids", "attention_mask"], output_names=["logits"],
                  dynamic_axes={"input_ids": {0: "batch", 1: "length"}, "attention_mask": {0: "batch", 1: "length"}, "logits": {0: "batch", 1: "length"}}, opset_version=14, dynamo=False)
quantize_dynamic(str(tmp / "model_fp32.onnx"), str(tmp / "model.onnx"), weight_type=QuantType.QUInt8)
for name in ("model_fp32.onnx", "model.onnx"):
    shutil.copy(tmp / name, out / name)
shutil.rmtree(tmp)
print({p.name: p.stat().st_size for p in out.glob("*.onnx")})
