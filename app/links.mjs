// 연결(설정)의 글: 서비스가 주는 설정 글({"mcpServers": {...}})을 칸으로 나누고, 연결 하나를 한 줄로 적는다. 화면을 건드리지 않는다.
// 적은 명령은 links.cjs의 words가 도로 나눈다. 빈칸이나 따옴표가 든 말은 묶어 적는다.
const quoted = word => /^[^\s"']+$/.test(word) ? word : word.split('"').map(part => `"${part}"`).join(`'"'`)
// 연결의 이름으로 쓸 수 있게 영문자와 숫자만 남긴다
const plain = name => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 31).replace(/-$/, '')
// 이름이 한글뿐이면 주소(mcp.notion.com이면 notion)나 프로그램의 이름에서 지어 준다
const named = (url, words) => { let host = []; try { host = new URL(url).hostname.split('.').slice(0, -1).filter(part => /[a-z]/i.test(part)) } catch {}
  return plain(url ? host.sort((a, b) => b.length - a.length)[0] || '' : (words.slice(1).find(word => !/^-/.test(word)) || words[0]).split(/[\\/]/).at(-1)) || 'service' }
const read = text => { try { return JSON.parse(text) } catch { return null } }
// {name, named(이름을 지어 주었는지), kind, address, login, key, line, env, more(더 든 서비스의 수), lost(쓸 수 없는 머리글이 있었는지)}. 설정 글이 아니면 null
// 서비스마다 주소를 url, serverUrl, httpUrl로 달리 적고, 바깥 중괄호 없이 가운데만 주기도 한다.
export function pasted(text) {
  let all = read(text) ?? read(`{${String(text).trim().replace(/,$/, '')}}`)
  all = all?.mcpServers || all?.servers || all
  const urlOf = one => [one?.url, one?.serverUrl, one?.httpUrl].find(url => typeof url === 'string' && url) || ''
  const list = Object.entries(all && typeof all === 'object' ? all : {}).filter(([, one]) => urlOf(one) || typeof one?.command === 'string')
  if (!list.length) return null
  const [[name, one]] = list, url = urlOf(one), words = url ? [] : [one.command, ...one.args || []].map(String), headers = Object.entries(one.headers || {}), bearer = headers.map(([key, value]) => /^authorization$/i.test(key) && /^bearer\s+(\S+)$/i.exec(String(value).trim())?.[1]).find(Boolean) || ''
  return {
    name: plain(name) || named(url, words), named: !plain(name), kind: url ? 'address' : 'program',
    address: url, login: bearer ? 'header' : 'none', key: bearer, line: words.map(quoted).join(' '),
    env: url ? '' : Object.entries(one.env || {}).map(([key, value]) => `${key}=${value}`).join('\n'), more: list.length - 1, lost: headers.length > (bearer ? 1 : 0)
  }
}
export const told = ({kind, place, login, signed, on, tools, use}) => [
  kind === 'program' ? `이 PC에서 도는 프로그램(${place})` : place,
  login === 'oauth' && !signed ? '로그인을 마치지 않아 꺼 둠' : on ? '켜 둠' : '꺼 둠',
  tools && (use ? `도구 ${tools.length}개 가운데 ${use.length}개 씀` : `도구 ${tools.length}개`),
  login === 'oauth' ? signed && '로그인함' : login === 'header' && '키로 연결'
].filter(Boolean).join(' · ')
