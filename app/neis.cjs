// 나이스 교육정보 개방포털의 공개 자료. 인증키는 교사가 자기 것을 받아 넣는다(약관이 남과 함께 쓰는 것을 막는다).
const {WorkError} = require('./document.cjs')

const HUB = () => process.env.SCHOOL_NEIS || 'https://open.neis.go.kr/hub/'
const SIZE = 1000 // 한 번에 받을 수 있는 가장 많은 수

async function page(name, ask) {
  let body
  try {
    const answer = await fetch(`${HUB()}${name}?${new URLSearchParams({Type: 'json', pSize: SIZE, ...ask})}`, {signal: AbortSignal.timeout(20000)})
    body = await answer.json()
  } catch { throw new WorkError('나이스에서 자료를 받지 못했습니다. 인터넷을 확인하고 잠시 뒤 다시 해 주세요.', 'net') }
  const code = body.RESULT?.CODE
  if (code === 'INFO-200') return {total: 0, rows: []}
  if (code === 'ERROR-290') throw new WorkError('인증키가 맞지 않습니다. 나이스 교육정보 개방포털에서 받은 키를 다시 넣어 주세요.', 'key')
  if (code === 'ERROR-337') throw new WorkError('오늘 쓸 수 있는 횟수를 다 썼습니다. 내일 다시 해 주세요.', 'usage')
  if (!body[name]) throw new WorkError('나이스가 자료를 주지 않았습니다. 잠시 뒤 다시 해 주세요.')
  return {total: body[name][0].head[0].list_total_count, rows: body[name][1].row}
}

// 끝까지 받는다. 모자라면 빠진 채로 돌려주지 않고 실패로 알린다.
async function all(name, ask) {
  const rows = []
  for (let n = 1; ; n++) {
    const got = await page(name, {...ask, pIndex: n})
    rows.push(...got.rows)
    if (rows.length >= got.total) return rows
    if (got.rows.length < SIZE) throw new WorkError('나이스가 자료를 다 주지 않았습니다. 인증키를 확인해 주세요.')
  }
}

const schools = async (key, name) => (await all('schoolInfo', {KEY: key, SCHUL_NM: name})).map(s => ({office: s.ATPT_OFCDC_SC_CODE, code: s.SD_SCHUL_CODE, name: s.SCHUL_NM, place: s.ORG_RDNMA || s.LCTN_SC_NM}))

const day = text => text.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')
async function events(key, school, from, to) {
  const grades = [['ONE', 1], ['TW', 2], ['THREE', 3], ['FR', 4], ['FIV', 5], ['SIX', 6]]
  return (await all('SchoolSchedule', {KEY: key, ATPT_OFCDC_SC_CODE: school.office, SD_SCHUL_CODE: school.code, AA_FROM_YMD: from.replaceAll('-', ''), AA_TO_YMD: to.replaceAll('-', '')}))
    .map(e => ({day: day(e.AA_YMD), name: e.EVENT_NM, off: e.SBTR_DD_SC_NM !== '해당없음', grades: grades.filter(([g]) => e[`${g}_GRADE_EVENT_YN`] === 'Y').map(([, n]) => n), ...(e.EVENT_CNTNT?.trim() ? {note: e.EVENT_CNTNT.trim()} : {})}))
    .sort((a, b) => a.day.localeCompare(b.day))
}

module.exports = {schools, events}
