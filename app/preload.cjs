const {contextBridge, ipcRenderer, webUtils} = require('electron')
contextBridge.exposeInMainWorld('agent', {
  do: async (name, args) => {
    const answer = await ipcRenderer.invoke('do', name, args)
    if (answer.error) throw new Error(answer.error)
    return answer.ok
  },
  pathOf: file => webUtils.getPathForFile(file), // 끌어다 놓은 파일이 PC의 어디에 있는지
  pendingSends: n => ipcRenderer.send('pending-sends', n),
  onChange: listener => { ipcRenderer.on('change', (_, work) => listener(work)) },
  onSaying: listener => { ipcRenderer.on('saying', (_, id, text) => listener(id, text)) }, // AI가 답을 쓰는 동안 여기까지 쓴 글
  onPrefs: listener => { ipcRenderer.on('prefs', () => listener()) },
  onPane: listener => { ipcRenderer.on('pane', (_, name) => listener(name)) }, // AI가 말을 듣고 여는 화면의 이름
  onFiles: listener => { ipcRenderer.on('files', (_, list, say) => listener(list, say)) },
  onShow: listener => { ipcRenderer.on('show', (_, id, text) => listener(id, text)) },
  onNotice: listener => { ipcRenderer.on('notice', (_, text) => listener(text)) } // 화면 도구에 적은 것을 저장하지 못했을 때
})
