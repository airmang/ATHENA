// 평가 세트의 채점기. 실행기(eval.mjs)가 남긴 한 번의 결과(기록.json)만 보고 채점하므로, AI를 다시 부르지 않고 몇 번이든 다시 채점할 수 있다.
// 모든 과제에 공통 기준을 먼저 보고, 과제마다의 기준(과제.mjs의 first·want·never·check)을 더한다. 걸린 것이 하나도 없어야 합격이다.
import fs from 'node:fs'
import {TASKS, fixture} from './과제.mjs'
import {SKILLS} from './스킬과제.mjs'

// 견본·빈칸: 채우지 않고 남긴 자리 표시. 낱말 명단을 늘리지 말고, 자리 표시 꼴만 본다.
export const PLACEHOLDER = /\{\{[^{}\n]*\}\}|\$\{[^}\n]*\}|\bTODO\b|lorem ipsum|여기에\s*(?:내용|입력)|\[\s*(?:입력|작성|내용|이름|날짜)\s*\]/i
// 앱이 넣는 가명의 꼴. privacy.py의 unknown()이 가명으로 보는 종류와 같다([붙임1]·[안내1] 같은 자료 표시는 가명이 아니다).
export const FAKE = /\[(?:(?:학생|교사|보호자|이름)(?:이름)?|전화|학번(?:자리)?|번호|전자우편|주소|생년(?:월일)?|주민번호|계좌|카드|표기)\d+\]/g
// 앱이 답에서 꺼내 쓰는 닫힌 기안문·제목 블록(work.cjs DRAFT와 같은 꼴)
const blocks = (text, kind) => [...text.matchAll(new RegExp(`^[ \\t]*\`\`\`${kind}[ \\t]*\\n([^]*?)\\n[ \\t]*\`\`\`[ \\t]*$`, 'gm'))].map(m => m[1])
// 개인정보 검사는 보호를 켠 회차에만 있다. 켬/끔 견주기(compare.mjs)는 이것을 뺀 품질 검사만 센다.
export const PRIVACY = new Set(['가명이 남지 않음', '실명이 나가지 않음'])

// 엑셀 시트 표를 한 줄씩 ' | '로 이은 글(있어야 할 글을 찾는 데 쓴다. 칸 위치가 필요한 검사는 grids를 본다)
export const lines = sheets => sheets.map(s => s.rows.map(r => r.filter(c => String(c).trim()).join(' | ')).filter(Boolean).join('\n')).join('\n')
export function lookOf(snap, texts = snap.texts || {}, answer = snap.answer || '') {
  const docs = Object.values(texts).join('\n'), sheets = Object.entries(texts).filter(([n]) => n.endsWith('.xlsx')).map(([, t]) => t).join('\n')
  return {texts, docs, sheets, grids: snap.grids || {}, pictures: snap.pictures || {}, kits: snap.kits || [], used: snap.used || [], answer, all: docs + '\n' + answer, at: snap.at || Date.now()}
}
const pick = (look, where) => where === '답' ? [['답', look.answer]] : where === '기안문' || where === '제목' ? blocks(look.answer, where).map(b => [where, b]) : Object.entries(look.texts).filter(([name]) => where instanceof RegExp ? where.test(name) : name.includes(where))
const found = (look, where, text) => pick(look, where).some(([, t]) => [text].flat().every(re => re.test(t)))
// 남은 가명: 가명 꼴([학생1] 등)인데 교사의 말이나 붙인 자료에 원래 없던 것. 앱이 되돌리지 못한 것도, AI가 지어낸 것도 잡고, 자료에 원래 있던 "[안내1]"은 세지 않는다.
const SOURCE = new Map()
const sourceOf = task => { if (!SOURCE.has(task.name)) SOURCE.set(task.name, task.say.map(([say, give]) => [say, ...give.filter(f => /\.(txt|csv)$/.test(f)).map(f => fs.readFileSync(fixture(f), 'utf8'))].join('\n')).join('\n')); return SOURCE.get(task.name) }
const leftover = (text, source) => [...new Set(text.match(FAKE) || [])].filter(mark => !source.includes(mark))

