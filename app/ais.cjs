// 고를 수 있는 AI. model은 헤르메스가 아는 이름(제공자:모델)이다.
const {spawn} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const AIS = {
  chatgpt: {name: 'ChatGPT', model: 'openai-codex:gpt-6.2-sol'},
  claude: {name: 'Claude', model: 'claude-subscription-directsdk-experimental:claude-opus-5-5'}
}

const OLDEST = '2.1.280' // 확장(directsdk_setup.py의 _MIN_CLAUDE_VERSION)이 받는 가장 낮은 판. 더 낮으면 일을 맡겨도 엉뚱한 답이 온다

// 이 PC의 Claude Code. 고치지 않고 그대로 켜며, 로그인은 Claude Code가 하고 앱은 되었는지만 묻는다.
const claude = {
  find() {
    const places = [path.join(os.homedir(), '.local', 'bin'), ...(process.env.PATH || process.env.Path || '').split(path.delimiter), path.join(process.env.APPDATA || '', 'npm')]
    const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude']
    return places.filter(path.isAbsolute).flatMap(place => names.map(name => path.join(place, name))).find(file => fs.existsSync(file)) || ''
  },
  // 앱을 켠 쪽이 남긴 AI 설정은 넘기지 않는다. 다른 주소나 요금이 붙는 키로 넘어갈 수 있고, 학교 안 AI는 앱만 쓴다.
  // 다른 AI의 키와 주소(…_API_KEY, …_BASE_URL)도 같다. 교사가 앱에서 넣은 것만 헤르메스가 제 .env에서 읽는다.
  env(env = process.env) {
    const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !/^(CLAUDE|ANTHROPIC|OPENAI|SCHOOL_LLM)|_API_KEY$|_BASE_URL$|^HF_TOKEN$/i.test(name))), file = claude.find()
    return {...kept, CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), ...(file && {CLAUDE_SUBSCRIPTION_DIRECTSDK_COMMAND: file})}
  },
  // on(구독으로 로그인됨), login(로그인이 필요함), missing(Claude Code가 없음), old(Claude Code가 OLDEST보다 낮음)
  // since: 쓰다가 로그인이 풀린 때. Claude Code는 풀린 로그인도 되어 있다고 답할 수 있어, 그 뒤에 새로 로그인했는지 본다.
  state(since = 0) {
    const file = claude.find()
    if (!file) return Promise.resolve('missing')
    return new Promise(resolve => {
      const child = claude.launch(`"${file}" --version && "${file}" auth status`, {stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 20000})
      let said = ''
      child.stdout.setEncoding('utf8').on('data', text => { said += text })
      child.on('error', () => resolve('login')).on('close', () => {
        const [version] = /\d+\.\d+\.\d+/.exec(said.split('{')[0]) || []
        if (version?.localeCompare(OLDEST, 'en', {numeric: true}) < 0) return resolve('old')
        try { const {loggedIn, authMethod} = JSON.parse(said.slice(said.indexOf('{'))); resolve(loggedIn && authMethod === 'claude.ai' && (!since || fs.statSync(path.join(claude.env().CLAUDE_CONFIG_DIR, '.credentials.json')).mtimeMs > since) ? 'on' : 'login') } catch { resolve('login') }
      })
    })
  },
  // Claude Code의 로그인 창을 따로 연다.
  login() { claude.launch(process.platform === 'win32' ? `start "Claude Code" cmd /c ""${claude.find()}" auth login"` : `"${claude.find()}" auth login`, {stdio: 'ignore', windowsHide: true}).on('error', console.error) },
  // Claude Code의 로그아웃도 Claude Code가 한다. 이 PC의 Claude Code 전체에서 로그아웃된다. 끝난 뒤 로그인이 풀렸으면 참.
  logout() {
    return new Promise(resolve => claude.launch(`"${claude.find()}" auth logout`, {stdio: 'ignore', windowsHide: true, timeout: 30000}).on('error', () => resolve(false)).on('close', async code => resolve(!code && await claude.state() !== 'on')))
  },
  launch(line, options) {
    const env = claude.env()
    return process.platform === 'win32' ? spawn('cmd.exe', ['/d', '/s', '/c', `"${line}"`], {...options, env, windowsVerbatimArguments: true}) : spawn('sh', ['-c', line], {...options, env})
  }
}
module.exports = {AIS, OLDEST, claude}
