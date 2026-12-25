// 지금까지 쓴 양. 헤르메스가 적은 표와 같은 꼴의 지어낸 기록으로 본다.
const test = require('node:test')
const assert = require('node:assert/strict')
const {spawnSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {Hermes} = require('../hermes.cjs')
const {PYTHON} = require('../document.cjs')
const {starts, spent} = require('../usage.cjs')
const {ITEMS} = require('../change.cjs')

const NOW = new Date(2026, 11, 25, 12), at = (day, hour = 9) => new Date(2026, 11, day, hour).getTime() / 1000 // 금요일
const SEED = `
import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.executescript('''CREATE TABLE messages (session_id, role, timestamp);
CREATE TABLE session_model_usage (session_id, billing_provider, billing_base_url, api_call_count, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, estimated_cost_usd, cost_status, first_seen, last_seen)''')
rows = json.loads(sys.argv[2])
db.executemany('INSERT INTO messages VALUES (?, ?, ?)', rows['messages'])
db.executemany('INSERT INTO session_model_usage VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?)', rows['usage'])
db.commit()`
// 시험 PC에는 헤르메스가 없어, 글이 부르는 세 가지만 흉내 낸다
const FAKE = {
  'hermes_cli/__init__.py': '', 'hermes_cli/auth.py': 'from types import SimpleNamespace as S\nPROVIDER_REGISTRY = {"openai-codex": S(auth_type="oauth_external"), "nous": S(auth_type="oauth_device_code"), "deepseek": S(auth_type="api_key")}\n',
  'hermes_cli/models.py': 'def provider_label(name): return {"": "OpenRouter", "deepseek": "DeepSeek", "nous": "Nous"}.get(name, name)\n',
  'persistence_assembly.py': 'import contextlib, sqlite3\nfrom types import SimpleNamespace as S\n@contextlib.contextmanager\ndef open_persistence_reader(home):\n    holder = S(_read_ctx=lambda: contextlib.closing(sqlite3.connect(home / "state.db")))\n    yield S(sessions=S(_store=S(holder=lambda: holder)))\n'
}
function made(t, rows) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spent-')), was = process.env.PYTHONPATH, hermes = new Hermes({data: root, deskRoot: root})
  for (const [name, text] of Object.entries(FAKE)) { fs.mkdirSync(path.dirname(path.join(root, 'fake', name)), {recursive: true}); fs.writeFileSync(path.join(root, 'fake', name), text) }
  process.env.PYTHONPATH = path.join(root, 'fake')
  t.after(() => { was === undefined ? delete process.env.PYTHONPATH : process.env.PYTHONPATH = was; fs.rmSync(root, {recursive: true, force: true}) })
  fs.mkdirSync(hermes.home(), {recursive: true})
  if (rows) assert.equal(spawnSync(PYTHON, ['-c', SEED, hermes.home('state.db'), JSON.stringify(rows)]).status, 0)
  return {hermes, command: [PYTHON, '-m', 'hermes_cli.main'], picks: {deepseek: {name: 'DeepSeek', model: 'chat'}, 'custom:athena-1': {name: '직접 넣는 주소 (192.168.0.10:8000/v1)', address: 'http://192.168.0.10:8000/v1/'}}}
}
const CLAUDE = 'claude-subscription-directsdk-experimental'
const rows = {
  // 메인 대화는 11월부터 이어졌다. AI가 한 답 열에 셋이 이번 달, 둘이 이번 주, 하나가 오늘이다
  messages: [...Array(7).fill(at(-10)), at(3), at(22), at(25)].map(time => ['main', 'assistant', time]),
  usage: [
    ['main', 'openai-codex', '', 100, 1000000, 0, 'included', at(-10), at(25)],
    ['a', CLAUDE, '', 14, 90000, 3.21, 'estimated', at(25), at(25)],
    ['b', 'deepseek', '', 31, 40000, .4231, 'estimated', at(22), at(22)],
    ['c', 'custom', 'http://192.168.0.10:8000/v1', 5, 4000, 0, 'unknown', at(24), at(24)],
    ['d', 'custom', 'http://10.0.0.5/v1', 2, 100, 0, null, at(2), at(2)],
    ['g', 'custom', 'http://192.168.0.10:8000/v1/', 1, 100, 0, 'unknown', at(24), at(24)], // 같은 주소를 끝의 /만 달리 적었다
    ['h', '', '', 4, 100, 0, null, at(2), at(2)], // 헤르메스가 어느 AI인지 적지 못했다
    ['e', 'nous', '', 3, 100, 1.5, 'estimated', at(2), at(2)],
    ['old', 'deepseek', '', 500, 1, 9, 'estimated', at(-20), at(-20)]
  ]
}

