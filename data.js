/* data.js — 지표API 에서 화면 데이터를 한 번 받아 window.RE_DATA 로 두고 app.js 를 불러온다. */
(function () {
  var C = window.RE_CONFIG, box = document.getElementById('boot');
  function start(d) {
    window.RE_DATA = d; box.hidden = true;
    var s = document.createElement('script'); s.src = 'app.js'; document.body.appendChild(s);
  }
  function fail(e) {
    console.error(e); box.hidden = false;
    box.innerHTML = '데이터를 불러오지 못했습니다.<button type="button" id="bootRetry">다시 시도</button>';
    document.getElementById('bootRetry').onclick = function () { box.textContent = '데이터를 불러오는 중…'; load(); };
  }
  function load() {
    try { var c = sessionStorage.getItem(C.CACHE_KEY); if (c) return start(JSON.parse(c)); } catch (e) {}
    fetch(C.DATA_URL, { redirect: 'follow' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status); return r.json();
    }).then(function (j) {
      if (!j || j.error || !j.complexes) throw new Error((j && j.error) || '응답 형식 오류');
      try { sessionStorage.setItem(C.CACHE_KEY, JSON.stringify(j)); } catch (e) {}
      start(j);
    }).catch(fail);
  }
  load();
})();
