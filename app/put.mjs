// 입력칸이 좁으면(문서를 열었을 때) 자료, 폴더, 작업 폴더를 넣고 고르는 단추를 "넣기" 하나로 묶는다. 좁은지는 style.css의 @container가 정하고, 넓으면 단추가 그대로 줄에 선다.
export function putting() {
  const button = document.getElementById('put'), menu = document.getElementById('puts')
  const items = () => [...menu.querySelectorAll('button')].filter(b => b.checkVisibility() && !b.disabled)
  const turn = on => { menu.classList.toggle('open', on); button.setAttribute('aria-expanded', on) }
  function fold(back) { if (!menu.classList.contains('open')) return false; turn(false); if (back) button.focus(); return true }
  button.onclick = () => { if (fold()) return; turn(true); items()[0].focus() }
  menu.addEventListener('click', event => { if (event.target.closest('button') && menu.contains(document.activeElement)) fold(true); else fold() }) // 고른 단추가 다른 상자를 열어 초점을 옮겼으면 그대로 둔다
  menu.onkeydown = event => {
    const step = {ArrowDown: 1, ArrowUp: -1}[event.key], all = items()
    if (!menu.classList.contains('open')) return
    if (step) { event.preventDefault(); all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus() } else if (event.key === 'Tab') fold()
  }
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#put, #puts')) fold() })
  // folders: 고른 작업 폴더의 수. AI가 원본을 고치는 중이라 묶어 두어도 보이게 한다
  return {fold, draw: folders => { button.textContent = folders ? `넣기 · 폴더 ${folders}개` : '넣기'; button.classList.toggle('on', folders > 0) }}
}