test('오늘, 이번 주(월요일부터), 이번 달의 첫 때를 이 PC의 시각으로 준다', () => {
  assert.deepEqual(starts(NOW).map(d => d.toLocaleString('sv')), ['2026-12-25 00:00:00', '2026-12-21 00:00:00', '2026-12-01 00:00:00'])
  assert.equal(starts(new Date(2026, 11, 27, 23))[1].getDate(), 21) // 일요일도 그 주다
})
test('쓴 양은 헤르메스가 적은 것에서 AI마다 읽고, 구독은 돈을 보이지 않고 API 키만 어림한 값을 보이며, 모르는 값은 모른다고 한다', async t => {
  const list = await spent(made(t, rows), NOW), of = name => list.find(a => a.name === name)?.cells.map(c => c && [c.calls, c.cost])
  assert.deepEqual(of('ChatGPT 구독'), [[10, ''], [20, ''], [30, '']]) // 여러 날 이어진 대화는 그때 한 답의 비율만큼
  assert.deepEqual(of('Claude 구독'), [[14, ''], [14, ''], [14, '']]); assert.doesNotMatch(JSON.stringify(list), /3\.21/)
  assert.deepEqual(of('DeepSeek'), [null, [31, '약 0.42달러'], [31, '약 0.42달러']])
  assert.deepEqual(of('직접 넣는 주소 (192.168.0.10:8000/v1)'), [null, [6, '값은 모름'], [6, '값은 모름']])
  assert.deepEqual(of('직접 넣는 주소 (10.0.0.5/v1)'), [null, null, [2, '값은 모름']]) // 연결을 끊은 주소
  assert.deepEqual(of('Nous'), [null, null, [3, '']]); assert.deepEqual(of('알 수 없는 AI'), [null, null, [4, '값은 모름']]); assert.equal(list.length, 7)
})
test('한 대화에서 AI를 바꿨으면 저마다 자기가 답한 동안의 비율로 나눈다', async t => {
  // 11월 내내 DeepSeek로 답 여덟, 12월 1일과 2일에 둘을 하고 ChatGPT로 바꿔 오늘까지 답 열을 했다
  const messages = [...Array(8).fill(at(-10)), at(1), at(2), ...Array(5).fill(at(22)), ...Array(5).fill(at(25))].map(time => ['main', 'assistant', time])
  const list = await spent(made(t, {messages, usage: [['main', 'deepseek', '', 10, 1000, 1, 'estimated', at(-10), at(2)], ['main', 'openai-codex', '', 10, 1000, 0, 'included', at(22), at(25)]]}), NOW)
  assert.deepEqual(list.map(a => [a.name, ...a.cells.map(c => c?.calls ?? 0)]).sort(), [['ChatGPT 구독', 5, 10, 10], ['DeepSeek', 0, 0, 2]])
})
test('쓴 것이 없으면 빈 목록이고, 읽지 못하면 없다고 하지 않는다', async t => {
  const works = made(t); assert.deepEqual(await spent(works, NOW), [])
  works.command = 'hermes'; assert.equal(await spent(works, NOW), null) // 따로 깐 헤르메스
  works.command = [PYTHON, '-m', 'hermes_cli.main']; fs.writeFileSync(works.hermes.home('state.db'), '깨짐'); assert.equal(await spent(works, NOW), null)
  assert.match((await ITEMS['쓴 양'].read(works)).join('\n'), /지금은 알 수 없다/)
})
test('대화로 물으면 AI마다 쓴 양만 주고 일의 이름이나 번호는 주지 않으며, 바꾸지 못한다', async t => {
  const works = made(t, {messages: [], usage: [['김민준-상담', 'openai-codex', '', 12, 34567, 0, 'included', Date.now() / 1000, Date.now() / 1000]]}), said = (await ITEMS['쓴 양'].read(works)).join('\n')
  assert.match(said, /ChatGPT 구독 \| 오늘 12번\(토큰 약 3\.5만\) \| 이번 주 12번/); assert.doesNotMatch(said, /김민준/)
  await assert.rejects(ITEMS['쓴 양'].plan(works, {}), /보기만/)
})

test('엔진은 헤르메스 명령을 거치지 않고 바로 켜고, 파이썬으로 부를 수 없으면 명령으로 켠다', async t => {
  const {hermes} = made(t), said = path.join(hermes.home(), '켬.json')
  fs.writeFileSync(path.join(process.env.PYTHONPATH, 'hermes_bootstrap.py'), '')
  fs.writeFileSync(path.join(process.env.PYTHONPATH, 'hermes_cli/gateway_runtime.py'), `import json, os\ndef ensure_gateway_runtime(home, **more): open(os.path.join(home, '켬.json'), 'w', encoding='utf-8').write(json.dumps([home, more, scrubbed]))\nscrubbed = []\n`)
  fs.writeFileSync(path.join(process.env.PYTHONPATH, 'hermes_cli/gateway_runtime_attach.py'), 'from hermes_cli import gateway_runtime\ndef scrub_client_launch_env(): gateway_runtime.scrubbed.append(1)\n')
  await hermes.wake([PYTHON, '-X', 'utf8', '-m', 'hermes_cli.main'])
  assert.deepEqual(JSON.parse(fs.readFileSync(said, 'utf8')), [hermes.home(), {timeout: 120, idle_exit: true}, [1]])
  hermes.waking = null
  await hermes.wake([process.execPath, '-e', `require('node:fs').writeFileSync(${JSON.stringify(said)}, JSON.stringify(process.argv.slice(1)))`])
  assert.deepEqual(JSON.parse(fs.readFileSync(said, 'utf8')), ['gateway', 'attach', '--start', '--timeout', '120'])
})
