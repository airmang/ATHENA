// 묶음에 든 공개 프로그램의 이름, 판, 라이선스 글을 실제로 담긴 파일에서 모아 글 하나로 만든다.
// 설치 파일을 만들 때 bundle.mjs가 부르고, 설정의 정보에서 연다. 글을 찾지 못한 부품이 있으면 bundle.mjs가 멈춘다.
// 꾸러미에 글이 들어 있지 않은 부품의 글은 app/licenses/<이름>.txt에 원래 배포한 곳의 것을 그대로 둔다. 노드 부품은 이름 앞에 npm-을 붙인다. 배포한 곳에도 글이 없으면 그렇다고 적고 표준 글을 둔다.
//   node app/notices.mjs <묶음 폴더> [<더 볼 폴더>...]     글을 화면에 낸다. 라이선스 글을 찾지 못한 부품은 끝에 알린다.
import fs from 'node:fs'
import path from 'node:path'

const OWN = 'NOTICES.txt', MORE = path.join(import.meta.dirname, 'licenses')
// 이름에 LICENSE, COPYING, NOTICE(ThirdPartyNotices), COPYRIGHT가 든 글 파일. 이름만 닮은 코드는 아니다.
const LEGAL = name => /licen[sc]e|copying|notice|copyright/i.test(name) && !/\.([cm]?js|ts|pyi?|pyc|pyd|json|html|h|c|so|dll|exe)$/i.test(name)
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').trim()
const all = files => [...new Set(files.filter(file => fs.existsSync(file) && fs.statSync(file).isFile()).map(read).filter(Boolean))]
const field = (meta, name) => meta.match(new RegExp(`^${name}: *(.+)$`, 'mi'))?.[1].trim() || ''

