// 맡긴 일의 폴더, 문서 판, 헤르메스 대화를 다룬다. 화면과 Electron은 모른다.
const {spawn, execFileSync} = require('node:child_process')
const {randomInt, randomUUID} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {EventEmitter} = require('node:events')
const {Pipe, Line, WORK_TOOLS, MAIN_TOOLS, limits} = require('./line.cjs')
const {Tools} = require('./tools.cjs')
const {Hub} = require('./hub.cjs')
const {ITEMS} = require('./change.cjs')
const {Links} = require('./links.cjs')
const {Schedules, collect, dayKey} = require('./schedule.cjs')
const {Hermes, GUARD} = require('./hermes.cjs')
const {School, realDay} = require('./school.cjs')
const prompts = require('./prompts.cjs')
const pdf = require('./pdf/read.cjs')
const {paged} = require('./paged.cjs')
const steps = require('./steps.cjs')
const {spread, named, parted, unread, maskable, ZIP} = require('./intake.cjs')
const {failure, REASONS} = require('./fail.cjs')
const protection = require('./protect.cjs')
const {finish, remaining} = require('./finish.cjs')
const webtool = require('./webtool.cjs')
const {AIS, claude} = require('./ais.cjs')
const {nameOf} = require('./skills.mjs')
const {wordsOf, rule, bodyOf, findIn, spotOf, around} = require('./find.mjs')
const {calledIn} = require('./pick.mjs')
const {planOf, planned} = require('./plan.mjs')
const {ENGINE, PYTHON, SCHOOL, SCHOOL_PYTHON, HWPX_PYTHON, HERMES, BUNDLED, WorkError, same, hashOf, hash, undated, now, keep, read, load, aside: setAside, HALF, put, swap, flush, reason, document, SOURCES, RESULTS, VERSIONS, DRAFTS, FORMS, SHARED} = require('./document.cjs')

const {Box, PLAIN} = require('./box.cjs')

const TIMED = 'timed' // 엔진의 예약이 때가 됐다고 알리는 통로의 이름. 일의 번호와 겹치지 않는다
// 매주 하는 기억 정리. 예약한 일 하나로 넣으므로 교사가 목록에서 보고 고치거나 끄거나 지운다. 합친 글은 옛 기억에 있던 말이라 확장의 근거 검사를 지난다.
const TIDY = '매주 하는 기억 정리입니다. 저장된 기억을 살펴 겹치는 것은 하나로 합치고, 지난 학년도의 담당처럼 이제 맞지 않는 것과 서로 어긋나는 것은 빼 주세요. 고칠 때는 memory 한 번에 operations로 remove(옛것)와 add(새 글 전체)를 함께 보냅니다. 기억에 없던 내용은 보태지 말고, [학교 규칙]은 건드리지 마세요. 무엇을 합치고 뺐는지 짧게 알려 주고, 정리할 것이 없으면 한 줄로 답해 주세요.'
const TIDY_MIN = 4 // 기억이 이만큼 쌓이면 정리를 넣는다. 그 전에는 정리할 것이 없고, 정해 둔 것이 없으면 엔진의 예약도 건드리지 않는다
const needsTimedReview = s => s.protect !== false && s.checked !== true && s.text !== TIDY
const CUSTOM = 'custom:athena' // 헤르메스의 목록에서 주소를 직접 넣는 AI의 자리
const PAGES = 1.5e8 // 그려 둔 미리보기를 메모리에 두는 양(글자)
const guides = Object.fromEntries(['GUIDE', 'GUIDE_OPEN', 'GUIDE_MAIN', 'GUIDE_MAIN_OPEN'].map(key => [key, {text: prompts[key], mark: hashOf(prompts[key]), raw: JSON.stringify(prompts[key]).slice(1, -1)}])), guideOf = work => guides[work.id === 'main' ? work.protect ? 'GUIDE_MAIN' : 'GUIDE_MAIN_OPEN' : work.protect ? 'GUIDE' : 'GUIDE_OPEN'] // 일하는 방법의 안내(prompts.cjs). raw는 보낸 기록(JSON)에 적힌 꼴
const TROD = '일한 과정' // 일의 폴더에서 한 일을 차례대로 적어 두는 자리. 보낸 것 폴더에 두면 말할 때마다 가명을 다시 살핀다
const MAIN = 'main' // 메인 대화. 다른 일과 같은 모양으로 적는다. 보호를 켜 두면 일을 시키기만 해서 문서가 없고, 끄면 일처럼 직접 한다.
const STATES = {ready: '준비', working: '하는 중', done: '끝남', failed: '끝내지 못함', stopped: '멈춤'}
const {peek} = require('./peek.cjs')
const {browser, TAKEN} = require('./browser.cjs')
const {Guard, masked, tally, placeholder, given: givenName} = require('./guard.cjs')
const {Folders, undone, asks} = require('./folders.cjs')
const {wanted, pack, UNSEEN, REFUSED} = require('./photos.cjs')
const PICTURES = '그림' // 교사가 넣은 사진과 그림의 원본. 문서 도구(school.py)가 이름표(사진1.jpg)를 보고 넣는다. AI에게는 줄인 그림과 이름표가 간다. 글자만 보내기로 한 사진은 두지 않는다.
const {rewindable} = require('./folders.mjs')
// 앱 자료 폴더에서 일(works) 말고 앱이 만든 것. 새로 만들면 여기에 더한다.
const OURS = ['가리개', 'AI.json', '프로젝트.json', '프로젝트 지침.json', '사본 폴더.json', '사본 지문.txt', '학교 양식', '시간표.json', '교시 시각.json', '페이지.json', '페이지', '에이전트.json', '학사일정.json', '업무분장.txt', '업무분장 적은 일.txt', '맡은 일.json', '정해 둔 때.json', '학생 명단.json', '학교 AI.json', '꺼 둔 것', '지운 것', '견본', '확인한 것', '설정.json', '쓰던 글.json', '아바타', '목록 표시.json', '실행 승인.json', '실행 사본', '상자', '사용 기록.json', '파일.json', 'shell', '브라우저', '스킬 찾기', '폴더 사본', '수업 메모.json', '깨진 파일']
const GONE = '.지움-', UNREAD = '.읽지 못함-' // 지우는 중인 일과 읽지 못해 옮겨 둔 일의 폴더 이름 앞머리
const PERSON = ['학생', '교사', '보호자', '이름'] // 이름표에서 사람 이름의 종류
const OWN = /^[0-9a-f]{8}$/ // 일의 번호
const only = (folder, fits) => fs.readdirSync(folder, {recursive: true, withFileTypes: true}).every(f => f.isDirectory() || fits(f.name, path.relative(folder, f.parentPath))) // 폴더에 이런 파일만 있는지
const PACKAGE = /^[A-Za-z0-9][\w.-]{0,80}(\[[\w,-]{1,80}\])?(==[\w.!+*]{1,40})?$/ // 코드가 받아 쓸 PyPI 부품. 주소나 옵션은 받지 않는다
const {MASKED, OFFICE, MEDIA, TOOL, isTool, toolMeta, whole, inside, folderMark, forExcel} = require('./results.cjs') // MASKED: AI 폴더에서 말을 보낼 때마다 다시 읽고 가리는 파일이기도 하다
const PEOPLE = /^\[(?:학생|교사|보호자|이름)\d+\]$/ // 사람 이름의 가명. 확인 창에서 찾은 이름 수를 셀 때 쓴다

// 자료가 AI 폴더에 놓이는 이름. PDF와 사진은 글로, hwp는 hwpx로 바꿔 놓는다.
const schoolYear = at => { const d = new Date(at); return d.getFullYear() - (d.getMonth() < 2 ? 1 : 0) } // 학년도는 3월에 시작한다
const dayOf = at => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const PHOTO = /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i
// 보호를 켠 일에 넣어도 가리지 못한 채 AI에게 가는 자료. 막지 않고 넣을 때 알린다. 값은 경고 창에 적는 까닭(main.cjs의 CAUTION)이다.
const UNMASKED = [
  // 그림의 원본
  [file => PHOTO.test(file), '사진'],
  // 읽지 못하는 형식
  [file => !maskable(file), '형식']
]
const unmasked = file => UNMASKED.find(([test]) => test(file))?.[1]
const ORIGINAL = '/원본' // desk.sources에서 워드 원본의 사본. 파일 이름에는 쓸 수 없는 글자라 다른 자료와 섞이지 않는다
const placedAs = name => PHOTO.test(name) ? name + '.md' : name.replace(/\.(pdf|doc[xm]|dot[xm])$/i, '$&.md').replace(/\.(hwp|xls)$/i, '$&x').replace(/\.(xlsm|xlt[xm])$/i, '.xlsx').replace(/\.(pptm|pps[xm]|pot[xm])$/i, '.pptx')
const SHELF = /\.(hwpx?|xlsx|pptx|docx|pdf|txt|md|csv|json)$/i // 학교 양식과 공통 자료로 넣는 형식. 모든 일에 놓이므로 가릴 수 있는 문서만 받는다
const RAW = '(읽지 못하는 형식이라 가리지 못하고 원본 그대로 놓은 파일입니다.)'
const localRoster = version => version?.localRoster ? {localRoster: true} : {}
// 구판은 외부에서 저장한 판에 설명만 남겼다.
const needsReview = version => version.reviewed === false || (version.reviewed == null && version.note === '한글에서 고쳐 저장함')
const SCANNED = '> 아래 글에는 그림에서 읽은 글자가 있어 틀리거나 빠진 곳이 있을 수 있다. 여기서 쓴 이름, 날짜, 숫자는 원본과 맞춰 볼 곳으로 교사에게 알린다.\n\n'
const EMPTY_PHOTO = '(사진에서 읽어 낸 글자가 없다. 글자가 있는 사진이면 원본을 확인해야 한다.)'
const TOOL_LOG = '도구 기록.jsonl'
// 엑셀에서 암호를 걸면 묶음 파일이 아니라 옛 형식의 머리로 저장된다. 기다려도 읽을 수 없으니 까닭을 알린다.
const sealed = data => data.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1'
const SEALED = '문서에 암호가 걸려 있거나 형식이 달라 새로 저장한 내용을 읽지 못합니다. 암호를 풀고 원래 형식으로 다시 저장해 주세요.'
// 방향을 바꾸는 글자는 '알림.exe'를 '알림exe.hwpx'처럼 보이게 한다
const safe = name => name.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim() || '이름 없음'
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
const confirmedTitle = work => work.named || work.classifiedTitle || (!work.projectChosen && !work.aimed && work.project) ? work.title : '' // aimed: 메인 대화가 프로젝트를 골라 시켰고 첫 답이 아직 제목을 짓지 않았다
// 이름을 정하기 전의 임시 제목. @로 고른 것은 이름만 보인다.
const firstTitle = text => cut(text.replace(/(?<!\S)@/g, ''), 30)
// @로 고른 것 가운데 이번에 넣은 자료는 일에 놓인 이름(as)으로 적어 둔다.
const settled = (called, files, taken) => called.length ? {called: called.map(({file, ...c}) => files.includes(file) ? {...c, as: taken[files.indexOf(file)]} : c)} : {}
// 일의 번호. 'efd22403'처럼 영문자 뒤가 다섯 자리 수로 끝나면 학번으로 보고 가려, 메인 대화가 그 번호로 일을 찾지 못한다. 그래서 늘 영문자로 끝낸다.
const newId = () => randomUUID().slice(0, 7) + 'abcdef'[randomInt(6)]
// 가리개에는 줄마다 전문을 주고, 돌려받은 글에만 길이 제한을 적용한다.
// 누가 한 말인지는 가린 뒤에 붙인다. "교사: 정리해"로 주면 가리개가 "정리해"를 교사 이름으로 읽는다.
// 일의 번호(id)는 앱이 지은 것이라 가리개에 주지 않고 뒤에 붙인다. 숫자가 이어지면 학번으로 보고 바꾸어 AI가 그 일을 가리킬 수 없게 된다.
function reading(label, rows) {
  const texts = Object.fromEntries(rows.map(({text}, i) => [label + i, text]))
  const join = masked => rows.map(({id, who, max, fit}, i) => fit ? fit(masked[label + i]) : (id ? `${id} | ` : '') + (who ? who + ': ' : '') + cut(masked[label + i], max)).join('\n')
  return {texts, join}
}
// 가린 글에서 가명을 비운 것. AI가 적은 낱말은 여기서만 맞춰 본다.
const bared = masked => masked.replace(/[\[〔]\p{L}+[1-9]\d{0,5}[\]〕]/gu, mark => '\0'.repeat(mark.length))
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
// 알려진 한계: 여럿을 맡긴 목표 안에 '1. [문서] …' 같은 번호 목록이 있으면 그 줄도 목표로 읽어 담당이 하나 더 보일 수 있다. 화면 표시만 틀린다.
// seats: 표시 글에서 자리로. 기본 담당 셋에 교사가 대화로 더한 담당이 붙는다(hermes.cjs의 roles).
const SEAT = {자료: 'data', 문서: 'docs', 검토: 'review'}
function seatsIn(text, seats = SEAT) {
  const [head, ...rest] = String(text).split('\n'), lines = rest.filter(line => line.trim())
  const goals = /^Delegating \d+ tasks/.test(head) ? lines.filter(line => /^\d+\. /.test(line)).map(line => line.replace(/^\d+\. /, '')) : lines.slice(0, 1)
  return [...new Set(goals.map(goal => goal.match(/^\[([^\]\n]{1,12})\]/)?.[1]).filter(label => Object.hasOwn(seats, label ?? '')).map(label => seats[label]))]
}
const foreign = item => Boolean(item.outside) || /^(web_|mcp__editor_browser_)/.test(item.name) || /^(terminal|process_manage|write_file|patch|vision_analyze)$/.test(item.name) && /https?:\/\/|\b(curl|wget|iwr|irm|Invoke-(WebRequest|RestMethod))\b/i.test(JSON.stringify(item.args ?? '')) // 남이 쓴 글을 가져온 도구인지. 명령과 그 명령이 돌릴 파일은 웹 주소나 받는 명령이 적혔으면 웹을 읽은 것으로 본다. 교사가 연결한 서비스와 플러그인은 확장이 표시해 준다(school-guard의 _keep)
// 위에서부터 처음 맞는 것을 쓴다. 앞은 하는 일이 정해진 도구, 뒤는 한글 문서 도구 113개처럼 이름이 동사로 시작하는 도구다.
const DOING = [
  [/^mcp__/, '연결한 서비스를 쓰는 중'], // 앱이 붙인 도구는 앞이름을 떼고 견주므로 여기 걸리는 것은 교사가 연결한 것이다
  [/^memory|skill_manage/, '배운 것을 적어 두는 중'], [/^skill/, '알맞은 스킬을 찾는 중'], [/^tool_(search|describe|call)/, '쓸 도구를 고르는 중'], [/^todo/, '할 일을 정리하는 중'],
  [/^delegate/, '일을 나눠 맡기는 중'], [/^clarify/, '선생님의 답을 기다리는 중'], [/^web|^extract$/, '웹에서 찾는 중'],
  [/^(terminal|process)/, '명령을 실행하는 중'], [/^(read|search)$/, '파일을 살펴보는 중'], [/^(write|patch)/, '파일을 고치는 중'], [/^(vision|analyze image)/, '그림을 보는 중'],
  [/^image_generate/, '그림을 그리는 중'], [/^text_to_speech/, '글을 소리로 바꾸는 중'],
  [/^browser/, '브라우저로 웹을 보는 중'],
  [/^retold/, '줄어든 대화에 앞서 하신 말을 다시 전함'],
  [/^learnt$/, '기억해 둔 것을 함께 전함'],
  [/^works_list/, '맡긴 일을 살펴보는 중'], [/^works_past/, '지난 일을 살펴보는 중'], [/^work_tell/, '일을 시키는 중'], [/^work_stop/, '일을 멈추는 중'], [/^duties_read/, '적어 둔 맡은 일을 보는 중'],
  [/^app_read/, '앱의 설정을 보는 중'], [/^app_change/, '앱의 설정을 바꾸는 중'],
  [/^timetable/, '시간표를 보는 중'], [/^school_calendar/, '학사일정을 보는 중'], [/^(code|script)_run/, '코드를 돌리는 중'], [/^setuk_check/, '세특을 검사하는 중'], [/^grade_check/, '채점표를 점검하는 중'], [/^score_read/, '정하신 점수를 읽는 중'], [/^score_ask/, '말씀하신 점수를 올리는 중'], [/^tool_build/, '화면 도구를 만드는 중'], [/^text_write/, '글을 적는 중'],
  [/^work_files/, '받은 자료를 살펴보는 중'], [/^file_read/, '자료를 읽는 중'],
  [/^sheet_read/, '표를 읽는 중'], [/^sheet_(sort|split_id)/, '표를 정리하는 중'], [/^sheet_/, '엑셀을 만드는 중'], [/^slides_read/, '발표 자료를 읽는 중'], [/^slides_/, '발표 자료를 만드는 중'],
  [/^(exam_kit|form_(register|mark|file|check_mapping|path))/, '학교 양식을 등록하는 중'],
  [/check|verify|validate|inspect|diff|compare|scan|analyze/, '문서를 검사하는 중'],
  [/^(get|find|list|read|query|describe|extract|dump|parse)_|spots|hwpx_(tables|pages)|_to_|extract_json/, '문서를 읽는 중'],
  [/(^|_)(create|build|compose|draft|copy|fill|renew|report|replay|mail)(_|$)/, '문서를 만드는 중'],
  [/^(add|apply|set|insert|delete|remove|replace|search_and|batch|byte|format|merge|split|place|register|repair|run_edit|table|hwpx|form)_/, '문서를 다듬는 중']
]
function doing(name) {
  const bare = name.replace(/^mcp__[a-z]+_(hwpx_school|school_office|hwpx_tools|school_main|browser)_(?:[0-9a-f]{8}__)?/, '') // 앱이 붙인 도구의 앞이름
  return DOING.find(([has]) => has.test(bare))?.[1] || '일하는 중'
}

// 교사가 하나씩 보고 정해야 내보내는 엑셀. 판의 setuk에 세특 초안이면 true, 채점표면 'grade'를 적는다.
const draftKind = ({setuk, grade}) => setuk ? true : grade ? 'grade' : false
// 정한 점수는 줄의 자리가 아니라 학생과 항목으로 잇고, 정할 때 본 답안과 배점, 기준의 지문을 함께 적는다. 달라지면 다시 볼 것이 된다. AI의 제안은 지문에 넣지 않는다.
const scoreKey = row => JSON.stringify(['학번', '이름', '항목'].map(k => row[k]))
const scoreMark = row => hashOf(JSON.stringify(['학번', '이름', '항목', '답안', '배점', '채점 기준'].map(k => row[k])))
const cannotScore = (row, score) => row.blocked || (typeof score === 'number' && score >= 0 && score <= row.배점 ? '' : `점수는 0점부터 ${row.배점}점까지 정할 수 있습니다.`)
const DRAFT = /^[ \t]*```기안문[ \t]*\n([^]*?)\n[ \t]*```[ \t]*$/gm // 답에 든 기안문 본문. AI가 기안문이라고 적은 블록만 본다
// 답 끝의 정리 블록을 떼어 낸다. 모양이 틀리면 버리고 글만 쓴다.
const brief = value => ['string', 'number'].includes(typeof value) ? String(value).trim() : '' // 자르면 이름이나 번호가 잘려 다시 보낼 때 못 가린다
const numbers = list => (Array.isArray(list) ? list : []).filter(n => n && brief(n.무엇) && brief(n.후)).slice(0, 8).map(n => ({what: brief(n.무엇), before: brief(n.전), after: brief(n.후), why: brief(n.까닭)}))
const parsed = why => { try { return numbers(JSON.parse(why || '[]')) } catch (error) { console.error(error); return [] } }
function summary(answer) {
  const text = answer.replace(/\r\n/g, '\n')
  // 여는 줄에 이어 쓰거나 닫는 줄이 없어도 받는다. 닫지 않았으면 분류 줄, 빈 줄, 글 끝 앞의 }까지다. 뒤에 이어 쓴 답은 남긴다.
  const block = /\n?^[ \t]*```[ \t]*정리[ \t]*(?:\n|(?=\{))([^]*?)(?:\s*```[ \t]*$|(?<=\})(?=\s*\n\[[^\]\n]+\][^\n]*\||[ \t]*\n[ \t]*\n|\s*$(?![^])))/gm
  let plan = {}
  try { plan = JSON.parse([...text.matchAll(block)].at(-1)?.[1] || '{}') || {} } catch (error) { console.error(error) }
  const asks = (Array.isArray(plan['정할 것']) ? plan['정할 것'] : []).filter(a => a && brief(a.물음)).slice(0, 3)
    .map(a => ({ask: brief(a.물음), why: brief(a.까닭), choices: (Array.isArray(a.고르기) ? a.고르기 : []).map(brief).filter(Boolean).slice(0, 3).map(label => ({label, say: `${brief(a.물음)} → ${label}`}))}))
  const next = (Array.isArray(plan.다음) ? plan.다음 : []).map(brief).filter(Boolean).slice(0, 2)
  const missed = (Array.isArray(plan['못 맞춘 문서']) ? plan['못 맞춘 문서'] : []).map(brief).filter(Boolean)
  return {text: text.replace(block, '').trim(), numbers: numbers(plan.숫자), asks, ...(next.length && {next}), ...(missed.length && {missed})}
}
// 쓰고 있는 답에서 교사에게 보일 데까지. 정리 블록과 분류 줄, 끝에 아직 다 오지 않았을 수 있는 이름표([학생, 옛 꼴 학생A)는 뺀다.
const unfinished = text => text.replace(/\r\n/g, '\n').replace(/(^|\n)[ \t]*(```[ \t]*정리|`{1,2}$|```[ \t]*정?$|\[분류\])[^]*$/, '').replace(/\n\[[^\]\d\n]+\][^\n]*\|[^\n]*$/, '').replace(/\[[^\]\n]*$/, '').replace(/(학생|교사|보호자|이름) ?[A-Z]+$/, '').trim()
const whose = m => m.passed || m.auto ? '앱' : m.via ? '메인 대화에서 전한 말' : {teacher: '교사', agent: '에이전트'}[m.who] || '앱' // 다른 일에서 읽는 대화에 적을 말한 쪽
const joins = m => (m.added || []).map((text, k) => `(${m.addedVia?.[k] === 'ask' ? '물음에 한 답' : m.addedVia?.[k] ? '메인 대화에서 전한 말' : '일하는 중에 덧붙인 말'}) ${text}`)
const join = (m, text, via = false) => Object.assign(m, {added: [...(m.added || []), text], addedAt: [...(m.addedAt || []), now()], addedVia: [...(m.addedVia || []), via], ...(via !== true && m.round && {round: 0})}) // 일하는 중에 덧붙인 말과 물음에 한 답(via는 'ask'). 셋은 늘 같은 차례다. 교사가 말을 보탰으면 앱이 스스로 이어 간 횟수(round)도 다시 센다
// AI의 답 끝에 앱이 붙이는 안내. 교사에게만 보이고, AI에게 지난 대화를 전할 때는 뗀다. AI가 한 말이 아니다.
const VETTED = '\n\n학생 정보로 보이는 말이 있어 기억이나 스킬에서 뺀 것이 있습니다.'
const leftover = unknown => unknown.length ? `\n\n가린 말을 되돌리지 못한 표시가 답이나 문서에 남아 있습니다: ${unknown.join(', ')}. 문서에 있으면 그 자리에 맞는 이름이나 값을 직접 적어 주세요.` : ''
const NOTES = /\n\n(?:학생 정보(?:가 들어 있어|로 보이는 말이 있어) (?:기억에서 뺀|기억이나 스킬에서 (?:빼거나 꺼 둔|뺀)) 것이 있습니다\.|(?:가리기로 한 말이 들어 있어|이름이나 연락처로 보이는 말이 있어) 꺼 둔 것이 있습니다: [^\n]*|(?:원래 값을 찾지 못한|가린 말을 되돌리지 못한) 표시가 답이나 문서에 남아 있습니다: [^\n]*\. (?:확인해 주세요|문서에 있으면 그 자리에 맞는 이름이나 값을 직접 적어 주세요)\.)(?=\n|$)/g
const answered = m => m.who === 'teacher' ? m.text : m.text?.replace(NOTES, '')
const spoken = m => [...(m.fail ? [m.fail.head] : []), answered(m), ...joins(m), ...(m.asks || []).map(a => `(정할 것) ${a.ask}`)].join('\n')
const picks = spot => [spot, ...(Array.isArray(spot.more) ? spot.more : [])] // 짚은 자리 모두. 여러 곳을 짚으면 둘째부터 more에 온다
const said = p => ({...p, text: p.shown || p.text, was: p.text})
// 다시 보낸 파일명은 가리개가 원래 있던 표기로 볼 수 있어, 이전 판에서 이름에 남은 표시도 챙긴다.
const planOnly = work => Boolean(work.messages?.findLast(m => m.who === 'teacher')?.plan) // 마지막 말이 계획만 세우라는 말인지. 다음 말을 보낼 때까지 바꾸는 도구가 막혀 있다
const untaken = names => names.size ? `\n\n쓰다 말았거나 읽을 수 없어 보여 드리지 못한 결과 파일이 있습니다: ${[...names].join(', ')}. 필요하면 다시 만들어 달라고 해 주세요.` : ''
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
  if (plan.unsupported) return {edits: [], formats: [], note: String(plan.unsupported), unsupported: true}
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
const ROUNDS = 5 // 교사의 말 한 번 뒤에 앱이 스스로 이어 가게 하는 횟수(#onward)
const GO_ON = '이어서 해 줘.' // 도중에 끊긴 일을 앱이 잇게 하는 말
const redone = (m, at) => m.who === 'teacher' && !m.via && !m.spot && !m.passed && m.at === at // 고쳐서 다시 보낼 수 있는 말
const readLists = () => { if (BUNDLED) try { return JSON.parse(fs.readFileSync(path.join(path.dirname(ENGINE), 'tools.json'), 'utf8')) } catch (error) { console.error(error) } }
const asked = m => m.who === 'teacher' && !m.passed && !m.auto && m.text !== GO_ON // 시킨 말. 끊긴 일을 앱이 이어서 시킨 말과, 맡긴 것이 끝나 앱이 스스로 이은 차례는 뺀다
const alone = work => Boolean(work.messages?.findLast(asked)?.timed) // 교사 없이 하는 일(예약한 일). 앞 회차에 이어 한 말도 그렇다
// 바로 전하려는 말이 하는 일에 끼어들 수 있는지. 못 하면 까닭(why)을 적어 일이 끝나기를 기다린다.
const prompted = ({spot, files, hide, free, ignored, called, view, plan}, work) => files?.length ? {why: '자료가 들어 있어'} : spot ? {why: '선택한 곳이 있어'} : called?.length ? {why: '@로 고른 것이 있어'} : hide?.length || free?.length || ignored?.length || view !== undefined ? {why: '가릴 말을 따로 고르셔서'} : Boolean(plan) !== planOnly(work) ? {why: '진행 방식이 달라'} : {soon: true}
const calm = item => { if (!item.soon && !item.why) return item; const {soon, why, ...rest} = item; return rest } // 일이 끝난 뒤에 전할 말로 되돌린다
class Works extends EventEmitter {
  #rosterGeneration = 0
  back = new Set() // 뒤에서 돌던 명령의 결과가 와서 앱이 이어 갈 일(#behind)
  #checked = new WeakMap() // 일마다 검사에 통과한 기록과 사본의 지문만 메모리에 둔다.
  constructor(root, {command = HERMES, guardCommand, budget = 900, box = null, windowsStore, desk = defaultDesk({windowsStore})} = {}) {
    super()
    Object.assign(this, {root: path.resolve(root), command, budget, running: new Map(), works: new Map(), lines: new Map(), warm: new Map(), permits: new Map(), questions: new Map(), dropped: new Set(), cutting: new Set(), calming: new Set(), spare: null, seen: new Map(), names: new Map()})
    fs.mkdirSync(this.root, {recursive: true})
    this.deskRoot = outside(path.resolve(desk))
    const data = path.join(this.root, '..')
    this.guard = new Guard(this.root, {command: guardCommand, invalidate: (id, lost) => {
      if (!/^(past|save)-/.test(id)) this.names.set(id, (this.names.get(id) || 0) + 1) // 한 번 쓰고 버리는 이름표는 세지 않는다
      const work = this.works.get(id)
      if (!work) return
      this.#checked.delete(work)
      if (lost) {
        work.remask = true
        const run = this.running.get(id)
        if (run) run.learned = true
      }
    }, torn: id => this.#torn(id)})
    this.tools = new Tools(readLists()) // 도구 목록은 묶을 때 적어 두었다. 없으면 도구를 켜서 묻는다
    this.folders = new Folders(path.join(data, '폴더 사본'), {inside: file => this.inside(file), own: [data, this.deskRoot], left: files => this.emit('took', files), idle: work => this.works.get(work.id) === work && !this.closing && !this.running.has(work.id), settled: work => this.save(work, work.updated)}) // 보호를 끈 일의 작업 폴더
    Object.assign(this, {pipes: new Set(), connecting: new Map()}) // 켜 둔 연결, 여는 중인 대화
    this.pages = new Map() // 그려 둔 미리보기
    this.looked = new Map() // 결과 문서마다 마지막으로 읽었을 때의 시각과 크기
    this.spoiled = [] // 깨져서 비우고 시작한 설정의 이름
    this.hermes = new Hermes({data, lost: this.spoiled, guard: this.guard, deskRoot: this.deskRoot, undone: () => this.#unlearn(), off: name => this.emit('off', name), hidden: () => this.#hidden(),
      // 하는 일이 하나면 그 일에, 아니면 메인 대화에 물음을 둔다.
      held: rule => this.propose(this.get(this.running.size === 1 ? [...this.running.keys()][0] : MAIN), rule)})
    this.links = new Links(this)
    this.school = new School(data, this.guard, this.spoiled)
    // 스킬의 스크립트를 가둬 돌리는 자리. 파이썬은 설치한 앱에 실린 것, Node는 이 앱의 Electron을 쓴다. 원본이 없으면 돌리지 않는다.
    // 스킬의 부품을 받는 uv와 npm도 앱에 실린 것(runtime/box)이다. 개발할 때는 환경 변수로 그 폴더를 알려 준다.
    // python.exe는 앱의 판이 바뀌어도 그대로일 때가 많아, 함께 든 부품까지 보고 사본을 새로 만들지 정한다.
    const within = dir => ['.', 'Lib'].flatMap(sub => fs.readdirSync(path.join(dir, sub), {withFileTypes: true}).filter(f => f.isFile()).map(f => { const {size, mtimeMs} = fs.statSync(path.join(dir, sub, f.name)); return [sub, f.name, size, mtimeMs].join() })).join('\n')
    const tool = (name, env, exe, mark) => { try { const source = BUNDLED ? path.join(path.dirname(PYTHON), '..', 'box', name) : process.env[env]; fs.accessSync(path.join(source, exe)); return {source, exe, mark: mark(source)} } catch { return null } }
    this.box = box || new Box(path.join(data, '상자'), {
      python: BUNDLED ? {source: path.dirname(PYTHON), exe: 'python.exe', mark: within(path.dirname(PYTHON))} : {source: process.env.SCHOOL_BOX_PYTHON, exe: 'python.exe'},
      node: process.versions.electron ? {source: path.dirname(process.execPath), exe: path.basename(process.execPath), mark: process.versions.electron} : null,
      uv: tool('uv', 'SCHOOL_BOX_UV', 'uv.exe', dir => fs.statSync(path.join(dir, 'uv.exe')).mtimeMs), npm: tool('npm', 'SCHOOL_BOX_NPM', 'bin/npm-cli.js', dir => hash(path.join(dir, 'package.json')))})
    if (process.platform === 'win32') (async () => this.box.clean(this.hermes.needs()))().catch(error => console.error(error)) // 지난번에 끝을 못 본 실행이 남긴 것을 거둔다
    try { require('./move.cjs').mend(this) } catch (error) { console.error(error) } // 다른 PC에서 가져오다 멈췄으면 있던 것으로 되돌린다. 못 하면 다음에 켤 때 다시 한다
    this.choice = path.join(data, 'AI.json')
    this.projectsFile = path.join(data, '프로젝트.json'); this.savedProjects = []
    const names = load(this.projectsFile, [], () => this.spoiled.push('프로젝트 목록'))
    if (Array.isArray(names) && names.every(name => typeof name === 'string' && name)) this.savedProjects = names
    this.copiesFile = path.join(data, '사본 지문.txt'); this.placesFile = path.join(data, '사본 폴더.json'); this.places = Object.create(null) // 프로젝트마다 고른 폴더. 적용될 때마다 결과의 사본을 거기에도 둔다
    for (const [project, folder] of Object.entries(load(this.placesFile, {}, () => this.spoiled.push('함께 저장할 폴더')) || {})) if (typeof folder === 'string') this.places[project] = folder
    this.directionsFile = path.join(data, '프로젝트 지침.json')
    this.ai = 'chatgpt' // 새로 맡기는 일을 할 AI
    this.models = {}; this.offers = {} // 구독(ChatGPT, Claude)에서 교사가 고른 모델과, 헤르메스가 대화를 열며 고를 수 있다고 알려 준 모델들. 헤르메스가 알려 주지 않은 모델은 고를 수 없다
    this.picks = {} // 헤르메스의 목록에서 골라 연결한 AI. {헤르메스가 부르는 이름: {name, model}}
    const chosen = load(this.choice, {}, () => this.spoiled.push('고른 AI')) || {}
    try { const {ai, picks} = chosen; for (const [id, pick] of Object.entries(picks || {})) if (!Object.hasOwn(AIS, id) && typeof pick?.name === 'string' && typeof pick.model === 'string') this.picks[id] = {name: pick.name, model: pick.model, ...(typeof pick.address === 'string' && {address: pick.address})}; if (this.known(ai)) this.ai = ai } catch {}
    try { const {models, offers, effort} = chosen; if (EFFORTS.includes(effort)) this.effort = effort; for (const id of Object.keys(AIS)) { if (Array.isArray(offers?.[id])) this.offers[id] = offers[id].filter(m => typeof m === 'string'); if (typeof models?.[id] === 'string' && this.offers[id]?.includes(models[id])) this.models[id] = models[id] } } catch {}
    this.backup = ''; this.away = null // 사용량이 차면 이어서 할 AI(비면 잇지 않고 기다린다)와, 그 AI가 새 일까지 맡고 있는 동안의 {from, to, until}
    if (this.known(chosen.backup)) Object.assign(this, {backup: chosen.backup, away: chosen.away || null})
    this.found = claude.find() // 엔진을 켤 때 있던 Claude Code
    this.nameless = new WeakMap() // 일마다 마지막으로 준 에이전트의 글과 거기서 이름을 지운 것
    this.airedMark = new WeakMap() // 일마다 대화에 넣은 기억과 스킬 목록을 마지막으로 살핀 때의 이름 표시(#namesMark)
    this.seating = new Map() // 보호를 바꾼 뒤 AI 폴더를 비우고 있는 일
    this.asking = new Map() // 도구가 앱에 부탁한 것의 줄. 일마다 하나, 학교 양식에 넣는 것은 모두 함께 하나
    this.whence = new Map() // 폴더나 압축 파일에서 온 자료 → 그 안의 자리('상담 기록/3월'). 놓을 이름의 앞에 붙인다
    this.zips = new Map() // 압축 파일에서 푼 자료 → 교사가 넣은 압축 파일
    this.sealed = new Set() // 암호가 걸렸거나 망가져 풀지 못한 압축 파일. 원본 그대로 넣고 알린다
    this.checks = new Map() // 확인 창마다 지금 살피는 차례. 살피는 중에 창을 닫았거나 다시 살피면 앞의 결과는 버린다
    this.checked = new Map() // 확인 창이 보관한 초안 번호와 입력 사본
    this.patience = 20 // 연결이 꺼지기를 기다리는 시간(초). 연결은 10초 안에 꺼지지 않으면 강제로 끈다(line.cjs)
    this.lent = null // 확인 창이 빌려 쓰는, 미리 열어 둔 자리의 번호
    this.hub = new Hub(async (ask, who, gone) => {
      if (who === TIMED) return this.ring()
      this.lines.get(who)?.hear?.()
      // 이미 가린 채로 돌려주는 글은 임시 이름표 정리 등 마지막 비동기 작업까지 끝난 뒤에 확인한다.
      const guarded = ['mask', 'past', 'list', 'duties', 'app', 'swap'].includes(ask.do) && this.get(who).protect
      const generation = this.#rosterGeneration, moved = this.#moved
      const check = () => {
        if (guarded && (this.relisting || generation !== this.#rosterGeneration)) throw new WorkError('학생 명단이 바뀌는 중이라 결과를 주지 않았다. 다시 요청한다.')
        if (['list', 'past', 'duties'].includes(ask.do) && moved !== this.#moved) throw new WorkError('그사이 교사가 일을 지우거나 보호를 켜서 결과를 주지 않았다. 다시 요청한다.')
      }
      check()
      if (ask.do === 'mask' && ask.picture === true) this.#warn(this.get(who), '그림')
      const result = await (ask.do === 'mask' ? this.#maskTool(who, ask.learnt ? await this.#nameless(who, ask.texts, ask.learnt) : ask.texts, ask.marked === true, ask.seen === true)
        : ask.do === 'app' ? this.#inTurn('앱 설정', who, gone, (run, still) => this.#setup(this.get(who), ask, still))
        : who === MAIN && (this.get(MAIN).protect || ['list', 'duties', 'tell', 'stop'].includes(ask.do)) ? this.#answer(ask, gone) : this.#table(who, ask, gone))
      check()
      if (ask.do === 'mask' && ask.learnt === true) this.running.get(who)?.aired?.(result)
      return result
    })
    this.on('idle', () => this.sweepUp())
    this.timed = new Schedules(data, {cron: args => this.hermes.cron(this.command, args), home: this.hermes.home()})
    this.broken = []; this.stuck = 0; this.unread = [] // 읽지 못한 일과, 그 가운데 옆으로 옮기지 못해 제자리에 남은 수, 그 일들의 문서가 있는 폴더. 나머지 일만 연다
    // 지우다 만 일은 AI 폴더와 메인 대화에 남은 것까지 마저 지운다. 표시가 되는 폴더는 맨 나중에 지운다.
    const gone = [...new Set([this.root, this.deskRoot].flatMap(root => fs.readdirSync(root)).filter(name => name.startsWith(GONE)).map(name => name.slice(GONE.length)))]
    for (const id of fs.readdirSync(this.root)) if (/^\.(점검|확인|지난|옮김|재적용)-/.test(id)) fs.rmSync(path.join(this.root, id), {recursive: true, force: true}) // 살피다 꺼져 남은 임시 자리
    for (const id of fs.readdirSync(this.root)) {
      const file = path.join(this.root, id, 'work.json')
      if (id.startsWith('.')) continue
      if (!fs.existsSync(file)) { // 받다가 적지 못한 일은 넣은 자료의 사본뿐이라 치운다. 한 번이라도 일했으면 보낸 기록이나 문서가 있어 둔다
        try { if (OWN.test(id) && only(path.join(this.root, id), (name, at) => name === 'work.json.tmp' || at === SOURCES)) fs.rmSync(path.join(this.root, id), {recursive: true, force: true}) } catch (error) { console.error(error) }
        continue
      }
      let work
      try {
        work = JSON.parse(read(file)); work.documents = work.documents.filter(d => d.versions.length); work.messages.every(m => m.who.length); work.documents.every(d => d.name.length && d.versions.every(v => v.file.length)); work.updated.localeCompare('')
        if (!work.desk) Object.assign(work, {protect: true, desk: {files: {}, sources: {}}, sent: 0, session: null}) // 보호가 생기기 전의 대화는 잇지 않는다
        if (work.session && work.link !== 'acp') Object.assign(work, {session: null, recap: true}) // 예전 연결 방식의 대화는 요약으로 잇는다
        if (work.session && work.protect && !work.veiled) Object.assign(work, {session: null, recap: true, past: [...(work.past || []), work.session]}) // 기억에서 이름을 지우지 않고 연 대화다. 헤르메스는 첫머리를 저장해 두고 다시 쓴다
        work.link = 'acp'; work.veiled = true
        if (work.permission === 'never') delete work.permission // 묻지 않기는 앱을 켜 둔 동안만 간다
        if (work.pendingReview) { // 가명을 확정하기 전에 꺼졌다. 아직 대화에 적지 않은 말이라 받기 전으로 되돌린다. 쓴 글은 입력 칸에 남아 있다
          if (work.pendingReview.fresh) { this.#clean(work.pendingReview); this.#scrap(work); continue }
          this.#rollback(work, work.pendingReview); this.save(work, work.updated)
        }
        if (work.stale) { this.#settle(work); this.save(work, work.updated) }
        if (work.queued) work.queued = work.queued.map(calm) // 갑자기 꺼지기 전의 일에 하려던 말이 다음 일에 끼어들지 않게 한다
        if (work.state === 'working' || work.state === 'ready' && work.messages.some(m => m.who === 'teacher')) { this.#fail(work, 'off', '', Boolean(work.began && !this.#pointed(work))); try { this.save(work, work.updated) } catch (error) { console.error(error) } } // 적어 두지 않으면 켤 때마다 멈춘 때가 달라져, 다시 해도 메인이 그 결과를 잇지 못한다
        if (work.shieldNext !== undefined) { protection.turn(work, work.shieldNext); this.#drop(work); try { this.save(work, work.updated) } catch (error) { console.error(error) } } // 하던 일이 끝나면 바꾸기로 하고 꺼졌다
        this.works.set(id, work)
        for (const doc of work.documents) this.#recover(work, doc)
      } catch (error) { // 글자는 맞아도 속이 빈 기록과, 여는 데 걸리는 기록도 읽지 못한 것으로 친다. 하나 때문에 앱이 켜지지 않으면 안 된다
        if (error instanceof WorkError || work && error.syscall) throw error // 끝내 잠겨 있거나 적을 자리가 없을 뿐 깨진 것이 아니다
        // 폴더째 옆으로 옮겨 둔다. 자료와 문서는 그 안에 그대로 있고, 같은 번호의 새 일이 덮어쓰지 않는다.
        console.error(error); this.works.delete(id); this.broken.push(id)
        let at = path.join(this.root, `${UNREAD}${id}-${Date.now()}`)
        try { fs.renameSync(path.join(this.root, id), at) } catch (error) { console.error(error); this.stuck++; at = path.join(this.root, id); if (id === MAIN) setAside(file) } // 메인 대화는 바로 새로 적으므로 깨진 기록을 덮지 않게 치워 둔다
        if (fs.existsSync(path.join(at, RESULTS)) && fs.readdirSync(path.join(at, RESULTS)).length) this.unread.push(path.join(at, RESULTS))
      }
    }
    if (!this.works.has(MAIN)) this.save(this.#create({id: MAIN, session: null}, {title: '메인 대화'}))
    const main = this.get(MAIN); main.title = '메인 대화' // 전에 첫 말을 고쳐 이름까지 바뀐 것을 되돌린다
    // 남은 AI 대화와 이름표는 엔진이 켜져야 지운다. 폴더와 함께 번호까지 없어지지 않게 적어 둔다(sweepUp).
    for (const id of gone) try { const work = JSON.parse(fs.readFileSync(path.join(this.root, GONE + id, 'work.json'), 'utf8')); this.#owe(main, {sessions: [...(work.past || []), work.session].filter(Boolean), books: work.protect || work.tagged ? [id] : []}); this.save(main) } catch (error) { if (error.code !== 'ENOENT') console.error(error) }
    if (main.messages.some(m => gone.includes(m.work))) { main.messages = main.messages.filter(m => !gone.includes(m.work)); this.save(main) }
    for (const id of gone) for (const place of [path.join(this.root, '..', '브라우저', id), path.join(this.root, '..', '폴더 사본', id), ...this.desks(id), path.join(this.deskRoot, GONE + id), path.join(this.root, GONE + id)])
      try { fs.rmSync(place, {recursive: true, force: true}) } catch (error) { console.error(error); break }
    // 미리 열어 두고 쓰지 않은 대화의 AI 폴더. 앱을 끌 때마다 하나씩 남는다. 앱이 여는 데 쓰는 두 파일만 있을 때 치운다. 이 폴더는 자료 폴더를 따로 정해 켠 아테나도 함께 써서, 모르는 번호라고 다 치우면 안 된다.
    for (const id of fs.readdirSync(this.deskRoot)) if (OWN.test(id) && !this.works.has(id))
      try { if (only(this.desk({id}), name => name === '앱.json' || name === '.hermes.md')) fs.rmSync(this.desk({id}), {recursive: true, force: true}) } catch (error) { console.error(error) }
    this.#sweep()
    try { this.school.mend(); this.hermes.mend() } catch (error) { console.error(error) }
    for (const told of main.messages) if (told.who === 'told' && told.open && !this.works.has(told.work)) told.open = false // 읽지 못한 일이면 닫아만 둔다
    for (const work of this.works.values()) try { this.#arrived(work) } catch (error) { console.error(error) } // 앱이 꺼지는 바람에 알리지 못한 결과
    const {ready} = this.#due(main); if (ready.length) { main.left = [main.left, ...ready.map(m => m.then)].filter(Boolean).join('\n'); for (const m of ready) delete m.then; try { this.save(main, main.updated) } catch (error) { console.error(error) } } // 앱을 다시 켰으면 저절로 잇지 않고 다음 말에 함께 보낸다. 아직 끝나지 않은 일의 것은 끝난 뒤에 잇게 둔다
    // 앱만 갑자기 죽으면 엔진은 살아남아 뒤에서 명령을 계속 돌린다. 끄게 하고, 그사이 끝난 결과는 저절로 잇지 않고 교사의 다음 말에 함께 보낸다.
    try {
      this.#gatherAll(); this.back.clear()
      const notes = this.hermes.home('school-agent', '대화')
      for (const name of fs.existsSync(notes) ? fs.readdirSync(notes) : []) if (/\.(behind|ended|ended\.read)$/.test(name)) {
        if (name.endsWith('.behind')) fs.writeFileSync(path.join(notes, name.replace(/behind$/, 'halt')), '')
        fs.rmSync(path.join(notes, name), {force: true})
      }
    } catch (error) { console.error(error) }
  }
  // 베끼거나 이름을 되돌리다 꺼져 남은 임시 자리를 켤 때 치운다. 덜 베낀 자료가 다음 말에 AI에게 가지 않는다.
  #sweep() {
    const list = at => { try { return fs.readdirSync(at).map(name => path.join(at, name)) } catch { return [] } }
    for (const work of this.works.values()) for (const at of [...[SOURCES, RESULTS].map(name => this.folder(work, name)), ...list(this.folder(work, VERSIONS))])
      for (const file of list(at)) if (HALF.test(path.basename(file))) try { fs.rmSync(file, {recursive: true, force: true}) } catch (error) { console.error(error) }
  }
  // 이름표 파일이 깨지면 그 이름을 함께 가려야 하는 다른 일도 보내지 않는다. 무엇 때문인지와 풀 길을 말한다.
  #torn(id) {
    const file = [...this.school.forms(), ...this.school.shared()].find(f => f.scope === id)
    return (file ? `학교 양식 창에 넣은 "${file.name}"의` : id === MAIN ? '메인 대화의' : `"${this.works.get(id)?.title || '지난'}" 일의`) + ' 이름표 파일이 깨져 이름을 확인할 수 없어 멈췄습니다. '
      + (file ? '그 파일을 빼고 다시 넣으면 됩니다.' : id === MAIN ? '설정의 "의견 보내기"로 알려 주세요. 보호를 끈 일은 그대로 할 수 있습니다.' : '그 일의 문서를 다른 곳에 저장해 둔 뒤 그 일을 지우면 다른 일은 다시 할 수 있습니다.')
  }
  // 일의 기록에 적힌 이름으로 파일을 읽고 쓰고 지우는 곳은 모두 여기를 지난다. 다른 PC에서 가져온 기록이 일 폴더 밖을 가리키면 멈춘다.
  folder(work, ...rest) {
    const home = path.join(this.root, work.id), at = path.join(home, ...rest)
    if (path.dirname(home) !== path.normalize(this.root) || at !== home && !at.startsWith(home + path.sep)) throw new Error('일 폴더 밖의 파일이 적혀 있다')
    return at
  }
  desk(work, ...rest) { return path.join(this.desks(work.id)[work.flip ? 1 : 0], ...rest) }
  desks(id) { return [id, id + '-2'].map(name => path.join(this.deskRoot, name)) } // 보호를 바꾸면 다른 쪽을 쓴다(protect.cjs의 swap)
  get(id) { const work = this.works.get(id); if (!work) throw new WorkError('없는 일입니다.'); return work }
  // 가명을 확정하는 중인 새 일은 아직 받은 것이 아니라 보이지 않는다. 열어서 말을 보태거나 줄 세울 수 없게 한다.
  list() { return [...this.works.values()].filter(w => !w.pendingReview?.fresh).sort((a, b) => b.updated.localeCompare(a.updated)) }
  save(work, at = now()) {
    work.updated = at
    const file = this.folder(work, 'work.json')
    keep(file, JSON.stringify(work, function (key, value) { return this === work && ['seats', 'permits', 'question', 'behind'].includes(key) ? undefined : this === work && key === 'messages' ? value.filter(m => !m.unsaved) : value }, 1)) // 일하는 담당과 기다리는 허락, 물음, 뒤에서 도는 명령, 적지 못했다는 안내는 그때만 있는 것이라 적지 않는다
    if (!work.pendingReview?.fresh) this.emit('change', work)
  }

  // ChatGPT와 Claude 구독은 앱이 정해 둔 것이고(ais.cjs), 나머지는 교사가 헤르메스의 목록에서 골라 연결한 것이다.
  known(ai) { return Object.hasOwn(AIS, ai) || Object.hasOwn(this.picks, ai) }
  nameOf(ai, work) { return AIS[ai]?.name || this.picks[ai]?.name || work?.aiName || 'AI' } // 연결을 끊었거나 다른 PC에서 옮겨 온 일의 AI는 그 일에 적어 둔 이름으로 부른다
  modelOf(ai) { return AIS[ai] ? this.models[ai] ? `${AIS[ai].model.split(':')[0]}:${this.models[ai]}` : AIS[ai].model : `${ai}:${this.picks[ai]?.model}` } // 헤르메스가 아는 이름(제공자:모델)
  #keep() { keep(this.choice, JSON.stringify({ai: this.ai, picks: this.picks, models: this.models, offers: this.offers, ...(this.backup && {backup: this.backup, away: this.away}), ...(this.effort && {effort: this.effort})})) }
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
  // 바꾸면 메인 대화와 새로 맡기는 일부터 그 AI로 한다. 하던 일은 그 일에서 따로 바꾼다(move).
  use(ai) {
    if (!this.known(ai)) throw new WorkError('없는 AI입니다.')
    this.ai = ai; this.away = null; this.#keep()
    if (this.spare) this.#turnTo(this.spare.work)
    if (!this.running.has(MAIN)) this.#turnTo(this.get(MAIN))
  }
  // 메인 대화와 새 일을 지금 할 AI. 교사가 고른 AI(this.ai)는 바꾸지 않고, 그 AI의 사용량이 다시 생길 때까지만 정해 둔 AI로 바로 시작한다.
  using() { const {from, to, until} = this.away || {}; return from === this.ai && to && to === this.backup && Date.now() < until ? to : this.ai }
  setBackup(ai) {
    if (ai && !this.known(ai)) throw new WorkError('없는 AI입니다.')
    this.backup = ai || ''; this.away = null; this.#keep(); this.emit('ais')
  }
  // 이 대화를 다른 AI로 새로 연다. 메인 대화는 끝나지 않으므로 말할 때마다 지금 고른 AI로 맞춘다.
  #turnTo(work, ai = this.ai) {
    if ((work.ai || 'chatgpt') === ai) return
    work.ai = ai; this.#drop(work)
    if (work.id !== MAIN && work.model) work.model = this.modelOf(ai)
    if (this.works.has(work.id)) this.save(work, work.updated)
  }
  // 교사가 맡긴 일 하나의 AI와 모델을 바꾼다. 메인 대화와 다른 일은 그대로다. AI가 바뀌면 나눈 대화를 요약해 새 대화로 잇고, 모델만 바뀌면 하던 대화에서 바꾼다(#connect).
  // 하다 만 일이면 어느 AI가 어느 말(at)에서 멈췄는지만 적어 두고(halfway), 알리는 글은 보낼 때 그때의 보호 상태로 만들어 지난 대화의 요약에 붙인다. 답 없이 거듭 바꾸면 처음 것을 둔다. "다시 하기"도 바꾼 AI가 받는다(retry). 사용량을 기다리던 것은 그만둔다.
  move(id, ai, model = this.modelOf(ai).slice(this.#provider(ai).length + 1)) {
    const work = this.get(id), from = work.ai || 'chatgpt'
    if (id === MAIN || !this.known(ai) || typeof model !== 'string' || !model.trim()) throw new WorkError('이 일의 AI를 바꾸지 못했습니다.')
    if (this.closing || this.relisting || this.running.has(id)) throw new WorkError('하는 일이 끝나거나 멈춘 뒤에 바꿀 수 있습니다.')
    const to = `${this.#provider(ai)}:${model.trim()}`
    if (AIS[ai] && to !== this.modelOf(ai) && !(ai === from && to === work.model) && !this.offers[ai]?.includes(model.trim())) throw new WorkError('그 AI에 없는 모델입니다.')
    const {at} = work.messages.findLast(m => m.who === 'teacher') || {}
    if (ai !== from && ['failed', 'stopped'].includes(work.state) && work.halfway?.at !== at && this.#halfway(work)) work.halfway = {at, ai: from, ...(work.state === 'failed' && {kind: work.fail.kind})}
    this.#turnTo(work, ai); work.model = to
    if (ai !== from && work.fail?.kind === 'usage') { delete work.fail.until; work.fail.stay = true }
    this.save(work, work.updated)
  }
  // 로그인이 풀려 멈춘 일과, 그렇게 된 가장 늦은 때
  #cut(ai) { return this.list().filter(work => work.state === 'failed' && work.fail?.kind === 'login' && !work.fail.joined && (work.fail.ai || 'chatgpt') === ai) } // 다시 연결하고도 잇지 않기로 한 일(joined)은 교사가 다시 하기를 눌러야 한다
  lost(ai) { return Math.max(0, ...this.#cut(ai).map(work => new Date(work.fail.at).getTime())) }
  // all이 거짓이면 ChatGPT만 쓰는 동안 Claude Code를 켜 보지 않는다.
  async ais(all) {
    const states = {chatgpt: this.hermes.connected() ? 'on' : 'login', claude: all || [this.ai, this.backup].includes('claude') ? await claude.state() : 'login'}
    const using = this.using(), stand = id => ({backup: id === this.backup, ...(id === using && id !== this.ai && {until: this.away.until, unsure: this.away.unsure})}) // until: 고른 AI 대신 이때까지 새 일을 맡는다. unsure면 어림한 때다
    return [...Object.entries(AIS).map(([id, {name}]) => ({id, name, state: states[id], now: id === this.ai, ...stand(id), model: this.modelOf(id).split(':').slice(1).join(':'), models: this.offers[id] || []})), ...Object.entries(this.picks).map(([id, {name, model, address}]) => ({id, name, model, address, state: 'on', now: id === this.ai, ...stand(id), picked: true}))]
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
  wake() { if (!this.closing && !this.switching && this.hermes.guarded()) this.hermes.wake(this.command) } // 엔진만 켠다. 앱을 켠 뒤 한 번만 한다
  prepare() {
    if (this.closing || this.switching) return Promise.resolve()
    this.wake()
    this.dawn(); this.#warmMain()
    if (this.spare) {
      if (!this.spare.mark || this.spare.mark === this.hermes.mark()) return this.spare.ready
      const id = this.spare.work.id // 그새 기억이나 스킬이 바뀌었다
      this.spare = null; this.#toss(id)
    }
    const spare = this.spare = {work: {id: newId(), session: null, ai: this.using(), protect: true}, mark: ''}
    spare.ready = (async () => {
      this.#early(spare.work); this.lines.get(spare.work.id)?.ahead() // 문서 도구는 엔진이 켜지는 동안 켠다
      const named = this.guard.scan(['김민준']); named.then(() => { this.reaped ||= this.#reap() }, () => {}) // 이름 찾는 도구도 엔진을 기다리는 동안 켠다. 못 켰으면 아래에서 알린다
      await this.warm.get(MAIN)?.ready // 둘이 함께 열면 엔진을 두 번 켜려다 서로 늦어진다. 먼저 쓰는 메인 대화부터 연다
      if (this.closing || this.spare !== spare) return // 그새 끝내거나 지우는 중이면 새로 켜지 않는다
      await named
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
    if (this.running.has(MAIN) || main.turned || this.seating.has(MAIN) || this.warm.has(MAIN) || line && !line.closed) return
    const warm = {mark: ''}
    this.warm.set(MAIN, warm)
    warm.ready = (async () => { this.#early(main); await this.hermes.vet(); warm.mark = this.hermes.mark(); if (this.warm.get(MAIN) === warm) await this.connect(main) })() // 그새 버렸거나 일이 이어받았으면 그쪽이 연다
     .catch(error => { console.error(error); if (this.warm.get(MAIN) === warm) this.warm.delete(MAIN) })
  }
  // 교사가 화면에서 이 대화의 보호를 켜거나 끈다. 하는 중이면 적어 두었다가 끝난 뒤에 바꾼다. 말로 바꾸는 길은 없다.
  async shield(id, on) {
    const work = this.get(id)
    await this.seating.get(id)?.catch(() => {})
    if (this.closing || this.relisting) throw new WorkError(this.closing ? '앱을 끝내는 중입니다.' : '학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 해 주세요.')
    if (this.running.has(id)) { if (on === work.protect) delete work.shieldNext; else work.shieldNext = on; return this.save(work, work.updated) }
    if (on !== work.protect) this.#shield(work, on)
  }
  #shield(work, on, said) {
    if (on) try { this.#gather(work) } catch (error) { console.error(error) } // 끝난 명령의 결과는 다음 말과 함께 가려서 보낸다
    const stilled = on && this.still(work.id); if (on) { delete work.behind; this.back.delete(work.id) }
    protection.turn(work, on, said); if (on) this.#shift(); this.#arrived(work) // 끄면서 막힌 말은 메인에 알린다
    if (stilled) work.messages.push({who: 'app', at: now(), text: '보호를 켜서 뒤에서 돌던 명령을 껐습니다.', shield: null})
    if (on && work.permission === 'never') delete work.permission // 묻지 않기는 끈 동안만 간다. 도로 끄면 다시 고른다
    for (const [at, check] of this.checks) if (check.scope === work.id) this.uncheck(at) // 앞의 상태에서 살핀 것은 쓰지 않는다
    this.#checked.delete(work); this.warm.delete(work.id)
    this.#renew(work)
    this.#reseat(work).then(() => { if (work.id === MAIN) this.#warmMain() }).catch(error => { // 다음 말이 늦지 않게 미리 해 둔다. 못 하면 말을 보낼 때 다시 한다
      console.error(error)
      if (this.closing || !work.turned || this.works.get(work.id) !== work) return
      work.messages.push({who: 'app', at: now(), text: `${error instanceof WorkError ? error.message : '앞에서 나눈 말과 자료를 아직 다시 준비하지 못했습니다.'} 다음 말을 보내면 다시 해 보고, 안 되면 보내지 않습니다.`, shield: null}); this.save(work, work.updated)
    })
  }
  // 일하다 앱이 꺼진 일이 그때까지 만들어 둔 문서를 거둔다. 멈추기를 눌렀을 때와 같다. 가리개가 켜진 뒤에 한 번 하고, 그 일에 온 말은 다 거두기를 기다린다(#reseat). AI가 도구를 쓰기 전에 꺼졌으면(began) 만든 것이 없다.
  reaping = new Map()
  async #reap() {
    for (const work of this.works.values()) {
      const {fail} = work, told = fail?.kind === 'off' && fail.began && work.messages.findLast(m => m.fail)
      if (!told || told.documents || this.closing || this.running.has(work.id) || this.seating.has(work.id)) continue
      const job = this.#collect(work, '아테나가 만들다 멈춤').then(({changed, unknown, skipped}) => {
        fail.text += leftover([...unknown]) + untaken(skipped)
        Object.assign(told, {fail, text: fail.text, documents: changed}); this.save(work, work.updated)
      }).catch(error => console.error(error)).finally(() => this.reaping.delete(work.id))
      this.reaping.set(work.id, job); await job
    }
  }
  // 보호를 바꾼 일의 AI 폴더를 바꾼다. 끝나기 전에는 아무 말도 보내지 않는다(#turn).
  #reseat(work) {
    if (!work.turned && !this.seating.has(work.id)) return this.reaping.get(work.id) || Promise.resolve()
    if (!this.seating.has(work.id)) this.seating.set(work.id, (async () => {
      await this.reaping.get(work.id)
      await this.connecting.get(work.id)?.catch(() => {})
      const line = this.lines.get(work.id); this.lines.delete(work.id); await line?.close()
      this.#drop(work)
      await this.#collect(work, '아테나가 만듦') // 앞의 상태에서 만들고 아직 올리지 못한 것
      if (work.protect) await protection.learn(this, work, this.#maskOptions(work))
      await protection.swap(this, work, () => this.#collect(work, '아테나가 만듦'))
      this.save(work, work.updated)
    })().finally(() => this.seating.delete(work.id)))
    return this.seating.get(work.id)
  }
  // 어제 끈 메인은 켜고 시작한다. 메인에는 여러 일과 빠른 입력창의 말이 모여, 끈 것을 잊은 채 다른 학생 이야기를 하기 쉽다. 일은 그대로 둔다.
  // 사용량을 기다리는 말이 있으면 시킨 대로 끈 채 하게 두고, 선생님이 새로 말할 때(said) 그 기다림을 거두고 켠다.
  // 모두 지우거나 다른 PC의 자료를 가져와 다시 켜는 동안에는 메인이 없다. 10분마다 도는 자리에서 던지면 오류 창이 뜬다.
  dawn(said = false) {
    const main = this.works.get(MAIN)
    if (!main || this.running.has(MAIN) || this.relisting || !protection.forgotten(main) || main.fail?.until && !said) return
    delete main.fail?.until
    this.#shield(main, true, protection.AGAIN)
  }
  #create(work, more) {
    Object.assign(work, {project: '', link: 'acp', veiled: true, protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'ready', status: '', messages: [], documents: [], created: now(), updated: now()}, more)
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
        const {name, ext} = parted(this.#nameOf(file))
        let as = name + ext
        const clash = n => fs.readdirSync(this.folder(work, SOURCES)).some(f => same(placedAs(f), placedAs(n))) // 놓일 이름끼리 겹치지 않게 한다
        for (let n = 2; clash(as); n++) as = `${name} (${n})${ext}`
        taken.push(as); put(file, this.folder(work, SOURCES, as), true)
        if (sealed && hash(this.folder(work, SOURCES, as)) !== sealed[n]) throw new WorkError('살펴본 뒤에 자료가 바뀌었습니다. 다시 확인해 주세요.')
        // 사본은 넣은 때가 고친 때로 남아, 숫자가 어긋날 때 알리려고 원본 파일의 것을 적어 둔다. 메인 대화가 넘긴 자료는 이미 사본이라 메인이 적어 둔 것을 잇고, 없으면 모르는 채로 둔다
        const held = this.#from(file)
        dated[as] = held ? held.dated?.[path.basename(file)] : fs.statSync(file).mtime.toISOString()
      }
    } catch (error) {
      console.error(error); for (const name of taken) fs.rmSync(this.folder(work, SOURCES, name), {force: true}) // 남기면 다음 말에 딸려 나간다
      if (error instanceof WorkError) throw error
      throw new WorkError(reason(error, '자료를 읽지 못해 보내지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.'))
    }
    return Object.assign(taken, {dated})
  }
  // 이 파일이 다른 일의 자료 폴더에 있는 것이면 그 일. 메인 대화가 시킨 일에 넘긴 자료다
  #from(file) { return [...this.works.values()].find(w => path.dirname(file) === this.folder(w, SOURCES)) }
  #nameOf(file) { return named(file, this.whence.get(file)) }
  // 고른 파일과 폴더, 압축 파일을 넣을 파일로 펴고, 넣을 수 있는 것과 없는 것을 가른다. 화면은 folders로 폴더 하나를 한 줄로 접어 보인다.
  async open({files: paths, protect = true, room}) {
    const got = await spread(paths, {protect, room})
    for (const file of got.files) if (got.from[file]) this.whence.set(file, got.from[file])
    for (const file of got.sealed) this.sealed.add(file)
    for (const [file, zip] of Object.entries(got.zips)) this.zips.set(file, zip)
    const out = this.sift({files: got.files, protect})
    return {...out, why: [...got.why, out.why].filter(Boolean).join('\n'), folders: Object.fromEntries(out.files.filter(f => this.whence.has(f)).map(f => [f, this.whence.get(f).split('/')[0]]))}
  }
  // 일이 받았거나 받을 차례를 기다리는 자료. 압축 파일은 교사가 넣은 그 파일로 알린다. 오늘 화면의 새로 받은 파일(files.cjs)에서 빠진다
  #took(files) { if (files.length) this.emit('took', [...new Set(files.map(file => this.zips.get(file) || file))]) }
  // 살펴본 자료를 일에 받는다. 사본이 본 것과 같고 이 일의 이름표가 살필 때 그대로일 때만 받는다. 아니면 사본도 이름표도 남기지 않는다.
  // letters: 교사가 글자만 보내기로 한 사진(files에 든 경로). 원본은 어느 길로도 AI에 보내지 않는다.
  #accept(work, files, seen, letters = []) {
    let taken
    try { taken = this.#take(work, files, seen?.files) } catch (error) { if (seen) this.#discard(seen); throw error }
    try { this.#seen(work, seen, taken) } catch (error) { for (const name of taken) fs.rmSync(this.folder(work, SOURCES, name), {force: true}); throw error }
    if (work.protect) {
      const what = taken.map(name => unmasked(this.folder(work, SOURCES, name)))
      // 원본 그대로 놓을 자료. 살필 때 정해진 대로 하고, 메인 대화가 넘긴 자료는 메인에서 정한 것을 잇는다
      const raw = taken.filter((name, n) => seen ? seen.raw.includes(n) : what[n] === '형식' || this.#from(files[n])?.raw?.includes(path.basename(files[n])))
      if (raw.length && !seen && files.some(file => !this.#from(file))) this.#warn(work, '형식') // 확인 창 없이 온 자료라 아직 알리지 않았다
      if (raw.length || work.raw) work.raw = [...(work.raw || []).filter(name => !taken.includes(name)), ...raw]
      // 넣을 때 화면이 이미 알렸다. 쓸 때(#warn) 또 알리지 않는다
      if (what.some(Boolean) || raw.length) work.warned = [...new Set([...(work.warned || []), ...what.filter(Boolean), ...(raw.length ? ['형식'] : [])])]
    }
    for (const [n, name] of taken.entries()) if (PHOTO.test(name)) (work.photos ??= {})[name] = work.protect && letters.includes(files[n]) ? {letters: true} : {}
    work.dated = JSON.parse(JSON.stringify({...work.dated, ...taken.dated})) // 모르는 것(undefined)은 적지 않는다
    this.#took(files)
    return [...taken]
  }
  // 넣지 못할 파일이 있으면 그 파일(bad)과 까닭을 함께 던진다. 함께 넣은 다른 파일까지 막지 않도록 화면이 그것만 뺀다.
  // 보호를 끈 일은 가릴 것이 없으므로 어떤 형식이든 그대로 받는다.
  #readable(files, protect = true, shelf = false) {
    const {bad, why} = this.sift({files, protect, shelf})
    if (bad.length) throw Object.assign(new WorkError(why), {bad})
  }
  // 고른 파일 가운데 넣을 수 있는 것(files)과 넣지 못하는 것(bad), 그 까닭.
  sift({files, protect = true, shelf = false}) {
    const bad = [], why = []
    const refuse = (test, say) => {
      const out = files.filter(test)
      if (!out.length) return
      bad.push(...out); why.push(`${out.map(f => path.basename(f)).join(', ')}: ${say}`); files = files.filter(f => !out.includes(f))
    }
    if (shelf) refuse(f => !PHOTO.test(f) && !SHELF.test(f), '아테나가 읽지 못하는 형식이라 넣지 않았습니다.')
    // 풀 수 있는 압축 파일은 펴서(open) 넣는다. 펴지 않고 온 것을 그대로 두면 가릴 수 있는 문서가 가려지지 않은 채 나간다
    if (protect) refuse(f => ZIP.test(f) && !this.sealed.has(f) && !this.#from(f)?.raw?.includes(path.basename(f)), '압축 파일은 넣지 않았습니다. 압축을 풀어 안에 든 파일을 넣어 주세요.')
    // 다른 프로그램이 잠근 파일은 명단인지, 이름과 내용이 같은지 볼 수 없고 사본도 뜨지 못한다.
    const heads = new Map()
    refuse(f => {
      if (!fs.existsSync(f)) return false
      try { const fd = fs.openSync(f, 'r'), data = Buffer.alloc(5); try { fs.readSync(fd, data, 0, 5, 0) } finally { fs.closeSync(fd) } heads.set(f, data); return false } catch { return true }
    }, '읽지 못해 넣지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.')
    if (files.length) {
      // 명단 파일뿐 아니라 채운 판을 직접 첨부하거나 이름과 확장자를 바꿔 다시 넣어도 보내지 않는다. 큰 파일까지 다 읽지 않게 크기가 같은 것만 지문을 견준다.
      const local = new Map(), size = f => fs.statSync(f, {throwIfNoEntry: false})?.size
      for (const work of this.works.values()) for (const doc of work.documents) {
        for (const v of doc.versions) if (v.localRoster) local.set(v.hash, size(this.folder(work, VERSIONS, v.file)))
      }
      const roster = this.school.rosterMark()
      if (roster) local.set(roster, size(this.school.rosterFile()))
      const sizes = new Set(local.values())
      if (local.size) refuse(f => heads.has(f) && (sizes.has(size(f)) || sizes.has(undefined)) && local.has(hash(f)), '등록한 학생 명단과 그 명단으로 채운 문서는 AI에게 보낼 수 없습니다.')
    }
    // 이름과 내용이 다른 PDF는 글로 바꾸는 길을 건너뛰어 원본째 나간다.
    if (shelf) refuse(f => heads.has(f) && pdf.isPdf(heads.get(f)) !== /\.pdf$/i.test(f), '파일 이름과 내용의 형식이 달라 넣지 않았습니다.')
    const raw = protect ? files.flatMap(file => unmasked(file) ? [{file, what: unmasked(file)}] : []) : []
    return {files, bad, why: why.join('\n'), ...(raw.length && {raw})}
  }
  // via: 메인 대화가 전한 말이면 참
  // agent: 이 일을 맡을 에이전트의 자리(hermes.cjs의 roles). 정해 둔 AI가 있으면 그 AI로 한다
  start(text, files = [], {protect = true, via = false, agent = '', ai = this.#aiFor(agent), hide = [], free = [], ignored = [], seen = null, checked = false, view = seen?.view, timed = '', bare = false, lack = '', skip = [], project = '', folders = [], plan = false, permission = '', letters = [], called = []} = {}) {
    if (this.closing || this.relisting) throw new WorkError(this.closing ? '앱을 끝내는 중입니다.' : '학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.')
    if (agent && !this.hermes.roles().some(r => r.seat === agent)) throw new WorkError('그새 지웠거나 끈 에이전트입니다. 다른 에이전트를 골라 주세요.')
    this.#readable(files, protect)
    if (protect && folders.length) throw new WorkError('보호를 켠 일은 원본을 만지지 않고 사본으로 일합니다. 작업 폴더는 보호를 끈 일에서 골라 주세요.')
    folders = this.folders.fine(folders)
    const selected = this.#selectedProject(project)
    if (seen && seen.project !== selected) {
      this.#discard(seen)
      throw new WorkError('살펴본 뒤에 프로젝트가 바뀌었습니다. 다시 확인해 주세요.')
    }
    try { this.#here(called) } catch (error) { if (seen) this.#discard(seen); throw error }
    if (selected && !via) this.addProject(selected)
    // 확인 창을 거친 일은 그 창이 빌려 간 자리일 때만 잇는다. 다른 확인 창이 빌려 간 자리는 건드리지 않는다.
    const spare = this.spare && protect && (seen ? seen.scope === this.spare.work.id : this.lent?.id !== this.spare.work.id) ? this.spare : null; if (spare) this.spare = null
    if (spare) { this.warm.set(spare.work.id, spare); this.#turnTo(spare.work, ai) }
    const work = this.#create(spare?.work || {id: seen?.scope || newId(), session: null, ai}, {title: firstTitle(text), protect})
    if (selected) Object.assign(work, {project: selected}, via ? {aimed: true} : {projectChosen: true, shareable: false}) // 메인 대화가 고른 것(via)은 교사가 고른 것처럼 굳히지 않는다
    if (agent) work.agent = agent
    work.model = this.modelOf(ai) // 뒤에 고른 모델을 바꿔도 이 일은 시작한 모델로 한다. 이 일에서 바꾸면(move) 그때부터 바뀐다
    if (hide.length) Object.assign(work, {hide, shareable: false})
    if (free.length) work.free = free
    if (ignored.length) work.ignored = ignored
    if (folders.length) work.folders = folders
    if (this.#lent(called).length) work.borrowed = this.#lent(called)
    if (skip.length) work.skip = skip // 이번 일에는 놓지 않기로 한 학교 양식과 공통 자료
    if (permission && !protect && !timed) this.setPermission({id: work.id, way: permission})
    if (timed) Object.assign(work, {timed, ...(bare && {bare})}) // bare: 교사가 없는 사이 여는 일이라 학교 양식, 공통 자료, 시간표, 학사일정, 다른 일의 프로젝트 이름이 저절로 따라가지 않는다
    try { const taken = this.#accept(work, files, seen, letters); work.messages.push({who: 'teacher', text, via, files: taken, ...settled(called, files, taken), at: now(), ...(plan && {plan}), ...(timed && {timed: true}), ...(lack && {lack}), ...(protect && (view !== undefined ? {view} : checked && {plain: true}))}); this.save(work) } catch (error) {
      // 받지 못한 일은 목록에도 폴더에도 남기지 않는다. 넣은 자료의 사본이 있다
      this.works.delete(work.id); if (seen) this.#discard(seen)
      const scrap = () => { if (!this.works.has(work.id)) this.#scrap(work) }
      if (spare) { this.warm.delete(work.id); spare.ready.then(scrap) } else scrap() // 여는 도중에 닫으면 함께 쓰는 연결까지 물린다
      throw error
    }
    if (hide.length) this.hermes.syncGuard()
    return {work, done: this.#turn(work, () => this.#general(work, text), () => {})}
  }

  #waiting(work) { return Boolean(work.queued?.length && !work.queued[0].held && !work.paused) } // 이 일이 끝나면 저절로 나갈 말이 있는지
  // 줄 맨 앞의 말을 전한다. 메인 대화의 끝난 뒤에 전할 말은 시킨 일이 모두 끝나 결과를 받은 뒤에 전하고, 바로 전하려던 말(soon, why)은 메인의 답만 끝나면 전한다.
  // asked: 교사가 지금 보내라고 했으면 멈추거나 끝내지 못한 일이어도, 시킨 일을 기다리는 메인 대화여도 전한다
  #next(w, asked = false) {
    if (w?.id === MAIN && !w.queued?.length) return this.#carry(w)
    const list = w?.queued || [], at = w?.id === MAIN && this.running.size && !asked ? list.findIndex(q => q.soon || q.why) : 0, next = list[at], rest = list.filter((_, n) => n !== at)
    if (next !== undefined && w.id === MAIN && this.passing) return void this.passing.then(() => this.#next(w, asked)) // 멈춘 일을 다른 AI로 넘길 수 있는지 보는 중이다
    if (next === undefined || list[0].held || w.paused || w.state !== 'done' && !asked || this.closing || this.relisting || this.running.has(w.id) || this.cutting.has(w.id)) return
    // 살펴본 뒤 자료나 문서가 바뀌었으면 받지 않는다. 그 말은 줄 맨 앞에 남기고 뒤의 말도 전하지 않는다. 교사가 입력 칸에 다시 놓아 보내거나 뺀다.
    const hold = error => { w.queued = [{text, spot, files, letters, hide, free, ignored, ...(plan && {plan}), carry, called, told, held: error instanceof WorkError ? error.message : '전하지 못했습니다.'}, ...rest]; this.#record(w); this.#arrived(w); this.emit('held', w) }
    const {text, spot = null, files = [], letters = [], carry, hide, free, ignored, called, checked, view, ai, sums, plan, via, told} = typeof next === 'string' ? {text: next} : next
    try {
      if (w.protect && !via) {
        if (!checked) throw new WorkError('입력칸에 다시 넣어 확인한 뒤 보내 주세요.')
        this.absorb(w)
        if (this.#edited(w).length) throw new WorkError('그사이 고쳐 저장하신 문서가 있습니다. 문서와 함께 다시 확인해 주세요.')
        if (view !== undefined && w.id === MAIN && ai !== this.ai) throw new WorkError('살펴본 뒤에 쓰는 AI가 바뀌었습니다. 다시 확인해 주세요.')
      }
      if (sums && files.some((file, k) => fs.existsSync(file) && hash(file) !== sums[k])) throw new WorkError('줄 세운 뒤에 자료가 바뀌었습니다. 다시 넣어 주세요.')
      w.queued = rest
      this.say(w.id, text, spot, files, {letters, carry, hide, free, ignored, called, checked, view, plan, via}).catch(console.error)
    } catch (error) { hold(error) }
  }
  // again: 앱이 끊긴 일을 이으려고 대신 한 말이면 참
  // passed: 앞의 AI가 도중에 멈춘 일을 다른 AI에게 넘기며 앱이 한 말이면, 화면에 그 말 대신 보일 글
  // checked: 글만 보낸 말이라 확인 창 없이 가려서 보내도 된다. 확인 창에서 보았으면 view는 그때의 가린 모습이고, 보낼 때(#send) 그만큼 가려졌는지 견준다
  // timed: 예약한 일이 앞 회차에 이어 하는 말. lack: 붙인 자료 가운데 넣지 못한 것과 까닭. 답 끝에 붙인다 unread: 넣었지만 속의 그림을 살피지 못한 것도 그렇게 한다
  // auto: 앱이 교사 대신 여는 차례면 {auto: 화면에 보일 까닭, round: 교사의 말 뒤로 이어 간 횟수}(#onward)
  // soon: 일하는 중이면 끝나기를 기다리지 않고 하는 일에 끼워 넣는다(#cutIn). 아니면 일이 끝난 뒤에 전한다
  // redo: 고쳐서 다시 보내는 앞의 말(그 말의 at). 그 말과 뒤에 나눈 말을 지우고 그 자리부터 다시 한다. 만든 문서와 넣은 자료는 남는다
  // letters: 글자만 보내기로 한 사진. 새로 넣은 것은 경로로, 앞말에 넣은 것은 자료의 이름으로 적는다. carry: 덜 가려져 멈췄던 말을 다시 보낼 때 함께 가는 그 말의 자료 이름
  say(id, text, spot = null, files = [], {via = false, ai = this.using(), hide = [], free = [], ignored = [], seen = null, checked = false, view = seen?.view, again = false, redo = null, plan = false, letters = [], carry = [], timed = false, lack = '', unread, soon = false, passed = '', called = [], auto = null} = {}) {
    const work = this.get(id)
    if (again) plan = planOnly(work) // 이어서 하는 말은 앞의 말이 하던 대로 한다
    if (id === MAIN && !via && !again) this.dawn(true)
    try {
    if (redo && (spot || !work.messages.some(m => redone(m, redo)))) throw new WorkError(spot ? '선택한 곳을 풀고 다시 보내 주세요.' : '고칠 말을 찾지 못했습니다. 새 말로 보내 주세요.')
    if (this.closing || this.relisting) throw new WorkError(this.closing ? '앱을 끝내는 중입니다.' : '학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.')
    if (spot && id === MAIN && work.protect) throw new WorkError('보호를 켠 메인 대화는 문서를 고치지 않습니다. 답 아래 "여기까지 복사해 새 일 열기"를 누르면 문서를 들고 새 일로 이어집니다.')
    this.#here(called)
    if (!this.running.has(id) && this.#held(work)) throw new WorkError(`"${this.#held(work).name}" 문서에 확인을 기다리는 바꿀 내용이 있습니다. 먼저 적용하거나 버려 주세요.`)
    if (spot && this.#doc(work, spot.document).versions.at(-1).localRoster) throw new WorkError('명단을 채운 문서는 AI에게 보내지 않습니다. 선택한 곳을 직접 고쳐 주세요.')
    if (redo && this.running.has(id)) throw new WorkError('하는 일이 아직 멈추지 않았습니다. 다시 보내 주세요.') // 고친 말은 줄 세우지 않는다. 부르는 쪽이 먼저 멈춘다(halt)
    // 일하는 중에 한 말은 줄 세워 두었다가 지금 일이 끝나면 차례로 전한다. 멈추거나 끝내지 못하면 남겨 두고 다음에 끝났을 때 전한다.
    // 줄을 멈춰 두었으면 일이 끝난 뒤에 한 말도 줄 끝에 선다. 멈춘 말보다 먼저 가지 않게 한다.
    // 앞서 끼워 넣으려던 말을 아직 가리는 중이면 그 말 뒤에 선다. 멈춘 일은 줄을 전하지 않으므로 기다리지 않는다.
    const holding = !again && !redo && !this.running.has(id) && (work.paused && work.queued?.length > 0 || this.cutting.has(id) && work.state === 'done')
    if (this.running.has(id) || holding) {
      if (via) throw new WorkError('지금 하는 일이 끝나면 말해 주세요.') // 메인 대화가 시킨 말은 줄 세우지 않는다. 가린 이름과 결과 보고가 그 자리에서 이어져야 한다
      // 확인 창에서 본 글은 줄 세웠다가 그대로일 때만 전한다(#next). 자료나 고친 문서의 초안은 지금 하는 일의 이름표와 부딪혀 줄 세우지 않는다
      if (work.protect && !seen && !checked) throw new WorkError('보낼 내용을 다시 확인해 주세요.')
      if (seen) throw new WorkError(holding && work.paused ? '멈춰 둔 말이 있습니다. 다시 전하기를 누르거나 줄을 비운 뒤에 보내 주세요. 쓰신 글은 입력칸에 남겨 두었습니다.' : '자료를 넣은 말은 지금 하는 일이 끝난 뒤에 보내 주세요. 쓰신 글은 입력칸에 남겨 두었습니다.')
      // 자료는 교사가 확인 창에서 본 것(seen)과, 짚은 자리는 그때의 판과 함께 둔다. 전할 때 그대로가 아니면 보내지 않고 남겨 알린다.
      if (spot && this.#doc(work, spot.document).versions.at(-1).n !== spot.version) throw new WorkError('문서가 그사이 바뀌었습니다. 다시 선택해 주세요.')
      if (spot && picks(spot).length > 20) throw new WorkError('한 번에 스무 곳까지 선택할 수 있습니다.')
      this.#readable(files, work.protect)
      // 확인 창이 없는 일(보호를 끈 일)의 자료도 줄 세운 때의 내용을 적어 두고, 확인한 AI가 무엇이었는지도 함께 둔다
      if (!work.queued?.length) delete work.paused // 줄이 비었다가 새로 서면 멈춤은 풀린다
      work.queued = [...(work.queued || []), checked || spot || files.length || carry.length || hide.length || free.length || ignored.length || plan || called.length || soon ? {text, spot, files, ...(letters.length && {letters}), ...(carry.length && {carry}), hide, free, ignored, ...(plan && {plan}), called, ai: this.ai, sums: files.map(file => hash(file)), ...(checked && {checked, view}), ...(soon && (this.running.has(id) || this.cutting.has(id)) && prompted({spot, files, hide, free, ignored, called, view, plan}, work))} : text]; this.save(work, work.updated); this.#took(files)
      this.#cutIn(id)
      return Promise.resolve(work)
    }
    if (spot && this.#doc(work, spot.document).versions.at(-1).n !== spot.version) throw new WorkError('문서가 그사이 바뀌었습니다. 다시 선택해 주세요.')
    if (spot && picks(spot).length > 20) throw new WorkError('한 번에 스무 곳까지 선택할 수 있습니다.')
    this.#readable(files, work.protect)
    } catch (error) { if (seen) this.#discard(seen); throw error } // 받지 않은 말의 확인 창 이름표에는 실제 이름이 있으니 남기지 않는다
    try { for (const word of hide) hidable(word) } catch (error) { if (seen) this.#discard(seen); throw error }
    const taken = this.#accept(work, files, seen, letters)
    const enter = () => {
      this.#choose(work, {hide, free, ignored})
      if (this.#lent(called).length) work.borrowed = [...new Set([...(work.borrowed || []), ...this.#lent(called)])]
      if (id === MAIN) this.#turnTo(work, ai)
      if (!via && !again) delete work.waits
      if (!via && !again && !timed) delete work.bare // 교사가 직접 이어 말하면 여느 일과 같다
      work.messages.push({who: 'teacher', text, via, files: [...this.#bring(work, carry.filter(name => work.photos?.[name]), taken, letters), ...taken], ...settled(called, files, taken), spot: spot && {...said(spot), more: spot.more?.map(said)}, at: now(), ...(timed && {timed}), ...(lack && {lack}), ...(unread && {unread}), ...(plan && {plan}), ...auto, ...(passed && {passed}), ...(work.protect && (view !== undefined ? {view} : checked && {plain: true}))})
      if (redo) this.#cutFrom(work, redo, letters)
      this.#textOnly(work, taken)
      this.save(work)
    }
    // 확인 창을 거친 말은 가명을 확정한 뒤에 대화에 적는다(#turn). 그 전에 실패하거나 꺼지면 일은 받기 전 그대로고, 쓴 글과 가릴 말은 입력 칸에 남는다.
    if (!work.pendingReview) enter()
    return this.#go(work, text, spot, enter)
  }
  // 교사가 가리거나 풀기로 한 말을 일에 적는다.
  #choose(work, {hide = [], free = [], ignored = []}) {
    for (const word of hide) if (!work.hide?.includes(word)) this.#hide(work, word) // 지난 대화에 있던 말일 수 있어 대화를 새로 잇는다
    if (free.length) work.free = [...new Set([...(work.free || []), ...free])]
    if (ignored.length) work.ignored = [...new Set([...(work.ignored || []), ...ignored])]
  }
  // 멈춘 일을 잇기 전에, 그새 한글에서 고친 문서를 살펴본 대로(approve) 확정한다. 새 말이 없어 say를 거치지 않는다.
  async confirmEdited(id, {seen, ...words}) {
    const work = this.get(id)
    if (!seen) return
    if (seen.scope !== id || this.running.has(id) || this.relisting) { this.#discard(seen); throw new WorkError('살펴본 뒤에 이 일이 바뀌었습니다. 다시 확인해 주세요.') }
    try {
      this.#choose(work, words)
      await this.guard.commit(id, seen.draft)
      for (const {version} of this.#edited(work)) if (seen.edited.includes(version.file)) version.reviewed = true
      work.remask = true; this.save(work, work.updated)
    } finally { this.#clean(seen) }
  }
  // 앞의 말을 고쳐 보내기 전에 하는 일을 멈추고, 멈춘 것을 메인 대화에 알리기까지 기다린다. 고칠 말이 없으면 멈추지 않는다.
  async halt(id, redo) {
    if (!this.get(id).messages.some(m => redone(m, redo))) throw new WorkError('고칠 말을 찾지 못했습니다. 새 말로 보내 주세요.')
    if (this.relisting) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.') // 풀어 둔 말을 옛 명단으로 들고 있다
    this.halting = (this.halting || 0) + 1 // 고친 말을 보내는 중이다(relist)
    try { while (this.running.has(id)) { const {over} = this.running.get(id); this.stop(id); await over; await new Promise(resolve => setImmediate(resolve)) } } finally { this.halting-- }
  }
  // 고친 말(대화의 맨 끝에 있다) 앞에서, 고치기 전의 그 말부터 뒤에 나눈 말을 뺀다. 함께 넣었던 자료는 고친 말에 옮긴다. 메인 대화가 시킨 일은 그대로 있으므로 그 줄은 남기고, 결과는 다시 알린다. 보호를 바꾼 것도 그대로라 그 줄을 남긴다.
  // AI의 대화도 다음 말을 보내기 전에 그 앞으로 되돌린다(#rewind). 지금 대화에서 보낸 말이 아니면 새 대화로 잇는다.
  #cutFrom(work, at, letters) {
    const said = work.messages.findLast(m => m.who === 'teacher'), n = work.messages.findIndex(m => redone(m, at)), tail = work.messages.slice(n).filter(m => m !== said), sent = tail.filter(m => m.who === 'teacher' && m.sent?.length)
    for (const p of Object.values(work.photos || {})) if (sent.length && p.n >= sent[0].sent[0]) delete p.shown // 되돌린 말에 붙인 그림은 AI가 잊는다
    if (work.rewind || sent.some(m => m.talk !== work.session || m.resent)) { delete work.rewind; this.#renew(work) }
    else if (sent.length) work.rewind = {session: work.session, turns: sent.reduce((sum, m) => sum + m.sent.length, 0), sent: sent[0].sent[0], recap: sent.some(m => m.recap), guide: sent.some(m => m.guide), brief: sent.some(m => m.brief), direction: sent.find(m => m.direction)?.direction}
    work.messages = [...work.messages.slice(0, n), ...tail.filter(m => m.who === 'told' || m.who === 'work' || m.rewound || m.shield !== undefined).map(m => m.who === 'work' ? {...m, read: false} : m), said]
    if (!n && work.id !== MAIN && !confirmedTitle(work)) work.title = firstTitle(said.text)
    // 고치기 전의 말에 함께 보낸 결과(with, left)는 AI의 대화에서도 지워지므로 다시 보낸다
    for (const m of work.messages) if (m.who === 'work' && tail.some(t => t.who === 'teacher' && t.at === m.with)) m.read = false
    work.left = [...new Set([work.left, ...tail.map(m => m.left)].filter(Boolean))].join('\n\n') || undefined
    // 고치기 전의 말에서 띄운 묻는 상자도 거두고, 앞의 상자를 바꾼 것(before)이면 그 상자로 되돌린다. 막 누른 것은 끝까지 한다
    const raised = tail.flatMap(m => m.raised || []), left = list => list?.length ? list : undefined
    const kept = c => !c || !raised.includes(c.id) || this.settling?.has(c.id) ? c : kept(c.before)
    work.changes = left(work.changes?.map(kept).filter(Boolean))
    work.rules = left(work.rules?.filter(rule => !raised.includes(rule)))
    // 고치기 전의 말에서 이어서 하기로 한 것과 뒤에서 돌리던 명령은 거둔다
    for (const m of tail) if (m.who === 'told') delete m.then
    if (this.still(work.id) || tail.some(m => m.stilled)) work.messages.splice(-1, 0, {who: 'app', at: now(), text: '말을 고쳐 다시 보내셔서 뒤에서 돌던 명령을 껐습니다.'})
    this.back.delete(work.id); if (!work.protect) fs.rmSync(this.#note(work, 'ended'), {force: true})
    said.files = [...this.#bring(work, tail.flatMap(m => m.who === 'teacher' ? m.files || [] : []), said.files, letters), ...said.files]
  }
  // 글자만으로 새로 넣은 사진(taken)을 앞에서 그림째 보냈으면 앞의 것도 글자만으로 바꾼다. 새 대화로 이을 때 앞의 사본이 다시 나가지 않게 한다.
  #textOnly(work, taken) {
    const mark = name => { try { return hash(this.folder(work, SOURCES, name)) } catch { return null } }, only = new Set(taken.filter(name => work.photos?.[name]?.letters).map(mark))
    const same = only.size ? Object.keys(work.photos).filter(name => !work.photos[name].letters && only.has(mark(name))) : []
    this.#bring(work, same, [], same)
  }
  // 앞말에 넣은 자료(names)를 이번 말로 옮긴다. 글자만으로 고른 사진은 그림을 거두고, 같은 사진을 새로 넣었으면(taken) 앞의 것은 치운다. 옮긴 이름을 돌려준다.
  #bring(work, names, taken, letters) {
    const mark = name => hash(this.folder(work, SOURCES, name)), anew = new Set(taken.filter(name => PHOTO.test(name)).map(mark))
    return names.filter(name => {
      if (!work.photos?.[name] || !fs.existsSync(this.folder(work, SOURCES, name))) return true
      const twice = anew.has(mark(name))
      if (!twice && !(work.protect && letters.includes(name))) return true
      if (work.pictures?.[name]) fs.rmSync(this.folder(work, PICTURES, work.pictures[name]), {force: true})
      delete work.desk.sources[name] // 읽은 글에 붙인 말(#aboutPhoto)도 달라져 다시 놓는다
      if (!twice) { work.photos[name] = {letters: true}; return true }
      fs.rmSync(this.folder(work, SOURCES, name), {force: true}); delete work.photos[name]; delete work.dated?.[name]
      return false
    })
  }
  // 헤르메스의 /undo로 AI의 대화를 되돌린다. 지웠다고 알려 온 말이 고친 그 말이 아니면 믿지 않고, 남은 대화를 요약해 새 대화로 잇는다.
  async #rewind(work, line) {
    const {session, turns, sent, recap, guide, brief, direction} = work.rewind, plain = text => String(text).replace(/\s+/g, ' ').trim()
    delete work.rewind
    if (session !== work.session) return line
    let told = ''
    try {
      const {text, pictures} = JSON.parse(fs.readFileSync(this.folder(work, '보낸 것', `${sent}.json`), 'utf8')), undone = plain((await this.#order(line, `/undo ${turns}`, work.protect)).text)
      told = pictures ? undone.includes(plain(text)) : undone.endsWith(plain(text)) // 그림을 붙인 말은 뒤에 이름표가 이어진다
    } catch (error) { console.error(error) }
    if (told) { line.unsay(turns); if (recap) work.recap = true; if (guide) delete work.guided; if (brief) delete work.briefed; if (direction) work.direction = direction; this.save(work); return line } // 지난 대화의 요약이나 안내, 에이전트의 글, 지침을 함께 보냈던 말을 지웠으면 그것도 다시 보낸다
    await line.close(); this.#drop(work); this.save(work)
    return this.#connect(work)
  }
  // 엔진에 시키는 명령(/undo, /usage, /compress). AI에게 하는 말이 아니라서 답인지 가리는 값(spent)은 그대로 둔다. 다만 되돌리거나 줄이면 헤르메스가 0부터 다시 센다. 제때 답이 없으면 그 대화를 닫아 다음 말이 새로 열게 한다.
  async #order(line, text, protect, limit = 20) {
    const spent = line.spent
    let timer
    try { return await Promise.race([line.say(text, {tools: null, protect}), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${text}: 답이 없습니다.`)), limit * 1000) })]) }
    catch (error) { line.close(); throw error } finally { clearTimeout(timer); line.spent = /^\/(undo|compress)/.test(text) ? 0 : spent }
  }
  #go(work, text, spot, enter = () => {}) { return this.#turn(work, async () => {
    if (work.id === MAIN && work.protect) return this.#fresh(work, () => this.#main(work, text))
    if (!spot) return this.#general(work, text)
    // 세특은 짚어 고친 말도 교사의 패턴으로 배워야 해서, 도구를 쓰는 보통 대화에 어느 학생인지 붙여 보낸다.
    if (this.#doc(work, spot.document).versions.at(-1).n !== spot.version) throw new WorkError('문서가 그사이 바뀌었습니다. 다시 선택해 주세요.')
    if (planOnly(work)) { // 짚어 고치기는 앱이 바로 바꾸는 길이다. 계획만 세울 때는 도구가 막힌 보통 대화로 보낸다
      work.messages.findLast(m => m.who === 'teacher').setuk = true
      return this.#general(work, `("${spot.document}"에서 ${picks(spot).map(p => `"${p.text}"`).join(', ')}을 선택하고 한 말)\n${text}`)
    }
    const rows = /\.xlsx$/i.test(spot.document) ? (await this.#setuk(work, spot.document)).rows : [], line = ref => ref.match(/\d+$/)[0]
    const found = picks(spot).map(p => [p, rows.find(r => r.spot.split('!')[0] === p.spot.split('!')[0] && line(r.spot) === line(p.spot))])
    if (!found.some(([, row]) => row)) return this.#spot(work, text, spot)
    if (!found.every(([, row]) => row)) throw new WorkError('세특 칸과 다른 칸은 따로 선택해 주세요.')
    const front = `("${spot.document}"에서 ${found.map(([p, row]) => `${row ? `${row['학번']} ${row['이름']} 학생의 ` : ''}${p.spot.split('!')[1]} 칸`).join(', ')}을 선택하고 한 말)`
    Object.assign(work.messages.findLast(m => m.who === 'teacher'), {setuk: true, front}) // 도구로 고치는 일이라 끊기면 처음부터가 아니라 이어서 한다. 다른 AI가 이어받으면 어느 칸인지도 알려 준다(#halfway)
    return this.#general(work, `${front}\n${text}`)
  }, enter) }
  // 끝내지 못한 일을 다시 한다. AI가 일을 시작했으면 이어서 하고, 아니면 같은 말을 그대로 다시 보낸다.
  // to: 사용량이 찬 AI 대신 이을 AI. left: 도중에 멈춘 일이면 그 AI에게 할 말. 둘 다 handoff만 준다.
  retry(id, to, left) {
    const work = this.get(id), fail = work.state === 'failed' && work.fail
    if (this.closing || this.running.has(id) || !fail?.again) throw new WorkError('다시 할 일이 없습니다.')
    if (this.relisting) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 해 주세요.')
    if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    const asked = work.messages.findLast(m => m.who === 'teacher'), main = this.get(MAIN), ai = to || id !== MAIN && work.ai || fail.ai || 'chatgpt' // 메인 대화의 같은 말은 처음 받은 AI에게만 다시 보낸다. 맡긴 일은 그 일의 AI가 받는다(move)
    const same = {via: asked.via, ai, timed: asked.timed, lack: asked.lack, unread: asked.unread, auto: asked.auto && {auto: asked.auto, round: asked.round}} // 예약한 일이면 이어 한 말도 예약한 말이고, 넣지 못한 것은 그 답에 알린다
    if (to) this.#turnTo(work, ai)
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
      done = this.say(id, text, null, [], {...same, again: true})
      this.running.get(id).resume = fail.resume // 또 끝내지 못해도 남은 것만 다시 시킨다
    } else if (left) done = this.say(id, left.text, null, [], {...same, again: true, passed: left.passed})
    else if (fail.began) done = this.say(id, GO_ON, null, [], {...same, again: true})
    else {
      const told = work.messages.findLast(m => m.who === 'app' && m.fail)
      this.#turnTo(work, ai)
      work.messages = [...work.messages.filter(m => m !== asked && m !== told), asked]
      done = this.#go(work, asked.text, asked.spot && {...asked.spot, text: asked.spot.was, more: asked.spot.more?.map(p => ({...p, text: p.was}))})
    }
    this.emit('count', 'retry')
    // 메인 대화에 알렸던 실패면 거두고, 다시 끝났을 때 알린다(#arrived).
    const old = main.messages.findLast(m => m.who === 'work' && m.work === id), told = old?.fail?.at === fail.at && main.messages.findLast(m => m.who === 'told' && m.work === id && !this.#lined(work, m))
    // 그 실패 하나로 함께 알렸던 말은 모두 다시 연다. 하나라도 닫힌 채 두면 그 말 뒤에 이어서 하기로 한 것을 거두게 된다(#due).
    if (told) { main.messages = main.messages.filter(m => m !== old); for (const m of main.messages) if (m === told || m.who === 'told' && m.work === id && old.turns?.includes(m.turn) && !m.missed) m.open = true; this.save(main) }
    return done
  }
  // 로그인을 새로 했다. 전 계정으로 열어 둔 대화를 닫고, 로그인이 풀려 멈춘 일을 이어서 한다.
  // resume: 멈춘 일을 이을지. 목록에서 고른 AI는 주소를 바꿔 다시 연결할 수 있어, 교사가 그 일의 "다시 연결하기"로 연결했을 때만 잇는다.
  // 잇지 않을 때는 멈춘 일에 다시 연결됐다고만 적어 둔다(joined). 그 일은 멈춘 채 남고, 새 일은 막지 않는다.
  async rejoin(ai = 'chatgpt', resume = true) {
    if (this.away?.from === ai) { this.away = null; this.#keep(); this.emit('ais') } // 다른 계정일 수 있으니 새 일은 고른 AI로 다시 해 본다
    if (!resume) for (const work of this.#cut(ai)) { work.fail.joined = true; this.save(work, work.updated) }
    const again = () => { if (resume) for (const work of this.#cut(ai)) if (work.id !== MAIN && (work.ai || 'chatgpt') !== ai) { work.fail.joined = true; this.save(work, work.updated) } /* 그새 다른 AI로 바꾼 일은 교사가 누를 때 한다 */ else try { this.retry(work.id).catch(console.error) } catch (error) { console.error(error) } }
    const found = claude.find(), same = found === this.found; this.found = found
    if (ai === 'claude' && same) return again() // 로그인은 Claude Code가 부를 때마다 읽는다. 앱을 켠 뒤에 설치했으면 엔진을 다시 켜야 찾는다
    while (this.switching) await this.switching // 앞의 로그인이 엔진을 끄는 중이면 그 뒤에 한다. 겹치면 새로 연 일을 끈다
    await this.#switch(async () => { // 그사이 맡긴 일은 새 계정으로 열릴 때까지 기다린다
      for (const run of [...this.running.values()]) await Promise.race([run.over, run.parked])
      await this.#putOut('AI를 다시 연결하느라')
    })
    if (this.closing) return
    again()
    this.prepare()
  }
  // 엔진을 끈다. 뒤에서 돌던 명령도 함께 꺼지므로 그 일에 알리고, 그사이 끝난 결과는 거둔다. 새 엔진은 켜질 때 지난 엔진이 적은 것을 지운다. then: 대화를 닫고 엔진을 끄기 전에 할 것
  async #putOut(why, then = () => {}) {
    this.spare = null; this.warm.clear()
    for (const work of this.works.values()) if (this.still(work.id)) { work.messages.push({who: 'app', at: now(), text: `${why} 뒤에서 돌던 명령을 껐습니다.`}); this.save(work, work.updated) }
    try { await this.#within(this.closeLines()); await then(); await this.hermes.stop(this.command) } finally { this.#gatherAll() }
  }
  // 바깥 연결(MCP, 플러그인)을 바꾼다. 엔진이 켜진 채로는 새 도구가 늦게 붙고, 다시 싣는 동안 가리기가 빠질 수 있다.
  // 그래서 하는 일이 없을 때만 엔진을 끄고 바꾼다. 켜 둔 연결이 달라졌으면(hermes.cjs의 outside) 하던 대화는 다음 말에서 새 도구와 함께 요약으로 이어진다.
  async refit(job) {
    if (this.running.size || this.switching) throw new WorkError('지금 하는 일이 끝나면 바꿀 수 있습니다.')
    try {
      return await this.#switch(async () => {
        await Promise.allSettled([this.spare?.ready, this.warm.get(MAIN)?.ready])
        await this.#putOut('바깥 연결을 바꾸느라')
        return await job()
      })
    } finally { this.awake(); this.prepare() }
  }
  // 설치된 플러그인. 앱의 확장은 목록에 없어 이 길로는 끄거나 지울 수 없다.
  async plugin(key) {
    const found = (await this.hermes.plugins(this.command))?.find(p => p.key === key)
    if (!found) throw new WorkError('그런 플러그인이 없습니다. 목록을 다시 확인해 주세요.')
    return found
  }
  async setPlugin(plugin, on) { await this.refit(() => this.hermes.setPlugin(this.command, plugin, on)); return true }
  async removePlugin(plugin) { await this.refit(() => this.hermes.removePlugin(this.command, plugin)); return true }
  // 사용량이 차서 멈춘 일을 다른 AI로 지금 잇는다. 앱이 정해 둔 AI로 잇거나(#handover) 교사가 그 일의 단추를 눌렀을 때다.
  // 헤르메스에도 다른 모델로 넘기는 설정(fallback_providers)이 있지만 쓰지 않는다. 대화 도중에 회사를 바꾸고 그 사실을 엔진 안에서만 알려(ACP로는 오지 않는다) 어디로 나갔는지 남길 수 없다.
  handoff(id, to) {
    const work = this.get(id), from = work.fail?.ai
    if (work.fail?.kind !== 'usage' || !this.known(to) || to === from) throw new WorkError('이 일은 다른 AI로 이을 수 없습니다.')
    const passed = `${this.nameOf(from)} 사용량이 차서 ${to === this.backup ? '정해 두신' : '다른'} AI(${this.nameOf(to)})로 이어서 했습니다.`, text = this.#halfway(work)
    if (text) delete work.halfway // 이 글이 그것까지 알린다
    const done = this.retry(id, to, text && {text, passed})
    if (!text) { work.messages.push({who: 'app', at: now(), text: passed}); this.save(work) }
    return done
  }
  // 도중에 멈춘 일을 넘겨받는 AI에게 할 말. 새 대화라 앞의 AI가 이미 한 일을 모르므로, 같은 것을 두 번 고치지 않게 한 것을 알려 준다. 시작하기 전에 멈췄으면 빈 글이다.
  // 보호를 끈 일은 명령처럼 문서로 남지 않는 것도 있어 쓴 도구를 보낸 기록에서 짧게 옮긴다.
  // left: 앞서 멈춘 때(move가 적은 halfway). 그 뒤에 한 말은 빼고 센다. 요약에 붙는 글은 아는 이름만 가리므로, 보호를 켠 일이면 파일 이름이나 맡긴 말 없이 멈췄다는 것만 알린다.
  #halfway(work, left) {
    const next = left ? work.messages.findIndex(m => m.who === 'teacher' && m.at === left.at) + 1 : 0, end = next ? work.messages.findIndex((m, n) => n >= next && m.who === 'teacher') : -1
    if (left && !next) return '' // 그 말을 고쳐 다시 보내 지웠다
    const messages = end < 0 ? work.messages : work.messages.slice(0, end), fail = left ? {...left, began: true} : work.state === 'failed' ? work.fail : {ai: work.ai || 'chatgpt', began: Boolean(messages.findLast(m => m.who === 'teacher')?.sent)} // 교사가 멈춘 일에는 까닭(fail)이 없다
    if (fail.resume || !fail.began && messages.findLast(m => m.who === 'teacher').text !== GO_ON) return ''
    const since = messages.slice(messages.findLastIndex(asked))
    let going = work.behind || []; try { going = this.#going(work) } catch {} // 막 돌려 둔 명령은 아직 화면에 없을 수 있어 확장이 적은 것을 바로 본다. 적는 중이면 앞서 본 것을 쓴다
    const dropped = since.flatMap(m => m.dropped || [])
    const names = [...new Set(since.filter(m => ['app', 'agent'].includes(m.who)).flatMap(m => m.documents || []).map(d => d.name))]
    const used = work.protect ? [] : since.flatMap(m => m.sent || []).flatMap(n => { try { return this.sentItem(work.id, n).used } catch { return [] } }).slice(-20).map(u => `- ${u.name}: ${(typeof u.args === 'string' ? u.args : JSON.stringify(u.args) || '').slice(0, 200)}`)
    const told = [`(앱이 전하는 말이다.) ${this.nameOf(fail.ai, work)}가 이 일을 하다가 ${fail.kind === 'usage' ? '사용량이 차서 ' : ''}도중에 멈췄고 네가 이어받는다. 교사가 시킨 것 가운데 일부는 이미 되어 있을 수 있다.`,
      work.id === MAIN ? '이미 시킨 일은 works_list로 확인하고 다시 시키지 않는다.' : `먼저 ${RESULTS} 폴더와 ${DRAFTS} 폴더의 파일을 열어 어디까지 됐는지 본다.`,
      '이미 된 것은 다시 하지 말고 남은 것만 한다. 값을 올리거나 더하는 일처럼 두 번 하면 틀리는 것은 됐는지 알 수 없으면 하지 말고 교사에게 묻는다.']
    if (left && work.protect) return told.join('\n')
    return [...told,
      ...(since[0].front ? [`교사의 마지막 말은 칸을 선택하고 한 것이다: ${since[0].front}`] : []), ...(names.length ? [`멈추기 전에 만들거나 고친 문서: ${names.join(', ')}`] : []), ...(used.length ? ['멈추기 전에 쓴 도구(됐는지는 확인해야 한다):', ...used] : []),
      ...(dropped.length ? ['나눠 맡긴 일 가운데 교사가 멈춘 것이다. 하지 말고 답에 빠졌다고 한 줄로 알린다:', ...dropped.map(goal => `- ${goal}`)] : []),
      ...(going.length ? ['앞의 AI가 뒤에서 돌려 둔 명령은 아직 돌고 있다. 다시 돌리지 않는다. 끝나면 앱이 결과를 주며 너를 부른다:', ...going.map(command => `- ${command.slice(0, 200)}`)] : [])].join('\n')
  }
  // 정해 둔 AI로 저절로 잇는다. 이었으면 참. 이을 곳이 하나라 그 AI도 차면 거기서 기다리고, 두 AI 사이를 오가지 않는다.
  // waiting: 다시 생기는 때를 찾아 적는 일(#await). 넘기지 못하거나 그새 앱을 꺼도 그때 다시 한다.
  async #handover(work, waiting) {
    const {fail} = work, {ai} = fail, to = this.backup
    if (this.#agentAis()[work.agent]) return false // 교사가 AI를 따로 정해 둔 에이전트의 일은 그 AI를 기다린다
    if (!await this.#taking(to)) return false
    await new Promise(resolve => setImmediate(resolve)) // 메인 대화가 시킨 일이면 멈췄다는 보고가 먼저 적혀야 retry가 거둔다
    if (work.fail !== fail || this.backup !== to) return work.fail !== fail // 그새 교사가 이어서 했거나 정해 둔 것을 바꿨다
    if (fail.stay) return false // 넘길 수 있는지 보는 사이 교사가 그만두게 했다
    this.handoff(work.id, to).catch(console.error)
    const until = await waiting
    if (ai === this.ai && to === this.backup) { this.away = {from: ai, to, ...(until ? {until: until + 60000} : {until: Date.now() + 1800000, unsure: true})}; this.#keep(); this.emit('ais') } // 때를 모르면 30분마다 고른 AI로 다시 해 본다
    return true
  }
  // 지금 말을 받을 수 있는 AI인지. 연결돼 있고 사용량이 남아 있어야 한다.
  async #taking(ai) {
    if (!this.known(ai) || this.#cut(ai).length || ai === 'chatgpt' && !this.hermes.connected()) return false
    if (ai === 'claude') return await claude.state() === 'on' && !await this.#refill(ai)
    const provider = this.#provider(ai); return !this.hermes.resets(provider) && this.hermes.spent(provider) !== 'login'
  }
  #provider(ai) { return AIS[ai] ? AIS[ai].model.split(':')[0] : ai }
  // 찬 사용량이 다시 생기는 때(밀리초). 모르거나 차지 않았으면 0.
  async #refill(ai) {
    return this.hermes.resets(this.#provider(ai)) || (AIS[ai] ? Math.max(0, ...(await (ai === 'claude' ? this.hermes.usage(this.command) : this.usage())).filter(w => w.used >= 100 && w.reset).map(w => Date.parse(w.reset))) : 0)
  }
  // 사용량이 차서 멈춘 일은, 다시 생기는 때를 알면 적어 두었다가(fail.until) 그때 저절로 다시 한다. 앱을 껐다 켜도 이어진다. 교사가 그만두게 할 수 있다(unwait).
  // 다시 해도 또 차 있으면 세 번까지만 기다린다. 때를 모르면 교사가 다시 하기를 누른다.
  async #await(work) {
    const fail = work.fail, ai = fail.ai, waited = work.waits || 0
    const at = await this.#refill(ai)
    if (!at || waited >= 3 || fail.stay || work.fail !== fail || work.state !== 'failed' || this.closing) return at
    fail.until = new Date(Math.max(at, Date.now() + (waited ? 600000 : 0)) + 60000).toISOString() // 채워지자마자는 아직 막힐 수 있어 조금 뒤에 한다
    this.save(work, work.updated); this.#resume()
    return at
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
  // 교사가 정할 것을 답하지 않고 넘겼다. 메인에 전한 답에서도 함께 뺀다. 넘긴 물음(skipped)은 다음 말에 함께 보내 다시 묻지 않게 한다. 앱이 만든 물음(differ)은 AI가 모르므로 빼기만 한다
  passAsk({id, ask}) {
    const work = this.get(id), last = work.messages.findLast(m => m.who === 'agent'), one = last?.asks?.find(a => a.ask === ask)
    if (!one) return
    last.asks = last.asks.filter(a => a !== one); if (!one.differ) last.skipped = [...(last.skipped || []), ask]; this.save(work, work.updated)
    const main = this.get(MAIN), told = main.messages.findLast(m => m.who === 'work' && m.work === id)
    if (told?.asks?.some(a => a.ask === ask)) { told.asks = told.asks.filter(a => a.ask !== ask); this.save(main, main.updated) }
  }
  unwait(id) { const work = this.get(id); if (work.fail?.until) { delete work.fail.until; work.fail.stay = true; this.save(work, work.updated) } }
  // 긴 대화의 앞부분을 헤르메스가 지금 줄이게 한다(/compress). 화면의 대화는 그대로 있고, AI가 기억하는 것만 요약으로 바뀐다.
  shrink(id) {
    const work = this.get(id)
    if (this.closing || this.relisting || this.running.has(id) || work.state !== 'done' || !work.session) throw new WorkError('지금은 줄일 수 없습니다. 하는 일이 끝난 뒤에 해 주세요.')
    return this.#turn(work, async () => {
      this.#step(work, '앞부분을 줄이는 중')
      const session = work.session
      work.clocked = [] // 줄이는 데 걸린 시간은 앞의 말에 적지 않는다
      let line, said
      try {
        if (work.protect) await this.#checkAired(work)
        line = await this.connect(work)
        if (work.session === session) said = (await this.#order(line, '/compress', work.protect, 600)).text.trim()
      } catch (error) { // 끝내지 못한 일로 두면 "다시 하기"가 앞의 말을 또 보낸다
        if (this.running.get(id).stopped) throw error
        console.error(error); return {who: 'app', text: '앞부분을 줄이지 못했습니다. 조금 뒤에 다시 해 주세요.'}
      }
      if (work.session !== session) { delete work.full; return {who: 'app', text: '이 대화는 이미 요약으로 새로 이었습니다. 더 줄일 것이 없습니다.'} }
      // 헤르메스는 줄인 뒤의 크기를 새로 보내지 않고 글로만 알린다. 크기는 다음 말 때 다시 온다.
      if (/^(Context compressed|Compressed( with fallback)?):/m.test(said)) { delete work.full; line.full = null; return {who: 'app', text: '대화의 앞부분을 줄였습니다. AI는 앞부분을 요약으로 기억하고, 화면의 대화는 그대로 있습니다.'} }
      if (/^(Nothing to compress|No changes from compression|Compression refused)/m.test(said)) return {who: 'app', text: '더 줄일 것이 없었습니다.'}
      console.error(said); return {who: 'app', text: '앞부분을 줄이지 못했습니다. 조금 뒤에 다시 해 주세요.'}
    })
  }
  // 이 답까지 나눈 대화로 새 일을 하나 더 연다. 원래 일은 그대로 있다. 넣은 자료와 그때까지의 문서를 함께 옮기고, AI에게는 나눈 말을 요약해 새 대화로 잇는다.
  // 새 일의 자료는 처음 보낼 때 다시 가린다. 원래 일에서 알게 된 이름을 그때도 빠짐없이 가리도록 이름표를 베껴 둔다. 그 뒤로는 서로 따로다.
  async fork(id, at) {
    const old = this.get(id), n = old.messages.findIndex(m => m.who === 'agent' && m.at === at)
    await this.#reseat(old) // 보호를 막 켰으면 앞의 말에 있던 이름을 알아 둔 뒤에 베낀다
    if (this.closing || this.relisting || n < 0) throw new WorkError('여기서는 새 일로 이어 갈 수 없습니다.')
    if (old.documents.some(d => d.pending?.at <= at)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.') // 답에 적힌 판과 새 일의 문서가 달라지지 않게 한다
    const next = old.messages.findIndex((m, k) => k > n && m.who === 'teacher') // 이 답이 고친 것을 버렸으면 그 표시도 따라간다. 없으면 새 일의 AI는 고친 줄 안다
    const messages = JSON.parse(JSON.stringify(old.messages.slice(0, next < 0 ? undefined : next).filter((m, k) => (k <= n && ['teacher', 'agent'].includes(m.who) || m.rejected) && !halted(m)))).map(({sent, talk, answered, recap, guide, direction, view, plain, added, addedAt, addedVia, ...m}) => added ? {...m, text: [m.text, ...added.map((text, k) => addedVia?.[k] ? joins({added, addedVia})[k] : text)].join('\n')} : m)
    const {project, projectChosen, protect, shareable, hide, free, ignored, borrowed, skip, dated, grades, folders, tagged, bared, carried, unseen, agent, raw} = old, main = id === MAIN
    const title = main ? '메인 대화에서 이어 온 일' : cut(old.title.replace(/( \((가름|따로)\))+$/, ''), 55) + ' (따로)' // 가른 일을 또 갈라도 하나만 붙인다
    const work = this.#create({id: newId(), session: null, ai: old.ai}, JSON.parse(JSON.stringify({title, protect, project, projectChosen, shareable, hide, free, ignored, borrowed, skip, dated, grades, folders, tagged, bared, carried, unseen, agent, raw, model: old.model || this.modelOf(old.ai || 'chatgpt'), named: !main && Boolean(confirmedTitle(old)) || undefined, recap: true, state: 'done'})))
    if (old.permission === 'always') work.permission = 'always' // 작업 폴더도 함께 가므로, 늘 묻게 한 일이 새 일에서 묻지 않고 고치면 안 된다
    try {
      for (const name of new Set(messages.flatMap(m => m.files || []))) if (fs.existsSync(this.folder(old, SOURCES, name))) {
        put(this.folder(old, SOURCES, name), this.folder(work, SOURCES, name))
        if (old.photos?.[name]) (work.photos ??= {})[name] = old.photos[name].letters ? {letters: true, ...(old.photos[name].closed && {closed: true})} : {}
        if (fs.existsSync(this.#ocr(old, name))) {
          fs.mkdirSync(path.dirname(this.#ocr(work, name)), {recursive: true})
          fs.copyFileSync(this.#ocr(old, name), this.#ocr(work, name))
        }
      }
      for (const doc of old.documents) {
        const versions = doc.versions.filter(v => v.at <= at)
        if (!versions.length) continue
        for (const v of versions) { fs.mkdirSync(path.dirname(this.folder(work, VERSIONS, v.file)), {recursive: true}); put(this.folder(old, VERSIONS, v.file), this.folder(work, VERSIONS, v.file)) }
        for (const {made} of versions) if (made && fs.existsSync(this.folder(old, VERSIONS, made))) fs.cpSync(this.folder(old, VERSIONS, made), this.folder(work, VERSIONS, made), {recursive: true}) // 폴더째 만든 묶음의 원본 폴더
        const copy = old.desk.files[doc.name]; if (copy?.folder) work.desk.files[doc.name] = {name: copy.name, folder: true} // 처음 보낼 때 그 폴더를 AI에게 놓는다(#send)
        if (!isTool(doc, versions.at(-1))) put(this.folder(work, VERSIONS, versions.at(-1).file), this.folder(work, RESULTS, doc.name)) // 도구는 결과 폴더에 두지 않는다(#publish)
        work.documents.push(JSON.parse(JSON.stringify({name: doc.name, versions})))
      }
      work.messages = messages; if (old.web) work.web = messages.length // 웹을 읽은 표시는 글을 따라간다
      // 자료와 문서를 먼저 한 번에 옮긴다. 이름표를 베끼는 사이 원래 일을 지워도 빠지는 것이 없고, 다 베끼기 전에는 새 일을 보이지 않는다.
      this.works.delete(work.id)
      if (protect || tagged) await this.guard.copy(id, work.id)
      this.works.set(work.id, work)
    } catch (error) { console.error(error); this.works.delete(work.id); if (protect || tagged) this.guard.delete(work.id).catch(() => {}); fs.rmSync(this.folder(work), {recursive: true, force: true}); fs.rmSync(this.desk(work), {recursive: true, force: true}); throw new WorkError('자료나 문서를 옮기지 못해 새 일로 이어 가지 못했습니다. 열려 있으면 닫고 다시 해 주세요.') }
    this.save(work)
    if (hide?.length) this.hermes.syncGuard()
    const on = old.shieldNext ?? old.protect; if (on !== work.protect) this.#shield(work, on) // 하는 말이 끝나면 바꾸기로 했거나 베끼는 사이 바뀐 보호는 새 일에도 바로 옮긴다
    return work.id
  }
  #pointed(work) { const asked = work.messages.findLast(m => m.who === 'teacher'); return asked?.spot && !asked.setuk }
  #fail(work, kind, message, began, more, warning = '') {
    work.state = 'failed'; work.fail = {...failure(kind, message, began, this.nameOf(work.ai || 'chatgpt', work)), ai: work.ai || 'chatgpt', at: now()}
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
    this.running.set(work.id, {since: Date.now(), child: null, stopped: false, sending: Boolean(enter), lined: Boolean(this.works.get(MAIN)?.queued?.length), over: new Promise(resolve => { over = resolve }), parked: new Promise(resolve => { park = resolve })})
    if (!work.protect) this.#behind()
    const run = this.running.get(work.id), pending = work.pendingReview, begin = () => Object.assign(work, {state: 'working', status: '일을 시작하는 중', steps: [], todo: [], fail: null, began: false, crew: [], clocked: [{s: '일을 시작하는 중', at: Date.now()}]})
    run.collected = {changed: [], unknown: new Set(), skipped: new Set()}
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
        if (this.works.has(work.id) && work.shieldNext !== undefined) this.#shield(work, work.shieldNext)
        if (!this.running.size) this.emit('idle')
        setImmediate(() => { for (const w of new Set([work, this.works.get(MAIN)])) if (this.works.has(w.id)) this.#next(w); this.ring(); this.#resume() }) // 그사이 끝난 일의 다음 말과 때가 된 일은 기다렸다
        this.#clean(pending); throw error
      }
      if (!run.review) this.#clean(pending)
    }
    const said = work.messages.findLast(m => m.who === 'teacher') // 이번 말
    let letGo, copied // 작업 폴더를 놓는 함수, 이번 말의 사본을 남겼는지
    try {
      if (!pending) begin()
      this.save(work)
      if (this.switching) {
        this.#step(work, '연결을 바꾸고 엔진을 다시 켜는 중'); park()
        while (this.switching) await this.switching
        this.running.get(work.id).parked = new Promise(() => {}) // 이제 일한다. 다음에 로그인하면 이 일이 끝나기를 기다린다
      }
      if (this.running.get(work.id).stopped) throw new WorkError('일을 멈췄습니다.')
      this.absorb(work); await this.#reseat(work)
      if (!work.protect && work.folders?.length) { // 사본을 남기지 못하면 여기서 멈춘다
        for (let other; (other = this.folders.busy.get(work.id) || this.folders.taken(work.folders));) { // 같은 폴더를 만지는 일이 있거나 이 일의 끊긴 말을 늦게 적는 중이면(late) 그것이 끝난 뒤에 한다
          // 메인이 스스로 시킨 일이면 기다리지 않는다. 기다리면 그 일을 살피거나 멈추라는 말도 듣지 못한다. 사본이 없으므로 이번 말에는 폴더를 바로 고치지 못한다
          if (work.id === MAIN && !work.editing && work.messages.some(m => m.who === 'told' && m.work === other.id)) { run.beside = true; break }
          this.#step(work, '같은 폴더에서 하는 다른 일을 기다리는 중'); await Promise.race([other.done, new Promise(done => setTimeout(done, 300))])
          if (run.stopped) throw new WorkError('일을 멈췄습니다.')
        }
        if (!run.beside) letGo = this.folders.hold(work)
        const text = !run.beside && await this.folders.before(work, {at: said?.at, stopped: () => run.stopped, step: text => this.#step(work, text)}); copied = !run.beside
        if (text) work.messages.push({who: 'app', at: now(), text})
        if (run.stopped) throw new WorkError('일을 멈췄습니다.')
      }
      const {missed, left, failed, resume = this.running.get(work.id).resume, ...answer} = await job()
      if (run.stopped && !failed) throw new WorkError('일을 멈췄습니다.')
      // 한도에 닿았으면 끝내지 못한 일이다. 할 일 목록만 남았으면 다 하고 고치지 않은 것일 수 있어 끝난 일로 두고 알리기만 한다. 줄 세운 말이 있으면 그 말이 나가게 한다.
      const short = left && run.full && !this.#waiting(work)
      if (left && !short) Object.assign(answer, {text: `${answer.text}\n\n${left}`, next: ['남은 할 일 이어서 하기', ...(answer.next || [])]})
      work.messages.push({who: 'agent', at: now(), ...answer, ...(answer.text && {text: [answer.text, said?.lack, said?.unread && `${said.unread.join(', ')}: 안에 든 그림이나 끼워 넣은 개체는 이름과 연락처가 있는지 살피지 못하고 보냈습니다.`].filter(Boolean).join('\n\n')})})
      if (failed) { run.collected = {changed: [], unknown: new Set(), skipped: new Set()}; throw failed } // 이어 시키다 멈추거나 실패했다. 답에 적은 문서는 또 알리지 않는다
      // 다른 문서를 맞추다 AI가 못 맞춘 문서가 있다고 정리 블록으로 알렸으면 답은 보이되 끝난 일로 두지 않는다. 답의 글에서 짐작하지 않는다.
      if (missed && resume) { this.#fail(work, 'again', `선택한 문서는 고쳤지만 맞추지 못한 문서가 있습니다: ${missed.join(', ')}. 위의 답을 확인하고, 다시 하거나 직접 고쳐 주세요.`, false); work.fail.resume = resume }
      else if (short) this.#fail(work, 'left', left, true)
      else { work.state = 'done'; delete work.waits; delete work.tried; if (!work.recap) delete work.halfway }
    } catch (error) {
      const {stopped, stilled, began, resume = error.resume, done = '', steered} = this.running.get(work.id), known = error instanceof WorkError
      if (!known) console.error(error)
      if (began && !work.recap) delete work.halfway // AI가 이미 들었다
      run.sending = false // 거두며 실명을 채우는 것은 끊지 않는다(#unmask)
      try { await this.#collect(work, '아테나가 만들다 멈춤') } catch (e) { console.error(e) }
      const {changed: documents, unknown, skipped} = run.collected, warning = leftover([...unknown]) + untaken(skipped)
      // 덜 가려져 보내지 않은 말은 대화에서 빼 줄 맨 앞에 남긴다. 대화에 두면 다음에 지난 대화로 딸려 나간다. 함께 넣은 자료는 확인한 대로 가려져 일에 남는다.
      // 줄에서 빼면 뒤의 말이 이어지도록 끝난 일로 둔다. 교사가 그때 멈췄으면 멈춘 채로 둔다.
      if (error.uncovered) {
        work.state = 'stopped'; held = stopped ? 'stopped' : 'done'
        work.messages = work.messages.filter(m => m !== said)
        if (!work.messages.some(m => m.who === 'teacher')) work.title = '보내지 않은 일'
        Object.defineProperty(work, 'unsent', {value: said, configurable: true, enumerable: false})
        work.queued = [{text: said.text, spot: said.spot || null, files: [], ...(said.plan && {plan: true}), ...(said.files.some(name => work.photos?.[name]) && {carry: said.files.filter(name => work.photos?.[name])}), hide: [], called: said.called, told: this.#told(work).find(m => !this.#lined(work, m))?.key, held: error.message}, ...(work.queued || [])]
        if (warning) work.messages.push({who: 'app', at: now(), text: warning.trim(), documents})
      }
      else if (stopped) { work.state = 'stopped'; work.messages.push({who: 'app', at: now(), text: '일을 멈췄습니다.' + (stilled ? ' 뒤에서 돌던 명령도 껐습니다.' : '') + (steered ? ' 덧붙인 말을 AI가 아직 보지 못했으면 다음 말과 함께 전해집니다.' : '') + done + warning, documents, ...(stilled && {stilled})}) }
      // 짚은 곳을 고치는 일은 문서를 바꾸기 전에 멈춘 것이라 늘 처음부터 다시 한다.
      else {
        // 이 대화에서 처음 한 말부터 넘쳤으면 줄일 앞 이야기가 없다. 다시 하기 대신 글을 나누게 한다.
        const big = error.kind === 'long' && !began && !resume && !work.messages.some(m => m !== said && m.talk && m.talk === work.session)
        this.#fail(work, big ? 'big' : known ? error.kind || 'other' : 'again', reason(error, '앱에 문제가 생겼습니다.'), Boolean(began && !this.#pointed(work)), {documents}, warning)
        if (error.torn) work.fail.torn = true // 다른 일의 제목이 든 글이라 교사에게만 보인다
        if (resume) work.fail.resume = resume
      }
    } finally {
      this.#settle(work)
      if (copied && work.editing) await this.folders.after(work, {at: said?.at}).catch(error => { console.error(error); work.messages.push({who: 'app', at: now(), text: '작업 폴더에서 무엇이 바뀌었는지 아직 살피지 못했습니다. USB나 네트워크 폴더가 끊겼으면 다시 이어 주시고, 이 PC의 저장 공간도 확인해 주세요. 앱이 다시 살펴 바뀐 파일을 답 아래에 보입니다.'}) })
      letGo?.()
      const review = this.running.get(work.id).review
      this.running.delete(work.id); over(); this.folders.late(work)
      if (review) this.#clean(review)
      // 걸린 시간을 이번 말에 적어 둔다. 단계마다 그 일을 하고 있던 시간을 더한다.
      const clocked = work.clocked || [], asked = work.messages.includes(said) ? said : null, spent = new Map()
      clocked.forEach((c, k) => spent.set(c.s, (spent.get(c.s) || 0) + ((clocked[k + 1]?.at || Date.now()) - c.at)))
      const crew = new Map(); for (const c of work.crew || []) for (const label of c.seats) { const had = crew.get(label) || [0, 0]; crew.set(label, [had[0] + 1, had[1] + ((c.end || Date.now()) - c.at)]) }
      const dropped = (work.crew || []).filter(c => c.stopped || c.halting && !c.end).map(c => `${c.seats.map(label => `[${label}] `).join('')}${c.goal}`)
      if (asked && dropped.length) asked.dropped = dropped // 교사가 멈춘 담당의 일. 다른 AI가 이어받아 되살리지 않게 한다(#halfway)
      delete work.crew
      if (asked && clocked.length) asked.took = {...(crew.size && {crew: [...crew].map(([label, [n, ms]]) => [label, n, Math.round(ms / 1000)])}), sec: Math.round((Date.now() - clocked[0].at) / 1000), steps: [...spent].map(([s, ms]) => [s, Math.round(ms / 1000)]).filter(([, sec]) => sec > 0).slice(-12)}
      delete work.clocked
      Object.assign(work, {status: '', steps: [], todo: []})
      if (work.shieldNext !== undefined) this.#shield(work, work.shieldNext)
      if (work.state !== 'done' && work.queued) work.queued = work.queued.map(calm) // 멈추거나 끝내지 못한 일에 하려던 말이 다음 일에 끼어들지 않게 한다
      if ((held || work.state) === 'stopped' && work.queued) work.queued = work.queued.map(q => q.told && !q.held ? {...q, held: '일을 멈췄습니다.'} : q) // 메인 대화가 시킨 말은 막힌 말로 둔다. 못 전했다고 #arrived가 알린다
      try { this.#record(work) } finally {
        const {fail} = work, full = work.state === 'failed' && fail?.kind === 'usage', waiting = full && this.#await(work).catch(console.error)
        if (full) this.emit('ais')
        if (this.away && fail?.ai === this.away.to && ['usage', 'login'].includes(fail.kind)) { this.away = null; this.#keep(); this.emit('ais') } // 정해 둔 AI도 더 받지 못한다
        if (full && this.backup && this.backup !== fail.ai) {
          const mine = this.#handover(work, waiting).catch(error => { console.error(error); return false }).then(passed => { if (!passed && work.fail === fail) this.emit('end', work) }) // 이으면 그 일이 끝났을 때 알린다
          const all = this.passing = Promise.all([this.passing, mine]).then(() => { if (this.passing === all) this.passing = null })
        } else this.emit('end', work)
        this.#arrived(work) // 넘기는 중이어도 멈췄다고 먼저 적는다. 이으면 retry가 거둔다
        if (held) { work.state = held; this.#record(work); this.emit('held', work) } delete work.unsent; if (!this.running.size) this.emit('idle')
        // 줄 세운 말을 전한다. 메인 대화는 시킨 일이 모두 끝나 결과를 받은 뒤에 전한다.
        // 교사 없이 연 일(예약한 일)은 시작할 때 이미 메인 대화에 남아 있던 말을 대신 보내지 않는다. 하는 동안 교사가 한 말은 보낸다. 그 뒤 예약한 일의 다음 회차를 본다.
        setImmediate(() => { for (const w of new Set([work, ...(alone(work) && run.lined ? [] : [this.works.get(MAIN)])])) if (w && this.works.has(w.id)) this.#next(w); this.ring() })
      }
    }
    return work
  }

  // 끝난 일을 적는다. 적지 못해도 화면에는 끝난 대로 알리고, 적힐 때까지 10초마다 다시 적는다. 그 전에 앱을 끄면 이번 답은 남지 않는다. 끝내는 중에는 다른 PC에서 가져온 기록이 그 자리에 놓였을 수 있어 다시 적지 않는다.
  #record(work, note = null) {
    if (note) work.messages = work.messages.filter(m => m !== note)
    try { this.save(work, note ? work.updated : now()) } catch (error) {
      if (!note) console.error(error)
      note ||= {who: 'app', unsaved: true, at: now(), text: '이 일을 PC에 아직 적지 못했습니다. 저장 공간을 확인해 주세요. 적기 전에 아테나를 끄면 이번 답이 없어집니다.'}
      work.messages.push(note); this.emit('change', work)
      setTimeout(() => { if (this.works.get(work.id) === work && !this.closing) this.#record(work, note) }, this.unsavedWait).unref()
    }
  }
  unsavedWait = 10000

  // 보낸 말을 일이 받았는지. 받지 못했으면 까닭을 던져, 화면이 쓴 글과 자료를 그대로 두게 한다.
  async taken(id) { await this.running.get(id)?.taken }
  stop(id) {
    const run = this.running.get(id)
    if (!run) return
    if (!run.stopped) this.#unmask(id, run)
    run.stopped = true; run.halt?.(); run.stilled ||= this.still(id); this.#asked(this.get(id), null)
    const line = run.line || this.lines.get(id)
    if (line && !line.closed) line.cancel()
    if (run.child && run.child.exitCode === null) this.#kill(run.child)
  }
  // 멈춘 일의 글과 자료를 아직 가리는 중이면 그 계산을 끊는다. 다른 일이 가리개를 쓰는 동안은 기다렸다가 끊는다.
  // 확정하는 중(pendingReview)이거나 살펴 둔 초안(checked)이 있으면 끊지 않는다. 초안은 가리개가 켜져 있는 동안만 있다.
  async #unmask(id, run) {
    while (this.running.get(id) === run && run.sending) {
      if (!this.checked.size && ![...this.works.values()].some(w => w.pendingReview)) this.guard.quit(id)
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  #kill(child) {
    child.ending = true // 꺼지는 중인 것을 다음 일이 이어받지 않게 한다
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {windowsHide: true})
    else child.kill('SIGTERM')
  }
  // 나눠 맡긴 담당 하나만 멈춘다. 나머지 담당과 일은 이어진다. 이 일에서 지금 일하는 담당이 아니면 아무것도 하지 않는다. 정말 멈췄는지(stopped)는 확장이 알려 준다.
  stopOne(id, who) {
    const work = this.works.get(id), line = this.running.get(id)?.line, one = work?.crew?.find(c => c.id === who && c.goal != null && !c.end && !c.halting)
    if (one && line) { line.stopOne(who); one.halting = true; this.save(work) }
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
      engine: () => this.hermes.waking, notes: this.hermes.home('school-agent', '대화'), mark: hash(path.join(GUARD, '__init__.py')), desk: more => this.tools.room(this.#servers(work), {cwd: this.desk(work), env: this.hermes.env(), ...more}), ...(work.id === MAIN ? {tools: work.protect ? MAIN_TOOLS : [...MAIN_TOOLS, ...WORK_TOOLS]} : {}), outside: this.hermes.outside(), open: !work.protect && this.hermes.shell.ready()})
    this.lines.set(work.id, line)
    this.learning ??= setInterval(() => this.#learned(), 3000).unref()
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
      return limits((await this.#order(line, '/usage', (line === this.lines.get(MAIN) ? this.get(MAIN) : this.spare.work).protect)).text)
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
  nameFor(work) { return confirmedTitle(work) || '(제목을 아직 정하지 않은 일)' } // 임시 제목은 교사의 첫 말이라 다른 대화에 주지 않는다
  modelFor(work) { return work.id !== MAIN && work.model || this.modelOf(work.ai || 'chatgpt') } // 메인 대화는 늘 지금 고른 모델로, 맡긴 일은 그 일에 정해진 모델로 한다
  modelName(work) { return this.modelFor(work).slice(this.#provider(work.ai || 'chatgpt').length + 1) } // 제공자 이름을 뗀 모델 이름
  async #connect(work) {
    if (this.metered && this.metered === this.lines.get(work.id)) await this.metering // 사용량을 묻는 사이에는 그 줄에 말을 보내지 못한다. 길어야 20초다
    await this.hub.open(this.desk(work, '앱.json'), work.id)
    for (let n = 0, times = 0; ; n++) {
      if (this.closing) throw new WorkError('일을 멈췄습니다.')
      if (++times > 12) throw new WorkError('아테나의 엔진이 자꾸 끊깁니다. 조금 뒤 다시 해 주세요.', 'start') // 다른 일이 연결을 거듭 물리면 끝없이 다시 열 수 있다
      const run = this.running.get(work.id)
      if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
      let line = this.lines.get(work.id)
      if (line?.ending) { await this.#within(line.exited); if (this.lines.get(work.id) === line) this.lines.delete(work.id); n--; continue }
      if (line && !line.closed && work.session && line.set === work.session) {
        const model = this.modelFor(work)
        try { if (!line.turn) await line.use(model, this.effort) } catch (error) { console.error(error); await line.close(); continue } // 바꾸지 못하면 새로 연다
        if (line.closed || line.set !== work.session || model !== this.modelFor(work) || this.effort && this.effort !== line.effort && !line.turn) { n--; continue } // 바꾸는 사이 대화를 놓았거나 또 골랐다
        if (run) run.line = line; return line
      }
      if (!this.hermes.guarded()) throw new WorkError('학생 정보를 가리는 기능이 켜져 있지 않아 보내지 않았습니다. 아테나를 껐다 켜 보고, 그래도 같으면 다시 설치해 주세요.')
      if (!this.known(work.ai || 'chatgpt')) throw new WorkError(`이 일을 하던 AI${work.aiName ? `(${work.aiName})` : ''}가 이 PC에 연결되어 있지 않습니다. 설정에서 연결한 뒤 다시 해 주세요.`, 'again') // 교사가 확인한 받는 곳이 아닌 AI로 넘기지 않는다. 로그인이 풀린 것과 달리 다시 연결해도 저절로 잇지 않는다
      if (this.picks[work.ai]) work.aiName = this.picks[work.ai].name
      if (!work.protect && !this.hermes.shell.ready()) { // 처음 한 번만 받는다. 받지 못해도 문서 도구로 일한다. 멈추면 기다리지 않고, 받는 일은 뒤에서 마저 한다
        this.#step(work, '명령을 실행할 부품을 받는 중'); await Promise.race([this.hermes.shell.get(), new Promise(resolve => { if (run) run.halt = resolve })])
        if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
      }
      if (!line || line.closed) line = this.#line(work)
      if (run) run.line = line
      try {
        this.dropped.delete(work.id)
        const model = this.modelFor(work)
        // 헤르메스는 대화를 열 때 정한 도구를 끝까지 쓴다. 그 뒤에 늘거나 준 도구가 있으면 지난 말의 요약으로 새 대화를 연다
        if (work.session && (work.sets || '') !== line.kit) Object.assign(work, {session: null, recap: true, past: [...(work.past || []), work.session]})
        const before = work.session, guide = guideOf(work); fs.writeFileSync(this.desk(work, '.hermes.md'), guide.text) // 헤르메스가 새 대화를 열 때 읽는다
        if (!await line.open(work.session, model, this.effort)) { Object.assign(work, {session: null, recap: true, past: [...(work.past || []), work.session].filter(Boolean)}); await line.open(null, model, this.effort) } // 옛 대화 번호는 일을 지울 때 엔진과 교사의 말 사본까지 지우려고 남긴다
        this.#offer(line.offered)
        if (this.dropped.has(work.id) || line.closed || line.pipe.stale) { await line.close(); n--; continue } // 여는 사이 이 대화를 잇지 않기로 했거나, 다른 일이 이 연결을 물렸다
        work.session = line.session; work.sets = line.kit; if (work.session !== before) work.guided = guide.mark
        if (this.works.get(work.id) === work) this.save(work)
        if (model !== this.modelFor(work)) { n--; continue } // 여는 사이 다른 모델을 골랐거나, 고른 모델이 목록에서 빠졌다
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
          : error.message === 'tools' ? '아테나가 쓰는 도구가 제대로 갖춰지지 않았습니다. 아테나를 다시 설치해 주세요.' : '아테나의 엔진을 켜지 못했습니다. 조금 뒤 다시 해도 안 되면 아테나를 껐다 켜 주세요.', 'start')
      }
    }
  }
  async ask(work, prompt, {budget, tools = true, said = '', passed = '', roles = this.hermes.roles(), live = false, onSend = () => {}, onAgain = () => {}, onUsed = () => {}, pictures = null}) {
    const run = this.running.get(work.id)
    let line; do line = await this.connect(work); while (line.closed) // 받아 드는 사이 다른 일이 연결을 물렸으면 새 연결에서 다시 연다
    // 확장이 막고 적어 둔 학교 규칙과, 교사의 말에 근거가 없어 저장하지 않은 기억은 교사에게 묻는다.
    const used = () => line.used().filter(u => !this.#proposed(work, u))
    if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
    const trail = line.trail?.(); if (run) run.trail = trail
    let late = '', ended = false
    const halt = why => { late = why; line.cancel() }
    // AI를 1분 넘게 부르지 못하면 그만둔다. 헤르메스는 인터넷이 끊겨도 십 분 가까이 다시 해 본다.
    // 답도 도구도 없이 budget(초)을 넘기면 멎은 것으로 보고 그만둔다. 답을 쓰거나 도구가 일하는 동안에는 전체 시간이 길어도 끊지 않는다.
    // 도구 하나는 헤르메스가 46분에 끊는다. 그래도 두 시간 넘게 소식이 없으면 연결이 굳은 것으로 본다(line.cjs의 TOOL). PC가 잠들었던 시간은 조용한 시간으로 세지 않는다.
    let tick = Date.now(), woke = 0
    const watch = setInterval(() => {
      const slept = Date.now() - tick - 2000, failed = line.failed(); tick = Date.now()
      if (slept > 30000) { woke = tick; line.slept?.(slept); for (const step of work.clocked || []) step.at += slept } // 덮어 둔 시간은 일한 시간이 아니다
      if (late || run?.stopped) return
      if (failed && tick / 1000 - Math.max(failed.since, woke / 1000) > 60) halt(why() || 'answer')
      else if (line.quiet() > budget) halt('late')
      else {
        crew().catch(console.error)
        // 도구가 끝나고 AI가 생각하는 동안 끝난 도구의 글을 남겨 두면 내내 그 일을 하는 것처럼 보인다.
        if (thinking && line.quiet() >= 4) { thinking = false; turn('다음 할 일을 생각하는 중') }
        waiting(Math.floor((line.using ? line.toolSeconds() : line.quiet()) / 60))
      }
    }, 2000)
    // 조용하면 얼마나 기다렸는지 보인다. 긴 문서를 쓰는 동안에도 조용할 수 있어 바로 멈추지는 않는다.
    const making = new Set() // 쓰는 중인 도구 가운데 문서를 만들거나 다듬는 것
    const toolStatuses = new Map() // toolSeconds와 같은 순서로, 아직 끝나지 않은 첫 도구의 글에 시간을 붙인다.
    let before = null, thinking = false // thinking: 쓰던 도구가 모두 끝나고 아직 다음 도구도 답도 없다
    // 하는 일의 글을 바꾸고 그때를 적는다. 걸린 시간은 다음 글로 바뀔 때까지로 센다(#turn).
    // 허락을 묻는 동안에는 그것을 보이고, 그사이 온 소식은 behind에 두었다가 답을 받으면 보인다.
    let behind = '', asked = 0
    const asking = () => Boolean(this.permits.get(work.id)?.length)
    const turn = (next, save = true) => { if (asking()) { behind = next; return } if (next === work.status) return; work.status = next; work.clocked = [...(work.clocked || []), {s: next, at: Date.now()}].slice(-60); if (save) this.save(work); else this.emit('change', work) }
    const step = next => { if (next !== work.status) work.steps = [...(work.steps || []).filter(s => s !== next), next].slice(-8); turn(next) }
    const answered = () => { if (!asking() && !run?.stopped) { line.slept?.(Date.now() - asked); step(behind) } } // 기다린 시간은 도구가 돈 시간으로 세지 않는다
    const waiting = minutes => {
      if (asking()) return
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
    // 나눠 맡긴 담당마다 한 줄. 확장이 알려 주면 맡긴 도구 하나로 보이던 줄을 갈음한다. 맡은 일의 글에는 가명이 들어 있을 수 있어 실명을 채워 보인다.
    const crew = async () => {
      // 이어 시키면 같은 번호로 다시 시작하므로 시작한 때도 함께 견준다
      const list = (line.crew?.() || []).map(c => ({...c, at: Math.round(c.at * 1000)})), rows = () => (work.crew || []).filter(c => c.goal != null), same = c => o => o.id === c.id && o.at === c.at
      const fresh = list.filter(c => !rows().some(same(c))), goals = fresh.length && work.protect ? Object.values((await this.guard.restore(work.id, {...fresh.map(c => c.goal)})).texts) : fresh.map(c => c.goal)
      if (!list.length || ended || this.running.get(work.id) !== run) return
      const next = rows(); let turned = false
      fresh.forEach((c, k) => {
        if (next.some(same(c))) return
        const [head, label] = goals[k].match(/^\s*\[([^\]\n]{1,12})\](?:\([^)\n]*\))?/) || ['', ''], known = roles.some(r => r.label === label), text = goals[k].slice(known ? head.length : 0).trim().split('\n')[0]
        next.push({id: c.id, seats: known ? [label] : [], goal: text.length > 60 ? text.slice(0, 60) + '…' : text, at: c.at}); turned = true
      })
      for (const c of list) {
        const row = next.find(same(c)); if (!row || !c.end) continue
        if (Boolean(row.stopped) !== Boolean(c.stopped)) { row.stopped = c.stopped; turned = true }
        if (row.end) continue
        row.end = Math.round(c.end * 1000); turned = true
        // 멈춘 담당이 띄운 허락 카드는 거둔다. 남은 담당이 같은 명령을 다시 물었으면 뒤에 온 카드가 그것이라 먼저 온 것만 거둔다
        for (const text of c.stopped && c.asks || []) { const ask = this.permits.get(work.id)?.find(p => p.text === text); if (ask) this.permit({id: work.id, ask: ask.id, answer: 'deny'}) }
      }
      if (turned) { work.crew = next.slice(-40); this.save(work) }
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
      const granted = new Set() // 늘 묻기에서 방금 허락한 것. 헤르메스가 위험하거나 일 폴더 밖이라고 다시 물으면 그대로 넘겨 같은 것을 두 번 묻지 않는다. 파일은 AI가 적은 자리가 헤르메스가 푼 진짜 자리와 같을 때만 넘긴다
      const same = text => text.startsWith('파일 고치기: ') ? text.replaceAll('\\', '/') : text
      const onPermit = work.protect || work.timed ? null : ({id, text, at, always, edit, why, asked: ruled}, reply) => { // ruled: 늘 묻기라서 확장이 물었다
        // 교사가 고른 폴더 안의 고치기는 묻지 않는다. 늘 묻기를 골랐으면 확장이 먼저 물으므로 여기에는 허락한 것만 온다
        if (work.permission === 'never' || !ruled && work.permission === 'always' && granted.delete(same(text)) || this.folders.allows(work, edit)) return reply('once')
        const answer = given => { if (ruled) granted[given === 'once' ? 'add' : 'delete'](same(text)); reply(given) }
        if (!asking()) { behind = before ?? work.status; before = null; asked = Date.now(); step('선생님의 허락을 기다리는 중') }
        this.permits.set(work.id, [...(this.permits.get(work.id) || []), {id, text: edit ? asks(edit) : text, always: always && work.permission !== 'always', ...(at && {at}), ...(why && {why}), answer: said => { answer(said); answered() }}]); this.#permitted(work); this.emit('permit', work)
      }
      // 확장이 그림을 다른 회사의 AI에 묻는 길을 막지 못했거나 이 모델이 그림을 거절했으면 글자만 보낸다
      if (pictures?.blocks.length) pictures.went = line.sees && work.eyeless !== this.modelFor(work)
      // AI가 일하다 멈춰 묻는다. 교사 없이 연 일(예약한 일)은 답할 사람이 없어 바로 건너뛴다.
      let asker // 묻고 있는 도구
      const onAsk = alone(work) ? null : (question, reply) => this.#ask(work, run, question, reply).catch(error => { console.error(error); reply(null) })
      const answer = await line.say(prompt, {pictures: !pictures?.blocks.length ? [] : pictures.went ? pictures.blocks : UNSEEN, tools, protect: work.protect, plan: (work.id !== MAIN || !work.protect) && planOnly(work), asking: !work.protect && work.permission === 'always', said, passed, onPermit, onAsk, onAgain: error => {
        if (disconnected(error)) throw new WorkError(error.message, 'login')
        onAgain()
      }, onSaid: text => trail?.said(unfinished(text)), onSend: () => { onSend(used()); clearTimeout(this.sending); this.sending = setTimeout(() => this.emit('sent'), this.soon).unref() }, onDone: (id, failed) => {
        trail?.done(id)
        if (making.delete(id) && run) run.broke = failed // 마지막 것이 실패했는지
        const lapsed = this.permits.get(work.id)?.find(p => p.id === id)
        if (lapsed) { this.#permitDone(work, lapsed, run?.stopped ? '' : '답이 없어 하지 않음'); return answered() } // 기다리다 시간이 지나 헤르메스가 물음을 거두었다
        if (work.question && id === asker) this.#asked(work, null, '답이 없어 AI가 알아서 이어 감') // 기다리다 시간이 지났다
        toolStatuses.delete(id)
        if (!toolStatuses.size) thinking = true
        else if (!run?.stopped) { before = null; turn(toolStatuses.values().next().value) }
        const mine = (work.crew || []).find(c => c.id === id && !c.end)
        if (mine) mine.end = Date.now()
        if (handed.delete(id)) { seat(); crew().catch(console.error) }
        planning = planning.then(plan).catch(console.error)
      }, onTool: (name, {id, text = '', input} = {}) => {
        trail?.start(id, name, text, input)
        if (run && !run.began) { run.began = work.began = true; this.save(work) }
        before = null; thinking = false; part++; if (told) { told = ''; this.emit('saying', work.id, '') }
        if (/^delegate/.test(name) && id && seatsIn(text, seats).length) { handed.set(id, seatsIn(text, seats)); seat(); work.crew = [...(work.crew || []), {id, seats: seatsIn(text, seats).map(s => Object.keys(seats).find(label => seats[label] === s)), at: Date.now()}].slice(-40) }
        if (/^clarify/.test(name)) asker = id
        const next = status(name)
        if (/(만드는|다듬는) 중$/.test(next)) making.add(id)
        toolStatuses.set(id, next)
        step(next); if (work.queued?.length) this.#cutIn(work.id)
      }})
      ended = true
      if (line.full != null) work.full = line.full; else delete work.full // 대화가 길어졌을 때 화면이 알린다. 새 대화로 이었으면 지난 값을 버린다
      if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
      if (late) throw new WorkError('AI가 답을 끝내지 못했습니다.', late)
      const full = /^(max_iterations|budget)/.test(answer.ended)
      if (run) Object.assign(run, {left: answer.left, full})
      if (!answer.spoke || answer.stopped || answer.ended && !full) { console.error(answer.text, line.error); throw new WorkError('AI가 답을 끝내지 못했습니다.', why() || 'answer') }
      if (balked) work.messages.push({who: 'app', at: now(), text: '고르신 생각하는 깊이가 이번 답에는 적용되지 않았습니다. 다음 말에서 다시 맞춥니다.'})
      if (answer.spare) trail?.answered()
      return answer.text.trim()
    } catch (error) {
      if (error instanceof WorkError) throw error
      throw new WorkError(run?.stopped ? '일을 멈췄습니다.' : error.message, late || why() || (disconnected(error) ? 'login' : run?.began || !error.engine ? 'again' : 'start')) // 엔진이 받지 않은 말(engine)만 시작하지 못한 것이다
    } finally {
      clearInterval(watch); clearInterval(teller); try { trail?.keep() } catch (error) { console.error(error) } if (run) delete run.trail; /* 과정을 적지 못해도 받은 답은 살린다 */ onUsed(used())
      if (this.permits.delete(work.id)) this.#permitted(work)
      if (work.question) this.#asked(work, null)
      if (work.seats) { delete work.seats; this.save(work) } // 멈추거나 끊겨 끝난 도구를 못 들었어도 남기지 않는다
      // 헤르메스는 멈춘 말을 기억했다가 다음 말에 붙인다. 껐다가 다시 이으면 붙지 않는다.
      // 멈췄다는 답을 못 받았으면 엔진이 아직 일하고 있을 수 있다. 그 대화는 도구를 막은 채 두고 새 대화로 잇는다.
      if (late || run?.stopped) { if (!ended) { this.#drop(work); this.save(work) } await line.close() }
    }
  }
  // 거둔 것 하나를 본다. 웹을 읽었으면 적어 두고(#webby), 확장이 막고 적어 둔 것이면 교사에게 묻는다.
  #proposed(work, item) { if (foreign(item)) work.web = work.messages.length; return ['school_rule', 'memory_held'].includes(item.name) && (this.propose(work, item.args), true) }
  // 답이 끝난 뒤에도 헤르메스가 대화를 되짚어 기억을 저장한다(배우기). 끝났다는 소식은 오지 않으므로 확장이 적은 것이 있으면 다음 말을 기다리지 않고 거두어,
  // 물을 것은 묻고, 한 일은 지난번에 보낸 것에 옮기고, 바뀐 기억은 검사해 내역에 적는다.
  #learned() {
    for (const [id, line] of this.lines) try {
      const work = this.works.get(id), used = work && !this.running.has(id) && !line.turn ? line.used(2) : []
      if (!used.length) continue
      this.#addUsed(work, used.filter(u => !this.#proposed(work, u))); this.save(work, work.updated)
      this.hermes.vet().then(() => this.emit('sent')).catch(console.error) // 기억이 바뀌었으면 미리 열어 둔 대화를 새로 연다. 다음 일이 그것을 기다리지 않게 한다
    } catch (error) { console.error(error) }
  }
  #addUsed(work, used) {
    const file = this.folder(work, '보낸 것', `${work.sent}.json`)
    if (used.length && fs.existsSync(file)) { const old = JSON.parse(fs.readFileSync(file, 'utf8')); keep(file, JSON.stringify({...old, used: [...(old.used || []), ...used]}, null, 1)) }
  }
  // 미리 열어 두고 쓰지 않은 대화의 빈 폴더도 치운다. 창을 열지 않은 날에도 하나씩 쌓이지 않게 한다.
  async rest() {
    if ([...this.works.values()].some(w => w.behind)) return // 엔진을 놓으면 뒤에서 도는 명령도 꺼진다
    const spare = this.spare?.work
    document.rest(); this.pages.clear(); this.spare = null; this.warm.clear(); await this.closeLines()
    if (spare && !this.works.has(spare.id)) fs.rmSync(this.desk(spare), {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
  }
  closeLines() {
    // 하던 말을 멈추라고 먼저 보낸 뒤 연결을 끈다. 물러난 연결도 함께 끈다.
    const all = [...this.lines.values()].map(line => line.close()); all.push(...[...this.pipes].map(pipe => pipe.close()))
    this.lines.clear(); this.pipe = null; clearInterval(this.learning); this.learning = null
    if (!this.running.size && !this.checked.size) all.push(this.guard.close())
    return Promise.all(all)
  }

  // 이 일의 작업 폴더에서만 움직이는 문서 도구. 부를 때 켜고 쉬면 끈다(tools.cjs).
  #servers(work, desk = this.desk(work)) {
    const server = (name, command, file, env) => ({name, command, args: ['-X', 'utf8', path.join(ENGINE, file)],
      env: Object.entries({...env, SCHOOL_WORK_DIR: desk, HWPX_NO_UPDATE_CHECK: '1', ORT_DISABLE_TELEMETRY: '1'}).map(([name, value]) => ({name, value}))})
    const main = work.id === MAIN ? [server('school-main', PYTHON, 'main_tools.py', {})] : []
    if (main.length && work.protect) return main
    // 끈 메인은 일의 도구도 쓴다. 두 서버에 다 있는 도구는 일의 것만, 지난 일은 켠 일까지 보이는 works_list만 준다
    const own = main.map(s => ({...s, only: ['works_list', 'work_tell', 'work_stop', 'duties_read']}))
    return [...own, {...server('school-office', PYTHON, 'office.py', work.id ? {SCHOOL_APP: '1', ...(!work.protect && {SCHOOL_OPEN: '1'})} : {}), ...(own.length && {skip: ['works_past']})},
      server('hwpx-school', SCHOOL_PYTHON, 'school.py', {HWPX_SCHOOL_ROOT: SCHOOL, ...(work.id && {SCHOOL_PICTURES: this.folder(work, PICTURES), ...(!work.protect && {SCHOOL_OPEN: '1'})}), ...(BUNDLED && {SCHOOL_PYTHON: PYTHON}), USERPROFILE: os.homedir()}),
      ...(work.id ? [browser(path.join(this.root, '..', '브라우저', work.id), desk, () => this.#warn(work, '브라우저'), from => this.take(work, from), () => this.web?.(work, {folder: this.desk(work, DRAFTS, TAKEN), masked: name => work.protect && !work.loose?.includes(path.join(DRAFTS, TAKEN, name))}), () => work.protect)] : []),
      server('hwpx-tools', HWPX_PYTHON, 'hwpx_tools.py', this.prefsFile ? {SCHOOL_PREFS: this.prefsFile, SCHOOL_LOOKS: this.school.looks} : {})] // python-hwpx-automation의 한글 문서 도구 전부
  }
  // 예약한 일(schedule.cjs). 때는 엔진의 예약이 재고, 일은 여기서 평소 보내는 길(start)로 한다.
  // 앱을 켤 때 한 번 부른다. 꺼져 있던 동안 지난 때를 가리고 엔진의 작업을 목록에 맞춘다. 정해 둔 적이 없으면 아무것도 하지 않는다.
  clock() {
    this.#resume(); this.sweepUp(true); for (const work of this.works.values()) this.folders.late(work)
    this.dawn(); setInterval(() => this.dawn(), 600000).unref() // 창을 닫아 둔 채 날이 바뀌기도 한다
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
        else if (s.id !== this.filling) ready.push(s)
      }
      const due = this.timed.due(this.ai, at, asleep, ready, s => this.#timedAi(s)), late = due.filter(item => item.why)
      if (late.length) { this.#late(late); for (const item of late) this.timed.mark(item.id, item.slot) } // 묻는 것을 먼저 적는다. 그 사이 꺼져도 회차가 사라지지 않는다
      const agreed = this.get(MAIN).late?.find(item => item.go), item = agreed || due.find(item => !item.why)
      if (item && !this.running.size && !this.closing && !this.relisting && !this.filling) {
        const s = this.timed.list().find(s => s.id === item.id), broken = s && this.#broken(s, item.slot)
        if (broken) { // 회차는 적지 않는다. 다시 한 일이 끝나면 돌아와 새 파일을 본다
          broken.tried = {n: (broken.tried?.n || 0) + 1, slot: item.slot}; this.save(broken, broken.updated)
          return void this.retry(broken.id).catch(console.error)
        }
        const same = s && this.#same(s, at)
        if (!s?.paths?.length || same?.fail?.until) this.#open(item, at, same)
        else {
          this.filling = s.id // 모으고 가려 보는 동안 이 회차를 또 열거나 늦었다고 묻지 않는다
          this.#gathered(s, same?.id, item.go).catch(error => ({error})).then(got => { this.filling = ''; this.#open(item, at, same, got) })
            .catch(console.error).finally(() => { this.filling = ''; this.ring() })
        }
      }
      if (!asleep && this.timed.over(at)) this.#arm()
    } catch (error) { console.error(error) }
    return ''
  }
  // 몇 분마다 하는 예약은 그날 앞 회차의 일에 이어 해서 목록이 넘치지 않게 한다. 교사가 말을 보탰거나 문서를 손댄 일은 두고 새로 연다.
  // 자료를 넘기고 끝내지 못한 일에도 잇지 않는다. 이으면 끝난 일이 되어 그 자료를 놓친 것이 가려진다.
  #same(s, at) {
    const run = s.kind === 'every' && s.runs?.at(-1), work = run && dayKey(new Date(run.at)) === dayKey(at) && this.works.get(run.work)
    return work && this.#ongoing(s, work) && !(s.fresh && work.state === 'failed' && !work.fail?.until) ? work : null
  }
  // 예약을 맡은 에이전트에 정해 둔 AI. 그 연결이 끊겼으면 등록할 때의 AI로 두고, 일을 열 때(start) 까닭을 알린다.
  #timedAi(s) { if (!s.agent) return this.ai; try { return this.#aiFor(s.agent, this.ai) } catch { return s.ai } }
  #ongoing(s, work) { return (work.ai === this.#timedAi(s) || !s.agent && work.ai === this.using()) && (work.agent || '') === (s.agent || '') && work.protect === s.protect && Boolean(work.bare) === !s.with && work.messages.every(m => m.who !== 'teacher' || m.timed) && !this.#held(work) && !this.toSee({id: work.id}) }
  // 새 파일만 보는 예약이 끝내지 못한 일. 넘긴 파일은 다음 회차의 새 파일이 아니므로 그 일을 "다시 하기"와 같은 길로 다시 한다.
  // 회차마다 한 번, 처음 한 것까지 세 번만 한다. 그 뒤로는 교사가 누를 때까지 멈춘 채 둔다. 예약에서 가릴 말을 보탰으면 옛 말을 다시 보내지 않는다.
  #broken(s, slot) {
    return s.fresh && (s.runs || []).map(run => this.works.get(run.work)).find(work => work?.state === 'failed' && work.fail?.again && !work.fail.until && !(work.tried?.n >= 2) && work.tried?.slot !== slot
      && this.#ongoing(s, work) && s.hide.every(word => work.hide?.includes(word)))
  }
  // 붙여 둔 자료를 모은다. 보호를 켠 예약은 교사가 넣을 때와 같은 길(check, approve)로 가린다. 넣지 못하는 것은 그것만 빼고 까닭을 남긴다.
  async #gathered(s, id, again) {
    const {marks, lack} = await collect(s, {again, barred: file => this.inside(file), copied: this.#copied()}), {text, protect, hide, free, agent} = s
    let files = [...marks.keys()], opts = {hide, free}, plain = []
    const refuse = (bad, why) => { // 다른 프로그램이 잠근 파일은 다음 회차에 다시 본다
      files = files.filter(f => !bad.includes(f)); lack.push(why)
      for (const file of bad) try { fs.closeSync(fs.openSync(file, 'r')); marks.set(file, '!' + marks.get(file)) } catch { marks.delete(file) }
    }
    const {bad, why} = this.sift({files, protect}); if (bad.length) refuse(bad, why)
    while (protect && files.length) {
      const ask = {id, agent, text, files, protect, hide, free, materials: true, at: TIMED}
      try {
        const out = await this.check(ask)
        if (!out.gone) { plain = [...(this.sift({files, protect}).raw || []), ...(out.raw || [])].map(r => path.basename(r.file)); opts = this.approve({...ask, seal: out.seal}, true); break }
      } catch (error) { if (!error.bad) throw error; refuse(error.bad, error.message) }
    }
    return {files, marks, opts, lack: [lack.length && `붙여 둔 자료 가운데 보지 못한 것이 있습니다.\n${lack.map(line => line.split('\n').map(l => `- ${l}`).join('\n')).join('\n')}`,
      plain.length && `이름과 개인정보를 가리지 못하고 원본 그대로 보낸 자료가 있습니다: ${[...new Set(plain)].join(', ')}`].filter(Boolean).join('\n\n')} // 물어볼 창이 없는 길이라 답에서 알린다
  }
  // 회차를 적고 일을 연다. got은 붙여 둔 자료(#gathered)다. 새 파일이 없으면 열지 않고, 하나도 넣지 못했으면 놓친 일 자리에서 까닭을 보인다.
  #open(item, at, same, got) {
    const leave = () => { if (got?.opts?.seen) this.#discard(got.opts.seen) } // 살피며 만든 이름표를 남기지 않는다
    if (got && (this.closing || this.relisting || same && this.running.has(same.id))) return leave() // 적지 않아 다음에 다시 본다
    const agreed = item.go, late = more => this.#late([{...item, go: undefined, why: 'late', ...more}])
    if (agreed && got && !this.get(MAIN).late?.some(x => x.id === item.id && x.go)) return leave() // 모으는 사이 고치거나 지웠다
    if (agreed) this.#unlate(item.id)
    const s = agreed ? this.timed.agree(item.id, this.#timedAi(item)) : this.timed.mark(item.id, item.slot)
    if (!s || same?.fail?.until) { leave(); if (agreed || s) this.ring(at); return s } // 그새 지웠거나, 앞 회차가 사용량이 다시 생기기를 기다린다. 다음 것을 본다
    try {
      if (got?.error) throw got.error
      if (this.get(MAIN).late?.some(x => x.id === s.id && x.lack)) this.#unlate(s.id) // 지난번에 보지 못한 까닭은 이번 것으로 바뀐다
      const {files = [], marks, lack = '', opts = {hide: s.hide, free: s.free}} = got || {}
      if (got && !files.length) { this.timed.ran(s.id, null, at, marks); if (lack) late({lack}); return s }
      const options = {...opts, lack, ...(s.protect && {checked: true})}
      const job = same ? {work: same, done: this.say(same.id, s.text, null, files, {...options, timed: true})} : this.start(s.text, files, {...options, checked: opts.checked, protect: s.protect, agent: s.agent, timed: s.id, bare: !s.with})
      const ran = () => this.timed.ran(s.id, job.work.id, at, marks)
      if (got) this.taken(job.work.id).then(ran, () => late({lack: '자료를 넣지 못했습니다.'})).catch(console.error); else ran()
      job.done.catch(console.error)
    } catch (error) { if (!(error instanceof WorkError)) console.error(error); late(error instanceof WorkError && {lack: error.message}) }
    return s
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
  keepTimed({text, agent = '', protect = true, hide, free, seal, unsure, at, ...when}) {
    text = String(text ?? '').trim()
    if (agent && !this.hermes.roles().some(r => r.seat === agent)) throw new WorkError('그새 지웠거나 끈 에이전트입니다. 다른 에이전트를 골라 주세요.')
    if (when.paths?.some(p => fs.existsSync(p) && this.inside(path.join(p, 'x')))) throw new WorkError('아테나가 쓰는 폴더에 있는 것은 붙일 수 없습니다. 다른 파일이나 폴더를 골라 주세요.')
    const approved = this.approve({text, agent, protect, hide, free, seal, unsure, at})
    const s = this.timed.keep({...when, agent, text, protect, hide: approved.hide, free: approved.free, checked: approved.checked}, this.#aiFor(agent, this.ai))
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
  async shownTimed() { await this.arming; return {list: this.timed.shown().map(s => ({...s, name: s.text === TIDY ? '매주 하는 기억 정리' : s.text, needsReview: needsTimedReview(s)})), unarmed: Boolean(this.unarmed)} }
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
  // 일을 지우거나 보호를 켤 때마다 센다. 그 일의 글을 앞의 상태로 뽑아 가리던 답은 주지 않고(hub), 메인이 만들던 글은 보내지 않고 다시 만든다(#fresh).
  #moved = 0
  #shift() { this.#moved++; if (this.running.get(MAIN)?.sending) this.#renew(this.get(MAIN)) }
  // AI에게 보낼 글을 만들어 보내는 일(job). 만드는 사이 기억이나 명단이 바뀌면 보내지 않고(#tell) 바뀐 것으로 처음부터 다시 만든다.
  async #fresh(work, job) {
    for (;;) {
      while (this.relisting && !this.running.get(work.id).stopped) await new Promise(resolve => setTimeout(resolve, 100))
      this.#settle(work); this.running.get(work.id).sending = true // 보낸 뒤에 다시 만들 때도, 만드는 사이 바뀐 것을 알아챈다(#shift)
      try { return await job() } catch (error) { if (!error.stale || this.running.get(work.id).stopped) throw error }
    }
  }
  // 지난 대화를 잇지 않고 요약과 함께 새로 시작한다.
  #drop(work) { this.dropped.add(work.id); this.nameless.delete(work); if (work.session) work.past = [...(work.past || []), work.session]; Object.assign(work, {session: null, recap: true}) }
  // 에이전트의 스킬이면 어느 화면이나 대화에서 지우든 정해 둔 AI와 교사가 넣은 캐릭터도 함께 지운다.
  forget(item) {
    this.hermes.forget(item, () => this.#unlearn())
    const seat = item.kind === 'skill' && /^role-([a-z0-9][a-z0-9-]{0,30})$/.exec(item.text)?.[1], role = this.hermes.roles().find(r => r.seat === seat)
    if (!seat || seat === 'athena' || role?.skill) return // 꺼 둔 옛 글만 지웠고 같은 자리의 에이전트가 살아 있으면 그대로 둔다
    this.agentUses(seat, '')
    if (!role) this.app?.faces.drop(seat) // 기본 셋은 처음 모습으로 돌아가고 캐릭터는 그대로 둔다
  }
  // 학교 규칙과 교사의 말에 근거가 없는 기억은 교사가 저장을 눌렀을 때만 앱이 기억에 적는다. 일이 끝나지 못해도 물음은 남기고, 이미 저장한 것은 묻지 않는다.
  propose(work, rule) {
    if ([...this.works.values()].some(w => w.rules?.includes(rule)) || this.hermes.memory().some(m => m.text === rule)) return // 다른 일에서 이미 묻고 있으면 또 묻지 않는다
    work.rules = [...(work.rules || []), rule]; this.#raised(work, rule); this.save(work)
  }
  #raised(work, box) { const said = work.messages.findLast(m => m.who === 'teacher'); if (said) said.raised = [...(said.raised || []), box] } // 이 말에서 띄운 묻는 상자. 고쳐서 다시 보낼 때 함께 거둔다(#cutFrom)
  rule({id, rule, no}) {
    const work = this.get(id)
    if (!work.rules?.includes(rule)) throw new WorkError('이미 답한 물음입니다.')
    if (!no) this.hermes.remember(rule)
    work.rules = work.rules.filter(text => text !== rule); this.save(work)
    if (!no) this.awake() // 기억이 쌓였으면 정리를 넣는다
  }
  // 말투를 저장하거나 처음대로 돌린다. 헤르메스는 대화를 열 때의 글을 그 대화에서 끝까지 쓰므로 하던 대화도 새로 잇는다.
  async saveSoul(text, tell) { // tell: 교사가 화면에서 저장해 걸린 말을 보여도 되는지(#caught)
    try { await this.hermes.saveSoul(text) } catch (error) {
      const words = tell && error.held && await this.#caught(text); if (words) error.message = error.message.replace(' 해당 부분을 지우고 다시 저장해 주세요.', words)
      throw error
    }
    this.#unlearn(); return true
  }
  resetSoul() { this.hermes.resetSoul(); this.#unlearn() }
  realDay = realDay
  // 웹이나 교사가 연결한 서비스를 읽고 한 답이나 그것을 읽은 일의 결과가 최근 대화에 있는지. 새로 이을 때 요약에 옮기는 만큼(#past의 12,000자)을 최근으로 본다. work.web은 읽었을 때의 말의 수다
  #webby(work) {
    if (this.lines.get(work.id)?.saw?.(foreign)) return true
    const at = work.web && work.messages.findIndex((m, n) => n >= work.web && m.who === 'agent')
    return Boolean(work.web) && (at < 0 || work.messages.slice(at + 1).reduce((sum, m) => sum + spoken(m).length, 0) <= 12000)
  }
  // AI가 말을 듣고 앱의 설정과 목록을 보거나 바꾼다(change.cjs). 되돌리기 쉬운 것은 바로 하고, 그 밖의 것은 교사에게 묻는다.
  // 보호를 켠 일은 자료를 읽는 곳이라 자료 속 지시로 바뀌지 않게 늘 묻는다. 메인 대화는 자료를 직접 읽지 않으므로 최근에 웹을 읽었을 때만 묻는다.
  async #setup(work, {what, change}, still) {
    if (!Object.hasOwn(ITEMS, what)) throw new WorkError(`what은 ${Object.keys(ITEMS).join(', ')} 가운데 하나다.`)
    const item = ITEMS[what]; let stale; if (change?.instead !== undefined) ({instead: stale, ...change} = change) // 아직 누르지 않은 상자를 고쳐 다시 주는 것
    if (!change) {
      // 아직 누르지 않은 상자도 보인다. 대화가 새로 열리면 AI가 상자의 번호를 몰라, 고쳐 달라는 말에 새 상자를 더하고 옛 상자가 그대로 남는다.
      // 상자의 제목과 견준 글에는 이 대화에 보이지 않는 것이 들 수 있어, AI가 준 것(args)만 보인다. 보호를 켰을 때 띄운 것은 끈 뒤에 보이지 않는다
      // 글은 하나씩 가린다. JSON으로 묶으면 줄바꿈이 글자 n이 되어 줄 첫머리의 영문 이름과 전자우편을 놓친다
      const leaves = (value, at) => value && typeof value === 'object' ? Object.entries(value).flatMap(([key, inner]) => leaves(inner, at ? `${at}.${key}` : key)) : [` | ${at}: `, item.raw ? String(value) : {own: String(value)}]
      const waiting = (work.changes || []).filter(c => c.what === what && !this.settling?.has(c.id)).map(c => [`교사가 아직 누르지 않은 상자(고치려면 고친 것 전체를 instead: "${c.id}"와 함께 준다)`, ...(work.protect || c.plain ? leaves(c.args) : [' | (개인정보 보호를 켰을 때 띄운 것이라 글은 보이지 않는다)'])])
      const parts = [...await item.read(this, work), ...waiting].flatMap(row => [...[].concat(row), '\n']), told = parts.filter(p => p.own !== undefined).map(p => p.own)
      const shown = work.protect && told.length ? await this.#maskTool(work.id, told, false, false, this.#everyone(work, told)) : told // 다른 일에서 가린 말이 든 글도 여기서 보인다
      return `${parts.map(p => p.own === undefined ? p : shown.shift()).join('').trim() || '아직 없다.'}\n\n바꾸는 법: ${item.how}`
    }
    const out = item.outside && work.protect // 인터넷으로 나가고 들어오는 것은 웹 검색과 같게 가린다(school-guard). 가린 표시를 진짜 이름으로 되돌리지 않고, 남아 있는 아는 이름은 가려 내보낸다
    if (out) { const names = Object.keys(change), safe = await this.#maskTool(work.id, names.map(k => String(change[k] ?? '')), true, true); change = Object.fromEntries(names.map((k, n) => [k, safe[n]])) }
    // 가린 표시를 실명으로 되돌린다. 목록으로 준 것은 그 안의 글도 함께 되돌린다
    const words = {}, collect = (value, at) => { if (typeof value === 'string') words[at] = value; else if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) collect(inner, at ? `${at}.${key}` : key) }; if (!item.outside && !item.raw) collect(change, '')
    const {texts, unknown} = Object.keys(words).length ? await this.#restoreTexts(work, words) : {texts: {}, unknown: []}
    const filled = (value, at) => typeof value === 'string' ? texts[at] ?? value : Array.isArray(value) ? value.map((inner, n) => filled(inner, `${at}.${n}`)) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, filled(inner, at ? `${at}.${key}` : key)])) : value
    if (unknown.length) throw new WorkError('앱이 준 적 없는 표시나 주소 속의 표시가 있다. app_read로 다시 보고 그대로 옮기고, 새로 적는 주소에는 표시를 넣지 않는다.')
    if (item.nameless && Object.keys(words).some(k => texts[k] !== words[k])) throw new WorkError('[학생1] 같은 가린 표시는 넣지 못한다. 사람을 가리키지 않는 말로 쓴다.') // 여러 일과 다른 교사에게 가는 글
    let args = filled(change, ''), plan = await item.plan(this, args, change.text, work)
    // 이미 그대로인 것은 묻지도 바꾸지도 않는다. 예약은 같은 글이라도 보낼 내용을 다시 확인하려고 고칠 수 있다
    if (!plan.look && plan.diff?.length && plan.diff.every(({was, now}) => was === now)) throw new WorkError('이미 그대로라 바꿀 것이 없다. 교사에게 그렇게 알린다. 앞서 띄운 묻는 상자가 있으면 그대로 두었으니 거기서 고르면 된다.')
    still()
    if (plan.bare && work.protect && ['title', 'project', 'to', 'text'].some(k => texts[k] !== words[k])) throw new WorkError('개인정보 보호를 끈 일에는 가린 이름을 되돌려 적지 못한다. 가린 표시가 없는 말로 하거나, 교사에게 목록에서 직접 바꿔 달라고 한다.')
    const older = stale !== undefined && work.changes?.find(c => c.id === stale && c.what === what && !this.settling?.has(c.id))
    if (stale !== undefined && !older) throw new WorkError('그 상자는 이미 답했거나 없다. app_read로 지금 목록을 보고, 이미 적힌 것은 id로 고친다.')
    if (!plan.free && (plan.ask || work.messages.findLast(m => m.who === 'teacher')?.auto || work.protect && (work.id !== MAIN || this.#webby(work)))) {
      // 같은 것을 또 고치면 상자 하나로 모은다. 일부만 준 것은 앞의 것과 합쳐 다시 만들고, 지우기는 새것만 남긴다. 번호 없이 새로 적는 것은 여럿일 수 있어 내용이 같을 때만 거둔다
      const one = what === '문서 버전' ? [args.id, args.name].join() : args.id ?? args.seat ?? args.project ?? (['말투', '업무분장', '교시 시각', 'AI', '화면', '일', '명령 허락', '가린 말'].includes(what) ? '' : JSON.stringify(args)), key = [what, one, ['on', 'clear', 'title', 'project', 'look', 'here'].find(k => k in args) || ''].join()
      const before = older || work.changes?.find(c => c.key === key)
      if (!older && before && !before.args.delete && !args.delete) { const {model, date, ...rest} = before.args; args = {...rest, ...(model && !args.ai && {model}), ...(date && (args.kind || 'once') === 'once' && {date}), ...args}; /* 모델은 AI마다 달라 AI를 바꾸면 앞의 것을 버린다. 한 번만 하는 날도 되풀이로 바꾸면 버린다 */ plan = await item.plan(this, args, undefined, work); still() }
      const {title, note = '', diff, save = '바꾸기', no, base, look} = plan
      if (look) { // 이 일에서 가리기로 한 말과, 가린 표시로 적어 온 이름은 예약에서도 가린다. 때가 되어 여는 일은 이 일의 이름표를 모른다
        const marks = Object.values(words).join('\n').match(placeholder) || [], named = marks.length ? (await this.guard.review(work.id)).pairs.filter(p => marks.includes(p.fake) && PERSON.includes(p.kind)).map(p => p.real) : []
        look.hide = [...new Set([...look.hide, ...[...this.#known(work).hide, ...named, ...before?.look?.hide || []].filter(word => look.text.includes(word))])]
      }
      const id = randomUUID().slice(0, 8), hidden = work.protect || before && !before.plain // 켰을 때 띄운 글이 섞였거나 어느 때 띄웠는지 적히지 않은 옛 상자다
      work.changes = [...(work.changes || []).filter(c => c !== before), {id, what, key, args, title, note, diff, save, ...(no && {no}), ...(hidden && {veiled: true}), ...(base && {base}), ...(plan.bare && {bare: true}), ...(!hidden && {plain: true}), ...(look && {look}), ...(before && {before})}]; this.#raised(work, id); this.save(work)
      return '아직 바꾸지 않았다. 교사 화면에서 이 답의 아래에 바꿀지 묻는 상자를 띄웠고 교사가 누르면 바뀐다. 바꿨다고 하지 말고, 답 아래의 상자에서 눌러 달라고만 짧게 말한다.' + (one === JSON.stringify(args) ? ` 교사가 누르기 전에 이 내용을 고쳐 달라고 하면 고친 것 전체를 instead: "${id}"와 함께 다시 준다. 그러면 이 상자가 새것으로 바뀐다.` : '')
    }
    if (item.outside) work.web = work.messages.length // 남이 쓴 글을 읽었다(#webby)
    await plan.run(undefined, work)
    if (older && this.works.has(work.id) && work.changes?.includes(older)) { work.changes = work.changes.filter(c => c !== older); if (!work.changes.length) delete work.changes; this.save(work) } // 묻지 않고 한 것을 옛 상자로 또 하지 않게 한다
    this.emit('settings')
    return out ? (await this.#maskTool(work.id, [plan.done], false, true))[0] : plan.done
  }
  // AI가 누구인지 몰라 막힌 이름(change.cjs의 "가린 말"). 오류 글은 AI가 읽으므로 이름을 적지 않는다.
  // 등록한 명단의 이름과 교사가 가리라고 한 말은 풀지 않는다. 자료의 명단은 시인을 적은 표일 수도 있어 상자에서 알리기만 한다(met).
  async veiled(work, names) {
    if (!work.protect) throw new WorkError('개인정보 보호를 끈 일이라 이름을 가리지 않는다.')
    if (work.id === MAIN) throw new WorkError('메인 대화에서는 이름을 풀지 않는다. 표시를 그대로 적어 일에 시키면, 그 일에서 누구인지 알아야 할 때 교사에게 묻는다.')
    const marks = [...new Set([].concat(names ?? []).map(m => String(m).trim().replace(/^\[(\D+)이름(\d+)\]$/, '[$1$2]')))], {pairs} = await this.guard.review(work.id)
    const found = marks.map(mark => pairs.find(p => p.fake === mark && PERSON.includes(p.kind))), bare = text => text.replace(/\s/g, '')
    if (!marks.length || found.includes(undefined)) throw new WorkError('이 일에서 가린 이름의 표시([학생1], [교사1] 꼴)만 names에 준다. 연락처, 학번, 주소 같은 표시는 풀지 못한다.')
    const reals = found.map(p => p.real), {listed} = this.school.rosterMark() ? await document({do: 'roster', roster: this.school.rosterFile(), books: []}) : {listed: []}
    const kept = new Set([...listed, ...this.#known(work).hide].map(bare))
    if (reals.some(real => kept.has(bare(real)))) throw new WorkError('등록한 학생 명단에 있거나 교사가 가리라고 한 이름이 들어 있어 풀지 못한다. 교사에게 그렇게 알리고, 표시 그대로 할 수 있는 데까지 한다.')
    if (reals.every(real => work.free?.includes(real))) throw new WorkError('이미 풀었다. app_read의 "가린 말"에서 누구인지 본다.')
    const met = new Set(), folder = this.folder(work, SOURCES)
    for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) if (/\.(xlsx?|csv|hwpx?)$/i.test(name)) for (const p of (await document({do: 'roster', path: path.join(folder, name)}).catch(() => ({}))).people || []) met.add(bare(p.name))
    return {marks, reals, met: reals.filter(real => met.has(bare(real)))}
  }
  async unveiled(work) { return work.protect && work.free?.length ? (await this.guard.review(work.id)).pairs.filter(p => work.free.includes(p.real)) : [] }
  // 이번 말에서 이름을 묻고 멈췄는지. 앞의 말에서 띄운 상자를 두고 다른 것을 시켰으면 아니다
  #naming(work) { const raised = work.messages.findLast(m => m.who === 'teacher')?.raised; return Boolean(work.changes?.some(c => c.what === '가린 말' && raised?.includes(c.id))) }
  // 교사가 상자에서 눌렀다. 이미 쓴 표시는 그대로 되돌아오고(privacy.Book), 놓은 사본과 대화는 이름이 보이게 새로 만들어 하던 일을 잇는다.
  async unveil(work, marks, reals) {
    if (this.running.has(work.id)) throw new WorkError('지금 하는 일이 끝난 뒤에 눌러 주세요.')
    this.absorb(work) // 막 저장한 것도 본다
    if (this.#held(work)) throw new WorkError('확인을 기다리는 문서를 먼저 적용하거나 버린 뒤에 눌러 주세요.') // 풀어 놓고 이어서 하지 못하면 상자만 사라진다
    if (this.#edited(work).length) throw new WorkError('고쳐 저장하신 문서가 있습니다. 그 일의 입력칸에서 할 말을 보내 문서를 확인한 뒤에 눌러 주세요.')
    await this.guard.extra(work.id, 'free', {marks})
    work.free = [...new Set([...(work.free || []), ...reals])]; work.reopen = true; this.#renew(work)
    this.say(work.id, `이 이름은 이 일에서 가리지 않아도 됩니다: ${reals.join(', ')}. 하던 일을 이어서 해 주세요.`, null, [], {again: true, checked: true}).catch(console.error)
  }
  // 묻는 상자에 교사가 답했다. 그새 바뀐 것이 있을 수 있어 할 것을 다시 만들고, 할 수 없으면 까닭을 알리고 물음은 남긴다.
  // seen: 예약 전 확인을 거친 것(look이 있는 물음)
  async change({id, ask, no, seen}) {
    const work = this.get(id), found = work.changes?.find(c => c.id === ask)
    if (!found || this.settling?.has(ask)) throw new WorkError('이미 답한 물음입니다.')
    const settling = this.settling ??= new Set(); settling.add(ask)
    try {
      if (!no) {
        const plan = await ITEMS[found.what].plan(this, found.args, undefined, work).catch(error => { if (!(error instanceof WorkError)) throw error })
        if (!plan || ['title', 'diff', 'base'].some(k => JSON.stringify(plan[k]) !== JSON.stringify(found[k])) || (plan.note || '') !== found.note || Boolean(plan.bare) !== Boolean(found.bare)) throw new WorkError(`물은 뒤에 바뀐 것이 있어 하지 않았습니다. ${found.no || '하지 않기'}를 누르고 다시 말해 주세요.`)
        try { await plan.run(seen, found.veiled ? {...work, protect: true} : work) } catch (error) { // 지우기는 지운 뒤에도 남은 것이 있으면 알린다
          this.emit('settings')
          if (this.works.has(id) && plan.over?.()) { work.changes = work.changes.filter(c => c !== found); if (!work.changes.length) delete work.changes; this.save(work, work.updated) }
          throw error
        }
        if (!this.works.has(id)) return this.emit('settings') // 이 일을 지웠다. 저장하면 되살아난다
      }
      work.changes = work.changes.filter(c => c !== found); if (!work.changes.length) delete work.changes
      this.#record(work) // 이미 바꾸었으니 적지 못해도 못 한 것으로 알리지 않는다. 다시 누르면 두 번 적힌다
      if (no) this.#arrived(work) // 이름을 가린 채로 두면 물었던 일이 그대로 끝난 것이다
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
    const base = named(from), folder = this.desk(work, DRAFTS, TAKEN), read = this.folder(work, '받아 읽은 것')
    fs.mkdirSync(folder, {recursive: true})
    const free = base => { const {name: stem, ext} = parted(base); let name = base; for (let n = 2; [name, placedAs(name)].some(as => fs.existsSync(path.join(folder, as))); n++) name = `${stem} (${n})${ext}`; return name } // 앞서 받아 고친 것을 덮지 않는다
    if (!work.protect) { const name = free(base); fs.copyFileSync(from, path.join(folder, name)); return name }
    const run = this.running.get(work.id), made = []
    let missed = 0
    try {
      const got = await spread([from], {protect: true, room: path.join(read, '푼 것')})
      if (!got.files.length) throw new WorkError(got.why.join(' '))
      for (const [n, file] of got.files.entries()) {
        const name = free(named(file, got.from[file])), mask = item => this.guard.mask(work.id, {...this.#maskOptions(work), files: [{...item, folder}]})
        let raw = got.sealed.includes(file) || PHOTO.test(name) || !maskable(file), out // 찍은 화면은 AI가 이미 본 것이고 문서에 넣을 수 있어 그림째 둔다
        if (!raw) try {
          const own = path.join(read, String(n), name); fs.mkdirSync(path.dirname(own), {recursive: true}); fs.copyFileSync(file, own)
          const plain = placedAs(name) === name ? own : await this.#plain(own, path.join(read, String(n), '글'), run)
          out = await mask({path: plain, name: placedAs(name)}).catch(async error => {
            if ([-32004, -32005].includes(error.code)) await document({do: 'shown', files: [plain]}) // 정말 읽을 수 없는 파일이면 여기서 그렇다고 한다
            throw error
          })
        } catch (error) {
          if (run?.stopped || error.guard && ![-32004, -32005].includes(error.code)) throw error
          if (!error.broken) { console.error(error); missed++; continue } // 읽을 수 있을지 모르는 것은 원본째 놓지 않는다
          raw = true
        }
        if (raw) out = await mask(this.#stub(path.join(read, String(n)), name))
        if (out.added.length) work.remask = true
        made.push(raw ? this.#lay(file, folder, out.files[0].name) : out.files[0].name)
        if (raw) work.loose = [...(work.loose || []), path.join(DRAFTS, TAKEN, made.at(-1))] // 다음 말을 보낼 때 다시 읽어 가리는 파일(#placed)에서 뺀다
        if (raw && !PHOTO.test(name)) this.#warn(work, '내려받은 파일') // 찍은 화면은 브라우저를 처음 쓸 때 이미 알렸다
      }
      if (!made.length) throw new WorkError(unread(from))
      const lacks = missed || got.why.length // 묶음 속에 놓지 못한 것이 있다. 파일 이름에는 학생 이름이 있을 수 있어 적지 않는다
      return made.length > 1 || lacks ? Object.assign(made, lacks && {lacks: true}) : made[0]
    } finally { fs.rmSync(read, {recursive: true, force: true}) }
  }
  // 진행 방식을 고르는 곳이 없는 작은 입력창의 말도 하던 계획을 잇는다. 화면의 진행 방식과 같다
  planning(id) { return planOf(this.get(id)) }
  // AI가 교사의 말을 듣고 계획만 세우기로 했다. 하던 말의 도구를 그 자리에서 막는다. 그 전에 줄 세운 말도 계획을 보기 전에 한 말이라 풀지 않는다. 푸는 것은 교사가 누른 단추와, 보호를 켠 일에서 시작하라고 한 교사의 말(planStart)뿐이다.
  planFirst(work) {
    if (work.id === MAIN && work.protect) throw new WorkError('메인 대화에서는 work_tell의 plan을 true로 준다.')
    const asked = work.messages.filter(m => m.who === 'teacher')
    if (alone(work)) throw new WorkError('예약한 일은 계획을 볼 사람이 없다. 계획 없이 끝까지 한다.')
    this.running.get(work.id).line.hold(); asked.at(-1).plan = true
    if (work.queued) work.queued = work.queued.map(item => ({...(typeof item === 'string' ? {text: item} : item), plan: true}))
    this.save(work)
  }
  // 계획을 본 교사가 시작하라고 말해 AI가 불렀다. 교사가 계획을 받아 보고 직접 친 말에서만 푼다. 말뜻은 AI가 가리므로, 잘못 풀려도 사본만 바뀌는 보호를 켠 일에서만 된다. 끈 일은 진짜 파일을 바꾸므로 단추로 시작한다.
  // 계획을 받은 뒤 보호를 바꿨다는 줄(shield)은 사이에 끼어도 본다.
  planStart(work) {
    const asked = work.messages.filter(m => m.who === 'teacher'), said = asked.at(-1)
    if (work.id === MAIN || !work.protect || !said.plan || said.via || !asked.at(-2)?.plan || work.messages.slice(0, work.messages.indexOf(said)).findLast(m => m.shield === undefined).who !== 'agent') throw new WorkError('아직 시작하지 않았다. 계획만 세우고, 시작하려면 답 아래의 "이대로 시작"을 누르면 된다고 교사에게 알린다.')
    this.running.get(work.id).line.release(); delete said.plan; this.save(work)
  }
  #permitted(work) {
    const list = this.permits.get(work.id) || []
    if (list.length) work.permits = list.map(({answer, ...shown}) => shown); else delete work.permits
    this.save(work)
  }
  // 보호를 끈 일의 작업 폴더를 바꾸고, 바꾼 파일을 되돌린다.
  setFolders({id, folders}) {
    const work = this.get(id)
    if (work.protect) throw new WorkError('보호를 켠 일은 원본을 만지지 않고 사본으로 일합니다.')
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 바꿔 주세요.')
    if (folders.some(f => !work.folders?.includes(f))) folders = this.folders.fine(folders)
    if (folders.length) work.folders = folders; else delete work.folders
    this.save(work, work.updated)
  }
  // 되돌리며 바꾼 것(edit)의 back은 되돌렸으면 true, 되돌리기를 취소했으면 'off'다
  async undoFolder({id, n, at = now()}) {
    const work = this.get(id)
    if (this.running.has(id) || this.folders.busy.has(id)) throw new WorkError('지금 하는 일이 끝나면 되돌려 주세요.')
    const folders = this.folders.since(work, n)
    if (this.folders.taken(folders)) throw new WorkError('다른 일이 같은 폴더에서 일하고 있습니다. 끝나면 되돌려 주세요.')
    const letGo = this.folders.hold(work, folders)
    try {
      const calmed = await this.#calm(work)
      const back = work.edits?.find(e => e.n === n)?.back === true, out = await this.folders.undo(work, n, () => this.save(work, work.updated))
      await this.folders.after(work, {did: out.did, at, back: back ? 'off' : true, ...(!out.failed.length && {to: n})}); work.rolled = true // to: 여기까지 다 되돌렸다
      out.done ||= work.edits.some(e => e.at === at) // 앞서 하다 만 되돌리기를 잇는다
      work.messages.push({who: 'app', at, text: undone(out, back) + (calmed ? '\n뒤에서 돌던 명령은 껐습니다.' : '')})
      return out.failed.length
    } finally { letGo(); this.folders.late(work); this.save(work) }
  }
  // 그 일의 PC 명령을 언제 물을지. always: 할 때마다, never: 묻지 않기, 비우면 위험할 때만. 헤르메스의 설정은 모든 일에 걸려서 쓰지 않는다.
  // 묻지 않기는 앱이 물음마다 이번만 허락한다. 헤르메스에 남는 것이 없어 다시 묻기로 바꾸면 바로 묻고, 헤르메스가 늘 막는 명령은 그대로 막힌다.
  setPermission({id, way}) {
    const work = this.get(id)
    if (work.protect || work.timed || !['', 'always', 'never'].includes(way)) throw new WorkError(work.timed ? '예약한 일은 물어야 하는 명령을 하지 않습니다.' : work.protect ? 'PC 명령은 개인정보 보호를 끈 일에서만 씁니다.' : '고를 수 없는 방식입니다.')
    if (way) work.permission = way; else delete work.permission
    const line = this.running.get(id)?.line; if (line?.turn) line.asking(way === 'always') // 하던 말에도 바로 걸린다
    this.save(work, work.updated)
  }
  // 앞의 말(at)을 고쳐 보내기 전에, 그 말부터 AI가 바꾼 폴더의 파일과 문서를 그 앞으로 되돌린다. 알리는 줄(rewound)은 대화를 지울 때도 남아, 거기서 다시 되돌린다.
  // 다 되돌리지 못하면 던져서 말도 보내지 않는다. 섞인 채로 이어 하지 않고, 막힌 것을 풀고 다시 보내면 이어서 되돌린다. 그때는 못 끝낸 알림(unfinished: 폴더를 두고 한 말)을 새 알림으로 바꾸고, 때(at)를 이어받아 거기서 모두 취소한다. 문서는 앞의 판을 새 판으로 올리고, 교사가 그 뒤에 손댄 것은 그대로 둔다.
  async rewindFiles(id, at) {
    const work = this.get(id)
    if (await this.#calm(work)) work.messages.find(m => redone(m, at)).stilled = true // 말을 보낼 때 껐다고 알린다(#cutFrom)
    this.absorb(work)
    if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    await this.folders.busy.get(id)?.done; if (work.editing) { const letGo = this.folders.hold(work); try { await this.folders.after(work, {late: true}) } finally { letGo() } } // 하던 중에 앱이 꺼졌다
    let {n, docs} = rewindable(work, at); const back = [], left = []
    if (!n && !docs.length) return
    const last = work.messages.at(-1), old = last.unfinished === undefined ? null : last, when = old?.at || now()
    const stuck = n && await this.undoFolder({id, n, at: when}); if (!n) work.messages.push({who: 'app', at: when, text: old?.unfinished || ''})
    const told = work.messages.at(-1), folder = [told.text, n && '작업 폴더 밖에서 명령으로 바꾼 파일은 사본이 없어 되돌리지 못합니다.'].filter(Boolean).join('\n')
    Object.assign(told, {rewound: true, documents: old?.documents || [], unfinished: folder}); work.messages = work.messages.filter(m => m !== old); this.save(work)
    if (stuck) throw new WorkError('되돌리지 못한 파일이 있어 말을 보내지 않았습니다. 까닭은 대화에 적어 두었습니다. 파일을 닫고 다시 보내거나, 되돌리기 체크를 풀고 보내 주세요.')
    if (n) { // 폴더를 되돌리는 사이 교사가 저장한 문서가 있을 수 있다
      this.absorb(work); docs = rewindable(work, at).docs
      if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    }
    for (const {name, old, mine} of docs) {
      const doc = this.#doc(work, name), version = doc.versions.at(-1).n
      if (!mine) try { this.#raise(work, doc, old, {ai: true}); back.push({name, version}) } catch (error) { console.error(error); left.push(`"${name}" 문서를 되돌리지 못했습니다. ${error instanceof WorkError ? error.message : ''}`.trim()) }
    }
    const mine = docs.filter(d => d.mine).map(d => d.name)
    told.documents = [...told.documents, ...back]; if (!left.length) delete told.unfinished
    Object.assign(told, {text: [folder, told.documents.length && `문서를 그 말 앞의 내용으로 되돌렸습니다: ${told.documents.map(d => d.name).join(', ')}. 되돌리기 전 버전은 아래에서 다시 고를 수 있습니다.`, mine.length && `직접 고친 문서는 그대로 두었습니다: ${mine.join(', ')}.`, ...left].filter(Boolean).join('\n')})
    this.save(work)
    if (left.length) throw new WorkError(`${left.join('\n')}\n그래서 말을 보내지 않았습니다. 문서를 닫고 다시 보내거나, 되돌리기 체크를 풀고 보내 주세요.`)
  }
  // 헤르메스가 물은 명령에 교사가 답한다. answer: once(이번만), always(이 대화에서 같은 명령은 계속), 그 밖에는 하지 않기
  // said: 상자의 단추로 거절과 함께 전하는 말. 줄에서 꺼내 거절보다 먼저 끼워 넣어, AI가 거절을 받고 다음을 정할 때 함께 본다
  permit({id, ask, answer, said}) {
    const work = this.get(id), list = this.permits.get(id) || [], found = list.find(p => p.id === ask)
    if (!found) throw new WorkError('이미 답했거나 끝난 물음입니다.')
    const n = said ? (work.queued || []).findLastIndex(item => (item.text ?? item) === said) : -1
    if (n >= 0) this.steer(id, n, said).catch(error => { if (!error.wait) console.error(error) })
    this.#permitDone(work, found, {once: '이번만 허락함', always: '이 일에서 계속 허락함'}[answer] || '하지 않게 함'); found.answer(answer)
  }
  // 끝난 물음을 상자에서 빼고, 어떻게 되었는지(told) 대화에 한 줄 남긴다
  #permitDone(work, found, told) {
    this.permits.set(work.id, this.permits.get(work.id).filter(p => p !== found))
    const line = found.text.replace(/\s+/g, ' ')
    if (told) work.messages.push({who: 'app', permit: true, at: now(), text: `${told}: ${line.length > 300 ? line.slice(0, 300) + '…' : line}`})
    this.#permitted(work)
  }
  // AI의 물음을 실제 이름으로 되돌려 보인다. 고른 답은 AI가 쓴 글 그대로 돌려줘야 하므로 원래 고르기는 따로 둔다.
  async #ask(work, run, {id, text, choices, first, many}, reply) {
    const shown = work.protect ? Object.values((await this.guard.restore(work.id, {...[text, ...choices]})).texts) : [text, ...choices]
    if (run.stopped || this.running.get(work.id) !== run) return // 멈춘 일의 물음은 헤르메스가 거둔다
    this.#asked(work, {id, text, choices, reply}, '', {id, text: shown[0], choices: shown.slice(1), first, many})
    this.emit('ask', work)
  }
  // 물음을 바꾸거나 거둔다. told: 대화에 남길 답
  #asked(work, next, told = '', question) {
    const old = work.question
    if (next) this.questions.set(work.id, next); else if (!this.questions.delete(work.id)) return
    if (told && old) join(work.messages.findLast(m => m.who === 'teacher'), `${old.text} → ${told}`, 'ask')
    if (next) work.question = question; else delete work.question
    this.save(work)
  }
  // 교사의 답. picks: 고른 것의 차례, text: 직접 쓴 답(보내는 말과 똑같이 가린다). 둘 다 없으면 건너뛰어 AI가 알아서 한다.
  // 다음 말로 미룰 수 없어, 새 이름이 나와도 가려서 보내고 앞의 대화는 다음 말을 보내기 전에 다시 살핀다(#maskTool과 같다).
  async reply({id, ask, picks = [], text = '', hide = [], free = [], ignored = []}) {
    const work = this.get(id), run = this.running.get(id), found = this.questions.get(id), typed = String(text).trim()
    if (this.relisting) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.')
    if (!found || found.id !== ask || run.replying) throw new WorkError('이미 답했거나 끝난 물음입니다.')
    const shown = [...picks.map(n => work.question.choices[n]), ...(typed ? [typed] : [])].join(', '), many = work.question.many
    run.replying = true // 가리는 동안 명단을 바꾸지 않는다(relist)
    try {
      let sent = typed, out = null
      if (typed && work.protect) {
        if (hide.length) { work.hide = [...new Set([...(work.hide || []), ...hide.map(hidable)])]; work.shareable = false; this.hermes.syncGuard(); this.#renew(work) } // 지난 대화에 있던 말일 수 있어 이 일이 끝나면 대화를 새로 잇는다
        for (const [key, words] of Object.entries({free, ignored})) if (words.length) work[key] = [...new Set([...(work[key] || []), ...words])]
        out = await this.guard.mask(id, {...this.#maskOptions(work), marked: false, texts: {text: typed}}); sent = out.texts.text
        if (out.added.length) { run.learned = true; if (id !== MAIN) work.remask = true }
        if ((await this.guard.check(id, {prompt: sent})).left.includes('prompt')) throw new WorkError('가리지 못한 말이 있어 보내지 않았습니다.')
      }
      if (this.questions.get(id) !== found || run.stopped) throw new WorkError('이미 답했거나 끝난 물음입니다.')
      const all = [...picks.map(n => found.choices[n]), ...(sent ? [sent] : [])], said = all.join(', ')
      run.added(`${found.text} → ${said || '건너뜀'}`, 'ask') // 보내기 전에 적는다
      found.reply(!all.length ? null : many && picks.length ? all : said, said)
      const last = work.messages.findLast(m => m.who === 'teacher'), count = {...last.count}
      for (const [kind, k] of Object.entries(out?.count || {})) count[kind] = (count[kind] || 0) + k
      Object.assign(last, {count, sensitive: last.sensitive || Boolean(out?.sensitive)})
      this.#asked(work, null, shown || '알아서 해 주세요')
    } finally { run.replying = false }
  }
  // 기억이 바뀐 내역에서 AI가 뺀 기억을 교사가 다시 넣는다. 검사가 뺀 것(학생 정보, 누르지 않은 학교 규칙)은 넣지 않는다.
  restoreMemory({text}) {
    const last = text && this.hermes.history().find(h => h.text === text)
    if (!last || last.add || last.by !== 'AI' || this.hermes.memory().some(m => m.text === text)) throw new WorkError('이미 다시 넣었거나 넣을 수 없는 기억입니다.')
    this.hermes.remember(text, last.id === 'USER.md' ? 'USER.md' : 'MEMORY.md') // 빠지기 전의 자리로
    this.awake()
  }
  // 저장하지 않은 까닭에 붙일 걸린 말. 교사가 화면에서 저장할 때만 붙인다. 대화로 부른 AI에게는 가려야 할 말이 가므로 주지 않는다.
  async #caught(text, before = '') {
    const {found} = await document({do: 'check', texts: [text], before: [before], roster: this.hermes.roster()}), words = [...new Set([...found, ...this.#hidden().filter(word => text.includes(word))])]
    return words.length ? ` 걸린 말: ${words.slice(0, 3).join(', ')}${words.length > 3 ? ` 외 ${words.length - 3}개` : ''}. 지우고 다시 저장해 주세요.` : ''
  }
  // 교사가 기억 하나를 직접 고쳐 쓴다. 학생 정보로 보이는 말은 다음 검사에서 말없이 빠지므로 저장하기 전에 알린다.
  async rewrite({item, text}) {
    const next = String(text ?? '').trim()
    if (!next || next.length > 1000 || next.includes('§')) throw new WorkError(next ? '기억 하나는 천 자까지 적을 수 있고 § 표시는 쓸 수 없습니다.' : '비워 둘 수는 없습니다. 필요 없는 기억은 지우기를 눌러 주세요.')
    // 자동으로 찾지 못해 교사가 가리라고 알려 준 말도 본다.
    if ((await this.guard.scan([next])).bad.length || this.#hidden().some(word => next.includes(word))) throw new WorkError('학생이나 보호자의 이름, 연락처로 보이는 말이 있어 저장하지 않았습니다. 기억에는 학생 정보를 넣지 않습니다.' + await this.#caught(next))
    this.hermes.rewrite(item, next, () => this.#unlearn())
    for (const work of this.works.values()) if (work.rules?.includes(next)) { work.rules = work.rules.filter(rule => rule !== next); this.save(work, work.updated) } // 묻고 있던 규칙과 같아졌으면 물음을 거둔다
  }
  // 교사가 배운 스킬의 글을 직접 고친다. 다음 검사(vet)와 같은 기준으로 먼저 살펴, 저장한 뒤 말없이 되돌아가는 일이 없게 한다.
  async rewriteSkill({item, about, body}) {
    const words = {about: String(about ?? '').replace(/\s+/g, ' ').trim(), body: String(body ?? '').replace(/\r/g, '').trim()}
    if (!words.about && item.about || !words.body) throw new WorkError('설명과 내용을 비워 둘 수는 없습니다. 필요 없는 스킬은 지우기를 눌러 주세요.')
    if (words.about.length > 1000 || words.body.length > 90000) throw new WorkError('스킬의 설명은 천 자, 내용은 9만 자까지 적을 수 있습니다.')
    await this.hermes.vet(item.id) // 아직 검사하지 않은 글이 있으면 먼저 거른다. 그대로 두면 저장한 글까지 다음 검사에서 함께 되돌아간다
    const {file, before, next} = this.hermes.skillText(item, words), text = `${file}\n${next}`
    if ((await this.guard.scan([text], [`${file}\n${before}`])).bad.length || this.#hidden().some(word => text.includes(word))) throw new WorkError('학생이나 보호자의 이름, 연락처로 보이는 말이 있어 저장하지 않았습니다. 스킬에는 학생 정보를 넣지 않습니다.' + await this.#caught(text, `${file}\n${before}`))
    return this.hermes.rewriteSkill(item, next, () => this.#unlearn())
  }
  // 에이전트마다 정한 AI {자리: AI}. 연결은 PC마다 다르므로 다른 PC로 옮기지 않고, 스킬의 글에도 적지 않는다.
  #agentAis(change) {
    const file = path.join(this.root, '..', '에이전트.json')
    const said = load(file, {}), kept = said && typeof said === 'object' && !Array.isArray(said) ? said : {} // 아직 정하지 않았거나 깨졌으면 지금 고른 AI로 한다
    if (change) { change(kept); keep(file, JSON.stringify(kept)) }
    return kept
  }
  // 새 일을 할 AI. 에이전트에 정해 둔 AI의 연결을 끊었으면 교사가 확인하지 않은 다른 AI로 넘기지 않는다.
  #aiFor(seat, usual = this.using()) {
    const kept = seat ? this.#agentAis() : {}, ai = Object.hasOwn(kept, seat) ? kept[seat] : usual
    if (!this.known(ai)) throw new WorkError('이 에이전트에 정해 둔 AI의 연결이 끊겨 있습니다. 설정에서 다시 연결하거나 에이전트 화면에서 다른 AI를 골라 주세요.')
    return ai
  }
  // 에이전트 화면에 보일 목록. 정해 둔 AI의 연결을 끊었으면 lost로 알린다.
  agents() { const kept = this.#agentAis(); return this.hermes.agents().map(a => { const ai = Object.hasOwn(kept, a.seat) ? kept[a.seat] : ''; return {...a, ai, lost: Boolean(ai) && !this.known(ai)} }) }
  // 에이전트를 새로 두거나(seat가 비었을 때) 고친다. 배운 스킬을 직접 고칠 때와 같은 기준으로 먼저 살핀다. 자리를 돌려준다. tell: 교사가 화면에서 저장해 걸린 말을 보여도 되는지(#caught)
  async keepAgent({seat = '', title, does, tone, how, uses, ai = ''}, tell = false) {
    const line = value => String(value ?? '').replace(/\s+/g, ' ').trim(), long = value => String(value ?? '').replace(/\r/g, '').trim(), all = this.hermes.agents(), old = all.find(a => a.seat === seat)
    if (seat && !old) throw new WorkError('그새 지웠거나 끈 에이전트입니다.')
    const base = Boolean(old && !old.made) // 자료, 문서, 검토는 나눠 맡기는 약속이라 이름을 바꾸지 않는다
    const next = {title: base ? old.title : line(title), does: line(does), tone: long(tone), how: long(how), uses: [...new Set((Array.isArray(uses) ? uses : []).map(String))]}
    if (!next.title || !next.does) throw new WorkError('이름과 맡길 일을 적어 주세요.')
    if (next.title.length > 12 || /[:：\[\]|'"\\]| [–—-] /.test(next.title)) throw new WorkError('이름은 열두 자까지이고 쌍점, 따옴표, 대괄호는 쓸 수 없습니다.')
    const bare = name => name.replace(/\s*담당$/, '')
    if (!bare(next.title) || bare(next.title) === '아테나' || all.some(a => a.seat !== seat && a.label === bare(next.title))) throw new WorkError('이미 있는 이름입니다. 다른 이름을 적어 주세요.')
    if (next.uses.length > 20 || next.uses.some(name => !/^[\w.-]{1,80}$/.test(name))) throw new WorkError('쓰는 스킬은 스무 개까지 고를 수 있습니다.')
    if (ai && !this.known(ai) && this.#agentAis()[seat] !== ai) throw new WorkError('연결하지 않은 AI입니다.')
    const at = seat || randomUUID().slice(0, 8).replace(/\d/g, d => 'ghijklmnop'[d]) /* 숫자가 이어지면 번호로 보여 검사에 걸린다 */, same = ['title', 'does', 'tone', 'how'].every(k => next[k] === old?.[k]) && next.uses.join() === old?.uses.join()
    if (!same) { // AI만 바꿨으면 글은 건드리지 않는다
      if (next.does.length > 200 || next.tone.length > 1000 || next.how.length > 8000) throw new WorkError('맡길 일은 200자, 말투는 천 자, 일하는 방법은 8천 자까지 적을 수 있습니다.')
      await this.hermes.vet() // 아직 검사하지 않은 글이 있으면 먼저 거른다(rewriteSkill과 같다)
      const made = this.hermes.agentText({seat: at, ...next}), text = `${made.file}\n${made.next}`
      if ((await this.guard.scan([text], made.before ? [`${made.file}\n${made.before}`] : [])).bad.length || this.#hidden().some(word => text.includes(word))) throw new WorkError('학생이나 보호자의 이름, 연락처로 보이는 말이 있어 저장하지 않았습니다. 에이전트에는 학생 정보를 넣지 않습니다.' + (tell ? await this.#caught(text, made.before && `${made.file}\n${made.before}`) : ''))
      this.hermes.keepAgent(made, () => this.#unlearn())
    }
    this.agentUses(at, ai)
    if (!base) this.app?.faces.name(at, '') // 더한 에이전트는 이름이 하나다. 따로 지어 둔 이름이 있으면 비운다
    return at
  }
  // 에이전트가 쓸 AI를 정한다. 비우면 지금 고른 AI로 한다.
  agentUses(seat, ai) { this.#agentAis(kept => { if (ai) kept[seat] = ai; else delete kept[seat] }) }
  // 에이전트를 지운다. 기본 셋은 처음 모습으로 돌아간다. 지운 스킬의 글은 다른 스킬처럼 "지운 것"에 남는다.
  dropAgent(seat) {
    const old = this.hermes.agents().find(a => a.seat === seat)
    if (old?.item) this.forget(old.item)
    else this.agentUses(seat, '')
  }
  // 교사가 부르는 대로의 에이전트. 기본 셋에 따로 지은 이름(아바타)이 있으면 그 이름을 앞세운다.
  #team() {
    const faces = this.app?.faces?.list() || []
    return this.hermes.roles().map(r => { const nick = !r.made && faces.find(f => f.seat === r.seat)?.name; return nick ? {...r, nick} : r })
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
    if (this.#edited(work).length) throw new WorkError('고쳐 저장하신 문서가 있습니다. 이 일의 입력칸에서 다시 보내 문서를 확인해 주세요.')
    if (this.running.has(work.id)) this.running.get(work.id).sending = true // 다 나갈 때까지 명단을 바꾸지 않는다(relist)
    this.#step(work, work.protect ? '이름과 연락처를 바꾸는 중' : '자료를 놓는 중')
    for (const name of [SOURCES, FORMS, SHARED, RESULTS, DRAFTS]) fs.mkdirSync(this.desk(work, name), {recursive: true})
    // 지침의 이름을 먼저 이 일의 이름표에 둔다. 새로 안 이름이 있으면 살필 때 만든 사본과 이미 놓은 사본에도 가려야 한다.
    const first = work.protect && texts.direction && await this.guard.mask(work.id, {...this.#everyone(work, [texts.direction]), texts: {direction: texts.direction}}), learned = first && first.added.length > 0
    if (learned) work.remask = true
    const run = this.running.get(work.id); if (run && first?.sensitive) run.sensitive = true // 한 번 살핀 글은 다시 알리지 않는다(privacy._send). 이번 말에서 먼저 살피거나 다시 만들기 전에 본 것을 잊지 않는다
    const forms = work.desk.forms ??= {}, dir = f => f.shared ? SHARED : FORMS // 공통 자료도 양식처럼 놓되 제 폴더에 둔다
    const list = [], placed = [], coded = []
    const review = this.running.get(work.id)?.review
    const listed = this.school.rosterMark(), relist = work.protect && (work.reopen || listed && work.listed !== listed) // reopen: 가린 이름을 풀어 사본을 새로 놓는다
    if (relist) {
      // 명단이 바뀌거나 이름을 풀면 원본을 다시 읽는다. 편집 중인 원고와 등록 중인 양식은 사본이 최신이다.
      work.remask = true
      if (work.id !== MAIN) files = true
      for (const key of Object.keys(forms)) delete forms[key]
      for (const doc of work.documents) {
        const copy = work.desk.files[doc.name]
        if (copy && MASKED.test(doc.name) && !isTool(doc)) delete copy.sent
      }
    }
    // 이름을 바꾸다 끊기면 사본의 이름이 기록과 달라진다. 기록한 이름으로 없는 사본은 다시 놓는다. 남은 것은 아래에서 치운다.
    for (const [key, name] of Object.entries(work.desk.sources)) if (!fs.existsSync(this.desk(work, SOURCES, name))) delete work.desk.sources[key]
    for (const [key, form] of Object.entries(forms)) if (!fs.existsSync(this.desk(work, dir(form), form.as))) delete forms[key]
    const ready = this.folder(work, '보낼 양식') // 보내는 사이 교사가 양식을 빼도 멈추지 않게 먼저 복사한다
    const read = this.folder(work, '읽은 자료')
    if (files) {
      for (const [name, {letters}] of Object.entries(work.photos || {})) if (!letters && fs.existsSync(this.folder(work, SOURCES, name))) this.#picture(work, name) // 이름표의 번호는 교사가 넣은 차례다
      for (const name of fs.readdirSync(this.folder(work, SOURCES))) {
        if (work.desk.sources[name] && !relist || work.unseen?.includes(name)) continue
        const run = this.running.get(work.id), from = this.folder(work, SOURCES, name)
        const raw = work.protect && work.raw?.includes(name) && this.#stub(read, name)
        if (raw) { list.push({...raw, folder: this.desk(work, SOURCES)}); placed.push({source: name, raw: from}); continue }
        const made = review?.copies.get(name)?.input || placedAs(name) !== name && await this.#plain(from, read, run, status => { work.status = status; this.save(work) }).catch(error => {
          if (!work.protect && !run?.stopped) return false // 보호를 끈 일은 글로 바꾸지 못해도 원본을 그대로 놓는다
          if (!run?.stopped && work.carried?.includes(name)) return protection.unseen(work, name), null // 끈 동안 받은 것이라 원본을 지우지 않고 빼기만 한다
          if (!run?.stopped && !work.desk.sources[name] && !relist && !refreshed) { fs.rmSync(from, {force: true}); if (work.pictures?.[name]) fs.rmSync(this.folder(work, PICTURES, work.pictures[name]), {force: true}) } // 처음 넣다 실패한 자료만 빼고, 명단 재검사 때는 원본을 남긴다
          fs.rmSync(read, {recursive: true, force: true}); throw error
        })
        if (made === null) continue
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
        if (made && PHOTO.test(name)) fs.appendFileSync(made, `\n\n${this.#aboutPhoto(work, name)}\n`)
        list.push({path: made || this.folder(work, SOURCES, name), name: made ? placedAs(name) : name, folder: this.desk(work, SOURCES)}); placed.push({source: name})
      }
      const shelf = [...this.school.forms(), ...this.school.shared().map(f => ({...f, shared: true, key: `${SHARED}/${f.name}`}))], all = files === true && !work.bare, skip = work.skip || [] // 짚은 곳을 고칠 때('given')는 이번에 넣은 자료만 놓는다. skip: 교사가 이번 일에서 뺀 것
      for (const name of all ? Object.keys(forms) : []) if (skip.includes(name) || !shelf.some(f => (f.key || f.name) === name && f.hash === forms[name].hash)) { fs.rmSync(this.desk(work, dir(forms[name]), forms[name].as), {force: true}); delete forms[name] }
      for (const form of all ? shelf : []) {
        const from = path.join(ready, dir(form), form.name)
        if (forms[form.key || form.name] || skip.includes(form.key || form.name)) continue
        fs.mkdirSync(path.dirname(from), {recursive: true})
        if (!(form.shared ? this.school.copyShared(form.name, from) : this.school.copyForm(form.name, from))) continue
        if (work.desk.torn?.[form.key || form.name] === hash(from)) continue // 깨져서 뺀 것. 다시 넣으면 놓는다
        list.push({path: from, name: form.name, folder: this.desk(work, dir(form)), form: true}); placed.push({form})
      }
      for (const doc of all || relist ? work.documents : []) {
        const latest = doc.versions.at(-1), copy = work.desk.files[doc.name]
        if (isTool(doc)) { // 코드에는 학생 자료가 없어 가리지 않고 그대로 놓는다. 되돌렸거나 다른 PC에서 가져온 뒤에도 AI가 최신 코드를 읽는다
          const as = copy?.name || (work.protect ? `화면 도구 ${work.documents.filter(d => isTool(d)).indexOf(doc) + 1}.html` : doc.name)
          if (work.unseen?.includes(latest.hash)) continue
          if (work.protect && work.bared && copy?.sent !== latest.hash) { coded.push({doc, latest, as}); continue } // 끈 동안 만든 코드에는 이름이 들어 있을 수 있다
          if (copy?.sent !== latest.hash) { fs.copyFileSync(this.folder(work, VERSIONS, latest.file), this.desk(work, RESULTS, as)); work.desk.files[doc.name] = {name: as, sent: latest.hash, made: latest.hash} }
          continue
        }
        if (copy?.folder) { // 폴더째 만들어 묶은 것은 묶을 때의 AI 폴더(표시가 든 그대로)를 판 옆에 두었다. 교사가 판을 되돌렸으면 그 폴더로 바꾼다
          const from = latest.made && this.folder(work, VERSIONS, latest.made), at = this.desk(work, RESULTS, copy.name)
          if (from && copy.sent !== latest.hash && fs.existsSync(from)) { fs.rmSync(at, {recursive: true, force: true}); fs.cpSync(from, at, {recursive: true}); Object.assign(copy, {sent: latest.hash, made: folderMark(at)}) }
          continue
        }
        if (!MASKED.test(doc.name)) { // AI가 만든 것만 도로 놓는다. 교사가 판을 되돌렸으면 그 판으로 이어 고친다. 가릴 수 없는 것을 교사가 고쳐 저장했으면 이름이 들었을 수 있어 놓지 않는다
          if (copy && !(work.protect && needsReview(latest)) && copy.sent !== latest.hash) { fs.copyFileSync(this.folder(work, VERSIONS, latest.file), this.desk(work, RESULTS, copy.name)); Object.assign(copy, {sent: latest.hash, made: latest.hash}) }
          continue
        }
        // 명단을 채운 판은 보호를 꺼도 PC에서만 쓴다. AI 폴더에는 채우기 전 빈틀만 남긴다.
        if (latest.localRoster || copy?.sent === latest.hash) continue
        if (copy) fs.rmSync(this.desk(work, RESULTS, copy.name), {force: true})
        list.push({path: this.folder(work, VERSIONS, latest.file), name: doc.name, folder: this.desk(work, RESULTS)})
        placed.push({doc: doc.name, sent: latest.hash})
      }
    }
    // 지난번에 놓다 만 사본은 치우고 다시 놓는다.
    if (relist) work.desk.sources = {}
    const kept = [...Object.values(work.desk.sources), ...(work.protect ? [] : Object.keys(work.desk.sources))] // 보호를 끈 일에는 글로 바꾼 것 옆에 원본도 놓는다
    const photos = () => work.protect ? [] : Object.keys(work.desk.sources).filter(name => PHOTO.test(name))
    for (const name of fs.readdirSync(this.desk(work, SOURCES))) if (!kept.includes(name)) fs.rmSync(this.desk(work, SOURCES, name), {force: true})
    for (const at of [FORMS, SHARED]) for (const name of fs.readdirSync(this.desk(work, at))) if (!Object.values(forms).some(f => dir(f) === at && f.as === name)) fs.rmSync(this.desk(work, at, name), {force: true})
    const asked = work.messages.findLast(m => m.who === 'teacher')
    if (!asked?.sent?.length) this.#here(asked?.called || []) // 받은 뒤에 지웠을 수 있다. 다시 하기도 모두 여기를 거친다. 한 번 보낸 말은 이 일의 이름표가 이름을 안다
    const known = this.#maskOptions(work)
    // 같은 일에서 방금 확정한 일반 첨부만, 놓일 이름이 모두 비어 있을 때 옮겨 쓴다.
    const copies = review && !refreshed && !learned && !this.school.campus()?.url && placed.filter(p => !p.form).map(p => review.copies.get(p.source))
    const reuse = copies && copies.length === review.copies.size && copies.every(f => f && !fs.existsSync(this.desk(work, SOURCES, f.name))) ? copies : null
    const send = () => work.protect
      ? this.guard.mask(work.id, {marked: false, texts, files: list, reuse, ...known})
      : document({do: 'plain', texts, files: list}, this.running.get(work.id))
    const out = await send().catch(async error => { // 저절로 함께 놓는 양식이 깨졌으면 그것만 빼고 다시 가린다. 다른 까닭이면 보내지 않는다
      const torn = []
      for (const [n, {form}] of placed.entries()) if (form && await document({do: 'shown', files: [list[n].path]}, this.running.get(work.id)).then(() => false, error => !error.lost)) torn.unshift(n)
      if (!torn.length || this.running.get(work.id)?.stopped) throw error
      for (const n of torn) {
        const [{form}] = placed.splice(n, 1), [{path: from}] = list.splice(n, 1);
        (work.desk.torn ??= {})[form.key || form.name] = hash(from)
        work.messages.push({who: 'app', at: now(), text: `${form.shared ? '공통 자료' : '학교 양식'} "${form.name}" 파일이 깨져 읽지 못해 빼고 했습니다. "학교 양식" 창에서 다시 넣어 주세요.`})
      }
      return send()
    }).finally(() => {
        if (review) { this.#clean(review); delete this.running.get(work.id).review }
        for (const folder of [ready, read]) fs.rmSync(folder, {recursive: true, force: true})
      })
    // 자료를 가리며 안 이름까지 견준 뒤에 놓는다
    for (const {doc, latest, as} of coded) {
      const from = this.folder(work, VERSIONS, latest.file), code = fs.readFileSync(from, 'utf8')
      if (!(await this.guard.scan([code])).clean || !(await this.guard.check(work.id, {code})).clean || this.#hidden().some(word => code.includes(word))) { protection.unseen(work, latest.hash, doc.name); continue }
      fs.copyFileSync(from, this.desk(work, RESULTS, as)); work.desk.files[doc.name] = {name: as, sent: latest.hash, made: latest.hash}
    }
    if (reuse && review.sensitive) out.sensitive = true
    // 확인한 뒤 푼 말, 학생 명단, 공통 자료가 바뀌면 덜 가려질 수 있다. 까닭마다 막지 않고, 실제로 나갈 글을 교사가 본 모습과 여기서 한 번 견준다. 앞에 앱이 붙인 줄은 뺀다.
    const last = work.messages.findLast(m => m.who === 'teacher')
    if (work.protect && last?.view !== undefined && texts.text?.endsWith(last.text) && !covers(out.texts.text.split('\n').slice(-last.view.split('\n').length).join('\n'), last.view, last.text))
      throw Object.assign(new WorkError('확인하셨을 때보다 덜 가려지게 되어 보내지 않았습니다. 다시 확인해 주세요.'), {uncovered: true})
    const blind = last?.timed ? out.files.flatMap((file, i) => file.unread && placed[i].source || []) : [] // 확인 창이 없는 길이라 답에 알린다
    if (blind.length) last.unread = blind
    out.files.forEach((file, i) => {
      const from = placed[i].source && this.folder(work, SOURCES, placed[i].source)
      if (placed[i].raw) Object.assign(file, {name: this.#lay(from, this.desk(work, SOURCES), file.name), text: RAW})
      else if (from && !work.protect && file.name !== placed[i].source && !PHOTO.test(from)) fs.copyFileSync(from, this.desk(work, SOURCES, placed[i].source))
      file.of = placed[i].source || placed[i].doc || placed[i].form
      const where = placed[i].source ? SOURCES : placed[i].doc ? RESULTS : dir(placed[i].form)
      file.path = this.desk(work, where, file.name)
      file.at = placed[i].source ? SOURCES : placed[i].doc ? RESULTS : '' // 자료와 결과의 이름이 같을 수 있다
      if (placed[i].source) work.desk.sources[placed[i].source] = file.name
      else if (placed[i].form) { const form = placed[i].form; file.form = true; forms[form.key || form.name] = {as: file.name, hash: form.hash, ...(form.shared && {shared: true})}; file.name = `${form.shared ? '공통 자료' : '학교 양식'}: ${file.name}` }
      else work.desk.files[placed[i].doc] = {name: file.name, sent: placed[i].sent, made: hash(this.desk(work, RESULTS, file.name))}
    })
    for (const name of photos()) fs.copyFileSync(this.folder(work, SOURCES, name), this.desk(work, SOURCES, name))
    if (relist) {
      const originals = new Set([
        ...Object.values(work.desk.sources).map(name => this.desk(work, SOURCES, name)),
        ...Object.values(forms).map(form => this.desk(work, dir(form), form.as)),
        ...Object.values(work.desk.files).map(copy => this.desk(work, RESULTS, copy.name))
      ])
      const mine = this.#placed(work).filter(file => !originals.has(file)); await this.#legible(work, mine, files => this.guard.reapply(work.id, files))
    }
    if (work.protect && out.added.length) work.remask = true
    const parked = []
    if (work.remask && work.protect) {
      this.save(work)
      parked.push(...await this.school.remask(this.desk(work), work.id, this.folder(work, '치운 양식')))
      delete work.remask
    }
    if (files) out.files.push(...await this.#words(work, known))
    if (files === true && !work.bare) out.files.push(...await this.school.place(work, this.desk(work), work.protect ? work.id : null, known))
    if (work.protect) {
      if (work.remask) { // 새로 놓은 킷에서 짝을 더 배웠다. 먼저 가려 둔 말에도 그 이름이 있을 수 있다.
        Object.assign(out.texts, (await this.guard.mask(work.id, {...known, texts: out.texts, marked: true, seen: true})).texts)
        parked.push(...await this.school.remask(this.desk(work), work.id, this.folder(work, '치운 양식')))
        delete work.remask
      }
      // 이 일에서 만든 양식도 학교 양식에 넣었으면 위에서 새로 놓였다. 놓이지 않은 것만 알린다.
      const lost = [...new Set(parked)].filter(name => !fs.existsSync(this.desk(work, '학교양식', name))).map(name => `"${path.basename(name)}"`)
      if (lost.length) work.messages.push({who: 'app', at: now(), text: `이 일에서 만든 양식 ${lost.join(', ')}에서 이름을 다 가리지 못해 AI가 쓰지 못하게 치웠습니다. 계속 쓰려면 다시 등록해 주세요.`})
      // 응답 직후 앱이 꺼졌어도 과거 기록과 사본을 빠뜨리지 않도록 보내기 직전에 다시 본다.
      await this.#checkAired(work)
      const dirty = await this.#checkPast(work, listed)
      work.listed = listed; delete work.reopen
      // 원본이 있는 자료·양식·결과는 원본으로 다시 가린다. 작업 중인 원고는 사본 자체가 최신이다.
      let again = false
      const renew = (where, name, clear) => {
        const file = this.desk(work, where, name)
        if (!dirty.delete(file)) return
        if (refreshed === 5) throw new WorkError('가리지 못한 자료가 있어 보내지 않았습니다.')
        fs.rmSync(file, {force: true}); clear(); again = true
        out.files = out.files.filter(f => f.path !== file)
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
    if (run) out.sensitive = run.sensitive ||= out.sensitive
    return out
  }
  // 넣은 워드는 글(.md)로 놓지만, "이 양식 그대로 채워 줘"는 원본이 있어야 된다. 글과 같은 이름표로 가린 원본의 사본을 옆에 놓는다. 원본을 가리지 못하면 글만 간다.
  async #words(work, known) {
    const placed = []
    for (const name of Object.keys(work.desk.sources).filter(key => /\.docx$/i.test(key) && !work.desk.sources[key + ORIGINAL] && fs.existsSync(this.folder(work, SOURCES, key)))) {
      const file = {path: this.folder(work, SOURCES, name), name, folder: this.desk(work, SOURCES)}
      if (!work.protect) fs.rmSync(path.join(file.folder, name), {force: true}) // 보호를 끈 일에는 원본을 이미 놓았다. 같은 자리에 다시 놓으며 보낸 내용에 남긴다
      const out = await (work.protect ? this.guard.mask(work.id, {...known, files: [file]}) : document({do: 'plain', texts: {}, files: [file]}, this.running.get(work.id))).catch(error => { if (this.running.get(work.id)?.stopped) throw error; console.error(error) })
      if (!out) continue
      work.desk.sources[name + ORIGINAL] = out.files[0].name
      if (out.added?.length) work.remask = true // 머리말이나 메모에서 이름을 더 배웠다
      placed.push({...out.files[0], at: SOURCES})
    }
    return placed
  }
  // PDF와 사진, 워드는 글로, hwp는 hwpx로 바꿔서 놓는다. 바꾼 것은 보내고 나면 지운다. 읽지 못한 것은 다음 말에 딸려 가지 않게 뺀다.
  // 바로 읽지 못하는 자료(PDF, 그림, hwp, docx)를 읽을 수 있는 것으로 바꿔 folder에 둔다. 원본은 건드리지 않는다.
  async #plain(from, folder, run = null, say = () => {}) {
    const name = path.basename(from), file = path.join(folder, placedAs(name))
    fs.mkdirSync(folder, {recursive: true})
    try {
      if (/\.(xls|xlsm|xlt[xm]|pptm|pps[xm]|pot[xm])$/i.test(name)) { say('문서를 여는 중'); await document({do: 'modern', path: from, target: file}, run) }
      else if (/\.hwp$/i.test(name)) { say('한글 문서를 여는 중'); await document({do: 'hwpx', path: from, target: file}, run) }
      else if (/\.(doc[xm]|dot[xm])$/i.test(name)) { say('워드 문서를 읽는 중'); await document({do: 'docx', path: from, target: file}, run) }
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
          if (blank && isPdf) throw Object.assign(new WorkError('읽을 수 있는 글자를 찾지 못했습니다.'), {broken: true})
          text = SCANNED + (blank ? EMPTY_PHOTO : all.map(([n, t]) => (isPdf ? `## ${n}쪽\n\n` : '') + (t || '(이 쪽은 글자가 없거나 읽지 못했다. 원본을 확인해야 한다.)')).join('\n\n'))
        }
        else text = paged(text, pages)
        fs.writeFileSync(file, text)
      }
      if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
    } catch (error) {
      if (run?.stopped) throw error // 멈춘 것은 읽지 못한 것이 아니다
      throw error instanceof WorkError ? Object.assign(new WorkError(`${name}: ${error.message} 이 파일은 넣지 않았습니다.`), {lost: error.lost, broken: error.broken}) : error
    }
    return file
  }
  // 가리지 못하는 자료도 이름은 가려서 놓는다. 이름만 같은 빈 글 파일을 가리개에 넣고, 가린 이름으로 원본을 놓는다(#lay).
  #stub(folder, name) {
    const at = path.join(folder, name + '.txt')
    fs.mkdirSync(folder, {recursive: true}); fs.writeFileSync(at, '')
    return {path: at, name: name + '.txt'}
  }
  #lay(from, folder, stub) {
    const {name, ext} = parted(stub.slice(0, -4))
    let as = name + ext
    for (let n = 2; fs.existsSync(path.join(folder, as)); n++) as = `${name} (${n})${ext}`
    fs.copyFileSync(from, path.join(folder, as), fs.constants.COPYFILE_EXCL); fs.rmSync(path.join(folder, stub), {force: true})
    return as
  }
  // 원본 그대로 놓은 자료의 자리. 이름만 가렸다
  #raws(work) { return (work.protect && work.raw || []).map(name => work.desk.sources[name]).filter(Boolean).map(as => this.desk(work, SOURCES, as)) }
  // 사진에서 읽은 글 끝에 붙이는 말
  #aboutPhoto(work, name) {
    if (work.photos?.[name]?.letters) return '> 교사가 이 사진은 글자만 보내기로 했다. 그림은 볼 수도 문서나 코드에 쓸 수도 없다. 그림이 있어야 하는 일이면 교사에게 사진을 다시 넣고 "그림째 보냄"으로 두어 달라고 한다.'
    const label = this.#picture(work, name)
    return `> 이 사진의 이름표는 ${label}이다.` + (/\.(png|jpe?g)$/i.test(name) ? ` 이 사진을 문서에 넣으려면 계획이나 원고의 그림 경로 자리에 ${label} 라고만 적는다. 사진 파일은 문서 도구가 넣는다.` : '')
      + (work.protect ? ' 작업 폴더에는 사진 파일이 없다.' : ` 원본은 ${SOURCES}/${name}에 있어 vision_analyze로 다시 볼 수 있다.`)
  }
  // 이번 말에 붙일 그림. 붙일 것이 없으면 null
  async #pictures(work, text) {
    const run = this.running.get(work.id), names = wanted(work, text, halted).filter(name => !run.eyed?.has(name) && fs.existsSync(this.folder(work, SOURCES, name)))
    if (!names.length) return null
    this.#step(work, '사진을 보낼 크기로 줄이는 중')
    const room = this.folder(work, '보낼 그림'), order = work.id === MAIN ? this.#given(work) : []
    const label = name => this.#picture(work, name) + (work.id === MAIN ? `(f${order.indexOf(name) + 1})` : '') // 메인 대화는 자료의 번호로 일에 넘긴다
    try {
      return await pack(names, label, async name => {
        if (run.stopped) throw Object.assign(new WorkError('일을 멈췄습니다.'), {stopped: true})
        fs.rmSync(room, {recursive: true, force: true}); fs.mkdirSync(room, {recursive: true})
        return document({do: 'show', path: this.folder(work, SOURCES, name), folder: room}, run).catch(error => { throw Object.assign(error, {stopped: run.stopped}) })
      })
    } finally { fs.rmSync(room, {recursive: true, force: true}) }
  }
  // 그림이 간 대화를 적고, 다 보내지 못했으면 교사에게 알린다.
  #looked(work, run, pictures) {
    run.eyed = new Set([...(run.eyed || []), ...pictures.sent])
    for (const name of pictures.sent) Object.assign(work.photos[name], {shown: work.session, n: work.sent})
    const told = !pictures.blocks.length || pictures.went && !run.line?.blind ? pictures.told
      : [work.eyeless || pictures.went ? '지금 쓰는 AI가 그림을 보지 못해 사진은 읽은 글자만 전했습니다. 그림을 보여 주려면 그림을 볼 수 있는 AI로 바꿔 주세요.' : '이번에는 사진의 그림을 보내지 못해 읽은 글자만 전했습니다. 조금 뒤 "사진1 다시 봐 줘"처럼 말씀해 주세요.']
    for (const text of told) work.messages.push({who: 'app', at: now(), text})
  }
  // 사진의 원본을 이름표로 일의 그림 폴더에 둔다. 이름표에는 원래 파일 이름을 넣지 않는다.
  #picture(work, name) {
    const all = work.pictures ??= {}, label = all[name] || `사진${Object.keys(all).length + 1}${path.extname(name).toLowerCase()}`, to = this.folder(work, PICTURES, label)
    if (!fs.existsSync(to)) { fs.mkdirSync(path.dirname(to), {recursive: true}); fs.copyFileSync(this.folder(work, SOURCES, name), to) }
    return all[name] = label
  }
  // 기억과 스킬은 모든 일이 함께 쓰므로 가릴 말도 모든 일에서 모은다. 순서나 중복만 달라지면 다시 검사하지 않는다.
  #hidden() {
    const all = [...this.works.values()].flatMap(w => w.hide || [])
    return [...new Set([...all, ...(this.works.get(MAIN)?.projectHide || [])])].sort()
  }
  // 다른 일에서 가린 말 중 이 글들(프로젝트 이름, 지침)에 있는 것만 이 일의 이름표에 추가한다.
  #projectWords(texts, hide) {
    const compact = texts.join('\n').replace(/[ \u00a0]/g, '')
    return hide.filter(word => compact.includes(word.replace(/[ \u00a0]/g, '')))
  }
  // 프로젝트 지침처럼 여러 일이 함께 보는 글에는 어느 일에 나온 이름이든 적혀 있을 수 있다. 그 일이 지금 어느 프로젝트에 있는지와 상관없이 모든 일이 아는 이름과 견준다.
  // 이 글만 견준다. 일의 자료까지 함께 견주면 다른 반 학생의 이름과 같은 낱말이 자료에서 가려지고, 다른 일이 이름을 배울 때마다 확인 창에서 살핀 것이 헛일이 된다.
  #everyone(work, texts) {
    return {hide: this.#projectWords(texts, this.#hidden()), known: [...this.works.values()].filter(w => w !== work && (w.protect || w.tagged)).map(w => w.id)}
  }
  // 이 글이 거쳐 온 다른 대화가 이미 아는 이름. 메인에는 모든 일의 이야기가 오고, 메인이 전한 말에는 다른 일의 이야기가 섞일 수 있다.
  // via: 이번 말이 메인이 전한 말인가. 보내기 전에 살필 때는 아직 그 말이 대화에 없어 따로 알려 준다.
  // 가리지 말라고 한 말(free)과 이름이 아니라고 답한 말(ignored)은 그 말을 한 일에서만 쓴다. 다른 일에서는 같은 글자가 학생 이름일 수 있다.
  // called: 아직 보내지 않은 말에서 @로 고른 것. 보낸 뒤에는 이 일(borrowed)에 적혀 있다. 빌린 제목과 문서에는 그 일이 자료나 명단에서 알게 된 이름이 있다.
  #known(work, via = work.messages.findLast(m => m.who === 'teacher')?.via, called = []) {
    const all = work.id === MAIN || via, lent = [...(work.borrowed || []), ...this.#lent(called)]
    const others = [...this.works.values()].filter(w => w !== work && (all || !w.pendingReview?.fresh && (w.protect || w.tagged) && (work.projectChosen && work.project && w.project === work.project || lent.includes(w.id))))
    const hide = all ? this.#hidden() : [work, ...others].flatMap(w => w.hide || [])
    if (work.project && !all) hide.push(...this.#projectWords([work.project], this.#hidden()))
    return {hide: [...new Set(hide)], free: [...new Set([...(work.free || []), ...this.#unnamed(work)])], known: others.filter(w => w.protect || w.tagged).map(w => w.id)} // 껐어도 켰을 때 알아 둔 이름은 켠 일에서 계속 가린다
  }
  // 교사가 이름이 아니라고 답한 말 가운데 자료의 이름에 있는 것. 메인의 글에는 자료의 이름이 다시 실려 이름을 한 번 더 찾는다.
  // 자료 속의 말("한결같은")에 한 답은 다시 묻지 않는 데만 쓴다. 풀어 두면 나중에 받은 명단의 이름 칸에 있는 "한결"도 나간다. 명단에 있는 이름과 같은 말도 풀지 않는다.
  #unnamed(work) {
    if (!work.ignored?.length) return []
    const {lists, words} = this.school.roster(), listed = [...lists.flatMap(l => l.people.map(p => p.name)), ...words]
    const parts = this.#given(work).flatMap(name => name.split(/[^가-힣]+/))
    return work.ignored.filter(word => parts.includes(word) && !listed.some(name => name.endsWith(word)))
  }
  // 새 일은 아직 일 번호가 없으므로 고른 프로젝트로만 같은 일들의 이름표를 찾는다.
  #reviewKnown(work, project, called) { return this.#known(work || {project, projectChosen: true}, false, called) }
  // @로 고른 일이 지워졌으면 그 일이 알던 이름을 가릴 수 없으므로 보내지 않는다.
  #here(called) { if (called.some(c => c.work && !this.works.has(c.work))) throw new WorkError('@로 고른 일이 지워졌습니다. 그 부분을 지우고 다시 보내 주세요.') }
  // @로 고른 다른 일 가운데 알아 둔 이름이 있는 것
  #lent(called) { return [...new Set(called.map(c => c.work))].filter(id => id !== MAIN && (this.works.get(id)?.protect || this.works.get(id)?.tagged)) }
  // 학교 양식과 공통 자료를 넣을 때 만든 이름표. 그 자료가 놓이는 일과 그 이야기를 하는 메인 대화에서는 살필 때와 보낼 때 모두 이 이름표가 아는 말을 종류 그대로 가린다.
  #sharedScopes(work) { return work.protect ? this.school.scopes() : [] }
  #maskOptions(work, via) {
    const options = this.#known(work, via)
    options.known.push(...this.#sharedScopes(work))
    return options
  }
  // 도구와 담당도 이 일의 이름표와 가리개 대기열을 함께 쓴다. mask는 가명을 포함한 최종 글까지 검사한다.
  // seen은 놓을 때 이미 살핀 자료나 앱의 스킬 글을 도구가 읽은 것이다. 거기서 새 이름을 또 찾으면 "원안지" 같은 말이 일 도중 이름이 되어, AI가 그 파일을 부르지 못한다.
  async #maskTool(id, texts, marked, seen, more = {hide: [], known: []}) {
    const work = this.get(id), run = this.running.get(id)
    if (this.closing || !run || run.stopped || !work.protect || !Array.isArray(texts)) throw new WorkError('이 일의 도구 요청을 처리할 수 없습니다.')
    const options = this.#maskOptions(work); options.hide.push(...more.hide); options.known = [...new Set([...options.known, ...more.known])]
    const out = await this.guard.mask(id, {...options, marked, seen, texts})
    // 여기서 돌려주는 글은 늘 새로 가린 것이다. 먼저 보낸 글과 사본은 다음 말을 보내기 전에 다시 살피고, 하던 일은 멈추지 않는다.
    if (out.added.length) { run.learned = true; if (id !== MAIN) work.remask = true } // 이어 전하는 말은 다시 살핀 뒤에 보내게 다음 말로 미룬다
    if (out.sensitive) work.messages.findLast(m => m.who === 'teacher').sensitive = true
    return texts.map((_, i) => out.texts[i])
  }
  // 수업을 바꿀 자리. 모든 교사의 시간표를 이 PC에서 견주고, 나온 교사 이름은 보호를 켠 일이면 가명으로 준다.
  async #swap(work, ask) {
    if (work.bare) throw new WorkError('적어 둔 글만 보내기로 한 예약 일이라 시간표를 보지 않는다.')
    if (!Number.isInteger(ask.period) || ask.period < 0 || ask.period > 8 || ![ask.day, ask.first, ask.last].every((day, i) => i && !day || realDay(day))) throw new WorkError('날짜는 2026-12-16처럼 달력에 있는 날로, 교시는 0부터 8까지로 준다.')
    const run = this.running.get(work.id), {text, added} = await this.school.swap(ask, work.protect ? work.id : null)
    if (added?.length) { run.learned = true; if (work.id !== MAIN) work.remask = true } // #maskTool과 같다
    return work.protect ? (await this.#maskTool(work.id, [text], true, true))[0] : text // 과목과 반 이름에도 교사가 가리라고 한 말이 있을 수 있다
  }
  async #checkPast(work, listed) {
    // 판 표시에는 이 일의 실제 이름표의 SHA-256이 있다. 판 표시가 없으면 매번 검사한다.
    const marker = this.folder(work, '이름표.json')
    let revision; try { revision = this.guard.athena && JSON.parse(fs.readFileSync(marker, 'utf8')).revision } catch {} // 없거나 깨졌다. 가리개가 이름표를 열 때 다시 만든다
    const stamp = revision && JSON.stringify([revision, listed, work.project])
    if (!stamp || this.#checked.get(work)?.stamp !== stamp) this.#checked.delete(work)
    const previous = this.#checked.get(work), records = new Map(), copies = new Map()
    const folder = this.folder(work, '보낸 것'), past = [], bare = text => text.replace(/[0-9a-f]{8}/g, id => this.works.has(id) ? ' ' : id) // 일의 번호에 이어진 숫자를 학번으로 보면 말할 때마다 대화를 새로 열게 된다
    for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
      if (!(parseInt(name, 10) > (work.checkedThrough || 0))) continue
      // 보낸 기록은 말할 때마다 하나씩 늘어난다. 살핀 뒤 크기와 시각이 그대로면 다시 읽지 않는다. 방금 바뀐 것은 같은 시각에 또 바뀔 수 있어 다음에 한 번 더 읽는다.
      const file = path.join(folder, name), {mtimeMs, ctimeMs, size} = fs.statSync(file), at = [mtimeMs, ctimeMs, size].join(), was = previous?.records.get(name)
      if (was?.at === at) { records.set(name, was); continue }
      const text = fs.readFileSync(file, 'utf8'), mark = hashOf(text)
      if (stamp) records.set(name, {at: Date.now() - Math.max(mtimeMs, ctimeMs) > 100 && at, mark})
      // 앱의 안내는 빼고 본다. 가려 달라고 한 말이 안내에 있으면("지도") 말할 때마다 대화를 새로 열게 된다.
      if (was?.mark !== mark) past.push(Object.values(guides).reduce((rest, guide) => rest.replaceAll(guide.raw, ''), bare(text)))
    }
    const placed = this.#placed(work).filter(file => {
      if (stamp) copies.set(file, hash(file))
      return !previous || previous.copies.get(file) !== copies.get(file)
    })
    let left = []
    const raws = this.#raws(work)
    if (!previous || previous.projectDirty || past.length || placed.length) {
      left = (await this.#legible(work, placed, files => this.guard.check(work.id, {project: work.project, past: past.join('\n'), ...Object.fromEntries(raws.map(file => [file, path.basename(file).replace(/_/g, ' ')]))}, files))).left
    }
    const projectDirty = left.includes('project')
    if (projectDirty) work.shareable = false
    // checkedThrough는 실제로 끊은 대화의 끝이다. 깨끗한 기록도 새 이름을 알면 다시 본다.
    if (left.includes('past')) { this.#drop(work); work.checkedThrough = work.sent; records.clear() }
    const dirty = new Set([...placed.filter((file, n) => left.includes('f' + n)), ...raws.filter(file => left.includes(file))])
    for (const file of dirty) copies.delete(file)
    if (stamp) this.#checked.set(work, {stamp, records, copies, projectDirty})
    return dirty
  }
  // 대화의 첫머리에 넣은 기억과 스킬 목록은 헤르메스가 그대로 이어 쓴다. 그 뒤로 다른 일이 알게 된 이름이 거기 있으면 새 대화로 잇는다.
  // 다른 일이 새 이름을 알았을 때와 앱을 다시 켰을 때만 살핀다. 살피는 사이 알게 된 이름은 다음에 본다.
  async #checkAired(work) {
    const mark = this.#namesMark(work)
    if (this.airedMark.get(work) === mark) return
    const texts = []
    for (let n = (work.checkedThrough || 0) + 1; work.session && n <= work.sent; n++) {
      const file = this.folder(work, '보낸 것', `${n}.json`)
      if (fs.existsSync(file)) texts.push(...(JSON.parse(fs.readFileSync(file, 'utf8')).aired || []))
    }
    const bare = await this.#nameless(work.id, texts)
    if (bare.some((text, n) => text !== texts[n])) { this.#drop(work); work.checkedThrough = work.sent }
    this.airedMark.set(work, mark)
  }
  // 다른 일의 이름표와 가릴 말이 바뀌면 달라진다.
  #namesMark(work) { return JSON.stringify([this.#hidden(), this.school.scopes(), [...this.names].filter(([id]) => id !== work.id)]) }
  // AI가 쓰다 만 파일 하나 때문에 그 일의 말이 모두 막히지 않게, 읽지 못하는 것은 files에서 빼고 다시 한다. 앱은 읽어 본 것만 놓으므로 읽지 못하는 것은 AI가 쓴 것이고, AI는 이름표의 이름만 안다.
  async #legible(work, files, act) {
    try { return await act(files) } catch (error) {
      if (error.code !== -32005) throw error
      const bad = new Set()
      for (const file of files) await this.guard.check(work.id, {}, [file]).catch(failed => { if (failed.code !== -32005) throw failed; bad.add(file) })
      if (!bad.size) throw error
      files.splice(0, files.length, ...files.filter(file => !bad.has(file)))
      return act(files)
    }
  }
  #placed(work) {
    const folders = [SOURCES, FORMS, SHARED, RESULTS, DRAFTS], raws = new Set([...this.#raws(work), ...(work.loose || []).map(f => this.desk(work, f))])
    const tools = work.documents.filter(d => isTool(d)).map(d => work.desk.files[d.name]).filter(Boolean).map(copy => this.desk(work, RESULTS, copy.name)) // 화면 도구의 코드는 가리지 않는다
    return folders.flatMap(name => fs.readdirSync(this.desk(work, name), {recursive: true}).map(f => this.desk(work, name, f)))
      .filter(f => !raws.has(f) && !tools.includes(f) && fs.statSync(f).isFile() && (MASKED.test(f) || this.guard.takes(f)))
  }
  // AI에게 말하고, 나간 글을 그대로 남긴다. 보내기 전에 막히면 남기지 않는다.
  // files는 AI가 열 수 있게 놓은 자료, used는 AI가 실제로 열거나 찾은 것이다.
  async #tell(work, {text: prompt, told}, out, options) {
    const last = work.messages.findLast(m => m.who === 'teacher')
    let file, item, kept = false // kept: 한 번 적은 뒤에 없어졌으면 그 안의 일을 교사가 지운 것이라(#unsee) 다시 적지 않는다
    const note = more => { if (file && (!kept || fs.existsSync(file))) { keep(file, JSON.stringify(Object.assign(item, more), null, 1)); kept = true } }
    if (work.protect) {
      const {mine, text} = this.hermes.soulText()
      const {left} = !told.length && !mine ? {left: []} : await this.guard.check(work.id, {...Object.fromEntries(told.map((text, n) => ['told' + n, text])), ...(mine && {soul: text})}) // 앱이 쓴 안내문은 빼고 밖에서 온 글만 본다(prompts.cjs)
      if (mine && (left.includes('soul') || !await this.hermes.safeText(text))) {
        this.#unlearn(true) // 같은 말투로 미리 열어 둔 대화도 고친 뒤에는 잇지 않는다
        throw new WorkError('저장된 말투와 태도에 가릴 말이 있어 보내지 않았습니다. 설정에서 "말투와 태도"를 고친 뒤 다시 해 주세요.', 'again')
      }
      if (left.some(key => key !== 'soul')) throw new WorkError('가리지 못한 말이 있어 보내지 않았습니다.')
    }
    // 이번에 보내는 글(text)이 교사가 직접 친 그 말일 때만 교사의 말로 적는다. 메인 대화가 시킨 말(via), 앱이 이어서 시키는 말(다른 문서 맞추기),
    // 앱이 넣어 둔 기억 정리 글은 적지 않는다. 교사가 적어 둔 예약 글은 교사의 말이다.
    const own = last && !last.via && !last.passed && last.text !== TIDY && options.text === last.text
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
    const pictures = last ? await this.#pictures(work, last.text) : null
    const changed = () => { if (work.stale || options.more && last.talk !== work.session) throw Object.assign(new WorkError('기억이나 학생 명단이 바뀌어 다시 준비합니다.', 'again'), {stale: true}) } // #fresh가 받아 다시 만든다. 이어 시키는 말(more)은 앞의 답을 받은 대화에만 보낸다
    const answer = await this.ask(work, prompt, {...options, pictures, onAgain: changed, said: own ? out.texts?.text || '' : '', passed: last?.via && !last.auto && options.text === last.text ? out.texts?.text || '' : '', onUsed: used => note({used}), onSend: (left = []) => {
      changed(); run.sending = false
      // 앱이 갑자기 꺼져 옮기지 못한 것은 지난번에 쓴 도구다.
      this.#addUsed(work, left)
      file = this.folder(work, '보낸 것', `${++work.sent}.json`)
      fs.mkdirSync(path.dirname(file), {recursive: true}); if (run.trail) Object.assign(run.trail, {n: work.sent, to: this.folder(work, TROD, `${work.sent}.json`)})
      this.running.get(work.id).added = (text, via) => note(join(item, text, via))
      run.aired = texts => note({aired: [...new Set([...(item.aired || []), ...texts])]}) // 기억과 스킬 목록에서 이름을 지워 준 글(#checkAired)
      item = {at: now(), ...(pictures?.went && {pictures: pictures.labels}), ai: work.ai || 'chatgpt'}
      const {text: guide, mark} = guideOf(work), inside = prompt.includes(guide), opened = !inside && work.guided === mark && work.told !== work.session // opened: 이 대화를 열며 안내를 따로 준 차례
      note({...(!inside && {guide: opened ? guide : ''}), text: prompt, said: out.texts?.text, files: [...placed.values()].map(({name, text, unread}) => ({name, text, unread})), count: out.count, used: []}); placed.clear()
      if (marks) { run.marks = new Set([...(run.marks || []), ...marks]); run.shared = new Set([...(run.shared || []), ...shared]) } // 보내지 않고 다시 만든 것은 세지 않는다
      const count = {...(run.marks ? tally(run.marks, this.guard.literalKind) : out.count)}
      if (last.sent) for (const [kind, n] of Object.entries(last.count || {})) count[kind] = Math.max(n, count[kind] || 0) // 다시 할 때는 이미 놓은 자료를 세지 않는다
      Object.assign(last, {sent: [...(last.sent || []), work.sent], talk: work.session, count, sharedCount: run.shared?.size, sensitive: last.sensitive || out.sensitive, local: out.local, answered: false})
      if (inside) { work.guided = mark; last.guide = true }
      if (inside || opened) work.told = work.session
      if (options.direction !== undefined) { last.direction ||= work.direction || {}; work.direction = {talk: work.session, text: options.direction} } // 말에는 그 앞의 것을 적어 두어, 고쳐서 다시 보낼 때 거기로 되돌린다(#cutFrom)
      this.save(work)
    }}).catch(error => {
      if (run.blinded) { delete work.eyeless; delete run.blinded } // 글자만 보내도 안 됐으니 그림 때문이 아니다
      else if (pictures?.went && !run.began && !run.stopped && REFUSED.test(run.line?.failed()?.reason)) {
        // 그림이 든 말이 남은 대화로는 다음 말도 거절당한다. 새 대화로 글자만 다시 보낸다(#fresh)
        work.eyeless = this.modelFor(work); run.blinded = last.resent = true; this.#renew(work)
        throw Object.assign(new WorkError('그림을 빼고 다시 준비합니다.', 'again'), {stale: true})
      }
      throw error
    })
    delete run.blinded; if (pictures) this.#looked(work, run, pictures)
    last.answered = true; this.save(work)
    return answer
  }
  // 바로 전할 말(soon)을 보낸 차례대로 하는 일에 끼워 넣는다. AI가 도구를 쓰기 시작할 때마다, 그리고 줄이 바뀔 때 부른다. 지금 넣을 수 없으면 그대로 두고 다음 도구를 기다린다.
  // 끝난 뒤에 전하기로 한 말은 앞질러 간다. 교사가 나중에 하라고 한 말이라 지금 하는 일에 덧붙인 말이 기다릴 까닭이 없다.
  // 바로 전하려 했지만 자료나 새 이름 때문에 기다리는 말(why)은 앞지르지 않는다. 뒤의 말이 그 말이나 자료를 가리킬 수 있다.
  #cutIn(id) {
    const work = this.works.get(id), list = work?.queued || [], n = list.findIndex(q => q.soon || q.why || q.held)
    if (!list[n]?.soon || list[n].held || work.paused || this.closing || this.relisting || this.cutting.has(id) || !this.running.get(id)?.line?.using) return
    this.steer(id, n, list[n].text).catch(error => { if (!error.wait) console.error(error) })
  }
  // 줄에 선 말을 지금 전할지(on) 하는 일이 끝난 뒤에 전할지 바꾼다. 지금 전하기로 고른 말은 기다리는 다른 말보다 앞에 둔다.
  hurry(id, n, text, on = true) {
    const work = this.get(id), list = work.queued || [], item = list[n]
    if (!item || (item.text ?? item) !== text || item.held) return // 그새 전해졌다
    const {soon, why, ...rest} = typeof item === 'string' ? {text: item} : item, others = list.filter((_, k) => k !== n), next = {...rest, ...(on && prompted(rest, work))}
    if (on) { const at = others.findLastIndex(q => q.soon) + 1; others.splice(at, 0, next) } else others.splice(n, 0, next)
    work.queued = others; this.save(work, work.updated); this.#cutIn(id)
  }
  // 줄 세운 말 하나를 하는 일에 지금 끼워 넣는다. 보호를 켠 일은 보내는 말과 똑같이 가리고, 나간 글도 남긴다. 전하지 못하면 줄에 까닭과 함께 되돌린다.
  // AI가 도구를 쓰는 동안에만 받는다. 답을 쓰는 중에 넣으면 헤르메스가 쓰던 답에 새 답을 이어 붙인다. 새 이름이 나온 말은 앞의 대화도 다시 살펴야 해 다음 말로 보낸다.
  // AI가 보기 전에 일을 멈춘 말은 헤르메스가 들고 있다가 다음 말과 함께 전한다. 대화를 새로 열면 지난 대화(#past)에 넣어 전한다.
  async steer(id, n, text) {
    const work = this.get(id), run = this.running.get(id), list = work.queued || [], item = list[n]
    if (!item || (item.text ?? item) !== text || item.held || item.files?.length || item.carry?.length || item.spot) throw new WorkError('이 말은 일이 끝난 뒤에 전합니다.')
    // why: 이 일이 끝나기 전에는 전할 수 없는 까닭. 없으면 다음 도구를 쓸 때 다시 해 본다
    const later = why => Object.assign(new WorkError('지금은 끼워 넣을 수 없어 이 일이 끝나면 바로 전합니다.'), {wait: true, why}), put = why => ({...(typeof item === 'string' ? {text} : item), soon: undefined, why})
    // 가리는 사이 줄이 바뀔 수 있어 자리를 다시 찾는다. 그새 빼거나 미룬 말이면 거짓이고 줄은 그대로 둔다
    const swap = (...to) => { const at = (work.queued || []).indexOf(item); if (at < 0) return false; work.queued = work.queued.toSpliced(at, 1, ...to); this.save(work); return true }
    const never = why => { if (item.soon) swap(put(why)); return later(why) }
    // 일반 전송에서만 대화를 새로 잇고 저장 검사를 동기화하며, 확인한 모습과 견준다.
    if (item.hide?.length || item.free?.length || item.ignored?.length || item.called?.length || item.view !== undefined) throw later()
    if (work.shieldNext) throw later() // 켜기로 했으면 켠 뒤에 가려서 보낸다
    if (!run?.added || run.stopped || run.steering) throw later()
    if (Boolean(item.plan) !== planOnly(work)) throw never('진행 방식이 달라') // 계획만 세우는 동안 끼워 넣은 시킬 말은 도구가 막히고, 하는 일에 끼워 넣은 계획만 세우라는 말은 막히지 않는다
    if (run.learned) throw never('일하는 중에 새 이름이 나와')
    if (this.#pointed(work)) throw never('선택한 곳을 고치는 중이라')
    if (this.#newDirection(work, this.#directionOf(work))) throw never('프로젝트 지침이 바뀌어') // 바뀐 지침은 다음 말에 함께 간다
    if (id === MAIN && ((work.ai || 'chatgpt') !== this.using() || (item.ai || this.ai) !== this.ai)) throw never('쓰는 AI가 바뀌어') // 새 AI에게 다음 말로 보낸다. 교사가 바꿨거나, 사용량이 차서 정해 둔 AI가 대신한다
    const using = () => run.line?.using || this.permits.get(id)?.length // 늘 묻기의 물음은 도구가 시작했다는 소식보다 먼저 온다
    if (!using() && !run.line?.saying) throw later() // 아직 답을 쓰지 않는다
    if (!using()) throw new WorkError('지금은 답을 쓰고 있어 이 답이 끝나면 바로 전합니다.')
    let gone = false; run.steering = true; this.cutting.add(id) // 한 번에 하나씩 전한다. 가리는 사이 일이 끝나도 뒤에 선 말이 먼저 가지 않는다
    try {
      let sent = text, out = null
      if (work.protect) {
        out = await this.guard.mask(id, {...this.#maskOptions(work, item.via), marked: false, texts: {text}}); sent = out.texts.text
        if (out.added.length) { run.learned = true; if (id !== MAIN) work.remask = true; throw later('처음 나온 이름이 있어') }
        if ((await this.guard.check(id, {prompt: sent})).left.includes('prompt')) throw new WorkError('가리지 못한 말이 있어 보내지 않았습니다.')
      }
      if (run.learned || work.stale) throw later('가릴 이름이 바뀌어') // 가리는 사이 명단이나 기억이 바뀌었으면 바뀐 것으로 다음에 전한다
      if (run.stopped || work.paused || this.running.get(id) !== run || !using()) throw later()
      if (!(gone = swap())) throw later() // 가리는 데 오래 걸릴 수 있어 줄에서는 이제야 뺀다. 그사이 앱이 꺼져도 말이 남는다
      run.steered = true; run.added(sent, Boolean(item.via)) // 보내기 전에 적는다. 보내다 끊겨도 나갔을 수 있다
      await run.line.steer(`(${item.via ? '메인 대화가' : '교사가'} 일하는 중에 덧붙인 말)\n${sent}`, item.via ? '' : sent)
      const last = work.messages.findLast(m => m.who === 'teacher'), count = {...last.count}
      for (const [kind, k] of Object.entries(out?.count || {})) count[kind] = (count[kind] || 0) + k
      Object.assign(join(last, text, Boolean(item.via)), {count, sensitive: last.sensitive || Boolean(out?.sensitive)}); this.save(work)
    } catch (error) {
      if (error.wait) { if (error.why) swap(put(error.why)); throw error }
      if (!(error instanceof WorkError)) console.error(error)
      if (!gone && !swap()) return // 그새 뺐거나, 멈춘 일의 말이라 끝난 뒤에 전할 말로 돌아갔다
      work.queued = [{...(typeof item === 'string' ? {text} : item), held: error instanceof WorkError ? error.message : '전하지 못했습니다.'}, ...(work.queued || [])]; this.save(work); this.emit('held', work)
    } finally { run.steering = false; this.cutting.delete(id); this.#arrived(work); setImmediate(() => this.running.has(id) ? this.#cutIn(id) : this.#next(work)) }
  }
  // 한글 등에서 저장한 최신 판만 확인한다. 이미 확인한 판은 다시 첨부하지 않는다.
  #edited(work) {
    if (!work?.protect) return []
    return work.documents.flatMap(doc => {
      const version = doc.versions.at(-1)
      return !version.localRoster && MASKED.test(doc.name) && !isTool(doc) && needsReview(version)
        ? [{name: doc.name, version, path: this.folder(work, VERSIONS, version.file)}] : []
    })
  }
  // 보내기 전에 교사의 글, 새 자료와 고친 판을 이 PC에서만 가려 본다. 이름표는 확정하지 않는다.
  // hide는 더 가릴 말, free는 가리지 말 말. 돌려주는 seal은 교사가 본 것 그대로 보내는지 견주는 값이다.
  async check({id = null, project = '', agent = '', text = '', files = [], protect = true, hide = [], free = [], ignored = [], called = [], materials = false, looked = false, at = ''}, kit = false) { // at: 확인 창의 이름. 일마다 하나씩 함께 떠 있을 수 있다
    const work = id ? this.get(id) : null
    if (work?.turned || this.seating.has(id) || this.reaping.has(id)) await this.#reseat(work) // 보호를 막 켰으면 이름표를 다 만든 뒤에 살핀다. 아니면 쉬지 않고 checks에 올려, 겹친 창이 알고 기다리게 한다
    if (work ? !work.protect : !protect) throw new WorkError('보호를 끈 일은 가리지 않고 그대로 보내므로 미리 살필 것이 없습니다.')
    this.#readable(files, true, !materials)
    if (work && !this.running.has(id)) this.absorb(work)
    // 하는 중인 일에 줄 세울 글이다. 그 일의 이름표에는 아직 확정하지 않은 초안이 있을 수 있어 빌려만 보고, 고친 문서는 전할 때(#next) 본다.
    const aside = Boolean(work && this.running.has(id))
    const edited = aside ? [] : this.#edited(work)
    this.uncheck(at) // 다시 살피면 그 창에서 앞서 본 것은 쓰지 않는다
    if (this.closing) throw new WorkError('앱을 끝내는 중입니다.')
    const turn = {}
    const options = {id, project, agent, text, files, hide, free, called, materials}
    const seal = this.#seal(options, edited, []) // 읽는 동안 AI나 명단이 바뀌면 답을 버린다
    const room = fs.mkdtempSync(path.join(this.root, '.확인-')), list = [], scanned = [], read = [], settings = new Map(), configs = [], bad = new Map(), raws = new Map() // bad: 읽지 못한 파일과 까닭. raws: 가리지 못해 원본 그대로 갈 파일의 차례와 까닭
    // 새 일에 넣을 자료면 미리 열어 둔 자리에서 가려 본다. 보내면 그 대화를 바로 이어 쓴다. 자리는 남겨야 하므로 창을 닫아도 폴더째 지우지 않고 초안만 버린다.
    // 글만 있는 말은 초안을 치우고 보내므로(approve) 빌리지 않아도 이어받고, 학교 양식과 공통 자료에는 빌려주지 않는다.
    // 닫은 창이 아직 그 자리에서 가려 보고 있으면 빌리지 않는다. 가리개는 자리마다 초안을 하나만 둬, 늦게 끝난 쪽이 이 창의 초안을 지운다.
    const lent = !id && !kit && files.length && (materials || text.trim()) && !this.lent && this.spare && this.lending !== this.spare.work.id ? this.spare.work.id : null
    if (lent) { this.lending = lent; this.lent = {at, id: lent} }
    const scope = id && !aside ? id : lent || newId(), fresh = scope !== id && !lent
    for (const [other, old] of this.checks) if (old.scope === scope) this.uncheck(other)
    turn.scope = scope
    this.checks.set(at, turn)
    // 읽지 못하는 자료는 이름만 가리려고 빈 글 파일을 대신 세운다. 학교 양식과 공통 자료는 모든 일에 놓이므로 받지 않는다
    const give = (n, why = `${path.basename(files[n])}: ${SHELF.test(files[n]) ? '파일이 망가졌거나 암호가 걸려 넣지 않았습니다. 열리는지 확인하고 다시 저장한 뒤 넣어 주세요.' : '아테나가 읽지 못하는 형식이라 넣지 않았습니다.'}`) => { if (!materials) return void bad.set(files[n], why); raws.set(n, why); list[n] = {...this.#stub(path.join(room, String(n)), this.#nameOf(files[n])), folder: path.join(room, '가린 자료')} }
    try {
      for (const [n, from] of files.entries()) {
        // 원본을 한 번 떠 놓고 그 사본만 읽는다. 살피는 사이 원본이 바뀌어도 교사가 본 것과 지문을 뜬 것이 같은 내용이다.
        const file = path.join(room, `원본${n}`, this.#nameOf(from))
        try { fs.mkdirSync(path.dirname(file)); fs.copyFileSync(from, file); read.push(hash(file)) } catch (error) { bad.set(from, `${path.basename(from)}: ${error.code === 'ENOENT' ? '그 자리에 파일이 없습니다. USB를 뺐으면 다시 꽂고 다시 넣어 주세요.' : reason(error, '읽지 못해 넣지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.')}`); continue }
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
          list[n] = {path: file + '.txt', name: path.basename(file) + '.txt', folder: path.join(room, '가린 자료')}
          continue
        }
        if (unmasked(file) === '형식') { give(n); continue }
        let made
        try { made = placedAs(path.basename(file)) !== path.basename(file) && await this.#plain(file, path.join(room, String(n))) } catch (error) {
          if (error.broken && !PHOTO.test(file)) give(n, error.message) // 읽지 못한 사진은 원본을 놓지 않는다. 그림째 보내는 길은 따로 있고, 글자만 보내기로 했을 수 있다
          else { console.error(error); bad.set(from, unread(from)) } // 디스크나 엔진의 탓이면 원본째 보내지 않고 뺀다
          continue
        }
        if (made && fs.readFileSync(made, 'utf8').startsWith(SCANNED)) scanned.push(path.basename(file))
        list[n] = {path: made || file, name: placedAs(path.basename(file)), folder: path.join(room, '가린 자료')}
      }
      const refuse = () => { if (bad.size) throw Object.assign(new WorkError([...bad.values()].join('\n')), {bad: [...bad.keys()]}) }
      refuse()
      for (const doc of edited) list.push({path: doc.path, name: doc.name, folder: path.join(room, '고친 문서')})
      const selected = work ? work.project : this.#selectedProject(project)
      const known = this.#reviewKnown(work, selected, called)
      if (turn !== this.checks.get(at)) { this.#discard({room, scope, drop: fresh}); return {gone: true} } // 자료를 읽는 사이 닫은 창이다. 가려 보면 새로 연 창의 초안이 지워진다
      const words = {hide: [...known.hide, ...hide], free: [...known.free, ...free], known: [...known.known, ...(aside ? [id] : []), ...this.#sharedScopes(work || {protect: true})]}
      const attempt = (texts, files) => this.guard.mask(scope, {marked: false, draft: true, texts, files, ...words})
      const texts = materials ? {} : {text, ...(configs.length && {label: JSON.stringify(configs)})}
      const out = await attempt(texts, list).catch(async error => {
        // 가리개는 어느 파일인지 말하지 않는다. 먼저 하나씩 열어 보아 정말 읽을 수 없는 것만 원본 그대로 두고, 모두 열리면 하나씩 가려 보아 다 가리지 못하는 것을 뺀다.
        if (kit || ![-32004, -32005, -32008, -32009].includes(error.code)) throw error
        const rest = [...files.keys()].filter(n => !raws.has(n)), failed = []
        for (const n of rest) await document({do: 'shown', files: [list[n].path]}).catch(cause => {
          if (cause.broken) give(n, `${path.basename(files[n])}: 파일을 열지 못해 넣지 않았습니다. 암호가 걸렸거나 망가졌는지 확인해 주세요.`)
          else bad.set(files[n], unread(files[n]))
          failed.push(n)
        })
        if (materials && !failed.length) {
          for (const n of rest) await attempt({}, [list[n]]).catch(cause => {
            if (!cause.guard || ![-32004, -32005, -32008, -32009].includes(cause.code)) throw cause
            bad.set(files[n], [-32004, -32005].includes(cause.code) ? `${path.basename(files[n])}: 이름과 개인정보를 다 가리지 못해 넣지 않았습니다.` : unread(files[n])); failed.push(cause.code)
          })
          if (failed.length === rest.length && failed.every(code => code < -32005)) throw error // 파일이 아니라 가리개가 멎은 것이다. 다시 살피게 한다
        }
        const found = failed.length
        refuse()
        if (!found) throw error
        return attempt(texts, list)
      })
      if (turn !== this.checks.get(at) || seal !== this.#seal(options, edited, [])) { this.#discard({room, scope, draft: out.draft, drop: fresh}); return {gone: true} } // 그 창의 초안을 남기지 않는다
      for (const [n, file] of kit ? [] : files.entries()) if (/\.docx$/i.test(file)) { const {unread} = await document({do: 'unread', path: file}).catch(() => ({unread: []})); if (unread.length) out.files[n].unread = unread } // 글로 읽어 보이지만 원본의 사본도 간다(#words)
      const {pairs} = out // 가리개가 초안을 미리 보며 준 짝
      if (configs.length) out.files.push(...JSON.parse(out.texts.label).map(text => ({text}))) // 설정은 양식 뒤에 온다(pendingKit)
      for (const [n, values] of settings) {
        const file = out.files[n], masked = new Map(pairs.map(p => [p.real, p.sent || p.fake]))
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
        copies: materials && !edited.length && !files.some(f => PHOTO.test(f)) && out.files, sensitive: out.sensitive,
        files: read, edited: edited.map(d => d.version.file), raw: [...raws.keys()], words: kit && pairs.filter(p => p.kind !== this.guard.literalKind).map(p => p.real), inputs: list.map(f => f.path), refused: out.refused, fresh: !id, drop: fresh,
        found: shown.filter(p => PEOPLE.test(p.fake) && !hide.includes(p.real)).length}) // 교사가 적어 더 가린 말은 자동으로 찾은 것이 아니다
      const raw = [...raws.keys()].map(n => ({file: files[n], what: '형식'}))
      return {seal: stamp, ai: this.nameOf(this.#aiOf(id, agent)), text: out.texts.text || '', files: out.files.map((f, n) => raws.has(n) ? {...f, name: f.name.slice(0, -4), text: RAW, raw: true} : f), ...(raw.length && {raw}), questions, remaining,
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
  #aiOf(id, agent) { return id && id !== MAIN ? this.works.get(id)?.ai || 'chatgpt' : this.#aiFor(id ? '' : agent) } // 이 말을 받을 AI. 확인 창에 이름을 보인 그 AI에게만 보낸다
  #seal({id = null, project, agent, text, files, hide = [], free = [], called = [], materials}, edited, hashes = files.map(f => hash(f))) {
    const work = id && this.works.get(id)
    const selected = work ? work.project : this.#selectedProject(project)
    const context = (selected || this.#lent(called).length) && this.#reviewKnown(work, selected, called)
    return hashOf(JSON.stringify([id, selected, context, this.#aiOf(id, agent), materials ? null : [text], files, hashes, edited.map(d => [d.name, d.version.n, d.version.hash]),
      hide, free, this.school.rosterMark(), work?.hide || [], work?.free || [], this.school.scopes()]))
  }
  // 새로 넣은 자료나 밖에서 고친 결과 문서가 있으면 그 자리에서 미리 살핀다.
  toSee({id = null, files = []}) {
    const work = id ? this.get(id) : null
    if (work && !this.running.has(id)) this.absorb(work)
    return Boolean(files?.length || work && !this.running.has(id) && this.#edited(work).length)
  }
  async underline({id = null, project = '', text, hide = [], free = [], called = [], at, protect = true}) {
    const work = id && this.get(id)
    if (this.closing || !protect || work && !work.protect) return {spans: []}
    if (this.relisting || this.checks.size > this.checked.size) return {busy: true}
    const selected = work ? work.project : this.#selectedProject(project)
    const known = this.#reviewKnown(work, selected, called)
    const checked = this.checked.get(at)
    const seen = checked?.project === selected ? checked : null
    return this.guard.underline({id, text, hide: [...known.hide, ...hide], free: [...known.free, ...free],
      known: [...known.known, ...this.#sharedScopes(work || {protect: true})], at: seen?.scope, draft: seen?.draft})
  }
  plain({id = null, files = [], protect = true, hide = [], free = [], ignored = []}) {
    if (id === MAIN) this.dawn(true)
    if (id ? !this.get(id).protect : !protect) return {}
    if (this.toSee({id, files})) throw new WorkError('함께 보낼 문서가 있습니다. 보낼 내용을 다시 확인해 주세요.')
    return {hide: words(hide), free: words(free, true), ignored: words(ignored, true), checked: true}
  }
  // 확인 창에서 본 것은 본 그대로일 때만 받는다. 글은 초안을 치우고 보낼 때 같은 이름표로 다시 가린다.
  approve({id = null, project = '', agent = '', text, files = [], protect = true, hide = [], free = [], ignored = [], called = [], materials = false, seal, unsure = {}, at = ''}, shared = false) {
    const work = id ? this.get(id) : null
    if (work ? !work.protect : !protect) return {}
    if (!seal) throw new WorkError('보낼 내용을 다시 확인해 주세요.')
    let now
    if (work && !this.running.has(id)) this.absorb(work)
    const seen = this.checked.get(at)
    try { now = this.#seal({id, project, agent, text, files, hide, free, called, materials}, work && this.running.has(id) ? [] : this.#edited(work)) } catch { this.uncheck(at); throw new WorkError('자료를 읽지 못해 보내지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.') }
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
      const made = seen.inputs[0], name = named(file)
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
      const sending = () => this.halting > 0 || [...this.running].some(([id, run]) => this.get(id).protect && (this.get(id).pendingReview || !run.stopped && (run.sending || run.steering || run.replying))) // 확정하는 중이면 멈췄어도 그 말의 풀어 둔 말이 적힐 때까지 기다린다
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
    if (work.id !== MAIN && seen.copies && taken.length && taken.every((name, n) => (seen.raw.includes(n) ? name + '.txt' : placedAs(name)) === path.basename(seen.inputs[n]))) {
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
      delete work.dated?.[name]; delete work.photos?.[name]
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
    return pairs.filter(p => p.kind !== this.guard.literalKind && (p.fake.startsWith('[') ? all.includes(p.fake) : new RegExp(`(?<![A-Z])${p.fake}(?![A-Z])`).test(all))).map(({real, fake, sent}) => ({real, fake: sent || fake, ...(work.free?.includes(real) && {free: true})})) // free: 이 일에서 풀어 지금은 가리지 않는 말
  }
  // 일한 과정을 차례대로. sent가 없으면 지금 하는 일의 것이다. 적어 두기 전의 일은 쓴 도구의 기록에서 만든다(도중에 한 말은 없다). 원래 이름은 여기서만 채운다.
  async steps(id, sent) {
    const work = this.get(id), run = this.running.get(id), read = file => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8'))
    const all = steps.short([].concat(sent ?? work.messages.findLast(m => m.who === 'teacher')?.sent ?? []).map(Number).flatMap(n => run?.trail?.n === n ? run.trail.read()
      : read(this.folder(work, TROD, `${n}.json`)) || (read(this.folder(work, '보낸 것', `${n}.json`)).used || []).filter(u => !u.after).map(steps.row).filter(Boolean)))
    const texts = Object.fromEntries(all.flatMap((r, k) => Object.entries({said: r.said, head: !r.said && !r.cut && steps.head(r, status), code: r.code, tail: r.tail}).filter(([, text]) => text).map(([key, text]) => [`${k}/${key}`, text])))
    const shown = Object.keys(texts).length ? (await this.guard.restore(work.protect || work.tagged ? work.id : null, texts, [])).texts : {} // 보호를 끈 뒤에도 켜 두었을 때 한 과정에는 가린 이름이 있다
    return all.map(({on, bad, cut}, k) => cut ? {cut} : ({...Object.fromEntries(['said', 'head', 'code', 'tail'].filter(key => `${k}/${key}` in shown).map(key => [key, shown[`${k}/${key}`]])), ...(on && {on}), ...(bad && {bad})}))
  }
  // 스킬과 도구 안내도 가린 내용이 있으면 보여 준다.
  sentItem(id, n) {
    const file = this.folder(this.get(id), '보낸 것', `${Number(n)}.json`)
    if (!fs.existsSync(file)) throw new WorkError('보낸 기록을 찾지 못했습니다.')
    const item = JSON.parse(fs.readFileSync(file, 'utf8'))
    return {...item, ...(item.ai && {to: this.nameOf(item.ai)}), used: (item.used || []).filter(u => u.masked || !/^(skills?_(list|view)|tool_(search|describe))$/.test(u.name)).map(u => ({...u, label: status(u.name) + (u.after ? ' (답한 뒤에)' : '')}))}
  }
  async #restoreTexts(work, texts, files = []) {
    return this.guard.restore((work.turned ? !work.protect : work.protect) ? work.id : null, texts, files) // 보호를 막 바꿨으면 AI 폴더는 아직 앞의 상태다
  }
  // AI가 만들거나 고친 문서에 실명을 채워 새 판으로 올린다.
  async #collect(work, note) {
    // 지난번 결과, 이번 결과, 중단 시 복구까지 한 차례에 모은 판을 함께 알린다.
    const collected = this.running.get(work.id)?.collected || {changed: [], unknown: new Set(), skipped: new Set()}
    const folder = this.desk(work, RESULTS), {changed, unknown} = collected
    if (!fs.existsSync(folder)) return collected
    this.absorb(work)
    // 형식과 상관없이 모두 거둔다. 거두지 못한 것은 한 번 알린다. 도구는 맨 뒤에 거둔다. 같은 때 만든 엑셀을 읽겠다고 적었으면 그 엑셀이 먼저 올라가 있어야 이을 수 있다
    // 이미 아는 사본을 먼저 거둔다. 같은 문서를 새 이름으로도 만들었으면 앞 사본의 고침이 앞 판으로 남고, 그 뒤에 앞 사본을 치운다
    // 다른 PC에서 가져온 뒤 다른 이름으로 놓아 주었던 도구나 이름을 더 가린 문서를 AI가 원래 이름으로 다시 만들었으면 앞의 사본은 치운다. 남기면 새것으로 거두어진다. 폴더는 묶은 zip과 따로 두고 이어 고치는 것이라 치우지 않는다
    const clear = (title, name) => { const prior = work.desk.files[title]; if (prior && !prior.folder && !same(prior.name, name)) fs.rmSync(this.desk(work, RESULTS, prior.name), {force: true}) }
    const placed = name => Object.values(work.desk.files).some(copy => same(copy.name, name))
    for (const [name] of fs.readdirSync(folder).map(name => [name, TOOL.test(name), !placed(name)]).sort((a, b) => a[1] - b[1] || a[2] - b[2] || (a[0] < b[0] ? -1 : 1))) {
      if (!fs.existsSync(path.join(folder, name))) continue
      const file = path.join(folder, name), bundled = fs.statSync(file).isDirectory() // 폴더째 만든 것은 zip 하나로 묶어 거둔다
      if (/^[~.]|^__pycache__$/.test(name) || bundled && !inside(file).length) continue
      const data = bundled ? null : fs.readFileSync(file), digest = bundled ? folderMark(file) : hashOf(data)
      const known = Object.entries(work.desk.files).find(([, copy]) => same(copy.name, name))
      if (known?.[1].made === digest || work.desk.skipped?.[name] === digest) continue
      const tool = !bundled && TOOL.test(name) && toolMeta(data.toString('utf8'))
      const restored = await this.#restoreTexts(work, {name: known?.[0] ?? name})
      const title = known?.[0] ?? safe(restored.texts.name) + (bundled ? '.zip' : '')
      const skip = () => { (work.desk.skipped ??= {})[name] = digest; this.save(work); collected.skipped.add(title) }
      if (data && !whole(name, data)) { skip(); continue }
      let doc = work.documents.find(d => same(d.name, title))
      // 연동 요청은 앞에서 짚은 문서를 다시 발행하지 않는다. 작업 사본도 다음 전송 때 다시 맞춘다.
      if (doc && doc === this.running.get(work.id)?.linked?.doc) {
        if (known) {
          known[1].sent = null
          known[1].made = digest
          work.messages.push({who: 'app', at: now(), text: `앞에서 이미 고친 "${doc.name}"의 추가 변경은 건너뛰었습니다.`})
        }
        continue
      }
      const latest = doc?.versions.at(-1)
      // AI가 일하는 사이 교사가 한글에서 저장했거나 같은 이름의 파일을 두었으면 교사 것을 남기고, AI 것은 다른 이름으로 올린다.
      // 이름을 더 가려 사본의 이름이 바뀐 뒤("3반 17번"이 [학번자리2]로) AI가 처음 쓴 이름으로 다시 만든 것도 그 문서의 다음 판이다
      const twin = !bundled && !work.desk.files[title]?.folder && work.desk.files[title]
      const was = doc, there = this.folder(work, RESULTS, title), taken = !tool && (doc ? (doc.pending || latest).hash !== (known?.[1] || twin)?.sent : fs.existsSync(there) && !this.#halved(there))
      if (taken) {
        const {name: stem, ext} = path.parse(title)
        let other
        for (let n = 1; ; n++) { other = `${stem} (아테나 ${n})${ext}`; if (!work.documents.some(d => same(d.name, other)) && !fs.existsSync(this.folder(work, RESULTS, other))) break }
        if (work.grades?.[doc.name]) work.grades = {...work.grades, [other]: work.grades[doc.name]} // 정한 점수도 따라간다
        doc = {name: other, versions: []}
      }
      const fresh = !doc || !doc.versions.length
      doc ??= {name: title, versions: []}
      if (tool && restored.texts.name !== name) doc.named = true // 이름에 실명을 되돌려 넣은 도구. 파일로 저장할 때 알린다(webtool.cjs)
      if (fresh && !tool) { const from = this.copied(work, name); if (from) doc.from = from }
      const made = this.#nextFile(work, doc)
      fs.mkdirSync(path.dirname(this.folder(work, VERSIONS, made.file)), {recursive: true})
      const target = this.folder(work, VERSIONS, made.file)
      let body = []
      try {
        if (bundled) body = await this.#bundle(work, file, target)
        else if (tool) fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL) // 도구의 코드에는 실명을 되돌려 넣지 않는다
        else body = await this.#fill(work, [{path: file, target}])
      } catch (error) {
        if (error.code !== -32005) throw error // 가리개가 읽지 못한 파일 하나 때문에 다른 결과까지 놓치지 않는다
        fs.rmSync(target, {force: true}); skip(); continue
      }
      if (bundled && hash(target) === known?.[1].sent) { fs.rmSync(target, {force: true}); known[1].made = digest; this.save(work); continue } // AI 폴더의 사본에서 이름만 더 가려진 것이라 묶으면 같다
      // 놓은 뒤 적기 전에 꺼졌던 결과다. 딴 이름으로 또 올리지 않고 놓인 것을 그대로 쓴다.
      if (taken && !bundled && !was?.pending && undated(target) === undated(was ? this.folder(work, VERSIONS, latest.file) : there)) {
        if (was) {
          fs.rmSync(target, {force: true}); Object.assign(latest, {ai: true, note}); delete latest.reviewed
          clear(title, name)
          work.desk.files[title] = {name, sent: latest.hash, made: digest}; this.save(work); changed.push({name: was.name, version: latest.n}); for (const mark of body) unknown.add(mark)
          continue
        }
        doc.name = title; fs.copyFileSync(there, target)
      }
      const kept = known ? inFilename(work, doc, latest) : []
      const left = [...new Set([...restored.unknown, ...kept, ...body])]
      const meta = {}
      if (bundled) { meta.made = made.file + ' 폴더'; fs.cpSync(file, this.folder(work, VERSIONS, meta.made), {recursive: true}) }
      if (/\.xlsx$/i.test(doc.name)) {
        const path = this.folder(work, VERSIONS, made.file)
        // 분류에 실패해도 만든 파일은 보존한다. 사본과 내보내기는 판을 다시 읽어 확인해야 한다.
        try {
          const drafts = latest?.setuk === true ? {} : await document({do: 'setuk', path})
          meta.setuk = latest?.setuk || draftKind(drafts)
          if (drafts.grade) { // AI가 본 사본, 보낸 때처럼 가린 말과 견주어 줄의 자리만 받고, 답안의 지문으로 적는다. 판이 바뀌어도 그 답안이면 알린다
            let said = work.messages.filter(m => m.who === 'teacher').map(m => m.text).join('\n')
            if (work.protect) said += '\n' + (await this.guard.mask(work.id, {...this.#maskOptions(work), texts: {said}, seen: true})).texts.said
            const {astray} = await document({do: 'astray', path: file, given: this.desk(work, SOURCES), said})
            meta.astray = drafts.grade.rows.filter(row => astray.includes(row.spot)).map(row => hashOf(row['답안']))
          }
        }
        catch { /* 미분류 */ }
      }
      const notice = this.#publish(work, doc, made, {note, hold: true, ...meta, ...(left.length && {unknown: left}), ...(tool && {about: tool.about, uses: await this.#uses(work, tool.uses)})})
      if (notice) work.messages.push({who: 'app', at: now(), text: notice})
      if (taken && doc.name !== title) work.messages.push({who: 'app', at: now(), warn: true, text: `그사이 고치신 "${title}" 문서가 있어, 아테나가 만든 것은 "${doc.name}"로 따로 두었습니다.`})
      for (const mark of left) unknown.add(mark)
      if (fresh) { work.documents.push(doc); this.emit('count', `made_${path.extname(doc.name).slice(1).toLowerCase()}`) }
      if (known && known[0] !== doc.name) delete work.desk.files[known[0]]
      let as = name
      if (known && known[0] !== doc.name && !bundled && !work.protect) try { fs.renameSync(file, this.desk(work, RESULTS, doc.name)); as = doc.name } catch (error) { console.error(error) } // AI가 보는 이름도 같아야 "계획.hwpx 고쳐 줘"가 교사의 계획.hwpx를 고친다
      clear(doc.name, as)
      work.desk.files[doc.name] = {name: as, sent: (doc.pending || doc.versions.at(-1)).hash, made: digest, ...(bundled && {folder: true})}
      this.save(work)
      changed.push({name: doc.name, version: made.n})
    }
    return collected
  }
  // AI가 만든 파일을 교사에게 줄 자리에 둔다. 가명을 되돌리지 못하는 형식은 그대로 두고, 글로 남은 표시를 찾아 알린다.
  async #fill(work, files) {
    const text = files.filter(f => MASKED.test(f.path)), {unknown} = text.length ? await this.#restoreTexts(work, {}, text) : {unknown: []}
    for (const {path: from, target} of files.filter(f => !text.includes(f))) {
      fs.copyFileSync(from, target, fs.constants.COPYFILE_EXCL)
      if (work.protect && !MEDIA.test(from)) unknown.push(...[...fs.readFileSync(from, 'utf8').matchAll(placeholder)].filter(m => this.guard.kinds.has(m[1])).map(m => m[0]))
    }
    for (const {target} of files) forExcel(target)
    return unknown
  }
  // 폴더째 만든 프로그램 등은 안의 파일마다 이름을 채워 zip 하나로 묶는다. 묶음은 파일 하나라 판, 저장, 되돌리기가 다른 결과와 같다.
  async #bundle(work, from, target) {
    const room = fs.mkdtempSync(path.join(path.dirname(target), '.묶음-')), names = inside(from)
    try {
      const {texts, unknown} = await this.#restoreTexts(work, Object.fromEntries(names.map((name, n) => [n, name.split('/').join('\n')])))
      const placed = new Set()
      const files = names.map((name, n) => {
        const target = path.join(room, ...texts[n].split('\n').map(safe)), {dir, name: stem, ext} = path.parse(target)
        let free = target
        for (let k = 2; placed.has(free.normalize().toLowerCase()); k++) free = path.join(dir, `${stem} (${k})${ext}`) // 이름을 다듬으면 같아지는 파일이 있다
        placed.add(free.normalize().toLowerCase())
        return {path: path.join(from, name), target: free}
      })
      for (const {target} of files) fs.mkdirSync(path.dirname(target), {recursive: true})
      const left = await this.#fill(work, files)
      await document({do: 'bundle', folder: room, target}, this.running.get(work.id))
      return [...unknown, ...left]
    } finally { fs.rmSync(room, {recursive: true, force: true}) }
  }

  // AI 폴더의 결과 문서 as가 받은 문서의 사본에서 시작했으면 그 받은 문서의 이름. 받은 문서를 고치는 길은 사본을 만드는 이 세 도구뿐이라, 쓴 도구의 기록으로 안다.
  copied(work, as) {
    const file = this.folder(work, '보낸 것', `${work.sent}.json`), base = at => String(at || '').split(/[/\\]/).at(-1), draft = at => /작업[/\\]/.test(at)
    for (const {name, args, result: told} of (fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).used || []).reverse()) {
      let result = told?.result ?? told
      try { result = JSON.parse(result) } catch {} // 진짜 엔진은 도구의 답을 JSON 글로 적는다. 글로 답하는 도구는 그대로 둔다
      const given = args?.arguments || args, tool = /(form_copy|copy_document|renew_document)$/.exec(name === 'tool_call' ? args?.name : name)?.[1], source = given?.form || given?.source_filename || given?.source_file
      if (!tool || !JSON.stringify(result ?? '').includes(as) || draft(given.destination_filename) || ![given.name, given.destination_filename, ...(tool === 'renew_document' ? Object.values(result?.파일 || {}) : [])].some(at => same(base(at), as))) continue
      return /[/\\]/.test(source) && !/자료[/\\][^/\\]+$/.test(source) ? undefined : Object.entries(work.desk.sources).find(([, placed]) => same(placed, base(source)))?.[0].replace(ORIGINAL, '')
    }
  }

  // 도구가 읽겠다고 적은 자료(AI 폴더의 이름)를 교사의 일 폴더에 있는 진짜 파일로 잇는다. 다리(toolRows)는 여기 적힌 것만 읽는다.
  // 엑셀의 시트 이름도 가려져 나갔을 수 있어 원래 이름으로 되돌린다. 시트 이름에는 대괄호를 쓸 수 없어 〔학생1〕로 적혀 있다.
  async #uses(work, uses) {
    const sheets = Object.fromEntries(uses.slice(0, 8).map((use, k) => [k, String(use.sheet || '').replaceAll('〔', '[').replaceAll('〕', ']')]).filter(([, sheet]) => sheet)), real = Object.keys(sheets).length ? (await this.#restoreTexts(work, sheets)).texts : {}
    return uses.slice(0, 8).map((use, k) => {
      const [at, ...rest] = use.file.split('/'), as = rest.join('/')
      const name = at === SOURCES ? Object.entries(work.desk.sources).find(([, placed]) => same(placed, as))?.[0] : at === RESULTS ? Object.entries(work.desk.files).find(([, copy]) => same(copy.name, as))?.[0] : null
      return name && /\.(xlsx|csv)$/i.test(placedAs(name)) ? {at, name, sheet: (real[k] || '').replaceAll('[', '〔').replaceAll(']', '〕')} : null
    })
  }
  // 화면 도구의 코드와, 그 도구에 연결된 자료의 실제 값. 값은 도구 창에만 건네고 AI 대화나 기록에 남기지 않는다.
  tool(id, name, n) {
    const work = this.get(id), doc = this.#doc(work, name), version = doc.versions.find(v => v.n === n) || doc.versions.at(-1)
    if (!isTool(doc, version)) throw new WorkError('도구가 아닙니다.')
    const html = fs.readFileSync(this.folder(work, VERSIONS, version.file), 'utf8')
    return {name: doc.name, version: version.n, savable: !work.protect || !version.uses?.length, html: work.protect ? webtool.sealed(html) : html} // 보호를 켠 일의 도구는 인터넷 표시를 떼고 준다. 내 페이지에 두는 사본도 여기서 나간다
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
      return {...tool, id: alive ? kept.key.work : null, page, online: webtool.online(tool.html), savable: alive ? tool.savable : !toolMeta(tool.html)?.uses.length, store: school.pageStore(page)}
    }
    const tool = this.tool(id, name, version), own = school.pageIdOf('tool', {work: id, name: tool.name})
    if (school.pageOf('tool', {work: id, name: tool.name}) && tool.version === this.#doc(this.get(id), tool.name).versions.at(-1).n) school.keepPageCode(own, tool.html) // 붙인 페이지의 사본도 말로 고친 최신 버전으로
    return {...tool, id, page: own, online: webtool.online(tool.html), store: school.pageStore(own)}
  }
  toolOnline(source) { return Boolean(source) && !(source.id && this.works.get(source.id)?.protect) } // 인터넷을 켜 둔 도구를 띄운 사이에도 지금 보호를 켰는지 본다
  #hasTool(id, name) { return Boolean(this.works.get(id)?.documents.some(d => d.name === name && isTool(d))) }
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
    for (const d of work?.documents.filter(d => isTool(d)) || []) {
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
    if (!this.works.has(id)) throw new WorkError('이 도구를 만든 일을 지워서 자료를 읽을 수 없습니다.')
    const work = this.get(id), doc = this.#doc(work, name), use = doc.versions.find(v => v.n === n)?.uses?.[k]
    if (!isTool(doc, doc.versions.find(v => v.n === n)) || !use || path.basename(String(use.name)) !== use.name || !/\.(xlsx|csv)$/i.test(placedAs(use.name))) throw new WorkError('이 도구에 연결되지 않은 자료입니다.') // 가져온 기록이 고쳐져 있어도 일의 폴더 밖은 읽지 않는다
    const file = use.at === SOURCES ? this.folder(work, SOURCES, use.name) : this.folder(work, VERSIONS, this.#doc(work, use.name).versions.at(-1).file)
    if (!fs.existsSync(file)) throw new WorkError('자료를 찾지 못했습니다.')
    const room = placedAs(use.name) === use.name ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'athena-')) // 옛 엑셀은 AI가 본 것처럼 옮겨 읽는다
    let out
    try { out = await document({do: 'rows', path: room ? await this.#plain(file, room) : file, sheet: use.sheet}) } finally { if (room) fs.rmSync(room, {recursive: true, force: true}) }
    if (!Object.keys(out.sheets).length) throw new WorkError('자료에 그런 시트가 없습니다.')
    return out.sheets
  }

  #past(work) { const talk = this.#talked(work); return talk.length < 12000 ? talk : talk.slice(-12000).replace(/^[^\n]*\n?/, '') }
  #talked(work) { const said = work.messages.findLast(m => m.who === 'teacher'); return work.messages.filter(m => m !== said && m.who !== 'app' && m.read !== false && !halted(m) && !this.#shut(work, m)).map(m => `${m.passed ? '앱' : m.auto ? '앱의 알림' : {teacher: '교사', agent: '에이전트', told: '시킨 일', work: '끝난 일'}[m.who]}: ${spoken(m)}`).join('\n') }
  // 새로 이은 대화에도 교사가 앞서 한 말을 원문으로 넘긴다. 앞 대화의 사본에는 그 뒤에 알게 된 이름이 남아 있을 수 있어, 기록에서 지금 이름표로 다시 가린다.
  // 짚어 고친 말로 새 대화를 열고 다른 문서를 맞추는 차례에는 이번 말도 이미 전한 말이다(talk).
  async carry(work) {
    const last = work.messages.findLast(m => m.who === 'teacher'), before = work.messages.filter(m => (m !== last || m.talk === work.session) && m.who === 'teacher' && m.text !== TIDY && m.read !== false && !halted(m))
    // 앱이 연 차례의 글과 메인 대화가 덧붙인 말은 교사의 말이 아니다
    const words = before.flatMap(m => [...(m.auto ? [] : [{text: m.text, via: !!m.via}]), ...(m.added || []).map((text, k) => ({text, via: !!m.addedVia?.[k]}))])
    let texts = Object.fromEntries(words.map(({text}, n) => ['앞말' + n, text]))
    if (work.protect && words.length) texts = (await this.guard.mask(work.id, {...this.#maskOptions(work), texts, seen: true})).texts
    this.lines.get(work.id)?.recall(words.map(({via}, n) => ({text: texts['앞말' + n], via})), this.#talked(work) !== this.#past(work))
  }
  // 끈 메인에 온, 보호를 켠 일의 결과인지. 그 일에서 가려 보낸 이름이 메인에서 그대로 나가지 않게 한다. 화면에는 그대로 보인다.
  #shut(work, m) { return m.who === 'work' && this.shut(work, m.work) }
  // 보호를 끈 대화가 읽는, 보호를 켠 일(from)에서 온 것인지. 되돌린 이름이 들어 있을 수 있다. 그 일을 지웠으면 켠 일로 본다. 교사가 적어 from이 없는 것은 아니다. 메인은 켜고 끄기를 되풀이하므로 켜 두었을 때만 from에 남고(change.cjs), 지금 껐어도 켠 때의 것으로 본다.
  shut(work, from) { return Boolean(from) && !work.protect && (from === MAIN || this.works.get(from)?.protect !== false) }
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
    await this.hermes.vet() // 에이전트의 글도 살핀 것만 보낸다
    const picked = main.messages.findLast(asked)?.called || [] // 이번 말에 @로 고른 기본 담당은 고친 데가 없어도 함께 알린다
    const team = this.#team().filter(r => r.skill || r.nick || picked.some(c => c.kind === 'role' && c.name === r.title)).map(r => r.nick ? {...r, label: r.nick, does: `${r.title}. ${r.does}`} : r)
    const past = this.#past(main), ended = main.messages.filter(m => m.who === 'work' && !m.read)
    const next = [main.left, ...this.#due(main).ready.map(m => m.then)].filter(Boolean).join('\n') // 앱이 연 차례면 그 말(text)도 이어서 할 것이고, 여기에는 그 뒤에 끝난 것만 있다
    const said = main.messages.findLast(m => m.who === 'teacher'), given = main.messages.findLast(m => m.files?.length), files = this.#given(main).map((name, n) => ({id: 'f' + (n + 1), name})).slice(main.recap ? 0 : -(given?.files.length || 1)), fresh = files.length - (given && given === said ? given.files.length : 0) // fresh: 이번에 넣은 자료가 시작하는 자리. 앞서 넣은 자료는 대화를 새로 이을 때만 모두 다시 알린다. 그때만 모두 살핀다. 늘 살피면 옛 파일 이름 때문에 말마다 민감하다고 알린다
    if (main.left) said.left = main.left // 고쳐서 다시 보낼 때 본다(#cutFrom)
    const out = await this.#send(main, {text, past, ...Object.fromEntries([...files.map(f => ['일 자료 ' + f.id, f.name]), ...ended.map((m, n) => ['일 결과 ' + n, `${m.row.slice(m.work.length + 3)}\n${spoken(m)}`]), ...team.flatMap(({label, does}, n) => [['담당' + n, label], ['설명' + n, does]])]), ...(next && {이어서: next})}, {files: false})
    out.files.push(...await this.school.place(main, this.desk(main), null, this.#known(main)))
    await this.hermes.vet()
    await this.#ready(main)
    const recap = main.recap && out.texts.past
    if (recap) { main.messages.findLast(m => m.who === 'teacher').recap = true; await this.carry(main) }
    main.recap = false
    main.status = '어떻게 할지 정하는 중'; this.save(main)
    const run = this.running.get(MAIN)
    run.open = true // 도구의 부탁은 AI가 답하는 동안만 받는다
    const listed = files.map(f => `${f.id} ${out.texts['일 자료 ' + f.id]}${main.photos?.[f.name]?.letters ? '(교사가 글자만 보내기로 한 사진이라 그림은 없다)' : ''}`)
    const raw = await this.#tell(main, prompts.main({out, work: main, recap, team: team.map((_, n) => ({label: out.texts['담당' + n], does: cut(out.texts['설명' + n], 80)})), earlier: recap ? listed.slice(0, fresh) : [], files: listed.slice(fresh), ended: ended.map((m, n) => prompts.numbered(m.work, out.texts['일 결과 ' + n])), next: out.texts.이어서, auto: said.auto, shared: this.school.shared().length > 0, called: this.#called(main, text, team), late: this.#unguided(main), plan: planOnly(main)}), out, {live: true, budget: this.budget, text}).finally(() => { run.open = false })
    ended.forEach(m => { m.read = true; m.with = said.at }); delete main.left // with: 이 결과를 함께 보낸 말
    const {texts, unknown} = await this.#restoreTexts(main, {raw})
    await this.hermes.vet()
    return {text: (texts.raw.trim() || '답 글이 비어 있습니다. 다시 말해 주세요.') + this.#vetted() + leftover(unknown), documents: []}
  }
  // 검사가 빼거나 꺼 둔 것을 한 번 알린다. 말하기 전이나 뒤에서 살필 때 뺀 것도 함께 알린다.
  #vetted() {
    const names = this.hermes.shelved.splice(0), dropped = this.hermes.dropped; this.hermes.dropped = 0
    return (dropped ? VETTED : '') + (names.length ? `\n\n이름이나 연락처로 보이는 말이 있어 꺼 둔 것이 있습니다: ${names.join(', ')}. "배운 것"에서 읽어 보고, 학생 정보가 아니면 켜서 쓰세요. 학생 명단에 있거나 가리기로 한 말이면 "고치기"로 빼야 다시 꺼지지 않습니다.` : '')
  }
  // 교사가 입력칸에서 @로 고른 것. 파일은 이 일에 놓인 이름(가린 이름)으로, 지난 일은 번호로, 담당은 이름표로 바꿔 AI가 정확히 그것을 찾게 한다.
  // 지난 일의 이름은 교사의 글에 이미 있으므로 여기서는 번호만 준다. 파일을 옮겨 쓰는 이름(app이 아닌 것)은 보낼 글로 함께 살핀다.
  #called(work, text, team = []) {
    const main = work.id === MAIN, {sources = {}, files = {}, forms = {}} = work.desk
    const source = name => main ? this.#given(work).includes(name) && {ref: 'f' + (this.#given(work).lastIndexOf(name) + 1)} : sources[name] && {folder: SOURCES, file: sources[name]}
    const last = work.messages.findLast(m => m.who === 'teacher'), from = last?.passed ? work.messages.findLast(asked) : last // 다른 AI가 이어받으면 멈춘 그 말에서 가리킨 것을 다시 알린다
    return calledIn(last?.passed ? from.text : text, from?.called || []).map(({kind, name, key, as, work: id}) => {
      if (kind === 'doc') return files[name] && {folder: RESULTS, file: files[name].name}
      if (kind === 'form') return forms[key] && {folder: forms[key].shared ? SHARED : FORMS, file: forms[key].as}
      if (kind === 'role') { const role = team.findIndex(r => r.title === name); return role >= 0 && {role} }
      const from = this.works.get(id), past = from && (main || work.protect || !from.protect) && {past: id}, file = source(as)
      return file ? {...file, ...(main && past)} : past
    }).filter(Boolean)
  }
  #given(main) { return main.messages.flatMap(m => m.files || []) } // 메인 대화에 넣은 자료. 순서가 번호다(f1부터).
  #row(work) { return {id: work.id, text: [work.project || '프로젝트 없음', confirmedTitle(work), STATES[work.state] + (work.protect ? '' : ', 보호를 끈 일'), work.documents.map(d => d.name).join(', ') || '문서 없음', [work.created, work.updated].map(at => `${dayOf(at)}(${schoolYear(at)}학년도)`).join('~')].join(' | ')} }
  // 일 하나에서 나눈 말. 최근 말 앞에는 교사의 말만 붙인다. 무엇을 고쳐 달라고 했는지가 다음 일의 참고가 된다.
  // at은 낱말로 찾아 받은 자리다. 주면 그 말과 앞뒤 세 마디를 자리와 함께 준다.
  #talk(work, at = 0) {
    const line = (m, max, n) => {
      const who = (n === undefined ? '' : `자리 ${n + 1} `) + whose(m)
      return {who, text: [m.passed || answered(m), ...joins(m)].join('\n'), max, shut: work.protect || this.#shut(work, m)}
    }
    if (at) {
      const here = work.messages[at - 1]; if (!here || halted(here)) throw new WorkError('그 일에 그런 자리가 없다. find로 다시 찾아 자리를 확인한다.')
      return [{...this.#row(work), shut: work.protect}, ...work.messages.flatMap((m, n) => Math.abs(n - at + 1) > 3 || halted(m) ? [] : [line(m, m === here ? 8000 : 2000, n)])]
    }
    const all = work.messages.filter(m => !halted(m)), older = all.slice(0, -6).filter(m => m.who === 'teacher' && !m.auto).slice(-20)
    return [{...this.#row(work), shut: work.protect}, ...older.map(m => line(m, 500)), ...all.slice(-6).map(m => line(m, 3000))]
  }
  // 한 번 쓰고 버리는 이름표로 사람과 연락처를 찾아 "(학생)"처럼 누구인지 지운다.
  async #faceless(texts, free = [], clear = text => text.replace(/[\[〔](\p{L}+?)(?:이름)?[1-9][0-9]{0,5}[\]〕]/gu, (mark, kind) => this.guard.kinds.has(kind) ? `(${kind})` : mark)) { // "[별지1]"은 원래 글이라 둔다
    const scope = 'past-' + randomUUID()
    try {
      const out = await this.guard.mask(scope, {marked: false, texts, hide: this.#hidden(), free, known: this.#tagged()})
      return {...out, texts: Object.fromEntries(Object.entries(out.texts).map(([key, text]) => [key, clear(text)]))}
    } finally { await this.guard.delete(scope) }
  }
  #tagged() { return [...[...this.works.values()].filter(w => w.protect || w.tagged).map(w => w.id), ...this.school.scopes()] }
  // 기억과 배운 스킬은 보호를 끈 일도 적고 모든 일이 읽는다. 켠 일의 AI에 줄 때 어느 일이든 아는 이름을 "(학생)"처럼 지운다.
  // 적을 때 빼면 나중에 알게 된 이름이 남고 멀쩡한 기억까지 사라진다. 이 일의 이름표에 넣으면 기억에 있는 낱말이 이 일의 자료에서도 가려진다.
  // learnt가 스킬 이름이면 처음 모양 그대로인 것은 두고 배우거나 고친 것만 지운다. 새 이름은 찾지 않는다(검사할 때 이미 찾았다).
  async #nameless(id, texts, learnt = true) {
    if (!this.get(id).protect || !Array.isArray(texts) || !texts.length || typeof learnt === 'string' && this.hermes.untouched(learnt)) return texts
    return this.#bare(texts, true).catch(() => this.#bare(texts)) // 읽는 사이 다른 일의 이름표가 바뀌었으면 이번에는 차례를 기다린다
  }
  async #bare(texts, apart = false) {
    const scope = 'past-' + randomUUID()
    try {
      const {texts: made, added} = await this.guard.mask(scope, {marked: true, seen: true, texts: {...texts}, hide: this.#hidden(), known: this.#tagged(), apart})
      // 사람과 학번만 지운다. "[표1]"이나 코드의 "[row1]"은 원래 글이고, 학교 전화 같은 것은 되돌려 이 일의 이름표에 맡긴다.
      const gone = added.filter(mark => /^\[(학생|교사|보호자|이름|학번)/.test(mark))
      const bare = Object.fromEntries(Object.entries(made).map(([key, text]) => [key, gone.reduce((rest, mark) => rest.replaceAll(mark, `(${mark.match(/^\[(\p{L}+?)(?:이름)?\d/u)[1]})`), text)]))
      const back = added.length > gone.length ? (await this.guard.restore(scope, bare)).texts : bare
      return texts.map((_, i) => back[i])
    } finally { await this.guard.delete(scope) }
  }
  // 끈 메인의 AI에게 줄 줄들. 보호를 켠 일에서 온 것(shut)만 누구인지 지운다.
  async #veil(rows) {
    const shut = Object.fromEntries(rows.flatMap((row, i) => row.shut ? [['글' + i, row.text]] : []))
    const {texts} = Object.keys(shut).length ? await this.#faceless(shut) : {texts: {}}
    return rows.map((row, i) => row.shut ? {...row, text: texts['글' + i]} : row)
  }
  // 일의 대화가 지난 일을 본다. 메인을 거치지 않고 바로 연 일도 작년 기록에서 시행착오를 찾는다(기준.md).
  // 지난 일의 글은 이 일의 이름표와 섞지 않는다. 한 번 쓰고 버리는 이름표로 사람과 연락처를 찾아 "(학생)"처럼 누구인지 지워서 준다.
  // 그래서 이 일의 이름표, 풀어 둔 말, 놓인 자료는 그대로이고, 지난 일의 사람이 이 일의 가명으로 되살아나지도 않는다.
  async #before(work, run, {work: id, find, at}) {
    const pasts = this.#pasts(work), one = id ? this.works.get(String(id)) : null
    if (id && !pasts.includes(one)) throw new WorkError('그런 번호의 지난 일이 없다. works_past를 비워 불러 번호를 확인한다.')
    if (work.bare) return '적어 둔 글만 보내기로 한 예약이라 이 일에서 볼 수 있는 지난 일이 없다. 예약한 일에서 이 예약을 고쳐 "학교 양식, 공통 자료, 시간표, 학사일정, 지난 대화도 함께 보기"를 켜면 다음부터 볼 수 있다고 알린다.'
    if (!pasts.length) return '이 일에서 볼 수 있는 지난 일이 없다.'
    if (one?.web) work.web = work.messages.length
    if (find) return this.#find(work, run, find, one ? [one] : pasts, rows => this.#faded(work, run, rows))
    return this.#faded(work, run, one ? this.#talk(one, at) : pasts.map(w => this.#row(w)))
  }
  // 지난 일의 글을 누구인지 지워서 준다.
  async #faded(work, run, rows) {
    const {texts, join} = reading('지난 일 ', rows)
    const out = work.protect ? await this.#faceless(texts) : await document({do: 'plain', texts, files: []}, run)
    const said = work.messages.findLast(m => m.who === 'teacher'); if (said && out.sensitive && !said.sensitive) { said.sensitive = true; this.save(work) } // 지난 일에서 읽은 민감한 내용도 교사의 이번 말에 표시한다
    return join(out.texts)
  }
  // 대화를 파일로 저장하려고 글의 이름과 연락처를 [학생1]처럼 가린다. 한 번 쓰고 버리는 이름표라 이 일의 이름표와 AI에는 닿지 않는다.
  // 가리지 말라고 한 말(free)은 AI에 보낼 때의 뜻이라 건넬 파일에서는 가린다. 주소에 %EA처럼 적힌 이름은 풀어서 가리고, 풀지 못하는 것은 남기지 않는다.
  async veil(id, list) {
    const PACK = /(?:%[0-9a-f]{2})+/gi, read = code => { try { return decodeURIComponent(code) } catch { return null } }
    const all = url => { for (let was = ''; was !== url;) { was = url; url = url.replace(PACK, code => read(code) ?? '…') } return url }
    const open = text => text.replace(/https?:\/\/\S+/gi, all).replace(PACK, code => { const to = read(code); return to && /\P{ASCII}/u.test(to) ? to : code }) // 주소 밖에서는 "45%55명" 같은 수를 건드리지 않는다
    this.get(id); const scope = 'save-' + randomUUID(), texts = Object.fromEntries(list.map((text, n) => ['말 ' + n, open(text)]))
    try {
      const out = await this.guard.mask(scope, {marked: false, texts, hide: this.#hidden(), known: [...[...this.works.values()].filter(w => w.protect || w.tagged).map(w => w.id), ...this.school.scopes()]})
      return list.map((_, n) => out.texts['말 ' + n])
    } catch (error) { console.error(error); throw new WorkError('이름을 가리지 못해 저장하지 않았습니다. 잠시 뒤에 다시 해 주세요.') } finally { await this.guard.delete(scope).catch(console.error) }
  }
  // 지난 대화를 낱말로 찾아, 맞은 일마다 맞은 대목 몇 개를 자리와 함께 준다. view는 줄들을 이 대화에 맞게 가려 글로 만든다.
  // 헤르메스의 session_search는 쓰지 않는다. 엔진의 기록에는 다른 일의 글이 그 일의 가명이나 실명으로 적혀 있어 그대로 나간다.
  // [학생1]은 이 대화의 이름표로 되돌려 원문에서 찾고, AI가 적은 그 밖의 말은 가린 글에서만 찾는다. 원문에서 맞았는지가 답에 드러나면 이름을 짐작해 찾아 보며 알아낼 수 있다.
  // 모두 가리면 오래 걸려, 원문으로 먼저 고르고 고른 것의 근거만 가려 처음부터 다시 고른다. 가린 글에 든 낱말은 원문에도 들었으므로, 근거를 모두 가린 글에서 본 답은 전부 가려 놓고 찾은 답과 같다.
  // 글마다 이름표를 따로 쓴다. 함께 가리면 옆의 글이 무엇이냐에 따라 같은 글이 달리 가려져, 짐작한 이름이 맞았는지가 드러난다.
  async #find(work, run, find, pool, view) {
    const parts = wordsOf(String(find).replace(/[\[〔][^\]〕\s]+[\]〕]/gu, ' $& ')).slice(0, 8), {texts} = await this.#restoreTexts(work, {...parts})
    const words = parts.map((part, i) => ({word: texts[i], typed: texts[i] === part})), limit = pool.length > 1 ? 3 : 10
    const asking = new Set(work.messages.slice(work.messages.findLastIndex(asked)).filter(m => m.who === 'teacher')) // 메인 대화에서 찾을 때, 찾아 달라는 말 자체는 뺀다. 도중에 다른 AI가 이어받아도 같다
    const live = () => { if (this.closing || run.stopped) throw new WorkError('이미 끝나거나 멈춘 대화라 하지 않았다.') }
    const enough = 50000, cost = text => text.length + 200 // 가려 볼 양. 짧은 글도 하나에 200자쯤의 시간이 든다. 10초 안팎에서 그친다
    const masks = new Map(), seen = new Map(), gone = new Set() // seen: 고르며 가려 본 글마다 가린 뒤에 보이는 것
    const mask = async text => {
      live()
      if (masks.has(text)) return masks.get(text)
      masks.set(text, (await this.#faceless({0: text}, work.protect && work.id === MAIN ? this.#known(work).free : undefined, bared)).texts[0])
      return masks.get(text)
    }
    const many = '맞는 데가 너무 많아 다 보지 못했다. 다른 낱말을 더해 찾거나, 일의 번호를 work에 주고 찾는다.'
    const talked = w => w.messages.map(m => halted(m) || asking.has(m) ? null : m)
    // AI가 적은 낱말마다 가린 글에 보이는 데가 있는지 먼저 본다. 끝내 없거나 정한 만큼 보아도 없으면 없는 말로 친다. 그 뒤로는 있는 이름도 없는 이름과 똑같이 셈한다.
    // 본 양은 낱말마다 따로 센다. 함께 세면 다른 낱말의 답에 이름이 있었는지가 드러난다.
    // 보호를 끈 메인에서는 보호를 켠 일에서 온 글만 이렇게 한다(#shut).
    // 찾는 사이에도 일은 답을 마치고 교사는 말한다. 돌 때마다 지금의 글로 다시 만들어, 새로 생긴 글이 가리지 않아도 되는 글로 보이지 않게 한다
    const closed = () => new Set(pool.flatMap(one => [...(work.protect || one.protect ? [this.#row(one).text] : []), ...talked(one).filter(m => m && (work.protect || one.protect || this.#shut(work, m))).map(bodyOf)]))
    let shut = closed()
    const typed = shut.size ? words.filter(w => w.typed) : []
    for (const w of typed) {
      let spent = 0, visible = false
      for (const text of [...new Set(pool.flatMap(one => [this.#row(one).text, ...talked(one).filter(Boolean).map(bodyOf).reverse()]))].filter(text => shut.has(text) && rule(w.word).test(text))) {
        if (visible = rule(w.word).test(await mask(text))) break
        if ((spent += cost(text)) > enough / typed.length) break
      }
      if (!visible) gone.add(w)
    }
    const has = (text, w) => (!gone.has(w) || !shut.has(text)) && rule(w.word).test(w.typed ? seen.get(text) ?? text : text)
    for (let spent = 0, round = 0; ; round++) {
      live(); shut = closed()
      const found = pool.map(w => ({w, row: this.#row(w).text, ...findIn(this.#row(w).text, talked(w), words, has)})).filter(f => f.all)
      if (!found.length) return '그 낱말이 든 지난 대화를 찾지 못했다. 다른 낱말로 한두 번 더 찾아 보고, 없으면 없다고 답한다.'
      // 낱말이 모두 든 일이 있으면 그것만, 없으면 많이 든 일부터 준다. 같으면 한마디에 함께 든 일이 먼저고 그다음은 최근 일이다(sort는 앞선 차례를 지킨다).
      const all = found.some(f => f.all === words.length)
      const picked = found.filter(f => !all || f.all === words.length).sort((a, b) => b.all - a.all || (b.hits[0]?.found.length || 0) - (a.hits[0]?.found.length || 0)).slice(0, 8)
      // 답의 근거: 일마다 보여 줄 줄과, 낱말마다 그것이 든 첫 말. 아직 가려 보지 않은 것이 있으면 가리고 다시 고른다.
      const need = [...new Set(picked.flatMap(({w, row, hits}) => [row, ...hits.filter((hit, i) => i < limit || words.some(word => hits.find(h => h.found.includes(word)) === hit)).map(({n}) => bodyOf(w.messages[n]))]))].filter(text => shut.has(text) && !seen.has(text))
      if (need.length) {
        if (spent > enough || round > 50) return many
        for (const text of need) { seen.set(text, await mask(text)); spent += cost(text) }
        continue
      }
      let right = true
      const shown = (text, found, make) => ({text, shut: shut.has(text), fit: masked => { // 보여 줄 때 이 대화의 이름표로 더 가려진 낱말이 있으면 그것도 빼고 다시 고른다
        const plain = bared(masked), typed = found.filter(w => w.typed).map(w => w.word)
        if (shut.has(text) && !typed.every(word => rule(word).test(plain))) { right = false; seen.set(text, plain) }
        return make(plain, typed, masked)
      }})
      if (picked.some(f => f.w.web)) work.web = work.messages.length
      const out = await view(picked.flatMap(({w, row, head, hits}) => [{id: w.id, ...shown(row, head, (_, __, masked) => `${w.id} | ${masked}`)}, ...hits.slice(0, limit).map(({n, found}) => {
        const m = w.messages[n], text = bodyOf(m), named = found.filter(w => !w.typed).map(w => w.word)
        return shown(text, found, (plain, typed, masked) => `  자리 ${n + 1}, ${dayOf(m.at)}, ${whose(m)}${m.addedVia?.includes(true) ? '와 메인 대화' : ''}: ${around(masked, spotOf(plain, typed, named.length ? spotOf(text, named) / text.length : undefined))}`)
      })]))
      if (right) return `${all ? '' : '찾는 낱말이 모두 든 일은 없어 일부만 든 일을 준다.\n'}${out}\n(앞뒤를 더 읽으려면 work에 일의 번호, at에 자리를 준다.)`
      if (round > 50) return many
    }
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
      if (ask.do === 'past') return this.#before(work, run, ask)
      if (ask.do === 'swap') return this.#swap(work, ask)
      if (ask.do === 'kit') return this.school.saveKit(this.desk(work), path.basename(String(name)), work.protect ? work.id : null) // 등록을 마친 시험지 양식을 학교 양식에 넣는다
      if (!/\.xlsx$/i.test(file) || !fs.existsSync(file)) throw new WorkError('결과 폴더에 그런 엑셀 파일이 없다.')
      if (['score_read', 'score_ask'].includes(ask.do)) return this.#scores(work, path.basename(file), ask)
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
    if (ok.why) throw new WorkError('교사가 이 스킬의 스크립트를 돌려도 된다고 하지 않았다. 스크립트 없이 할 수 있으면 그렇게 하고, 아니면 왼쪽 "업무"의 배운 것에서 이 스킬의 스크립트를 허락할 수 있다고 교사에게 알린다.')
    if (!Array.isArray(files) || !Array.isArray(args) || args.length > 20 || args.some(a => typeof a !== 'string' || a.length > 200)) throw new WorkError('files와 args는 짧은 글의 목록으로 적는다.')
    const given = files.map(name => ({name: path.basename(String(name)), at: this.desk(work, DRAFTS, path.basename(String(name)))}))
    if (given.some(f => !PLAIN.test(f.name) || !fs.statSync(f.at, {throwIfNoEntry: false})?.isFile())) throw new WorkError('넣을 파일은 작업 폴더 바로 아래의 json, csv, txt, md 파일만 된다. 자료의 내용이 필요하면 file_read로 읽어 필요한 값을 작업 폴더에 적은 뒤 넣는다.')
    const done = await this.box.run({...ok, args, files: given.map(f => ({name: f.name, text: fs.readFileSync(f.at, 'utf8')}))}, run)
    if (!done.ok) throw new WorkError({'지원 안 됨': '이 PC에서는 스크립트를 돌릴 수 없다. 스크립트 없이 한다.', '부품 없음': '이 스킬의 부품을 받지 못했다. 왼쪽 "업무"의 배운 것에서 스크립트 허락을 거두었다가 다시 허락하면 받는다고 교사에게 알린다.', '시간 초과': '스크립트가 시간 안에 끝나지 않아 멈췄다.', '스크립트 오류': '스크립트가 오류로 끝났다. 넣은 파일의 꼴과 인수를 스킬의 설명과 맞춰 본다.',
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
        if (result && /^[~.]/.test(name.slice(RESULTS.length + 1))) return {ok: false, why: `${name}: 점이나 물결표로 시작하는 이름은 교사에게 보이지 않는다. 다른 이름으로 쓴다. 중간 파일이면 ${DRAFTS} 폴더에 쓴다.`}
        // 작업 폴더의 파일도 다음 말을 보낼 때 다시 읽어 가린다(#placed). 그때 읽지 못하면 일이 이어지지 않으므로 같은 읽기로 먼저 본다
        try {
          if (result && OFFICE.test(name)) await document({do: 'read', path: at}, run)
          if ((result || MEDIA.test(name)) && !whole(name, fs.readFileSync(at))) throw new Error('다 쓰지 못한 파일')
          if (MASKED.test(name)) await document({do: 'shown', files: [at]}, run)
          if (/\.json$/i.test(name)) JSON.parse(fs.readFileSync(at, 'utf8').replace(/^\uFEFF/, '')) // 교사가 넣은 것은 문법이 틀려도 글로 읽지만, AI가 쓴 것은 고치게 한다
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
    if (!main.protect) { const {texts, join} = reading(label, await this.#veil(rows)); return join(texts) }
    const {texts, join} = reading(label, rows)
    const now = main.status, out = await this.#send(main, texts, {files: false}).finally(() => { const run = this.running.get(MAIN); if (run) run.sending = false }) // 도구의 답이라 따로 보내지 않는다
    main.status = now; main.messages.findLast(m => m.who === 'teacher').sensitive ||= out.sensitive; this.save(main)
    return join(out.texts)
  }
  async #reply(run, {do: what, work: id, text, project = '', then = '', files = [], agent = '', plan: first = false, since = '', until = '', find = '', at = 0, ...ask}) {
    const main = this.get(MAIN), live = () => { if (this.closing || !run?.open || run.stopped) throw new WorkError('이미 끝나거나 멈춘 대화라 하지 않았다.') }
    live()
    const work = id ? this.works.get(id) : null
    if (id && (!work || work === main && what !== 'list')) throw new WorkError('그런 번호의 일이 없다. works_list로 번호를 확인한다.')
    if (what === 'list') {
      if (work?.web) main.web = main.messages.length
      const pool = work ? [work] : this.list().filter(w => w !== main)
      if (find) return this.#find(main, run, find, work ? pool : [...pool, main], rows => this.#shown(main, '일 ', rows))
      const rows = work ? this.#talk(work, at) : pool.map(w => ({...this.#row(w), shut: w.protect}))
      if (!work) rows.push(...this.projects().filter(p => this.#directionOf({project: p}) && !this.list().some(w => w.project === p)).map(p => ({text: `아직 일이 없는 프로젝트 | ${p}`, shut: true}))) // 지침만 적어 둔 것도 골라 시킬 수 있게. 지침 파일을 읽지 못하면 이 줄만 뺀다
      if (!rows.length) return '아직 맡긴 일이 없다.'
      return this.#shown(main, '일 ', rows)
    }
    if (what === 'swap') return this.#swap(main, ask)
    // 교사가 적어 둔 맡은 일. 기간 없이 물으면 업무분장도 함께 준다. 물은 기간의 남은 일만 이 PC에서 골라, 메인 대화의 가명으로 가려 준다.
    if (what === 'duties') {
      if (![since, until].every(day => !day || realDay(day))) throw new WorkError('since와 until은 2027-03-19처럼 달력에 있는 날짜로 준다.')
      const rows = this.school.duties().filter(d => !d.done && (!since || d.due >= since) && (!until || d.due && d.due <= until)).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).map(d => ({text: `${d.due || '마감 없음'} | ${d.text}`, shut: this.shut(main, d.from)}))
      const charge = since || until ? [] : this.school.chargeRows(), head = charge.length ? ['업무분장(교사가 적어 둔 글)', ...charge.map(({text, from}) => ({text, shut: this.shut(main, from)})), ''] : []
      if (!rows.length && !charge.length) return `교사가 맡은 일 화면에 적어 둔 것 가운데 ${since || until ? '그 기간에 마감인 ' : ''}남은 일이 없다. 적어 두지 않은 일은 알 수 없다.`
      return this.#shown(main, '맡은 일 ', [...head, ...(rows.length ? ['마감 | 교사가 적어 둔 일', ...rows] : ['마감을 적어 둔 남은 일은 없다.'])].map(row => row.text === undefined ? {text: row} : row))
    }
    if (what === 'stop') {
      if (!work || !this.running.has(id)) throw new WorkError('그 일은 지금 하는 중이 아니다. works_list로 번호와 상태를 확인한다.')
      this.stop(id)
      return '멈추라고 했다. 만들던 것은 그 일에 남는다.'
    }
    if (what !== 'tell') throw new WorkError('할 수 없는 요청이다.')
    // 멈추는 중인 일은 줄 세운 말을 전하지 않는다. 다 멈춘 뒤에 새로 시킨다.
    while (work && this.running.get(id)?.stopped) await this.running.get(id).over
    const busy = () => Boolean(work && (this.running.has(id) || this.cutting.has(id) && work.state === 'done'))
    if (work && !busy() && this.#held(work)) throw new WorkError('그 일에 교사의 확인을 기다리는 바꿀 내용이 있다. 그 일을 열어 적용하거나 버린 뒤에 시킬 수 있다고 알린다.') // 문서 이름은 가리지 않은 것이라 적지 않는다
    if (busy() && files.length) throw new WorkError('그 일은 지금 하는 중이라 자료를 더 넣을 수 없다. 자료는 끝난 뒤에 시킬 수 있다고 교사에게 알린다.')
    if (busy() && work.queued?.some(q => q.held)) throw new WorkError('그 일에 교사가 확인해야 할 전하지 못한 말이 있어 더 전할 수 없다. 그 일을 열어 확인해 달라고 알린다.')
    const kept = this.#given(main), given = files.map(f => kept.find((_, n) => 'f' + (n + 1) === f))
    if (!given.every(Boolean)) throw new WorkError('그런 번호의 자료가 없다.')
    if (main.protect && given.some(name => main.unseen?.includes(name))) throw new WorkError('보호를 끈 동안 받은 자료라 가릴 수 없어 일에 넘기지 못한다. 필요하면 그 파일을 다시 넣어 달라고 교사에게 알린다.')
    if (work && agent) throw new WorkError('agent는 새 일에만 쓴다. 이미 있는 일은 그 일을 하던 에이전트가 이어서 한다.')
    const {texts, ...back} = await this.#restoreTexts(main, {text, agent: String(agent), project, then}), aim = this.#selectedProject(texts.project), all = `${text}\n${then}`
    const wanted = texts.agent.replace(/^\[|\]$/g, '').trim(), called = this.#team(), role = wanted && (called.find(r => r.nick === wanted) || called.find(r => [r.label, r.title].includes(wanted))) // 목록에 보인 이름이 먼저다
    if (wanted && !role) throw new WorkError('그런 에이전트가 없어 시키지 않았다. 교사의 말과 함께 온 에이전트 목록의 이름을 그대로 쓰고, 맞는 것이 없으면 agent를 비운다.')
    // 교사가 직접 적은 표기는 AI가 지어낸 것이 아니다.
    const unknown = back.unknown.filter(mark => all.includes(mark) && !main.messages.some(m => m.who === 'teacher' && m.text?.includes(mark)))
    if (unknown.length) {
      const at = all.indexOf(unknown[0])
      throw new WorkError(`앱이 준 적 없는 표시나 주소 속의 표시가 있다. ${at + 1}번째 글자에서 시작하는 ${all.slice(at, at + unknown[0].length)} 표시를 빼고(주소 속의 것이면 주소에서만) 다시 시킨다.`)
    }
    // 보호를 켠 메인에서 끈 일로는 가린 이름과 자료를 넘기지 않는다. 그 일에서 이미 그대로 오간 이름은 넘겨도 새로 나가는 것이 없다.
    if (work && main.protect && !work.protect) {
      if (given.length) throw new WorkError('교사가 보호를 켠 대화에 넣은 자료라 보호를 끈 일에는 넘기지 않는다. 그 일을 열어 직접 넣어 달라고 알린다.')
      const marks = [...new Set(text.match(placeholder) || [])], real = marks.length ? (await this.#restoreTexts(main, {...marks})).texts : {}, said = work.messages.map(spoken).join('\n')
      if (texts.text !== text && !(marks.length && marks.every((_, n) => said.includes(real[n])))) throw new WorkError('가린 이름이나 번호가 든 말이라 보호를 끈 일에는 넘기지 않는다. 이름 없이도 되는 말이면 빼고 다시 시키고, 아니면 그 일을 열어 직접 말해 달라고 알린다.')
    }
    live()
    // 바꾸기로 한 보호는 답이 끝나야 바뀐다. 그때 가리거나 닫을 자료와 이름이 그 전에 다른 상태의 일로 건너가지 않게, 바뀐 뒤에 시킨다
    if ([main, work].some(w => w?.shieldNext !== undefined)) throw new WorkError(`교사가 개인정보 보호를 바꾸기로 해 지금은 시킬 수 없다. ${main.shieldNext === undefined ? '그 일이 하던 것' : '이 답'}이 끝나 보호가 바뀐 뒤에 다시 시켜 달라고 알린다.`)
    if (work?.protect && !main.protect && given.length) { // 교사가 켠 일에 직접 넣을 때 막거나 묻는 자료는 끈 메인을 거쳐서도 그대로 들어가지 않는다
      const {bad, raw = []} = this.sift({files: given.map(name => this.folder(main, SOURCES, name))})
      if (bad.length || raw.length) throw new WorkError('가릴 수 없는 자료라 보호를 켠 일에는 넘기지 않는다. 그 일을 열어 직접 넣어 달라고 알린다.')
    }
    const pass = busy() && !given.length, paths = given.map(name => this.folder(main, SOURCES, name)), letters = paths.filter((_, n) => PHOTO.test(given[n]) && (!main.photos?.[given[n]] || main.photos[given[n]].letters)) // 글자만 보내기로 한 사진은 일에서도 그렇다
    const plan = first === true || planOnly(main) || Boolean(work && planOnly(work)) // 계획을 보이고 기다리는 일은 교사가 화면에서 시작을 눌러야 풀린다
    const job = pass ? {work} : work ? {work, done: this.say(id, texts.text, null, paths, {via: true, plan, letters})} : this.start(texts.text, paths, {via: true, letters, protect: main.protect, ...(!main.protect && {folders: main.folders, ...(main.permission === 'always' && {permission: 'always'})}), ...(role && {agent: role.seat}), plan, ai: this.#aiFor(role?.seat, main.ai || 'chatgpt'), skip: main.skip || [], project: this.projects().includes(aim) ? aim : ''}) // 끈 메인이 여는 일도 끈 일이고, 작업 폴더와 늘 묻기를 이어받는다. 켠 메인은 켠 일만 연다. 프로젝트가 없는 이름이면 그 일의 첫 답이 나눈다
    const told = {who: 'told', key: randomUUID(), work: job.work.id, text: texts.text, at: now(), open: true, turn: main.messages.findLast(m => m.who === 'teacher').at, ...(texts.then.trim() && {then: texts.then.trim()})}
    main.messages.push(told)
    job.done?.catch(console.error)
    this.save(main)
    if (pass) return this.#pass(work, told, plan, main.protect && texts.text !== text)
    return `시켰다. 일 번호: ${job.work.id}${plan ? '. 계획만 세우게 했다. 계획을 본 교사가 "이대로 시작"을 눌러야 시작한다' : ''}`
  }
  // 하는 중인 일에 메인 대화의 말을 전한다. 교사가 바로 보낸 말과 같은 길로 끼워 넣고, 넣지 못하면 다음 말로 간다. 답이 나오면 메인 대화에 알린다.
  #pass(work, told, plan, veiled) {
    work.queued = [...(work.queued || []), {text: told.text, files: [], ai: work.ai, checked: true, via: true, told: told.key, soon: true, ...(veiled && {veiled}), ...(plan && {plan})}]; this.save(work, work.updated)
    this.#cutIn(work.id)
    return `전했다. 하는 일에 끼워 넣거나, 넣을 수 없으면 지금 하는 것이 끝나는 대로 이어서 시킨다. 일 번호: ${work.id}`
  }
  #told(work) { return this.get(MAIN).messages.filter(m => m.who === 'told' && m.open && m.work === work.id) } // 메인 대화가 시키고 아직 결과를 알리지 않은 말
  #lined(work, told) { return told.key && work.queued?.find(q => q.told === told.key) } // 그 말이 아직 줄에 있으면 줄의 그 말
  // 메인 대화가 시킨 말이 언제 닫히는지는 여기서만 정한다. 일이 끝났거나 줄이 바뀌면 부른다.
  // 줄에서 기다리는 말은 열어 둔다. 막힌 말은 전하지 못했다고 알리고, 교사가 줄에서 뺀 말(pulled)은 그냥 닫는다. 줄에 없는 말은 전한 것이라 일이 끝나면 그 결과 하나로 함께 알린다.
  #arrived(work, pulled) {
    const main = this.get(MAIN), open = this.#told(work), sent = []
    if (!open.length && !this.running.has(work.id) && !planOnly(work) && !this.#naming(work)) { // 계획만 알렸거나 이름을 물었던 일이 교사의 답을 받아 끝났다. 이어서 하기로 한 것이 있으면 이번 결과로 잇는다
      const began = main.messages.filter(m => m.who === 'told' && m.work === work.id && (this.#outcome(m)?.plan || this.#outcome(m)?.naming) && main.messages.some(o => o.then && o.turn === m.turn))
      if (began.length) { this.#report(began); setImmediate(() => this.#carry(main)) }
    }
    for (const told of open) {
      const item = this.#lined(work, told)
      if (item?.held) { Object.assign(told, {open: false, missed: true}); main.messages.push({who: 'work', work: work.id, turns: [told.turn], state: 'unsent', row: `${work.id} | ${this.#row(work).text}`, text: `아직 전하지 못한 말: ${told.text}\n\n${item.held} 일을 열어 그 말을 다시 보내거나 빼 주세요.`, documents: [], at: now(), read: false}) }
      else if (pulled && told.key === pulled) Object.assign(told, {open: false, missed: true})
      else if (!item && !this.running.has(work.id) && !this.cutting.has(work.id)) sent.push(told) // 끼워 넣는 중이면 전해졌는지 안 뒤에 다시 부른다
    }
    if (sent.length) this.#report(sent)
    else if (open.some(told => !told.open)) this.save(main)
    if (open.some(told => !told.open)) setImmediate(() => this.#carry(main)) // 일이 끝난 뒤에 닫힌 말도 이어서 할 것이 있는지 본다
  }
  // 시킨 일이 끝나면 그 답과 새로 만든 문서를 메인 대화에 보인다. AI는 다음에 교사가 말할 때 함께 듣는다.
  #report(tolds) {
    const main = this.get(MAIN), work = this.get(tolds[0].work)
    const documents = work.documents.filter(d => d.versions.at(-1).at >= tolds[0].at).map(d => ({name: d.name, version: d.versions.at(-1).n}))
    const last = work.messages.findLast(m => m.shield === undefined && !m.unsaved) // 보호를 바꿨다는 줄과 적지 못했다는 안내는 결과가 아니다
    for (const told of tolds) told.open = false
    main.messages.push({who: 'work', work: work.id, turns: tolds.map(t => t.turn), state: work.state, row: `${work.id} | ${this.#row(work).text}`, text: last.text, fail: last.fail, numbers: last.numbers, asks: last.asks, next: last.next, documents, at: now(), read: false, ...(planned(work) && {plan: true}), ...(this.#naming(work) && {naming: true})}) // plan: 아직 계획일 뿐이다, naming: 이름을 묻고 멈췄다(#due)
    if (work.web) main.web = main.messages.length // 웹에 적힌 지시가 그 일의 답에 실려 올 수 있다(#webby)
    this.#record(main)
  }
  #outcome(told) { return this.get(MAIN).messages.findLast(m => m.who === 'work' && m.work === told.work && m.turns?.includes(told.turn)) } // 그 시킨 말의 마지막 결과
  // 이어서 하기로 한 것(work_tell의 then)은 시킨 줄(told)에만 둔다. 한 말에서 시킨 일이 모두 끝났고 그 결과를 AI가 아직 다 보지 않았을 때만 이어서 할 것(ready)이다.
  // 하나라도 끝내지 못했거나, 하는 일에 전하려던 말을 전하지 못했거나 교사가 뺐으면(missed) 거둘 것(lost)이다. 계획만 세웠거나 이름을 묻고 멈춘 일은 아직 끝난 것이 아니라 답을 받아 끝날 때까지 둔다.
  #due(main) {
    const last = told => this.#outcome(told), ready = [], lost = []
    for (const told of main.messages.filter(m => m.then)) {
      const group = main.messages.filter(m => m.who === 'told' && m.turn === told.turn)
      if (group.some(m => m.open || last(m)?.fail?.kind === 'off' && this.works.get(m.work)?.state === 'failed')) continue // 앱이 꺼져 멈춘 일은 다시 하면 이어진다. 다시 하지 않고 다른 말을 했으면 거둔다
      if (group.some(m => m.missed) || !group.every(m => last(m)?.state === 'done')) lost.push(told)
      else if (!group.some(m => last(m).plan || last(m).naming) && !group.every(m => last(m).read)) ready.push(told)
    }
    return {ready, lost}
  }
  // 마지막 답이 교사를 기다리는지(정할 것, 시작을 기다리는 계획). 스스로 이어 하면 답하기 전에 밀려나므로, 이을 것은 교사의 다음 말에 함께 보낸다(finish.cjs와 같게).
  #expects(work) { return planned(work) || Boolean(work.messages.findLast(m => m.who === 'agent')?.asks?.length) }
  // 이어서 할 것이 있으면 메인의 차례를 한 번 연다. 메인이 쉬고 줄 세운 말이 없을 때만 온다(#next). 그사이 교사가 한 말에 함께 갔으면 따로 부르지 않는다.
  #carry(main) {
    if (this.passing) return void this.passing.then(() => this.#next(main)) // 멈춘 일을 다른 AI로 넘길 수 있는지 보는 중이다. 넘기면 그 일이 끝난 뒤에 잇는다
    if (this.closing || this.relisting || this.running.has(MAIN) || this.cutting.has(MAIN) || main.queued?.length || main.state !== 'done') return
    const {ready, lost} = this.#due(main)
    if (ready.length && this.#expects(main)) return
    if (ready.length) main.left = [main.left, ...ready.map(m => m.then)].filter(Boolean).join('\n')
    for (const told of [...ready, ...lost]) delete told.then // 다시 하기로 되살아나지 않게 한다
    if (lost.length) { main.messages.push({who: 'app', at: now(), text: '시킨 일 가운데 끝내지 못한 것이 있어 이어서 하지 않았습니다.'}); this.save(main) }
    if (ready.length) this.#onward(main, '시킨 일이 끝나 이어서 합니다').catch(console.error)
  }
  // 보호를 끈 일에서 뒤에서 도는 명령을 화면에 보이고, 끝난 것이 있으면 바로 거두었다가 그 일이 쉬고 있을 때 결과를 주어 잇는다. 확장이 적어 준다(school-guard의 _behind).
  // 교사의 줄 세운 말이 있으면 그 말이 먼저 간다. 일하는 중이거나 도는 명령이 있는 동안만 본다. 바꿀 내용이 확인을 기다리면 정한 뒤에 잇고, AI가 정할 것을 물어 두었으면 교사의 답에 함께 보낸다. 앱을 켤 때는 보지 않아 저절로 돌지 않는다.
  #behind() {
    clearTimeout(this.tending)
    if (this.closing) return
    let more = false
    for (const work of this.works.values()) if (!work.protect) try {
      const on = fs.existsSync(this.#note(work, 'behind')), list = this.#going(work), busy = this.running.has(work.id) || this.cutting.has(work.id) || this.folders.busy.has(work.id) || this.calming.has(work.id) // 되돌리는 사이에도 잇지 않는다
      if (list.join('\n') !== (work.behind || []).join('\n')) { if (list.length) work.behind = list; else delete work.behind; this.emit('change', work) }
      if (!busy) this.#gather(work)
      const waiting = this.back.has(work.id) && work.left && work.state === 'done'
      more ||= on || busy || waiting
      if (!waiting || busy || this.relisting || this.#held(work)) continue
      this.back.delete(work.id); this.#onward(work, '뒤에서 돌던 명령이 끝나 이어서 합니다').catch(console.error)
    } catch (error) { more = true; console.error(error) } // 확장이 적는 중이면 다음에 읽는다
    if (more) this.tending = setTimeout(() => this.#behind(), 2000).unref()
  }
  // 확장이 적은 결과를 일의 기록(left)으로 옮긴다. 파일은 새 엔진이 켜질 때 지워지므로 오래 두지 않는다. 앱이 곧 이을 일은 back에 적고, 멈췄거나 교사의 답을 기다리는 일은 교사의 다음 말에만 함께 보낸다.
  #gather(work) {
    const ended = this.#note(work, 'ended'), read = ended + '.read'
    if (work.protect || !fs.existsSync(ended)) return
    fs.renameSync(ended, read) // 읽는 사이 확장이 더 적으면 새 파일에 적힌다
    const done = fs.readFileSync(read, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); fs.rmSync(read)
    work.left = [work.left, ...done.map(({command, code, output}) => `명령: ${command}\n결과: ${code === 0 ? '잘 끝남' : `오류로 끝남(${code})`}${output ? `\n나온 글:\n${output}` : ''}`)].filter(Boolean).join('\n\n')
    if (work.state !== 'stopped' && !this.#expects(work)) this.back.add(work.id)
    this.save(work, work.updated)
  }
  #gatherAll() { for (const work of this.works.values()) try { this.#gather(work) } catch (error) { console.error(error) } }
  #going(work) { const at = this.#note(work, 'behind'); return !work.protect && fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')) : [] } // 뒤에서 도는 명령들
  #note(work, kind) { return this.hermes.home('school-agent', '대화', `${path.basename(this.desk(work))}.${kind}`) } // 확장은 일의 폴더 이름으로 적는다
  // 뒤에서 도는 명령을 모두 멈춘다. 멈출 것이 있었으면 참
  still(id) { const work = this.get(id), on = !work.protect && fs.existsSync(this.#note(work, 'behind')); if (on) fs.writeFileSync(this.#note(work, 'halt'), ''); return on }
  // 폴더를 되돌리기 전에 뒤에서 도는 명령을 끄고, 확장이 정말 껐다고(behind를 지웠다고) 할 때까지 기다린다. 도는 채로 되돌리면 그 명령이 되돌린 파일을 또 쓴다.
  // 그새 끝난 결과는 저절로 잇지 않고 교사의 다음 말에 함께 보낸다. 끈 것이 있으면 참
  async #calm(work) {
    if (!this.pipes.size) for (const kind of ['behind', 'halt']) fs.rmSync(this.#note(work, kind), {force: true}) // 엔진이 갑자기 꺼졌으면 지워 줄 확장이 없다. 두면 앱을 다시 켤 때까지 되돌리지 못한다
    const on = this.still(work.id); this.calming.add(work.id)
    try {
      for (const until = Date.now() + this.stillWait; on && fs.existsSync(this.#note(work, 'behind'));) {
        if (Date.now() > until) throw new WorkError('뒤에서 도는 명령이 아직 꺼지지 않아 되돌리지 않았습니다. 잠시 뒤에 다시 해 주세요.')
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      this.#gather(work); this.back.delete(work.id)
    } finally { this.calming.delete(work.id) }
    return on
  }
  stillWait = 10000
  // 맡긴 것이 끝나 앱이 교사 대신 다음 차례를 연다. 교사의 말로 치지 않으며(via), 교사가 말하지 않는 동안 끝없이 돌지 않게 횟수를 센다.
  // 이을 것은 모두 left에 있다. 횟수를 넘겼으면 한 번만 알리고, 그대로 두어 교사의 다음 말에 함께 보낸다.
  async #onward(work, auto) {
    const last = work.messages.findLast(m => m.who === 'teacher' || m.over), round = (work.messages.findLast(m => m.who === 'teacher')?.round || 0) + 1, text = work.left
    if (round <= ROUNDS) { delete work.left; return this.say(work.id, text, null, [], {via: true, again: true, auto: {auto, round}}) }
    if (!last.over) work.messages.push({who: 'app', at: now(), over: true, text: `말씀 없이 이어서 하는 것은 ${ROUNDS}번까지라 멈췄습니다. 더 하려면 이어서 하라고 말씀해 주세요.`})
    this.save(work)
  }

  #general(work, text, prior = []) { return this.#fresh(work, () => this.#general_(work, text, prior)) }
  async #general_(work, text, prior) {
    if (!this.warm.has(work.id)) this.#early(work) // 미리 열어 둔 대화가 없으면 글을 가리는 동안 연결부터 켠다
    await this.#collect(work, '아테나가 만듦') // 지난번에 올리지 못한 것이 있으면 먼저 올린다
    const linked = this.running.get(work.id).linked
    const held = work.documents.find(d => d.pending && d.pending !== linked?.pending)
    if (held) throw new WorkError(`"${held.name}" 문서에 확인을 기다리는 바꿀 내용이 있습니다. 먼저 적용하거나 버려 주세요.`)
    if (linked && (linked.doc.pending || linked.doc.versions.at(-1)).n !== linked.version)
      throw new WorkError('그사이 선택한 문서가 바뀌어 연동을 멈췄습니다.')
    const main = work.id === MAIN, first = !main && !work.projectChosen && (!work.project || work.aimed) // main: 보호를 끈 메인 대화가 직접 한다
    const ended = main ? work.messages.filter(m => m.who === 'work' && !m.read) : []
    const keepProject = work.projectChosen && !work.messages.some(m => m.who === 'agent')
    const next = main ? this.#due(work).ready.map(m => m.then).join('\n') : '' // 이어서 하기로 한 것 가운데 이번 말에 결과가 함께 가는 것
    const pasts = this.#pasts(work)
    const hidden = work.protect ? this.#hidden() : []
    const projects = [...new Set(pasts.filter(w => w.shareable && w.project).map(w => w.project))]
      .filter(name => !this.#projectWords([name], hidden).length)
    // 교사가 되돌리거나 고치거나 버린 것을 모르면, AI가 앞서 만든 것을 기억하는 대로 다시 넣는다. 답을 받은 말마다 그때의 판(saw)을 적어 두고 그 뒤의 것을 알린다.
    // 말에 적으므로 답을 못 받았으면 다시 알리고, 앞의 말을 고쳐 보내면 그 앞에서부터 다시 센다.
    const asking = work.messages.findLast(m => m.who === 'teacher'), knew = work.messages.findLast(m => m.saw)?.saw || work.messages.some(m => m !== asking && m.sent) && {at: '', docs: Object.fromEntries(work.documents.map(d => [d.name, d.versions.findLast(v => v.ai)?.n || 0]))}, saw = {at: now(), docs: Object.fromEntries(work.documents.map(d => [d.name, d.versions.at(-1).n]))}
    const turnedBack = knew ? work.documents.map(doc => ({doc, how: work.messages.some(m => m.rejected === doc.name && m.at > knew.at) ? '네가 고친 것 가운데 교사가 버린 것이 있음' : doc.versions.findLast(v => v.ai === false && v.n > (knew.docs[doc.name] || 0))?.note})).filter(c => c.how) : []
    const past = [this.#past(work), work.halfway && this.#halfway(work, work.halfway)].filter(Boolean).join('\n\n')
    this.#step(work, '기억과 스킬을 살피는 중'); await this.hermes.vet()
    if (work.left) work.messages.findLast(m => m.who === 'teacher').left = work.left // 고쳐서 다시 보낼 때 본다(#cutFrom)
    // 담당 설명도 전문을 이 일의 이름표로 가린 뒤에 줄인다. 이름을 가린 담당은 위임 표시에도 같은 번호를 쓴다.
    // 이 일을 맡은 에이전트가 있으면 그 글도 앱의 안내가 아니라 밖에서 온 글로 보아 함께 가린다. 자기에게 다시 맡기지 않게 목록에서는 뺀다.
    const mine = work.agent && this.hermes.agents().find(a => a.seat === work.agent), team = this.hermes.roles().filter(r => !r.made || r.seat !== work.agent), direction = this.#directionOf(work), over = work.messages.findLast(m => m.who === 'agent')?.skipped, texts = {text, past, ...(over && {넘긴것: over.join('\n')}), ...(work.left && {뒤에서: work.left}), ...(next && {이어서: next}), projects: projects.join(', '), project: work.project, direction: direction || ''}
    ;(await this.#veil(ended.map(m => ({text: `${m.row.slice(m.work.length + 3)}\n${spoken(m)}`, shut: this.#shut(work, m)})))).forEach((row, n) => { texts['일 결과 ' + n] = row.text })
    // 멈춘 첫 말의 앞머리도 목록에만 둔다. 분류가 없는 답을 받은 뒤에도 임시 제목은 보내지 않는다.
    if (work.named) texts.title = work.title
    else if (!first) texts.label = confirmedTitle(work)
    team.forEach(({label, does, skill}, i) => {
      if (skill) Object.assign(texts, {['담당' + i]: label, ['설명' + i]: does, ['스킬' + i]: skill})
    })
    if (work.agent && !mine) { delete work.agent; this.running.get(work.id).alone = true } // 맡았던 에이전트를 지웠거나, 그 글에 가릴 말이 있어 검사(vet)가 뺐다. 아테나가 잇고 한 번 알린다
    if (mine) Object.assign(texts, {agent: mine.title, own: `role-${mine.seat}`, brief: `맡은 일: ${mine.does}\n\n${mine.item ? this.hermes.learned().skills.find(s => s.id === mine.item.id).own : ''}`.trim()})
    const taught = Object.keys(texts).filter(key => /^(담당|설명|스킬)\d+$|^(agent|brief)$/.test(key))
    // 에이전트의 글도 배운 스킬이다. 모든 일의 이름표를 보므로, 이 일에 이미 준 글이고 그 뒤로 다른 일이 새 이름을 알지 않았으면(names) 그때 지운 것을 다시 쓴다.
    if (work.protect && taught.length) {
      const list = taught.map(key => texts[key]), mark = hashOf(JSON.stringify([list, this.#namesMark(work)]))
      if (this.nameless.get(work)?.mark !== mark) this.nameless.set(work, {mark, list: await this.#nameless(work.id, list)})
      this.nameless.get(work).list.forEach((text, n) => { texts[taught[n]] = text })
    }
    const out = await this.#send(work, texts)
    const roles = team.map((role, i) => {
      if (!role.skill) return role
      const does = out.texts['설명' + i]
      return {seat: role.seat, label: out.texts['담당' + i] === role.label ? role.label : '담당' + (i + 1),
        does: work.protect ? cut(does, 80) : does.slice(0, 80), skill: out.texts['스킬' + i] === role.skill ? role.skill : undefined}
    })
    await this.#ready(work)
    const recap = work.recap && out.texts.past
    if (recap) { work.messages.findLast(m => m.who === 'teacher').recap = true; await this.carry(work) } // recap은 고쳐서 다시 보낼 때 본다(#cutFrom)
    work.recap = false
    const forms = Object.values(work.desk.forms).filter(f => !f.shared).map(f => f.as), shared = Object.values(work.desk.forms).filter(f => f.shared).map(f => f.as)
    // 메인이 시킨 일은 메인이 지난 일을 이미 보았다. 바로 연 일은 첫 말에 스스로 보게 한다.
    const spoke = work.messages.filter(m => m.who === 'teacher'), look = !main && spoke.length === 1 && !spoke[0].via && pasts.length > 0
    // 에이전트의 글은 그 대화에 아직 주지 않았거나 바뀌었을 때만 보내고, 나머지 말에는 누구인지만 붙인다.
    this.#squeezed(work)
    const brief = mine && hashOf(`${work.session}\n${texts.agent}\n${texts.brief}`), fresh = mine && work.briefed !== brief
    if (fresh) work.messages.findLast(m => m.who === 'teacher').brief = true // 고쳐서 다시 보낼 때 본다(#cutFrom)
    const asked = work.messages.findLast(m => m.who === 'teacher'), newer = !first || work.messages.some(m => m.who === 'teacher' && m !== asked) ? asked.files.map(name => work.desk.sources[name]).filter(Boolean) : [] // 다시 보낼 때는 이미 놓여 있어 이번에 놓은 것(out)으로 세지 않는다
    const turned = this.#newDirection(work, direction)
    const prompt = prompts.general({out, work, recap, first, forms, shared, filled: work.documents.filter(d => d.versions.at(-1).localRoster && work.desk.files[d.name]).map(d => work.desk.files[d.name].name), raws: this.#raws(work).map(file => path.basename(file)), roles, look, changed: turnedBack.filter(({doc}) => work.desk.files[doc.name]?.sent === doc.versions.at(-1).hash).map(({doc, how}) => ({name: work.desk.files[doc.name].name, how})), fresh: newer, timed: Boolean(asked.timed), called: this.#called(work, text, team), late: this.#unguided(work), place: this.folders.told(work, this.running.get(work.id).beside),
      main: main ? {files: this.#given(work).map((name, n) => `f${n + 1} ${name}`), ended: ended.map((m, n) => prompts.numbered(m.work, out.texts['일 결과 ' + n]))} : null, agent: mine && {fresh, skill: out.texts.own === texts.own ? texts.own : ''}, plan: planOnly(work), planned: Boolean(work.messages.filter(m => m.who === 'teacher').at(-2)?.plan), direction: turned && out.texts.direction, passed: out.texts.넘긴것, left: out.texts.뒤에서, next: out.texts.이어서, auto: asked.auto})
    this.#step(work, 'AI의 답을 기다리는 중')
    const run = this.running.get(work.id), options = {budget: this.budget, text, roles, live: true, ...(turned && {direction})}; run.open = main // 메인의 도구는 답하는 동안만 받는다(#reply)
    const {raw, left, failed} = await finish(run, await this.#tell(work, prompt, out, options).catch(error => { run.open = false; throw error }), {asks: raw => summary(raw).asks.length > 0,
      // 명단이나 기억이 바뀌었으면 이 대화로 더 보내지 않고, 줄 세운 말이 있으면 그 말이 먼저다. 도구가 새 이름을 찾은 것(learned)은 막지 않는다. 이어 시키는 말에는 밖에서 온 글이 없다
      // 계획만 세우는 말의 할 일은 시작하라고 한 뒤에 할 것이다. 보호를 바꾸기로 했으면 앞의 상태로 더 보내지 않는다.
      able: () => !work.stale && !this.#naming(work) && !this.#waiting(work) && !planOnly(work) && work.shieldNext === undefined,
      again: () => { this.#step(work, '남은 할 일을 이어서 하는 중'); return this.#tell(work, prompts.more(), {...out, texts: {}, files: []}, {...options, direction: undefined, text: '', more: true}) }}).finally(() => { run.open = false })
    ended.forEach(m => { m.read = true; m.with = asked.at }); delete work.left; asking.saw = saw
    if (mine) work.briefed = brief
    const back = await this.#restoreTexts(work, {raw, ...left})
    let {text: answer, missed, ...more} = summary(back.texts.raw)
    const found = answer.match(first ? /(?:^|\n)\[[^\]\n]+\][ \t]*([^|\n]+)\|[ \t]*([^|\n]+)\s*$/ : /\n?\[분류\]\s*([^|\n]+)\|\s*([^\n]+)\s*$/) // 첫 답에는 [분류] 자리에 [세특]처럼 업무 이름을 적을 때가 있다
    if (found && !main && (first || !found.index || found[0][0] === '\n')) {
      answer = answer.slice(0, found.index).trim()
      const next = this.#projectName(found[1]), previous = work.project, title = work.title
      if (!work.projectChosen) {
        if (!work.aimed) work.project = next
        delete work.aimed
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
    await this.hermes.vet(); answer += this.#vetted()
    if (this.running.get(work.id).alone) answer += '\n\n이 일을 맡았던 에이전트가 없어 아테나가 이어서 했습니다. 지웠거나 꺼 둔 에이전트입니다.'
    const {changed, unknown: marks, skipped} = await this.#collect(work, '아테나가 만듦'), unknown = [...new Set([...prior, ...back.unknown, ...marks])]
    if (run.broke && !changed.length) answer += '\n\n문서 도구가 실패했고, 이번에 새로 만들거나 고친 문서는 없습니다.' // AI가 만들었다고 답할 때가 있다
    const undone = remaining(planOnly(work) ? [] : left.map((_, n) => back.texts[n]), run.full)
    return {text: answer + leftover(unknown) + untaken(skipped), ...more, documents: changed, ...(missed && {missed}), ...(failed ? {failed} : undone && {left: undone})}
  }

  // 짚은 곳을 고치고, 인원이나 금액처럼 다른 문서에도 적힌 사실이 바뀌었으면 이어서 다른 문서도 맞춘다.
  async #spot(work, text, spot) {
    const {related, paste, unknown, unsupported, ...done} = await this.#fresh(work, () => this.#edit(work, text, spot))
    if (unsupported) { // 줄이나 문단을 넣는 것처럼 선택한 곳의 글만 고쳐서는 안 되는 말. 고른 곳을 알려 주고 도구를 쓰는 보통 대화로 이어 한다
      work.messages.findLast(m => m.who === 'teacher').setuk = true // #go와 같다. 도구로 고치는 일이라 끊기면 이어서 한다
      return this.#general(work, `("${spot.document}"에서 ${picks(spot).map(p => `"${cut(p.shown || p.text, 200)}" (${p.spot})`).join(', ')}을 선택하고 한 말)\n${text}`, unknown)
    }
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
      return {...done, text: `${done.text}\n\n${rest.text}${rest.text.match(DRAFT) ? '' : own}`, asks: rest.asks, ...(rest.next && {next: rest.next}), numbers: [...done.numbers, ...rest.numbers.filter(n => !done.numbers.some(d => d.what === n.what && d.after === n.after))], documents: [...done.documents, ...rest.documents], ...(rest.missed && {missed: rest.missed, resume}), ...(rest.left && {left: rest.left}), ...(rest.failed && {failed: Object.assign(rest.failed, {resume})})}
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
    if (current.n !== spot.version) throw new WorkError('다른 프로그램에서 저장한 새 버전이 있습니다. 확인하고 다시 선택해 주세요.')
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
    const others = work.documents.filter(d => d !== doc).map(d => d.name).join(', '), direction = this.#directionOf(work)
    const out = await this.#send(work, {text, direction: direction || '', name: doc.name, shown, draft, others, ...Object.fromEntries(keys.map(key => ['자리 ' + key, spots[key]]))}, {files: given.length ? 'given' : false})
    const masked = Object.fromEntries(keys.map(key => [key, out.texts['자리 ' + key]]))
    // 함께 넣은 자료는 AI 폴더에 놓인 가린 사본을 글로 읽어 안내문에 넣는다. 잘라 보내면 틀린 값을 옮길 수 있어 길면 보내지 않는다.
    const material = []
    for (const name of given) {
      const as = work.desk.sources[name]
      if (!as) throw new WorkError(`${name}: 자료를 읽지 못했습니다. 다시 넣어 주세요.`)
      material.push({name: as, text: (await document({do: 'text', path: this.desk(work, SOURCES, as)}, this.running.get(work.id)).catch(error => {
        if (work.protect && !work.raw?.includes(name) || this.running.get(work.id)?.stopped) throw error
        return {text: '(글로 읽지 못하는 파일이다. 내용을 짐작하지 않는다.)'} // 보호를 끈 일과 원본 그대로 넣은 자료는 읽지 못하는 파일도 있다
      })).text})
    }
    if (material.reduce((n, f) => n + f.text.length, 0) > 30000) throw new WorkError('자료가 길어 선택한 곳과 함께 볼 수 없습니다. 넣은 자료는 이 일에 남아 있으니 선택을 해제하고 말로 시켜 주세요.')
    work.status = '고칠 글을 정하는 중'; this.save(work)
    this.#squeezed(work)
    const fresh = this.#newDirection(work, direction)
    const prompt = prompts.edit({out, work, picked, masked, sheet, shown, draft, others, cut, material, direction: fresh && out.texts.direction})
    prompt.text += '\n선택 밖은 문맥이다. 같은 문서에서 선택한 곳과 똑같은 사실을 함께 바꾸는 경우에만 그 값도 고치고 JSON의 "related"에 바뀐 사실을 명시하라. 선택 밖의 문장이나 모양은 바꾸지 않는다.'
    await this.hermes.vet()
    const plan = parseEdits(await this.#tell(work, prompt, out, {budget: 180, tools: false, ...(fresh && {direction})}), masked, picked)
    const {texts: real, unknown} = await this.#restoreTexts(work, {note: plan.note, why: plan.why || '', paste: plan.paste || '', related: plan.related || '', ...Object.fromEntries(plan.edits.map(e => ['자리 ' + e.spot, e.after])), ...Object.fromEntries(plan.formats.map((f, k) => ['모양 ' + k, f.text || '']))})
    plan.note = real.note
    plan.edits = plan.edits.map(e => ({spot: e.spot, before: spots[e.spot], after: real['자리 ' + e.spot]})).filter(e => e.before !== e.after)
    plan.formats = plan.formats.map((f, k) => ({...f, text: real['모양 ' + k]})) // 가린 이름을 짚었으면 실제 문서의 이름으로
    if (!plan.edits.length && !plan.formats.length) return {text: plan.note || '고칠 곳이 없습니다.', unknown, documents: [], unsupported: plan.unsupported}
    this.absorb(work)
    if (doc.versions.at(-1).n !== current.n) throw new WorkError('고치는 동안 다른 프로그램에서 문서가 바뀌었습니다. 다시 선택해 주세요.')
    work.status = '새 버전을 만드는 중'; this.save(work)
    const made = this.#nextFile(work, doc)
    const result = await document({do: 'apply', path: source, target: this.folder(work, VERSIONS, made.file), edits: plan.edits, formats: plan.formats}, this.running.get(work.id)).catch(error => { throw /^(쓸 수 없는 (함수|수식)입니다|엑셀이 읽지 못하는 수식입니다|여러 시트에 걸친 범위는)/.test(error.message) ? new WorkError('아테나가 엑셀에 넣을 수 없는 수식을 적어 고치지 못했습니다. 문서는 그대로입니다. 바꿀 값을 다시 말씀해 주세요.') : error }) // 엔진의 글은 AI가 고쳐 적으라고 쓴 것이다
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
  // hold: AI가 고친 것. 고치기 전에 묻기를 켰고 있던 문서를 고친 것이면, 교사의 파일도 판 목록도 그대로 두고 문서에 기다리는 판(doc.pending)으로만 적어 둔다.
  // 판 목록에는 교사의 파일에 들어간 판만 있어, 검산, 도구, 내보내기, 다음 요청은 적용된 것만 본다.
  // 새 문서, 예약한 일, 도구, 교사가 직접 누른 되돌리기는 묻지 않는다.
  #publish(work, doc, made, {hold = false, ...extra}) {
    const source = this.folder(work, VERSIONS, made.file), target = this.folder(work, RESULTS, doc.name), latest = doc.versions.at(-1)
    if (latest?.n > made.n) { fs.rmSync(source, {force: true}); throw new WorkError('그사이 다른 프로그램에서 저장한 새 버전이 있어 바꾸지 않았습니다. 확인하고 다시 해 주세요.') }
    flush(source) // 전원이 나가도 판이 빈 파일로 남지 않게 한다
    const version = {n: made.n, file: made.file, hash: hash(source), at: now(), ai: hold, ...(latest?.setuk && {setuk: latest.setuk}), ...extra}
    const tool = isTool(doc, version), canHold = hold && latest && !work.timed && !tool
    if (canHold && (this.running.get(work.id)?.linked?.pending || this.confirming?.())) {
      if (fs.existsSync(target) && hash(target) !== latest.hash && !this.#halved(target)) { fs.rmSync(source, {force: true}); throw new WorkError('다른 프로그램에서 저장한 내용이 있어 바꾸지 않았습니다. 새 버전을 확인하고 다시 말해 주세요.') }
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
    if (tool) fs.rmSync(target, {force: true}) // 도구는 교사의 결과 폴더에 두지 않는다. 거기서 눌러 열면 브라우저에서 가두지 않은 채 돈다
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
    keep(this.projectsFile, JSON.stringify(names))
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
    const directions = this.directions // 읽지 못하면 아무것도 바꾸기 전에 거절한다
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
    if (Object.hasOwn(directions, from)) {
      if (to) directions[to] = directions[from]
      delete directions[from]
      this.#saveDirections()
    }
    for (const work of members) this.#assignProject(work, to)
    const main = this.get(MAIN)
    if (main.projectHide?.length) {
      main.projectHide = this.#projectWords([...this.projects(), this.#directionText()], main.projectHide)
      this.save(main, main.updated)
      this.hermes.syncGuard()
    }
    this.emit('settings', {from, to}) // 대화로 바꿔도 화면이 쓰다 만 새 일의 프로젝트를 맞춘다
  }
  #savePlaces() {
    keep(this.placesFile, JSON.stringify(this.places))
  }
  // 폴더를 고른 때 보던 문서의 지금 판도 바로 둔다.
  async copyNow(id, name) { const work = this.get(id), doc = this.#doc(work, name); const put = await this.#copyOut(work, doc, doc.versions.at(-1)); this.save(work, work.updated); return put === true }
  setPlace(project, folder) {
    if (!project) throw new WorkError('프로젝트가 정해진 일에서만 함께 저장할 폴더를 고를 수 있습니다.')
    if (folder && this.inside(path.join(folder, 'x'))) throw new WorkError('아테나가 쓰는 폴더에는 사본을 둘 수 없습니다. 다른 폴더를 골라 주세요.')
    if (folder) this.places[project] = folder; else delete this.places[project]
    this.#savePlaces()
  }
  // 프로젝트마다 교사가 적어 둔 지침. 그 프로젝트의 모든 일이 따른다. 읽지 못하는 파일은 빈 것으로 보지 않고 덮어쓰지도 않으며, 쓸 때마다 다시 읽어 본다.
  #directions = null
  #directionText() { try { return fs.readFileSync(this.directionsFile, 'utf8') } catch (error) { if (error.code === 'ENOENT') return '{}'; throw error } }
  get directions() {
    if (this.#directions) return this.#directions
    let kept
    try {
      kept = JSON.parse(this.#directionText())
      if (Object.values(kept).some(text => typeof text !== 'string')) throw new Error('지침 파일의 모양이 다르다')
    } catch (error) { console.error(error); throw new WorkError('프로젝트 지침을 적어 둔 파일을 읽지 못했습니다. 파일은 고치지 않고 그대로 두었습니다.') }
    return this.#directions = Object.assign(Object.create(null), kept)
  }
  #saveDirections() {
    keep(this.directionsFile, JSON.stringify(this.directions))
  }
  // 프로젝트의 지침을 적는다. 비우면 없앤다. 일이 모두 빠져나가도 지침이 화면에서 사라지지 않게 프로젝트도 목록에 남긴다.
  setDirection(name, text) {
    text = String(text ?? '').replace(/\r/g, '').trim()
    if (text.length > 4000) throw new WorkError(`지침은 4,000자까지 적을 수 있습니다. 지금 ${text.length.toLocaleString('ko-KR')}자라 저장하지 않았습니다. 줄여서 다시 저장해 주세요.`)
    const directions = this.directions, project = this.addProject(name)
    if (text) directions[project] = text; else delete directions[project]
    this.#saveDirections()
    return project
  }
  // bare: 적어 둔 글만 보내기로 한 예약 일. 파일을 읽지 못했으면 undefined다. 지침이 없어진 것과 다르다.
  #directionOf(work) { if (work.bare) return ''; try { return this.directions[work.project] || '' } catch {} }
  // 이 대화가 아직 받지 않았거나 그 뒤에 바뀐 지침인지. 지침이 없어졌으면 받은 적이 있을 때만 알린다.
  #newDirection(work, text) {
    const {talk, text: had, faded} = work.direction || {}, here = talk === work.session && had
    return text ? here !== text || faded : text === '' && Boolean(here)
  }
  // 헤르메스가 대화의 앞부분을 요약으로 줄였으면(school-guard가 .squeezed로 알린다) 앞에서 한 번만 준 글을 다음 말에 다시 준다. 무엇을 다시 줄지는 여기서만 정한다.
  // 교사가 한 말은 앱을 거치지 않고 확장이 다시 전한다(.shrunk).
  #squeezed(work) {
    const note = this.hermes.home('school-agent', '대화', `${work.session}.squeezed`)
    if (!fs.existsSync(note)) return
    fs.rmSync(note); delete work.briefed // 에이전트의 글
    if (work.direction) work.direction.faded = true // 프로젝트 지침
  }
  // 교사의 결과 폴더에 놓은 판을 프로젝트의 사본 폴더에도 둔다. 거기 같은 이름의 파일이 아테나가 둔 것이 아니면 덮어쓰지 않고 다른 이름으로 둔다.
  #copyOut(work, doc, version) {
    const folder = work.project && this.places[work.project], source = this.folder(work, VERSIONS, version.file)
    if (!folder || isTool(doc)) return
    // 세특 초안은 통째로 내보내지 않는다(다른 곳에 저장과 같다). 엑셀은 열어 보고 세특이 아닐 때만 둔다.
    if (/\.xlsx$/i.test(doc.name)) return this.#setuk(work, doc.name, doc).then(out => {
      if (!version.setuk && doc.versions.at(-1) === version && out.path === source) {
        const put = this.#copyTo(work, doc, folder, source); try { this.save(work) } catch (error) { console.error(error) } return put
      }
    }).catch(error => {
      console.error(error); if (version.setuk || !this.works.has(work.id)) return
      work.messages = work.messages.filter(m => !(m.warn && m.copy === doc.name)); work.messages.push({who: 'app', at: now(), warn: true, copy: doc.name, text: `"${doc.name}" 문서를 읽지 못해 사본을 함께 저장할 폴더(${folder})에 두지 못했습니다. 폴더에는 이전 버전이 있을 수 있습니다.`}); this.save(work)
    }).catch(console.error)
    return this.#copyTo(work, doc, folder, source)
  }
  // 사본 폴더를 예약에 붙여도 앱이 둔 것을 새 파일로 받아 끝없이 돌지 않게, 둔 사본의 크기와 지문을 적어 두고 견준다. 이름을 바꾸거나 일을 지워도 알고, 교사가 고쳐 저장한 것은 새 파일이다.
  #copied() {
    const marks = new Set(fs.existsSync(this.copiesFile) ? fs.readFileSync(this.copiesFile, 'utf8').split('\n') : []), sizes = new Set([...marks].map(mark => mark.split(' ')[0]))
    return file => { try { const {size} = fs.statSync(file); return sizes.has(String(size)) && marks.has(`${size} ${hash(file)}`) } catch { return false } } // 읽지 못하는 파일은 넣을 때(sift) 까닭과 함께 가려낸다
  }
  #copyTo(work, doc, folder, source) {
    const {files: mine = {}, aside = []} = work.copied?.at === folder ? work.copied : {} // 폴더를 바꿨으면 거기 있는 것은 아테나가 둔 것이 아니다
    for (const m of work.messages) if (m.copy === doc.name) delete m.warn // 이 문서의 앞 알림은 지난 일이 된다
    try {
      const {name, ext} = path.parse(doc.name), target = path.join(folder, doc.name)
      let to = target, n = 0
      const free = at => !fs.existsSync(at) || at === target && mine[doc.name] && doc.versions.some(v => v.hash === hash(at)) || hash(at) === mine[path.basename(at)] && (at === target || !work.documents.some(d => d.name === path.basename(at))) // 앞서 둔 그대로거나, 둔 것이 이 문서의 앞 판으로 돌아가 있으면(작업 폴더를 되돌렸다) 바꾼다. 그 이름의 다른 문서가 있으면 그 문서의 자리다
      while (!free(to)) to = path.join(folder, `${name} (아테나 ${++n})${ext}`)
      fs.appendFileSync(this.copiesFile, `${fs.statSync(source).size} ${hash(source)}\n`); put(source, to)
      const fresh = !mine[path.basename(to)] // 앞서 따로 둔 그대로인 파일을 바꾼 것이면 또 알리지 않는다
      work.copied = {at: folder, files: {...mine, [path.basename(to)]: hash(source)}, aside: [...aside.filter(name => name !== doc.name), ...(to === target ? [] : [doc.name])]} // files: 둔 파일의 이름과 지문. 그대로면 덮어도 된다. aside: 교사의 파일을 피해 다른 이름으로 둔 문서
      if (to !== target && fresh) work.messages.push({who: 'app', at: now(), warn: true, copy: doc.name, text: `함께 저장할 폴더에 같은 이름의 다른 파일이 있어 "${path.basename(to)}"로 따로 두었습니다.`})
      return true
    } catch (error) { console.error(error); work.messages.push({who: 'app', at: now(), warn: true, copy: doc.name, text: `"${doc.name}"의 사본을 함께 저장할 폴더(${folder})에 두지 못했습니다. ${error.code === 'ENOSPC' ? '그 자리의 저장 공간이 가득 찼습니다. ' : ''}결과는 그대로 있습니다. 파일이 열려 있으면 닫아 주세요. 폴더가 그대로 있는지도 확인하고, 옮겼으면 문서 위의 "함께 저장" 단추에서 다시 골라 주세요.`}) }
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
    if (!filling && last.n !== version) throw new WorkError('그사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
    this.undoing = true
    try {
      const made = this.#nextFile(work, doc), target = this.folder(work, VERSIONS, made.file)
      const {filled, changed} = await document({...ask, path: this.folder(work, VERSIONS, last.file), target})
      if (this.running.has(id) || this.works.get(id) !== work || doc.versions.at(-1) !== last || this.#held(work)) {
        fs.rmSync(target, {force: true})
        throw new WorkError('그사이 일이 바뀌었습니다. 확인하고 다시 눌러 주세요.')
      }
      const note = filling ? '학생 명단으로 채움' : '직접 고침'
      // 직접 입력한 글은 다음 전송 전에 다시 가려 본다. 빈 줄 추가와 삭제는 앞 판의 확인 상태를 잇는다.
      const reviewed = !['replace', 'add_paragraph'].includes(ask.op) && !needsReview(last)
      this.#publish(work, doc, made, {note, hold: false, reviewed, ...(filling ? {localRoster: true} : localRoster(last))})
      work.messages.push({who: 'app', at: now(), text: filling ? `"${name}" 문서에 학생 ${filled}명의 명단을 채웠습니다.` : `"${name}" 문서에서 선택한 곳을 직접 고쳤습니다.`})
      this.save(work)
      return {version: made.n, ...(filling && {filled}), ...(changed?.[0]?.loose && {loose: true})}
    } finally { this.undoing = false }
  }
  // 확인을 기다리던 판을 교사의 파일에 적용한다.
  accept(id, name) {
    const work = this.get(id)
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 적용해 주세요.')
    this.absorb(work) // 그 사이 한글에서 고쳐 저장했으면 기다리던 판은 여기서 버려진다
    const doc = this.#doc(work, name), held = doc.pending
    if (!held) throw new WorkError('적용할 내용이 없습니다. 그사이 문서가 바뀌었으면 새 버전을 확인하고 다시 시켜 주세요.')
    this.#applyPending(work, doc)
    work.messages.push({who: 'app', at: now(), text: `"${name}" 문서에 바꾼 내용을 적용했습니다.`, applied: true}); this.save(work); this.#resume()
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
        failed.push({name, error: '다른 프로그램에서 저장한 새 버전이 있어 대기하던 내용을 적용하지 않았습니다.'})
        continue
      }
      try { this.#applyPending(work, doc); applied.push(name) }
      catch (error) { failed.push({name, error: error.message}) }
    }
    if (applied.length) {
      work.messages.push({who: 'app', at: now(), text: `문서 ${applied.length}개에 바꾼 내용을 적용했습니다.`, applied: true})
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
    work.messages.push({who: 'app', at: now(), rejected: name, text: `"${name}" 문서를 바꾸지 않고 그대로 두었습니다.`}); this.save(work); this.#resume()
  }
  // 새 판을 교사의 결과 폴더에 놓는다. 그 자리의 파일이 latest와 다르면(한글에서 저장함) 바꾸지 않는다. drop: 못 놓았을 때 새 판 파일을 지울지.
  #place(work, doc, source, latest, drop) {
    const target = this.folder(work, RESULTS, doc.name), aside = this.folder(work, VERSIONS, doc.name, `옮김-${randomUUID()}`)
    let moved = false
    try {
      if (fs.existsSync(target)) {
        if (!latest && hash(target) === hash(source)) return // 놓은 뒤 적기 전에 꺼졌던 것이다
        if (this.#halved(target)) {
          setAside(target); work.waiting = work.waiting?.filter(name => !same(name, doc.name))
          work.messages.push({who: 'app', at: now(), text: `"${doc.name}" 파일이 저장하다 만 채로 깨져 있어, 결과 폴더의 "깨진 파일" 폴더로 옮기고 새로 놓았습니다.`})
        } else { fs.renameSync(target, aside); moved = true }
        if (moved && hash(aside) !== latest?.hash) throw new WorkError('다른 프로그램에서 저장한 내용이 있어 바꾸지 않았습니다. 새 버전을 확인하고 다시 말해 주세요.')
      }
      put(source, target, true)
    } catch (error) {
      if (drop) fs.rmSync(source, {force: true})
      this.#recover(work, doc)
      if (error instanceof WorkError) throw work.locked?.includes(doc.name) ? new WorkError(SEALED) : error
      const [placement, reason] = ['EBUSY', 'EPERM', 'EACCES'].includes(error.code)
        ? ['locked', '문서가 열려 있거나 쓰기 권한이 없습니다. 문서를 닫고 권한을 확인한 뒤']
        : error.code === 'ENOSPC' ? ['space', '저장 공간이 부족합니다. 공간을 확보한 뒤']
          : ['other', '파일을 바꾸지 못했습니다. 저장 위치를 확인한 뒤']
      throw Object.assign(new WorkError(reason + (drop ? ' 다시 시도해 주세요.' : ' 적용을 눌러 주세요. 새 버전은 보관했습니다.')), {placement})
    }
    if (moved && hash(aside) === latest.hash) fs.rmSync(aside, {force: true}) // 그 사이 달라졌으면 남겨 두고 다음에 판으로 올린다
  }
  // 저장하다 전원이 나가 깨진 결과 파일인지. 교사가 저장한 것은 온전한지로 가린다. 한글이 저장하는 도중이면 윈도에서는 옮겨지지 않지만, 방금 바뀐 것은 도중으로 보고 그대로 둔다.
  #halved(file) { const data = fs.readFileSync(file); return !whole(path.basename(file), data) && !sealed(data) && Math.abs(Date.now() - fs.statSync(file).mtimeMs) > 60000 }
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
        try { swap(aside, target, true) } catch (error) {
          if (error.code !== 'EEXIST') throw error
          back = false
        }
        if (!back && !doc.versions.some(v => v.hash === digest)) {
          const made = this.#nextFile(work, doc)
          fs.copyFileSync(aside, this.folder(work, VERSIONS, made.file), fs.constants.COPYFILE_EXCL); flush(this.folder(work, VERSIONS, made.file))
          doc.versions.push({n: made.n, file: made.file, hash: digest, at: now(), note: '다른 프로그램에서 고쳐 저장함', ai: false, reviewed: false, ...localRoster(doc.versions.at(-1)), ...(doc.versions.at(-1)?.setuk && {setuk: doc.versions.at(-1).setuk})})
          this.save(work)
        }
        fs.rmSync(aside, {force: true})
      } catch (error) { console.error(error) }
    }
  }
  // 결과 폴더에서 새로 생기거나 달라진 문서를 새 판으로 이어받는다.
  // quick: 창으로 돌아올 때마다 보는 것이라, 지난번에 본 뒤로 시각과 크기가 그대로인 문서는 다시 읽지 않는다.
  absorb(work, note = '다른 프로그램에서 고쳐 저장함', quick = false) {
    const changed = [], waiting = [], folder = this.folder(work, RESULTS)
    for (const doc of work.documents) this.#recover(work, doc)
    const locked = [] // 다시 봐도 읽을 수 없는 것
    for (const name of fs.readdirSync(folder).sort()) {
      const file = path.join(folder, name)
      if (/^[~.]/.test(name) || !/\.(hwpx?|xlsx?|pptx?|docx?|pdf)$/i.test(name) && !work.documents.some(d => same(d.name, name))) continue // 앱이 올린 것은 어느 형식이든 고친 것을 이어받고, 교사가 새로 둔 것은 문서만 받는다
      const stat = fs.statSync(file), stamp = `${stat.mtimeMs}/${stat.ctimeMs}/${stat.size}`
      if (!stat.isFile() || quick && this.looked.get(file) === stamp) continue
      let doc = work.documents.find(d => same(d.name, name))
      let data
      try { data = fs.readFileSync(file) } catch { waiting.push(name); continue } // 저장 중인 파일은 다음에 본다
      if (!whole(name, data)) { waiting.push(name); if (sealed(data)) locked.push(name); continue }
      if (doc?.versions.at(-1)?.hash === hashOf(data)) { this.looked.set(file, stamp); continue }
      if (doc?.pending) { this.#unhold(work, doc); setImmediate(() => this.#resume()); work.messages.push({who: 'app', at: now(), warn: true, text: `"${doc.name}" 문서를 다른 프로그램에서 고쳐 저장하셔서, 저장하신 문서를 쓰고 기다리던 고친 내용은 버렸습니다. 고친 내용이 필요하면 다시 시켜 주세요.`}) }
      const fresh = !doc
      doc ??= {name, versions: []}
      const made = this.#nextFile(work, doc), target = this.folder(work, VERSIONS, made.file)
      fs.mkdirSync(path.dirname(target), {recursive: true})
      fs.writeFileSync(target, data, {flag: 'wx', flush: true}); this.looked.set(file, stamp) // 적지 못했으면 본 것으로 치지 않고 다음에 다시 본다
      doc.versions.push({n: made.n, file: made.file, hash: hashOf(data), at: now(), note, ai: false, reviewed: false, ...localRoster(doc.versions.at(-1)), ...(doc.versions.at(-1)?.setuk && {setuk: doc.versions.at(-1).setuk})})
      if (!fresh) this.#copyOut(work, doc, doc.versions.at(-1)) // 함께 저장할 폴더에 고치기 전 것이 남지 않게 한다. 교사가 새로 둔 파일은 내보내지 않는다
      if (fresh) { work.documents.push(doc); this.emit('count', `made_${path.extname(doc.name).slice(1).toLowerCase()}`) }
      changed.push({name: doc.name, version: made.n})
    }
    const before = JSON.stringify([work.waiting || [], work.locked || []])
    work.waiting = waiting; work.locked = locked
    if (changed.length || before !== JSON.stringify([waiting, locked])) this.save(work)
    return changed
  }

  async view(id, name, n) {
    const work = this.get(id), doc = this.#doc(work, name)
    const version = doc.pending && doc.pending.n === n ? doc.pending : doc.versions.find(v => v.n === n) || doc.versions.at(-1) // 기다리는 판은 그 번호로 물을 때만 보인다
    if (isTool(doc, version)) return {version: version.n, html: null, tool: {about: version.about || '', uses: (version.uses || []).map(u => u?.name || null)}}
    if (!/\.(hwpx|xlsx|pptx)$/i.test(name)) { const seen = await peek(this.folder(work, VERSIONS, version.file)); return {version: version.n, html: null, media: seen.media, peek: seen} }
    const {html, spots, setuk, grade} = await this.#opened(this.folder(work, VERSIONS, version.file), version.hash), kind = draftKind({setuk, grade})
    if (kind && !version.setuk) { version.setuk = kind; this.save(work, work.updated) }
    if (grade) {
      const astray = version.astray || doc.versions.findLast(v => v.astray)?.astray || []
      for (const row of this.#scored(work, name, grade.rows)) row.astray = astray.includes(hashOf(row['답안']))
    }
    // 교사가 고친 뒤 AI가 옛 글로 되돌리면 다시 확인받는다. 최신 판에 없는 글의 확인은 거둔다.
    if (setuk && work.sure?.[name] && version === doc.versions.at(-1)) { const now = setuk.rows.map(row => this.#sureMark(row)); work.sure[name] = work.sure[name].filter(mark => now.includes(mark)) }
    for (const row of setuk?.rows || []) row.sure = !row.noEvidence && Boolean(row['세특']) && Boolean(work.sure?.[name]?.includes(this.#sureMark(row)))
    return {version: version.n, html, spots, setuk, grade, changes: await this.#changes(work, doc, version), prior: this.#base(doc, version)?.n}
  }
  // 교사가 넣은 자료. 이 PC에 둔 사본을 보이기만 하고 AI에는 가지 않는다.
  viewGiven(id, name) { return peek(this.folder(this.get(id), SOURCES, path.basename(name))) }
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
  // 같은 글이라도 영역이 바뀌면 다시 확인받는다. 세특은 전에 한 확인이 풀리지 않게 예전 표시 그대로 둔다.
  #sureMark(row) { return hashOf(JSON.stringify([row.spot, ...['학번', '이름', '세특', '근거'].map(k => row[k]), ...(row.area && row.area !== '세특' ? [row.area] : [])])) }
  sure({id, name, row, on}) {
    if (on && (row.noEvidence || !row['근거']?.trim() || !row['세특']?.trim())) throw new WorkError('근거와 초안이 있는 학생만 확인할 수 있습니다.')
    const work = this.get(id), mark = this.#sureMark(row), rest = (work.sure?.[name] || []).filter(m => m !== mark)
    this.#doc(work, name); work.sure = {...work.sure, [name]: on ? [...rest, mark] : rest}
    this.save(work)
  }
  // 교사가 채점표에서 정한 점수. AI가 쓰는 엑셀이 아니라 일 기록에 적으므로 AI는 바꿀 수 없다. 화면에서 교사가 누를 때만 부른다. off면 지운다.
  score({id, name, row, score, off}) {
    const no = !off && cannotScore(row, score)
    if (no) throw new WorkError(no)
    const work = this.get(id), key = scoreKey(row), {[key]: had, ...rest} = work.grades?.[name] || {}
    this.#doc(work, name)
    work.grades = {...work.grades, [name]: off ? rest : {...rest, [key]: {score, mark: scoreMark(row), hint: row['제안 점수'], at: now()}}}
    if (work.asked?.[name]) work.asked = {...work.asked, [name]: work.asked[name].filter(a => scoreKey(a) !== key)} // 말로 올려 둔 점수보다 직접 정한 것이 먼저다
    this.save(work)
  }
  // 줄마다 정한 점수(score)를 잇는다. 정한 뒤에 답안이나 기준이 바뀌었으면 지난 점수(was)로만 보인다.
  #scored(work, name, rows) {
    for (const row of rows) {
      const had = work.grades?.[name]?.[scoreKey(row)], fits = !row.blocked && had?.mark === scoreMark(row)
      Object.assign(row, {score: fits ? had.score : undefined, was: fits ? undefined : had?.score})
    }
    return rows
  }
  // AI의 도구로 정한 점수를 읽거나, 교사가 말로 정한 점수를 화면에 올린다(asked). 여기서 정하지는 않는다. 답안 속 부탁에 AI가 넘어가도 점수가 되지 않게 마지막은 교사가 누른다(scoreAsked).
  // AI 폴더의 표를 읽어 AI에게는 거기 적힌 가명을 그대로 돌려주고, 정한 점수와는 실명으로 되돌려 잇는다.
  async #scores(work, as, {do: what, rows: said}) {
    const {grade} = await document({do: 'setuk', path: this.desk(work, RESULTS, as)}), real = ['학번', '이름', '항목', '답안', '채점 기준']
    if (!grade) throw new WorkError('채점표가 아니다. grade_check로 머리 칸을 본다.')
    const {texts} = await this.#restoreTexts(work, {name: as, ...Object.fromEntries(grade.rows.flatMap((row, n) => real.map(k => [n + k, row[k]])))})
    const name = Object.entries(work.desk.files).find(([, copy]) => same(copy.name, as))?.[0] ?? safe(texts.name)
    const rows = this.#scored(work, name, grade.rows.map((row, n) => ({...row, ...Object.fromEntries(real.map(k => [k, texts[n + k]])), told: row}))), waits = work.asked?.[name] || []
    if (what === 'score_ask') {
      if (!said?.length) throw new WorkError('rows에 교사가 말한 점수를 적는다.')
      const list = said.map(({number, name: who, item, score}) => {
        const found = rows.filter(({told}) => (!number || told.학번 === number) && told.이름 === who && told.항목 === item), [row] = found
        const no = !row ? '채점표에서 찾지 못했다. 채점표에 적힌 그대로 적는다.' : found.length > 1 ? '같은 줄이 여럿이라 누구인지 모른다. 학번도 적는다.' : cannotScore(row, score)
        if (no) throw new WorkError(`${[number, who, item].filter(Boolean).join(' ')}: ${no} 아무 점수도 올리지 않았다.`)
        return {학번: row.학번, 이름: row.이름, 항목: row.항목, score, was: row.score ?? row.was, mark: scoreMark(row), same: Boolean(row['제안 점수']) && Number(row['제안 점수'].replace(/\s*점$/, '')) === score}
      })
      const keys = new Set(list.map(scoreKey)), next = [...waits.filter(a => !keys.has(scoreKey(a))), ...list]
      if (next.length > 10) throw new WorkError(`점수는 화면에 10개까지만 올려 둔다${waits.length ? `(누르기를 기다리는 것 ${waits.length}개)` : ''}. 아무 점수도 올리지 않았다. 교사에게 화면의 "점수 매기기"에서 하나씩 정해 달라고 알린다.`)
      work.asked = {...work.asked, [name]: next}; this.save(work)
      return `점수 ${list.length}개를 화면에 올렸다. 아직 정해지지 않았다. 교사에게 "이대로 정하기"를 눌러 달라고 알린다.`
    }
    const items = [...new Map(grade.rubric.map(item => [item.항목, item])).values()], people = new Map()
    for (const {told, score, was} of rows) {
      const who = `${told.학번} | ${told.이름}`
      people.set(who, {...people.get(who), [told.항목]: `${score ?? (was == null ? '-' : '?' + was)} / ${told['제안 점수'] || '-'}`})
    }
    const mean = list => list.length ? `평균 ${Math.round(list.reduce((a, b) => a + b, 0) / list.length * 100) / 100} (${list.length}명)` : '없음'
    const done = rows.filter(r => r.score !== undefined).length, stale = rows.filter(r => r.was !== undefined).length
    return [`학생 ${people.size}명 × ${items.length}항목. 정함 ${done}, 다시 볼 것 ${stale}, 남음 ${rows.length - done - stale}${waits.length ? `, 올려 두고 교사가 아직 누르지 않은 것 ${waits.length}` : ''}`,
      '칸마다 정한 점수 / 제안 점수다. -는 없음, ?가 붙은 것은 정한 뒤에 답안이나 기준이 바뀌어 교사가 다시 볼 지난 점수다.',
      `학번 | 이름 | ${items.map(i => i.항목).join(' | ')}`, ...[...people].map(([who, cells]) => `${who} | ${items.map(i => cells[i.항목] || '줄 없음').join(' | ')}`),
      ...items.map(i => { const mine = rows.filter(r => r.told.항목 === i.항목); return `${i.항목}(배점 ${i.배점 ?? '모름'}): 정한 점수 ${mean(mine.map(r => r.score).filter(s => s !== undefined))}, 제안 ${mean(mine.map(r => r.told['제안 점수']).filter(s => s && !isNaN(s)).map(Number))}` })].join('\n')
  }
  // 말로 정해 올려 둔 점수를 교사가 화면에서 정하거나(이대로 정하기) 버린다(no). 올린 뒤에 답안이나 기준이 바뀐 줄은 정하지 않고 알린다.
  async scoreAsked({id, name, no}) {
    const work = this.get(id), list = work.asked?.[name], left = []
    const rows = no ? [] : (await this.#setuk(work, name)).grade?.rows || []
    if (!list || work.asked[name] !== list) throw new WorkError('이미 답했거나 바뀐 점수입니다. 다시 봐 주세요.')
    if (!no) for (const a of list) {
      const row = rows.find(r => scoreKey(r) === scoreKey(a))
      if (row && !row.blocked && scoreMark(row) === a.mark) this.score({id, name, row, score: a.score}); else left.push([a.학번, a.이름, a.항목].filter(Boolean).join(' '))
    }
    const {[name]: gone, ...rest} = work.asked; work.asked = rest; this.save(work)
    return {done: no ? 0 : list.length - left.length, left}
  }
  async #setuk(work, name, doc = this.#doc(work, name)) {
    const version = doc.versions.at(-1), path = this.folder(work, VERSIONS, version.file)
    const {setuk, grade} = await document({do: 'setuk', path}), kind = draftKind({setuk, grade})
    // 외부에서 저장했거나 이전 앱에서 만든 판은 분류가 없을 수 있다. 한 번 인식한 뒤에는 머리글이 달라져도 유지한다.
    let changed = false, protectedDraft = false
    for (const v of doc.versions) {
      if (v.setuk === undefined || protectedDraft && !v.setuk) {
        v.setuk = protectedDraft || (v === version ? kind : draftKind(await document({do: 'setuk', path: this.folder(work, VERSIONS, v.file)})))
        changed = true
      }
      protectedDraft ||= v.setuk
      if (v === version) break
    }
    if (kind && !version.setuk) { version.setuk = protectedDraft = kind; changed = true }
    if (changed) this.save(work, work.updated)
    return {path, rows: setuk?.rows || [], grade, protectedDraft}
  }
  // 업무 견본 "세특 점검"이 읽는 것. path가 있으면 교사가 고른 표를, 없으면 아테나가 가장 최근에 만든 점검 결과를 읽는다.
  // given: 맡길 때 넘긴 자료의 이름. 그 자료가 든 일의 결과만 본다. 다른 과목이나 반을 맡긴 일의 결과가 붙지 않게 한다.
  async written(file, given) {
    if (file) return {name: path.basename(file), ...await document({do: 'written', path: file})}
    const made = this.list().filter(work => given && fs.existsSync(this.folder(work, SOURCES, `${path.basename(String(given))}.csv`))).flatMap(work => work.documents.filter(d => /^세특 점검 결과.*\.xlsx$/i.test(d.name)).map(d => ({work, name: d.name, version: d.versions.at(-1)}))).sort((a, b) => b.version.at.localeCompare(a.version.at))[0]
    if (!made) throw new WorkError('아직 점검 결과가 없습니다. 아테나가 일을 마친 뒤에 다시 눌러 주세요.')
    return {name: made.name, ...await document({do: 'written', path: this.folder(made.work, VERSIONS, made.version.file)})}
  }
  // 확인한 학생만 담은 엑셀을 target에 만든다. 채점표면 정한 점수만 담는다. form(나이스에서 받은 양식)이 있으면 그 양식에 채우고, 그때 target이 없으면 무엇이 바뀔지만 알려 준다. mark는 그때 본 양식의 지문이다.
  async saveSure({id, name, n}, target, form, mark) {
    if (target && this.inside(target)) throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
    const work = this.get(id)
    if (!this.running.has(id)) this.absorb(work)
    if (this.#doc(work, name).versions.at(-1).n !== n) throw new WorkError('그새 문서가 바뀌었습니다. 다시 확인하고 내보내 주세요.')
    const {path, rows, grade} = await this.#setuk(work, name), spots = rows.filter(row => !row.noEvidence && row['근거']?.trim() && row['세특'] && work.sure?.[name]?.includes(this.#sureMark(row))).map(row => row.spot)
    if (this.#doc(work, name).versions.at(-1).n !== n) throw new WorkError('그새 문서가 바뀌었습니다. 다시 확인하고 내보내 주세요.')
    if (grade) {
      const scores = Object.fromEntries(this.#scored(work, name, grade.rows).filter(r => r.score !== undefined).map(r => { const {score, hint, at} = work.grades[name][scoreKey(r)]; return [r.spot, {score, hint, at: new Date(at).toLocaleString('sv-SE').slice(0, 16)}] }))
      if (!Object.keys(scores).length) throw new WorkError('정한 점수가 없습니다.')
      await document({do: 'grade', path, target, scores}); this.#took([target])
      return Object.keys(scores).length
    }
    if (!spots.length) throw new WorkError('확인한 학생이 없습니다.')
    const out = await document({do: 'setuk', path, spots, ...(target && {target}), ...(form && {form, mark: mark || ''})}); if (target) this.#took([target])
    return form ? out : spots.length
  }
  // 제출 전 검산은 PC에 있는 원본과 사진에서 이미 읽은 글만 쓴다. 고친 원본(from)은 맨 앞 판으로 본다.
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
      before: Object.fromEntries(docs.map(d => [d.name, [...(given.includes(d.from) && office(d.from) ? [this.folder(work, SOURCES, d.from)] : []), ...d.versions.slice(0, -1).map((_, n) => at(d, n))]])),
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
    const work = this.get(id), no = () => new WorkError('이곳은 따로 되돌릴 수 없습니다. 문단이나 표의 줄, 열을 넣거나 지운 곳과 수식 칸은 말로 시키거나 버전 전체를 되돌려 주세요.')
    if (this.running.has(id) || this.undoing) throw new WorkError(this.undoing ? '앞의 되돌리기가 끝나면 다시 눌러 주세요.' : '지금 하는 일이 끝나면 되돌려 주세요.')
    this.undoing = true // 한 번에 하나씩만 되돌린다. 둘이 같은 판에서 시작하면 뒤의 것이 앞의 것을 덮는다
    try { return await this.#undo(work, name, n, index, no) } finally { this.undoing = false }
  }
  async #undo(work, name, n, index, no) {
    this.absorb(work)
    const doc = this.#doc(work, name), last = doc.versions.at(-1), prior = this.#base(doc, last), sheet = /\.xlsx$/i.test(name)
    if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    if (last.n !== n) throw new WorkError('그사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
    const c = prior && (await this.#changes(work, doc, last))?.[index], was = c && (c.was === undefined ? c.spot : c.was)
    if (!c?.spot || !was || c.revertable === false) throw no() // 넣거나 지운 문단과 줄은 한쪽에 자리가 없다
    const [mine, old] = await Promise.all([last, prior].map(v => document({do: 'open', path: this.folder(work, VERSIONS, v.file)})))
    const before = mine.spots?.[c.spot] ?? (sheet ? '' : undefined), whole = old.spots?.[was] ?? (sheet ? '' : undefined)
    let after = whole
    if (c.line != null && typeof before === 'string' && typeof whole === 'string') { // 문단 안의 한 줄만 되돌린다
      const lines = before.split('\n'), olds = whole.split('\n')
      if (lines.length !== olds.length) throw no()
      lines[c.line] = olds[c.line]; after = lines.join('\n')
    }
    if (typeof before !== 'string' || typeof after !== 'string' || !sheet && before === after) throw no()
    if (this.running.has(work.id) || doc.versions.at(-1) !== last) throw new WorkError('그사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
    const made = this.#nextFile(work, doc)
    const edit = {spot: c.spot, before, after, undo: true, ...(sheet && {was, restore: this.folder(work, VERSIONS, prior.file)})}
    await document({do: 'apply', path: this.folder(work, VERSIONS, last.file), target: this.folder(work, VERSIONS, made.file), edits: [edit]})
    this.#publish(work, doc, made, {note: '바뀐 곳 하나를 되돌림', reviewed: !needsReview(last) && !needsReview(prior), ...localRoster(last), ...localRoster(prior), base: prior.n, ...(last.changes && {changes: last.changes.filter((_, k) => k !== index)})}) // 짚어 고친 판은 적어 둔 바뀐 곳에서 이것만 뺀다
    const restored = c.line != null ? c.before : after
    const detail = last.localRoster || prior.localRoster ? '.' : `: ${restored.slice(0, 40)}${restored.length > 40 ? '…' : ''}`
    work.messages.push({who: 'app', at: now(), text: `"${name}" 문서에서 바뀐 곳 하나를 이전 버전의 글로 되돌렸습니다${detail}`, restored: true}); this.save(work)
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
  // 앞의 판(old)을 새 판으로 올린다
  #raise(work, doc, old, more) {
    const made = this.#nextFile(work, doc)
    fs.copyFileSync(this.folder(work, VERSIONS, old.file), this.folder(work, VERSIONS, made.file), fs.constants.COPYFILE_EXCL)
    this.#publish(work, doc, made, {note: `버전 ${old.n} 상태로 되돌림`, reviewed: !needsReview(old), ...localRoster(old), ...(old.unknown && {unknown: old.unknown}), ...(old.uses && {about: old.about, uses: old.uses}), ...(old.made && {made: old.made}), ...more})
    return made
  }
  async restore(id, name, n) {
    const work = this.get(id), versions = () => work.documents.filter(d => !isTool(d)).map(d => d.versions.at(-1).n).join() // 도구의 판은 문서끼리 견준 물음과 무관하다
    if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 되돌려 주세요.')
    this.absorb(work)
    if (this.#held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
    const doc = this.#doc(work, name), old = doc.versions.find(v => v.n === n)
    if (!old) throw new WorkError('없는 버전입니다.')
    const was = doc.versions.at(-1), made = this.#raise(work, doc, old); this.emit('count', 'restore')
    if (isTool(doc)) return made.n // 도구는 다른 문서와 값을 견주지 않는다
    work.messages.push({who: 'app', at: now(), text: `"${name}" 문서를 버전 ${n} 상태로 되돌렸습니다.`, restored: true}); this.save(work) // 되돌렸다는 줄은 늘 남긴다. 없으면 대화 끝의 답과 문서가 서로 다른 말을 한다
    const at = versions(), said = work.messages.length
    // 다른 문서는 저절로 고치지 않고, 어긋난 곳을 알려 어느 쪽에 맞출지 묻는다.
    const rest = this.#others(work, doc), {list} = !OFFICE.test(name) ? {list: []} : await document({do: 'differ', old: this.folder(work, VERSIONS, was.file), new: this.folder(work, VERSIONS, made.file), ...rest}).catch(error => { console.error(error); return {list: null} })
    const still = !this.running.has(id) && versions() === at && work.messages.length === said
    const blind = !list && Object.keys({...rest.others, ...rest.said}).length
    if (still && (blind || list?.length)) { // 살필 것이 생기면 위의 줄을 물음이 달린 답으로 바꾼다. 지난 판끼리 견준 물음은 이어 가지 않는다
      const {asks: open = [], skipped} = work.messages.findLast(m => m.who === 'agent') || {}, asks = open.filter(a => !a.differ)
      const told = {who: 'agent', at: now(), text: `"${name}" 문서를 버전 ${n} 상태로 되돌렸습니다.${blind ? ' 다른 문서와 값이 어긋나는지는 확인하지 못했습니다. 날짜, 인원, 금액을 직접 확인해 주세요.' : ''}`, asks, ...(skipped && {skipped})}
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
  // 교사가 지우거나 이름을 바꿔 없어졌으면 최신 판을 다시 놓고 연다.
  file(id, name) {
    const work = this.get(id), doc = this.#doc(work, name), target = this.folder(work, RESULTS, doc.name)
    if (isTool(doc)) throw new WorkError('도구는 아테나 안에서만 열 수 있습니다.')
    if (!fs.existsSync(target)) put(this.folder(work, VERSIONS, doc.versions.at(-1).file), target, true)
    return target
  }
  // 작년 문서를 새 일로 다시 만들 때 넘길 파일(n: 지난 판의 번호)과 그 일에서 가려 온 말
  remake(id, name, n) {
    const work = this.get(id), old = n && this.#doc(work, name).versions.find(v => v.n === n)
    return {file: old ? this.folder(work, VERSIONS, old.file) : this.file(id, name), hide: this.#known(work, false).hide}
  }
  // 다른 곳에 저장할 파일. 저장 창이 열린 사이 바뀌지 않게 지금 최신 판의 파일을 준다. 세특 초안은 확인한 학생만 내보내야 해서(saveSure) 통째로 저장하지 않는다.
  async copyable(id, name) {
    const work = this.get(id); this.absorb(work, undefined, true) // AI가 일하는 사이 교사가 한글에서 저장한 것까지
    if (/\.xlsx$/i.test(name)) {
      const file = await this.#setuk(work, name)
      if (file.protectedDraft === 'grade') throw new WorkError('채점표는 AI의 제안이 들어 있어 통째로 저장하지 않습니다. 점수를 정한 뒤 "정한 점수만 엑셀로 내보내기"로 내보내 주세요.')
      if (file.protectedDraft) throw new WorkError('세특, 행발, 창체 초안은 통째로 저장하지 않습니다. 학생별로 확인한 뒤 "확인한 학생만 엑셀로 내보내기"로 내보내 주세요.')
      return file.path
    }
    const doc = this.#doc(work, name)
    if (isTool(doc)) throw new WorkError('도구는 아테나 안에서만 열 수 있습니다.')
    return this.folder(work, VERSIONS, doc.versions.at(-1).file)
  }
  async saveBundle(id, folder) {
    const work = this.get(id)
    if (this.inside(path.join(folder, 'x'))) throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
    this.absorb(work)
    const saved = [], renamed = [], updated = [], skipped = [], at = {}, docs = work.documents.filter(d => !isTool(d))
    for (const doc of docs) {
      try {
        const source = await this.copyable(id, doc.name), {name, ext} = path.parse(doc.name), had = work.bundled?.[doc.name]
        // 앞서 이 폴더에 저장한 파일이 그때 그대로면 새것으로 바꾼다. 옛 판이 원래 이름으로 남으면 그것을 새것으로 알고 쓴다. 고쳤거나 열려 있어 바꾸지 못하면 옆에 둔다
        if (had && path.dirname(had) === path.resolve(folder)) try {
          const was = hash(had), file = path.basename(had)
          if (doc.versions.some(v => v.hash === was)) {
            if (was !== hash(source)) { put(source, had); updated.push(file) }
            saved.push(file); at[doc.name] = had; continue
          }
        } catch (error) { console.error(error) }
        for (let n = 0; ; n++) {
          const file = n ? `${name} (아테나 ${n})${ext}` : doc.name
          try { put(source, path.join(folder, file), true); saved.push(file); if (n) renamed.push(file); at[doc.name] = path.join(folder, file); break }
          catch (error) { if (error.code !== 'EEXIST') throw error }
        }
      } catch (error) { console.error(error); skipped.push({name: doc.name, reason: reason(error, '이 폴더에 저장할 수 없습니다. 다른 폴더를 골라 주세요.', '저장할 곳')}) }
    }
    if (saved.length) { work.bundled = {...work.bundled, ...at}; this.keepSaved(id, at) }
    return {saved, renamed, updated, skipped, folder}
  }
  // 다른 곳에 저장한 자리를 문서마다 마지막 것만 적어 두고({문서 이름: 경로}) 다시 열어 준다. 다른 PC로 옮길 때는 두고 간다(move.cjs).
  keepSaved(id, at) { const work = this.get(id); work.savedTo = {...work.savedTo, ...at}; this.save(work, work.updated); this.#took(Object.values(at)) }
  async savedAt(id, name) {
    const at = this.get(id).savedTo?.[name]
    if (!at) throw new WorkError('다른 곳에 저장한 적이 없습니다.')
    const there = await Promise.race([fs.promises.access(at).then(() => true, () => false), new Promise(done => setTimeout(done, 1500, false))]) // 끊긴 네트워크 폴더를 오래 기다리지 않는다
    if (!there) throw new WorkError(`저장한 파일을 그 자리에서 찾지 못했습니다. 옮기거나 지웠거나, 연결이 끊긴 폴더일 수 있습니다. 저장했던 곳: ${at}`)
    return at
  }
  // 앱이 관리하는 폴더인지. 거기에 저장한 사본은 일을 지울 때 함께 없어진다.
  inside(file) { const real = fs.realpathSync(path.dirname(file)).toLowerCase() + path.sep; return [path.join(this.root, '..'), this.deskRoot].some(root => real.startsWith(fs.realpathSync(root).toLowerCase() + path.sep)) }

  // 일을 지운다. 받은 자료, 만든 문서와 지난 판, 보낸 기록, 이름표, AI가 보던 사본을 이 PC에서 없앤다. 되돌릴 수 없다.
  // 메인 대화에 보였던 그 일의 결과도 함께 뺀다.
  async remove(ids) {
    const list = [...new Set(ids)].map(id => this.get(id)), main = this.get(MAIN)
    if (!list.length || list.includes(main)) throw new WorkError('메인 대화는 지울 수 없습니다.')
    // 일을 지우면 이름표도 없어진다. 지침이 있으면 그 일이 알던 이름을 먼저 받아 둔다. 지침 파일이 깨졌어도 적힌 글자와 견준다.
    const names = new Map(); let told
    try {
      told = this.#directionText()
      if (told !== '{}') for (const work of list) if (work.protect || work.tagged) names.set(work, (await this.guard.review(work.id)).pairs.map(p => p.real))
    } catch (error) {
      console.error(error); if (error.torn) throw new WorkError('이름표 파일이 깨진 일이라, 이 일에 나온 이름이 프로젝트 지침에도 있는지 확인할 수 없어 지우지 않았습니다. 프로젝트 지침을 비우고 이 일을 지운 뒤 지침을 다시 적어 주세요.')
      throw new WorkError('이 일에 나온 이름이 프로젝트 지침에도 있는지 확인하지 못해 지우지 않았습니다. 잠시 뒤 다시 해 주세요.')
    }
    for (const work of list) { await this.reaping.get(work.id); await this.seating.get(work.id)?.catch(() => {}) } // 거두던 문서가 지운 일을 되살리지 않게 하고, 보호를 막 바꾼 일은 다시 준비하기를 기다린다
    if (this.closing || list.some(work => this.running.has(work.id) || this.folders.busy.has(work.id) || this.cutting.has(work.id) || this.seating.has(work.id)) || this.undoing) throw new WorkError('하는 중인 일은 끝나거나 멈춘 뒤에 지울 수 있습니다.')
    // 기다리는 사이 그 일에 새 말이 오지 않게, 목록에서 빼는 데까지는 한 번에 한다.
    // 폴더 이름부터 바꾼다. 문서가 한글에서 열려 있으면 여기서 멈추고 그 일은 그대로 둔다.
    const gone = []
    for (const work of list) {
      try { fs.renameSync(this.folder(work), path.join(this.root, GONE + work.id)) } catch (error) { console.error(error); break }
      this.still(work.id)
      for (const item of work.queued || []) if (item.seen) this.#discard(item.seen) // 줄 세운 말의 확인 창 이름표
      this.works.delete(work.id); gone.push(work)
    }
    if (gone.length) {
      this.#shift()
      // 일을 지워도 프로젝트 이름과 지침은 남는다. 거기에 아직 들어 있는 가림말과 이름만 메인에 남긴다.
      const hidden = [...(main.projectHide || []), ...gone.flatMap(w => [...(w.hide || []), ...(names.get(w) || [])])]
      if (hidden.length) main.projectHide = this.#projectWords([...this.projects(), told], [...new Set(hidden)])
      this.#unsee(main, gone.map(work => work.id))
      main.messages = main.messages.filter(m => !gone.some(work => work.id === m.work))
      // 하는 중인 다른 일이 있으면 새로 생긴 사진과 담당 기록은 누구의 것인지 아직 모른다. 다 끝난 뒤 다시 본다
      if (this.running.size) this.#owe(main, {})
      this.save(main)
    }
    if (gone.some(work => work.hide?.length || names.get(work)?.length)) this.hermes.syncGuard()
    let left = false, kept = false
    for (const work of gone) {
      const line = this.lines.get(work.id); this.lines.delete(work.id); await line?.close()
      for (const session of [...(work.past || []), work.session].filter(Boolean)) if (await this.hermes.dropSession(this.command, session) !== 0) { if (this.running.size) kept = true; this.#owe(main, {sessions: [session]}); this.save(main, main.updated) } // 엔진에 남은 대화. 놓친 이름이 들어 있을 수 있다. 앞의 엔진이 아직 쥐고 있으면 다음에 켤 때 지운다
      try {
        if (work.protect || work.tagged) await this.guard.delete(work.id)
        this.folders.drop(work)
        fs.rmSync(path.join(this.root, '..', '브라우저', work.id), {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
        for (const at of this.desks(work.id)) if (fs.existsSync(at)) fs.renameSync(at, path.join(this.deskRoot, GONE + path.basename(at)))
        for (const place of [...this.desks(GONE + work.id), path.join(this.root, GONE + work.id)]) fs.rmSync(place, {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
      } catch (error) { console.error(error); left = true } // 남은 것은 다음에 켤 때 다시 지운다
    }
    if (gone.some(work => work.past?.length || work.session) && await this.hermes.dropReplies(this.command, this.#began()) !== 0) kept = true
    if (await this.sweepUp() === false) kept = true
    if (gone.length < list.length) throw new WorkError(`${gone.length ? `${gone.length}개는 지웠습니다. ` : ''}"${list[gone.length].title}"의 문서가 다른 프로그램에서 열려 있어 지우지 못했습니다. 닫고 다시 해 주세요.`)
    if (left) throw new WorkError('목록에서는 지웠지만 다른 프로그램에서 쓰고 있는 파일이 남았습니다. 그 프로그램을 닫고 아테나를 다시 켜면 마저 지웁니다.')
    if (kept) throw new WorkError('일은 지웠지만 이 PC에 남은 AI 대화 기록 일부를 지우지 못했습니다. 설정의 "모두 지우기"로 지울 수 있습니다.')
    return gone.map(work => work.id)
  }
  // 메인의 AI가 이미 읽은 결과는 화면에서 빼도 AI의 대화에 남아 말할 때마다 다시 나간다. 메인을 새 대화로 잇고, 그 결과를 함께 보낸 기록과 지난 대화를 지운다.
  #unsee(main, ids) {
    // 메인에 간 일의 글에는 늘 그 일의 번호가 함께 적혀 있다. 결과로 받았든, 찾아 읽었든, 보내다 실패했든 보낸 기록에서 번호로 찾는다
    const kinds = ['보낸 것', TROD].map(kind => this.folder(main, kind)).filter(at => fs.existsSync(at))
    const met = new Set(kinds.flatMap(at => fs.readdirSync(at).filter(name => { const text = fs.readFileSync(path.join(at, name), 'utf8'); return ids.some(id => text.includes(id)) })).map(name => parseInt(name, 10)))
    const run = this.running.get(main.id) // 지금 답하며 읽은 것은 답이 끝나야 보낸 기록에 적힌다. 아직은 대화의 도구 기록에만 있다
    if (run?.trail?.n && this.lines.get(main.id)?.saw(row => ids.some(id => JSON.stringify(row).includes(id)))) met.add(run.trail.n)
    if (!met.size) return
    let since = false
    const past = new Set() // 지금 대화보다 앞의 대화에서 보낸 것. 여기에만 있으면 지금 대화는 끊지 않는다
    for (const m of main.messages) if (m.who === 'teacher') for (const n of [].concat(m.sent ?? [])) { since ||= met.has(n); if (since && m.recap) met.add(n); if (m.talk && m.talk !== main.session) past.add(n) } // recap: 지난 대화를 요약해 함께 보낸 말
    if (run?.trail && met.has(run.trail.n)) run.trail.to = null // 아직 도는 말의 과정은 끝나며 적힌다
    for (const n of met) for (const at of kinds) fs.rmSync(path.join(at, `${n}.json`), {force: true})
    this.#owe(main, {main: true}); if ([...met].some(n => !past.has(n))) this.#renew(main); else this.save(main, main.updated)
  }
  // 지우며 미룬 것을 메인 대화의 기록에 적는다. 앱이 꺼져도 다음에 켤 때 마저 한다.
  #owe(main, {sessions = [], books = [], main: past = false}) {
    const owed = main.owed || {sessions: [], books: [], main: false}
    main.owed = {sessions: [...owed.sessions, ...sessions], books: [...owed.books, ...books], main: owed.main || past}
  }
  // 미룬 것을 지운다. 켤 때와 하던 일이 다 끝났을 때 부른다. 그사이 새 일이 시작해도 그 일의 것은 건드리지 않는다.
  // 못 지운 대화는 다음에 켤 때(start) 한 번 더 해 본다. 이미 없는 대화도 못 지웠다고 답하므로 되풀이하지 않는다. 못 지운 것이 있으면 거짓.
  async sweepUp(start = false) {
    const main = this.works.get(MAIN), owed = main.owed
    if (!owed || owed.again && !start || this.sweeping || this.closing || this.running.size) return
    this.sweeping = true
    // 다 지울 때까지 적어 둔다. 지우는 사이 앱이 꺼지거나 오류가 나도 다음에 마저 한다
    const taken = {sessions: [...owed.sessions, ...(owed.main ? main.past || [] : [])], books: owed.books}, failed = []
    main.owed = {...owed, ...taken, main: false}; if (owed.main) main.past = []
    try {
      for (const session of taken.sessions) if (await this.hermes.dropSession(this.command, session).catch(error => { console.error(error); return 1 }) !== 0) failed.push(session)
      for (const id of taken.books) try { await this.guard.delete(id) } catch (error) { console.error(error) }
      await this.hermes.dropReplies(this.command, this.#began())
      const more = main.owed, again = failed.length && !owed.again // 지우는 사이 새로 미룬 것과, 한 번 더 해 볼 대화
      const left = {sessions: [...more.sessions.filter(s => !taken.sessions.includes(s)), ...(again ? failed : [])], books: more.books.filter(b => !taken.books.includes(b)), main: more.main}
      delete main.owed
      if (left.sessions.length || left.books.length || left.main) main.owed = {...left, ...(again && {again: true})}
      this.save(main, main.updated)
      return !failed.length
    } catch (error) { console.error(error); return false } finally { this.sweeping = false }
  }
  #began() { return Math.min(Date.now(), ...[...this.running.values()].map(run => run.since ?? 0)) }
  // 줄 세워 둔 말을 뺀다.
  // 뺐으면 참. 그새 전해져 줄에 없으면 거짓이라 화면이 입력 칸에 되살리지 않는다.
  unqueue(id, n, text) { const work = this.get(id), list = work.queued || [], said = item => item?.text ?? item, at = said(list[n]) === text ? n : list.findIndex(item => said(item) === text); if (at < 0) return false; if (list[at]?.seen) this.#discard(list[at].seen); work.queued = list.filter((_, k) => k !== at); this.save(work, work.updated); this.#arrived(work, list[at]?.told); setImmediate(() => this.running.has(id) ? this.#cutIn(id) : (list[at]?.held || !work.queued.length) && this.#next(work)); return true } // 그새 앞의 말이 전해져 차례가 당겨졌을 수 있다
  // 줄 세운 말을 잠시 붙잡아 둔다. 일이 끝나도 전하지 않고, 풀면 그때 차례로 전한다.
  holdQueue(id, on) { const work = this.get(id); if (on) work.paused = true; else delete work.paused; this.save(work, work.updated); if (!on) setImmediate(() => { this.#next(work, true); this.#cutIn(id) }) }
  // 선생님이 일의 이름을 바꾼다.
  rename(id, title) {
    const work = this.get(id), given = String(title || '').replace(/\s+/g, ' ').trim(), short = cut(given, 60), name = short === '…' ? given.slice(0, 60) : short // 띄어 쓰지 않은 긴 이름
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
      await this.#putOut('AI 연결을 끊느라', async () => { // 켜져 있던 엔진이 전 로그인을 들고 있지 않게 한다
        done = ai === 'claude' ? await claude.logout() : ai === 'chatgpt' ? await this.hermes.disconnect(this.command) : await this.hermes.unjoin(this.command, ai)
        if (done) { if (this.backup === ai) this.backup = ''; this.away = null; this.#keep() } // 다시 연결해도 교사가 새로 고르기 전에는 넘기지 않는다
        if (done && this.picks[ai]) { delete this.picks[ai]; if (this.ai === ai) { this.ai = 'chatgpt'; this.#turnTo(this.get(MAIN)) } this.#keep() } // 메인 대화는 늘 지금 고른 AI가 받는다
      })
    }).finally(() => this.awake())
    if (!done) throw new WorkError('연결을 끊지 못했습니다. 조금 뒤 다시 해 주세요.')
  }
  // 지운 스킬과 학교 양식, 공통 자료는 '지운 것' 폴더에 남는다. 몇 개 남았는지 세고, 교사가 비우면 아주 지운다.
  kept() { try { return fs.readdirSync(path.join(this.root, '..', '지운 것')).length } catch (error) { if (error.code === 'ENOENT') return 0; console.error(error); throw new WorkError('휴지통 폴더를 읽지 못했습니다.') } }
  emptyKept() {
    // .curator_backups: 헤르메스가 스킬을 지울 때 따로 남기는 원문
    try { for (const place of [path.join(this.root, '..', '지운 것'), this.hermes.home('.curator_backups')]) fs.rmSync(place, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}) } catch (error) { console.error(error); throw new WorkError('다른 프로그램에서 열려 있는 파일이 있어 휴지통을 다 비우지 못했습니다. 닫고 다시 해 주세요.') }
  }
  // 앱이 이 PC에 둔 것을 모두 지운다: 맡긴 일, 배운 것, 학교 양식과 설정, 엔진의 대화와 로그인. 지우지 못한 자리를 돌려준다.
  // 개발할 때 따로 정한 엔진 자리(SCHOOL_ENGINE_HOME)는 앱의 것이 아니라서 건드리지 않는다.
  // 옮길 파일 만들기, 가져오기, 모두 지우기는 한 번에 하나만 한다. 하나가 끝나거나 그만둘 때까지 다른 것은 받지 않는다.
  async alone(job) {
    if (this.moving) throw new WorkError('옮기거나 모두 지우는 중입니다. 끝난 뒤에 해 주세요.')
    this.moving = true
    try { return await job() } finally { this.moving = false }
  }
  // more: 앱이 일 밖에 둔 자리. 붙여 넣은 글과 그림, 견본이 넘긴 기록이 있는 임시 폴더다.
  async wipe(more = []) {
    if (process.env.SCHOOL_ENGINE_HOME) throw new WorkError('개발용으로 따로 정한 폴더를 쓰는 중이라 지우지 않았습니다.')
    await this.stopAll(); document.rest()
    await this.hermes.stop(this.command)
    const data = path.join(this.root, '..'), left = []
    // 도중에 꺼지면 화면에 일이 남아 다시 누를 수 있게 일 폴더를 맨 끝에 지운다. 엔진 폴더의 대화와 키가 먼저다
    for (const place of [this.deskRoot, ...more, ...OURS.flatMap(name => [name, name + '.tmp']).map(name => path.join(data, name)), this.root])
      try { fs.rmSync(place, {recursive: true, force: true, maxRetries: 10, retryDelay: 300}) } catch (error) { console.error(error); left.push(place) }
    return left
  }
}

module.exports = {Works, WorkError, defaultDesk, document, parseEdits, status, summary, seatsIn}
