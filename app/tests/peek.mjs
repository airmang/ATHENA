// 앱 창에서 여러 형식의 미리보기를 띄워 본다. 가짜 헤르메스를 쓰므로 AI 사용량은 들지 않는다. 한글이 든 PDF는 크로미움으로 인쇄해 만든다.
// 창을 띄우므로 npm test에는 넣지 않는다: node app/tests/peek.mjs [그림을 남길 폴더] (받아 둔 크로미움을 쓰려면 CHROMIUM에 그 경로)
import {_electron as electron, chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'

const here = name => fileURLToPath(new URL(name, import.meta.url)), out = process.argv[2]
const python = here(`../engine/.venv/${process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'}`)
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'peek-')), room = path.join(home, 'home/works/00000001'), at = new Date().toISOString()
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)) }
const py = (code, ...args) => execFileSync(python, ['-X', 'utf8', '-c', code, ...args])
const made = {} // 이름: 내용
// 합성 자료
const browser = await chromium.launch({executablePath: process.env.CHROMIUM || undefined}), sheet = await browser.newPage()
const font = fs.readFileSync(here('../fonts/Pretendard-Regular.woff2')).toString('base64'), head = `<meta charset="utf-8"><style>@font-face { font-family: P; src: url(data:font/woff2;base64,${font}); } body { font: 15px/1.7 P; } td, th { border: 1px solid #888; padding: 6px 12px; } table { border-collapse: collapse; } section { break-after: page; }</style>`
await sheet.setContent(`${head}<h1>2027학년도 현장체험학습 계획</h1><p>참가 인원은 28명이고 출발 시각은 8시 30분입니다.</p><table><tr><th>항목</th><th>단가</th><th>금액</th></tr><tr><td>버스 임차</td><td>450,000원</td><td>450,000원</td></tr><tr><td>입장료</td><td>5,000원</td><td>140,000원</td></tr></table><p>끝.</p>`)
made['1 계획.pdf'] = await sheet.pdf({format: 'A4', margin: {top: '60px', left: '60px', right: '60px'}})
await sheet.setContent(head + Array.from({length: 300}, (_, n) => `<section><h2>${n + 1}째 쪽</h2>${Array.from({length: 24}, (_, k) => `<p>합성 업무 편람 ${n + 1}-${k + 1}. 준비물과 절차를 차례로 적은 줄입니다.</p>`).join('')}${n === 249 ? '<p>숨은낱말은 여기에 있습니다.</p>' : ''}</section>`).join(''))
made['2 편람 300쪽.pdf'] = await sheet.pdf({format: 'A4', margin: {top: '50px', left: '50px', right: '50px'}})
await sheet.setContent('<body style="margin:0"><canvas width="4200" height="2600"></canvas>'); made['8 큰 그림.png'] = Buffer.from(await sheet.evaluate(() => { const c = document.querySelector('canvas'), g = c.getContext('2d'); for (let x = 0; x < 42; x++) for (let y = 0; y < 26; y++) { g.fillStyle = `hsl(${x * 8} 45% ${40 + y}%)`; g.fillRect(x * 100, y * 100, 98, 98) } return c.toDataURL('image/png').split(',')[1] }), 'base64')
await browser.close()
const lock = 'ab'.repeat(32), parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] >>']
{ let text = '%PDF-1.4\n'; const places = parts.map((part, n) => { const place = text.length; text += `${n + 1} 0 obj\n${part}\nendobj\n`; return place }), start = text.length
  made['3 암호.pdf'] = text + `xref\n0 4\n0000000000 65535 f \n${places.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 4 /Root 1 0 R /ID [<${lock}> <${lock}>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${lock}> /U <${lock}> >> >>\nstartxref\n${start}\n%%EOF` }
