// 보호를 끈 일의 명령 실행이 쓰는 셸. 헤르메스는 윈도에서도 bash로 명령을 돌리고 파일을 읽고 쓰는데, 윈도에는 bash가 없다.
// 헤르메스가 스스로 받는 것과 같은 Git for Windows 휴대판을, 보호를 끈 일을 처음 할 때 만든 곳에서 바로 받아 둔다. 설치 파일에는 넣지 않는다.
// 더 작은 MinGit은 base64, od, sleep 같은 명령이 없어 헤르메스의 파일 고치기가 되지 않는다.
const {spawn} = require('node:child_process')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// 헤르메스의 scripts/install.ps1이 적어 둔 판과 지문
const URL = 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.1/PortableGit-2.56.1-64-bit.7z.exe'
const SHA256 = '9dd04a608ceb5f6ab32a73709e0ecb159d211da71b697c45ff81f6dd0c6b49c7'

class Shell {
  constructor(home, {url = URL, sha256 = SHA256, platform = process.platform} = {}) {
    Object.assign(this, {home, url, sha256, own: platform === 'win32', bash: path.join(home, 'bin', 'bash.exe')})
  }
  ready() { return !this.own || fs.existsSync(this.bash) }
  // 받지 못하면 거짓. 그 일은 명령 없이 하던 대로 한다.
  get() { return this.ready() ? Promise.resolve(true) : this.getting ??= this.#get().then(() => true, error => { console.error(error); return this.ready() }).finally(() => { this.getting = null }) }
  async #get() {
    const part = this.home + '.part', pack = path.join(part, 'git.exe'), ready = path.join(part, 'git')
    fs.rmSync(part, {recursive: true, force: true}); fs.mkdirSync(part, {recursive: true})
    try {
      const got = await fetch(this.url, {signal: AbortSignal.timeout(300000)})
      if (!got.ok) throw new Error(`명령 부품을 받지 못했습니다(${got.status})`)
      const data = Buffer.from(await got.arrayBuffer())
      if (createHash('sha256').update(data).digest('hex') !== this.sha256) throw new Error('받은 명령 부품이 약속한 것과 다릅니다')
      fs.writeFileSync(pack, data)
      // 스스로 푸는 파일이다. 조용히 풀면(-y) 끝난 번호만 알려 준다
      await new Promise((resolve, reject) => spawn(pack, [`-o${ready}`, '-y'], {windowsHide: true, stdio: 'ignore', timeout: 600000}).on('error', reject).on('close', code => code === 0 ? resolve() : reject(new Error(`명령 부품을 풀지 못했습니다(${code})`))))
      if (!fs.existsSync(path.join(ready, 'bin', 'bash.exe'))) throw new Error('명령 부품에 bash가 없습니다')
      fs.rmSync(this.home, {recursive: true, force: true})
      fs.renameSync(ready, this.home)
    } finally { fs.rmSync(part, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}) }
  }
}
// 엔진은 앱의 빈 홈에서 돈다. 엔진이 홈의 자리를 AI에게 알려 주므로 윈도 사용자 이름이 없는 곳이어야 한다.
// 보호를 끈 일의 명령만 교사의 홈과 설정(git 이름, 열쇠 등)을 쓴다. 헤르메스는 명령을 처음 돌릴 때 로그인 셸의 환경을 받아 두고, 그 셸은 빈 홈의 이 파일을 읽는다.
function homeward(home, platform = process.platform) {
  const file = path.join(home, '.bash_profile'), quote = text => `'${text.replaceAll("'", "'\\''")}'`
  // 윈도의 Git Bash 안에서는 홈이 /c/Users/… 꼴이어야 PATH처럼 쌍점으로 잇는 글이 갈라지지 않는다. 윈도 프로그램을 부를 때는 셸이 도로 바꿔 준다.
  const text = `export HOME=${platform === 'win32' ? `"$(cygpath -u ${quote(os.homedir())})"` : quote(os.homedir())}\nexport USERPROFILE=${quote(os.homedir())}\n`
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return
  fs.mkdirSync(home, {recursive: true}); fs.writeFileSync(file, text)
}
module.exports = {Shell, homeward}
