# 문서 사이트

이 폴더의 마크다운이 아테나 문서 사이트의 글입니다. [VitePress](https://vitepress.dev)로 찍어 냅니다.

```powershell
npm.cmd ci --prefix docs
npm.cmd run dev --prefix docs     # 고치면서 보기
npm.cmd run build --prefix docs   # docs/.vitepress/dist 에 사이트 만들기
```

글을 더하면 `.vitepress/config.mjs`의 `sidebar`에 한 줄을 넣습니다. 저장소가 비공개인 동안 사이트 밖 저장소 파일은 링크로 잇지 않고 `기준.md`처럼 이름만 적습니다.

## 올리기 (Cloudflare 계정이 있는 PC에서)

처리방침이 올라간 Cloudflare 계정에 Worker `athena-docs`로 올립니다. 올리면 누구나 보는 주소가 생기므로, 글을 확인한 뒤에 올립니다.

```powershell
cd docs
npm.cmd ci
npm.cmd run build
npx wrangler@4.176.0 login
npx wrangler@4.176.0 deploy     # 끝에 나오는 https://athena-docs.athena-school.workers.dev 가 문서 주소
```

글을 고치면 다시 `build`와 `deploy`를 해야 바뀝니다. 이 PC에서 올릴 모습 그대로 보려면 `npx wrangler@4.176.0 dev`를 씁니다.
