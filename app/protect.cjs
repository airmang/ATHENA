// 하던 대화의 개인정보 보호를 켜고 끈다. 언제 하는지(일이 끝난 뒤, 말을 보내기 전)는 work.cjs의 shield가 정한다.
const fs = require('node:fs')
const {document, now, WorkError, SOURCES, DRAFTS} = require('./document.cjs'), {TAKEN} = require('./browser.cjs')

const SAID = {true: '개인정보 보호를 켰습니다. 앞에서 나눈 말과 자료도 다시 가려 새 대화로 잇습니다. 이미 나간 말은 되돌릴 수 없습니다.', false: '개인정보 보호를 껐습니다. 다음 말부터 앞에서 나눈 말과 자료까지 이름 그대로 보냅니다. 답에 적힌 다른 일의 이름도 함께 나갑니다.'}

// 기록만 바꾼다. AI 폴더는 아직 앞의 것이라 turned로 적어 두고, 말을 보내기 전에 바꾼다(swap). 바꾸기 전에 다시 돌아오면 바꿀 것이 없다.
// tagged: 보호를 켠 적이 있어 이름표가 있다. bared: 보호를 끈 적이 있어 살피지 않은 글과 문서가 있다.
function turn(work, on, said = SAID[on]) {
  Object.assign(work, {protect: on, [on ? 'bared' : 'tagged']: true, turned: !work.turned})
  if (!work.turned) { delete work.turned; if (!on) reopen(work) } // 켜다 말고 도로 껐으면 켤 때 닫은 것만 연다
  delete work.shieldNext
  if (on) delete work.openAt; else work.openAt = now()
  // 줄 세운 글은 여느 말처럼 가려서 전한다. 자료가 함께 있으면 가린 결과를 다시 보게 둔다(#next)
  if (on && work.queued) work.queued = work.queued.map(q => typeof q === 'string' ? {text: q, checked: true} : q.files?.length || q.held ? q : {...q, checked: true})
  // 켠 메인에서 가렸던 이름이 든 말은 끈 일에 넘기지 않는다(work.cjs의 tell). 줄에 선 뒤 꺼도 같다
  if (!on && work.queued) work.queued = work.queued.map(q => q.veiled ? {...q, held: '보호를 켠 메인 대화의 가린 이름이 든 말이라, 보호를 끈 이 일에는 전하지 않았습니다.'} : q)
  if (typeof work.messages.at(-1)?.shield === 'boolean') work.messages.pop() // 말하기 전에 도로 바꿨다
  else if (work.messages.some(m => m.who === 'teacher')) work.messages.push({who: 'app', at: now(), text: said + (on && work.folders?.length ? ' 보호를 끌 때까지 작업 폴더는 쓰지 않습니다.' : ''), shield: on})
}

