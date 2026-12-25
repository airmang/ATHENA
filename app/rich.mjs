// AI가 쓴 글을 모양대로 보여 준다. 마크다운은 marked(app/marked, 고치지 않음)가 읽고, 여기서는 읽은 조각을 화면 요소로 옮기기만 한다.
// 글은 늘 textContent로 넣는다. AI가 쓴 HTML은 글자 그대로 보인다.
import {Marked, Tokenizer} from './marked/marked.mjs'

// 마크다운과 뜻이 다른 학교 글이 바뀌지 않게 끄는 문법: [학생1]: 뒤의 글을 숨기는 주소 정의, 줄 밑의 ---를 제목으로 보는 것, 들여 쓴 줄을 코드로 보는 것, HTML,
// 물결표 하나짜리 취소선(1~2명, 3~4명), 해로 시작하는 날짜와 글머리 뒤의 날짜를 번호로 보는 것(2027. 5. 14.까지, - 12. 30.(수)), 표 바로 아래 줄(※ 부가세 포함)을 표에 넣는 것. 돌려주는 값이 없으면 그 문법이 아니라고 보고 다음 문법으로 넘어간다.
const off = () => {}
const marked = new Marked({tokenizer: {
  list(src) { return /^ {0,3}\d{4}\. /.test(src) || !this.lexer.state.top && /^\d{1,2}\. \d{1,2}\.[ (]/.test(src) ? undefined : false },
  table(src) { return Tokenizer.prototype.table.call(this, src.match(/^(?:.*\|.*(?:\n|$))*/)[0]) },
  def: off, reflink: off, lheading: off, code: off, html: off, url: off,
  tag: src => { const [raw] = src.match(/^<br\s*\/?>/i) || []; return raw && {type: 'br', raw} },
  del: src => src.startsWith('~~') ? false : undefined,
  emStrong: src => src.startsWith('*') ? undefined : false // 별표는 아래 규칙으로 읽는다
}, extensions: [{
  // 마크다운의 별표 규칙은 **"가"**를 처럼 조사가 붙은 말을 굵게 보지 않는다. 5*3*2의 곱셈표는 그대로 둔다. 홑별표는 말이나 숫자에 붙어 있으면 곱셈으로 본다(5,000원*20명).
  name: 'star', level: 'inline', start: src => src.indexOf('*'),
  tokenizer(src, tokens) {
    const [raw, bold, text] = src.match(/^(\*\*)(?=[^\s*])((?:[^*\n]|\*(?!\*))+?)(?<=\S)\*\*(?!\*)/) || src.match(/^(\*\*)(\*[^\s*](?:[^*\n]*\S)?\*)\*\*(?!\*)/) || src.match(/^(\*)(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\d*])/) || []
    if (!raw || bold === '*' && /[\p{L}\p{N})*]$/u.test(tokens.at(-1)?.raw || '')) return
    return {type: bold === '**' ? 'strong' : 'em', raw, text, tokens: this.lexer.inlineTokens(text)}
  }
}, {
  // 빈칸이 든 파일 이름의 그림. 마크다운은 주소에 빈칸이 있으면 그림으로 읽지 않는다. 바깥 주소는 원래 규칙에 둔다.
  name: 'picture', level: 'inline', start: src => src.indexOf('!['),
  tokenizer(src) { const [raw, text, href] = src.match(/^!\[([^\]\n]*)\]\((?!<|https?:)((?:[^()\n]|\([^()\n]*\))+)\)/i) || []; return raw && !web(href) && {type: 'image', raw, text, href} }
}]})

