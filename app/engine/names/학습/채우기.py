"""틀 글의 사람 자리표를 이름으로 채워 학습 글을 만든다. python 채우기.py <틀 폴더> <나갈 jsonl> [틀마다 채움 수=6]

나가는 줄: {"id", "틀", "text", "spans": [[시작, 끝, 종류], ...]}  종류는 '이름'이거나 ⟦전화:…⟧ 같은 다른 개인정보.
"""
import json
import random
import re
import sys
from pathlib import Path

SUR = ("김 김 김 김 김 김 김 김 이 이 이 이 이 이 박 박 박 박 최 최 최 정 정 정 강 강 조 조 윤 윤 장 장 임 임 한 한 오 서 신 권 황 안 송 전 홍 유 고 문 양 손 배 백 허 남 심 노 하 곽 성 차 주 우 구 민 류 나 진 지 엄 채 원 천 방 공 현 함 변 염 여 추 도 소 석 선 설 마 길 연 위 표 명 기 반 라 왕 금 옥 육 인 맹 제 모 탁 국 어 은 편 용 예 경 봉 사 부 가 복 태 목 형 피 두 감 음 빈 동 온 호 범 좌 팽 승 간 상 시 갈 단 견 당 화 창").split()
SUR2 = "남궁 황보 제갈 선우 독고 사공 서문 동방".split()
GIVEN = ("민준 서준 도윤 예준 시우 하준 주원 지호 지후 준우 준서 건우 현우 우진 지훈 선우 서진 유준 연우 민재 현준 정우 승우 승현 시윤 준혁 은우 지환 승민 유찬 윤우 민성 준영 시후 진우 지원 수현 재윤 시현 동현 태윤 민규 재원 한결 윤호 민우 재민 은찬 시원 성민 준호 태민 성현 현서 민호 예성 지성 지안 우빈 정민 규민 재현 이준 준 태양 민혁 도현 성준 지한 승준 동하 태현 예찬 재영 건 로운 이안 하람 도하 "
         "서연 서윤 지우 서현 하은 하윤 민서 지유 윤서 채원 수아 지민 지아 지윤 은서 다은 예은 수빈 소율 예린 지원 소윤 유진 시은 채은 윤아 유나 가은 서영 민지 예진 수민 수연 연우 예나 주아 시연 연서 다인 아린 하린 서우 유주 다연 채윤 나은 서아 아윤 혜원 지은 수현 예서 소은 나연 지현 사랑 시아 민주 은채 세은 하율 다현 지수 소연 혜인 주은 채린 승연 소희 유빈 다윤 해인 정원 아영 은지 보민 혜진 미정 영희 경숙 정희 순자 영수 상철 병호 기석 종민 태식 광수 명진 옥순 말순 춘자 은숙 현숙 미경 영미 정숙 성호 동훈 재석 형준 창민 용준 경민 세영 가람 은결 라온 도담 아라 다솜 나래 해솔 예솔 다온 채아 로아 리아 태리 루다 이든 단우 온유 시온 하진 려원 도겸 율 결 담 봄 솔 별 빛 찬 훈 진 현 민 경 웅 혁 산 강 은 설 란").split()
SYL = "가 강 건 경 고 관 광 구 규 근 기 나 남 다 대 덕 도 동 라 려 령 로 리 림 명 문 미 민 범 병 보 빈 상 서 석 선 성 세 소 솔 수 숙 순 승 시 아 안 연 영 예 오 온 용 우 욱 원 유 윤 율 은 의 인 일 재 정 제 종 주 준 지 진 찬 창 채 철 태 택 하 한 해 혁 현 형 혜 호 홍 화 환 효 훈 휘 희".split()
WORD = "하늘 바다 사랑 노을 유리 보람 한결 나라 이슬 가을 봄 별 솔 단비 우리 소리 마음 새봄 미래 지혜 은혜 장미 진주 보배 대한 한별 누리 다운 아름 슬기 초롱 여름 겨울 나무 구름 바람 햇살 기쁨 소망 믿음 은별 샛별 마루 보라 빛나 새롬 한솔 푸름 고운 다정 한빛 달 새벽 아침 보름 열매 꽃님 잔디 호수 강산 하루 오늘 이레 온누리 한울 미르 가온 세상 평화 승리 정의 자유 영광 희망 은하 우주 지구 유성 태양 보석 수정 산호 소라 나비 제비 은비 단풍 향기 이삭 버들 새미 다래 머루 보리 가락 장단 나루 여울 물결 파랑 초록 연두 노랑 하양".split()
LONG = "빛나리 아름이 한가람 미리내 온누리 하늬바람 새하늘 다스리 한나래 꽃보라 은가람 해오름 늘푸른 고은별 보미나 도레미 한아름 새로미".split()
WEST = "알리나 올가 마리아 아미르 다니엘 소피아 에밀리 제임스 마이클 안나 니콜라이 빅토르 엘레나 카밀라 자밀라 루슬란 티무르 아이누르 누르술탄 파티마 유수프 하산 오마르 라일라 사라 레오 노아 루카스 엠마 미아 클로이 이사벨 카를로스 디에고 루이스 아나 마테오 프리야 아르준 라훌 디비야 바트 뭉흐 솔롱고 체첵 유키 하루토 사쿠라 겐타 미나미 리나 웨이 메이린 샤오밍".split()
WEST_SUR = "페트로바 이바노프 카리모프 하산 알리 무함마드 첸 왕 리 장 사토 다나카 스즈키 야마다 스미스 존슨 브라운 가르시아 로드리게스 마르티네스 뮐러 슈미트 싱 쿠마르 파텔 샤르마 바타르 간볼드 응우옌 압둘라예프 유스포프 김 박 이 최".split()
VIET = "응우옌 쩐 레 팜 호앙 후인 판 부 당 부이 도 응오".split()
VIET_MID = "티 반 민 득 투 홍 응옥 타인 꾸옥 티엔".split()
VIET_GIVEN = "카이 흐엉 란 마이 린 투이 하 뚜언 남 롱 푹 안 짱 히에우 득 빈 꾸인 타오 응아 호아 흥 선 탐 민".split()
LATIN = "Emily Chen|Noah Park|Daniel Kim|Sophia Lee|Liam Nguyen|Olga Petrova|Amir Hassan|Mia Tanaka|Lucas Müller|Hana Sato|Ryan Choi|Grace Jung".split("|")


