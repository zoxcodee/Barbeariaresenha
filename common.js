(function () {
  'use strict';
  var DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  var DEF = {
    settings: { brand_name: 'Resenha', brand_sub: 'Barbearia', shop_name: 'Barbearia Resenha', hero_title: 'Corte e barba com hora marcada.', hero_lead: 'Escolha o serviço, o barbeiro e o horário em menos de um minuto. Sem fila e sem esperar resposta no WhatsApp.', address: 'Rua Exemplo, 000\nBairro · Cidade, UF', whatsapp: '(00) 00000-0000', instagram: '', maps_url: '', show_map: false },
    hours: [0, 1, 2, 3, 4, 5, 6].map(function (w) { return { weekday: w, is_open: w !== 0, open_time: '09:00', close_time: w === 6 ? '18:00' : '20:00' }; }),
    services: [
      { id: 'corte', name: 'Corte', desc: 'Tesoura ou máquina, com acabamento na navalha.', mins: 30, price: 55, active: true },
      { id: 'barba', name: 'Barba', desc: 'Toalha quente, navalha e hidratação.', mins: 30, price: 40, active: true },
      { id: 'combo', name: 'Corte + barba', desc: 'O pacote completo, com desconto.', mins: 60, price: 85, active: true },
      { id: 'sobrancelha', name: 'Sobrancelha', desc: 'Design na navalha ou na pinça.', mins: 30, price: 20, active: true },
      { id: 'infantil', name: 'Corte infantil', desc: 'Para crianças até 10 anos.', mins: 30, price: 45, active: true }
    ],
    barbers: [
      { id: 'rafael', name: 'Rafael Menezes', short: 'Rafael', spec: 'Degradê e navalhado', active: true },
      { id: 'diego', name: 'Diego Tavares', short: 'Diego', spec: 'Barba e toalha quente', active: true },
      { id: 'marcos', name: 'Marcos Lima', short: 'Marcos', spec: 'Corte clássico e infantil', active: true }
    ]
  };
  var R = window.Resenha = { settings: {}, hours: [], services: [], barbers: [], days: DAYS };
  function fill(arr, items) { arr.length = 0; items.forEach(function (i) { arr.push(JSON.parse(JSON.stringify(i))); }); }
  function reset() { R.settings = JSON.parse(JSON.stringify(DEF.settings)); fill(R.hours, DEF.hours); fill(R.services, DEF.services); fill(R.barbers, DEF.barbers); }
  reset();

  R.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var toSlot = function (t) { var p = String(t).split(':'); return Number(p[0]) * 2 + Math.floor(Number(p[1]) / 30); };
  R.hoursOf = function (d) {
    var h = R.hours.filter(function (x) { return x.weekday === d.getDay(); })[0];
    return h && h.is_open ? { open: toSlot(h.open_time), close: toSlot(h.close_time) } : null;
  };
  R.nextOpen = function (d) {
    for (var i = 0; i < 14; i++) { var n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i); if (R.hoursOf(n)) return n; }
    return d;
  };
  R.groupedHours = function () {
    var order = [1, 2, 3, 4, 5, 6, 0], groups = [];
    order.forEach(function (w) {
      var h = R.hours.filter(function (x) { return x.weekday === w; })[0] || { is_open: false };
      var text = h.is_open ? h.open_time + ' às ' + h.close_time : 'Fechado', last = groups[groups.length - 1];
      if (last && last.text === text) last.days.push(w); else groups.push({ text: text, days: [w] });
    });
    return groups.map(function (g) {
      var a = DAYS[g.days[0]], b = DAYS[g.days[g.days.length - 1]];
      return { label: g.days.length === 1 ? a : (g.days.length === 2 ? a + ' e ' + b.toLowerCase() : a + ' a ' + b.toLowerCase()), text: g.text };
    });
  };

  R.load = async function (onlyActive) {
    try {
      var c = await window.bookingApi.getConfig();
      R.settings = Object.assign({}, DEF.settings, c.settings || {});
      if (c.hours.length) fill(R.hours, c.hours.map(function (h) { return { weekday: h.weekday, is_open: h.is_open, open_time: String(h.open_time).slice(0, 5), close_time: String(h.close_time).slice(0, 5) }; }));
      var sv = c.services.map(function (s) { return { id: s.id, name: s.name, desc: s.description, mins: s.minutes, price: Number(s.price), active: s.active }; });
      var bs = c.barbers.map(function (b) { return { id: b.id, name: b.name, short: b.short_name, spec: b.specialty, active: b.active }; });
      if (onlyActive) { sv = sv.filter(function (s) { return s.active; }); bs = bs.filter(function (b) { return b.active; }); }
      if (c.services.length) fill(R.services, sv);
      if (c.barbers.length) fill(R.barbers, bs);
      return true;
    } catch (e) { return false; }
  };

  R.applySite = function () {
    var s = R.settings, $ = function (id) { return document.getElementById(id); }, set = function (id, v) { var el = $(id); if (el) el.textContent = v; };
    set('brand-name', s.brand_name); set('brand-sub', s.brand_sub); set('hero-title', s.hero_title); set('hero-lead', s.hero_lead); set('shop-name', s.shop_name);
    document.title = s.shop_name + ' · Agende seu horário';
    var ad = $('shop-address'); if (ad) ad.innerHTML = s.address.split('\n').map(R.esc).join('<br>');
    var digits = String(s.whatsapp).replace(/\D/g, ''), ct = $('shop-contact');
    if (ct) ct.innerHTML = 'WhatsApp ' + (digits.length >= 10 ? '<a href="https://wa.me/55' + digits + '" target="_blank" rel="noopener" class="tnum">' + R.esc(s.whatsapp) + '</a>' : '<span class="tnum">' + R.esc(s.whatsapp) + '</span>') +
      '<br>Dúvidas, pacotes e eventos.' + (/^https?:\/\//.test(s.instagram) ? '<br><a href="' + R.esc(s.instagram) + '" target="_blank" rel="noopener">Instagram</a>' : '');
    var mp = $('shop-map');
    if (mp) {
      var qy = encodeURIComponent(String(s.address).replace(/\n/g, ', ')), link = /^https?:\/\//.test(s.maps_url) ? s.maps_url : 'https://www.google.com/maps/search/?api=1&query=' + qy;
      mp.innerHTML = (s.show_map ? '<iframe title="Mapa da barbearia" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=' + qy + '&output=embed" style="width:100%;height:320px;border:1px solid var(--line);display:block"></iframe>' : '') +
        '<p style="margin-top:12px"><a class="btn btn-ghost" href="' + R.esc(link) + '" target="_blank" rel="noopener">Como chegar</a></p>';
    }
    var hl = $('hours-list'); if (hl) hl.innerHTML = R.groupedHours().map(function (g) { return '<li><span>' + g.label + '</span><span>' + g.text + '</span></li>'; }).join('');
  };
})();

