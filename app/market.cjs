// 서식 마켓(market/worker.mjs). 교사가 마켓을 열거나 올리기를 누를 때만 접속한다. 받은 것은 여기서 다시 검사해 모양 값만 화면으로 보낸다.
const {paperOf, WHYS} = require('./look.cjs')
const {WorkError} = require('./document.cjs')

const PLACE = () => process.env.ATHENA_MARKET || 'https://athena-papers.athena-school.workers.dev'
const MOST = 500000 // 목록의 크기. 서식 하나는 500바이트쯤이다
let kept = null // {at, list}

async function ask(at, options) {
  try { return await fetch(PLACE() + at, {redirect: 'error', signal: AbortSignal.timeout(15000), ...options}) } catch { throw new WorkError('서식 마켓에 연결하지 못했습니다. 인터넷이 되는지 보고 잠시 뒤에 다시 열어 주세요.') }
}
async function list(now = Date.now()) {
  if (kept && now - kept.at < 300000) return kept.list
  const answer = await ask('/list')
  if (answer.status === 404) return null // 아직 마켓을 열지 않았다
  const bad = () => new WorkError('서식 마켓의 답을 읽지 못했습니다. 잠시 뒤에 다시 열어 주세요.')
  if (!answer.ok) throw bad()
  let size = 0, got
  const parts = []
  try {
    for await (const part of answer.body) { if ((size += part.byteLength) > MOST) throw bad(); parts.push(part) }
    got = JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch { throw bad() }
  if (!Array.isArray(got)) throw bad()
  const found = got.slice(0, 300).flatMap(paper => { try { return Number.isSafeInteger(paper?.id) ? [{id: paper.id, ...paperOf(paper)}] : [] } catch { return [] } }) // 새 판의 값이라 이 앱이 모르는 서식은 뺀다
  kept = {at: now, list: found}; return found
}
async function add(paper) {
  const answer = await ask('/add', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(paperOf(paper))})
  if (answer.status === 404) throw new WorkError('서식 마켓을 아직 열지 않았습니다. 열린 뒤에 올릴 수 있습니다.')
  if (answer.status === 429) throw new WorkError('오늘은 서식을 더 받지 못합니다. 내일 다시 올려 주세요.')
  if (answer.status === 503) throw new WorkError('확인을 기다리는 서식이 많아 지금은 더 받지 못합니다. 며칠 뒤에 다시 올려 주세요.')
  if (!answer.ok) throw new WorkError('서식을 올리지 못했습니다. 잠시 뒤에 다시 해 주세요.')
}
// 규칙에 어긋난 서식을 알린다. 서식의 번호와 고른 까닭만 보낸다.
async function flag(id, why) {
  if (!Number.isSafeInteger(id) || typeof why !== 'string' || !Object.hasOwn(WHYS, why)) throw new WorkError('신고하는 까닭을 골라 주세요.')
  const answer = await ask('/flag', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({id, why})})
  if (!answer.ok) throw new WorkError('신고를 보내지 못했습니다. 잠시 뒤에 다시 하거나 설정의 "의견·오류와 정보"에서 알려 주세요.')
}
const forget = () => { kept = null }
module.exports = {list, add, flag, forget}
