# 이름 찾기 모델

[Timu-code/hahoe-ko-pii-ner](https://huggingface.co/Timu-code/hahoe-ko-pii-ner)의 가중치(`model.safetensors`)를 학교 글로 추가 학습(큰 모델의 판정을 따라 배우는 증류)하고 onnx로 바꿔 INT8로 양자화한 것이다. `tokenizer.json`은 그 저장소의 것을 바꾸지 않고 담았다. Apache-2.0([LICENSE](LICENSE)).
바탕 모델은 [atonlee/koelectra-ko-pii-ner](https://huggingface.co/atonlee/koelectra-ko-pii-ner), [monologg/koelectra-small-v3-discriminator](https://huggingface.co/monologg/koelectra-small-v3-discriminator)이다.
바탕의 학습 자료는 KDPII(연세대 김한샘 연구실, TSCIENTIFIC), townboy/korean-pii-dataset, BCCard/privacy-filter-openpii-masking이고 모두 CC BY 4.0이다.

현재 `model.onnx`는 15,629,672바이트다. SHA256은 `6743c8c029d076b5146434e187d63d102a2abb030bc3754a0300883ef66966c3`이다. 보정까지 마친 모델(SHA256 `5081f19f1829d990fb17b84fbde515d31a261d49c1701ca281ef3bfd75e804f3`)을 [빠르게.py](학습/빠르게.py)로 다시 적은 것이고, 답은 비트까지 같다. VNNI가 없는 CPU에서는 `ner.py`가 정확한 곱을 고른다.

## 짧은 말 보정

자료 한 칸에 ‘이어서’만 들어 있으면 기존 모델이 학생 이름으로 가렸다. 교사가 입력창에 친 ‘이어서’는 기존에도 그대로였다. 두 경로의 문턱은 그대로 두고, 동결한 INT8 모델에 [보정기](학습/짧은말.py)를 붙였다.

입력 전체가 한글 한 낱말(2~4자, 1~3토큰)이고 원래 이름 확률이 모든 토큰에서 0.3 이상 0.998 미만일 때만 보정한다. 두 학습 조건 중 하나 이상에서 작은 신경망이 일반어로 강하게 판단하고, 토큰과 이웃 토큰 쌍의 출현 분포도 뒷받침해야 한다. 그때만 이름 시작과 이어짐의 점수를 함께 낮춰 합산 확률을 0.15로 맞춘다. 등록 명단의 0.1과 호칭 앞의 0.005보다 높게 두었다.

검증틀을 뺀 학교 합성 글 4,146편에서 이름과 일반어를 뽑았다. 가상 이름과 조사·어미를 붙인 예시를 더해 두 묶음(32,250개와 41,560개, 서로 중복 있음)을 만들었다. 토큰 통계에는 [은전한닢 mecab-ko-dic 2.1.1](https://bitbucket.org/eunjeon/mecab-ko-dic/downloads/)(Yongwoon Lee, Yungho Yu, [Apache-2.0](LICENSE))의 일반 명사·부사·연결 어미만 사용했다. 학습용 라이브러리는 앱에 넣지 않는다. 사전에서는 아래의 낱말 목록만 넣는다.

이름 놓침 / 잘못 바꿈을 실제 가리는 위치로 비교했다. 이름 중 한 글자라도 남으면 놓침으로 세고, 어떤 정답과도 겹치지 않는 가림을 잘못 바꿈으로 센다.

| 합성 글 | 보정 전 | 보정 후 |
|---|---:|---:|
| 고를 때 쓴 짧은 글 1,182편 중 중복을 뺀 1,149편(이름 535곳) | 44 / 28 | 44 / 19 |
| 기존 학교 글 2,050편(이름 4,534곳, 명단 없음) | 368 / 273 | 368 / 273 |
| 독립 작성한 글 중 기존 시험과 중복을 뺀 1,272편(이름 421곳) | 13 / 38 | 13 / 34 |
| 위 1,272편에서 보정기 학습 예시와 입력이 같은 글까지 뺀 774편(이름 402곳) | 13 / 23 | 13 / 22 |

새 글에서 바로잡은 네 낱말 중 세 개는 보정기 학습 예시에도 있었다. 입력 전체가 그 예시와 다른 글에서 확인된 차이는 한 곳이다. 사전에 있던 낱말이나 본체가 학습한 표현과 겹칠 수 있어 실제 학교의 오류율로 일반화할 수 없다.

위 표와 아래 증류 비교는 가리개가 국어사전(Kiwi)으로 보통 낱말을 거르던 때 잰 것이다. 지금 가리개에는 그 사전이 없다.

## 보통 명사 목록

`nouns.txt.gz`는 [은전한닢 mecab-ko-dic 2.1.1](https://bitbucket.org/eunjeon/mecab-ko-dic/downloads/)(Yongwoon Lee, Yungho Yu, [Apache-2.0](LICENSE))의 일반 명사(`NNG.csv`)와 부사(`MAG.csv`)에서 한글 2~4자 낱말만 뽑아 고쳐 담은 것이다. 194,301낱말, 661,351바이트다. 모델이 이름이라고 했지만 덜 확신하고(`privacy.py`의 `NOUN_SURE` 미만) 호칭도 이름표("이름:")도 붙지 않은 말이 여기 있으면 이름으로 받지 않는다. 알레르기 칸의 '땅콩'이 학생으로 가려지던 것을 막는다.

사람 이름으로도 흔한 말은 뽑을 때 뺐다. 같은 사전의 인명(`Person.csv`, `Person-actor.csv`)에 있는 세 글자 이름과, 그 인명 셋 이상에 쓰인 두 글자 이름('하늘', '보람'), 그 이름에 '이'를 붙인 말('지은이')이다. 낱말을 손으로 더하거나 빼지 않는다. '바다', '가온'처럼 그 인명에 드문 이름은 목록에 남아 있어, 모델이 덜 확신하면 놓칠 수 있다.

앱의 엔진 환경에서 `python names/학습/사전.py mecab-ko-dic-2.1.1-20180720`으로 다시 만든다. 받는 곳과 해시는 아래 "짧은 말 보정만 다시 하기"에 있다.

## 추가 학습에 쓴 것

| 자료 | 쓰임 | 라이선스 |
|---|---|---|
| 학교 합성 글 4,550편. [학습/틀](학습/틀)의 틀 940개에서 사람 자리를 지어낸 이름으로 채웠다. 실제 학교 글이나 명단은 없다 | 이름 자리 정답 | 이 저장소 |
| [KDPII](https://doi.org/10.5281/zenodo.10968609) train의 대화 3,664편. Yonsei University Hansaem Kim's Lab, TSCIENTIFIC Co., Ltd. 사람 이름(PS_NAME)만 정답으로 쓰고 별명은 배우지 않게 뺐다 | 이름 자리 정답 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [townboy/korean-pii-dataset](https://huggingface.co/datasets/townboy/korean-pii-dataset) validation 1,510편 | 원래 모델의 답을 그대로 따르게 해 이름 말고 다른 것을 잊지 않게 함 | CC BY 4.0 |
| 같은 자료의 train 9,227편과 위 학교 합성 글 | 선생이 매긴 이름 확률을 붙여 따라 배움 | CC BY 4.0 |

선생은 [klue/roberta-large](https://huggingface.co/klue/roberta-large)를 위 정답 글로 학습한 것이다. 이 저장소와 앱에는 선생의 가중치가 없고, 선생이 글자마다 매긴 이름 확률만 이 모델이 배웠다. KLUE의 글(CC BY-SA 4.0)은 학습 글로 쓰지 않았다.
받은 공개 자료의 본문은 저장소에 담지 않았다.

## 짧은 말 보정 전의 증류 비교

지어낸 학교 글에서 이름 놓침 / 이름 아닌 말을 잘못 바꿈. 명단 없이 잰 것이다.

| | 바꾸기 전 모델 | 이 모델 |
|---|---|---|
| 고르는 데 쓴 글 1,650편(이름 2,812곳) | 136 / 259 | 121 / 136 |
| 처음 보는 글 200편(이름 849곳) | 127 / 229 | 108 / 66 |

바꾸기 전보다 약해진 곳은 한 글자 이름과 보통 낱말과 꼴이 같은 이름('율이', '봄이 어머님')이다. 학생 명단을 넣으면 줄어든다.

## 다시 만들기

[학습](학습) 폴더에서 한다. torch, transformers, onnx, onnxruntime, tokenizers가 필요하고 GPU로 한 시간쯤 걸린다.
`바탕` 폴더에는 Timu-code/hahoe-ko-pii-ner의 `model.safetensors`, `config.json`, `tokenizer.json`을 받아 둔다.
KDPII의 `train.json`과 townboy의 `corpus_all.jsonl`을 받아, townboy는 split이 validation인 줄을 `일반.jsonl`로, train인 줄의 `source_text`를 `{"id", "text"}` 꼴의 `증류글.jsonl`로 적는다. 학교 글에서 `{"id", "text"}`만 남긴 줄도 `증류글.jsonl`에 잇는다.

```
python 채우기.py 틀 학교.jsonl
python 맞추기.py train.json kdpii.jsonl
cat 학교.jsonl kdpii.jsonl > 정답.jsonl
python 선생.py klue/roberta-large 정답.jsonl 일반.jsonl 선생 --held 검증틀.txt --batch 16
python 매기기.py 선생 증류글.jsonl 매긴글.jsonl
python 증류.py 바탕 정답.jsonl 매긴글.jsonl 일반.jsonl 모델 --held 검증틀.txt --batch 16 --epochs 4 --hot 1
python 내보내기.py 모델 내보낸것
```

`내보낸것/model.onnx`가 보정 전 모델이다. 증류부터 다시 하면 같은 조건에서도 이름 놓침이 다섯 곳쯤 달라진다.
틀을 쓰는 법은 [학습/틀-규격.md](학습/틀-규격.md)에 있다. 이 폴더는 설치 묶음에 넣지 않는다.

### 짧은 말 보정만 다시 하기

보정 전 모델은 커밋 `486cec6`의 `app/engine/names/model.onnx`다. SHA256은 `a520569f46cb384200adf068056f4ccceb6316f3cd5fc6e29b1e32feda18adca`이다. [사전 압축 파일](https://bitbucket.org/eunjeon/mecab-ko-dic/downloads/mecab-ko-dic-2.1.1-20180720.tar.gz)의 SHA256은 `fd62d3d6d8fa85145528065fabad4d7cb20f6b2201e71be4081a4e9701a5b330`이다. 압축 안의 `NNG.csv`, `MAG.csv`, `EC.csv`가 있는 폴더를 지정한다.

별도 학습 환경에서 CPU로 실행한다. 재현 확인에 Python 3.12, numpy 2.5.5, scipy 1.18.1, scikit-learn 1.10.0, onnx 1.24.0, tokenizers 0.23.3을 썼다. 아래는 `학습` 폴더에서 실행할 때의 예다.

```
python 채우기.py 틀 학교.jsonl
python 짧은말.py 보정전.onnx 학교.jsonl mecab-ko-dic-2.1.1-20180720 보정후.onnx
python 빠르게.py 보정후.onnx ../model.onnx
```

앱은 `빠르게.py`까지 거친 모델만 읽는다. 그 앞의 모델은 `attention_mask`도 받아서 그대로 놓으면 오류로 멈춘다.

## 한계

- 문맥 없는 이름과 보통 낱말은 글자가 같을 수 있다. 드문 이름이 남거나 일반어가 가려질 수 있다. 긴 글에서 같은 글자를 일괄 가리는 동작은 그대로다.
- [학습/재기](학습/재기)는 이 종류를 재는 지어낸 글이다. 친말(이름 없는 짧은 말 160)과 이름지시(이름 218곳)는 교사가 친 말로, 자료꼴(이름 없는 140)과 홀로이름(60)은 자료로 읽혀 잰다. `measure_privacy.py`는 모든 글을 자료로 읽으므로 친 말 기준은 `privacy.find`의 출처를 "말"로 주어 따로 잰다.
