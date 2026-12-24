// 끝난 뒤 아직 열어 보지 않은 일. 화면과 떼어 두어 시험할 수 있게 한다.
// 선생님이 볼 것은 아테나의 답과 끝내지 못했다는 알림이다. 선생님이 한 말, 멈춘 알림, 이름 바꾸기는 세지 않는다.
// 메인 대화에 오는 다른 일의 보고도 세지 않는다. 그 일 자체에 새 답이 붙으므로 두 번 알리지 않는다.
export const answeredAt = w => (w.messages || []).findLast(m => m.who === 'agent' || m.who === 'app' && m.fail)?.at || ''

// marks: 일마다 마지막으로 본 답의 때. since: 이 PC에서 처음 센 때. 그 전에 끝난 일은 본 것으로 친다(처음 켰을 때 모든 일이 새것으로 보이지 않게).
export const unread = (w, marks, since) => w.state !== 'working' && answeredAt(w) > (marks[w.id] || since || '')

// 본 것으로 적는다. 지운 일의 표시는 버린다. 바뀌었으면 새 표를, 아니면 null을 준다.
export function markRead(w, marks, ids) {
  const at = w && answeredAt(w), have = new Set(ids)
  const next = Object.fromEntries(Object.entries({...marks, ...(at && at > (marks[w.id] || '') ? {[w.id]: at} : {})}).filter(([id]) => have.has(id)))
  return JSON.stringify(next) === JSON.stringify(marks) ? null : next
}
