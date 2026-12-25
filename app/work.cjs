// 맡긴 일의 폴더, 문서 판, 헤르메스 대화를 다룬다. 화면과 Electron은 모른다.
const {spawn, execFileSync} = require('node:child_process')
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {EventEmitter} = require('node:events')
const {Pipe, Line, MAIN_TOOLS, limits} = require('./line.cjs')
const {Tools} = require('./tools.cjs')
const {Hub} = require('./hub.cjs')
const {ITEMS} = require('./change.cjs')
const {Schedules} = require('./schedule.cjs')
const {Hermes, GUARD} = require('./hermes.cjs')
const {School, realDay} = require('./school.cjs')
const prompts = require('./prompts.cjs')
const pdf = require('./pdf/read.cjs')
const {failure, REASONS} = require('./fail.cjs')
const {AIS, claude} = require('./ais.cjs')
const {nameOf} = require('./skills.mjs')
const {ENGINE, PYTHON, SCHOOL, SCHOOL_PYTHON, HWPX_PYTHON, HERMES, BUNDLED, WorkError, same, hashOf, hash, now, document, SOURCES, RESULTS, VERSIONS, DRAFTS, FORMS, SHARED} = require('./document.cjs')

const {Box, PLAIN} = require('./box.cjs')

const TIMED = 'timed' // 엔진의 예약이 때가 됐다고 알리는 통로의 이름. 일의 번호와 겹치지 않는다
// 매주 하는 기억 정리. 예약한 일 하나로 넣으므로 교사가 목록에서 보고 고치거나 끄거나 지운다. 합친 글은 옛 기억에 있던 말이라 확장의 근거 검사를 지난다.
const TIDY = '매주 하는 기억 정리입니다. 저장된 기억을 살펴 겹치는 것은 하나로 합치고, 지난 학년도의 담당처럼 이제 맞지 않는 것과 서로 어긋나는 것은 빼 주세요. 고칠 때는 memory 한 번에 operations로 remove(옛것)와 add(새 글 전체)를 함께 보냅니다. 기억에 없던 내용은 보태지 말고, [학교 규칙]은 건드리지 마세요. 무엇을 합치고 뺐는지 짧게 알려 주고, 정리할 것이 없으면 한 줄로 답해 주세요.'
const TIDY_MIN = 4 // 기억이 이만큼 쌓이면 정리를 넣는다. 그 전에는 정리할 것이 없고, 정해 둔 것이 없으면 엔진의 예약도 건드리지 않는다
const needsTimedReview = s => s.protect !== false && s.checked !== true && s.text !== TIDY
const CUSTOM = 'custom:athena' // 헤르메스의 목록에서 주소를 직접 넣는 AI의 자리
const PAGES = 1.5e8 // 그려 둔 미리보기를 메모리에 두는 양(글자)
const guides = Object.fromEntries(['GUIDE', 'GUIDE_OPEN', 'GUIDE_MAIN'].map(key => [key, {text: prompts[key], mark: hashOf(prompts[key]), raw: JSON.stringify(prompts[key]).slice(1, -1)}])), guideOf = work => guides[work.id === 'main' ? 'GUIDE_MAIN' : work.protect ? 'GUIDE' : 'GUIDE_OPEN'] // 일하는 방법의 안내(prompts.cjs). raw는 보낸 기록(JSON)에 적힌 꼴
const MAIN = 'main' // 메인 대화. 문서가 없을 뿐 다른 일과 같은 모양으로 적는다.
const STATES = {ready: '준비', working: '하는 중', done: '끝남', failed: '끝내지 못함', stopped: '멈춤'}
const {browser, TAKEN} = require('./browser.cjs')
const {Guard, masked, tally, placeholder, given: givenName} = require('./guard.cjs')
const PICTURES = '그림' // 교사가 넣은 사진과 그림의 원본. 일의 폴더에만 두고 AI에게는 이름표(사진1.jpg)만 알린다. 문서 도구(school.py)가 이름표를 보고 넣는다.
// 앱 자료 폴더에서 일(works) 말고 앱이 만든 것. 새로 만들면 여기에 더한다.
const OURS = ['가리개', 'AI.json', '프로젝트.json', '사본 폴더.json', '학교 양식', '시간표.json', '교시 시각.json', '페이지.json', '페이지', '학사일정.json', '업무분장.txt', '맡은 일.json', '정해 둔 때.json', '학생 명단.json', '학교 AI.json', '꺼 둔 것', '지운 것', '확인한 것', '설정.json', '쓰던 글.json', '아바타', '실행 승인.json', '실행 사본', '상자', '사용 기록.json', 'shell', '브라우저']
const GONE = '.지움-', UNREAD = '.읽지 못함-' // 지우는 중인 일과 읽지 못해 옮겨 둔 일의 폴더 이름 앞머리
const PACKAGE = /^[A-Za-z0-9][\w.-]{0,80}(\[[\w,-]{1,80}\])?(==[\w.!+*]{1,40})?$/ // 코드가 받아 쓸 PyPI 부품. 주소나 옵션은 받지 않는다
const PLACED = /\.(hwpx|xlsx|pptx|txt|md|csv|json)$/i // AI 폴더에서 말을 보낼 때마다 다시 읽고 가리는 파일
const PEOPLE = /^\[(?:학생|교사|보호자|이름)\d+\]$/ // 사람 이름의 가명. 확인 창에서 찾은 이름 수를 셀 때 쓴다

