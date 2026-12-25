// AI가 결과 폴더에 만든 것의 형식. 무엇이든 거두고, 형식에 따라 이름을 되돌리는 법과 여는 법만 다르다.
const {createHash} = require('node:crypto'), {isUtf8} = require('node:buffer')
const fs = require('node:fs'), path = require('node:path')

// 이름을 가리고 되돌릴 수 있는 것(privacy.py의 READABLE과 같게). 그 밖은 그대로 거둔다
const MASKED = /\.(hwpx|xlsx|pptx|docx|txt|md|csv|tsv|json|html?|svg|xml|py|js|ts|css|ya?ml|ini|log|srt|vtt|ics|sql|r|sh|bat|ps1|vbs)$/i
const OFFICE = /\.(hwpx|xlsx|pptx)$/i // 앱이 자리마다 읽고 고치는 문서
// 코드로 만든 동영상, 그림, 소리와 묶음. 글이 아니라서 가명을 실명으로 되돌리지 못한다
const MEDIA = /\.(mp4|webm|gif|png|jpe?g|webp|mp3|wav|m4a|pdf|zip)$/i
// 눌러 열어도 돌지 않는 것(screen.mjs의 OPENS와 같게). 그 밖(js, py, bat, exe, lnk 등)은 윈도가 실행할 수 있어 열지 않고 폴더에서 보여 준다
const OPENS = /\.(hwpx?|docx|xlsx|pptx|pdf|txt|md|csv|tsv|json|xml|html?|svg|png|jpe?g|gif|webp|bmp|mp4|webm|mp3|wav|m4a|zip|srt|vtt|ics|log)$/i
// 교사가 말로 만든 화면 도구. 코드라서 이름을 되돌려 넣지 않고, 앱이 가둔 창에서만 띄운다. 밖으로는 교사가 누른 "파일로 저장"(webtool.cjs)으로만 나간다. 틀은 엔진(tool.py)이 씌운다.
// 도구로 거둔 판에는 연결한 자료(uses, 없으면 빈 목록)를 적는다. 그 표시가 없는 html은 AI가 따로 쓴 것이나 교사가 고쳐 저장한 것이라, 이름이 들었을 수 있는 보통 글 파일이다
const TOOL = /\.html$/i
const isTool = (doc, version = doc.versions.at(-1)) => TOOL.test(doc.name) && Array.isArray(version?.uses)
const toolMeta = text => { try { const meta = JSON.parse(text.match(/<script type="application\/json" id="athena-tool">([^]*?)<\/script>/)[1]); return {about: String(meta.about || ''), uses: [].concat(meta.uses || []).filter(u => typeof u?.file === 'string')} } catch { return null } }
// 저장하다 만 파일은 묶음의 끝 표시가 없다. 글은 어디까지가 끝인지 알 수 없어 그대로 둔다
function whole(name, data) {
  if (!data.some(byte => byte) || /\.(part|tmp|crdownload)$/i.test(name)) return false // 비었거나, 전원이 나가 0으로만 찼거나, 받다 만 것
  if (/\.(hwpx|xlsx|pptx|docx|zip)$/i.test(name)) return data.subarray(0, 2).equals(Buffer.from('PK')) && data.subarray(-65557).includes('PK\x05\x06')
  if (/\.pdf$/i.test(name)) return data.subarray(-2048).includes('%%EOF')
  return !TOOL.test(name) || !toolMeta(data.toString('utf8')) || data.subarray(-64).toString().trimEnd().endsWith('</html>')
}
// 폴더 안의 파일을 "하위/이름"으로. 파이썬이 남긴 캐시와 오피스가 열어 둔 표시는 뺀다
const inside = folder => fs.readdirSync(folder, {recursive: true, withFileTypes: true}).filter(f => f.isFile() && !f.name.startsWith('~$')).map(f => path.relative(folder, path.join(f.parentPath, f.name)).split(path.sep).join('/')).filter(name => !name.includes('__pycache__/')).sort()
const folderMark = folder => { const sum = createHash('sha256'); for (const name of inside(folder)) sum.update(name + '\0').update(fs.readFileSync(path.join(folder, name))).update('\0'); return sum.digest('hex') }
// 윈도의 엑셀은 앞에 표시(BOM)가 없는 csv를 옛 한글 부호로 읽어 글자를 깨뜨린다
function forExcel(file) {
  if (!/\.(csv|tsv)$/i.test(file)) return
  const data = fs.readFileSync(file), mark = Buffer.from([0xef, 0xbb, 0xbf])
  if (!data.subarray(0, 3).equals(mark) && data.some(byte => byte > 127) && isUtf8(data)) fs.writeFileSync(file, Buffer.concat([mark, data]))
}

// 브라우저에서 열면 속의 코드가 돌거나 바깥 주소를 불러올 수 있는 파일과, 그것이 든 묶음. 위험한 꼴을 가려내려 하면 비켜 가는 꼴이 늘 남아 내용은 보지 않는다(선생님 결정 2026-12-25)
const reaches = (name, data) => {
  if (/\.(html?|svg|xml)$/i.test(name)) return true
  if (!/\.zip$/i.test(name)) return false
  for (let at = 0, size = 1 << 26; at < data.length; at += size) if (/\.(html?|xht|mht|svg|xml|zip)/i.test(data.toString('latin1', at, at + size + 8))) return true // 묶음 속 이름은 압축하지 않고 적힌다. 큰 묶음은 한 번에 글로 바꾸지 못한다
  return false
}

module.exports = {reaches, MASKED, OFFICE, MEDIA, OPENS, TOOL, isTool, toolMeta, whole, inside, folderMark, forExcel}
