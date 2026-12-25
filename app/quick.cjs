// 작은 입력창(desk.cjs)에서 맡긴 말과 자료를 메인 대화나 새 일로 보낸다. 가리고 살피는 것은 큰 창과 같은 길(work.cjs)이다.
const path = require('node:path')
const {WorkError} = require('./document.cjs')

// 이 자리로 보내면 가려서 가는지. 창에 적는 글과 보낼 때 쓰는 값이 이 하나다. 메인이 일하는 중에 바꾸기로 했으면(shieldNext) 줄 세운 말은 바뀐 대로 나간다.
const guarded = (works, to) => { const main = works.get('main'); return to === 'new' || (main.shieldNext ?? main.protect) !== false }

// 받은 것이 확실해지면 끝나고, 받지 못하면 까닭을 던져 쓴 글과 자료가 창에 남게 한다.
// protect는 창에 보인 값이다. 살피는 사이에 바뀌어도 보인 것과 다르게 보내지 않는다.
// letters: 글자만 보내기로 한 사진, plain: 창에 가리지 못한다고 보인 파일. 거기 없는 것이 가리지 못하는 것으로 드러나면 보내지 않고 알린다.
async function send(works, {text, files = [], to = 'main', protect, letters = [], plain = []}) {
  const same = () => { if (protect !== guarded(works, to)) throw new WorkError('그새 개인정보 보호가 바뀌었습니다. 위의 표시를 보고 다시 보내 주세요.') }
  if (to !== 'new') works.dawn(true) // 어제 끈 메인이면 먼저 켠다
  same()
  const id = to === 'new' ? null : 'main', ask = {id, text, files, protect, materials: true, at: '작은 입력창'}
  if (id && files.length && works.running.has(id)) throw new WorkError('메인 대화가 일하는 중이라 자료를 받지 못합니다. 새 일로 보내거나 끝난 뒤에 보내 주세요.')
  let pass
  if (protect && works.toSee(ask)) try {
    // 큰 창이 메인 대화의 자료를 살피거나 보호를 바꾸는 중이면 끝나기를 기다린다. 같은 자리를 함께 살피면 서로 거두며 끝나지 않는다.
    while (id && (works.seating.has(id) || [...works.checks].some(([at, turn]) => turn.scope === id && !works.checked.has(at)))) await new Promise(done => setTimeout(done, 200))
    let out = await works.check(ask)
    if (out.gone) out = await works.check(ask) // 살피는 사이 큰 창을 닫거나 명단을 바꾸면 거둔다. 한 번만 다시 살핀다
    if (out.gone) throw new WorkError('자료를 살피는 사이 명단이나 자료가 바뀌어 보내지 않았습니다. 다시 보내 주세요.')
    same()
    if (out.remaining.length) throw new WorkError(`가리라고 하신 “${out.remaining.join('”, “')}”을 다 가리지 못해 보내지 않았습니다. 아테나를 열어 넣어 주세요.`)
    const late = [...(works.sift({files, protect}).raw || []), ...(out.raw || [])].filter(({file}, n, all) => !plain.includes(file) && !letters.includes(file) && all.findIndex(r => r.file === file) === n), names = late.slice(0, 3).map(({file}) => path.basename(file)).join(', ')
    if (late.length) throw Object.assign(new WorkError(`${names}${late.length > 3 ? ` 외 ${late.length - 3}개` : ''}: ${late.every(({what}) => what === '사진') ? '사진 속 이름과 얼굴은 가리지 못합니다' : '읽지 못해 가리지 못합니다'}. 아직 보내지 않았습니다. 원본 그대로 보내려면 보내기를 다시 눌러 주세요.`), {late})
    pass = works.approve({...ask, seal: out.seal})
  } catch (error) { works.uncheck(ask.at); throw error /* 살핀 것과 빌린 예비 대화를 남기지 않는다 */ } else pass = works.plain({id, protect})
  if (letters.length) pass.letters = letters
  if (!id) {
    const {work, done} = works.start(text, files, {protect, ...pass})
    done.catch(console.error)
    return works.taken(work.id)
  }
  const busy = works.running.has(id)
  works.say(id, text, null, files, {...pass, soon: true, ...(works.planning(id) && {plan: true})}).catch(console.error)
  if (!busy) await works.taken(id) // 줄에 세운 말은 바로 받은 것이다
}

module.exports = {guarded, send}
