/* Janelas bonitas no lugar do "Essa página diz" do navegador.
   Substitui window.alert e oferece Resenha.dialog({ title, message, kind, confirmText }). */
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent = [
    '.dlg-back{position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.72);backdrop-filter:blur(4px);display:grid;place-items:center;padding:max(12px,env(safe-area-inset-top,0px)) max(12px,env(safe-area-inset-right,0px)) max(12px,env(safe-area-inset-bottom,0px)) max(12px,env(safe-area-inset-left,0px));overflow-y:auto;animation:dlgIn .16s ease-out}',
    '.dlg{margin:auto;width:min(440px,100%);background:var(--surface);border:1px solid var(--line);box-shadow:0 30px 80px rgba(0,0,0,.7);position:relative;overflow:hidden}',
    '.dlg::before{content:"";display:block;height:8px;background:repeating-linear-gradient(-45deg,var(--pole-a) 0 12px,var(--pole-b) 12px 24px);border-bottom:1px solid var(--line)}',
    '.dlg-in{padding:26px 26px 24px;display:grid;gap:12px}',
    '.dlg-ic{width:48px;height:48px;border-radius:50%;border:2px solid var(--bad);color:var(--bad);display:grid;place-items:center;font:800 1.5rem var(--font-display)}',
    '.dlg.ok .dlg-ic{border-color:var(--accent);color:var(--accent)}',
    '.dlg h2{font-size:1.9rem}',
    '.dlg-msg{color:var(--muted);line-height:1.5;white-space:pre-line;overflow-wrap:anywhere}',
    '.dlg-act{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;margin-top:8px}',
    '@media(max-width:480px){.dlg-in{padding:20px 18px}.dlg h2{font-size:1.6rem}.dlg-act .btn{flex:1 1 100%}}',
    '@keyframes dlgIn{from{opacity:0}to{opacity:1}}',
    '@media (prefers-reduced-motion:reduce){.dlg-back{animation:none}}'
  ].join('');
  document.head.appendChild(css);

  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var open = null;

  function dialog(o) {
    o = o || {};
    if (open) open.close();
    return new Promise(function (resolve) {
      var kind = o.kind || 'error', last = document.activeElement;
      var back = document.createElement('div'); back.className = 'dlg-back';
      back.innerHTML = '<div class="dlg ' + (kind === 'ok' ? 'ok' : 'err') + '" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" aria-describedby="dlg-m"><div class="dlg-in">' +
        '<div class="dlg-ic" aria-hidden="true">' + (kind === 'ok' ? '✓' : '!') + '</div>' +
        '<h2 id="dlg-t">' + esc(o.title || (kind === 'ok' ? 'Tudo certo' : 'Algo deu errado')) + '</h2>' +
        '<p class="dlg-msg" id="dlg-m">' + esc(o.message) + '</p>' +
        '<div class="dlg-act">' + (o.cancelText ? '<button type="button" class="btn btn-ghost" data-r="0">' + esc(o.cancelText) + '</button>' : '') +
        '<button type="button" class="btn btn-primary" data-r="1">' + esc(o.confirmText || 'Entendi') + '</button></div></div></div>';
      document.body.appendChild(back);
      var okBtn = back.querySelector('[data-r="1"]'); okBtn.focus();
      function close(v) { document.removeEventListener('keydown', key, true); back.remove(); open = null; if (last && last.focus) try { last.focus(); } catch (e) {} resolve(v); }
      function key(e) { if (e.key === 'Escape') { e.preventDefault(); close(false); } else if (e.key === 'Tab') { var b = back.querySelectorAll('button'); if (!b.length) return; var f = b[0], l = b[b.length - 1]; if (e.shiftKey && document.activeElement === f) { e.preventDefault(); l.focus(); } else if (!e.shiftKey && document.activeElement === l) { e.preventDefault(); f.focus(); } } }
      document.addEventListener('keydown', key, true);
      back.addEventListener('click', function (e) { var b = e.target.closest('[data-r]'); if (b) close(b.dataset.r === '1'); else if (e.target === back) close(false); });
      open = { close: close };
    });
  }
  window.Resenha = window.Resenha || {};
  window.Resenha.dialog = dialog;
  window.alert = function (msg) { dialog({ message: String(msg), kind: 'error' }); };
})();
