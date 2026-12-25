// 입력칸의 진행 방식. 바로 하기, 계획 먼저, 고치기 전에 묻기 가운데 하나만 골라져 있다.
// 계획 먼저는 지금 쓰는 말에만 걸리고, 계획을 받은 일은 시작할 때까지 그대로다. 고치기 전에 묻기는 설정과 같은 값이라 모든 일에 걸린다.
// plan: 지금 자리가 계획 먼저인지. setPlan: 그것을 바꾸는 일. setConfirm: 고치기 전에 묻기를 켜고 끄고 새 값을 주는 일.
export function ways({plan, setPlan, setConfirm}) {
  const button = document.getElementById('ask'), menu = document.getElementById('ways')
  let confirm = false
  const now = () => plan() ? 'plan' : confirm ? 'confirm' : 'go'
  const WAYS = [['go', '바로 하기', '묻지 않고 끝까지 합니다. 넣은 자료는 사본으로 일하고, 개인정보 보호를 끈 일에서 고른 작업 폴더에서는 원본을 고칩니다'], ['plan', '계획 먼저', '아무것도 바꾸지 않고 할 일부터 보여 드립니다. 보고 나서 시작합니다'], ['confirm', '고치기 전에 묻기', '있던 문서를 고칠 때 바뀔 곳을 보여 드리고, 적용을 눌러야 바꿉니다. 새 문서 만들기와 예약한 일은 묻지 않습니다. 작업 폴더의 파일은 바뀔 곳을 보여 드리지 않고 원본을 고칩니다']]
  const rows = WAYS.map(([way, name, about]) => {
    const row = Object.assign(document.createElement('button'), {type: 'button', role: 'menuitemradio', onclick: () => pick(way)})
    row.append(Object.assign(document.createElement('span'), {textContent: name}), Object.assign(document.createElement('small'), {textContent: about}))
    return row
  })
  menu.replaceChildren(...rows)
  function draw(next = confirm) {
    confirm = next === true
    const way = now()
    button.textContent = WAYS.find(w => w[0] === way)[1]; button.classList.toggle('on', way !== 'go'); button.setAttribute('aria-expanded', !menu.hidden)
    WAYS.forEach(([name], n) => rows[n].setAttribute('aria-checked', name === way))
  }
  function fold(back) { if (menu.hidden) return false; menu.hidden = true; draw(); if (back) button.focus(); return true }
  function pick(way) {
    const was = now()
    setPlan(way === 'plan')
    // 계획 먼저에서 바로 하기를 고르면 계획만 푼다. 모든 일에 걸린 고치기 전에 묻기는 그것이 보일 때 골라야 꺼진다
    if (way === 'confirm' ? !confirm : way === 'go' && was === 'confirm') setConfirm(way === 'confirm').then(draw).catch(() => {}) // 못 바꾼 까닭은 부르는 쪽이 알린다
    draw(); fold(true)
  }
  button.onclick = () => { if (fold()) return; menu.hidden = false; draw(); rows.find(r => r.ariaChecked === 'true').focus() }
  menu.onkeydown = event => {
    const step = {ArrowDown: 1, ArrowUp: -1}[event.key]
    if (step) { event.preventDefault(); rows[(rows.indexOf(document.activeElement) + step + rows.length) % rows.length].focus() } else if (event.key === 'Tab') fold()
  }
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#ask, #ways')) fold() })
  draw()
  return {draw, fold}
}
