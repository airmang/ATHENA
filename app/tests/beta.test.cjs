// 베타 사용 기록이 정한 낱말과 숫자만 남기는지 본다.
const {test, mock} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {EventEmitter} = require('node:events')

// 시험이 진짜 받는 곳으로 보내지 않게 막는다. 보내려던 것은 남아 있어야 한다.
globalThis.fetch = async () => { throw new Error('시험에서는 보내지 않는다') }

const SECRETS = ['김민준', '아테나고등학교', '2학년 명렬표.xlsx', '010-1234-5678', 'ENOENT: C:\\Users\\teacher\\상담.hwpx']
function fresh(share = true, at = '2027-01-05T09:00:00') {
  mock.timers.reset(); mock.timers.enable({apis: ['Date'], now: new Date(at)})
  delete require.cache[require.resolve('../beta.cjs')]
  const beta = require('../beta.cjs'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'beta-')), works = new EventEmitter(), prefs = {share}
  beta.start({works, home, version: '0.1.0', prefs: () => prefs})
  return {beta, home, works, prefs, file: path.join(home, beta.FILE)}
}
const work = more => ({id: 'w1', state: 'done', ai: 'chatgpt', title: SECRETS[0], messages: [{who: 'teacher', text: SECRETS[0], spot: {document: SECRETS[2]}}, {who: 'agent', text: SECRETS[1], documents: [{name: SECRETS[2], version: 1}, {name: `${SECRETS[0]} 상담.hwpx`, version: 2}, {name: '이상한.exe', version: 1}]}], ...more})

test('일이 끝나면 정한 이름으로만 세고, 일에 든 글은 한 글자도 남기지 않는다', () => {
  const {beta, works, file} = fresh()
  works.emit('change', work({state: 'working'}))
  works.emit('end', work())
  works.emit('end', work({state: 'failed', fail: {kind: SECRETS[4], ai: SECRETS[1], text: SECRETS[4]}}))
  works.emit('end', work({id: 'main', state: 'failed', fail: {kind: 'net', ai: 'claude'}}))
  for (const name of ['retry', 'review', 'review_added', 'made_xlsx', 'made_exe', ...SECRETS, '__proto__', 'constructor']) works.emit('count', name)
  const text = fs.readFileSync(file, 'utf8'), [{counts, ...rest}] = beta.view().waiting
  for (const secret of SECRETS) assert.ok(!text.includes(secret) && !text.includes(JSON.stringify(secret).slice(1, -1)))
  assert.deepEqual(counts, {retry: 1, spot: 2, spot_done: 1, spot_failed: 1, review: 1, review_added: 1, work_done: 1, work_failed: 1, main_failed: 1, fail_claude_net: 1, took_under_30s: 1, made_xlsx: 1})
  assert.deepEqual(rest, {schema: 1, version: '0.1.0', day: '2027-01-05'})
  for (const [name, n] of Object.entries(counts)) assert.ok(beta.NAMES.has(name) && Number.isInteger(n))
})

test('명단 통계는 항목당 200회까지만 더하고 한 번만 저장한다', t => {
  const {works, beta, file} = fresh()
  beta.count('names_found')
  const write = t.mock.method(fs, 'writeFileSync'), rename = t.mock.method(fs, 'renameSync')
  works.emit('counts', {names_found: 201, names_added: 2, names_unsure: 200, unsure_freed: 7,
    retry: -1, restore: 0.5, [SECRETS[0]]: 12})
  assert.equal(write.mock.callCount(), 1)
  assert.equal(rename.mock.callCount(), 1)
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).days['2027-01-05'].counts,
    {names_found: 201, names_added: 2, names_unsure: 200, unsure_freed: 7})
})

test('이 PC의 첫 일은 따로 세고, 둘째 일부터는 세지 않는다', () => {
  const {beta, works} = fresh()
  works.works = new Map([['main', {id: 'main'}], ['w1', work()]])
  works.emit('end', work())
  works.emit('end', work({messages: [{who: 'teacher'}, {who: 'ai'}, {who: 'teacher'}]})) // 같은 일에 이어 시킨 말은 첫 일로 다시 세지 않는다
  works.works.set('w2', work({id: 'w2'}))
  works.emit('end', work({id: 'w2', state: 'failed', fail: {kind: 'net', ai: 'chatgpt'}}))
  const {counts} = beta.view().waiting[0]
  assert.equal(counts.first_done, 1); assert.equal(counts.first_failed, undefined)
})

