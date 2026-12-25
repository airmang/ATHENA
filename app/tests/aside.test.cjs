// 옆 창(aside.cjs). 읽기만 하는 두 번째 창이 큰 창과 섞이지 않는지 본다. 정해진 답을 넣은 회귀 시험이다.
const test = require('node:test'), assert = require('node:assert/strict')
const Module = require('node:module'), path = require('node:path'), {pathToFileURL} = require('node:url')
const {WorkError} = require('../document.cjs')

const page = pathToFileURL(path.join(__dirname, '..', 'aside.html')).href
function setup(t, area = {x: 0, y: 0, width: 1920, height: 1040}) {
  const boxes = [], shown = [], viewed = []; let handle
  class Box {
    constructor(options) { boxes.push(this); this.at = options; this.sent = []; this.webContents = {setWindowOpenHandler() {}, on: (name, run) => { this.page = {...this.page, [name]: run} }, once() {}, setZoomFactor: zoom => { this.zoom = zoom }, send: name => this.sent.push(name)} }
    static getAllWindows() { return boxes.filter(b => !b.gone) }
    on(name, run) { if (name === 'closed') this.closed = run }
    loadURL(url) { this.url = url } setMenuBarVisibility() {} setBackgroundColor() {} setProgressBar() {} moveTop() {} show() {} showInactive() {} restore() {} isMinimized() { return false }
    getBounds() { const {x, y, width, height} = this.at; return {x, y, width, height} }
    destroy() { this.gone = true; this.closed?.() } isDestroyed() { return Boolean(this.gone) }
  }
  const big = new Box({x: 200, y: 50, width: 1360, height: 880}); let max = false, low = false, rise
  Object.assign(big, {setBounds: next => { assert.ok(!max && !low); big.at = next }, isMinimized: () => low, once: (_, run) => { rise = run }, getBounds: () => max ? area : low ? {x: -32000, y: -32000, width: 160, height: 28} : {...big.at}, isMaximized: () => max, maximize: () => { max = true }, unmaximize: () => { max = false }, isFullScreen: () => false, getMinimumSize: () => [900, 560], getNormalBounds: () => ({...big.at})})
  const electron = {BrowserWindow: Box, ipcMain: {handle: (_, run) => { handle = run }}, screen: {getDisplayMatching: () => ({workArea: area})}, Menu: {}, shell: {}}
  const load = Module._load, file = require.resolve('../aside.cjs')
  t.mock.method(Module, '_load', (name, ...rest) => name === 'electron' ? electron : load(name, ...rest))
  delete require.cache[file]; t.after(() => { delete require.cache[file] })
  const list = new Map([['a1', {id: 'a1', title: '작년 계획서', project: '체험학습', state: 'done', messages: [{who: 'teacher', text: '만들어 줘', at: '2026-01-01T00:00:00Z'}], documents: [{name: '계획.hwpx', versions: [{n: 1}, {n: 2}]}], sent: 7}], ['b2', {id: 'b2', title: '조사', state: 'done', messages: [], documents: []}]])
  const listeners = {}, works = {works: list, get: id => { if (!list.has(id)) throw new WorkError('없는 일입니다.'); return list.get(id) }, on: (name, run) => { listeners[name] = run }, view: async (...a) => { viewed.push(a); return {html: '<p>계획</p>'} }}
  const aside = require(file); aside.start({works, show: id => shown.push(id)})
  const ask = (name, args, box = boxes[1]) => handle({sender: box.webContents, senderFrame: {url: page}}, name, args)
  return {aside, big, boxes, works, list, listeners, ask, shown, viewed, maximize: () => { max = true }, isMax: () => max, minimize: () => { low = true }, restore: () => { low = false; rise?.() }}
}