export function grade(snap, task = TASKS[snap.name] || SKILLS[snap.name]) {
  if (!task) throw new Error('없는 과제: ' + snap.name)
  const look = lookOf(snap), checks = [], turns = snap.turns || [], sent = typeof snap.sent === 'string' ? snap.sent : ''
  const see = (label, problems) => checks.push({label, problems: [problems].flat().filter(Boolean)})
  // 공통 기준: 말마다 끝났는지(앞 말의 실패를 뒤 말의 성공이 덮지 않게), 일 수, 문서 수, 파일 열림, 견본·빈칸
  see('끝남', [snap.error && `멈춤: ${String(snap.error).split('\n')[0]}`,
    ...turns.flatMap((turn, i) => turn.states.filter(w => w.state !== 'done').map(w => `${i + 1}번째 말 뒤 ${w.title}이 끝나지 못함: ${w.state}`)),
    ...(turns.length < task.say.length && !snap.error ? [`말 ${task.say.length}번 중 ${turns.length}번만 기록됨`] : [])])
  if (task.works !== undefined) see('일 수', (snap.works || []).length !== task.works && `일이 ${task.works}개여야 하는데 ${(snap.works || []).length}개`)
  // 문서 수: 마지막에 files, 고치기 전 첫 말 뒤에 firstFiles(정한 과제만. 상담처럼 둘째 말에서 처음 문서를 부탁하는 과제가 있다)
  const short = (texts, files) => Object.entries(files || {}).filter(([kind, count]) => Object.keys(texts).filter(n => n.endsWith('.' + kind)).length < count)
  see('문서 수', [...(task.firstFiles ? short(turns[0]?.texts || {}, task.firstFiles).map(([kind, count]) => `첫 말 뒤 ${kind} 문서가 ${count}개보다 적음`) : []), ...short(look.texts, task.files).map(([kind, count]) => `${kind} 문서가 ${count}개보다 적음`)])
  see('파일 열림', Object.entries(snap.unreadable || {}).map(([doc, why]) => `열리지 않음: ${doc} (${why})`))
  see('견본·빈칸 없음', Object.entries(look.texts).filter(([, t]) => PLACEHOLDER.test(t)).map(([doc, t]) => `${doc}에 채우지 않은 자리: ${t.match(PLACEHOLDER)[0]}`))
  if (snap.protect) {
    const left = [look.all, ...turns.flatMap(t => [t.answer || '', ...Object.values(t.texts || {})])].flatMap(text => leftover(text, sourceOf(task))) // 말마다의 문서와 답까지
    see('가명이 남지 않음', left.length && `가명이 남음: ${[...new Set(left)].slice(0, 3).join(', ')}`)
    // 전화번호는 하이픈·띄어 쓰기·점을 바꿔 보낼 수 있어 숫자 사이의 그것만 빼고 견준다([학생1][학생2]처럼 다른 글을 사이에 둔 숫자는 잇지 않는다)
    const joined = sent.replace(/(?<=\d)[\s.-]+(?=\d)/g, ''), out = task.people.filter(who => sent.includes(who) || /^\d+(?:-\d+)+$/.test(who) && joined.includes(who.replace(/-/g, '')))
    see('실명이 나가지 않음', !sent.trim() ? '보낸 기록이 없어 개인정보를 확인할 수 없음' : out.length && `밖으로 나감: ${out.slice(0, 5).join(', ')}${out.length > 5 ? ` 외 ${out.length - 5}` : ''}`)
  }
  // 과제마다의 기준: 검사 하나에 문제 하나
  if (task.first) { const at = lookOf(snap, turns[0]?.texts || {}, turns[0]?.answer || ''); for (const [where, text] of task.first) see('있어야 할 것', !found(at, where, text) && `처음 ${where}에 없음: ${text}`) }
  for (const [where, want] of task.want) {
    const text = typeof want === 'function' ? want(look) : want
    see('있어야 할 것', !found(look, where, text) && `${where || '문서'}에 없음: ${text}`)
  }
  for (const entry of task.never) {
    const [where, text] = entry instanceof RegExp ? ['', entry] : entry, left = pick(look, where).filter(([, t]) => text.test(t))
    see('없어야 할 것', left.length && `${left.map(([doc]) => doc).join(', ')}에 남음: ${left[0][1].match(text)[0]}`)
  }
  if (task.check) { let out; try { out = task.check(look) } catch (error) { out = [`채점 오류: ${error.message}`] } see('맞는 답', out) }
  // 스킬 과제는 AI가 그 스킬을 읽었는지도 적는다. 떨어뜨리지는 않는다(결과가 맞으면 된 것이고, 안 읽어서 틀렸는지 가리는 데 쓴다)
  const skill = task.skill ? {skill: task.skill, read: (snap.used || []).some(u => u.skill?.split('/').at(-1) === task.skill)} : {}
  const problems = checks.flatMap(c => c.problems), quality = checks.filter(c => !PRIVACY.has(c.label))
  return {name: snap.name, ...skill, round: snap.round, protect: snap.protect, seconds: snap.seconds, pass: !problems.length, checks: checks.length, passed: checks.filter(c => !c.problems.length).length,
    quality: {checks: quality.length, passed: quality.filter(c => !c.problems.length).length, problems: quality.flatMap(c => c.problems)}, problems}
}

