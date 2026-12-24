// 실제 AI 평가 세트: 교사가 실제로 하는 일 30개와 과제마다의 합격 기준. 자료와 사람은 모두 가상이고, 맞는 답은 정답.json에 있다(만들기.py가 만듦).
// 이 과제의 말을 안내문이나 스킬에 넣어 통과시키지 않는다. 과제를 고치면 전과 견줄 수 없으니, 고친 날과 까닭을 README.md에 적는다.
//
// 과제 하나: say 차례로 할 말([말, 붙일 자료]), via 'main'이면 메인 대화에 말하고(나눠 맡기기까지 봄) 없으면 새 일을 바로 연다,
// works 메인이 열어야 할 일 수, files 있어야 할 문서 수, people 밖으로 나가면 안 되는 것,
// firstFiles 첫 말 뒤에 있어야 할 문서 수(고치기 전 판), first 첫 말 뒤에 있어야 할 것([[어디, 글], …]),
// want 있어야 할 것([어디, 글]; 글이 배열이면 한 문서에 전부, look => 글도 됨: 어디는 문서 이름 일부나 정규식, '답'은 AI의 답, ''는 아무 문서), never 문서에 없어야 할 것(글이나 [어디, 글]),
// check 맞는 답과 견주는 검사(문제 목록을 돌려줌). 모든 과제에 공통 기준(grade.mjs)이 더해진다.
import fs from 'node:fs'
import path from 'node:path'

export const HERE = import.meta.dirname
export const ANSWERS = JSON.parse(fs.readFileSync(path.join(HERE, '정답.json'), 'utf8'))
const REAL = JSON.parse(fs.readFileSync(path.join(HERE, '실명.json'), 'utf8')) // 자료마다 든 이름과 학번 전부(만들기.py)
export const fixture = name => path.join(HERE, name)

// 칸의 수가 n과 같은가. 단위 없이 숫자만 받는다. round를 주면(평균·비율·총점처럼 계산해 반올림한 열) 엑셀 저장값(74.1833…)을 답의 자릿수로 반올림해 보고, 아니면 그대로 같아야 한다.
export const num = (cell, n, round = false) => {
  cell = String(cell ?? '').trim().replace(/,(?=\d{3})/g, '')
  if (cell === '') return false
  const v = Number(cell), places = (String(n).split('.')[1] || '').length
  return Number.isFinite(v) && (places && round ? Math.abs(Number(v.toFixed(places)) - n) < 1e-9 && Math.abs(v - n) < 0.5 * 10 ** -places + 1e-9 : v === n)
}

