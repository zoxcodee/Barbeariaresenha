/* Calendário bonito: troca <input type="date"> por botão + calendário e oferece Resenha.monthPicker(botão, {y,m,max,onPick}).
   Mês e ano se escolhem clicando (sem setinhas). */
(function () {
  'use strict';
  var MS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'], WS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
  var pad = function (n) { return String(n).padStart(2, '0'); }, key = function (y, m, d) { return y + '-' + pad(m + 1) + '-' + pad(d); };
  var cur = null;
  function close() { if (cur) { cur.pop.remove(); cur.a.setAttribute('aria-expanded', 'false'); cur = null; } }
  function open(a, o) {
    if (cur && cur.a === a) return close();
    close();
    var t = new Date(), maxY = o.max ? +o.max.slice(0, 4) : t.getFullYear() + 1, maxM = o.max ? +o.max.slice(5, 7) - 1 : 11;
    var st = { y: o.y, m: o.m, v: o.mode === 'month' ? 'm' : 'd' }, pop = document.createElement('div'); pop.className = 'cal-pop';
    function draw() {
      var h = '', i;
      if (st.v === 'm') {
        h += '<div class="cal-y">'; for (var y = maxY - 5; y <= maxY; y++) h += '<button type="button" class="cal-c" data-y="' + y + '" aria-selected="' + (y === st.y) + '">' + y + '</button>';
        h += '</div><div class="cal-m">';
        MS.forEach(function (n, k) { h += '<button type="button" class="cal-c" data-mo="' + k + '" aria-selected="' + (st.y === o.y && k === o.m) + '"' + (o.max && st.y === maxY && k > maxM ? ' disabled' : '') + '>' + n.slice(0, 3) + '</button>'; });
        h += '</div>';
      } else {
        h += '<div class="cal-h"><button type="button" class="cal-t" data-v="m">' + MS[st.m] + ' ' + st.y + ' ▾</button></div><div class="cal-g">';
        WS.forEach(function (w) { h += '<span class="cal-w">' + w + '</span>'; });
        var f = new Date(st.y, st.m, 1).getDay(), n = new Date(st.y, st.m + 1, 0).getDate();
        for (i = 0; i < f; i++) h += '<span></span>';
        for (var d = 1; d <= n; d++) { var k = key(st.y, st.m, d), off = (o.max && k > o.max) || (o.min && k < o.min); h += '<button type="button" class="cal-c" data-d="' + k + '" aria-selected="' + (k === o.sel) + '"' + (off ? ' disabled' : '') + '>' + d + '</button>'; }
        h += '</div><div class="cal-f"><button type="button" class="cal-t" data-today="1">Hoje</button></div>';
      }
      pop.innerHTML = h;
    }
    draw(); document.body.appendChild(pop);
    var r = a.getBoundingClientRect(), w = pop.offsetWidth, hh = pop.offsetHeight, top = r.bottom + 6;
    if (top + hh > innerHeight - 8) top = Math.max(8, r.top - hh - 6);
    pop.style.left = Math.min(Math.max(8, r.left), innerWidth - w - 8) + 'px'; pop.style.top = top + 'px';
    a.setAttribute('aria-expanded', 'true');
    pop.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || b.disabled) return; var ds = b.dataset;
      if (ds.y) { st.y = +ds.y; draw(); }
      else if (ds.mo) { if (o.mode === 'month') { o.onPick(st.y, +ds.mo); close(); } else { st.m = +ds.mo; st.v = 'd'; draw(); } }
      else if (ds.v) { st.v = 'm'; draw(); }
      else if (ds.d) { o.onPick(ds.d); close(); }
      else if (ds.today) { var k = key(t.getFullYear(), t.getMonth(), t.getDate()); o.onPick(o.max && k > o.max ? o.max : k); close(); }
    });
    cur = { pop: pop, a: a };
  }
  var R = window.Resenha = window.Resenha || {};
  R.monthPicker = function (a, o) { open(a, Object.assign({ mode: 'month' }, o)); };
  var br = function (v) { var p = String(v || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : 'Escolher data'; };
  function enhance(el) {
    el.dataset.cal = '1';
    var wrap = document.createElement('span'); wrap.className = 'pk'; el.parentNode.insertBefore(wrap, el); wrap.appendChild(el);
    el.classList.add('pk-native'); el.tabIndex = -1; el.setAttribute('aria-hidden', 'true');
    var b = document.createElement('button'); b.type = 'button'; b.className = 'pk-btn'; b.setAttribute('aria-expanded', 'false');
    b.innerHTML = '<span class="pk-t"></span><svg class="pk-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>';
    wrap.appendChild(b);
    var sync = function () { var s = b.querySelector('.pk-t'), v = br(el.value); if (s.textContent !== v) s.textContent = v; };
    b.addEventListener('click', function () {
      var p = (el.value || new Date().toISOString().slice(0, 10)).split('-').map(Number);
      open(b, { mode: 'day', y: p[0], m: p[1] - 1, sel: el.value, min: el.min, max: el.max, onPick: function (k) { el.value = k; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); sync(); } });
    });
    el.addEventListener('change', sync); setInterval(sync, 500); sync();
  }
  function scan() { [].forEach.call(document.querySelectorAll('input[type="date"]:not([data-cal])'), enhance); }
  document.addEventListener('mousedown', function (e) { if (cur && !cur.pop.contains(e.target) && !cur.a.contains(e.target)) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  addEventListener('resize', close);
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true }); scan();
})();
