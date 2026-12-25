const fs = require('node:fs')
const path = require('node:path')
// 정식 판에는 beta.cjs가 없으므로 베타가 쓰던 두 파일만 직접 지운다.
function clearBetaFiles(home) {
  for (const name of ['사용 기록.json', '사용 기록.json.tmp']) {
    try { fs.rmSync(path.join(home, name), {force: true}) } catch (error) { console.error(error) }
  }
}
module.exports = {clearBetaFiles}
if (!process.versions.electron) return

const {app, BrowserWindow, clipboard, dialog, ipcMain, Notification, screen, session, shell, Menu, Tray} = require('electron')
const {pathToFileURL} = require('node:url')
// 개발용 PC에서만 쓰는 설정. 설치한 앱은 읽지 않는다.
if (!app.isPackaged) try { process.loadEnvFile(path.join(__dirname, '..', '.env.local')) } catch (error) { if (error.code !== 'ENOENT') throw error }
const {Works, WorkError} = require('./work.cjs')
const {claude} = require('./ais.cjs')
const desk = require('./desk.cjs')
const move = require('./move.cjs')
const tool = require('./tool.cjs')
const {Faces, ASK} = require('./face.cjs')
const {document} = require('./document.cjs')
let beta = null; try { beta = require('./beta.cjs') } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') console.error(error) } // 베타 판에만 든다. 정식 판에는 파일이 없다

if (process.env.SCHOOL_AGENT_HOME) app.setPath('userData', path.resolve(process.env.SCHOOL_AGENT_HOME))
// 스토어 앱이 AppData에 쓴 파일은 한글 같은 다른 프로그램에 보이지 않아 사용자 폴더에 둔다.
else if (process.windowsStore) app.setPath('userData', path.join(app.getPath('home'), '.athena'))
const page = pathToFileURL(path.join(__dirname, 'index.html')).href
let pendingSends = 0 // 자료를 살피는 동안 화면에서 보내기를 기다리는 말
let win, works, tray, resting, leaving = false, signin = '', signed = '', signing = 0 // signin: 지금 기다리는 로그인 주소, signed: 그 로그인에서 헤르메스가 적은 안내, leaving: 앱을 끝내는 중
// 의견을 받는 곳. 설문 폼의 https 주소다. 비어 있으면 복사만 한다.
const TELL = 'https://athena-info.athena-school.workers.dev/tell', PLACE = /^https:\/\//.test(TELL)
// 오류 보내기에 쓸 최근 오류. 오류 글에는 파일 이름이나 답이 섞일 수 있어 오류의 종류와 코드에서 난 자리만 남긴다. 이 PC 밖으로 저절로 나가지 않는다.
const errors = [], complain = console.error
console.error = (...args) => {
  const lines = require('node:util').format(...args).split('\n'), kind = lines.map(l => l.match(/^\s*(\w*(?:Error|Exception))\b/)?.[1]).filter(Boolean).at(-1)
  errors.push([`${new Date().toLocaleString('ko-KR')} ${kind || '알림'} ${args.find(a => a?.code)?.code || ''}`, ...lines.map(l => l.match(/^\s*(?:at .*?|File ".*?)([\w.-]+\.(?:c?js|mjs|py))(?:"?, line |:)(\d+)/)).filter(Boolean).slice(0, 8).map(m => `  ${m[1]}:${m[2]}`)].join('\n'))
  if (errors.length > 8) errors.shift()
  complain(...args)
}
const picked = new Set() // 교사가 고르거나 끌어다 놓거나 붙여 넣은 파일만 받는다
const {pasted} = desk // 붙여 넣은 것을 두는 자리. 일을 맡기면 일의 폴더로 옮겨 가므로, 앱을 켤 때 쓰던 글에 딸린 것만 남기고 비운다
const pass = ask => ask.seal ? works.approve(ask) : works.plain(ask) // 확인 창을 거친 말은 본 그대로일 때만, 글만 보내는 말은 가려서 바로
const chosen = files => { if (!files.every(f => picked.has(f))) throw new WorkError('고른 파일만 넣을 수 있습니다.') }

