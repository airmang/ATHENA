// 미리보기 오른쪽 아래에 지금 보는 쪽을 보이고, 번호를 적어 그 쪽으로 간다.
// 문서의 쪽 번호가 순서와 다르면(표지 뒤에서 1부터 다시 세는 문서) 차례에 적힌 번호로 찾을 수 있게 문서의 번호를 앞세운다.
export function find(pages, wanted) { // pages: 쪽마다 {number, shown}. 같은 번호가 여럿이면 번호가 종이에 찍힌 쪽으로 간다. 없는 번호는 -1
  const at = pages.findIndex(p => p.number === wanted && p.shown)
  return at >= 0 ? at : pages.findIndex(p => p.number === wanted)
}
export function paging(document) {
  const pages = [...document.querySelectorAll('.hwpx-preview-page, .slide, .leaf')]
  if (pages.length < 2) return
  const labels = pages.map((p, i) => ({number: p.dataset.number ? Number(p.dataset.number) : i + 1, shown: Boolean(p.querySelector('.hwpx-page-number, .hwpx-page-number-text'))}))
  const differ = labels.some((p, i) => p.number !== i + 1), unit = pages[0].matches('.slide') ? '장' : '쪽'
  const view = document.defaultView, box = document.createElement('div'), input = document.createElement('input'), rest = document.createElement('span')
  box.className = 'where'; input.inputMode = 'numeric'; input.maxLength = 5; input.title = `번호를 적고 Enter를 누르면 그 ${unit}으로 갑니다`; input.setAttribute('aria-label', `이동할 ${unit} 번호`)
  document.head.append(Object.assign(document.createElement('style'), {textContent: `
    .where { position: fixed; right: 16px; bottom: 16px; z-index: 9; padding: 4px 10px; border: 1px solid rgba(24,22,20,.12); border-radius: 8px; background: #ffffff; color: #5d5a55; box-shadow: 0 2px 8px rgba(24,22,20,.06); font: 13px/1.5 'Pretendard', 'IBM Plex Sans KR', 'Malgun Gothic', sans-serif; font-variant-numeric: tabular-nums; }
    .where input { width: ${String(Math.max(...labels.map(p => p.number), pages.length)).length + 1}ch; padding: 0; border: 0; border-bottom: 1px solid #5d5a55; background: none; color: #181715; font: inherit; text-align: center; outline: 0; } .where input:focus { border-bottom: 2px solid #1c1b19; } @media print { .where { display: none; } }`}))
  let now = -1, went = null // went: 번호로 간 쪽과 그때의 자리. 문서 끝이라 그 쪽이 위로 올라오지 못해도, 굴리거나 배치가 바뀌기 전까지는 그 쪽으로 본다
  const draw = () => {
    if (document.activeElement !== input) input.value = labels[now].number
    rest.textContent = differ ? `${unit} (${now + 1} / ${pages.length})` : ` / ${pages.length}${unit}`
  }
  const size = roll => `${roll.scrollHeight} ${roll.clientHeight}`
  const look = () => { // 화면 위에서 3분의 1 자리에 걸친 쪽. 끝까지 내렸으면 마지막 쪽
    const roll = document.scrollingElement, end = roll.scrollTop > 0 && roll.scrollTop + roll.clientHeight >= roll.scrollHeight - 2, line = view.innerHeight / 3
    if (went && (Math.abs(roll.scrollTop - went.top) > 2 || went.size !== size(roll))) went = null
    const at = went ? went.at : end ? pages.length - 1 : Math.max(0, pages.findLastIndex(p => p.getBoundingClientRect().top <= line))
    if (at !== now) { now = at; draw() }
  }
  let waiting = 0
  const soon = () => { waiting ||= view.requestAnimationFrame(() => { waiting = 0; look() }) }
  document.addEventListener('scroll', soon)
  new view.ResizeObserver(soon).observe(document.body) // 창이나 배율이 바뀌면 굴리지 않아도 보는 쪽이 달라진다
  input.addEventListener('focus', () => input.select())
  input.addEventListener('blur', draw)
  input.addEventListener('keydown', event => {
    if (event.isComposing) return
    event.stopPropagation() // 적는 동안에는 앱 단축키로 보지 않는다
    if (event.key === 'Escape') return input.blur()
    if (event.key !== 'Enter') return
    const wanted = /^\d+$/.test(input.value.trim()) ? Number(input.value) : -1, at = wanted > Math.max(...labels.map(p => p.number)) ? pages.length - 1 : find(labels, wanted) // 없는 뒤쪽 번호는 마지막 쪽으로 간다
    if (at < 0) return input.select()
    input.blur(); pages[at].scrollIntoView({block: 'start'}); const roll = document.scrollingElement; went = {at, top: roll.scrollTop, size: size(roll)}; look()
  })
  box.addEventListener('click', event => event.stopPropagation())
  box.append(input, rest); document.documentElement.append(box); look()
}