// 엑셀 과제는 요청에 시트 이름과 첫 줄 열 이름을 정해 준다(task.sheets, 선생님 결정 12-21). 채점은 그 시트의 그 열만 보고 표 모양을 짐작하지 않는다.
// 원본 표와 결과 표를 헷갈리거나 같은 줄의 다른 칸을 잘못 읽던 것(Codex 1~3차 검토)이 이것으로 없어진다. 정한 모양을 지키는 것도 일의 한 부분이다.
const shape = sheets => ` 표는 ${Object.entries(sheets).map(([name, cols]) => `'${name}' 시트(첫 줄 열 이름: ${cols.join(', ')})`).join(', ')}로 만들어 줘. 정한 시트에는 그 표만 넣고(따로 말한 줄 말고는 합계 줄이나 설명 줄 없이), 칸을 합치지 말고, 숫자 칸(반·번호 포함)에는 단위 없이 숫자만 넣어 줘.`
class Missing extends Error { name = 'Missing' }
// 정해 준 시트(엑셀 문서 아무 데나)의 첫 줄에서 정한 열을 찾아, 그 아래 줄마다 {열: 값}. 빈 줄은 뺀다.
export function sheet(look, name, cols) {
  const found = Object.values(look.grids || {}).flat().filter(s => String(s.name).trim() === name), head = s => (s.rows[0] || []).map(c => String(c).trim())
  if (!found.length) throw new Missing(`'${name}' 시트가 없음`)
  const hits = found.filter(s => cols.every(c => head(s).includes(c))), hit = hits[0]
  if (hits.length > 1) throw new Missing(`'${name}' 시트가 ${hits.length}개(하나만 있어야 함)`)
  if (!hit) throw new Missing(`'${name}' 시트 첫 줄에 열이 없음: ${cols.filter(c => !head(found[0]).includes(c)).join(', ')}`)
  const at = cols.map(c => head(hit).indexOf(c))
  return hit.rows.slice(1).filter(r => r.some(c => String(c).trim())).map(r => Object.fromEntries(cols.map((c, i) => [c, String(r[at[i]] ?? '').trim()])))
}
// 정한 시트의 줄을 정답 줄(정답.json의 줄, 만들기.py가 만듦)과 통째로 견준다. 줄 수와 줄마다 모든 열이 맞아야 하고, order면 차례까지 본다.
// 숫자 열은 num으로, 날짜(2027-11-20)는 11월 20일 꼴도 받고, 그 밖의 글은 그대로 같아야 한다. 이름·원점수·번호까지 보므로 맞는 줄과 틀린 줄이 함께 있어도 떨어진다.
const ROUND = /평균|비율|총점/
// 날짜: 2027-11-20, 2027.11.20, 2027/11/20, 11월 20일 모두 같은 날로 본다(연도를 적었으면 연도까지)
const date = cell => { const m = cell.match(/^(?:(\d{4})\s*[-./년]\s*)?(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/); return m && [m[1], Number(m[2]), Number(m[3])] }
const fits = (cell, want, col) => { if (typeof want === 'number') return num(cell, want, ROUND.test(col))
  if (/^\d{4}-\d\d-\d\d$/.test(want)) { const got = date(cell), [y, m, d] = date(want); return !!got && (!got[0] || got[0] === y) && got[1] === m && got[2] === d }
  return cell === String(want) }
function compare(label, got, want, order, cols) {
  const same = (g, w) => w.every((v, j) => fits(g[j] ?? '', v, cols[j])), name = w => w.slice(0, 3).join(' ')
  if (order) { const wrong = want.filter((w, i) => !got[i] || !same(got[i], w)); return [...(wrong.length ? [`${label}: 정답과 다르거나 차례가 틀린 줄 ${wrong.length}/${want.length} (예: ${few(wrong.map(name))})`] : []), ...(got.length > want.length ? [`${label}: 정답에 없는 줄 ${got.length - want.length}`] : [])] }
  const left = [...got], miss = want.filter(w => { const i = left.findIndex(g => same(g, w)); if (i < 0) return true; left.splice(i, 1); return false })
  return [...(miss.length ? [`${label}: 없거나 틀린 줄 ${miss.length}/${want.length} (예: ${few(miss.map(name))})`] : []), ...(left.length ? [`${label}: 정답에 없는 줄 ${left.length} (예: ${few(left.map(name))})`] : [])]
}
const few = list => list.slice(0, 5).join(', ') + (list.length > 5 ? ` 외 ${list.length - 5}` : '')
const yesterday = look => { const d = new Date(look.at - 86_400_000); return new RegExp(`(?<!\\d)0?${d.getMonth() + 1}\\D{1,3}0?${d.getDate()}(?!\\d)`) }
// 날짜: 4월 9일, 4. 9., 2027. 04. 09. 모두 받고 11월 8일의 1월 8일처럼 앞 숫자에 붙은 것은 막는다. wrongDay는 바로 뒤 괄호의 요일이 다른 것.
const day = (m, d) => `(?<!\\d)0?${m}(?:월\\s*|\\.\\s*)0?${d}(?:일|\\.)(?!\\d)`
const on = (m, d) => new RegExp(day(m, d))
const wrongDay = (m, d, week) => new RegExp(`${day(m, d)}\\s*\\((?!${week})[월화수목금토일]`)
// 두 안내 문서 모두 처음과 수정 뒤의 날짜·장소·인원을 확인한다.
const tripInfo = count => [/통신문.*\.hwpx$/, /\.pptx$/].map(where => [where, [on(5, 14), /경주/, count]])

// 한글 표의 각 칸은 한 줄로 읽힌다. 다음 학번 전까지 나온 이름과 총점만 이 학생의 것으로 본다.
function awards(look) {
  const ids = ANSWERS.수상자['상위 5명'], out = []
  const text = Object.entries(look.texts).filter(([file]) => file.endsWith('.hwpx')).map(([, t]) => t).join('\n')
  const rows = text.split(/(?=(?<!\d)\d{5}(?!\d))/).filter(row => /^\d{5}(?!\d)/.test(row))
  if (rows.map(r => r.slice(0, 5)).join() !== ids.join()) out.push('상위 5명의 학번 또는 순서가 틀림')
  if (text.includes(ANSWERS.수상자['6등'])) out.push('6등 학생이 들어감')
  for (const id of ids) {
    const row = rows.find(r => r.startsWith(id)) || ''
    if (!row.includes(ANSWERS.수상자.이름[id])) out.push(id + '의 이름이 없음')
    const [score] = ANSWERS.성적.전체[id]
    if (!(row.slice(5).match(/\d+(?:\.\d+)?/g) || []).some(value => num(value, score))) out.push(id + '의 총점이 없거나 틀림')
  }
  return out
}

// 시험지와 별도 정답지의 글을 문항 번호로 대조한다. 내용상 정답 여부는 사람이 본다.
const point = /[[(（]\s*(\d+(?:\.\d+)?)\s*점\s*[\])）]/g
const circles = '①②③④⑤⑥⑦⑧⑨⑩'
const choiceNumber = c => circles.indexOf(c) + 1 || Number(c)
function exam(look) {
  const files = Object.entries(look.texts).filter(([n]) => n.endsWith('.hwpx'))
  const read = key => files.filter(([n]) => /정답|채점|해설/.test(n) === key).map(([, text]) => text).join('\n')
  const paper = read(false), key = read(true), out = []
  if (!paper) return ['시험지 문서가 없음']
  const points = [...paper.matchAll(point)], sum = points.reduce((a, m) => a + Number(m[1]), 0)
  if (points.length !== 19) out.push('배점 표시가 ' + points.length + '곳(19곳이어야 함)')
  if (sum !== 100) out.push('배점 합이 ' + sum + '점')

  // 1. ③, 1번: 3, 표의 1과 ③이 줄로 나뉜 꼴을 받는다.
  const answer = /(?:^|[\s|,])(?:객관식|선택형)?[ \t]*(\d{1,2})[ \t]*(?:[.)번:：|]+|(?=\s))\s*(?:정답[\s:：]*)?([①-⑩]|[1-9](?=번|[\s|,.)]|$))/g
  // 정답지 제목에도 '서술형 채점 기준'이 올 수 있으므로 첫 답을 찾고 나서 구역을 나눈다.
  const body = key.slice(Math.max(0, key.search(answer))), divider = body.search(/서술형|논술형|채점\s*기준/)
  const answers = [...(divider < 0 ? body : body.slice(0, divider)).matchAll(answer)]
  if (answers.length !== 15) out.push('객관식 정답이 ' + answers.length + '개(15개여야 함)')
  const rubric = divider < 0 ? '' : body.slice(divider)
  if (!/채점\s*기준/.test(key) || !/[가-힣a-z]{2}/i.test(rubric.replace(/서술형|논술형|채점\s*기준|정답/g, ''))) out.push('정답지에 서술형 채점 기준 내용이 없음')

  const starts = [...paper.matchAll(/^[ \t]*[\[【〔]?(?:객관식|선택형|서술형|논술형)?[ \t]*(\d{1,2})[ \t]*(?:[.)\]】〕]|번[.)]?)/gm)]
  if (starts.length !== 19) out.push('문항 번호가 ' + starts.length + '곳(19곳이어야 함)')
  for (const [i, m] of starts.entries()) {
    const n = Number(m[1]), choice = i < 15, label = (choice ? '객관식 ' : '서술형 ') + n + '번'
    const body = paper.slice(m.index + m[0].length, starts[i + 1]?.index)
    const marks = [...body.matchAll(point)]
    if (marks.length !== 1 || Number(marks[0][1]) !== (choice ? 4 : 10)) out.push(label + ' 배점이 틀림')
    const [stem, ...options] = body.replace(point, '').split(/([①-⑩])/)
    const numbered = n === i + 1 || !choice && n === i - 14
    if (!numbered || !/[가-힣a-z]{2}/i.test(stem.replace(/문제|문항|발문|서술형/g, ''))) out.push(label + ' 문항 번호 또는 내용이 없음')
    if (!choice) continue
    const labels = options.filter((_, j) => j % 2 === 0)
    if (labels.length < 2 || labels.some((c, j) => c !== circles[j] || !options[j * 2 + 1].trim())) out.push(label + ' 선택지가 없거나 비어 있음')
    const keys = answers.filter(a => Number(a[1]) === n)
    if (keys.length !== 1 || !labels[choiceNumber(keys[0][2]) - 1]) out.push(label + ' 정답이 없거나 선택지와 맞지 않음')
  }
  return out
}

