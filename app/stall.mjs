// 서식을 견본 그림으로 늘어놓고 고르는 두 자리(내 서식, 서식 마켓)에서 쓰는 셈. 화면은 screen.mjs가 그린다.

export const HUES = {먹: '#2b2b2b', 초록: '#2f5a41', 파랑: '#1f4e6b', 자주: '#6b2142', 갈색: '#8a5a2e'}
export const MANY = 20 // 서식이 이만큼 되기 전에는 찾기와 색 고르기를 보이지 않는다

// 제목 색이 다섯 가지 가운데 어디에 드는지
export function hueOf({ink}) {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(ink.slice(at, at + 2), 16)), top = Math.max(r, g, b), gap = top - Math.min(r, g, b)
  if (gap < 24 || gap / top < 0.2) return '먹'
  const turn = (top === r ? (g - b) / gap : top === g ? (b - r) / gap + 2 : (r - g) / gap + 4) * 60, at = (turn + 360) % 360
  return at < 60 ? '갈색' : at < 170 ? '초록' : at < 265 ? '파랑' : at < 350 ? '자주' : '갈색'
}
// 고른 색과 찾는 말에 맞는 서식. 낱말은 이름, 설명, 올린 사람, 색, 글꼴 가운데 어디에 있어도 된다.
export function sift(papers, {hue = '', say = ''} = {}) {
  const words = say.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return papers.filter(({name, about = '', by = '', look}) => {
    const at = hueOf(look), all = [name, about, by, at, look.body, look.label].join(' ').toLowerCase()
    return (!hue || at === hue) && words.every(word => all.includes(word))
  })
}
// 견본의 첫 쪽만 틀에 맞춰 보인다. 작은 그림에서는 안내 줄과 둘째 쪽이 보이지 않는다.
export const cover = html => html.replace('</head>', '<style>html, body { margin: 0 !important; padding: 0 !important; overflow: hidden; background: #fff; } body::before, body::after, body > :not(#hwpx-preview-page-1) { display: none !important; } #hwpx-preview-page-1 { margin: 0 !important; border: 0; box-shadow: none; }</style></head>')
