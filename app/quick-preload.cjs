const {contextBridge, ipcRenderer, webUtils} = require('electron')
// 작은 입력창은 말과 자료 맡기기, 큰 창 열기, 닫기만 할 수 있다.
contextBridge.exposeInMainWorld('quick', {...Object.fromEntries(['send', 'open', 'close', 'rest', 'fit', 'look', 'copied', 'long', 'drop', 'paste', 'pick', 'again', 'caution'].map(name => [name, async ask => {
  const answer = await ipcRenderer.invoke('quick', name, ask)
  if (answer.error) throw new Error(answer.error)
  return answer.ok
}])), pathOf: file => webUtils.getPathForFile(file)})
