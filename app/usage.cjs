// 지금까지 쓴 양. 헤르메스가 대화마다 적어 둔 것을 설정의 AI를 열 때와 대화로 물을 때만 읽는다(hermes/athena-usage.py). 앱은 따로 세거나 적어 두지 않는다.
const {AIS} = require('./ais.cjs')

const PERIODS = ['오늘', '이번 주', '이번 달']
function starts(now = new Date()) {
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
  return [new Date(y, m, d), new Date(y, m, d - (now.getDay() + 6) % 7), new Date(y, m, 1)]
}
const plain = address => String(address || '').trim().replace(/\/+$/, '')
// 로그인으로 쓰는 AI는 구독처럼 내는 돈이 정가와 달라 돈으로 보이지 않는다(cost가 오지 않는다). 나머지는 헤르메스가 정가로 어림한 값이고, 모르면 모른다고 한다.
function worth({cost, unknown}) {
  if (cost === undefined) return ''
  const sum = !cost ? '0달러' : cost < .01 ? '0.01달러 미만' : `약 ${cost.toFixed(2)}달러`
  return !unknown ? sum : cost >= .01 ? `${sum} 이상` : '값은 모름'
}
// [{name, cells: 오늘, 이번 주, 이번 달의 {calls(AI를 부른 횟수), tokens, cost(보일 글)}이고 쓰지 않았으면 null}]. 읽지 못하면 null이다.
async function spent(works, now) {
  const periods = await works.hermes.spending(works.command, starts(now).map(at => at.getTime() / 1000)); if (!periods) return null
  const same = (a, b) => a.id === b.id && a.address === b.address
  const name = r => {
    const plan = Object.values(AIS).find(a => a.model.startsWith(`${r.id}:`)); if (plan) return `${plan.name} 구독`
    if (r.address) return Object.values(works.picks).find(p => plain(p.address) === plain(r.address))?.name || `직접 넣는 주소 (${plain(r.address).replace(/^\w+:\/\//, '')})`
    return works.picks[r.id]?.name || r.name
  }
  return periods.flat().filter((r, n, all) => all.findIndex(o => same(o, r)) === n)
    .map(r => ({name: name(r), cells: periods.map(list => { const own = list.find(o => same(o, r)); return own ? {calls: own.calls, tokens: own.tokens, cost: worth(own)} : null })}))
}
const short = new Intl.NumberFormat('ko', {notation: 'compact', maximumFractionDigits: 1})
// AI에게 줄 글. 일의 제목이나 번호는 읽지도 않으므로 가릴 것이 없다
async function told(works) {
  const list = await spent(works)
  if (!list) return ['지금은 알 수 없다. 짐작하지 않는다.']
  return list.length ? list.map(a => [a.name, ...a.cells.map((c, n) => `${PERIODS[n]} ${c ? `${c.calls.toLocaleString()}번(토큰 약 ${short.format(c.tokens)}${c.cost && `, ${c.cost}`})` : '쓰지 않음'}`)].join(' | ')) : ['이번 주와 이번 달에 쓴 것이 없다.']
}
module.exports = {starts, spent, told}
