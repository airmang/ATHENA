// 설정의 AI 아래 "쓴 양". 오늘, 이번 주, 이번 달에 AI마다 몇 번 불렀는지와, API 키로 쓰는 AI의 어림한 값을 표로 보인다.
export function drawSpent(box, list, el) {
  const table = el('table'), head = el('tr'), body = el('tbody'), top = el('thead')
  head.append(...['AI', '오늘', '이번 주', '이번 달'].map(text => el('th', text, {scope: 'col'}))); top.append(head); table.append(top, body)
  for (const {name, cells} of list || []) {
    const row = el('tr'); row.append(el('th', name, {scope: 'row'}), ...cells.map(c => { const cell = el('td', c ? `${c.calls.toLocaleString()}번` : '없음'); if (c?.cost) cell.append(el('small', c.cost)); return cell })); body.append(row)
  }
  const paid = list?.some(a => a.cells.some(c => c?.cost.includes('달러')))
  box.replaceChildren(el('h3', '쓴 양', {id: 'spentof'}), ...(!list ? [el('p', '지금은 알 수 없습니다.')] : !list.length ? [el('p', '이번 주와 이번 달에 쓴 것이 없습니다.')]
    : [table, el('small', `아테나가 AI를 부른 횟수입니다. 일 하나를 하면서도 여러 번 부릅니다. 여러 날 이어진 대화는 날마다 어림해 나누고, 지운 일은 빠집니다.${paid ? ' 값은 AI 회사의 정가로 어림한 것이라 실제 청구와 다를 수 있습니다.' : ''}`)]))
  table.setAttribute('aria-labelledby', 'spentof'); box.hidden = false
}
