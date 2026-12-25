// 오늘 화면의 "새로 받은 파일". 고른 폴더에 새로 생긴 문서를 보이고, 고른 것을 새 일의 입력칸에 놓는다. 보내는 것은 교사가 누른다.
// 이 PC의 이름과 날짜만 읽는다. AI를 부르지 않고 알림도 띄우지 않는다.
import {once, words} from './files.mjs'

const FEW = 3 // 처음에 보이는 수. 챙길 것이 첫 화면에서 밀려나지 않게 나머지는 눌러서 편다
// hand: 새 일을 열어 파일을 넣는다(screen.mjs). 무엇을 시킬지는 권하지 않고 교사가 적는다. 하나라도 들어갔으면 참이다. see: 그 파일을 파일 화면에서 보인다. files: 파일 화면을 연다
export function receiving({call, quiet, el, notice, board, hand, see, files}) {
  const box = el('section', '', {id: 'inbox', ariaLabel: '새로 받은 파일', hidden: true}), picked = new Set()
  let now = null, drawn = '', all = false
  board.insertBefore(box, board.querySelector('.week'))
  const button = (text, onclick, props = {}) => el('button', text, {type: 'button', onclick, ...props})
  const load = once(async () => { now = await call('fileInbox'); draw() })
  // 고를 폴더를 파일 화면에 가지 않고 여기서 더한다. 새로 받은 것이 없으면 이 칸이 사라지므로 알린다
  const add = what => quiet(call('fileAdd', what).then(load).then(() => { if (box.hidden) notice('폴더를 더했습니다. 새로 받은 파일이 생기면 여기에 보입니다.'); else (box.querySelector('input') || box.querySelector('p button')).focus() }))
  function draw() {
    const key = JSON.stringify([now, all, new Date().toDateString()])
    if (key === drawn) return // 고르는 중에 다시 그려 초점을 잃지 않게, 바뀌었을 때만 그린다
    drawn = key; box.hidden = !now.none && !now.list.length
    for (const path of picked) if (!now.list.some(f => f.path === path)) picked.delete(path)
    const head = el('h2', '새로 받은 파일'), held = box.contains(document.activeElement) && document.activeElement.dataset.at
    if (now.none) { const line = el('p', '폴더를 고르면 새로 받은 파일이 여기에 보입니다. '); line.append(button('다운로드 폴더 더하기', () => add({key: 'downloads'})), ' ', button('다른 폴더 고르기', () => add({}))); return box.replaceChildren(head, line) }
    head.append(button(now.more ? '나머지는 파일에서 보기' : '파일 열기', files))
    const list = el('ul'), go = button('새 일에 넣기', () => { const paths = [...picked]; quiet(call('fileUse', {paths}).then(async list => { if (await hand(list)) { picked.clear(); drawn = '' } })) }, {className: 'go'}), off = button('보지 않기', () => quiet(call('filePass', {paths: [...picked]}).then(load).then(() => (box.querySelector('input') || board.querySelector('h1')).focus())), {title: '이 목록에서만 뺍니다. 파일은 그대로 남습니다'})
    const count = () => { go.disabled = off.disabled = !picked.size; go.textContent = picked.size ? `${picked.size}개를 새 일에 넣기` : '새 일에 넣기' }
    const shown = now.list.filter((f, n) => all || n < FEW || picked.has(f.path)), rest = now.list.length - shown.length
    list.append(...shown.map(f => {
      const row = el('li'), label = el('label', '', {title: f.name}), check = el('input', '', {type: 'checkbox', checked: picked.has(f.path), onchange: () => { check.checked ? picked.add(f.path) : picked.delete(f.path); count() }}), look = button('보기', () => see(f.path), {ariaLabel: `${f.name} 미리 보기`})
      check.dataset.at = f.path; look.dataset.at = `보기 ${f.path}`; label.append(check, el('b', f.name), el('small', `${f.kind} · ${words.date(f.at)}`)); row.append(label, look); return row
    }))
    const acts = el('div'); acts.append(go, off, ...(rest ? [button(`${rest}개 더 보기`, () => { all = true; draw(); box.querySelectorAll('input')[FEW]?.focus() })] : [])); count()
    box.replaceChildren(head, list, acts)
    if (held) [...box.querySelectorAll('[data-at]')].find(x => x.dataset.at === held)?.focus()
  }
  return {load}
}
