const {contextBridge, ipcRenderer} = require('electron')
// 터미널 창은 셸에 글을 넣고 크기를 알리는 것만 할 수 있다.
contextBridge.exposeInMainWorld('term', {
  build: process.platform === 'win32' ? Number(process.getSystemVersion().split('.')[2]) : 0, // 윈도의 빌드 번호. 옛 콘솔은 줄을 스스로 접어 xterm이 다시 접으면 겹친다
  write: text => ipcRenderer.send('term', 'write', text),
  size: size => ipcRenderer.send('term', 'size', size),
  on: (name, listener) => { if (['text', 'off', 'clear'].includes(name)) ipcRenderer.on(name, (_, text) => listener(text)) }
})
