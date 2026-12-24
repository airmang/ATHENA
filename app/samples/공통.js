// 업무 견본이 함께 쓰는 것. 띄울 때 견본에 넣는다(school.cjs sample).
const $ = id => document.getElementById(id)
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
// 적은 것은 이 페이지의 브라우저 저장소에만 두고, 아테나가 이 PC의 페이지 폴더에 옮겨 둔다.
const read = (key, empty) => { try { return {...empty, ...JSON.parse(localStorage.getItem(key) || '{}')} } catch { return empty } }
// 지우기는 한 번 더 눌러야 한다
const drop = (label, go) => el('button', label, {type: 'button', onclick: event => { const b = event.currentTarget; if (b.dataset.sure) return go(); b.dataset.sure = '1'; b.textContent = '한 번 더 누르면 지웁니다' }, onblur: event => { delete event.currentTarget.dataset.sure; event.currentTarget.textContent = label } })
// 학생 명단에 넣어 둔 학생을 가져온다. 명단이 여럿이면 고르게 한다. take([{no, number, name, group}])
async function fromRoster(box, take) {
  const say = text => box.replaceChildren(el('p', text, {className: 'told'}))
  let lists
  try { lists = await athena.roster() } catch (error) { return say(error.message) }
  if (!lists.length) return say('학교 업무와 자료의 학생 명단에 명렬표나 출석부를 먼저 넣어 주세요.')
  const use = list => { const n = take(list.people.map(p => ({...p, group: list.group || list.name}))); say(n ? `${n}명을 넣었습니다.` : '이미 모두 들어 있습니다.') }
  if (lists.length === 1) return use(lists[0])
  box.replaceChildren(el('p', '어느 명단에서 가져올까요?', {className: 'told'}), ...lists.map(list => el('button', `${list.group || list.name} (${list.people.length}명)`, {type: 'button', onclick: () => use(list)})))
}
// 명단의 학생을 이미 있는 학생과 견줘 새 학생만 더한다. 같은 반에 이름이 같아도 번호나 학번이 다르면 다른 학생이다.
const join = (students, people) => { const has = p => students.some(s => s.name === p.name && s.group === p.group && (s.no || '') === (p.no || '') && (s.number || '') === (p.number || '')), fresh = people.filter(p => !has(p)); students.push(...fresh.map(p => ({id: newId(), ...p}))); return fresh.length }
const named = s => [s.no, s.name].filter(Boolean).join(' ')
const groupsOf = students => [...new Set(students.map(s => s.group).filter(Boolean))]
