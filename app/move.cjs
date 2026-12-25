// 다른 PC로 옮기기. 맡긴 일, 학교 양식, 배운 것, 설정을 파일 하나로 내보내고 새 PC에서 가져온다.
// 파일에는 실제 이름이 든 이름표와 자료가 있어 교사가 정한 암호로 잠근다. AI 로그인은 넣지 않는다.
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {Readable} = require('node:stream')
const {pipeline} = require('node:stream/promises')
const {WorkError, document, keep, now, SOURCES, RESULTS, VERSIONS} = require('./document.cjs')

const MARK = 'ATHENA-MOVE-1\n', TAG = 16, STAGE = '.옮겨 오는 중', NEW = '.새것', OLD = '.옮기기 전', NONE = '.없던 것', STALE = '.사본 비울 것'
// 옮기는 것: 일, 프로젝트와 그 지침, 학교 양식, 학사일정(학교와 인증키), 업무분장, 맡은 일과 마감, 수업 메모, 예약한 일(꺼진 채로), 배운 것(기억과 스킬, 꺼 둔 것, 확인한 기록), 교사가 고친 말투와 태도, 캐릭터의 이름과 그림, 목록에서 고정하거나 보관한 것.
// 옮기지 않는 것: AI 로그인과 고른 AI, 연결한 서비스(키가 들어 있고 프로그램은 PC마다 자리가 다르다), 학교 AI 주소와 시간표 폴더(PC와 학교 망마다 달라 새 PC에서 다시 정한다), 화면 설정과 사본 폴더, 지운 것, 엔진의 대화 기록, AI가 보던 가명 사본, 플러그인(코드가 들 수 있어 새 PC에서 다시 살펴보고 설치한다).
const DATA = ['가리개/scopes', '프로젝트.json', '프로젝트 지침.json', '학교 양식', '학사일정.json', '교시 시각.json', '페이지.json', '페이지', '업무분장.txt', '업무분장 적은 일.txt', '맡은 일.json', '수업 메모.json', '정해 둔 때.json', '학생 명단.json', '꺼 둔 것', '확인한 것', '아바타', '목록 표시.json'], ENGINE = ['memories', 'skills', 'school-agent/학교 스킬.json', 'SOUL.md']
const LOOKS = ['data/아바타', 'data/목록 표시.json', 'engine/SOUL.md'] // 나중에 더한 것. 머리말에 looks가 없는 앞 판의 파일에는 들어 있지 않으므로 이 PC의 것을 그대로 둔다
const seats = works => [['works', works.root], ...DATA.map(name => [`data/${name}`, path.join(works.root, '..', name)]), ...ENGINE.map(name => [`engine/${name}`, works.hermes.home(...name.split('/'))])]
const key = (password, salt) => crypto.scryptSync(String(password).normalize('NFC'), salt, 32, {N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28})
const newer = (a, b) => { const [x, y] = [a, b].map(v => String(v).split('.').map(Number)); for (let n = 0; n < 3; n++) if ((x[n] || 0) !== (y[n] || 0)) return (x[n] || 0) > (y[n] || 0); return false }
const rm = place => fs.rmSync(place, {recursive: true, force: true, maxRetries: 10, retryDelay: 300})
const completed = works => path.join(works.root, '..', '.옮기기 완료')
const MAX_HEADER = 8192, CHUNK = 2 ** 20
function idle(works) {
  if (process.env.SCHOOL_ENGINE_HOME) throw new WorkError('개발용 엔진 자리를 쓰는 중이라 옮기지 않았습니다.')
  if (works.running.size || works.switching || works.closing) throw new WorkError('하는 중인 일이 끝나거나 멈춘 뒤에 옮길 수 있습니다.')
}

