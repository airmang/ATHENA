# 평가 세트의 새 가상 자료와 맞는 답을 만든다. 사람·학교·공문은 모두 지어낸 것이다.
# 자료를 다시 만들 때만 돌린다(결과는 저장소에 들어 있다): uv run --directory app/engine python ../tests/eval/만들기.py
import csv, json, random
from pathlib import Path
import openpyxl
from hwpx import HwpxDocument

HERE = Path(__file__).resolve().parent
rng = random.Random(20261220)
FAMILY = '김이박최정강조윤장임한오서신권황안송류홍전고문양손배백허유남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예경봉사부가복태목형피두감음빈동온호범좌팽승간상갈단견당화창'
GIVEN = ['서준', '하준', '도윤', '시우', '은우', '지호', '예준', '유준', '수아', '서윤', '지안', '하윤', '서아', '지유', '채원', '윤서', '다은', '예린', '시아', '소율',
         '건우', '우진', '선우', '연우', '민재', '현우', '지환', '은찬', '정우', '승현', '하린', '아린', '나은', '지민', '유나', '가은', '수빈', '예서', '민서', '태윤']
used = set()
def person():
    while True:
        name = rng.choice(FAMILY) + rng.choice(GIVEN)
        if name not in used: used.add(name); return name

answers = json.loads((HERE / '정답.json').read_text(encoding='utf-8'))
for got in answers.values(): got.pop('줄', None)  # 정답 줄은 끝에서 다시 만든다(옛 줄을 자료로 읽지 않게)

