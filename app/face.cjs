// 아바타. 아테나와 담당의 모습과 이름. 앱에 든 기본 캐릭터에서 고르거나, 교사가 Gemini 같은 곳에서 받아 올린 그림(움직이는 GIF도)을
// 문서 엔진(engine/face.py)이 자세별로 잘라 다시 그린 사본만 이 PC에 둔다. 원본과 원본이 있던 자리는 적지 않고, AI에는 보내지 않는다.
const fs = require('node:fs')
const path = require('node:path')
const {keep, load} = require('./document.cjs')

const SEATS = {athena: '아테나', data: '자료 담당', docs: '문서 담당', review: '검토 담당'} // 기본 자리. 교사가 대화로 더한 담당은 list에 넘겨받는다
const POSES = ['rest', 'work', 'ask', 'done'] // 쉴 때, 일할 때, 물어볼 때, 다 했을 때. 물어볼 때는 기본 캐릭터에만 있다

// Gemini에 붙여 넣을 부탁 글. 세 자세를 가로로 나란히 받으면 앱이 셋으로 자른다.
const ASK = `첨부한 그림의 캐릭터로 3초짜리 무한 반복 GIF를 만들어 줘. (그림이 없으면 이 캐릭터로: 여기에 원하는 모습을 적어 주세요)
화면은 가로 3 : 세로 1 비율로, 똑같이 세 칸으로 나누고 세 캐릭터가 처음부터 끝까지 동시에 보이게 해 줘. 카메라는 고정하고 확대나 화면 전환은 하지 마.
세 칸에 같은 캐릭터를 같은 크기로 한 명씩 놓아 줘. 왼쪽은 편안하게 숨 쉬고, 가운데는 집중해서 손을 바쁘게 움직이고, 오른쪽은 두 팔을 들고 기뻐하며 폴짝 뛰게 해 줘.
각 칸의 가운데에 전신이 보이게 하고 움직일 때도 머리와 발이 잘리거나 옆 칸에 넘어가지 않게 해 줘. 배경은 전체가 같은 밝은 회색으로 해 줘. 가구, 소품, 그림자, 구분선, 글자는 빼 줘. 처음과 끝이 자연스럽게 이어지게 해 줘.`

class Faces {
  // cut(file, target, seat): 그림을 자세별로 잘라 target에 <seat>.<자세>.webp로 쓰고 {자세: {n, ms}}를 돌려준다.
  // given: 앱에 든 기본 캐릭터의 폴더(만드는 법은 design/기본-아바타). 처음 것이 아테나의 기본이고, 자리마다 골라 쓴다
  // lost(): 기록이 깨져 비우고 시작했다
  constructor(root, cut, given = path.join(__dirname, 'face'), lost = () => {}) { Object.assign(this, {root, cut, given, lost}) }
  #read(root = this.root) { const kept = load(path.join(root, '모습.json'), {}, this.lost); return kept && typeof kept === 'object' ? kept : {} }
  check() { this.#read() } // 깨졌으면 켤 때 알린다
  #write(all) { keep(path.join(this.root, '모습.json'), JSON.stringify(all)) }
  #seat(seat) { if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(seat)) throw new Error('없는 자리'); fs.mkdirSync(this.root, {recursive: true}); return seat } // 자리 이름이 파일 이름에 들어간다
  #poses(metas, root, name) {
    const poses = {}
    for (const pose of POSES) {
      const meta = metas?.[pose]
      if (!meta) continue
      try { poses[pose] = {n: meta.n, ms: meta.ms, src: 'data:image/webp;base64,' + fs.readFileSync(path.join(root, `${name}.${pose}.webp`)).toString('base64')} } catch { /* 지워졌다 */ }
    }
    return poses.rest ? poses : null
  }
  // 고를 수 있는 기본 캐릭터 [{id, title, look}]. look은 쉴 때 모습이다
  kinds() { return Object.entries(this.#read(this.given)).map(([id, {title, poses}]) => ({id, title, look: this.#poses({rest: poses?.rest}, this.given, id)?.rest})).filter(k => k.look) }
  // more: 더한 담당 [{seat, label, title}]. title은 화면에 보일 이름이다
  list(more = []) {
    const all = this.#read(), given = this.#read(this.given)
    return [...Object.entries(SEATS), ...more.filter(r => !Object.hasOwn(SEATS, r.seat)).map(r => [r.seat, r.title || `${r.label} 담당`])].map(([seat, role]) => {
      const kept = Object.hasOwn(all, seat) && all[seat] || {}, own = this.#poses(kept.poses, this.root, seat)
      const pick = Object.hasOwn(given, kept.pick) ? kept.pick : !own && seat === 'athena' ? Object.keys(given)[0] || '' : '', poses = pick ? this.#poses(given[pick].poses, this.given, pick) : own
      return {seat, role, name: typeof kept.name === 'string' ? kept.name : '', poses, pick, own: own?.rest || null} // pick: 보이는 기본 캐릭터(교사가 고른 그림이면 ''), own: 교사가 넣어 둔 그림
    })
  }
  async draw(seat, file) {
    this.#seat(seat)
    // 새 그림은 따로 잘라 둔 뒤 다 되면 바꿔 넣는다. 잘못된 그림이면 앞 모습이 그대로 남는다.
    const fresh = fs.mkdtempSync(path.join(this.root, '.새 그림-'))
    try {
      const poses = await this.cut(file, fresh, seat)
      for (const pose of POSES) { if (poses[pose]) fs.renameSync(path.join(fresh, `${seat}.${pose}.webp`), path.join(this.root, `${seat}.${pose}.webp`)) }
      const all = this.#read(); all[seat] = {...all[seat], poses}; delete all[seat].pick; this.#write(all)
    } finally { fs.rmSync(fresh, {recursive: true, force: true}) }
  }
  name(seat, name) {
    const all = this.#read(), text = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 12)
    all[this.#seat(seat)] = {...all[seat], name: text}; this.#write(all)
  }
  // 기본 캐릭터를 고른다. 비우면 넣어 둔 그림으로 돌아간다. 넣어 둔 그림은 지우지 않는다
  pick(seat, id = '') {
    if (id && !Object.hasOwn(this.#read(this.given), id)) throw new Error('없는 캐릭터')
    const all = this.#read(); all[this.#seat(seat)] = {...all[seat], pick: id}; if (!id) delete all[seat].pick; this.#write(all)
  }
  // 넣어 둔 그림을 지운다
  clear(seat) {
    const all = this.#read()
    for (const pose of POSES) fs.rmSync(path.join(this.root, `${this.#seat(seat)}.${pose}.webp`), {force: true})
    if (all[seat]) { delete all[seat].poses; this.#write(all) }
  }
  // 없어진 자리의 그림, 고른 것, 이름을 모두 지운다
  drop(seat) { this.clear(seat); const all = this.#read(); if (Object.hasOwn(all, seat)) { delete all[seat]; this.#write(all) } }
}

module.exports = {Faces, SEATS, POSES, ASK}
