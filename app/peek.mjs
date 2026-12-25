// 파일 미리보기를 그린다. 무엇으로 보일지는 peek.cjs의 peek(file)이 정한다. 자리는 높이가 정해진 빈 요소면 된다.
//   const shown = showPeek(자리, 결과, {name, more, open})   앞서 그린 것은 저절로 거둔다. 닫을 때는 shown.drop()
//   more: PDF의 다음 쪽을 달라는 부름(필수, main의 peekMore) · open: 있으면 보일 수 없을 때 "열기" 단추를 붙인다
//   hint: "열기" 단추를 붙이지 못할 때 까닭 뒤에 적을 할 일
//   grow(±1), size(배율): 크기를 밖의 단추로 바꿀 때 · key(event): 안에서 누른 글쇠 · changed(): 글이 들어와 다시 찾아야 할 때 · shown.frame: 글을 찾을 틀
// 글과 문서는 스크립트가 막힌 iframe(sandbox)에 그린다. 앱의 CSP를 물려받아 바깥 주소의 그림도 불러오지 않는다.
import {fit, scale, step} from './fit.mjs'
import {paging} from './pages.mjs'
import {rich} from './rich.mjs'

const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
const drops = new WeakMap() // 자리마다 앞서 그린 것을 거두는 법
const KEEP = 40, STEP = 20, WIDE = 3000 // 그려 둘 PDF의 쪽 수, 한 번에 읽을 글의 쪽 수, 한 쪽 그림의 가장 큰 너비
const LINES = 20000, LONG = 100000, BLOCK = 500, PIECE = 500 // 보일 줄 수, 한 줄에 보일 글자 수, 한 덩이로 묶을 줄 수, 글마디 하나의 글자 수
const CSS = `
  [hidden] { display: none !important; } * { box-sizing: border-box; scrollbar-width: thin; scrollbar-color: #838b88 transparent; }
  body { margin: 0; padding: 16px 20px; background: var(--sheet); color: var(--ink); font: calc(15px * var(--grown))/1.6 Pretendard, 'Malgun Gothic', sans-serif; overflow-wrap: anywhere; }
  .note { margin: 0 0 12px; color: var(--soft); font-size: 13px; } .note button { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
  .lines { content-visibility: auto; contain-intrinsic-size: auto calc(var(--rows) * 1.6em); } .line { min-height: 1.6em; white-space: pre-wrap; } .code { font: calc(13px * var(--grown))/1.6 Consolas, 'D2Coding', 'Malgun Gothic', monospace; tab-size: 4; }
  .code .line { position: relative; padding-left: calc(var(--digits) + 2ch); } .code .line::before { content: attr(data-n); position: absolute; left: 0; width: var(--digits); color: var(--soft); text-align: right; }
  .picture { display: block; max-width: 100%; max-height: 85vh; margin: 0 auto; background: #fff; }
  table { border-collapse: separate; border-spacing: 0; font-size: calc(14px * var(--grown)); } :is(td, th) { max-width: 28em; padding: 4px 10px; border: solid var(--line); border-width: 0 1px 1px 0; text-align: left; vertical-align: top; white-space: pre-wrap; } td.number { text-align: right; }
  .list { border: solid var(--line); border-width: 1px 0 0 1px; } .grid { counter-reset: n; border-left: 1px solid var(--line); } .grid tr { counter-increment: n; } .grid tr::before { display: table-cell; content: counter(n); padding: 4px 8px; border: solid var(--line); border-width: 0 1px 1px 0; color: var(--soft); font-size: 12px; text-align: right; }
  .grid :is(thead th, thead tr::before) { position: sticky; top: 0; border-top-width: 1px; background: linear-gradient(var(--tint), var(--tint)), var(--sheet); font-weight: 600; } .grid :is(td, th) { min-width: 4em; }
  .md { max-width: 800px; margin: 0 auto; white-space: pre-wrap; } .md > * { margin: 0 0 12px; } .md .h1 { margin-top: 8px; font-size: 1.6em; line-height: 1.35; } .md .h2 { margin-top: 24px; font-size: 1.3em; line-height: 1.4; } .md .h3 { margin-top: 20px; font-size: 1.1em; }
  .md > :is(p, pre, .h1, .h2, .h3, .table), .md > * > li { content-visibility: auto; contain-intrinsic-size: auto 3em; }
  .md :is(ol, ul) { margin: 8px 0 12px; padding: 0; list-style: none; } .md li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 8px; } .md li > span { min-width: 1em; color: var(--soft); text-align: right; } .md li p { margin: 0 0 4px; }
  .md blockquote { padding-left: 16px; border-left: 2px solid var(--line); color: var(--soft); } .md blockquote p { margin: 0 0 8px; } .md hr { border: 0; border-top: 1px solid var(--line); } .md a { color: inherit; } .md em { font-style: normal; font-weight: 600; }
  .md code { padding: 1px 4px; border-radius: 4px; background: var(--subtle); font-family: Consolas, 'Malgun Gothic', monospace; } .md pre { padding: 12px; border: 1px solid var(--line); font: 13px/1.6 Consolas, 'Malgun Gothic', monospace; white-space: pre-wrap; }
  .md .table { overflow-x: auto; } .md table { border: solid var(--line); border-width: 1px 0 0 1px; } .md th { background: var(--tint); } .right { text-align: right; } .center { text-align: center; }
  .leaf { position: relative; width: calc(min(100%, var(--w) * 1.67px) * var(--grown)); aspect-ratio: var(--w) / var(--h); margin: 0 auto 16px; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, .25); } .leaf > * { position: absolute; inset: 0; width: 100%; height: 100%; } .leaf p { display: grid; place-items: center; margin: 0; color: #5d5a55; font-size: 14px; }
  .leaf text { fill: transparent; white-space: pre; cursor: text; } .leaf text::selection { background: rgba(60, 110, 200, .3); fill: transparent; }
  ::highlight(found) { background-color: #f3dcae; color: #181715; } ::highlight(here) { background-color: #1c1b19; color: #fff; } [data-mode=dark] ::highlight(here) { background-color: #f3dcae; color: #181715; } [data-mode=dark] ::highlight(found) { background-color: #6b5630; color: #fff; }
  .leaf ::highlight(found) { background-color: rgba(230, 170, 40, .4); } .leaf ::highlight(here) { background-color: rgba(200, 90, 0, .55); }`