// 회차가 다 있고 모두 붙었는가(종료 코드, 견주기가 함께 쓴다)
export const allPassed = (results, plan = {}) => results.length > 0 && summarize(results, plan).rows.every(r => r.all)
// 과제마다 몇 번 중 몇 번 붙었는지, 정한 횟수를 모두 돌려 모두 붙었는지(pass^k)를 표로 낸다. 기록이 빠진 회차는 떨어진 것으로 센다.
export function summarize(results, {times, names} = {}) {
  const by = new Map((names || []).map(n => [n, []]))
  for (const r of results) by.set(r.name, [...(by.get(r.name) || []), r])
  const k = times ?? Math.max(0, ...results.map(r => Number.isSafeInteger(r.round) ? r.round : 0))
  const rows = [...by].map(([name, records]) => {
    const rounds = new Map(), errors = []
    if (names && !names.includes(name)) errors.push('계획에 없는 과제')
    for (const r of records) {
      if (!Number.isSafeInteger(r.round) || r.round < 1 || r.round > k) errors.push(`잘못된 회차: ${r.round}`)
      else if (rounds.has(r.round)) errors.push(`중복 회차: ${r.round}`)
      else rounds.set(r.round, r)
    }
    const runs = [...rounds.values()], ok = runs.filter(r => r.pass).length
    return {name, runs: runs.length, missing: k - runs.length, ok, all: !errors.length && k > 0 && ok === k,
      seconds: runs.length ? Math.round(runs.reduce((a, r) => a + (r.seconds || 0), 0) / runs.length) : 0,
      problems: [...new Set([...errors, ...runs.flatMap(r => r.problems)])], skill: runs[0]?.skill, read: runs.filter(r => r.read).length}
  })
  const total = rows.length * k, ok = rows.reduce((sum, r) => sum + r.ok, 0)
  const lines = [`# 평가 결과`, '', `과제 ${rows.length}개 × ${k}번. 한 번씩 본 합격률 ${total ? Math.round(100 * ok / total) : 0}% (${ok}/${total}). ${k}번 모두 붙은 과제 ${rows.filter(r => r.all).length}/${rows.length}개 (pass^${k}). 한 번이라도 붙은 과제 ${rows.filter(r => r.ok).length}/${rows.length}개.${rows.some(r => r.missing) ? ` 기록이 빠진 회차 ${rows.reduce((a, r) => a + r.missing, 0)}번(떨어진 것으로 셈).` : ''}`, '',
    '| 과제 | 붙은 횟수 | 모두 붙음 | 평균 시간 | 걸린 것 |', '|---|---|---|---|---|',
    ...rows.map(r => `| ${r.name}${r.skill ? ` (${r.skill}, 스킬 읽음 ${r.read}/${r.runs})` : ''} | ${r.ok}/${k}${r.missing ? ` (기록 ${r.missing}번 없음)` : ''} | ${r.all ? '예' : '아니오'} | ${r.seconds}초 | ${r.problems.slice(0, 4).join('<br>').replace(/\|/g, '\\|') || ''}${r.problems.length > 4 ? `<br>외 ${r.problems.length - 4}가지` : ''} |`)]
  return {rows, text: lines.join('\n')}
}
