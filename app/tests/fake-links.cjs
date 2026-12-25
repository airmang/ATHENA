// 시험용 가짜 헤르메스 설정 서버(hermes serve)의 연결(MCP) 부분. fake-acp.cjs가 serve로 불릴 때 켜진다.
// 진짜처럼 설정은 config.yaml(두 칸씩 들여 적고, 값은 JSON으로)에, 키는 .env에, 로그인은 mcp-tokens에 남고, 연결을 지워도 키와 로그인은 남는다.
// 이름이 bad로 시작하면(shut과 nologin은 로그인 없이 이을 때만) 시험이 떨어지고, 까닭에는 진짜처럼 주소와 키가 섞인다. <HERMES_HOME>/down이 있으면 시험에 답하지 않는다. wait나 shut-wait로 시작하면 브라우저 로그인이 끝나지 않는다. 받은 부름은 <HERMES_HOME>/calls에 적는다.
const fs = require('node:fs'), http = require('node:http'), path = require('node:path')
const home = (...parts) => path.join(process.env.HERMES_HOME, ...parts), config = home('config.yaml'), MARK = /^mcp_servers:\n(?: .*\n)*/m
const servers = () => Object.fromEntries((fs.readFileSync(config, 'utf8').match(MARK)?.[0] || '').split(/^ {2}(?=\S)/m).slice(1).map(part => { const [name, ...lines] = part.trim().split('\n'); return [name.slice(0, -1), Object.fromEntries(lines.map(line => line.trim().split(/: (.*)/)).map(([key, value]) => [key, JSON.parse(value)]))] }))
const keep = now => { const old = fs.readFileSync(config, 'utf8').replace(MARK, '').trimEnd(); fs.writeFileSync(config, `${old}\n${Object.keys(now).length ? 'mcp_servers:\n' : ''}${Object.entries(now).map(([name, one]) => `  ${name}:\n${Object.entries(one).filter(([, value]) => value !== undefined).map(([key, value]) => `    ${key}: ${JSON.stringify(value)}\n`).join('')}`).join('')}`) }
const TOOLS = [{name: 'find', description: 'Search notes'}, {name: 'write', description: 'Write a note'}], flows = {}
http.createServer((q, r) => { let body = ''; q.on('data', d => { body += d }).on('end', () => {
  const send = (code, told) => { r.writeHead(code, {'content-type': 'application/json'}); r.end(JSON.stringify(told)) }
  if (q.headers['x-hermes-session-token'] !== process.env.HERMES_DASHBOARD_SESSION_TOKEN) return send(401, {detail: 'Unauthorized'})
  fs.appendFileSync(home('calls'), `${q.method} ${q.url} ${body}\n`)
  const got = body ? JSON.parse(body) : {}, all = servers(), [, name, act] = q.url.match(/^\/api\/mcp\/servers\/([^/?]+)\/?([^?]*)/) || [], one = all[name], flow = q.url.match(/flows\/(.+)/)?.[1]
  if (q.url === '/api/mcp/servers' && q.method === 'GET') return send(200, {servers: Object.entries(all).map(([name, s]) => ({name, ...s, env: undefined}))})
  if (q.url === '/api/mcp/servers') {
    const {name, bearer_token: key, ...rest} = got; keep({...all, [name]: {...rest, enabled: true}})
    if (key) fs.appendFileSync(home('.env'), `MCP_${name.toUpperCase().replaceAll('-', '_')}_API_KEY=${key}\n`)
    return send(200, {ok: true})
  }
  if (q.url === '/api/config') { for (const [name, set] of Object.entries(got.config.mcp_servers)) Object.assign(all[name], set); keep(all); return send(200, {ok: true}) }
  if (q.url === '/api/env') { const old = fs.readFileSync(home('.env'), 'utf8'); fs.writeFileSync(home('.env'), old.split('\n').filter(l => !l.startsWith(got.key + '=')).join('\n')); return send(200, {ok: true}) }
  if (flow) {
    if (q.method === 'DELETE') return send(200, {ok: true})
    if (/^(shut-)?wait/.test(flow)) return send(200, {status: 'authorization_required'})
    fs.mkdirSync(home('mcp-tokens'), {recursive: true}); fs.writeFileSync(home('mcp-tokens', `${flow}.json`), 'token-secret')
    return send(200, {status: 'approved', tools: TOOLS})
  }
  if (!one) return send(404, {detail: 'no such server'})
  if (q.method === 'DELETE') { delete all[name]; keep(all); return send(200, {ok: true}) }
  if (act === 'enabled') { one.enabled = got.enabled; keep(all); return send(200, {ok: true}) }
  if (act === 'tools') { one.tools = got.include ? {include: got.include} : undefined; keep(all); return send(200, {ok: true}) }
  if (act === 'test' && fs.existsSync(home('down'))) return send(200, {ok: false, error: 'Connection timed out'})
  if (act === 'test') return send(200, name.startsWith('bad') || /^(shut|nologin)/.test(name) && one.auth === 'none' ? {ok: false, error: name.startsWith('shut') ? 'Missing access token' : `401 Unauthorized for ${one.url} with key good-key`} : {ok: true, tools: TOOLS})
  if (act === 'auth') return send(200, name.startsWith('nologin') ? {flow_id: name, status: 'error', error: `no metadata at ${one.url}`} : {flow_id: name, status: 'authorization_required', authorization_url: `https://login.example/${name}`})
  send(404, {detail: q.url})
}) }).listen(0, '127.0.0.1', function () { console.log('HERMES_BACKEND_READY port=' + this.address().port) })