// 앱을 다시 켤 때 넘길 것. 설치한 앱은 아무것도 넘기지 않는다(탐색기에서 받았던 파일이 다시 붙지 않게). 개발 실행은 시작 파일이 있어야 한다.
const anew = () => app.isPackaged ? [] : process.argv.slice(1).filter(arg => arg !== '--hidden')
// 끝내는 중(하던 일을 멈추고 도구와 엔진을 닫는 십여 초)에 다시 켜면 여기에 적어 두고, 다 끝난 뒤 새로 켠다. 넘어온 파일도 함께 넘긴다.
// null이면 아무도 켜지 않았고, false면 설치나 제거가 끝내기를 기다리므로 켜지 않는다.
let back = null
function comeBack(files = []) {
  if (back === false) return
  if (!back) new Notification({title: '아테나를 끝내는 중입니다', body: '다 끝나면 다시 켭니다. 잠시만 기다려 주세요.'}).show()
  back = [...back || [], ...files]
}
const sure = (message, detail, yes = '지우기') => dialog.showMessageBoxSync(win, {type: 'warning', message, detail, buttons: ['그대로 두기', yes], defaultId: 0, cancelId: 0, noLink: true}) === 1
const shared = () => path.join(app.getPath('documents'), '아테나 문서 도구')
async function connect({ai, keep, key, address, model}) { // keep: 새 일을 맡길 AI는 바꾸지 않는다. true면 끊긴 일을 다시 잇고, 'hold'면 연결만 하고 다시 보내지 않는다(다른 일에서 다시 연결했을 때)
  const turn = ++signing
  signin = signed = ''
  if (ai !== 'chatgpt' && ai !== 'claude') { // 헤르메스의 목록에서 고른 AI
    ai = works.idOf(ai, address)
    const result = await works.join({id: ai, key, address, model}, address => { if (turn !== signing) return; signin = address; shell.openExternal(address).catch(console.error) }, said => { if (turn === signing) signed = said }, () => turn === signing)
    if (turn === signing) signin = signed = ''
    if (result === 'done' && turn === signing) { if (!keep) works.use(ai); const busy = works.running.size, ready = works.rejoin(ai, keep === true).catch(console.error); if (!busy) await ready } // 엔진을 다시 켜야 새 키와 주소를 읽는다. 멈춘 일은 그 일에서 다시 연결했을 때만 잇는다
    return result
  }
  if (ai === 'claude') {
    const result = await works.hermes.connectClaude(works.lost(ai))
    if (result === 'done' && turn === signing) { if (!keep) works.use(ai); works.rejoin(ai, keep !== 'hold').catch(console.error) }
    return result
  }
  const result = await works.hermes.connect(works.command, address => { if (turn !== signing) return; signin = address; shell.openExternal(address).catch(console.error) })
  if (turn === signing) signin = ''
  if (result === 'done' && turn === signing) { if (!keep) works.use('chatgpt'); const busy = works.running.size, ready = works.rejoin('chatgpt', keep !== 'hold').catch(console.error); if (!busy) await ready } // 하는 일이 있으면 끝날 때까지 걸린다
  return result
}
// 명단을 바꾸기 전에 풀어 둔 말은 쓰던 글에서도 함께 거둔다.
async function relist(change) {
  let listed
  const out = await works.relist(change, words => {
    listed = words
    for (const [, d] of desk.commands.drafts()) d.free = d.free.filter(word => !words.includes(word))
    desk.flush()
  })
  return {...out, listed}
}
const commands = {
  ...desk.commands,
  list: () => works.list(),
  pick: async () => {
    const {filePaths} = await dialog.showOpenDialog(win, {title: '자료 고르기', properties: ['openFile', 'multiSelections']})
    filePaths.forEach(f => picked.add(f))
    return filePaths
  },
  // 창에 끌어다 놓거나 탐색기에서 복사해 붙여 넣은 파일. 폴더는 받지 않는다.
  drop: ({files}) => {
    const list = files.filter(f => typeof f === 'string' && path.isAbsolute(f) && fs.statSync(f, {throwIfNoEntry: false})?.isFile())
    if (list.length < files.length) throw new WorkError('폴더는 넣을 수 없습니다. 파일을 골라 넣어 주세요.')
    list.forEach(f => picked.add(f))
    return list
  },
  // 붙여 넣은 그림(화면을 찍은 것 등)은 파일로 만들어 넣는다.
  // 길게 붙여 넣은 글은 입력 칸을 덮지 않게 글 파일로 만들어 자료로 넣는다.
  pasteText: ({text}) => {
    const file = path.join(pasted(), `붙여 넣은 글 ${new Date().toLocaleTimeString('ko-KR', {hour12: false}).replace(/:/g, '.')} ${Math.random().toString(36).slice(2, 6)}.txt`)
    fs.mkdirSync(pasted(), {recursive: true}); fs.writeFileSync(file, String(text)); picked.add(file)
    return [file]
  },
  paste: () => {
    const image = clipboard.readImage()
    if (image.isEmpty()) return []
    const folder = pasted(), file = path.join(folder, `붙여 넣은 그림 ${new Date().toLocaleTimeString('ko-KR', {hour12: false}).replace(/:/g, '.')} ${Math.random().toString(36).slice(2, 6)}.png`)
    fs.mkdirSync(folder, {recursive: true}); fs.writeFileSync(file, image.toPNG()); picked.add(file)
    return [file]
  },
  sift: ({files, protect}) => { chosen(files); return works.sift({files, protect}) },
  toSee: ({id, files}) => works.toSee({id, files}),
  check: async ({project, ...ask}) => { chosen(ask.files || []); try { return await works.check({...ask, project: typeof project === 'string' ? project : ''}) } catch (error) { if (error.bad) return {bad: error.bad, why: error.message}; throw error } }, // 읽지 못한 파일은 화면이 그것만 빼고 나머지를 다시 살핀다
  underline: ({project, ...ask}) => works.underline({...ask, project: typeof project === 'string' ? project : ''}).catch(() => ({spans: []})),
  uncheck: ({back = true, at} = {}) => { works.uncheck(at); if (back) beta?.count('review_back') }, // back: 교사가 확인 창에서 돌아갔다
  start: async ({text, files, protect, hide, free, ignored, seal, at, unsure, skip, materials, project}) => {
    chosen(files)
    const selected = typeof project === 'string' ? project : ''
    const {work, done} = works.start(text, files, {
      protect: protect !== false, project: selected,
      skip: (Array.isArray(skip) ? skip : []).filter(s => typeof s === 'string').slice(0, 200),
      ...pass({text, files, protect: protect !== false, hide, free, ignored, seal, at, unsure, materials, project: selected})
    })
    done.catch(console.error)
    await works.taken(work.id) // 확정하지 못하면 화면에 알려 쓴 글과 자료가 입력 칸에 남게 한다
    return work.id
  },
  // 일하는 중에 앞의 말을 고쳤으면 먼저 멈춘다. 받지 못하면 화면에 알려 쓴 글과 자료, 가릴 말이 입력 칸에 남게 한다.
  say: async ({id, text, spot, files, hide, free, ignored, seal, at, unsure, materials, redo}) => {
    chosen(files)
    if (redo) await works.halt(id, redo)
    const busy = works.running.has(id)
    works.say(id, text, spot, files, {...pass({id, text, files, hide, free, ignored, seal, at, unsure, materials}), redo}).catch(console.error)
    if (!busy) await works.taken(id) // 줄에 세운 말은 바로 받은 것이다. 앞의 말을 받았는지와 섞지 않는다
  },
  stop: ({id}) => works.stop(id),
  setEffort: ({effort}) => works.setEffort(effort),
  effort: () => works.effort || 'default',
  shrink: ({id}) => { works.shrink(id).catch(console.error) },
  fork: ({id, at}) => works.fork(id, at),
  unwait: ({id}) => works.unwait(id),
  retry: ({id}) => { works.retry(id).catch(console.error) },
  ais: ({all = true}) => works.ais(all),
  use: ({ai}) => works.use(ai),
  usage: ({ai}) => ai === 'claude' ? works.hermes.usage(works.command) : ai === 'chatgpt' ? works.usage() : [], // 남은 사용량은 구독 둘만 보인다. // ChatGPT는 열려 있는 대화 줄로 엔진에 묻는다
  did: ({id, sent}) => { const steps = [].concat(sent).flatMap(n => works.sentItem(id, n).used.map(u => u.label)); return steps.filter((step, k) => step !== steps[k - 1]) }, // 답을 내기까지 한 일의 이름만 준다
  // 헤르메스가 연결할 수 있다고 하는 나머지 AI와 그 모델. 목록을 열 때만 묻는다.
  others: () => works.hermes.others(works.command),
  models: ({ai}) => works.hermes.models(works.command, ai),
  setModel: ({ai, model}) => works.setModel(ai, model),
  said: () => signed, // 로그인하는 동안 헤르메스가 적은 안내
  connect: async args => { // 어디서 막히는지 베타 사용 기록에 센다. 기다리다 다른 연결로 넘어간 것은 세지 않고, 로그인을 그만둔 것(failed)은 막힌 것으로 센다
    let result
    try { result = await connect(args) } catch (error) { beta?.count('connect_failed'); throw error }
    if (['done', 'failed', 'late', 'busy', 'usage'].includes(result)) beta?.count(result === 'done' ? 'connect_ok' : 'connect_failed')
    return result
  },
  open: async ({id, name}) => {
    const error = await shell.openPath(works.file(id, name))
    if (error) throw new WorkError('이 문서를 열 프로그램을 찾지 못했습니다.')
    beta?.count('open_doc')
  },
  reopen: () => { if (signin) return shell.openExternal(signin) },
  openClaude: () => claude.login(),
  claudeSetup: () => shell.openExternal('https://code.claude.com/docs/ko/setup'),
  cancelConnect: () => { signing++; signin = ''; works.hermes.cancel() },
  attach: () => works.attach(shared()),
  openShared: () => shell.openPath(shared()),
  learned: () => works.hermes.learned(),
  skills: () => works.hermes.school(),
  soul: () => works.hermes.soulText(),
  saveSoul: ({text}) => works.saveSoul(text),
  resetSoul: () => sure('처음 글로 되돌릴까요?', '고친 말투와 태도가 없어지고, 하던 대화도 다음 말부터 처음 글을 씁니다.', '되돌리기') && (works.resetSoul(), true),
  // 화면에서 되살리는 길이 없어 먼저 묻는다. 학교 양식 빼기도 같다.
  forget: item => {
    const back = item.kind === 'changed'
    return sure(back ? '이 스킬을 처음으로 되돌릴까요?' : `이 ${item.kind === 'skill' ? '스킬' : '기억'}을 지울까요?`, `${item.text}\n\n${back ? '그동안 배워서 바뀐 내용이 없어집니다.' : item.off ? '지금은 꺼 둔 것입니다.' : '다음 일부터 쓰지 않습니다. 잠시 쓰지 않으려면 "끄기"를 누르면 됩니다.'}`, back ? '되돌리기' : '지우기') && works.forget(item)
  },
  turn: ask => works.turnChecked(ask, found => sure('이 스킬을 켤까요?', `사람 이름이나 번호일 수 있는 말이 들어 있습니다(${found.length}개): ${found.slice(0, 30).join(', ')}${found.length > 30 ? ' 등' : ''}\n\n켜면 여러 일에서 AI가 이 글을 읽습니다. 학생이나 학교 안의 내용이면 켜지 마세요.`, '켜기')),
  // 스킬에 든 스크립트를 AI가 돌려도 되는지.
  allowScripts: async ({item, on}) => {
    const scripts = item.scripts || []
    if (on && !sure('이 스킬의 스크립트를 돌려도 될까요?', `${item.text}: ${scripts.slice(0, 20).join(', ')}${scripts.length > 20 ? ' 등' : ''}\n\n인터넷과 이 PC의 다른 파일이 막힌 자리에서 돕니다. AI가 작업 폴더에 적어 둔 글 파일만 읽고, 글로 된 결과만 돌려줍니다. 스킬이 바뀌면 다시 묻습니다.${item.parts?.length ? `\n\n허락하면 스킬에 필요한 부품(${item.parts.join(', ')})을 인터넷에서 받습니다. 이때만 인터넷이 열리고 학생 자료는 넣지 않습니다. 몇 분 걸릴 수 있습니다.` : ''}`, '허락하기')) return false
    await works.allowScripts(item, on)
    return true
  },
  rewrite: change => works.rewrite(change),
  rewriteSkill: change => works.rewriteSkill(change),
  rule: answer => works.rule(answer),
  permit: answer => works.permit(answer),
  change: answer => works.change(answer),
  restoreMemory: item => works.restoreMemory(item),
  giveSkill: async item => {
    const {found, pairs, name, seal} = await works.hermes.give(item), left = found.filter(word => !pairs.some(p => p.real === word))
    const changed = pairs.length ? `\n\n이름이나 번호로 보이는 말은 가려서 내보냅니다. 내 스킬은 그대로 둡니다.\n${pairs.slice(0, 20).map(p => `${p.real} → ${p.fake}`).join('\n')}${pairs.length > 20 ? `\n그 밖에 ${pairs.length - 20}개` : ''}` : ''
    const {response} = await dialog.showMessageBox(win, {type: 'question', message: '다른 사람에게 건네도 되는지 확인해 주세요.', detail: `학생 이야기나 학교 안의 자료가 없어야 합니다.${changed}${left.length ? `\n\n그대로 가는 말 가운데 이름이나 가명일 수 있는 것: ${left.slice(0, 20).join(', ')}` : ''}`, buttons: ['그만두기', '내보내기'], cancelId: 0, defaultId: 0, noLink: true})
    if (!response) return false
    const {filePath} = await dialog.showSaveDialog(win, {title: '스킬 내보내기', defaultPath: path.join(app.getPath('documents'), `${name}.zip`), filters: [{name: '스킬', extensions: ['zip']}]})
    if (filePath) await works.hermes.give(item, filePath, seal) // 확인 창에서 본 그대로일 때만 묶는다
    return Boolean(filePath)
  },
  takeSkill: async () => {
    const {filePaths: [file]} = await dialog.showOpenDialog(win, {title: '받은 스킬 고르기', properties: ['openFile'], filters: [{name: '스킬', extensions: ['zip', 'skill']}]})
    return file && works.hermes.take(file)
  },
  beta: () => beta && {...beta.view(), told: desk.prefs.told},
  // 사용 기록을 끄면 바로 멈추고 남은 것을 지운다.
  setPrefs: next => { const now = desk.commands.setPrefs(next); if (now.share === false) beta?.stop(); return now },
  trouble: () => ({place: PLACE, text: [`아테나 ${app.getVersion()}, 윈도 ${require('node:os').release()}`, ...works.list().filter(w => w.state === 'failed').slice(0, 5).map(w => `${new Date(w.fail.at).toLocaleString('ko-KR')} 끝내지 못한 일: ${w.fail.ai} ${w.fail.kind}`), ...errors].join('\n')}),
  // 의견 보내기. 누른 때 화면에 보이던 글만 복사하고, 받을 곳이 있으면 빈 폼을 연다. 글은 주소에 싣지 않는다. open이 없으면 복사만 한다.
  tell: async ({text, open}) => {
    const {clean} = await works.guard.scan([String(text)])
    if (!clean && !(await dialog.showMessageBox(win, {type: 'question', message: '이름이나 연락처로 보이는 말이 있습니다.', detail: '학생이나 학교 안의 내용이면 지우거나 바꾼 뒤 다시 눌러 주세요.', buttons: ['돌아가서 고치기', '그대로 복사하기'], cancelId: 0, defaultId: 0, noLink: true})).response) return false
    commands.copy({text})
    if (open && PLACE) await shell.openExternal(TELL)
    return true
  },
  campus: () => { const {url = '', model = '', key = ''} = works.school.campus() || {}; return {url, model, key: Boolean(key)} },
  setCampus: ({url, key, model}) => works.school.setCampus({url: String(url).trim(), key: String(key).trim(), model: String(model).trim()}),
  forms: async () => { await works.school.senseShared(); return [...works.school.forms(), ...works.school.kits(), ...works.school.kits(true).map(f => ({...f, pending: true})), ...works.school.shared().map(f => ({name: f.name, found: f.found, sensitive: Boolean(f.sensitive), shared: true, unchecked: Boolean(works.school.campus()?.url) && f.local !== 'ok'}))] }, // 등록한 시험지 양식은 '이름 (시험지)'로 보인다
  addShared: ({file, form, hide, seal}) => { chosen([file]); return works.addShared({file, form, hide, seal}) },
  checkKit: ask => works.checkKit(ask),
  addKit: ask => works.addKit(ask),
  pickForms: async () => {
    const {filePaths} = await dialog.showOpenDialog(win, {title: '학교 양식 고르기', properties: ['openFile', 'multiSelections'], filters: [{name: '한글, 엑셀, 파워포인트', extensions: ['hwp', 'hwpx', 'xlsx', 'pptx']}]})
    filePaths.forEach(f => picked.add(f))
    return filePaths
  },
  roster: () => works.school.roster(),
  addRoster: async () => {
    const {filePaths: [file]} = await dialog.showOpenDialog(win, {title: '학생 명단 고르기', properties: ['openFile'], filters: [{name: '엑셀, 한글', extensions: ['xlsx', 'xls', 'csv', 'hwpx', 'hwp']}]})
    return file ? works.school.readRoster(file) : null
  },
  keepRoster: ({id}) => relist(() => works.school.keepRoster(id)).then(soulCheck),
  dropRoster: ({id, name}) => sure('이 명단을 뺄까요?', `${name}\n\n다음에 보낼 때부터 이 명단의 이름을 따로 챙기지 않습니다. 자동으로 찾아 가리는 것은 그대로 합니다. 이미 만든 문서는 그대로 남습니다.`, '빼기') && relist(() => works.school.dropRoster(id)),
  rosterWord: ({word, on}) => relist(() => works.school.keepWord(word, on !== false)).then(out => on === false ? out : soulCheck(out)),
  timetable: () => works.school.timetable(),
  teacher: ({teacher}) => works.school.setTimetable({teacher: String(teacher)}),
  alrimi: async () => {
    const {filePaths: [folder]} = await dialog.showOpenDialog(win, {title: '컴시간알리미를 설치한 폴더 고르기', properties: ['openDirectory']})
    return folder ? works.school.setTimetable({folder}) : works.school.timetable()
  },
  calendar: () => works.school.calendar(),
  // 오늘 화면. PC에 받아 둔 것만 모은다. 나이스에 새로 묻지 않는다.
  today: async () => ({clock: await works.school.timetable(), duties: works.school.duties(), year: works.school.keptCalendar(), bells: works.school.bells()}),
  keepBells: ({list, length}) => works.school.keepBells({list, length}),
  pages: () => works.school.pages(),
  keepPages: ({list}) => works.keepPages(list),
  detachedPages: () => works.school.detachedPages(),
  // 떼면서 그 페이지에 적어 둔 것까지 지운다. 한 번 묻는다. 띄워 둔 그 도구는 닫고, 앞서 닫은 도구가 늦게 적는 것까지 끝난 뒤에 지운다(지운 폴더를 다시 만들지 않게).
  dropPage: async ({id, name}) => {
    if (!sure('이 페이지를 떼고 기록까지 지울까요?', `${name}\n\n이 페이지에 적어 둔 것을 이 PC에서 지웁니다. 같은 도구를 일에서 열어 적은 것도 같은 기록이라 함께 지워집니다. 되돌릴 수 없습니다. 도구를 만든 일은 그대로 남습니다.`)) return null
    if (tool.showing()?.page === id) await tool.close(); else await tool.flushed()
    const pages = works.school.keepPages(works.school.pages().filter(p => p.id !== id)); works.school.dropPageData(id); return pages
  },
  pageMenu: ({first, last, kept}) => new Promise(resolve => {
    Menu.buildFromTemplate([{label: '위로', enabled: !first, click: () => resolve('up')}, {label: '아래로', enabled: !last, click: () => resolve('down')}, {type: 'separator'}, {label: '이름 바꾸기', click: () => resolve('rename')}, {label: '떼기', click: () => resolve('remove')}, ...(kept ? [{label: '떼고 기록까지 지우기', click: () => resolve('erase')}] : [])]).popup({window: win, callback: () => setTimeout(() => resolve(''), 200)})
  }),
  timed: () => works.shownTimed(),
  keepTimed: ask => works.keepTimed(ask),
  toggleTimed: ask => works.toggleTimed(ask),
  dropTimed: ({id, text}) => sure('이 예약을 지울까요?', `${text}\n\n앞으로 이 일을 하지 않습니다. 이미 한 일과 만든 문서는 그대로 남습니다.`) && (works.dropTimed(id), true),
  late: ({go, ids}) => works.late({go: Boolean(go), ids: [].concat(ids || []).map(String)}),
  duties: () => ({list: works.school.duties(), charge: works.school.charge(), year: works.school.keptCalendar()}),
  readCharge: async () => {
    const {filePaths: [file]} = await dialog.showOpenDialog(win, {title: '업무분장표 고르기', properties: ['openFile'], filters: [{name: '한글, 엑셀', extensions: ['hwp', 'hwpx', 'xlsx', 'xls', 'csv']}]})
    return file ? works.school.readCharge(file) : null
  },
  keepCharge: text => works.school.keepCharge(text),
  keepDuty: duty => works.school.keepDuty(duty),
  dropDuty: ({id, text}) => sure('이 일을 목록에서 지울까요?', `${text}\n\n이미 맡긴 일과 만든 문서는 그대로 남습니다.`) && (works.school.dropDuty(id), true),
  findSchools: ({name, key}) => works.school.findSchools({name: String(name), key: key && String(key)}),
  setSchool: school => works.school.setSchool(school),
  dropForm: ({name, shared, pending}) => pending
    ? sure('확인을 기다리는 양식을 뺄까요?', `${name} 등록을 취소합니다. 이미 넣은 양식은 그대로 둡니다.`, '빼기') && works.school.dropForm(name, true)
    : sure(shared ? '이 자료를 뺄까요?' : '이 양식을 뺄까요?', `${name}\n\n다음 일부터 이 ${shared ? '자료를 보지' : '양식을 쓰지'} 않습니다. 이미 만든 문서는 그대로 남습니다.`, '빼기') && (shared ? works.school.dropShared(name) : works.school.dropForm(name)),
  viewForm: ({name, shared}) => shared ? works.school.viewShared(name) : works.school.viewForm(name),
  hide: ({id, word}) => works.hide(id, word),
  copy: ({text}) => clipboard.writeText(String(text).replace(/\r?\n/g, process.platform === 'win32' ? '\r\n' : '\n')),
  sent: ({id, n}) => works.sentItem(id, n),
  view: ({id, name, version}) => works.view(id, name, version),
  // 화면 도구는 따로 둔 창(tool.cjs)에 띄우고, 앱 화면은 놓일 자리만 알려 준다.
  toolOpen: ask => tool.open(win, ask),
  toolSeat: ({rect}) => tool.seat(rect),
  toolClose: () => tool.close(),
  verify: ({id}) => works.verify(id),
  quickEdit: ask => works.quickEdit(ask),
  fillRoster: ask => works.fillRoster(ask),
  sure: row => works.sure(row),
  saveSure: async ({id, name, n}) => {
    const {filePath} = await dialog.showSaveDialog(win, {title: '확인한 학생 내보내기', defaultPath: path.join(app.getPath('documents'), name.replace(/(?: 초안)?\.xlsx$/i, ' 확인.xlsx')), filters: [{name: '엑셀', extensions: ['xlsx']}]})
    if (!filePath) return
    if (works.inside(filePath)) throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
    return works.saveSure({id, name, n}, filePath)
  },
  // 나이스에서 받은 세특 양식에 확인한 학생을 채운다. 받은 파일은 그대로 두고 새 파일로 저장한다. 나이스에 올리는 것은 교사가 한다.
  fillNeis: async ask => {
    const [form] = (await dialog.showOpenDialog(win, {title: '나이스에서 받은 세특 양식 고르기', properties: ['openFile'], filters: [{name: '엑셀', extensions: ['xlsx']}]})).filePaths
    if (!form) return
    const {filled, subject, replaced, missing, mark} = await works.saveSure(ask, '', form)
    const detail = [filled && '채우지 않는 학생의 칸은 받은 그대로 둡니다.', replaced.length && `양식에 이미 있던 글이 새 글로 바뀌는 학생 ${replaced.length}명: ${replaced.join(', ')}`,
      missing.length && `양식에서 이름과 번호가 맞는 자리를 찾지 못해 빼는 학생 ${missing.length}명: ${missing.join(', ')}`].filter(Boolean).join('\n\n')
    if (!filled) throw new WorkError(`${detail} 과목과 반이 맞는 양식인지 봐 주세요.`)
    const {response} = await dialog.showMessageBox(win, {type: 'question', message: `"${subject}" 양식에 ${filled}명을 채웁니다.`, detail, buttons: ['그만두기', '채워서 저장하기'], cancelId: 0, defaultId: 1, noLink: true})
    if (!response) return
    const {filePath} = await dialog.showSaveDialog(win, {title: '채운 양식 저장', defaultPath: form.replace(/\.xlsx$/i, ' 채움.xlsx'), filters: [{name: '엑셀', extensions: ['xlsx']}]})
    if (!filePath) return
    if (path.resolve(filePath).toLowerCase() === path.resolve(form).toLowerCase()) throw new WorkError('나이스에서 받은 파일은 그대로 둡니다. 다른 이름으로 저장해 주세요.')
    return (await works.saveSure(ask, filePath, form, mark)).filled
  },
  pairs: ({id}) => works.pairs(id),
  spread: ({id, name, text}) => works.spread(id, name, text),
  restore: ({id, name, version}) => works.restore(id, name, version),
  undo: ({id, name, version, index}) => works.undo(id, name, version, index),
  skipForms: ({id, skip}) => works.skipForms(id, skip),
  projects: () => works.projects(),
  addProject: ({name}) => works.addProject(name),
  renameProject: ({from, to}) => works.renameProject(from, to),
  dropProject: ({name}) => works.dropProject(name),
  moveProject: ({id, project}) => works.moveProject(id, project),
  places: () => works.places,
  // 프로젝트의 사본 폴더를 고른다. 이미 있으면 바꿀지 끌지 묻는다.
  pickPlace: async ({project}) => {
    const had = works.places[project]
    const {response} = had ? await dialog.showMessageBox(win, {type: 'question', message: `"${project}"의 사본 폴더`, detail: `${had}\n\n이 프로젝트의 문서가 적용될 때마다 이 폴더에 사본을 함께 둡니다.`, buttons: ['그대로 두기', '다른 폴더 고르기', '사본 두기 끄기'], defaultId: 0, cancelId: 0, noLink: true}) : {response: 1}
    if (response === 2) works.setPlace(project, null)
    if (response === 1) { const {filePaths: [folder]} = await dialog.showOpenDialog(win, {title: `"${project}"의 사본을 둘 폴더`, properties: ['openDirectory', 'createDirectory']}); if (folder) works.setPlace(project, folder) }
    return works.places
  },
  accept: ({id, name}) => works.accept(id, name),
  acceptAll: ({id}) => works.acceptAll(id),
  reject: ({id, name}) => works.reject(id, name),
  // 지우는 일은 되돌릴 수 없어 늘 한 번 묻는다. 기본 단추는 "그대로 두기"다.
  remove: async ({ids}) => {
    const list = works.list().filter(w => [].concat(ids).includes(w.id) && w.id !== 'main')
    if (!list.length) return []
    if (!sure(list.length === 1 ? `"${list[0].title}" 일을 지울까요?` : `"${list[0].project || '프로젝트 없음'}"의 일 ${list.length}개를 모두 지울까요?`, '받은 자료, 만든 문서와 도구(도구에 적은 기록 포함), 지난 버전, AI에 보낸 기록을 이 PC에서 지웁니다. 다른 곳에 저장한 문서, 메인 대화에서 하신 말씀과 거기에 넣은 자료, 내 페이지에 붙였던 도구와 그 기록은 남습니다. 되돌릴 수 없습니다.')) return []
    const drop = list.map(w => [w.id, works.settleTools(w.id)]) // 붙인 페이지는 말로 고친 최신 코드로 남긴다. 사본을 못 두면 일을 지우지 않는다
    const showing = tool.showing(); if (showing && !showing.asPage && list.some(w => w.id === showing.id)) await tool.close() // 지울 일에서 띄운 도구는 마지막 것까지 적은 뒤 닫는다
    // 붙이지 않은 도구의 기록은 일과 함께 지운다. 일부만 지웠어도 지운 일의 것은 지운다
    const settle = async () => { await tool.flushed(); for (const [work, ids] of drop) if (!works.works.has(work)) for (const id of ids) try { works.school.dropPageData(id) } catch (error) { console.error(error) } } // 하나를 못 지워도 나머지는 지운다
    try { return await works.remove(list.map(w => w.id)) } finally { await settle() }
  },
  // 지난 일을 오른쪽 단추로 눌렀을 때. 고른 것을 화면에 돌려준다.
  workMenu: ({id, pinned, archived}) => new Promise(resolve => {
    const work = works.get(id), idle = work.state !== 'working'
    const submenu = works.projects().map(project => ({
      label: project.replaceAll('&', '&&'), type: 'checkbox', checked: work.project === project,
      enabled: work.project !== project, click: () => resolve({move: project})
    }))
    if (submenu.length) submenu.push({type: 'separator'})
    submenu.push({label: '새 프로젝트로 옮기기…', click: () => resolve('move:new')})
    if (work.project) submenu.push({label: '프로젝트에서 빼기', click: () => resolve({move: ''})})
    Menu.buildFromTemplate([
      {label: pinned ? '고정 풀기' : '맨 위에 고정', click: () => resolve('pin')},
      {label: archived ? '보관 풀기' : '보관하기', enabled: idle, click: () => resolve('archive')},
      {label: '이름 바꾸기', click: () => resolve('rename')},
      {label: '프로젝트 옮기기', enabled: idle && id !== 'main', submenu},
      {label: '지우기', enabled: idle, click: () => resolve('remove')}
    ]).popup({window: win, callback: () => setTimeout(() => resolve(''), 200)})
  }),
  projectMenu: ({name}) => new Promise(resolve => {
    const busy = works.list().some(w => w.project === name && w.state === 'working')
    Menu.buildFromTemplate([
      {label: '이 프로젝트에서 새 일 시작', click: () => resolve('new')},
      {label: '이름 바꾸기', click: () => resolve('rename')},
      {label: '사본 폴더 정하기', click: () => resolve('place')},
      {label: '프로젝트 없애기', enabled: !busy, click: () => resolve('drop')}
    ]).popup({window: win, callback: () => setTimeout(() => resolve(''), 200)})
  }),
  rename: ({id, title}) => { works.rename(id, title) },
  steer: ({id, n, text}) => works.steer(id, n, text),
  unqueue: ({id, n, text}) => works.unqueue(id, n, text),
  holdQueue: ({id, on}) => { works.holdQueue(id, on) },
  disconnect: async ({ai}) => {
    const claudeCode = ai === 'claude', name = works.nameOf(ai)
    if (!sure(claudeCode ? 'Claude Code에서 로그아웃할까요?' : `${name} 연결을 끊을까요?`, claudeCode ? 'Claude 로그인은 이 PC의 Claude Code가 맡고 있습니다. 로그아웃하면 Claude Code를 따로 쓰실 때도 다시 로그인해야 합니다.' : `이 앱에 둔 ${name} 로그인이나 키를 지웁니다. 다시 쓰려면 새로 연결해야 합니다.`, '연결 끊기')) return false
    await works.disconnect(ai)
    return true
  },
  kept: () => works.kept(),
  emptyKept: () => {
    const n = works.kept()
    if (!n || !sure(`휴지통의 ${n}개를 아주 지울까요?`, '지운 스킬과 학교 양식, 공통 자료는 혹시 몰라 이 PC의 "지운 것" 폴더에 남겨 둡니다. 같은 이름으로 다시 넣어 바뀐 양식과 자료의 앞 파일, 처음으로 되돌린 스킬의 고친 내용도 여기에 있습니다. 비우면 모두 지웁니다. 되돌릴 수 없습니다.', '비우기')) return false
    works.emptyKept()
    return true
  },
  wipe: () => works.alone(async () => {
    if (works.running.size) throw new WorkError('하는 중인 일이 끝나거나 멈춘 뒤에 지울 수 있습니다.')
    if (!sure('아테나에 둔 것을 모두 지울까요?', '맡긴 일과 문서, AI에 보낸 기록, 배운 것, 학교 양식, 시간표와 학사일정, 업무분장, 맡은 일과 마감, 아바타, 학교 AI 설정, ChatGPT 연결을 이 PC에서 지우고 앱을 처음 상태로 다시 켭니다. 다른 곳에 저장한 문서와 Claude Code의 로그인은 남습니다. 되돌릴 수 없습니다.', '모두 지우기')) return false
    desk.forget(); beta?.stop()
    const left = await works.wipe()
    if (left.length) dialog.showMessageBoxSync({type: 'warning', message: '지우지 못한 것이 있습니다.', detail: `다른 프로그램에서 열려 있는 파일이 있으면 닫고 아래 폴더를 직접 지워 주세요.\n\n${left.join('\n')}`})
    app.relaunch({args: anew()}); app.exit(0)
  }),
  // 다른 PC로 옮기기. 암호는 파일을 잠그고 여는 데만 쓰고 어디에도 적어 두지 않는다.
  moveOut: ({password}) => works.alone(async () => {
    const {filePath} = await dialog.showSaveDialog(win, {title: '옮길 파일 만들기', defaultPath: path.join(app.getPath('documents'), `아테나 옮기기 ${new Date().toLocaleDateString('sv-SE')}.athena`), filters: [{name: '아테나 옮기기 파일', extensions: ['athena']}]})
    if (!filePath) return false
    if (works.inside(filePath)) throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
    desk.hold(true)
    await tool.close() // 도구에 막 적은 것까지 일 폴더에 옮긴 뒤 묶는다
    try { await move.pack(works, filePath, String(password), app.getVersion()) } finally { desk.hold(false) }
    return true
  }),
  moveIn: ({password}) => works.alone(async () => {
    const {filePaths: [file]} = await dialog.showOpenDialog(win, {title: '옮길 파일 고르기', properties: ['openFile'], filters: [{name: '아테나 옮기기 파일', extensions: ['athena']}]})
    if (!file) return false
    const got = await move.unpack(works, file, String(password), app.getVersion()), mine = works.list().length - 1
    if (!sure('이 PC의 아테나를 가져온 것으로 바꿀까요?', `${new Date(got.at).toLocaleString('ko-KR')}에 만든 파일이고 일 ${got.works}개가 들어 있습니다.\n\n${mine ? `지금 이 PC에 있는 일 ${mine}개와 ` : '이 PC의 '}배운 것, 학교 양식, 학사일정, 업무분장, 맡은 일과 마감, 내 페이지와 페이지에 적은 기록(상담 기록 등)은 없어지고 가져온 것으로 바뀝니다. 합쳐지지 않습니다. AI 연결, 학교 AI, 시간표 설정은 이 PC의 것을 그대로 둡니다. 되돌릴 수 없습니다.`, '바꾸기')) { move.drop(works); return false }
    desk.forget() // 앞에 쓰던 글이 가져온 대화에 나타나지 않게 한다
    await tool.close() // 띄워 둔 도구가 늦게 옮기는 것이 가져온 기록을 덮지 않게 먼저 닫는다
    const left = await move.apply(works, got)
    if (left.length) dialog.showMessageBoxSync({type: 'warning', message: '다 가져오지 못했습니다.', detail: `다른 프로그램에서 열려 있는 파일이 있으면 닫고 같은 파일로 한 번 더 가져와 주세요.\n\n${left.join('\n')}`})
    app.relaunch({args: anew()}); app.exit(0)
  }),
  // 아바타. 고른 그림은 문서 엔진이 자세별로 잘라 다시 그린 사본만 둔다. 원본과 원본이 있던 자리는 적어 두지 않는다.
  faces: () => faces().list(works.hermes.roles()),
  drawFace: async ({seat}) => {
    const {filePaths: [file]} = await dialog.showOpenDialog(win, {title: '그림 고르기', properties: ['openFile'], filters: [{name: '그림', extensions: ['gif', 'png', 'jpg', 'jpeg', 'webp']}]})
    if (!file) return false
    await faces().draw(seat, file)
    return true
  },
  nameFace: ({seat, name}) => faces().name(seat, name),
  clearFace: ({seat}) => faces().clear(seat),
  // Gemini에 붙여 넣을 글을 복사하고 Gemini를 브라우저로 연다. 앱은 Gemini에 아무것도 보내지 않는다.
  askGemini: () => { clipboard.writeText(ASK); return shell.openExternal('https://gemini.google.com/app') },
  broken: () => ({n: works.broken.length, stuck: works.stuck}),
  // 최신본의 사본을 교사가 고른 자리에 둔다. 그 뒤 앱에서 고친 것은 사본에 들어가지 않는다.
  saveBundle: async ({id}) => {
    const {filePaths: [folder]} = await dialog.showOpenDialog(win, {title: '이 묶음 저장', properties: ['openDirectory', 'createDirectory']})
    return folder ? works.saveBundle(id, folder) : null
  },
  saveAs: async ({id, name}) => {
    const from = await works.copyable(id, name)
    const {filePath} = await dialog.showSaveDialog(win, {title: '다른 곳에 저장', defaultPath: path.join(app.getPath('documents'), name), filters: [{name: '문서', extensions: [path.extname(name).slice(1)]}]})
    if (!filePath) return false
    if (works.inside(filePath)) throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
    try { await fs.promises.copyFile(from, filePath) } catch (error) { console.error(error); beta?.count('save_as_failed'); throw new WorkError('저장하지 못했습니다. 같은 이름의 파일이 열려 있으면 닫고 다시 해 주세요.') }
    beta?.count('save_as')
    return true
  },
  reveal: ({id, name}) => shell.showItemInFolder(works.file(id, name)),
  refresh: () => { for (const work of works.list()) if (!works.running.has(work.id)) works.absorb(work, undefined, true) }
}
// 명단에 넣은 이름과 학번이 고쳐 쓴 말투에 이미 들어 있으면 알린다. 명단은 이미 바뀌었으므로 여기서 실패해도 그대로 둔다
function soulCheck(out) {
  try {
    const {lists, words} = works.school.roster(), found = works.hermes.soulNames([...new Set([...lists.flatMap(list => list.people.flatMap(p => [p.name, p.number])), ...words])].filter(Boolean).map(String))
    if (found.length && win) dialog.showMessageBox(win, {type: 'warning', title: '아테나', message: '말투와 태도에 명단의 이름이나 학번이 있습니다.', detail: `${found.slice(0, 30).join(', ')}\n\n말투와 태도는 가리지 않고 맡기는 일마다 AI에 그대로 보냅니다. 설정의 "캐릭터와 말투"에서 지우고 저장해 주세요.`, buttons: ['확인']}).catch(console.error)
  } catch (error) { console.error(error) }
  return out
}
const faces = () => new Faces(path.join(app.getPath('userData'), '아바타'), async (file, target, seat) => (await document({do: 'face', path: file, target, seat})).poses)
ipcMain.on('pending-sends', (event, n) => {
  if (win && event.sender === win.webContents && event.senderFrame?.url === page && Number.isSafeInteger(n) && n >= 0) pendingSends = n
})
ipcMain.handle('do', async (event, name, args = {}) => {
  if (!win || event.sender !== win.webContents || event.senderFrame?.url !== page || !Object.hasOwn(commands, name)) return {error: '허용되지 않은 요청입니다.'}
  try { return {ok: await commands[name](args)} } catch (error) {
    if (!(error instanceof WorkError)) console.error(error)
    return {error: error instanceof WorkError ? error.message : '처리하지 못했습니다.'}
  }
})

