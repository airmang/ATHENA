// 연결 시험용 가짜 헤르메스. AI가 아니며 정해진 답만 한다.
const OFFERED = ['openai-codex:gpt-6.2-sol', 'openai-codex:fake-small', 'claude-subscription-directsdk-experimental:claude-opus-5-5', 'claude-subscription-directsdk-experimental:fake-small'].map(modelId => ({modelId, name: modelId})) // 시험용으로 지어낸 목록
const fs = require('node:fs')
if (process.argv.includes('stop')) process.exit()
if (process.argv.includes('serve')) return void require('./fake-links.cjs')
if (process.argv.includes('attach')) return void setTimeout(() => { if (process.env.FAKE_COUNT) fs.appendFileSync(process.env.FAKE_COUNT + '.woke', '1') }, 300) // 엔진을 켜는 데 시간이 걸린다
// FAKE_COUNT에는 연 대화의 수를, 그 옆의 .starts에는 켜진 연결의 수를 적는다
const count = process.env.FAKE_COUNT
const offered = () => fs.existsSync(count + '.short') ? OFFERED.filter(m => m.modelId !== 'openai-codex:fake-small') : OFFERED // 진짜처럼 목록을 새로 받는 동안 일부를 뺀다
const next = () => { const n = fs.existsSync(count) ? Number(fs.readFileSync(count, 'utf8')) + 1 : 1; fs.writeFileSync(count, String(n)); return n }
fs.appendFileSync(count + '.starts', '1')
const path = require('node:path'), {createHash} = require('node:crypto')
const note = (s, kind) => path.join(process.env.HERMES_HOME, 'school-agent/대화', `${s}.${kind}`)
const mark = createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../hermes/school-guard/__init__.py'))).digest('hex')
const seen = new Set() // 진짜 확장처럼 한 연결이 대화를 처음 열 때만 표시를 남긴다
const opened = (s, n) => { if (seen.has(s)) return; seen.add(s); if (!process.env.FAKE_NOEYES) fs.writeFileSync(note(s, 'eyes'), ''); fs.writeFileSync(note(s, 'outside'), JSON.stringify([process.env.FAKE_OUTSIDE].filter(Boolean))); if (n > Number(process.env.FAKE_BAD || 0)) fs.writeFileSync(note(s, 'open'), mark); else fs.writeFileSync(note(s, 'open'), 'old') }
const send = m => process.stdout.write(JSON.stringify({jsonrpc: '2.0', ...m}) + '\n')
const say = (sessionId, text, messageId) => send({method: 'session/update', params: {sessionId, update: {sessionUpdate: 'agent_message_chunk', messageId, content: {type: 'text', text}}}})
// 문서 도구의 목록을 창구에서 받아 간다. 처음 FAKE_LATE번은 늦어서 빠진다
const serve = async (servers, n) => { if (n > Number(process.env.FAKE_LATE || 0)) for (const {url, headers} of servers) await fetch(url, {method: 'POST', headers: Object.fromEntries(headers.map(h => [h.name, h.value])), body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'})}).then(r => r.ok && r.json()) }
const asked = new Map() // 허락을 물은 번호마다 답을 받으면 이어서 할 일
const pending = new Map(), served = {} // served: 대화마다 받은 도구의 창구
// 진짜 엔진처럼 창구로 도구를 부른다
const use = (s, name, args) => { const {url, headers} = served[s].find(server => server.name === 'browser'); return fetch(url, {method: 'POST', headers: Object.fromEntries(headers.map(h => [h.name, h.value])), body: JSON.stringify({jsonrpc: '2.0', id: 7, method: 'tools/call', params: {name, arguments: args}})}).then(r => r.json()) }
const shrunk = s => fs.writeFileSync(note(s, 'squeezed'), '') // 진짜 확장처럼 앞부분을 줄일 때마다 알린다
// 진짜 엔진처럼 묻는 도구 하나를 열어 두고 물음을 하나씩 보낸다. 여럿을 고르는 물음은 배열이다
const ask = (sessionId, message, choices, many) => new Promise(resolve => { const id = 900 + asked.size, one = {type: 'string', ...(choices && {enum: choices})}; asked.set(id, resolve); send({id, method: 'elicitation/create', params: {sessionId, mode: 'form', message, requestedSchema: {type: 'object', properties: {answer: many ? {type: 'array', items: one} : one}, required: ['answer']}}}) })
const talks = {} // 대화마다 받은 말. /undo로 뒤에서부터 지운다
let steered = '', rest = '', spent = 0, refused = 0
process.stdin.setEncoding('utf8').on('data', async d => {
  const lines = (rest + d).split('\n'); rest = lines.pop()
  for (const {id, method, params, result} of lines.filter(Boolean).map(l => JSON.parse(l))) {
    const s = params?.sessionId
    if (!method) { asked.get(id)?.(result); continue }
    if (method === 'initialize') send({id, result: {}})
    else if (method === 'session/new') { const n = next(); served['new' + n] = params.mcpServers; if (process.env.FAKE_COUNT) fs.appendFileSync(process.env.FAKE_COUNT + '.order', fs.existsSync(process.env.FAKE_COUNT + '.woke') ? '켠 뒤 ' : '켜기 전 '); await serve(params.mcpServers, n); opened('new' + n, n); send({id, result: {sessionId: 'new' + n, models: {currentModelId: 'openai-codex:gpt-6.2-sol', availableModels: offered()}}}) }
    else if (method === 'session/load') { const n = next(); if (fs.existsSync(count + '.slow')) await new Promise(resolve => setTimeout(resolve, 1500)); await serve(params.mcpServers, n); if (s !== 'gone') opened(s, n); send({id, result: s === 'gone' ? {} : {models: {currentModelId: 'openai-codex:gpt-6.2-sol', availableModels: offered()}}}) }
    else if (method === 'session/set_model') { if (process.env.FAKE_COUNT) fs.appendFileSync(process.env.FAKE_COUNT + '.models', params.modelId + '\n'); send({id, result: {}}) }
    else if (method === 'session/set_mode') send({id, result: {}})
    else if (method === 'session/set_config_option') { fs.appendFileSync(count + '.efforts', `${s} ${params.configId} ${params.value}\n`); send({id, result: {configOptions: []}}) }
    else if (method === 'session/cancel') { if (pending.has(s)) send({id: pending.get(s), result: {stopReason: 'cancelled'}}); pending.delete(s) }
    else if (method === 'session/prompt') {
      const text = params.prompt[0].text, images = params.prompt.filter(b => b.type === 'image')
      if (count && !text.startsWith('/')) fs.appendFileSync(count + '.blocks', JSON.stringify({s, text: params.prompt.filter(b => b.type === 'text').map(b => b.text), kinds: params.prompt.map(b => b.type), images: images.map(b => ({mime: b.mimeType, data: b.data}))}) + '\n')
      if (images.length && process.env.FAKE_BLIND === '거절') { fs.writeFileSync(note(s, 'failed'), JSON.stringify({reason: 'format_error', since: Date.now() / 1000})); send({id, error: {code: -32603, message: 'Internal error'}}); continue } // 제공자가 그림이 든 말을 받지 않는다
      if (images.length && process.env.FAKE_BLIND) fs.writeFileSync(note(s, 'blind'), 'fake') // 확장이 그림을 빼고 보냈다
      if (text.startsWith('/steer ') && pending.has(s)) { // 진짜 엔진처럼 하는 일에 끼워 넣고, 받았다고 글로 알린 뒤 바로 끝낸다
        send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: `⏩ Steer queued for the active turn: ${text.slice(7)}\n`}}}})
        steered = text.slice(7).split('\n').pop(); send({id, result: {stopReason: 'end_turn'}}); continue
      }
      if (text.startsWith('/undo ')) { // 진짜 엔진처럼 뒤에서 N번째 말부터 지우고 그 말을 알린다
        const n = Number(text.slice(6)), gone = (talks[s] ||= []).splice(-n); fs.appendFileSync(count + '.undo', `${s} ${n}\n`)
        say(s, gone.length < n ? 'Nothing to undo.' : `Undid ${n} turns (${n * 2} message(s)).\nRemoved message: ${gone[0]}`, 'u'); send({id, result: {stopReason: 'end_turn'}}); continue
      }
      if (text === '/compress') { if (!fs.existsSync(count + '.compress')) shrunk(s); say(s, fs.existsSync(count + '.compress') ? fs.readFileSync(count + '.compress', 'utf8') : 'Context compressed: 12 -> 4 messages\n~870 -> ~120 tokens', 'z'); send({id, result: {stopReason: 'end_turn'}}); continue } // 진짜 엔진처럼 줄인 뒤의 크기(usage_update)는 보내지 않는다
      if (text === '/usage' && process.env.FAKE_MUTE) continue // 답하지 않는다
      if (text === '/usage') { say(s, '📊 **세션 정보**\n메시지: 0\n\n📈 **Account limits**\nProvider: openai-codex (Plus)\nSession: 85% remaining (15% used) • resets in 3h 12m (2026-12-18 23:40 KST)\nWeekly: 60% remaining (40% used) • resets in 4d 6h (2026-12-23 02:00 KST)\n', 'a'); send({id, result: {stopReason: 'end_turn'}}); continue }
      if (text === '/tools') { say(s, `Available tools (${process.env.FAKE_TOOL ? 4 : 3}):\n  memory: memory\n  skills: skill_manage, skill_view${process.env.FAKE_TOOL ? `, ${process.env.FAKE_TOOL}` : ''}\n`, 'a'); send({id, result: {stopReason: 'end_turn'}}); continue }
      if (!text.startsWith('/')) (talks[s] ||= []).push(params.prompt.filter(b => b.type === 'text').map(b => b.text).join('\n') + images.map((_, n) => `\n[Image attached at: ${n}]`).join(''))
      if (text.includes('(교사의 말)\n오래')) { pending.set(s, id); continue }
      if (fs.existsSync(process.env.FAKE_DOWN || '')) { fs.writeFileSync(note(s, 'failed'), JSON.stringify({reason: fs.readFileSync(process.env.FAKE_DOWN, 'utf8'), since: Date.now() / 1000})); send({id, error: {code: -32603, message: 'Internal error'}}); continue }
      // 엔진이 문서 도구를 제때 켜지 못하면 일을 시작하지 않고 글과 오류로 답한다
      if (text.includes('거절') && refused++ < Number(text.match(/거절 (\d)/)[1])) { say(s, 'Sorry, I encountered an error', 'e'); send({id, error: {code: -32603, message: 'Internal error'}}); continue }
      if (text.includes('허락 받고')) { // 명령을 쓰다가 허락을 묻고, 답을 받으면 2초 더 돌린 뒤 끝낸다
        const update = update => send({method: 'session/update', params: {sessionId: s, update}})
        pending.set(s, id); update({sessionUpdate: 'tool_call', toolCallId: 't1', title: 'terminal: rm -rf 사진'})
        asked.set('p' + id, async () => {
          await new Promise(resolve => setTimeout(resolve, 2000)); if (!pending.delete(s)) return
          update({sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed'}); say(s, '정리했습니다', 'c'); send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent += 5}}})
        })
        send({id: 'p' + id, method: 'session/request_permission', params: {sessionId: s, toolCall: {toolCallId: 'perm-1', rawInput: {command: 'rm -rf 사진'}}, options: ['allow_once', 'allow_session', 'deny'].map(optionId => ({optionId}))}}); continue
      }
      if (text.includes('여쭤 가며')) {
        const name = text.match(/\[학생\d+\]/)?.[0] || '학생', step = (sessionUpdate, more) => send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate, toolCallId: 'q1', ...more}}})
        pending.set(s, id); step('tool_call', {title: 'clarify: 물음'})
        void (async () => {
          const got = [await ask(s, `${name} 기록을 어떻게 쓸까요?`, [`${name} 보호자에게 줄 글로 (Recommended)`, '학교에 남길 기록으로'])]
          if (text.includes('여러 가지')) got.push(await ask(s, '무엇을 넣을까요?', ['날짜 (Recommended)', '나눈 이야기', '다음에 할 일'], true))
          step('tool_call_update', {status: 'completed'})
          if (pending.delete(s)) { say(s, `받은 답: ${JSON.stringify(got)}`, 'c'); send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent += 5}}}) }
        })()
        if (text.includes('시간이 지나')) setTimeout(() => { step('tool_call_update', {status: 'completed'}); pending.delete(s); say(s, '알아서 했습니다', 'c'); send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent += 5}}}) }, 1500)
        continue
      }
      if (text.includes('천천히')) { // 도구를 하나 쓰고, 답을 3초에 걸쳐 조금씩 쓴다
        pending.set(s, id); if (text.includes('생각 먼저')) await new Promise(resolve => setTimeout(resolve, 1000))
        send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call', toolCallId: 't1', title: 'web_search: 날씨'}}})
        if (text.includes('도구 오래')) await new Promise(resolve => setTimeout(resolve, 2500))
        if (pending.has(s)) send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed'}}})
        for (let n = 1; n <= 30; n++) { await new Promise(resolve => setTimeout(resolve, 100)); if (!pending.has(s)) break; say(s, `${n}번째 말. ${steered ? `덧붙임(${steered}) ` : ''}`, 'c'); steered = '' }
        if (pending.delete(s)) send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent += 5}}})
        continue
      }
      if (process.env.FAKE_WEB && text.includes('사이트에서')) { // 브라우저 도구로 연습 사이트를 연다
        await use(s, 'browser_navigate', {url: process.env.FAKE_WEB + (text.includes('둘째') ? '둘' : '')})
        const seen = (await use(s, 'browser_snapshot', {})).result.content.map(part => part.text).join('')
        await use(s, 'browser_type', {element: '찾을 말', target: seen.match(/"찾을 말".*?ref=(\w+)/)[1], text: '현장체험학습 안전 지도'})
      }
      // 확장이 적는 것까지 흉내 낸다. 할 일을 남긴 채 답을 끝내거나, 답 없이 엔진의 알림만 보내고 끝난다
      if (text.includes('할 일 남김')) fs.writeFileSync(note(s, 'todo'), JSON.stringify([{content: '계획서', status: 'completed'}, {content: '통신문', status: 'in_progress'}, {content: '예산표', status: 'pending'}]))
      if (text.includes('할 일 남김') || text.includes('할 일 목록에')) { send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call', toolCallId: 'm1', title: 'sheet_build: 예산표.xlsx'}}}); send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call_update', toolCallId: 'm1', status: 'failed'}}}) }
      if (text.includes('말없이 끝남')) fs.writeFileSync(note(s, 'ended'), 'empty_response_exhausted')
      // 토큰 사용량을 주지 않는 서버. 헤르메스는 0으로 알리고, 답이 왔으면 확장이 표시를 남긴다
      if (text.includes('사용량 없이')) { if (!text.includes('표시 없이')) fs.writeFileSync(note(s, 'answered'), ''); say(s, '네, 했습니다.', 'c'); send({id, result: {stopReason: 'end_turn', usage: {outputTokens: 0, totalTokens: 0}}}); continue }
      if (text.includes('셋이 나눠')) { // 진짜 확장처럼 담당마다 적어 두고, 멈추라고 한 담당만 먼저 끝낸다. "막 끝난"이면 멈추라고 한 때 이미 다 한 것으로 친다. 둘째는 1초, 나머지는 멈춘 담당이 생기고 4초 남짓 뒤에 끝난다
        const at = Date.now() / 1000, crew = [['sa-0', `[자료] ${text.match(/\[학생\d\]/)?.[0] || '학생'} 상담 기록 읽기\n자세히`], ['sa-1', '[문서](문서를 만들고 고치기) 가정통신문 만들기'], ['sa-2', '작년 계획서 찾기']].map(([id, goal]) => ({id, goal, at}))
        const put = () => fs.writeFileSync(note(s, 'crew'), JSON.stringify(crew)), halted = () => fs.existsSync(note(s, 'halt')) ? fs.readFileSync(note(s, 'halt'), 'utf8').split('\n').filter(Boolean) : []
        pending.set(s, id); put()
        if (text.includes('허락')) for (const c of [crew[0], crew[2]]) { c.asks = ['rm ' + c.id]; send({id: 'ask-' + c.id, method: 'session/request_permission', params: {sessionId: s, toolCall: {toolCallId: 'perm-' + c.id, rawInput: {command: 'rm ' + c.id}}, options: [{optionId: 'allow_once'}, {optionId: 'deny'}]}}) }
        send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call', toolCallId: 'd2', title: 'delegate_task: 3 tasks', content: [{type: 'content', content: {type: 'text', text: 'Delegating 3 tasks\n\n1. [자료] 읽기\n2. [문서] 만들기\n3. 찾기'}}]}}})
        for (let late = 0, n = 0; pending.has(s) && late < 45; n++) {
          await new Promise(resolve => setTimeout(resolve, 100))
          for (const c of crew) if (!c.end && (halted().includes(c.id) || c.id === 'sa-1' && n > 10)) { if (halted().includes(c.id) && !text.includes('막 끝난')) c.stopped = true; c.end = Date.now() / 1000; put() }
          if (halted().length) late++
        }
        if (!pending.delete(s)) continue
        for (const c of crew) c.end ||= Date.now() / 1000
        put(); send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call_update', toolCallId: 'd2', status: 'completed'}}})
        say(s, `멈춘 담당 ${halted().join()}`, 'c'); send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent += 5}}}); continue
      }
      if (text.includes('기억만')) { // 답을 다 쓰고 기억만 저장한 뒤 말없이 끝낸다
        const tool = toolCallId => { for (const update of [{sessionUpdate: 'tool_call', title: 'memory: +"x"'}, {sessionUpdate: 'tool_call_update', status: 'completed'}]) send({method: 'session/update', params: {sessionId: s, update: {...update, toolCallId}}}) }
        say(s, '먼저 살펴보겠습니다.\n\n```정리\n{}\n```\n[분류] 예산 | 물품', 'm1'); tool('m1'); say(s, '```정리\n{}\n```', 'm2'); tool('m2')
        say(s, '표를 만들었습니다.\n\n```정리\n{}\n```\n[분류] 예산 | 물품', 'm3'); tool('m3'); send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent += 5}}}); continue
      }
      say(s, '찾아보겠습니다', 'b')
      if (text.includes('나눠')) { // 헤르메스는 나눠 맡기는 동안 delegate_task 하나를 열어 두고, 맡긴 목표를 글로 보인다
        send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call', toolCallId: 'd1', title: 'delegate_task: 2 tasks: [자료] 작년 계획 읽기 | [검토] [문서] 담당이 쓴 금액 검산', content: [{type: 'content', content: {type: 'text', text: 'Delegating 2 tasks\n\n1. [자료] 작년 계획 읽기\n2. [검토] [문서] 담당이 쓴 금액 검산\n[문서] 담당의 표와 견준다'}}]}}})
        send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call_update', toolCallId: 'd1', status: 'completed'}}})
      }
      send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call', title: 'web_search: 날씨'}}})
      say(s, `${s} `, 'c'); say(s, fs.existsSync(note(s, 'deny')) ? '도구 없이' : '도구 있게', 'c')
      if (text.includes('긴 대화')) send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'usage_update', size: 1000, used: 870}}}) // 헤르메스가 대화가 얼마나 찼는지 알린다
      if (text.includes('줄어든 대화')) shrunk(s)
      if (text.includes('줄어든 대화')) for (const used of [60, 850, 170]) send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'usage_update', size: 1000, used}}}) // 답하는 사이에 헤르메스가 스스로 앞부분을 줄였다
      send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent = text.includes('또') ? 3 : spent + 5}}})
    }
  }
})
