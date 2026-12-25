// AI가 쓴 글을 모양대로 보여 준다. 마크다운은 marked(app/marked, 고치지 않음)가 읽고, 여기서는 읽은 조각을 화면 요소로 옮기기만 한다.
// 글은 늘 textContent로 넣는다. AI가 쓴 HTML은 글자 그대로 보인다.
import {Marked} from './marked/marked.mjs'

// 마크다운과 뜻이 다른 학교 글이 바뀌지 않게 끄는 문법: [학생1]: 뒤의 글을 숨기는 주소 정의, 줄 밑의 ---를 제목으로 보는 것, 들여 쓴 줄을 코드로 보는 것, HTML,
// 물결표 하나짜리 취소선(1~2명, 3~4명). 돌려주는 값이 없으면 그 문법이 아니라고 보고 다음 문법으로 넘어간다.
const off = () => {}
const marked = new Marked({tokenizer: {
  def: off, reflink: off, lheading: off, code: off, html: off, url: off,
  tag: src => { const [raw] = src.match(/^<br\s*\/?>/i) || []; return raw && {type: 'br', raw} },
  del: src => src.startsWith('~~') ? false : undefined,
  emStrong: src => src.startsWith('*') ? undefined : false // 별표는 아래 규칙으로 읽는다
}, extensions: [{
  // 마크다운의 별표 규칙은 **"가"**를 처럼 조사가 붙은 말을 굵게 보지 않는다. 5*3*2의 곱셈표는 그대로 둔다. 홑별표는 말이나 숫자에 붙어 있으면 곱셈으로 본다(5,000원*20명).
  name: 'star', level: 'inline', start: src => src.indexOf('*'),
  tokenizer(src, tokens) {
    const [raw, bold, text] = src.match(/^(\*\*)(?=[^\s*])((?:[^*\n]|\*(?!\*))+?)(?<=\S)\*\*(?!\*)/) || src.match(/^(\*)(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\d*])/) || []
    if (!raw || bold === '*' && /[\p{L}\p{N})*]$/u.test(tokens.at(-1)?.raw || '')) return
    return {type: bold === '**' ? 'strong' : 'em', raw, text, tokens: this.lexer.inlineTokens(text)}
  }
}]})

