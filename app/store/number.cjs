// 스토어는 0으로 시작하는 묶음 번호를 받지 않는다. 앱의 버전은 그대로 두고 묶음 안의 번호만 첫 자리를 하나 올린다: 0.2.0 → 1.2.0.0, 뒤에 1.0.0 → 2.0.0.0.
// 늘 하나를 올리므로 앱의 버전이 커지면 묶음 번호도 커진다.
const fs = require('node:fs')
module.exports = file => {
  const text = fs.readFileSync(file, 'utf8'), made = text.replace(/(<Identity\b[^>]*\sVersion=["'])(\d+)/, (_, head, major) => head + (Number(major) + 1))
  if (made === text) throw Error('묶음의 번호를 찾지 못했습니다.')
  fs.writeFileSync(file, made)
}
