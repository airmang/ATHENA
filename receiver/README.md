# 베타 사용 기록을 받는 곳

아테나 베타 판이 하루 한 번 보내는 숫자를 받아 합계에 더하는 Cloudflare Worker입니다. 앱 묶음에는 들어가지 않습니다. 받은 글과 보낸 PC의 정보는 우리 데이터베이스에 저장하지 않고, `날짜, 판, 이름, 합계`만 남깁니다. Cloudflare는 통신과 보안을 위해 접속 주소(IP)를 따로 처리할 수 있습니다.

## 올리기 (Cloudflare 계정이 있는 PC에서 한 번)

```powershell
cd receiver
npx wrangler@latest login                          # 브라우저에서 계정 허락
npx wrangler@latest d1 create athena-beta          # 나온 database_id를 wrangler.jsonc에 적는다. 설정 파일에 넣어 주겠냐고 물으면 아니오(DB가 두 번 적힌다)
npx wrangler@latest d1 execute athena-beta --remote --file=./schema.sql
npx wrangler@latest secret put KEY                 # 합계를 볼 때 쓸 열쇠. 길고 아무렇게나 지은 글. Worker를 새로 만들겠냐고 물으면 예
npx wrangler@latest deploy                         # 끝에 나오는 https://athena-beta.<계정>.workers.dev 가 받는 곳
```

그 주소를 `app/beta.cjs`의 `PLACE`에 넣습니다. 올린 뒤 Cloudflare 화면에서 이 Worker의 기록(Logs)이 꺼져 있는지 확인하고, 베타 앱으로 가상 기록을 하나 보내 204로 받는지 본 다음 시험 합계를 지웁니다(`d1 execute athena-beta --remote --command="DELETE FROM totals"`). 누구나 보낼 수 있는 주소라 숫자는 흐름을 보는 자료로만 읽습니다. 마구 보내는 일이 생기면 Cloudflare의 요청 수 제한을 겁니다.

## 모인 것 보기

```powershell
curl.exe -H "Authorization: Bearer <열쇠>" https://athena-beta.<계정>.workers.dev
```

`reports`는 받은 하루치 기록의 수입니다. 응답이 끊겨 같은 날 것이 두 번 더해질 수 있으니 딱 떨어지는 수로 읽지 않습니다. 열쇠는 명령 기록에 남으니 다 쓰면 `secret put KEY`로 바꿉니다.

## 끝내기

2027-04-14 뒤에는 스스로 받지 않습니다(`worker.mjs`의 `END`). 합계는 그 뒤에도 볼 수 있습니다. 2027-04-30까지 합계를 내려받고 Worker와 D1 데이터베이스를 지웁니다(지운 데이터베이스는 Cloudflare에 이레 더 남습니다).