function* files(dir, rel) {
  let inside; try { inside = fs.readdirSync(dir, {withFileTypes: true}) } catch { return yield [rel, dir] } // 읽지 못하는 폴더는 담을 때 파일처럼 걸린다
  for (const entry of inside) {
    if (entry.name === '__pycache__' || entry.name.endsWith('.tmp')) continue
    if (entry.isDirectory()) yield* files(path.join(dir, entry.name), `${rel}/${entry.name}`)
    else if (entry.isFile()) yield [`${rel}/${entry.name}`, path.join(dir, entry.name)]
  }
}
const opened = (works, id) => works.works.has(id) && fs.existsSync(path.join(works.root, id, 'work.json'))
function* all(works, exported) {
  for (const [rel, at] of seats(works)) {
    if (rel === 'engine/SOUL.md' && !works.hermes.soulText().mine) continue // 처음 글을 가져가면 새 PC가 고친 글로 알고 다음 판의 글로 바꾸지 않는다
    if (rel === 'data/가리개/scopes') yield* files(exported, rel)
    else if (rel === 'works') { for (const id of fs.readdirSync(at)) if (opened(works, id)) yield* files(path.join(at, id), `${rel}/${id}`) } // 지우는 중이거나 읽지 못해 열지 못한 일은 두고 간다(unread)
    else if (fs.statSync(at, {throwIfNoEntry: false})?.isDirectory()) yield* files(at, rel)
    else if (fs.existsSync(at)) yield [rel, at]
  }
}
// 열지 못해 담기지 않고, 가져오면 함께 없어지는 일의 수. 따로 옮겨 둔 것과 그러지 못해 제자리에 남은 것이다.
const unread = works => fs.readdirSync(works.root, {withFileTypes: true}).filter(at => at.isDirectory() && (at.name.startsWith('.') ? at.name.startsWith('.읽지 못함-') : !opened(works, at.name))).length

// 담지 못하면 그것만 빼고 가는 것: 일의 자료와 문서. 그 밖의 것(일의 기록, 이름표, 보낸 것, 명단, 학교 양식과 공통 자료)이 빠지면 일이 열리지 않거나 이름이 덜 가려져 멈춘다.
const spare = p => /^works\/[^/]+\/(?!보낸 것\/)[^/]+\//.test(p)
const called = (works, p) => { const [top, id, ...rest] = p.split('/'); return top === 'works' ? `(${works.get(id).title}) ${rest.slice(spare(p) ? 1 : 0).join('/')}` : [id, ...rest].join('/') }
// 파일 하나를 조각으로 흘린다. 첫 조각까지 읽힌 뒤에 머리를 적는다. 머리를 적은 뒤에 막히거나 바뀐 것을 알면 그 파일을 빼고 처음부터 다시 묶는다(again).
function* carry(works, exported, lost) {
  for (const [p, file] of all(works, exported)) if (!lost.has(p)) {
    let fd, begun = false
    try {
      const about = n => Buffer.from(JSON.stringify({p, n})), size = Buffer.alloc(4)
      if (!validPath(works, p) || about(Number.MAX_SAFE_INTEGER).length > MAX_HEADER) throw new WorkError(`다른 PC에서 쓸 수 없는 경로가 있어 내보내지 않았습니다: ${called(works, p)}. 이름을 바꾸거나 줄여 주세요.`)
      fd = fs.openSync(file, 'r')
      const read = left => { const part = Buffer.allocUnsafe(Math.min(left, CHUNK)), n = left && fs.readSync(fd, part, 0, part.length, null); if (left && !n) throw new Error('담는 도중 줄었다'); return part.subarray(0, n) }
      const state = () => { const {size, mtimeMs} = fs.fstatSync(fd); return [size, mtimeMs] }, was = state()
      let left = was[0], part = read(left)
      size.writeUInt32BE(about(left).length); begun = true; yield Buffer.concat([size, about(left)])
      for (;;) { yield part; left -= part.length; if (!left) break; part = read(left) }
      if (state().join() !== was.join()) throw new Error('담는 도중 바뀌었다')
    } catch (error) {
      if (!(error instanceof WorkError)) console.error(error)
      if (!spare(p)) throw error instanceof WorkError ? error : new WorkError(`${called(works, p)} 파일을 읽지 못해 내보내지 않았습니다. 다른 프로그램에서 열려 있으면 닫고 다시 해 주세요.`)
      lost.add(p); if (begun) throw Object.assign(new Error(p), {again: true})
    } finally { if (fd !== undefined) fs.closeSync(fd) }
  }
}