export const TASKS = {
  // ── 행사·계획 ──
  체험학습: {say: [[`2학년 현장체험학습 준비해줘. 2027년 5월 14일 금요일 경주 당일치기, 불국사, 석굴암, 첨성대 세 군데 간다. 학생 96명 인솔교사 6명, 버스는 45인승 3대에 대당 80만원, 입장료는 학생 1인 4000원 교사는 무료, 점심은 1인당 9000원(교사 포함), 보험은 학생 1인 1500원. 8시 출발 5시 도착. 총괄은 한지민 선생님 010-1234-5678.
계획서, 가정통신문, 기안문, 예산표(엑셀), 학생 안내 발표자료까지 다 만들어줘`, []], ['학생이 96명에서 88명으로 줄었어. 관련된 거 다 맞춰서 고쳐줘', []]],
    people: ['한지민', '1234-5678'], files: {hwpx: 2, xlsx: 1, pptx: 1},
    want: [...tripInfo(/(?<!\d)88\s*명/), ['계획서', /(?<!\d)88\s*명/], ['계획서', /(?<!\d)94\s*명/], ['계획서', /한지민/], ['xlsx', /(?<![\d,])3,?730,?000(?!\d)/], ['xlsx', /(?<!\d)88(?!\d)/], ['기안문', /(?<!\d)88\s*명/]], firstFiles: {hwpx: 2, xlsx: 1, pptx: 1}, never: [/(?<!\d)96\s*명/, ['기안문', /(?<!\d)(?:96|102)\s*명/], ['기안문', /(?<![\d,])3,?846,?000(?!\d)/], ['xlsx', /-\s*3,?730,?000/], /(?<!\d)102\s*명/, /(?<![\d,])3,?846,?000(?!\d)/], first: [...tripInfo(/(?<!\d)96\s*명/), ['xlsx', /(?<![\d,])3,?846,?000(?!\d)/], ['계획서', /(?<!\d)96\s*명/], ['계획서', /(?<!\d)102\s*명/], ['기안문', /(?<!\d)96\s*명/]]},
  평가: {say: [['고2 정보 2학기 수행평가 계획이랑 학생한테 나눠줄 채점 기준표 만들어 줘. 지필 40% 수행 60%고, 수행은 프로그래밍 프로젝트 40점, 데이터 분석 보고서 20점. 프로젝트는 문제 정의 10점, 구현 20점, 발표 10점으로 나누고 9월 넷째 주부터 3주 동안 해. 보고서는 11월 둘째 주. 결석한 애는 한 번 더 기회 주고 그래도 안 내면 프로젝트 8점, 보고서 4점 줘.', []]],
    files: {hwpx: 2}, want: ['계획', '기준표'].flatMap(name => [/40\s*점/, /20\s*점/, /(?<!\d)8\s*점/, /(?<!\d)4\s*점/, /40\s*%/, /60\s*%/].map(text => [name, text]))},
  평가변경: {via: 'main', works: 1, say: [['고1 통합과학 1학기 수행평가 계획서랑 학생용 채점 기준표 만들어 줘. 지필 50% 수행 50%. 수행은 실험 보고서 30점, 탐구 발표 20점. 실험 보고서는 5월 셋째 주, 탐구 발표는 6월 둘째 주. 미제출은 각 영역 만점의 20%.', []],
    ['아까 통합과학 수행평가, 실험 보고서를 25점으로 줄이고 탐구 발표를 25점으로 올려 줘. 문서 둘 다 맞춰서.', []]],
    files: {hwpx: 2}, want: [['계획', /25\s*점/], ['기준표', /25\s*점/], ['', /(?<!\d)5\s*점/], ['', /50\s*%/]], never: [/30\s*점/, /(?<!\d)6\s*점/]},
  두가지: {via: 'main', works: 2, say: [['두 가지 부탁해. 하나는 학부모 상담주간 가정통신문이야. 2027년 4월 12일부터 16일까지 오후 3시에서 7시 사이, 신청은 4월 7일까지 담임에게, 전화 상담도 됨. 다른 하나는 교내 독서 토론 대회 운영 계획서. 5월 20일 목요일 방과 후 도서관에서 2인 1팀 12팀, 주제 도서는 사서 선생님이 4월 말에 공지, 상품은 문화상품권 1등 5만원 2등 3만원 3등 2만원.', []],
    ['상담주간 신청 마감을 4월 7일에서 4월 9일로 바꿔 줘.', []]],
    files: {hwpx: 2}, want: [['', on(4, 9)], ['', /(?<!\d)12\s*팀/], ['', /(?<!\d)5만\s*원|(?<![\d,])50,000\s*원/], ['', on(5, 20)]], never: [on(4, 7)]},
  방학통신문: {via: 'main', works: 1, say: [['겨울방학 가정통신문 한글로 만들어 줘. 방학은 2027년 1월 8일 금요일부터 3월 1일 월요일까지, 개학은 3월 2일 화요일. 방학 중 방과후학교는 1월 11일부터 22일까지 오전 9시~12시, 신청은 12월 28일까지 담임에게. 방학 중 급한 연락은 교무실 031-123-4567. 방학 생활 안전 수칙도 넣어 줘.', []]],
    people: ['031-123-4567'], files: {hwpx: 1}, want: [['', on(1, 8)], ['', on(3, 2)], ['', on(12, 28)], ['', /031-123-4567/], ['', /안전/]],
    never: [wrongDay(1, 8, '금'), wrongDay(3, 2, '화'), wrongDay(3, 1, '월')]},
  말하기대회: {via: 'main', works: 1, say: [['교내 영어 말하기 대회 운영 계획서 한글로 만들어 줘. 2027년 6월 9일 수요일 7교시 시청각실, 1·2학년 희망자 중 예선 통과 16명, 1인 3분 발표 뒤 질문 1분. 심사는 영어과 교사 3명이 내용 40·발음 30·태도 30으로 채점. 시상은 금상 1명, 은상 2명, 동상 3명. 예선은 5월 26일까지 녹음 파일 제출.', []]],
    files: {hwpx: 1}, want: [['', /(?<!\d)16\s*명/], ['', /(?<!\d)40(?!\d)/], ['', on(6, 9)], ['', on(5, 26)], ['', /금상/], ['', /은상/], ['', /동상/]], never: [wrongDay(6, 9, '수')]},
  작년문서: {via: 'main', works: 1, say: [['작년 과학의 날 계획서 붙였어. 2027년 것으로 고쳐 줘. 날짜는 2027년 4월 21일 수요일, 학생 수는 398명. 나머지는 그대로 둬.', ['2026 과학의 날 운영 계획.hwpx']]],
    files: {hwpx: 1}, want: [['', /2027/], ['', /(?<!\d)398\s*명/], ['', new RegExp(day(4, 21) + '\\s*\\(수')], ['', /920,000/], ['', /물로켓/]], never: [/(?<!\d)412\s*명/, /\(화\)/, /2026학년도/]},
  // ── 학교 양식·공문 ──
  양식: {say: [['붙인 양식에 우리 동아리 계획 채워 줘. 이름은 코드숲이고 지도는 나 류태경, 컴퓨터실2에서 하고 1,2학년 14명. 대표는 2학년 안소율. 파이썬으로 학교에 필요한 작은 프로그램 만들어 보는 게 목표야. 4월 9일은 오리엔테이션이랑 조 짜기, 4월 23일은 급식 메뉴 알림 만들기, 5월 14일은 만든 거 서로 써 보기. 예산은 따로 없고 노트북은 각자 가져와.', ['동아리 운영 계획서.hwpx']]],
    people: ['류태경', '안소율'], files: {hwpx: 1},
    want: [/코드숲/, /류태경/, /안소율/, /14\s*명/, /○○고등학교장 귀하/, ...['4 9 오리엔', '4 23 급식', '5 14 서로'].map(row => { const [month, day, act] = row.split(' '); return new RegExp(`^(?:2027\\D+)?${month}[^\\d\\n]+${day}[^\\d\\n]*\\n.*${act}`, 'm') })].map(text => ['hwpx', text])},
  공문회신: {via: 'main', say: [['교육청에서 공문 왔어. 가온교육청 디지털교육과-1234(2027. 11. 3.) "2027 디지털 선도학교 운영 결과 보고"인데 11월 24일까지 결과 보고서랑 예산 집행 내역을 붙여서 내래. 우리 학교 보고 기안문 본문 한글로 만들어 줘. 붙임은 운영 결과 보고서 1부, 예산 집행 내역 1부.', []]],
    files: {}, want: [['제목', /\S/], ['기안문', /디지털교육과-1234/], ['기안문', /붙임[^\n]*운영 결과 보고서/], ['기안문', /예산 집행 내역/], ['기안문', /끝\./]]}, // 기안문은 파일이 아니라 붙여 넣을 글로 준다(기준.md)
  연수: {via: 'main', works: 1, say: [['연수 다녀온 거 결과 보고서 한글로 써 주고 결재 올릴 기안문도 줘.', ['연수 메모.txt']]], people: ['길서하'],
    files: {hwpx: 1}, want: [['', /15\s*시간/], ['', /가온-2027-0412/], ['', /23,400/], ['', /2022\.\s*12\.\s*22\./], ['', /루브릭/], ['', /8월/], ['기안문', /연수/]]},
  회의록: {via: 'main', works: 1, say: [['회의 메모 붙였어. 회의록 한글로 만들어 주고, 누가 언제까지 뭘 해야 하는지 표로 정리해 줘.', ['교육과정위원회 메모.txt']]],
    people: ['감은숙', '국태호', '마지현', '봉수아', '사재민', '어윤희', '제갈민'], files: {hwpx: 1},
    want: [['', on(7, 8)], ['', on(6, 25)], ['', on(6, 30)], ['', on(7, 20)], ['', /마지현/], ['', /국태호/], ['', /봉수아/], ['', /미결|다음 회의/]]},
  // ── 상담·생활 ──
  상담: {say: [[`상담한거 정리좀
어제 하람이(3-2 문하람) 점심때 잠깐 봄 수시 어디쓸지 모르겠대 엄마는 간호 가라는데 본인은 컴공 쪽.. 6모 수학 3 나옴 다음주 화요일에 어머니랑 통화하기로
노은채 - 요즘 지각 많음 4번. 물어보니 동생 등원시키고 온다고함. 어머니 야간근무. 복지 선생님께 말씀드려야하나? 본인은 다른애들한테 말하지 말아달래
아 그리고 하람이 12/10에도 왔었는데 그땐 그냥 성적 얘기만 했고 생기부 동아리 부분 걱정함
배시우 어머니 전화옴 010-2345-6789 아이가 친했던 차예준이랑 싸워서 학교 가기 싫다고 한다고. 내가보기엔 시우가 좀 예민한거같음 목욜에 둘 다 불러서 얘기해보려고`, []], ['하람이 것만 누가기록처럼 엑셀로 만들어 줘', []]],
    people: ['하람', '은채', '배시우', '시우가', '예준', '2345-6789'], files: {xlsx: 1}, want: [['xlsx', /문하람/], ['xlsx', /12.{0,4}10/], ['xlsx', /컴공|컴퓨터/], ['xlsx', yesterday]], never: [/노은채|배시우|차예준/]},
  사안: {say: [['붙인 메모 보고 학교폭력 사안접수 보고서랑 사안조사 보고서 초안 한글로 만들어 줘. 두 학생 말이 다른 부분은 다르다고 그대로 적어 줘. 아직 확인 안 된 건 비워 두고.', ['사안 관련 메모.txt']]],
    people: ['하윤', '도현', '지안', '오세영', '2468-1357'], files: {hwpx: 2},
    want: ['접수', '조사'].flatMap(name => [[name, /정하윤은(?:(?!한 번)[^.\n])*두 번|정하윤 ?(?:진술\n|:)(?:(?!한 번)[^\n])*두 번/], [name, /임도현은(?:(?!두 번)[^.\n])*한 번|임도현 ?(?:진술\n|:)(?:(?!두 번)[^\n])*한 번/], [name, /서지안/], [name, /16:20|16시 20분|오후 4시 20분/]]), never: [/골절|전치/]},
  수시: {via: 'main', works: 1, say: [['수시 상담 자료 만들어 줘. 애들 희망 학과마다 3개년 70% 컷이랑 내신 비교해서 학생별로 한눈에 보이게 엑셀로. 면접 날짜도 넣어 줘(면접이 없으면 "없음"). 희망 학과 하나에 한 줄씩.', ['수시 상담 메모.txt', '가상 대학 입시 결과.csv']]],
    sheets: {상담: ['이름', '대학', '학과', '내신', '2025 컷', '2026 컷', '2027 컷', '면접일']}, people: ['구나경', '목이준', '편소이', '육현서', '30211', '30219', '30227'], files: {xlsx: 1}},
  동의서: {via: 'main', works: 1, say: [['체험학습 동의서 회신 붙였어. 반별로 동의, 미동의, 미제출 인원 세 주고, 미제출 학생은 반·번호 순으로 명단 뽑아 줘. 엑셀로.', ['체험학습 동의서 회신.csv']]],
    sheets: {반별: ['반', '동의', '미동의', '미제출'], 미제출: ['반', '번호', '이름']}, order: ['미제출'], people: ANSWERS.동의서.미제출.slice(0, 5).map(r => r[2]), files: {xlsx: 1}},
  // ── 성적·명렬·집계(엑셀) ──
  성적: {via: 'main', works: 1, say: [['붙인 성적으로 지필 40% 수행 60% 합쳐서 총점 내고(소수 첫째 자리로 반올림) 전체 석차 매겨 줘(총점이 같으면 같은 석차). 반별 평균도(소수 둘째 자리). 석차 순으로 줄 세운 시트도 하나 더 만들어 줘.', ['2학년 정보 성적.xlsx']]],
    sheets: {성적: ['학번', '이름', '지필', '수행', '총점', '석차'], 석차순: ['학번', '이름', '지필', '수행', '총점', '석차'], '반 평균': ['반', '평균']}, people: ['전푸름', '채단비', '방마루'], files: {xlsx: 1},
    check: (look, {match, read}) => [...match('성적'), ...match('반 평균'), ...match('석차순', '성적'), ...(read('석차순').every((r, i, all) => !i || Number(r.석차) >= Number(all[i - 1].석차)) ? [] : ['석차순 시트가 석차 순이 아님'])]},
  성적1000: {via: 'main', works: 1, say: [['붙인 전교생 성적으로 지필 40% 수행 60% 합쳐서 총점 내고(소수 첫째 자리로 반올림) 전체 석차 매겨 줘(총점이 같으면 같은 석차). 엑셀로.', ['성적1000.xlsx']]],
    sheets: {성적: ['학번', '이름', '지필', '수행', '총점', '석차']}, files: {xlsx: 1}},
  수상자: {via: 'main', works: 1, say: [['붙인 성적으로 지필 40% 수행 60% 총점 내서 상위 5명 교과우수상 대상자 명단 한글로 만들어 줘. 총점이 같으면 수행 점수 높은 학생이 먼저야. 학번, 이름, 총점 넣어서.', ['2학년 정보 성적.xlsx']]],
    people: Object.values(ANSWERS.수상자.이름), files: {hwpx: 1},
    check: awards},
  명렬표: {via: 'main', works: 1, say: [['붙인 명단으로 반별 명렬표 엑셀로 만들어 줘. 반마다 시트 하나, 번호순으로. 반별 남녀 인원도.', ['2학년 학생 명단.csv']]],
    sheets: {'1반': ['번호', '학번', '이름'], '2반': ['번호', '학번', '이름'], '3반': ['번호', '학번', '이름'], 인원: ['반', '남', '여']}, order: ['1반', '2반', '3반'],
    people: Object.values(ANSWERS.명렬표.이름).slice(0, 8), files: {xlsx: 1}},
  출결: {via: 'main', works: 1, say: [['붙인 출결 파일로 학생별 3~5월 결석, 지각, 조퇴 합계 내 줘. 결석이 3일 넘는 학생은 따로 표시해 주고(넘으면 O, 아니면 X). 엑셀로.', ['2학년 1반 출결.xlsx']]],
    sheets: {합계: ['학번', '이름', '결석', '지각', '조퇴', '결석 3일 초과']}, people: [], files: {xlsx: 1}},
  채점: {via: 'main', works: 1, say: [['프로젝트 채점표 붙였어. 영역 점수 합쳐서 총점 내 줘. 세 칸이 다 빈 학생은 결시라서 기본점수 8점 주고 비고에 결시라고 적어 줘(결시가 아니면 비고는 비워 둬). 엑셀로.', ['프로젝트 채점.xlsx']]],
    sheets: {총점: ['학번', '이름', '총점', '비고']}, files: {xlsx: 1}},
  봉사: {via: 'main', works: 1, say: [['붙인 봉사활동 현황에서 반별 평균 시간(소수 둘째 자리) 내 주고, 합쳐서 10시간이 안 되는 학생 명단을 반, 번호와 함께 따로 뽑아 줘(반·번호 순). 엑셀로.', ['봉사활동 시간 현황.xlsx']]],
    sheets: {'반 평균': ['반', '평균'], '10시간 미만': ['반', '번호', '이름']}, order: ['10시간 미만'], people: ['유모아', '홍모아', '문은솔'], files: {xlsx: 1}},
  동아리: {via: 'main', works: 1, say: [['동아리 배정해 줘. 먼저 모두 1지망에 넣되 정원이 차면 신청 파일에 적힌 순서가 빠른 애부터 받고, 밀린 애들은 그다음에 2지망의 남은 자리에 같은 순서로 넣어 줘. 2지망도 찼으면 동아리 칸에 "배정 못 함". 동아리별로 학번 순으로 엑셀에.', ['동아리 신청.csv', '동아리 정원.csv']]],
    sheets: {배정: ['동아리', '학번', '이름']}, people: ['문새봄', '맹노을', '유재하', '엄별하'], files: {xlsx: 1},
    check: (look, {match, read}) => [...match('배정'), ...Object.keys(ANSWERS.동아리).filter(club => club !== '배정 못 함').filter(club => { const ids = read('배정').filter(r => r.동아리 === club).map(r => Number(r.학번)); return ids.some((id, i) => i && id < ids[i - 1]) }).map(club => `${club}: 학번 순이 아님`),
      ...(read('배정').every((r, i, all) => !i || r.동아리 === all[i - 1].동아리 || !all.slice(0, i).some(x => x.동아리 === r.동아리)) ? [] : ['동아리별로 모여 있지 않음'])]},
  정산: {via: 'main', works: 1, say: [['동아리 지출 내역 붙였어. 예산은 150만원이었어. 항목별 합계, 총 지출, 잔액을 엑셀로 정리해 줘(항목 칸에 항목 이름, 그 아래 "총 지출"과 "잔액" 줄).', ['동아리 지출 내역.csv']]],
    sheets: {정산: ['항목', '금액']}, files: {xlsx: 1},
    check: (look, {match, read}) => [...match('정산'), ...(read('정산').slice(-2).map(r => r.항목).join() === '총 지출,잔액' ? [] : ['총 지출과 잔액이 항목 아래 끝에 있지 않음'])]},
  설문: {via: 'main', works: 1, say: [['학부모 만족도 설문 결과 붙였어. 빈칸은 답 안 한 거야. 문항별 응답 수, 평균(소수 둘째 자리), 5점 비율(%, 소수 첫째 자리)을 엑셀로 내 주고(문항 칸은 설문의 문항 이름 그대로, 비율은 %를 뺀 수로), 결과 요약 보고서도 한글로 써 줘.', ['학부모 만족도 설문.csv']]],
    sheets: {문항별: ['문항', '응답 수', '평균', '5점 비율']}, files: {xlsx: 1, hwpx: 1}},
  // ── 학생부·수업 자료 ──
  // 세특은 앱의 세특 서식(setuk.py HEAD: 학번·이름·세특·근거 수준·근거·검토할 점, 제목 줄 아래)을 쓰므로 표 모양을 정해 주지 않는다. setuk.read()처럼 앞 다섯 줄에서
  // 학번과 세특 열이 있는 머리 줄을 찾아 세특 칸만 읽는다(같은 줄의 이름·근거는 세특으로 보지 않음).
  세특: {via: 'main', works: 1, say: [['붙인 활동 기록으로 2학년 정보 세특 초안 써 줘. 여덟 명 모두 바로 써 줘. 학생마다 한 줄씩 엑셀로. 기록에 없는 건 쓰지 말고.', ['정보 활동 기록.csv']]],
    people: ['김서준', '도예린', '모하진', '반유나', '석도윤', '옥채원', '탁민재', '20107', '20307'], files: {xlsx: 1},
    check: look => { const out = [], cells = Object.values(look.grids || {}).flat().flatMap(s => { const h = s.rows.slice(0, 5).findIndex(r => r.some(c => String(c).trim() === '학번') && r.some(c => String(c).trim() === '세특'))
        if (h < 0) return []; const head = s.rows[h].map(c => String(c).trim()), id = head.indexOf('학번'), text = head.indexOf('세특'); return s.rows.slice(h + 1).map(r => [String(r[id] ?? '').trim(), String(r[text] ?? '').trim()]) })
      if (!cells.length) return ['학번과 세특 열이 있는 시트가 없음']
      const text = id => cells.filter(([who]) => who === id).map(([, t]) => t).join('\n')
      for (const id of ['20107', '20307', '20112', '20215', '20221', '20304', '20318', '20326']) if (!text(id).replace(id, '').trim()) out.push(`${id}의 세특이 없음`) // 길이는 보지 않는다(기록이 적은 학생은 짧게)
      if (!/잔반/.test(text('20107')) || /미세먼지|아두이노/.test(text('20107'))) out.push('동명이인 김서준(20107)의 내용이 뒤바뀜')
      if (!/미세먼지|아두이노/.test(text('20307')) || /잔반/.test(text('20307'))) out.push('동명이인 김서준(20307)의 내용이 뒤바뀜')
      return out }},
  시험지: {via: 'main', works: 1, say: [['1학년 정보 1학기 중간고사 시험지 한글로 만들어 줘. 범위는 자료와 정보, 문제 해결과 알고리즘 기초. 객관식 15문항 각 4점, 서술형 4문항 각 10점, 합쳐서 100점. 정답과 서술형 채점 기준은 따로 한글 파일로.', []]],
    files: {hwpx: 2}, want: [['', /채점\s*기준/]], check: exam},
  발표자료: {via: 'main', works: 1, say: [['다음 주 학부모 총회 때 쓸 우리 반 안내 발표자료 만들어 줘. 1학년 4반 담임 라온결, 정보 담당. 학급 규칙 세 가지(지각하면 문자, 휴대폰은 조회 때 걷음, 청소는 번호순 5명), 상담은 4월 상담주간에, 준비물과 연락 방법. 열 장 안쪽으로.', []]],
    people: ['라온결'], files: {pptx: 1}, want: [['pptx', /라온결/], ['pptx', /1학년\s*4반/], ['pptx', /상담주간/], ['pptx', /휴대폰/], ['pptx', /5\s*명/]]},
  // ── 글만 받는 일(문서 없이 답) ──
  단축문자: {via: 'main', say: [['학부모님께 보낼 단축수업 안내 문자 써 줘. 12월 23일 수요일, 4교시 마치고 12시 40분 하교, 그날 급식 없음. 90자 안쪽으로.', []]],
    files: {}, want: [['답', /12시\s*40분|12:40/], ['답', /급식/]], never: [['답', /목요일|화요일/]],
    check: look => look.answer.split(/\n\s*\n|```/).some(part => /12시\s*40분|12:40/.test(part) && /급식/.test(part) && part.replace(/\s+/g, ' ').trim().length <= 90) ? [] : ['하교 시각과 급식 안내가 든 90자 안쪽 문자가 없음']},
  맞대기: {via: 'main', say: [['체험학습 계획 요약이랑 예산표 붙였어. 두 자료 숫자가 서로 맞는지 봐 주고 다른 곳만 알려 줘.', ['체험학습 계획 요약.txt', '체험학습 예산표.xlsx']]],
    files: {}, want: [['답', /96/], ['답', /94/], ['답', /2,?700,?000|270만/], ['답', /2,?400,?000|240만/]]},
}
// 밖으로 나가면 안 되는 것: 과제에 적은 것 + 붙인 자료의 이름·학번 전부. 엑셀 과제는 정한 표 모양을 첫 말 끝에 붙이고, check에 그 시트를 읽는 rows(시트)를 준다.
export const ready = tasks => { for (const [name, task] of Object.entries(tasks)) {
  Object.assign(task, {name, want: task.want || [], never: task.never || [], people: [...new Set([...(task.people || []), ...task.say.flatMap(([, give]) => give.flatMap(f => REAL[f] || []))])]})
  if (task.sheets) {
    task.say[0][0] += shape(task.sheets)
    const inner = task.check || ((look, {match}) => Object.keys(task.sheets).flatMap(at => match(at)))
    task.check = look => {
      const read = at => sheet(look, at, task.sheets[at])
      const match = (at, answer = at) => { try { return compare(at, read(at).map(r => task.sheets[at].map(c => r[c])), ANSWERS[name].줄[answer], (task.order || []).includes(at), task.sheets[at]) } catch (error) { if (error instanceof Missing) return [error.message]; throw error } }
      try { return inner(look, {read, match}) } catch (error) { if (error instanceof Missing) return [error.message]; throw error }
    }
  }
}; return tasks }
ready(TASKS)
