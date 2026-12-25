// 화면에서 하던 일을 AI도 대화로 하게 하는 통로(app_read, app_change). 여기 적힌 것만 되고, 하는 일은 모두 화면 단추가 부르는 바로 그 기능이다.
// 개인정보 보호 끄기, 가린 이름과 명단, AI 연결과 키, 모두 지우기, 파일 고르기는 넣지 않는다. 그런 말에는 화면(PANES)만 열어 준다.
// 항목마다 how(AI에게 주는 바꾸는 법), read(지금 값), plan(할 것)이 있다. plan은 할 수 없으면 WorkError를 던지고,
// {done: 끝난 뒤 AI에게 줄 말, run, ask: 늘 교사에게 묻는지, title, note, diff, save, look: 화면의 "예약 전 확인"을 거칠 글}를 준다.
// 교사가 상자를 누르면 plan을 다시 만들어, 상자에 보인 것과 같을 때만 run을 부른다. 그래서 하는 일은 title, note, diff에 모두 드러나야 한다.
const {WorkError, hashOf} = require('./document.cjs')

const own = value => ({own: String(value)}) // 교사나 다른 자료의 글. 보호를 켠 일에서는 이것만 가려 준다(work.cjs의 #setup)
const DAYS = '일월화수목금토', KINDS = {once: '한 번', daily: '매일', weekly: '매주'}
const EFFORTS = {default: '알아서', low: '얕게', medium: '보통', high: '깊게', xhigh: '아주 깊게'}
const PANES = {ais: 'AI 연결과 모델', server: '학교 AI', looks: '캐릭터', soul: '말투와 태도', general: '일반', alerts: '알림', keys: '단축키', font: '화면 모양', storage: '저장과 모두 지우기', move: '다른 PC로 옮기기', trouble: '의견 보내기', about: '정보',
  skills: '스킬', term: '맡은 일과 업무분장', later: '예약한 일', clock: '시간표', year: '학사일정', made: '만든 문서', shelf: '학교 양식과 공통 자료', names: '학생 명단', learned: '배운 것', mine: '내 도구'}
const SWITCH = {true: '켜기', false: '끄기'}
// 화면과 일반 설정. 여기 없는 것(사용 기록 보내기, 단축키 글쇠)은 화면에서만 바꾼다
const PREFS = {
  mode: ['화면 밝기', {light: '밝게', dark: '어둡게', system: '윈도를 따름'}], theme: ['색 테마', {inkgold: '먹과 금', oxblood: '옥스블러드', clay: '아테네 토기', aubergine: '깊은 자색'}],
  font: ['글씨체', {hahmlet: '함렛', maruburi: '마루 부리', gowun: '고운 바탕', notoserif: '본명조', songmyung: '송명', sans: 'Pretendard'}], zoom: ['글자 크기', {0.9: '90%', 1: '100%', 1.1: '110%', 1.25: '125%', 1.5: '150%'}],
  notify: ['일이 끝나면 알림', SWITCH], awake: ['일하는 동안 절전 막기', SWITCH], confirm: ['문서를 고치기 전에 바뀔 곳 먼저 보이기', SWITCH], close: ['창을 닫을 때', {tray: '계속 켜 두기', quit: '끝내기'}],
  summon: ['창 여는 단축키', SWITCH], quick: ['작은 입력창 단축키', SWITCH], login: ['윈도에 로그인하면 켜기', SWITCH]
}
const text = value => String(value ?? '').replace(/\r\n?/g, '\n').trim()
const find = (list, id, why) => { const found = text(id) && list.filter(item => item.id === text(id) || item.id.startsWith(text(id))); if (found?.length !== 1) throw new WorkError(why); return found[0] }
// 줄마다 견줘 바뀐 줄만 보인다. 차례나 겹친 줄도 바뀌어 그것으로 다 보이지 않으면 두 글을 모두 보인다.
function lines(was, now) {
  const a = was.split('\n').filter(l => l.trim()), b = now.split('\n').filter(l => l.trim()), gone = a.filter(l => !b.includes(l)), added = b.filter(l => !a.includes(l))
  if (a.filter(l => b.includes(l)).join('\n') !== b.filter(l => a.includes(l)).join('\n')) return [{was, now}]
  return [...gone.map(l => ({was: l, now: ''})), ...added.map(l => ({was: '', now: l}))]
}
const learnt = works => { const {memory, skills, off} = works.hermes.learned(); return [...memory, ...skills, ...off].map(item => ({...item, item, id: hashOf([item.kind, item.id, item.text, Boolean(item.off)].join('\n')).slice(0, 8)})) }
const app = works => { if (!works.app) throw new WorkError('지금은 앱 화면을 쓸 수 없다.'); return works.app }
const agreedTo = (works, ai) => { let place = ai.id; if (ai.address) try { const {protocol, host, pathname} = new URL(ai.address.trim()); place = `${protocol}//${host}${pathname.replace(/\/+$/, '')}` } catch { place = ai.address.trim() } return app(works).prefs().agreed.includes(place) } // 화면의 consent와 같은 기준이다

