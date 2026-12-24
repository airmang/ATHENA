// 단축키로 뜨는 작은 입력창. 말만 메인 대화에 맡긴다.
const say = document.getElementById('say'), note = document.getElementById('note'), hint = note.textContent
let sending = false
const tell = (text, fail = false) => { note.textContent = text; note.classList.toggle('fail', fail) }
say.onkeydown = async event => {
  if (event.isComposing) return
  if (event.key !== 'Enter' || event.shiftKey) return
  event.preventDefault()
  if (sending || !say.value.trim()) return
  sending = say.readOnly = true // 보내는 사이 더 쓴 글이 지워지지 않게 잠근다
  try {
    tell(await quick.send(say.value)); say.value = ''
    setTimeout(() => quick.close(), 1200)
  } catch (error) { tell(error.message, true); sending = say.readOnly = false }
}
say.oninput = () => { if (!sending) tell(hint) }
document.getElementById('open').onclick = () => quick.open()
window.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); quick.close() } })
window.addEventListener('focus', () => say.focus())
// 쓴 것이 없으면 숨겨 두지 않고 닫는다.
window.addEventListener('blur', () => { if (!say.value.trim() && !sending) quick.rest() })
