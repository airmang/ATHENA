// 미리보기의 쪽 맞춤과 쪽 이동을 진짜 브라우저에서 본다. 브라우저를 띄우므로 npm test에는 넣지 않는다: node app/tests/preview.mjs (받아 둔 크로미움을 쓰려면 CHROMIUM에 그 경로)
import {chromium} from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const code = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8').replaceAll('export function', 'function')
// 본문 높이 900에 꼭 맞는 쪽 여섯. 앞의 둘은 표지와 차례이고 셋째 쪽부터 1을 찍는다.
const page = n => `<section data-number="${n > 2 ? n - 2 : n}" class="hwpx-preview-page hwpx-engine-page hwpx-engine-flow-page" style="position:relative;width:794px;padding:50px;box-sizing:border-box;margin:0 auto 20px;background:#fff"><p class="hwpx-engine-page-status"><span class="hwpx-engine-overflow" hidden></span></p>
  <div class="hwpx-engine-flow" style="min-height:900px">${'<p style="height:90px;margin:0">글</p>'.repeat(10)}</div>${n > 2 ? `<span class="hwpx-page-number-text" data-number-text="${n - 2}"></span>` : ''}<div class="hwpx-engine-spill" hidden><div class="hwpx-engine-spill-flow"></div></div></section>`
const browser = await chromium.launch({executablePath: process.env.CHROMIUM || undefined})
try {
  const tab = await browser.newPage({viewport: {width: 1200, height: 900}})
  for (const zoom of [1, 1.25, 0.7]) {
    await tab.setContent(`<!doctype html><style>[hidden]{display:none} p{margin:0}</style><body>${[1, 2, 3, 4, 5, 6].map(page).join('')}</body>`)
    await tab.evaluate(([src, zoom]) => { new Function(src + ';return fit')()(document); document.body.style.zoom = zoom; scrollTo(0, 1e6); window.was = scrollY }, [code('fit.mjs'), zoom])
    await tab.evaluate(() => document.fonts.ready.then(() => new Promise(done => setTimeout(done, 50)))) // 글꼴이 준비되면 한 번 더 맞춘다
    const seen = await tab.evaluate(() => ({moved: document.querySelectorAll('.hwpx-engine-spill p').length, zoom: document.body.style.zoom, stays: Math.abs(scrollY - window.was) < 2}))
    assert.deepEqual(seen, {moved: 0, zoom: String(zoom), stays: true}, `${zoom}배에서 쪽에 맞는 내용이 넘친 자리로 밀려났다`)
  }
  await tab.evaluate(() => scrollTo(0, 0))
  await tab.evaluate(src => new Function(src + ';return paging')()(document), code('pages.mjs'))
  const box = tab.locator('.where'), input = box.locator('input'), at = () => tab.evaluate(() => [...document.querySelectorAll('.hwpx-preview-page')].findIndex(p => p.getBoundingClientRect().bottom > 5))
  assert.match(await box.textContent(), /쪽 \(1 \/ 6\)/)
  await input.fill('3'); await input.press('Enter') // 문서에 찍힌 3은 다섯째 쪽이다
  assert.equal(await at(), 4); assert.equal(await input.inputValue(), '3'); assert.match(await box.textContent(), /\(5 \/ 6\)/)
  await input.fill('99'); await input.press('Enter'); assert.equal(await at(), 4) // 없는 쪽이면 그대로 있다
  await input.press('Escape'); assert.equal(await input.inputValue(), '3')
  await tab.evaluate(() => scrollTo(0, 0)); await tab.waitForTimeout(100); assert.match(await box.textContent(), /\(1 \/ 6\)/)
  // 작게 줄여 끝의 두 쪽이 함께 보여도 간 쪽을 보이고, 굴리지 않고 배율만 바꿔도 다시 센다
  await tab.evaluate(() => { document.body.style.zoom = 0.3 }); await input.fill('3'); await input.press('Enter'); await tab.waitForTimeout(100); assert.match(await box.textContent(), /\(5 \/ 6\)/)
  await tab.evaluate(() => { scrollTo(0, 0); document.body.style.zoom = 1; scrollTo(0, 1200) }); await tab.waitForTimeout(100); const before = await box.textContent()
  await tab.evaluate(() => { document.body.style.zoom = 0.4 }); await tab.waitForTimeout(100); assert.notEqual(await box.textContent(), before)
  // 번호로 간 뒤 배율만 바꿔도 다시 센다(굴린 자리는 그대로인데 보이는 쪽은 다음 쪽이 된다)
  await tab.evaluate(() => { document.body.style.zoom = 1 }); await input.fill('2'); await input.press('Enter'); await tab.waitForTimeout(100); assert.match(await box.textContent(), /\(4 \/ 6\)/)
  await tab.evaluate(() => { document.body.style.zoom = 0.8 }); await tab.waitForTimeout(100); assert.match(await box.textContent(), /\(5 \/ 6\)/)
  // 창에 맞춰 배율을 다시 재도 보던 자리에 남는다
  const kept = await tab.evaluate(src => { const measured = new Function(src + ';return measured')(), seen = () => document.querySelectorAll('.hwpx-preview-page')[4].getBoundingClientRect().top / document.body.style.zoom
    document.body.style.zoom = 1.25; document.querySelectorAll('.hwpx-preview-page')[4].scrollIntoView(); const was = seen(); measured(document, () => 1.25); const same = seen(); measured(document, () => 1.1); return [same - was, seen() - was].map(Math.abs) }, code('fit.mjs'))
  assert.ok(kept.every(gap => gap < 3), `다시 잰 뒤 보던 자리를 잃었다: ${kept}`)
  // 0부터 세는 문서에서 1은 둘째 쪽이다
  await tab.setContent(`<!doctype html><body>${[1, 2, 3].map(n => page(n).replace(/data-number="\d+"/, `data-number="${n - 1}"`)).join('')}</body>`)
  await tab.evaluate(src => { scrollTo(0, 0); new Function(src + ';return paging')()(document) }, code('pages.mjs'))
  assert.match(await box.textContent(), /\(1 \/ 3\)/); assert.equal(await input.inputValue(), '0')
  await input.fill('1'); await input.press('Enter'); assert.match(await box.textContent(), /\(2 \/ 3\)/)
  console.log('미리보기 쪽 맞춤과 쪽 이동 통과')
} finally { await browser.close() }