made['4 안내.md'] = '# 체험학습 안내\n\n준비물은 **필기구**와 `물통`입니다.\n\n## 시간표\n\n| 시각 | 할 일 |\n|---|---|\n| 8:30 | 출발 |\n| 15:00 | 도착 |\n\n- 우천 시 연기\n- 문의는 [학교 누리집](https://example.com/a)\n\n![바깥 그림](https://example.com/track.png)\n\n```\n가. 첫째\n```\n'
made['5 설문.csv'] = py('import sys; sys.stdout.buffer.write(("번호,이름,응답,비고\\r\\n" + "\\r\\n".join(f"{n},학생{n},\\"좋음, 다시 하고 싶음\\",똠방{n}" for n in range(1, 5001))).encode("cp949"))')
made['6 정리.py'] = Array.from({length: 120}, (_, n) => n % 6 ? `    값[${n}] = "가나다" + str(${n})  # ${'설명 '.repeat(n % 5)}` : `def 함수${n}(값):`).join('\n')
made['7 가정통신문.docx'] = py(`
import io, sys, zipfile
from PIL import Image
rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"; pack = "http://schemas.openxmlformats.org/package/2006"
picture = io.BytesIO(); Image.linear_gradient("L").resize((480, 160)).save(picture, "PNG")
say = lambda text: f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>"
blip = lambda link: f'<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip {link}/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
names = " ".join(f'xmlns:{k}="{v}"' for k, v in {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main", "r": rel, "a": "http://schemas.openxmlformats.org/drawingml/2006/main", "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing", "pic": "http://schemas.openxmlformats.org/drawingml/2006/picture"}.items())
rows = "".join("<w:tr>" + "".join(f"<w:tc>{say(cell)}</w:tc>" for cell in row) + "</w:tr>" for row in (("항목", "내용"), ("일시", "5월 12일 8시 30분"), ("준비물", "필기구, 물통")))
out = io.BytesIO()
with zipfile.ZipFile(out, "w") as file:
    file.writestr("[Content_Types].xml", f'<Types xmlns="{pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    file.writestr("_rels/.rels", f'<Relationships xmlns="{pack}/relationships"><Relationship Id="r1" Type="{rel}/officeDocument" Target="word/document.xml"/></Relationships>')
    file.writestr("word/document.xml", f'<w:document {names}><w:body>{say("현장체험학습 가정통신문")}{say("&lt;img src=x onerror=alert(1)&gt; 학부모님께 알려 드립니다.")}{blip("r:embed=" + chr(34) + "p1" + chr(34))}{blip("r:link=" + chr(34) + "p2" + chr(34))}<w:tbl>{rows}</w:tbl>{say("감사합니다.")}</w:body></w:document>')
    file.writestr("word/_rels/document.xml.rels", f'<Relationships xmlns="{pack}/relationships"><Relationship Id="p1" Type="{rel}/image" Target="media/1.png"/><Relationship Id="p2" Type="{rel}/image" Target="https://example.com/a.png" TargetMode="External"/></Relationships>')
    file.writestr("word/media/1.png", picture.getvalue())
sys.stdout.buffer.write(out.getvalue())`)
made['9 묶음.zip'] = py(`
import io, sys, zipfile
out = io.BytesIO()
with zipfile.ZipFile(out, "w") as file:
    file.writestr("ABCDEFGH.txt", "1" * 3000); file.writestr("코드/정리.py", "x")
sys.stdout.buffer.write(out.getvalue().replace(b"ABCDEFGH", "학급일지".encode("cp949")))`)
made['a 도형.svg'] = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" onload="top.hacked = 1"><script>top.hacked = 1</script>\n<image href="https://example.com/b.png" width="9" height="9"/>\n<circle cx="60" cy="50" r="40" fill="#b87b1a"/>\n</svg>'
made['b 모름.bin'] = Buffer.from([1, 0, 2, 0, 255])
// 창을 멈추게 하던 것
const heavy = {
  'c 긴 글.log': '12\n'.repeat(170000), 'd 빈 줄.log': '\n'.repeat(520000), 'e 4만 줄.log': Array.from({length: 40000}, (_, n) => `10:22 ${n}`).join('\n'),
  'n 접히는 줄.log': Array.from({length: 4000}, (_, n) => `${n}째 ${'abc de '.repeat(16)}`).join('\n'),
  'f 한 줄.json': `{"a":"${'가나다 '.repeat(50000)}끝말"}`, 'g 낱말.json': `{${Array.from({length: 26000}, (_, n) => `"k${n}": "v ${n % 7}"`).join(', ')}}`,
  'h 넓은 표.csv': Array.from({length: 3000}, (_, r) => Array.from({length: 100}, (_, c) => `칸${c} ${r}`).join(',')).join('\n'), 'i 칸 많음.csv': Array.from({length: 3}, () => Array.from({length: 130}, (_, c) => `칸${c}`).join(',')).join('\n'),
  'j 겹친 인용.md': `${'> '.repeat(5000)}속말`, 'k 문단 많음.md': Array.from({length: 2500}, (_, n) => `${n % 5 ? '' : '- '}${n}째 문단입니다. ${'가나다 **굵은** 글. '.repeat(7)}`).join('\n\n'), 'l 긴 칸.csv': `가,나\n${'가나다 '.repeat(50000)},끝`, 'm 서술 응답.csv': Array.from({length: 1500}, (_, n) => `${n},${'재미있고 유익했습니다 '.repeat(30)},끝`).join('\n')
}
Object.assign(made, heavy)

