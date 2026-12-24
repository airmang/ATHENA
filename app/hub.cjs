// 대화의 도구(engine/main_tools.py, office.py의 표 도구)가 앱에 묻는 통로. 이 PC 안에서만 열리고, 앱이 적어 둔 열쇠가 있어야 답한다.
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const {WorkError} = require('./document.cjs')

class Hub {
  // answer(ask, who, gone): 물음을 받아 AI에게 줄 글을 돌려준다. gone()은 물은 쪽이 기다리다 떠났는지.
  constructor(answer) { Object.assign(this, {answer, keys: new Map()}) }
  // 열어 둔 자리를 file에 적는다. 열쇠는 대화(who)마다 달라, 한 일의 도구가 다른 일을 건드리지 못한다.
  async open(file, who) {
    this.ready ??= new Promise((resolve, reject) => {
      const server = http.createServer(async (request, response) => {
        let out
        try {
          let text = ''
          for await (const data of request.setEncoding('utf8')) if ((text += data).length > 1e6) return request.destroy()
          const {key, ...ask} = JSON.parse(text)
          const who = [...this.keys].find(([, own]) => own === key)?.[0]
          if (!who) throw new WorkError('허용되지 않은 요청입니다.')
          out = {ok: await this.answer(ask, who, () => response.destroyed)}
        } catch (error) {
          if (!(error instanceof WorkError)) console.error(error)
          out = {error: error instanceof WorkError ? error.message : '처리하지 못했습니다.'}
        }
        response.end(JSON.stringify(out))
      })
      server.on('error', reject)
      server.listen(0, '127.0.0.1', () => resolve(server.address().port)); server.unref()
    })
    if (!this.keys.has(who)) this.keys.set(who, randomUUID())
    fs.writeFileSync(file, JSON.stringify({port: await this.ready, key: this.keys.get(who)}))
  }
}

module.exports = {Hub}