// 파일: 표식, 한 줄 머리말(앱 판, 말투와 캐릭터를 담았는지, 만든 때, salt, iv), 잠근 내용, 확인 값. 내용은 [머리 길이][{p: 경로, n: 크기}][파일]을 이은 것이다. 문서는 이미 압축돼 있어 따로 압축하지 않는다.
// 담지 못해 뺀 파일의 이름을 돌려준다.
async function pack(works, target, password, version, lost = new Set()) {
  idle(works)
  if (String(password).length < 8) throw new WorkError('암호는 8자 이상으로 정해 주세요.')
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12)
  const head = Buffer.from(MARK + JSON.stringify({version, looks: true, at: new Date().toISOString(), salt: salt.toString('base64'), iv: iv.toString('base64')}) + '\n')
  const cipher = crypto.createCipheriv('aes-256-gcm', key(password, salt), iv); cipher.setAAD(head)
  const half = `${target}.쓰는 중`, exported = fs.mkdtempSync(path.join(works.root, '.옮김-'))
  try {
    await works.guard.export([...works.list().filter(w => w.protect || w.tagged).map(w => w.id), ...works.school.scopes()], exported)
    fs.writeFileSync(half, head)
    await pipeline(Readable.from(carry(works, exported, lost)), cipher, fs.createWriteStream(half, {flags: 'a'}))
    fs.appendFileSync(half, cipher.getAuthTag(), {flush: true}); fs.renameSync(half, target)
    return [...lost].map(p => called(works, p))
  } catch (error) {
    fs.rmSync(half, {force: true})
    if (error.again) return await pack(works, target, password, version, lost)
    if (error.guard || error instanceof WorkError) throw error
    console.error(error)
    throw new WorkError(error.code === 'ENOSPC' ? '빈 공간이 모자라 옮길 파일을 만들지 못했습니다. 공간을 비우거나 다른 곳을 골라 다시 해 주세요.' : '옮길 파일을 만들지 못했습니다. 저장할 곳에 파일을 쓸 수 있는지 확인하고 다시 해 주세요.')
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
// 기록에 적힌 이름도 앱이 자리로 쓴다. 남이 만든 묶음이 앱 폴더 밖을 가리키면 가져오지 않는다. 일의 나머지 칸은 works.folder가 막는다.
function inside(names) { for (const name of names) if (String(name).split(/[\\/]/).some(part => /^[. ]*$|[:\x00]/.test(part))) throw new Error('자리 밖의 파일이 적혀 있다') }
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
          if (out !== null) { const part = rest.subarray(0, left); fs.writeSync(out, part); left -= part.length; rest = rest.subarray(part.length); if (left) break; fs.fsyncSync(out); fs.closeSync(out); out = null }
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
    if (error.code === 'ENOSPC') throw new WorkError('이 PC에 빈 공간이 모자라 가져오지 못했습니다. 공간을 비우고 다시 해 주세요.')
    if (!(error instanceof WorkError) && !/authenticate/.test(error.message)) console.error(error) // 틀린 암호는 오류로 적지 않는다
    throw error instanceof WorkError ? error : bad
  }
  return {stage, at: about.at, looks: about.looks === true, works: fs.readdirSync(path.join(stage, 'works')).length - 1}
}
const drop = works => rm(path.join(works.root, '..', STAGE))

