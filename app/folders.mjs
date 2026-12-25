// 작업 폴더의 화면. 입력칸의 "작업 폴더" 단추와 메뉴, 대화에 붙는 "바꾼 파일"과 되돌리기. 하는 일은 folders.cjs에 있다.
const name = folder => folder.split(/[\\/]/).filter(Boolean).pop() || folder

// 이 말(m) 아래에 붙일 바꾼 파일. 교사가 한 말의 때로 적혀 있어, 그 말에 이어진 마지막 답 아래에 보인다. 되돌린 것은 되돌렸다는 말 아래에 보인다.
export function editsAt(work, m) {
  if (!work?.edits?.length) return null
  const list = work.messages, own = o => o.who === 'teacher' || work.edits.some(e => e.back && e.at === o.at)
  if (work.edits.some(e => e.back && e.at === m.at)) return work.edits.find(e => e.at === m.at)
  const n = list.indexOf(m), head = list.slice(0, n + 1).findLast(own)
  return head && (n === list.length - 1 || own(list[n + 1])) ? work.edits.find(e => !e.back && e.at === head.at) || null : null
}

// 이 말(at)부터 AI가 바꾼 것 가운데 그 앞으로 되돌릴 것. n: 되돌리기 시작할 폴더의 차례, docs: 고친 문서와 그 앞의 판(mine: 그 뒤에 교사가 손댔다).
// 새로 만든 문서와, 누가 고쳤는지 적기 전의 앱이 만든 판(ai가 없다)이 섞인 문서는 그대로 둔다. 마지막에 이미 그 앞으로 되돌린 폴더와, 지금 내용이 그때와 같은 문서는 되돌릴 것이 아니다.
export function rewindable(work, at) {
  const first = work?.edits?.find(e => !e.back && e.at >= at), done = work?.edits?.find(e => e.n === work.edits.at(-1).to) // done: 마지막에 한 것이 되돌리기면 되돌리기 시작한 자리. 되돌리기를 취소한 것(back)은 다시 되돌릴 수 있다
  const docs = (work?.documents || []).flatMap(({name, versions}) => {
    const k = versions.findIndex(v => v.ai && v.at > at), old = versions[k - 1]
    return old && !versions.some(v => v.at > at && v.ai === undefined) && old.hash !== versions.at(-1).hash ? [{name, old, mine: versions.slice(k).some(v => !v.ai)}] : []
  })
  return {n: first && !(done && !done.back && done.n <= first.n) ? first.n : null, docs}
}
const LATE = '일이 도중에 끊겨, 그 뒤 직접 고치거나 새로 만든 파일도 함께 되돌아갈 수 있습니다' // 끝난 때를 놓치고 늦게 적은 말(late)에 붙인다
// 고쳐 다시 보내는 자리에서 묻는 말. 되돌릴 것이 없으면 빈 글이다. 하는 중인 말이 바꾼 것은 멈춘 뒤에야 알 수 있어 수 없이 먼저 묻는다.
export function rewinding(work, at) {
  const {n, docs} = rewindable(work, at)
  if (work?.state === 'working' && (n || work.folders?.length || work.documents?.length)) return '그사이 고친 파일과 문서도 그때로 되돌리기'
  const count = docs.filter(d => !d.mine).length, what = [...(n || work?.editing ? ['폴더의 파일'] : []), ...(count ? [`고친 문서 ${count}개`] : [])]
  return what.length ? `${what.join('과 ')}도 그때로 되돌리기${n && work.edits.some(e => e.late && e.n >= n) || work?.editing ? `. ${LATE}` : ''}` : ''
}