// 파이썬 부품. *.dist-info가 이름과 판을 갖고 있다. 글은 METADATA가 적어 둔 License-File, licenses 폴더, 깔린 파일 목록(RECORD)에서 찾는다.
function python(site) {
  return fs.readdirSync(site).filter(name => name.endsWith('.dist-info')).map(name => {
    const folder = path.join(site, name), meta = read(path.join(folder, 'METADATA')).split('\n\n')[0]
    const kinds = [...meta.matchAll(/^Classifier: License :: (?:OSI Approved :: )?(.+)$/gmi)].map(m => m[1].trim())
    const named = [...meta.matchAll(/^License-File: *(.+)$/gmi)].flatMap(m => [path.join(folder, 'licenses', m[1].trim()), path.join(folder, m[1].trim())])
    const inside = fs.existsSync(path.join(folder, 'licenses')) ? fs.readdirSync(path.join(folder, 'licenses'), {recursive: true}).map(file => path.join(folder, 'licenses', file)) : []
    const files = fs.existsSync(path.join(folder, 'RECORD')) ? read(path.join(folder, 'RECORD')).split('\n').map(row => (row.match(/^"((?:[^"]|"")*)"/)?.[1] ?? row.split(',')[0]).replaceAll('""', '"').replaceAll('\\', '/')).filter(file => !file.startsWith('..')) : []
    const record = files.filter(file => LEGAL(path.posix.basename(file))).map(file => path.join(site, file))
    // 컴파일한 파일(.pyd, .dll, .so)이 든 부품. 소스 묶음에 원본 소스를 따로 넣는다.
    return {kind: 'py', name: field(meta, 'Name'), version: field(meta, 'Version'), license: field(meta, 'License-Expression') || kinds.join(', ') || field(meta, 'License').slice(0, 80), texts: all([...named, ...inside, ...record]), compiled: files.some(file => /\.(pyd|dll|so)(\.[\d.]+)?$/i.test(file))}
  })
}
// 노드 부품. node_modules 바로 아래(와 @묶음 아래)의 꾸러미만 본다. 꾸러미 안의 시험용 package.json은 세지 않는다.
// 라이선스 글을 README에만 적어 둔 꾸러미는 README를 싣는다.
function node(modules) {
  const found = []
  for (const name of fs.existsSync(modules) ? fs.readdirSync(modules) : []) {
    const folder = path.join(modules, name)
    if (name.startsWith('@')) { found.push(...node(folder)); continue }
    let pack; try { pack = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) } catch { continue }
    const files = fs.readdirSync(folder), legal = all([...files.filter(LEGAL), ...files.includes('THIRD_PARTY') ? fs.readdirSync(path.join(folder, 'THIRD_PARTY')).map(file => path.join('THIRD_PARTY', file)) : []].map(file => path.join(folder, file)))
    const readme = legal.length ? [] : all(files.filter(file => /^readme/i.test(file)).map(file => path.join(folder, file))).filter(text => /permission is hereby granted|redistribution and use/i.test(text))
    found.push({kind: 'js', name: pack.name, version: pack.version, license: typeof pack.license === 'string' ? pack.license : pack.license?.type || '', texts: [...legal, ...readme]}, ...node(path.join(folder, 'node_modules')))
  }
  return found
}
// 폴더 아래를 모두 훑어 깔린 부품을 찾는다. 이름과 판이 같은 것은 한 번만 적고 글은 모두 모은다.
// 꾸러미가 아닌 것(헤르메스, 파이썬, 문서 도구, 모델, 글꼴)은 폴더에 놓인 글을 싣는다. named는 그런 폴더의 이름표로, 적힌 폴더에 글이 없으면 글이 없는 부품으로 남는다.
export function gather(roots, named = {}) {
  if (roots.some(root => path.basename(root) === 'runtime')) {
    named = {...named, 'runtime/box/uv': 'uv (Astral Software Inc., MIT / Apache-2.0)'}
  }
  const seen = new Map(), packed = folder => /(^|[\\/])(site-packages|node_modules)([\\/]|$)/.test(folder)
  const add = (key, item) => { const had = seen.get(key); seen.set(key, had ? {...had, texts: [...new Set([...had.texts, ...item.texts])]} : item) }
  for (const [folder, name] of Object.entries(named)) add('폴더 ' + folder, {name, version: '', license: '아래 글', texts: []})
  for (const root of roots) for (const f of fs.readdirSync(root, {recursive: true, withFileTypes: true})) {
    const inside = path.relative(root, f.parentPath)
    if (f.isFile() && LEGAL(f.name) && !packed(inside) && !(f.name === OWN && f.parentPath === root)) { // 앞서 여기에 만들어 둔 고지는 다시 읽지 않는다
      const folder = path.join(path.basename(root), inside).replaceAll('\\', '/')
      add('폴더 ' + folder, {name: named[folder] || folder, version: '', license: '아래 글', texts: all([path.join(f.parentPath, f.name)])})
    }
    if (!f.isDirectory() || !['site-packages', 'node_modules'].includes(f.name) || packed(inside)) continue
    for (const item of f.name === 'node_modules' ? node(path.join(f.parentPath, f.name)) : python(path.join(f.parentPath, f.name))) if (item.name) add(`${item.kind} ${item.name.toLowerCase()}@${item.version}`, item)
  }
  for (const item of seen.values()) if (['py', 'js'].includes(item.kind)) { const more = path.join(MORE, (item.kind === 'js' ? 'npm-' : '') + item.name.toLowerCase().replace(/[^a-z0-9._-]/g, '_') + '.txt'); if (fs.existsSync(more)) item.texts = [...new Set([...item.texts, read(more)])] }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', {sensitivity: 'base'}))
}
// 글로 적는다. 같은 라이선스 글은 한 번만 싣고, 그 글을 쓰는 부품을 위에 모아 적는다.
export function write(items) {
  const groups = new Map(), full = item => `${item.name} ${item.version}`.trim()
  for (const item of items) for (const text of item.texts) groups.set(text, [...(groups.get(text) || []), full(item)])
  const line = '-'.repeat(72)
  return ['아테나에 든 공개 프로그램', '', '아테나는 아래의 공개 프로그램과 모델, 글꼴을 담아 배포합니다. 저마다의 라이선스 조건에 따라 이름과 버전, 라이선스 글을 싣습니다.',
    '아테나의 창을 띄우는 Electron과 Chromium의 고지는 아테나를 설치한 폴더의 LICENSE.electron.txt와 LICENSES.chromium.html에 있고, 설정의 정보에서도 엽니다.', '',
    `담긴 것 ${items.length}개`, '', ...items.map(item => `${full(item)}  (${item.license || '라이선스 이름이 적혀 있지 않음'})${item.texts.length ? '' : '  * 라이선스 글이 꾸러미에 들어 있지 않습니다'}`),
    ...[...groups].flatMap(([text, names]) => ['', line, [...new Set(names)].join(', '), line, '', text]), ''].join('\n')
}

if (import.meta.filename === path.resolve(process.argv[1] || '')) {
  const items = gather(process.argv.slice(2).map(root => path.resolve(root)))
  process.stdout.write(write(items))
  const bare = items.filter(item => !item.texts.length)
  if (bare.length) console.error(`라이선스 글을 찾지 못한 부품 ${bare.length}개: ${bare.map(item => item.name).join(', ')}`)
}
