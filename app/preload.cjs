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
  onAis: listener => { ipcRenderer.on('ais', () => listener()) }, // 지금 일을 맡는 AI가 바뀌었다
  onPrefs: listener => { ipcRenderer.on('prefs', (_, moved) => listener(moved)) },
  onPane: listener => { ipcRenderer.on('pane', (_, name) => listener(name)) }, // AI가 말을 듣고 여는 화면의 이름
  onSigning: listener => { ipcRenderer.on('signing', () => listener()) }, // 브라우저에 로그인 화면을 열었다
  onFiles: listener => { ipcRenderer.on('files', (_, list, say) => listener(list, say)) },
  onFolder: listener => { ipcRenderer.on('folder', () => listener()) }, // 고른 폴더에 파일이 생기거나 바뀌었을 때
  onShow: listener => { ipcRenderer.on('show', (_, id, text) => listener(id, text)) },
  onWeb: listener => { ipcRenderer.on('web', (_, state) => listener(state)) }, // 앱 안에서 연 웹 화면의 주소와 제목
  onTermOut: listener => { ipcRenderer.on('term-out', () => listener()) }, // 옆의 브라우저나 터미널에서 F6으로 빠져나왔다
  onNotice: listener => { ipcRenderer.on('notice', (_, text) => listener(text)) } // 화면 도구에 적은 것을 저장하지 못했을 때
})
