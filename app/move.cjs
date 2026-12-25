// 다른 PC로 옮기기. 맡긴 일, 학교 양식, 배운 것, 설정을 파일 하나로 내보내고 새 PC에서 가져온다.
// 파일에는 실제 이름이 든 이름표와 자료가 있어 교사가 정한 암호로 잠근다. AI 로그인은 넣지 않는다.
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {Readable} = require('node:stream')
const {pipeline} = require('node:stream/promises')
const {WorkError, document, SOURCES, RESULTS, VERSIONS} = require('./document.cjs')

const MARK = 'ATHENA-MOVE-1\n', TAG = 16, STAGE = '.옮겨 오는 중', NEW = '.새것', OLD = '.옮기기 전', NONE = '.없던 것', STALE = '.사본 비울 것'
// 옮기는 것: 일, 학교 양식, 학사일정(학교와 인증키), 업무분장, 맡은 일과 마감, 예약한 일(꺼진 채로), 배운 것(기억과 스킬, 꺼 둔 것, 확인한 기록).
// 옮기지 않는 것: AI 로그인과 고른 AI, 학교 AI 주소와 시간표 폴더(PC와 학교 망마다 달라 새 PC에서 다시 정한다), 지운 것, 엔진의 대화 기록, AI가 보던 가명 사본.
const DATA = ['가리개/scopes', '프로젝트.json', '학교 양식', '학사일정.json', '교시 시각.json', '페이지.json', '페이지', '업무분장.txt', '맡은 일.json', '정해 둔 때.json', '학생 명단.json', '꺼 둔 것', '확인한 것'], ENGINE = ['memories', 'skills', 'school-agent/학교 스킬.json']
const seats = works => [['works', works.root], ...DATA.map(name => [`data/${name}`, path.join(works.root, '..', name)]), ...ENGINE.map(name => [`engine/${name}`, works.hermes.home(...name.split('/'))])]
const key = (password, salt) => crypto.scryptSync(String(password).normalize('NFC'), salt, 32, {N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28})
const newer = (a, b) => { const [x, y] = [a, b].map(v => String(v).split('.').map(Number)); for (let n = 0; n < 3; n++) if ((x[n] || 0) !== (y[n] || 0)) return (x[n] || 0) > (y[n] || 0); return false }
const rm = place => fs.rmSync(place, {recursive: true, force: true, maxRetries: 10, retryDelay: 300})
const completed = works => path.join(works.root, '..', '.옮기기 완료')
const MAX_HEADER = 8192
function idle(works) {
  if (process.env.SCHOOL_ENGINE_HOME) throw new WorkError('개발용 엔진 자리를 쓰는 중이라 옮기지 않았습니다.')
  if (works.running.size || works.switching || works.closing) throw new WorkError('하는 중인 일이 끝나거나 멈춘 뒤에 옮길 수 있습니다.')
}

function* files(dir, rel) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    if (entry.name === '__pycache__' || entry.name.endsWith('.tmp')) continue
    if (entry.isDirectory()) yield* files(path.join(dir, entry.name), `${rel}/${entry.name}`)
    else if (entry.isFile()) yield [`${rel}/${entry.name}`, path.join(dir, entry.name)]
  }
}
function* all(works, exported) {
  for (const [rel, at] of seats(works)) {
    if (rel === 'data/가리개/scopes') yield* files(exported, rel)
    else if (rel === 'works') { for (const id of fs.readdirSync(at)) if (!id.startsWith('.') && fs.existsSync(path.join(at, id, 'work.json'))) yield* files(path.join(at, id), `${rel}/${id}`) } // 지우는 중이거나 읽지 못해 옮겨 둔 일은 두고 간다
    else if (fs.statSync(at, {throwIfNoEntry: false})?.isDirectory()) yield* files(at, rel)
    else if (fs.existsSync(at)) yield [rel, at]
  }
}