test('꺼 두면 아무것도 적지 않고, 끄면 남은 기록을 지운다', async () => {
  const off = fresh(false)
  off.works.emit('end', work()); off.beta.count('retry')
  assert.ok(!fs.existsSync(off.file))
  const on = fresh()
  on.beta.count('retry'); assert.ok(fs.existsSync(on.file))
  on.prefs.share = false; on.beta.stop()
  assert.ok(!fs.existsSync(on.file)); assert.deepEqual(on.beta.view().waiting, [])
})

test('꺼 둔 채 켠 뒤에 설정을 켜면 그때부터 센다', () => {
  const {beta, works, prefs} = fresh(false)
  prefs.share = true
  works.emit('change', work({state: 'working'})); works.emit('end', work()); works.emit('count', 'restore')
  assert.deepEqual(beta.view().waiting[0].counts, {spot: 1, spot_done: 1, restore: 1, work_done: 1, took_under_30s: 1})
})

test('파일에 다른 것이 적혀 있어도 정한 이름과 정수만 읽는다', () => {
  const first = fresh(); first.beta.count('retry')
  fs.writeFileSync(first.file, JSON.stringify({days: {'2027-01-04': {version: SECRETS[0], counts: {retry: 2, foreign: SECRETS[2], spot: SECRETS[0], restore: -1, review: 1e9}}, [SECRETS[1]]: {counts: {retry: 1}}}, sent: [{day: '2027-01-03', counts: {retry: 1}, note: SECRETS[0]}, SECRETS[3]]}))
  mock.timers.reset(); mock.timers.enable({apis: ['Date'], now: new Date('2027-01-05T09:00:00')})
  delete require.cache[require.resolve('../beta.cjs')]
  const beta = require('../beta.cjs'); beta.start({works: new EventEmitter(), home: first.home, version: '0.1.0', prefs: () => ({share: true})})
  const seen = JSON.stringify(beta.view())
  for (const secret of SECRETS) assert.ok(!seen.includes(secret))
  assert.deepEqual(beta.view().waiting, [{schema: 1, version: '0.1.0', day: '2027-01-04', counts: {retry: 2}}])
  assert.deepEqual(beta.view().sent, [{schema: 1, version: '0.1.0', day: '2027-01-03', counts: {retry: 1}}])
})

test('베타가 끝난 날 뒤에는 세지 않고 남은 기록을 지운다', async () => {
  const {beta, file} = fresh()
  beta.count('retry'); assert.ok(fs.existsSync(file))
  mock.timers.setTime(new Date('2027-04-01T00:00:01').getTime())
  beta.count('retry'); await beta.send()
  assert.ok(!fs.existsSync(file))
  const late = fresh(true, '2027-06-01T09:00:00'); late.works.emit('end', work())
  assert.ok(!fs.existsSync(late.file))
})

test('다시 켤 때 14일 된 대기 기록은 보내기 전에 지우고 보낸 기록은 남긴다', async t => {
  const {home, file} = fresh(true, '2027-01-15T00:00:00')
  const record = {version: '0.1.0', counts: {retry: 1}}
  fs.writeFileSync(file, JSON.stringify({days: {'2026-12-31': record, '2027-01-01': record, '2027-01-02': record}, sent: [{...record, day: '2026-12-30'}]}))
  const tried = []
  t.mock.method(globalThis, 'fetch', async (_, {body}) => { tried.push(JSON.parse(body).day); return {status: 503} })
  delete require.cache[require.resolve('../beta.cjs')]
  const beta = require('../beta.cjs')
  beta.start({works: new EventEmitter(), home, version: '0.1.0', prefs: () => ({share: true})})
  await beta.send()
  assert.deepEqual(tried, ['2027-01-02'])
  assert.deepEqual(beta.view().waiting.map(r => r.day), ['2027-01-02'])
  assert.deepEqual(beta.view().sent.map(r => r.day), ['2026-12-30'])
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).days), ['2027-01-02'])
})

test('켜 둔 채 14일이 되면 새 횟수를 셀 때 만료된 기록을 지운다', () => {
  const {beta, file} = fresh()
  beta.count('retry')
  mock.timers.setTime(new Date('2027-01-19T00:00:00').getTime())
  beta.count('restore')
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).days), ['2027-01-19'])
})

test('새 횟수를 세지 않아도 14일이 되면 다시 보내지 않고 파일에서도 지운다', async t => {
  const {beta, file} = fresh()
  await beta.send()
  beta.count('retry')
  const send = t.mock.method(globalThis, 'fetch', async () => ({status: 503}))
  mock.timers.setTime(new Date('2027-01-19T00:00:00').getTime())
  await beta.send()
  assert.equal(send.mock.callCount(), 0)
  assert.deepEqual(beta.view().waiting, [])
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).days, {})
})