const ITEMS = {
  말투: {
    how: 'text에 새 글 전체를 준다. 읽은 글에서 바꿀 줄만 바꾸고 나머지는 그대로 옮긴다. 모든 일에 가리지 않고 가는 글이라 사람 이름과 연락처는 넣지 못한다.',
    read: works => [own(works.hermes.soulText().text)],
    async plan(works, {text: next}, given = next) {
      const was = works.hermes.soulText().text; next = text(next)
      // 이 글은 다른 일에도 가리지 않고 간다. 이 일에서 가린 말은 되돌려 적지 않는다(전부터 있던 줄은 둔다)
      if (text(given).split('\n').some((line, n) => line !== next.split('\n')[n] && !was.split('\n').includes(next.split('\n')[n]))) throw new WorkError('[학생1] 같은 가린 표시는 말투에 넣지 못한다. 사람을 가리키지 않는 말로 쓴다.')
      if (!next) throw new WorkError('text에 새 글 전체를 준다.')
      if (next === was.trim()) throw new WorkError('지금 글과 같다.')
      await works.hermes.fitSoul(next)
      return {ask: true, title: '말투와 태도를 이렇게 바꿀까요?', note: '저장하면 하던 대화도 다음 말부터 이 말투로 합니다.', diff: lines(was, next), save: '저장하기', base: hashOf(was), run: () => works.saveSoul(next), done: '말투와 태도를 바꿨다.'}
    }
  },
  AI: {
    how: 'ai(연결된 AI의 id), model(그 AI의 모델), effort(생각하는 깊이: default, low, medium, high, xhigh) 가운데 바꿀 것만 준다. ai를 비우면 지금 쓰는 AI의 모델을 바꾼다. 새로 연결하는 것은 화면 열기의 ais로 연다.',
    async read(works) {
      const list = (await works.ais(true)).filter(a => a.state === 'on')
      const models = await Promise.all(list.map(a => a.picked ? works.hermes.models(works.command, a.id) : a.models))
      return [`생각하는 깊이: ${EFFORTS[works.effort || 'default']}(${works.effort || 'default'})`, ...list.map((a, n) => `${a.id} | ${a.name}${a.now ? ' | 지금 씀' : ''} | 모델 ${a.model} | 고를 수 있는 모델: ${(models[n] || []).slice(0, 60).join(', ') || '모름'}`)]
    },
    async plan(works, {ai, model, effort}) {
      ai = text(ai); model = text(model); effort = text(effort)
      if (!ai && !model && !effort) throw new WorkError('ai, model, effort 가운데 바꿀 것을 준다.')
      if (effort && !Object.hasOwn(EFFORTS, effort)) throw new WorkError(`effort는 ${Object.keys(EFFORTS).join(', ')} 가운데 하나다.`)
      const list = await works.ais(true), to = list.find(a => ai ? a.id === ai : a.now)
      if ((ai || model) && to?.state !== 'on') throw new WorkError('연결되지 않은 AI다. app_read로 연결된 AI를 보고, 새로 연결해야 하면 화면 열기로 ais를 연다.')
      if (ai && !agreedTo(works, to)) throw new WorkError('교사가 이 AI로 자료를 보내는 데 아직 동의하지 않았다. 화면 열기로 ais를 열고 거기서 골라 달라고 한다.')
      const models = model && (to.picked ? await works.hermes.models(works.command, to.id) : to.models)
      if (model && !models?.length) throw new WorkError('이 AI의 모델 목록을 받지 못했다. 화면 열기로 ais를 열고 거기서 골라 달라고 한다.')
      if (model && !models.includes(model)) throw new WorkError('그 AI에 없는 모델이다. app_read에서 고를 수 있는 모델의 이름을 그대로 준다.')
      const said = [ai && `AI ${to.name}`, model && `${to.name} 모델 ${model}`, effort && `생각하는 깊이 ${EFFORTS[effort]}`].filter(Boolean)
      return {title: 'AI 설정을 이렇게 바꿀까요?', diff: said.map(now => ({was: '', now})), done: `${said.join(', ')}(으)로 바꿨다. 메인 대화는 다음 말부터, 다른 일은 새로 맡기는 것부터 그 AI와 모델로 한다.`,
        async run() { if (model) await works.setModel(to.id, model); if (ai && !to.now) works.use(ai); if (effort) works.setEffort(effort) }}
    }
  },
  화면: {
    how: `바꿀 것의 이름과 값을 준다. ${Object.entries(PREFS).map(([name, [label, values]]) => `${name}(${label}): ${values === SWITCH ? 'true, false' : Object.entries(values).map(([v, l]) => `${v} ${l}`).join(', ')}`).join('. ')}.`,
    read(works) { const now = app(works).prefs(); return Object.entries(PREFS).filter(([name]) => name !== 'login' || typeof now.login === 'boolean').map(([name, [label, values]]) => `${name} | ${label} | ${now[name]} ${values[now[name]] || ''}`) },
    async plan(works, args) {
      const now = app(works).prefs(), next = {}
      for (const [name, value] of Object.entries(args)) {
        const real = Object.hasOwn(PREFS, name) && Object.keys(PREFS[name][1]).find(v => v === String(value))
        if (!real || name === 'login' && typeof now.login !== 'boolean') throw new WorkError(`바꿀 수 없는 값이다: ${name}. app_read로 이름과 값을 확인한다.`)
        next[name] = PREFS[name][1] === SWITCH ? real === 'true' : name === 'zoom' ? Number(real) : real
      }
      if (!Object.keys(next).length) throw new WorkError('바꿀 것을 준다.')
      const label = (name, value) => `${PREFS[name][0]}: ${PREFS[name][1][value] || '정하지 않음'}`
      return {title: '설정을 이렇게 바꿀까요?', diff: Object.keys(next).map(name => ({was: label(name, now[name]), now: label(name, next[name])})), run: () => works.app.setPrefs(next), done: `바꿨다. ${Object.keys(next).map(name => label(name, next[name])).join(', ')}`}
    }
  },
  '맡은 일': {
    how: '새로 적을 때는 text(80자까지)와 due(마감, 2027-03-19 꼴, 없으면 비움). 고칠 때는 id와 바꿀 것만. 끝냈으면 id와 done: true, 다시 남은 일로 돌리면 done: false. 목록에서 지우려면 id와 delete: true. 지우라고 하지 않았으면 끝낸 것으로 둔다.',
    read: works => works.school.duties().map(d => [`${d.id.slice(0, 8)} | ${d.due || '마감 없음'} | ${d.done ? '끝냄' : '남음'} | `, own(d.text)]),
    async plan(works, {id, text: name, due, done, delete: drop}) {
      const old = id !== undefined && find(works.school.duties(), id, '그런 번호의 맡은 일이 없다. app_read로 번호를 확인한다.')
      if (drop) { if (!old) throw new WorkError('지울 일의 id를 준다.'); return {ask: true, title: '이 일을 목록에서 지울까요?', note: '이미 맡긴 일과 만든 문서는 그대로 남습니다.', diff: [{was: old.text, now: ''}], save: '지우기', run: () => works.school.dropDuty(old.id), done: '목록에서 지웠다.'} }
      if (!old && !text(name)) throw new WorkError('새로 적을 일의 text를 준다.')
      if (text(name).length > 80) throw new WorkError('text는 80자까지다. 줄여서 준다.')
      if (due && !works.realDay(String(due))) throw new WorkError('due는 2027-03-19처럼 달력에 있는 날짜로 준다.')
      if (done !== undefined && typeof done !== 'boolean') throw new WorkError('done은 true나 false다.')
      const show = d => `${d.text}${d.due ? `, 마감 ${d.due}` : ''}${d.done ? ', 끝냄' : ''}`, change = {...(old && {id: old.id}), ...(name !== undefined && {text: name}), ...(due !== undefined && {due: due || ''}), ...(done !== undefined && {done})}
      return {title: old ? '맡은 일을 이렇게 고칠까요?' : '맡은 일에 적을까요?', diff: [{was: old ? show(old) : '', now: show({...old, ...change})}], run: () => works.school.keepDuty(change), done: old ? '맡은 일을 고쳤다.' : '맡은 일에 적었다.'}
    }
  },
  업무분장: {
    how: 'text에 새 글 전체(4,000자까지)를 준다. 이미 적힌 글이 있으면 바꿀 곳만 바꾸고 나머지는 그대로 옮긴다.',
    read: works => works.school.charge() ? [own(works.school.charge())] : [],
    async plan(works, {text: next}) {
      const was = works.school.charge(); next = text(next)
      if (!next || next.length > 4000 || next === was) throw new WorkError('text에 지금과 다른 새 글 전체를 4,000자 안으로 준다.')
      return {ask: Boolean(was), title: '업무분장을 이렇게 적을까요?', diff: lines(was, next), base: hashOf(was), run: () => works.school.keepCharge(next), done: '업무분장을 적었다.'}
    }
  },
  예약: {
    how: '새로 정할 때는 text(그때 아테나가 할 일), kind(once 한 번, daily 매일, weekly 매주), time(08:00), once면 date(2027-03-19), weekly면 days(["월","수"]). 학교 양식, 공통 자료, 시간표, 학사일정을 봐야 하는 일이면 with: true. 고칠 때는 id와 바꿀 것만. 잠시 끄거나 켜려면 id와 on(true, false)만, 지우려면 id와 delete: true.',
    // 보호를 끈 일에는 보호를 켠 예약의 글을 주지 않는다. 지난 일을 줄 때와 같다(work.cjs의 #pasts)
    async read(works, work) { return (await works.shownTimed()).list.map(s => [`${s.id} | ${s.told} | ${s.on ? '켜 둠' : '꺼 둠'}${s.needsReview ? ' | 예약 전 확인 필요' : ''} | `, s.protect && !work.protect ? '(개인정보 보호를 켠 예약이라 글은 보이지 않는다)' : own(s.text)]) },
    async plan(works, {id, delete: drop, on, ...next}) {
      const old = id !== undefined && find((await works.shownTimed()).list, id, '그런 번호의 예약이 없다. app_read로 번호를 확인한다.')
      if ((drop || on !== undefined) && !old) throw new WorkError('예약의 id를 준다.')
      const show = x => `${KINDS[x.kind]}${x.kind === 'once' ? ` ${x.date}` : x.kind === 'weekly' ? ` ${x.days.map(d => DAYS[d]).join('·')}요일` : ''} ${x.time}${x.on ? '' : ', 꺼 둠'}${x.with ? ', 학교 양식과 자료도 봄' : ''}${x.protect ? '' : ', 개인정보 보호 끔'}: ${x.text}`
      if (drop) return {ask: true, title: '이 예약을 지울까요?', note: '이미 한 일과 만든 문서는 그대로 남습니다.', diff: [{was: show(old), now: ''}], save: '지우기', run: () => works.dropTimed(old.id), done: '예약을 지웠다.'}
      if (on !== undefined) {
        if (typeof on !== 'boolean' || Object.keys(next).length) throw new WorkError('켜고 끌 때는 id와 on(true나 false)만 준다. 다른 것은 따로 고친다.')
        if (on && (old.needsReview || !old.next)) throw new WorkError(old.next ? '예약 전 확인을 아직 거치지 않은 예약이다. 화면 열기로 later를 열고 고치기를 눌러 확인해 달라고 한다.' : '때가 지난 예약이다. 새 date와 time으로 고친다.')
        return {ask: true, title: `이 예약을 ${on ? '켤' : '끌'}까요?`, diff: [{was: show(old), now: show({...old, on})}], save: on ? '켜기' : '끄기', run: () => works.toggleTimed({id: old.id, on}), done: on ? '예약을 켰다.' : '예약을 껐다.'}
      }
      const {told, next: later, needsReview, ...kept} = old || {}
      const s = {protect: true, kind: 'once', date: '', days: [], ...kept, on: !old || old.on || !later, ...Object.fromEntries(['text', 'kind', 'time', 'date', 'days', 'with'].filter(k => next[k] !== undefined).map(k => [k, next[k]]))} // 끝난 한 번짜리는 화면에서 고칠 때처럼 새 때로 다시 켠다
      if (s.with !== undefined && typeof s.with !== 'boolean') throw new WorkError('with는 true나 false다.')
      if (!Array.isArray(s.days)) throw new WorkError('days는 ["월","수"]처럼 요일의 목록으로 준다.')
      s.text = text(s.text); s.days = s.days.map(d => Number.isInteger(d) ? d : DAYS.indexOf(String(d)[0]))
      if (!s.text || !KINDS[s.kind] || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) || s.kind === 'once' && !works.realDay(String(s.date)) || s.kind === 'weekly' && (!s.days.length || s.days.some(d => !(d >= 0 && d < 7)))) throw new WorkError(`빠지거나 틀린 것이 있다. ${ITEMS.예약.how}`)
      if (s.kind === 'once' && s.on && new Date(`${s.date}T${s.time}`) <= new Date()) throw new WorkError('이미 지난 시간이다. 앞으로 올 시간으로 준다.')
      return {ask: true, title: old ? '예약을 이렇게 고칠까요?' : '이렇게 예약할까요?', note: '그때 아테나가 묻지 않고 시작합니다.', diff: [{was: old ? show(old) : '', now: show(s)}], save: s.protect ? '보낼 내용 확인하기' : '예약하기', done: '예약했다.',
        ...(s.protect && {look: {text: s.text, hide: s.hide || [], free: s.free || []}}), run: ({hide, free, seal, unsure, at} = {}) => works.keepTimed({...s, ...(s.protect && {hide, free, seal, unsure, at})})} // 확인을 거치지 않았으면 approve가 거절한다
    }
  },
  '배운 것': {
    how: '스킬, 담당, 기억을 끄거나 켜거나 지운다. id와 on: true나 false, 지우려면 id와 delete: true. 담당은 role-로 시작하는 스킬이고, 지우면 그 담당이 없어진다. 새로 만들거나 내용을 고치는 것은 memory와 skill_manage로 한다.',
    read: works => learnt(works).map(({id, kind, text: name, about, off}) => [`${id} | ${kind === 'skill' ? /^role-/.test(name) ? '담당' : '스킬' : '기억'} | ${off ? '꺼 둠' : '켜 둠'} | `, ...(off && kind !== 'skill' ? ['(꺼 둔 기억의 글은 보이지 않는다)'] : [own(name), ...(about ? [': ', own(about)] : [])])]), // 교사가 AI에게 보이지 않으려고 끈 글이다
    async plan(works, {id, on, delete: drop}) {
      const {item, kind, text: name, about, off} = find(learnt(works), id, '그런 번호가 없다. app_read로 번호를 확인한다.'), label = kind === 'skill' ? about || name : name
      if (drop) return {ask: true, title: `이 ${kind === 'skill' ? '스킬' : '기억'}을 지울까요?`, note: off ? '' : '다음 말부터 쓰지 않습니다.', diff: [{was: label, now: ''}], save: '지우기', run: () => works.forget(item), done: '지웠다.'}
      if (typeof on !== 'boolean') throw new WorkError('on이나 delete를 준다.')
      if (on === !off) throw new WorkError(on ? '이미 켜 두었다.' : '이미 꺼 두었다.')
      return {ask: on, title: `이 ${kind === 'skill' ? '스킬' : '기억'}을 ${on ? '켤' : '끌'}까요?`, diff: [on ? {was: '', now: label} : {was: label, now: ''}], save: on ? '켜기' : '끄기', done: on ? '켰다.' : '껐다.',
        async run() { if (!await works.turnChecked({item, on}, () => false)) throw new WorkError('사람 이름일 수 있는 말이 있어 여기서는 켜지 않았습니다. 배운 것 화면에서 확인하고 켜 주세요.') }}
    }
  },
  아바타: {
    how: 'seat(자리)와 name(부를 이름, 12자까지, 비우면 처음 이름). 넣은 그림을 빼려면 seat와 clear: true. 새 그림은 교사가 골라야 하니 화면 열기의 looks로 연다.',
    read: works => app(works).faces.list().map(f => [`${f.seat} | ${f.role} | ${f.mine ? '교사가 고른 그림' : '기본 모습'} | 이름: `, own(f.name || '없음')]),
    async plan(works, {seat, name, clear}) {
      const face = app(works).faces.list().find(f => f.seat === seat)
      if (!face) throw new WorkError('그런 자리가 없다. app_read로 확인한다.')
      if (clear) { if (!face.mine) throw new WorkError('교사가 넣은 그림이 없다.'); return {ask: true, title: `${face.role}의 그림을 뺄까요?`, note: '다시 쓰려면 그림을 새로 골라야 합니다.', diff: [], save: '빼기', run: () => works.app.faces.clear(seat), done: '그림을 뺐다.'} }
      if (name === undefined || text(name).length > 12) throw new WorkError('name을 12자 안으로 준다.')
      return {title: `${face.role}의 이름을 바꿀까요?`, diff: [{was: face.name, now: text(name)}], run: () => works.app.faces.name(seat, name), done: '이름을 바꿨다.'}
    }
  },
  '화면 열기': {
    how: `name에 열 화면을 준다. ${Object.entries(PANES).map(([name, label]) => `${name} ${label}`).join(', ')}.`,
    read: () => [],
    async plan(works, {name}) {
      if (!Object.hasOwn(PANES, name ?? '')) throw new WorkError(`없는 화면이다. ${ITEMS['화면 열기'].how}`)
      return {free: true, run() { if (!app(works).open(name)) throw new WorkError('아테나 창이 닫혀 있어 열지 못했다. 어디서 하는지 말로 알려 준다.') }, done: `교사 화면에 "${PANES[name]}"을(를) 열어 달라고 했다. 교사가 쓰던 것이 있으면 열리지 않고 알림만 뜬다.`} // free: 보이기만 해서 묻지 않는다
    }
  }
}

module.exports = {ITEMS, own}
