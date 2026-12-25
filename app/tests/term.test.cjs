// 대화 옆 터미널의 셸 부품이 윈도에서 뜨고 끝나는지 본다. 설치 파일에 담는 파일(bundle.mjs)만 옮겨 놓고 켠다.
const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const from = path.join(__dirname, '..', 'term', 'node_modules', 'node-pty'), skip = process.platform !== 'win32' && '윈도에서만 본다'
const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const until = async (fn, ms) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(ok => setTimeout(ok, 50))) if (fn()) return; throw Error('기다린 것이 나오지 않음') }

test('담은 파일만으로 파워셸이 뜨고 한글이 오가며, 글이 쏟아지는 중에도 바로 끝난다', {skip, timeout: 90_000}, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'term-')), at = path.join(home, 'node-pty'), conpty = path.join('prebuilds', 'win32-x64')
  for (const name of ['package.json', 'lib', path.join(conpty, 'conpty.node'), path.join(conpty, 'conpty_console_list.node')]) fs.cpSync(path.join(from, name), path.join(at, name), {recursive: true})
  const shell = require(at).spawn(powershell, ['-NoLogo'], {name: 'xterm-256color', cols: 80, rows: 24, cwd: os.homedir(), env: process.env})
  let said = '', over = false; shell.onData(text => { said += text }); shell.onExit(() => { over = true })
  await until(() => />/.test(said), 40_000)
  shell.resize(100, 30); shell.write('"가나" + (40 + 2)\r'); await until(() => said.includes('가나42'), 20_000)
  shell.write('while (1) { Get-ChildItem $env:SystemRoot }\r'); const seen = said.length; await until(() => said.length > seen + 20_000, 20_000)
  const began = Date.now(); shell.kill(); const took = Date.now() - began; t.diagnostic(`끝내기에 앱이 멈춘 시간 ${took}ms`); assert.ok(took < 1000, `${took}ms`)
  await until(() => over, 10_000)
})