/* ================= TEMA DE NATAL: neve, pisca-pisca e botão da neve ================= */
(function(){
  if(window.__xmas)return;window.__xmas=1;
  var d=document,RM=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  function store(k,v){try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(e){}return null}
  var snowOn=store('xm_snow')!=='0',cv,cx,W=0,H=0,DPR=1,fl=[],spr=[],raf=0,t0=0;
  function sprite(r){
    var s=Math.ceil(r*2+8),c=d.createElement('canvas');c.width=c.height=Math.ceil(s*DPR);var g=c.getContext('2d');g.scale(DPR,DPR);
    var m=s/2,gr=g.createRadialGradient(m,m,0,m,m,m);
    gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(Math.max(.2,r/m*.9),'rgba(255,255,255,.95)');
    gr.addColorStop(Math.min(.97,r/m+.05),'rgba(150,185,230,.5)');gr.addColorStop(1,'rgba(150,185,230,0)');
    g.fillStyle=gr;g.beginPath();g.arc(m,m,m,0,6.2832);g.fill();return {c:c,s:s}
  }
  function mk(init){
    var k=Math.random(),sz=k<.55?0:k<.85?1:k<.96?2:3,r=[1.2,2,3,4.2][sz];
    return {x:Math.random()*W,y:init?Math.random()*H:-12,sz:sz,r:r,vy:.35+r*.42+Math.random()*.3,ph:Math.random()*6.28,sw:.25+Math.random()*.7,a:.55+Math.random()*.4}
  }
  function size(){
    DPR=Math.min(2,window.devicePixelRatio||1);W=innerWidth;H=innerHeight;
    cv.width=Math.round(W*DPR);cv.height=Math.round(H*DPR);cx.setTransform(DPR,0,0,DPR,0,0);
    spr=[1.2,2,3,4.2].map(sprite);
    var n=Math.round(Math.min(130,Math.max(38,W/13)));while(fl.length<n)fl.push(mk(true));fl.length=n
  }
  function frame(t){
    raf=0;if(!snowOn||d.hidden)return;
    var dt=Math.min(40,t-(t0||t))/16.67;t0=t;
    var wind=Math.sin(t/4200)*.5+Math.sin(t/1700)*.18;
    cx.clearRect(0,0,W,H);
    for(var i=0;i<fl.length;i++){
      var f=fl[i];f.ph+=.012*dt*f.sw*2;
      f.y+=f.vy*dt;f.x+=(Math.sin(f.ph)*f.sw*.5+wind*(.4+f.r*.25))*dt;
      if(f.y>H+10||f.x<-20||f.x>W+20){fl[i]=f=mk(false);if(Math.random()<.5)f.x=Math.random()*W}
      var sp=spr[f.sz];cx.globalAlpha=f.a;cx.drawImage(sp.c,f.x-sp.s/2,f.y-sp.s/2,sp.s,sp.s)
    }
    cx.globalAlpha=1;raf=requestAnimationFrame(frame)
  }
  function snowStart(){if(!raf&&snowOn&&cv){t0=0;raf=requestAnimationFrame(frame)}}
  function snowStop(){if(raf){cancelAnimationFrame(raf);raf=0}if(cx)cx.clearRect(0,0,W,H)}

  var host,COL=['#ff3b4a','#ffd166','#2ee56b','#4db8ff','#ff8a3d','#c77dff'];
  function lights(){
    if(!host)return;
    var old=host.querySelector('.xm-lights');if(old)old.remove();
    if(getComputedStyle(host).position==='static')host.style.position='relative';
    var w=host.clientWidth||innerWidth,step=w<600?36:48,n=Math.ceil(w/step)+1,sag=9,p='M-6 3',h='',i;
    for(i=0;i<n;i++){var x0=i*step-step/2;p+=' Q'+(x0+step/2)+' '+(3+sag*2)+' '+(x0+step)+' 3'}
    for(i=0;i<n;i++){
      var delay=((i*37)%17)/10;
      h+='<i class="xm-b" style="left:'+(i*step)+'px;top:'+(3+sag-2)+'px;--c:'+COL[i%COL.length]+';animation-delay:-'+delay.toFixed(1)+'s;animation-duration:'+(1.4+(i%3)*.35)+'s"></i>'
    }
    var box=d.createElement('div');box.className='xm-lights';box.setAttribute('aria-hidden','true');
    box.innerHTML='<svg width="'+w+'" height="34" viewBox="0 0 '+w+' 34"><path d="'+p+'" fill="none" stroke="#6b5a2a" stroke-width="1.6"/></svg>'+h;
    host.appendChild(box)
  }
  function init(){
    host=d.querySelector('.topbar');lights();
    if(RM)return;
    cv=d.createElement('canvas');cv.className='xm-snow';cv.setAttribute('aria-hidden','true');d.body.appendChild(cv);
    cx=cv.getContext('2d');size();
    var rt;addEventListener('resize',function(){clearTimeout(rt);rt=setTimeout(function(){size();lights()},150)});
    d.addEventListener('visibilitychange',function(){d.hidden?snowStop():snowStart()});
    var b=d.createElement('button');b.type='button';b.className='xm-tg';b.title='Neve';b.setAttribute('aria-label','Ligar ou desligar a neve');b.setAttribute('aria-pressed',snowOn?'true':'false');
    b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M4.2 7l15.6 10M19.8 7L4.2 17M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5"/></svg>';
    b.addEventListener('click',function(){snowOn=!snowOn;store('xm_snow',snowOn?'1':'0');b.setAttribute('aria-pressed',snowOn?'true':'false');snowOn?snowStart():snowStop()});
    d.body.appendChild(b);snowStart()
  }
  if(d.body)init();else d.addEventListener('DOMContentLoaded',init)
})();
