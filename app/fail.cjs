// 일을 끝내지 못한 까닭과, 교사에게 보일 말. 화면은 여기서 정한 말을 그대로 쓴다.

// short: 작업 이력에 붙는 말, head: 대화에 크게 보이는 말, text: 그 아래 설명. 설명이 없으면 오류의 글을 쓴다.
// again: 누르면 다시 하는 단추의 말. 없으면 같은 말로 다시 해도 소용없는 일이다.
const kinds = AI => ({
  login: {short: '연결이 끊겨 멈춤', head: `${AI} 연결이 끊겨 멈췄습니다`, text: `${AI} 로그인이 풀렸습니다. 다시 연결하면 이 일을 이어서 합니다.`, again: '다시 연결하기'},
  usage: {short: '사용량이 참', head: `${AI} 사용량이 다 찼습니다`, text: '시간이 지나 사용량이 다시 생기면 할 수 있습니다. API 키로 쓰는 AI라면 남은 금액도 확인해 주세요.', again: '다시 하기'},
  net: {short: '인터넷이 끊겨 멈춤', head: `${AI}에 닿지 못해 멈췄습니다`, text: '인터넷이 되는지 확인하고 다시 해 주세요.', again: '다시 하기'},
  busy: {short: `${AI}에서 답이 오지 않음`, head: `${AI}에서 답이 오지 않았습니다`, text: `${AI} 쪽에 문제가 있습니다. 조금 뒤 다시 하면 됩니다.`, again: '다시 하기'},
  long: {short: '대화가 너무 길어 멈춤', head: '대화가 너무 길어 멈췄습니다', text: '이 대화가 AI가 한 번에 읽을 수 있는 양을 넘었습니다. 다시 하면 앞부분을 요약해 새로 이어서 합니다.', again: '요약하고 다시 하기'},
  big: {short: '글이 너무 길어 멈춤', head: '글이 너무 길어 보내지 못했습니다', text: '한 번에 보낸 글이 AI가 읽을 수 있는 양을 넘었습니다. 글을 나누거나 자료로 넣어 다시 보내 주세요.'},
  refused: {short: `${AI}에서 거절함`, head: `${AI}에서 이 일을 거절했습니다`, text: '말을 바꿔 다시 맡겨 주세요.'},
  late: {short: '오래 걸려 멈춤', head: '하다가 멈췄습니다', text: 'AI가 오랫동안 아무 답도 하지 않아 멈췄습니다.', again: '다시 하기'},
  answer: {short: '답을 끝까지 받지 못함', head: '답을 끝까지 받지 못했습니다', text: `인터넷과 ${AI} 로그인을 확인해 주세요.`, again: '확인하고 다시 하기'},
  start: {short: '시작하지 못함', head: '시작하지 못했습니다', again: '다시 하기'},
  off: {short: '아테나가 꺼져 멈춤', head: '하다가 멈췄습니다', text: '일하는 사이 아테나가 꺼졌습니다.', again: '다시 하기'},
  left: {short: '한도에 닿아 멈춤', head: '하다가 멈췄습니다', again: '이어서 하기'},
  again: {short: '끝내지 못함', head: '끝내지 못했습니다', again: '다시 하기'},
  other: {short: '끝내지 못함', head: '끝내지 못했습니다'}
})
// 헤르메스가 나눈 까닭(error_classifier.py의 FailoverReason)을 교사가 할 일이 같은 것끼리 묶는다.
const REASONS = {auth: 'login', auth_permanent: 'login', billing: 'usage', rate_limit: 'usage', upstream_rate_limit: 'usage', timeout: 'net', ssl_cert_verification: 'net',
  overloaded: 'busy', server_error: 'busy', context_overflow: 'long', payload_too_large: 'long', content_policy_blocked: 'refused', guardrail_blocked: 'refused'}

// began: AI가 도구를 쓰기 시작한 뒤인지. 그러면 처음부터 다시 하지 않고 이어서 한다.
function failure(kind, message, began, AI) {
  const all = kinds(AI), {again, ...said} = all[kind] || all.other
  return {kind, began, text: message, ...said, again: again && began && kind !== 'login' && kind !== 'long' ? '이어서 하기' : again}
}
module.exports = {failure, REASONS}
