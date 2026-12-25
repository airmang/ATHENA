// Playwright MCP를 켠다. AI가 읽는 화면의 글에 비밀번호 칸의 값이 그대로 들어가서, 화면을 글로 옮기는 그 한 곳을 고쳐 싣는다.
// 엣지로 열든 앱 안에서 열든 같은 길이다. 칸의 종류(type)만 보므로 이름표가 무엇이든 듣는다. 새 판에서 그 자리가 바뀌었으면 켜지 않는다.
const Module = require('node:module')
const fs = require('node:fs')

const VALUE = 'result.children = [element.value]', js = Module._extensions['.js']
Module._extensions['.js'] = (module, file) => {
  if (!file.endsWith('coreBundle.js')) return js(module, file)
  const text = fs.readFileSync(file, 'utf8')
  if (text.split(VALUE).length !== 2) throw new Error('비밀번호 칸의 값을 뺄 자리를 찾지 못했다.')
  module._compile(text.replace(VALUE, 'result.children = [element.type === "password" ? "" : element.value]'), file)
}
require('./node_modules/@playwright/mcp/cli.js')