test('옆 창은 큰 창과 겹치지 않게 나란히 놓이고, 닫으면 큰 창이 있던 자리로 돌아간다', t => {
  const {aside, big, boxes, maximize, isMax} = setup(t); maximize()
  aside.open('a1', big)
  const left = big.getBounds(), right = boxes[1].getBounds()
  assert.equal(left.x, 0); assert.equal(left.x + left.width, right.x); assert.equal(right.x + right.width, 1920); assert.ok(left.width >= 900); assert.equal(isMax(), false)
  assert.deepEqual(aside.was(big), {x: 200, y: 50, width: 1360, height: 880, max: true}, '큰 창을 닫으면 줄이기 전의 자리를 적는다')
  boxes[1].destroy(); assert.deepEqual(big.getNormalBounds(), {x: 200, y: 50, width: 1360, height: 880}); assert.equal(isMax(), true); assert.equal(aside.was(big), null)
  // 교사가 그사이 옮긴 큰 창은 그대로 둔다
  big.unmaximize(); aside.open('a1', big); big.at = {x: 30, y: 30, width: 1000, height: 700}; boxes[2].destroy(); assert.deepEqual(big.getBounds(), {x: 30, y: 30, width: 1000, height: 700})
})
test('옆 창이 떠 있는 동안 큰 창을 최대화하거나 내려 두었어도 줄이기 전의 자리를 잃지 않는다', t => {
  const {aside, big, boxes, maximize, isMax, minimize, restore} = setup(t), old = {x: 200, y: 50, width: 1360, height: 880}
  aside.open('a1', big); maximize(); assert.deepEqual(aside.was(big), {...old, max: true})
  boxes[1].destroy(); assert.equal(isMax(), true); assert.deepEqual(big.getNormalBounds(), old) // 최대화는 그대로 두고 풀면 옛 자리다
  big.unmaximize(); aside.open('a1', big); minimize(); assert.deepEqual(aside.was(big), {...old, max: false})
  boxes[2].destroy(); assert.notDeepEqual(big.getNormalBounds(), old); restore(); assert.deepEqual(big.getBounds(), old) // 내려 둔 창은 다시 올릴 때 되돌린다
})
test('옆 창의 화면이 꺼지면 빈 창으로 남지 않고 닫혀, 다시 띄울 수 있다', async t => {
  const {aside, big, boxes} = setup(t); aside.open('a1', big)
  boxes[1].page['render-process-gone'](); await new Promise(setImmediate); assert.ok(boxes[1].gone); aside.open('a1', big); assert.equal(boxes.length, 3)
})
test('둘을 나란히 놓을 자리가 없는 화면에서는 큰 창을 건드리지 않는다', t => {
  const {aside, big} = setup(t, {x: 0, y: 0, width: 1093, height: 574}), was = big.getBounds()
  aside.open('a1', big); assert.deepEqual(big.getBounds(), was); assert.equal(aside.was(big), null)
})
test('메인 대화를 띄우면 시킨 일의 결과에 그 일의 제목이 함께 온다', async t => {
  const {aside, big, list, ask} = setup(t), at = '2026-01-01T00:00:00Z'
  list.set('main', {id: 'main', title: '메인 대화', state: 'done', documents: [], messages: [{who: 'work', work: 'a1', text: '끝', at}, {who: 'work', work: '지운 일', text: '끝', at}, {who: 'agent', text: '답', at}]})
  aside.open('main', big); assert.deepEqual((await ask('look')).ok.messages.map(m => m.title), ['작년 계획서', undefined, undefined])
})
test('옆 창은 하나이고 다른 일을 고르면 그 일로 바뀌며, 일을 지우면 닫힌다', async t => {
  const {aside, big, boxes, list, listeners, ask} = setup(t)
  aside.open('a1', big); assert.equal((await ask('look')).ok.title, '작년 계획서')
  aside.open('b2', big); assert.equal(boxes.length, 2); assert.equal((await ask('look')).ok.title, '조사'); assert.deepEqual(boxes[1].sent, ['changed'])
  listeners.change({id: 'a1'}); assert.equal(boxes[1].sent.length, 1, '보이지 않는 일의 소식은 받지 않는다'); listeners.change({id: 'b2'}); assert.equal(boxes[1].sent.length, 2)
  assert.throws(() => aside.open('없음', big), WorkError); assert.equal((await ask('look')).ok.title, '조사')
  aside.gone(); assert.ok(!boxes[1].gone); list.delete('b2'); aside.gone(); assert.ok(boxes[1].gone); assert.equal(aside.window(), null)
})
test('옆 창은 보이는 일을 읽고 큰 창에서 여는 것만 할 수 있다', async t => {
  const {aside, big, ask, shown, viewed} = setup(t); aside.open('a1', big)
  const seen = (await ask('look')).ok; assert.deepEqual(seen.documents, [{name: '계획.hwpx', n: 2, tool: false}]); assert.equal(seen.sent, undefined)
  assert.deepEqual((await ask('view', {name: '계획.hwpx', id: 'b2'})).ok, {kind: 'page', html: '<p>계획</p>'}); assert.deepEqual(viewed, [['a1', '계획.hwpx']])
  await ask('open'); assert.deepEqual(shown, ['a1'])
  for (const name of ['say', 'start', 'remove', 'constructor']) assert.match((await ask(name, {})).error, /허용되지/)
  assert.match((await ask('look', {}, big)).error, /허용되지/, '큰 창은 이 통로를 쓰지 않는다')
})
test('대화로도 옆 창을 연다. 메인 대화는 어느 일이든, 다른 일은 저만 띄운다', async t => {
  const {ITEMS} = require('../change.cjs'), item = ITEMS['옆 창'], opened = []
  const main = {id: 'main', protect: true}, one = {id: 'aaaa1111', title: '계획서', project: '', protect: true, state: 'done', updated: ''}, works = {list: () => [main, one], app: {beside: id => { opened.push(id); return true }}}
  const go = async (change, work) => { const plan = await item.plan(works, change, undefined, work); assert.equal(plan.free, true); await plan.run() }
  await go({id: 'aaaa'}, main); await go({}, one); assert.deepEqual(opened, ['aaaa1111', 'aaaa1111'])
  await assert.rejects(item.plan(works, {id: 'main'}, undefined, one), WorkError); await go({id: 'main'}, main); assert.equal(opened[2], 'main')
  works.app.beside = () => false; await assert.rejects(go({}, one), /닫혀/)
})