// 켤 때는 가리지 않고 나눈 말을 먼저 모두 살펴 이름을 알아 둔다. 지난 대화의 요약은 아는 이름만 가려서 보내기 때문이다. 여기서 실패하면 바꾸지 않은 채 두어 아무것도 나가지 않는다.
async function learn(works, work, options) {
  const said = [work.title, work.project, ...work.messages.flatMap(m => [m.text, m.row, ...(m.added || []), ...(m.asks || []).map(a => a.ask), ...[m.spot, ...(m.spot?.more || [])].map(s => s?.text)])].filter(Boolean)
  await works.guard.mask(work.id, {...options, texts: {...said}})
  // 끈 동안에는 어떤 파일이든 받았다. 가릴 수 없는 것은 원본만 두고 AI에게는 주지 않는다.
  const files = fs.readdirSync(works.folder(work, SOURCES)), at = name => works.folder(work, SOURCES, name), {bad, raw = []} = works.sift({files: files.map(at)})
  work.carried = files; work.unseen = []
  // 끈 동안 넣은 사진은 그림째 나간다는 알림을 받은 적이 없다. 켠 동안은 읽은 글자만 가려서 보낸다.
  const photos = Object.entries(work.photos || {}).filter(([, photo]) => !photo.letters)
  for (const [name, photo] of photos) {
    photo.letters = photo.closed = true
    if (work.pictures?.[name]) fs.rmSync(works.folder(work, '그림', work.pictures[name]), {force: true}) // 코드와 문서 도구가 쓰는 사본. 끄면 원본에서 다시 놓인다(#send)
  }
  if (photos.length) work.messages.push({who: 'app', at: now(), text: '앞서 넣은 사진은 보호를 켠 동안 읽은 글자만 가려서 보냅니다. 그림째 보이려면 사진을 다시 넣어 주세요.', shield: null})
  for (const name of files) if (bad.includes(at(name)) || raw.some(r => r.file === at(name) && r.what !== '사진') && !work.raw?.includes(name) || /\.(hwpx|xlsx|pptx|txt|md|csv|json)$/i.test(name) && await document({do: 'shown', files: [at(name)]}).then(() => false, () => true)) unseen(work, name)
}
// AI 폴더는 켠 때와 끈 때의 것이 따로 있다. 끈 동안 돌려 둔 명령이 늦게 끝나도 켠 때의 폴더에는 쓰지 못한다.
// 옮겨 간 폴더에서는 그 상태에서 늦게 나온 결과를 거두고 작업 파일만 남긴다. 자료와 문서는 다음에 보낼 때 원본에서 다시 놓인다(#send).
async function swap(works, work, collect) {
  const {desk, aside} = work, taken = works.desk(work, DRAFTS, TAKEN), got = work.protect && fs.existsSync(taken) ? fs.readdirSync(taken) : [] // 끈 동안 내려받은 것은 가리지 않은 채라 끈 때의 폴더에 남는다
  Object.assign(work, {flip: !work.flip, desk: aside || {files: {}, sources: {}}, aside: desk, ...(work.protect && {remask: true})}); delete work.turned
  try {
    await collect()
    fs.mkdirSync(works.desk(work), {recursive: true})
    for (const name of fs.readdirSync(works.desk(work))) if (name !== DRAFTS) fs.rmSync(works.desk(work, name), {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
  } catch (error) {
    console.error(error); Object.assign(work, {flip: !work.flip, desk, aside, turned: true})
    throw new WorkError('AI가 쓰던 폴더의 파일이 열려 있어 개인정보 보호를 바꾸지 못했습니다. 연 프로그램을 닫고 다시 해 주세요.', 'again')
  }
  work.desk = {files: {}, sources: {}}; delete work.listed
  if (work.protect) Object.assign(work, {remask: true, checkedThrough: work.sent}) // 끈 동안의 대화는 이미 놓았다. 그 기록 때문에 새 대화를 또 놓지 않는다
  else reopen(work)
  if (got.length) work.messages.push({who: 'app', at: now(), text: `보호를 끈 동안 내려받은 파일은 가리지 않은 것이라 보호를 켠 동안 AI가 보지 않습니다: ${got.slice(0, 3).map(name => `"${name}"`).join(', ')}${got.length > 3 ? ` 외 ${got.length - 3}개` : ''}. 보호를 끄면 다시 봅니다.`, shield: null})
}
// 켤 때 닫아 둔 자료와 사진을 다시 연다.
function reopen(work) {
  delete work.carried; delete work.unseen
  for (const photo of Object.values(work.photos || {})) if (photo.closed) { delete photo.closed; delete photo.letters }
}
// 보호를 켠 동안 AI에게 주지 않는 것으로 적고 교사에게 한 번 알린다.
function unseen(work, key, name = key) {
  work.unseen = [...(work.unseen || []), key]
  work.messages.push({who: 'app', at: now(), text: `"${name}"은 가릴 수 없어 보호를 켠 동안 AI가 보지 않습니다. 파일은 그대로 있습니다.`, shield: null})
}
// 끈 메인을 잊은 채 다음 날 쓰지 않게 한다. 날이 바뀌었고 선생님이 메인에서 한 마지막 말(또는 끈 때)이 네 시간 넘게 지났으면 참. 밤새 온 결과는 세지 않고, 자정을 넘겨 쓰는 중이면 두어 둔다.
function forgotten(main, at = new Date()) {
  const last = new Date([main.openAt, main.messages.findLast(m => m.who === 'teacher')?.at].filter(Boolean).sort().at(-1) || 0)
  return main.protect === false && last.toDateString() !== at.toDateString() && at - last > 4 * 3600000
}
const AGAIN = '날이 바뀌어 메인 대화의 개인정보 보호를 다시 켰습니다. 앞에서 나눈 말도 가려서 잇습니다.'

module.exports = {turn, learn, swap, unseen, forgotten, AGAIN}