const web = href => { try { const url = new URL(href); return /^https?:$/.test(url.protocol) ? url : null } catch { return null } }
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
// 주소는 눌러서 선생님의 브라우저로 연다. 긴 주소는 줄여 보이고 온전한 주소는 마우스를 올리면 나온다.
const link = (url, label) => el('a', label, {href: url.href, title: url.href, target: '_blank', rel: 'noreferrer'})
const short = text => { const bare = text.replace(/^https?:\/\//i, '').replace(/[?#].*$/, '').replace(/\/$/, ''); return bare.length > 48 ? bare.slice(0, 47) + '…' : bare }
// 부호로 적은 글자(&#58;)를 풀어서 생긴 주소는 raw(풀기 전 글)에 없어 링크로 만들지 않는다. 실명은 풀기 전 글을 보고 채우므로 그 주소에는 이름이 들어 있을 수 있다(privacy.py의 LINKS).
const links = (text, raw) => text.split(/(https?:\/\/[^\s<>()"'`|/가-힣]+(?:\/[^\s<>()"'`|]*)?(?<![.,!?:;*]))/i).map((piece, k) => k % 2 && raw.includes(piece) && web(piece) ? link(web(piece), short(piece)) : piece)
// 이름에 주소가 적혀 있는데 가는 곳이 다르면 실제로 가는 곳을 보인다.
const named = (url, label) => { const said = label.match(/[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?![\w.-])/i)?.[0].toLowerCase(); return !label.trim() || said && !`.${url.hostname}`.endsWith(`.${said.replace(/^www\./, '')}`) || /^https?:/i.test(label) ? short(url.href) : label }

const inline = tokens => (tokens || []).flatMap(token => {
  if (token.type === 'strong' || token.type === 'em' || token.type === 'del') { const box = el({strong: 'b', em: 'em', del: 'del'}[token.type]); box.append(...inline(token.tokens)); return [box] }
  if (token.type === 'codespan') return [el('code', token.text)]
  if (token.type === 'br') return ['\n']
  if (token.type === 'checkbox') return [token.checked ? '☑ ' : '☐ ']
  if (token.type === 'link' || token.type === 'image') { const url = web(token.href); return url ? [link(url, named(url, token.text))] : [token.raw] }
  if (token.type === 'escape') return [token.text]
  return token.tokens ? inline(token.tokens) : links(token.type === 'text' ? token.text : token.raw, token.raw)
})

// paste: 코드 블록(기안문처럼 다른 곳에 붙여 넣을 글)을 그리는 법
function blocks(tokens, paste) {
  return tokens.flatMap(token => {
    if (['space', 'checkbox'].includes(token.type)) return token.type === 'space' ? [] : inline([token])
    if (token.type === 'hr') return [el('hr')]
    if (token.type === 'code') return [paste(token.text)]
    if (token.type === 'heading') { const head = el('h3'); head.append(...inline(token.tokens)); return [head] }
    if (token.type === 'blockquote') { const box = el('blockquote'); box.append(...blocks(token.tokens, paste)); return [box] }
    if (token.type === 'list') {
      const list = el(token.ordered ? 'ol' : 'ul')
      // 번호는 AI가 쓴 그대로 둔다. "12. 24.(목) 방학식"처럼 날짜로 시작하는 줄도 목록으로 읽히는데, 다시 세면 날짜가 바뀐다.
      list.append(...token.items.map(item => {
        const row = el('li'), box = el('div'), mark = item.raw.match(/^\s*(\d+[.)]|[-*+])/)?.[1] || '-'
        box.append(...blocks(item.tokens, paste)); row.append(el('span', /^[-*+]$/.test(mark) ? '•' : mark), box); return row
      }))
      return [list]
    }
    if (token.type === 'table') {
      const row = (cells, tag) => { const tr = el('tr'); tr.append(...cells.map(cell => { const box = el(tag, '', {className: cell.align || ''}); box.append(...inline(cell.tokens)); return box })); return tr }
      const table = el('table'), box = el('div', '', {className: 'table'})
      // marked는 머리글보다 많은 칸을 버린다. AI가 칸을 더 적었으면 뒤에 붙여 보인다.
      const lines = token.raw.trim().split('\n').slice(2).map(line => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).slice(token.header.length).map(text => ({tokens: [{type: 'text', raw: text, text: text.trim()}]})))
      table.append(row(token.header, 'th'), ...token.rows.map((cells, n) => row([...cells, ...(lines[n] || [])], 'td'))); box.append(table)
      return [box]
    }
    const box = el('p'); box.append(...inline(token.tokens || [token])); return [box]
  })
}
// 붙여 넣을 글은 마크다운으로 읽기 전에 떼어 낸다. marked는 여는 줄만큼 들여쓰기를 지우고, 많이 들여 쓴 블록은 글로 읽는다. 닫는 줄이 없으면 아직 쓰는 중이다.
const FENCE = /^[ \t]*(`{3,})[^\n`]*\n([^]*?)(?:(?:^|\n)[ \t]*\1`*[ \t]*$|(?![^]))/gm
export const rich = (text, paste = code => el('pre', code)) => {
  text = text.replace(/[\u2028\u2029]/g, '\n') // marked는 이 글자를 줄 바꿈으로 보고 뒤의 빈칸을 지워, 앞의 주소와 뒤의 이름을 한 주소로 잇는다
  const out = []; let at = 0
  for (const found of text.matchAll(FENCE)) { out.push(...blocks(marked.lexer(text.slice(at, found.index)), paste), paste(found[2])); at = found.index + found[0].length }
  return [...out, ...blocks(marked.lexer(text.slice(at)), paste)]
}