// now: 지금 보는 일, folders·setFolders: 새 일의 쓰던 글에 딸린 폴더, bare: 보호를 끈 새 일인지, hidden: 단추를 숨길 때, permission: 명령 허락 방식(permit.mjs), count: 고른 폴더의 수를 알리는 일
export function folding({$, el, call, quiet, notice, opened, now, folders, setFolders, bare, hidden, busy, reload, permission = () => '', count = () => {}}) {
  const button = $('folderpick'), menu = $('foldermenu')
  const open = () => now() ? !now().protect : bare(), list = () => now() ? now().folders || [] : folders()
  const set = next => now() ? call('setFolders', {id: now().id, folders: next}).then(reload) : Promise.resolve(setFolders(next))
  const undo = (id, n) => quiet(call('undoFolder', {id, n}).then(reload))
  const link = (text, onclick, more = {}) => el('button', text, {type: 'button', className: 'link', onclick, ...more})
  const close = back => { if (menu.hidden) return; menu.hidden = true; draw(); if (back) (button.checkVisibility() ? button : $('put')).focus() }
  // 고를 때 함께 물어 큰 파일이 있으면 바로 알린다
  const pick = () => quiet(call('pickFolders', {folders: list()}).then(async out => {
    if (!out) return
    await set(out.folders); draw()
    if (out.unread.length) notice(`읽지 못해 사본을 남기지 않는 폴더가 있습니다: ${out.unread.slice(0, 3).join(', ')}${out.unread.length > 3 ? ' 등' : ''}`, true)
    if (out.big.length) notice(`100MB가 넘는 파일 ${out.big.length}개는 사본을 남기지 않습니다. 내용이 바뀌면 되돌릴 수 없습니다: ${out.big.slice(0, 3).join(', ')}${out.big.length > 3 ? ' 등' : ''}`, true)
  }))
  function draw() {
    button.hidden = hidden() || !open(); if (button.hidden) menu.hidden = true
    const mine = list()
    button.textContent = !mine.length ? '작업 폴더' : mine.length === 1 ? `폴더: ${name(mine[0])}` : `폴더 ${mine.length}개`
    button.title = mine.join('\n') || 'AI가 사본이 아니라 원본을 바로 정리하고 고칠 폴더를 고릅니다'; button.classList.toggle('on', mine.length > 0); count(button.hidden ? 0 : mine.length)
    button.setAttribute('aria-expanded', !menu.hidden)
    if (menu.hidden) return
    const held = menu.contains(document.activeElement)
    const working = busy(), edits = now()?.edits || []
    menu.replaceChildren(el('h3', '작업 폴더'),
      ...mine.map(folder => { const row = el('div', '', {className: 'place'}), at = el('span'); at.append(el('b', name(folder)), el('small', folder)); row.append(at, el('button', '×', {type: 'button', title: `${name(folder)} 빼기`, ariaLabel: `${name(folder)} 빼기`, disabled: working, onclick: () => quiet(set(list().filter(f => f !== folder)).then(draw))})); return row }),
      link(mine.length ? '폴더 더 고르기' : '폴더 고르기', pick, {disabled: working}),
      el('p', working ? '지금 하는 일이 끝나면 바꿀 수 있습니다.' : `${permission() === 'always' ? '"명령: 늘 묻기"로 해 두어 고른 폴더 안의 파일도 고칠 때마다 먼저 묻습니다.' : '고른 폴더 안의 파일은 묻지 않고 바로 고치고 새로 만듭니다.'} 말할 때마다 사본을 남겨 두어 되돌릴 수 있습니다.${{always: '', never: ' "명령: 묻지 않기"로 해 두어 지우는 명령도 묻지 않습니다.'}[permission()] ?? ' 파일을 지우는 명령은 대부분 먼저 묻습니다.'}`),
      ...(edits.length ? [el('h3', '이 일이 바꾼 파일'), el('p', `지금까지 ${edits.filter(e => !e.back).length}번에 걸쳐 바꿨습니다. 말마다 바꾼 파일은 대화의 답 아래에 있습니다.`), link('이 일을 시작하기 전으로 되돌리기', () => undo(now().id, edits[0].n), {disabled: working})] : []))
    if (held && !menu.contains(document.activeElement)) (menu.querySelector('button:enabled') || button).focus()
  }
  button.onclick = () => { menu.hidden = !menu.hidden; draw(); if (!menu.hidden) menu.querySelector('.link:enabled')?.focus() }
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#folderpick, #foldermenu')) close() })
  // 답 아래의 바꾼 파일 목록
  const box = (work, edit) => {
    const key = `edit/${work.id}/${edit.n}`, out = el('details', '', {className: 'did edits', open: opened.has(key)}), rows = el('ul')
    out.ontoggle = () => out.open ? opened.add(key) : opened.delete(key)
    rows.append(...edit.list.map(({kind, path, from}) => { const row = el('li', path); row.prepend(el('b', kind)); if (from) row.append(el('small', `전에는 ${from}`)); return row }), ...(edit.count > edit.list.length ? [el('li', `그 밖에 ${edit.count - edit.list.length}개`)] : []), ...(edit.back ? [] : [el('li', edit.late ? `${LATE}.` : 'AI가 일하는 동안 직접 저장한 파일도 여기에 들어 있을 수 있습니다.')]))
    out.append(el('summary', `${edit.back ? '되돌리며' : '작업 폴더에서'} 바꾼 파일 ${edit.count}개`), rows)
    if (edit.back && work.edits.find(e => e.n > edit.n && e.at !== edit.at)?.back) return [out] // 바로 뒤에 또 뒤집었으면 그쪽 단추만 둔다. 나눠서 끝낸 되돌리기는 때(at)가 같다
    return [out, link(edit.back === 'off' ? '다시 되돌리기' : edit.back ? '되돌리기 취소' : '이 말 앞으로 파일 되돌리기', () => undo(work.id, edit.n), {disabled: work.state === 'working', title: edit.back ? `되돌리기 전의 파일로 다시 바꿉니다${edit.at === work.edits.at(-1).at ? '' : '. 그 뒤에 바꾼 파일도 함께 돌아갑니다'}` : '이 말과 그 뒤에 바꾼 파일을 이 말을 하기 전으로 되돌립니다. 나눈 대화는 그대로 있습니다' + (work.edits.some(e => e.late && e.n >= edit.n) ? `. ${LATE}` : '')})]
  }
  return {draw, close, box}
}
