// PDF 읽기 부품을 설치 묶음에 넣는다. 부품 120여 개(60MB, 4천 파일)에서 parsePdf가 부르는 것만 모아 11MB로 만든다. bundle.mjs가 부른다.
//   node app/pdf/pack.mjs <놓을 node_modules 폴더>
import fs from 'node:fs'
import {createRequire} from 'node:module'
import path from 'node:path'
import {build} from 'esbuild'

const from = path.join(import.meta.dirname, 'node_modules')
// 깔지 않는 선택 부품. 그림 글자 읽기와 한글 문서에 쓰는 것이라 PDF를 글로 읽을 때는 부르지 않는다.
const optional = ['@huggingface/tokenizers', '@hyzyla/pdfium', '@rhwp/core', 'libheif-js', 'onnxruntime-node', 'puppeteer-core', 'sharp', 'zxing-wasm']
const beside = ['cfb', 'adler-32', 'crc-32'] // 켜서 돌 때 이름으로 찾는 부품이라 모을 수 없다

export async function pack(to) {
  const target = path.join(to, 'kordoc'), {version, license} = createRequire(path.join(from, '/'))('./kordoc/package.json')
  await build({
    stdin: {contents: "export {parsePdf} from 'kordoc'", resolveDir: import.meta.dirname, sourcefile: 'read.js'}, outdir: target, entryNames: 'kordoc',
    bundle: true, splitting: true, minify: true, keepNames: true, format: 'esm', platform: 'node', target: 'node22', legalComments: 'inline', logLevel: 'warning',
    external: optional.flatMap(name => [name, name + '/*']),
    banner: {js: "import {createRequire as athenaRequire} from 'node:module'; const require = athenaRequire(import.meta.url);"} // 안에 든 옛 꾸러미가 require를 부른다
  })
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({name: 'kordoc', version, license, type: 'module', exports: './kordoc.js'}))
  for (const file of ['LICENSE', 'NOTICE', 'THIRD_PARTY', 'dist/hayro-pdf.wasm']) fs.cpSync(path.join(from, 'kordoc', file), path.join(target, path.basename(file)), {recursive: true})
  for (const name of beside) fs.cpSync(path.join(from, name), path.join(to, name), {recursive: true, filter: file => !/[\\/](types|bin|dist)$|\.(map|d\.ts)$|\.flow\.js$/.test(file)})
}

if (import.meta.filename === path.resolve(process.argv[1] || '')) await pack(path.resolve(process.argv[2]))
