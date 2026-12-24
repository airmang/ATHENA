# 처리방침과 문의·신고 받는 곳

아테나의 개인정보 처리방침(`app/store/개인정보 처리방침.md`을 그대로 실음)을 보여 주고, 문의와 AI 답 신고를 받는 Cloudflare Worker입니다. 앱 묶음에는 들어가지 않습니다. 스토어에 낼 주소 둘이 여기서 나옵니다.

- `/` 개인정보 처리방침
- `/tell` 문의, AI 답 신고, 불편한 점을 적어 보내는 곳
- `/notes` 받은 글 보기(열쇠가 있어야 함)

받은 글은 `접수 번호, 받은 날짜, 종류, 글, 적어 준 메일 주소`만 저장합니다. 하루에 200개까지, 글 하나는 4,000자까지 받습니다. 매일 한국 시간 자정에 Cron이 받은 날짜로부터 90일이 지난 글을 자동으로 지웁니다. 새 글을 받을 때도 같은 기준으로 지우며, 조회할 때는 삭제 전이라도 기한이 지난 글을 보여 주지 않습니다. 지운 글도 Cloudflare D1의 되돌리기 기록에 얼마 동안(무료 요금제 7일) 남습니다.

## 올리기 (Cloudflare 계정이 있는 PC에서 한 번)

```powershell
cd pages
npx wrangler@latest login
npx wrangler@latest d1 create athena-info          # 나온 database_id를 wrangler.jsonc에 적는다. 설정 파일에 넣어 주겠냐고 물으면 아니오
npx wrangler@latest d1 execute athena-info --remote --file=./schema.sql
npx wrangler@latest secret put KEY                 # 받은 글을 볼 때 쓸 열쇠. 길고 아무렇게나 지은 글
npx wrangler@latest deploy                         # 끝에 나오는 https://athena-info.athena-school.workers.dev 가 처리방침 주소 (12월 19일에 올림)
```

처리방침 글을 고치면 다시 `deploy`해야 바뀝니다. 올린 뒤 Cloudflare 화면에서 이 Worker의 기록(Logs)이 꺼져 있는지 확인합니다.

## 받은 글 보기와 지우기

```powershell
curl.exe -H "@$HOME\athena-info-key.txt" https://athena-info.athena-school.workers.dev/notes   # 파일 한 줄: Authorization: Bearer <열쇠>
npx wrangler@latest d1 execute athena-info --remote --command="DELETE FROM notes WHERE id IN (3, 7)"
```

한 주에 한 번은 열어 봅니다. AI 답 신고는 내용을 보고 앱의 안내나 막는 장치를 고칠지 정하고, 메일 주소가 있으면 답합니다. 일을 마친 글은 그 번호만 골라 지웁니다(번호 범위로 지우면 아직 안 본 글이 함께 지워집니다). 열쇠는 명령에 직접 적지 않고 파일에 둡니다. 한 번에 500개까지 보입니다.

## 이 PC에서 돌려 보기

```powershell
npx wrangler@latest d1 execute athena-info --local --file=./schema.sql
npx wrangler@latest dev --local
```
