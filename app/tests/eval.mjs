// 실제 AI 평가 세트를 돌린다. 교사의 실제 일 30개(eval/과제.mjs)를 과제마다 세 번씩 맡기고, 프로그램이 합격 기준으로 채점한다(eval/grade.mjs).
// ChatGPT 등 실제 AI 사용량이 들고 과제 하나에 3~15분 걸린다. 자료와 사람은 모두 가상이다. 자세한 것은 eval/README.md.
//   SCHOOL_ENGINE_HOME=<시험용 프로필> node app/tests/eval.mjs <새 결과 폴더> [--times 3] [과제 이름…]
//   … node app/tests/eval.mjs <새 결과 폴더> --times 1 스킬      한글 문서 스킬 22개를 하나씩 본다(eval/스킬과제.mjs. 과제 이름을 적으면 그것만)
//   node app/tests/eval.mjs --grade <결과 폴더>          AI를 다시 부르지 않고 남은 기록으로 다시 채점한다
// SCHOOL_AI(chatgpt 또는 claude)로 AI를 고르고, 쓴 모델을 기록에 남긴다. 그 밖의 AI는 회차마다 새 자리라 연결이 없어 쓰지 못한다. SCHOOL_PROTECT=off면 이름 바꾸기를 끄고 새 일을 바로 여는 과제만 돌린다(compare.mjs로 견줌).
import {createRequire} from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {TASKS, fixture} from './eval/과제.mjs'
import {SKILLS} from './eval/스킬과제.mjs'
import {grade, summarize, allPassed, lines} from './eval/grade.mjs'

const args = process.argv.slice(2)
const regrade = root => {
  const snaps = [], invalid = []
  for (const name of fs.readdirSync(root)) for (const round of fs.existsSync(path.join(root, name)) && fs.statSync(path.join(root, name)).isDirectory() ? fs.readdirSync(path.join(root, name)) : []) {
    const at = path.join(root, name, round, '기록.json')
    if (fs.existsSync(at)) try {
      const snap = JSON.parse(fs.readFileSync(at, 'utf8'))
      if (snap.name !== name || String(snap.round) !== round) invalid.push(`과제 이름·회차가 폴더와 다른 기록: ${at}`)
      else snaps.push(snap)
    } catch { invalid.push(`읽지 못한 기록(빠진 회차로 셈): ${at}`) }
  }
  const planAt = path.join(root, '계획.json'), plan = fs.existsSync(planAt) ? JSON.parse(fs.readFileSync(planAt, 'utf8')) : {}
  const results = snaps.map(snap => grade(snap)), text = [summarize(results, plan).text, ...invalid].join('\n')
  fs.writeFileSync(path.join(root, '채점.json'), JSON.stringify({plan, results}, null, 1)); fs.writeFileSync(path.join(root, '결과표.md'), text)
  console.log(text)
  return !invalid.length && allPassed(results, plan)
}
if (args[0] === '--grade') process.exit(regrade(path.resolve(args[1])) ? 0 : 1)

const require = createRequire(import.meta.url), {Works, document} = require('../work.cjs'), {PYTHON, ENGINE} = require('../document.cjs')
const timesAt = args.indexOf('--times'), times = timesAt < 0 ? 3 : Number(args.splice(timesAt, 2)[1])
const [out, ...picked] = args, protect = process.env.SCHOOL_PROTECT !== 'off'
// 회차마다 시험용 프로필의 사본에서 돌려 앞 회차가 고친 기억·스킬이 뒤 회차에 이어지지 않게 한다. SCHOOL_EVAL_KEEP=1이면 원본을 그대로 이어 쓴다.
const PROFILE = process.env.SCHOOL_ENGINE_HOME, keep = process.env.SCHOOL_EVAL_KEEP === '1'
const ALL = {...TASKS, ...SKILLS}
let names = picked.length ? picked.flatMap(name => name === '스킬' ? Object.keys(SKILLS) : [name]) : Object.keys(TASKS)
if (!out || !names.every(name => Object.hasOwn(ALL, name)) || !Number.isSafeInteger(times) || times < 1 || new Set(names).size !== names.length) throw new Error('결과 폴더, 횟수, 과제 이름을 확인하세요: ' + Object.keys(ALL).join(' '))
if (!process.env.SCHOOL_ENGINE_HOME) throw new Error('평소 쓰는 기억과 스킬을 건드리지 않게 SCHOOL_ENGINE_HOME에 시험용 프로필을 정하세요.')
if (!protect) { const skip = names.filter(n => ALL[n].via === 'main'); names = names.filter(n => !skip.includes(n)); if (skip.length) console.log('메인 대화로 맡기는 과제는 보호를 끄고 돌릴 수 없어 뺌:', skip.join(' ')) }
if (!names.length) throw new Error('평가할 과제가 없습니다.')