// 자료가 AI 폴더에 놓이는 이름. PDF와 사진은 글로, hwp는 hwpx로 바꿔 놓는다.
const schoolYear = at => { const d = new Date(at); return d.getFullYear() - (d.getMonth() < 2 ? 1 : 0) } // 학년도는 3월에 시작한다
const PHOTO = /\.(png|jpe?g|webp|bmp|tiff?)$/i
const placedAs = name => PHOTO.test(name) ? name + '.md' : name.replace(/\.(pdf|docx)$/i, '$&.md').replace(/\.hwp$/i, '$&x')
const localRoster = version => version?.localRoster ? {localRoster: true} : {}
// 구판은 외부에서 저장한 판에 설명만 남겼다.
const needsReview = version => version.reviewed === false || (version.reviewed == null && version.note === '한글에서 고쳐 저장함')
const SCANNED = '> 아래 글에는 그림에서 읽은 글자가 있어 틀리거나 빠진 곳이 있을 수 있다. 여기서 쓴 이름, 날짜, 숫자는 원본과 맞춰 볼 곳으로 교사에게 알린다.\n\n'
const EMPTY_PHOTO = '(사진에서 읽어 낸 글자가 없다. 글자가 있는 사진이면 원본을 확인해야 한다.)'
// 저장하다 만 파일은 묶음의 끝 표시가 없다.
// 교사가 말로 만든 화면 도구. 문서와 달리 코드라서 이름을 되돌려 넣지 않고, 밖에서 열거나 내보내지 않는다. 틀은 엔진(tool.py)이 씌운다.
const TOOL = /\.html$/i
// 코드로 만든 동영상, 그림, 소리와 묶음. 글이 아니라서 가명을 실명으로 되돌리지 못한다. 눌러 열면 돌아가는 것(js, py, svg)은 받지 않고 zip으로만 받는다.
const MEDIA = /\.(mp4|webm|gif|png|jpe?g|webp|mp3|wav|m4a|pdf|zip)$/i
const SHOWN = {mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', gif: 'image/gif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp'} // 앱 안에서 바로 보이는 것
const TOOL_LOG = '도구 기록.jsonl'
const toolMeta = text => { try { const meta = JSON.parse(text.match(/<script type="application\/json" id="athena-tool">([^]*?)<\/script>/)[1]); return {about: String(meta.about || ''), uses: [].concat(meta.uses || []).filter(u => typeof u?.file === 'string')} } catch { return null } }
const whole = (name, data) => MEDIA.test(name) && !/\.(pdf|zip)$/i.test(name) ? data.length > 0 : TOOL.test(name) ? data.subarray(-64).toString().trimEnd().endsWith('</html>') : /\.pdf$/i.test(name) ? data.subarray(-2048).includes('%%EOF') : data.subarray(0, 2).equals(Buffer.from('PK')) && data.subarray(-65557).includes('PK\x05\x06')
const safe = name => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim() || '이름 없음'
// 제목은 가리기 전에 줄인다. 낱말과 [가명]은 통째로 남기고, 띄어 쓴 번호도 중간에서 끊지 않는다.
// 교사가 적은 가릴 말과 그대로 둘 말
const words = (list, material = false) => [...new Set(list.map(word => String(word).trim()).filter(word => word.length && (material || word.length >= 2 && word.length <= 40)))]
// 지금 가린 글(now)이 교사가 본 글(view)만큼은 가려졌는지. 번호가 달라지거나 더 가려진 것은 괜찮다. 교사가 글(text)에 직접 적은 [학생1] 꼴은 가린 것이 아니다.
function covers(now, view, text) {
  const blank = s => s.replace(placeholder, mark => text.includes(mark) ? mark : '\0')
  const seen = blank(view), [first, ...more] = blank(now).split('\0'), last = more.pop()
  if (last === undefined) return now === seen
  let at = first.length
  if (!seen.startsWith(first)) return false
  for (const part of more) { const found = seen.indexOf(part, at + 1); if (found < 0) return false; at = found + part.length }
  return seen.length - last.length > at && seen.endsWith(last)
}
// 교사가 했지만 보내기 전에 멈춘 말. 교사는 보내지 않은 줄 알고 있으므로 지난 대화로 딸려 보내지 않는다.
const halted = m => (m.view !== undefined || m.plain) && !m.sent
function cut(text, max = Infinity) {
  if (text.length <= max) return text
  let end = 0
  for (const gap of text.matchAll(/\s+/g)) {
    if (gap.index > max) break
    if (/[\d.()+-]/.test(text[gap.index - 1]) && /[\d.()+-]/.test(text[gap.index + gap[0].length])) continue
    end = gap.index
  }
  return text.slice(0, end) || '…'
}
// 예전 자동 분류에는 제목의 출처 표시가 없다. 직접 지정한 프로젝트에는 임시 제목이 남아 있을 수 있다.
const confirmedTitle = work => work.named || work.classifiedTitle || (!work.projectChosen && work.project) ? work.title : ''
// 가리개에는 줄마다 전문을 주고, 돌려받은 글에만 길이 제한을 적용한다.
function reading(label, rows) {
  const texts = Object.fromEntries(rows.map(({text}, i) => [label + i, text]))
  const join = masked => rows.map(({max}, i) => cut(masked[label + i], max)).join('\n')
  return {texts, join}
}
// 도구 이름을 교사가 읽을 상태 글로 바꾼다. 모르는 도구는 이름을 꾸며 내지 않는다.
function status(title) {
  // 도구 이름 뒤에 무엇을 다루는지가 붙어 온다. 문서 이름이 있으면 함께 보여 준다.
  const [name, ...rest] = title.split(': '), doc = rest.join(': ').match(/([^\\/":*?<>|]+\.(?:hwpx?|xlsx|pptx|docx|pdf|csv|txt|md))(?![\p{L}\d])/iu)?.[1].trim()
  const what = doing(name.trim())
  // 스킬은 무엇을 맡고 있는지를 가장 먼저 말해 준다. 이름 뒤나 괄호 안에 스킬의 id가 온다.
  const skill = /^skill/.test(name) && title.match(/[a-z][a-z-]+/g)?.map(nameOf).find(Boolean)
  return skill ? `${skill} 스킬을 보는 중` : doc && /문서|자료|엑셀|발표|표를/.test(what) ? `${doc}: ${what}` : what
}
// 나눠 맡긴 목표 맨 앞의 표시로 어느 담당이 일하는지 안다. 헤르메스는 목표 하나면 'Delegating task:' 다음 줄에, 여럿이면 '1. '처럼 번호를 붙여 줄마다 보인다.
// 목표 안의 다른 표시는 담당이 아니다. 모습과 이름은 face.cjs의 자리다.
// 알려진 한계(12-19 선생님 결정으로 둠): 여럿을 맡긴 목표 안에 '1. [문서] …' 같은 번호 목록이 있으면 그 줄도 목표로 읽어 담당이 하나 더 보일 수 있다. 화면 표시만 틀린다.
// seats: 표시 글에서 자리로. 기본 담당 셋에 교사가 대화로 더한 담당이 붙는다(hermes.cjs의 roles).
const SEAT = {자료: 'data', 문서: 'docs', 검토: 'review'}
function seatsIn(text, seats = SEAT) {
  const [head, ...rest] = String(text).split('\n'), lines = rest.filter(line => line.trim())
  const goals = /^Delegating \d+ tasks/.test(head) ? lines.filter(line => /^\d+\. /.test(line)).map(line => line.replace(/^\d+\. /, '')) : lines.slice(0, 1)
  return [...new Set(goals.map(goal => goal.match(/^\[([^\]\n]{1,12})\]/)?.[1]).filter(label => Object.hasOwn(seats, label ?? '')).map(label => seats[label]))]
}
// 위에서부터 처음 맞는 것을 쓴다. 앞은 하는 일이 정해진 도구, 뒤는 한글 문서 도구 113개처럼 이름이 동사로 시작하는 도구다.
const DOING = [
  [/^memory|skill_manage/, '배운 것을 적어 두는 중'], [/^skill/, '알맞은 스킬을 찾는 중'], [/^tool_(search|describe|call)/, '쓸 도구를 고르는 중'], [/^todo/, '할 일을 정리하는 중'],
  [/^delegate/, '일을 나눠 맡기는 중'], [/^web|^extract$/, '웹에서 찾는 중'],
  [/^(terminal|process)/, '명령을 실행하는 중'], [/^(read|search)$/, '파일을 살펴보는 중'], [/^(write|patch)/, '파일을 고치는 중'], [/^(vision|analyze image)/, '그림을 보는 중'],
  [/^image_generate/, '그림을 그리는 중'], [/^text_to_speech/, '글을 소리로 바꾸는 중'],
  [/^browser/, '브라우저로 웹을 보는 중'],
  [/^works_list/, '맡긴 일을 살펴보는 중'], [/^works_past/, '지난 일을 살펴보는 중'], [/^work_tell/, '일을 시키는 중'], [/^duties_read/, '적어 둔 맡은 일을 보는 중'],
  [/^app_read/, '앱의 설정을 보는 중'], [/^app_change/, '앱의 설정을 바꾸는 중'],
  [/^timetable/, '시간표를 보는 중'], [/^school_calendar/, '학사일정을 보는 중'], [/^(code|script)_run/, '코드를 돌리는 중'], [/^setuk_check/, '세특을 검사하는 중'], [/^tool_build/, '화면 도구를 만드는 중'], [/^text_write/, '글을 적는 중'],
  [/^work_files/, '받은 자료를 살펴보는 중'], [/^file_read/, '자료를 읽는 중'],
  [/^sheet_read/, '표를 읽는 중'], [/^sheet_(sort|split_id)/, '표를 정리하는 중'], [/^sheet_/, '엑셀을 만드는 중'], [/^slides_read/, '발표 자료를 읽는 중'], [/^slides_/, '발표 자료를 만드는 중'],
  [/^(exam_kit|form_(register|mark|file|check_mapping|path))/, '학교 양식을 등록하는 중'],
  [/check|verify|validate|inspect|diff|compare|scan|analyze/, '문서를 검사하는 중'],
  [/^(get|find|list|read|query|describe|extract|dump|parse)_|spots|hwpx_tables|_to_|extract_json/, '문서를 읽는 중'],
  [/(^|_)(create|build|compose|draft|copy|fill|renew|report|replay|mail)(_|$)/, '문서를 만드는 중'],
  [/^(add|apply|set|insert|delete|remove|replace|search_and|batch|byte|format|merge|split|place|register|repair|run_edit|table|hwpx|form)_/, '문서를 다듬는 중']
]
function doing(name) {
  const bare = name.replace(/^mcp__[a-z]+_(hwpx_school|school_office|hwpx_tools|school_main|browser)_(?:[0-9a-f]{8}__)?/, '') // 앱이 붙인 도구의 앞이름
  return DOING.find(([has]) => has.test(bare))?.[1] || '일하는 중'
}

const DRAFT = /^[ \t]*```기안문[ \t]*\n([^]*?)\n[ \t]*```[ \t]*$/gm // 답에 든 기안문 본문. AI가 기안문이라고 적은 블록만 본다
// 답 끝의 정리 블록을 떼어 낸다. 모양이 틀리면 버리고 글만 쓴다.
const brief = value => ['string', 'number'].includes(typeof value) ? String(value).trim() : '' // 자르면 이름이나 번호가 잘려 다시 보낼 때 못 가린다
const numbers = list => (Array.isArray(list) ? list : []).filter(n => n && brief(n.무엇) && brief(n.후)).slice(0, 8).map(n => ({what: brief(n.무엇), before: brief(n.전), after: brief(n.후), why: brief(n.까닭)}))
const parsed = why => { try { return numbers(JSON.parse(why || '[]')) } catch (error) { console.error(error); return [] } }
function summary(answer) {
  const text = answer.replace(/\r\n/g, '\n')
  const block = /\n?^[ \t]*```정리[ \t]*\n([^]*?)\n[ \t]*```[ \t]*$/gm
  let plan = {}
  try { plan = JSON.parse([...text.matchAll(block)].at(-1)?.[1] || '{}') || {} } catch (error) { console.error(error) }
  const asks = (Array.isArray(plan['정할 것']) ? plan['정할 것'] : []).filter(a => a && brief(a.물음)).slice(0, 3)
    .map(a => ({ask: brief(a.물음), why: brief(a.까닭), choices: (Array.isArray(a.고르기) ? a.고르기 : []).map(brief).filter(Boolean).slice(0, 3).map(label => ({label, say: `${brief(a.물음)} → ${label}`}))}))
  const next = (Array.isArray(plan.다음) ? plan.다음 : []).map(brief).filter(Boolean).slice(0, 2)
  const missed = (Array.isArray(plan['못 맞춘 문서']) ? plan['못 맞춘 문서'] : []).map(brief).filter(Boolean)
  return {text: text.replace(block, '').trim(), numbers: numbers(plan.숫자), asks, ...(next.length && {next}), ...(missed.length && {missed})}
}
// 쓰고 있는 답에서 교사에게 보일 데까지. 정리 블록과 분류 줄, 끝에 아직 다 오지 않았을 수 있는 이름표([학생, 옛 꼴 학생A)는 뺀다.
const unfinished = text => text.replace(/\r\n/g, '\n').replace(/(^|\n)[ \t]*(```정리|`{1,2}$|```[정]?$|\[분류\])[^]*$/, '').replace(/\n\[[^\]\d\n]+\][^\n]*\|[^\n]*$/, '').replace(/\[[^\]\n]*$/, '').replace(/(학생|교사|보호자|이름) ?[A-Z]+$/, '').trim()
const spoken = m => [...(m.fail ? [m.fail.head] : []), m.text, ...(m.added || []).map(text => `(일하는 중에 덧붙인 말) ${text}`), ...(m.asks || []).map(a => `(정할 것) ${a.ask}`)].join('\n')
const picks = spot => [spot, ...(Array.isArray(spot.more) ? spot.more : [])] // 짚은 자리 모두. 여러 곳을 짚으면 둘째부터 more에 온다
const said = p => ({...p, text: p.shown || p.text, was: p.text})
const leftover = unknown => unknown.length ? `\n\n원래 값을 찾지 못한 표시가 답이나 문서에 남아 있습니다: ${unknown.join(', ')}. 확인해 주세요.` : ''
// 다시 보낸 파일명은 가리개가 원래 있던 표기로 볼 수 있어, 이전 판에서 이름에 남은 표시도 챙긴다.
const inFilename = (work, doc, version) => work.protect ? (version?.unknown || []).filter(mark => doc.name.includes(mark)) : []
const FORMAT = new Set(['spot', 'text', 'size', 'bold', 'italic', 'underline', 'strike', 'color', 'highlight', 'font', 'align', 'line_spacing'])
// 이름표 안의 번호는 사실이 아니다. 단위는 문장에 남기고 날짜는 연도 유무와 관계없이 한 자리로 본다.
function factParts(text) {
  const token = /\[[^\]]+\]|((?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일|(?:\d{4}\s*[./-]\s*)?\d{1,2}\s*[./-]\s*\d{1,2}(?!\d))|(\([월화수목금토일]\)|[월화수목금토일]요일)|\d+(?:,\d{3})*(?:\.\d+)?/g
  const values = []
  const frame = text.replace(token, (part, date, day) => {
    if (part.startsWith('[')) return part
    if (day) return '\0요일'
    if (date) {
      const [d, m, year] = date.match(/\d+/g).map(Number).reverse()
      values.push({value: m + '-' + d, year})
      return '\0날짜'
    }
    values.push({value: part.replaceAll(',', '')})
    return '\0수'
  })
  return {frame, values}
}
function factChanges({before, after}, selected) {
  if (before.trimStart().startsWith('=') || after.trimStart().startsWith('=')) return false
  const a = factParts(before), b = factParts(after)
  // 인원에 따른 총액처럼 다른 수치도 바뀔 수 있지만 선택 밖에서는 본문과 이름표가 같아야 한다.
  if (!selected) return a.frame === b.frame
  return a.values.length === b.values.length && a.values.some(({value, year}, i) => {
    const next = b.values[i]
    return value !== next.value || year && next.year && year !== next.year
  })
}
function parseEdits(text, spots, picked) {
  const body = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  let plan
  try { plan = JSON.parse(body) } catch { throw new WorkError('AI의 답을 읽지 못했습니다. 문서는 그대로입니다.', 'again') }
  if (plan.unsupported) return {edits: [], formats: [], note: String(plan.unsupported)}
  if (!Array.isArray(plan.edits)) throw new WorkError('AI의 답을 읽지 못했습니다. 문서는 그대로입니다.', 'again')
  const edits = plan.edits.map(({spot, before, after}) => ({spot, before, after}))
  for (const e of edits) {
    if (![e.spot, e.before, e.after].every(v => typeof v === 'string') || spots[e.spot] !== e.before)
      throw new WorkError('AI가 문서에 없는 글을 고치려 해서 멈췄습니다. 문서는 그대로입니다.', 'again')
  }
  // 글자 모양과 문단 모양. 고칠 모양만 받고, 자리는 보낸 문서에 있는 것만 받는다. 값은 엔진(edit.py)이 따진다.
  const formats = (Array.isArray(plan.formats) ? plan.formats : []).map(f => Object.fromEntries(Object.entries(f || {}).filter(([k, v]) => FORMAT.has(k) && v !== null)))
  if (formats.some(f => typeof f.spot !== 'string' || !(f.spot in spots) || f.text !== undefined && typeof f.text !== 'string'))
    throw new WorkError('AI가 문서에 없는 자리의 모양을 바꾸려 해서 멈췄습니다. 문서는 그대로입니다.', 'again')
  if (picked) {
    const selected = new Set(picked.map(p => p.spot)), inside = e => selected.has(e.spot)
    const linked = typeof plan.related === 'string' && plan.related.trim() && edits.some(e => inside(e) && factChanges(e, true))
    const allowed = e => inside(e) || e.before === e.after || linked && factChanges(e, false)
    if (!edits.every(allowed) || !formats.every(inside))
      throw new WorkError('AI가 선택하지 않은 곳까지 고치려 해서 멈췄습니다. 문서는 그대로입니다.', 'again')
  }
  return {edits: edits.filter(e => e.before !== e.after), formats, note: String(plan.note || ''), paste: typeof plan.paste === 'string' ? plan.paste.replace(/^```.*\n|\n```\s*$/g, '').trim() : '', related: typeof plan.related === 'string' ? plan.related.trim() : '', why: Array.isArray(plan.why) ? JSON.stringify(plan.why) : ''}
}

// 일반 설치판은 이전 경로를 유지한다. Store판은 긴 경로에 대비해 두 글자만 늘린다.
function defaultDesk({platform = process.platform, programData = process.env.ProgramData, tmpdir = os.tmpdir(),
  userdomain = process.env.USERDOMAIN, username = os.userInfo().username, windowsStore = process.windowsStore} = {}) {
  const suffix = hashOf(userdomain + '\\' + username).slice(0, 8)
  return path.join(platform === 'win32' ? programData : tmpdir, (windowsStore === true ? 'school-agent-s-' : 'school-agent-') + suffix)
}

// AI가 쓰는 폴더. 경로에 윈도 사용자 이름이 들지 않고, 이 사용자만 열 수 있는 곳에 둔다. 한 PC를 여럿이 쓰면 저마다 다른 폴더를 쓴다.
function outside(root) {
  for (const name of ['', 'home']) fs.mkdirSync(path.join(root, name), {recursive: true})
  const done = path.join(root, '.private') // 파일이 많아지면 몇 초씩 걸려 처음 한 번만 한다
  if (fs.existsSync(done)) return root
  if (process.platform === 'win32') execFileSync('icacls', [root, '/inheritance:r', '/grant:r', `${process.env.USERDOMAIN}\\${process.env.USERNAME}:(OI)(CI)F`, 'SYSTEM:(OI)(CI)F'], {windowsHide: true, stdio: 'ignore'})
  else fs.chmodSync(root, 0o700)
  fs.writeFileSync(done, '')
  return root
}

const EFFORTS = ['default', 'low', 'medium', 'high', 'xhigh'] // 헤르메스가 받는 생각의 깊이 가운데 화면에 두는 것. default는 헤르메스에 맡긴다
const hidable = word => { const name = String(word).trim(); if (name.length < 2 || name.length > 40) throw new WorkError('두 글자 이상으로 적어 주세요.'); return name }
const redone = (m, at) => m.who === 'teacher' && !m.via && !m.spot && m.at === at // 고쳐서 다시 보낼 수 있는 말
class Works extends EventEmitter {
  #rosterGeneration = 0
  #checked = new WeakMap() // 일마다 검사에 통과한 기록과 사본의 지문만 메모리에 둔다.
  constructor(root, {command = HERMES, guardCommand, budget = 900, box = null, windowsStore, desk = defaultDesk({windowsStore})} = {}) {
    super()
    Object.assign(this, {root: path.resolve(root), command, budget, running: new Map(), works: new Map(), lines: new Map(), warm: new Map(), permits: new Map(), dropped: new Set(), spare: null, seen: new Map()})
    fs.mkdirSync(this.root, {recursive: true})
    this.deskRoot = outside(path.resolve(desk))
    const data = path.join(this.root, '..')
    this.guard = new Guard(this.root, {command: guardCommand, invalidate: (id, lost) => {
      const work = this.works.get(id)
      if (!work) return
      this.#checked.delete(work)
      if (lost) {
        work.remask = true
        const run = this.running.get(id)
        if (run) run.learned = true
      }
    }})
    this.tools = new Tools()
    Object.assign(this, {pipes: new Set(), connecting: new Map()}) // 켜 둔 연결, 여는 중인 대화
    this.pages = new Map() // 그려 둔 미리보기
    this.looked = new Map() // 결과 문서마다 마지막으로 읽었을 때의 시각과 크기
    this.hermes = new Hermes({data, guard: this.guard, deskRoot: this.deskRoot, undone: () => this.#unlearn(), hidden: () => this.#hidden(),
      // 하는 일이 하나면 그 일에, 아니면 메인 대화에 물음을 둔다.
      held: rule => this.propose(this.get(this.running.size === 1 ? [...this.running.keys()][0] : MAIN), rule)})
    this.school = new School(data, this.guard)
    // 스킬의 스크립트를 가둬 돌리는 자리. 파이썬은 설치한 앱에 실린 것, Node는 이 앱의 Electron을 쓴다. 원본이 없으면 돌리지 않는다.
    // 스킬의 부품을 받는 uv와 npm도 앱에 실린 것(runtime/box)이다. 개발할 때는 환경 변수로 그 폴더를 알려 준다.
    const tool = (name, env, exe, mark) => { try { const source = BUNDLED ? path.join(path.dirname(PYTHON), '..', 'box', name) : process.env[env]; fs.accessSync(path.join(source, exe)); return {source, exe, mark: mark(source)} } catch { return null } }
    this.box = box || new Box(path.join(data, '상자'), {
      python: BUNDLED ? {source: path.dirname(PYTHON), exe: 'python.exe', mark: fs.statSync(PYTHON).mtimeMs} : {source: process.env.SCHOOL_BOX_PYTHON, exe: 'python.exe'},
      node: process.versions.electron ? {source: path.dirname(process.execPath), exe: path.basename(process.execPath), mark: process.versions.electron} : null,
      uv: tool('uv', 'SCHOOL_BOX_UV', 'uv.exe', dir => fs.statSync(path.join(dir, 'uv.exe')).mtimeMs), npm: tool('npm', 'SCHOOL_BOX_NPM', 'bin/npm-cli.js', dir => hash(path.join(dir, 'package.json')))})
    if (process.platform === 'win32') (async () => this.box.clean(this.hermes.needs()))().catch(error => console.error(error)) // 지난번에 끝을 못 본 실행이 남긴 것을 거둔다
    try { require('./move.cjs').mend(this) } catch (error) { console.error(error) } // 다른 PC에서 가져오다 멈췄으면 있던 것으로 되돌린다. 못 하면 다음에 켤 때 다시 한다
    this.choice = path.join(data, 'AI.json')
    this.projectsFile = path.join(data, '프로젝트.json'); this.savedProjects = []
    try {
      const names = JSON.parse(fs.readFileSync(this.projectsFile, 'utf8'))
      if (Array.isArray(names) && names.every(name => typeof name === 'string' && name)) this.savedProjects = names
    } catch {} // 아직 만들지 않았거나 파일이 깨졌다
    this.placesFile = path.join(data, '사본 폴더.json'); this.places = Object.create(null) // 프로젝트마다 고른 폴더. 적용될 때마다 결과의 사본을 거기에도 둔다
    try { for (const [project, folder] of Object.entries(JSON.parse(fs.readFileSync(this.placesFile, 'utf8')))) if (typeof folder === 'string') this.places[project] = folder } catch {}
    this.ai = 'chatgpt' // 새로 맡기는 일을 할 AI
    this.models = {}; this.offers = {} // 구독(ChatGPT, Claude)에서 교사가 고른 모델과, 헤르메스가 대화를 열며 고를 수 있다고 알려 준 모델들. 헤르메스가 알려 주지 않은 모델은 고를 수 없다
    this.picks = {} // 헤르메스의 목록에서 골라 연결한 AI. {헤르메스가 부르는 이름: {name, model}}
    try { const {ai, picks} = JSON.parse(fs.readFileSync(this.choice, 'utf8')); for (const [id, pick] of Object.entries(picks || {})) if (!Object.hasOwn(AIS, id) && typeof pick?.name === 'string' && typeof pick.model === 'string') this.picks[id] = {name: pick.name, model: pick.model, ...(typeof pick.address === 'string' && {address: pick.address})}; if (this.known(ai)) this.ai = ai } catch { /* 아직 고르지 않았거나 파일이 깨졌다 */ }
    try { const {models, offers, effort} = JSON.parse(fs.readFileSync(this.choice, 'utf8')); if (EFFORTS.includes(effort)) this.effort = effort; for (const id of Object.keys(AIS)) { if (Array.isArray(offers?.[id])) this.offers[id] = offers[id].filter(m => typeof m === 'string'); if (typeof models?.[id] === 'string' && this.offers[id]?.includes(models[id])) this.models[id] = models[id] } } catch {}
    this.found = claude.find() // 엔진을 켤 때 있던 Claude Code
    this.asking = new Map() // 도구가 앱에 부탁한 것의 줄. 일마다 하나, 학교 양식에 넣는 것은 모두 함께 하나
    this.checks = new Map() // 확인 창마다 지금 살피는 차례. 살피는 중에 창을 닫았거나 다시 살피면 앞의 결과는 버린다
    this.checked = new Map() // 확인 창이 보관한 초안 번호와 입력 사본
    this.patience = 20 // 연결이 꺼지기를 기다리는 시간(초). 연결은 10초 안에 꺼지지 않으면 강제로 끈다(line.cjs)
    this.lent = null // 확인 창이 빌려 쓰는, 미리 열어 둔 자리의 번호
    this.hub = new Hub(async (ask, who, gone) => {
      if (who === TIMED) return this.ring()
      this.lines.get(who)?.hear?.()
      // 이미 가린 채로 돌려주는 글은 임시 이름표 정리 등 마지막 비동기 작업까지 끝난 뒤에 확인한다.
      const guarded = ['mask', 'past', 'list', 'duties', 'app'].includes(ask.do) && this.get(who).protect
      const generation = this.#rosterGeneration
      const check = () => {
        if (guarded && (this.relisting || generation !== this.#rosterGeneration)) throw new WorkError('학생 명단이 바뀌는 중이라 결과를 주지 않았다. 다시 요청한다.')
      }
      check()
      if (ask.do === 'mask' && ask.picture === true) this.#warn(this.get(who), '그림')
      const result = await (ask.do === 'mask' ? this.#maskTool(who, ask.texts, ask.marked === true, ask.seen === true)
        : ask.do === 'app' ? this.#inTurn('앱 설정', who, gone, (run, still) => this.#setup(this.get(who), ask, still)) : who === MAIN ? this.#answer(ask, gone) : this.#table(who, ask, gone))
      check()
      return result
    })
    this.timed = new Schedules(data, {cron: args => this.hermes.cron(this.command, args), home: this.hermes.home()})
    this.broken = []; this.stuck = 0 // 읽지 못한 일과, 그 가운데 옆으로 옮기지 못해 제자리에 남은 수. 나머지 일만 연다
    // 지우다 만 일은 AI 폴더와 메인 대화에 남은 것까지 마저 지운다. 표시가 되는 폴더는 맨 나중에 지운다.
    const gone = [...new Set([this.root, this.deskRoot].flatMap(root => fs.readdirSync(root)).filter(name => name.startsWith(GONE)).map(name => name.slice(GONE.length)))]
    for (const id of fs.readdirSync(this.root)) if (/^\.(점검|확인|지난|옮김|재적용)-/.test(id)) fs.rmSync(path.join(this.root, id), {recursive: true, force: true}) // 살피다 꺼져 남은 임시 자리
    for (const id of fs.readdirSync(this.root)) {
      const file = path.join(this.root, id, 'work.json')
      if (id.startsWith('.') || !fs.existsSync(file)) continue
      let work
      try { work = JSON.parse(fs.readFileSync(file, 'utf8')); work.documents = work.documents.filter(d => d.versions.length); work.messages.every(m => m.who.length); work.documents.every(d => d.name.length && d.versions.every(v => v.file.length)); work.updated.localeCompare('') } catch (error) { // 글자는 맞아도 속이 빈 기록도 읽지 못한 것으로 친다
        // 폴더째 옆으로 옮겨 둔다. 자료와 문서는 그 안에 그대로 있고, 같은 번호의 새 일이 덮어쓰지 않는다.
        console.error(error); this.broken.push(id)
        try { fs.renameSync(path.join(this.root, id), path.join(this.root, `${UNREAD}${id}-${Date.now()}`)) } catch (error) { console.error(error); this.stuck++ }
        continue
      }
      if (!work.desk) Object.assign(work, {protect: true, desk: {files: {}, sources: {}}, sent: 0, session: null}) // 보호가 생기기 전의 대화는 잇지 않는다
      if (work.session && work.link !== 'acp') Object.assign(work, {session: null, recap: true}) // 예전 연결 방식의 대화는 요약으로 잇는다
      work.link = 'acp'
      if (work.pendingReview) { // 가명을 확정하기 전에 꺼졌다. 아직 대화에 적지 않은 말이라 받기 전으로 되돌린다. 쓴 글은 입력 칸에 남아 있다
        if (work.pendingReview.fresh) { this.#clean(work.pendingReview); this.#scrap(work); continue }
        this.#rollback(work, work.pendingReview); this.save(work, work.updated)
      }
      if (work.stale) { this.#settle(work); this.save(work, work.updated) }
      if (work.state === 'working') this.#fail(work, 'off', '', Boolean(work.began && !this.#pointed(work)))
      this.works.set(id, work)
      for (const doc of work.documents) this.#recover(work, doc)
    }
    if (!this.works.has(MAIN)) this.save(this.#create({id: MAIN, session: null}, {title: '메인 대화'}))
    const main = this.get(MAIN)
    if (main.messages.some(m => gone.includes(m.work))) { main.messages = main.messages.filter(m => !gone.includes(m.work)); this.save(main) }
    for (const id of gone) for (const place of [path.join(this.root, '..', '브라우저', id), path.join(this.deskRoot, id), path.join(this.deskRoot, GONE + id), path.join(this.root, GONE + id)])
      try { fs.rmSync(place, {recursive: true, force: true}) } catch (error) { console.error(error); break }
    for (const told of main.messages) if (told.who === 'told' && told.open) this.works.has(told.work) ? this.#report(told) : (told.open = false) // 앱이 꺼지는 바람에 알리지 못한 결과. 읽지 못한 일이면 닫아만 둔다
  }
  folder(work, ...rest) { return path.join(this.root, work.id, ...rest) }
  desk(work, ...rest) { return path.join(this.deskRoot, work.id, ...rest) }
  get(id) { const work = this.works.get(id); if (!work) throw new WorkError('없는 일입니다.'); return work }
  // 가명을 확정하는 중인 새 일은 아직 받은 것이 아니라 보이지 않는다. 열어서 말을 보태거나 줄 세울 수 없게 한다.
  list() { return [...this.works.values()].filter(w => !w.pendingReview?.fresh).sort((a, b) => b.updated.localeCompare(a.updated)) }
  save(work, at = now()) {
    work.updated = at
    const file = this.folder(work, 'work.json')
    fs.writeFileSync(file + '.tmp', JSON.stringify(work, function (key, value) { return this === work && (key === 'seats' || key === 'permits') ? undefined : value }, 1)) // 일하는 담당과 기다리는 허락은 그때만 있는 것이라 적지 않는다
    fs.renameSync(file + '.tmp', file)
    if (!work.pendingReview?.fresh) this.emit('change', work)
  }

  // ChatGPT와 Claude 구독은 앱이 정해 둔 것이고(ais.cjs), 나머지는 교사가 헤르메스의 목록에서 골라 연결한 것이다.
  known(ai) { return Object.hasOwn(AIS, ai) || Object.hasOwn(this.picks, ai) }
  nameOf(ai) { return AIS[ai]?.name || this.picks[ai]?.name || ai }
  modelOf(ai) { return AIS[ai] ? this.models[ai] ? `${AIS[ai].model.split(':')[0]}:${this.models[ai]}` : AIS[ai].model : `${ai}:${this.picks[ai]?.model}` } // 헤르메스가 아는 이름(제공자:모델)
  #keep() { fs.writeFileSync(this.choice, JSON.stringify({ai: this.ai, picks: this.picks, models: this.models, offers: this.offers, ...(this.effort && {effort: this.effort})})) }
  // 대화를 열 때 헤르메스가 준 목록에서 구독마다 그 제공자의 모델만 추려 둔다. 헤르메스가 더는 주지 않는 모델은 고른 것이라도 내려놓는다.
  // 다만 받아 둔 지 한 시간이 넘으면 새로 받는 동안 일부 모델이 빠진 목록을 준다. 고른 모델이 빠졌으면 받아 둔 목록이 새것이고 거기에도 없을 때만 믿는다.
  #offer(offered = []) {
    let changed = false
    for (const [ai, {model}] of Object.entries(AIS)) {
      const head = model.split(':')[0] + ':', list = offered.filter(m => m.startsWith(head)).map(m => m.slice(head.length))
      if (!list.length || list.join('\n') === (this.offers[ai] || []).join('\n')) continue
      if (this.models[ai] && !list.includes(this.models[ai])) {
        let real
        try { real = JSON.parse(fs.readFileSync(this.hermes.home('provider_models_cache.json'), 'utf8'))[model.split(':')[0]] } catch { /* 받아 두는 제공자가 아니면 준 목록을 믿는다 */ }
        if (real && (real.fallback || !(Date.now() / 1000 - real.at < 3600) || real.models?.includes(this.models[ai]))) continue
        delete this.models[ai]
      }
      this.offers[ai] = list; changed = true
    }
    if (changed) this.#keep()
  }
  // 바꾸면 새로 맡기는 일부터 그 AI로 한다. 하던 일은 시작한 AI가 끝까지 한다.
  use(ai) {
    if (!this.known(ai)) throw new WorkError('없는 AI입니다.')
    this.ai = ai; this.#keep()
    if (this.spare) this.#turnTo(this.spare.work)
    if (!this.running.has(MAIN)) this.#turnTo(this.get(MAIN))
  }
  // 이 대화를 다른 AI로 새로 연다. 메인 대화는 끝나지 않으므로 말할 때마다 지금 고른 AI로 맞춘다.
  #turnTo(work, ai = this.ai) {
    if ((work.ai || 'chatgpt') === ai) return
    work.ai = ai; this.#drop(work)
    if (work.id !== MAIN && work.model) work.model = this.modelOf(ai)
    if (this.works.has(work.id)) this.save(work)
  }
  // 로그인이 풀려 멈춘 일과, 그렇게 된 가장 늦은 때
  #cut(ai) { return this.list().filter(work => work.state === 'failed' && work.fail?.kind === 'login' && !work.fail.joined && (work.fail.ai || 'chatgpt') === ai) } // 다시 연결하고도 잇지 않기로 한 일(joined)은 교사가 다시 하기를 눌러야 한다
  lost(ai) { return Math.max(0, ...this.#cut(ai).map(work => new Date(work.fail.at).getTime())) }
  // all이 거짓이면 ChatGPT만 쓰는 동안 Claude Code를 켜 보지 않는다.
  async ais(all) {
    const states = {chatgpt: this.hermes.connected() ? 'on' : 'login', claude: all || this.ai === 'claude' ? await claude.state() : 'login'}
    return [...Object.entries(AIS).map(([id, {name}]) => ({id, name, state: states[id], now: id === this.ai, model: this.modelOf(id).split(':').slice(1).join(':'), models: this.offers[id] || []})), ...Object.entries(this.picks).map(([id, {name, model, address}]) => ({id, name, model, address, state: 'on', now: id === this.ai, picked: true}))]
  }
  // 헤르메스의 목록에서 고른 AI에 연결한다. 키와 주소는 헤르메스에만 넘기고 앱은 두지 않는다. 모델을 비우면 헤르메스가 고르는 기본 모델이다.
  // 직접 넣는 주소는 주소마다 다른 AI로 친다(idOf). 주소를 바꿔 연결해도 전 주소로 하던 일이 새 주소로 가지 않는다.
  #host(address) { try { const {host, pathname} = new URL(String(address).trim()); return host + pathname.replace(/\/+$/, '') } catch { throw new WorkError('주소를 확인해 주세요.') } } // 같은 서버라도 경로가 다르면 다른 AI다
  idOf(id, address) { return String(id).startsWith('custom:') ? `${CUSTOM}-${hashOf(`${this.#host(address)}`).slice(0, 8)}` : id }
  // live: 기다리는 사이 교사가 그만두었으면 거짓을 준다. 그때는 연결한 AI로 적지 않는다.
  async join({id, key, address, model}, open, say, live = () => true) {
    const custom = String(id).startsWith('custom:'), found = (await this.hermes.others(this.command) || []).find(o => o.id === (custom ? CUSTOM : id))
    if (!found) throw new WorkError('없는 AI입니다.')
    const row = {...found, id, ...(custom && {name: `직접 넣는 주소 (${this.#host(address)})`})}
    model = String(model || row.model).trim()
    if (!model) throw new WorkError('쓸 모델의 이름을 적어 주세요.')
    if (row.ask === 'need' && !String(address || '').trim()) throw new WorkError('주소를 적어 주세요.')
    if (row.kind === 'key' && !row.ask && !String(key || '').trim()) throw new WorkError('API 키를 적어 주세요.')
    if (!live()) return 'failed'
    const result = await this.hermes.join(this.command, row, {key, address, model}, open, say)
    if (result === 'done' && live()) { this.picks[id] = {name: row.name, model, ...(custom && {address: String(address).trim()})}; this.#keep() }
    return result
  }
  // 연결이나 엔진을 끄고 바꾸는 동안 새로 시작하는 일을 기다리게 한다(#turn).
  async #switch(job) {
    if (!this.switches) { this.switches = new Set(); this.switching = new Promise(resolve => { this.switched = resolve }) } // 겹치면 모두 끝날 때까지 기다리게 한다
    this.switches.add(job)
    try { return await job() } finally { this.switches.delete(job); if (!this.switches.size) { this.switches = this.switching = null; this.switched() } }
  }
  // 연결해 둔 AI의 모델을 바꾼다. 일하는 중에도 바꿀 수 있고, 메인 대화의 다음 말과 새로 맡기는 일부터 그 모델로 한다. 열려 있는 대화는 말을 보내기 직전에 헤르메스에게 바꿔 달라고 한다(#connect).
  async setModel(ai, model) {
    model = String(model || '').trim()
    const sub = Object.hasOwn(AIS, ai)
    if (!model || !(sub ? this.offers[ai]?.includes(model) : Object.hasOwn(this.picks, ai))) throw new WorkError('모델을 바꾸지 못했습니다.')
    for (const work of this.list()) if (work.id !== MAIN && !work.model && (work.ai || 'chatgpt') === ai) { work.model = this.modelOf(ai); this.save(work, work.updated) } // 하던 일은 시작한 모델로 잇는다. 날짜는 그대로 둔다
    if (sub) this.models[ai] = model; else this.picks[ai].model = model
    this.#keep()
  }

  // AI가 생각하는 깊이. 모델과 달리 맡긴 일에도 다음 말부터 적용한다.
  setEffort(effort) { if (!EFFORTS.includes(effort)) throw new WorkError('생각하는 깊이를 바꾸지 못했습니다.'); this.effort = effort; this.#keep() }
  // 교사가 말하기 전에 엔진과 빈 대화를 하나 미리 열어 둔다. 여는 데 십여 초, 엔진까지 켜면 사십 초쯤 걸린다.
  soon = 3000 // 말을 건네고 이만큼(밀리초) 지나 AI에게 닿았을 때 'sent'를 알린다. 이때 다음 대화를 열면 이 일의 첫 답이 늦어지지 않는다. 그 전에 끝난 일도 미리 연 대화를 썼으므로 그대로 알리고, 그새 또 말을 건넸으면 그 말부터 다시 센다
  prepare() {
    if (this.closing || this.switching) return Promise.resolve()
    if (this.hermes.guarded()) this.hermes.wake(this.command) // 앱을 켠 뒤 한 번만 한다
    this.#warmMain()
    if (this.spare) {
      if (!this.spare.mark || this.spare.mark === this.hermes.mark()) return this.spare.ready
      const id = this.spare.work.id // 그새 기억이나 스킬이 바뀌었다
      this.spare = null; this.#toss(id)
    }
    const spare = this.spare = {work: {id: randomUUID().slice(0, 8), session: null, ai: this.ai, protect: true}, mark: ''}
    spare.ready = (async () => {
      this.#early(spare.work); this.lines.get(spare.work.id)?.ahead() // 문서 도구는 엔진이 켜지는 동안 켠다
      await this.warm.get(MAIN)?.ready // 둘이 함께 열면 엔진을 두 번 켜려다 서로 늦어진다. 먼저 쓰는 메인 대화부터 연다
      if (this.closing || this.spare !== spare) return // 그새 끝내거나 지우는 중이면 새로 켜지 않는다
      await this.guard.scan(['김민준']) // 이름 찾는 도구도 미리 켠다
      await this.hermes.vet(); spare.mark = this.hermes.mark()
      if (this.spare !== spare && this.warm.get(spare.work.id) !== spare) return // 살피다 되돌린 것이 있어 버린 자리다. 같은 번호를 확인 창이 이어받아 새 일이 됐을 수 있다
      await this.connect(spare.work)
    })().catch(error => { console.error(error); if (this.spare === spare) { this.spare = null; this.#toss(spare.work.id) } })
    return spare.ready
  }
  // 미리 켜 둔 줄과 문서 도구를 쓰지 않고 놓는다.
  #toss(id) { this.warm.delete(id); this.lines.get(id)?.close(); this.lines.delete(id) }
  #warmMain() {
    const main = this.get(MAIN), line = this.lines.get(MAIN)
    if (this.running.has(MAIN) || this.warm.has(MAIN) || line && !line.closed) return
    const warm = {mark: ''}
    this.warm.set(MAIN, warm)
    warm.ready = (async () => { this.#early(main); await this.hermes.vet(); warm.mark = this.hermes.mark(); if (this.warm.get(MAIN) === warm) await this.connect(main) })() // 그새 버렸거나 일이 이어받았으면 그쪽이 연다
     .catch(error => { console.error(error); if (this.warm.get(MAIN) === warm) this.warm.delete(MAIN) })
  }
  #create(work, more) {
    Object.assign(work, {project: '', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'ready', status: '', messages: [], documents: [], created: now(), updated: now()}, more)
    for (const name of [SOURCES, RESULTS, VERSIONS]) fs.mkdirSync(this.folder(work, name), {recursive: true})
    fs.mkdirSync(this.desk(work), {recursive: true})
    this.works.set(work.id, work)
    return work
  }
  // 받은 자료의 사본을 일의 폴더에 둔다. 같은 이름이 있으면 번호를 붙인다. sealed는 교사가 확인 창에서 본 내용의 지문이다. 사본이 그와 다르면 받지 않는다.
  #take(work, files, sealed) {
    const taken = [], dated = {}
    try {
      for (const [n, file] of files.entries()) {
        const {name, ext} = path.parse(file)
        let as = name + ext
        const clash = n => fs.readdirSync(this.folder(work, SOURCES)).some(f => same(placedAs(f), placedAs(n))) // 놓일 이름끼리 겹치지 않게 한다
        for (let n = 2; clash(as); n++) as = `${name} (${n})${ext}`
        taken.push(as); fs.copyFileSync(file, this.folder(work, SOURCES, as), fs.constants.COPYFILE_EXCL)
        if (sealed && hash(this.folder(work, SOURCES, as)) !== sealed[n]) throw new WorkError('살펴본 뒤에 자료가 바뀌었습니다. 다시 확인해 주세요.')
        // 사본은 넣은 때가 고친 때로 남아, 숫자가 어긋날 때 알리려고 원본 파일의 것을 적어 둔다. 메인 대화가 넘긴 자료는 이미 사본이라 메인이 적어 둔 것을 잇고, 없으면 모르는 채로 둔다
        const held = [...this.works.values()].find(w => path.dirname(file) === this.folder(w, SOURCES))
        dated[as] = held ? held.dated?.[path.basename(file)] : fs.statSync(file).mtime.toISOString()
      }
    } catch (error) {
      console.error(error); for (const name of taken) fs.rmSync(this.folder(work, SOURCES, name), {force: true}) // 남기면 다음 말에 딸려 나간다
      if (error instanceof WorkError) throw error
      throw new WorkError('자료를 읽지 못해 보내지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.')
    }
    return Object.assign(taken, {dated})
  }
  // 살펴본 자료를 일에 받는다. 사본이 본 것과 같고 이 일의 이름표가 살필 때 그대로일 때만 받는다. 아니면 사본도 이름표도 남기지 않는다.
  #accept(work, files, seen) {
    let taken
    try { taken = this.#take(work, files, seen?.files) } catch (error) { if (seen) this.#discard(seen); throw error }
    try { this.#seen(work, seen, taken) } catch (error) { for (const name of taken) fs.rmSync(this.folder(work, SOURCES, name), {force: true}); throw error }
    work.dated = JSON.parse(JSON.stringify({...work.dated, ...taken.dated})) // 모르는 것(undefined)은 적지 않는다
    return [...taken]
  }
  // 넣지 못할 파일이 있으면 그 파일(bad)과 까닭을 함께 던진다. 함께 넣은 다른 파일까지 막지 않도록 화면이 그것만 뺀다.
  // 보호를 끈 일은 가릴 것이 없으므로 어떤 형식이든 그대로 받는다.
  #readable(files, protect = true) {
    const {bad, why} = this.sift({files, protect})
    if (bad.length) throw Object.assign(new WorkError(why), {bad})
  }
  // 고른 파일 가운데 넣을 수 있는 것(files)과 넣지 못하는 것(bad), 그 까닭.
  sift({files, protect = true}) {
    const bad = [], why = []
    const refuse = (test, say) => {
      const out = files.filter(test)
      if (!out.length) return
      bad.push(...out); why.push(`${out.map(f => path.basename(f)).join(', ')}: ${say}`); files = files.filter(f => !out.includes(f))
    }
    if (protect) {
      refuse(f => /\.(zip|7z|rar|alz|egg)$/i.test(f), '압축 파일은 넣지 않았습니다. 압축을 풀어 안에 든 파일을 넣어 주세요.')
      refuse(f => /\.(doc|xls|ppt)$/i.test(f), '옛 형식이라 넣지 않았습니다. doc, xls, ppt는 docx, xlsx, pptx로 저장해 주세요.')
      refuse(f => !PHOTO.test(f) && !/\.(hwpx?|xlsx|pptx|docx|pdf|txt|md|csv|json)$/i.test(f), '아테나가 읽지 못하는 형식이라 넣지 않았습니다.')
    }
    // 다른 프로그램이 잠근 파일은 명단인지, 이름과 내용이 같은지 볼 수 없고 사본도 뜨지 못한다.
    const heads = new Map()
    refuse(f => {
      if (!fs.existsSync(f)) return false
      try { const fd = fs.openSync(f, 'r'), data = Buffer.alloc(5); try { fs.readSync(fd, data, 0, 5, 0) } finally { fs.closeSync(fd) } heads.set(f, data); return false } catch { return true }
    }, '읽지 못해 넣지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.')
    if (files.some(f => /\.(json|hwpx?|xlsx)$/i.test(f))) {
      // 명단 파일뿐 아니라 채운 판을 직접 첨부하거나 이름을 바꿔 다시 넣어도 보내지 않는다.
      const local = new Set()
      for (const work of this.works.values()) for (const doc of work.documents) {
        for (const v of doc.versions) if (v.localRoster) local.add(v.hash)
      }
      const roster = this.school.rosterMark()
      if (roster) local.add(roster)
      if (local.size) refuse(f => /\.(json|hwpx?|xlsx)$/i.test(f) && heads.has(f) && local.has(hash(f)), '등록한 학생 명단과 그 명단으로 채운 문서는 AI에게 보낼 수 없습니다.')
    }
    // 이름과 내용이 다른 PDF는 글로 바꾸는 길을 건너뛰어 원본째 나간다.
    if (protect) refuse(f => heads.has(f) && pdf.isPdf(heads.get(f)) !== /\.pdf$/i.test(f), '파일 이름과 내용의 형식이 달라 넣지 않았습니다.')
    return {files, bad, why: why.join('\n')}
  }
  // via: 메인 대화가 전한 말이면 참
  start(text, files = [], {protect = true, via = false, ai = this.ai, hide = [], free = [], ignored = [], seen = null, checked = false, view = seen?.view, timed = '', bare = false, skip = [], project = ''} = {}) {
    if (this.closing || this.relisting) throw new WorkError(this.closing ? '앱을 끝내는 중입니다.' : '학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.')
    this.#readable(files, protect)
    const selected = this.#selectedProject(project)
    if (seen && seen.project !== selected) {
      this.#discard(seen)
      throw new WorkError('살펴본 뒤에 프로젝트가 바뀌었습니다. 다시 확인해 주세요.')
    }
    if (selected) this.addProject(selected)
    // 확인 창을 거친 일은 그 창이 빌려 간 자리일 때만 잇는다. 다른 확인 창이 빌려 간 자리는 건드리지 않는다.
    const spare = this.spare && protect && (seen ? seen.scope === this.spare.work.id : this.lent?.id !== this.spare.work.id) ? this.spare : null; if (spare) this.spare = null
    if (spare) { this.warm.set(spare.work.id, spare); this.#turnTo(spare.work, ai) }
    const work = this.#create(spare?.work || {id: seen?.scope || randomUUID().slice(0, 8), session: null, ai}, {title: cut(text, 30), protect})
    if (selected) Object.assign(work, {project: selected, projectChosen: true, shareable: false})
    work.model = this.modelOf(ai) // 뒤에 모델을 바꿔도 이 일은 시작한 모델로 끝까지 한다
    if (hide.length) Object.assign(work, {hide, shareable: false})
    if (free.length) work.free = free
    if (ignored.length) work.ignored = ignored
    if (skip.length) work.skip = skip // 이번 일에는 놓지 않기로 한 학교 양식과 공통 자료
    if (timed) Object.assign(work, {timed, ...(bare && {bare})}) // bare: 교사가 없는 사이 여는 일이라 학교 양식, 공통 자료, 시간표, 학사일정, 다른 일의 프로젝트 이름이 저절로 따라가지 않는다
    try { work.messages.push({who: 'teacher', text, via, files: this.#accept(work, files, seen), at: now(), ...(protect && (view !== undefined ? {view} : checked && {plain: true}))}) } catch (error) { this.works.delete(work.id); if (spare) { this.warm.delete(work.id); spare.ready.then(() => { if (!this.works.has(work.id)) this.#toss(work.id) }) } throw error } // 여는 도중에 닫으면 함께 쓰는 연결까지 물린다
    this.save(work)
    if (hide.length) this.hermes.syncGuard()
    return {work, done: this.#turn(work, () => this.#general(work, text), () => {})}
  }

  // 줄 맨 앞의 말을 전한다. 메인 대화는 시킨 일이 모두 끝나 결과를 받은 뒤에 전한다.
  #next(w) {
    const [next, ...rest] = w?.queued || []
    if (next === undefined || next.held || w.paused || w.state !== 'done' || this.closing || this.relisting || (w.id === MAIN ? this.running.size : this.running.has(w.id))) return
    // 살펴본 뒤 자료나 문서가 바뀌었으면 받지 않는다. 그 말은 줄 맨 앞에 남기고 뒤의 말도 전하지 않는다. 교사가 입력 칸에 다시 놓아 보내거나 뺀다.
    const hold = error => { w.queued = [{text, spot, files, hide, free, ignored, held: error instanceof WorkError ? error.message : '전하지 못했습니다.'}, ...rest]; this.save(w, w.updated); this.emit('held', w) }
    const {text, spot = null, files = [], hide, free, ignored, checked, view, ai, sums} = typeof next === 'string' ? {text: next} : next
    try {
      if (w.protect) {
        if (!checked) throw new WorkError('입력 칸에 다시 넣어 확인한 뒤 보내 주세요.')
        this.absorb(w)
        if (this.#edited(w).length) throw new WorkError('그사이 고쳐 저장하신 문서가 있습니다. 문서와 함께 다시 확인해 주세요.')
        if (view !== undefined && w.id === MAIN && ai !== this.ai) throw new WorkError('살펴본 뒤에 쓰는 AI가 바뀌었습니다. 다시 확인해 주세요.')
      }
      if (sums && files.some((file, k) => fs.existsSync(file) && hash(file) !== sums[k])) throw new WorkError('줄 세운 뒤에 자료가 바뀌었습니다. 다시 넣어 주세요.')
      w.queued = rest
      this.say(w.id, text, spot, files, {hide, free, ignored, checked, view}).catch(console.error)
    } catch (error) { hold(error) }
  }
  // again: 앱이 끊긴 일을 이으려고 대신 한 말이면 참
  // checked: 글만 보낸 말이라 확인 창 없이 가려서 보내도 된다. 확인 창에서 보았으면 view는 그때의 가린 모습이고, 보낼 때(#send) 그만큼 가려졌는지 견준다
  // redo: 고쳐서 다시 보내는 앞의 말(그 말의 at). 그 말과 뒤에 나눈 말을 지우고 그 자리부터 다시 한다. 만든 문서와 넣은 자료는 남는다
  say(id, text, spot = null, files = [], {via = false, ai = this.ai, hide = [], free = [], ignored = [], seen = null, checked = false, view = seen?.view, again = false, redo = null} = {}) {
    const work = this.get(id)
    try {
    if (redo && (spot || !work.messages.some(m => redone(m, redo)))) throw new WorkError(spot ? '선택한 곳을 풀고 다시 보내 주세요.' : '고칠 말을 찾지 못했습니다. 새 말로 보내 주세요.')
    if (this.closing || this.relisting) throw new WorkError(this.closing ? '앱을 끝내는 중입니다.' : '학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.')
    if (!this.running.has(id) && this.#held(work)) throw new WorkError(`"${this.#held(work).name}" 문서에 확인을 기다리는 바꿀 내용이 있습니다. 먼저 적용하거나 버려 주세요.`)
    if (spot && this.#doc(work, spot.document).versions.at(-1).localRoster) throw new WorkError('명단을 채운 문서는 AI에게 보내지 않습니다. 선택한 곳을 직접 고쳐 주세요.')
    if (redo && this.running.has(id)) throw new WorkError('하는 일이 아직 멈추지 않았습니다. 다시 보내 주세요.') // 고친 말은 줄 세우지 않는다. 부르는 쪽이 먼저 멈춘다(halt)
    // 일하는 중에 한 말은 줄 세워 두었다가 지금 일이 끝나면 차례로 전한다. 멈추거나 끝내지 못하면 남겨 두고 다음에 끝났을 때 전한다.
    // 줄을 멈춰 두었으면 일이 끝난 뒤에 한 말도 줄 끝에 선다. 멈춘 말보다 먼저 가지 않게 한다.
    const holding = !again && !redo && !this.running.has(id) && work.paused && work.queued?.length > 0
    if (this.running.has(id) || holding) {
      if (via) throw new WorkError('지금 하는 일이 끝나면 말해 주세요.') // 메인 대화가 시킨 말은 줄 세우지 않는다. 가린 이름과 결과 보고가 그 자리에서 이어져야 한다
      // 확인 창에서 본 글은 줄 세웠다가 그대로일 때만 전한다(#next). 자료나 고친 문서의 초안은 지금 하는 일의 이름표와 부딪혀 줄 세우지 않는다
      if (work.protect && !seen && !checked) throw new WorkError('보낼 내용을 다시 확인해 주세요.')
      if (seen) throw new WorkError(holding ? '멈춰 둔 말이 있습니다. 다시 전하기를 누르거나 줄을 비운 뒤에 보내 주세요. 쓰신 글은 입력 칸에 남겨 두었습니다.' : '자료를 넣은 말은 지금 하는 일이 끝난 뒤에 보내 주세요. 쓰신 글은 입력 칸에 남겨 두었습니다.')
      // 자료는 교사가 확인 창에서 본 것(seen)과, 짚은 자리는 그때의 판과 함께 둔다. 전할 때 그대로가 아니면 보내지 않고 남겨 알린다.
      if (spot && this.#doc(work, spot.document).versions.at(-1).n !== spot.version) throw new WorkError('문서가 그 사이 바뀌었습니다. 다시 선택해 주세요.')
      if (spot && picks(spot).length > 20) throw new WorkError('한 번에 스무 곳까지 선택할 수 있습니다.')
      this.#readable(files, work.protect)
      // 확인 창이 없는 일(보호를 끈 일)의 자료도 줄 세운 때의 내용을 적어 두고, 확인한 AI가 무엇이었는지도 함께 둔다
      if (!work.queued?.length) delete work.paused // 줄이 비었다가 새로 서면 멈춤은 풀린다
      work.queued = [...(work.queued || []), checked || spot || files.length || hide.length || free.length || ignored.length ? {text, spot, files, hide, free, ignored, ai, sums: files.map(file => hash(file)), ...(checked && {checked, view})} : text]; this.save(work, work.updated)
      return Promise.resolve(work)
    }
    if (spot && this.#doc(work, spot.document).versions.at(-1).n !== spot.version) throw new WorkError('문서가 그 사이 바뀌었습니다. 다시 선택해 주세요.')
    if (spot && picks(spot).length > 20) throw new WorkError('한 번에 스무 곳까지 선택할 수 있습니다.')
    this.#readable(files, work.protect)
    } catch (error) { if (seen) this.#discard(seen); throw error } // 받지 않은 말의 확인 창 이름표에는 실제 이름이 있으니 남기지 않는다
    try { for (const word of hide) hidable(word) } catch (error) { if (seen) this.#discard(seen); throw error }
    const taken = this.#accept(work, files, seen)
    const enter = () => {
      for (const word of hide) if (!work.hide?.includes(word)) this.#hide(work, word) // 지난 대화에 있던 말일 수 있어 대화를 새로 잇는다
      if (free.length) work.free = [...new Set([...(work.free || []), ...free])]
      if (ignored.length) work.ignored = [...new Set([...(work.ignored || []), ...ignored])]
      if (id === MAIN) this.#turnTo(work, ai)
      if (!via && !again) delete work.waits
      if (!via && !again) delete work.bare // 교사가 직접 이어 말하면 여느 일과 같다
      work.messages.push({who: 'teacher', text, via, files: taken, spot: spot && {...said(spot), more: spot.more?.map(said)}, at: now(), ...(work.protect && (view !== undefined ? {view} : checked && {plain: true}))})
      if (redo) this.#cutFrom(work, redo)
      this.save(work)
    }
    // 확인 창을 거친 말은 가명을 확정한 뒤에 대화에 적는다(#turn). 그 전에 실패하거나 꺼지면 일은 받기 전 그대로고, 쓴 글과 가릴 말은 입력 칸에 남는다.
    if (!work.pendingReview) enter()
    return this.#go(work, text, spot, enter)
  }
  // 앞의 말을 고쳐 보내기 전에 하는 일을 멈추고, 멈춘 것을 메인 대화에 알리기까지 기다린다. 고칠 말이 없으면 멈추지 않는다.
  async halt(id, redo) {
    if (!this.get(id).messages.some(m => redone(m, redo))) throw new WorkError('고칠 말을 찾지 못했습니다. 새 말로 보내 주세요.')
    if (this.relisting) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.') // 풀어 둔 말을 옛 명단으로 들고 있다
    this.halting = (this.halting || 0) + 1 // 고친 말을 보내는 중이다(relist)
    try { while (this.running.has(id)) { const {over} = this.running.get(id); this.stop(id); await over; await new Promise(resolve => setImmediate(resolve)) } } finally { this.halting-- }
  }
  // 고친 말(대화의 맨 끝에 있다) 앞에서, 고치기 전의 그 말부터 뒤에 나눈 말을 뺀다. 함께 넣었던 자료는 고친 말에 옮긴다. 메인 대화가 시킨 일은 그대로 있으므로 그 줄은 남기고, 결과는 다시 알린다.
  // AI의 대화도 다음 말을 보내기 전에 그 앞으로 되돌린다(#rewind). 지금 대화에서 보낸 말이 아니면 새 대화로 잇는다.
  #cutFrom(work, at) {
    const said = work.messages.findLast(m => m.who === 'teacher'), n = work.messages.findIndex(m => redone(m, at)), tail = work.messages.slice(n).filter(m => m !== said), sent = tail.filter(m => m.who === 'teacher' && m.sent?.length)
    if (work.rewind || sent.some(m => m.talk !== work.session)) { delete work.rewind; this.#renew(work) }
    else if (sent.length) work.rewind = {session: work.session, turns: sent.reduce((sum, m) => sum + m.sent.length, 0), sent: sent[0].sent[0], recap: sent.some(m => m.recap), guide: sent.some(m => m.guide)}
    work.messages = [...work.messages.slice(0, n), ...tail.filter(m => m.who === 'told' || m.who === 'work').map(m => m.who === 'work' ? {...m, read: false} : m), said]
    if (!n && !confirmedTitle(work)) work.title = cut(said.text, 30)
    said.files = [...tail.flatMap(m => m.who === 'teacher' ? m.files || [] : []), ...said.files]
  }
  // 헤르메스의 /undo로 AI의 대화를 되돌린다. 지웠다고 알려 온 말이 고친 그 말이 아니면 믿지 않고, 남은 대화를 요약해 새 대화로 잇는다.
  async #rewind(work, line) {
    const {session, turns, sent, recap, guide} = work.rewind, plain = text => String(text).replace(/\s+/g, ' ').trim()
    delete work.rewind
    if (session !== work.session) return line
    let told = ''
    try {
      const {text} = JSON.parse(fs.readFileSync(this.folder(work, '보낸 것', `${sent}.json`), 'utf8'))
      told = plain((await this.#order(line, `/undo ${turns}`)).text).endsWith(plain(text))
    } catch (error) { console.error(error) }
    if (told) { if (recap) work.recap = true; if (guide) delete work.guided; this.save(work); return line } // 지난 대화의 요약이나 안내를 함께 보냈던 말을 지웠으면 그것도 다시 보낸다
    await line.close(); this.#drop(work); this.save(work)
    return this.#connect(work)
  }
  // 엔진에 시키는 명령(/undo, /usage, /compress). AI에게 하는 말이 아니라서 답인지 가리는 값(spent)은 그대로 둔다. 다만 되돌리거나 줄이면 헤르메스가 0부터 다시 센다. 제때 답이 없으면 그 대화를 닫아 다음 말이 새로 열게 한다.
  async #order(line, text, limit = 20) {
    const spent = line.spent
    let timer
    try { return await Promise.race([line.say(text, {tools: null}), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${text}: 답이 없습니다.`)), limit * 1000) })]) }
    catch (error) { line.close(); throw error } finally { clearTimeout(timer); line.spent = /^\/(undo|compress)/.test(text) ? 0 : spent }
  }
  #go(work, text, spot, enter = () => {}) { return this.#turn(work, async () => {
    if (work.id === MAIN) return this.#fresh(work, () => this.#main(work, text))
    if (!spot) return this.#general(work, text)
    // 세특은 짚어 고친 말도 교사의 패턴으로 배워야 해서, 도구를 쓰는 보통 대화에 어느 학생인지 붙여 보낸다.
    if (this.#doc(work, spot.document).versions.at(-1).n !== spot.version) throw new WorkError('문서가 그 사이 바뀌었습니다. 다시 선택해 주세요.')
    const rows = /\.xlsx$/i.test(spot.document) ? (await this.#setuk(work, spot.document)).rows : [], line = ref => ref.match(/\d+$/)[0]
    const found = picks(spot).map(p => [p, rows.find(r => r.spot.split('!')[0] === p.spot.split('!')[0] && line(r.spot) === line(p.spot))])
    if (!found.some(([, row]) => row)) return this.#spot(work, text, spot)
    if (!found.every(([, row]) => row)) throw new WorkError('세특 칸과 다른 칸은 따로 선택해 주세요.')
    work.messages.findLast(m => m.who === 'teacher').setuk = true // 도구로 고치는 일이라 끊기면 처음부터가 아니라 이어서 한다
    return this.#general(work, `("${spot.document}"에서 ${found.map(([p, row]) => `${row ? `${row['학번']} ${row['이름']} 학생의 ` : ''}${p.spot.split('!')[1]} 칸`).join(', ')}을 선택하고 한 말)\n${text}`)
  }, enter) }
  // 끝내지 못한 일을 다시 한다. AI가 일을 시작했으면 이어서 하고, 아니면 같은 말을 그대로 다시 보낸다.
  retry(id) {
    const work = this.get(id), fail = work.state === 'failed' && work.fail
    if (this.closing || this.running.has(id) || !fail?.again) throw new WorkError('다시 할 일이 없습니다.')
    if (this.relisting) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 해 주세요.')
    if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    const asked = work.messages.findLast(m => m.who === 'teacher'), main = this.get(MAIN), ai = fail.ai || 'chatgpt' // 같은 말은 처음 받은 AI에게만 다시 보낸다
    if (fail.kind === 'long') this.#renew(work) // 같은 대화로 또 보내면 또 넘친다
    let done
    if (fail.resume) {
      // 짚은 문서는 이미 고쳤다. 남은 것만 시킨다. 그새 그 문서를 되돌리거나 고쳤으면 지난 변경을 다시 퍼뜨리지 않는다.
      this.absorb(work)
      const {text, document: name, version} = fail.resume
      if (work.documents.find(d => d.name === name)?.versions.at(-1).n !== version) {
        const text = '그 뒤에 문서가 바뀌어 이어서 맞추지 않았습니다. 필요하면 다시 말해 주세요.'
        this.#fail(work, 'other', text, false); this.save(work)
        throw new WorkError(text)
      }
      done = this.say(id, text, null, [], {via: asked.via, ai, again: true})
      this.running.get(id).resume = fail.resume // 또 끝내지 못해도 남은 것만 다시 시킨다
    } else if (fail.began) done = this.say(id, '이어서 해 줘.', null, [], {via: asked.via, ai, again: true})
    else {
      const told = work.messages.findLast(m => m.who === 'app' && m.fail)
      this.#turnTo(work, ai)
      work.messages = [...work.messages.filter(m => m !== asked && m !== told), asked]
      done = this.#go(work, asked.text, asked.spot && {...asked.spot, text: asked.spot.was, more: asked.spot.more?.map(p => ({...p, text: p.was}))})
    }
    this.emit('count', 'retry')
    // 메인 대화에서 시킨 일이면 알렸던 실패를 거두고 다시 알린다.
    const told = asked.via && main.messages.findLast(m => m.who === 'told' && m.work === id)
    if (!told) return done
    const old = main.messages.findLast(m => m.who === 'work' && m.work === id)
    main.messages = main.messages.filter(m => m !== old)
    told.open = true; this.save(main)
    return done.then(() => this.#report(told))
  }
  // 로그인을 새로 했다. 전 계정으로 열어 둔 대화를 닫고, 로그인이 풀려 멈춘 일을 이어서 한다.
  // resume: 멈춘 일을 이을지. 목록에서 고른 AI는 주소를 바꿔 다시 연결할 수 있어, 교사가 그 일의 "다시 연결하기"로 연결했을 때만 잇는다.
  // 잇지 않을 때는 멈춘 일에 다시 연결됐다고만 적어 둔다(joined). 그 일은 멈춘 채 남고, 새 일은 막지 않는다.
  async rejoin(ai = 'chatgpt', resume = true) {
    if (!resume) for (const work of this.#cut(ai)) { work.fail.joined = true; this.save(work, work.updated) }
    const again = () => { if (resume) for (const work of this.#cut(ai)) try { this.retry(work.id).catch(console.error) } catch (error) { console.error(error) } }
    const found = claude.find(), same = found === this.found; this.found = found
    if (ai === 'claude' && same) return again() // 로그인은 Claude Code가 부를 때마다 읽는다. 앱을 켠 뒤에 설치했으면 엔진을 다시 켜야 찾는다
    while (this.switching) await this.switching // 앞의 로그인이 엔진을 끄는 중이면 그 뒤에 한다. 겹치면 새로 연 일을 끈다
    await this.#switch(async () => { // 그사이 맡긴 일은 새 계정으로 열릴 때까지 기다린다
      for (const run of [...this.running.values()]) await Promise.race([run.over, run.parked])
      this.spare = null; this.warm.clear()
      await this.#within(this.closeLines()); await this.hermes.stop(this.command)
    })
    if (this.closing) return
    again()
    this.prepare()
  }
  // 사용량이 차서 멈춘 일은, 다시 생기는 때를 알면 적어 두었다가(fail.until) 그때 저절로 다시 한다. 앱을 껐다 켜도 이어진다. 교사가 그만두게 할 수 있다(unwait).
  // 다시 해도 또 차 있으면 세 번까지만 기다린다. 때를 모르면 교사가 다시 하기를 누른다.
  async #await(work) {
    const fail = work.fail, ai = fail.ai, waited = work.waits || 0
    if (waited >= 3) return
    let at = this.hermes.resets(AIS[ai] ? AIS[ai].model.split(':')[0] : ai)
    if (!at && AIS[ai]) at = Math.max(0, ...(await (ai === 'claude' ? this.hermes.usage(this.command) : this.usage())).filter(w => w.used >= 100 && w.reset).map(w => Date.parse(w.reset)))
    if (!at || work.fail !== fail || work.state !== 'failed' || this.closing) return
    fail.until = new Date(Math.max(at, Date.now() + (waited ? 600000 : 0)) + 60000).toISOString() // 채워지자마자는 아직 막힐 수 있어 조금 뒤에 한다
    this.save(work, work.updated); this.#resume()
  }
  #resume() {
    clearTimeout(this.resuming)
    if (this.closing) return
    const waiting = () => this.list().filter(w => w.state === 'failed' && w.fail?.until && !this.#held(w)), // 바꿀 내용이 확인을 기다리면 적용하거나 버린 뒤에 한다(accept, reject)
       busy = this.relisting || this.switching
    if (!busy) for (const work of waiting().filter(w => Date.parse(w.fail.until) <= Date.now())) {
      delete work.fail.until; work.waits = (work.waits || 0) + 1; this.save(work, work.updated)
      try { this.retry(work.id).catch(console.error) } catch (error) { console.error(error) } // 그새 하지 못하게 됐으면 멈춘 채 둔다
    }
    const next = Math.min(...waiting().map(w => Date.parse(w.fail.until)))
    if (next < Infinity) this.resuming = setTimeout(() => this.#resume(), Math.min(300000, Math.max(busy ? 5000 : 0, next - Date.now()))).unref() // PC가 잠들었다 깨어나면 때를 놓치므로 5분마다 본다
  }
  unwait(id) { const work = this.get(id); if (work.fail?.until) { delete work.fail.until; this.save(work, work.updated) } }
  // 긴 대화의 앞부분을 헤르메스가 지금 줄이게 한다(/compress). 화면의 대화는 그대로 있고, AI가 기억하는 것만 요약으로 바뀐다.
  shrink(id) {
    const work = this.get(id)
    if (this.closing || this.relisting || this.running.has(id) || work.state !== 'done' || !work.session) throw new WorkError('지금은 줄일 수 없습니다. 하는 일이 끝난 뒤에 해 주세요.')
    return this.#turn(work, async () => {
      this.#step(work, '앞부분을 줄이는 중')
      const before = work.full, session = work.session
      work.clocked = [] // 줄이는 데 걸린 시간은 앞의 말에 적지 않는다
      let line
      try {
        line = await this.connect(work)
        if (work.session === session) await this.#order(line, '/compress', 600)
      } catch (error) { // 끝내지 못한 일로 두면 "다시 하기"가 앞의 말을 또 보낸다
        if (this.running.get(id).stopped) throw error
        console.error(error); return {who: 'app', text: '앞부분을 줄이지 못했습니다. 조금 뒤에 다시 해 주세요.'}
      }
      if (work.session !== session) { delete work.full; return {who: 'app', text: '이 대화는 이미 요약으로 새로 이었습니다. 더 줄일 것이 없습니다.'} }
      if (line.full != null) work.full = line.full
      return {who: 'app', text: work.full < before ? `대화의 앞부분을 줄였습니다. ${Math.round(before * 100)}% 차 있던 것이 ${Math.round(work.full * 100)}%가 됐습니다.` : '더 줄일 것이 없었습니다.'}
    })
  }
  // 이 답까지 나눈 대화로 새 일을 하나 더 연다. 원래 일은 그대로 있다. 넣은 자료와 그때까지의 문서를 함께 옮기고, AI에게는 나눈 말을 요약해 새 대화로 잇는다.
  // 새 일의 자료는 처음 보낼 때 다시 가린다. 원래 일에서 알게 된 이름을 그때도 빠짐없이 가리도록 이름표를 베껴 둔다. 그 뒤로는 서로 따로다.
  async fork(id, at) {
    const old = this.get(id), n = old.messages.findIndex(m => m.who === 'agent' && m.at === at)
    if (this.closing || this.relisting || n < 0) throw new WorkError('여기서는 갈라 낼 수 없습니다.')
    if (old.documents.some(d => d.pending?.at <= at)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.') // 답에 적힌 판과 새 일의 문서가 달라지지 않게 한다
    const messages = JSON.parse(JSON.stringify(old.messages.slice(0, n + 1).filter(m => ['teacher', 'agent'].includes(m.who) && !halted(m)))).map(({sent, talk, answered, recap, guide, view, plain, added, asks, ...m}) => added ? {...m, text: [m.text, ...added].join('\n')} : m)
    const {project, projectChosen, protect, shareable, hide, free, ignored, skip, dated} = old, main = id === MAIN
    const title = main ? '메인 대화에서 가른 일' : cut(`${confirmedTitle(old) || '새 일'} (가름)`, 60)
    const work = this.#create({id: randomUUID().slice(0, 8), session: null, ai: old.ai}, JSON.parse(JSON.stringify({title, protect, project, projectChosen, shareable, hide, free, ignored, skip, dated, model: old.model || this.modelOf(old.ai || 'chatgpt'), named: !main || undefined, recap: true, state: 'done'})))
    try {
      for (const name of new Set(messages.flatMap(m => m.files || []))) if (fs.existsSync(this.folder(old, SOURCES, name))) {
        fs.copyFileSync(this.folder(old, SOURCES, name), this.folder(work, SOURCES, name))
        if (fs.existsSync(this.#ocr(old, name))) {
          fs.mkdirSync(path.dirname(this.#ocr(work, name)), {recursive: true})
          fs.copyFileSync(this.#ocr(old, name), this.#ocr(work, name))
        }
      }
      for (const doc of old.documents) {
        const versions = doc.versions.filter(v => v.at <= at)
        if (!versions.length) continue
        for (const v of versions) { fs.mkdirSync(path.dirname(this.folder(work, VERSIONS, v.file)), {recursive: true}); fs.copyFileSync(this.folder(old, VERSIONS, v.file), this.folder(work, VERSIONS, v.file)) }
        fs.copyFileSync(this.folder(work, VERSIONS, versions.at(-1).file), this.folder(work, RESULTS, doc.name))
        work.documents.push(JSON.parse(JSON.stringify({name: doc.name, versions})))
      }
      work.messages = messages
      // 자료와 문서를 먼저 한 번에 옮긴다. 이름표를 베끼는 사이 원래 일을 지워도 빠지는 것이 없고, 다 베끼기 전에는 새 일을 보이지 않는다.
      this.works.delete(work.id)
      if (protect) await this.guard.copy(id, work.id)
      this.works.set(work.id, work)
    } catch (error) { console.error(error); this.works.delete(work.id); if (protect) this.guard.delete(work.id).catch(() => {}); fs.rmSync(this.folder(work), {recursive: true, force: true}); fs.rmSync(this.desk(work), {recursive: true, force: true}); throw new WorkError('자료나 문서를 옮기지 못해 갈라 내지 못했습니다. 열려 있으면 닫고 다시 해 주세요.') }
    this.save(work)
    if (hide?.length) this.hermes.syncGuard()
    return work.id
  }
  #pointed(work) { const asked = work.messages.findLast(m => m.who === 'teacher'); return asked?.spot && !asked.setuk }
  #fail(work, kind, message, began, more, warning = '') {
    work.state = 'failed'; work.fail = {...failure(kind, message, began, this.nameOf(work.ai || 'chatgpt')), ai: work.ai || 'chatgpt', at: now()}
    if (warning) work.fail.text += warning
    work.messages.push({who: 'app', at: now(), text: work.fail.text, fail: work.fail, ...more})
  }

  // 꺼지기를 기다릴 때는 정한 시간까지만 기다린다. 꺼지지 않는 것 하나 때문에 앱을 다시 켤 때까지 모든 일이 멈춰 있지 않게 한다.
  #within(job) { let timer; return Promise.race([job, new Promise(resolve => { timer = setTimeout(() => { console.error(new Error('꺼지기를 기다리다 그만두었습니다.')); resolve() }, this.patience * 1000) })]).finally(() => clearTimeout(timer)) }
  // 도구를 쓰기 전의 단계. 화면에 보이고, 단계마다 걸린 시간도 잰다.
  #step(work, status) { work.status = status; work.clocked?.push({s: status, at: Date.now()}); this.save(work) }
  // enter: AI에게 말을 보내는 일이면, 가명을 확정한 뒤에 이번 말을 대화에 적는 일. 받았는지는 taken으로 알린다.
  async #turn(work, job, enter) {
    if (this.running.has(work.id)) throw new WorkError('지금 하는 일이 끝나면 말해 주세요.')
    let over, held, park // park: 새 연결을 기다리며 서 있다. 연결을 바꾸는 쪽(rejoin)이 이 일이 끝나기를 기다리지 않게 알린다
    this.running.set(work.id, {child: null, stopped: false, sending: Boolean(enter), over: new Promise(resolve => { over = resolve }), parked: new Promise(resolve => { park = resolve })})
    const run = this.running.get(work.id), pending = work.pendingReview, begin = () => Object.assign(work, {state: 'working', status: '일을 시작하는 중', steps: [], todo: [], fail: null, began: false, crew: [], clocked: [{s: '일을 시작하는 중', at: Date.now()}]})
    run.collected = {changed: [], unknown: new Set()}
    if (pending) {
      pending.was = {state: work.state, fail: work.fail}
      const confirm = async () => {
        begin(); this.save(work)
        await this.guard.commit(work.id, pending.draft)
        if (pending.copies) run.review = pending // 살피며 가려 둔 사본을 #send가 옮겨 쓴다
        for (const {version} of this.#edited(work)) if (pending.edited.includes(version.file)) version.reviewed = true
        work.remask = true
        const before = {...work, messages: [...work.messages]}
        delete work.pendingReview
        // 디스크가 차는 등 적지 못했으면 받기 전으로 돌린다
        try { enter() } catch (error) { for (const key of Object.keys(work)) if (!Object.hasOwn(before, key)) delete work[key]; Object.assign(work, before); throw error }
      }
      const taken = this.running.get(work.id).taken = confirm()
      try { await taken } catch (error) {
        this.guard.discard(work.id, pending.draft).catch(() => {}) // 확정하지 못한 초안에는 실제 이름이 있다
        if (pending.fresh) this.#scrap(work); else { this.#rollback(work, pending); this.#settle(work); try { this.save(work, work.updated) } catch (error) { console.error(error); this.emit('change', work) } } // 적지 못해도 일을 풀어 준다. 다시 켜면 되돌린다
        this.running.delete(work.id); over()
        if (!this.running.size) this.emit('idle')
        setImmediate(() => { for (const w of new Set([work, this.works.get(MAIN)])) if (this.works.has(w.id)) this.#next(w); this.ring(); this.#resume() }) // 그사이 끝난 일의 다음 말과 때가 된 일은 기다렸다
        this.#clean(pending); throw error
      }
      if (!run.review) this.#clean(pending)
    }
    const said = work.messages.findLast(m => m.who === 'teacher') // 이번 말
    try {
      if (!pending) begin()
      this.save(work)
      if (this.switching) {
        this.#step(work, '연결을 바꾸고 엔진을 다시 켜는 중'); park()
        while (this.switching) await this.switching
        this.running.get(work.id).parked = new Promise(() => {}) // 이제 일한다. 다음에 로그인하면 이 일이 끝나기를 기다린다
      }
      if (this.running.get(work.id).stopped) throw new WorkError('일을 멈췄습니다.')
      this.absorb(work)
      const {missed, resume = this.running.get(work.id).resume, ...answer} = await job()
      if (this.running.get(work.id).stopped) throw new WorkError('일을 멈췄습니다.')
      work.messages.push({who: 'agent', at: now(), ...answer})
      // 다른 문서를 맞추다 AI가 못 맞춘 문서가 있다고 정리 블록으로 알렸으면 답은 보이되 끝난 일로 두지 않는다. 답의 글에서 짐작하지 않는다.
      if (missed && resume) { this.#fail(work, 'again', `선택한 문서는 고쳤지만 맞추지 못한 문서가 있습니다: ${missed.join(', ')}. 위의 답을 확인하고, 다시 하거나 직접 고쳐 주세요.`, false); work.fail.resume = resume }
      else { work.state = 'done'; delete work.waits }
    } catch (error) {
      const {stopped, began, resume = error.resume, done = ''} = this.running.get(work.id), known = error instanceof WorkError
      if (!known) console.error(error)
      try { await this.#collect(work, '아테나가 만들다 멈춤') } catch (e) { console.error(e) }
      const {changed: documents, unknown} = run.collected, warning = leftover([...unknown])
      // 덜 가려져 보내지 않은 말은 대화에서 빼 줄 맨 앞에 남긴다. 대화에 두면 다음에 지난 대화로 딸려 나간다. 함께 넣은 자료는 확인한 대로 가려져 일에 남는다.
      // 줄에서 빼면 뒤의 말이 이어지도록 끝난 일로 둔다. 교사가 그때 멈췄으면 멈춘 채로 둔다.
      if (error.uncovered) {
        work.state = 'stopped'; held = stopped ? 'stopped' : 'done'
        work.messages = work.messages.filter(m => m !== said)
        if (!work.messages.some(m => m.who === 'teacher')) work.title = '보내지 않은 일'
        Object.defineProperty(work, 'unsent', {value: said, configurable: true, enumerable: false})
        work.queued = [{text: said.text, spot: said.spot || null, files: [], hide: [], held: error.message}, ...(work.queued || [])]
        if (warning) work.messages.push({who: 'app', at: now(), text: warning.trim(), documents})
      }
      else if (stopped) { work.state = 'stopped'; work.messages.push({who: 'app', at: now(), text: '일을 멈췄습니다.' + (said?.added ? ' 덧붙인 말을 AI가 아직 보지 못했으면 다음 말과 함께 전해집니다.' : '') + done + warning, documents}) }
      // 짚은 곳을 고치는 일은 문서를 바꾸기 전에 멈춘 것이라 늘 처음부터 다시 한다.
      else {
        // 이 대화에서 처음 한 말부터 넘쳤으면 줄일 앞 이야기가 없다. 다시 하기 대신 글을 나누게 한다.
        const big = error.kind === 'long' && !began && !resume && !work.messages.some(m => m !== said && m.talk && m.talk === work.session)
        this.#fail(work, big ? 'big' : known ? error.kind || 'other' : 'again', known ? error.message : '앱에 문제가 생겼습니다.', Boolean(began && !this.#pointed(work)), {documents}, warning)
        if (resume) work.fail.resume = resume
      }
    } finally {
      this.#settle(work)
      const review = this.running.get(work.id).review
      this.running.delete(work.id); over()
      if (review) this.#clean(review)
      // 걸린 시간을 이번 말에 적어 둔다. 단계마다 그 일을 하고 있던 시간을 더한다.
      const clocked = work.clocked || [], asked = work.messages.includes(said) ? said : null, spent = new Map()
      clocked.forEach((c, k) => spent.set(c.s, (spent.get(c.s) || 0) + ((clocked[k + 1]?.at || Date.now()) - c.at)))
      const crew = new Map(); for (const c of work.crew || []) for (const label of c.seats) { const had = crew.get(label) || [0, 0]; crew.set(label, [had[0] + 1, had[1] + ((c.end || Date.now()) - c.at)]) }
      delete work.crew
      if (asked && clocked.length) asked.took = {...(crew.size && {crew: [...crew].map(([label, [n, ms]]) => [label, n, Math.round(ms / 1000)])}), sec: Math.round((Date.now() - clocked[0].at) / 1000), steps: [...spent].map(([s, ms]) => [s, Math.round(ms / 1000)]).filter(([, sec]) => sec > 0).slice(-12)}
      delete work.clocked
      Object.assign(work, {status: '', steps: [], todo: []})
      try { this.save(work) } finally {
        if (work.state === 'failed' && work.fail?.kind === 'usage') this.#await(work).catch(console.error)
        this.emit('end', work); if (held) { work.state = held; this.save(work); this.emit('held', work) } delete work.unsent; if (!this.running.size) this.emit('idle')
        // 줄 세운 말을 전한다. 메인 대화는 시킨 일이 모두 끝나 결과를 받은 뒤에 전한다.
        // 교사 없이 연 일(예약한 일)은 메인 대화에 남아 있던 말을 대신 보내지 않는다. 그 뒤 예약한 일의 다음 회차를 본다.
        setImmediate(() => { for (const w of new Set([work, ...(work.timed && work.messages.filter(m => m.who === 'teacher').length === 1 ? [] : [this.works.get(MAIN)])])) this.#next(w); this.ring() })
      }
    }
    return work
  }

  // 보낸 말을 일이 받았는지. 받지 못했으면 까닭을 던져, 화면이 쓴 글과 자료를 그대로 두게 한다.
  async taken(id) { await this.running.get(id)?.taken }
  stop(id) {
    const run = this.running.get(id)
    if (!run) return
    run.stopped = true
    const line = run.line || this.lines.get(id)
    if (line && !line.closed) line.cancel()
    if (run.child && run.child.exitCode === null) this.#kill(run.child)
  }
  #kill(child) {
    child.ending = true // 꺼지는 중인 것을 다음 일이 이어받지 않게 한다
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {windowsHide: true})
    else child.kill('SIGTERM')
  }
  stopAll() {
    this.closing = true
    this.uncheck()
    for (const id of this.running.keys()) this.stop(id)
    return (this.running.size ? new Promise(resolve => this.once('idle', resolve)) : Promise.resolve()).then(() => this.closeLines())
  }

  // 이 일의 헤르메스를 켜고 대화를 연다. 켜져 있으면 그대로 쓴다. 거르는 확장은 읽다 실패할 때가 있어 한 번 더 켜 본다.
  // 이 대화가 쓸 헤르메스를 켠다. 켜지는 데 십 초 안팎이 들어, 미리 준비할 때는 기억 검사와 겹쳐 먼저 켜 둔다.
  #line(work) {
    fs.mkdirSync(this.desk(work), {recursive: true})
    // 연결은 하나를 모든 일이 함께 쓴다. 일의 폴더에서 켜면 윈도가 그 폴더를 지우지 못하게 잡으므로 그 위에서 켠다.
    if (!this.pipe || this.pipe.closed || this.pipe.ending || this.pipe.stale) {
      const pipe = this.pipe = new Pipe({command: this.command, env: this.hermes.env(), cwd: this.deskRoot})
      this.pipes.add(pipe); pipe.exited.then(() => this.pipes.delete(pipe))
    }
    const line = new Line({pipe: this.pipe, cwd: this.desk(work),
      engine: () => this.hermes.waking, notes: this.hermes.home('school-agent', '대화'), mark: hash(path.join(GUARD, '__init__.py')), desk: more => this.tools.room(this.#servers(work), {cwd: this.desk(work), env: this.hermes.env(), ...more}), ...(work.id === MAIN ? {tools: MAIN_TOOLS} : {}), open: !work.protect && work.id !== MAIN && this.hermes.shell.ready()})
    this.lines.set(work.id, line)
    return line
  }
  #early(work) { if (!this.closing && (work.protect || this.hermes.shell.ready()) && this.hermes.guarded() && !this.lines.has(work.id)) this.#line(work).start().catch(() => {}) }
  // ChatGPT의 남은 사용량. 이미 열려 쉬고 있는 대화 줄로 엔진에 /usage를 물어 답 글에서 한도 줄만 읽는다. AI를 부르지 않고 앱의 대화에도 남지 않는다.
  // 엔진 안에서 조회하므로 로그인을 따로 건드리는 프로그램이 생기지 않는다(엔진이 평소처럼 로그인을 새로 받을 수는 있다). 쉬는 줄이 없거나 답에 한도가 없으면 빈 목록이다.
  // 묻는 동안 그 줄에 말이 오면 connect가 기다린다. 20초 안에 답이 없으면 그 줄을 닫아 다음 말이 새로 열게 한다.
  usage() {
    return this.metering ??= (async () => {
      const idle = (id, work) => { const line = this.lines.get(id); return line && work && !line.closed && !line.ending && !line.turn && line.set && line.set === work.session && (work.ai || 'chatgpt') === 'chatgpt' && !this.running.has(id) ? line : null }
      const line = idle(MAIN, this.get(MAIN)) || this.spare && idle(this.spare.work.id, this.spare.work)
      if (!line || this.closing || this.switching) return []
      this.metered = line
      return limits((await this.#order(line, '/usage')).text)
    })().catch(error => { console.error(error); return [] }).finally(() => { this.metering = this.metered = null })
  }
  // 같은 일을 두 곳에서 함께 열면(미리 여는 중에 말이 들어올 때) 차례로 한다. 뒤의 것은 다 열린 대화를 그대로 받는다.
  connect(work) {
    const before = this.connecting.get(work.id), job = (async () => { await before?.catch(() => {}); const line = await this.#connect(work); return work.rewind ? this.#rewind(work, line) : line })()
    this.connecting.set(work.id, job)
    const gone = () => { if (this.connecting.get(work.id) === job) this.connecting.delete(work.id) }
    job.then(gone, gone)
    return job
  }
  #modelFor(work) { return work.id !== MAIN && work.model || this.modelOf(work.ai || 'chatgpt') } // 메인 대화는 늘 지금 고른 모델로, 맡긴 일은 시작한 모델로 한다
  async #connect(work) {
    if (this.metered && this.metered === this.lines.get(work.id)) await this.metering // 사용량을 묻는 사이에는 그 줄에 말을 보내지 못한다. 길어야 20초다
    await this.hub.open(this.desk(work, '앱.json'), work.id)
    for (let n = 0, times = 0; ; n++) {
      if (this.closing) throw new WorkError('일을 멈췄습니다.')
      if (++times > 12) throw new WorkError('AI와 이어 주는 프로그램이 자꾸 끊깁니다. 조금 뒤 다시 해 주세요.', 'start') // 다른 일이 연결을 거듭 물리면 끝없이 다시 열 수 있다
      const run = this.running.get(work.id)
      if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
      let line = this.lines.get(work.id)
      if (line?.ending) { await this.#within(line.exited); if (this.lines.get(work.id) === line) this.lines.delete(work.id); n--; continue }
      if (line && !line.closed && work.session && line.set === work.session) {
        const model = this.#modelFor(work)
        try { if (!line.turn) await line.use(model, this.effort) } catch (error) { console.error(error); await line.close(); continue } // 바꾸지 못하면 새로 연다
        if (line.closed || line.set !== work.session || model !== this.#modelFor(work) || this.effort && this.effort !== line.effort && !line.turn) { n--; continue } // 바꾸는 사이 대화를 놓았거나 또 골랐다
        if (run) run.line = line; return line
      }
      if (!this.hermes.guarded()) throw new WorkError('학생 정보를 가리는 기능이 켜져 있지 않습니다. 설치 안내를 확인해 주세요.')
      if (!this.known(work.ai || 'chatgpt')) throw new WorkError(`이 일을 하던 AI(${work.ai})의 연결을 끊었습니다. 설정에서 다시 연결한 뒤 다시 해 주세요.`, 'again') // 교사가 확인한 받는 곳이 아닌 AI로 넘기지 않는다. 로그인이 풀린 것과 달리 다시 연결해도 저절로 잇지 않는다
      if (!work.protect && !this.hermes.shell.ready()) { this.#step(work, '명령을 실행할 부품을 받는 중'); await this.hermes.shell.get() } // 처음 한 번만 받는다. 받지 못해도 문서 도구로 일한다
      if (!line || line.closed) line = this.#line(work)
      if (run) run.line = line
      try {
        this.dropped.delete(work.id)
        const model = this.#modelFor(work)
        // 헤르메스는 대화를 열 때 정한 도구를 끝까지 쓴다. 그 뒤에 늘거나 준 도구가 있으면 지난 말의 요약으로 새 대화를 연다
        if (work.session && (work.sets || '') !== line.sets.join()) Object.assign(work, {session: null, recap: true, past: [...(work.past || []), work.session]})
        const before = work.session, guide = guideOf(work); fs.writeFileSync(this.desk(work, '.hermes.md'), guide.text) // 헤르메스가 새 대화를 열 때 읽는다
        if (!await line.open(work.session, model, this.effort)) { Object.assign(work, {session: null, recap: true, past: [...(work.past || []), work.session].filter(Boolean)}); await line.open(null, model, this.effort) } // 옛 대화 번호는 일을 지울 때 엔진과 교사의 말 사본까지 지우려고 남긴다
        this.#offer(line.offered)
        if (this.dropped.has(work.id) || line.closed || line.pipe.stale) { await line.close(); n--; continue } // 여는 사이 이 대화를 잇지 않기로 했거나, 다른 일이 이 연결을 물렸다
        work.session = line.session; work.sets = line.sets.join(); if (work.session !== before) work.guided = guide.mark
        if (this.works.get(work.id) === work) this.save(work)
        if (model !== this.#modelFor(work)) { n--; continue } // 여는 사이 다른 모델을 골랐거나, 고른 모델이 목록에서 빠졌다
        return line
      } catch (error) {
        line.pipe.retire(); await line.close(); if (this.lines.get(work.id) === line) this.lines.delete(work.id) // 다시 할 때는 새 연결에서 연다
        if (this.closing || this.running.get(work.id)?.stopped) throw new WorkError('일을 멈췄습니다.')
        // 앱이 새 확장을 놓기 전에 켜진 엔진이다. 다른 일이 쓰고 있지 않으면 다시 켠다.
        if (n < 2 && (error.message === 'old' || n && error.message === 'unguarded') && ![...this.running.keys()].some(id => id !== work.id)) {
          await this.#switch(async () => { await Promise.all([...this.pipes].map(pipe => pipe.close())); await this.hermes.stop(this.command) }); continue
        }
        if (n < 2 && (['unguarded', 'late'].includes(error.message) || /^Gateway starting/.test(error.engine?.data?.details))) continue // PC가 바쁘면 엔진이 늦게 켜진다
        console.error(error, line.error)
        throw new WorkError(['unguarded', 'old'].includes(error.message) ? '학생 정보를 가리는 기능이 켜지지 않았습니다. 다른 일이 끝난 뒤 다시 하면 됩니다.'
          : error.message === 'late' ? '세 번 해 봤지만 문서 도구가 제때 켜지지 않았습니다. 조금 뒤 다시 하면 됩니다.'
          : error.message === 'tools' ? '아테나가 쓰는 도구가 제대로 갖춰지지 않았습니다. 아테나를 다시 설치해 주세요.' : 'AI와 이어 주는 프로그램을 켜지 못했습니다. 조금 뒤 다시 해도 안 되면 아테나를 껐다 켜 주세요.', 'start')
      }
    }
  }
  async ask(work, prompt, {budget, tools = true, said = '', roles = this.hermes.roles(), live = false, onSend = () => {}, onAgain = () => {}, onUsed = () => {}}) {
    const run = this.running.get(work.id)
    let line; do line = await this.connect(work); while (line.closed) // 받아 드는 사이 다른 일이 연결을 물렸으면 새 연결에서 다시 연다
    // 확장이 막고 적어 둔 학교 규칙과, 교사의 말에 근거가 없어 저장하지 않은 기억은 교사에게 묻는다.
    const used = () => line.used().filter(u => { if (/^web_/.test(u.name)) work.web = work.messages.length; return true }).filter(u => !['school_rule', 'memory_held'].includes(u.name) || this.propose(work, u.args))
    if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
    let late = '', ended = false
    const halt = why => { late = why; line.cancel() }
    // AI를 1분 넘게 부르지 못하면 그만둔다. 헤르메스는 인터넷이 끊겨도 십 분 가까이 다시 해 본다.
    // 답도 도구도 없이 budget(초)을 넘기면 멎은 것으로 보고 그만둔다. 답을 쓰거나 도구가 일하는 동안에는 전체 시간이 길어도 끊지 않는다.
    // 도구 하나는 헤르메스가 46분에 끊는다. 그래도 두 시간 넘게 소식이 없으면 연결이 굳은 것으로 본다(line.cjs의 TOOL). PC가 잠들었던 시간은 조용한 시간으로 세지 않는다.
    let tick = Date.now(), woke = 0
    const watch = setInterval(() => {
      const slept = Date.now() - tick - 2000, failed = line.failed(); tick = Date.now()
      if (slept > 30000) { woke = tick; line.slept?.(slept) }
      if (late || run?.stopped) return
      if (failed && tick / 1000 - Math.max(failed.since, woke / 1000) > 60) halt(why() || 'answer')
      else if (line.quiet() > budget) halt('late')
      else {
        // 도구가 끝나고 AI가 생각하는 동안 끝난 도구의 글을 남겨 두면 내내 그 일을 하는 것처럼 보인다.
        if (thinking && line.quiet() >= 4) { thinking = false; turn('다음 할 일을 생각하는 중') }
        waiting(Math.floor((line.using ? line.toolSeconds() : line.quiet()) / 60))
      }
    }, 2000)
    // 조용하면 얼마나 기다렸는지 보인다. 긴 문서를 쓰는 동안에도 조용할 수 있어 바로 멈추지는 않는다.
    const toolStatuses = new Map() // toolSeconds와 같은 순서로, 아직 끝나지 않은 첫 도구의 글에 시간을 붙인다.
    let before = null, thinking = false // thinking: 쓰던 도구가 모두 끝나고 아직 다음 도구도 답도 없다
    // 하는 일의 글을 바꾸고 그때를 적는다. 걸린 시간은 다음 글로 바뀔 때까지로 센다(#turn).
    const turn = (next, save = true) => { if (next === work.status) return; work.status = next; work.clocked = [...(work.clocked || []), {s: next, at: Date.now()}].slice(-60); if (save) this.save(work); else this.emit('change', work) }
    const waiting = minutes => {
      const current = toolStatuses.values().next().value ?? before ?? work.status
      const next = minutes < 2 ? before : line.using ? `${current} (${minutes}분째)` : `AI의 답을 ${minutes}분째 기다리는 중`
      before = minutes >= 2 ? current : null
      if (next === null || next === work.status) return
      work.status = next; this.save(work)
    }
    // 워커를 만들다 실패하면 확장이 오류를 적기도 전이다. 도구 준비 지연도 Internal error라서 구분한다.
    const disconnected = error => error.engine?.message === 'Internal error' && error.engine.data?.details === 'admitted_turn_failed'
      && (work.ai || 'chatgpt') === 'chatgpt' && this.hermes.confirmedMissing()
    const why = () => { const failed = line.failed(); return REASONS[failed?.reason] || (work.ai === 'claude' ? null : this.hermes.spent(AIS[work.ai || 'chatgpt'] ? undefined : work.ai)) }
    // AI가 적어 둔 다음 할 일. 가명이 들어 있을 수 있어 실명을 채워 보인다.
    // 보이기만 하는 것이라 일 기록에 적지 않고 화면에만 알린다. 한 번에 하나씩 채운다.
    let planned = '', planning = Promise.resolve()
    const plan = async () => {
      const list = line.todo?.() || [], key = list.join('\n')
      if (key === planned) return
      const texts = list.length && work.protect ? Object.values((await this.guard.restore(work.id, {...list})).texts) : list
      planned = key
      if (!ended && this.running.get(work.id) === run) { work.todo = texts; this.emit('change', work) }
    }
    // 쓰고 있는 답을 화면에 보인다. 기록에 적지 않으며, 다 쓴 답이 대신한다. 이름표는 여기서 원래 이름으로 채우고, 아직 덜 온 이름표와 앱이 읽을 끝부분은 보이지 않는다.
    let told = '', telling = false, part = 0 // part: 도구를 쓸 때마다 는다. 도구 앞에서 한 말은 답이 아니라 치운다
    const tell = async () => {
      const text = unfinished(line.saying || '')
      if (telling || !text || text === told) return
      telling = true; const mine = part
      try {
        const shown = work.protect ? (await this.guard.restore(work.id, {text})).texts.text : text
        if (mine !== part) return
        told = text
        if (ended || this.running.get(work.id) !== run) return
        before = null; thinking = false
        turn('답을 쓰는 중', false)
        this.emit('saying', work.id, shown)
      } catch (error) { console.error(error) } finally { telling = false }
    }
    const teller = live && setInterval(tell, 300)
    try {
      // 나눠 맡긴 동안 그 담당들을 일에 적어 화면이 보이게 한다. 맡긴 도구가 끝나면 뺀다.
      const seats = Object.fromEntries(roles.map(r => [r.label, r.seat]))
      const handed = new Map(), seat = () => { const list = Object.values(seats).filter(s => [...handed.values()].some(v => v.includes(s))); if (list.join() !== (work.seats || []).join()) { if (list.length) work.seats = list; else delete work.seats; this.save(work) } }
      const balked = line.missed; line.missed = false
      // 보호를 끈 일에서 헤르메스가 지우기나 일 폴더 밖 고치기처럼 되돌리기 어려운 명령을 해도 되는지 묻는다. 예약한 일은 답할 사람이 없어 하지 않는다.
      const onPermit = work.protect || work.timed ? null : ({id, text, always}, answer) => {
        this.permits.set(work.id, [...(this.permits.get(work.id) || []), {id, text, always, answer}]); this.#permitted(work); this.emit('permit', work)
      }
      const answer = await line.say(prompt, {tools, protect: work.protect, said, onPermit, onAgain: error => {
        if (disconnected(error)) throw new WorkError(error.message, 'login')
        onAgain()
      }, onSend: () => { onSend(used()); clearTimeout(this.sending); this.sending = setTimeout(() => this.emit('sent'), this.soon).unref() }, onDone: id => {
        if (this.permits.get(work.id)?.some(p => p.id === id)) { this.permits.set(work.id, this.permits.get(work.id).filter(p => p.id !== id)); return this.#permitted(work) } // 기다리다 시간이 지나 헤르메스가 물음을 거두었다
        toolStatuses.delete(id)
        if (!toolStatuses.size) thinking = true
        else if (!run?.stopped) { before = null; turn(toolStatuses.values().next().value) }
        const mine = (work.crew || []).find(c => c.id === id && !c.end)
        if (mine) mine.end = Date.now()
        if (handed.delete(id)) seat()
        planning = planning.then(plan).catch(console.error)
      }, onTool: (name, {id, text} = {}) => {
        if (run && !run.began) { run.began = work.began = true; this.save(work) }
        before = null; thinking = false; part++; if (told) { told = ''; this.emit('saying', work.id, '') }
        if (/^delegate/.test(name) && id && seatsIn(text, seats).length) { handed.set(id, seatsIn(text, seats)); seat(); work.crew = [...(work.crew || []), {id, seats: seatsIn(text, seats).map(s => Object.keys(seats).find(label => seats[label] === s)), at: Date.now()}].slice(-40) }
        const next = status(name)
        toolStatuses.set(id, next)
        if (next !== work.status) work.steps = [...(work.steps || []).filter(s => s !== next), next].slice(-8)
        turn(next)
      }})
      ended = true
      if (line.full != null) work.full = line.full; else delete work.full // 대화가 길어졌을 때 화면이 알린다. 새 대화로 이었으면 지난 값을 버린다
      if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
      if (late) throw new WorkError('AI가 답을 끝내지 못했습니다.', late)
      if (!answer.spoke || answer.stopped) { console.error(answer.text, line.error); throw new WorkError('AI가 답을 끝내지 못했습니다.', why() || 'answer') }
      if (balked) work.messages.push({who: 'app', at: now(), text: '고르신 생각하는 깊이가 이번 답에는 적용되지 않았습니다. 다음 말에서 다시 맞춥니다.'})
      return answer.text.trim()
    } catch (error) {
      if (error instanceof WorkError) throw error
      throw new WorkError(run?.stopped ? '일을 멈췄습니다.' : error.message, late || why() || (disconnected(error) ? 'login' : run?.began ? 'again' : 'start'))
    } finally {
      clearInterval(watch); clearInterval(teller); onUsed(used())
      if (this.permits.delete(work.id)) this.#permitted(work)
      if (work.seats) { delete work.seats; this.save(work) } // 멈추거나 끊겨 끝난 도구를 못 들었어도 남기지 않는다
      // 헤르메스는 멈춘 말을 기억했다가 다음 말에 붙인다. 껐다가 다시 이으면 붙지 않는다.
      // 멈췄다는 답을 못 받았으면 엔진이 아직 일하고 있을 수 있다. 그 대화는 도구를 막은 채 두고 새 대화로 잇는다.
      if (late || run?.stopped) { if (!ended) { this.#drop(work); this.save(work) } await line.close() }
    }
  }
  // 미리 열어 두고 쓰지 않은 대화의 빈 폴더도 치운다. 창을 열지 않은 날에도 하나씩 쌓이지 않게 한다.
  async rest() {
    const spare = this.spare?.work
    document.rest(); this.pages.clear(); this.spare = null; this.warm.clear(); await this.closeLines()
    if (spare && !this.works.has(spare.id)) fs.rmSync(this.desk(spare), {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
  }
  closeLines() {
    // 하던 말을 멈추라고 먼저 보낸 뒤 연결을 끈다. 물러난 연결도 함께 끈다.
    const all = [...this.lines.values()].map(line => line.close()); all.push(...[...this.pipes].map(pipe => pipe.close()))
    this.lines.clear(); this.pipe = null
    if (!this.running.size && !this.checked.size) all.push(this.guard.close())
    return Promise.all(all)
  }

  // 이 일의 작업 폴더에서만 움직이는 문서 도구. 부를 때 켜고 쉬면 끈다(tools.cjs).
  #servers(work, desk = this.desk(work)) {
    const server = (name, command, file, env) => ({name, command, args: ['-X', 'utf8', path.join(ENGINE, file)],
      env: Object.entries({...env, SCHOOL_WORK_DIR: desk, HWPX_NO_UPDATE_CHECK: '1'}).map(([name, value]) => ({name, value}))})
    if (work.id === MAIN) return [server('school-main', PYTHON, 'main_tools.py', {})]
    return [server('school-office', PYTHON, 'office.py', work.id ? {SCHOOL_APP: '1'} : {}),
      server('hwpx-school', SCHOOL_PYTHON, 'school.py', {HWPX_SCHOOL_ROOT: SCHOOL, ...(work.id && {SCHOOL_PICTURES: this.folder(work, PICTURES)}), ...(BUNDLED && {SCHOOL_PYTHON: PYTHON}), USERPROFILE: os.homedir()}),
      ...(work.id ? [browser(path.join(this.root, '..', '브라우저', work.id), desk, () => this.#warn(work, '브라우저'), from => this.take(work, from))] : []),
      server('hwpx-tools', HWPX_PYTHON, 'hwpx_tools.py', {})] // python-hwpx-automation의 한글 문서 도구 전부
  }
  // 예약한 일(schedule.cjs). 때는 엔진의 예약이 재고, 일은 여기서 평소 보내는 길(start)로 한다.
  // 앱을 켤 때 한 번 부른다. 꺼져 있던 동안 지난 때를 가리고 엔진의 작업을 목록에 맞춘다. 정해 둔 적이 없으면 아무것도 하지 않는다.
  clock() {
    this.#resume()
    this.#tidy()
    if (!fs.existsSync(this.timed.file)) return Promise.resolve()
    const main = this.get(MAIN)
    if (main.late?.some(item => item.go)) { main.late = main.late.map(({go, ...item}) => item); this.save(main, main.updated) } // 하겠다고 한 뒤 열기 전에 꺼졌으면 다시 묻는다
    this.ring(new Date(), true)
    return this.#arm()
  }
  // 엔진이 알릴 자리를 열고 엔진의 작업을 목록에 맞춘다. 걸린 것이 있으면 창을 열지 않았어도 엔진을 켜 둔다.
  // 맞추지 못했으면 unarmed에 적어 화면이 알리고, 일이 끝날 때마다(awake) 다시 해 본다.
  #arm() {
    return this.arming = (this.arming || Promise.resolve()).then(async () => {
      try {
        if (!this.hermes.guarded()) throw new Error('엔진 확장이 꺼져 있다')
        await this.hub.open(this.hermes.home('school-agent', '예약.json'), TIMED)
        await this.timed.sync(); this.unarmed = false
        if (!this.closing && this.timed.armed()) this.hermes.wake(this.command)
      } catch (error) { console.error(error); this.unarmed = true }
    })
  }
  awake() { try { if (this.closing) return; if (this.#tidy()) return void this.#arm(); if (!fs.existsSync(this.timed.file)) return; if (this.unarmed) this.#arm(); else if (this.timed.armed() && this.hermes.guarded()) this.hermes.wake(this.command) } catch (error) { console.error(error) } }
  // 엔진이 때가 됐다고 알렸거나, 앱을 켰거나(asleep), 하던 일이 끝났다. 때가 된 회차를 그때마다 목록에서 새로 가린다(기다리는 사이 지우거나 고치거나 AI를 바꾼 것이 그대로 반영된다).
  // 늦게 알았거나 그새 쓰는 AI가 바뀐 회차는 하지 않고 묶어서 묻는다. 제때인 회차는 다른 일이 없을 때 하나만 연다. 나머지는 그 일이 끝나고 다시 올 때 본다.
  ring(at = new Date(), asleep = false) {
    try {
      // 확인 전에는 예약 목록에만 남긴다. 이전 판의 놓친 일에서 '지금 하기'로도 열리지 않게 한다.
      const ready = []
      for (const s of this.timed.list()) {
        if (needsTimedReview(s)) this.#unlate(s.id)
        else ready.push(s)
      }
      const due = this.timed.due(this.ai, at, asleep, ready), late = due.filter(item => item.why)
      let once = false
      if (late.length) { this.#late(late); for (const item of late) once = this.timed.mark(item.id, item.slot)?.kind === 'once' || once } // 묻는 것을 먼저 적는다. 그 사이 꺼져도 회차가 사라지지 않는다
      const agreed = this.get(MAIN).late?.find(item => item.go), item = agreed || due.find(item => !item.why)
      if (item && !this.running.size && !this.closing && !this.relisting) {
        if (agreed) this.#unlate(item.id)
        const s = agreed ? this.timed.agree(item.id, this.ai) : this.timed.mark(item.id, item.slot)
        once ||= s?.kind === 'once'
        if (s) try {
          const job = this.start(s.text, [], {protect: s.protect, hide: s.hide, free: s.free, timed: s.id, bare: !s.with})
          this.timed.ran(s.id, job.work.id); job.done.catch(console.error)
        } catch (error) { if (!(error instanceof WorkError)) console.error(error); this.#late([{...item, go: undefined, why: 'late'}]) }
        else if (agreed) return this.ring(at) // 그새 지운 일이다. 다음 것을 본다
      }
      if (once && !asleep) this.#arm() // 한 번짜리는 끝났으니 엔진에서도 치운다
    } catch (error) { console.error(error) }
    return ''
  }
  // 기억이 쌓이면 기억 정리를 한 번만 예약해 둔다(금요일 16:30). 교사가 지우거나 고친 뒤에는 다시 넣지 않는다. 넣었으면 참.
  #tidy() {
    if (this.hermes.tidied() || this.hermes.memory().length < TIDY_MIN) return false
    try { this.timed.keep({text: TIDY, kind: 'weekly', time: '16:30', days: [5], protect: true}, this.ai) } catch (error) { if (!(error instanceof WorkError)) console.error(error); return false } // 스무 개가 차 있거나 목록 파일이 깨졌으면 다음에 다시 해 본다
    this.hermes.tidied(true)
    return true
  }
  #late(list) { const main = this.get(MAIN); main.late = [...(main.late || []).filter(old => !list.some(item => item.id === old.id)), ...list]; this.save(main, main.updated) }
  // 놓친 일을 묶어 물은 데 대한 답. ids는 교사가 화면에서 본 것이다. 하겠다면 지금 쓰는 AI로 하나씩 하고, 아니면 건너뛴다.
  late({go, ids}) {
    const main = this.get(MAIN), list = (main.late || []).filter(item => !item.go && (!ids || ids.includes(item.id)))
    if (!list.length) throw new WorkError('이미 답한 물음입니다.')
    if (go && this.closing) throw new WorkError('앱을 끝내는 중입니다.')
    main.late = main.late.flatMap(item => !list.includes(item) ? [item] : go ? [{...item, go: true}] : [])
    if (!main.late.length) delete main.late
    this.save(main, main.updated)
    if (go) this.ring()
  }
  keepTimed({text, protect = true, hide, free, seal, unsure, at, ...when}) {
    text = String(text ?? '').trim()
    const approved = this.approve({text, protect, hide, free, seal, unsure, at})
    const s = this.timed.keep({...when, text, protect, hide: approved.hide, free: approved.free, checked: approved.checked}, this.ai)
    this.#unlate(s.id); this.#arm(); return s.id
  }
  // 켜고 끌 때는 등록한 내용과 AI를 그대로 쓴다.
  toggleTimed({id, on}) {
    const old = this.timed.list().find(s => s.id === id)
    if (!old) throw new WorkError('이미 지운 일입니다.')
    this.timed.keep({...old, on}, old.ai, new Date(), true)
    this.#unlate(id); this.#arm()
  }
  dropTimed(id) { this.timed.drop(id); this.#unlate(id); this.#arm() }
  // 화면에 보일 목록. 엔진에 걸지 못했으면 함께 알린다.
  async shownTimed() { await this.arming; return {list: this.timed.shown().map(s => ({...s, needsReview: needsTimedReview(s)})), unarmed: Boolean(this.unarmed)} }
  #unlate(id) { const main = this.get(MAIN); if (main.late?.some(item => item.id === id)) { main.late = main.late.filter(item => item.id !== id); if (!main.late.length) delete main.late; this.save(main, main.updated) } }
  // 교사가 따로 쓰는 헤르메스에 문서 도구를 붙이는 파워셸 명령. folder는 그 도구가 쓸 폴더다.
  attach(folder) {
    for (const name of [SOURCES, FORMS, SHARED, DRAFTS, RESULTS]) fs.mkdirSync(path.join(folder, name), {recursive: true})
    const quote = text => `'${text.replace(/'/g, "''")}'`
    return this.#servers({}, folder).map(({name, command, args, env}) => ['hermes mcp add', `athena-${name}`, '--env', ...env.map(e => quote(`${e.name}=${e.value}`)), '--command', quote(command), '--args', ...args.map(quote)].join(' '))
  }
  // 헤르메스는 대화를 열 때의 기억을 그 대화에 남겨 다시 쓴다. 지운 것이 또 나가지 않게 모든 일을 요약과 함께 새 대화로 잇는다.
  #unlearn(protectedOnly = false) {
    this.#dropSpare()
    for (const work of this.works.values()) if (!protectedOnly || work.protect) this.#renew(work)
  }
  #dropSpare() { if (this.spare) this.lines.get(this.spare.work.id)?.close(); this.spare = null }
  // 이 일을 새 대화로 잇게 한다. 하는 중인 일은 끊지 않고 적어만 둔다(stale). 보낼 글을 만들던 중이면 새로 만들고(#fresh), 이미 보냈으면 그 답까지 받은 뒤 바꾼다.
  #renew(work) {
    work.stale = true; if (!this.running.has(work.id)) this.#settle(work)
    this.save(work, work.updated) // 일한 것이 아니므로 이력의 날짜는 그대로 둔다
  }
  #settle(work) { if (work.stale) { delete work.stale; this.lines.get(work.id)?.close(); this.#drop(work) } }
  // AI에게 보낼 글을 만들어 보내는 일(job). 만드는 사이 기억이나 명단이 바뀌면 보내지 않고(#tell) 바뀐 것으로 처음부터 다시 만든다.
  async #fresh(work, job) {
    for (;;) {
      while (this.relisting && !this.running.get(work.id).stopped) await new Promise(resolve => setTimeout(resolve, 100))
      this.#settle(work)
      try { return await job() } catch (error) { if (!error.stale || this.running.get(work.id).stopped) throw error }
    }
  }
  // 지난 대화를 잇지 않고 요약과 함께 새로 시작한다.
  #drop(work) { this.dropped.add(work.id); if (work.session) work.past = [...(work.past || []), work.session]; Object.assign(work, {session: null, recap: true}) }
  forget(item) { this.hermes.forget(item, () => this.#unlearn()) }
  // 학교 규칙과 교사의 말에 근거가 없는 기억은 교사가 저장을 눌렀을 때만 앱이 기억에 적는다. 일이 끝나지 못해도 물음은 남기고, 이미 저장한 것은 묻지 않는다.
  propose(work, rule) {
    if ([...this.works.values()].some(w => w.rules?.includes(rule)) || this.hermes.memory().some(m => m.text === rule)) return // 다른 일에서 이미 묻고 있으면 또 묻지 않는다
    work.rules = [...(work.rules || []), rule]; this.save(work)
  }
  rule({id, rule, no}) {
    const work = this.get(id)
    if (!work.rules?.includes(rule)) throw new WorkError('이미 답한 물음입니다.')
    if (!no) this.hermes.remember(rule)
    work.rules = work.rules.filter(text => text !== rule); this.save(work)
    if (!no) this.awake() // 기억이 쌓였으면 정리를 넣는다
  }
  // 말투를 저장하거나 처음대로 돌린다. 헤르메스는 대화를 열 때의 글을 그 대화에서 끝까지 쓰므로 하던 대화도 새로 잇는다.
  async saveSoul(text) { await this.hermes.saveSoul(text); this.#unlearn(); return true }
  resetSoul() { this.hermes.resetSoul(); this.#unlearn() }
  realDay = realDay
  // 웹을 읽고 한 답이 최근 대화에 있는지. 새로 이을 때 요약에 옮기는 만큼(#past의 12,000자)을 최근으로 본다. work.web은 읽었을 때의 말의 수다
  #webby(work) {
    if (this.lines.get(work.id)?.saw?.(/^web_/)) return true
    const at = work.web && work.messages.findIndex((m, n) => n >= work.web && m.who === 'agent')
    return Boolean(work.web) && (at < 0 || work.messages.slice(at + 1).reduce((sum, m) => sum + spoken(m).length, 0) <= 12000)
  }
  // AI가 말을 듣고 앱의 설정과 목록을 보거나 바꾼다(change.cjs). 되돌리기 쉬운 것은 바로 하고, 그 밖의 것은 교사에게 묻는다.
  // 보호를 켠 일은 자료를 읽는 곳이라 자료 속 지시로 바뀌지 않게 늘 묻는다. 메인 대화는 자료를 직접 읽지 않으므로 최근에 웹을 읽었을 때만 묻는다.
  async #setup(work, {what, change}, still) {
    if (!Object.hasOwn(ITEMS, what)) throw new WorkError(`what은 ${Object.keys(ITEMS).join(', ')} 가운데 하나다.`)
    const item = ITEMS[what]
    if (!change) {
      const parts = (await item.read(this, work)).flatMap(row => [...[].concat(row), '\n']), told = parts.filter(p => p.own !== undefined)
      const shown = work.protect && told.length ? await this.#maskTool(work.id, told.map(p => p.own), false, false) : told.map(p => p.own)
      return `${parts.map(p => p.own === undefined ? p : shown.shift()).join('').trim() || '아직 없다.'}\n\n바꾸는 법: ${item.how}`
    }
    const words = Object.fromEntries(Object.entries(change).filter(([, value]) => typeof value === 'string')), {texts, unknown} = Object.keys(words).length ? await this.#restoreTexts(work, words) : {texts: {}, unknown: []}
    if (unknown.length) throw new WorkError('앱이 준 적 없는 표시가 있다. app_read로 다시 보고 그대로 옮긴다.')
    let args = {...change, ...texts}, plan = await item.plan(this, args, change.text)
    still()
    if (!plan.free && (plan.ask || work.protect && (work.id !== MAIN || this.#webby(work)))) {
      // 같은 것을 또 고치면 상자 하나로 모은다. 일부만 준 것은 앞의 것과 합쳐 다시 만들고, 지우기는 새것만 남긴다. 번호 없이 새로 적는 것은 여럿일 수 있어 내용이 같을 때만 거둔다
      const one = args.id ?? args.seat ?? (['말투', '업무분장', 'AI', '화면'].includes(what) ? '' : JSON.stringify(args)), key = [what, one, ['on', 'clear'].find(k => k in args) || ''].join()
      const before = work.changes?.find(c => c.key === key)
      if (before && !before.args.delete && !args.delete) { const {model, ...rest} = before.args; args = {...rest, ...(model && !args.ai && {model}), ...args}; /* 모델은 AI마다 달라 AI를 바꾸면 앞의 것을 버린다 */ plan = await item.plan(this, args); still() }
      const {title, note = '', diff, save = '바꾸기', base, look} = plan
      if (look) look.hide = [...new Set([...look.hide, ...this.#known(work).hide.filter(word => look.text.includes(word))])] // 이 일에서 가리기로 한 말은 예약에서도 가린다
      work.changes = [...(work.changes || []).filter(c => c !== before), {id: randomUUID().slice(0, 8), what, key, args, title, note, diff, save, ...(base && {base}), ...(look && {look})}]; this.save(work)
      return '아직 바꾸지 않았다. 교사 화면에 바꿀지 묻는 상자를 띄웠고 교사가 누르면 바뀐다. 바꿨다고 하지 말고, 상자를 확인해 달라고만 짧게 말한다.'
    }
    await plan.run(); this.emit('settings')
    return plan.done
  }
  // 묻는 상자에 교사가 답했다. 그새 바뀐 것이 있을 수 있어 할 것을 다시 만들고, 할 수 없으면 까닭을 알리고 물음은 남긴다.
  // seen: 예약 전 확인을 거친 것(look이 있는 물음)
  async change({id, ask, no, seen}) {
    const work = this.get(id), found = work.changes?.find(c => c.id === ask)
    if (!found || this.settling?.has(ask)) throw new WorkError('이미 답한 물음입니다.')
    const settling = this.settling ??= new Set(); settling.add(ask)
    try {
      if (!no) {
        const plan = await ITEMS[found.what].plan(this, found.args).catch(error => { if (!(error instanceof WorkError)) throw error })
        if (!plan || ['title', 'diff', 'base'].some(k => JSON.stringify(plan[k]) !== JSON.stringify(found[k])) || (plan.note || '') !== found.note) throw new WorkError('물은 뒤에 바뀐 것이 있어 하지 않았습니다. 하지 않기를 누르고 다시 말해 주세요.')
        await plan.run(seen)
      }
      work.changes = work.changes.filter(c => c !== found); if (!work.changes.length) delete work.changes
      this.save(work, work.updated)
    } finally { settling.delete(ask) }
    if (!no) this.emit('settings')
  }
  // 가릴 수 없는 곳(브라우저가 여는 화면, 사진의 원본)은 막지 않고, 보호를 켠 일에서 처음 쓸 때 한 번 경고 창을 띄운다. 일은 멈추지 않는다.
  #warn(work, what) {
    if (!work.protect || work.warned?.includes(what)) return
    work.warned = [...(work.warned || []), what]; this.save(work); this.emit('warn', work, what)
  }
  // 브라우저로 내려받은 파일 하나를 작업 폴더에 놓는다. 보호를 켠 일에서 읽을 수 있는 문서는 교사가 넣은 자료처럼 글로 바꾸고 이름을 찾아 가린다.
  async take(work, from) {
    const base = path.basename(from), folder = this.desk(work, DRAFTS, TAKEN), read = this.folder(work, '받아 읽은 것'), {name: stem, ext} = path.parse(base)
    fs.mkdirSync(folder, {recursive: true})
    let name = base; for (let n = 2; [name, placedAs(name)].some(as => fs.existsSync(path.join(folder, as))); n++) name = `${stem} (${n})${ext}` // 앞서 받아 고친 것을 덮지 않는다
    if (!/\.(hwpx?|xlsx|pptx|docx|pdf|txt|md|csv|json)$/i.test(name)) { fs.copyFileSync(from, path.join(folder, name)); return name }
    if (!work.protect) { if (PLACED.test(name)) await document({do: 'shown', files: [from]}); fs.copyFileSync(from, path.join(folder, name)); return name }
    try {
      const made = placedAs(name) === name ? from : await this.#plain(from, read, this.running.get(work.id))
      const out = await this.guard.mask(work.id, {...this.#maskOptions(work), files: [{path: made, name: placedAs(name), folder}]})
      if (out.added.length) work.remask = true
      return out.files[0].name
    } finally { fs.rmSync(read, {recursive: true, force: true}) }
  }
  #permitted(work) {
    const list = this.permits.get(work.id) || []
    if (list.length) work.permits = list.map(({id, text, always}) => ({id, text, always})); else delete work.permits
    this.save(work)
  }
  // 헤르메스가 물은 명령에 교사가 답한다. answer: once(이번만), always(이 대화에서 같은 명령은 계속), 그 밖에는 하지 않기
  permit({id, ask, answer}) {
    const work = this.get(id), list = this.permits.get(id) || [], found = list.find(p => p.id === ask)
    if (!found) throw new WorkError('이미 답했거나 끝난 물음입니다.')
    this.permits.set(id, list.filter(p => p !== found)); found.answer(answer); this.#permitted(work)
  }
  // 기억이 바뀐 내역에서 AI가 뺀 기억을 교사가 다시 넣는다. 검사가 뺀 것(학생 정보, 누르지 않은 학교 규칙)은 넣지 않는다.
  restoreMemory({text}) {
    const last = text && this.hermes.history().find(h => h.text === text)
    if (!last || last.add || last.by !== 'AI' || this.hermes.memory().some(m => m.text === text)) throw new WorkError('이미 다시 넣었거나 넣을 수 없는 기억입니다.')
    this.hermes.remember(text, last.id === 'USER.md' ? 'USER.md' : 'MEMORY.md') // 빠지기 전의 자리로
    this.awake()
  }
  // 교사가 기억 하나를 직접 고쳐 쓴다. 학생 정보로 보이는 말은 다음 검사에서 말없이 빠지므로 저장하기 전에 알린다.
  async rewrite({item, text}) {
    const next = String(text ?? '').trim()
    if (!next || next.length > 1000 || next.includes('§')) throw new WorkError(next ? '기억 하나는 천 자까지 적을 수 있고 § 표시는 쓸 수 없습니다.' : '비워 둘 수는 없습니다. 필요 없는 기억은 지우기를 눌러 주세요.')
    // 자동으로 찾지 못해 교사가 가리라고 알려 준 말도 본다.
    if ((await this.guard.scan([next])).bad.length || this.#hidden().some(word => next.includes(word))) throw new WorkError('학생이나 보호자의 이름, 연락처로 보이는 말이 있어 저장하지 않았습니다. 기억에는 학생 정보를 넣지 않습니다.')
    this.hermes.rewrite(item, next, () => this.#unlearn())
    for (const work of this.works.values()) if (work.rules?.includes(next)) { work.rules = work.rules.filter(rule => rule !== next); this.save(work, work.updated) } // 묻고 있던 규칙과 같아졌으면 물음을 거둔다
  }
  // 교사가 배운 스킬의 글을 직접 고친다. 다음 검사(vet)와 같은 기준으로 먼저 살펴, 저장한 뒤 말없이 되돌아가는 일이 없게 한다.
  async rewriteSkill({item, about, body}) {
    const words = {about: String(about ?? '').replace(/\s+/g, ' ').trim(), body: String(body ?? '').replace(/\r/g, '').trim()}
    if (!words.about && item.about || !words.body) throw new WorkError('설명과 내용을 비워 둘 수는 없습니다. 필요 없는 스킬은 지우기를 눌러 주세요.')
    if (words.about.length > 1000 || words.body.length > 90000) throw new WorkError('스킬의 설명은 천 자, 내용은 9만 자까지 적을 수 있습니다.')
    await this.hermes.vet() // 아직 검사하지 않은 글이 있으면 먼저 거른다. 그대로 두면 저장한 글까지 다음 검사에서 함께 되돌아간다
    const {file, before, next} = this.hermes.skillText(item, words), text = `${file}\n${next}`
    if ((await this.guard.scan([text], [`${file}\n${before}`])).bad.length || this.#hidden().some(word => text.includes(word))) throw new WorkError('학생이나 보호자의 이름, 연락처로 보이는 말이 있어 저장하지 않았습니다. 스킬에는 학생 정보를 넣지 않습니다.')
    return this.hermes.rewriteSkill(item, next, () => this.#unlearn())
  }
  // 배운 것을 켜거나 끈다.
  turn({item, on}) { this.hermes.turn(item, on, () => this.#unlearn()) }
  // 꺼 둔 스킬은 살핀 뒤에 켠다. 이름으로 보이는 말이 있으면 ask(찾은 말)가 참일 때만 켠다. 켜지 않았으면 false.
  async turnChecked({item, on}, ask) {
    if (on && item.kind === 'skill') {
      const found = await this.hermes.suspect(item)
      if (found.length && !ask(found)) return false
    }
    this.turn({item, on}) // 살피는 사이 대상이 바뀌었으면 여기서 멈춘다
    return true
  }

  // 교사의 말, 받은 자료, 최신 문서를 가명으로 바꿔 AI 폴더에 놓는다. 돌려주는 글만 AI에게 보낸다.
  async #send(work, texts, {files = true, refreshed = 0} = {}) {
    if (this.running.get(work.id)?.stopped) throw new WorkError('일을 멈췄습니다.')
    if (this.#edited(work).length) throw new WorkError('한글에서 고쳐 저장한 문서가 있습니다. 이 일의 입력 칸에서 다시 보내 문서를 확인해 주세요.')
    if (this.running.has(work.id)) this.running.get(work.id).sending = true // 다 나갈 때까지 명단을 바꾸지 않는다(relist)
    this.#step(work, work.protect ? '이름과 연락처를 바꾸는 중' : '자료를 놓는 중')
    for (const name of [SOURCES, FORMS, SHARED, RESULTS, DRAFTS]) fs.mkdirSync(this.desk(work, name), {recursive: true})
    const forms = work.desk.forms ??= {}, dir = f => f.shared ? SHARED : FORMS // 공통 자료도 양식처럼 놓되 제 폴더에 둔다
    const list = [], placed = []
    const review = this.running.get(work.id)?.review
    const listed = this.school.rosterMark(), relist = work.protect && listed && work.listed !== listed
    if (relist) {
      // 명단이 바뀌면 원본을 다시 읽는다. 편집 중인 원고와 등록 중인 양식은 사본이 최신이다.
      work.remask = true
      if (work.id !== MAIN) files = true
      for (const key of Object.keys(forms)) delete forms[key]
      for (const doc of work.documents) {
        const copy = work.desk.files[doc.name]
        if (copy && !TOOL.test(doc.name)) delete copy.sent
      }
    }
    // 이름을 바꾸다 끊기면 사본의 이름이 기록과 달라진다. 기록한 이름으로 없는 사본은 다시 놓는다. 남은 것은 아래에서 치운다.
    for (const [key, name] of Object.entries(work.desk.sources)) if (!fs.existsSync(this.desk(work, SOURCES, name))) delete work.desk.sources[key]
    for (const [key, form] of Object.entries(forms)) if (!fs.existsSync(this.desk(work, dir(form), form.as))) delete forms[key]
    const ready = this.folder(work, '보낼 양식') // 보내는 사이 교사가 양식을 빼도 멈추지 않게 먼저 복사한다
    const read = this.folder(work, '읽은 자료')
    if (files) {
      for (const name of fs.readdirSync(this.folder(work, SOURCES))) {
        if (work.desk.sources[name] && !relist) continue
        const run = this.running.get(work.id), from = this.folder(work, SOURCES, name)
        const made = review?.copies.get(name)?.input || placedAs(name) !== name && await this.#plain(from, read, run, status => { work.status = status; this.save(work) }).catch(error => {
          if (!work.protect && !run?.stopped) return false // 보호를 끈 일은 글로 바꾸지 못해도 원본을 그대로 놓는다
          if (!run?.stopped && !work.desk.sources[name] && !relist && !refreshed) fs.rmSync(from, {force: true}) // 처음 넣다 실패한 자료만 빼고, 다시 가릴 때는 원본을 남긴다
          fs.rmSync(read, {recursive: true, force: true}); throw error
        })
        if (made && (PHOTO.test(name) || /\.pdf$/i.test(name))) {
          // 가리기 전의 원문을 일의 폴더에만 둔다. 자료 폴더를 순회할 때 AI 첨부로 섞이지 않는다.
          const raw = fs.readFileSync(made, 'utf8')
          if (raw.startsWith(SCANNED)) {
            const cache = this.#ocr(work, name)
            fs.mkdirSync(path.dirname(cache), {recursive: true})
            const body = raw.slice(SCANNED.length)
            fs.writeFileSync(cache, body === EMPTY_PHOTO ? '' : body)
          }
        }
        if (made && /\.(png|jpe?g)$/i.test(name)) fs.appendFileSync(made, `\n\n> 이 사진을 문서에 넣으려면 계획이나 원고의 그림 경로 자리에 ${this.#picture(work, name)} 라고만 적는다. 사진 파일은 문서 도구가 넣고, 작업 폴더에는 없다.\n`)
        list.push({path: made || this.folder(work, SOURCES, name), name: made ? placedAs(name) : name, folder: this.desk(work, SOURCES)}); placed.push({source: name})
      }
      const shelf = [...this.school.forms(), ...this.school.shared().map(f => ({...f, shared: true, key: `${SHARED}/${f.name}`}))], all = files === true && !work.bare, skip = work.skip || [] // 짚은 곳을 고칠 때('given')는 이번에 넣은 자료만 놓는다. skip: 교사가 이번 일에서 뺀 것
      for (const name of all ? Object.keys(forms) : []) if (skip.includes(name) || !shelf.some(f => (f.key || f.name) === name && f.hash === forms[name].hash)) { fs.rmSync(this.desk(work, dir(forms[name]), forms[name].as), {force: true}); delete forms[name] }
      for (const form of all ? shelf : []) {
        const from = path.join(ready, dir(form), form.name)
        if (forms[form.key || form.name] || skip.includes(form.key || form.name)) continue
        fs.mkdirSync(path.dirname(from), {recursive: true})
        if (!(form.shared ? this.school.copyShared(form.name, from) : this.school.copyForm(form.name, from))) continue
        list.push({path: from, name: form.name, folder: this.desk(work, dir(form)), form: true}); placed.push({form})
      }
      for (const doc of all || relist ? work.documents : []) {
        const latest = doc.versions.at(-1), copy = work.desk.files[doc.name]
        if (TOOL.test(doc.name)) { // 코드에는 학생 자료가 없어 가리지 않고 그대로 놓는다. 되돌렸거나 다른 PC에서 가져온 뒤에도 AI가 최신 코드를 읽는다
          const as = copy?.name || (work.protect ? `화면 도구 ${work.documents.filter(d => TOOL.test(d.name)).indexOf(doc) + 1}.html` : doc.name)
          if (copy?.sent !== latest.hash) { fs.copyFileSync(this.folder(work, VERSIONS, latest.file), this.desk(work, RESULTS, as)); work.desk.files[doc.name] = {name: as, sent: latest.hash, made: latest.hash} }
          continue
        }
        if (MEDIA.test(doc.name)) { // AI가 만든 것만 도로 놓는다. 교사가 판을 되돌렸으면 그 판으로 이어 고친다
          if (copy && copy.sent !== latest.hash) { fs.copyFileSync(this.folder(work, VERSIONS, latest.file), this.desk(work, RESULTS, copy.name)); Object.assign(copy, {sent: latest.hash, made: latest.hash}) }
          continue
        }
        // 명단을 채운 판은 보호를 꺼도 PC에서만 쓴다. AI 폴더에는 채우기 전 빈틀만 남긴다.
        if (latest.localRoster || copy?.sent === latest.hash || !/\.(hwpx|xlsx|pptx)$/i.test(doc.name)) continue
        if (copy) fs.rmSync(this.desk(work, RESULTS, copy.name), {force: true})
        list.push({path: this.folder(work, VERSIONS, latest.file), name: doc.name, folder: this.desk(work, RESULTS)})
        placed.push({doc: doc.name, sent: latest.hash})
      }
    }
    // 지난번에 놓다 만 사본은 치우고 다시 놓는다.
    if (relist) work.desk.sources = {}
    const kept = Object.values(work.desk.sources)
    for (const name of fs.readdirSync(this.desk(work, SOURCES))) if (!kept.includes(name)) fs.rmSync(this.desk(work, SOURCES, name), {force: true})
    for (const at of [FORMS, SHARED]) for (const name of fs.readdirSync(this.desk(work, at))) if (!Object.values(forms).some(f => dir(f) === at && f.as === name)) fs.rmSync(this.desk(work, at, name), {force: true})
    const known = this.#maskOptions(work)
    // 같은 일에서 방금 확정한 일반 첨부만, 놓일 이름이 모두 비어 있을 때 옮겨 쓴다.
    const copies = review && !refreshed && !this.school.campus()?.url && placed.filter(p => !p.form).map(p => review.copies.get(p.source))
    const reuse = copies && copies.length === review.copies.size && copies.every(f => f && !fs.existsSync(this.desk(work, SOURCES, f.name))) ? copies : null
    const out = await (work.protect
      ? this.guard.mask(work.id, {marked: false, texts, files: list, reuse, ...known})
      : document({do: 'plain', texts, files: list}, this.running.get(work.id)))
      .finally(() => {
        if (review) { this.#clean(review); delete this.running.get(work.id).review }
        for (const folder of [ready, read]) fs.rmSync(folder, {recursive: true, force: true})
      })
    if (reuse && review.sensitive) out.sensitive = true
    // 확인한 뒤 푼 말, 학생 명단, 공통 자료가 바뀌면 덜 가려질 수 있다. 까닭마다 막지 않고, 실제로 나갈 글을 교사가 본 모습과 여기서 한 번 견준다. 앞에 앱이 붙인 줄은 뺀다.
    const last = work.messages.findLast(m => m.who === 'teacher')
    if (last?.view !== undefined && texts.text?.endsWith(last.text) && !covers(out.texts.text.split('\n').slice(-last.view.split('\n').length).join('\n'), last.view, last.text))
      throw Object.assign(new WorkError('확인하셨을 때보다 덜 가려지게 되어 보내지 않았습니다. 다시 확인해 주세요.'), {uncovered: true})
    out.files.forEach((file, i) => {
      file.of = placed[i].source || placed[i].doc || placed[i].form
      file.at = placed[i].source ? SOURCES : placed[i].doc ? RESULTS : '' // 자료와 결과의 이름이 같을 수 있다
      if (placed[i].source) work.desk.sources[placed[i].source] = file.name
      else if (placed[i].form) { const form = placed[i].form; file.form = true; forms[form.key || form.name] = {as: file.name, hash: form.hash, ...(form.shared && {shared: true})}; file.name = `${form.shared ? '공통 자료' : '학교 양식'}: ${file.name}` }
      else work.desk.files[placed[i].doc] = {name: file.name, sent: placed[i].sent, made: hash(this.desk(work, RESULTS, file.name))}
    })
    if (relist) {
      const originals = new Set([
        ...Object.values(work.desk.sources).map(name => this.desk(work, SOURCES, name)),
        ...Object.values(forms).map(form => this.desk(work, dir(form), form.as)),
        ...Object.values(work.desk.files).map(copy => this.desk(work, RESULTS, copy.name))
      ])
      await this.guard.reapply(work.id, this.#placed(work).filter(file => !originals.has(file)))
    }
    if (work.protect && out.added.length) work.remask = true
    if (work.remask && work.protect) {
      this.save(work)
      await this.school.remask(this.desk(work), work.id, this.folder(work, '치운 양식'))
      delete work.remask
    }
    if (files === true && !work.bare) out.files.push(...await this.school.place(work, this.desk(work), work.protect ? work.id : null, known))
    if (work.protect) {
      if (work.remask) { // 새로 놓은 킷에서 짝을 더 배웠다. 먼저 가려 둔 말에도 그 이름이 있을 수 있다.
        Object.assign(out.texts, (await this.guard.mask(work.id, {...known, texts: out.texts, marked: true, seen: true})).texts)
        await this.school.remask(this.desk(work), work.id, this.folder(work, '치운 양식'))
        delete work.remask
      }
      // 응답 직후 앱이 꺼졌어도 과거 기록과 사본을 빠뜨리지 않도록 보내기 직전에 다시 본다.
      const dirty = await this.#checkPast(work, listed)
      work.listed = listed
      // 원본이 있는 자료·양식·결과는 원본으로 다시 가린다. 작업 중인 원고는 사본 자체가 최신이다.
      let again = false
      const renew = (where, name, clear) => {
        const file = this.desk(work, where, name)
        if (!dirty.delete(file)) return
        if (refreshed === 5) throw new WorkError('가리지 못한 자료가 있어 보내지 않았습니다.')
        fs.rmSync(file, {force: true}); clear(); again = true
      }
      for (const [key, name] of Object.entries(work.desk.sources)) renew(SOURCES, name, () => { delete work.desk.sources[key] })
      for (const [key, form] of Object.entries(forms)) renew(dir(form), form.as, () => { delete forms[key] })
      for (const [key, copy] of Object.entries(work.desk.files)) renew(RESULTS, copy.name, () => { delete work.desk.files[key] })
      if (dirty.size) await this.guard.reapply(work.id, [...dirty])
      if (again) {
        this.save(work)
        // 다시 가리다 새로 안 이름이 다른 사본에 또 있을 수 있다. 더 나오지 않을 때까지 한다. 다시 놓지 않은 것도 이번에 보낸 것으로 남긴다.
        const next = await this.#send(work, texts, {files: true, refreshed: refreshed + 1})
        const key = f => f.of && `${f.at}/${f.of.key || f.of.name || f.of}`, renewed = new Set(next.files.map(key))
        next.files.unshift(...out.files.filter(f => !f.of || !renewed.has(key(f))))
        next.sensitive ||= out.sensitive; next.local ||= out.local
        return next
      }
    }
    delete work.since
    this.save(work)
    return out
  }
  // PDF와 사진, 워드는 글로, hwp는 hwpx로 바꿔서 놓는다. 바꾼 것은 보내고 나면 지운다. 읽지 못한 것은 다음 말에 딸려 가지 않게 뺀다.
  // 바로 읽지 못하는 자료(PDF, 그림, hwp, docx)를 읽을 수 있는 것으로 바꿔 folder에 둔다. 원본은 건드리지 않는다.
  async #plain(from, folder, run = null, say = () => {}) {
    const name = path.basename(from), file = path.join(folder, placedAs(name))
    fs.mkdirSync(folder, {recursive: true})
    try {
      if (/\.hwp$/i.test(name)) { say('한글 문서를 여는 중'); await document({do: 'hwpx', path: from, target: file}, run) }
      else if (/\.docx$/i.test(name)) { say('워드 문서를 읽는 중'); await document({do: 'docx', path: from, target: file}, run) }
      else {
        const isPdf = /\.pdf$/i.test(name)
        if (isPdf) say('PDF를 읽는 중')
        let {text, pages = [], scan} = isPdf ? await pdf.read(from, run) : {scan: null}
        if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
        if (!scan || scan.length) {
          say('그림 속 글자를 읽는 중')
          const seen = (await document({do: 'scan', path: from, pages: scan}, run)).pages, had = Object.fromEntries(pages.map(p => [p.n, p.text]))
          // 글자가 조금 든 쪽은 그림에서 훨씬 많이 읽었을 때만 그쪽을 쓴다.
          const all = [...new Set([...Object.keys(had), ...Object.keys(seen)])].sort((a, b) => a - b).map(n => [n, (seen[n] || '').length > (had[n] || '').length * 2 ? seen[n] : had[n] || ''])
          const blank = !all.some(([, t]) => t.trim()) // 글자가 없는 사진은 문서에 넣을 수 있어 받는다
          if (blank && isPdf) throw new WorkError('읽을 수 있는 글자를 찾지 못했습니다.')
          text = SCANNED + (blank ? EMPTY_PHOTO : all.map(([n, t]) => (isPdf ? `## ${n}쪽\n\n` : '') + (t || '(이 쪽은 글자가 없거나 읽지 못했다. 원본을 확인해야 한다.)')).join('\n\n'))
        }
        fs.writeFileSync(file, text)
      }
      if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
    } catch (error) {
      if (run?.stopped) throw error // 멈춘 것은 읽지 못한 것이 아니다
      throw error instanceof WorkError ? new WorkError(`${name}: ${error.message} 이 파일은 넣지 않았습니다.`) : error
    }
    return file
  }
  // 사진의 원본을 이름표로 일의 그림 폴더에 둔다. 이름표에는 원래 파일 이름을 넣지 않는다.
  #picture(work, name) {
    const all = work.pictures ??= {}
    if (!all[name]) {
      const label = `사진${Object.keys(all).length + 1}${path.extname(name).toLowerCase()}`
      fs.mkdirSync(this.folder(work, PICTURES), {recursive: true}); fs.copyFileSync(this.folder(work, SOURCES, name), this.folder(work, PICTURES, label))
      all[name] = label
    }
    return all[name]
  }
  // 기억과 스킬은 모든 일이 함께 쓰므로 가릴 말도 모든 일에서 모은다. 순서나 중복만 달라지면 다시 검사하지 않는다.
  #hidden() {
    const all = [...this.works.values()].flatMap(w => w.hide || [])
    return [...new Set([...all, ...(this.works.get(MAIN)?.projectHide || [])])].sort()
  }
  // 다른 일에서 가린 말 중 프로젝트명에 있는 것만 이 일의 이름표에 추가한다.
  #projectWords(names, hide) {
    const compact = names.join('\n').replace(/[ \u00a0]/g, '')
    return hide.filter(word => compact.includes(word.replace(/[ \u00a0]/g, '')))
  }
  // 이 글이 거쳐 온 다른 대화가 이미 아는 이름. 메인에는 모든 일의 이야기가 오고, 메인이 전한 말에는 다른 일의 이야기가 섞일 수 있다.
  // via: 이번 말이 메인이 전한 말인가. 보내기 전에 살필 때는 아직 그 말이 대화에 없어 따로 알려 준다.
  // 가리지 말라고 한 말(free)은 그 말을 한 일에서만 쓴다. 다른 일에서는 같은 글자가 학생 이름일 수 있다.
  #known(work, via = work.messages.findLast(m => m.who === 'teacher')?.via) {
    const all = work.id === MAIN || via
    const others = all ? [...this.works.values()].filter(w => w !== work)
      : work.projectChosen && work.project ? [...this.works.values()].filter(w => w !== work && !w.pendingReview?.fresh && w.protect && w.project === work.project) : []
    const hide = all ? this.#hidden() : [work, ...others].flatMap(w => w.hide || [])
    if (work.project && !all) hide.push(...this.#projectWords([work.project], this.#hidden()))
    return {hide: [...new Set(hide)], free: work.free || [], known: others.filter(w => w.protect).map(w => w.id)}
  }
  // 새 일은 아직 일 번호가 없으므로 고른 프로젝트로만 같은 일들의 이름표를 찾는다.
  #reviewKnown(work, project) { return this.#known(work || {project, projectChosen: true}, false) }
  // 학교 양식과 공통 자료를 넣을 때 만든 이름표. 그 자료가 놓이는 일에서는 살필 때와 보낼 때 모두 이 이름표가 아는 말을 종류 그대로 가린다.
  #sharedScopes(work) { return work.protect && work.id !== MAIN ? this.school.scopes() : [] }
  #maskOptions(work) {
    const options = this.#known(work)
    options.known.push(...this.#sharedScopes(work))
    return options
  }
  // 도구와 담당도 이 일의 이름표와 가리개 대기열을 함께 쓴다. mask는 가명을 포함한 최종 글까지 검사한다.
  // seen은 놓을 때 이미 살핀 자료나 앱의 스킬 글을 도구가 읽은 것이다. 거기서 새 이름을 또 찾으면 "원안지" 같은 말이 일 도중 이름이 되어, AI가 그 파일을 부르지 못한다.
  async #maskTool(id, texts, marked, seen) {
    const work = this.get(id), run = this.running.get(id)
    if (this.closing || !run || run.stopped || !work.protect || !Array.isArray(texts)) throw new WorkError('이 일의 도구 요청을 처리할 수 없습니다.')
    const out = await this.guard.mask(id, {...this.#maskOptions(work), marked, seen, texts})
    // 여기서 돌려주는 글은 늘 새로 가린 것이다. 먼저 보낸 글과 사본은 다음 말을 보내기 전에 다시 살피고, 하던 일은 멈추지 않는다.
    if (out.added.length) { run.learned = true; if (id !== MAIN) work.remask = true } // 이어 전하는 말은 다시 살핀 뒤에 보내게 다음 말로 미룬다
    if (out.sensitive) work.messages.findLast(m => m.who === 'teacher').sensitive = true
    return texts.map((_, i) => out.texts[i])
  }
  async #checkPast(work, listed) {
    // 판 표시에는 이 일의 실제 이름표의 SHA-256이 있다. 판 표시가 없으면 매번 검사한다.
    const marker = this.folder(work, '이름표.json')
    const revision = this.guard.athena && fs.existsSync(marker) && JSON.parse(fs.readFileSync(marker, 'utf8')).revision
    const stamp = revision && JSON.stringify([revision, listed, work.project])
    if (!stamp || this.#checked.get(work)?.stamp !== stamp) this.#checked.delete(work)
    const previous = this.#checked.get(work), records = new Map(), copies = new Map()
    const folder = this.folder(work, '보낸 것'), past = []
    for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
      if (!(parseInt(name, 10) > (work.checkedThrough || 0))) continue
      const text = fs.readFileSync(path.join(folder, name), 'utf8')
      if (stamp) records.set(name, hashOf(text))
      // 앱의 안내는 빼고 본다. 가려 달라고 한 말이 안내에 있으면("지도") 말할 때마다 대화를 새로 열게 된다.
      if (!previous || previous.records.get(name) !== records.get(name)) past.push(Object.values(guides).reduce((rest, guide) => rest.replaceAll(guide.raw, ''), text))
    }
    const placed = this.#placed(work).filter(file => {
      if (stamp) copies.set(file, hash(file))
      return !previous || previous.copies.get(file) !== copies.get(file)
    })
    let left = []
    if (!previous || previous.projectDirty || past.length || placed.length) {
      left = (await this.guard.check(work.id, {project: work.project, past: past.join('\n')}, placed)).left
    }
    const projectDirty = left.includes('project')
    if (projectDirty) work.shareable = false
    // checkedThrough는 실제로 끊은 대화의 끝이다. 깨끗한 기록도 새 이름을 알면 다시 본다.
    if (left.includes('past')) { this.#drop(work); work.checkedThrough = work.sent; records.clear() }
    const dirty = new Set(placed.filter((file, n) => left.includes('f' + n)))
    for (const file of dirty) copies.delete(file)
    if (stamp) this.#checked.set(work, {stamp, records, copies, projectDirty})
    return dirty
  }
  #placed(work) {
    const folders = [SOURCES, FORMS, SHARED, RESULTS, DRAFTS]
    return folders.flatMap(name => fs.readdirSync(this.desk(work, name), {recursive: true}).map(f => this.desk(work, name, f)))
      .filter(f => PLACED.test(f) && fs.statSync(f).isFile())
  }
  // AI에게 말하고, 나간 글을 그대로 남긴다. 보내기 전에 막히면 남기지 않는다.
  // files는 AI가 열 수 있게 놓은 자료, used는 AI가 실제로 열거나 찾은 것이다.
  async #tell(work, {text: prompt, told}, out, options) {
    const last = work.messages.findLast(m => m.who === 'teacher')
    let file, item
    const keep = more => { if (file) fs.writeFileSync(file, JSON.stringify(Object.assign(item, more), null, 1)) }
    if (work.protect) {
      const {mine, text} = this.hermes.soulText()
      const {left} = await this.guard.check(work.id, {...Object.fromEntries(told.map((text, n) => ['told' + n, text])), ...(mine && {soul: text})}) // 앱이 쓴 안내문은 빼고 밖에서 온 글만 본다(prompts.cjs)
      if (mine && (left.includes('soul') || !await this.hermes.safeSoul(text))) {
        this.#unlearn(true) // 같은 말투로 미리 열어 둔 대화도 고친 뒤에는 잇지 않는다
        throw new WorkError('저장된 말투와 태도에 가릴 말이 있어 보내지 않았습니다. 설정에서 "말투와 태도"를 고친 뒤 다시 해 주세요.', 'again')
      }
      if (left.some(key => key !== 'soul')) throw new WorkError('가리지 못한 말이 있어 보내지 않았습니다.')
    }
    // 이번에 보내는 글(text)이 교사가 직접 친 그 말일 때만 교사의 말로 적는다. 메인 대화가 시킨 말(via), 앱이 이어서 시키는 말(다른 문서 맞추기),
    // 앱이 넣어 둔 기억 정리 글은 적지 않는다. 교사가 적어 둔 예약 글은 교사의 말이다.
    const own = last && !last.via && last.text !== TIDY && options.text === last.text
    const run = this.running.get(work.id), placed = run.placed ??= new Map() // 보내지 않고 다시 만들면(#fresh) 먼저 놓은 자료는 또 놓지 않는다. 그것도 이번에 보낸 것으로 남긴다
    for (const {at = '', name, text, form, unread} of out.files) placed.set(`${at}/${name}`, {name, text, form, unread})
    // 초안에서 찾은 수 대신 이번에 나갈 안내와 사본에 실제로 쓰인 짝만 센다.
    let marks, shared
    if (work.protect) {
      const all = [...placed.values()]
      // 안내문 자체에도 가명 예시가 있다. 가리개가 돌려준 글 중 실제로 붙인 것만 본다.
      const sent = Object.values(out.texts).filter(s => s.includes('[') && (prompt.includes(s) || prompt.includes(JSON.stringify(s))))
      const going = [...sent, ...all.flatMap(f => [f.name, f.text])]
      let known
      if (this.guard.features?.has('review') === false) {
        // 핵심 가리개도 전에 내준 표기는 되돌리고, 내준 적 없는 표기는 unknown으로 알려 준다.
        known = new Set(going.flatMap(text => [...text.matchAll(placeholder)].filter(m => m[1] !== this.guard.literalKind && this.guard.kinds.has(m[1])).map(m => m[0])))
        if (known.size) for (const mark of (await this.guard.restore(work.id, [...known])).unknown) known.delete(mark)
      } else {
        const {pairs} = await this.guard.review(work.id)
        known = new Set(pairs.filter(p => p.kind !== this.guard.literalKind).map(p => p.fake))
      }
      shared = masked(known, all.filter(f => f.form).flatMap(f => [f.name, f.text]))
      marks = masked(known, going)
      out.count = tally(marks, this.guard.literalKind)
    }
    const changed = () => { if (work.stale) throw Object.assign(new WorkError('기억이나 학생 명단이 바뀌어 다시 준비합니다.', 'again'), {stale: true}) } // #fresh가 받아 다시 만든다
    const answer = await this.ask(work, prompt, {...options, onAgain: changed, said: own ? out.texts?.text || '' : '', onUsed: used => keep({used}), onSend: (left = []) => {
      changed(); run.sending = false
      // 앱이 갑자기 꺼져 옮기지 못한 것은 지난번에 쓴 도구다.
      const before = this.folder(work, '보낸 것', `${work.sent}.json`)
      if (left.length && fs.existsSync(before)) { const old = JSON.parse(fs.readFileSync(before, 'utf8')); fs.writeFileSync(before, JSON.stringify({...old, used: [...(old.used || []), ...left]}, null, 1)) }
      file = this.folder(work, '보낸 것', `${++work.sent}.json`)
      fs.mkdirSync(path.dirname(file), {recursive: true})
      this.running.get(work.id).added = text => keep({added: [...(item.added || []), text]})
      item = {at: now()}
      const {text: guide, mark} = guideOf(work), inside = prompt.includes(guide), opened = !inside && work.guided === mark && work.told !== work.session // opened: 이 대화를 열며 안내를 따로 준 차례
      keep({...(!inside && {guide: opened ? guide : ''}), text: prompt, said: out.texts?.text, files: [...placed.values()].map(({name, text, unread}) => ({name, text, unread})), count: out.count, used: []}); placed.clear()
      if (marks) { run.marks = new Set([...(run.marks || []), ...marks]); run.shared = new Set([...(run.shared || []), ...shared]) } // 보내지 않고 다시 만든 것은 세지 않는다
      const count = run.marks ? tally(run.marks, this.guard.literalKind) : out.count
      Object.assign(last, {sent: [...(last.sent || []), work.sent], talk: work.session, count, sharedCount: run.shared?.size, sensitive: last.sensitive || out.sensitive, local: out.local, answered: false})
      if (inside) { work.guided = mark; last.guide = true }
      if (inside || opened) work.told = work.session
      this.save(work)
    }})
    last.answered = true; this.save(work)
    return answer
  }
  // 줄 세운 말 하나를 하는 일에 지금 끼워 넣는다. 보호를 켠 일은 보내는 말과 똑같이 가리고, 나간 글도 남긴다. 전하지 못하면 줄에 까닭과 함께 되돌린다.
  // AI가 도구를 쓰는 동안에만 받는다. 답을 쓰는 중에 넣으면 헤르메스가 쓰던 답에 새 답을 이어 붙인다. 새 이름이 나온 말은 앞의 대화도 다시 살펴야 해 다음 말로 보낸다.
  // AI가 보기 전에 일을 멈춘 말은 헤르메스가 들고 있다가 다음 말과 함께 전한다. 대화를 새로 열면 지난 대화(#past)에 넣어 전한다.
  async steer(id, n, text) {
    const work = this.get(id), run = this.running.get(id), list = work.queued || [], item = list[n]
    if (!item || (item.text ?? item) !== text || item.held || item.files?.length || item.spot) throw new WorkError('이 말은 일이 끝난 뒤에 전합니다.')
    const later = () => Object.assign(new WorkError('지금은 끼워 넣을 수 없어 이 일이 끝나면 바로 전합니다.'), {wait: true})
    // 일반 전송에서만 대화를 새로 잇고 저장 검사를 동기화하며, 확인한 모습과 견준다.
    if (item.hide?.length || item.free?.length || item.ignored?.length || item.view !== undefined) throw later()
    if (!run?.added || run.stopped || run.learned || run.steering || this.#pointed(work) || id === MAIN && [work.ai || 'chatgpt', item.ai || this.ai].some(ai => ai !== this.ai)) throw later() // 메인 대화의 AI를 바꿨으면 새 AI에게 다음 말로 보낸다
    if (!run.line?.using) throw new WorkError('지금은 답을 쓰고 있어 이 답이 끝나면 바로 전합니다.')
    run.steering = true // 한 번에 하나씩 전한다
    try {
      work.queued = list.filter((_, k) => k !== n); this.save(work)
      let sent = text, out = null
      if (work.protect) {
        out = await this.guard.mask(id, {...this.#maskOptions(work), marked: false, texts: {text}}); sent = out.texts.text
        if (out.added.length) { run.learned = true; if (id !== MAIN) work.remask = true; throw later() }
        if ((await this.guard.check(id, {prompt: sent})).left.includes('prompt')) throw new WorkError('가리지 못한 말이 있어 보내지 않았습니다.')
      }
      if (run.stopped || run.learned || work.stale || this.running.get(id) !== run || !run.line.using) throw later() // 가리는 사이 명단이나 기억이 바뀌었으면 바뀐 것으로 다음에 전한다
      run.added(sent) // 보내기 전에 적는다. 보내다 끊겨도 나갔을 수 있다
      await run.line.steer(`(교사가 일하는 중에 덧붙인 말)\n${sent}`, sent)
      const last = work.messages.findLast(m => m.who === 'teacher'), count = {...last.count}
      for (const [kind, k] of Object.entries(out?.count || {})) count[kind] = (count[kind] || 0) + k
      Object.assign(last, {added: [...(last.added || []), text], count, sensitive: last.sensitive || Boolean(out?.sensitive)}); this.save(work)
    } catch (error) {
      if (error.wait) { work.queued = [...(work.queued || []).slice(0, n), item, ...(work.queued || []).slice(n)]; this.save(work); if (!this.running.has(id)) setImmediate(() => this.#next(work)); throw error }
      if (!(error instanceof WorkError)) console.error(error)
      work.queued = [{...(typeof item === 'string' ? {text} : item), held: error instanceof WorkError ? error.message : '전하지 못했습니다.'}, ...(work.queued || [])]; this.save(work)
    } finally { run.steering = false }
  }
  quick(text) { this.say(MAIN, text, null, [], this.plain({id: MAIN, text})).catch(console.error) }
  // 한글 등에서 저장한 최신 판만 확인한다. 이미 확인한 판은 다시 첨부하지 않는다.
  #edited(work) {
    if (!work?.protect) return []
    return work.documents.flatMap(doc => {
      const version = doc.versions.at(-1)
      return !version.localRoster && /\.(hwpx|xlsx|pptx)$/i.test(doc.name) && needsReview(version)
        ? [{name: doc.name, version, path: this.folder(work, VERSIONS, version.file)}] : []
    })
  }
  // 보내기 전에 교사의 글, 새 자료와 고친 판을 이 PC에서만 가려 본다. 이름표는 확정하지 않는다.
  // hide는 더 가릴 말, free는 가리지 말 말. 돌려주는 seal은 교사가 본 것 그대로 보내는지 견주는 값이다.
  async check({id = null, project = '', text = '', files = [], protect = true, hide = [], free = [], ignored = [], materials = false, looked = false, at = ''}, kit = false) { // at: 확인 창의 이름. 일마다 하나씩 함께 떠 있을 수 있다
    const work = id ? this.get(id) : null
    if (work ? !work.protect : !protect) throw new WorkError('보호를 끈 일은 가리지 않고 그대로 보내므로 미리 살필 것이 없습니다.')
    this.#readable(files)
    if (work && !this.running.has(id)) this.absorb(work)
    // 하는 중인 일에 줄 세울 글이다. 그 일의 이름표에는 아직 확정하지 않은 초안이 있을 수 있어 빌려만 보고, 고친 문서는 전할 때(#next) 본다.
    const aside = Boolean(work && this.running.has(id))
    const edited = aside ? [] : this.#edited(work)
    this.uncheck(at) // 다시 살피면 그 창에서 앞서 본 것은 쓰지 않는다
    if (this.closing) throw new WorkError('앱을 끝내는 중입니다.')
    const turn = {}
    const options = {id, project, text, files, hide, free, materials}
    const seal = this.#seal(options, edited, []) // 읽는 동안 AI나 명단이 바뀌면 답을 버린다
    const room = fs.mkdtempSync(path.join(this.root, '.확인-')), list = [], scanned = [], read = [], settings = new Map(), configs = [], bad = new Map() // bad: 읽지 못한 파일과 까닭
    // 새 일에 넣을 자료면 미리 열어 둔 자리에서 가려 본다. 보내면 그 대화를 바로 이어 쓴다. 자리는 남겨야 하므로 창을 닫아도 폴더째 지우지 않고 초안만 버린다.
    // 글만 있는 말은 초안을 치우고 보내므로(approve) 빌리지 않아도 이어받고, 학교 양식과 공통 자료에는 빌려주지 않는다.
    // 닫은 창이 아직 그 자리에서 가려 보고 있으면 빌리지 않는다. 가리개는 자리마다 초안을 하나만 둬, 늦게 끝난 쪽이 이 창의 초안을 지운다.
    const lent = !id && !kit && files.length && (materials || text.trim()) && !this.lent && this.spare && this.lending !== this.spare.work.id ? this.spare.work.id : null
    if (lent) { this.lending = lent; this.lent = {at, id: lent} }
    const scope = id && !aside ? id : lent || randomUUID().slice(0, 8), fresh = scope !== id && !lent
    for (const [other, old] of this.checks) if (old.scope === scope) this.uncheck(other)
    turn.scope = scope
    this.checks.set(at, turn)
    try {
      for (const [n, from] of files.entries()) {
        // 원본을 한 번 떠 놓고 그 사본만 읽는다. 살피는 사이 원본이 바뀌어도 교사가 본 것과 지문을 뜬 것이 같은 내용이다.
        const file = path.join(room, `원본${n}`, path.basename(from))
        try { fs.mkdirSync(path.dirname(file)); fs.copyFileSync(from, file); read.push(hash(file)) } catch { bad.set(from, `${path.basename(from)}: 읽지 못해 넣지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.`); continue }
        if (kit && file.endsWith('.json')) {
          // 설정의 글은 항목과 함께 읽는다. 조판 치수를 학번으로 새로 배우지 않게 숫자는 따로 두고 아래에서 같은 자리에 보인다.
          const values = []
          settings.set(n, values)
          const text = JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')), (_, v) => {
            if (v !== null && typeof v !== 'number') return v
            values.push(v)
            return null
          }, 2)
          // 가린 글만 본 AI가 적은 설정에서 이름을 새로 찾으면 "소문자", "바탕"이 이름이 되어 그 뒤 모든 일에서 가려진다. 아는 말만 가린다
          if (looked) { configs.push(text); continue }
          fs.writeFileSync(file + '.txt', text)
          list.push({path: file + '.txt', name: path.basename(file) + '.txt', folder: path.join(room, '가린 자료')})
          continue
        }
        let made
        try { made = placedAs(path.basename(file)) !== path.basename(file) && await this.#plain(file, path.join(room, String(n))) } catch (error) {
          if (!(error instanceof WorkError)) throw error
          bad.set(from, error.message); continue
        }
        if (made && fs.readFileSync(made, 'utf8').startsWith(SCANNED)) scanned.push(path.basename(file))
        list.push({path: made || file, name: placedAs(path.basename(file)), folder: path.join(room, '가린 자료')})
      }
      const refuse = () => { if (bad.size) throw Object.assign(new WorkError([...bad.values()].join('\n')), {bad: [...bad.keys()]}) }
      refuse()
      for (const doc of edited) list.push({path: doc.path, name: doc.name, folder: path.join(room, '고친 문서')})
      const selected = work ? work.project : this.#selectedProject(project)
      const known = this.#reviewKnown(work, selected)
      if (turn !== this.checks.get(at)) { this.#discard({room, scope, drop: fresh}); return {gone: true} } // 자료를 읽는 사이 닫은 창이다. 가려 보면 새로 연 창의 초안이 지워진다
      const out = await this.guard.mask(scope, {marked: false, draft: true, texts: materials ? {} : {text, ...(configs.length && {label: JSON.stringify(configs)})}, files: list, hide: [...known.hide, ...hide],
        free: [...known.free, ...free], known: [...known.known, ...(aside ? [id] : []), ...this.#sharedScopes(work || {protect: true})]}).catch(async error => {
        // 가리개는 어느 파일인지 말하지 않는다. 하나씩 열어 보아 열리지 않는 것만 가려낸다.
        if (!kit && [-32005, -32008].includes(error.code)) for (const [n, from] of files.entries()) await document({do: 'shown', files: [list[n].path]}).catch(() => {
          bad.set(from, `${path.basename(from)}: 파일을 열지 못해 넣지 않았습니다. 암호가 걸렸거나 망가졌는지 확인해 주세요.`)
        })
        refuse()
        throw error
      })
      if (turn !== this.checks.get(at) || seal !== this.#seal(options, edited, [])) { this.#discard({room, scope, draft: out.draft, drop: fresh}); return {gone: true} } // 그 창의 초안을 남기지 않는다
      const {pairs} = out // 가리개가 초안을 미리 보며 준 짝
      if (configs.length) out.files.push(...JSON.parse(out.texts.label).map(text => ({text}))) // 설정은 양식 뒤에 온다(pendingKit)
      for (const [n, values] of settings) {
        const file = out.files[n], masked = new Map(pairs.map(p => [p.real, p.fake]))
        let i = 0
        file.name = path.basename(files[n])
        file.text = JSON.stringify(JSON.parse(file.text), (_, v) => {
          if (v !== null) return v
          const original = values[i++]
          return masked.get(String(original)) ?? original
        }, 2)
      }
      // unsure: 이름 칸이나 호칭 없이 찾은 애매한 말. 창에서 먼저 보이고, 교사가 풀지 않으면 가린 채 간다.
      const shown = pairs.filter(p => p.kind !== this.guard.literalKind && !givenName.test(p.fake)).map(p => out.unsure.includes(p.fake) ? {...p, unsure: true} : p)
      const stamp = this.#seal(options, edited, read)
      const answered = new Set([...known.free, ...known.hide, ...hide, ...free, ...ignored, ...(work?.ignored || [])])
      const questions = (out.questions || []).filter(q => !answered.has(q.key || q.word))
      const remaining = (out.questions || []).map(q => q.word).filter(w => hide.includes(w) || known.hide.includes(w))
      const marks = new Set(out.marks)
      if (materials) for (const file of out.files) file.people = [...masked(marks, [file.name, file.text])].filter(m => PEOPLE.test(m)).length
      this.checked.set(at, {seal: stamp, project: selected, room, scope, remaining: remaining.length, ...(!materials && {view: out.texts.text}), draft: out.draft, base: this.#revision(scope), before: out.before,
        copies: materials && !edited.length && !files.some(f => /\.(png|jpe?g)$/i.test(f)) && out.files, sensitive: out.sensitive,
        files: read, edited: edited.map(d => d.version.file), words: kit && pairs.filter(p => p.kind !== this.guard.literalKind).map(p => p.real), inputs: list.map(f => f.path), refused: out.refused, fresh: !id, drop: fresh,
        found: shown.filter(p => PEOPLE.test(p.fake) && !hide.includes(p.real)).length}) // 교사가 적어 더 가린 말은 자동으로 찾은 것이 아니다
      return {seal: stamp, ai: this.nameOf(this.#aiOf(id)), text: out.texts.text || '', files: out.files, questions, remaining,
        pairs: shown, count: out.count, marks: out.marks,
        refused: out.refused.filter(word => free.includes(word)), sensitive: out.sensitive, scanned}
    } catch (error) {
      fs.rmSync(room, {recursive: true, force: true})
      if (fresh) this.guard.delete(scope).catch(() => {})
      throw error
    } finally {
      if (lent && this.lending === lent) this.lending = null
      if (this.checks.get(at) === turn && !this.checked.has(at)) this.uncheck(at)
    }
  }
  #aiOf(id) { return id && id !== MAIN ? this.works.get(id)?.ai || 'chatgpt' : this.ai } // 이 말을 받을 AI. 확인 창에 이름을 보인 그 AI에게만 보낸다
  #seal({id = null, project, text, files, hide = [], free = [], materials}, edited, hashes = files.map(f => hash(f))) {
    const work = id && this.works.get(id)
    const selected = work ? work.project : this.#selectedProject(project)
    const context = selected && this.#reviewKnown(work, selected)
    return hashOf(JSON.stringify([id, selected, context, this.#aiOf(id), materials ? null : [text], files, hashes, edited.map(d => [d.name, d.version.n, d.version.hash]),
      hide, free, this.school.rosterMark(), work?.hide || [], work?.free || [], this.school.scopes()]))
  }
  // 새로 넣은 자료나 밖에서 고친 결과 문서가 있으면 그 자리에서 미리 살핀다.
  toSee({id = null, files = []}) {
    const work = id ? this.get(id) : null
    if (work && !this.running.has(id)) this.absorb(work)
    return Boolean(files?.length || work && !this.running.has(id) && this.#edited(work).length)
  }
  async underline({id = null, project = '', text, hide = [], free = [], at, protect = true}) {
    const work = id && this.get(id)
    if (this.closing || !protect || work && !work.protect) return {spans: []}
    if (this.relisting || this.checks.size > this.checked.size) return {busy: true}
    const selected = work ? work.project : this.#selectedProject(project)
    const known = this.#reviewKnown(work, selected)
    const checked = this.checked.get(at)
    const seen = checked?.project === selected ? checked : null
    return this.guard.underline({id, text, hide: [...known.hide, ...hide], free: [...known.free, ...free],
      known: [...known.known, ...this.#sharedScopes(work || {protect: true})], at: seen?.scope, draft: seen?.draft})
  }
  plain({id = null, files = [], protect = true, hide = [], free = [], ignored = []}) {
    if (id ? !this.get(id).protect : !protect) return {}
    if (this.toSee({id, files})) throw new WorkError('함께 보낼 문서가 있습니다. 보낼 내용을 다시 확인해 주세요.')
    return {hide: words(hide), free: words(free, true), ignored: words(ignored, true), checked: true}
  }
  // 확인 창에서 본 것은 본 그대로일 때만 받는다. 글은 초안을 치우고 보낼 때 같은 이름표로 다시 가린다.
  approve({id = null, project = '', text, files = [], protect = true, hide = [], free = [], ignored = [], materials = false, seal, unsure = {}, at = ''}, shared = false) {
    const work = id ? this.get(id) : null
    if (work ? !work.protect : !protect) return {}
    if (!seal) throw new WorkError('보낼 내용을 다시 확인해 주세요.')
    let now
    if (work && !this.running.has(id)) this.absorb(work)
    const seen = this.checked.get(at)
    try { now = this.#seal({id, project, text, files, hide, free, materials}, work && this.running.has(id) ? [] : this.#edited(work)) } catch { this.uncheck(at); throw new WorkError('자료를 읽지 못해 보내지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.') }
    this.checked.delete(at) // 한 번 본 것으로 한 번만 보낸다
    this.uncheck(at)
    if (seen?.seal !== seal || seal !== now) { if (seen) this.#discard(seen); throw new WorkError('살펴본 뒤에 자료나 AI가 바뀌었습니다. 다시 확인해 주세요.') }
    if (seen.remaining > 0) { this.#discard(seen); throw new WorkError('가리기로 한 말이 남아 있어 보내지 않았습니다. 내용을 고친 뒤 다시 확인해 주세요.') }
    const result = {hide: words(hide), free: words(free, materials).filter(word => !seen.refused.includes(word)), seen, ...(materials && {ignored: words(ignored, true), checked: true})}
    if (!work && seen.project) result.project = seen.project
    if (!files.length && !seen.edited.length) { this.#discard(seen); delete result.seen; Object.assign(result, {checked: true, view: seen.view}) }
    if (!shared) {
      // 베타에서 이름 찾기가 놓친 비율을 잰다. 자동으로 찾은 이름, 교사가 더 가린 말, 애매하다고 보인 말과 그 가운데 푼 말의 수만 센다(말은 세지 않는다)
      const n = v => Math.min(Number.isInteger(v) && v > 0 ? v : 0, 200), shown = n(unsure.shown)
      this.emit('counts', {review: 1, review_added: Number(result.hide.length > 0), review_freed: Number(result.free.length > 0),
        names_found: n(seen.found), names_added: n(result.hide.length), names_unsure: shown, unsure_freed: Math.min(n(unsure.freed), shown)})
    }
    return result
  }
  // 학교 양식과 공통 자료를 넣는다. 교사가 확인 창에서 본 그대로일 때만 받는다. 읽을 수 있게 바꾼 것을 이 PC에서 가려 보아, 가릴 수 없는 자료는 넣지 않는다.
  async addShared({file, form = false, hide = [], seal}) {
    if (form && !/\.(hwp|hwpx|xlsx|pptx)$/i.test(file)) throw new WorkError('한글, 엑셀, 파워포인트 양식만 넣을 수 있습니다.')
    const {hide: words, seen} = this.approve({text: '', files: [file], hide, seal}, true)
    if (!seen) throw new WorkError('살펴본 뒤에 넣을 수 있습니다.')
    try {
      await this.guard.commit(seen.scope, seen.draft)
      const made = seen.inputs[0], name = path.basename(file)
      const out = await this.guard.mask(seen.scope, {marked: false, hide: words, files: [{path: made, name: placedAs(name), folder: path.join(seen.room, '점검')}]})
      const {pairs} = await this.guard.review(seen.scope)
      return await this.school.keepShared(made, name, {form, scope: seen.scope, found: pairs.filter(p => p.kind !== this.guard.literalKind && !givenName.test(p.fake)).map(p => p.real), local: out.local, sensitive: out.sensitive})
    } finally { this.#clean(seen) }
  }
  async checkKit({kit, hide}) {
    const ask = this.school.pendingKit(kit, hide), out = await this.check(ask, true)
    if (!out.gone && out.text !== ask.text) {
      this.uncheck('')
      throw new WorkError('양식 이름이나 설정 항목에 가릴 말이 있어 넣지 않았습니다. 이름을 바꿔 다시 등록해 주세요.')
    }
    return out
  }
  addKit({kit, hide, seal}) {
    const {seen} = this.approve({...this.school.pendingKit(kit, hide), seal}, true)
    try {
      if (!seen.words) throw new WorkError('양식을 다시 확인해 주세요.')
      this.school.keepKit(kit, seen.words)
    } finally { this.#discard(seen) }
  }
  // 학생 명단에 넣는다. 새로 든 말은 전에 '바꾸지 않기'로 풀어 두었어도 다시 바꿔 보낸다. 풀어 둔 것은 일의 이름표와 일에 적혀 있다.
  async relist(change, changed) {
    if (this.relisting || this.toList) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 해 주세요.')
    this.toList = true
    try {
      // 보내던 말이 있으면 다 나간 뒤에 바꾼다. 그 말은 보낼 때의 명단으로 가리고, 새 이름은 다음 말부터 가린다. 그래서 한 말을 가리는 사이에는 명단이 바뀌지 않는다.
      const sending = () => this.halting > 0 || [...this.running].some(([id, run]) => this.get(id).protect && (this.get(id).pendingReview || !run.stopped && (run.sending || run.steering))) // 확정하는 중이면 멈췄어도 그 말의 풀어 둔 말이 적힐 때까지 기다린다
      while (sending()) await new Promise(resolve => setTimeout(resolve, 50))
      if (this.closing) throw new WorkError('앱을 끝내는 중입니다.')
      this.relisting = true // 고치는 사이에는 새 말을 받지 않는다
      this.#rosterGeneration++
      const out = change()
      for (const id of this.running.keys()) this.get(id).stale = true // 일하는 중에 이어서 보내는 글은 새 명단으로 만든다
      this.uncheck() // 살펴 둔 것은 바뀐 명단으로 다시 보게 한다
      const {listed} = this.school.rosterMark() ? await document({do: 'roster', roster: this.school.rosterFile(), books: []}) : {listed: []}
      // 명단을 넣기 전의 대화에는 그 이름이 실명으로 있을 수 있다. 대화를 잇지 않고 가린 요약으로 새로 열며, 먼저 놓은 자료도 다음에 보낼 때 다시 살핀다.
      // 하는 중인 일도 지금부터 읽고 보내는 것은 새 명단으로 가리고, 하던 말을 마치면 새 대화로 잇는다.
      this.#dropSpare()
      for (const work of this.works.values()) { delete work.listed; for (const own of [work, ...(work.queued || [])]) if (own.free) own.free = own.free.filter(word => !listed.includes(word)); this.#renew(work) }
      changed?.(listed)
      return out
    } finally { this.relisting = this.toList = false; setImmediate(() => { for (const work of [...this.works.values()]) this.#next(work); this.ring() }) } // 그사이 끝난 일의 다음 말과 때가 된 일은 기다렸다
  }
  // 확인 창 하나를 치운다. at이 없으면 모두 치운다.
  uncheck(at) {
    for (const key of at === undefined ? [...this.checks.keys()] : [at]) {
      this.checks.delete(key)
      const old = this.checked.get(key)
      if (old) this.#discard(old)
      this.checked.delete(key)
    }
    if (at === undefined || this.lent?.at === at) this.lent = null
  }
  #clean(seen) {
    if (seen.room && path.dirname(seen.room) === this.root && path.basename(seen.room).startsWith('.확인-'))
      try { fs.rmSync(seen.room, {recursive: true, force: true}) } catch (error) { console.error(error) } // 못 지워도 일은 잇는다. 다시 켤 때 치운다
  }
  #discard(seen) {
    this.#clean(seen)
    if (seen.draft) (seen.drop ? this.guard.delete(seen.scope) : this.guard.discard(seen.scope, seen.draft)).catch(() => {})
  }
  // 옛 이름표 자리에는 판 표시만 있다. 내용은 읽지 않고, 실제 짝과 입력의 변경 여부는 commit이 검사한다.
  #revision(scope) {
    const stat = fs.statSync(path.join(this.root, scope, '이름표.json'), {throwIfNoEntry: false})
    return stat ? stat.mtimeMs + '/' + stat.size : null
  }
  #seen(work, seen, taken) {
    if (!seen) return
    if (seen.scope !== work.id || this.#revision(work.id) !== seen.base) {
      this.#discard(seen)
      throw new WorkError('살펴본 뒤에 이 일이 바뀌었습니다. 다시 확인해 주세요.')
    }
    work.pendingReview = {draft: seen.draft, room: seen.room, files: [...taken], fresh: seen.fresh, edited: seen.edited}
    // 확정할 때까지 임시 폴더에 둔다. 미리 본 긴 글은 일의 기록에 적지 않는다.
    if (work.id !== MAIN && seen.copies && taken.length && taken.every((name, n) => placedAs(name) === path.basename(seen.inputs[n]))) {
      const copies = new Map(taken.map((name, n) => [name, {...seen.copies[n], path: path.join(seen.room, '가린 자료', seen.copies[n].name), input: seen.inputs[n]}]))
      Object.defineProperty(work.pendingReview, 'copies', {value: copies})
      work.pendingReview.sensitive = seen.sensitive
    }
  }
  // 확정하지 못한 말을 받기 전으로 되돌린다. 대화에는 아직 적지 않았으므로 자료의 사본과 상태만 돌려놓는다.
  #rollback(work, pending) {
    for (const name of pending.files) {
      if (path.basename(name) !== name) continue
      fs.rmSync(this.folder(work, SOURCES, name), {force: true})
      delete work.dated?.[name]
    }
    Object.assign(work, {status: '', steps: [], todo: []}, pending.was)
    delete work.crew; delete work.clocked; delete work.pendingReview
  }
  // 확정하지 못한 새 일은 남기지 않는다.
  #scrap(work) {
    this.works.delete(work.id); this.warm.delete(work.id)
    this.lines.get(work.id)?.close(); this.lines.delete(work.id)
    this.guard.delete(work.id).catch(() => {})
    for (const folder of [this.folder(work), this.desk(work)]) try { fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}) } catch (error) { console.error(error) }
    if (work.hide?.length) this.hermes.syncGuard()
  }
  hide(id, word) {
    hidable(word)
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 추가해 주세요.')
    this.#hide(this.get(id), word)
  }
  #hide(work, word) {
    const name = hidable(word)
    work.hide = [...new Set([...(work.hide || []), name])]
    work.shareable = false
    // AI 답이나 도구 결과에만 나온 이름일 수도 있으니 지난 대화를 잇지 않고 바꾼 요약으로 새로 시작한다.
    this.#drop(work)
    this.save(work)
    this.hermes.syncGuard()
  }
  // 원래 이름과 가명의 짝. 이 PC의 화면에만 보인다.
  async pairs(id) {
    const work = this.get(id), sent = this.folder(work, '보낸 것')
    if (!work.protect || !fs.existsSync(sent)) return []
    const all = fs.readdirSync(sent).map(name => fs.readFileSync(path.join(sent, name), 'utf8')).join('\n')
    const {pairs} = await this.guard.review(work.id)
    return pairs.filter(p => p.kind !== this.guard.literalKind && (p.fake.startsWith('[') ? all.includes(p.fake) : new RegExp(`(?<![A-Z])${p.fake}(?![A-Z])`).test(all))).map(({real, fake}) => ({real, fake}))
  }
  // 스킬과 도구 안내도 가린 내용이 있으면 보여 준다.
  sentItem(id, n) {
    const file = this.folder(this.get(id), '보낸 것', `${Number(n)}.json`)
    if (!fs.existsSync(file)) throw new WorkError('보낸 기록을 찾지 못했습니다.')
    const item = JSON.parse(fs.readFileSync(file, 'utf8'))
    return {...item, used: (item.used || []).filter(u => u.masked || !/^(skills?_(list|view)|tool_(search|describe))$/.test(u.name)).map(u => ({...u, label: status(u.name)}))}
  }
  async #restoreTexts(work, texts, files = []) {
    return this.guard.restore(work.protect ? work.id : null, texts, files)
  }
  // AI가 만들거나 고친 문서에 실명을 채워 새 판으로 올린다.
  async #collect(work, note) {
    // 지난번 결과, 이번 결과, 중단 시 복구까지 한 차례에 모은 판을 함께 알린다.
    const collected = this.running.get(work.id).collected
    const folder = this.desk(work, RESULTS), {changed, unknown} = collected
    if (!fs.existsSync(folder)) return collected
    this.absorb(work)
    // 도구는 맨 뒤에 거둔다. 같은 때 만든 엑셀을 읽겠다고 적었으면 그 엑셀이 먼저 올라가 있어야 이을 수 있다
    for (const name of fs.readdirSync(folder).sort((a, b) => TOOL.test(a) - TOOL.test(b) || (a < b ? -1 : 1))) {
      const file = path.join(folder, name)
      if (/^[~.]/.test(name) || !/\.(hwpx|xlsx|pptx|html)$/i.test(name) && !MEDIA.test(name) || !fs.statSync(file).isFile()) continue
      const data = fs.readFileSync(file)
      if (!whole(name, data)) continue
      const tool = TOOL.test(name) && toolMeta(data.toString('utf8')), plain = tool || MEDIA.test(name)
      if (TOOL.test(name) && !tool) continue // 도구 만들기(tool_build)를 거치지 않은 html은 받지 않는다
      const known = Object.entries(work.desk.files).find(([, copy]) => same(copy.name, name))
      const digest = hashOf(data)
      if (known?.[1].made === digest) continue
      const restored = await this.#restoreTexts(work, {name: known?.[0] ?? name})
      const title = known?.[0] ?? safe(restored.texts.name)
      let doc = work.documents.find(d => same(d.name, title))
      // 연동 요청은 앞에서 짚은 문서를 다시 발행하지 않는다. 작업 사본도 다음 전송 때 다시 맞춘다.
      if (doc && doc === this.running.get(work.id).linked?.doc) {
        if (known) {
          known[1].sent = null
          known[1].made = digest
          work.messages.push({who: 'app', at: now(), text: `앞에서 이미 고친 "${doc.name}"의 추가 변경은 건너뛰었습니다.`})
        }
        continue
      }
      const latest = doc?.versions.at(-1)
      // AI가 일하는 사이 교사가 한글에서 저장했으면 교사 것을 남기고, AI 것은 다른 이름으로 올린다.
      if (doc && !tool && latest.hash !== known?.[1].sent) {
        const {name: stem, ext} = path.parse(title)
        let other
        for (let n = 1; ; n++) { other = `${stem} (아테나 ${n})${ext}`; if (!work.documents.some(d => same(d.name, other)) && !fs.existsSync(this.folder(work, RESULTS, other))) break }
        doc = {name: other, versions: []}
      }
      const fresh = !doc || !doc.versions.length
      doc ??= {name: title, versions: []}
      if (fresh && !tool) { const from = this.copied(work, name); if (from) doc.from = from }
      const made = this.#nextFile(work, doc)
      fs.mkdirSync(path.dirname(this.folder(work, VERSIONS, made.file)), {recursive: true})
      if (plain) fs.copyFileSync(file, this.folder(work, VERSIONS, made.file), fs.constants.COPYFILE_EXCL) // 코드와 동영상에는 실명을 되돌려 넣지 않는다
      const body = plain ? [] : (await this.#restoreTexts(work, {}, [{path: file, target: this.folder(work, VERSIONS, made.file)}])).unknown
      const kept = known ? inFilename(work, doc, latest) : []
      const left = [...new Set([...restored.unknown, ...kept, ...body])]
      const meta = {}
      if (/\.xlsx$/i.test(doc.name)) {
        const path = this.folder(work, VERSIONS, made.file)
        // 분류에 실패해도 만든 파일은 보존한다. 사본과 내보내기는 판을 다시 읽어 확인해야 한다.
        try { meta.setuk = Boolean(latest?.setuk || (await document({do: 'setuk', path})).setuk) }
        catch { /* 미분류 */ }
      }
      const notice = this.#publish(work, doc, made, {note, hold: true, ...meta, ...(left.length && {unknown: left}), ...(tool && {about: tool.about, uses: await this.#uses(work, tool.uses)})})
      if (notice) work.messages.push({who: 'app', at: now(), text: notice})
      for (const mark of left) unknown.add(mark)
      if (fresh) { work.documents.push(doc); this.emit('count', `made_${path.extname(doc.name).slice(1).toLowerCase()}`) }
      if (known && known[0] !== doc.name) delete work.desk.files[known[0]]
      const prior = work.desk.files[doc.name] // 다른 PC에서 가져온 뒤 다른 이름으로 놓아 주었던 도구를 AI가 원래 이름으로 다시 만들었으면 앞의 사본은 치운다. 남기면 새 도구로 거두어진다
      if (tool && prior && !same(prior.name, name)) fs.rmSync(this.desk(work, RESULTS, prior.name), {force: true})
      work.desk.files[doc.name] = {name, sent: doc.versions.at(-1).hash, made: digest}
      this.save(work)
      changed.push({name: doc.name, version: made.n})
    }
    return collected
  }

  // AI 폴더의 결과 문서 as가 받은 문서의 사본에서 시작했으면 그 받은 문서의 이름. 받은 문서를 고치는 길은 사본을 만드는 이 세 도구뿐이라, 쓴 도구의 기록으로 안다.
  copied(work, as) {
    const file = this.folder(work, '보낸 것', `${work.sent}.json`), base = at => String(at || '').split(/[/\\]/).at(-1), draft = at => /작업[/\\]/.test(at)
    for (const {name, args, result: told} of (fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).used || []).reverse()) {
      const result = told?.result ?? told, given = args?.arguments || args, tool = /(form_copy|copy_document|renew_document)$/.exec(name === 'tool_call' ? args?.name : name)?.[1], source = given?.form || given?.source_filename || given?.source_file
      if (!tool || !JSON.stringify(result ?? '').includes(as) || draft(given.destination_filename) || ![given.name, given.destination_filename, ...(tool === 'renew_document' ? Object.values(result?.파일 || {}) : [])].some(at => same(base(at), as))) continue
      return /[/\\]/.test(source) && !/자료[/\\][^/\\]+$/.test(source) ? undefined : Object.entries(work.desk.sources).find(([, placed]) => same(placed, base(source)))?.[0]
    }
  }

  // 도구가 읽겠다고 적은 자료(AI 폴더의 이름)를 교사의 일 폴더에 있는 진짜 파일로 잇는다. 다리(toolRows)는 여기 적힌 것만 읽는다.
  // 엑셀의 시트 이름도 가려져 나갔을 수 있어 원래 이름으로 되돌린다.
  async #uses(work, uses) {
    const sheets = Object.fromEntries(uses.slice(0, 8).map((use, k) => [k, String(use.sheet || '')]).filter(([, sheet]) => sheet)), real = Object.keys(sheets).length ? (await this.#restoreTexts(work, sheets)).texts : {}
    return uses.slice(0, 8).map((use, k) => {
      const [at, ...rest] = use.file.split('/'), as = rest.join('/')
      const name = at === SOURCES ? Object.entries(work.desk.sources).find(([, placed]) => same(placed, as))?.[0] : at === RESULTS ? Object.entries(work.desk.files).find(([, copy]) => same(copy.name, as))?.[0] : null
      return name && /\.(xlsx|csv)$/i.test(name) ? {at, name, sheet: real[k] || ''} : null
    })
  }
  // 화면 도구의 코드와, 그 도구에 연결된 자료의 실제 값. 값은 도구 창에만 건네고 AI 대화나 기록에 남기지 않는다.
  tool(id, name, n) {
    const work = this.get(id), doc = this.#doc(work, name), version = doc.versions.find(v => v.n === n) || doc.versions.at(-1)
    if (!TOOL.test(doc.name)) throw new WorkError('도구가 아닙니다.')
    return {name: doc.name, version: version.n, html: fs.readFileSync(this.folder(work, VERSIONS, version.file), 'utf8')}
  }
  // 띄울 도구의 코드와 앞서 적은 것을 어디서 읽고 어디에 적을지 정한다(tool.cjs가 띄울 때 부른다).
  // 도구가 브라우저 저장소에 적은 것은 도구마다 하나다(<data>/페이지/<도구 id>/저장소.json): 일에서 열어도, 내 페이지에서 열어도 같은 기록이고, 같은 일의 다른 도구는 읽지 못한다.
  // 내 페이지에 붙인 도구는 코드 사본도 두어 만든 일을 지워도 띄운다. 일이 남아 있으면 코드는 일의 최신 버전(말로 고친 것)을 쓴다. 견본은 앱이 갖고 온 코드다.
  toolSource({id, name, version, page}) {
    const school = this.school
    if (page !== undefined) {
      const kept = school.pages().find(p => p.id === page && p.kind !== 'base')
      if (!kept) throw new WorkError('떼어 낸 페이지입니다.')
      if (kept.kind === 'sample') return {page, sample: true, name: `${kept.name}.html`, version: 0, html: school.sample(kept.key), store: school.pageStore(page)}
      const alive = this.#hasTool(kept.key.work, kept.key.name)
      const tool = alive ? this.tool(kept.key.work, kept.key.name) : {name: kept.key.name, version: 0, html: school.pageCode(page)}
      if (tool.html == null) throw new WorkError('이 도구를 만든 일을 지워서 띄울 코드가 없습니다.')
      if (alive) school.keepPageCode(page, tool.html)
      return {...tool, id: alive ? kept.key.work : null, page, store: school.pageStore(page)}
    }
    const tool = this.tool(id, name, version), own = school.pageIdOf('tool', {work: id, name: tool.name})
    if (school.pageOf('tool', {work: id, name: tool.name}) && tool.version === this.#doc(this.get(id), tool.name).versions.at(-1).n) school.keepPageCode(own, tool.html) // 붙인 페이지의 사본도 말로 고친 최신 버전으로
    return {...tool, id, page: own, store: school.pageStore(own)}
  }
  #hasTool(id, name) { return Boolean(this.works.get(id)?.documents.some(d => d.name === name)) }
  toolKeep(source, kept) { this.school.keepPageStore(source.page, kept) }
  // 내 페이지 목록을 적는다. 도구를 붙이면 그 자리에서 코드 사본을 둔다(못 두면 붙이지 않는다).
  keepPages(list) {
    const fresh = [].concat(list || []).filter(p => p?.kind === 'tool' && this.#hasTool(p.key?.work, p.key?.name)).map(p => [this.school.pageIdOf('tool', p.key), this.tool(p.key.work, p.key.name).html])
    for (const [id, html] of fresh) this.school.keepPageCode(id, html) // 사본을 먼저 둔다. 못 두면 목록을 바꾸지 않는다
    return this.school.keepPages(list)
  }
  // 일을 지우기 전에 부른다. 내 페이지에 붙였던 도구(떼어 둔 것 포함)는 코드 사본을 최신 버전으로 맞추고(못 하면 던져 일을 지우지 않게 한다), 한 번도 붙이지 않은 도구의 기록은 일과 함께 지울 것으로 돌려준다.
  settleTools(id) {
    const work = this.works.get(id), drop = []
    for (const d of work?.documents.filter(d => TOOL.test(d.name)) || []) {
      const key = {work: id, name: d.name}, own = this.school.pageIdOf('tool', key)
      if (this.school.wasPage(own)) this.school.keepPageCode(own, this.tool(id, d.name).html); else drop.push(own)
    }
    return drop
  }
  // 도구가 앱에 부탁한 것(자료 읽기, 막힌 부탁)을 일 폴더에 한 줄씩 남긴다. 값은 적지 않는다. 1MB를 넘으면 앞의 것을 " 이전"으로 돌리고 새로 적는다.
  toolLog(id, entry) {
    const work = this.works.get(id); if (!work) return
    try {
      const file = this.folder(work, TOOL_LOG)
      if (fs.existsSync(file) && fs.statSync(file).size > 1_000_000) fs.renameSync(file, file.replace(/\.jsonl$/, ' 이전.jsonl'))
      fs.appendFileSync(file, JSON.stringify({at: new Date().toISOString(), ...entry}) + '\n')
    } catch (error) { console.error(error) }
  }
  async toolRows(id, name, n, k) {
    const work = this.get(id), doc = this.#doc(work, name), use = doc.versions.find(v => v.n === n)?.uses?.[k]
    if (!TOOL.test(doc.name) || !use || path.basename(String(use.name)) !== use.name || !/\.(xlsx|csv)$/i.test(use.name)) throw new WorkError('이 도구에 연결되지 않은 자료입니다.') // 가져온 기록이 고쳐져 있어도 일의 폴더 밖은 읽지 않는다
    const file = use.at === SOURCES ? this.folder(work, SOURCES, use.name) : this.folder(work, VERSIONS, this.#doc(work, use.name).versions.at(-1).file)
    if (!fs.existsSync(file)) throw new WorkError('자료를 찾지 못했습니다.')
    const out = await document({do: 'rows', path: file, sheet: use.sheet})
    if (!Object.keys(out.sheets).length) throw new WorkError('자료에 그런 시트가 없습니다.')
    return out.sheets
  }

  #past(work) { const said = work.messages.findLast(m => m.who === 'teacher'); return work.messages.filter(m => m !== said && m.who !== 'app' && m.read !== false && !halted(m)).map(m => `${{teacher: '교사', agent: '에이전트', told: '시킨 일', work: '끝난 일'}[m.who]}: ${spoken(m)}`).join('\n').replace(/^[^]*(?=[^]{12000}$)[^\n]*\n?/, '') }
  // 이 대화가 지금 판의 안내를 읽고 열렸는지. 아니면(판을 올리기 전에 연 대화) 이번 말에 한 번 함께 보낸다. 다시 보내지 않게 적어 두는 것은 보낸 뒤에 한다(#tell).
  #unguided(work) { return work.guided !== guideOf(work).mark }
  // 미리 열어 둔 대화가 있으면 이어받는다.
  async #ready(work) {
    this.#step(work, '준비하는 중')
    const warm = this.warm.get(work.id)
    if (warm) {
      this.warm.delete(work.id); await warm.ready
      if (warm.mark && warm.mark !== this.hermes.mark()) { await this.lines.get(work.id)?.close(); this.lines.delete(work.id); this.#drop(work) } // 표시가 없으면 아직 연 적이 없는 대화라 버릴 것이 없다. 켜 둔 도구를 그대로 쓴다
    }
    await this.connect(work)
  }

  // 메인 대화에서 한 번 말한 것. 지난번 뒤에 끝난 일의 결과도 함께 알린다.
  async #main(main, text) {
    const past = this.#past(main), ended = main.messages.filter(m => m.who === 'work' && !m.read)
    const said = main.messages.findLast(m => m.who === 'teacher'), given = main.messages.findLast(m => m.files?.length), files = given ? this.#given(main).map((name, n) => ({id: 'f' + (n + 1), name})).slice(-given.files.length) : [], earlier = given !== said // 앞서 넣은 자료는 대화를 새로 이을 때만 다시 알린다
    const out = await this.#send(main, {text, past, ...Object.fromEntries([...files.map(f => ['일 자료 ' + f.id, f.name]), ...ended.map((m, n) => ['일 결과 ' + n, `${m.row}\n${spoken(m)}`])])}, {files: false})
    out.files.push(...await this.school.place(main, this.desk(main), null, this.#known(main)))
    await this.hermes.vet()
    await this.#ready(main)
    const recap = main.recap && out.texts.past
    if (recap) main.messages.findLast(m => m.who === 'teacher').recap = true
    main.recap = false
    main.status = '어떻게 할지 정하는 중'; this.save(main)
    const run = this.running.get(MAIN)
    run.open = true // 도구의 부탁은 AI가 답하는 동안만 받는다
    const raw = await this.#tell(main, prompts.main({out, recap, earlier, files: (earlier && !recap ? [] : files).map(f => `${f.id} ${out.texts['일 자료 ' + f.id]}`), ended: ended.map((_, n) => out.texts['일 결과 ' + n]), shared: this.school.shared().length > 0, late: this.#unguided(main)}), out, {live: true, budget: this.budget, text}).finally(() => { run.open = false })
    ended.forEach(m => { m.read = true })
    const {texts, unknown} = await this.#restoreTexts(main, {raw})
    const dropped = await this.hermes.vet() ? '\n\n학생 정보가 들어 있어 기억에서 뺀 것이 있습니다.' : ''
    return {text: (texts.raw.trim() || '답 글이 비어 있습니다. 다시 말해 주세요.') + dropped + leftover(unknown), documents: []}
  }
  #given(main) { return main.messages.flatMap(m => m.files || []) } // 메인 대화에 넣은 자료. 순서가 번호다(f1부터).
  #row(work) { return [work.id, work.project || '프로젝트 없음', confirmedTitle(work), STATES[work.state] + (work.protect ? '' : ', 보호를 끈 일'), work.documents.map(d => d.name).join(', ') || '문서 없음', (d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}(${schoolYear(d)}학년도)`)(new Date(work.updated))].join(' | ') }
  // 일 하나에서 나눈 말. 최근 말 앞에는 교사의 말만 붙인다. 무엇을 고쳐 달라고 했는지가 다음 일의 참고가 된다.
  #talk(work) {
    const line = (m, max) => {
      const who = m.via ? '메인 대화에서 전한 말' : {teacher: '교사', agent: '에이전트'}[m.who] || '앱'
      return {text: `${who}: ${[m.text, ...(m.added || [])].join('\n')}`, max: who.length + 2 + max}
    }
    const all = work.messages.filter(m => !halted(m)), older = all.slice(0, -6).filter(m => m.who === 'teacher').slice(-20)
    return [{text: this.#row(work)}, ...older.map(m => line(m, 500)), ...all.slice(-6).map(m => line(m, 3000))]
  }
  // 일의 대화가 지난 일을 본다. 메인을 거치지 않고 바로 연 일도 작년 기록에서 시행착오를 찾는다(기준.md).
  // 지난 일의 글은 이 일의 이름표와 섞지 않는다. 한 번 쓰고 버리는 이름표로 사람과 연락처를 찾아 "(학생)"처럼 누구인지 지워서 준다.
  // 그래서 이 일의 이름표, 풀어 둔 말, 놓인 자료는 그대로이고, 지난 일의 사람이 이 일의 가명으로 되살아나지도 않는다.
  async #before(work, run, id) {
    const pasts = this.#pasts(work), one = id ? this.works.get(String(id)) : null
    if (id && !pasts.includes(one)) throw new WorkError('그런 번호의 지난 일이 없다. works_past를 비워 불러 번호를 확인한다.')
    const rows = one ? this.#talk(one) : pasts.map(w => ({text: this.#row(w)}))
    if (!rows.length) return '이 일에서 볼 수 있는 지난 일이 없다.'
    const scope = 'past-' + randomUUID(), all = [...this.works.values()]
    const {texts, join} = reading('지난 일 ', rows)
    try {
      const out = work.protect ? await this.guard.mask(scope, {marked: false, texts, hide: this.#hidden(),
        known: [...all.filter(w => w.protect).map(w => w.id), ...this.#sharedScopes(work)]}) : await document({do: 'plain', texts, files: []}, run)
      const said = work.messages.findLast(m => m.who === 'teacher'); if (said && out.sensitive && !said.sensitive) { said.sensitive = true; this.save(work) } // 지난 일에서 읽은 민감한 내용도 교사의 이번 말에 표시한다
      return join(out.texts).replace(/[\[〔](\p{L}+?)(?:이름)?[1-9][0-9]{0,5}[\]〕]/gu, work.protect ? '($1)' : '$&')
    } finally { if (work.protect) await this.guard.delete(scope) }
  }
  // 이 일이 볼 수 있는 지난 일. 적어 둔 글만 보내기로 한 예약 일은 보지 않는다.
  // 보호를 끈 일에는 보호를 켠 일을 주지 않는다. 그 일에서 가려 보낸 이름과 묶음 이름이 여기서 그대로 나가게 된다.
  #pasts(work) { return work.bare ? [] : this.list().filter(w => w.id !== MAIN && w !== work && (work.protect || !w.protect)) }
  // 메인 대화의 도구가 물은 것에 답한다. 메인이 말하는 중일 때만 받는다.
  #answer(ask, gone) { return this.#inTurn(MAIN, MAIN, gone, run => this.#reply(run, ask)) } // 이름표를 함께 고치지 않게 하나씩 한다
  // 부탁을 key의 줄에 세워 하나씩 한다. 다른 일의 부탁은 기다리지 않는다.
  // 차례가 왔을 때 부탁한 그 말이 이미 끝났거나 도구가 기다리다 떠났으면(gone) 하지 않는다. 뒤늦게 문서가 바뀌거나 다음 말에 섞이지 않게 한다.
  #inTurn(key, id, gone, job) {
    const run = this.running.get(id)
    const still = () => { if (this.closing || !run || run.stopped || this.running.get(id) !== run || gone?.()) throw new WorkError('이미 끝나거나 멈춘 대화라 하지 않았다.') }
    const turn = (this.asking.get(key) || Promise.resolve()).then(() => { still(); return job(run, still) })
    const last = turn.catch(() => {}).then(() => { if (this.asking.get(key) === last) this.asking.delete(key) })
    this.asking.set(key, last)
    return turn
  }
  // 일의 표 도구가 부탁한 것. 가려진 값이 있어야 하는 정렬과 학번 나누기를 원래 값으로 하고, 결과는 다시 가려 AI 폴더에 둔다.
  #table(id, {path: name, ...ask}, gone) {
    return this.#inTurn(ask.do === 'kit' ? '학교 양식' : id, id, gone, async (run, still) => {
      const work = this.get(id), file = this.desk(work, RESULTS, path.basename(String(name)))
      if (ask.do === 'script') return this.#script(work, run, ask)
      if (ask.do === 'code') return this.#code(work, run, still, ask)
      if (ask.do === 'past') return this.#before(work, run, ask.work)
      if (ask.do === 'kit') return this.school.saveKit(this.desk(work), path.basename(String(name)), work.protect ? work.id : null) // 등록을 마친 시험지 양식을 학교 양식에 넣는다
      if (!/\.xlsx$/i.test(file) || !fs.existsSync(file)) throw new WorkError('결과 폴더에 그런 엑셀 파일이 없다.')
      const out = work.protect ? await this.guard.extra(work.id, 'table', {path: file, ask}, still) : await document({do: 'table', book: '', protect: false, path: file, ask}, run)
      if (out.problem) throw new WorkError(out.problem)
      return out.text
    })
  }
  // 교사가 스킬의 스크립트를 허락하거나 거둔다. 실행 사본을 미리 만들어 두고(처음 한 번 수십 초), 부품 목록이 있으면 다 받은 뒤에야 허락으로 적는다.
  async allowScripts(item, on) {
    if (!on) return this.hermes.allow(item, false)
    const needs = this.hermes.keep(item), revoked = this.hermes.revoked.get(item.id)
    for (const program of new Set(item.scripts.map(name => /\.py$/i.test(name) ? 'python' : 'node'))) this.box.ready(program).catch(console.error)
    try {
      for (const need of needs) {
        const done = await this.box.fetch(need).catch(error => { console.error(error); return {ok: false} })
        if (!done.ok) throw new WorkError(done.kind === '지원 안 됨' ? '이 PC에서는 스킬의 부품을 받을 수 없어 스크립트를 허락하지 않았습니다.' : '스킬의 부품을 받지 못해 스크립트를 허락하지 않았습니다. 인터넷 연결을 확인하고 다시 해 주세요. 연결이 되는데도 안 되면 이 앱에서 받을 수 없는 부품입니다.')
      }
      if (this.hermes.revoked.get(item.id) !== revoked) throw new WorkError('부품을 받는 사이 스킬을 끄거나 허락을 거두어 허락하지 않았습니다.')
      this.hermes.allow(item, true) // 받는 사이 스킬이 바뀌었으면 여기서 오류가 난다
    } catch (error) { this.hermes.drop(item); throw error }
  }
  // 켜 둔 스킬의 스크립트를 격리 자리에서 돌린다. 교사가 허락한 스킬만, 허락한 때의 사본으로 돈다.
  // 넣는 것은 AI가 작업 폴더에 적어 둔 글 파일뿐이라 스크립트는 AI가 이미 아는 것만 본다. 결과도 글 파일만 작업 폴더로 돌아온다.
  async #script(work, run, {skill, script, files = [], args = []}) {
    const ok = this.hermes.runnable(String(skill), String(script))
    if (ok.why === '없음') throw new WorkError('켜 둔 스킬에 그런 스크립트가 없다. skill_view로 스킬과 파일 이름을 확인한다.')
    if (ok.why) throw new WorkError('교사가 이 스킬의 스크립트를 돌려도 된다고 하지 않았다. 스크립트 없이 할 수 있으면 그렇게 하고, 아니면 목록의 배운 것에서 이 스킬의 스크립트를 허락할 수 있다고 교사에게 알린다.')
    if (!Array.isArray(files) || !Array.isArray(args) || args.length > 20 || args.some(a => typeof a !== 'string' || a.length > 200)) throw new WorkError('files와 args는 짧은 글의 목록으로 적는다.')
    const given = files.map(name => ({name: path.basename(String(name)), at: this.desk(work, DRAFTS, path.basename(String(name)))}))
    if (given.some(f => !PLAIN.test(f.name) || !fs.statSync(f.at, {throwIfNoEntry: false})?.isFile())) throw new WorkError('넣을 파일은 작업 폴더 바로 아래의 json, csv, txt, md 파일만 된다. 자료의 내용이 필요하면 file_read로 읽어 필요한 값을 작업 폴더에 적은 뒤 넣는다.')
    const done = await this.box.run({...ok, args, files: given.map(f => ({name: f.name, text: fs.readFileSync(f.at, 'utf8')}))}, run)
    if (!done.ok) throw new WorkError({'지원 안 됨': '이 PC에서는 스크립트를 돌릴 수 없다. 스크립트 없이 한다.', '부품 없음': '이 스킬의 부품을 받지 못했다. 목록의 배운 것에서 스크립트 허락을 거두었다가 다시 허락하면 받는다고 교사에게 알린다.', '시간 초과': '스크립트가 시간 안에 끝나지 않아 멈췄다.', '스크립트 오류': '스크립트가 오류로 끝났다. 넣은 파일의 꼴과 인수를 스킬의 설명과 맞춰 본다.',
      '결과 거절': '스크립트가 결과를 내지 않았거나 json, csv, txt, md가 아닌 것을 냈다. 문서 파일은 스크립트로 만들지 않고 문서 도구로 만든다.', '멈춤': '이미 끝나거나 멈춘 대화라 하지 않았다.'}[done.kind] || '스크립트를 돌리지 못했다.')
    const out = this.desk(work, DRAFTS, '스크립트 결과')
    fs.mkdirSync(out, {recursive: true})
    for (const file of done.files) fs.writeFileSync(path.join(out, file.name), file.text)
    return `돌렸다. 결과 파일: ${done.files.map(f => `작업/스크립트 결과/${f.name}`).join(', ')}. file_read로 읽는다.`
  }
  // AI가 짠 코드를 격리 자리에서 돌린다. 코드는 AI 폴더(가린 사본)의 사본만 보고 인터넷은 막혀 있어, AI가 이미 볼 수 있는 것보다 더 보지 못한다. 그래서 교사에게 묻지 않는다.
  // 결과와 작업 폴더에서 달라진 파일만 가져온다. 결과 폴더의 문서는 열리는지 먼저 본다. 깨진 문서가 섞이면 이 말의 다른 결과까지 거두지 못한다.
  // pictures: 교사가 넣은 사진의 원본도 함께 놓는다. 사진 속 이름은 가릴 수 없어, 보호를 켠 일이면 막지 않고 교사에게 한 번 알린다(#warn).
  async #code(work, run, still, {code, packages = [], seconds = 120, pictures = false}) {
    if (typeof code !== 'string' || !code.trim()) throw new WorkError('code에 돌릴 파이썬 코드를 적는다.')
    if (!Array.isArray(packages) || packages.length > 20 || packages.some(p => typeof p !== 'string' || !PACKAGE.test(p))) throw new WorkError('packages는 "pandas"나 "pandas==2.3.3"처럼 PyPI의 이름과 판으로 적는다.')
    const rooms = Object.fromEntries([SOURCES, FORMS, SHARED, DRAFTS, RESULTS].map(name => [name, this.desk(work, name)]).filter(([, at]) => fs.existsSync(at)))
    if (pictures === true) { if (!fs.existsSync(this.folder(work, PICTURES))) throw new WorkError('이 일에는 교사가 넣은 사진이 없다.'); rooms[PICTURES] = this.folder(work, PICTURES); this.#warn(work, '사진') }
    const mark = name => { const stat = fs.statSync(this.desk(work, name), {throwIfNoEntry: false}); return stat && `${stat.size} ${stat.mtimeMs}` }
    const was = new Map(Object.entries(rooms).filter(([name]) => name !== PICTURES).map(([, at]) => at).flatMap(at => fs.readdirSync(at, {recursive: true, withFileTypes: true})).filter(f => f.isFile()).map(f => path.relative(this.desk(work), path.join(f.parentPath, f.name)).split(path.sep).join('/')).map(name => [name, mark(name)]))
    const done = await this.box.code({code, rooms, back: [DRAFTS, RESULTS], packages, seconds: Math.min(Math.max(Number(seconds) || 120, 1), 1800)}, async (files, place) => {
      for (const {name, at} of files) {
        const result = name.startsWith(RESULTS + '/')
        const media = MEDIA.test(name)
        if (result && !/^[^/~.][^/]*\.\w+$/.test(name.slice(RESULTS.length + 1)) || result && !media && !/\.(hwpx|xlsx|pptx)$/i.test(name)) return {ok: false, why: `${name}: ${RESULTS} 폴더 바로 아래에는 hwpx, xlsx, pptx 문서와 pdf, mp4, webm, gif, png, jpg, webp, mp3, wav, m4a, zip만 둔다. 교사는 이 폴더의 것만 본다. 프로그램 코드는 zip으로 묶고, 중간 파일은 ${DRAFTS} 폴더에 쓰고, 화면 도구는 tool_build로 만든다.`}
        // 작업 폴더의 파일도 다음 말을 보낼 때 다시 읽어 가린다(#placed). 그때 읽지 못하면 일이 이어지지 않으므로 같은 읽기로 먼저 본다
        try {
          if (result && !media) await document({do: 'read', path: at}, run)
          if (media && !whole(name, fs.readFileSync(at))) throw new Error('다 쓰지 못한 파일')
          if (PLACED.test(name)) await document({do: 'shown', files: [at]}, run)
        } catch { still(); return {ok: false, why: `${name}: 읽을 수 없는 파일이라 가져오지 않았다. 만드는 코드를 고친다.`} }
      }
      still()
      // 모두 두거나 하나도 두지 않는다. 덮을 것을 먼저 코드가 닿지 못한 자리에 떠 두고, 그사이 바뀐 것이 없을 때만 한꺼번에 둔다
      const moves = files.map(({name, at}, n) => ({name, at, to: this.desk(work, name), old: was.has(name) && path.join(place, `전${n}`)})), put = []
      try {
        for (const {to, old} of moves) old ? fs.copyFileSync(to, old) : fs.mkdirSync(path.dirname(to), {recursive: true})
        const moved = moves.find(({name}) => mark(name) !== was.get(name))
        if (moved) return {ok: false, why: `코드가 도는 사이 ${moved.name} 파일이 바뀌어 가져오지 않았다. 다시 돌린다.`}
        for (const move of moves) { put.push(move); fs.copyFileSync(move.at, move.to) }
      } catch (error) {
        console.error(error)
        const left = put.filter(({to, old}) => { try { old ? fs.copyFileSync(old, to) : fs.rmSync(to, {force: true}) } catch (error) { console.error(error); return true } })
        return {ok: false, why: `파일을 두지 못해 가져오지 않았다. 다른 프로그램에서 열려 있으면 교사에게 닫아 달라고 한다.${left.length ? ` 다음 파일은 전으로 되돌리지 못했으니 열어서 확인한다: ${left.map(f => f.name).join(', ')}` : ''}`}
      }
      return {files: files.map(f => f.name)}
    }, run)
    const said = done.text ? `\n찍은 글:\n${done.text}` : ''
    if (done.ok) return `돌렸다. ${done.files.length ? `새로 쓰거나 고친 파일: ${done.files.join(', ')}` : '새로 쓰거나 고친 파일은 없다.'}${said}`
    throw new WorkError((done.why || {'지원 안 됨': '이 PC에서는 코드를 돌릴 수 없다. 문서 도구로 한다.', '부품 없음': 'packages에 적은 것을 받지 못했다. 이름을 확인하거나 이미 있는 것으로 한다.', '코드 오류': '코드가 오류로 끝났다. 파일은 바뀌지 않았다.', '시간 초과': '시간 안에 끝나지 않아 멈췄다. 파일은 바뀌지 않았다.',
      '출력 초과': '너무 많이 찍거나 써서 멈췄다. 파일은 바뀌지 않았다.', '결과 거절': '파일을 너무 많이 만들었거나 링크를 만들어 가져오지 않았다.', '멈춤': '이미 끝나거나 멈춘 대화라 하지 않았다.'}[done.kind] || '코드를 돌리지 못했다. 파일은 바뀌지 않았다.') + said)
  }
  // 메인 대화의 도구에 줄 글을 메인의 가명으로 가린다. 민감한 내용이 있었으면 교사의 이번 말에 표시한다.
  async #shown(main, label, rows) {
    const {texts, join} = reading(label, rows)
    const now = main.status, out = await this.#send(main, texts, {files: false}).finally(() => { const run = this.running.get(MAIN); if (run) run.sending = false }) // 도구의 답이라 따로 보내지 않는다
    main.status = now; main.messages.findLast(m => m.who === 'teacher').sensitive ||= out.sensitive; this.save(main)
    return join(out.texts)
  }
  async #reply(run, {do: what, work: id, text, files = [], since = '', until = ''}) {
    const main = this.get(MAIN), live = () => { if (this.closing || !run?.open || run.stopped) throw new WorkError('이미 끝나거나 멈춘 대화라 하지 않았다.') }
    live()
    const work = id ? this.works.get(id) : null
    if (id && (!work || work === main)) throw new WorkError('그런 번호의 일이 없다. works_list로 번호를 확인한다.')
    if (what === 'list') {
      const rows = work ? this.#talk(work) : this.list().filter(w => w !== main).map(w => ({text: this.#row(w)}))
      if (!rows.length) return '아직 맡긴 일이 없다.'
      return this.#shown(main, '일 ', rows)
    }
    // 교사가 적어 둔 맡은 일. 기간 없이 물으면 업무분장도 함께 준다. 물은 기간의 남은 일만 이 PC에서 골라, 메인 대화의 가명으로 가려 준다.
    if (what === 'duties') {
      if (![since, until].every(day => !day || realDay(day))) throw new WorkError('since와 until은 2027-03-19처럼 달력에 있는 날짜로 준다.')
      const rows = this.school.duties().filter(d => !d.done && (!since || d.due >= since) && (!until || d.due && d.due <= until)).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).map(d => `${d.due || '마감 없음'} | ${d.text}`)
      const charge = since || until ? '' : this.school.charge(), head = charge ? ['업무분장(교사가 적어 둔 글)', ...charge.split('\n').filter(line => line.trim()), ''] : []
      if (!rows.length && !charge) return `교사가 맡은 일 화면에 적어 둔 것 가운데 ${since || until ? '그 기간에 마감인 ' : ''}남은 일이 없다. 적어 두지 않은 일은 알 수 없다.`
      return this.#shown(main, '맡은 일 ', [...head, ...(rows.length ? ['마감 | 교사가 적어 둔 일', ...rows] : ['마감을 적어 둔 남은 일은 없다.'])].map(text => ({text})))
    }
    if (what !== 'tell') throw new WorkError('할 수 없는 요청이다.')
    if (work && !work.protect) throw new WorkError('교사가 이름 바꾸기를 끈 일이라 여기서 시킬 수 없다. 그 일을 직접 열어 말해 달라고 알린다.')
    if (work && this.running.has(id)) throw new WorkError('그 일은 지금 하는 중이다. 끝난 뒤에 시킬 수 있다고 교사에게 알린다.')
    const kept = this.#given(main), given = files.map(f => kept.find((_, n) => 'f' + (n + 1) === f))
    if (!given.every(Boolean)) throw new WorkError('그런 번호의 자료가 없다.')
    const {texts, ...back} = await this.#restoreTexts(main, {text})
    // 교사가 직접 적은 표기는 AI가 지어낸 것이 아니다.
    const unknown = back.unknown.filter(mark => !main.messages.some(m => m.who === 'teacher' && m.text?.includes(mark)))
    if (unknown.length) {
      const at = text.indexOf(unknown[0])
      throw new WorkError(`앱이 준 적 없는 표시가 있다. ${at + 1}번째 글자에서 시작하는 ${text.slice(at, at + unknown[0].length)} 표시를 빼고 다시 시킨다.`)
    }
    live()
    const paths = given.map(name => this.folder(main, SOURCES, name))
    const job = work ? {work, done: this.say(id, texts.text, null, paths, {via: true})} : this.start(texts.text, paths, {via: true, ai: main.ai || 'chatgpt', skip: main.skip || []})
    const told = {who: 'told', work: job.work.id, text: texts.text, at: now(), open: true}
    main.messages.push(told)
    job.done.catch(console.error).then(() => this.#report(told)).catch(console.error)
    this.save(main)
    return `시켰다. 일 번호: ${job.work.id}`
  }
  // 시킨 일이 끝나면 그 답과 새로 만든 문서를 메인 대화에 보인다. AI는 다음에 교사가 말할 때 함께 듣는다.
  #report(told) {
    const main = this.get(MAIN), work = this.get(told.work)
    const documents = work.documents.filter(d => d.versions.at(-1).at >= told.at).map(d => ({name: d.name, version: d.versions.at(-1).n}))
    told.open = false
    main.messages.push({who: 'work', work: work.id, state: work.state, row: this.#row(work), text: work.messages.at(-1).text, fail: work.messages.at(-1).fail, numbers: work.messages.at(-1).numbers, asks: work.messages.at(-1).asks, next: work.messages.at(-1).next, documents, at: now(), read: false})
    this.save(main)
  }

  #general(work, text, prior = []) { return this.#fresh(work, () => this.#general_(work, text, prior)) }
  async #general_(work, text, prior) {
    if (!this.warm.has(work.id)) this.#early(work) // 미리 열어 둔 대화가 없으면 글을 가리는 동안 연결부터 켠다
    await this.#collect(work, '아테나가 만듦') // 지난번에 올리지 못한 것이 있으면 먼저 올린다
    const linked = this.running.get(work.id).linked
    const held = work.documents.find(d => d.pending && d.pending !== linked?.pending)
    if (held) throw new WorkError(`"${held.name}" 문서에 확인을 기다리는 바꿀 내용이 있습니다. 먼저 적용하거나 버려 주세요.`)
    if (linked && (linked.doc.pending || linked.doc.versions.at(-1)).n !== linked.version)
      throw new WorkError('그 사이 선택한 문서가 바뀌어 연동을 멈췄습니다.')
    const first = !work.project && !work.projectChosen
    const keepProject = work.projectChosen && !work.messages.some(m => m.who === 'agent')
    const pasts = this.#pasts(work)
    const hidden = work.protect ? this.#hidden() : []
    const projects = [...new Set(pasts.filter(w => w.shareable && w.project).map(w => w.project))]
      .filter(name => !this.#projectWords([name], hidden).length)
    const past = this.#past(work)
    this.#step(work, '기억과 스킬을 살피는 중'); await this.hermes.vet()
    // 담당 설명도 전문을 이 일의 이름표로 가린 뒤에 줄인다. 이름을 가린 담당은 위임 표시에도 같은 번호를 쓴다.
    const team = this.hermes.roles(), texts = {text, past, projects: projects.join(', '), project: work.project}
    // 멈춘 첫 말의 앞머리도 목록에만 둔다. 분류가 없는 답을 받은 뒤에도 임시 제목은 보내지 않는다.
    if (work.named) texts.title = work.title
    else if (!first) texts.label = confirmedTitle(work)
    team.forEach(({label, does, skill}, i) => {
      if (skill) Object.assign(texts, {['담당' + i]: label, ['설명' + i]: does, ['스킬' + i]: skill})
    })
    const out = await this.#send(work, texts)
    const roles = team.map((role, i) => {
      if (!role.skill) return role
      const does = out.texts['설명' + i]
      return {seat: role.seat, label: out.texts['담당' + i] === role.label ? role.label : '담당' + (i + 1),
        does: work.protect ? cut(does, 80) : does.slice(0, 80), skill: out.texts['스킬' + i] === role.skill ? role.skill : undefined}
    })
    await this.#ready(work)
    const recap = work.recap && out.texts.past
    if (recap) work.messages.findLast(m => m.who === 'teacher').recap = true // 고쳐서 다시 보낼 때 본다(#cutFrom)
    work.recap = false
    const forms = Object.values(work.desk.forms).filter(f => !f.shared).map(f => f.as), shared = Object.values(work.desk.forms).filter(f => f.shared).map(f => f.as)
    // 메인이 시킨 일은 메인이 지난 일을 이미 보았다. 바로 연 일은 첫 말에 스스로 보게 한다.
    const look = work.messages.length === 1 && !work.messages[0].via && pasts.length > 0
    const prompt = prompts.general({out, work, recap, first, forms, shared, roles, look, late: this.#unguided(work)})
    this.#step(work, 'AI의 답을 기다리는 중')
    const raw = await this.#tell(work, prompt, out, {budget: this.budget, text, roles, live: true})
    const back = await this.#restoreTexts(work, {raw})
    let {text: answer, missed, ...rest} = summary(back.texts.raw)
    const found = answer.match(first ? /(?:^|\n)\[[^\]\n]+\][ \t]*([^|\n]+)\|[ \t]*([^|\n]+)\s*$/ : /\n?\[분류\]\s*([^|\n]+)\|\s*([^\n]+)\s*$/) // 첫 답에는 [분류] 자리에 [세특]처럼 업무 이름을 적을 때가 있다
    if (found && (first || !found.index || found[0][0] === '\n')) {
      answer = answer.slice(0, found.index).trim()
      const next = this.#projectName(found[1]), previous = work.project, title = work.title
      if (!work.projectChosen) {
        work.project = next
        // 이름이 든 프로젝트 이름은 다른 일을 맡길 때 보내지 않는다.
        work.shareable = raw.includes(`] ${work.project}`)
      } else if (!keepProject && next && next !== work.project) {
        work.project = this.#projectKey(next)
      }
      if (!work.named) Object.assign(work, {title: cut(found[2].trim(), 60), classifiedTitle: true})
      if (!first && !answer) {
        const changed = !keepProject && (work.project !== previous || work.title !== title)
        answer = `${changed ? '이 일의 분류를 바꿨습니다. ' : ''}프로젝트는 "${work.project}", 일 이름은 "${work.title}"입니다.`
      }
    }
    if (!answer.trim()) answer = missed ? '맞추지 못한 문서가 있습니다.' : '일은 끝났지만 답 글이 비어 있습니다. 필요하면 다시 물어봐 주세요.'
    if (await this.hermes.vet()) answer += '\n\n학생 정보가 들어 있어 기억에서 뺀 것이 있습니다.'
    const {changed, unknown: left} = await this.#collect(work, '아테나가 만듦'), unknown = [...new Set([...prior, ...back.unknown, ...left])]
    return {text: answer + leftover(unknown), ...rest, documents: changed, ...(missed && {missed})}
  }

  // 짚은 곳을 고치고, 인원이나 금액처럼 다른 문서에도 적힌 사실이 바뀌었으면 이어서 다른 문서도 맞춘다.
  async #spot(work, text, spot) {
    const {related, paste, unknown, ...done} = await this.#fresh(work, () => this.#edit(work, text, spot))
    const own = paste ? `\n\n**고친 기안문 본문**\n\`\`\`기안문\n${paste}\n\`\`\`` : ''
    if (!related) return {...done, text: done.text + leftover(unknown) + own}
    const ask = [`방금 "${spot.document}"에서 ${spot.more?.length ? `${picks(spot).length}곳` : '한 곳'}을 선택해 고쳤고 그 문서는 끝났다. 바뀐 사실: ${related}`,
      ...done.changes.map(c => `- ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`),
      '이 일의 다른 문서와 앞에서 준 기안문에 같은 사실이 있으면 거기서 나온 금액까지 맞춰 고쳐 줘. 이 변경과 상관없는 곳은 그대로 둬.',
      '고쳐야 하는데 끝내 고치지 못한 문서가 있으면 답 끝의 정리 블록에 "못 맞춘 문서": ["파일 이름"]을 넣어 줘. 같은 사실이 없어 고칠 것이 없던 문서는 넣지 않아.',
      '고치지 못한 문서를 대신할 새 문서나 앞에서 준 적 없는 기안문은 만들지 마.'].join('\n')  // 검증 1차: 못 고친 문서 대신 새 파일이 결과에 남고, 시키지 않은 기안문 본문이 붙었다
    const resume = {text: ask, document: spot.document, version: done.documents[0].version}
    const doc = this.#doc(work, spot.document)
    this.running.get(work.id).linked = {doc, version: resume.version, pending: doc.pending}
    try {
      const rest = await this.#general(work, ask, unknown)
      return {...done, text: `${done.text}\n\n${rest.text}${rest.text.match(DRAFT) ? '' : own}`, asks: rest.asks, ...(rest.next && {next: rest.next}), numbers: [...done.numbers, ...rest.numbers.filter(n => !done.numbers.some(d => d.what === n.what && d.after === n.after))], documents: [...done.documents, ...rest.documents], ...(rest.missed && {missed: rest.missed, resume})}
    } catch (error) {
      if (this.running.get(work.id).stopped) throw error
      const known = error instanceof WorkError
      if (!known) console.error(error)
      // 짚은 문서는 고친 대로 보이고, 일은 끝내지 못한 것으로 남긴다. 다시 하면 같은 말로 다른 문서만 맞춘다.
      const collected = this.running.get(work.id).collected
      work.messages.push({who: 'agent', at: now(), ...done, text: done.text + leftover(unknown.filter(mark => !collected.unknown.has(mark))) + own})
      throw Object.assign(new WorkError(`선택한 문서는 고쳤지만 다른 문서는 맞추지 못했습니다. ${known ? error.message : '앱에 문제가 생겼습니다.'}`, known && error.kind || 'again'), {resume})
    }
  }
  async #edit(work, text, spot) {
    const doc = this.#doc(work, spot.document), current = doc.versions.at(-1)
    if (current.n !== spot.version) throw new WorkError('한글에서 저장한 새 버전이 있습니다. 확인하고 다시 선택해 주세요.')
    const source = this.folder(work, VERSIONS, current.file)
    const {spots} = await document({do: 'read', path: source}, this.running.get(work.id))
    const picked = picks(spot), many = picked.length > 1
    if (picked.some(p => spots[p.spot] !== p.text)) throw new WorkError('선택한 곳의 글이 달라졌습니다. 다시 선택해 주세요.')
    let keys = Object.keys(spots).filter(key => spots[key] || picked.some(p => p.spot === key))
    const at = picked.map(p => keys.indexOf(p.spot)), cut = keys.length > 1500 // 긴 명단이나 예산표는 맨 앞과 짚은 곳 둘레만 보낸다
    if (cut) keys = keys.filter((_, i) => i < 100 || at.some(a => Math.abs(i - a) < 700 / at.length))
    const sheet = /\.xlsx$/i.test(doc.name), formulas = picked.filter(p => sheet && p.text.startsWith('='))
    const shown = many ? formulas.map(p => `${p.spot} 칸은 ${p.shown || ''}`).join(', ') : String(formulas[0]?.shown || '')
    const given = work.messages.findLast(m => m.who === 'teacher').files || []
    // 앞에서 준 기안문 본문. 짚어 고친 숫자가 거기에도 있으면 함께 고친다.
    const draft = this.#draft(work)
    const others = work.documents.filter(d => d !== doc).map(d => d.name).join(', ')
    const out = await this.#send(work, {text, name: doc.name, shown, draft, others, ...Object.fromEntries(keys.map(key => ['자리 ' + key, spots[key]]))}, {files: given.length ? 'given' : false})
    const masked = Object.fromEntries(keys.map(key => [key, out.texts['자리 ' + key]]))
    // 함께 넣은 자료는 AI 폴더에 놓인 가린 사본을 글로 읽어 안내문에 넣는다. 잘라 보내면 틀린 값을 옮길 수 있어 길면 보내지 않는다.
    const material = []
    for (const name of given) {
      const as = work.desk.sources[name]
      if (!as) throw new WorkError(`${name}: 자료를 읽지 못했습니다. 다시 넣어 주세요.`)
      material.push({name: as, text: (await document({do: 'text', path: this.desk(work, SOURCES, as)}, this.running.get(work.id)).catch(error => {
        if (work.protect || this.running.get(work.id)?.stopped) throw error
        return {text: '(글로 읽지 못하는 파일이다. 내용을 짐작하지 않는다.)'} // 보호를 끈 일은 읽지 못하는 파일도 받는다
      })).text})
    }
    if (material.reduce((n, f) => n + f.text.length, 0) > 30000) throw new WorkError('자료가 길어 선택한 곳과 함께 볼 수 없습니다. 넣은 자료는 이 일에 남아 있으니 선택을 해제하고 말로 시켜 주세요.')
    work.status = '고칠 글을 정하는 중'; this.save(work)
    const prompt = prompts.edit({out, work, picked, masked, sheet, shown, draft, others, cut, material})
    prompt.text += '\n선택 밖은 문맥이다. 같은 문서에서 선택한 곳과 똑같은 사실을 함께 바꾸는 경우에만 그 값도 고치고 JSON의 "related"에 바뀐 사실을 명시하라. 선택 밖의 문장이나 모양은 바꾸지 않는다.'
    await this.hermes.vet()
    const plan = parseEdits(await this.#tell(work, prompt, out, {budget: 180, tools: false}), masked, picked)
    const {texts: real, unknown} = await this.#restoreTexts(work, {note: plan.note, why: plan.why || '', paste: plan.paste || '', related: plan.related || '', ...Object.fromEntries(plan.edits.map(e => ['자리 ' + e.spot, e.after])), ...Object.fromEntries(plan.formats.map((f, k) => ['모양 ' + k, f.text || '']))})
    plan.note = real.note
    plan.edits = plan.edits.map(e => ({spot: e.spot, before: spots[e.spot], after: real['자리 ' + e.spot]})).filter(e => e.before !== e.after)
    plan.formats = plan.formats.map((f, k) => ({...f, text: real['모양 ' + k]})) // 가린 이름을 짚었으면 실제 문서의 이름으로
    if (!plan.edits.length && !plan.formats.length) return {text: plan.note || '고칠 곳이 없습니다.', unknown, documents: []}
    this.absorb(work)
    if (doc.versions.at(-1).n !== current.n) throw new WorkError('고치는 동안 한글에서 문서가 바뀌었습니다. 다시 선택해 주세요.')
    work.status = '새 버전을 만드는 중'; this.save(work)
    const made = this.#nextFile(work, doc)
    const result = await document({do: 'apply', path: source, target: this.folder(work, VERSIONS, made.file), edits: plan.edits, formats: plan.formats}, this.running.get(work.id))
    if (this.running.get(work.id).stopped) {
      fs.rmSync(this.folder(work, VERSIONS, made.file), {force: true})
      throw new WorkError('일을 멈췄습니다.')
    }
    const body = unknown.filter(mark => plan.edits.some(e => e.after.includes(mark)) || plan.formats.some(f => f.text.includes(mark)))
    const left = [...new Set([...inFilename(work, doc, current), ...body])]
    const notice = this.#publish(work, doc, made, {note: text, changes: result.changed, hold: true, ...(left.length && {unknown: left})})
    if (notice) plan.note = notice
    const run = this.running.get(work.id)
    for (const mark of left) run.collected.unknown.add(mark)
    run.done = ' 선택한 문서는 이미 고쳤습니다.'
    return {text: plan.note, unknown: [...new Set([...unknown, ...left])], paste: real.paste, related: others && real.related, documents: [{name: doc.name, version: made.n}], changes: result.changed, numbers: parsed(real.why)}
  }

  #draft(work) { return work.messages.filter(m => m.who === 'agent').flatMap(m => [...m.text.matchAll(DRAFT)].map(c => c[1])).at(-1) || '' }
  #doc(work, name) {
    const doc = work.documents.find(d => d.name === name)
    if (!doc) throw new WorkError('없는 문서입니다.')
    return doc
  }
  #nextFile(work, doc) {
    // 이미 있는 파일은 지우지 않고 다음 번호를 쓴다. 기록되지 못한 판일 수 있다.
    for (let n = (doc.versions.at(-1)?.n || 0) + 1; ; n++) {
      const file = path.join(doc.name, `${n}${path.extname(doc.name)}`)
      if (!fs.existsSync(this.folder(work, VERSIONS, file))) return {n, file}
    }
  }
  // 새 판을 결과 폴더의 최신본으로 올린다. 지금 파일을 먼저 옆으로 옮겨 확인하므로
  // 그 사이 한글에서 저장한 내용을 덮어쓰지 않는다.
  // hold: AI가 고친 것. 편집 전 확인하기를 켰고 있던 문서를 고친 것이면, 교사의 파일도 판 목록도 그대로 두고 문서에 기다리는 판(doc.pending)으로만 적어 둔다.
  // 판 목록에는 교사의 파일에 들어간 판만 있어, 검산, 도구, 내보내기, 다음 요청은 적용된 것만 본다.
  // 새 문서, 예약한 일, 도구, 교사가 직접 누른 되돌리기는 묻지 않는다.
  #publish(work, doc, made, {hold = false, ...extra}) {
    const source = this.folder(work, VERSIONS, made.file), target = this.folder(work, RESULTS, doc.name), latest = doc.versions.at(-1)
    const version = {n: made.n, file: made.file, hash: hash(source), at: now(), ...(latest?.setuk && {setuk: true}), ...extra}
    const canHold = hold && latest && !work.timed && !TOOL.test(doc.name)
    if (canHold && (this.running.get(work.id)?.linked?.pending || this.confirming?.())) {
      if (fs.existsSync(target) && hash(target) !== latest.hash) { fs.rmSync(source, {force: true}); throw new WorkError('한글에서 저장한 내용이 있어 바꾸지 않았습니다. 새 버전을 확인하고 다시 말해 주세요.') }
      doc.pending = version
      this.save(work)
      return
    }
    try { this.#place(work, doc, source, latest, !canHold) }
    catch (error) {
      if (!canHold || !error.placement) throw error
      doc.pending = {...version, locked: error.placement === 'locked', reason: error.placement, why: error.message}
      this.save(work)
      return error.message
    }
    doc.versions.push(version)
    this.#copyOut(work, doc, version)
    if (TOOL.test(doc.name)) fs.rmSync(target, {force: true}) // 도구는 교사의 결과 폴더에 두지 않는다. 거기서 눌러 열면 브라우저에서 가두지 않은 채 돈다
    this.save(work)
  }
  // 이번 일에 놓지 않을 학교 양식과 공통 자료를 정한다. 다음에 보낼 때부터 따른다.
  skipForms(id, skip) {
    const work = this.get(id)
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 바꿔 주세요.')
    const list = [...new Set((Array.isArray(skip) ? skip : []).filter(s => typeof s === 'string'))].slice(0, 200)
    if (list.length) work.skip = list; else delete work.skip
    this.save(work)
  }
  // 빈 프로젝트도 남기는 화면용 목록. AI에 알릴 후보는 #general_에서 따로 고른다.
  projects() {
    return [...new Set([...this.savedProjects, ...this.list().filter(w => w.id !== MAIN && w.project).map(w => w.project)])]
  }
  #projectName(name) { return cut(String(name || '').replace(/\s+/g, ' ').trim(), 40) }
  #selectedProject(name) { return this.#projectName(name) ? this.#projectKey(name) : '' }
  #projectKey(name) {
    // 예전 자동 분류는 연속 공백도 구별했다. 목록에서 직접 고른 키가 있으면 그 일을 우선한다.
    const next = this.#projectName(name)
    if (!next) throw new WorkError('프로젝트 이름을 적어 주세요.')
    const names = this.projects()
    if (names.includes(name)) return name
    if (names.includes(next)) return next
    return names.find(p => this.#projectName(p).toLowerCase() === next.toLowerCase()) || next
  }
  #saveProjects(names) {
    fs.writeFileSync(this.projectsFile + '.tmp', JSON.stringify(names))
    fs.renameSync(this.projectsFile + '.tmp', this.projectsFile)
    this.savedProjects = names
  }
  addProject(name) {
    const project = this.#projectKey(name)
    if (!this.savedProjects.includes(project)) this.#saveProjects([...this.savedProjects, project])
    return project
  }
  #assignProject(work, project) {
    if (!work.named && confirmedTitle(work)) work.classifiedTitle = true
    // 교사가 정한 이름은 직접 입력한 실명일 수 있다. 소속을 뺀 선택도 다음 말에 자동 분류하지 않는다.
    Object.assign(work, {project, projectChosen: true, shareable: false})
    this.save(work, work.updated)
  }
  moveProject(id, project) {
    if (id === MAIN) throw new WorkError('메인 대화는 프로젝트로 옮길 수 없습니다.')
    const work = this.get(id)
    if (work.state === 'working') throw new WorkError('지금 하는 일이 끝난 뒤에 옮길 수 있습니다.')
    const next = this.#projectName(project) ? this.addProject(project) : ''
    this.#assignProject(work, next)
    return next
  }
  renameProject(from, to) {
    from = this.#projectKey(from); to = this.#projectName(to)
    if (!to) throw new WorkError('프로젝트 이름을 적어 주세요.')
    if (from !== to) this.#changeProject(from, to)
    return to
  }
  dropProject(name) { this.#changeProject(this.#projectKey(name), '') }
  #changeProject(from, to) {
    const members = [...this.works.values()].filter(w => w.id !== MAIN && w.project === from)
    if (members.some(w => w.state === 'working'))
      throw new WorkError(to ? '지금 하는 일이 끝난 뒤에 바꿀 수 있습니다.' : '지금 하는 일이 끝난 뒤에 없앨 수 있습니다.')
    if (to && this.projects().some(p => p !== from && this.#projectName(p).toLowerCase() === to.toLowerCase()))
      throw new WorkError('같은 이름의 프로젝트가 이미 있습니다.')
    const names = this.savedProjects.map(p => p === from ? to : p).filter(Boolean)
    if (to && !names.includes(to)) names.push(to)
    this.#saveProjects(names)
    if (Object.hasOwn(this.places, from)) {
      if (to) this.places[to] = this.places[from]
      delete this.places[from]
      this.#savePlaces()
    }
    for (const work of members) this.#assignProject(work, to)
    const main = this.get(MAIN)
    if (main.projectHide?.length) {
      main.projectHide = this.#projectWords(this.projects(), main.projectHide)
      this.save(main, main.updated)
      this.hermes.syncGuard()
    }
  }
  #savePlaces() {
    fs.writeFileSync(this.placesFile + '.tmp', JSON.stringify(this.places))
    fs.renameSync(this.placesFile + '.tmp', this.placesFile)
  }
  setPlace(project, folder) {
    if (!project) throw new WorkError('프로젝트가 정해진 일에서만 사본 폴더를 고를 수 있습니다.')
    if (folder && this.inside(path.join(folder, 'x'))) throw new WorkError('아테나가 쓰는 폴더에는 사본을 둘 수 없습니다. 다른 폴더를 골라 주세요.')
    if (folder) this.places[project] = folder; else delete this.places[project]
    this.#savePlaces()
  }
  // 교사의 결과 폴더에 놓은 판을 프로젝트의 사본 폴더에도 둔다. 거기 같은 이름의 파일이 아테나가 둔 것이 아니면 덮어쓰지 않고 다른 이름으로 둔다.
  #copyOut(work, doc, version) {
    const folder = work.project && this.places[work.project], source = this.folder(work, VERSIONS, version.file)
    if (!folder || TOOL.test(doc.name)) return
    // 세특 초안은 통째로 내보내지 않는다(다른 곳에 저장과 같다). 엑셀은 열어 보고 세특이 아닐 때만 둔다.
    if (/\.xlsx$/i.test(doc.name)) return void this.#setuk(work, doc.name, doc).then(out => {
      if (!version.setuk && doc.versions.at(-1) === version && out.path === source) {
        this.#copyTo(work, doc, folder, source); this.save(work)
      }
    }).catch(console.error)
    this.#copyTo(work, doc, folder, source)
  }
  #copyTo(work, doc, folder, source) {
    const mine = work.copied?.at === folder ? work.copied.files : {} // 폴더를 바꿨으면 거기 있는 것은 아테나가 둔 것이 아니다
    try {
      const {name, ext} = path.parse(doc.name), target = path.join(folder, doc.name)
      let to = target
      if (fs.existsSync(target) && hash(target) !== mine[doc.name]) for (let n = 1; ; n++) { to = path.join(folder, `${name} (아테나 ${n})${ext}`); if (!fs.existsSync(to)) break }
      fs.copyFileSync(source, to)
      if (to === target) work.copied = {at: folder, files: {...mine, [doc.name]: hash(source)}}
      else work.messages.push({who: 'app', at: now(), text: `사본 폴더에 같은 이름의 다른 파일이 있어 "${path.basename(to)}"로 따로 두었습니다.`})
    } catch (error) { console.error(error); work.messages.push({who: 'app', at: now(), text: `"${doc.name}"의 사본을 사본 폴더(${folder})에 두지 못했습니다. 결과는 그대로 있습니다.`}) }
  }
  // 적용하지 않은 판을 기록에서 뺀다. 그 판을 만든 답에서도 빼, 없는 판을 열 수 있는 것처럼 보이지 않게 한다.
  #unhold(work, doc) {
    for (const m of work.messages) if (m.documents) m.documents = m.documents.filter(d => d.name !== doc.name || d.version !== doc.pending.n)
    delete doc.pending
  }
  #held(work) { return work.documents.find(d => d.pending) }
  quickEdit({id, name, version, spot, op, text = ''}) {
    return this.#direct(id, name, {do: 'quick', spot, op, text}, version)
  }
  fillRoster({id, name, listId = ''}) {
    return this.#direct(id, name, {do: 'roster_fill', roster: this.school.rosterFile(), listId})
  }
  async #direct(id, name, ask, version) {
    const work = this.get(id), filling = ask.do === 'roster_fill'
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 고쳐 주세요.')
    if (this.undoing) throw new WorkError('앞의 수정이 끝나면 다시 눌러 주세요.')
    this.absorb(work)
    if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    if (!filling && !['replace', 'add_paragraph', 'delete_paragraph', 'add_row', 'delete_row'].includes(ask.op))
      throw new WorkError('직접 고치기에서는 글자를 바꾸거나 표 줄과 문단을 추가하거나 삭제할 수 있습니다.')
    const doc = this.#doc(work, name), last = doc.versions.at(-1)
    if (!filling && last.n !== version) throw new WorkError('그 사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
    this.undoing = true
    try {
      const made = this.#nextFile(work, doc), target = this.folder(work, VERSIONS, made.file)
      const {filled} = await document({...ask, path: this.folder(work, VERSIONS, last.file), target})
      if (this.running.has(id) || this.works.get(id) !== work || doc.versions.at(-1) !== last || this.#held(work)) {
        fs.rmSync(target, {force: true})
        throw new WorkError('그 사이 일이 바뀌었습니다. 확인하고 다시 눌러 주세요.')
      }
      const note = filling ? '학생 명단으로 채움' : '직접 고침'
      // 직접 입력한 글은 다음 전송 전에 다시 가려 본다. 빈 줄 추가와 삭제는 앞 판의 확인 상태를 잇는다.
      const reviewed = !['replace', 'add_paragraph'].includes(ask.op) && !needsReview(last)
      this.#publish(work, doc, made, {note, hold: false, reviewed, ...(filling ? {localRoster: true} : localRoster(last))})
      work.messages.push({who: 'app', at: now(), text: filling ? `"${name}" 문서에 학생 ${filled}명의 명단을 채웠습니다.` : `"${name}" 문서에서 선택한 곳을 직접 고쳤습니다.`})
      this.save(work)
      return {version: made.n, ...(filling && {filled})}
    } finally { this.undoing = false }
  }
  // 확인을 기다리던 판을 교사의 파일에 적용한다.
  accept(id, name) {
    const work = this.get(id)
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 적용해 주세요.')
    this.absorb(work) // 그 사이 한글에서 고쳐 저장했으면 기다리던 판은 여기서 버려진다
    const doc = this.#doc(work, name), held = doc.pending
    if (!held) throw new WorkError('적용할 내용이 없습니다. 그 사이 문서가 바뀌었으면 새 버전을 확인하고 다시 시켜 주세요.')
    this.#applyPending(work, doc)
    work.messages.push({who: 'app', at: now(), text: `"${name}" 문서에 바꾼 내용을 적용했습니다.`}); this.save(work); this.#resume()
  }
  #applyPending(work, doc) {
    const held = doc.pending
    this.#place(work, doc, this.folder(work, VERSIONS, held.file), doc.versions.at(-1), false)
    delete doc.pending; delete held.locked; delete held.reason; delete held.why
    doc.versions.push(held)
    this.#copyOut(work, doc, held)
  }
  acceptAll(id) {
    const work = this.get(id)
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 적용해 주세요.')
    const beforePending = work.documents.filter(d => d.pending).map(d => d.name)
    this.absorb(work)
    if (!beforePending.length) throw new WorkError('적용할 내용이 없습니다.')
    const applied = [], failed = []
    for (const name of beforePending) {
      const doc = this.#doc(work, name)
      if (!doc.pending) {
        failed.push({name, error: '한글에서 저장한 새 버전이 있어 대기하던 내용을 적용하지 않았습니다.'})
        continue
      }
      try { this.#applyPending(work, doc); applied.push(name) }
      catch (error) { failed.push({name, error: error.message}) }
    }
    if (applied.length) {
      work.messages.push({who: 'app', at: now(), text: `문서 ${applied.length}개에 바꾼 내용을 적용했습니다.`})
      this.save(work); this.#resume()
    }
    return {applied, failed}
  }
  // 확인을 기다리던 판을 버린다. 판 파일은 지우지 않고 기록에서만 뺀다.
  reject(id, name) {
    const work = this.get(id), doc = this.#doc(work, name)
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 버려 주세요.')
    if (!doc.pending) throw new WorkError('버릴 내용이 없습니다.')
    this.#unhold(work, doc)
    if (work.desk?.files?.[name]) work.desk.files[name].sent = null // AI의 작업 사본에는 버린 내용이 남아 있다. 다음에 보낼 때 적용된 판으로 다시 맞춘다
    work.messages.push({who: 'app', at: now(), text: `"${name}" 문서를 바꾸지 않고 그대로 두었습니다.`}); this.save(work); this.#resume()
  }
  // 새 판을 교사의 결과 폴더에 놓는다. 그 자리의 파일이 latest와 다르면(한글에서 저장함) 바꾸지 않는다. drop: 못 놓았을 때 새 판 파일을 지울지.
  #place(work, doc, source, latest, drop) {
    const target = this.folder(work, RESULTS, doc.name), aside = this.folder(work, VERSIONS, doc.name, `옮김-${randomUUID()}`)
    let moved = false
    try {
      if (fs.existsSync(target)) {
        fs.renameSync(target, aside); moved = true
        if (hash(aside) !== latest.hash) throw new WorkError('한글에서 저장한 내용이 있어 바꾸지 않았습니다. 새 버전을 확인하고 다시 말해 주세요.')
      }
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL)
    } catch (error) {
      if (drop) fs.rmSync(source, {force: true})
      this.#recover(work, doc)
      if (error instanceof WorkError) throw error
      const [placement, reason] = ['EBUSY', 'EPERM', 'EACCES'].includes(error.code)
        ? ['locked', '문서가 열려 있거나 쓰기 권한이 없습니다. 문서를 닫고 권한을 확인한 뒤']
        : error.code === 'ENOSPC' ? ['space', '저장 공간이 부족합니다. 공간을 확보한 뒤']
          : ['other', '파일을 바꾸지 못했습니다. 저장 위치를 확인한 뒤']
      throw Object.assign(new WorkError(reason + (drop ? ' 다시 시도해 주세요.' : ' 적용을 눌러 주세요. 새 버전은 보관했습니다.')), {placement})
    }
    if (moved && hash(aside) === latest.hash) fs.rmSync(aside, {force: true}) // 그 사이 달라졌으면 남겨 두고 다음에 판으로 올린다
  }
  // 옮겨 둔 파일이 남아 있으면 제자리에 돌려놓는다. 그 자리에 새 파일이 있으면 덮어쓰지 않고,
  // 옮겨 둔 것이 아직 판에 없는 내용이면 판으로 남긴다. 이번에 안 되면 다음에 다시 한다.
  #recover(work, doc) {
    const folder = this.folder(work, VERSIONS, doc.name), target = this.folder(work, RESULTS, doc.name)
    if (!fs.existsSync(folder)) return
    for (const name of fs.readdirSync(folder).filter(n => n.startsWith('옮김-'))) {
      const aside = path.join(folder, name)
      try {
        const digest = hash(aside)
        let back = true
        try { fs.copyFileSync(aside, target, fs.constants.COPYFILE_EXCL) } catch (error) {
          if (error.code !== 'EEXIST') throw error
          back = false
        }
        if (!back && !doc.versions.some(v => v.hash === digest)) {
          const made = this.#nextFile(work, doc)
          fs.copyFileSync(aside, this.folder(work, VERSIONS, made.file), fs.constants.COPYFILE_EXCL)
          doc.versions.push({n: made.n, file: made.file, hash: digest, at: now(), note: '한글에서 고쳐 저장함', reviewed: false, ...localRoster(doc.versions.at(-1)), ...(doc.versions.at(-1)?.setuk && {setuk: true})})
          this.save(work)
        }
        fs.rmSync(aside, {force: true})
      } catch (error) { console.error(error) }
    }
  }
  // 결과 폴더에서 새로 생기거나 달라진 문서를 새 판으로 이어받는다.
  // quick: 창으로 돌아올 때마다 보는 것이라, 지난번에 본 뒤로 시각과 크기가 그대로인 문서는 다시 읽지 않는다.
  absorb(work, note = '한글에서 고쳐 저장함', quick = false) {
    const changed = [], waiting = [], folder = this.folder(work, RESULTS)
    for (const doc of work.documents) this.#recover(work, doc)
    for (const name of fs.readdirSync(folder).sort()) {
      const file = path.join(folder, name)
      if (/^[~.]/.test(name) || !/\.(hwpx|xlsx|pptx|docx|pdf)$/i.test(name)) continue
      const stat = fs.statSync(file), stamp = `${stat.mtimeMs}/${stat.ctimeMs}/${stat.size}`
      if (!stat.isFile() || quick && this.looked.get(file) === stamp) continue
      let doc = work.documents.find(d => same(d.name, name))
      let data
      try { data = fs.readFileSync(file) } catch { waiting.push(name); continue } // 저장 중인 파일은 다음에 본다
      if (!whole(name, data)) { waiting.push(name); continue }
      this.looked.set(file, stamp)
      if (doc?.versions.at(-1)?.hash === hashOf(data)) continue
      if (doc?.pending) { this.#unhold(work, doc); setImmediate(() => this.#resume()); work.messages.push({who: 'app', at: now(), text: `"${doc.name}" 문서를 한글에서 고쳐 저장하셔서 확인을 기다리던 고친 내용은 적용하지 않고 버렸습니다.`}) }
      const fresh = !doc
      doc ??= {name, versions: []}
      const made = this.#nextFile(work, doc), target = this.folder(work, VERSIONS, made.file)
      fs.mkdirSync(path.dirname(target), {recursive: true})
      fs.writeFileSync(target, data, {flag: 'wx'})
      doc.versions.push({n: made.n, file: made.file, hash: hashOf(data), at: now(), note, reviewed: false, ...localRoster(doc.versions.at(-1)), ...(doc.versions.at(-1)?.setuk && {setuk: true})})
      if (fresh) { work.documents.push(doc); this.emit('count', `made_${path.extname(doc.name).slice(1).toLowerCase()}`) }
      changed.push({name: doc.name, version: made.n})
    }
    const before = JSON.stringify(work.waiting || [])
    work.waiting = waiting
    if (changed.length || before !== JSON.stringify(waiting)) this.save(work)
    return changed
  }

  async view(id, name, n) {
    const work = this.get(id), doc = this.#doc(work, name)
    const version = doc.pending && doc.pending.n === n ? doc.pending : doc.versions.find(v => v.n === n) || doc.versions.at(-1) // 기다리는 판은 그 번호로 물을 때만 보인다
    const type = SHOWN[path.extname(name).slice(1).toLowerCase()], at = this.folder(work, VERSIONS, version.file)
    if (type && fs.statSync(at).size <= 300_000_000) return {version: version.n, html: null, media: {type, data: await fs.promises.readFile(at)}}
    if (!/\.(hwpx|xlsx|pptx)$/i.test(name)) return {version: version.n, html: null, ...(TOOL.test(name) && {tool: {about: version.about || '', uses: (version.uses || []).map(u => u?.name || null)}})}
    const {html, spots, setuk} = await this.#opened(this.folder(work, VERSIONS, version.file), version.hash)
    if (setuk && !version.setuk) { version.setuk = true; this.save(work, work.updated) }
    for (const row of setuk?.rows || []) row.sure = !row.noEvidence && Boolean(row['세특']) && Boolean(work.sure?.[name]?.includes(this.#sureMark(row)))
    return {version: version.n, html, spots, setuk, changes: await this.#changes(work, doc, version), prior: this.#base(doc, version)?.n}
  }
  // 긴 문서는 그리는 데 수십 초가 들어, 그린 것을 두고 다시 열 때 쓴다. 최근 것부터 PAGES 글자까지만 둔다.
  #opened(path, mark) {
    const file = path + '|' + mark, old = this.pages.get(file), made = old || {size: 0, page: document({do: 'open', path})}
    this.pages.delete(file); this.pages.set(file, made)
    if (!old) made.page.then(({html}) => {
      made.size = html?.length || 0
      let left = PAGES
      for (const [key, {size}] of [...this.pages].reverse()) if ((left -= size) < 0 && key !== file) this.pages.delete(key)
    }, () => { if (this.pages.get(file) === made) this.pages.delete(file) })
    return made.page
  }
  // 교사가 확인한 세특. 본 내용을 그대로 적어 두어, 문장이나 근거가 바뀌면 확인이 저절로 풀린다.
  #sureMark(row) { return hashOf(JSON.stringify([row.spot, ...['학번', '이름', '세특', '근거'].map(k => row[k])])) }
  sure({id, name, row, on}) {
    if (on && (row.noEvidence || !row['근거']?.trim() || !row['세특']?.trim())) throw new WorkError('근거와 초안이 있는 학생만 확인할 수 있습니다.')
    const work = this.get(id), mark = this.#sureMark(row), rest = (work.sure?.[name] || []).filter(m => m !== mark)
    this.#doc(work, name); work.sure = {...work.sure, [name]: on ? [...rest, mark] : rest}
    this.save(work)
  }
  async #setuk(work, name, doc = this.#doc(work, name)) {
    const version = doc.versions.at(-1), path = this.folder(work, VERSIONS, version.file)
    const {setuk} = await document({do: 'setuk', path})
    // 외부에서 저장했거나 이전 앱에서 만든 판은 분류가 없을 수 있다. 한 번 인식한 뒤에는 머리글이 달라져도 유지한다.
    let changed = false, protectedDraft = false
    for (const v of doc.versions) {
      if (v.setuk === undefined || protectedDraft && !v.setuk) {
        v.setuk = protectedDraft || (v === version ? Boolean(setuk) : Boolean((await document({do: 'setuk', path: this.folder(work, VERSIONS, v.file)})).setuk))
        changed = true
      }
      protectedDraft ||= v.setuk
      if (v === version) break
    }
    if (setuk && !version.setuk) { version.setuk = protectedDraft = true; changed = true }
    if (changed) this.save(work, work.updated)
    return {path, rows: setuk?.rows || [], protectedDraft}
  }
  // 업무 견본 "세특 점검"이 읽는 것. path가 있으면 교사가 고른 표를, 없으면 아테나가 가장 최근에 만든 점검 결과를 읽는다.
  // given: 맡길 때 넘긴 자료의 이름. 그 자료가 든 일의 결과만 본다. 다른 과목이나 반을 맡긴 일의 결과가 붙지 않게 한다.
  async written(file, given) {
    if (file) return {name: path.basename(file), ...await document({do: 'written', path: file})}
    const made = this.list().filter(work => given && fs.existsSync(this.folder(work, SOURCES, `${path.basename(String(given))}.csv`))).flatMap(work => work.documents.filter(d => /^세특 점검 결과.*\.xlsx$/i.test(d.name)).map(d => ({work, name: d.name, version: d.versions.at(-1)}))).sort((a, b) => b.version.at.localeCompare(a.version.at))[0]
    if (!made) throw new WorkError('아직 점검 결과가 없습니다. 아테나가 일을 마친 뒤에 다시 눌러 주세요.')
    return {name: made.name, ...await document({do: 'written', path: this.folder(made.work, VERSIONS, made.version.file)})}
  }
  // 확인한 학생만 담은 엑셀을 target에 만든다. form(나이스에서 받은 양식)이 있으면 그 양식에 채우고, 그때 target이 없으면 무엇이 바뀔지만 알려 준다. mark는 그때 본 양식의 지문이다.
  async saveSure({id, name, n}, target, form, mark) {
    if (target && this.inside(target)) throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
    const work = this.get(id)
    if (!this.running.has(id)) this.absorb(work)
    if (this.#doc(work, name).versions.at(-1).n !== n) throw new WorkError('그새 문서가 바뀌었습니다. 다시 확인하고 내보내 주세요.')
    const {path, rows} = await this.#setuk(work, name), spots = rows.filter(row => !row.noEvidence && row['근거']?.trim() && row['세특'] && work.sure?.[name]?.includes(this.#sureMark(row))).map(row => row.spot)
    if (this.#doc(work, name).versions.at(-1).n !== n) throw new WorkError('그새 문서가 바뀌었습니다. 다시 확인하고 내보내 주세요.')
    if (!spots.length) throw new WorkError('확인한 학생이 없습니다.')
    const out = await document({do: 'setuk', path, spots, ...(target && {target}), ...(form && {form, mark: mark || ''})})
    return form ? out : spots.length
  }
  // 제출 전 검산은 PC에 있는 원본과 사진에서 이미 읽은 글만 쓴다. 고친 원본(from)은 앞 판으로 본다.
  #ocr(work, name) { return this.folder(work, '검산 원문', hashOf(name) + '.txt') }
  verify(id) { // 화면이 그릴 때마다 부른다. 넣은 것이 같으면 엔진을 다시 돌리지 않는다
    const work = this.get(id), office = name => /\.(hwpx|xlsx|pptx)$/i.test(name), at = (doc, n) => this.folder(work, VERSIONS, doc.versions.at(n).file)
    const docs = work.documents.filter(d => office(d.name)), given = fs.readdirSync(this.folder(work, SOURCES)), draft = this.#draft(work)
    const textSources = {}
    let unread = 0
    for (const name of given.filter(name => !office(name))) {
      const cache = this.#ocr(work, name)
      if ((PHOTO.test(name) || /\.pdf$/i.test(name)) && fs.existsSync(cache)) textSources[name] = {path: cache, ocr: true}
      else if (/\.(pdf|docx|txt|md|csv)$/i.test(name)) textSources[name] = {path: this.folder(work, SOURCES, name), ocr: false}
      else unread++ // 추출본이 없는 사진 등은 검산할 때 다시 스캔하지 않는다
    }
    const ask = {do: 'verify', docs: Object.fromEntries(docs.map(d => [d.name, at(d, -1)])), from: Object.fromEntries(docs.filter(d => given.includes(d.from) && office(d.from)).map(d => [d.name, d.from])),
      before: Object.fromEntries(docs.filter(d => d.versions.length > 1 || given.includes(d.from) && office(d.from)).map(d => [d.name, d.versions.length > 1 ? at(d, -2) : this.folder(work, SOURCES, d.from)])),
      sources: Object.fromEntries(given.filter(office).map(name => [name, this.folder(work, SOURCES, name)])), said: draft ? {기안문: draft} : {}, year: new Date().getFullYear(),
      textSources, dated: {sources: Object.fromEntries(given.filter(name => (office(name) || textSources[name]) && work.dated?.[name]).map(name => [name, work.dated[name]])), docs: Object.fromEntries(docs.map(d => [d.name, d.versions.at(-1).at]))}}
    const key = JSON.stringify(ask)
    if (!this.seen.has(key)) this.seen.set(key, document(ask).catch(error => { console.error(error.message); this.seen.delete(key); return null })) // null: 검산하지 못함. 다음에 다시 해 본다
    return this.seen.get(key).then(out => out && {...out, unread: unread + (out.unread || 0)})
  }
  // 바로 앞 판과 달라진 곳. 말로 고쳤거나 한글에서 고친 판도 볼 때 견준다.
  // 견줄 앞 판. 바뀐 곳 하나를 되돌려 만든 판은 되돌리기 전 판이 견주던 판과 견주어, 남은 바뀐 곳을 이어서 볼 수 있다.
  #base(doc, version) { return version === doc.pending ? doc.versions.at(-1) : version.base && doc.versions.find(v => v.n === version.base) || doc.versions[doc.versions.indexOf(version) - 1] }
  // 바뀐 곳 하나만 앞 판의 글로 되돌린 새 판을 만든다. 같은 자리의 글을 바꾼 곳만 되돌린다.
  async undo(id, name, n, index) {
    const work = this.get(id), no = () => new WorkError('이곳은 따로 되돌릴 수 없습니다. 문단을 넣거나 지운 곳과 수식 칸은 말로 시키거나 버전 전체를 되돌려 주세요.')
    if (this.running.has(id) || this.undoing) throw new WorkError(this.undoing ? '앞의 되돌리기가 끝나면 다시 눌러 주세요.' : '지금 하는 일이 끝나면 되돌려 주세요.')
    this.undoing = true // 한 번에 하나씩만 되돌린다. 둘이 같은 판에서 시작하면 뒤의 것이 앞의 것을 덮는다
    try { return await this.#undo(work, name, n, index, no) } finally { this.undoing = false }
  }
  async #undo(work, name, n, index, no) {
    this.absorb(work)
    const doc = this.#doc(work, name), last = doc.versions.at(-1), prior = this.#base(doc, last), sheet = /\.xlsx$/i.test(name)
    if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    if (last.n !== n) throw new WorkError('그 사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
    const c = prior && (await this.#changes(work, doc, last))?.[index], was = c && (c.was === undefined ? c.spot : c.was)
    if (!c?.spot || !was || c.revertable === false) throw no() // 넣거나 지운 문단은 한쪽에 자리가 없다
    const [mine, old] = await Promise.all([last, prior].map(v => document({do: 'open', path: this.folder(work, VERSIONS, v.file)})))
    const before = mine.spots?.[c.spot] ?? (sheet ? '' : undefined), whole = old.spots?.[was] ?? (sheet ? '' : undefined)
    let after = whole
    if (c.line != null && typeof before === 'string' && typeof whole === 'string') { // 문단 안의 한 줄만 되돌린다
      const lines = before.split('\n'), olds = whole.split('\n')
      if (lines.length !== olds.length) throw no()
      lines[c.line] = olds[c.line]; after = lines.join('\n')
    }
    if (typeof before !== 'string' || typeof after !== 'string' || !sheet && before === after) throw no()
    if (this.running.has(work.id) || doc.versions.at(-1) !== last) throw new WorkError('그 사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
    const made = this.#nextFile(work, doc)
    const edit = {spot: c.spot, before, after, ...(sheet && {restore: this.folder(work, VERSIONS, prior.file)})}
    await document({do: 'apply', path: this.folder(work, VERSIONS, last.file), target: this.folder(work, VERSIONS, made.file), edits: [edit]})
    this.#publish(work, doc, made, {note: '바뀐 곳 하나를 되돌림', reviewed: !needsReview(last) && !needsReview(prior), ...localRoster(last), ...localRoster(prior), base: prior.n, ...(last.changes && {changes: last.changes.filter((_, k) => k !== index)})}) // 짚어 고친 판은 적어 둔 바뀐 곳에서 이것만 뺀다
    const restored = c.line != null ? c.before : after
    const detail = last.localRoster || prior.localRoster ? '.' : `: ${restored.slice(0, 40)}${restored.length > 40 ? '…' : ''}`
    work.messages.push({who: 'app', at: now(), text: `"${name}" 문서에서 바뀐 곳 하나를 이전 버전의 글로 되돌렸습니다${detail}`}); this.save(work)
    return made.n
  }
  async #changes(work, doc, version) {
    const before = this.#base(doc, version)
    if (!before || version.changes && !/\.xlsx$/i.test(doc.name)) return version.changes || []
    const files = [before, version].map(v => this.folder(work, VERSIONS, v.file)), key = files.join('|')
    if (!this.seen.has(key)) this.seen.set(key, await document({do: 'changes', old: files[0], new: files[1]}).then(out => out.list, error => { console.error(error); return null })) // null: 견주지 못함
    return this.seen.get(key)
  }
  #others(work, doc) {
    const draft = this.#draft(work)
    return {others: Object.fromEntries(work.documents.filter(d => d !== doc && /\.(hwpx|xlsx|pptx)$/i.test(d.name)).map(d => [d.name, this.folder(work, VERSIONS, d.versions.at(-1).file)])), said: draft ? {기안문: draft} : {}}
  }
  // 짚은 자리의 날짜, 인원, 금액이 다른 문서에도 적혀 있는지 미리 알린다.
  async spread(id, name, text) {
    const work = this.get(id)
    return (await document({do: 'spread', text: String(text), ...this.#others(work, this.#doc(work, name))})).list
  }
  async restore(id, name, n) {
    const work = this.get(id), versions = () => work.documents.filter(d => !TOOL.test(d.name)).map(d => d.versions.at(-1).n).join() // 도구의 판은 문서끼리 견준 물음과 무관하다
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 되돌려 주세요.')
    this.absorb(work)
    if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    const doc = this.#doc(work, name), old = doc.versions.find(v => v.n === n)
    if (!old) throw new WorkError('없는 버전입니다.')
    const made = this.#nextFile(work, doc)
    fs.copyFileSync(this.folder(work, VERSIONS, old.file), this.folder(work, VERSIONS, made.file), fs.constants.COPYFILE_EXCL)
    const was = doc.versions.at(-1)
    this.#publish(work, doc, made, {note: `버전 ${n} 상태로 되돌림`, reviewed: !needsReview(old), ...localRoster(old), ...(old.uses && {about: old.about, uses: old.uses})}); this.emit('count', 'restore')
    if (TOOL.test(doc.name)) return made.n // 도구는 다른 문서와 값을 견주지 않는다
    work.messages.push({who: 'app', at: now(), text: `"${name}" 문서를 버전 ${n} 상태로 되돌렸습니다.`}); this.save(work) // 되돌렸다는 줄은 늘 남긴다. 없으면 대화 끝의 답과 문서가 서로 다른 말을 한다
    const at = versions(), said = work.messages.length
    // 다른 문서는 저절로 고치지 않고, 어긋난 곳을 알려 어느 쪽에 맞출지 묻는다.
    const rest = this.#others(work, doc), {list} = await document({do: 'differ', old: this.folder(work, VERSIONS, was.file), new: this.folder(work, VERSIONS, made.file), ...rest}).catch(error => { console.error(error); return {list: null} })
    const still = !this.running.has(id) && versions() === at && work.messages.length === said
    const blind = !list && Object.keys({...rest.others, ...rest.said}).length
    if (still && (blind || list?.length)) { // 살필 것이 생기면 위의 줄을 물음이 달린 답으로 바꾼다. 지난 판끼리 견준 물음은 이어 가지 않는다
      const asks = (work.messages.findLast(m => m.who === 'agent')?.asks || []).filter(a => !a.differ)
      const told = {who: 'agent', at: now(), text: `"${name}" 문서를 버전 ${n} 상태로 되돌렸습니다.${blind ? ' 다른 문서와 값이 어긋나는지는 확인하지 못했습니다. 날짜, 인원, 금액을 직접 확인해 주세요.' : ''}`, asks}
      if (list?.length) { // 다른 문서는 저절로 고치지 않고, 어긋난 곳을 알려 어느 쪽에 맞출지 묻는다
        const kinds = [...new Set(list.map(d => d.kind))].join(', '), rows = list.map(d => `- ${d.kind}: "${name}"에는 ${d.mine}, ${d.names.map(x => `"${x}"`).join(', ')}에는 ${d.theirs}`).join('\n')
        const choice = (label, side) => ({label, say: `"${name}" 문서를 버전 ${n} 상태로 되돌려서 문서마다 값이 다르다.\n${rows}\n${side}에 모두 맞춰 줘. 여기서 나온 금액도 다시 계산해 줘.`})
        told.differ = list; told.asks = [{differ: at, ask: `문서마다 ${kinds} 값이 다릅니다.`, why: '정해 주시기 전에는 고치지 않습니다.',
          choices: [choice(list.length > 1 ? '다른 문서에 맞추기' : `${list[0].theirs}에 맞추기`, '되돌린 문서를 다른 문서'), choice(list.length > 1 ? '되돌린 문서에 맞추기' : `${list[0].mine}에 맞추기`, '다른 문서를 되돌린 문서')]}, ...asks]
      }
      work.messages.splice(-1, 1, told); this.save(work)
    }
    return made.n
  }
  file(id, name) { const work = this.get(id); if (TOOL.test(name)) throw new WorkError('도구는 아테나 안에서만 열 수 있습니다.'); return this.folder(work, RESULTS, this.#doc(work, name).name) }
  // 다른 곳에 저장할 파일. 저장 창이 열린 사이 바뀌지 않게 지금 최신 판의 파일을 준다. 세특 초안은 확인한 학생만 내보내야 해서(saveSure) 통째로 저장하지 않는다.
  async copyable(id, name) {
    const work = this.get(id)
    if (/\.xlsx$/i.test(name)) {
      const file = await this.#setuk(work, name)
      if (file.protectedDraft) throw new WorkError('세특 초안은 통째로 저장하지 않습니다. 학생별로 확인한 뒤 "확인한 학생만 엑셀로 내보내기"로 내보내 주세요.')
      return file.path
    }
    if (TOOL.test(name)) throw new WorkError('도구는 아테나 안에서만 열 수 있습니다.')
    return this.folder(work, VERSIONS, this.#doc(work, name).versions.at(-1).file)
  }
  async saveBundle(id, folder) {
    const work = this.get(id)
    if (this.inside(path.join(folder, 'x'))) throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
    this.absorb(work)
    const saved = [], skipped = [], docs = work.documents.filter(d => !TOOL.test(d.name))
    for (const doc of docs) {
      try {
        const source = await this.copyable(id, doc.name), {name, ext} = path.parse(doc.name)
        for (let n = 0; ; n++) {
          const file = n ? `${name} (아테나 ${n})${ext}` : doc.name
          try { fs.copyFileSync(source, path.join(folder, file), fs.constants.COPYFILE_EXCL); saved.push(file); break }
          catch (error) { if (error.code !== 'EEXIST') throw error }
        }
      } catch (error) { skipped.push({name: doc.name, reason: error.message}) }
    }
    return {saved, skipped, folder}
  }
  // 앱이 관리하는 폴더인지. 거기에 저장한 사본은 일을 지울 때 함께 없어진다.
  inside(file) { const real = fs.realpathSync(path.dirname(file)).toLowerCase() + path.sep; return [path.join(this.root, '..'), this.deskRoot].some(root => real.startsWith(fs.realpathSync(root).toLowerCase() + path.sep)) }

  // 일을 지운다. 받은 자료, 만든 문서와 지난 판, 보낸 기록, 이름표, AI가 보던 사본을 이 PC에서 없앤다. 되돌릴 수 없다.
  // 메인 대화에 보였던 그 일의 결과도 함께 뺀다.
  async remove(ids) {
    const list = [...new Set(ids)].map(id => this.get(id)), main = this.get(MAIN)
    if (!list.length || list.includes(main)) throw new WorkError('메인 대화는 지울 수 없습니다.')
    if (this.closing || list.some(work => this.running.has(work.id)) || main.messages.some(m => m.open && ids.includes(m.work))) throw new WorkError('하는 중인 일은 끝나거나 멈춘 뒤에 지울 수 있습니다.')
    // 기다리는 사이 그 일에 새 말이 오지 않게, 목록에서 빼는 데까지는 한 번에 한다.
    // 폴더 이름부터 바꾼다. 문서가 한글에서 열려 있으면 여기서 멈추고 그 일은 그대로 둔다.
    const gone = []
    for (const work of list) {
      try { fs.renameSync(this.folder(work), path.join(this.root, GONE + work.id)) } catch (error) { console.error(error); break }
      for (const item of work.queued || []) if (item.seen) this.#discard(item.seen) // 줄 세운 말의 확인 창 이름표
      this.works.delete(work.id); gone.push(work)
    }
    if (gone.length) {
      // 일을 지워도 프로젝트 이름은 남는다. 그 이름에 아직 들어 있는 가림말만 메인에 남긴다.
      const hidden = [...(main.projectHide || []), ...gone.flatMap(w => w.hide || [])]
      if (hidden.length) main.projectHide = this.#projectWords(this.projects(), [...new Set(hidden)])
      main.messages = main.messages.filter(m => !gone.some(work => work.id === m.work))
      this.save(main)
    }
    if (gone.some(work => work.hide?.length)) this.hermes.syncGuard()
    let left = false, kept = false
    for (const work of gone) {
      const line = this.lines.get(work.id); this.lines.delete(work.id); await line?.close()
      for (const session of [...(work.past || []), work.session].filter(Boolean)) if (await this.hermes.dropSession(this.command, session) !== 0) kept = true // 엔진에 남은 대화. 놓친 이름이 들어 있을 수 있다
      try {
        if (work.protect) await this.guard.delete(work.id)
        fs.rmSync(path.join(this.root, '..', '브라우저', work.id), {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
        if (fs.existsSync(this.desk(work))) fs.renameSync(this.desk(work), path.join(this.deskRoot, GONE + work.id))
        for (const root of [this.root, this.deskRoot]) fs.rmSync(path.join(root, GONE + work.id), {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
      } catch (error) { console.error(error); left = true } // 남은 것은 다음에 켤 때 다시 지운다
    }
    if (gone.length < list.length) throw new WorkError(`${gone.length ? `${gone.length}개는 지웠습니다. ` : ''}"${list[gone.length].title}"의 문서가 다른 프로그램에서 열려 있어 지우지 못했습니다. 닫고 다시 해 주세요.`)
    if (left) throw new WorkError('목록에서는 지웠지만 다른 프로그램에서 쓰고 있는 파일이 남았습니다. 그 프로그램을 닫고 아테나를 다시 켜면 마저 지웁니다.')
    if (kept) throw new WorkError('일은 지웠지만 이 PC에 남은 AI 대화 기록 일부를 지우지 못했습니다. 설정의 "모두 지우기"로 지울 수 있습니다.')
    return gone.map(work => work.id)
  }
  // 줄 세워 둔 말을 뺀다.
  // 뺐으면 참. 그새 전해져 줄에 없으면 거짓이라 화면이 입력 칸에 되살리지 않는다.
  unqueue(id, n, text) { const work = this.get(id), list = work.queued || [], said = item => item?.text ?? item, at = said(list[n]) === text ? n : list.findIndex(item => said(item) === text); if (at < 0) return false; if (list[at]?.seen) this.#discard(list[at].seen); work.queued = list.filter((_, k) => k !== at); this.save(work, work.updated); if (list[at]?.held) setImmediate(() => this.#next(work)); return true } // 그새 앞의 말이 전해져 차례가 당겨졌을 수 있다
  // 줄 세운 말을 잠시 붙잡아 둔다. 일이 끝나도 전하지 않고, 풀면 그때 차례로 전한다.
  holdQueue(id, on) { const work = this.get(id); if (on) work.paused = true; else delete work.paused; this.save(work, work.updated); if (!on) setImmediate(() => this.#next(work)) }
  // 선생님이 일의 이름을 바꾼다.
  rename(id, title) {
    const work = this.get(id), name = cut(String(title || '').replace(/\s+/g, ' ').trim(), 60)
    if (id === MAIN || !name) throw new WorkError('이름을 적어 주세요.')
    Object.assign(work, {title: name, named: true}); this.save(work, work.updated)
    return work
  }
  // AI 연결을 끊는다. ChatGPT는 앱의 엔진에 둔 로그인을 빼고, Claude는 Claude Code가 맡은 로그인이라 Claude Code에서 로그아웃한다.
  async disconnect(ai) {
    if (!this.known(ai)) throw new WorkError('없는 AI입니다.')
    if (this.running.size || this.switching) throw new WorkError('지금 하는 일이 끝나면 끊어 주세요.')
    if (process.env.SCHOOL_ENGINE_HOME) throw new WorkError('개발용으로 따로 정한 폴더를 쓰는 중이라 끊지 않았습니다.')
    let done
    await this.#switch(async () => { // 그사이 맡긴 일은 끊긴 뒤에 시작해 로그인이 없다고 알린다
      await Promise.allSettled([this.spare?.ready, this.warm.get(MAIN)?.ready]) // 미리 열던 대화가 끊은 뒤에 다시 붙지 않게 다 열린 뒤 닫는다
      this.spare = null; this.warm.clear()
      await this.closeLines()
      done = ai === 'claude' ? await claude.logout() : ai === 'chatgpt' ? await this.hermes.disconnect(this.command) : await this.hermes.unjoin(this.command, ai)
      if (done && this.picks[ai]) { delete this.picks[ai]; if (this.ai === ai) { this.ai = 'chatgpt'; this.#turnTo(this.get(MAIN)) } this.#keep() } // 메인 대화는 늘 지금 고른 AI가 받는다
      await this.hermes.stop(this.command) // 켜져 있던 엔진이 전 로그인을 들고 있지 않게 한다
    }).finally(() => this.awake())
    if (!done) throw new WorkError('연결을 끊지 못했습니다. 조금 뒤 다시 해 주세요.')
  }
  // 지운 스킬과 학교 양식, 공통 자료는 '지운 것' 폴더에 남는다. 몇 개 남았는지 세고, 교사가 비우면 아주 지운다.
  kept() { try { return fs.readdirSync(path.join(this.root, '..', '지운 것')).length } catch (error) { if (error.code === 'ENOENT') return 0; console.error(error); throw new WorkError('휴지통 폴더를 읽지 못했습니다.') } }
  emptyKept() {
    try { fs.rmSync(path.join(this.root, '..', '지운 것'), {recursive: true, force: true, maxRetries: 5, retryDelay: 200}) } catch (error) { console.error(error); throw new WorkError('다른 프로그램에서 열려 있는 파일이 있어 휴지통을 다 비우지 못했습니다. 닫고 다시 해 주세요.') }
  }
  // 앱이 이 PC에 둔 것을 모두 지운다: 맡긴 일, 배운 것, 학교 양식과 설정, 엔진의 대화와 로그인. 지우지 못한 자리를 돌려준다.
  // 개발할 때 따로 정한 엔진 자리(SCHOOL_ENGINE_HOME)는 앱의 것이 아니라서 건드리지 않는다.
  // 옮길 파일 만들기, 가져오기, 모두 지우기는 한 번에 하나만 한다. 하나가 끝나거나 그만둘 때까지 다른 것은 받지 않는다.
  async alone(job) {
    if (this.moving) throw new WorkError('옮기거나 모두 지우는 중입니다. 끝난 뒤에 해 주세요.')
    this.moving = true
    try { return await job() } finally { this.moving = false }
  }
  async wipe() {
    if (process.env.SCHOOL_ENGINE_HOME) throw new WorkError('개발용으로 따로 정한 폴더를 쓰는 중이라 지우지 않았습니다.')
    await this.stopAll(); document.rest()
    await this.hermes.stop(this.command)
    const data = path.join(this.root, '..'), left = []
    for (const place of [this.root, ...OURS.flatMap(name => [name, name + '.tmp']).map(name => path.join(data, name)), this.deskRoot])
      try { fs.rmSync(place, {recursive: true, force: true, maxRetries: 10, retryDelay: 300}) } catch (error) { console.error(error); left.push(place) }
    return left
  }
}

module.exports = {Works, WorkError, defaultDesk, document, parseEdits, status, summary, seatsIn}