// 파일: 표식, 한 줄 머리말(앱 판, 만든 때, salt, iv), 잠근 내용, 확인 값. 내용은 [머리 길이][{p: 경로, n: 크기}][파일]을 이은 것이다. 문서는 이미 압축돼 있어 따로 압축하지 않는다.
async function pack(works, target, password, version) {
  idle(works)
  if (String(password).length < 8) throw new WorkError('암호는 8자 이상으로 정해 주세요.')
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12)
  const head = Buffer.from(MARK + JSON.stringify({version, at: new Date().toISOString(), salt: salt.toString('base64'), iv: iv.toString('base64')}) + '\n')
  const cipher = crypto.createCipheriv('aes-256-gcm', key(password, salt), iv); cipher.setAAD(head)
  const half = `${target}.쓰는 중`, exported = fs.mkdtempSync(path.join(works.root, '.옮김-'))
  try {
    await works.guard.export([...works.list().filter(w => w.protect).map(w => w.id), ...works.school.scopes()], exported)
    fs.writeFileSync(half, head)
    await pipeline(Readable.from((function* () {
      for (const [p, file] of all(works, exported)) {
        if (!validPath(works, p)) throw new WorkError('다른 PC에서 쓸 수 없는 경로가 있어 내보내지 않았습니다. 파일과 폴더 이름을 확인해 주세요.')
        const data = fs.readFileSync(file), about = Buffer.from(JSON.stringify({p, n: data.length})), size = Buffer.alloc(4)
        if (about.length > MAX_HEADER) throw new WorkError('경로가 너무 길어 내보내지 않았습니다. 파일과 폴더 이름을 줄여 주세요.')
        size.writeUInt32BE(about.length); yield Buffer.concat([size, about]); yield data
      }
    })()), cipher, fs.createWriteStream(half, {flags: 'a'}))
    fs.appendFileSync(half, cipher.getAuthTag()); fs.renameSync(half, target)
  } catch (error) {
    fs.rmSync(half, {force: true})
    if (error.guard || error instanceof WorkError) throw error
    console.error(error)
    throw new WorkError('옮길 파일을 만들지 못했습니다. 저장할 곳에 빈 공간이 있는지 확인해 주세요.')
  }
  finally { rm(exported) }
}

