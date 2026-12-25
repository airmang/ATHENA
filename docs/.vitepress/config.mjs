// 아테나 문서 사이트. 글은 이 폴더의 마크다운이고, `npm run build`가 .vitepress/dist에 사이트를 찍어 낸다.
// Cloudflare Worker athena-docs의 맨 위 주소(/)에 올린다(wrangler.jsonc).
import { defineConfig } from 'vitepress'

export default defineConfig({
  lang: 'ko-KR',
  title: '아테나 에이전트',
  description: '학생 개인정보는 PC에서 가리고, 학교 일은 AI에게 맡기는 교사용 에이전트',
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['README.md'],
  head: [['link', { rel: 'icon', href: '/icon-small.png' }]],
  themeConfig: {
    logo: '/icon-small.png',
    nav: [
      { text: '소개', link: '/소개' },
      { text: '사용 안내', link: '/시작하기' },
      { text: '개인정보 가리기', link: '/가리기' },
      { text: 'RPP 규격', link: '/RPP' },
      { text: '개발', link: '/구조' },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/airmang/athena-agent', ariaLabel: '아테나 소스' }],
    sidebar: [
      { text: '시작', items: [
        { text: '첫 화면', link: '/' },
        { text: '소개', link: '/소개' },
        { text: '시작하기', link: '/시작하기' },
        { text: '화면 둘러보기', link: '/화면' },
        { text: '자주 묻는 것', link: '/자주-묻는-것' },
        { text: '로드맵', link: '/로드맵' },
      ] },
      { text: '개인정보 가리기', items: [
        { text: '가리기가 하는 일과 한계', link: '/가리기' },
        { text: '자료 확인과 가리기 확인', link: '/확인-창' },
        { text: '학생 명단', link: '/학생-명단' },
        { text: '왜 가려서 보내나', link: '/가리기-근거' },
      ] },
      { text: '일 맡기기', items: [
        { text: '맡길 수 있는 일', link: '/맡길-수-있는-일' },
        { text: '웹, 동영상, PC 명령', link: '/웹과-동영상과-명령' },
        { text: '결과 보기와 고치기', link: '/결과-보기와-고치기' },
        { text: '검산', link: '/검산' },
        { text: '학교 양식과 공통 자료', link: '/학교-양식' },
        { text: '오늘과 학교 일정', link: '/오늘과-학교-일정' },
        { text: '예약한 일', link: '/예약한-일' },
        { text: '내 도구', link: '/내-도구' },
        { text: '배운 것과 에이전트', link: '/배운-것' },
      ] },
      { text: '설정과 참고', items: [
        { text: 'AI 연결', link: '/AI-연결' },
        { text: '설정', link: '/설정' },
        { text: '단축키', link: '/단축키' },
        { text: '문제 해결', link: '/문제-해결' },
        { text: '용어', link: '/용어' },
      ] },
      { text: '개발', items: [
        { text: '구조', link: '/구조' },
        { text: 'RPP 규격 (초안 0.3)', link: '/RPP' },
        { text: 'RPP 한국 학교 프로파일', link: '/RPP-ko-school' },
        { text: '개발과 설치 파일', link: '/개발' },
      ] },
    ],
    search: {
      provider: 'local',
      options: { translations: {
        button: { buttonText: '찾기', buttonAriaLabel: '찾기' },
        modal: {
          noResultsText: '찾은 글이 없습니다',
          resetButtonTitle: '지우기',
          footer: { selectText: '열기', navigateText: '옮기기', closeText: '닫기' },
        },
      } },
    },
    outline: { label: '이 글에서', level: [2, 3] },
    docFooter: { prev: '앞 글', next: '다음 글' },
    lastUpdated: { text: '고친 날' },
    returnToTopLabel: '맨 위로',
    sidebarMenuLabel: '목차',
    darkModeSwitchLabel: '화면 색',
    footer: { message: 'AGPL-3.0-or-later', copyright: '© 2026 고규현' },
  },
})
