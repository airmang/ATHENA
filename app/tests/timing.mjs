// 앱을 켜서 첫 답을 받기까지 어디서 시간이 드는지 잰다. 실제 AI를 부른다(짧은 질문 두 번).
// SCHOOL_ENGINE_HOME=<시험용 프로필> node app/tests/timing.mjs <새 결과 폴더> [cold]
// cold를 적으면 먼저 엔진을 끄고 잰다(PC를 켠 뒤 처음 켤 때와 같다). 적지 않으면 엔진이 켜진 채로 잰다(앱만 껐다 켤 때).
import {createRequire} from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
const require = createRequire(import.meta.url), {Works, document} = require('../work.cjs'), {Line} = require('../line.cjs')

const out = path.resolve(process.argv[2] || '')
if (!process.argv[2] || fs.existsSync(out)) throw new Error('새 결과 폴더를 정하세요.')
if (!process.env.SCHOOL_ENGINE_HOME) throw new Error('평소 쓰는 기억과 스킬을 건드리지 않게 SCHOOL_ENGINE_HOME에 시험용 프로필을 정하세요.')
fs.mkdirSync(out, {recursive: true})

const start = Date.now(), rows = []
const note = (what, from, more = '') => { const row = `${((Date.now() - start) / 1000).toFixed(1).padStart(6)}초  ${((Date.now() - from) / 1000).toFixed(1).padStart(5)}초 걸림  ${what}${more && '  ' + more}`; rows.push(row); console.log(row) }
const timed = (owner, name, label) => { const real = owner[name]; owner[name] = async function (...args) { const from = Date.now(); try { return await real.apply(this, args) } finally { note(label(...args), from) } } }

// 헤르메스와 주고받는 요청마다, 그리고 그 앞뒤의 앱 쪽 준비마다 걸린 시간을 적는다.
timed(Line.prototype, 'request', (method, params) => `헤르메스 ${method}${method === 'session/prompt' ? ' ' + JSON.stringify(params.prompt[0].text.slice(0, 12)) : ''}`)
const works = new Works(path.join(out, 'works'), {desk: path.join(process.env.ProgramData || os.tmpdir(), `school-agent-timing-${process.pid}`)})
timed(works.hermes, 'vet', () => '기억과 스킬 검사')
timed(works.hub, 'open', () => '앱과 도구를 잇는 자리 열기')
timed(works, 'connect', work => `대화 열기 전체 (${work.id})`)
works.on('change', work => { if (work.status && work.status !== works.last) { works.last = work.status; note(`화면에 보이는 말: ${work.status}`, Date.now()) } })
const idle = async () => { while (works.running.size) await new Promise(resolve => setTimeout(resolve, 200)) }
const ask = async text => {
  const from = Date.now()
  await works.say('main', text); await idle()
  const main = works.get('main')
  if (main.state !== 'done') throw new Error(`답을 받지 못함: ${main.state}`)
  note(`질문에서 답까지: ${text}`, from, JSON.stringify(main.messages.at(-1).text.slice(0, 60)))
}

try {
  if (process.argv[3] === 'cold') { const from = Date.now(); await works.hermes.stop(works.command); note('엔진 끄기 (재는 시간에서 뺀다)', from) }
  let from = Date.now()
  await document({do: 'check', texts: ['김민준']}); note('이름 찾는 도구 켜기', from)
  from = Date.now()
  await works.prepare(); note('미리 준비 전체 (메인 대화와 새 일 하나)', from)
  await ask('안녕하세요. 한 줄로만 답해 주세요.')
  await ask('오늘 무슨 요일인가요? 한 줄로만 답해 주세요.')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  fs.writeFileSync(path.join(out, '시간.txt'), rows.join('\n') + '\n')
  await works.stopAll(); await works.closeLines()
}
process.exit()
