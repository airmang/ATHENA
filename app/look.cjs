// 서식(문서 모양)의 값과 검사. 앱, AI, 가져온 파일, 마켓에서 온 것이 모두 여기를 지난다. 마켓 서버(market/)도 이 파일을 함께 써서 다른 부품을 부르지 않는다.
// 서식은 아래 값의 묶음뿐이라 문서의 글, 그림, 로고, 코드를 담지 못한다. 그리는 것은 engine/school_look.py다.
const HEADS = {plain: '제목 글자만', band: '색 띠에 흰 제목', line: '제목 아래 굵은 줄', rails: '제목 위아래에 굵은 줄', box: '두 줄 테두리 상자 안에 제목', letter: '가정통신문처럼 한 줄 세 칸, 왼쪽에 부서나 학교, 가운데에 제목, 오른쪽에 날짜', exam: '시험지처럼 이중선, 왼쪽에 학년도와 학기, 오른쪽에 학년이나 과목'}
const NOTES = {side: '이름 칸 옆에 글 칸', stack: '이름 줄 아래에 글 칸', open: '소제목 아래에 테두리 없이'}
// 한글을 깔면 있거나 학교 PC에 흔한 글꼴. 이 밖의 글꼴은 받은 PC에 없기 쉬워 쓰지 않는다.
const FACES = ['함초롬바탕', '함초롬돋움', '맑은 고딕', '바탕', '돋움', '굴림', '궁서', '휴먼명조', 'HY헤드라인M', 'HY견고딕', 'HY견명조', 'HY중고딕', '나눔고딕', '나눔명조']
const MARKS = ['1.', '가.', '■', '□', '○'], FRAMES = [0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7]
const among = list => [v => list.includes(v), list.join(', ')], tint = [v => typeof v === 'string' && /^#[0-9A-F]{6}$/.test(v), '#RRGGBB(대문자)']
const RULES = {
  head: among(Object.keys(HEADS)), ink: tint, text: tint, line: tint, shade: [v => v === null || tint[0](v), '#RRGGBB나 null(칠하지 않음)'], body: among(FACES), label: among(FACES),
  size: [v => Number.isInteger(v) && v >= 14 && v <= 24, '14~24의 정수'], align: among(['center', 'left']), mark: among(MARKS), frame: among(FRAMES), open: [v => typeof v === 'boolean', 'true나 false'], note: among(Object.keys(NOTES))
}
const LABELS = {head: '제목', ink: '제목과 이름 칸 글, 바깥 선의 색', text: '본문 글의 색', line: '표 안 선의 색', shade: '이름 칸의 바탕색', body: '본문 글꼴', label: '이름 칸과 소제목의 글꼴', size: '제목 크기', align: '제목 자리', mark: '소제목 앞 표시', frame: '표 바깥 선의 두께(mm)', open: '표 양옆을 틈', note: '긴 글 칸의 모양'}
// 두 색이 얼마나 갈리는지(WCAG). 4.5가 안 되면 글이 잘 읽히지 않는다.
const level = color => [1, 3, 5].map(n => parseInt(color.slice(n, n + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, n) => sum + v * [0.2126, 0.7152, 0.0722][n], 0)
const contrast = (a, b) => { const [x, y] = [level(a), level(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const faint = look => [['ink', look.shade || '#FFFFFF'], ['ink', '#FFFFFF'], ['text', '#FFFFFF']].filter(([key, on]) => contrast(look[key], on) < 4.5).map(([key, on]) => `${LABELS[key]} ${look[key]}이(가) ${on} 위에서 흐려 잘 읽히지 않는다.`).concat(contrast(look.line, '#FFFFFF') < 1.3 ? [`${LABELS.line} ${look.line}은(는) 너무 옅어 선이 보이지 않는다.`] : [])
// 틀린 것의 까닭을 모두 돌려준다. 비었으면 쓸 수 있는 서식이다.
function wrong(look) {
  if (!look || typeof look !== 'object' || Array.isArray(look)) return ['look에 모양 값을 모두 준다.']
  const bad = [...Object.keys(look).filter(key => !Object.hasOwn(RULES, key)).map(key => `${key}은(는) 없는 값이다.`), ...Object.entries(RULES).filter(([key, [fits]]) => !Object.hasOwn(look, key) || !fits(look[key])).map(([key, [, says]]) => `${key}(${LABELS[key]})은(는) ${says} 가운데서 준다.`)]
  return bad.length ? bad : faint(look)
}
// 문서에서 읽은 값을 쓸 수 있게 맞춘다. 규칙에 없는 값은 base의 값으로 두고, 바꾼 것을 함께 돌려준다.
function mend(read, base) {
  const look = {...base}, changed = []
  for (const [key, value] of Object.entries(read)) {
    const near = key === 'frame' ? FRAMES.reduce((a, b) => Math.abs(b - value) < Math.abs(a - value) ? b : a) : key === 'size' ? Math.min(24, Math.max(14, Math.round(value))) : value
    if (RULES[key]?.[0](near)) look[key] = near; else changed.push(`${LABELS[key] ?? key}: ${value} 대신 ${base[key]}`)
  }
  // 글의 색을 흰 바탕에 먼저 맞추고, 그 색이 읽히지 않는 칠은 뺀다
  for (const key of ['ink', 'text']) if (contrast(look[key], '#FFFFFF') < 4.5) { look[key] = base[key]; changed.push(LABELS[key]) }
  if (contrast(look.line, '#FFFFFF') < 1.3) { look.line = base.line; changed.push(LABELS.line) }
  if (look.shade && contrast(look.ink, look.shade) < 4.5) { look.shade = null; changed.push(LABELS.shade) }
  return {look, changed}
}
// 이름, 설명, 올린 사람. 남이 쓴 것도 화면에 보이므로 한 줄과 흔한 글자만 받는다.
const line = (value, most) => { const text = String(value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim(); return text.length <= most && /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 .,()~·&+-]*$/.test(text) ? text : null }
// 서식 하나(이름, 설명, 모양)를 검사해 아는 값만 담아 돌려준다. 틀렸으면 까닭을 던진다.
function paperOf(given) {
  const name = line(given?.name, 20), about = line(given?.about, 60), by = line(given?.by, 12), bad = []
  if (!name) bad.push('이름은 한 줄, 20자까지 한글, 영문, 숫자와 흔한 문장 부호로 적는다.')
  if (about === null) bad.push('설명은 한 줄, 60자까지 한글, 영문, 숫자와 흔한 문장 부호로 적는다.')
  if (by === null) bad.push('올린 사람은 12자까지 한글, 영문, 숫자와 흔한 문장 부호로 적는다.')
  bad.push(...wrong(given?.look))
  if (bad.length) throw new Error(bad.join(' '))
  return {name, about, ...(by && {by}), look: Object.fromEntries(Object.keys(RULES).map(key => [key, given.look[key]]))}
}
const HOW = `모양 값은 ${Object.entries(RULES).map(([key, [, says]]) => `${key} ${LABELS[key]}(${says})`).join(', ')}이다. head는 ${Object.entries(HEADS).map(([k, v]) => `${k} ${v}`).join(', ')}. note는 ${Object.entries(NOTES).map(([k, v]) => `${k} ${v}`).join(', ')}.`

// 서식을 나눌 때 지킬 것. 앱(서식 마켓의 "나누기 규칙")과 마켓의 첫 화면이 같은 글을 보인다.
const MANNERS = [
  '직접 만든 서식이나 나눠도 되는 서식만 올립니다.',
  '이름, 설명, 올린 사람에 학생이나 다른 사람의 이름, 학교 이름, 연락처를 적지 않습니다.',
  '욕설, 차별하는 말, 광고, 거짓 정보, 법을 어기는 내용을 적지 않습니다.',
  '아테나를 만든 사람이 먼저 보고 규칙에 맞는 것만 싣습니다. 실은 뒤에도 규칙에 어긋나면 내립니다.',
  '규칙에 어긋난 서식은 그 서식을 크게 연 뒤 "신고하기"로 알려 주세요. 내가 올린 것을 내리고 싶을 때도 "문의와 신고"로 알려 주시면 됩니다.'
]
const WHYS = {name: '사람이나 학교의 이름이 있음', rude: '욕설이나 차별하는 말이 있음', ad: '광고나 거짓 정보가 있음', copy: '나누면 안 되는 것을 올림', other: '그 밖에 규칙에 어긋남'}

module.exports = {MANNERS, WHYS, paperOf, mend, wrong, contrast, HOW}
