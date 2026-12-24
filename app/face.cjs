// 아바타. 아테나와 담당 셋의 모습과 이름. 교사가 Gemini 같은 곳에서 받아 올린 그림(움직이는 GIF도)을
// 문서 엔진(engine/face.py)이 자세별로 잘라 다시 그린 사본만 이 PC에 둔다. 원본과 원본이 있던 자리는 적지 않고, AI에는 보내지 않는다.
const fs = require('node:fs')
const path = require('node:path')

const SEATS = {athena: '아테나', data: '자료 담당', docs: '문서 담당', review: '검토 담당'} // 기본 자리. 교사가 대화로 더한 담당은 list에 넘겨받는다
const POSES = ['rest', 'work', 'done'] // 쉴 때, 일할 때, 다 했을 때

// Gemini에 붙여 넣을 부탁 글. 세 자세를 가로로 나란히 받으면 앱이 셋으로 자른다.
const ASK = `첨부한 그림의 캐릭터로 3초짜리 무한 반복 GIF를 만들어 줘. (그림이 없으면 이 캐릭터로: 여기에 원하는 모습을 적어 주세요)
화면은 가로 3 : 세로 1 비율로, 똑같이 세 칸으로 나누고 세 캐릭터가 처음부터 끝까지 동시에 보이게 해 줘. 카메라는 고정하고 확대나 화면 전환은 하지 마.
세 칸에 같은 캐릭터를 같은 크기로 한 명씩 놓아 줘. 왼쪽은 편안하게 숨 쉬고, 가운데는 집중해서 손을 바쁘게 움직이고, 오른쪽은 두 팔을 들고 기뻐하며 폴짝 뛰게 해 줘.
각 칸의 가운데에 전신이 보이게 하고 움직일 때도 머리와 발이 잘리거나 옆 칸에 넘어가지 않게 해 줘. 배경은 전체가 같은 밝은 회색으로 해 줘. 가구, 소품, 그림자, 구분선, 글자는 빼 줘. 처음과 끝이 자연스럽게 이어지게 해 줘.`

class Faces {
  // cut(file, target, seat): 그림을 자세별로 잘라 target에 <seat>.<자세>.webp로 쓰고 {자세: {n, ms}}를 돌려준다.
  // given: 앱에 든 기본 모습의 폴더. 베타 판에만 있고 정식 판에는 없다. 교사가 고른 그림이 없는 자리에만 보인다
  constructor(root, cut, given = path.join(__dirname, 'beta')) { this.root = root; this.cut = cut; this.given = given }
  #read(root = this.root) { try { const kept = JSON.parse(fs.readFileSync(path.join(root, '모습.json'), 'utf8')); return kept && typeof kept === 'object' ? kept : {} } catch { return {} } }
  #write(all) { fs.writeFileSync(path.join(this.root, '모습.json'), JSON.stringify(all)) }
  #seat(seat) { if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(seat)) throw new Error('없는 자리'); fs.mkdirSync(this.root, {recursive: true}); return seat } // 자리 이름이 파일 이름에 들어간다
  // more: 더한 담당 [{seat, label}]
  list(more = []) {
    const all = this.#read(), given = this.#read(this.given)
    return [...Object.entries(SEATS), ...more.filter(r => !Object.hasOwn(SEATS, r.seat)).map(r => [r.seat, `${r.label} 담당`])].map(([seat, role]) => {
      const kept = Object.hasOwn(all, seat) && all[seat] || {}, read = (metas, root) => {
        const poses = {}
        for (const pose of POSES) {
          const meta = metas?.[pose]
          if (!meta) continue
          try { poses[pose] = {n: meta.n, ms: meta.ms, src: 'data:image/webp;base64,' + fs.readFileSync(path.join(root, `${seat}.${pose}.webp`)).toString('base64')} } catch { /* 지워졌다 */ }
        }
        return poses.rest ? poses : null
      }
      const mine = read(kept.poses, this.root)
      return {seat, role, name: typeof kept.name === 'string' ? kept.name : '', poses: mine || read(Object.hasOwn(given, seat) && given[seat]?.poses, this.given), mine: Boolean(mine)} // mine: 교사가 고른 그림
    })
  }
  async draw(seat, file) {
    this.#seat(seat)
    // 새 그림은 따로 잘라 둔 뒤 다 되면 바꿔 넣는다. 잘못된 그림이면 앞 모습이 그대로 남는다.
    const fresh = fs.mkdtempSync(path.join(this.root, '.새 그림-'))
    try {
      const poses = await this.cut(file, fresh, seat)
      for (const pose of POSES) { if (poses[pose]) fs.renameSync(path.join(fresh, `${seat}.${pose}.webp`), path.join(this.root, `${seat}.${pose}.webp`)) }
      const all = this.#read(); all[seat] = {...all[seat], poses}; this.#write(all)
    } finally { fs.rmSync(fresh, {recursive: true, force: true}) }
  }
  name(seat, name) {
    const all = this.#read(), text = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 12)
    all[this.#seat(seat)] = {...all[seat], name: text}; this.#write(all)
  }
  clear(seat) {
    const all = this.#read()
    for (const pose of POSES) fs.rmSync(path.join(this.root, `${this.#seat(seat)}.${pose}.webp`), {force: true})
    if (all[seat]) { delete all[seat].poses; this.#write(all) }
  }
}

module.exports = {Faces, SEATS, POSES, ASK}