test('소스로 켠 앱은 이 파일을 부르지 않는다', () => {
  const lines = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8').split('\n').filter(line => line.includes("require('./beta.cjs')"))
  assert.equal(lines.length, 1); assert.match(lines[0], /if \(app\.isPackaged\) try \{ beta = require/)
})

test('정식 판 묶음에는 이 파일이 들지 않는다', () => {
  const files = /^files: (.*)$/m.exec(fs.readFileSync(path.join(__dirname, '..', 'installer.yml'), 'utf8'))[1]
  assert.ok(files.includes("'!app/beta.cjs'"))
  assert.ok(!/^files:/m.test(fs.readFileSync(path.join(__dirname, '..', 'store.yml'), 'utf8')))
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'store-beta.yml'), 'utf8'), /^files: \[app\/beta\.cjs[,\]]/m)
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'installer-beta.yml'), 'utf8'), /^files: \[app\/beta\.cjs\]/m)
})

test('정식 판으로 켜면 베타 사용 기록과 임시 파일만 지운다', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'beta-release-'))
  t.after(() => fs.rmSync(home, {recursive: true, force: true}))
  const file = require('../beta.cjs').FILE, keep = [file + '.bak', '설정.json', '사용 기록.hwpx']
  for (const name of [file, file + '.tmp', ...keep]) fs.writeFileSync(path.join(home, name), '{}')
  const {clearBetaFiles} = require('../main.cjs')
  clearBetaFiles(home)
  assert.deepEqual(fs.readdirSync(home).sort(), keep.sort())
  assert.doesNotThrow(() => clearBetaFiles(home))
})

test('받는 곳은 정한 모양만 합계에 더하고 받은 글은 두지 않는다', async () => {
  const beta = require('../beta.cjs'), {default: worker, NAMES, accept} = await import('../../receiver/worker.mjs')
  assert.deepEqual([...NAMES].sort(), [...beta.NAMES].sort())
  const good = {schema: 1, version: '0.1.0', day: '2027-01-04', counts: {retry: 2, work_done: 3}}
  assert.deepEqual(accept(good, '2027-01-05'), [['2027-01-04', '0.1.0', 'reports', 1], ['2027-01-04', '0.1.0', 'retry', 2], ['2027-01-04', '0.1.0', 'work_done', 3]])
  for (const bad of [{...good, note: SECRETS[0]}, {...good, version: SECRETS[0]}, {...good, day: '2027-02-01'}, {...good, day: SECRETS[1]}, {...good, counts: {[SECRETS[2]]: 1}}, {...good, counts: {retry: SECRETS[0]}}, {...good, counts: {retry: 1e9}}, {...good, schema: 2}, [good], null, SECRETS[0]]) assert.equal(accept(bad, '2027-01-05'), null)
  const bound = [], DB = {prepare: sql => ({sql, bind: (...row) => { bound.push(row); return row }, run: async () => ({results: [{day: '2027-01-04', version: '0.1.0', name: 'retry', n: 2}]})}), batch: async list => list}
  const ask = (method, body, headers = {}) => worker.fetch(new Request('https://x.example/', {method, body, headers}), {DB, KEY: 'k'.repeat(40)})
  mock.timers.reset(); mock.timers.enable({apis: ['Date'], now: new Date('2027-01-05T09:00:00+09:00')})
  assert.equal((await ask('POST', JSON.stringify(good))).status, 204)
  assert.equal(bound.length, 3)
  assert.equal((await ask('POST', JSON.stringify({...good, who: SECRETS[0]}))).status, 400)
  assert.equal((await ask('POST', '{')).status, 400)
  assert.equal(bound.length, 3)
  assert.equal((await ask('GET')).status, 404)
  assert.match(await (await ask('GET', undefined, {authorization: `Bearer ${'k'.repeat(40)}`})).text(), /^day,version,name,n\n2027-01-04,0\.1\.0,retry,2$/)
  mock.timers.setTime(new Date('2027-04-15T09:00:00+09:00').getTime())
  assert.equal((await ask('POST', JSON.stringify(good))).status, 410)
})

test('받는 곳은 달력에 없는 날짜에 400을 돌려준다', async () => {
  const {default: worker} = await import('../../receiver/worker.mjs')
  mock.timers.reset(); mock.timers.enable({apis: ['Date'], now: new Date('2027-03-01T00:00:00+09:00')})
  for (const day of ['2027-02-29', '2027-02-31', '2027-01-00', '2026-13-01']) {
    const body = JSON.stringify({schema: 1, version: '0.1.0', day, counts: {retry: 1}})
    const response = await worker.fetch(new Request('https://x.example/', {method: 'POST', body}), {})
    assert.equal(response.status, 400, day)
  }
})