// 풀어 둔 것으로 이 PC의 일, 학교 양식, 학사일정, 배운 것을 바꾼다. 이 PC에 있던 것은 새것이 다 놓인 뒤에 지운다.
// 바꾸지 못하면 있던 것으로 되돌리고 못 바꾼 자리를 돌려준다. 끝나면 앱을 다시 켜야 한다.
async function apply(works, {stage, looks}) {
  try {
    idle(works)
    // 옛 PC의 AI 대화와 가명 사본은 여기에 없다. 다음 말부터 지난 대화를 간추려 잇고 사본은 새로 놓는다. 하나라도 읽지 못하면 아무것도 바꾸지 않는다.
    for (const id of fs.readdirSync(path.join(stage, 'works'))) {
      const folder = path.join(stage, 'works', id), file = path.join(folder, 'work.json')
      const {clock, permission, edits, editing, folders, folderBig, savedTo, bundled, pendingReview, ...work} = JSON.parse(fs.readFileSync(file, 'utf8')) // 시간표는 이 PC에서 정한 것으로 다시 놓고, 옛 PC에서 고른 명령 허락 방식은 따라오지 않는다. 작업 폴더도 새 PC에서 다시 고른다. 이름이 같은 남의 폴더일 수 있고, 사본을 옮기지 않아 되돌릴 수 없다. 다른 곳에 저장한 자리는 옛 PC의 폴더다. 확정하기 전의 말은 켤 때 앞의 상태를 통째로 되살리므로 여기서 본 것이 헛일이 된다
      if (work.id !== id || !/^(main|[0-9a-f]{8})$/.test(id)) throw new Error('일의 번호가 폴더와 다르다')
      const docs = work.documents || []; inside(docs.flatMap(d => [d.name, ...[...d.versions, d.pending].filter(Boolean).map(v => v.file)]))
      if (work.fail) delete work.fail.until // 사용량을 기다리던 일도 예약한 일처럼 교사가 눌러야 다시 한다
      if (work.queued) work.queued = work.queued.map(q => typeof q === 'string' ? {text: q} : q).map(({text, files, hide, plan, carry, told}) => ({text, files: [], hide, plan, carry, told, held: files?.length ? '다른 PC에서 가져와 붙인 자료가 빠졌습니다. 자료를 다시 넣어 보내 주세요.' : '다른 PC에서 가져온 말입니다. 다시 확인해 주세요.'})) // 줄에 선 말도 저절로 나가지 않는다. 붙인 자료의 자리는 옛 PC의 것이다
      keep(file, JSON.stringify({...work, session: null, past: [], recap: true, desk: {files: {}, sources: {}}, aside: undefined}, null, 1))
      for (const name of [SOURCES, RESULTS, VERSIONS]) fs.mkdirSync(path.join(folder, name), {recursive: true}) // 빈 폴더는 파일에 담기지 않는다
    }
    for (const rel of ['학교 양식', '학교 양식/자료', '꺼 둔 것']) {
      const file = path.join(stage, 'data', ...rel.split('/'), '목록.json')
      if (fs.existsSync(file)) inside(JSON.parse(fs.readFileSync(file, 'utf8')).flatMap(({name, id, mark}) => [name, id, mark]).filter(Boolean))
    }
    // 수업에 이어 둔 파일의 자리도 옛 PC의 것이다. 이어 둔 일은 남긴다
    const memo = path.join(stage, 'data', '수업 메모.json'); let lessons
    try { lessons = JSON.parse(fs.readFileSync(memo, 'utf8')) } catch {} // 없거나 깨진 메모는 그대로 둔다. 앱도 깨진 것은 읽지 않는다
    if (lessons) keep(memo, JSON.stringify(lessons.map(l => ({...l, links: l.links.filter(link => link.work).map(({work}) => ({work}))})), null, 1))
    // 예약한 일은 꺼진 채로 들어온다. 새 PC에서 교사가 보고 켜야 혼자 돌기 시작한다. 놓친 일을 묻던 것도 가져오지 않는다.
    const timed = path.join(stage, 'data', '정해 둔 때.json'), main = path.join(stage, 'works', 'main', 'work.json')
    // 가져온 것에 없어도 이 PC에 정해 둔 것이 있었으면 빈 목록을 둔다. 다시 켤 때 엔진에 걸려 있던 작업을 치운다.
    let torn = false // 옛 PC에서 깨진 예약 기록 하나 때문에 일까지 못 가져오면 안 된다
    if (fs.existsSync(timed)) {
      let list = []; try { list = JSON.parse(fs.readFileSync(timed, 'utf8')).map(s => ({...s, on: false})) } catch (error) { console.error(error); torn = true }
      keep(timed, JSON.stringify(list, null, 1))
    }
    else if (fs.existsSync(works.timed.file)) { fs.mkdirSync(path.dirname(timed), {recursive: true}); fs.writeFileSync(timed, '[]') }
    if (fs.existsSync(main)) { const {late, owed, ...rest} = JSON.parse(fs.readFileSync(main, 'utf8')); if (torn) rest.messages.push({who: 'app', at: now(), warn: true, text: '옛 PC의 예약 기록이 깨져 있어 예약한 일은 가져오지 못했습니다. 예약을 다시 정해 주세요.'}); keep(main, JSON.stringify(rest, null, 1)) }
  } catch (error) { drop(works); if (error instanceof WorkError) throw error; console.error(error); throw new WorkError('파일에 든 일을 읽지 못해 가져오지 않았습니다. 이 PC에 있던 일은 그대로입니다.') }
  await works.stopAll(); await works.closeLines(); document.rest()
  const sessions = works.list().flatMap(work => [...(work.owed?.sessions || []), ...(work.past || []), work.session].filter(Boolean))
  await works.hermes.stop(works.command)
  works.works.clear() // 이제부터 이 PC의 옛 일을 적지 않는다. 바꾸는 동안 창으로 돌아오면 가져온 기록 위에 옛것이 덮인다. 끝나면 앱이 다시 켜진다
  const pairs = seats(works).filter(([rel]) => looks || !LOOKS.includes(rel)).map(([rel, to]) => [path.join(stage, ...rel.split('/')), to])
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
  if (sessions.length) await works.hermes.dropReplies(works.command)
  return []
}
// 가져온 일은 사본 없이 들어온다. 그런데도 되돌릴 것이 적혀 있으면 번호가 같은 가져온 일이 그 뒤에 새로 남긴 사본이다.
const undoes = (works, id) => { try { const {edits, editing} = JSON.parse(fs.readFileSync(path.join(works.root, id, 'work.json'), 'utf8')); return Boolean(edits || editing) } catch (error) { return error.code !== 'ENOENT' } }
// 완료 표식을 남긴 뒤에는 정리만 다시 한다. 표식이 없는 구버전은 임시 폴더가 있을 때만 되돌린다.
function mend(works) {
  const done = completed(works), back = !fs.existsSync(done) && fs.existsSync(path.join(works.root, '..', STAGE)), stale = path.join(works.deskRoot, STALE)
  // 다 바꿨으면 없어진 일(앞 일 폴더에 이름이 있는 것)이 일 폴더 밖에 남긴 작업 폴더의 사본과 웹에서 받은 파일도 지운다. 그 이름이 다음에 켤 때까지 남도록 앞 일 폴더보다 먼저 한다.
  if (fs.existsSync(done) && fs.existsSync(works.root + OLD)) for (const name of fs.readdirSync(works.root + OLD)) {
    const id = /^(?:\.[^-]+-)?(main|[0-9a-f]{8})(?:-\d+)?$/.exec(name)?.[1] // 읽지 못해 옮겨 둔 일은 번호 앞뒤에 말이 붙는다
    if (id && !undoes(works, id)) for (const kind of ['폴더 사본', '브라우저']) rm(path.join(works.root, '..', kind, id))
  }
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

module.exports = {pack, unread, unpack, apply, drop, mend}