const BLANK = '<!doctype html><html lang="ko"><meta charset="utf-8"><body></body></html>'

const bytes = size => size < 1024 ? `${size}바이트` : size < 2 ** 20 ? `${Math.round(size / 1024).toLocaleString('ko-KR')}KB` : `${(size / 2 ** 20).toFixed(1)}MB`
const count = n => n.toLocaleString('ko-KR')
const web = href => /^https?:\/\//i.test(href || '')

// 줄마다 나눠야 찾은 줄로 바로 간다. 덩이로 묶어 화면 밖의 것은 그리지 않는다. CSS는 덩이를 넘어 줄 번호를 세지 못해 줄마다 적어 둔다.
function lines(all, className) {
  const box = el('div', '', {className}); box.style.setProperty('--digits', `${String(all.length).length}ch`)
  for (let from = 0; from < all.length; from += BLOCK) {
    const part = all.slice(from, from + BLOCK), block = el('div', '', {className: 'lines'}); block.style.setProperty('--rows', part.length)
    block.append(...part.map((line, k) => { const node = el('div', line.slice(0, LONG), {className: 'line'}); if (!line) node.innerHTML = '<br>'; node.dataset.n = from + k + 1; return node })); box.append(block)
  }
  return box
}
// 크로미움은 빈칸이 많은 한글 글마디가 길면 길이의 제곱으로 느려진다(20만 자에 7초). 보이는 것은 그대로 두고 글마디만 되도록 빈칸에서 나눈다.
function loosen(body) {
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), long = []
  for (let node; (node = walk.nextNode());) if (node.data.length > PIECE) long.push(node)
  for (const node of long) node.replaceWith(...node.data.match(new RegExp(`[^]{1,${PIECE}}(?!\\S)|[^]{1,${PIECE}}`, 'gu')))
}
const draw = {
  text({text, form, cut}, urls) {
    const all = text.replace(/\n$/, '').split('\n'), over = all.length > LINES, say = text => [el('p', text, {className: 'note'})], note = cut ? say('파일이 커서 앞부분만 보입니다.') : []
    if (form === 'md') try { const box = el('div', '', {className: 'md'}); box.append(...rich(text)); return [...note, box] } catch (error) { console.error(error) } // 인용이 수천 겹이면 그리지 못한다. 글 그대로 보인다
    const box = lines(all.slice(0, LINES), ['md', 'plain'].includes(form) ? '' : 'code')
    if (over) note.splice(0, 1, ...say(`앞의 ${count(LINES)}줄까지만 보입니다.`))
    if (all.some(line => line.length > LONG)) note.push(...say('아주 긴 줄은 앞부분만 보입니다.'))
    if (form !== 'svg' || cut || over) return [...note, box]
    // svg는 코드로 보이고, 그림으로는 스크립트와 바깥 주소가 돌지 않는 img로만 본다
    const url = URL.createObjectURL(new Blob([text], {type: 'image/svg+xml'})), picture = el('img', '', {src: url, className: 'picture', hidden: true, alt: ''}); urls.add(url)
    const turn = el('button', '그림으로 보기', {type: 'button', onclick: () => { picture.hidden = !picture.hidden; box.hidden = !picture.hidden; turn.textContent = picture.hidden ? '그림으로 보기' : '코드로 보기' }}), line = el('p', '', {className: 'note'})
    line.append(turn); return [...note, line, picture, box]
  },
  table({rows, cut, wide: all, long}) {
    const wide = Math.max(...rows.map(row => row.length)), line = (row, tag) => { const tr = el('tr'); tr.append(...Array.from({length: wide}, (_, k) => el(tag, row[k]))); return tr }
    const table = el('table', '', {className: 'grid'}), top = el('thead'), body = el('tbody'); top.append(line(rows[0], 'th')); body.append(...rows.slice(1).map(row => line(row, 'td'))); table.append(top, body)
    return [...(cut || all || long ? [el('p', [(cut || all) && `앞의 ${[cut && `${count(rows.length)}줄`, all && `${count(wide)}칸`].filter(Boolean).join(', ')}까지만 보입니다.`, long && '글이 긴 칸은 앞부분만 보입니다.'].filter(Boolean).join(' '), {className: 'note'})] : []), table]
  },
  list({items, total}) {
    const table = el('table', '', {className: 'list'}); table.append(...items.map(([name, size]) => { const row = el('tr'); row.append(el('td', name), el('td', bytes(size), {className: 'number'})); return row }))
    return [el('p', `압축 파일에 든 파일 ${count(total)}개입니다.${total > items.length ? ` 앞의 ${count(items.length)}개만 보입니다.` : ''} 내용은 압축을 풀어야 볼 수 있습니다.`, {className: 'note'}), table]
  }
}