def closed(word: str) -> bool:
    last = word[-1]
    if "가" <= last <= "힣":
        return (ord(last) - 0xAC00) % 28 != 0
    return last.lower() in "lmnr" or last in "136780"


def person(rng: random.Random) -> tuple[str, str]:
    """(온전한 이름, 성 뗀 이름)"""
    roll = rng.random()
    if roll < 0.08:
        if rng.random() < 0.45:
            given = rng.choice(VIET_GIVEN)
            return f"{rng.choice(VIET)} {rng.choice(VIET_MID)} {given}", given
        given = rng.choice(WEST)
        return f"{given} {rng.choice(WEST_SUR)}", given
    if roll < 0.09:
        full = rng.choice(LATIN)
        return full, full.split()[0]
    sur = rng.choice(SUR2) if rng.random() < 0.04 else rng.choice(SUR)
    kind = rng.random()
    if kind < 0.12:
        given = rng.choice(WORD)
    elif kind < 0.15:
        given = rng.choice(LONG)
    elif kind < 0.22:
        given = rng.choice(SYL)  # 외자
    elif kind < 0.32:
        given = rng.choice(SYL) + rng.choice(SYL)  # 목록에 없는 이름도 문맥으로 배우게
    else:
        given = rng.choice(GIVEN)
    return sur + given, given


SLOT = re.compile(r"\{(학생|교사|보호자)(\d+)(\.이름)?\}|⟦([^:⟧]+):([^⟧]*)⟧|〔([^/〕]*)/([^〕]*)〕")


def fill(template: str, rng: random.Random) -> tuple[str, list]:
    people, out, spans, last, before = {}, "", [], 0, ""
    for m in SLOT.finditer(template):
        out += template[last:m.start()]
        last = m.end()
        if m[1]:
            key = (m[1], m[2])
            if key not in people:
                for _ in range(20):
                    one = person(rng)
                    if all(one[0] != p[0] and one[1] != p[1] for p in people.values()):
                        break
                people[key] = one
            word = people[key][1 if m[3] else 0]
            if not m[3] and re.fullmatch("[가-힣]{3}", word) and rng.random() < 0.02:  # 띄어 쓴 이름
                word = " ".join(word) if rng.random() < 0.5 else word[0] + " " + word[1:]
            spans.append([len(out), len(out) + len(word), "이름"])
            out += word
            before = word
        elif m[4]:
            spans.append([len(out), len(out) + len(m[5]), m[4]])
            out += m[5]
            before = m[5]
        else:
            base = before if template[:m.start()].endswith(("}", "⟧")) else out
            out += m[6] if base and closed(base.rstrip()) else m[7]
    return out + template[last:], spans


def main():
    folder, target, times = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 6
    rows, bad = [], 0
    for path in sorted(folder.glob("*.txt")):
        parts = [p.strip("\n") for p in re.split(r"(?m)^=====\s*$", path.read_text(encoding="utf-8")) if p.strip()]
        for n, template in enumerate(parts):
            if re.search(r"\{[^}]*\}", SLOT.sub("", template)):  # 규격에 없는 자리표
                bad += 1
                print("규격에 안 맞는 자리표:", path.name, n, re.findall(r"\{[^}]*\}", SLOT.sub("", template))[:3], file=sys.stderr)
                continue
            seen = set()
            for k in range(times if SLOT.search(template) else 1):  # 사람이 없는 틀은 한 번만
                text, spans = fill(template, random.Random(f"{path.stem}.{n}.{k}"))
                if text not in seen:
                    seen.add(text)
                    rows.append({"id": f"{path.stem}.{n}.{k}", "틀": f"{path.stem}.{n}", "text": text, "spans": spans})
    target.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    print(f"틀 {len({r['틀'] for r in rows})}개, 글 {len(rows)}편, 이름 자리 {sum(s[2] == '이름' for r in rows for s in r['spans'])}곳, 버린 틀 {bad}개")


if __name__ == "__main__":
    main()
