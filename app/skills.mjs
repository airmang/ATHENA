// 처음부터 든 학교 업무 스킬을 교사의 말로 적은 표. 앱에 든 스킬은 hermes.cjs의 school이 알려 주고, 여기 없는 것은 "그 밖"에 스킬의 설명 그대로 나온다.
// needs: 있으면 좋은 자료. say: 맡기기를 누르면 입력칸에 적히는 말. 고쳐서 보낼 본보기라 보내지는 않는다.
export const GROUPS = {
  '수업과 평가': {
    setuk: {name: '세특', about: '학생별 근거와 그해 기재요령에 맞춰 교과 세특 초안을 씁니다.', needs: '학생 명단, 학생별 활동 기록이나 관찰 메모', say: '이 활동 기록으로 우리 반 세특 초안을 써 줘.'},
    'record-writing': {name: '행발과 창체', about: '학생별 기록으로 행동특성 및 종합의견과 자율, 동아리, 진로 특기사항 초안을 씁니다.', needs: '학생별 관찰 메모, 활동 기록, 활동한 날의 출결', say: '이 관찰 메모로 우리 반 행동특성 및 종합의견 초안을 써 줘.'},
    grading: {name: '채점', about: '채점 기준으로 답안마다 점수와 근거를 제안합니다. 점수는 선생님이 정합니다.', needs: '평가계획서나 채점 기준, 학생별 답안(한글, 엑셀, 글자가 든 PDF)', say: '이 채점 기준으로 서술형 답안을 채점해 줘.'},
    'assessment-plan': {name: '평가계획', about: '교과 평가계획을 학교 양식에 채웁니다.', needs: '평가계획 양식, 영역과 비율, 성취기준', say: '이 양식에 올해 1학기 평가계획을 채워 줘.'},
    exam: {name: '시험지', about: '문항 원고를 학교 원안지에 맞춰 짭니다.', needs: '학교 원안지, 문항 원고', say: '이 문항 원고를 우리 학교 원안지로 짜 줘. 정답이 표시된 것도 하나 더.'},
    'exam-proctor': {name: '시험 감독표', about: '못 하는 시간과 지난 횟수를 보고 감독을 고르게 나눕니다.', needs: '교사 명단과 못 하는 시간, 시험 시간표, 고사실 수', say: '이 명단과 시험 시간표로 감독표를 짜 줘. 못 하는 시간은 '},
    assessment: {name: '수행평가지', about: '학생용과 정답용 수행평가 문제지를 만듭니다.', needs: '문항과 배점, 정답', say: '이 문항으로 수행평가지를 학생용과 정답용으로 만들어 줘.'},
    worksheet: {name: '학습지', about: '빈칸 채우기, 활동, 생각 쓰기가 든 학습지를 만듭니다.', needs: '수업 주제나 교과서 내용', say: '이 주제로 빈칸 채우기와 활동이 든 학습지 한 장 만들어 줘: '}
  },
  '학생과 학급': {
    counseling: {name: '상담일지', about: '상담 메모를 상담일지 양식에 정리합니다.', needs: '상담 메모, 상담일지 양식', say: '이 상담 메모를 상담일지로 정리해 줘.'},
    'attendance-papers': {name: '출결 서류', about: '나이스 출결 엑셀로 누가 어떤 서류를 더 내야 하는지 가려 줍니다. 결석신고서도 채웁니다.', needs: '월별 출결현황 엑셀, 학교 결석신고서 양식', say: '이번 달 출결 엑셀로 더 받아야 할 서류를 정리해 줘.'},
    'class-roster': {name: '명렬표와 이름표', about: '학급 명렬표, 책상 이름표처럼 학생마다 채우는 문서를 만듭니다.', needs: '학생 명단, 쓰던 양식', say: '이 명단으로 우리 반 명렬표를 만들어 줘.'},
    seating: {name: '자리와 모둠', about: '조건에 맞춰 자리 배치표와 모둠, 버스 자리를 짭니다.', needs: '학생 명단, 떼어 놓을 학생과 앞자리 학생', say: '이 명단으로 자리를 새로 짜 줘. 떼어 놓을 학생은 '},
    'award-batch': {name: '상장', about: '수상자 명단으로 상장을 한꺼번에 만듭니다.', needs: '상장 양식, 수상자 명단', say: '이 수상자 명단으로 상장을 한 번에 인쇄할 수 있게 만들어 줘.'},
    'field-trip': {name: '현장체험학습', about: '계획서와 가정통신문 같은 체험학습 서류를 함께 만듭니다.', needs: '날짜, 장소, 인원, 비용, 쓰던 양식', say: '현장체험학습 계획서와 가정통신문을 만들어 줘. 날짜와 장소는 '},
    'after-school': {name: '방과후 출석부', about: '강좌마다 출석부를 만듭니다.', needs: '수강생 명단, 강좌 시간, 출석부 양식', say: '이 수강생 명단으로 방과후 출석부를 강좌마다 만들어 줘.'},
    'school-violence': {name: '학교폭력 사안', about: '접수 보고서와 전담기구 심의 결과 보고서를 만듭니다.', needs: '신고 내용, 일시와 장소, 심의 결과', say: '이 신고 내용으로 학교폭력 접수 보고서를 만들어 줘.'}
  },
  행정: {
    gian: {name: '기안문', about: '에듀파인에 붙여 넣을 제목과 본문을 씁니다.', needs: '작년 기안문, 올해 달라진 내용', say: '작년 기안문을 올해 것으로 다시 써 줘.'},
    'home-letter': {name: '가정통신문', about: '회신서까지 든 가정통신문을 만듭니다.', needs: '행사 내용, 회신 받을 것과 마감', say: '학부모 설명회 가정통신문을 참석 회신서까지 만들어 줘. 날짜와 장소는 '},
    'meeting-minutes': {name: '회의록', about: '말로 적은 내용을 협의회 회의록으로 정리합니다.', needs: '일시, 참석자, 나눈 이야기', say: '교과협의회 회의록을 써 줘. 나눈 이야기는 '},
    'collect-forms': {name: '낸 파일 모으기', about: '여럿이 낸 같은 양식을 한 표로 모으고 안 낸 사람과 빠진 칸을 찾습니다.', needs: '받은 파일 모두, 내야 할 사람 명단', say: '받은 파일을 한 표로 모으고 안 낸 사람을 알려 줘.'},
    report: {name: '결과 보고서', about: '사진과 예산까지 넣어 행사 결과 보고서를 만듭니다.', needs: '행사 내용, 사진, 쓴 예산', say: '이 행사 내용과 사진으로 결과 보고서를 만들어 줘.'},
    handover: {name: '업무 인수인계', about: '작년 문서로 업무의 한 해 흐름과 인수인계서를 만듭니다.', needs: '작년 계획서와 보고서, 업무분장표', say: '이 문서들로 내 업무의 한 해 흐름을 월별로 정리해 줘.'},
    'business-trip': {name: '출장 복명서', about: '다녀온 출장을 복명서로 정리합니다.', needs: '출장 일시와 장소, 들은 내용, 복명서 양식', say: '출장 복명서를 써 줘. 다녀온 곳과 들은 내용은 '},
    'school-safety': {name: '안전 점검표', about: '순회 점검 결과를 점검표에 채웁니다. 말하지 않은 항목은 비워 둡니다.', needs: '점검표 양식, 본 것', say: '이 점검표에 순회 점검 결과를 채워 줘. 본 것은 '},
    'teacher-rights': {name: '교육활동 침해 사안', about: '사안 보고서와 사실 확인서를 채웁니다.', needs: '사안 내용, 양식', say: '이 내용으로 교육활동 침해 사안 보고서를 채워 줘.'}
  },
  '문서 다루기': {
    'renew-document': {name: '작년 문서 고쳐 쓰기', about: '작년 문서의 날짜, 인원, 금액, 담당을 올해 것으로 바꿉니다.', needs: '작년 문서, 올해 바뀐 것', say: '작년 계획서를 올해 것으로 고쳐 줘. 바뀐 것은 '},
    'compare-documents': {name: '두 문서 견주기', about: '계획서와 보고서처럼 짝이 되는 문서에서 어긋난 곳을 찾습니다.', needs: '견줄 문서 둘', say: '이 두 문서에서 서로 어긋난 곳을 찾아 줘. 파일은 고치지 마.'},
    form: {name: '학교 양식 등록', about: '한 번 등록한 양식을 다음부터 그대로 채웁니다.', needs: '빈 양식 파일', say: '이 파일을 학교 양식으로 등록해 줘.'}
  }
}
// 목록에 따로 내지 않는 것: 다른 스킬로 이어 주기만 하는 안내와, 세특에 딸린 문체
const INSIDE = ['hwpx-school', 'setuk-style']
const known = Object.values(GROUPS).reduce((all, group) => Object.assign(all, group), {})
export const nameOf = id => known[id]?.name
// 빈 화면에 보이는 본보기. 묶음마다 하나씩, 날마다 다음 것으로 바꾼다. 사안 처리처럼 무거운 것은 본보기로 내지 않는다.
const HEAVY = ['school-violence', 'teacher-rights']
export function examples(now = new Date()) {
  const days = Math.floor((now - now.getTimezoneOffset() * 60000) / 864e5)
  return Object.values(GROUPS).map(group => { const list = Object.entries(group).filter(([id]) => !HEAVY.includes(id)); return list[days % list.length][1] })
}
// 앱에 든 스킬(list)만 묶음마다 모은다. 빈 묶음은 내지 않는다.
export function grouped(list) {
  const here = new Map(list.map(s => [s.id, s])), rest = list.filter(s => !known[s.id] && !INSIDE.includes(s.id))
  return [...Object.entries(GROUPS).map(([group, skills]) => [group, Object.entries(skills).filter(([id]) => here.has(id)).map(([id, skill]) => ({id, ...skill}))]),
    ['그 밖', rest.map(s => ({id: s.id, name: s.id, about: s.about, say: `${s.id} 스킬대로 해 줘.`}))]].filter(([, skills]) => skills.length)
}
