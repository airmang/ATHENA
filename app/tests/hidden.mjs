// 윈도에 로그인할 때 창 없이 켜지면(--hidden) 엔진과 대화를 미리 여는지 본다. 가짜 헤르메스를 쓰므로 AI 사용량은 들지 않는다.
// 앱을 띄우므로 npm test에는 넣지 않는다: node app/tests/hidden.mjs (30초쯤)
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const fake = fileURLToPath(new URL('fake-acp.cjs', import.meta.url))
assert.ok(os.freemem() >= 2 ** 31, '남은 메모리가 2GB보다 적으면 앱이 미리 열지 않아 볼 수 없다')
async function hidden(used, joined = true) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hidden-')), count = path.join(home, 'count')
  const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }
  put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
  if (joined) put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
  put('home/설정.json', {share: false, told: true}) // 사용 기록을 보내지 않는다
  if (used) put('home/works/00000001/work.json', {id: '00000001', session: null, ai: 'chatgpt', project: '', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '', messages: [{who: 'teacher', text: '안내문 만들어 줘', at: new Date().toISOString()}], documents: [], title: '안내문', created: new Date().toISOString(), updated: new Date().toISOString()})
  const app = await electron.launch({args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs', '--hidden'],
    env: {...process.env, TMPDIR: home, ProgramData: home /* 일하는 폴더를 이 PC에서 쓰는 앱과 나눈다 */, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: count, SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fake])}})
  const running = app.process(), gone = new Promise(resolve => running.once('exit', resolve))
  try {
    for (const from = Date.now(); Date.now() - from < 28_000 && !fs.existsSync(count);) await new Promise(r => setTimeout(r, 200))
    return {opened: fs.existsSync(count), windows: app.windows().length}
  } finally {
    await app.evaluate(({app}) => { app.quit() }).catch(() => {}); await Promise.race([gone, new Promise(r => setTimeout(r, 10_000))]); running.kill()
    fs.rmSync(home, {recursive: true, force: true, maxRetries: 5})
  }
}
const [used, fresh, apart] = await Promise.all([hidden(true), hidden(false), hidden(true, false)])
assert.deepEqual(used, {opened: true, windows: 0}, '쓰던 앱은 창 없이 켜져도 대화를 미리 연다')
assert.deepEqual(fresh, {opened: false, windows: 0}, '아직 쓴 적이 없으면 엔진을 켜지 않는다')
assert.deepEqual(apart, {opened: false, windows: 0}, 'AI 연결을 끊었으면 엔진을 켜지 않는다')
console.log('통과')