let picture = null // 결과에 있는 그림이면 그 이름으로 화면 요소를 준다. 아니면 null
const fileOf = href => { try { href = decodeURI(href) } catch { /* 적힌 그대로 본다 */ } return href.trim().split(/[\\/]/).pop() }
const web = href => { try { const url = new URL(href); return /^https?:$/.test(url.protocol) ? url : null } catch { return null } }
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
// 주소는 눌러서 선생님의 브라우저로 연다. 긴 주소는 줄여 보이고 온전한 주소는 마우스를 올리면 나온다.
// wrote: 글에 적힌 그대로의 주소. 브라우저는 주소 속 한글을 %로 바꾼다. 복사할 때 쓴다.
const link = (url, label, wrote) => el('a', label, {href: url.href, title: url.href, target: '_blank', rel: 'noreferrer', wrote})
const short = text => { const bare = text.replace(/^https?:\/\//i, '').replace(/[?#].*$/, '').replace(/\/$/, ''); return bare.length > 48 ? bare.slice(0, 47) + '…' : bare }
// 부호로 적은 글자(&#58;)를 풀어서 생긴 주소는 raw(풀기 전 글)에 없어 링크로 만들지 않는다. 실명은 풀기 전 글을 보고 채우므로 그 주소에는 이름이 들어 있을 수 있다(privacy.py의 LINKS).
// 영문이나 숫자 뒤에 붙어 끝나는 한글은 조사로 보고 주소에서 뺀다(…/board에서). 빗금 뒤의 한글은 이름이라 둔다(…/공지사항).
const links = (text, raw) => text.split(/(https?:\/\/[^\s<>()"'`|/가-힣]+(?:\/[^\s<>()"'`|]*)?(?<![.,!?:;*]))/i).flatMap((piece, k) => {
  const [, address, rest = ''] = k % 2 && raw.includes(piece) && piece.match(/^(.*?)((?<=[a-z\d])[가-힣]+)?$/i) || []
  return address && web(address) ? [link(web(address), short(address), address), rest] : [piece]
})
// 이름에 주소가 적혀 있는데 가는 곳이 다르면 실제로 가는 곳을 보인다.
const named = (url, label) => { const said = label.match(/[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?![\w.-])/i)?.[0].toLowerCase(); return !label.trim() || said && !`.${url.hostname}`.endsWith(`.${said.replace(/^www\./, '')}`) || /^https?:/i.test(label) ? short(url.href) : label }

// 부호로 적은 글자(&#58;)를 풀어서 생긴 주소는 링크로 만들지 않는다. 실명을 채울 때는 풀기 전의 글을 보아 주소인 줄 모른다(privacy.py의 LINKS).
// bare: 링크 이름 안이라 주소를 또 링크로 만들지 않는다
const inline = (tokens, bare) => (tokens || []).flatMap(token => {
  if (token.type === 'strong' || token.type === 'em' || token.type === 'del') { const box = el({strong: 'b', em: 'em', del: 'del'}[token.type]); box.append(...inline(token.tokens, bare)); return [box] }
  if (token.type === 'codespan') return [el('code', token.text)]
  if (token.type === 'br') return ['\n']
  if (token.type === 'checkbox') return [token.checked ? '☑ ' : '☐ ']
  if (token.type === 'link' || token.type === 'image') {
    const url = web(token.href), node = token.type === 'image' && !url && picture?.(fileOf(token.href), token.text); if (node) return [node]; if (!url) return [token.raw]
    const name = token.tokens ? inline(token.tokens, true) : [token.text]; if (bare) return name
    const box = link(url, '', token.href); box.append(...name)
    const said = named(url, box.textContent); if (said !== box.textContent) box.textContent = said // 기호를 뺀, 눈에 보이는 이름으로 견준다
    return [box]
  }
  if (token.type === 'escape') return [token.text]
  const text = token.type === 'text' ? token.text : token.raw
  return token.tokens ? inline(token.tokens, bare) : bare ? [text] : links(text, token.raw)
})

// paste: 코드 블록(기안문처럼 다른 곳에 붙여 넣을 글)을 그리는 법
function blocks(tokens, paste) {
  return tokens.flatMap(token => {
    if (['space', 'checkbox'].includes(token.type)) return token.type === 'space' ? [] : inline([token])
    if (token.type === 'hr') return [el('hr')]
    if (token.type === 'code') return [paste(token.text)]
    if (token.type === 'heading') { const head = el('h3', '', {className: `h${token.depth}`}); head.append(...inline(token.tokens)); return [head] }
    if (token.type === 'blockquote') { const box = el('blockquote'); box.append(...blocks(token.tokens, paste)); return [box] }
    if (token.type === 'list') {
      const list = el(token.ordered ? 'ol' : 'ul'), boxed = all => all[0]?.type === 'checkbox' && all[1]?.tokens ? [{...all[1], tokens: [all[0], ...all[1].tokens]}, ...all.slice(2)] : all // 할 일의 네모를 글과 한 줄에 둔다
      // 번호는 AI가 쓴 그대로 둔다. "12. 24.(목) 방학식"처럼 날짜로 시작하는 줄도 목록으로 읽히는데, 다시 세면 날짜가 바뀐다.
      list.append(...token.items.map(item => {
        const row = el('li'), box = el('div'), mark = item.raw.match(/^\s*(\d+[.)]|[-*+])/)?.[1] || '-'
        box.append(...blocks(boxed(item.tokens), paste)); row.append(el('span', /^[-*+]$/.test(mark) ? '•' : mark), box); return row
      }))
      return [list]
    }
    if (token.type === 'table') {
      const row = (cells, tag) => { const tr = el('tr'); tr.append(...cells.map(cell => { const box = el(tag, '', {className: cell.align || ''}); box.append(...inline(cell.tokens)); return box })); return tr }
      const table = el('table'), box = el('div', '', {className: 'table'})
      // marked는 머리글보다 많은 칸을 버린다. AI가 칸을 더 적었으면 뒤에 붙여 보인다.
      const lines = token.raw.trim().split('\n').slice(2).map(line => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).slice(token.header.length).map(text => ({tokens: new marked.Lexer(marked.defaults).inlineTokens(text.trim())})))
      table.append(row(token.header, 'th'), ...token.rows.map((cells, n) => row([...cells, ...(lines[n] || [])], 'td'))); box.append(table)
      return [box]
    }
    const box = el('p'); box.append(...inline(token.tokens || [token])); return [box]
  })
}
// 붙여 넣을 글은 마크다운으로 읽기 전에 떼어 낸다. marked는 여는 줄만큼 들여쓰기를 지우고, 많이 들여 쓴 블록은 글로 읽는다. 닫는 줄이 없으면 아직 쓰는 중이다.
const FENCE = /^[ \t]*(`{3,})[^\n`]*\n([^]*?)(?:(?:^|\n)[ \t]*\1`*[ \t]*$|(?![^]))/gm
export const rich = (text, paste = code => el('pre', code), pictures = null) => {
  text = text.replace(/[\u2028\u2029]/g, '\n') // marked는 이 글자를 줄 바꿈으로 보고 뒤의 빈칸을 지워, 앞의 주소와 뒤의 이름을 한 주소로 잇는다
  const out = []; let at = 0
  picture = pictures
  for (const found of text.matchAll(FENCE)) { out.push(...blocks(marked.lexer(text.slice(at, found.index)), paste), paste(found[2])); at = found.index + found[0].length }
  return [...out, ...blocks(marked.lexer(text.slice(at)), paste)]
}
// 다른 곳에 붙여 넣을 글. 마크다운의 기호가 아니라 화면에 보이는 대로 적고, 표는 엑셀에 붙도록 칸을 탭으로 가른다. 링크는 이름만 남으면 갈 곳을 모르니 주소를 함께 적는다.
export const plain = text => {
  const kids = (node, gap) => [...node.childNodes].map(say).filter(Boolean).join(gap)
  const say = node => {
    if (node.nodeType === 3) return node.data
    const tag = node.localName
    if (tag === 'a') return [node.wrote, node.href].some(url => short(url) === node.textContent) ? node.wrote : `${node.textContent}(${node.wrote})`
    if (tag === 'tr') return [...node.childNodes].map(cell => say(cell).replace(/\n/g, ' ')).join('\t')
    if (tag === 'li') return `${node.firstChild.textContent} ${[...node.lastChild.childNodes].map(kid => ['ul', 'ol'].includes(kid.localName) ? say(kid).replace(/^/gm, '  ') : say(kid)).join('\n')}`
    return kids(node, tag === 'blockquote' ? '\n\n' : ['ul', 'ol', 'table'].includes(tag) || tag === 'div' ? '\n' : '')
  }
  return rich(text, undefined, (name, said) => el('span', said || name)).map(say).filter(Boolean).join('\n\n')
}