put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n'); put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}}); put('home/설정.json', {share: false, told: true})
const work = {id: '00000001', title: '미리보기', session: null, ai: 'chatgpt', project: '', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '', created: at, updated: at,
  messages: [{who: 'teacher', text: '파일을 만들어 줘', at, files: ['계획 원본.pdf', '설문.csv']}, {who: 'agent', text: '파일을 만들었습니다.\n\n![색 표](결과/8 큰 그림.png)\n\n![바깥](https://example.com/c.png)', at}], documents: []}
for (const [name, data] of Object.entries(made)) {
  const file = `${name}/1${path.extname(name)}`, bytes = Buffer.from(data)
  put(path.join('home/works/00000001/판', file), bytes); put(path.join('home/works/00000001/결과', name), bytes)
  work.documents.push({name, versions: [{n: 1, file, hash: createHash('sha256').update(bytes).digest('hex'), at, note: '', reviewed: true}]})
}
put('home/works/00000001/자료/계획 원본.pdf', made['1 계획.pdf']); put('home/works/00000001/자료/설문.csv', made['5 설문.csv']); put('막 넣은 메모.txt', '막 넣은 글입니다.')
put('home/works/00000001/work.json', work)

const app = await electron.launch({args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...(out ? ['--force-device-scale-factor=2'] : []), 'app/main.cjs'],
  env: {...process.env, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, here('fake-acp.cjs')])}})
