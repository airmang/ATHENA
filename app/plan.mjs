// 계획 먼저(way.mjs)로 한 말의 상태. 화면과 일(work.cjs)이 같은 것을 본다.
// 다음 말도 계획만 세우는지. 보호를 켠 메인 대화는 그 말로 일을 맡길 때까지만 걸리고(되물으면 이어진다), 계획은 시킨 일마다 기다린다.
export const planOf = w => Boolean(w?.messages.findLast(m => m.who === 'teacher' || w.id === 'main' && w.protect && m.who === 'told')?.plan)
// 계획을 받아 "이대로 시작"을 기다리는지. 보호를 켠 메인 대화는 스스로 계획을 세우지 않으므로, 끈 동안 받은 뒤에 켰을 때만 그렇다.
export const planned = w => w?.state === 'done' && planOf(w) && (w.id !== 'main' || !w.protect || w.messages.slice(w.messages.findLastIndex(m => m.who === 'teacher')).some(m => m.shield === true))
