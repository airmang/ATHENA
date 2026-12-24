// 도구를 담은 틀에서만 돈다(도구의 iframe에는 들어가지 않는다). 하는 일은 둘이다.
// 1. 이 일의 도구들이 앞서 브라우저 저장소에 적은 것을 도구의 코드보다 먼저 넣어 둔다(틀과 도구는 출처가 같아 저장소를 함께 쓴다).
// 2. MCP Apps 규격의 sandbox proxy처럼, 도구(iframe)가 postMessage로 한 말을 앱에 넘기고 앱의 말을 도구에 건넨다. 말을 고르고 답하는 것은 앱(tool.cjs)이 한다.
const {ipcRenderer} = require('electron')
const store = ipcRenderer.sendSync('tool-store')
if (store) { localStorage.clear(); for (const [key, value] of Object.entries(store)) localStorage.setItem(key, value); ipcRenderer.send('tool-store-ready') } // 다 넣지 못하면 알리지 않아, 앱이 덜 들어간 것으로 앞의 것을 덮지 않는다
const view = () => document.querySelector('iframe')?.contentWindow
addEventListener('message', event => {
  if (!event.source || event.source !== view() || event.data?.jsonrpc !== '2.0') return // 틀에 든 도구의 말만
  ipcRenderer.invoke('tool-mcp', event.data).then(answer => { if (answer) view()?.postMessage(answer, '*') }, () => {})
})
ipcRenderer.on('tool-mcp', (_, m) => view()?.postMessage(m, '*'))