const pages = name => fs.readFileSync(path.join(__dirname, '../../pages', name), 'utf8')
async function notes() {
  // Wrangler가 글로 불러오는 md만 빈 글로 바꾸어 Node에서 실행한다.
  const source = pages('worker.mjs').replace(/^import policy from .*$/m, "const policy = ''")
  const {default: worker} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
  mock.timers.reset(); mock.timers.enable({apis: ['Date'], now: new Date('2027-03-31T15:00:00Z')}) // 한국 4월 1일 자정
  const calls = [], DB = {
    prepare: sql => {
      const stmt = {bind: (...args) => { stmt.args = args; return stmt }, run: async () => {
        calls.push([sql, stmt.args])
        return {results: [], meta: {changes: 1}}
      }}
      return stmt
    },
    batch: list => Promise.all(list.map(stmt => stmt.run()))
  }
  return {worker, env: {DB, KEY: 'k'.repeat(40)}, calls}
}

test('한국 자정마다 새 문의가 없어도 90일 된 글까지 지운다', async () => {
  const {worker, env, calls} = await notes()
  await worker.scheduled({}, env)
  assert.deepEqual(calls, [['DELETE FROM notes WHERE day <= ?', ['2027-01-01']]])
})

test('문의 정리 예약은 매일 한국 자정이다', () => {
  const config = JSON.parse(pages('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, ''))
  assert.deepEqual(config.triggers?.crons, ['0 15 * * *'])
})

test('새 문의를 받을 때도 같은 한국 날짜로 90일 된 글까지 지운다', async () => {
  const {worker, env, calls} = await notes()
  const body = new URLSearchParams({kind: 'ask', text: '시험 문의'})
  const response = await worker.fetch(new Request('https://x.example/tell', {method: 'POST', body}), env)
  assert.equal(response.status, 200)
  assert.deepEqual(calls[0], ['DELETE FROM notes WHERE day <= ?', ['2027-01-01']])
  assert.equal(calls[1][1][0], '2027-04-01')
})

test('문의 목록은 예약 정리가 늦어져도 90일 된 글을 제외한다', async () => {
  const {worker, env, calls} = await notes()
  const response = await worker.fetch(new Request('https://x.example/notes', {headers: {authorization: `Bearer ${env.KEY}`}}), env)
  assert.equal(response.status, 200)
  assert.match(calls[0][0], /FROM notes WHERE day > \? AND id > \? ORDER BY id LIMIT \?/)
  assert.deepEqual(calls[0][1], ['2027-01-01', 0, 500])
})

test('문의 목록은 마지막 접수 번호 다음부터 요청한 수만큼, 최대 500개를 읽는다', async () => {
  const {worker, env, calls} = await notes()
  const headers = {authorization: `Bearer ${env.KEY}`}
  for (const [query, after, limit] of [['after=501&limit=20', 501, 20], ['limit=900', 0, 500], ['after=-1&limit=abc', 0, 500]]) {
    const response = await worker.fetch(new Request(`https://x.example/notes?${query}`, {headers}), env)
    assert.equal(response.status, 200)
    const [sql, args] = calls.pop()
    assert.match(sql, /WHERE day > \? AND id > \? ORDER BY id LIMIT \?/)
    assert.deepEqual(args, ['2027-01-01', after, limit])
  }
})

test('문의와 베타 기록은 길이가 없거나 작게 적혀도 한도보다 1바이트 더 받는 즉시 읽기를 취소한다', async () => {
  const {worker, env, calls} = await notes() // 베타 기록을 받는 기간
  const {default: receiver} = await import('../../receiver/worker.mjs')
  for (const [target, url, type, max] of [
    [worker, 'https://x.example/tell', 'application/x-www-form-urlencoded', 65536],
    [receiver, 'https://x.example/', 'application/json', 8192]
  ]) {
    for (const length of [null, '1']) {
      const headers = new Headers({'content-type': type})
      if (length) headers.set('content-length', length)
      let pulls = 0, cancelled = false
      const body = new ReadableStream({
        pull(controller) {
          pulls++
          if (pulls > 2) return controller.close()
          controller.enqueue(new Uint8Array(pulls === 1 ? max : 1))
        },
        cancel() { cancelled = true }
      }, {highWaterMark: 0})
      const request = new Request(url, {method: 'POST', body, headers, duplex: 'half'})
      assert.equal(request.headers.get('content-length'), length)
      assert.equal((await target.fetch(request, env)).status, 413)
      assert.equal(pulls, 2)
      assert.equal(cancelled, true)
    }
  }
  assert.deepEqual(calls, [])
})

test('문의 입력이 잘못되면 가리기 안내와 고른 종류, 특수 문자를 포함한 글과 메일 주소를 안전하게 다시 보여 준다', async () => {
  const {worker, env, calls} = await notes()
  const body = new URLSearchParams({kind: 'report', text: '  첫 줄\n</textarea> & 끝  ', reply: '가"나\'<>'})
  const response = await worker.fetch(new Request('https://x.example/tell', {method: 'POST', body}), env)
  const html = await response.text()
  assert.match(html, /메일 주소를 다시 확인해 주세요/)
  assert.match(html, /<b>이 화면에는 자동 개인정보 가리기가 적용되지 않으므로/)
  assert.match(html, /<option value="report" selected>/)
  assert.ok(html.includes('  첫 줄\n&#60;/textarea&#62; &#38; 끝  </textarea>'))
  assert.ok(html.includes('value="가&#34;나&#39;&#60;&#62;"'))
  assert.deepEqual(calls, [])
})

test('묶음의 판, 커밋, 베타 여부와 배포할 두 압축 파일을 확인한다', async t => {
  const {verifyBundle, requiredFiles} = await import('../verify-bundle.mjs')
  const pack = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'))
  t.after(() => fs.rmSync(pack, {recursive: true, force: true}))
  const expected = {version: '0.1.2', repoCommit: 'a'.repeat(40), beta: false}
  const hash = text => require('node:crypto').createHash('sha256').update(text).digest('hex')
  const manifest = {...expected, schoolCommit: 'b'.repeat(40), runtimeFiles: 42, requiredFiles,
    sourceSha256: hash('소스'), runtimeSha256: hash('실행')}
  const save = data => fs.writeFileSync(path.join(pack, 'bundle-manifest.json'), JSON.stringify(data))
  const zip = path.join(pack, 'athena-source-0.1.2.zip'), runtime = path.join(pack, 'runtime.7z')
  save(manifest)
  fs.writeFileSync(zip, '소스')
  fs.writeFileSync(runtime, '실행')
  const check = changes => verifyBundle(pack, {...expected, ...changes})
  assert.doesNotThrow(() => check())
  assert.throws(() => check({repoCommit: 'c'.repeat(40)}), /커밋/)
  assert.throws(() => check({version: '0.1.3'}), /버전/)
  assert.throws(() => check({beta: true}), /베타/)
  save({...manifest, beta: true})
  assert.doesNotThrow(() => check({beta: true}))
  save({...manifest, requiredFiles: requiredFiles.filter(file => file !== 'runtime/engine/guard.py')})
  assert.throws(() => check(), /필수/)
  save(manifest)
  fs.unlinkSync(zip)
  assert.throws(() => check(), /athena-source-0\.1\.2\.zip/)
  fs.writeFileSync(zip, '다른 판')
  assert.throws(() => check(), /SHA-256/)
  fs.writeFileSync(zip, '소스')
  fs.writeFileSync(runtime, '다른 판')
  assert.throws(() => check(), /SHA-256/)
  fs.unlinkSync(runtime)
  assert.throws(() => check(), /runtime\.7z/)
})

test('uv.exe에 고지 글이 없으면 누락으로 남기고 두 라이선스 글을 함께 싣는다', async t => {
  const {gather, write} = await import('../notices.mjs')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notice-'))
  t.after(() => fs.rmSync(tmp, {recursive: true, force: true}))
  const runtime = path.join(tmp, 'runtime'), uv = path.join(runtime, 'box', 'uv')
  fs.mkdirSync(uv, {recursive: true})
  fs.writeFileSync(path.join(uv, 'uv.exe'), '시험')
  assert.deepEqual(gather([runtime])[0].texts, [])
  fs.copyFileSync(path.join(__dirname, '../licenses/uv.txt'), path.join(uv, 'LICENSE.txt'))
  const text = write(gather([runtime]))
  assert.match(text, /uv \(Astral Software Inc\., MIT \/ Apache-2\.0\)/)
  assert.match(text, /Permission is hereby granted/)
  assert.match(text, /Apache License\s+Version 2\.0/)
  assert.doesNotMatch(text, /라이선스 글이 꾸러미에 들어 있지 않습니다/)
})
