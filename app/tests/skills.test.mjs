import {test} from 'node:test'
import assert from 'node:assert/strict'
import {SKILLS} from './eval/스킬과제.mjs'
import {examples, grouped, nameOf} from '../skills.mjs'

test('앱에 드는 학교 스킬은 모두 교사의 말로 적혀 있다', () => {
  const inside = ['pseudonymize', 'hwpx-school'] // 앱이 대신하는 것과 다른 스킬로 이어 주기만 하는 것
  for (const {skill} of Object.values(SKILLS)) if (!inside.includes(skill)) assert.ok(nameOf(skill), skill)
})
test('앱에 있는 스킬만 묶어 내고, 표에 없는 새 스킬도 빠뜨리지 않는다', () => {
  const groups = grouped([{id: 'setuk', about: ''}, {id: 'setuk-style', about: ''}, {id: 'new-one', about: '새로 든 것'}])
  assert.deepEqual(groups.map(([name, list]) => [name, list.map(s => s.name)]), [['수업과 평가', ['세특']], ['그 밖', ['new-one']]])
  assert.equal(groups[1][1][0].about, '새로 든 것')
})
test('본보기는 묶음마다 하나씩이고 날마다 바뀌며 사안 처리는 내지 않는다', () => {
  const on = day => examples(new Date(2026, 11, day, 9)).map(s => s.name)
  assert.equal(on(23).length, 4); assert.notDeepEqual(on(23), on(24)); assert.deepEqual(on(23), examples(new Date(2026, 11, 23, 23)).map(s => s.name))
  for (let day = 1; day <= 31; day++) assert.doesNotMatch(on(day).join(), /학교폭력|침해/)
})