// PDF를 크로미움의 PDF 보기로 띄우지 않는 까닭: webPreferences에 plugins를 켜고 확장 주소를 허락해야 하고, 가둔 iframe에서는 뜨지 않으며, 앱의 찾기(Ctrl+F)가 그 안을 보지 못한다.
// 그래서 문서 엔진의 PDFium(pypdfium2)으로 보이는 쪽만 그림으로 받아 그리고, 글은 뒤에서 모두 받아 그림 위에 투명하게 얹는다. 그래서 400쪽도 바로 열리고 글자 고르기와 찾기가 된다.
function leaves(inside, {key, sizes}, {more, changed}, urls) {
  const all = sizes.map(([w, h]) => { const leaf = el('div', '', {className: 'leaf'}); leaf.style.setProperty('--w', w); leaf.style.setProperty('--h', h); return leaf })
  inside.body.append(...all)
  const near = new Set(), drawn = [], here = () => inside.defaultView?.frameElement?.isConnected
  const want = leaf => Math.min(WIDE, Math.round(leaf.clientWidth * devicePixelRatio)), stale = leaf => !leaf.dataset.lost && Number(leaf.dataset.wide || 0) < want(leaf) * 0.9
  const off = leaf => { const image = leaf.querySelector('img'); if (!image) return; URL.revokeObjectURL(image.src); urls.delete(image.src); image.remove() }
  let busy = false
  const paint = async () => {
    if (busy) return
    busy = true
    for (let leaf; here(); ) {
      const middle = inside.documentElement.clientHeight / 2, far = leaf => { const box = leaf.getBoundingClientRect(); return Math.max(box.top - middle, middle - box.bottom, 0) }
      leaf = [...near].filter(stale).sort((a, b) => far(a) - far(b))[0]
      if (!leaf) break
      const width = want(leaf)
      try {
        const {image} = await more({key, page: all.indexOf(leaf) + 1, width}), url = URL.createObjectURL(new Blob([image], {type: 'image/jpeg'})), node = el('img', '', {src: url, alt: '', draggable: false})
        if (!here()) { URL.revokeObjectURL(url); break }
        await node.decode(); urls.add(url); off(leaf); leaf.prepend(node); leaf.dataset.wide = width
        const at = drawn.indexOf(leaf); if (at >= 0) drawn.splice(at, 1); drawn.push(leaf)
        for (const old of drawn.filter(leaf => !near.has(leaf)).slice(0, Math.max(0, drawn.length - KEEP))) { drawn.splice(drawn.indexOf(old), 1); off(old); delete old.dataset.wide }
      } catch (error) { console.error(error); leaf.dataset.lost = '1'; leaf.append(el('p', '이 쪽을 그리지 못했습니다.')) }
    }
    busy = false
  }
  const watch = new IntersectionObserver(list => { for (const {target, isIntersecting} of list) near[isIntersecting ? 'add' : 'delete'](target); paint().then(read) }, {root: inside, rootMargin: '100% 0px'})
  all.forEach(leaf => watch.observe(leaf)); new ResizeObserver(paint).observe(all[0])
  const lay = (leaf, found, [w, h]) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    svg.append(...found.map(([x, y, wide, high, text]) => { const line = document.createElementNS(svg.namespaceURI, 'text'); for (const [name, value] of Object.entries({x, y: y + high * 0.88, 'font-size': Math.max(high, 1), textLength: Math.max(wide, 0.1), lengthAdjust: 'spacingAndGlyphs'})) line.setAttribute(name, value); line.textContent = text; return line }))
    leaf.append(svg)
  }
  let reading = false
  const read = async () => { // 첫 쪽을 그린 다음에 시작한다
    if (reading) return
    reading = true
    let any = false
    for (let from = 1; from <= all.length && here(); from += STEP) {
      const pages = await more({key, from, to: from + STEP - 1}).then(out => out.pages, error => { console.error(error); return [] })
      pages.forEach((found, k) => { if (found.length) { any = true; lay(all[from - 1 + k], found, sizes[from - 1 + k]) } })
      if (here()) changed?.()
    }
    if (!any && here()) inside.body.prepend(el('p', '글자가 그림으로 들어 있는 PDF라 글자를 고르거나 찾을 수 없습니다.', {className: 'note'}))
  }
}

