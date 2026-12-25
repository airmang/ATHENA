// 끝까지 해내기. AI가 스스로 적은 할 일(todo_list)에 손대지 않은 것이 남았는데 답을 끝냈으면 이어서 시킨다.
// AI를 더 부르는 때는 이것뿐이다: 이번 말에서 고친 할 일 목록에 아직 시작하지 않은 것(pending)이 있고, 답에 교사가 정할 것이 없다.
// 헤르메스의 목록은 대화 내내 이어져 지난번에 적은 것도 섞인다. 이번에 시킨 것만 하는 것은 이어 시키는 말(prompts.cjs의 more)로 맡긴다.
// 남은 수가 줄어드는 동안만, 많아야 MORE번 부른다. 할 일을 적지 않는 보통 일과 다 한 일은 늘 한 번이다.
// 헤르메스의 /goal은 쓰지 않는다. 답마다 판정하는 AI를 한 번 더 부르고, 앱이 답을 받은 뒤에도 제 차례를 스스로 이어 가 멈춤과 가리기의 통로 밖에서 돈다.
const MORE = 5

// run: 하는 일. left는 손대지 않은 할 일(이번 말에서 목록을 고치지 않았으면 null), full은 엔진의 한도에 닿아 끝났는지(work.cjs의 ask가 적는다)
// asks: 답이 교사에게 정할 것을 묻는지, able: 지금 이 대화로 더 시킬 수 있는지, again: 한 번 더 시키고 그 답을 받는다
// failed: 이어 시키다 멈추거나 실패한 까닭. 먼저 받은 답을 잃지 않게 함께 돌려준다. 보내지 않은 것(stale)은 실패가 아니다
async function finish(run, raw, {asks, able, again}) {
  let left = run.left || []
  for (let n = 0; n < MORE && left.length && !run.full && !asks(raw) && able(); n++) {
    const before = left.length
    try { raw = await again() } catch (failed) { return {raw, left, ...(!failed.stale && {failed})} }
    left = run.left || left // 목록을 고치지 않았으면 그대로 남은 것이다
    if (left.length >= before) break
  }
  return {raw, left: !run.full && asks(raw) ? [] : left}
}
// 교사에게 보일 남은 까닭. 다 했으면 빈 글
function remaining(left, full) {
  const more = left.length > 5 ? ` 외 ${left.length - 5}개` : ''
  return [full && 'AI가 한 번에 일할 수 있는 만큼 하고 멈췄습니다.', left.length && `아테나의 할 일 목록에 끝났다고 표시하지 않은 것이 ${left.length}개 있습니다: ${left.slice(0, 5).join(', ')}${more}.`].filter(Boolean).join(' ')
}
module.exports = {finish, remaining}
