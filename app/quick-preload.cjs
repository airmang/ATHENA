const {contextBridge, ipcRenderer} = require('electron')
// 작은 입력창은 말 맡기기, 큰 창 열기, 닫기만 할 수 있다.
contextBridge.exposeInMainWorld('quick', Object.fromEntries(['send', 'open', 'close', 'rest'].map(name => [name, async text => {
  const answer = await ipcRenderer.invoke('quick', name, text)
  if (answer.error) throw new Error(answer.error)
  return answer.ok
}])))
