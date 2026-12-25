# 글자 읽기 모델

스캔한 쪽과 사진에서 글자 자리를 찾는 모델과 한글을 읽는 모델이다. [RapidOCR](https://github.com/RapidAI/RapidOCR) v3.10이 내려받는 파일을, 하는 셈은 그대로 두고 빨리 도는 꼴로 [빠르게.py](빠르게.py)로 다시 적어 담았다. 바탕은 [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR)의 PP-OCR 모델이다. Apache-2.0([LICENSE](LICENSE)).

| 파일 | 받은 것의 sha256 | 다시 적은 것의 sha256 |
| --- | --- | --- |
| PP-OCRv6_det_small.onnx | 090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f | d42cbc8b0b1800947219045835dd9bcdea1c2cd636e8f95320ee04af0ad361e9 |
| korean_PP-OCRv5_rec_mobile.onnx | cd6e2ea50f6943ca7271eb8c56a877a5a90720b7047fe9c41a2e541a25773c9b | 44736f115a5c8f66ab469016038291ba18d5ce5ae2f3e4823f574085b3d6d9b0 |

모델을 새로 받으면 다시 적는다. 앱이 쓰는 파이썬에는 없는 onnx 꾸러미가 필요하다(1.24로 적었다).

```
python 빠르게.py <받은 찾는 모델> PP-OCRv6_det_small.onnx
python 빠르게.py <받은 읽는 모델> korean_PP-OCRv5_rec_mobile.onnx 접기
```
