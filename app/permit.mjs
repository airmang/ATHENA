// 보호를 끈 일의 입력칸에 보이는 명령 허락 방식. 늘 묻기, 위험할 때만 묻기, 묻지 않기 가운데 하나다. 고른 것은 그 일에만 걸린다.
// at: 지금 자리의 방식. 보호를 켠 일과 예약한 일처럼 고를 것이 없으면 null을 준다. set: 바꾸는 일.
const WAYS = [['always', '늘 묻기', '명령과 파일 고치기를 할 때마다 묻습니다'], ['', '위험할 때만 묻기', '폴더를 통째로 지우는 것처럼 크게 위험한 명령만 묻습니다'], ['never', '묻지 않기', '이 일에서는 위험한 명령도 묻지 않고 합니다']]
export function permission({at, set}) {
  const button = document.getElementById('permission'), menu = document.getElementById('permissions')
  const make = (tag, props, ...inside) => { const node = Object.assign(document.createElement(tag), props); node.append(...inside); return node }
  const items = () => [...menu.querySelectorAll('button')]
  function draw() {
    const way = at()
    button.hidden = way === null; if (way === null) menu.hidden = true
    const name = WAYS.find(w => w[0] === (way || ''))[1]; button.replaceChildren('명령', make('span', {textContent: `: ${name}`})); button.setAttribute('aria-label', `명령: ${name}`) // 입력칸이 좁으면 평소의 방식은 이름만 줄인다(style.css)
    button.classList.toggle('on', way === 'never'); button.setAttribute('aria-expanded', !menu.hidden)
  }
  function fold(back) { if (menu.hidden) return false; menu.hidden = true; draw(); if (back) button.focus(); return true }
  function pick(way) { set(way).then(draw).catch(() => {}); fold(true) } // 못 바꾼 까닭은 부르는 쪽이 알린다
  function list() {
    menu.setAttribute('role', 'menu')
    menu.replaceChildren(...WAYS.map(([way, name, about]) => make('button', {type: 'button', role: 'menuitemradio', ariaChecked: String(way === at()), onclick: () => way === 'never' && at() !== 'never' ? warn() : pick(way)}, make('span', {textContent: name}), make('small', {textContent: about}))))
    menu.querySelector('[aria-checked=true]').focus()
  }
  // 켜기 전에 무엇이 달라지는지 알린다. 그만두면 고르던 데로 돌아간다
  function warn() {
    menu.setAttribute('role', 'group')
    const stay = make('button', {type: 'button', textContent: '그만두기', onclick: list})
    menu.replaceChildren(make('strong', {textContent: '묻지 않기를 켤까요?'}),
      make('p', {textContent: '폴더를 통째로 지우거나 선생님 파일을 덮어쓰는 명령도 묻지 않고 합니다. 이렇게 지운 파일은 휴지통에 남지 않습니다.'}),
      make('p', {textContent: '이 일에만 걸리고, 끄거나 앱을 새로 켤 때까지 입력칸에 "명령: 묻지 않기"로 보입니다. 이미 떠 있는 물음에는 답하셔야 합니다. 앱이 막아 둔 것은 그대로 막습니다.'}),
      make('div', {className: 'row'}, make('button', {type: 'button', textContent: '켜기', onclick: () => pick('never')}), stay))
    stay.focus()
  }
  button.onclick = () => { if (fold()) return; menu.hidden = false; draw(); list() }
  menu.onkeydown = event => {
    const step = {ArrowDown: 1, ArrowUp: -1}[event.key], all = items()
    if (step) { event.preventDefault(); all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus() }
  }
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#permission, #permissions')) fold() })
  return {draw, fold}
}
