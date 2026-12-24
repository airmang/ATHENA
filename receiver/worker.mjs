// 베타 사용 기록을 받는 곳(Cloudflare Worker). 받은 글은 두지 않고, 날짜·판·이름별 합계에 더하기만 한다.
// 앱의 app/beta.cjs가 보내는 것과 같은 이름만 받는다(시험이 두 목록이 같은지 본다).
const END = '2027-04-14' // 앱은 2027-03-31에 멈춘다. 시계가 틀린 PC를 두 주 더 받고 그 뒤로는 받지 않는다
const KINDS = ['login', 'usage', 'net', 'busy', 'refused', 'late', 'answer', 'start', 'off', 'again', 'other']
export const NAMES = ['retry', 'spot', 'restore', 'save_as', 'review', 'review_added', 'review_freed', 'review_skipped', 'names_found', 'names_added', 'names_unsure', 'unsure_freed',
  ...['work', 'main'].flatMap(who => ['done', 'failed', 'stopped'].map(state => `${who}_${state}`)),
  ...['chatgpt', 'claude'].flatMap(ai => KINDS.map(kind => `fail_${ai}_${kind}`)),
  'took_under_30s', 'took_30s_to_2m', 'took_2m_to_10m', 'took_over_10m', 'made_hwpx', 'made_xlsx', 'made_pptx',
  'connect_ok', 'connect_failed', 'first_done', 'first_failed', 'open_doc', 'spot_done', 'spot_failed', 'save_as_failed', 'review_back']
const REPORTS = 'reports' // 그날 기록을 보낸 횟수. PC 한 대가 하루에 한 번 보낸다

// 정한 모양이 아니면 통째로 받지 않는다.
export function accept(body, today) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).sort().join() !== 'counts,day,schema,version') return null
  const {schema, version, day, counts} = body
  if (schema !== 1 || typeof version !== 'string' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version)) return null
  if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day) || day > today || day < '2026-12-01') return null
  const date = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return null
  const rows = Object.entries(counts)
  if (!rows.length || rows.length > NAMES.length || rows.some(([name, n]) => !NAMES.includes(name) || !Number.isInteger(n) || n < 1 || n > 9999)) return null
  return [[REPORTS, 1], ...rows].map(([name, n]) => [day, version, name, n])
}

// 길이 머리말이 없거나 틀려도 한도를 넘는 순간 읽기를 중단한다.
async function readLimited(request, maxBytes) {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    request.body?.cancel().catch(() => {})
    return null
  }
  const reader = request.body?.getReader()
  if (!reader) return ''
  const bytes = new Uint8Array(maxBytes)
  let size = 0
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) return new TextDecoder().decode(bytes.subarray(0, size))
      if (size + value.byteLength > maxBytes) {
        reader.cancel().catch(() => {})
        return null
      }
      bytes.set(value, size)
      size += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
}

// 열쇠를 견줄 때 걸리는 시간으로 글자를 짐작하지 못하게 한다.
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(text => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
  const p = new Uint8Array(x), q = new Uint8Array(y); let diff = 0
  for (let i = 0; i < p.length; i++) diff |= p[i] ^ q[i]
  return diff === 0
}

export default {
  async fetch(request, env) {
    const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10) // 한국 날짜
    // 모인 합계 보기. 주소가 아니라 머리말의 열쇠로 연다.
    if (request.method === 'GET') {
      if (!env.KEY || !(await same(request.headers.get('authorization') || '', `Bearer ${env.KEY}`))) return new Response(null, {status: 404})
      const {results} = await env.DB.prepare('SELECT day, version, name, n FROM totals ORDER BY day, version, name').run()
      return new Response(['day,version,name,n', ...results.map(r => `${r.day},${r.version},${r.name},${r.n}`)].join('\n'), {headers: {'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store'}})
    }
    if (request.method !== 'POST') return new Response(null, {status: 405})
    if (today > END) return new Response(null, {status: 410})
    let body
    try {
      const text = await readLimited(request, 8192)
      if (text === null) return new Response(null, {status: 413})
      body = JSON.parse(text)
    } catch { return new Response(null, {status: 400}) }
    const rows = accept(body, today)
    if (!rows) return new Response(null, {status: 400})
    const add = env.DB.prepare('INSERT INTO totals (day, version, name, n) VALUES (?, ?, ?, ?) ON CONFLICT (day, version, name) DO UPDATE SET n = n + excluded.n')
    await env.DB.batch(rows.map(row => add.bind(...row)))
    return new Response(null, {status: 204})
  }
}
