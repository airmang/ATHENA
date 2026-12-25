// 오늘 화면의 "작년 이맘때". 지난 학년도의 같은 날 앞뒤 2주에 한 일, 만든 문서, 끝낸 맡은 일을 이 PC에 있는 것으로만 고른다. AI는 부르지 않는다.
// 때는 맡긴 날과 문서 버전의 날로 본다. 일의 updated는 이름만 바꿔도 바뀌어 쓰지 않는다.
const SPAN = 14 * 864e5
const yearOf = d => d.getFullYear() - (d.getMonth() < 2 ? 1 : 0) // 학년도는 3월에 시작한다
export function lastYear({works = [], duties = []}, now = new Date()) {
  const then = new Date(now); then.setFullYear(then.getFullYear() - 1); then.setHours(0, 0, 0, 0)
  const far = at => Math.abs(new Date(at).setHours(0, 0, 0, 0) - then) // 날로만 잰다
  const seen = at => { const d = new Date(at); return at && far(d) <= SPAN && yearOf(d) === yearOf(now) - 1 ? d : null }, rows = []
  for (const w of works.filter(w => !w.timed)) { // 예약한 일은 되풀이돼 목록을 덮는다. 메인 대화는 보호를 끈 동안 만든 문서만 본다
    const docs = w.documents.filter(d => !/\.html$/i.test(d.name)).flatMap(d => {
      const v = d.versions.findLast(v => seen(v.at)) // n: 그 때의 판. 최신 판이면 비워 고칠 수 있게 연다
      return v ? [{kind: '문서', id: w.id, name: d.name, n: v === d.versions.at(-1) && !d.pending ? null : v.n, about: w.title, at: seen(v.at), again: /\.(hwpx|xlsx|pptx)$/i.test(d.name) && !v.localRoster && !d.versions.some(v => v.setuk)}] : []
    })
    if (docs.length) rows.push(...docs)
    else if (w.id !== 'main' && w.state === 'done' && seen(w.created)) rows.push({kind: '맡긴 일', id: w.id, name: w.title, about: '', at: seen(w.created), again: false})
  }
  for (const d of duties) { const at = d.done && (seen(d.due) || seen(d.done)); if (at) rows.push({kind: '끝낸 맡은 일', id: d.id, name: d.text, about: '', at, again: false}) }
  rows.sort((a, b) => far(a.at) - far(b.at))
  const first = new Set(new Map(rows.toReversed().map(r => [r.id, r])).values()) // 문서가 많은 일이 앞을 다 차지하지 않게 일마다 하나씩 먼저 보인다
  return [...rows.filter(r => first.has(r)), ...rows.filter(r => !first.has(r))]
}
// 다시 만들 때 입력칸에 적어 두는 말. 보내는 것은 교사가 한다.
export const remakeText = name => `"${name.replace(/\.\w+$/, '')}" 문서를 올해 것으로 다시 만들어 주세요. 짜임은 그대로 두고, 날짜, 인원, 금액처럼 올해 달라지는 것은 옮기지 말고 정할 것으로 물어봐 주세요.`
