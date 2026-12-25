# 서식 마켓

교사들이 아테나에서 만든 문서 서식을 나누는 Cloudflare Worker입니다. 앱 묶음에는 들어가지 않습니다. 앱은 학교 양식 화면에서 "서식 마켓"을 열 때만 접속합니다.

- `GET /list` 실은 서식 목록(최근 300개)
- `POST /add` 서식 올리기. `app/look.cjs`의 검사를 지난 것만 받고, 하루 100개, 기다리는 것 300개까지 받습니다.
- `POST /flag` 실은 서식을 신고하기. 서식 번호와 고른 까닭만 받습니다.
- `GET /` 마켓 소개와 나누기 규칙(`app/look.cjs`의 `MANNERS`)
- `/keep` 기다리는 서식과 신고를 보고 싣거나 내리는 화면(열쇠가 있어야 함)

저장하는 것은 이름, 설명, 올린 사람으로 적은 말, 모양 값(색, 글꼴, 선), 받은 날짜입니다. 문서의 글, 그림, 접속 주소(IP), 받은 시각은 저장하지 않습니다. 내려 달라는 요청은 `athena-info`의 `/tell`로 받아 서식을 지웁니다. 지운 서식도 D1의 되돌리기 기록에 얼마 동안(무료 요금제 7일) 남습니다.

## 올리기 (Cloudflare 계정이 있는 PC에서 한 번)

```powershell
cd market
npx wrangler@latest d1 create athena-papers       # 나온 database_id를 wrangler.jsonc에 적는다
npx wrangler@latest d1 execute athena-papers --remote --file=./schema.sql
npx wrangler@latest secret put KEY                 # 길고 아무렇게나 지은 글
npx wrangler@latest deploy                         # 나온 주소가 app/market.cjs의 PLACE와 같은지 본다
```

`app/look.cjs`의 규칙(글꼴 목록 등)을 고치면 여기도 다시 `deploy`합니다. 올린 뒤 Cloudflare 화면에서 기록(Logs)이 꺼져 있는지 확인합니다.

## 서식 살펴보기

브라우저로 https://athena-papers.athena-school.workers.dev/keep 을 열고 열쇠를 넣습니다. 신고 받은 것, 기다리는 것, 실은 것이 차례로 보이고 "싣기"나 "내리기"를 누르면 됩니다. 내린 것은 기다리는 서식으로 돌아가고, 거기서 지웁니다. 한 주에 한 번은 봅니다.

이름, 설명, 올린 사람에 사람이나 학교 이름, 광고, 욕설이 없는지 보고 싣습니다. 목록은 5분 동안 저장해 두고 보이므로 싣거나 뺀 것이 조금 늦게 보일 수 있습니다.

## 이 PC에서 돌려 보기

```powershell
npx wrangler@latest d1 execute athena-papers --local --file=./schema.sql
npx wrangler@latest dev --local
```

## 열기 전에 정할 것

하루 100개와 기다리는 300개는 모두를 합친 한도입니다. 접속 주소를 적지 않아 한 사람이 다 채우는 것을 막지 못합니다. 그런 일이 생기면 기다리는 것을 지우고, Cloudflare의 요청 수 제한을 켤지 정합니다.