// 내보낼 때도 받을 때도 정한 자리 밖이나 윈도가 따로 쓰는 이름은 거절한다.
function validPath(works, p) {
  if (typeof p !== 'string') return false
  const parts = p.split('/')
  const fine = parts.length < 40 && parts.every(part => part && part.length < 200 && !/^\.+$|[\\:*?"<>|\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))
  return fine && (parts[0] === 'works' ? parts.length > 2 && !parts[1].startsWith('.') : seats(works).some(([rel]) => p === rel || p.startsWith(rel + '/')))
}
function seat(works, stage, p) {
  if (!validPath(works, p)) throw new WorkError('아테나에서 만든 옮기기 파일이 아닙니다.')
  return path.join(stage, ...p.split('/'))
}
// 암호로 열어 앱 폴더 안의 임시 자리에 푼다. 확인 값이 맞아 손대지 않은 파일인 것을 본 뒤에만 내용을 읽는다. 아직 이 PC의 것은 건드리지 않는다.
async function unpack(works, file, password, version) {
  idle(works)
  const bad = new WorkError('파일을 열지 못했습니다. 암호가 맞는지 확인해 주세요. 암호가 맞다면 파일이 깨진 것입니다.'), stage = path.join(works.root, '..', STAGE), plain = path.join(stage, '.푼 것')
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, start = Buffer.alloc(4096), tag = Buffer.alloc(TAG)
  try { fs.readSync(fd, start, 0, start.length, 0); if (size > TAG) fs.readSync(fd, tag, 0, TAG, size - TAG) } finally { fs.closeSync(fd) }
  const end = start.indexOf('\n', MARK.length)
  if (start.subarray(0, MARK.length).toString() !== MARK || end < 0) throw new WorkError('아테나에서 만든 옮기기 파일이 아닙니다.')
  const head = start.subarray(0, end + 1); let about, out = null
  try { about = JSON.parse(head.subarray(MARK.length)) } catch { throw bad }
  if (newer(about.version, version)) throw new WorkError('이보다 새 버전의 아테나에서 만든 파일입니다. 이 PC의 아테나를 새 버전으로 올린 뒤 가져와 주세요.')
  if (fs.existsSync(completed(works)) || fs.existsSync(stage)) mend(works) // 지난번의 표식이나 백업을 새 이관과 섞지 않는다
  fs.mkdirSync(stage, {recursive: true})
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(password, Buffer.from(String(about.salt), 'base64')), Buffer.from(String(about.iv), 'base64'))
    decipher.setAAD(head); decipher.setAuthTag(tag)
    await pipeline(fs.createReadStream(file, {start: head.length, end: size - TAG - 1}), decipher, fs.createWriteStream(plain)) // 확인 값이 다르면 여기서 멈춘다
    await pipeline(fs.createReadStream(plain), async source => {
      let rest = Buffer.alloc(0), left = 0
      for await (const chunk of source) {
        rest = rest.length ? Buffer.concat([rest, chunk]) : chunk
        for (;;) {
          if (out !== null) { const part = rest.subarray(0, left); fs.writeSync(out, part); left -= part.length; rest = rest.subarray(part.length); if (left) break; fs.closeSync(out); out = null }
          if (rest.length >= 4 && rest.readUInt32BE(0) > MAX_HEADER) throw bad
          if (rest.length < 4 || rest.length < 4 + rest.readUInt32BE(0)) break
          const length = rest.readUInt32BE(0), {p, n} = JSON.parse(rest.subarray(4, 4 + length)), to = seat(works, stage, p)
          if (!Number.isSafeInteger(n) || n < 0) throw bad
          rest = rest.subarray(4 + length); fs.mkdirSync(path.dirname(to), {recursive: true}); out = fs.openSync(to, 'wx'); left = n // 같은 자리에 두 번 쓰지 않는다
        }
      }
      if (out !== null || rest.length) throw bad
    })
    fs.rmSync(plain)
    if (!fs.existsSync(path.join(stage, 'works', 'main', 'work.json'))) throw bad
  } catch (error) {
    if (out !== null) fs.closeSync(out)
    rm(stage)
    if (error.code === 'ENOSPC') throw new WorkError('이 PC에 빈 공간이 모자라 가져오지 못했습니다.')
    if (!(error instanceof WorkError) && !/authenticate/.test(error.message)) console.error(error) // 틀린 암호는 오류로 적지 않는다
    throw error instanceof WorkError ? error : bad
  }
  return {stage, at: about.at, works: fs.readdirSync(path.join(stage, 'works')).length - 1}
}
const drop = works => rm(path.join(works.root, '..', STAGE))

