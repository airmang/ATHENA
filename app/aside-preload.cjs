const {contextBridge, ipcRenderer} = require('electron')
// 옆 창은 보이는 일을 읽고 큰 창에서 여는 것만 할 수 있다.
contextBridge.exposeInMainWorld('aside', {...Object.fromEntries(['look', 'view', 'more', 'open'].map(name => [name, async ask => {
  const answer = await ipcRenderer.invoke('aside', name, ask)
  if (answer.error) throw new Error(answer.error)
  return answer.ok
}])), onChanged: listener => { ipcRenderer.on('changed', () => listener()) }})
