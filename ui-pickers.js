/* Seletores bonitos (hora e listas) no estilo da barbearia.
   Troca automaticamente <input type="time"> e <select> dos painéis por um botão + janelinha.
   O campo original continua na página (escondido), então o resto do código não muda. */
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent = [
    '.pk{position:relative;display:block;width:100%;min-width:0}',
    '.pk-native{position:absolute!important;opacity:0;pointer-events:none;width:1px;height:1px;left:0;top:0}',
    '.pk-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;font:500 1rem var(--font-mono);color:var(--fg);background:var(--bg);border:1px solid var(--line);padding:11px 12px;border-radius:2px;cursor:pointer;min-height:44px}',
    '.pk-btn:hover:not(:disabled),.pk-btn[aria-expanded="true"]{border-color:var(--accent)}',
    '.pk-btn:disabled{opacity:.4;cursor:not-allowed}',
    '.pk-ic{flex:none;width:16px;height:16px;color:var(--accent)}',
    '.pk-pop{position:fixed;z-index:200;background:var(--surface);border:1px solid var(--accent);box-shadow:0 18px 40px rgba(0,0,0,.65);padding:10px;max-height:min(340px,60vh);overflow:auto;border-radius:2px}',
    '.pk-pop.t{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;width:292px;max-width:calc(100vw - 16px)}',
    '.pk-pop.l{display:grid;gap:4px;min-width:min(200px,calc(100vw - 16px));max-width:calc(100vw - 16px)}',
    '.pk-o{font:500 .9rem var(--font-mono);color:var(--fg);background:var(--bg);border:1px solid var(--line);padding:9px 6px;border-radius:2px;cursor:pointer;text-align:center;min-height:40px}',
    '.pk-pop.l .pk-o{text-align:left;font-family:var(--font-body);font-size:.95rem;padding:10px 12px}',
    '.pk-o:hover{border-color:var(--accent)}',
    '.pk-o[aria-selected="true"]{background:var(--accent);color:var(--accent-fg);border-color:var(--accent);font-weight:700}',
    '.pk-h{grid-column:1/-1;font:500 .68rem var(--font-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:6px 0 0}',
    '.pk-h:first-child{margin-top:0}'
  ].join('');
  document.head.appendChild(css);

  var CLOCK = '<svg class="pk-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  var CHEV = '<svg class="pk-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var cur = null;

  function closePop() {
    if (!cur) return;
    cur.pop.remove(); cur.btn.setAttribute('aria-expanded', 'false'); cur = null;
  }
  function optionsOf(el) {
    if (el.tagName === 'SELECT') return [].map.call(el.options, function (o) { return { v: o.value, l: o.textContent }; });
    var out = []; for (var i = 0; i < 48; i++) { var t = pad(Math.floor(i / 2)) + ':' + (i % 2 ? '30' : '00'); out.push({ v: t, l: t }); }
    return out;
  }
  function labelOf(el) {
    var o = optionsOf(el).filter(function (x) { return x.v === el.value; })[0];
    return o ? o.l : (el.value || 'Escolher');
  }
  function sync(el) {
    var b = el._pkBtn; if (!b) return;
    var txt = b.querySelector('.pk-t'); if (txt.textContent !== labelOf(el)) txt.textContent = labelOf(el);
    if (b.disabled !== el.disabled) b.disabled = el.disabled;
  }
  function openPop(el) {
    var btn = el._pkBtn, isTime = el.type === 'time';
    closePop();
    var pop = document.createElement('div');
    pop.className = 'pk-pop ' + (isTime ? 't' : 'l'); pop.setAttribute('role', 'listbox');
    var html = '';
    optionsOf(el).forEach(function (o, i) {
      if (isTime && i % 12 === 0) html += '<p class="pk-h">' + (i === 0 ? 'Madrugada e manhã' : 'Tarde e noite') + '</p>';
      html += '<button type="button" class="pk-o" role="option" data-v="' + o.v + '" aria-selected="' + (o.v === el.value) + '">' + o.l + '</button>';
    });
    pop.innerHTML = html;
    document.body.appendChild(pop);
    var r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    var top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    var sel = pop.querySelector('[aria-selected="true"]'); if (sel) pop.scrollTop = sel.offsetTop - pop.clientHeight / 2 + sel.offsetHeight / 2;
    btn.setAttribute('aria-expanded', 'true');
    pop.addEventListener('click', function (e) {
      var o = e.target.closest('.pk-o'); if (!o) return;
      el.value = o.dataset.v;
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      sync(el); closePop(); btn.focus();
    });
    cur = { pop: pop, btn: btn };
  }
  function enhance(el) {
    if (el.dataset.pk) return;
    el.dataset.pk = '1';
    var wrap = document.createElement('span'); wrap.className = 'pk';
    el.parentNode.insertBefore(wrap, el); wrap.appendChild(el);
    el.classList.add('pk-native'); el.tabIndex = -1; el.setAttribute('aria-hidden', 'true');
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'pk-btn';
    btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
    var lbl = el.getAttribute('aria-label') || (el.id && document.querySelector('label[for="' + el.id + '"]') ? document.querySelector('label[for="' + el.id + '"]').textContent : '');
    if (lbl) btn.setAttribute('aria-label', lbl);
    btn.innerHTML = '<span class="pk-t"></span>' + (el.type === 'time' ? CLOCK : CHEV);
    wrap.appendChild(btn); el._pkBtn = btn;
    btn.addEventListener('click', function () { if (cur && cur.btn === btn) closePop(); else openPop(el); });
    el.addEventListener('change', function () { sync(el); });
    sync(el);
  }
  function scan() {
    [].forEach.call(document.querySelectorAll('input[type="time"]:not([data-pk]), select:not([data-pk])'), enhance);
  }
  document.addEventListener('mousedown', function (e) { if (cur && !cur.pop.contains(e.target) && !cur.btn.contains(e.target)) closePop(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
  window.addEventListener('resize', closePop);
  window.addEventListener('scroll', function (e) { if (cur && !cur.pop.contains(e.target)) closePop(); }, true);
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(function () { [].forEach.call(document.querySelectorAll('[data-pk]'), sync); }, 400);
  scan();
})();
