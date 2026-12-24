// 연결 시험용 가짜 헤르메스. AI가 아니며 정해진 답만 한다.
const OFFERED = ['openai-codex:gpt-6.2-sol', 'openai-codex:fake-small', 'claude-subscription-directsdk-experimental:claude-opus-5-5', 'claude-subscription-directsdk-experimental:fake-small'].map(modelId => ({modelId, name: modelId})) // 시험용으로 지어낸 목록
const fs = require('node:fs')
if (process.argv.includes('stop')) process.exit()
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
const opened = (s, n) => { if (seen.has(s)) return; seen.add(s); if (n > Number(process.env.FAKE_BAD || 0)) fs.writeFileSync(note(s, 'open'), mark); else fs.writeFileSync(note(s, 'open'), 'old') }
const send = m => process.stdout.write(JSON.stringify({jsonrpc: '2.0', ...m}) + '\n')
const say = (sessionId, text, messageId) => send({method: 'session/update', params: {sessionId, update: {sessionUpdate: 'agent_message_chunk', messageId, content: {type: 'text', text}}}})
// 문서 도구의 목록을 창구에서 받아 간다. 처음 FAKE_LATE번은 늦어서 빠진다
const serve = async (servers, n) => { if (n > Number(process.env.FAKE_LATE || 0)) for (const {url, headers} of servers) await fetch(url, {method: 'POST', headers: Object.fromEntries(headers.map(h => [h.name, h.value])), body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'})}).then(r => r.ok && r.json()) }
const pending = new Map()
const talks = {} // 대화마다 받은 말. /undo로 뒤에서부터 지운다
let steered = '', rest = '', spent = 0, refused = 0
process.stdin.setEncoding('utf8').on('data', async d => {
  const lines = (rest + d).split('\n'); rest = lines.pop()
  for (const {id, method, params} of lines.filter(Boolean).map(l => JSON.parse(l))) {
    const s = params?.sessionId
    if (method === 'initialize') send({id, result: {}})
    else if (method === 'session/new') { const n = next(); if (process.env.FAKE_COUNT) fs.appendFileSync(process.env.FAKE_COUNT + '.order', fs.existsSync(process.env.FAKE_COUNT + '.woke') ? '켠 뒤 ' : '켜기 전 '); await serve(params.mcpServers, n); opened('new' + n, n); send({id, result: {sessionId: 'new' + n, models: {currentModelId: 'openai-codex:gpt-6.2-sol', availableModels: offered()}}}) }
    else if (method === 'session/load') { const n = next(); if (fs.existsSync(count + '.slow')) await new Promise(resolve => setTimeout(resolve, 1500)); await serve(params.mcpServers, n); if (s !== 'gone') opened(s, n); send({id, result: s === 'gone' ? {} : {models: {currentModelId: 'openai-codex:gpt-6.2-sol', availableModels: offered()}}}) }
    else if (method === 'session/set_model') { if (process.env.FAKE_COUNT) fs.appendFileSync(process.env.FAKE_COUNT + '.models', params.modelId + '\n'); send({id, result: {}}) }
    else if (method === 'session/set_mode') send({id, result: {}})
    else if (method === 'session/set_config_option') { fs.appendFileSync(count + '.efforts', `${s} ${params.configId} ${params.value}\n`); send({id, result: {configOptions: []}}) }
    else if (method === 'session/cancel') { if (pending.has(s)) send({id: pending.get(s), result: {stopReason: 'cancelled'}}); pending.delete(s) }
    else if (method === 'session/prompt') {
      const text = params.prompt[0].text
      if (text.startsWith('/steer ') && pending.has(s)) { // 진짜 엔진처럼 하는 일에 끼워 넣고, 받았다고 글로 알린 뒤 바로 끝낸다
        send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: `⏩ Steer queued for the active turn: ${text.slice(7)}\n`}}}})
        steered = text.slice(7).split('\n').pop(); send({id, result: {stopReason: 'end_turn'}}); continue
      }
      if (text.startsWith('/undo ')) { // 진짜 엔진처럼 뒤에서 N번째 말부터 지우고 그 말을 알린다
        const n = Number(text.slice(6)), gone = (talks[s] ||= []).splice(-n); fs.appendFileSync(count + '.undo', `${s} ${n}\n`)
        say(s, gone.length < n ? 'Nothing to undo.' : `Undid ${n} turns (${n * 2} message(s)).\nRemoved message: ${gone[0]}`, 'u'); send({id, result: {stopReason: 'end_turn'}}); continue
      }
      if (text === '/compress') { send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'usage_update', size: 1000, used: 120}}}); say(s, 'Compressed 12 → 4 messages', 'z'); send({id, result: {stopReason: 'end_turn'}}); continue }
      if (text === '/usage' && process.env.FAKE_MUTE) continue // 답하지 않는다
      if (text === '/usage') { say(s, '📊 **세션 정보**\n메시지: 0\n\n📈 **Account limits**\nProvider: openai-codex (Plus)\nSession: 85% remaining (15% used) • resets in 3h 12m (2026-12-18 23:40 KST)\nWeekly: 60% remaining (40% used) • resets in 4d 6h (2026-12-23 02:00 KST)\n', 'a'); send({id, result: {stopReason: 'end_turn'}}); continue }
      if (text === '/tools') { say(s, `Available tools (${process.env.FAKE_TOOL ? 4 : 3}):\n  memory: memory\n  skills: skill_manage, skill_view${process.env.FAKE_TOOL ? `, ${process.env.FAKE_TOOL}` : ''}\n`, 'a'); send({id, result: {stopReason: 'end_turn'}}); continue }
      if (!text.startsWith('/')) (talks[s] ||= []).push(text)
      if (text.includes('(교사의 말)\n오래')) { pending.set(s, id); continue }
      if (fs.existsSync(process.env.FAKE_DOWN || '')) { fs.writeFileSync(note(s, 'failed'), JSON.stringify({reason: fs.readFileSync(process.env.FAKE_DOWN, 'utf8'), since: Date.now() / 1000})); send({id, error: {code: -32603, message: 'Internal error'}}); continue }
      // 엔진이 문서 도구를 제때 켜지 못하면 일을 시작하지 않고 글과 오류로 답한다
      if (text.includes('거절') && refused++ < Number(text.match(/거절 (\d)/)[1])) { say(s, 'Sorry, I encountered an error', 'e'); send({id, error: {code: -32603, message: 'Internal error'}}); continue }
      if (text.includes('천천히')) { // 도구를 하나 쓰고, 답을 3초에 걸쳐 조금씩 쓴다
        pending.set(s, id); send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call', toolCallId: 't1', title: 'web_search: 날씨'}}})
        if (text.includes('도구 오래')) await new Promise(resolve => setTimeout(resolve, 2500))
        if (pending.has(s)) send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed'}}})
        for (let n = 1; n <= 30; n++) { await new Promise(resolve => setTimeout(resolve, 100)); if (!pending.has(s)) break; say(s, `${n}번째 말. ${steered ? `덧붙임(${steered}) ` : ''}`, 'c'); steered = '' }
        if (pending.delete(s)) send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent += 5}}})
        continue
      }
      say(s, '찾아보겠습니다', 'b')
      if (text.includes('나눠')) { // 헤르메스는 나눠 맡기는 동안 delegate_task 하나를 열어 두고, 맡긴 목표를 글로 보인다
        send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call', toolCallId: 'd1', title: 'delegate_task: 2 tasks: [자료] 작년 계획 읽기 | [검토] [문서] 담당이 쓴 금액 검산', content: [{type: 'content', content: {type: 'text', text: 'Delegating 2 tasks\n\n1. [자료] 작년 계획 읽기\n2. [검토] [문서] 담당이 쓴 금액 검산\n[문서] 담당의 표와 견준다'}}]}}})
        send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call_update', toolCallId: 'd1', status: 'completed'}}})
      }
      send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'tool_call', title: 'web_search: 날씨'}}})
      say(s, `${s} `, 'c'); say(s, fs.existsSync(note(s, 'deny')) ? '도구 없이' : '도구 있게', 'c')
      if (text.includes('긴 대화')) send({method: 'session/update', params: {sessionId: s, update: {sessionUpdate: 'usage_update', size: 1000, used: 870}}}) // 헤르메스가 대화가 얼마나 찼는지 알린다
      send({id, result: {stopReason: 'end_turn', usage: {outputTokens: spent = text.includes('또') ? 3 : spent + 5}}})
    }
  }
})
