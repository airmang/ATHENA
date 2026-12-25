// PDF에서 읽은 글에 몇 쪽인지를 적어 넣는다. 답과 문서에 쪽수를 근거로 적으려면 있어야 한다.
// 쪽마다 따로 읽은 글을 잇지 않고 전체 글에 끼운다. 이으면 쪽을 넘는 표가 갈려, 머리 칸("성명")을 잃은 둘째 쪽의 이름을 가리개가 놓친다.
// 표 안에서 쪽이 바뀌면 표를 끊지 않게 한 줄로 넣는다. 자리를 찾지 못한 쪽은 틀리게 적지 않고 비운다.
const line = text => /[^\s|:#-]/.test(text) // 빈 줄, 표의 가로줄, 빈 칸뿐인 줄은 자리를 찾는 데 쓰지 않는다
const row = text => text.split('|').length > 2
function paged(text, pages) {
  if (pages.length < 2) return text
  const lines = text.split('\n'), at = new Map() // 같은 글이 여러 쪽에 되풀이되므로(머리말 등) 줄마다 나오는 자리를 모두 적어 둔다
  lines.forEach((value, n) => { if (line(value)) at.set(value.trim(), [...(at.get(value.trim()) || []), n]) })
  const sizes = pages.map(page => page.text.split('\n').filter(line).length), all = sizes.reduce((a, b) => a + b, 0) || 1, real = lines.flatMap((value, n) => line(value) ? [n] : [])
  const marks = new Map(), seen = new Map(); let past = 0, last = -1 // seen: 줄이 나오는 쪽의 수
  for (const page of pages) for (const value of new Set(page.text.split('\n').map(v => v.trim()))) seen.set(value, (seen.get(value) || 0) + 1)
  pages.forEach((page, n) => {
    const guess = real[Math.min(real.length - 1, Math.round(past / all * real.length))] ?? 0
    past += sizes[n]
    // 이 쪽에만 있는 앞 다섯 줄 가운데 가장 적게 나오는 줄을 고르고, 여러 번 나오면 짐작한 자리에 가까운 것으로 한다.
    // 쪽마다 되풀이되는 줄(표의 제목 줄, 머리말)은 전체 글에서 첫 쪽 것 하나로 합쳐지므로 단서로 쓰지 않는다
    const found = page.text.split('\n').filter(line).map((value, k) => ({value, k})).filter(({value}) => seen.get(value.trim()) === 1).slice(0, 5).flatMap(({value, k}) => { const where = (at.get(value.trim()) || []).filter(m => m > last); return where.length ? [{where, k}] : [] }).sort((a, b) => a.where.length - b.where.length || a.k - b.k)[0]
    if (!n) return
    if (!found) return
    let to = found.where.reduce((a, b) => Math.abs(b - guess) < Math.abs(a - guess) ? b : a)
    for (let k = found.k; k > 0 && to - 1 > last && (!line(lines[to - 1]) || page.text.includes(lines[to - 1].trim())); to--) if (line(lines[to - 1])) k-- // 고른 줄 앞의 이 쪽 글까지 거슬러 간다
    marks.set(to, page.n); last = to
  })
  return `## ${pages[0].n}쪽\n\n` + lines.flatMap((value, n) => {
    if (!marks.has(n)) return [value]
    const inside = row(value) && n > 0 && row(lines[n - 1])
    return inside ? [`| (여기부터 ${marks.get(n)}쪽) |${' |'.repeat(Math.max(1, value.split('|').length - 3))}`, value] : ['', `## ${marks.get(n)}쪽`, '', value]
  }).join('\n')
}
module.exports = {paged}
