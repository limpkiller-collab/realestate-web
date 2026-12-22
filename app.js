/* ============================================================
   app.js — 부동산 시세 대시보드 다크 글래스 (최종본) 상태 관리 · 렌더링 · 이벤트
   · 데이터: var D = window.RE_MOCK_DATA (mock.js)
   · 설정:   var CFG = window.RE_CONFIG (config.js)
   · 저장소: var MOCK = window.RE_MOCK (mock.js · USE_MOCK: true 일 때만 쓰는 localStorage 오버레이)
   · 서버 통신은 window.RE_API (api.js) 4종만 호출한다: listComplexes / addComplex / removeComplex / restoreComplex
   · 외부 텍스트는 escHtml 로 이스케이프한다. 백틱 · 이모지 · 외부 CDN 없음.
   ============================================================ */
(function(){
  'use strict';
  var D = window.RE_DATA;
  var CFG = window.RE_CONFIG;
  var MOCK = window.RE_MOCK;

  var GU={}; D.gu.forEach(function(g){ GU[g.code]=g; });
  var CX={}; D.complexes.forEach(function(c){ CX[c.id]=c; });
  var $=function(s){ return document.querySelector(s); };
  var $$=function(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var TITLES={home:'이번 주 한눈에', region:'지역분석', complex:'단지분석', signal:'갭·레이더'};
  var VIEWS=['home','region','complex','signal'];
  var TYPE={M:'매매', J:'전세', W:'월세'};
  var state={view:'home', regionGu:'ALL', hmode:'price', rSort:'vol', rDir:-1, sigFilter:'all', sSort:'vol', sDir:-1,
             cxGu:'11740', cxId:'C016', cxType:'M', cxArea:'all', trMode:'price', jMode:'cx', rMode:'nh'};
  var lastPointer=-1e9, navState={};
  var rDrag={down:false, moved:false, x:0, y:0}, rBlockUntil=0, rLastScroll=0;

  function fmtEok(v){ if(v==null) return '—'; var e=v/10000; return (e>=100?String(Math.round(e)):e.toFixed(2).replace(/0+$/,'').replace(/\.$/,''))+'억'; }
  function eokNum(v){ if(v==null) return null; var e=v/10000; return e>=100?String(Math.round(e)):e.toFixed(2).replace(/0+$/,'').replace(/\.$/,''); }
  function fmtMan(v){ if(v==null) return '—'; return v>=10000?fmtEok(v):Math.round(v).toLocaleString()+'만'; }
  function fmtSigned(v,d){ if(v==null) return '—'; var n=v.toFixed(d==null?1:d); return (v>0?'+':'')+n+'%'; }
  function fmtPct(v,d){ if(v==null) return '—'; return (v*100).toFixed(d==null?1:d)+'%'; }
  function median(a){ if(!a.length) return null; a=a.slice().sort(function(x,y){return x-y;}); var m=a.length>>1; return a.length%2?a[m]:(a[m-1]+a[m])/2; }
  function md(s){ return s.slice(5).replace('-','.'); }
  function ymd(d8){ return d8.slice(0,4)+'.'+d8.slice(4,6)+'.'+d8.slice(6,8); }
  function ym(s){ return s.slice(0,4)+'.'+s.slice(4); }
  function shortName(n){ return n.replace('수원 영통','수원').replace('성남 수정','성남').replace('성남 분당','분당').replace('안양 동안','안양').replace('고양 일산서','일산'); }
  function cleanTitle(t){ return t.replace(/\s*\(.*$/,'').replace(/\s*[+-]?\d+(\.\d+)?%$/,''); }
  function dt(d8){ return new Date(+d8.slice(0,4), +d8.slice(4,6)-1, +d8.slice(6,8)).getTime(); }

  try{ var st=localStorage.getItem(CFG.THEME_KEY); if(st) document.documentElement.dataset.theme=st; }catch(e){}
  function applyTheme(t){ document.documentElement.dataset.theme=t; $('#themeToggle').setAttribute('aria-label', t==='dark'?'라이트 모드로 전환':'다크 모드로 전환'); try{ localStorage.setItem(CFG.THEME_KEY, t); }catch(e){} }
  $('#themeToggle').addEventListener('click', function(){ applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'); });

  function setView(v){
    state.view=v;
    VIEWS.forEach(function(k){ $('#view-'+k).hidden = k!==v; });
    $$('[data-view]').forEach(function(b){ if(b.dataset.view===v) b.setAttribute('aria-current','page'); else if(b.getAttribute('aria-current')==='page') b.setAttribute('aria-current','false'); });
    $('#ptitle').textContent=TITLES[v];
    window.scrollTo(0,0);
    if(v==='home') renderHome();
    if(v==='region') renderRegion();
    if(v==='complex') renderComplex();
    if(v==='signal') renderSignal();
    if(navState.setCur) navState.setCur();
  }
  $$('[data-view]').forEach(function(b){ b.addEventListener('click', function(){ if(performance.now()-lastPointer<500) return; setView(b.dataset.view); }); });

  (function(){
    var nav=$('#capsule'); if(!nav) return;
    var lens=nav.querySelector('.lens');
    var btns=$$('#capsule button');
    var cur=0, tx=0, cx=0, raf=0, active=false, dragging=false, moved=false, startX=0, pointerId=null, startIdx=0;
    function centerOf(i){ return btns[i].offsetLeft + btns[i].offsetWidth/2; }
    function widthOf(){ return btns[0].offsetWidth * 1.14; }
    function clampX(x){ var r=nav.getBoundingClientRect(); var c=x-r.left; return Math.max(btns[0].offsetWidth/2, Math.min(r.width-btns[0].offsetWidth/2, c)); }
    function position(){
      var w=widthOf();
      lens.style.width=w+'px';
      lens.style.transform='translateX('+(cx-w/2)+'px)';
      var iw=btns[0].offsetWidth;
      for(var i=0;i<btns.length;i++){
        var d=Math.abs(centerOf(i)-cx)/(iw*0.85);
        var s=active?1+0.3*Math.max(0,1-d):1;
        var svg=btns[i].querySelector('svg'); if(svg) svg.style.transform='scale('+s.toFixed(3)+')';
      }
    }
    function loop(){ cx+=(tx-cx)*0.35; position(); if(active || Math.abs(tx-cx)>0.3){ raf=requestAnimationFrame(loop); } else { cx=tx; position(); raf=0; } }
    function setCur(){
      for(var i=0;i<btns.length;i++){ if(btns[i].getAttribute('aria-current')==='page') cur=i; }
      if(!active){ tx=cx=centerOf(cur); position(); }
    }
    function nearest(px){ var best=0,bd=1e9; for(var i=0;i<btns.length;i++){ var d=Math.abs(centerOf(i)-(px-nav.getBoundingClientRect().left)); if(d<bd){ bd=d; best=i; } } return best; }
    nav.addEventListener('pointerdown', function(e){
      if(e.button!==undefined && e.button!==0) return;
      var b=e.target.closest('button'); if(!b) return;
      dragging=true; moved=false; pointerId=e.pointerId; startX=e.clientX; startIdx=btns.indexOf(b);
      active=true; nav.classList.add('dragging'); lens.style.opacity='1'; lens.style.transition='none';
      tx=cx=clampX(e.clientX);
      try{ nav.setPointerCapture(pointerId); }catch(err){}
      if(!raf) raf=requestAnimationFrame(loop);
      e.preventDefault();
    });
    nav.addEventListener('pointermove', function(e){
      if(!dragging || e.pointerId!==pointerId) return;
      if(Math.abs(e.clientX-startX)>4) moved=true;
      tx=clampX(e.clientX);
    });
    function end(e, cancelled){
      if(!dragging) return; dragging=false; nav.classList.remove('dragging');
      lastPointer=performance.now();
      var r=nav.getBoundingClientRect();
      var inside=!cancelled && e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top-12 && e.clientY<=r.bottom+12;
      var target=cur;
      if(inside){ target=moved?nearest(e.clientX):startIdx; }
      lens.style.transition='transform .26s cubic-bezier(.2,1.35,.35,1), opacity .18s';
      tx=centerOf(target); cx=centerOf(target);
      lens.style.transform='translateX('+(cx-widthOf()/2)+'px)';
      setTimeout(function(){
        active=false; lens.style.opacity='0'; position();
        if(inside && target!==cur){ setView(btns[target].dataset.view); } else { cur=target; setCur(); }
        lastPointer=performance.now();
      }, 190);
    }
    nav.addEventListener('pointerup', function(e){ end(e, false); });
    nav.addEventListener('pointercancel', function(e){ end(e, true); });
    window.addEventListener('resize', function(){ if(!active) setCur(); });
    var scLast=window.scrollY, scT=0;
    window.addEventListener('scroll', function(){
      var y=window.scrollY;
      if(y>scLast+8 && y>80 && !active){ nav.classList.add('is-hidden'); }
      else if(y<scLast-6 || y<=80){ nav.classList.remove('is-hidden'); }
      scLast=y; clearTimeout(scT);
      scT=setTimeout(function(){ nav.classList.remove('is-hidden'); }, 240);
    }, {passive:true});
    navState.setCur=setCur;
  })();

  function seriesChg(p){ var v=[]; p.forEach(function(x,i){ if(x!=null) v.push(i); }); if(v.length<2 || v[v.length-1]!==p.length-1) return null; return (p[v[v.length-1]]/p[v[v.length-2]]-1)*100; }
  function guChg(g){ return seriesChg(g.p12); }
  function totals(){
    var sigUp=0, sigDn=0, upNames=[], dnNames=[];
    D.gu.forEach(function(g){ if(g.sig.vol==='상승'){ sigUp++; upNames.push(g.name); } if(g.sig.vol==='하락'){ sigDn++; dnNames.push(g.name); } });
    return {sigUp:sigUp, sigDn:sigDn, upNames:upNames, dnNames:dnNames};
  }

  function comboChart(s, M, C){
    var W=620, H=188, p={l:42, r:10, t:8, b:22};
    var vals=s.p.filter(function(v){ return v!=null; });
    if(vals.length<2) return '<div class="empty">표시할 데이터가 부족합니다</div>';
    var lo=Math.min.apply(null, vals), hi=Math.max.apply(null, vals);
    var pad=Math.max((hi-lo)*0.14, hi*0.02), mn=lo-pad, mx=hi+pad;
    var n=s.p.length, base=H-p.b, vh=24, top=p.t, pb=base-vh-6;
    var X=function(i){ return p.l+(n<=1?0:i*(W-p.l-p.r)/(n-1)); };
    var Y=function(v){ return pb-(v-mn)*(pb-top)/(mx-mn); };
    var vmax=Math.max.apply(null, s.n.map(function(v){ return v||0; }))||1;
    var step=(W-p.l-p.r)/Math.max(1, n-1);
    var out='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+C.label+'">';
    for(var k=0;k<=2;k++){
      var gv=mn+(mx-mn)*k/2, gy=Y(gv);
      out+='<line x1="'+p.l+'" x2="'+(W-p.r)+'" y1="'+gy.toFixed(1)+'" y2="'+gy.toFixed(1)+'" stroke="var('+C.grid+')" stroke-dasharray="'+(k===0?'0':'3 4')+'"/>'+
        '<text x="'+(p.l-6)+'" y="'+(gy+3).toFixed(1)+'" text-anchor="end">'+(gv/10000).toFixed(1)+'억</text>';
    }
    for(var i=0;i<n;i++){
      var vv=s.n[i]||0; if(!vv) continue;
      var bh=Math.max(2, vv/vmax*vh);
      out+='<rect x="'+(X(i)-step*0.26).toFixed(1)+'" y="'+(base-bh).toFixed(1)+'" width="'+(step*0.52).toFixed(1)+'" height="'+bh.toFixed(1)+'" rx="2" fill="var('+C.bar+')"/>';
    }
    for(var j=1;j<n;j++){
      if(s.p[j-1]==null || s.p[j]==null) continue;
      var x0=X(j-1), y0=Y(s.p[j-1]), x1=X(j), y1=Y(s.p[j]), xm=(x0+x1)/2;
      var up=s.p[j]>=s.p[j-1];
      out+='<path d="M'+x0.toFixed(1)+' '+y0.toFixed(1)+' C'+xm.toFixed(1)+' '+y0.toFixed(1)+','+xm.toFixed(1)+' '+y1.toFixed(1)+','+x1.toFixed(1)+' '+y1.toFixed(1)+'" fill="none" stroke="var('+(up?C.up:C.down)+')" stroke-width="2.6" stroke-linecap="round"/>';
    }
    for(var q=0;q<n;q++){
      if(s.p[q]==null) continue;
      var dirUp=q>0 && s.p[q-1]!=null ? s.p[q]>=s.p[q-1] : (q<n-1 && s.p[q+1]!=null ? s.p[q+1]>=s.p[q] : true);
      var isLast=q===s.last;
      out+='<circle cx="'+X(q).toFixed(1)+'" cy="'+Y(s.p[q]).toFixed(1)+'" r="'+(isLast?5.4:3.3)+'" fill="var('+(dirUp?C.up:C.down)+')" stroke="var('+C.ring+')" stroke-width="1.6"><title>'+ym(M[q])+' 실거래가 '+fmtEok(s.p[q])+'</title></circle>';
    }
    out+='</svg>';
    return out;
  }

  function allSale(){
    var out=[];
    Object.keys(D.trd).forEach(function(cid){ if(!CX[cid]) return; D.trd[cid].forEach(function(r){ if(r[1]==='M' && !r[11]) out.push([cid, r]); }); });
    out.sort(function(a,b){ return a[1][0]===b[1][0] ? 0 : (a[1][0]<b[1][0]?1:-1); });
    return out;
  }
  function recentRowHTML(pair){
    var cid=pair[0], r=pair[1], c=CX[cid]||{name:cid};
    var badges='';
    if(r[8]) badges+='<span class="bdg nh">신고가</span>';
    if(r[9]!=null) badges+='<span class="bdg '+(r[9]>=0?'up':'down')+' num">직전 '+(r[9]>0?'+':'')+r[9].toFixed(1)+'%</span>';
    return '<li><button type="button" class="rrow" data-cid="'+cid+'">'+
      '<span class="t1"><span class="cn">'+c.name+'</span><span class="tchip">매매</span></span>'+
      '<span class="t2 num">'+r[2]+'㎡대 '+r[3]+'㎡ · '+r[4]+'층 · '+md(ymd(r[0]))+'</span>'+
      '<span class="pr num"><b>'+fmtEok(r[5])+'</b><span class="pb">'+badges+'</span></span></button></li>';
  }
  function changeInfo(c){
    if(c.type==='volume'){ var g=GU[c.gu]; return {tag:'거래량', v:true, title:(g?g.name:c.gu)+' 월 거래량', val:c.from.toLocaleString()+'건 › '+c.to.toLocaleString()+'건', pct:(c.to/c.from-1)*100, unitP:false}; }
    if(c.type==='price'){ return {tag:'실거래가', v:false, title:cleanTitle(c.text), val:fmtEok(c.from)+' › '+fmtEok(c.to), pct:(c.to/c.from-1)*100, unitP:false}; }
    if(c.type==='newHigh'){ return {tag:'신고가', v:true, title:cleanTitle(c.text), val:fmtEok(c.from)+' › '+fmtEok(c.to), pct:(c.to/c.from-1)*100, unitP:false}; }
    if(c.type==='upRatio'){ var g2=GU[c.gu]; return {tag:'상승거래', v:false, title:(g2?g2.name:c.gu)+' 상승 거래 비중', val:Math.round(c.from*100)+'% › '+Math.round(c.to*100)+'%', pct:Math.round((c.to-c.from)*100), unitP:true}; }
    return {tag:'변화', v:false, title:c.text, val:'', pct:null, unitP:false};
  }

  function renderHome(){
    $('#sfootBase').textContent=ym(D.meta.baseMonth);
    $('#sfootGen').textContent=D.meta.generated;
    $('#sfootSnap').textContent=D.snap.all.d.slice(5).replace('-','.');
    var M=D.meta.series12, s=D.region, T=totals();
    var valid=[]; s.p.forEach(function(v,i){ if(v!=null) valid.push(i); });
    var last=valid[valid.length-1];
    var cur=s.p[last], chg=seriesChg(s.p);
    $('#heroTile').innerHTML='<div class="hrow"><span class="hk">서울·수도권 매매 실거래가 중위</span><span class="hmeta">거래량 가중 · 22개 지역</span></div>'+
      '<div class="hv num">'+eokNum(cur)+'<small>억</small></div>'+
      '<div class="hrow2"><span id="heroDelta" class="hd num'+(chg==null?'':(chg>0?' up':chg<0?' down':''))+'">'+(chg==null?'전월 대비 —':'전월 대비 '+fmtSigned(chg,1))+'</span><span class="hsub" id="heroSub">'+ym(M[last])+' 기준 · 거래량 '+(s.n[last]||0).toLocaleString()+'건</span></div>'+
      '<div class="hchart" id="heroChart">'+comboChart({p:s.p, n:s.n, last:last}, M, {label:'서울·수도권 매매 실거래가 중위 추이', up:'--hero-up', down:'--hero-down', bar:'--hero-bar', grid:'--hero-grid', ring:'--hero-dot-ring'})+'</div>'+
      '<div class="clegend"><span><i class="cl-line"></i>실거래가 중위</span><span><i class="cl-bar"></i>거래량</span></div>'+
      '<div class="bxl num"><span>'+ym(M[0]).slice(2)+'</span><span>'+ym(M[Math.floor(M.length/2)]).slice(2)+'</span><span>'+ym(M[M.length-1]).slice(2)+'</span></div>';
    $('#statTiles').innerHTML=
      '<div class="tile stat up"><div class="sk">상승 신호</div><div class="sv num">'+T.sigUp+'<small>개 지역</small></div><div class="sd">거래량 이력 상위 20%</div><div class="sd2">'+T.upNames.join(' · ')+'</div></div>'+
      '<div class="tile stat down"><div class="sk">하락 신호</div><div class="sv num">'+T.sigDn+'<small>개 지역</small></div><div class="sd">거래량 이력 하위 20%</div><div class="sd2">'+T.dnNames.join(' · ')+'</div></div>';
    var chs=D.meta.changes||[];
    $('#chgmeta').textContent='Top '+chs.length;
    $('#chglist').innerHTML=chs.map(function(c){
      var x=changeInfo(c);
      var dtxt=x.pct==null?'':(x.unitP?((x.pct>0?'+':'')+x.pct+'%p'):fmtSigned(x.pct,1));
      var cls=x.pct==null?'':(x.pct>=0?'up':'down');
      var jump=c.id?('cx:'+c.id):('gu:'+c.gu);
      return '<li><button type="button" class="chgrow" data-jump="'+jump+'"><span class="ctag'+(x.v?' v':'')+'">'+x.tag+'</span><span class="cbody"><span class="ct">'+x.title+'</span><span class="cv num">'+x.val+'</span></span>'+(dtxt?'<span class="cd num '+cls+'">'+dtxt+'</span>':'')+'</button></li>';
    }).join('');
    $$('#chglist .chgrow').forEach(function(b){ b.addEventListener('click', function(){
      var j=b.dataset.jump;
      if(j.indexOf('cx:')===0){ var cid=j.slice(3); if(CX[cid]){ state.cxGu=CX[cid].gu; state.cxId=cid; state.cxType='M'; state.cxArea='all'; setView('complex'); } }
      else { state.regionGu=j.slice(3); setView('region'); }
    }); });
    var recents=allSale().slice(0,10);
    $('#recentMeta').textContent='매매 '+recents.length+'건 · 최신 '+(recents.length?md(ymd(recents[0][1][0])):'—');
    var rl=$('#recentList');
    rl.innerHTML=recents.map(function(pair){ return recentRowHTML(pair); }).join('');
    rl.scrollTop=0;
  }

  function priceLevel(ch){ if(ch==null) return 'p-na'; if(ch>=3) return 'p-up2'; if(ch>0.5) return 'p-up1'; if(ch<=-3) return 'p-dn2'; if(ch<-0.5) return 'p-dn1'; return 'p-flat'; }
  function renderHeat(){
    var box=$('#heatmap'), mode=state.hmode;
    var maxVol=Math.max.apply(null, D.gu.map(function(g){ return g.vol||0; }));
    box.innerHTML=D.gu.map(function(g){
      var short=shortName(g.name), press=state.regionGu===g.code?'true':'false';
      if(mode==='price'){
        var ch=guChg(g), lv=priceLevel(ch);
        var na=(ch==null||g.suspect);
        var txt=na?'점검':((ch>0?'+':'')+ch.toFixed(1)+'%');
        var tip=g.name+(na?' · 데이터 점검':(' · 실거래가 '+(ch>0?'+':'')+ch.toFixed(1)+'% ('+(g.median/10000).toFixed(1)+'억)'));
        return '<button type="button" class="hcell '+(na?'p-na':lv)+'" data-gu="'+g.code+'" aria-pressed="'+press+'" title="'+tip+'"><span>'+short+'</span><small class="num">'+txt+'</small></button>';
      }
      var ratio=(g.vol||0)/maxVol, l2=ratio>0.55?3:ratio>0.32?2:ratio>0.18?1:0;
      return '<button type="button" class="hcell l'+l2+'" data-gu="'+g.code+'" aria-pressed="'+press+'" title="'+g.name+' · 실거래가 중위 '+(g.median/10000).toFixed(1)+'억 · '+(g.vol||0)+'건"><span>'+short+'</span><small class="num">'+(g.vol||0)+'</small></button>';
    }).join('');
    $$('#heatmap .hcell').forEach(function(b){ b.addEventListener('click', function(){ state.regionGu=b.dataset.gu; $('#regionSel').value=state.regionGu; drawRegion(); renderHeat(); }); });
    var lg=$('#heatLegend');
    if(mode==='price'){
      lg.innerHTML='<span>실거래가 하락(빨강)</span><span class="sw"><i style="background:var(--heat-dn2)"></i><i style="background:var(--heat-dn1)"></i><i style="background:var(--heat-flat)"></i><i style="background:var(--heat-up1)"></i><i style="background:var(--heat-up2)"></i></span><span>상승(파랑)</span>';
    } else {
      lg.innerHTML='<span>적음</span><span class="sw"><i style="background:var(--heat-vol0)"></i><i style="background:var(--heat-vol1)"></i><i style="background:var(--heat-vol2)"></i><i style="background:var(--heat-vol3)"></i></span><span>많음</span>';
    }
  }

  function sigClass(s){ return s==='상승'?'up':s==='하락'?'down':s==='점검'?'chk':'mid'; }
  function drawRegion(){
    var code=state.regionGu, M=D.meta.series12, p, n, name, sub, sigc, sigd;
    if(code==='ALL'){
      p=D.region.p; n=D.region.n; name='서울·수도권'; sub='22개 지역 거래량 가중 · 월별 실거래가 중위';
      var cnt={'상승':0,'중립':0,'하락':0,'점검':0}; D.gu.forEach(function(g){ cnt[g.sigc]++; });
      sigc=(cnt['중립']>=cnt['상승'] && cnt['중립']>=cnt['하락'])?'중립':(cnt['상승']>cnt['하락']?'상승':'하락');
      sigd='상승 '+cnt['상승']+' · 하락 '+cnt['하락'];
    } else {
      var g=GU[code]; p=g.p12; n=g.vol12; name=g.name; sub='월별 실거래가 중위 · 거래량';
      sigc=g.sigc; var sg=g.sig;
      var uu=(sg.vol==='상승'?1:0)+(sg.newHigh==='상승'?1:0)+(sg.up==='상승'?1:0)+(sg.cancel==='상승'?1:0);
      var dd=(sg.vol==='하락'?1:0)+(sg.newHigh==='하락'?1:0)+(sg.up==='하락'?1:0)+(sg.cancel==='하락'?1:0);
      sigd=g.suspect?'이상치 점검':('상승 '+uu+' · 하락 '+dd);
    }
    var valid=[]; p.forEach(function(v,i){ if(v!=null) valid.push(i); });
    var last=valid[valid.length-1], cur=last!=null?p[last]:null, chg=seriesChg(p);
    var vchg=(last>0 && valid[valid.length-2]===last-1 && n[last-1] && n[last]) ? ((n[last]/n[last-1]-1)*100) : null;
    var K=D.sigKpi, nhv, upd, nht, upt;
    if(code==='ALL'){
      nhv=K.avgNewHigh; upd=K.avgUp; nht=K.nNewHigh+'개 구 평균'; upt=K.nUp+'개 구 평균';
    } else {
      var gg=GU[code]; nhv=gg.newHigh; upd=gg.up;
      nht=nhv==null?'미집계':(gg.suspect?'데이터 점검':('신호 '+(gg.sig.newHigh||'—')));
      upt=upd==null?'미집계':(gg.suspect?'데이터 점검':('신호 '+(gg.sig.up||'—')));
    }
    $('#regName').textContent=name;
    $('#regSub').textContent=sub;
    $('#regKpi').innerHTML=
      '<div class="rk"><span class="k">매매 중위가</span><b class="num">'+(cur==null?'점검':fmtEok(cur))+'</b><span class="d">'+ym(M[last])+'</span></div>'+
      '<div class="rk"><span class="k">전월비</span><b class="num'+(chg==null?'':(chg>0?' up':chg<0?' down':''))+'" id="regDelta">'+(chg==null?'—':(chg>0?'+':'')+chg.toFixed(1)+'%')+'</b><span class="d">'+(code==='ALL'?'거래량 가중 중위가':'매매 중위가 기준')+'</span></div>'+
      '<div class="rk"><span class="k">거래량</span><b class="num" id="regVol">'+(n[last]!=null?n[last].toLocaleString():'—')+'<small>건</small></b><span class="d">'+(vchg==null?'':('전월 '+(vchg>0?'+':'')+vchg.toFixed(1)+'%'))+'</span></div>'+
      '<div class="rk"><span class="k">신호</span><span class="sigb '+sigClass(sigc)+'" id="regSignal">'+sigc+'</span><span class="d">'+sigd+'</span></div>'+
      '<div class="rk"><span class="k">신고가 비중</span><b class="num" id="regNewHigh">'+(nhv==null?'—':fmtPct(nhv,1))+'</b><span class="d">'+nht+'</span></div>'+
      '<div class="rk"><span class="k">상승거래 비중</span><b class="num" id="regUp">'+(upd==null?'—':fmtPct(upd,1))+'</b><span class="d">'+upt+'</span></div>';
    $('#regChart').innerHTML=comboChart({p:p, n:n, last:last}, M, {label:name+' 매매 실거래가 중위 추이', up:'--up', down:'--down', bar:'--bar-soft', grid:'--line', ring:'--panel'});
    $('#regLegend').innerHTML='<span><i class="cl-line"></i>실거래가 중위</span><span><i class="cl-bar"></i>거래량</span>';
    drawAsk();
  }

  function m1Chg(cur, m1){
    if(cur==null || m1==null || !(m1>0)) return {txt:'(한달전 대기)', cls:''};
    var r=Math.round((cur/m1-1)*100*10)/10;
    if(r===0) return {txt:'(0.0%)', cls:''};
    if(r>0) return {txt:'('+r.toFixed(1)+'%)', cls:' up'};
    return {txt:'(△'+Math.abs(r).toFixed(1)+'%)', cls:' down'};
  }

  function drawAsk(){
    var code=state.regionGu, L=D.meta.listing;
    var A = code==='ALL' ? D.ask.all : D.ask.gu[code];
    var nm = code==='ALL' ? '서울·수도권' : GU[code].name;
    var box=$('#askBody');
    $('#askMeta').textContent = nm+' · '+L.weeks+' / '+L.need+'주차';
    if(!A || !A.n){
      box.className='is-empty';
      box.innerHTML='<div class="empty">호가 미수집</div>';
      return;
    }
    box.className='';
    var hasGap=A.gap!=null;
    var gapTxt=hasGap?((A.gap>0?'+':'')+A.gap.toFixed(1)+'%'):'—';
    var pos=hasGap?(A.gap>0?'호가 상단':(A.gap<0?'호가 하단':'호가 보합')):'실거래 없음';
    var sc=m1Chg(A.saleN, A.m1SaleListings), jc=m1Chg(A.jeonseN, A.m1JeonseListings);
    var kpi='<div class="askkpi">'+
      '<div class="ak ak-lst"><span class="k">매매 매물수</span>'+
        '<div class="al"><b class="num" id="askSale">'+(A.saleN||0).toLocaleString()+'<small>건</small></b><em class="pchg'+sc.cls+'" id="askSaleChg">'+sc.txt+'</em></div>'+
        '<div class="al jl"><span class="al-k">전세</span><b class="num" id="askJeonse">'+(A.jeonseN||0).toLocaleString()+'<small>건</small></b><em class="pchg'+jc.cls+'" id="askJeonseChg">'+jc.txt+'</em></div>'+
      '</div>'+
      '<div class="ak"><span class="k">실거래 vs 호가 괴리</span><b class="num" id="askGap">'+gapTxt+'</b><span class="d">'+pos+' · '+A.n+'개 평형</span></div>'+
      '<div class="ak"><span class="k">수집 주차</span><b class="num" id="askWeek">'+L.weeks+' / '+L.need+'주차</b><span class="d">'+A.d.replace(/-/g,'.')+' 수집</span></div>'+
    '</div>';
    var legItems=[];
    if(A.saleMed!=null) legItems.push('<span><i class="l-line"></i>실거래가 중위</span>');
    legItems.push('<span><i class="l-dot"></i>호가 범위/중앙</span>','<span><i class="l-bar"></i>매매 매물수</span>','<span><i class="l-bar j"></i>전세 매물수</span>');
    var leg='<div class="askleg">'+legItems.join('')+'</div>';
    box.innerHTML=kpi+leg+'<div class="chartbox askchart" id="askChart">'+askChart(A, L, nm)+'</div>';
  }

  function askChart(A, L, nm){
    var W=620, H=300;
    var xL=40, xR=520, slotW=(xR-xL)/4;
    var pTop=22, pBot=158, bBase=268, bMaxH=76;
    var cX=function(i){ return xL+(i+0.5)*slotW; };
    var dom=[A.lo, A.hi, A.askMed]; if(A.saleMed!=null) dom.push(A.saleMed);
    var lo=Math.min.apply(null, dom), hi=Math.max.apply(null, dom);
    var pad=Math.max((hi-lo)*0.08, 1000), mn=lo-pad, mx=hi+pad;
    var Yp=function(v){ return pBot-(v-mn)*(pBot-pTop)/(mx-mn); };
    var gapT=A.gap!=null?((A.gap>0?'+':'')+A.gap.toFixed(1)+'%'):'—';
    var s='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+nm+' 주차별 호가·실거래가·매물수 비교">';
    var rawStep=(mx-mn)/5, pw=Math.pow(10,Math.floor(Math.log(rawStep)/Math.LN10)), fw=rawStep/pw;
    var nfw=fw<=1?1:fw<=2?2:fw<=2.5?2.5:fw<=5?5:10, tickStep=nfw*pw;
    for(var gv=Math.ceil(mn/tickStep)*tickStep; gv<=mx+1; gv+=tickStep){
      var gy=Yp(gv);
      s+='<line x1="'+xL+'" x2="'+xR+'" y1="'+gy.toFixed(1)+'" y2="'+gy.toFixed(1)+'" stroke="var(--line)" stroke-dasharray="3 4"/><text x="'+(xL-5)+'" y="'+(gy+3).toFixed(1)+'" text-anchor="end">'+(gv/10000).toFixed(1)+'억</text>';
    }
    if(A.saleMed!=null){
      var ys=Yp(A.saleMed);
      s+='<line x1="'+xL+'" x2="'+xR+'" y1="'+ys.toFixed(1)+'" y2="'+ys.toFixed(1)+'" stroke="var(--ink)" stroke-width="1.6" stroke-dasharray="6 4"/>';
      s+='<text x="'+(xR+8)+'" y="'+(ys-1).toFixed(1)+'" style="fill:var(--ink);font-weight:700">실거래가 중위</text>';
      s+='<text x="'+(xR+8)+'" y="'+(ys+11).toFixed(1)+'" style="fill:var(--ink);font-weight:800">'+fmtEok(A.saleMed)+'</text>';
    }
    var curIdx=L.weeks-1;
    for(var wi=0; wi<L.need; wi++){
      var cx=cX(wi);
      if(wi===curIdx){
        var yHi=Yp(A.hi), yLo=Yp(A.lo), yMed=Yp(A.askMed);
        s+='<line x1="'+cx.toFixed(1)+'" x2="'+cx.toFixed(1)+'" y1="'+yHi.toFixed(1)+'" y2="'+yLo.toFixed(1)+'" stroke="var(--up)" stroke-width="2.4" stroke-linecap="round"><title>'+(wi+1)+'주차 '+A.d.replace(/-/g,'.')+' 호가 범위 '+fmtEok(A.lo)+' ~ '+fmtEok(A.hi)+' · 중앙 '+fmtEok(A.askMed)+'</title></line>';
        s+='<line x1="'+(cx-7).toFixed(1)+'" x2="'+(cx+7).toFixed(1)+'" y1="'+yHi.toFixed(1)+'" y2="'+yHi.toFixed(1)+'" stroke="var(--up)" stroke-width="2.4" stroke-linecap="round"/>';
        s+='<line x1="'+(cx-7).toFixed(1)+'" x2="'+(cx+7).toFixed(1)+'" y1="'+yLo.toFixed(1)+'" y2="'+yLo.toFixed(1)+'" stroke="var(--up)" stroke-width="2.4" stroke-linecap="round"/>';
        s+='<circle cx="'+cx.toFixed(1)+'" cy="'+yMed.toFixed(1)+'" r="5" fill="var(--up)" stroke="var(--panel)" stroke-width="1.6"><title>'+(wi+1)+'주차 호가 중앙 '+fmtEok(A.askMed)+(A.saleMed!=null?' / 실거래가 중위 '+fmtEok(A.saleMed)+' / 괴리 '+gapT:'')+'</title></circle>';
        var askLbl='호가 '+fmtEok(A.askMed);
        s+='<rect x="'+(cx+9).toFixed(1)+'" y="'+(yMed-8).toFixed(1)+'" width="'+(askLbl.length*8.4+6).toFixed(1)+'" height="14" rx="3" fill="var(--panel)"/>';
        s+='<text x="'+(cx+12).toFixed(1)+'" y="'+(yMed+3).toFixed(1)+'" style="fill:var(--up);font-weight:800">'+askLbl+'</text>';
        var vmax=Math.max(A.saleN||0, A.jeonseN||0)||1;
        var h1=Math.max(3, (A.saleN||0)/vmax*bMaxH), h2=Math.max(3, (A.jeonseN||0)/vmax*bMaxH);
        var bw=18;
        s+='<rect x="'+(cx-3-bw).toFixed(1)+'" y="'+(bBase-h1).toFixed(1)+'" width="'+bw+'" height="'+h1.toFixed(1)+'" rx="3" fill="var(--accent)"><title>'+(wi+1)+'주차 매매 매물수 '+(A.saleN||0).toLocaleString()+'건 '+m1Chg(A.saleN,A.m1SaleListings).txt+'</title></rect>';
        s+='<rect x="'+(cx+3).toFixed(1)+'" y="'+(bBase-h2).toFixed(1)+'" width="'+bw+'" height="'+h2.toFixed(1)+'" rx="3" fill="var(--bar-soft)"><title>'+(wi+1)+'주차 전세 매물수 '+(A.jeonseN||0).toLocaleString()+'건 '+m1Chg(A.jeonseN,A.m1JeonseListings).txt+'</title></rect>';
        s+='<text x="'+(cx-3-bw/2).toFixed(1)+'" y="'+(bBase-h1-4).toFixed(1)+'" text-anchor="middle">'+(A.saleN||0).toLocaleString()+'</text>';
        s+='<text x="'+(cx+3+bw/2).toFixed(1)+'" y="'+(bBase-h2-4).toFixed(1)+'" text-anchor="middle">'+(A.jeonseN||0).toLocaleString()+'</text>';
      } else {
        s+='<rect x="'+(cx-slotW*0.34).toFixed(1)+'" y="'+(pTop+6)+'" width="'+(slotW*0.68).toFixed(1)+'" height="'+(pBot-pTop-12)+'" rx="8" fill="none" stroke="var(--line-strong)" stroke-width="1.2" stroke-dasharray="4 4"/>';
        s+='<text x="'+cx.toFixed(1)+'" y="'+((pTop+pBot)/2+3).toFixed(1)+'" text-anchor="middle">적재 예정</text>';
        s+='<rect x="'+(cx-slotW*0.28).toFixed(1)+'" y="'+(bBase-bMaxH+8)+'" width="'+(slotW*0.56).toFixed(1)+'" height="'+(bMaxH-8)+'" rx="8" fill="none" stroke="var(--line-strong)" stroke-width="1.2" stroke-dasharray="4 4"/>';
        s+='<text x="'+cx.toFixed(1)+'" y="'+(bBase-bMaxH/2+2).toFixed(1)+'" text-anchor="middle">적재 예정</text>';
      }
      s+='<text x="'+cx.toFixed(1)+'" y="'+(bBase+16)+'" text-anchor="middle" style="font-weight:800">'+(wi+1)+'주차</text>';
    }
    s+='<text x="4" y="'+(bBase+16)+'" style="font-weight:700">매물수(건)</text>';
    s+='<text x="'+cX(0).toFixed(1)+'" y="'+(bBase+28)+'" text-anchor="middle">'+A.d.slice(5).replace('-','.')+'</text>';
    s+='</svg>';
    return s;
  }

  function regionSorted(){
    var arr=D.gu.slice(), k=state.rSort, dir=state.rDir;
    var rank={'상승':4,'중립':3,'하락':2,'점검':1};
    function val(g){
      if(k==='name') return g.name; if(k==='median') return g.suspect?null:g.median; if(k==='chg') return guChg(g);
      if(k==='vol') return g.vol; if(k==='sale') return g.snap?g.snap.sale:null; if(k==='sig') return rank[g.sigc]||0;
      return 0;
    }
    arr.sort(function(a,b){
      if(k==='name') return dir*a.name.localeCompare(b.name);
      var va=val(a), vb=val(b);
      if(va==null && vb==null) return 0; if(va==null) return 1; if(vb==null) return -1;
      if(va===vb) return 0; return (va-vb)*dir;
    });
    return arr;
  }
  function renderRegionTable(){
    var arr=regionSorted();
    $('#regTableMeta').textContent='기준 '+ym(D.meta.baseMonth);
    $('#regionTbody').innerHTML=arr.map(function(g){
      var ch=guChg(g), sg=g.snap;
      var medCell=g.suspect?'<span class="muted">점검</span>':fmtEok(g.median);
      var chgCell=(g.suspect||ch==null)?'<span class="muted">—</span>':'<span class="'+(ch>0?'up':ch<0?'down':'')+'">'+fmtSigned(ch,1)+'</span>';
      var saleCell=sg?(sg.sale.toLocaleString()+'/'+sg.jeonse.toLocaleString()):'<span class="muted">미수집</span>';
      var cls=g.sigc==='상승'?'up':g.sigc==='하락'?'down':g.sigc==='점검'?'chk':'mid';
      return '<tr data-gu="'+g.code+'"><td><b>'+g.name+'</b></td><td class="n">'+medCell+'</td><td class="n">'+chgCell+'</td><td class="n">'+(g.vol||0).toLocaleString()+'</td><td class="n">'+saleCell+'</td><td><span class="sigb '+cls+'">'+g.sigc+'</span></td></tr>';
    }).join('');
    $$('#regionTable thead th').forEach(function(th){ var k=th.dataset.k; th.classList.toggle('on', k===state.rSort); th.classList.toggle('asc', k===state.rSort && state.rDir===1); th.setAttribute('aria-sort', k===state.rSort ? (state.rDir===1?'ascending':'descending') : 'none'); });
    $$('#regionTbody tr').forEach(function(tr){ tr.addEventListener('click', function(){ state.regionGu=tr.dataset.gu; $('#regionSel').value=state.regionGu; renderHeat(); drawRegion(); window.scrollTo({top:0, behavior:'smooth'}); }); });
  }
  function renderRegion(){
    var sel=$('#regionSel');
    if(!sel.dataset.ready){
      sel.innerHTML='<option value="ALL">서울·수도권</option>'+D.gu.map(function(g){ return '<option value="'+g.code+'">'+g.name+'</option>'; }).join('');
      sel.dataset.ready='1';
      sel.onchange=function(){ state.regionGu=sel.value; drawRegion(); renderHeat(); };
    }
    sel.value=state.regionGu;
    renderHeat();
    drawRegion();
    renderRegionTable();
  }

  function renderCxListing(c){
    var s=D.snap.byCx[c.id];
    var body=$('#cxListBody');
    if(!s){
      $('#cxListMeta').textContent='미수집';
      body.innerHTML='<div class="empty">호가 · 매물수 집계 중</div>';
      return;
    }
    $('#cxListMeta').textContent=s.d.replace(/-/g,'.')+' 수집';
    var ranges=s.ranges.filter(function(rg){
      if(state.cxArea==='all') return true;
      if(state.cxArea==='기타') return !(rg[0]==='59㎡대'||rg[0]==='74㎡대'||rg[0]==='84㎡대');
      return rg[0]===state.cxArea+'㎡대';
    });
    var html='<div class="lsttop"><div><span>매매 매물</span><b class="num">'+(s.sale!=null?s.sale.toLocaleString():'—')+'<small>건</small></b></div><div><span>전세 매물</span><b class="num">'+(s.jeonse!=null?s.jeonse.toLocaleString():'—')+'<small>건</small></b></div></div><ul class="ranges">';
    if(!ranges.length) html+='<li class="empty" style="display:block">해당 평형 호가 집계 중</li>';
    ranges.forEach(function(rg){
      var lab=rg[0], lo=rg[1], hi=rg[2];
      var key=lab.replace('㎡대','');
      var m=s.med?s.med[key]:null;
      var devHtml;
      if(m){
        var mid=(lo+hi)/2, dev=(mid/m-1)*100;
        devHtml='<span class="rd '+(dev>0?'up':dev<0?'down':'')+' num"><small>실거래 대비</small>'+(dev>0?'+':'')+dev.toFixed(1)+'%</span>';
      } else devHtml='<span class="rd na">집계 중</span>';
      html+='<li><span class="rl">'+lab+'</span><span class="rr num">'+fmtEok(lo)+' ~ '+fmtEok(hi)+'</span>'+devHtml+'</li>';
    });
    html+='</ul>';
    body.innerHTML=html;
  }

  function areaChart(y, labels, aria, fmt, pref){
    var W=620, H=210, p={l:44, r:12, t:14, b:24};
    var ys=y.filter(function(v){ return v!=null; });
    if(ys.length<2) return '<div class="empty">표시할 데이터가 부족합니다</div>';
    var mx=Math.max.apply(null, ys)*1.1, n=y.length;
    var X=function(i){ return p.l+(n<=1?0:i*(W-p.l-p.r)/(n-1)); };
    var Y=function(v){ return H-p.b-v*(H-p.t-p.b)/mx; };
    var pts=[];
    y.forEach(function(v,i){ if(v!=null) pts.push([X(i), Y(v), i]); });
    var path='';
    pts.forEach(function(pt,k){
      if(k===0) path+='M'+pt[0].toFixed(1)+' '+pt[1].toFixed(1);
      else { var pv=pts[k-1]; var cxm=(pv[0]+pt[0])/2; path+='C'+cxm.toFixed(1)+' '+pv[1].toFixed(1)+','+cxm.toFixed(1)+' '+pt[1].toFixed(1)+','+pt[0].toFixed(1)+' '+pt[1].toFixed(1); }
    });
    var area=path+'L'+pts[pts.length-1][0].toFixed(1)+' '+(H-p.b)+'L'+pts[0][0].toFixed(1)+' '+(H-p.b)+'Z';
    var s='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+aria+'">';
    for(var k=0;k<=3;k++){ var v=mx*k/3, yy=Y(v); s+='<line x1="'+p.l+'" x2="'+(W-p.r)+'" y1="'+yy.toFixed(1)+'" y2="'+yy.toFixed(1)+'" stroke="var(--line)" stroke-dasharray="'+(k===0?'0':'3 4')+'"/><text x="'+(p.l-6)+'" y="'+(yy+3).toFixed(1)+'" text-anchor="end">'+(fmt?fmt(v):Math.round(v).toLocaleString())+'</text>'; }
    var step=n>=12?3:2;
    labels.forEach(function(lb,i){ if(i%step===0 || i===n-1){ s+='<text x="'+X(i).toFixed(1)+'" y="'+(H-6)+'" text-anchor="middle">'+lb.slice(2)+'</text>'; } });
    s+='<path d="'+area+'" fill="var(--accent)" opacity=".12"/>';
    s+='<path d="'+path+'" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>';
    pts.forEach(function(pt,k){
      var last=k===pts.length-1;
      var vt=(pref||'')+(fmt?fmt(y[pt[2]]):(y[pt[2]].toLocaleString()+'건'));
      s+='<circle cx="'+pt[0].toFixed(1)+'" cy="'+pt[1].toFixed(1)+'" r="'+(last?5:3)+'" fill="'+(last?'var(--accent)':'var(--panel)')+'" stroke="var(--accent)" stroke-width="2"><title>'+labels[pt[2]]+' '+vt+'</title></circle>';
    });
    s+='</svg>';
    return s;
  }

  function drawCxTrend(){
    var c=CX[state.cxId]; if(!c) return;
    var bucket=state.cxArea;
    var tr=D.trend[c.id] && (D.trend[c.id][bucket] || D.trend[c.id].all);
    if(!tr){ $('#trSub').textContent=''; $('#trVal').textContent='—'; $('#trDelta').textContent=''; $('#trChart').innerHTML='<div class="empty">표시할 추이 데이터가 없습니다</div>'; return; }
    var labels=D.months.map(function(m){ return m.replace('-', '.'); });
    var arr=state.trMode==='price'?tr.p:tr.n;
    var areaLbl=bucket==='all'?'전체 평형':bucket+'㎡대';
    var modeLbl=state.trMode==='price'?'실거래가 중위':'거래량';
    $('#trSub').textContent=c.name+' · '+areaLbl+' · 월별 '+modeLbl;
    var vals=[]; arr.forEach(function(v,i){ if(v!=null) vals.push(i); });
    var last=vals[vals.length-1], cur=last!=null?arr[last]:null, prev=vals.length>1?arr[vals.length-2]:null;
    if(state.trMode==='price'){
      $('#trVal').textContent=cur==null?'—':fmtEok(cur);
      if(cur!=null && prev!=null && last-prev===1){ var dp=(cur/arr[prev]-1)*100; $('#trDelta').innerHTML='<span class="'+(dp>0?'up':dp<0?'down':'')+'">'+fmtSigned(dp,1)+'</span> 전월'; } else $('#trDelta').textContent='';
    } else {
      $('#trVal').textContent=(cur==null?'—':cur.toLocaleString()+'건');
      if(cur!=null && prev!=null && last-prev===1){ var dv=(cur/arr[prev]-1)*100; $('#trDelta').innerHTML='<span class="'+(dv>0?'up':dv<0?'down':'')+'">'+fmtSigned(dv,1)+'</span> 전월'; } else $('#trDelta').textContent='';
    }
    var fmt=state.trMode==='price'?function(v){ return (v/10000).toFixed(1)+'억'; }:null;
    $('#trChart').innerHTML=areaChart(arr, labels, c.name+' 월별 '+modeLbl, fmt, state.trMode==='price'?'실거래가 ':'');
  }

  function drawCxChart(){
    var c=CX[state.cxId]; if(!c) return;
    var type=state.cxType, area=state.cxArea;
    var rows=(D.trd[c.id]||[]).filter(function(r){
      if(r[1]!==type) return false;
      if(type==='M' && r[11]) return false;
      return area==='all' || r[2]===area;
    });
    var areaLbl=area==='all'?'전체 평형':area+'㎡대';
    var medEl=$('#scMed'), subEl=$('#scMedSub');
    medEl.className='num'; subEl.className='num cvsub';
    if(type==='M'){
      var m=median(rows.map(function(r){ return r[5]; }));
      $('#scSub').textContent=c.name+' · '+areaLbl+' · 최근 3개월 매매 '+rows.length+'건';
      medEl.textContent=m==null?'—':fmtEok(m);
      subEl.textContent=m==null?'거래 없음':'중위가';
    } else if(type==='J'){
      var mj=median(rows.map(function(r){ return r[6]; }));
      $('#scSub').textContent=c.name+' · '+areaLbl+' · 최근 3개월 전세 '+rows.length+'건';
      medEl.textContent=mj==null?'—':fmtEok(mj);
      subEl.textContent=mj==null?'거래 없음':'중위 보증금';
    } else {
      var mdep=median(rows.map(function(r){ return r[6]; }));
      var mmol=median(rows.map(function(r){ return r[7]; }));
      $('#scSub').textContent=c.name+' · '+areaLbl+' · 최근 3개월 월세 '+rows.length+'건';
      if(mdep==null){ medEl.textContent='—'; subEl.textContent='거래 없음'; }
      else { medEl.className='num sm'; medEl.textContent='보증금 '+fmtMan(mdep)+' / 월세 '+Math.round(mmol)+'만'; subEl.textContent='중위'; }
    }
    var box=$('#scatter');
    if(rows.length<2){ box.innerHTML='<div class="empty">최근 3개월 '+TYPE[type]+' 체결이 부족합니다</div>'; return; }
    var W=620, H=230, p={l:48, r:12, t:12, b:24};
    var val=function(r){ return type==='M'?r[5]:r[6]; };
    var dates=rows.map(function(r){ return dt(r[0]); });
    var d0=Math.min.apply(null, dates), d1=Math.max.apply(null, dates);
    var ys=rows.map(val);
    var lo=Math.min.apply(null, ys), hi=Math.max.apply(null, ys);
    var pad=Math.max((hi-lo)*0.12, type==='M'?3000:1000), mn=lo-pad, mx=hi+pad;
    var X=function(t){ return p.l+(t-d0)*(W-p.l-p.r)/((d1-d0)||1); };
    var Y=function(v){ return H-p.b-(v-mn)*(H-p.t-p.b)/(mx-mn); };
    var fy=function(v){ return v>=10000?(v/10000).toFixed(1)+'억':Math.round(v).toLocaleString()+'만'; };
    var s='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+TYPE[type]+' 실거래 분포">';
    for(var k=0;k<=3;k++){ var v=mn+(mx-mn)*k/3, yy=Y(v); s+='<line x1="'+p.l+'" x2="'+(W-p.r)+'" y1="'+yy.toFixed(1)+'" y2="'+yy.toFixed(1)+'" stroke="var(--line)" stroke-dasharray="3 4"/><text x="'+(p.l-6)+'" y="'+(yy+3).toFixed(1)+'" text-anchor="end">'+fy(v)+'</text>'; }
    rows.forEach(function(r){
      var x=X(dt(r[0])), y=Y(val(r));
      var tip=ymd(r[0])+' '+(type==='M'?fmtEok(r[5]):type==='J'?fmtEok(r[6]):'보증금 '+fmtMan(r[6])+' / 월세 '+r[7]+'만')+' '+r[4]+'층 '+r[3]+'㎡'+(type==='M'?'':' '+r[10]);
      if(type==='M'){
        s+='<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="'+(r[8]?5.5:4)+'" fill="'+(r[8]?'var(--up)':'var(--accent)')+'" fill-opacity=".85"><title>'+tip+'</title></circle>';
      } else {
        var fresh=r[10]==='신규';
        s+='<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="'+(fresh?4.5:4)+'" fill="'+(fresh?'var(--accent)':'none')+'" stroke="var(--accent)" stroke-width="1.6" fill-opacity=".85"><title>'+tip+'</title></circle>';
      }
    });
    var ds=rows.map(function(r){ return r[0]; }).sort();
    s+='<text x="'+p.l+'" y="'+(H-6)+'">'+md(ymd(ds[0]))+'</text><text x="'+(W-p.r)+'" y="'+(H-6)+'" text-anchor="end">'+md(ymd(ds[ds.length-1]))+'</text></svg>';
    box.innerHTML=s;
  }

  function renderCxTrades(srows){
    var frows=srows.filter(function(r){ return state.cxArea==='all' || r[2]===state.cxArea; });
    var list=frows;
    $('#cxTrMeta').textContent='매매 '+frows.length+'건';
    $('#cxTrList').innerHTML=list.length?list.map(function(r){
      var badges='';
      if(r[8]) badges+='<span class="bdg nh">신고가</span>';
      if(r[9]!=null) badges+='<span class="bdg '+(r[9]>=0?'up':'down')+' num">'+(r[9]>0?'+':'')+r[9].toFixed(1)+'%</span>';
      if(!r[8] && r[9]==null) badges+='<span class="bdg rn">'+r[10]+'</span>';
      return '<li><div class="rrow"><span class="t1"><span class="cn">'+r[2]+'㎡대 '+r[3]+'㎡</span><span class="tchip">'+r[4]+'층</span></span><span class="t2 num">'+ymd(r[0])+'</span><span class="pr num"><b>'+fmtEok(r[5])+'</b><span class="pb">'+badges+'</span></span></div></li>';
    }).join(''):'<li><div class="empty">최근 6개월 매매 체결이 없습니다</div></li>';
    $('#cxTrList').scrollTop=0;
  }

  function renderComplex(){
    var guSel=$('#cxGu');
    guSel.innerHTML=wlGuOptions();
    if(!guSel.dataset.ready){
      guSel.dataset.ready='1';
      guSel.onchange=function(){ state.cxGu=guSel.value; var l=D.complexes.filter(function(c){ return c.gu===state.cxGu; }); state.cxId=l.length?l[0].id:''; state.cxType='M'; state.cxArea='all'; renderComplex(); };
    }
    if(!GU[state.cxGu]) state.cxGu=D.gu[0].code;
    guSel.value=state.cxGu;
    var list=D.complexes.filter(function(c){ return c.gu===state.cxGu; });
    if(!list.some(function(c){ return c.id===state.cxId; })) state.cxId=list.length?list[0].id:'';
    var cidSel=$('#cxSel');
    cidSel.innerHTML=list.map(function(c){ return '<option value="'+c.id+'">'+c.name+'</option>'; }).join('');
    cidSel.value=state.cxId;
    cidSel.onchange=function(){ state.cxId=cidSel.value; state.cxType='M'; state.cxArea='all'; renderComplex(); };
    var c=CX[state.cxId]; if(!c) return;
    var rows=D.trd[c.id]||[];
    var srows=rows.filter(function(r){ return r[1]==='M' && !r[11]; });
    var jrows=rows.filter(function(r){ return r[1]==='J'; });
    var lastSale=srows.length?srows[0]:null;
    var med3=c.p12[11];
    var jeonMed=median(jrows.map(function(r){ return r[6]; }));
    $('#cxName').textContent=c.name; var wb=$('#cxBadge'); if(wb) wb.hidden=!c.pending;
    $('#cxSub').textContent=guNameOf(c.gu)+(c.dong?' '+c.dong:'')+' · 84㎡대 중위 '+(c.med84?c.med84+'억':'—');
    $('#cxMeta').innerHTML='<div><span>최근 매매</span><b class="num">'+(lastSale?fmtEok(lastSale[5]):'—')+'</b></div><div><span>3개월 중위</span><b class="num">'+fmtEok(med3)+'</b></div><div><span>전세 중위</span><b class="num">'+fmtMan(jeonMed)+'</b></div>';
    var yr=parseInt(D.meta.generated.slice(0,4),10);
    var built=c.built||(c.appr?parseInt(c.appr.slice(0,4),10):null);
    var nyr=built?(yr-built+1):null;
    var areas=(c.areas||[]).slice().sort(function(a,b){ return b[1]-a[1]; });
    var top=areas.slice(0,6).sort(function(a,b){ return a[0]-b[0]; });
    var rest=areas.slice(6);
    var mix=top.map(function(a){ return '<span class="mi">'+a[0]+'㎡(<b>'+a[1].toLocaleString()+'</b>)</span>'; }).join(' · ');
    var restSum=rest.reduce(function(s,x){ return s+x[1]; },0);
    if(rest.length) mix+=' · <i>그 외 '+rest.length+'개 평형 '+restSum.toLocaleString()+'세대</i>';
    var sum=areas.reduce(function(s,x){ return s+x[1]; },0);
    var gap=(c.hh!=null && sum)?c.hh-sum:0;
    $('#cxInfo').innerHTML=
      '<div class="full"><span class="lb">총 세대수</span><b class="val num">'+(c.hh!=null?c.hh.toLocaleString()+'세대':'—')+'</b><div class="amix num">'+(mix||'평형별 세대수 정보 없음')+'</div>'+(gap!==0?'<div class="anote num">평형별 합계 '+sum.toLocaleString()+'세대 · 총 세대수와 '+Math.abs(gap).toLocaleString()+'세대 차이</div>':'')+'</div>'+
      '<div><span class="lb">용적률</span><b class="val num">'+(c.far!=null?c.far+'%':'—')+'</b></div>'+
      '<div><span class="lb">준공연도</span><b class="val num">'+(built?built+'년'+(nyr?' <em>('+nyr+'년차)</em>':''):'—')+'</b></div>';
    $$('[data-ctype]').forEach(function(b){ b.setAttribute('aria-pressed', b.dataset.ctype===state.cxType?'true':'false'); });
    $$('[data-tmode]').forEach(function(b){ b.setAttribute('aria-pressed', b.dataset.tmode===state.trMode?'true':'false'); });
    var asel=$('#cxAreaSel');
    if(!asel.dataset.ready){
      asel.innerHTML='<option value="all">전체 평형</option><option value="59">59㎡대</option><option value="74">74㎡대</option><option value="84">84㎡대</option><option value="기타">기타</option>';
      asel.dataset.ready='1';
      asel.onchange=function(){ state.cxArea=asel.value; renderCxArea(); };
    }
    asel.value=state.cxArea;
    renderCxArea();
  }
  function renderCxArea(){
    var c=CX[state.cxId]; if(!c) return;
    renderCxListing(c);
    drawCxTrend();
    drawCxChart();
    var srows=(D.trd6[c.id]||[]).filter(function(r){ return r[1]==='M' && !r[11]; });
    renderCxTrades(srows);
  }

  function sigRank(s){ return ({'상승':4,'중립':3,'하락':2,'점검':1})[s]||0; }
  function sigSorted(){
    var arr=D.gu.filter(function(g){ return state.sigFilter==='all' || g.sigc===state.sigFilter; });
    var k=state.sSort, dir=state.sDir;
    function val(g){
      if(k==='name') return g.name; if(k==='vol') return g.vol; if(k==='median') return g.suspect?null:g.median; if(k==='cancel') return g.cancel;
      if(k==='newHigh') return g.newHigh; if(k==='up') return g.up; if(k==='sig') return sigRank(g.sigc);
      return 0;
    }
    arr.sort(function(a,b){
      if(k==='name') return dir*a.name.localeCompare(b.name);
      var va=val(a), vb=val(b);
      if(va==null && vb==null) return 0; if(va==null) return 1; if(vb==null) return -1;
      if(va===vb) return 0; return (va-vb)*dir;
    });
    return arr;
  }
  function renderSigTable(){
    var arr=sigSorted();
    $('#sigTbody').innerHTML=arr.map(function(g){
      var cls=g.sigc==='상승'?'up':g.sigc==='하락'?'down':g.sigc==='점검'?'chk':'mid';
      var med=g.suspect?'<span class="muted">점검</span>':fmtEok(g.median);
      return '<tr data-gu="'+g.code+'"><td><b>'+g.name+'</b></td><td class="n">'+(g.vol||0).toLocaleString()+'</td><td class="n">'+med+'</td><td class="n">'+fmtPct(g.cancel,1)+'</td><td class="n">'+fmtPct(g.newHigh,1)+'</td><td class="n">'+fmtPct(g.up,1)+'</td><td><span class="sigb '+cls+'">'+g.sigc+'</span></td></tr>';
    }).join('');
    $('#sigCount').textContent=arr.length+'개 구';
    $$('#sigTable thead th').forEach(function(th){ var k=th.dataset.k; th.classList.toggle('on', k===state.sSort); th.classList.toggle('asc', k===state.sSort && state.sDir===1); th.setAttribute('aria-sort', k===state.sSort ? (state.sDir===1?'ascending':'descending') : 'none'); });
    $$('#sigTbody tr').forEach(function(tr){ tr.addEventListener('click', function(){ state.regionGu=tr.dataset.gu; setView('region'); }); });
  }
  function renderJeonse(){
    var cxArr=D.jeonse.filter(function(x){ return !!CX[x.id]; }).sort(function(a,b){ return b.r-a.r; });
    var seen={}; cxArr.forEach(function(x){ seen[x.id]=1; });
    var nc=Object.keys(seen).length;
    $('#jeonseMeta').textContent = state.jMode==='cx' ? (nc+'개 단지 · '+cxArr.length+'개 평형') : (D.jeonseGu.length+'개 지역 · '+nc+'개 단지');
    $('#jeonseSum').textContent = state.jMode==='cx' ? '단지·평형별 전세가율 순' : '지역 평균 전세가율 순';
    $$('[data-jmode]').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.jmode===state.jMode?'true':'false'); });
    var box=$('#jeonseList');
    if(state.jMode==='cx'){
      box.innerHTML=cxArr.map(function(x,i){
        var c=CX[x.id]||{name:x.id};
        return '<li><button type="button" class="jrow" data-cid="'+x.id+'"><span class="jrk num">'+(i+1)+'</span><span class="jt"><b>'+c.name+'</b><small>'+x.area+'㎡대</small></span><span class="jr num">'+Math.round(x.r*100)+'%</span><span class="jd num">매매 '+fmtEok(x.s)+' · 전세 '+fmtEok(x.j)+'</span><span class="jg num">갭 '+fmtEok(x.g)+'</span></button></li>';
      }).join('');
      $$('#jeonseList .jrow').forEach(function(b){ b.addEventListener('click', function(){ var cid=b.dataset.cid; state.cxGu=CX[cid].gu; state.cxId=cid; state.cxType='M'; state.cxArea='all'; setView('complex'); }); });
    } else {
      box.innerHTML=D.jeonseGu.map(function(x,i){
        return '<li><button type="button" class="jrow" data-gu="'+x.code+'"><span class="jrk num">'+(i+1)+'</span><span class="jt"><b>'+x.name+'</b></span><span class="jr num">'+Math.round(x.r*100)+'%</span><span class="jd num">단지 '+x.c+'곳 · 평형 '+x.n+'개</span><span class="jg num">갭 '+fmtEok(x.g)+'</span></button></li>';
      }).join('');
      $$('#jeonseList .jrow').forEach(function(b){ b.addEventListener('click', function(){ state.regionGu=b.dataset.gu; setView('region'); }); });
    }
    box.scrollTop=0;
  }
  function radarRows(mode){
    var out=[];
    Object.keys(D.trd).forEach(function(cid){
      if(!CX[cid]) return;
      D.trd[cid].forEach(function(r){
        if(r[1]!=='M' || r[11]) return;
        if(mode==='nh'){ if(r[8]) out.push([cid, r]); }
        else { if(r[9]!=null && r[9]<0) out.push([cid, r]); }
      });
    });
    if(mode==='nh') out.sort(function(a,b){ return a[1][0]===b[1][0]?0:(a[1][0]<b[1][0]?1:-1); });
    else out.sort(function(a,b){ return a[1][9]===b[1][9] ? (a[1][0]<b[1][0]?-1:1) : (a[1][9]-b[1][9]); });
    return out;
  }
  function renderRadar(){
    var K=D.sigKpi;
    $$('[data-rmode]').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.rmode===state.rMode?'true':'false'); });
    $('#radarSum').innerHTML='<span class="up">신고가 <b>'+K.nhRecent+'</b>건</span><span class="down">하락 <b>'+K.downRecent+'</b>건</span><span>상승 <b>'+K.upRecent+'</b>건</span>';
    var rows=radarRows(state.rMode).slice(0,6);
    $('#radarList').innerHTML=rows.length?rows.map(function(pair){
      var cid=pair[0], r=pair[1], c=CX[cid]||{name:cid};
      var badge;
      if(state.rMode==='nh') badge='<span class="bdg nh">신고가</span>'+(r[9]!=null?'<span class="bdg '+(r[9]>=0?'up':'down')+' num">직전 '+(r[9]>0?'+':'')+r[9].toFixed(1)+'%</span>':'');
      else badge='<span class="bdg down num">'+(r[9]>0?'+':'')+r[9].toFixed(1)+'%</span>';
      return '<li><button type="button" class="rrow" data-cid="'+cid+'"><span class="t1"><span class="cn">'+c.name+'</span><span class="tchip">'+r[2]+'㎡대</span></span><span class="t2 num">'+r[3]+'㎡ · '+r[4]+'층 · '+md(ymd(r[0]))+'</span><span class="pr num"><b>'+fmtEok(r[5])+'</b><span class="pb">'+badge+'</span></span></button></li>';
    }).join(''):'<li><div class="empty">해당 거래가 없습니다</div></li>';
    $$('#radarList .rrow').forEach(function(b){ b.addEventListener('click', function(){ var cid=b.dataset.cid; state.cxGu=CX[cid].gu; state.cxId=cid; state.cxType='M'; state.cxArea='all'; setView('complex'); }); });
  }
  function renderCheck(){
    var K=D.sigKpi, F=D.meta.dataFlags||[], L=D.meta.listing;
    $('#checkMeta').textContent=K.sigDate.replace(/-/g,'.')+' 기준';
    var html='<li class="ck"><span class="cktag">호가 수집</span><div><b>'+K.listingN+' / '+K.listingTotal+'개 단지 · '+L.weeks+' / '+L.need+'주차</b><small>수집일 '+K.snapDays+'일 ('+K.listingFrom.slice(5).replace('-','.')+'~'+K.listingTo.slice(5).replace('-','.')+') · 스냅샷 '+K.snapRows+'건</small></div></li>';
    html+='<li class="ck"><span class="cktag">수집 로그</span><div><b>'+K.logRuns+'회 · 최근 '+K.logLast.replace(/-/g,'.').replace(/:\d\d$/,'')+'</b><small>실행일 '+K.logDates+'일 ('+K.logFrom.slice(5).replace('-','.')+'~'+K.logTo.slice(5).replace('-','.')+') · 최근 '+K.logLastN+'건 · 남은 작업 '+K.logLastLeft+' · 실패 '+K.logFail+'건</small></div></li>';
    F.forEach(function(f){
      var warn=(f.type==='median' || f.type==='volSpike');
      var tag=f.type==='median'?'이상치':(f.type==='volSpike'?'거래량 급증':'수집 제외');
      var title;
      if(f.month && f.value!=null){ title=f.name+' '+ym(f.month)+' 중위가 '+fmtEok(f.value)+' (참조 '+fmtEok(f.ref)+') · '+(f.vol||0).toLocaleString()+'건'; }
      else if(f.month && f.vol!=null){ title=f.name+' '+ym(f.month)+' 거래 '+f.vol.toLocaleString()+'건 (참조 '+f.ref+'건)'; }
      else { title=f.name||f.id||''; }
      html+='<li class="ck'+(warn?' warn':'')+'"><span class="cktag">'+tag+'</span><div><b>'+title+'</b><small>'+f.reason+'</small></div></li>';
    });
    html+='<li class="ck"><span class="cktag">해제 거래</span><div><b>최근 3개월 '+K.cxlRecent+'건 · 전체 '+K.cxlTotal.toLocaleString()+'건</b><small>최근 3개월 매매 '+K.cxlRecentBase+'건 중 해제 '+K.cxlRecent+'건 · 전체 매매 '+K.saleTotal.toLocaleString()+'건 중 해제 '+K.cxlTotal.toLocaleString()+'건</small></div></li>';
    $('#checkList').innerHTML=html;
  }
  function renderSignal(){
    var K=D.sigKpi;
    $('#sigKpi').innerHTML=
      '<div class="kpi"><span class="k">평균 해제비율</span><b class="num">'+(K.avgCancel*100).toFixed(1)+'<small>%</small></b><span class="d">'+K.nCancel+'개 구 · '+K.sigDate.replace(/-/g,'.')+'</span></div>'+
      '<div class="kpi"><span class="k">신고가 비중</span><b class="num">'+(K.avgNewHigh*100).toFixed(1)+'<small>%</small></b><span class="d">'+K.nNewHigh+'개 구 평균</span></div>'+
      '<div class="kpi"><span class="k">상승거래 비중</span><b class="num">'+(K.avgUp*100).toFixed(1)+'<small>%</small></b><span class="d">'+K.nUp+'개 구 평균</span></div>'+
      '<div class="kpi"><span class="k">호가 수집 완료 단지</span><b class="num">'+K.listingN+'<small>/ '+K.listingTotal+'곳</small></b><span class="d">'+K.listingFrom.slice(5).replace('-','.')+' ~ '+K.listingTo.slice(5).replace('-','.')+'</span></div>';
    $('#sigMeta').textContent=K.sigDate.replace(/-/g,'.')+' 기준';
    renderJeonse();
    renderRadar();
    renderSigTable();
    renderCheck();
  }

  $$('[data-hmode]').forEach(function(b){ b.addEventListener('click', function(){ state.hmode=b.dataset.hmode; $$('[data-hmode]').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.hmode===state.hmode?'true':'false'); }); renderHeat(); }); });
  $$('[data-ctype]').forEach(function(b){ b.addEventListener('click', function(){ state.cxType=b.dataset.ctype; $$('[data-ctype]').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.ctype===state.cxType?'true':'false'); }); drawCxChart(); }); });
  $$('[data-tmode]').forEach(function(b){ b.addEventListener('click', function(){ state.trMode=b.dataset.tmode; $$('[data-tmode]').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.tmode===state.trMode?'true':'false'); }); drawCxTrend(); }); });
  $$('[data-sigf]').forEach(function(b){ b.addEventListener('click', function(){ state.sigFilter=b.dataset.sigf; $$('[data-sigf]').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.sigf===state.sigFilter?'true':'false'); }); renderSigTable(); }); });
  $$('[data-jmode]').forEach(function(b){ b.addEventListener('click', function(){ state.jMode=b.dataset.jmode; $$('[data-jmode]').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.jmode===state.jMode?'true':'false'); }); renderJeonse(); }); });
  $$('[data-rmode]').forEach(function(b){ b.addEventListener('click', function(){ state.rMode=b.dataset.rmode; $$('[data-rmode]').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.rmode===state.rMode?'true':'false'); }); renderRadar(); }); });
  $$('#regionTable .sortbtn').forEach(function(b){ b.addEventListener('click', function(){ var k=b.dataset.sort; if(state.rSort===k) state.rDir=-state.rDir; else { state.rSort=k; state.rDir=(k==='name'||k==='sig')?1:-1; } renderRegionTable(); }); });
  $$('#sigTable .sortbtn').forEach(function(b){ b.addEventListener('click', function(){ var k=b.dataset.sort; if(state.sSort===k) state.sDir=-state.sDir; else { state.sSort=k; state.sDir=(k==='name'||k==='sig')?1:-1; } renderSigTable(); }); });

  (function(){
    var rl=$('#recentList'); if(!rl) return;
    rl.addEventListener('pointerdown', function(e){ rDrag.down=true; rDrag.moved=false; rDrag.x=e.clientX; rDrag.y=e.clientY; });
    rl.addEventListener('pointermove', function(e){ if(!rDrag.down) return; if(Math.hypot(e.clientX-rDrag.x, e.clientY-rDrag.y)>8) rDrag.moved=true; });
    rl.addEventListener('pointerup', function(){ if(rDrag.down && rDrag.moved) rBlockUntil=performance.now()+500; rDrag.down=false; });
    rl.addEventListener('pointercancel', function(){ if(rDrag.down) rBlockUntil=performance.now()+500; rDrag.down=false; });
    rl.addEventListener('scroll', function(){ rLastScroll=performance.now(); rBlockUntil=Math.max(rBlockUntil, performance.now()+380); }, {passive:true});
    rl.addEventListener('click', function(e){
      var b=e.target.closest('.rrow'); if(!b) return;
      if(performance.now()<rBlockUntil || performance.now()-rLastScroll<380){ e.preventDefault(); return; }
      var cid=b.dataset.cid; if(!CX[cid]) return;
      state.cxGu=CX[cid].gu; state.cxId=cid; state.cxType='M'; state.cxArea='all'; setView('complex');
    });
  })();


  // ============================================================
  // 모니터링 단지 관리 — 상태 · 시트 UI (상태 4종 + 재시도) (서버 통신은 window.RE_API)
  //   상태 4종: 로딩 중 · 빈 데이터 · 인증/권한 오류 · 네트워크/서버 오류 (+ 재시도 동선)
  // ============================================================
  var wlUi = {confirmId:'', busy:false, filterGu:'', q:'', toastT:0};
  var wlRemote = {ready:false, loading:false, error:null, deleted:[]};

  function escHtml(s){
    return String(s==null?'':s).replace(/[&<>"']/g, function(ch){
      return ch==='&'?'&amp;':ch==='<'?'&lt;':ch==='>'?'&gt;':ch==='"'?'&quot;':'&#39;';
    });
  }
  function wlFmtTs(s){ return s ? String(s).slice(0,16).replace('T',' ').replace(/-/g,'.') : '—'; }
  function guNameOf(code){ return GU[code] ? GU[code].name : (MOCK.guName(code) || ''); }
  function wlAreaLabel(c){ return MOCK.areaLabel(c); }
  function wlGuOptions(){
    var s=D.gu.map(function(g){ return '<option value="'+g.code+'">'+g.name+'</option>'; }).join('');
    var seen={}; D.gu.forEach(function(g){ seen[g.code]=1; });
    D.complexes.forEach(function(c){
      if(seen[c.gu]) return; seen[c.gu]=1;
      s+='<option value="'+c.gu+'">'+escHtml(guNameOf(c.gu))+'</option>';
    });
    return s;
  }
  // 목 모드: localStorage 오버레이(추가·삭제·복구)를 화면 데이터에 반영한다.
  // 실연동: 서버 listComplexes 응답을 wlApplyRemoteList 가 반영하므로 여기서는 커스텀 지역 코드만 등록한다.
  function wlApply(){
    var w = MOCK.read();
    w.customRegions.forEach(function(r){ if(!GU[r.code]) GU[r.code]={code:r.code, name:r.name, custom:true}; });
    if(!CFG.USE_MOCK) return w;
    w.added.forEach(function(a){ if(!GU[a.gu]) GU[a.gu]={code:a.gu, name:a.guName||'', custom:true}; });
    var act = MOCK.activeList(w);
    D.complexes = act;
    CX = {}; act.forEach(function(c){ CX[c.id] = c; });
    if(!CX[state.cxId]){ var f=act[0]; if(f){ state.cxId=f.id; state.cxGu=f.gu; } }
    else state.cxGu=CX[state.cxId].gu;
    return w;
  }
  // 실연동: listComplexes 응답(complexes + deleted)을 D·CX 에 반영한다. 기본 97단지는 로컬 스냅샷의 그래프 데이터를 유지한다.
  function wlApplyRemoteList(data){
    var list = (data && data.complexes) || [];
    var baseMap = {}; MOCK.base().forEach(function(c){ baseMap[c.id] = c; });
    var out = [];
    list.forEach(function(it){
      if(baseMap[it.id]){
        var c = baseMap[it.id];
        if(it.watchAreas) c.watchAreas = it.watchAreas;
        if(it.memo != null) c.memo = it.memo;
        c.pending = false;
        out.push(c);
      } else {
        out.push(MOCK.toComplex(it));
      }
    });
    D.complexes = out;
    CX = {}; out.forEach(function(c){ CX[c.id] = c; });
    if(!CX[state.cxId]){ var f=out[0]; if(f){ state.cxId=f.id; state.cxGu=f.gu; } }
    else state.cxGu=CX[state.cxId].gu;
    wlRemote.deleted = (data && data.deleted) || [];
  }
  function wlDeletedAll(){
    if(CFG.USE_MOCK) return MOCK.deletedList(MOCK.read());
    return wlRemote.deleted.map(function(d){
      return {id:d.id, name:d.name, gu:d.gu, guName:(GU[d.gu] ? GU[d.gu].name : '') || d.guName || '',
              areas:(d.watchAreas ? (d.watchAreas + '㎡') : '—'), deletedAt:d.deletedAt || ''};
    });
  }
  function wlSyncCount(){ var e=$('#wlOpen'); if(e) e.textContent='단지 관리 ('+D.complexes.length+')'; }
  function wlRefreshViews(){
    if(state.view==='complex') renderComplex();
    else if(state.view==='home') renderHome();
    else if(state.view==='signal') renderSignal();
    else if(state.view==='region') renderRegion();
  }

  // ---- 상태 4종 렌더링: 로딩 중 · 빈 데이터 · 인증/권한 오류 · 네트워크/서버 오류(+다시 시도) ----
  function wlStateEl(){
    return {box:$('#wlState'), title:$('#wlStateTitle'), desc:$('#wlStateDesc'), retry:$('#wlRetry'), rows:$('#wlRows'), listN:$('#wlListN')};
  }
  function wlRenderState(){
    var e = wlStateEl(); if(!e.box) return;
    var ready = wlRemote.ready, loading = wlRemote.loading, err = wlRemote.error;
    var empty = ready && D.complexes.length === 0;
    var st = '', cls = 'wlstate', title = '', desc = '', retry = false, hideRows = false;
    if(loading && !ready){
      st='loading'; cls='wlstate loading';
      title='불러오는 중...'; desc='모니터링 단지 목록을 확인하고 있습니다.'; hideRows=true;
    } else if(err && !ready){
      st = (err.kind === 'auth') ? 'auth' : 'error';
      cls = 'wlstate ' + st; title = err.title; desc = err.message; retry = !!err.retry; hideRows = true;
    } else if(err && ready){
      st = (err.kind === 'auth') ? 'auth' : 'error';
      cls = 'wlstate inline ' + st; title = err.title; desc = err.message; retry = !!err.retry;
    } else if(empty && !wlUi.filterGu && !wlUi.q){
      st='empty'; cls='wlstate empty';
      title='모니터링 단지가 없습니다'; desc='아래 단지 추가에서 첫 단지를 등록해 보세요.'; hideRows=true;
    }
    if(!st){
      e.box.hidden = true; e.box.className = 'wlstate'; e.box.removeAttribute('data-state');
      e.rows.hidden = false;
      return;
    }
    e.box.hidden = false; e.box.className = cls; e.box.setAttribute('data-state', st);
    e.title.textContent = title; e.desc.textContent = desc; e.retry.hidden = !retry;
    e.rows.hidden = hideRows;
    if(st === 'empty') e.listN.textContent = '0곳';
    else if(hideRows) e.listN.textContent = '—';
  }

  // 목록 불러오기 — 첫 호출은 로딩 상태를 보여주고, 이후에는 이전 목록을 유지한 채 조용히 갱신한다.
  function wlLoadList(){
    if(wlRemote.loading) return;
    wlRemote.loading = true;
    wlRenderState();
    window.RE_API.listComplexes({includeDeleted:true}).then(function(r){
      wlRemote.loading = false;
      if(r && r.ok && r.data){
        wlRemote.ready = true; wlRemote.error = null;
        if(CFG.USE_MOCK) wlApply(); else wlApplyRemoteList(r.data);
        wlSyncCount(); wlFillAddRegions(); wlFillRegionFilters();
        wlRenderList(); wlRenderDeleted(); wlRenderState();
        wlRefreshViews();
      } else {
        wlRemote.error = window.RE_API.errorInfo((r && r.code) || 'SERVER_ERROR', r && r.error);
        wlRenderList(); wlRenderState();
      }
    });
  }

  // ---- 관리 시트 UI ----
  function wlErr(msg){
    var e=$('#wlErr'); if(!e) return;
    if(!msg){ e.hidden=true; e.textContent=''; return; }
    e.hidden=false; e.textContent=msg;
  }
  function wlToast(txt, kind){
    var t=$('#wlToast'); if(!t) return;
    clearTimeout(wlUi.toastT);
    if(!txt){ t.className='wltoast'; t.textContent=''; return; }
    t.textContent=txt; t.className='wltoast on'+(kind?' '+kind:'');
    if(kind!=='busy'){ wlUi.toastT=setTimeout(function(){ t.className='wltoast'; }, 3600); }
  }
  function wlToggleCustom(){
    var isCustom=$('#wlGu').value==='__custom__';
    var w=$('#wlCustomWrap'); if(w) w.hidden=!isCustom;
  }
  function wlFillAddRegions(){
    var s=$('#wlGu'), cur=s.value;
    var h='<option value="">지역 선택</option>'+D.gu.map(function(g){ return '<option value="'+g.code+'">'+g.name+'</option>'; }).join('');
    var seen={}; D.gu.forEach(function(g){ seen[g.code]=1; });
    D.complexes.forEach(function(c){
      if(seen[c.gu]) return; seen[c.gu]=1;
      h+='<option value="'+c.gu+'">'+escHtml(guNameOf(c.gu))+'</option>';
    });
    h+='<option value="__custom__">기타 직접 입력</option>';
    s.innerHTML=h;
    if(cur && (cur==='__custom__' || seen[cur])) s.value=cur; else s.value='';
    wlToggleCustom();
  }
  function wlFillRegionFilters(){
    var f=$('#wlFGu'), cur=f.value;
    var h='<option value="">전체 지역</option>'+D.gu.map(function(g){ return '<option value="'+g.code+'">'+g.name+'</option>'; }).join('');
    var seen={}; D.gu.forEach(function(g){ seen[g.code]=1; });
    D.complexes.forEach(function(c){
      if(seen[c.gu]) return; seen[c.gu]=1;
      h+='<option value="'+c.gu+'">'+escHtml(guNameOf(c.gu))+'</option>';
    });
    f.innerHTML=h;
    f.value=seen[cur]?cur:'';
    wlUi.filterGu=f.value;
  }
  function wlRenderList(){
    var f=wlUi.filterGu, q=(wlUi.q||'').toLowerCase();
    var rows=D.complexes.filter(function(c){
      if(f && c.gu!==f) return false;
      if(q && c.name.toLowerCase().indexOf(q)<0 && String(c.dong||'').toLowerCase().indexOf(q)<0) return false;
      return true;
    });
    var total=D.complexes.length;
    $('#wlListN').textContent=(f||q) ? (rows.length+' / '+total+'곳') : (total+'곳');
    var box=$('#wlRows');
    if(!rows.length){ box.innerHTML='<li class="wlempty">조건에 맞는 단지가 없습니다</li>'; return; }
    box.innerHTML=rows.map(function(c){
      var wait=!!c.pending, conf=wlUi.confirmId===c.id;
      var mid = conf ? '<span class="wlcq">삭제할까요?</span>' : '<span class="wbadge '+(wait?'wait':'collecting')+'">'+(wait?'수집 대기':'수집 중')+'</span>';
      var act = conf
        ? '<button type="button" class="wlbtn wlok" data-wlact="ok" data-id="'+c.id+'">확인</button><button type="button" class="wlbtn wlcan" data-wlact="no" data-id="'+c.id+'">취소</button>'
        : '<button type="button" class="wlbtn wldel" data-wlact="del" data-id="'+c.id+'">삭제</button>';
      return '<li class="wlrow'+(conf?' confirm':'')+'" data-id="'+c.id+'">'+
        '<div class="wlm"><div class="wlt"><span class="wlreg">'+escHtml(guNameOf(c.gu))+'</span><b class="wln">'+escHtml(c.name)+'</b></div>'+
        '<span class="wla num">'+escHtml(wlAreaLabel(c))+'</span></div>'+
        mid+'<div class="wlact">'+act+'</div></li>';
    }).join('');
  }
  function wlRenderDeleted(){
    var list=wlDeletedAll();
    $('#wlDelN').textContent='('+list.length+')';
    var box=$('#wlDelRows');
    if(!list.length){ box.innerHTML='<li class="wlempty">삭제한 단지가 없습니다</li>'; return; }
    box.innerHTML=list.map(function(d){
      return '<li class="wlrow del" data-id="'+d.id+'">'+
        '<div class="wlm"><div class="wlt"><span class="wlreg">'+escHtml(d.guName)+'</span><b class="wln">'+escHtml(d.name)+'</b></div>'+
        '<span class="wla num">'+escHtml(d.areas)+' · '+wlFmtTs(d.deletedAt)+' 삭제</span></div>'+
        '<div class="wlact"><button type="button" class="wlbtn wlres" data-wlact="res" data-id="'+d.id+'">복구</button></div></li>';
    }).join('');
  }
  function wlResetForm(){
    $('#wlName').value=''; $('#wlDong').value=''; $('#wlAreas').value=''; $('#wlNaver').value=''; $('#wlMemo').value=''; $('#wlGuCustom').value='';
    $('#wlGu').value=''; wlToggleCustom(); wlErr('');
  }
  function wlAfterChange(){
    if(!CFG.USE_MOCK){ wlLoadList(); return; }
    wlApply(); wlSyncCount();
    wlFillAddRegions(); wlFillRegionFilters();
    wlRenderList(); wlRenderDeleted(); wlRenderState();
    wlRefreshViews();
  }
  function wlAddSubmit(ev){
    ev.preventDefault();
    if(wlUi.busy) return;
    var guVal=$('#wlGu').value, name=$('#wlName').value.trim();
    wlErr('');
    if(!guVal){ wlErr('지역을 선택해 주세요.'); return; }
    var custom=(guVal==='__custom__'), guName='';
    if(custom){ guName=$('#wlGuCustom').value.trim(); if(!guName){ wlErr('지역명을 입력해 주세요.'); return; } }
    if(!name){ wlErr('단지명을 입력해 주세요.'); $('#wlName').focus(); return; }
    var w=MOCK.read(), guCode=guVal;
    if(custom){
      var found=null; w.customRegions.forEach(function(r){ if(r.name===guName) found=r; });
      if(!found){
        var mx=0; w.customRegions.forEach(function(r){ var n=parseInt(String(r.code).replace(/[^0-9]/g,''),10); if(n>mx) mx=n; });
        found={code:'U'+MOCK.pad3(mx+1), name:guName};
        w.customRegions.push(found);
      }
      guCode=found.code;
    }
    var dup=false, dupDel=false;
    D.complexes.forEach(function(c){ if(c.gu===guCode && c.name===name) dup=true; });
    wlDeletedAll().forEach(function(d){ if(d.gu===guCode && d.name===name) dupDel=true; });
    if(dup){ wlErr('같은 지역에 같은 단지명이 이미 있습니다.'); return; }
    if(dupDel){ wlErr('삭제한 단지와 같은 이름이 있습니다. 아래 복구 목록에서 복원해 주세요.'); return; }
    wlUi.busy=true; wlToast('저장 중...', 'busy');
    if(custom) MOCK.write(w);
    window.RE_API.addComplex({name:name, gu:guCode, guName:guName, dong:$('#wlDong').value.trim(), watchAreas:$('#wlAreas').value.trim(),
                             naverNo:$('#wlNaver').value.trim(), memo:$('#wlMemo').value.trim()}).then(function(r){
      wlUi.busy=false;
      if(!r.ok){ wlToast('', 'off'); wlErr(r.error||'추가하지 못했습니다.'); return; }
      var nc=r.data.complex;
      wlUi.confirmId='';
      if(CFG.USE_MOCK){ wlApply(); }
      else {
        var ncx = MOCK.toComplex(nc);
        ncx.pending = (nc.status !== 'collecting');
        D.complexes = [ncx].concat(D.complexes.filter(function(c){ return c.id !== ncx.id; }));
        CX[ncx.id] = ncx;
      }
      wlSyncCount();
      state.cxGu=nc.gu; state.cxId=nc.id; state.cxType='M'; state.cxArea='all';
      wlFillAddRegions(); wlFillRegionFilters(); wlRenderList(); wlRenderDeleted(); wlRenderState();
      if(state.view!=='complex') setView('complex'); else renderComplex();
      wlResetForm();
      wlToast(CFG.USE_MOCK ? '저장됨(로컬 데모)' : '저장됨', 'ok');
      if(!CFG.USE_MOCK) wlLoadList();
    });
  }
  function wlRemove(id){
    if(wlUi.busy) return;
    wlUi.busy=true; wlToast('저장 중...', 'busy');
    window.RE_API.removeComplex(id).then(function(r){
      wlUi.busy=false; wlUi.confirmId='';
      if(!r.ok){ wlToast('', 'off'); wlErr(r.error||'삭제하지 못했습니다.'); wlRenderList(); return; }
      wlAfterChange();
      wlToast(CFG.USE_MOCK ? '삭제됨(로컬 데모)' : '삭제됨', 'ok');
    });
  }
  function wlRestore(id){
    if(wlUi.busy) return;
    wlUi.busy=true; wlToast('저장 중...', 'busy');
    window.RE_API.restoreComplex(id).then(function(r){
      wlUi.busy=false;
      if(!r.ok){ wlToast('', 'off'); wlErr(r.error||'복구하지 못했습니다.'); return; }
      wlAfterChange();
      wlToast(CFG.USE_MOCK ? '복구됨(로컬 데모)' : '복구됨', 'ok');
    });
  }
  function wlOpenSheet(){
    wlFillAddRegions(); wlFillRegionFilters(); wlRenderList(); wlRenderDeleted();
    wlErr(''); wlToast('', 'off');
    $('#wlSheet').hidden=false;
    document.body.classList.add('wl-lock');
    try{ $('#wlName').focus({preventScroll:true}); }catch(e){}
    wlLoadList();
  }
  function wlCloseSheet(){
    $('#wlSheet').hidden=true;
    document.body.classList.remove('wl-lock');
    try{ $('#wlOpen').focus({preventScroll:true}); }catch(e){}
  }
  function wlInit(){
    wlSyncCount();
    var modeEl=$('#wlMode');
    if(modeEl) modeEl.textContent = window.RE_API.CONFIG.USE_MOCK ? '로컬 데모 · API 연동 대기' : 'API 연동';
    $('#wlOpen').addEventListener('click', wlOpenSheet);
    $('#wlClose').addEventListener('click', wlCloseSheet);
    $('#wlBack').addEventListener('click', wlCloseSheet);
    document.addEventListener('keydown', function(e){ if(e.key==='Escape' && !$('#wlSheet').hidden) wlCloseSheet(); });
    $('#wlForm').addEventListener('submit', wlAddSubmit);
    $('#wlGu').addEventListener('change', wlToggleCustom);
    $('#wlFGu').addEventListener('change', function(){ wlUi.filterGu=this.value; wlRenderList(); wlRenderState(); });
    $('#wlSearch').addEventListener('input', function(){ wlUi.q=this.value.trim(); wlRenderList(); wlRenderState(); });
    var rt=$('#wlRetry');
    if(rt) rt.addEventListener('click', function(){ wlRemote.error=null; wlRenderState(); wlLoadList(); });
    $('#wlRows').addEventListener('click', function(e){
      var b=e.target.closest('[data-wlact]'); if(!b) return;
      var act=b.dataset.wlact, id=b.dataset.id;
      if(act==='del'){ wlUi.confirmId=id; wlErr(''); wlRenderList(); }
      else if(act==='no'){ wlUi.confirmId=''; wlRenderList(); }
      else if(act==='ok'){ wlRemove(id); }
    });
    $('#wlDelRows').addEventListener('click', function(e){
      var b=e.target.closest('[data-wlact="res"]'); if(!b) return;
      wlRestore(b.dataset.id);
    });
    wlFillAddRegions(); wlFillRegionFilters(); wlRenderList(); wlRenderDeleted();
  }

  if(CFG.WATCHLIST){ wlApply(); wlInit(); if(!CFG.USE_MOCK) wlLoadList(); } // 단지 관리는 4단계에서 연결
  renderHome();
  if(navState.setCur) navState.setCur();
})();