// 풀어 둔 것으로 이 PC의 일, 학교 양식, 학사일정, 배운 것을 바꾼다. 이 PC에 있던 것은 새것이 다 놓인 뒤에 지운다.
// 바꾸지 못하면 있던 것으로 되돌리고 못 바꾼 자리를 돌려준다. 끝나면 앱을 다시 켜야 한다.
async function apply(works, {stage}) {
  try {
    idle(works)
    // 옛 PC의 AI 대화와 가명 사본은 여기에 없다. 다음 말부터 지난 대화를 간추려 잇고 사본은 새로 놓는다. 하나라도 읽지 못하면 아무것도 바꾸지 않는다.
    for (const id of fs.readdirSync(path.join(stage, 'works'))) {
      const folder = path.join(stage, 'works', id), file = path.join(folder, 'work.json')
      const {clock, ...work} = JSON.parse(fs.readFileSync(file, 'utf8')) // 시간표는 이 PC에서 정한 것으로 다시 놓는다
      if (work.id !== id) throw new Error('일의 번호가 폴더와 다르다')
      fs.writeFileSync(file, JSON.stringify({...work, session: null, past: [], recap: true, desk: {files: {}, sources: {}}}, null, 1))
      for (const name of [SOURCES, RESULTS, VERSIONS]) fs.mkdirSync(path.join(folder, name), {recursive: true}) // 빈 폴더는 파일에 담기지 않는다
    }
    // 예약한 일은 꺼진 채로 들어온다. 새 PC에서 교사가 보고 켜야 혼자 돌기 시작한다. 놓친 일을 묻던 것도 가져오지 않는다.
    const timed = path.join(stage, 'data', '정해 둔 때.json'), main = path.join(stage, 'works', 'main', 'work.json')
    // 가져온 것에 없어도 이 PC에 정해 둔 것이 있었으면 빈 목록을 둔다. 다시 켤 때 엔진에 걸려 있던 작업을 치운다.
    if (fs.existsSync(timed)) fs.writeFileSync(timed, JSON.stringify(JSON.parse(fs.readFileSync(timed, 'utf8')).map(s => ({...s, on: false})), null, 1))
    else if (fs.existsSync(works.timed.file)) { fs.mkdirSync(path.dirname(timed), {recursive: true}); fs.writeFileSync(timed, '[]') }
    if (fs.existsSync(main)) { const {late, ...rest} = JSON.parse(fs.readFileSync(main, 'utf8')); fs.writeFileSync(main, JSON.stringify(rest, null, 1)) }
  } catch (error) { drop(works); if (error instanceof WorkError) throw error; console.error(error); throw new WorkError('파일에 든 일을 읽지 못해 가져오지 않았습니다. 이 PC에 있던 일은 그대로입니다.') }
  await works.stopAll(); await works.closeLines(); document.rest()
  const sessions = works.list().flatMap(work => [...(work.past || []), work.session].filter(Boolean))
  await works.hermes.stop(works.command)
  const pairs = seats(works).map(([rel, to]) => [path.join(stage, ...rel.split('/')), to])
  try {
    for (const [from, to] of pairs) { // 엔진 폴더는 다른 드라이브일 수 있어 먼저 제자리 옆에 다 가져다 둔다
      fs.mkdirSync(path.dirname(to), {recursive: true})
      rm(to + NEW); if (!fs.existsSync(from)) continue
      try { fs.renameSync(from, to + NEW) } catch (error) { if (error.code !== 'EXDEV') throw error; fs.cpSync(from, to + NEW, {recursive: true}) }
    }
    fs.writeFileSync(path.join(works.deskRoot, STALE), '')
    for (const [, to] of pairs) {
      if (fs.existsSync(to)) fs.renameSync(to, to + OLD); else fs.writeFileSync(to + NONE, '')
      if (fs.existsSync(to + NEW)) fs.renameSync(to + NEW, to)
    }
    fs.writeFileSync(completed(works), '', {flag: 'wx'}) // 임시 폴더를 반만 지워도 완료 표식은 남는다
  } catch (error) { console.error(error); try { mend(works) } catch (error) { console.error(error) } return [error.path || '아테나 자료 폴더'] }
  try { mend(works) } catch (error) { console.error(error) } // 남은 것은 다시 켤 때 치운다
  // 이 PC에 있던 일이 엔진에 남긴 대화도 지운다. 놓친 이름이 들어 있을 수 있다.
  for (const session of sessions) await works.hermes.dropSession(works.command, session)
  return []
}
// 완료 표식을 남긴 뒤에는 정리만 다시 한다. 표식이 없는 구버전은 임시 폴더가 있을 때만 되돌린다.
function mend(works) {
  const done = completed(works), back = !fs.existsSync(done) && fs.existsSync(path.join(works.root, '..', STAGE)), stale = path.join(works.deskRoot, STALE)
  for (const [, to] of seats(works)) {
    if (back && fs.existsSync(to + NONE)) rm(to)
    else if (back && fs.existsSync(to + OLD)) { rm(to); fs.renameSync(to + OLD, to) }
    for (const end of [NEW, OLD, NONE]) rm(to + end)
  }
  // 다 바꿨으면 앞 일의 가명 사본을 비운다. 남으면 번호가 같은 가져온 일에 앞 일의 결과가 섞인다.
  if (!back && fs.existsSync(stale)) {
    for (const name of fs.readdirSync(works.deskRoot)) if (!['engine', 'home', '.private', STALE].includes(name)) rm(path.join(works.deskRoot, name))
    for (const id of fs.readdirSync(works.root)) if (!id.startsWith('.')) fs.mkdirSync(path.join(works.deskRoot, id), {recursive: true})
  }
  rm(stale)
  drop(works)
  rm(done)
}

module.exports = {pack, unpack, apply, drop, mend}
