import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {HUES, hueOf, sift} from '../stall.mjs'

test('서식을 제목 색으로 가르고, 이름이나 색, 글꼴로 찾는다', () => {
  assert.deepEqual(Object.entries(HUES).map(([name, ink]) => hueOf({ink}) === name), [true, true, true, true, true])
  assert.deepEqual(['#1A1A1A', '#24503D', '#8A3B1E', '#1F3864', '#5C4A1E', '#7A1F1F', '#000000', '#FFFFFF'].map(ink => hueOf({ink})), ['먹', '초록', '갈색', '파랑', '갈색', '갈색', '먹', '먹'])
  const looks = JSON.parse(readFileSync(new URL('../engine/looks.json', import.meta.url), 'utf8')), all = [...Object.values(looks), {name: '행사', by: '미술샘', look: {...looks.green.look, ink: '#6B2142'}}]
  const names = ask => sift(all, ask).map(p => p.name)
  assert.equal(names().length, 4); assert.deepEqual(names({hue: '자주'}), ['행사']); assert.deepEqual(names({say: '돋움 초록'}), ['초록 제목 띠']); assert.deepEqual(names({say: '미술샘'}), ['행사']); assert.deepEqual(names({hue: '먹', say: '행사'}), [])
})
