// 묶음을 만든 뒤 버전이나 소스가 바뀌었으면 설치 파일을 만들기 전에 멈춘다.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const requiredFiles = [
  'runtime/hermes/python.exe', 'runtime/docs/python.exe', 'runtime/school/python.exe', 'runtime/hwpx/python.exe',
  'runtime/hermes/python314.zip', 'runtime/docs/python313.zip', 'runtime/tools.json', 'runtime/engine/cli.py', 'runtime/engine/guard.py', 'runtime/box/uv/uv.exe', 'runtime/NOTICES.txt',
  'app/app/pdf/node_modules', 'app/app/browser/node_modules', 'runtime/term/node_modules/node-pty/prebuilds/win32-x64/conpty.node'
]

// 압축 파일 전체를 한꺼번에 메모리에 올리지 않는다.
export function sha256(file) {
  const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024)
  const fd = fs.openSync(file, 'r')
  try {
    let bytes
    while ((bytes = fs.readSync(fd, buffer))) hash.update(buffer.subarray(0, bytes))
    return hash.digest('hex')
  } finally { fs.closeSync(fd) }
}

export function verifyBundle(pack, {version, repoCommit, beta}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(pack, 'bundle-manifest.json'), 'utf8'))
  if (manifest.version !== version) throw Error('묶음과 package.json의 버전이 다릅니다.')
  if (manifest.repoCommit !== repoCommit) throw Error('묶음을 만든 커밋이 현재 HEAD와 다릅니다.')
  if (manifest.beta !== beta) throw Error('묶음과 설치 파일의 베타 여부가 다릅니다.')
  if (!Number.isSafeInteger(manifest.runtimeFiles) || manifest.runtimeFiles < 1 ||
      !Array.isArray(manifest.requiredFiles) || !requiredFiles.every(file => manifest.requiredFiles.includes(file))) {
    throw Error('묶음의 파일 수 또는 필수 파일 목록이 올바르지 않습니다.')
  }
  for (const [file, digest] of [[`athena-source-${version}.zip`, manifest.sourceSha256], ['runtime.7z', manifest.runtimeSha256]]) {
    const full = path.join(pack, file), info = fs.statSync(full, {throwIfNoEntry: false})
    if (!info?.isFile() || !info.size) throw Error(`${file} 파일이 없거나 비어 있습니다.`)
    if (sha256(full) !== digest) throw Error(`${file}의 SHA-256이 묶음 생성 시점과 다릅니다.`)
  }
  const resources = path.join(pack, 'resources')
  if (fs.statSync(resources, {throwIfNoEntry: false})?.isDirectory()) {
    for (const relative of requiredFiles) {
      const full = path.join(resources, relative), info = fs.statSync(full, {throwIfNoEntry: false})
      const dir = relative.endsWith('/node_modules')
      if (dir ? !info?.isDirectory() || !fs.readdirSync(full).length : !info?.isFile() || !info.size) {
        throw Error(`resources 묶음에 필수 파일이 없습니다: ${relative}`)
      }
    }
    const count = fs.readdirSync(path.join(resources, 'runtime'), {recursive: true, withFileTypes: true}).filter(f => f.isFile()).length
    if (count !== manifest.runtimeFiles) throw Error(`resources/runtime 파일 수(${count})가 매니페스트(${manifest.runtimeFiles})와 다릅니다.`)
  }
}

if (import.meta.filename === path.resolve(process.argv[1] || '')) {
  const repo = path.resolve(import.meta.dirname, '..')
  const {version} = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
  const git = (...args) => execFileSync('git', args, {cwd: repo, encoding: 'utf8'}).trim()
  const repoCommit = git('rev-parse', 'HEAD')
  if (git('status', '--porcelain', '--', 'app', 'package.json', 'package-lock.json', 'LICENSE.txt')) {
    throw Error('설치에 쓰는 파일에 커밋되지 않은 변경이 있습니다. 커밋 후 묶음을 다시 만드세요.')
  }
  verifyBundle(path.join(repo, 'dist/engine/pack'), {version, repoCommit, beta: process.argv.includes('--beta')})
}
