// 터미널 창의 화면. 그리기와 글쇠는 xterm이 하고, 셸은 앱(term.cjs)이 돌린다.
import {Terminal} from './xterm/xterm.mjs'
import {FitAddon} from './xterm/addon-fit.mjs'

const dark = matchMedia('(prefers-color-scheme: dark)')
// 바탕과 글자는 앱의 색을 따르고, 셸이 칠하는 색은 두 바탕에서 모두 읽히는 것으로 둔다
const colors = () => {
  document.documentElement.dataset.mode = dark.matches ? 'dark' : 'light'
  const style = getComputedStyle(document.body), of = name => style.getPropertyValue(name).trim()
  const paint = dark.matches ? {black: '#5c6370', red: '#f08a80', green: '#8fc98f', yellow: '#e5c07b', blue: '#82b1ee', magenta: '#d39be0', cyan: '#6fc3cc', white: '#dcdfe4'} : {black: '#24292f', red: '#b3261e', green: '#1f6f43', yellow: '#7a5b00', blue: '#1f5aa8', magenta: '#83338f', cyan: '#1b6b75', white: '#565d64'}
  return {background: of('--sheet'), foreground: of('--ink'), cursor: of('--ink'), cursorAccent: of('--sheet'), selectionBackground: dark.matches ? '#4a5a6a' : '#c5d6e6',
    ...paint, ...Object.fromEntries(Object.entries(paint).map(([name, color]) => ['bright' + name[0].toUpperCase() + name.slice(1), color]))}
}
const shell = new Terminal({fontFamily: "'Cascadia Mono', Consolas, 'D2Coding', 'Malgun Gothic', monospace", fontSize: 14, scrollback: 5000, theme: colors(), minimumContrastRatio: 4.5, ...(term.build && {windowsPty: {backend: 'conpty', buildNumber: term.build}})}), fit = new FitAddon()
shell.loadAddon(fit); shell.open(document.getElementById('seat'))
dark.onchange = () => { shell.options.theme = colors() }
// 고른 글이 있으면 Ctrl+C는 복사이고, 없으면 하던 명령을 멈춘다. Ctrl+V는 붙여넣기다
shell.attachCustomKeyEventHandler(event => {
  if (event.type !== 'keydown' || !event.ctrlKey || event.altKey) return true
  if (event.code === 'KeyV') return false
  if (event.code === 'KeyC' && (shell.hasSelection() || event.shiftKey)) { document.execCommand('copy'); shell.clearSelection(); event.preventDefault(); return false }
  return true
})
// 줄이 바뀌는 글은 붙이자마자 셸이 돌린다. 웹에서 베낀 글에는 보이지 않던 명령이 들었을 수 있어 먼저 보인다. 끝의 줄 바꿈과, 눌러서 돌린 것처럼 셸을 속이는 제어 글자는 뺀다
addEventListener('paste', event => {
  event.preventDefault(); event.stopImmediatePropagation()
  const text = event.clipboardData.getData('text/plain').replace(/[^\P{Cc}\t\r\n]/gu, '').replace(/[\r\n]+$/, '')
  if (!/[\r\n]/.test(text) || confirm(`여러 줄을 붙여 넣으면 바로 실행됩니다. 붙여 넣을까요?\n\n${text.length > 600 ? `${text.slice(0, 600)}\n… (${text.length.toLocaleString()}자)` : text}`)) shell.paste(text)
}, true)
shell.onData(term.write); shell.onResize(({cols, rows}) => term.size({cols, rows}))
term.on('text', text => shell.write(text)); term.on('off', text => shell.write(`\r\n\r\n${text}\r\n`)); term.on('clear', () => shell.reset())
new ResizeObserver(() => { if (innerWidth > 40 && innerHeight > 40) fit.fit() }).observe(document.getElementById('seat'))
addEventListener('focus', () => shell.focus()); shell.focus() // 화면이 다 뜨기 전에 받은 초점도 놓치지 않게 한다
