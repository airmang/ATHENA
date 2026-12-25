// 설정의 일반, 알림, 단축키, 화면 모양(테마·글씨체·글자 크기), 저장, 정보. 고르면 바로 적용하고 이 PC에 기억한다.
const $ = id => document.getElementById(id)
const sizes = {0.9: '작게', 1: '보통', 1.1: '크게', 1.25: '더 크게', 1.5: '가장 크게'}
const modeNames = {light: '밝게 (기본)', dark: '어둡게', system: '시스템 설정 따르기'}
const themeNames = {inkgold: '먹과 금 (기본)', oxblood: '옥스블러드', clay: '아테네 토기', aubergine: '깊은 자색'}
const fontNames = {hahmlet: '함렛 + Pretendard (기본)', maruburi: '마루 부리 + Pretendard', gowun: '고운 바탕 + Pretendard', notoserif: '본명조 + Pretendard', songmyung: '송명 + IBM Plex Sans KR', sans: 'Pretendard 단일'}

export function prefs(call) {
  const fields = [...document.querySelectorAll('[data-pref]')]
  function show(now) {
    const dark = typeof now.dark === 'boolean' ? now.dark : now.mode === 'dark' || (now.mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.dataset.mode = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = now.theme || 'inkgold'
    document.documentElement.dataset.font = now.font || 'hahmlet'
    for (const field of fields) {
      const value = now[field.dataset.pref]
      if (field.type === 'checkbox') field.checked = value === true; else if (field.type === 'radio') field.checked = field.value === (value || 'tray'); else if (value !== undefined) field.value = value
    }
    const fill = (id, list, names, current) => {
      const box = $(id); if (!box || !list) return
      box.replaceChildren(...list.map(v => Object.assign(document.createElement('option'), {value: v, textContent: names[v] || v, selected: v === current})))
    }
    fill('mode-pick', now.modes, modeNames, now.mode || 'light')
    fill('theme-pick', now.themes, themeNames, now.theme || 'inkgold')
    fill('font-pick', now.fonts, fontNames, now.font || 'hahmlet')
    const zoomBox = $('zoom-pick') || $('font').querySelector('select[data-pref="zoom"]')
    if (zoomBox) zoomBox.replaceChildren(...now.zooms.map(zoom => Object.assign(document.createElement('option'), {value: zoom, textContent: `${sizes[zoom]} (${Math.round(zoom * 100)}%)`, selected: zoom === now.zoom})))
    // 로그인할 때 켜기는 설치한 앱에서만 고른다. 스토어 앱은 윈도 설정에서 바꾼다.
    $('login').hidden = typeof now.login !== 'boolean'; $('login-store').hidden = now.login !== 'store'; $('login').previousElementSibling.hidden = now.login === null
    for (const name in now.keyOn) { $(`key-${name}`).hidden = !now[name] || now.keyOn[name]; $(`use-${name}`).indeterminate = !!now[name] && !now.keyOn[name]; /* 켜 두었지만 걸지 못했으면 켜진 것처럼 보이지 않게 한다 */ document.querySelector(`[data-key=${name}]`).textContent = now.keys[name].replace('Control', 'Ctrl') }
    $('home').textContent = now.home; $('version').textContent = `아테나 ${now.version}`
  }
  // 지운 스킬과 양식이 남아 있을 때만 비우는 단추를 보인다.
  const kept = async () => { const n = await call('kept'); if (!n && document.activeElement === $('emptykept')) $('storage').querySelector('.folder').focus(); $('emptykept').hidden = !n; $('emptykept').querySelector('small').textContent = `지운 스킬과 양식, 공통 자료 ${n}개가 이 PC에 남아 있습니다` }
  const draw = async () => { show(await call('prefs')); await kept() }
  $('emptykept').onclick = () => call('emptyKept').then(kept, kept).catch(() => {})
  for (const field of fields) field.onchange = () => {
    const value = field.type === 'checkbox' ? field.checked : field.dataset.pref === 'zoom' ? Number(field.value) : field.value
    call('setPrefs', {[field.dataset.pref]: value}).then(show, draw)
  }
  // 단축키 바꾸기. 누르면 다음에 누르는 글쇠를 받는다. Esc를 누르거나 다른 곳을 누르면 그만둔다.
  const HOW = 'Ctrl, Alt, Shift 가운데 둘 이상과 글자, 숫자, Space, F1~F11 가운데 하나를 함께 눌러 주세요.'
  let stop = null // 받는 중이면 그만두는 함수
  for (const button of document.querySelectorAll('[data-rekey]')) button.onclick = () => {
    // 받는 동안에는 걸어 둔 단축키를 잠시 푼다. 그래야 지금 쓰는 단축키를 눌러도 창이 뜨지 않고 여기서 받는다.
    const end = () => { stop = null; removeEventListener('keydown', press, true); removeEventListener('blur', end); button.onblur = null; button.textContent = '바꾸기'; return call('restKeys', {rest: false}).catch(() => {}) }
    const press = event => {
      event.preventDefault(); event.stopImmediatePropagation()
      if (event.key === 'Escape') return end()
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key) || event.repeat) return
      const code = event.code, key = /^(Key[A-Z]|Digit\d)$/.test(code) ? code.at(-1) : /^(Space|F[1-9]|F1[01])$/.test(code) ? code : ''
      const mods = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift'].filter(Boolean)
      if (!key || mods.length < 2 || event.metaKey) { button.textContent = HOW; return }
      end().then(() => call('setKey', {name: button.dataset.rekey, key: [...mods, key].join('+')})).then(now => { $('notice').hidden = true; show(now) }, draw) // 바뀌었으면 앞서 난 실패 알림을 거둔다
    }
    if (stop) { const mine = stop.button === button; stop(); if (mine) return } // 받는 중에 다시 누르면 그만둔다
    button.textContent = '새 단축키를 눌러 주세요. Esc를 누르면 그만둡니다.'
    addEventListener('keydown', press, true); addEventListener('blur', end); button.onblur = end; stop = Object.assign(end, {button})
    call('restKeys', {rest: true}).catch(() => {})
  }
  $('login-store').onclick = () => call('windows', {page: 'startupapps'}).catch(() => {})
  $('alerts').querySelector('button').onclick = () => call('windows', {page: 'notifications'}).catch(() => {})
  $('storage').querySelector('.folder').onclick = () => call('openHome').catch(() => {})
  agent.onPrefs(() => draw().catch(() => {})) // 보기 메뉴나 단축키로 글자 크기를 바꿨다
  return draw
}
