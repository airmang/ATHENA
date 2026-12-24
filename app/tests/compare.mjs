// 이름 바꾸기를 켠 결과와 끈 결과를 견준다. 같은 과제를 eval.mjs로 두 번(평소대로 한 번, SCHOOL_PROTECT=off로 한 번) 돌린 두 결과 폴더를 준다.
// node app/tests/compare.mjs <켠 결과 폴더> <끈 결과 폴더>
// 같은 검사에서 켰을 때만 걸린 문제가 이름을 바꿔 보내서 잃은 것이다. 실제 AI는 돌릴 때마다 달라, 세 번 중 몇 번인지로 본다.
import fs from 'node:fs'
import path from 'node:path'

const [on, off] = process.argv.slice(2)
if (!on || !off) throw new Error('켠 결과 폴더와 끈 결과 폴더를 주세요.')
const read = root => { try { const {plan, results} = JSON.parse(fs.readFileSync(path.join(root, '채점.json'), 'utf8')); return Object.assign(results, {times: plan.times || 1}) } catch { throw new Error(`${root}에 채점.json이 없습니다. node app/tests/eval.mjs --grade ${root} 로 먼저 채점하세요.`) } }
const A = read(on), B = read(off)
if (A.some(r => !r.protect) || B.some(r => r.protect)) throw new Error('앞 폴더는 이름 바꾸기를 켠 결과, 뒤 폴더는 끈 결과여야 합니다.')
// 개인정보 검사는 켰을 때만 있으므로 견줄 때는 품질 검사(quality)만 센다. 같은 검사인지는 찾는 글로 본다(문서 이름은 돌릴 때마다 다름).
const check = p => p.replace(/^.*에 남음: /, '남음: ').replace(/\d+(?:\.\d+)?/g, '#') // 관측값(101점, 102점)이 달라도 같은 검사로 본다
const names = [...new Set(A.map(r => r.name))].filter(n => B.some(r => r.name === n)), rows = [], only = []
for (const name of names) {
  const a = A.filter(r => r.name === name), b = B.filter(r => r.name === name), sum = (runs, k) => runs.reduce((s, r) => s + r.quality[k], 0)
  const privacy = a.reduce((s, r) => s + r.problems.length - r.quality.problems.length, 0)
  rows.push(`| ${name} | ${a.filter(r => !r.quality.problems.length).length}/${A.times} | ${b.filter(r => !r.quality.problems.length).length}/${B.times} | ${sum(a, 'passed')}/${sum(a, 'checks')} | ${sum(b, 'passed')}/${sum(b, 'checks')} | ${privacy} |`)
  // 켰을 때 걸린 횟수가 껐을 때보다 많은 검사
  const count = runs => runs.flatMap(r => [...new Set(r.quality.problems.map(check))]).reduce((m, p) => m.set(p, (m.get(p) || 0) + 1), new Map()), on = count(a), off = count(b)
  for (const [p, n] of on) if (n / A.times > (off.get(p) || 0) / B.times) only.push(`- ${name}: ${p} (켬 ${n}/${A.times}번, 끔 ${off.get(p) || 0}/${B.times}번)`) // 횟수가 달라도 비율로 견준다
}
if (!rows.length) throw new Error('두 폴더에 함께 있는 과제가 없습니다.')
const text = ['| 과제 | 켬: 품질 합격 | 끔: 품질 합격 | 켬: 통과한 품질 검사 | 끔: 통과한 품질 검사 | 켬: 가명이 남거나 이름이 나간 곳 |', '|---|---|---|---|---|---|', ...rows, '', '## 켰을 때 더 자주 걸린 것', ...(only.length ? only : ['없음'])].join('\n')
fs.writeFileSync(path.join(on, '비교.md'), text)
console.log(text)
