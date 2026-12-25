// 지난 대화를 내용으로 찾는다. 화면의 찾기(Ctrl+K)와 AI의 도구(work.cjs)가 같은 것을 쓴다.
// 색인은 만들지 않는다. 일은 이미 모두 올라와 있어 훑는 것으로 충분하다.

// 찾는 낱말. 세 글자부터는 띄어쓰기가 달라도 찾는다. 굵게 꾸민 표시(**한빛**관광)는 사이에 있어도 없는 것으로 친다. 두 글자까지 그렇게 하면 "사과"가 "회사 과장"에도 맞는다.
export const wordsOf = text => [...new Set(text.trim().split(/\s+/).filter(Boolean))]
const rules = new Map()
export function rule(word) {
  if (!rules.has(word)) {
    if (rules.size > 200) rules.clear()
    const letters = [...word].map(c => c.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&'))
    rules.set(word, new RegExp(letters.join(letters.length > 2 ? '[\\s*`]*' : '[*`]*'), 'iu'))
  }
  return rules.get(word)
}
// 말 하나에서 찾을 글. 일하는 중에 덧붙인 말과 넣은 파일 이름도 본다.
export const bodyOf = m => [m.passed || m.text || '', ...(m.added || []), ...(m.files || [])].join('\n') // passed: 앱이 다른 AI에게 넘기며 한 말 대신 화면에 보이는 글

// 일 하나에서 낱말이 든 곳. head는 일의 이름, 프로젝트처럼 대화 밖의 글이다. has는 글에 낱말이 들었는지 보는 방법이다.
// all: 일 어디에든 든 낱말. head: 그 가운데 head에 든 낱말. hits: 낱말을 많이 담은 말부터, 같으면 나중에 한 말부터.
export function findIn(head, messages, words, has = (text, word) => rule(word).test(text)) {
  const within = text => words.filter(word => has(text, word)), top = within(head), hits = []
  messages.forEach((m, n) => { const found = m && within(bodyOf(m)); if (found?.length) hits.push({n, found}) })
  hits.sort((a, b) => b.found.length - a.found.length || b.n - a.n)
  return {all: new Set([...top, ...hits.flatMap(h => h.found)]).size, head: top, hits}
}

// 글에서 보일 자리. 바로 뒤(near)에 다른 낱말이 가장 많이 함께 있는 곳이고, 같으면 앞의 것이다. by(0~1)를 주면 글의 그쯤에 가장 가까운 것을 고른다.
export function spotOf(text, words, by, near = 15) {
  const spots = words.flatMap(word => [...text.matchAll(new RegExp(rule(word).source, 'giu'))].map(hit => ({at: hit.index, word}))).sort((a, b) => a.at - b.at)
  if (by !== undefined) { const far = ({at}) => Math.abs(at - by * text.length); return Math.round(spots.reduce((a, b) => far(b) < far(a) ? b : a, spots[0])?.at ?? by * text.length) }
  let best = 0, most = 0
  spots.forEach(({at}, i) => { const seen = new Set(); for (let k = i; k < spots.length && spots[k].at <= at + near; k++) seen.add(spots[k].word); if (seen.size > most) [best, most] = [at, seen.size] })
  return best
}
// 글의 한 자리에서 앞뒤만 낱말이 끊기지 않게 남긴다.
export function around(text, at, before = 150, after = before) {
  const head = Math.max(0, at - before - 1), from = head && head + text.slice(head, at).search(/\s|$/), rest = text.slice(at + after), to = rest ? at + after + rest.search(/\s|$/) : text.length
  return `${from ? '…' : ''}${text.slice(from, to).replace(/\s+/g, ' ').trim()}${to < text.length ? '…' : ''}`
}
// 맞은 대목 한 줄을 [글, 찾은 말인지]로 나눈다.
export function excerpt(text, words, before = 10, after = 60) {
  const line = around(text, spotOf(text, words), before, after).replace(/[*`]+/g, '').replace(/([#|\s]|-{3,})+/g, ' ').trim(), any = new RegExp(words.map(word => rule(word).source).join('|'), 'giu')
  const parts = []; let end = 0
  for (const hit of line.matchAll(any)) { parts.push([line.slice(end, hit.index), false], [hit[0], true]); end = hit.index + hit[0].length }
  return [...parts, [line.slice(end), false]].filter(([part]) => part)
}