const failed = [], running = app.process(), check = async (name, f) => { try { await f(); console.log(`통과 ${name}`) } catch (error) { failed.push(name); console.log(`떨어짐 ${name}: ${error.message.split('\n').slice(0, 6).join(' ')}`) } }
try {
  const page = await app.firstWindow(), asked = []; page.setDefaultTimeout(20_000)
  page.on('request', request => { if (/^https?:/.test(request.url())) asked.push(request.url()) })
  await app.evaluate(({BrowserWindow, shell}) => { BrowserWindow.getAllWindows()[0].setContentSize(1440, 900); global.went = []; shell.openExternal = async url => { global.went.push(url) } })
  await page.waitForSelector('#works button')
  const frame = page.frameLocator('#media iframe'), shot = async name => { if (out) { fs.mkdirSync(out, {recursive: true}); await page.waitForTimeout(300); await page.screenshot({path: path.join(out, `${name}.png`)}) } }
  const open = async name => { await page.evaluate(name => document.querySelector(`#tabs [aria-label="${name}"]`).click(), name); await page.waitForFunction(name => document.querySelector('#tabs [aria-selected=true]')?.getAttribute('aria-label') === name && !document.getElementById('media').hidden, name) }
  const settled = async spot => { let last; for (let n = 0; n < 30; n++) { const [top, bottom, high] = await spot.evaluate(node => { const box = node.getBoundingClientRect(); return [box.top, box.bottom, innerHeight] }); if (top === last) return assert.ok(top >= 0 && bottom <= high, `${top}~${bottom} / ${high}`); last = top; await page.waitForTimeout(300) } assert.fail('굴러가기가 멈추지 않는다') } // 찾은 곳으로 굴러가 보일 때까지
  const images = () => page.evaluate(() => [...document.querySelector('#media iframe').contentDocument.querySelectorAll('.leaf img')].map(i => Number(i.parentElement.querySelector('svg text')?.textContent.match(/^\d+/)?.[0] || 0)))
  await page.locator('#works button', {hasText: '미리보기'}).click()
  await check('답 속의 그림은 결과의 것만 보인다', async () => { await page.waitForFunction(() => document.querySelector('.message .picture img')?.naturalWidth === 4200); assert.equal(await page.locator('.message img').count(), 1); assert.equal(await page.locator('.message a', {hasText: '바깥'}).count(), 1); await page.click('.message .picture'); await page.waitForSelector('#tabs [aria-label="8 큰 그림.png"][aria-selected=true]') })
  for (const mode of ['밝음', '어두움']) {
    await app.evaluate(({nativeTheme}, dark) => { nativeTheme.themeSource = dark ? 'dark' : 'light' }, mode === '어두움'); await page.evaluate(dark => { document.documentElement.dataset.mode = dark ? 'dark' : 'light' }, mode === '어두움')
    const light = mode === '밝음'
    await open('1 계획.pdf'); await frame.locator('.leaf img').first().waitFor(); await frame.locator('.leaf text').first().waitFor(); await shot(`PDF ${mode}`)
    if (light) {
      await check('PDF의 글자를 찾고 고를 수 있다', async () => {
        await page.keyboard.press('Control+f'); await page.fill('#seekword', '140,000원'); await page.waitForTimeout(300); assert.equal(await page.textContent('#seek [role=status]'), '1 / 1'); await shot('PDF에서 찾기')
        const text = await page.evaluate(() => { const inside = document.querySelector('#media iframe').contentDocument, all = inside.getSelection(); all.selectAllChildren(inside.querySelector('.leaf')); const said = all.toString(); all.removeAllRanges(); return said })
        assert.match(text, /참가 인원은 28명이고 출발 시각은 8시 30분입니다\./); assert.match(text, /입장료\s+5,000원\s+140,000원/); await page.keyboard.press('Escape')
      })
      await check('PDF의 크기를 바꾸면 더 또렷하게 다시 그린다', async () => {
        const wide = () => page.evaluate(() => { const leaf = document.querySelector('#media iframe').contentDocument.querySelector('.leaf'); return [leaf.clientWidth, leaf.querySelector('img').naturalWidth] })
        const before = await wide(); await page.click('#size button:last-child'); await page.click('#size button:last-child'); await page.waitForTimeout(1500); const after = await wide()
        assert.ok(after[0] > before[0] * 1.3 && after[1] > before[1] * 1.3, `${before} → ${after}`); await page.click('#size button:nth-child(2)')
      })
      await check('300쪽 PDF의 첫 쪽이 2초 안에 보인다', async () => {
        const start = Date.now(); await open('2 편람 300쪽.pdf'); await frame.locator('.leaf img').first().waitFor(); const first = Date.now() - start
        await page.waitForFunction(() => document.querySelector('#media iframe').contentDocument.querySelectorAll('.leaf svg').length === 300, null, {timeout: 60_000}); console.log(`  첫 쪽 ${first}ms, 300쪽의 글 ${Date.now() - start}ms`)
        assert.ok(first < 2000, `${first}ms`); assert.equal(await frame.locator('.leaf').count(), 300); assert.ok((await images()).length < 10); await shot('PDF 300쪽')
        await frame.locator('.where input').fill('200'); const jump = Date.now(); await frame.locator('.where input').press('Enter'); await page.waitForFunction(() => document.querySelector('#media iframe').contentDocument.querySelectorAll('.leaf')[199].querySelector('img')); console.log(`  200쪽으로 가기 ${Date.now() - jump}ms`)
        await page.keyboard.press('Control+f'); await page.fill('#seekword', '숨은낱말'); await page.waitForFunction(() => document.querySelector('#media iframe').contentDocument.querySelectorAll('.leaf')[249].querySelector('img')); assert.equal(await page.textContent('#seek [role=status]'), '1 / 1'); await page.keyboard.press('Escape')
      })
      await check('빠르게 굴려도 그린 쪽을 쌓아 두지 않는다', async () => {
        await page.evaluate(async () => { const box = document.querySelector('#media iframe').contentDocument.scrollingElement; for (let n = 0; n <= 60; n++) { box.scrollTop = box.scrollHeight * n / 60; await new Promise(done => setTimeout(done, 60)) } }); await page.waitForTimeout(1500); assert.ok((await images()).length <= 45, String((await images()).length))
      })
    }
    await open('3 암호.pdf'); await check(`암호 PDF ${mode}`, async () => assert.match(await page.textContent('#media'), /암호가 걸린 PDF/)); await shot(`암호 PDF ${mode}`)
    await open('4 안내.md'); await frame.locator('.md table').waitFor(); await shot(`md ${mode}`)
    if (light) await check('md의 링크는 브라우저로 열고 바깥 그림은 부르지 않는다', async () => { assert.equal(await frame.locator('img').count(), 0); await frame.locator('a', {hasText: '학교 누리집'}).click(); await page.waitForTimeout(300); assert.deepEqual(await app.evaluate(() => global.went), ['https://example.com/a']) })
    await open('5 설문.csv'); await frame.locator('.grid td').first().waitFor(); await shot(`csv ${mode}`)
    if (light) await check('cp949 csv를 앞 2천 줄까지 보인다', async () => { assert.equal(await frame.locator('tr').count(), 2000); assert.match(await frame.locator('.note').textContent(), /앞의 2,000줄/); assert.equal(await frame.locator('tbody tr').first().locator('td').last().textContent(), '똠방1') })
    await open('6 정리.py'); await frame.locator('.code .line').first().waitFor(); await shot(`py ${mode}`)
    await open('7 가정통신문.docx'); await frame.locator('main img').waitFor(); await shot(`워드 ${mode}`)
    if (light) await check('워드의 그림과 표가 보이고 바깥 것은 부르지 않는다', async () => { assert.equal(await frame.locator('main img').count(), 1); assert.ok(await frame.locator('main img').evaluate(i => i.naturalWidth === 480)); assert.equal(await frame.locator('td').count(), 6); assert.match(await frame.locator('main').textContent(), /<img src=x onerror=alert\(1\)>/) })
    await open('8 큰 그림.png'); await page.waitForFunction(() => document.querySelector('#media img')?.title); await shot(`큰 그림 ${mode}`)
    if (light) await check('그림을 누르면 원래 크기로, 다시 누르면 창에 맞춘다', async () => { const wide = () => page.evaluate(() => document.querySelector('#media img').clientWidth), before = await wide(); await page.click('#media img', {position: {x: 100, y: 100}}); assert.equal(await wide(), 4200); await shot('큰 그림 원래 크기'); await page.locator('#media').click({position: {x: 200, y: 200}}); assert.equal(await wide(), before) })
    await open('9 묶음.zip'); await frame.locator('td').first().waitFor(); await shot(`zip ${mode}`)
    if (light) await check('zip은 cp949 이름과 크기를 보인다', async () => assert.deepEqual(await frame.locator('td').allTextContents(), ['학급일지.txt', '3KB', '코드/정리.py', '1바이트']))
    await open('a 도형.svg'); await frame.locator('.code .line').first().waitFor(); await frame.locator('.note button').click(); await shot(`svg ${mode}`)
    await open('b 모름.bin'); await shot(`모르는 형식 ${mode}`); if (light) await check('모르는 형식은 안내만 하고 열지 않는다', async () => { assert.match(await page.textContent('#media'), /미리 볼 수 없습니다\.$/); assert.deepEqual([await page.isHidden('#open'), await page.isVisible('#where')], [true, true]) })
  }
  await check('큰 글과 표도 1초 안에 열고, 다 보이지 못하면 알린다', async () => {
    const slow = [], noted = {}
    for (const name of Object.keys(heavy)) {
      await open('b 모름.bin')
      const spent = await page.evaluate(name => new Promise(done => { // 누른 때부터 안이 그려진 때까지. 창이 멈춘 시간도 든다
        const start = performance.now(), look = () => { const body = document.querySelector('#media iframe')?.contentDocument?.body; if (body?.childElementCount && body.offsetHeight) return requestAnimationFrame(() => setTimeout(() => done(Math.round(performance.now() - start)))); if (performance.now() - start > 20000) return done(20000); setTimeout(look, 10) }
        document.querySelector(`#tabs [aria-label="${name}"]`).click(); look()
      }), name)
      noted[name] = await frame.locator('.note').allTextContents().then(all => all.join(' ')); console.log(`  ${name} ${spent}ms ${noted[name]}`); if (spent > 1000) slow.push(name)
    }
    assert.deepEqual(slow, [])
    for (const [name, said] of [['c 긴 글.log', /앞의 [\d,]+줄/], ['h 넓은 표.csv', /앞의 [\d,]+줄/], ['i 칸 많음.csv', /앞의 100칸/]]) assert.match(noted[name], said, name)
    await open('n 접히는 줄.log'); assert.deepEqual(await frame.locator('.line').evaluateAll(all => [0, 500, 3999].map(n => all[n].ownerDocument.defaultView.getComputedStyle(all[n], '::before').content)), ['"1"', '"501"', '"4000"'])
    assert.match(noted['f 한 줄.json'], /긴 줄은 앞부분만/)
    await open('j 겹친 인용.md'); assert.match(await frame.locator('body').textContent(), /속말/)
    for (const [name, word] of [['e 4만 줄.log', '10:22 15000'], ['n 접히는 줄.log', '3500째']]) {
      await open(name); await page.keyboard.press('Control+f'); await page.fill('#seekword', word); assert.equal(await page.textContent('#seek [role=status]'), '1 / 1'); await settled(frame.locator('.line', {hasText: word})); await shot(`긴 글에서 찾기 ${name.slice(2)}`); await page.keyboard.press('Escape')
    }
  })
  await check('말풍선의 파일 이름을 누르면 넣은 자료가 보인다', async () => {
    const given = page.frameLocator('#given iframe'); await page.locator('.quote .name', {hasText: '계획 원본.pdf'}).click(); await given.locator('.leaf img').first().waitFor(); await shot('넣은 자료 어두움')
    assert.match(await page.textContent('#given header'), /넣은 자료계획 원본\.pdf/); assert.equal(await page.locator('#given button').count(), 1)
    const wide = () => given.locator('.leaf').first().evaluate(leaf => leaf.clientWidth), before = await wide(); await given.locator('body').evaluate(body => body.dispatchEvent(new WheelEvent('wheel', {ctrlKey: true, deltaY: -100, bubbles: true, cancelable: true}))); assert.ok(await wide() > before * 1.1)
    await given.locator('.leaf').first().click(); await page.keyboard.press('Escape'); await page.waitForSelector('#given', {state: 'hidden'}); await page.waitForSelector('#given iframe', {state: 'detached'}) // 닫힌 소식은 조금 뒤에 온다
  })
  await check('넣은 자료 창 안에서 찾는다', async () => {
    const given = page.frameLocator('#given iframe'), told = () => page.textContent('#seek [role=status]')
    await page.locator('.quote .name', {hasText: '설문.csv'}).click(); await given.locator('.grid td').first().waitFor(); await page.keyboard.press('Control+f'); await page.fill('#seekword', '학생1234')
    assert.equal(await told(), '1 / 1'); await settled(given.locator('td', {hasText: '학생1234'})); await shot('넣은 자료에서 찾기')
    await page.fill('#seekword', '파일을 만들었습니다'); assert.equal(await told(), '없습니다') // 뒤의 대화는 찾지 않는다
    await page.keyboard.press('Escape'); assert.ok(await page.locator('#given').isVisible()); assert.ok(await page.locator('#seek').isHidden())
    await given.locator('td').first().click(); await page.keyboard.press('Control+f'); await page.fill('#seekword', '학생7'); await page.click('#given header button'); await page.waitForSelector('#given', {state: 'hidden'}); assert.ok(await page.locator('#seek').isHidden())
    await page.keyboard.press('Control+f'); await page.fill('#seekword', '파일을 만들었습니다'); assert.match(await told(), /^1 \/ /); assert.ok(await page.locator('#talk #seek').isVisible()); await page.keyboard.press('Escape')
  })
  await check('입력칸에 막 넣은 파일도 이름을 누르면 보인다', async () => {
    await app.evaluate(({dialog, nativeTheme}, file) => { nativeTheme.themeSource = 'light'; dialog.showOpenDialog = async () => ({canceled: false, filePaths: [file]}) }, path.join(home, '막 넣은 메모.txt')); await page.evaluate(() => { document.documentElement.dataset.mode = 'light' })
    await page.click('#attach'); await page.locator('#files .name', {hasText: '막 넣은 메모.txt'}).waitFor(); await shot('입력칸의 자료'); await page.click('#files .name'); assert.match(await page.frameLocator('#given iframe').locator('.line').textContent(), /막 넣은 글입니다/); await shot('넣은 자료 밝음'); await page.click('#given button')
  })
  await check('바깥 주소를 부르지도 스크립트를 돌리지도 않는다', async () => { assert.deepEqual(asked, []); assert.equal(await page.evaluate(() => window.hacked), undefined) })
} finally {
  await Promise.race([app.close(), new Promise(done => setTimeout(done, 8000))]); running.kill()
  fs.rmSync(home, {recursive: true, force: true, maxRetries: 5})
}
console.log(failed.length ? `${failed.length}개 떨어짐` : '모두 통과'); process.exit(failed.length ? 1 : 0)
