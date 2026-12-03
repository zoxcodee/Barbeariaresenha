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