export function showPeek(seat, seen, {name = '', more, open, hint = '', grow, grown = 1, key, changed} = {}) {
  drops.get(seat)?.()
  const urls = new Set(), watch = new MutationObserver(() => tint())
  const drop = () => { watch.disconnect(); for (const url of urls) URL.revokeObjectURL(url); urls.clear(); seat.replaceChildren(); seat.classList.remove('peek', 'whole'); if (drops.get(seat) === drop) drops.delete(seat) }
  drops.set(seat, drop); seat.classList.add('peek')
  const none = why => {
    const box = el('div', '', {className: 'none'}); box.append(el('p', `${why || '이 형식은 아테나에서 미리 볼 수 없습니다.'}${open ? ' 열기를 눌러 확인해 주세요.' : hint}`), ...(open ? [el('button', '열기', {type: 'button', onclick: open})] : [])); seat.replaceChildren(box)
  }
  let frame = null
  const shown = {drop, frame: null, size: value => { grown = value; const inside = frame?.contentDocument; if (inside?.body) { inside.documentElement.style.setProperty('--grown', grown); scale(inside, grown) } }}
  // 틀은 앱의 색을 모르므로 옮겨 적는다. 화면 밝기를 바꾸면 따라 바뀐다. 종이로 된 문서(PDF, 워드, 한글)는 흰 종이 그대로 둔다
  const tint = () => {
    const root = frame?.contentDocument?.documentElement, from = getComputedStyle(document.documentElement); if (!root) return
    root.dataset.mode = document.documentElement.dataset.mode; root.style.colorScheme = from.colorScheme
    for (const color of ['--ink', '--soft', '--line', '--sheet', '--tint', '--subtle', '--shell']) root.style.setProperty(color, from.getPropertyValue(color))
  }
  if (seen.kind === 'none') { none(seen.why); return shown }
  if (seen.kind === 'media') {
    const {type, data} = seen.media, url = URL.createObjectURL(new Blob([data], {type})), kind = type.split('/')[0]; urls.add(url)
    const node = el(kind === 'image' ? 'img' : kind, '', kind === 'image' ? {src: url, alt: name} : {src: url, controls: true})
    node.onerror = () => none(kind === 'image' ? '이 그림은 여기서 볼 수 없습니다.' : '이 파일은 여기서 재생할 수 없습니다.')
    if (kind === 'image') { // 누르면 원래 크기로, 누른 곳이 그대로 보이게. 창보다 작은 그림은 이미 원래 크기다
      const smaller = () => node.naturalWidth > node.clientWidth + 1 || seat.classList.contains('whole')
      const turn = (x = 0.5, y = 0.5) => { if (!smaller()) return; const on = seat.classList.toggle('whole'); if (on) seat.scrollTo(node.offsetWidth * x - seat.clientWidth / 2, node.offsetHeight * y - seat.clientHeight / 2); node.title = on ? '누르면 창에 맞춥니다' : '누르면 원래 크기로 봅니다' }
      node.onload = () => { if (smaller()) Object.assign(node, {tabIndex: 0, role: 'button', title: '누르면 원래 크기로 봅니다'}) }
      node.onclick = event => { const box = node.getBoundingClientRect(); turn((event.clientX - box.x) / box.width, (event.clientY - box.y) / box.height) }
      node.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); turn() } }
    }
    seat.replaceChildren(node); return shown
  }
  frame = shown.frame = el('iframe', '', {title: `${name || '파일'} 미리보기`}); frame.setAttribute('sandbox', 'allow-same-origin') // 스크립트는 돌지 않는다
  frame.onload = () => {
    const inside = frame.contentDocument, page = seen.kind === 'page'; frame.onload = null
    if (page) inside.head.append(el('style', '* { scrollbar-width: thin; scrollbar-color: #838b88 transparent; } ::highlight(found) { background-color: #f3dcae; } ::highlight(here) { background-color: #1c1b19; color: #fff; }'))
    else { inside.head.append(el('style', CSS)); tint(); watch.observe(document.documentElement, {attributes: true, attributeFilter: ['data-mode', 'data-theme']}); if (seen.kind === 'pdf') { inside.body.style.background = 'var(--shell)'; leaves(inside, seen, {more, changed}, urls) } else { inside.body.append(...draw[seen.kind](seen, urls)); loosen(inside.body) } }
    if (page) fit(inside)
    shown.size(grown); paging(inside)
    if (page) new ResizeObserver(() => scale(inside, grown)).observe(frame)
    inside.addEventListener('wheel', event => { if (!event.ctrlKey) return; event.preventDefault(); grow ? grow(-event.deltaY) : shown.size(step(grown, -event.deltaY)) }, {passive: false})
    inside.addEventListener('keydown', event => key?.(event))
    inside.addEventListener('click', event => {
      const link = event.target.closest('a'), tab = event.target.closest('[data-sheet]')
      if (link) { event.preventDefault(); if (seen.form === 'md' && web(link.href)) window.open(link.href) } // 교사의 브라우저에서 열린다(main.cjs)
      if (tab) { for (const page of inside.querySelectorAll('[data-page]')) page.hidden = page.dataset.page !== tab.dataset.sheet; for (const other of inside.querySelectorAll('[data-sheet]')) other.setAttribute('aria-current', other === tab); scale(inside, grown) }
    })
    changed?.()
  }
  frame.srcdoc = seen.kind === 'page' ? seen.html : BLANK
  seat.replaceChildren(frame); return shown
}