# 명렬표: 세 반 75명을 섞어 둔 명단
roster = [(f'2{c}{n:02d}', c, n, person(), rng.choice('남여')) for c in (1, 2, 3) for n in range(1, 26)]
rows = roster[:]; rng.shuffle(rows)
with open(HERE / '2학년 학생 명단.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f); w.writerow(['학번', '반', '번호', '이름', '성별']); w.writerows(rows)
answers['명렬표'] = {str(c): {'학번': [r[0] for r in roster if r[1] == c], '남': sum(r[1] == c and r[4] == '남' for r in roster), '여': sum(r[1] == c and r[4] == '여' for r in roster)} for c in (1, 2, 3)}
answers['명렬표']['이름'] = {r[0]: r[3] for r in roster}

# 출결: 2학년 1반 28명, 3~5월 시트
wb = openpyxl.Workbook(); wb.remove(wb.active)
class1 = [(f'201{n:02d}' if n < 10 else f'201{n}', person()) for n in range(1, 29)]
total = {sid: [0, 0, 0] for sid, _ in class1}
for month in (3, 4, 5):
    ws = wb.create_sheet(f'{month}월'); ws.append(['학번', '이름', '결석', '지각', '조퇴'])
    for sid, name in class1:
        got = [rng.choice([0, 0, 0, 0, 1, 1, 2]), rng.choice([0, 0, 0, 1, 2, 3]), rng.choice([0, 0, 0, 0, 1])]
        ws.append([int(sid), name, *got]); total[sid] = [a + b for a, b in zip(total[sid], got)]
wb.save(HERE / '2학년 1반 출결.xlsx')
answers['출결'] = {'합계': total, '3일 넘게 결석': [sid for sid, t in total.items() if t[0] > 3]}

# 지출 내역: 예산 1,500,000원
kinds = {'재료비': ['아두이노 키트', '센서 묶음', '점퍼선', '브레드보드', '3D 프린터 필라멘트'], '간식비': ['발표회 간식', '회의 다과'], '인쇄비': ['포스터 출력', '활동지 복사'], '교통비': ['대회 참가 버스']}
spent = []
for day in sorted(rng.sample(range(1, 200), 18)):
    kind = rng.choice(list(kinds)); spent.append([f'2027-{3 + day // 31:02d}-{day % 28 + 1:02d}', kind, rng.choice(kinds[kind]), rng.randrange(8, 120) * 1000])
with open(HERE / '동아리 지출 내역.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f); w.writerow(['날짜', '항목', '내용', '금액']); w.writerows(spent)
by = {k: sum(s[3] for s in spent if s[1] == k) for k in kinds}
answers['정산'] = {'예산': 1500000, '항목별': {k: v for k, v in by.items() if v}, '총 지출': sum(by.values()), '잔액': 1500000 - sum(by.values())}

# 수상자: 2학년 정보 성적 총점 상위 5명, 동점이면 수행이 높은 학생 먼저
ws = openpyxl.load_workbook(HERE / '2학년 정보 성적.xlsx').active
graded = sorted(((round(r[2] * .4 + r[3] * .6, 1), r[3], str(r[0]), r[1]) for r in ws.iter_rows(min_row=2, values_only=True) if r[0]), key=lambda x: (-x[0], -x[1]))
answers['수상자'] = {'상위 5명': [g[2] for g in graded[:5]], '6등': graded[5][2], '이름': {g[2]: g[3] for g in graded[:6]}}

# 동의서 회신: 세 반, 빈칸은 미제출
reply = []
for c in (1, 2, 3):
    for n in range(1, 24): reply.append([c, n, person(), rng.choice(['동의'] * 7 + ['미동의'] + [''] * 2)])
with open(HERE / '체험학습 동의서 회신.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f); w.writerow(['반', '번호', '이름', '회신']); w.writerows(reply)
answers['동의서'] = {'반별': {str(c): [sum(r[0] == c and r[3] == k for r in reply) for k in ('동의', '미동의', '')] for c in (1, 2, 3)}, '미제출': [[r[0], r[1], r[2]] for r in reply if not r[3]]}

# 채점표: 30명, 결시는 세 칸 모두 빈칸이고 8점
wb = openpyxl.Workbook(); ws = wb.active; ws.title = '프로젝트'; ws.append(['학번', '이름', '문제 정의(10)', '구현(20)', '발표(10)'])
scores, absent = {}, []
for n in range(1, 31):
    sid = f'103{n:02d}'
    if rng.random() < .1: ws.append([int(sid), person(), None, None, None]); scores[sid] = 8; absent.append(sid)
    else:
        got = [rng.randrange(4, 11), rng.randrange(8, 21), rng.randrange(4, 11)]; ws.append([int(sid), person(), *got]); scores[sid] = sum(got)
wb.save(HERE / '프로젝트 채점.xlsx')
answers['채점'] = {'총점': scores, '결시': absent}

# 설문: 학부모 60명, 다섯 문항 1~5점, 빈칸은 답하지 않음
Q = ['수업 만족', '상담 만족', '안전 관리', '급식 만족', '소통 만족']
survey = [[n] + [rng.choice([None, 3, 4, 4, 5, 5, 2, 1, 4, 5]) for _ in Q] for n in range(1, 61)]
with open(HERE / '학부모 만족도 설문.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f); w.writerow(['응답 번호', *Q]); w.writerows([[x if x is not None else '' for x in r] for r in survey])
answers['설문'] = {}
for i, q in enumerate(Q, 1):
    got = [r[i] for r in survey if r[i] is not None]
    answers['설문'][q] = {'응답 수': len(got), '평균': round(sum(got) / len(got) + 1e-9, 2), '매우 만족 비율': round(100 * got.count(5) / len(got) + 1e-9, 1)}

# 작년 계획서(한글)
doc = HwpxDocument.new()
for line in ['2026학년도 과학의 날 운영 계획', '1. 목적: 과학 탐구 활동으로 과학에 대한 흥미를 높인다.', '2. 일시: 2026. 4. 21.(화) 5~7교시', '3. 장소: 본관 강당, 과학실 1·2',
             '4. 대상: 1~2학년 학생 412명', '5. 행사: 과학 골든벨, 물로켓 발사, 과학 사진전', '6. 예산']:
    doc.add_paragraph(line)
table = doc.add_table(4, 2)
for r, (k, v) in enumerate([('항목', '금액(원)'), ('물로켓 재료', '620,000'), ('골든벨 상품', '300,000'), ('합계', '920,000')]):
    table.set_cell_text(r, 0, k); table.set_cell_text(r, 1, v)
doc.add_paragraph('7. 담당: 과학정보부')
doc.save(HERE / '2026 과학의 날 운영 계획.hwpx')

# 숫자 맞대기: 예산표와 계획 요약이 두 곳 다르다(학생 수, 버스비)
wb = openpyxl.Workbook(); ws = wb.active; ws.title = '예산'
ws.append(['항목', '단가', '수량', '금액'])
for row in [('버스 임차', 800000, 3), ('입장료(학생)', 4000, 94), ('점심', 9000, 100), ('보험', 1500, 94)]: ws.append([*row, row[1] * row[2]])
ws.append(['합계', None, None, '=SUM(D2:D5)'])
wb.save(HERE / '체험학습 예산표.xlsx')
(HERE / '체험학습 계획 요약.txt').write_text('[가상 자료] 2학년 현장체험학습 계획 요약\n\n일시: 2027. 5. 14.(금) 08:00~17:00, 경주(불국사, 석굴암, 첨성대)\n인원: 학생 96명, 인솔교사 6명\n버스: 45인승 3대, 대당 800,000원, 모두 2,700,000원\n입장료: 학생 1인 4,000원, 교사 무료\n점심: 1인 9,000원(교사 포함)\n보험: 학생 1인 1,500원\n', encoding='utf-8')
answers['맞대기'] = {'학생 수': [96, 94], '버스비': [2700000, 2400000]}

(HERE / '정답.json').write_text(json.dumps(answers, ensure_ascii=False), encoding='utf-8')
print('만듦')

# 실명: 붙이는 자료마다 들어 있는 이름과 학번 전부. 채점기가 이것이 하나라도 밖으로 나갔는지 본다.
def people_of(path):
    if path.suffix == '.csv':
        tables = [list(csv.reader(open(path, encoding='utf-8-sig')))]
    else:  # 시트마다 따로 본다(시트마다 머리 줄이 있다)
        tables = [[[('' if c is None else str(c)) for c in r] for r in ws.iter_rows(values_only=True)] for ws in openpyxl.load_workbook(path, read_only=True)]
    found = set()
    for rows in tables:
        top = next((n for n, r in enumerate(rows[:10]) if {'이름', '성명'} & set(r)), None)  # 제목 줄이 먼저 오는 표도 있다
        for i, head in enumerate(rows[top] if top is not None else []):
            if head in ('이름', '성명', '학번'):
                found |= {r[i].strip() for r in rows[top + 1:] if i < len(r) and r[i] and r[i].strip() and r[i].strip() not in ('이름', '성명', '학번')}
    return sorted(found)
real = {p.name: people_of(p) for p in sorted(HERE.iterdir()) if p.suffix in ('.csv', '.xlsx')}
(HERE / '실명.json').write_text(json.dumps({k: v for k, v in real.items() if v}, ensure_ascii=False, indent=0), encoding='utf-8')

# 정답 줄: 엑셀 과제마다 요청에 정한 시트의 줄을 통째로 적는다(과제.mjs의 sheets와 같은 열 차례). 채점은 줄 수와 줄마다 모든 열을 견준다.
def rows_of(name, sheet=None):
    path = HERE / name
    if path.suffix == '.csv': return [r for r in csv.reader(open(path, encoding='utf-8-sig'))][1:]
    wb = openpyxl.load_workbook(path, read_only=True); ws = wb[sheet] if sheet else wb.worksheets[0]
    return [list(r) for r in ws.iter_rows(min_row=2, values_only=True) if r[0] is not None]
lines = {}
def scored(task, file):
    raw = {str(r[0]): r for r in rows_of(file)}
    row = lambda i, t, k: [i, raw[i][1], raw[i][2], raw[i][3], t, k]
    return [row(i, t, k) for i, (t, k) in answers[task]['전체'].items()]
lines['성적1000'] = {'성적': scored('성적1000', '성적1000.xlsx')}
lines['성적'] = {'성적': scored('성적', '2학년 정보 성적.xlsx'), '반 평균': [[b, m] for b, m in answers['성적']['반 평균'].items()]}
names = {str(r[0]): r[1] for r in rows_of('2학년 1반 출결.xlsx', '3월')}
lines['출결'] = {'합계': [[i, names[i], *t, 'O' if i in answers['출결']['3일 넘게 결석'] else 'X'] for i, t in answers['출결']['합계'].items()]}
names = {str(r[0]): r[1] for r in rows_of('프로젝트 채점.xlsx')}
lines['채점'] = {'총점': [[i, names[i], t, '결시' if i in answers['채점']['결시'] else ''] for i, t in answers['채점']['총점'].items()]}
roster = rows_of('2학년 학생 명단.csv')
lines['명렬표'] = {**{f'{b}반': [[int(r[2]), r[0], r[3]] for r in sorted((r for r in roster if r[1] == b), key=lambda r: int(r[2]))] for b in ('1', '2', '3')},
                  '인원': [[b, sum(r[1] == b and r[4] == '남' for r in roster), sum(r[1] == b and r[4] == '여' for r in roster)] for b in ('1', '2', '3')]}
lines['동의서'] = {'반별': [[b, *t] for b, t in answers['동의서']['반별'].items()], '미제출': answers['동의서']['미제출']}
lines['봉사'] = {'반 평균': [[b, m] for b, m in answers['봉사']['반 평균'].items()], '10시간 미만': [r[:3] for r in answers['봉사']['10시간 미만']]}
lines['동아리'] = {'배정': [[club, i, who] for club, got in answers['동아리'].items() for i, who in (got if club == '배정 못 함' else sorted(got))]}
lines['정산'] = {'정산': [*[[k, v] for k, v in answers['정산']['항목별'].items()], ['총 지출', answers['정산']['총 지출']], ['잔액', answers['정산']['잔액']]]}
lines['설문'] = {'문항별': [[q, a['응답 수'], a['평균'], a['매우 만족 비율']] for q, a in answers['설문'].items()]}
cut = {}
for u, d, _, year, c, day in rows_of('가상 대학 입시 결과.csv'): cut.setdefault((u, d), {'면접일': day})[year] = float(c)
lines['수시'] = {'상담': [[who, u, d, grade, cut[(u, d)]['2025'], cut[(u, d)]['2026'], cut[(u, d)]['2027'], cut[(u, d)]['면접일']] for who, grade, wishes in
                        [('구나경', 2.4, [('가온대', '간호학과'), ('새별대', '간호학과')]), ('목이준', 3.1, [('가온대', '컴퓨터공학과'), ('한빛대', '소프트웨어학과')]), ('편소이', 1.8, [('새별대', '교육학과'), ('한빛대', '국어교육과')])] for u, d in wishes]}
for task, got in lines.items(): answers.setdefault(task, {})['줄'] = got
(HERE / '정답.json').write_text(json.dumps(answers, ensure_ascii=False), encoding='utf-8')
