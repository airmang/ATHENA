// 단축키로 뜨는 작은 입력창. 말과 자료를 메인 대화나 새 일에 맡긴다.
const $ = id => document.getElementById(id), say = $('say'), note = $('note'), hint = note.textContent
let sending = false, files = [], letters = [], guards = {main: true, new: true}, was = true, leaky = false // letters: 글자만 보내기로 한 사진, was: 앞서 본 곳이 가려서 보내는 곳이었는지, leaky: 이 PC에서 프로그램을 돌리는 플러그인이 켜져 있어 가린다고 장담하지 못한다
const tell = (text = '', fail = false) => { note.textContent = text || hint; note.classList.toggle('fail', fail) }
const to = () => document.querySelector('[name=to]:checked').value
const bare = f => guards[to()] && f.what && !letters.includes(f.file) // 가리지 못한 채 가는 자료
const cautioned = new Set() // 경고 창은 까닭 하나에 한 번만 띄우고, 자료를 모두 빼면 새로 센다
function careful(list) {
  const what = [...new Set(list.map(f => f.what).filter(Boolean))].filter(w => !cautioned.has(w))
  for (const w of what) cautioned.add(w)
  if (what.length) quick.caution({what}).catch(() => {})
}
// 보낼 곳이나 그곳의 보호가 바뀌면 부른다
function protect() {
  const now = guards[to()], list = files.map(f => f.file); now === was ? guard() : draw()
  if (now && !was && list.length) { files = files.filter(f => !/\.zip$/i.test(f.file)); bring('again', {files: list}) }
  was = now
}
const guard = () => { $('guard').textContent = guards[to()] ? leaky ? '프로그램을 돌리는 플러그인이 켜져 있어 개인정보 보호를 보장할 수 없습니다' : files.some(bare) ? '개인정보 보호 켜짐 · 가리지 못하는 자료가 있습니다' : '개인정보 보호 켜짐 · 이름, 연락처, 학번을 가려 보냅니다' : '개인정보 보호 꺼짐 · 가리지 않고 그대로 보냅니다' }
// 글과 자료가 늘면 그만큼만 창을 키운다.
function fit(first = false) {
  say.style.height = 'auto'; say.style.height = Math.min(say.scrollHeight + 2, 200) + 'px'
  return quick.fit({height: document.body.offsetHeight, first})
}
// 사진은 그림째 보낼지 읽은 글자만 보낼지 파일 옆에서 바꾼다. 글은 큰 창(screen.mjs how)과 같다.
function mark(f) {
  if (f.what !== '사진') return Object.assign(document.createElement('em'), {textContent: '가리지 못함', title: '이 파일은 이름과 개인정보를 다 가리지 못하고 AI에게 갑니다.'})
  const only = letters.includes(f.file), say = only ? '글자만 보냄' : '그림째 보냄'
  return Object.assign(document.createElement('button'), {type: 'button', className: only ? 'how' : 'how raw', textContent: say, ariaLabel: `${f.name} ${say}`, title: only ? '사진에서 읽은 글자만 이름을 가려 보냅니다. 누르면 그림째 보냅니다.' : 'AI가 사진을 눈으로 봅니다. 사진 속 이름과 얼굴은 가려지지 않습니다. 누르면 읽은 글자만 보냅니다.',
    onclick: () => { letters = only ? letters.filter(x => x !== f.file) : [...letters, f.file]; draw(); [...$('files').querySelectorAll('.how')].find(b => b.ariaLabel.startsWith(f.name + ' '))?.focus() }})
}
function draw() {
  if (!files.length) cautioned.clear()
  guard()
  $('files').hidden = !files.length
  $('files').replaceChildren(...files.map((f, k) => {
    const {file, name, look} = f, row = document.createElement('li'), label = document.createElement('span'), out = document.createElement('button')
    if (look) { const image = document.createElement('img'); image.src = look; image.alt = ''; row.append(image) }
    label.textContent = label.title = name; out.type = 'button'; out.textContent = '×'; out.className = 'out'; out.title = out.ariaLabel = `${name} 빼기`
    out.onclick = () => { if (sending) return; files = files.filter(f => f.file !== file); letters = letters.filter(x => x !== file); tell(); draw(); ($('files').querySelectorAll('.out')[Math.min(k, files.length - 1)] || say).focus() }
    row.append(label, ...(guards[to()] && f.what ? [mark(f)] : []), out)
    return row
  }))
  fit()
}
function write(text) { say.focus(); say.setRangeText((say.selectionStart && !/\s$/.test(say.value.slice(0, say.selectionStart)) ? '\n' : '') + text, say.selectionStart, say.selectionEnd, 'end'); fit() }
// 자료를 넣는 여러 길이 이 하나로 모인다.
const bringing = new Set() // 넣고 있는 자료. 보내기를 누르면 이것이 끝난 뒤에 보낸다
function bring(name, ask) { const got = put(name, ask); bringing.add(got); got.then(() => bringing.delete(got)) }
async function put(name, ask = {}) { // 넣지 못한 것이 있으면 거짓
  const veiled = guards[to()]
  try {
    const got = await quick[name]({...ask, to: to()})
    if (got.text) { write(got.text); return true }
    files = [...new Map([...files, ...got.files].map(f => [f.file, f])).values()]
    if (got.why || name !== 'again') tell(got.why, Boolean(got.why)) // 보호가 바뀌어 스스로 다시 살핀 것이면 보내지 못한 까닭을 지우지 않는다
    draw(); if (veiled && guards[to()]) careful(got.files)
    if (!veiled) { was = false; protect() } // 넣는 사이 가려서 보내는 곳으로 바꿨으면 이 자료도 살핀다
    return !got.why
  } catch (error) { tell(error.message, true); fit(); return false }
}
async function look(first = false) {
  const now = await quick.look(); if (sending) return // 그사이 보냈다. 받지 못하면 다시 본다
  leaky = now.leaky; guards = now; document.documentElement.dataset.theme = now.theme
  for (const {file, what} of now.late) for (const f of files) if (f.file === file) f.what = what
  if (now.late.length) draw()
  protect()
  $('copied').hidden = !now.copied; $('head').textContent = `(${now.copied.toLocaleString()}자)`; return fit(first)
}
$('form').onsubmit = async event => {
  event.preventDefault()
  if (sending) return
  if (!say.value.trim()) { tell('무엇을 할지 한 줄 적어 주세요.', true); return say.focus() }
  const plain = files.filter(f => f.what).map(f => f.file) // 누를 때 창에 보인 것만. 그 뒤에 들어온 가리지 못하는 자료는 보내지 않고 알린다
  sending = $('all').disabled = true; tell(SENDING) // 보내는 사이 고친 것이 지워지지 않게 잠근다
  try {
    while (bringing.size) if ((await Promise.all(bringing)).includes(false)) throw new Error(`${note.textContent} 아직 보내지 않았습니다.`)
    tell(SENDING); await quick.send({text: say.value, files: files.map(f => f.file), to: to(), protect: guards[to()], letters, plain})
  } catch (error) {
    sending = $('all').disabled = false; tell(error.message, true); fit(); look(); say.focus()
  }
}
say.onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); if (!event.repeat) $('form').requestSubmit() } }
say.oninput = () => { tell(); fit() }
const SENDING = '앞의 말을 살피고 보내는 중입니다. 다 보내면 이 창은 닫힙니다.'
const dropped = data => [...data?.files || []].map(file => quick.pathOf(file)).filter(Boolean)
say.onpaste = event => {
  $('copied').hidden = true; quick.copied({skip: true}); fit() // 손으로 붙여 넣었으니 같은 글을 또 권하지 않는다
  const text = event.clipboardData?.getData('text/plain') || '' // 엑셀 칸처럼 글과 그림이 함께 오면 글로 받는다(screen.mjs와 같다)
  const list = dropped(event.clipboardData), image = !text.trim() && [...event.clipboardData?.items || []].some(item => item.kind === 'file' && item.type.startsWith('image/'))
  if (list.length || image) { event.preventDefault(); return list.length ? bring('drop', {files: list}) : bring('paste') }
  if (text.length > 3000) { event.preventDefault(); bring('long', {text}) } // 큰 창처럼 긴 글은 자료로 넣는다
}
document.addEventListener('dragover', event => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); event.dataTransfer.dropEffect = sending ? 'none' : 'copy' }) // 끌어 온 글은 입력칸이 받는다
document.addEventListener('drop', event => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); const list = dropped(event.dataTransfer); if (list.length && !sending) bring('drop', {files: list}) })
$('copied').onclick = () => { $('copied').hidden = true; bring('copied') }
$('pick').onclick = () => bring('pick')
$('open').onclick = () => quick.open()
for (const choice of document.querySelectorAll('[name=to]')) choice.onchange = () => { protect(); tell(); fit() }
window.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.isComposing && !sending) { event.preventDefault(); quick.close({keep: Boolean(say.value.trim() || files.length)}) } })
window.addEventListener('focus', () => { if (!sending) { look(); if (document.activeElement === document.body) say.focus() } })
// 쓴 것이 없으면 숨겨 두지 않고 닫는다.
document.addEventListener('visibilitychange', () => { if (document.hidden && !say.value.trim() && !files.length && !sending) quick.rest() })
look(true).then(() => say.focus())
