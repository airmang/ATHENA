const {test, mock} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), {DatabaseSync} = require('node:sqlite')
const LOOKS = JSON.parse(fs.readFileSync(path.join(__dirname, '../engine/looks.json'), 'utf8')), {name, about, look} = LOOKS.green
const market = require('../market.cjs'), KEY = 'k'.repeat(40)
async function open() { // D1이 부르는 꼴만 갖춘 진짜 SQLite
  const {default: worker} = await import('../../market/worker.mjs'), base = new DatabaseSync(':memory:')
  base.exec(fs.readFileSync(path.join(__dirname, '../../market/schema.sql'), 'utf8'))
  const DB = {prepare: sql => { const ready = base.prepare(sql), bound = (...row) => ({all: async () => ({results: ready.all(...row)}), run: async () => ({meta: {changes: Number(ready.run(...row).changes)}})}); return {bind: bound, ...bound()} }}
  const ask = (method, at, body) => worker.fetch(new Request('https://x.example' + at, {method, body}), {DB, KEY})
  return {ask, base}
}

test('마켓은 규칙에 맞는 서식만 받고, 맡은 사람이 실은 것만 보인다', async () => {
  const {ask, base} = await open(), add = paper => ask('POST', '/add', JSON.stringify(paper)), paper = {name: '우리 학교', about, by: '정보샘', look}
  assert.equal((await add(paper)).status, 204); assert.equal((await add(paper)).status, 204); assert.equal(base.prepare('SELECT COUNT(*) n FROM papers').get().n, 1) // 같은 것은 한 번만 둔다
  for (const fixed of [{...paper, by: '다른샘'}, {...paper, about: '고친 설명'}]) assert.equal((await add(fixed)).status, 204)
  assert.deepEqual(base.prepare('SELECT about, by FROM papers ORDER BY id').all().map(r => ({...r})), [{about, by: '정보샘'}, {about, by: '다른샘'}, {about: '고친 설명', by: '정보샘'}]); base.exec('DELETE FROM papers WHERE id > 1') // 올린 사람이나 설명을 고쳐 다시 올리면 새로 받고 앞의 것은 그대로다
  for (const bad of [{...paper, look: {...look, size: 99}}, {...paper, look: {...look, ink: ['#FFFFFF']}}, {...paper, look: {...look, line: '#FFFFFF'}}, {...paper, look: {...look, 글: '학생 이야기'}}, {...paper, name: '<b>'}, null]) assert.equal((await add(bad)).status, 400)
  assert.equal((await ask('POST', '/add', '{')).status, 400); assert.equal((await ask('POST', '/add', 'x'.repeat(5000))).status, 413)
  assert.deepEqual(await (await ask('GET', '/list')).json(), [])
  const keep = (given, key = KEY) => ask('POST', '/keep', String(new URLSearchParams({key, ...given})))
  assert.equal((await keep({id: 1, act: 'show'}, 'x')).status, 403); assert.deepEqual(await (await ask('GET', '/list')).json(), []); assert.equal((await ask('GET', '/keep')).status, 200)
  const {id} = base.prepare('SELECT id FROM papers').get(), wait = await (await keep()).text(); assert.match(wait, /기다리는 서식 1개.*우리 학교.*정보샘/s); assert.match(await (await ask('GET', '/')).text(), /나누기 규칙/)
  const flag = (id, why) => ask('POST', '/flag', JSON.stringify({id, why})); assert.equal((await flag(id, 'ad')).status, 204); assert.equal(base.prepare('SELECT COUNT(*) n FROM flags').get().n, 0) // 싣지 않은 것은 신고할 것도 없다
  await keep({id, act: 'show'}); assert.deepEqual(await (await ask('GET', '/list')).json(), [{id, name: '우리 학교', about, by: '정보샘', look}]); assert.deepEqual(Object.keys(base.prepare('SELECT * FROM papers').get()), ['id', 'kind', 'day', 'name', 'about', 'by', 'look', 'shown'])
  base.exec("INSERT INTO papers (kind, day, name, about, look, shown) VALUES ('pptx', '2027-01-01', '발표', '', '{}', 1)"); assert.equal((await (await ask('GET', '/list')).json()).length, 1); base.exec("DELETE FROM papers WHERE kind = 'pptx'") // 나중에 다른 종류를 더해도 이 앱에는 한글 서식만 간다
  assert.equal((await flag(id, 'constructor')).status, 400); assert.equal((await flag(id, '학생 이름은')).status, 400); assert.equal((await flag(id, 'name')).status, 204); assert.match(await (await keep()).text(), /신고 받은 서식 1개.*신고: 사람이나 학교의 이름이 있음/s)
  await flag(id, 'name'); assert.equal(base.prepare('SELECT COUNT(*) n FROM flags').get().n, 1); assert.equal((await flag(id, ['ad'])).status, 400)
  await keep({id, act: 'hide'}); assert.deepEqual(await (await ask('GET', '/list')).json(), []); assert.equal(base.prepare('SELECT COUNT(*) n FROM papers').get().n, 1); await keep({id, act: 'drop'}); assert.equal(base.prepare('SELECT COUNT(*) n FROM papers').get().n, 0); assert.deepEqual(await (await ask('GET', '/list')).json(), []); assert.equal(base.prepare('SELECT COUNT(*) n FROM flags').get().n, 0); assert.equal((await ask('DELETE', '/list')).status, 405)
  for (let n = 0; n < 101; n++) assert.equal((await add({...paper, name: `서식 ${n}`})).status, n < 100 ? 204 : 429)
  base.exec("UPDATE papers SET day = '2020-01-01'"); for (let n = 100; n < 200; n++) await add({...paper, name: `서식 ${n}`})
  base.exec("UPDATE papers SET day = '2020-01-01'"); for (let n = 200; n < 300; n++) await add({...paper, name: `서식 ${n}`})
  base.exec("UPDATE papers SET day = '2020-01-01'"); assert.equal((await add({...paper, name: '넘친 서식'})).status, 503) // 기다리는 줄이 차면 내일이 아니라 며칠 뒤라고 알린다
})
test('앱은 마켓에서 온 것을 다시 검사하고, 닿지 못하면 까닭을 말한다', async t => {
  t.after(() => { mock.restoreAll(); market.forget() })
  const good = {id: 3, name, about, look}, says = body => { market.forget(); mock.method(globalThis, 'fetch', async () => body instanceof Error ? Promise.reject(body) : new Response(body)) }
  says(JSON.stringify([good, {...good, id: '4'}, {...good, look: {...look, body: '모르는 글꼴'}}, {...good, name: '<img>'}, null, {...good, id: 5, 몰래: '값'}]))
  assert.deepEqual(await market.list(), [good, {...good, id: 5}])
  for (const bad of ['<html>', '{}', 'x'.repeat(600000), new Error('끊김')]) { says(bad); await assert.rejects(market.list(), /마켓/) }
  let sent; mock.method(globalThis, 'fetch', async (at, options) => { sent = [at, JSON.parse(options.body)]; return new Response(null, {status: 204}) })
  await market.add({name, about, look, from: 'file', path: 'C:/김민준.hwpx'}); assert.deepEqual(sent[1], {name, about, look})
  mock.method(globalThis, 'fetch', async () => new Response(null, {status: 429})); await assert.rejects(market.add({name, about, look}), /내일/)
  mock.method(globalThis, 'fetch', async () => new Response(null, {status: 503})); await assert.rejects(market.add({name, about, look}), /며칠/)
  mock.method(globalThis, 'fetch', async () => new Response(null, {status: 404})); market.forget(); assert.equal(await market.list(), null); await assert.rejects(market.add({name, about, look}), /아직 열지/) // 서버를 열기 전
  mock.method(globalThis, 'fetch', async (at, options) => { sent = [at, JSON.parse(options.body)]; return new Response(null, {status: 204}) }); await market.flag(3, 'ad'); assert.deepEqual(sent[1], {id: 3, why: 'ad'}); await assert.rejects(market.flag(3, '몰래'), /까닭/)
})