// 큰 창을 열어 그 일을 보인다. 끝났다는 알림이나 트레이의 하는 일을 눌렀을 때.
function show(id, text) { open(); const tell = () => win?.webContents.send('show', id, text); win.webContents.isLoadingMainFrame() ? win.webContents.once('did-finish-load', tell) : tell() }
// 탐색기의 "보내기 > 아테나에 맡기기"나 아이콘에 끌어다 놓아 넘어온 파일. 큰 창을 열어 지금 보는 일의 자료로 넣기만 하고 보내지는 않는다. 폴더는 받지 않는다.
// 끊긴 네트워크 폴더의 파일이면 확인이 오래 걸릴 수 있어 창부터 열고, 파일로 확인된 것만 넣는다.
const handed = argv => app.isPackaged ? argv.slice(1).filter(a => !a.startsWith('-') && path.isAbsolute(a)) : []
async function take(argv) {
  open()
  const paths = handed(argv)
  const files = (await Promise.all(paths.map(f => fs.promises.stat(f).then(s => s.isFile() && f, () => false)))).filter(Boolean)
  if (!files.length || !win) return
  files.forEach(f => picked.add(f))
  const tell = () => win?.webContents.send('files', files); win.webContents.isLoadingMainFrame() ? win.webContents.once('did-finish-load', tell) : tell()
}
// 창을 닫고 두 시간까지는 엔진과 대화를 켜 둔다. 한 시간 수업을 하고 돌아와도 다시 켜기를 기다리지 않는다.
function rest() { clearTimeout(resting); resting = setTimeout(() => { if (!win && !works.running.size) works.rest().catch(console.error) }, 7200000) }
// 윈도에 로그인할 때 창 없이 켜졌으면 엔진과 대화를 미리 연다. 켠 직후의 첫 일이 늦는 것은 대부분 엔진을 켜는 시간이다. 창을 열지 않으면 두 시간 뒤에 끈다.
// 로그인 직후에는 다른 프로그램도 켜지므로 20초 비킨다. 아직 쓴 적이 없거나 AI 연결을 끊었거나 남은 메모리가 2GB보다 적으면 전처럼 창을 열 때 켠다.
function warm() {
  setTimeout(() => {
    const joined = works.ai === 'chatgpt' ? works.hermes.connected() : works.known(works.ai)
    if (win || leaving || !joined || require('node:os').freemem() < 2 ** 31 || !works.list().some(work => work.messages.length)) return
    works.prepare(); rest()
  }, 20000)
}
function open() {
  clearTimeout(resting)
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return }
  // 닫을 때의 크기와 자리로 연다. 그 자리가 지금 모니터에 다 들어오지 않으면(모니터를 뺐으면) 처음 크기로 연다.
  const seat = path.join(app.getPath('userData'), '창.json'); let kept = {}
  try { kept = JSON.parse(fs.readFileSync(seat, 'utf8')) || {} } catch { /* 처음 켰다 */ }
  const seen = [kept.x, kept.y, kept.width, kept.height].every(Number.isFinite) && screen.getAllDisplays().some(({workArea: a}) => kept.x >= a.x - 10 && kept.y >= a.y - 10 && kept.x + kept.width <= a.x + a.width + 10 && kept.y + kept.height <= a.y + a.height + 10)
  const tint = desk.overlay()
  win = new BrowserWindow({...(seen ? {x: kept.x, y: kept.y, width: kept.width, height: kept.height} : {width: 1360, height: 880}), minWidth: 900, minHeight: 560, show: false, backgroundColor: tint.color, autoHideMenuBar: true,
    ...(process.platform === 'win32' ? {titleBarStyle: 'hidden', titleBarOverlay: tint} : {}),
    webPreferences: {preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true}})
  if (seen && kept.max) win.maximize()
  win.on('close', event => {
    // 닫으면 끝내기로 정했으면 메뉴의 끝내기와 같은 길로 끝낸다. 창은 하던 일을 멈춘 뒤에 닫힌다.
    if (!leaving && desk.leaves(win)) { event.preventDefault(); return quit() }
    if (!leaving && pendingSends > 0 && !sureClose()) return event.preventDefault()
    try { fs.writeFileSync(seat, JSON.stringify({...win.getNormalBounds(), max: win.isMaximized()})) } catch (error) { console.error(error) }
  })
  desk.dress(win)
  // 답에 든 링크는 창 안에서 열지 않고 선생님의 브라우저로 연다.
  const out = address => { if (/^https?:\/\//i.test(address)) shell.openExternal(address).catch(console.error) }
  win.webContents.setWindowOpenHandler(({url}) => { out(url); return {action: 'deny'} })
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('context-menu', (_, at) => {
    const items = at.isEditable ? [{label: '잘라내기', role: 'cut', enabled: at.editFlags.canCut}, {label: '복사', role: 'copy', enabled: at.editFlags.canCopy}, {label: '붙여넣기', role: 'paste', enabled: at.editFlags.canPaste}, {type: 'separator'}, {label: '모두 선택', role: 'selectAll'}]
      : [...(/^https?:\/\//i.test(at.linkURL) ? [{label: '브라우저에서 열기', click: () => out(at.linkURL)}, {label: '주소 복사', click: () => clipboard.writeText(at.linkURL)}] : []), ...(at.selectionText.trim() ? [{label: '복사', role: 'copy'}] : [])]
    if (items.length) Menu.buildFromTemplate(items).popup({window: win})
  })
  // 화면이 멎거나 꺼지면 화면만 다시 띄운다. 맡긴 일은 화면과 따로 돌아서 그대로 이어진다.
  const page_ = win.webContents; let asking = false, gone = 0
  const again = (message, detail, dead) => {
    if (asking || leaving || page_.isDestroyed()) return
    asking = true
    const yes = dialog.showMessageBoxSync(win, {type: 'warning', message, detail: `${detail} 맡긴 일은 멈추지 않고 계속됩니다. 쓰던 글은 조금 전까지 적어 둔 것이 남습니다.`, buttons: [dead ? '창 닫기' : '기다리기', '화면 다시 띄우기'], defaultId: 1, cancelId: 0, noLink: true}) === 1
    asking = false
    if (page_.isDestroyed()) return
    if (yes) page_.reload(); else if (dead) win.destroy() // 꺼진 화면은 기다려도 돌아오지 않는다. 창만 닫고 트레이에 남는다
  }
  win.on('unresponsive', () => again('화면이 멎었습니다.', '잠시 기다리면 풀릴 수도 있습니다.'))
  page_.on('render-process-gone', (_, {reason}) => {
    if (reason === 'clean-exit' || leaving) return
    console.error(new Error(`화면이 꺼짐: ${reason}`))
    // 한 번은 묻지 않고 다시 띄운다. 1분 안에 또 꺼지면 묻는다.
    if (Date.now() - gone > 60000) { gone = Date.now(); page_.reload() } else again('화면이 다시 꺼졌습니다.', '다시 띄워도 같으면 아테나를 끝냈다가 켜 주세요.', true)
  })
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => { pendingSends = 0; tool.close(); win = null; desk.flush(); works.hermes.cancel(); works.uncheck(); rest() })
  win.loadURL(page)
  works.prepare()
}

const sureClose = () => dialog.showMessageBoxSync(win, {type: 'question', message: '자료를 살피고 보내는 중인 말이 있습니다.', buttons: ['잠시 기다리기', '보내지 않고 닫기'], defaultId: 0, cancelId: 0, noLink: true}) === 1
function sureQuit() {
  if (!works.running.size) return pendingSends === 0 || sureClose()
  const detail = pendingSends > 0 ? '지금 끝내면 그 일은 멈추고, 자료를 살피는 중인 말은 보내지 않습니다.' : '지금 끝내면 그 일은 멈춥니다.'
  return dialog.showMessageBoxSync({type: 'question', message: '아직 하고 있는 일이 있습니다.', detail, buttons: ['계속 하기', '멈추고 끝내기'], cancelId: 0, noLink: true}) === 1
}
const reopen = () => leaving ? comeBack() : open()
function quit() { if (sureQuit()) app.quit() }

// 로그인할 때 창 없이 켠다. 윈도의 시작 앱 목록에 이 이름으로 보인다.
const login = {name: '아테나', args: ['--hidden']}
function settle() {
  // 스토어 앱은 묶음의 설정(app/store/extensions.xml)으로 켜지고, 끄는 것은 윈도 설정에서 한다.
  const store = process.windowsStore; if (!store) app.setAppUserModelId('kr.schoolagent.athena')
  const asked = path.join(app.getPath('userData'), '로그인할 때 켜기')
  if (app.isPackaged && !store && !fs.existsSync(asked)) { app.setLoginItemSettings({...login, openAtLogin: true}); fs.writeFileSync(asked, '') } // 처음 한 번만 켠다. 교사가 끄면 다시 켜지 않는다
  tray = new Tray(path.join(__dirname, 'tray.png')); tray.setToolTip('아테나'); tray.on('click', reopen)
  const menu = () => Menu.buildFromTemplate([...desk.lines(), {label: '열기', click: reopen},
    ...(store ? [{label: '로그인할 때 켜기 설정', click: () => shell.openExternal('ms-settings:startupapps')}] : app.isPackaged ? [{label: '로그인할 때 켜기', type: 'checkbox', checked: app.getLoginItemSettings(login).launchItems.some(i => i.name === login.name && i.enabled), click: item => app.setLoginItemSettings({...login, openAtLogin: item.checked})}] : []),
    {type: 'separator'}, {label: '끝내기', click: quit}])
  tray.on('right-click', () => tray.popUpContextMenu(menu()))
}

// 설치 파일이 새 판을 깔기 전에 부른다. 켜져 있던 앱과 엔진이 다 꺼질 때까지 기다린다.
// --wipe: 제거 프로그램이 "아테나에 둔 것도 지울까요?"에 예라고 했을 때 부른다. 모두 지우기와 같은 길로 일과 자료, 엔진 쪽의 기억과 ChatGPT 연결을 지운다.
// 이 폴더에 남는 설정과 화면 기억은 앱이 꺼진 뒤 제거 프로그램이 폴더째 지운다.
if (process.argv.includes('--quit') || process.argv.includes('--wipe')) app.whenReady().then(async () => {
  // 하는 일이 있으면 켜져 있던 앱이 교사에게 묻는다. 계속 하겠다고 하면 설치를 멈춘다.
  for (let n = 0; !app.requestSingleInstanceLock(); n++) { if (n === 35) return app.exit(1); await new Promise(r => setTimeout(r, 1000)) }
  const off = new Works(path.join(app.getPath('userData'), 'works'), {windowsStore: process.windowsStore})
  if (!process.argv.includes('--wipe')) { await off.hermes.stop(off.command); return app.exit() }
  try { app.exit((await off.wipe()).length ? 1 : 0) } catch (error) { console.error(error); app.exit(1) }
})
else if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_, argv) => {
    const off = argv.includes('--quit') || argv.includes('--wipe')
    if (leaving) { if (off) back = false; else if (!argv.includes('--hidden')) comeBack(handed(argv)); return }
    argv.includes('--quit') ? quit() : argv.includes('--hidden') || take(argv).catch(console.error)
  })
  app.on('will-quit', () => { if (back) app.relaunch({args: [...anew(), ...back]}) })
  app.whenReady().then(() => {
    if (!beta) clearBetaFiles(app.getPath('userData'))
    const options = {windowsStore: process.windowsStore}
    if (!app.isPackaged && process.env.SCHOOL_AGENT_HERMES) options.command = process.env.SCHOOL_AGENT_HERMES[0] === '[' ? JSON.parse(process.env.SCHOOL_AGENT_HERMES) : process.env.SCHOOL_AGENT_HERMES // [파이썬, "-X", "utf8", "-m", "hermes_cli.main"] 꼴로 적으면 묶어 넣은 것처럼 헤르메스에 AI 목록도 묻는다
    works = new Works(path.join(app.getPath('userData'), 'works'), options)
    works.confirming = () => desk.prefs.confirm === true // 편집 전 확인하기를 켰는지
    // 대화로 앱의 설정을 바꾸는 통로(change.cjs)가 쓰는 화면 쪽 기능. 바뀌면 화면이 설정과 목록을 다시 읽는다
    works.app = {prefs: () => desk.commands.prefs(), setPrefs: next => desk.commands.setPrefs(next), open: name => { if (!win) return false; win.webContents.send('pane', name); return true },
      faces: {list: () => faces().list(works.hermes.roles()), name: (seat, name) => faces().name(seat, name), clear: seat => faces().clear(seat)}}
    works.on('settings', () => win?.webContents.send('prefs'))
    works.on('change', work => win?.webContents.send('change', work))
    works.on('saying', (id, text) => win?.webContents.send('saying', id, text))
    works.on('sent', () => { if (win) works.prepare() }) // 이 일이 미리 열어 둔 대화를 썼으면, 끝나기 전에 또 맡길 수 있게 하나 더 연다
    works.on('idle', () => {
      if (win) works.prepare(); else if (!leaving) rest()
      works.awake() // 예약한 일이 있으면 엔진이 켜져 있어야 때를 잰다
    })
    // 창을 보고 있지 않으면 끝난 일을 알린다. 누르면 그 일을 연다. 메인 대화가 시킨 일이 아직 돌고 있으면 그 일이 끝날 때 알린다.
    works.on('end', work => {
      if (leaving || !desk.prefs.notify || win?.isFocused() || !['done', 'failed'].includes(work.state) || work.id === 'main' && works.running.size || work.state === 'done' && (!work.protect || work.queued?.[0]?.checked) && work.queued?.length && !work.paused) return // 멈춰 둔 줄은 곧 이어지지 않으므로 알린다
      const note = new Notification({title: work.state === 'failed' ? '끝내지 못했습니다' : '끝났습니다', body: work.timed ? '예약한 일입니다.' : work.title}) // 교사가 자리에 없을 때 뜨는 알림에는 일 제목(이름이 들 수 있다)을 적지 않는다
      note.on('click', () => show(work.id)); note.show()
    })
    // 줄에 세운 말이 저절로 전해지지 못하고 남았다. 끝났다는 알림도 뜨지 않았으므로 여기서 알린다.
    works.on('held', work => {
      if (leaving || !desk.prefs.notify || win?.isFocused()) return
      const note = new Notification({title: '전하지 못한 말이 있습니다', body: '확인하고 다시 보내 주세요.'})
      note.on('click', () => show(work.id)); note.show()
    })
    // 가릴 수 없는 것을 처음 쓸 때 띄우는 경고 창. 답을 기다리지 않고 일은 그대로 이어진다.
    works.on('warn', (work, what) => {
      if (leaving || !win || desk.prefs.unwarned) return
      dialog.showMessageBox(win, {type: 'warning', title: '아테나', message: `${what}에서는 이름과 개인정보를 다 가리지 못합니다.`, buttons: ['확인'], checkboxLabel: '다시 보지 않기',
        detail: what === '브라우저' ? 'AI가 웹 화면을 직접 읽습니다. 학생 정보가 보이는 화면은 열지 마세요. 새로 뜬 엣지 창에서 AI가 하는 일을 볼 수 있습니다.' : what === '그림' ? '이 PC에 있는 그림을 바탕으로 새 그림을 그리려고 그 그림을 그대로 OpenAI로 보냅니다. 그림 속 이름표나 얼굴은 가려지지 않습니다.' : 'AI가 선생님이 넣은 사진의 원본으로 작업합니다. 사진 속 이름표나 얼굴은 가려지지 않습니다.'})
        .then(({checkboxChecked}) => { if (checkboxChecked) desk.commands.setPrefs({unwarned: true}) }).catch(console.error)
    })
    // 보호를 끈 일이 명령을 해도 되는지 묻고 기다린다. 명령에는 파일 이름이 들 수 있어 알림에 적지 않는다.
    works.on('permit', work => {
      if (leaving || !desk.prefs.notify || win?.isFocused()) return
      const note = new Notification({title: '허락을 기다립니다', body: 'AI가 이 PC에서 하려는 일을 확인해 주세요.'})
      note.on('click', () => show(work.id)); note.show()
    })
    session.defaultSession.setPermissionRequestHandler((_, __, done) => done(false))
    session.defaultSession.webRequest.onBeforeRequest((request, done) => done({cancel: !/^(file|data|devtools):/.test(request.url)}))
    app.setAboutPanelOptions({applicationName: '아테나', copyright: '헤르메스 에이전트(Hermes Agent)를 엔진으로 씁니다.'})
    Menu.setApplicationMenu(Menu.buildFromTemplate([{label: '아테나', submenu: [{label: '아테나 정보', role: 'about'}, {label: '종료', accelerator: 'Ctrl+Q', click: quit}]},
      {label: '편집', submenu: [{label: '되돌리기', role: 'undo'}, {label: '다시 하기', role: 'redo'}, {type: 'separator'}, {label: '잘라내기', role: 'cut'}, {label: '복사', role: 'copy'}, {label: '붙여넣기', role: 'paste'}, {label: '모두 선택', role: 'selectAll'}]},
      {label: '보기', submenu: [{label: '크게', accelerator: 'Ctrl+=', click: () => desk.zoom(1)}, {label: '작게', accelerator: 'Ctrl+-', click: () => desk.zoom(-1)}, {label: '원래 크기', accelerator: 'Ctrl+0', click: () => desk.zoom(0)}, {type: 'separator'}, {label: '전체 화면', role: 'togglefullscreen'}, ...(app.isPackaged ? [] : [{type: 'separator'}, {role: 'reload'}, {role: 'toggleDevTools'}])]}]))
    tool.start(works, {hand: ({name, text, say}) => { // 업무 견본이 넘긴 기록을 새 일의 자료로 넣는다. 보내는 것은 교사가 한다
      const folder = path.join(pasted(), Math.random().toString(36).slice(2, 10)), file = path.join(folder, `${name.replace(/[\\/:*?"<>|\r\n]/g, ' ').trim().slice(0, 60) || '기록'}.csv`)
      fs.mkdirSync(folder, {recursive: true}); fs.writeFileSync(file, text); picked.add(file); win?.webContents.send('files', [file], say)
    }, setuk: async () => (await dialog.showOpenDialog(win, {title: '점검할 세특 고르기', properties: ['openFile'], filters: [{name: '엑셀, 한글', extensions: ['xlsx', 'xls', 'csv', 'hwpx', 'hwp']}]})).filePaths[0]})
    settle()
    desk.start({works, picked, open: reopen, login, tray})
    try { beta?.start({works, home: app.getPath('userData'), version: app.getVersion(), prefs: () => desk.prefs}) } catch (error) { console.error(error) }
    works.clock() // 숨은 채 켜져도 예약한 일이 있으면 엔진을 켠다
    if (process.argv.includes('--hidden')) warm(); else take(process.argv).catch(console.error)
  })
  app.on('window-all-closed', () => {}) // 창을 닫아도 트레이에 남아 맡긴 일을 한다
  app.on('before-quit', event => {
    if (leaving === 'done' || !works) return
    works.hermes.cancel()
    event.preventDefault()
    if (leaving) return
    leaving = works.closing = true; desk.flush() // 도구를 닫는 사이 일이 끝나도 다음 대화를 열지 않게 바로 알린다
    tool.close().then(() => Promise.race([works.stopAll(), new Promise(r => setTimeout(r, 20000))]).then(() => Promise.race([works.closeLines(), new Promise(r => setTimeout(r, 3000))]))).finally(async () => {
      // 다시 켤 것이면 엔진이 꺼지기를 기다린다. 늦게 듣는 끄기가 새로 켠 엔진을 끄지 않게 한다.
      if (back) await works.hermes.stop(works.command); else works.hermes.leave(works.command)
      leaving = 'done'; app.quit()
    })
  })
}
