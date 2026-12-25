// 교사가 넣은 사진을 AI가 눈으로 보게 그림째 보내는 일. 어느 사진을 이번 말에 붙일지 고르고, 줄인 그림을 ACP의 image 블록으로 만든다.
// work.photos[자료 이름]: letters 글자만 보내기로 한 사진, shown 그림을 보인 대화의 번호. 여기에 없는 사진(이 기능 전에 넣은 것)은 교사가 그림째 나간다고 알림을 받은 적이 없어 보내지 않는다.
const fs = require('node:fs')
const path = require('node:path')

const MOST = 10, HEAVY = 20 * 2 ** 20 // 한 번에 보내는 장수와 크기. 헤르메스는 한 말에 열 장까지, ACP는 한 줄에 50MB까지 받는다
const LATELY = 6 // 새 대화로 이으면 AI는 앞서 본 그림을 잊는다. 최근 이만큼의 말에 넣은 사진은 다시 보인다

// 이번 말에 붙일 사진의 이름. 교사가 이름을 부른 것, 아직 보이지 않은 것, 이 대화가 잊은 것 차례다.
// gone: 보내기 전에 멈춘 말인지. 교사는 그 말의 사진도 보내지 않은 줄 알고 있어 딴 말에는 붙이지 않는다. 덜 가려져 대화에서 뺀 말의 사진도 같다.
function wanted(work, text, gone) {
  const asked = work.messages.filter(m => m.who === 'teacher'), ours = new Set(asked.filter(m => m === asked.at(-1) || !gone(m)).flatMap(m => m.files || []))
  const all = Object.keys(work.photos || {}).filter(name => !work.photos[name].letters && ours.has(name)), shown = name => work.photos[name].shown
  const label = name => work.pictures?.[name] && new RegExp(path.parse(work.pictures[name]).name.replace('사진', '사진 ?') + '(?![\\d장])')
  const lately = new Set(asked.slice(-LATELY).flatMap(m => m.files || []))
  return [...new Set([...all.filter(name => text.includes(name) || label(name)?.test(text)), ...all.filter(name => !shown(name)), ...all.filter(name => shown(name) !== work.session && lately.has(name))])]
}

// names의 사진을 붙일 블록과, 교사에게 알릴 말. label은 이름표를, shrink는 줄인 그림의 파일들과 전체 쪽수를 준다. 이름표에는 원래 파일 이름을 넣지 않는다.
// 엔진은 글 조각을 모두 앞에 모으고 그림을 차례대로 뒤에 붙이므로, 이름표마다 몇 번째 그림인지 적는다.
async function pack(names, label, shrink) {
  const blocks = [], labels = [], sent = [], left = [], bad = [], cut = []
  let size = 0
  for (const name of names) {
    if (left.length || labels.length >= MOST) { left.push(name); continue }
    let made
    try { made = await shrink(name) } catch (error) { if (error.stopped) throw error; console.error(error); bad.push(name); continue }
    const images = made.files.map(file => ({mimeType: file.endsWith('.png') ? 'image/png' : 'image/jpeg', data: fs.readFileSync(file)})), heavy = images.reduce((n, i) => n + i.data.length, 0)
    if (labels.length && (labels.length + images.length > MOST || size + heavy > HEAVY)) { left.push(name); continue }
    images.forEach(({mimeType, data}, n) => {
      labels.push(label(name) + (made.total > 1 ? ` ${n + 1}쪽` : ''))
      blocks.push({type: 'text', text: `[그림 ${labels.length}: ${labels.at(-1)}]`}, {type: 'image', mimeType, data: data.toString('base64')})
    })
    if (made.total > images.length) cut.push({name, total: made.total, few: images.length})
    size += heavy; sent.push(name)
  }
  const note = [labels.length ? '교사가 넣은 사진을 이 말에 그림으로 붙였다. 아래는 붙은 차례와 이름표다.' : '',
    ...cut.map(c => `${label(c.name)}: 모두 ${c.total}쪽인데 앞 ${c.few}쪽만 붙였다.`),
    left.length ? `한 번에 보낼 수 있는 만큼만 붙여 ${left.length}장이 남았다: ${left.map(label).join(', ')}. 남은 것은 다음 말에 이어서 붙는다. 아직 보지 못했다고 교사에게 알린다.` : '',
    bad.length ? `그림으로 바꾸지 못해 붙이지 못했다: ${bad.map(label).join(', ')}.` : ''].filter(Boolean).join('\n')
  const told = [...cut.map(c => `"${c.name}" 파일은 모두 ${c.total}쪽이라 앞 ${c.few}쪽만 그림으로 보냈습니다. 나머지 쪽은 읽은 글자만 전했습니다.`),
    left.length ? `한 번에 보낼 수 있는 만큼만 보내, 사진 ${names.length}장 가운데 ${sent.length}장을 그림으로 보냈습니다. 나머지는 다음 말을 보내실 때 이어서 보냅니다.` : '',
    bad.length ? `그림으로 보내지 못한 사진이 있어 읽은 글자만 전했습니다: ${bad.join(', ')}` : ''].filter(Boolean)
  return {blocks: note ? [{type: 'text', text: note}, ...blocks] : [], labels, sent: [...sent, ...bad], told}
}

const UNSEEN = [{type: 'text', text: '교사가 넣은 사진의 그림은 전하지 못했다. 읽은 글만 보고, 그림을 본 것처럼 말하지 않는다.'}]
// 그림을 받지 않는 모델이거나 그림이 까다로워 말 전체를 거절했을 때 헤르메스가 적는 까닭
const REFUSED = /image|multimodal|format_error|payload_too_large/

module.exports = {wanted, pack, UNSEEN, REFUSED}
