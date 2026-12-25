const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path')
const {paperOf, mend, wrong, contrast} = require('../look.cjs')
const LOOKS = JSON.parse(fs.readFileSync(path.join(__dirname, '../engine/looks.json'), 'utf8')), plain = LOOKS.plain.look

test('기본 서식 셋은 규칙에 맞고, 규칙을 벗어난 값은 까닭과 함께 막는다', () => {
  for (const paper of Object.values(LOOKS)) assert.deepEqual(paperOf(paper), {name: paper.name, about: paper.about, look: paper.look})
  const bad = {ink: '#24503d', size: 40, frame: 0.13, body: '없는 글꼴', head: 'constructor', mark: '※', open: 1, note: null}
  for (const [key, value] of Object.entries(bad)) assert.match(wrong({...plain, [key]: value}).join(), new RegExp(`^${key}`))
  const {head, ...less} = plain; assert.match(wrong(less)[0], /^head/); assert.match(wrong({...plain, 글: '학생 이야기'})[0], /없는 값/)
  assert.ok(contrast('#000000', '#FFFFFF') > 20); assert.match(wrong({...plain, ink: '#CCCCCC'}).join(), /흐려/); assert.match(wrong({...plain, shade: '#111111'}).join(), /흐려/)
  for (const given of [null, [], {name: '가'}, {name: '', look: plain}, {name: '가\u202e나', look: plain}, {name: '<b>', look: plain}, {name: '가'.repeat(21), look: plain}, {name: '가', about: '나'.repeat(61), look: plain}]) assert.throws(() => paperOf(given))
  assert.deepEqual(Object.keys(paperOf({name: ' 우리\n학교 ', about: '', look: plain, 몰래: 1})), ['name', 'about', 'look']); assert.equal(paperOf({name: ' 우리\n학교 ', look: plain}).name, '우리 학교')
})
test('문서에서 읽은 값은 쓸 수 있게 맞추고, 바꾼 것을 알린다', () => {
  const {look, changed} = mend({size: 10, frame: 0.38, ink: '#1F3864', body: '어느 회사 글꼴', shade: null}, plain)
  assert.deepEqual(wrong(look), []); assert.deepEqual([look.size, look.frame, look.ink, look.body, look.shade], [14, 0.4, '#1F3864', plain.body, null]); assert.match(changed.join(), /어느 회사 글꼴/)
  for (const odd of [{ink: '#EEEEEE'}, {shade: '#000000'}, {ink: '#5B9BD5', shade: '#002060'}, {ink: '#767676', shade: '#F0F0EE'}, {text: '#FFFF00', shade: '#FFFFFF'}, {frame: NaN, size: 'x'}]) assert.deepEqual(wrong(mend(odd, plain).look), [])
})