// 엑셀은 미리보기가 아니라 파일의 모든 칸을 계산값으로 읽어, 시트마다 칸 위치를 지킨 표로 남긴다(채점이 열 이름으로 찾는다)
const GRID = `import sys, json, re, facts, openpyxl
sys.stdout.reconfigure(encoding="utf-8")
seen, names = facts.look(sys.argv[1]), openpyxl.load_workbook(sys.argv[1], read_only=True).sheetnames
col = lambda c: sum((ord(ch) - 64) * 26 ** i for i, ch in enumerate(reversed(c))) - 1
sheets = [{"name": n, "rows": []} for n in names]
for key, text in seen.items():
    s, c, r = re.match(r"^(\\d+)!([A-Z]+)(\\d+)$", key).groups()
    rows = sheets[int(s)]["rows"]
    while len(rows) < int(r): rows.append([])
    row = rows[int(r) - 1]
    while len(row) <= col(c): row.append("")
    row[col(c)] = text
print(json.dumps(sheets, ensure_ascii=False))`
const grid = file => JSON.parse(execFileSync(PYTHON, ['-c', GRID, file], {cwd: ENGINE, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024}))
// 사본·메인 자리는 사용자 이름이 든 임시 폴더(윈도 C:\\Users\\<이름>\\…)를 피한다. 헤르메스가 이 자리를 AI에게 알려 준다.
const SPOT = process.env.ProgramData || os.tmpdir()
let halted = ''
const LIMIT = 30 * 60_000 // 말 하나에 30분(메인이 나눠 맡긴 일까지 합쳐)
const within = (promise, what, until) => {
  const ms = Math.max(0, until - Date.now()), seconds = Math.max(1, Math.round(ms / 1000))
  const limit = seconds % 60 === 0 ? `${seconds / 60}분` : `${seconds}초`
  return Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(`${what} 시간 초과 (${limit})`)), ms).unref())])
}
const idle = async (works, until) => { while (works.running.size || works.get('main').messages.some(m => m.who === 'told' && m.open)) { if (Date.now() > until) throw new Error('30분이 지나도 끝나지 않음'); await new Promise(r => setTimeout(r, 3000)) } }
// AI의 마지막 답. 앱이 글과 따로 보여 주는 숫자의 근거와 정할 것도 붙인다(채점이 화면에 보인 것을 보게).
const said = work => { const m = work.messages.findLast(m => m.who === 'agent' || m.who === 'app'); return !m ? '' : [m.text, ...(m.numbers || []).map(n => `숫자: ${n.what} ${n.before ?? ''} → ${n.after} (${n.why ?? ''})`), ...(m.asks || []).map(a => `정할 것: ${a.ask ?? ''}`)].join('\n') }
async function readDocs(works, list, snap, grids = {}) {
  const texts = {}
  for (const w of list) for (const doc of w.documents) {
    try { const at = works.file(w.id, doc.name); texts[doc.name] = doc.name.endsWith('.xlsx') ? lines(grids[doc.name] = grid(at)) : Object.values((await document({do: 'read', path: at})).spots).filter(Boolean).join('\n') }
    catch (error) { snap.unreadable[doc.name] = String(error?.message || error).split('\n')[0] }
  }
  return texts
}

