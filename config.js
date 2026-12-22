/* config.js — 부동산 시세 대시보드 v2.0 설정 (공개 값만. 비밀값·시트 ID 없음) */
window.RE_CONFIG = {
  // 지표API(읽기 전용, 익명) 주소. 지표계산 v1.6 의 ?v=app 이 화면 데이터 전체를 준다.
  DATA_URL: 'https://script.google.com/macros/s/AKfycbzIZg3r3531wxSjnIDr4WhQpyYyjP0KMV_09DonXWykKP92HEE4cFnss0fZniivEVp38g/exec?v=app',
  CACHE_KEY: 'repdash:v2:app',
  THEME_KEY: 're-theme-3',
  // 단지 관리(추가·삭제·복구)는 4단계에서 연결한다. false 면 관련 코드는 실행되지 않는다.
  WATCHLIST: false,
  USE_MOCK: false
};