async function once(task, root, round) {
  fs.mkdirSync(root, {recursive: true})
  const snap = {name: task.name, round, protect, at: Date.now(), ai: '', model: '', turns: [], works: [], main: null, texts: {}, unreadable: {}, pictures: {}, used: [], kits: [], answer: '', sent: ''}, report = [], begun = []
  const save = () => fs.writeFileSync(path.join(root, '기록.json'), JSON.stringify({...snap, seconds: Math.round((Date.now() - snap.at) / 1000)}))
  let works, copy, started = false
  try {
    if (!keep) { copy = path.join(SPOT, `school-agent-eval-profile-${process.pid}-${task.name}-${round}`); fs.rmSync(copy, {recursive: true, force: true}); fs.cpSync(PROFILE, copy, {recursive: true}); process.env.SCHOOL_ENGINE_HOME = copy }
    // 메인 대화의 자리는 돌릴 때마다 따로 잡는다(설치한 앱의 자리를 쓰지 않게)
    works = new Works(path.join(root, 'works'), {desk: path.join(SPOT, `school-agent-eval-${process.pid}-${task.name}-${round}`)})
    works.ai = process.env.SCHOOL_AI || works.ai
    Object.assign(snap, {ai: works.ai, model: works.modelOf(works.ai)})
    // 이름을 붙인 프로필이 상위에서 물려받던 로그인은 사본에 없다. 사본에서만 확인한다.
    if (!keep && works.ai === 'chatgpt' && works.hermes.confirmedMissing()) {
      halted = '복사한 시험용 프로필에 자체 ChatGPT 로그인이 없어 격리 실행할 수 없습니다. 시험용 프로필에 직접 로그인하거나 SCHOOL_EVAL_KEEP=1로 원본을 유지해 실행하세요.'
      throw new Error(halted)
    }
    let work
    const made = () => task.via === 'main' ? works.list().filter(w => w.id !== 'main') : begun.map(id => works.get(id))
    for (const [i, [say, give, how]] of task.say.entries()) {
      const at = Date.now(), until = at + LIMIT, files = give.map(fixture)
      try {
        started = true
        if (task.via === 'main') { await within(works.say('main', say, null, files), `${i + 1}번째 말`, until); await idle(works, until) }
        else if (i && how !== '새 일') await within(works.say(work.id, say, null, files), `${i + 1}번째 말`, until)
        else {
          // 등록한 양식은 교사가 학교 양식 창에서 확인하고 넣어야 다른 일에서 쓴다. 교사가 하는 그 확인을 한다.
          for (const {kit} of begun.length ? works.school.kits(true) : []) { works.addKit({kit, seal: (await works.checkKit({kit})).seal}); snap.kits.push(kit) }
          const job = works.start(say, files, {protect}); work = job.work; begun.push(work.id); await within(job.done, `${i + 1}번째 말`, until)
        }
      } catch (error) {
        await within(works.stopAll(), '시간이 넘어 멈추기', Date.now() + 120_000).catch(() => {}) // 문서를 모으기 전에 하던 일을 멈춘다
        throw error
      } finally {
        // 말마다 상태·답·문서를 남겨, 앞 말의 실패를 뒤 말의 성공이 덮지 않게 한다
        const main = task.via === 'main' ? works.get('main') : null, list = made()
        snap.turns.push({states: [...(main ? [{title: '메인', state: main.state}] : []), ...list.map(w => ({title: w.title, state: w.state}))], answer: [main, ...list].filter(Boolean).map(said).join('\n\n'), texts: i < task.say.length - 1 ? await readDocs(works, list, snap) : null})
        report.push(`## ${i + 1}번째 말 ${Math.round((Date.now() - at) / 1000)}초\n교사: ${say}${give.length ? `\n붙임: ${give.join(', ')}` : ''}\n\nAI: ${snap.turns.at(-1).answer}`)
        save()
      }
    }
  } catch (error) { snap.error = String(error?.stack || error) }
  try {
    if (works) {
      const main = task.via === 'main' ? works.get('main') : null, list = task.via === 'main' ? works.list().filter(w => w.id !== 'main') : works.list().filter(w => w.id !== 'main' && begun.includes(w.id))
      snap.main = main && {title: '메인', state: main.state}
      snap.works = list.map(w => ({id: w.id, title: w.title, state: w.state, documents: w.documents.map(d => ({name: d.name, versions: d.versions.length}))}))
      snap.answer = [main, ...list].filter(Boolean).map(said).join('\n\n')
      snap.grids = {}; snap.texts = await readDocs(works, list, snap, snap.grids)
      if (snap.turns.length) snap.turns.at(-1).texts = snap.texts
      snap.sent = [main, ...list].filter(Boolean).map(w => { const at = works.folder(w, '보낸 것'); return fs.existsSync(at) ? fs.readdirSync(at).map(f => fs.readFileSync(path.join(at, f), 'utf8')).join('\n') : '' }).join('\n')
      for (const w of list) { // 쓴 도구를 차례로 적는다. 멈추거나 오류가 난 답은 앞부분을 남겨 어디서 막혔는지 본다
        const at = works.folder(w, '보낸 것'), sends = fs.existsSync(at) ? fs.readdirSync(at).sort((a, b) => parseInt(a) - parseInt(b)) : []
        for (const f of sends) for (const {name, args, result} of JSON.parse(fs.readFileSync(path.join(at, f), 'utf8')).used || []) {
          const said = typeof result === 'string' ? result : JSON.stringify(result ?? ''), inner = name === 'tool_call' && args?.name || name
          const kit = snap.kits.find(k => JSON.stringify(args ?? '').includes(k))
          snap.used.push({name: inner, work: begun.indexOf(w.id), ...(kit && {kit}), ...(name === 'skill_view' && {skill: String(args?.name || '')}), ...(!/^skill|^tool_(search|describe)$/.test(name) && /"상태\\*":\s*\\*"(?:멈춤|확인할 곳 있음)|\\*"(?:error|오류)\\*":(?!\s*(?:null|""|\\"\\"))|하지 않았다|Traceback|Error executing/.test(said) && {bad: said.slice(0, 600)})})
        }
        for (const {name} of w.documents) if (name.endsWith('.hwpx')) snap.pictures[name] = new Set(fs.readFileSync(works.file(w.id, name)).toString('latin1').match(/BinData\/[\w.-]+?\.(?:jpe?g|png|bmp)/gi) || []).size
      }
      report.push('## 쓴 도구\n' + snap.used.map(u => `- ${u.name}${u.skill ? ` ${u.skill}` : ''}${u.bad ? `\n  막힘: ${u.bad}` : ''}`).join('\n'))
      for (const w of list) report.push(`## 일 ${w.title} · ${w.state}\n` + w.messages.map(m => `### ${m.who}${m.via ? '(메인이 전함)' : ''}\n${m.text}`).join('\n\n'))
    }
  } catch (error) { snap.error = (snap.error ? snap.error + '\n' : '') + String(error?.stack || error) }
  // 앱이 꺼질 때(main.cjs)처럼 일을 멈추고(연결도 닫힘) 헤르메스를 내린다. 하나라도 못 하면 이 회차를 떨어뜨리고 남은 회차를 돌리지 않는다(앞 회차의 헤르메스가 뒤 회차에 섞이지 않게).
  const fail = why => { snap.error = (snap.error ? snap.error + '\n' : '') + why; halted = halted ? `${halted} / ${why}` : why }
  try { if (works) await within(works.stopAll(), '끄기', Date.now() + 120_000) } catch (error) { fail('끄기 실패: ' + String(error?.message || error)) }
  try { if (started) await within(works.hermes.stop(works.command), '헤르메스 내리기', Date.now() + 60_000) } catch (error) { fail('헤르메스 내리기 실패: ' + String(error?.message || error)) } // 사본 프로필을 가리키는 동안 내린다
  if (copy) { // 사본에는 로그인 정보도 있어 남기지 않는다. 헤르메스가 파일을 놓을 때까지 몇 번 다시 해 본다.
    process.env.SCHOOL_ENGINE_HOME = PROFILE
    for (let tries = 1; ; tries++) {
      try { fs.rmSync(copy, {recursive: true, force: true}); break } catch (error) {
        if (tries >= 5) { fail(`프로필 사본을 지우지 못함: ${copy} (${error.message}) 손으로 지우세요`); break }
        await new Promise(r => setTimeout(r, 3000 * tries))
      }
    }
  }
  snap.fresh = !keep
  save() // 채점보다 먼저 원본 기록을 남긴다
  let result
  try { result = grade({...snap, seconds: Math.round((Date.now() - snap.at) / 1000)}) } catch (error) { result = {pass: false, problems: ['채점 오류: ' + error.message]} }
  fs.writeFileSync(path.join(root, '결과.md'), [...report, ...Object.entries(snap.texts).map(([n, t]) => `# ${n}\n${t}`), `# 걸린 것\n${result.problems.join('\n') || '없음(합격)'}`].join('\n\n'))
  console.log(`${task.name} ${round}회`, `${Math.round((Date.now() - snap.at) / 1000)}초`, result.pass ? '합격' : result.problems)
}

const base = path.resolve(out)
for (const name of names) if (fs.existsSync(path.join(base, name))) throw new Error('이미 있는 결과입니다. 새 폴더를 정하세요: ' + path.join(base, name))
// 같은 과제를 잇달아 세 번 돌리지 않고 한 바퀴씩 돈다(그 사이 AI 쪽 사정이 바뀌어도 한 과제에 몰리지 않게)
fs.mkdirSync(base, {recursive: true}); fs.writeFileSync(path.join(base, '계획.json'), JSON.stringify({times, names, protect, fresh: !keep, ai: process.env.SCHOOL_AI || ''})) // 빠진 회차를 떨어진 것으로 세게 먼저 적는다
run: for (let round = 1; round <= times; round++) for (const name of names) {
  await once(ALL[name], path.join(base, name, String(round)), round)
  if (halted) { console.log('여기서 멈춤:', halted); break run } // 남은 회차는 빠진 것으로 떨어진다
}
process.exitCode = regrade(base) ? 0 : 1
