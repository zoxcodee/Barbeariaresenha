/* Financeiro: cortes (com o barbeiro que fez) e, só no painel financeiro, saídas. Dados no Supabase (tabela lancamentos). */
(function () {
  'use strict';
  var R = window.Resenha, api = window.bookingApi, esc = R.esc;
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'], WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var keyOf = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var cents = function (n) { return Math.round((Number(n) || 0) * 100); };
  var brl = function (c) { return (c < 0 ? '-' : '') + 'R$ ' + (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var dateBR = function (k) { var p = String(k).split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2]); return WD[d.getDay()] + ', ' + pad(p[2]) + '/' + pad(p[1]); };
  function parseMoney(v) { v = String(v || '').replace(/R\$|\s/g, ''); if (v.indexOf(',') >= 0) v = v.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, ''); var n = Number(v); return isFinite(n) ? Math.round(n * 100) / 100 : NaN; }
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var now = new Date(), S = { y: now.getFullYear(), m: now.getMonth(), rows: [], closed: {}, admin: false, root: null };
  var tt = null;
  function toast(msg) { var t = $('#toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(function () { t.hidden = true; }, 3200); }
  var bname = function (id) { var b = R.barbers.filter(function (x) { return x.id === id; })[0]; return b ? (b.short || b.name) : 'Barbeiro removido'; };
  var inMonth = function (r) { return r.entry_date.slice(0, 7) === S.y + '-' + pad(S.m + 1); };
  /* No painel do barbeiro, "meus cortes" = os que são dele OU que ele lançou (mesmo escolhendo outro barbeiro). Antes, corte lançado para outro sumia da tela de quem lançou. */
  var isMine = function (c) { return !S.only || c.barber_id === S.only || c.mine === true; };
  var who = function (c) { return S.only && c.barber_id !== S.only ? ' <small style="color:var(--muted)">· para ' + esc(bname(c.barber_id)) + '</small>' : ''; };
  var ofKind = function (k) { return S.rows.filter(function (r) { return r.kind === k && inMonth(r); }); };

  async function reload() { try { S.rows = S.email ? await api.barberListCortes(S.email) : await api.listLancamentos(); } catch (e) { R.dialog({ title: 'Não foi possível carregar', message: e.message }); } render(); }

  function render() {
    var el = S.root, cuts = ofKind('corte').filter(isMine), exps = S.admin ? ofKind('saida') : [];
    $('#m-label', el).textContent = MESES[S.m] + ' ' + S.y;
    var inC = cuts.reduce(function (s, c) { return s + cents(c.amount); }, 0), outC = exps.reduce(function (s, c) { return s + cents(c.amount); }, 0), bal = inC - outC;
    var st = function (l, v, n, cls) { return '<div><span class="s-l">' + l + '</span><span class="s-v tnum ' + (cls || '') + '">' + v + '</span><span class="s-n">' + n + '</span></div>'; };
    var nc = cuts.length + ' corte' + (cuts.length === 1 ? '' : 's');
    $('#stats', el).innerHTML = st('Entrou', brl(inC), nc + ' no mês', 'in') + (S.admin ? st('Saiu', brl(outC), exps.length + ' saída' + (exps.length === 1 ? '' : 's')) + st('Saldo do mês', brl(bal), 'entrou menos saiu', bal < 0 ? 'neg' : '') : '') + st('Média por corte', brl(cuts.length ? Math.round(inC / cuts.length) : 0), nc) + (S.only ? (function () { var all = S.rows.filter(function (r) { return r.kind === 'corte' && isMine(r); }); return st('Total geral', brl(all.reduce(function (s, c) { return s + cents(c.amount); }, 0)), all.length + ' corte' + (all.length === 1 ? '' : 's') + ' desde o início'); })() : '');
    var map = {};
    R.barbers.forEach(function (b) { if (b.active) map[b.id] = { id: b.id, name: b.short || b.name, cuts: [], total: 0 }; });
    cuts.forEach(function (c) { var o = map[c.barber_id] || (map[c.barber_id] = { id: c.barber_id, name: bname(c.barber_id), cuts: [], total: 0 }); o.cuts.push(c); o.total += cents(c.amount); });
    var rows = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.cuts.length - a.cuts.length || b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'); }), max = rows.length ? rows[0].cuts.length : 0;
    var del = function (c) { return S.admin || c.mine ? '<button type="button" class="c-x" data-del="' + esc(c.id) + '">Remover</button>' : '<span></span>'; };
    if (S.only) {
      $('#rk-sub', el).textContent = MESES[S.m] + ' ' + S.y + ' · salvos na sua conta, para o dono e para o ranking';
      var sum = function (a) { return a.reduce(function (t, c) { return t + cents(c.amount); }, 0); }, plural = function (n) { return n + ' corte' + (n === 1 ? '' : 's'); };
      var today = keyOf(new Date()), td = S.rows.filter(function (r) { return r.kind === 'corte' && isMine(r) && r.entry_date === today; });
      $('#today', el).innerHTML = '<div class="today"><div class="today-h"><div><span class="s-l">Hoje · ' + dateBR(today) + '</span><b class="today-v tnum">' + brl(sum(td)) + '</b></div><span class="today-n">' + plural(td.length) + ' hoje</span></div>' +
        (td.length ? '<div class="today-g">' + td.map(function (c) { return '<div class="cut-card"><div class="cc-top"><b>' + esc(c.description) + '</b><span class="tnum">' + brl(cents(c.amount)) + '</span></div><div class="cc-by">' + esc(bname(c.barber_id)) + '</div>' + (S.admin || c.mine ? '<div><button type="button" class="c-x" data-del="' + esc(c.id) + '">Remover</button></div>' : '') + '</div>'; }).join('') + '</div>' : '<p class="sum-hint">Nenhum corte hoje ainda. Toque em “Adicionar corte” para lançar o primeiro.</p>') + '</div>';
      var byDay = {}; cuts.forEach(function (c) { (byDay[c.entry_date] = byDay[c.entry_date] || []).push(c); });
      $('#rk', el).innerHTML = cuts.length ? '<div class="list-box">' + Object.keys(byDay).sort().reverse().map(function (d) {
        var a = byDay[d];
        return '<div class="day"><div class="day-h"><b>' + dateBR(d) + '</b><span>' + plural(a.length) + ' · ' + brl(sum(a)) + '</span></div><ul class="cuts">' + a.map(function (c) { return '<li><span class="c-d"></span><span class="c-t">' + esc(c.description) + who(c) + '</span><b class="c-v tnum">' + brl(cents(c.amount)) + '</b>' + del(c) + '</li>'; }).join('') + '</ul></div>';
      }).join('') + '</div>' : '<div class="empty-box">Nenhum corte neste mês.</div>';
      return;
    }
    $('#rk-sub', el).textContent = MESES[S.m] + ' ' + S.y + ' · ordenado por quantidade de cortes';
    $('#rk', el).innerHTML = rows.length ? rows.map(function (r, i) {
      var open = !S.closed[r.id], w = max ? Math.round(r.cuts.length / max * 100) : 0;
      var list = r.cuts.length ? '<ul class="cuts">' + r.cuts.map(function (c) { return '<li><span class="c-d">' + dateBR(c.entry_date) + '</span><span class="c-t">' + esc(c.description) + '</span><b class="c-v tnum">' + brl(cents(c.amount)) + '</b>' + del(c) + '</li>'; }).join('') + '</ul>' : '<p class="sum-hint" style="padding:12px 0">Nenhum corte neste mês.</p>';
      return '<div class="rk-card' + (i === 0 && r.cuts.length ? ' first' : '') + '"><button type="button" class="rk-head" data-rk="' + esc(r.id) + '" aria-expanded="' + open + '"><span class="rk-pos">' + (i + 1) + 'º</span><span class="rk-name">' + esc(r.name) + '</span><span class="rk-total"><b class="tnum">' + brl(r.total) + '</b><span>' + r.cuts.length + ' corte' + (r.cuts.length === 1 ? '' : 's') + '</span></span><span class="rk-track"><i style="width:' + w + '%"></i></span></button>' + (open ? '<div class="rk-body">' + list + '</div>' : '') + '</div>';
    }).join('') : '<div class="empty-box">Nenhum barbeiro cadastrado. O dono cadastra em Configurações → Barbeiros.</div>';
    if (S.admin) {
      $('#ex-sub', el).textContent = exps.length ? exps.length + ' lançamento' + (exps.length === 1 ? '' : 's') : '';
      $('#ex', el).innerHTML = exps.length ? '<div class="list-box"><ul class="cuts">' + exps.map(function (c) { return '<li><span class="c-d">' + dateBR(c.entry_date) + '</span><span class="c-t">' + esc(c.description) + '</span><b class="c-v tnum">' + brl(cents(c.amount)) + '</b>' + del(c) + '</li>'; }).join('') + '</ul></div>' : '<div class="empty-box">Nenhuma saída neste mês.</div>';
    }
  }

  var escH = null;
  function closeModal() { var o = $('#md'); if (o) o.remove(); if (escH) { document.removeEventListener('keydown', escH); escH = null; } }
  function modal(html) {
    closeModal(); var ov = document.createElement('div'); ov.id = 'md'; ov.className = 'md-ov';
    ov.innerHTML = '<div class="md" role="dialog" aria-modal="true">' + html + '</div>';
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) closeModal(); });
    escH = function (e) { if (e.key === 'Escape') closeModal(); }; document.addEventListener('keydown', escH);
    document.body.appendChild(ov); requestAnimationFrame(function () { ov.classList.add('on'); }); return ov;
  }
  function openForm(kind) {
    var cut = kind === 'corte', today = keyOf(new Date()), act = R.barbers.filter(function (b) { return b.active; }), last = '';
    try { last = localStorage.getItem('resenha-last-barber') || ''; } catch (e) {}
    if (S.def) last = S.def;
    var svcs = R.services.filter(function (s) { return s.active; });
    var barber = cut ? '<div class="field"><label for="f-bar">Barbeiro que fez</label><select id="f-bar">' + act.map(function (b) { return '<option value="' + esc(b.id) + '"' + (b.id === last ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('') + '</select></div>' : '';
    var chips = cut ? '<div class="field"><label>Serviço</label><div class="chips">' + svcs.map(function (s, i) { return '<button type="button" class="chip" data-svc="' + i + '" aria-pressed="false">' + esc(s.name) + '</button>'; }).join('') + '</div></div>' : '';
    var ov = modal('<h3>' + (cut ? 'Adicionar corte' : 'Adicionar saída') + '</h3>' + barber + chips +
      '<div class="field"><label for="f-desc">' + (cut ? 'O que foi feito' : 'Descrição da saída') + '</label><input id="f-desc" maxlength="120" placeholder="' + (cut ? 'Ex.: corte + barba' : 'Ex.: produtos, aluguel, luz') + '" autocomplete="off"></div>' +
      '<div class="row2"><div class="field"><label for="f-val">Valor (R$)</label><input id="f-val" inputmode="decimal" placeholder="0,00" autocomplete="off"></div><div class="field"><label for="f-date">Data</label><input id="f-date" type="date" value="' + today + '" max="' + today + '"></div></div>' +
      '<p class="form-err" id="f-err" role="alert"></p><div class="md-bt"><button type="button" class="btn btn-ghost" data-m="cancel">Cancelar</button><button type="button" class="btn btn-primary" data-m="save">Salvar</button></div>');
    ov.addEventListener('click', async function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.dataset.m === 'cancel') return closeModal();
      if (t.dataset.svc !== undefined) { var s = svcs[+t.dataset.svc]; [].forEach.call(ov.querySelectorAll('[data-svc]'), function (x) { x.setAttribute('aria-pressed', x === t); }); $('#f-desc', ov).value = s.name; $('#f-val', ov).value = String(s.price).replace('.', ','); return; }
      if (t.dataset.m !== 'save') return;
      var err = $('#f-err', ov), d = $('#f-desc', ov).value.trim(), v = parseMoney($('#f-val', ov).value), dt = $('#f-date', ov).value, b = cut ? $('#f-bar', ov).value : null;
      err.textContent = '';
      if (cut && !b) { err.textContent = 'Escolha o barbeiro.'; return; }
      if (!d) { err.textContent = cut ? 'Diga o que foi feito.' : 'Descreva a saída.'; return; }
      if (!(v > 0) || v > 100000) { err.textContent = 'Informe um valor maior que zero.'; return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || dt > today) { err.textContent = 'Escolha uma data de hoje ou anterior.'; return; }
      t.disabled = true;
      try {
        var row = { kind: kind, barber_id: b, entry_date: dt, description: d, amount: v };
        if (S.email) await api.barberAddCorte(S.email, row); else await api.addLancamento(row);
        if (cut) try { localStorage.setItem('resenha-last-barber', b); } catch (x) {}
        var p = dt.split('-').map(Number); S.y = p[0]; S.m = p[1] - 1; closeModal(); toast(cut ? (S.only && b !== S.only ? 'Corte adicionado para ' + bname(b) + '.' : 'Corte adicionado.') : 'Saída adicionada.'); reload();
      } catch (x) { t.disabled = false; err.textContent = x.message; }
    });
  }

  R.Fin = {
    /* Histórico (só dono): tudo que entrou, saiu, mudou ou foi removido, direto da auditoria do banco. */
    history: async function (root) {
      var rows = [], filter = '';
      root.innerHTML = '<div class="dash-top"><div><h1>Histórico</h1><p class="sub">Tudo que foi lançado, alterado ou removido no financeiro, com quem fez e quando. Fica guardado no banco, mesmo que o Discord falhe.</p></div></div>' +
        '<div class="actions"><button type="button" class="chip" data-f="" aria-pressed="true">Tudo</button><button type="button" class="chip" data-f="DELETE" aria-pressed="false">Removidos</button><button type="button" class="chip" data-f="UPDATE" aria-pressed="false">Alterados</button><button type="button" class="btn btn-ghost" data-r="1">Atualizar</button></div>' +
        '<section class="sec"><div id="h-list"></div></section>';
      var when = function (t) { try { return new Date(t).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
      var lab = function (r) { var c = r.kind === 'corte'; return r.operacao === 'INSERT' ? (c ? 'Corte lançado' : 'Saída lançada') : r.operacao === 'UPDATE' ? (c ? 'Corte alterado' : 'Saída alterada') : (c ? 'Corte REMOVIDO' : 'Saída REMOVIDA'); };
      function draw() {
        [].forEach.call(root.querySelectorAll('[data-f]'), function (b) { b.setAttribute('aria-pressed', b.dataset.f === filter); });
        var list = rows.filter(function (r) { return !filter || r.operacao === filter; });
        $('#h-list', root).innerHTML = list.length ? '<div class="list-box"><ul class="cuts">' + list.map(function (r) {
          var bad = r.operacao === 'DELETE', sty = bad ? ' style="color:var(--neg)"' : '', val = brl(cents(r.amount));
          if (r.operacao === 'UPDATE' && r.antes_amount != null && cents(r.antes_amount) !== cents(r.amount)) val = brl(cents(r.antes_amount)) + ' → ' + val;
          return '<li><span class="c-d">' + when(r.quando) + '</span><span class="c-t"><b' + sty + '>' + lab(r) + '</b> · ' + esc(r.description || '') + (r.kind === 'corte' ? ' · ' + esc(bname(r.barber_id)) : '') +
            '<br><small style="color:var(--muted)">por ' + esc(r.quem || '—') + (r.entry_date ? ' · ref. ' + dateBR(r.entry_date) : '') + '</small></span><b class="c-v tnum"' + sty + '>' + val + '</b></li>';
        }).join('') + '</ul></div>' : '<div class="empty-box">Nada por aqui.</div>';
      }
      async function load() {
        $('#h-list', root).innerHTML = '<div class="empty-box">Carregando…</div>';
        try { rows = await api.listHistorico(); } catch (e) {
          rows = [];
          R.dialog({ title: 'Não foi possível carregar o histórico', message: /admin_historico|schema cache|does not exist/i.test(e.message) ? 'Falta rodar 20261206000000_financeiro_corrige.sql no SQL Editor do Supabase.' : e.message });
        }
        draw();
      }
      root.addEventListener('click', function (e) {
        var t = e.target.closest('button'); if (!t) return;
        if (t.dataset.f !== undefined) { filter = t.dataset.f; return draw(); }
        if (t.dataset.r) load();
      });
      await load();
    },
    mount: async function (root, opts) {
      S.root = root; S.admin = !!(opts && opts.admin); S.email = (opts && opts.email) || ''; S.def = (opts && opts.barber) || ''; S.only = (opts && opts.only) || '';
      root.innerHTML = '<div class="dash-top"><div><h1>' + (S.only ? 'Meus cortes' : 'Financeiro') + '</h1><p class="sub">' + (S.only ? (opts.name ? 'Olá, ' + esc(opts.name) + '. ' : '') + 'Tudo que você lança fica salvo na sua conta, aparece para o dono e conta no ranking.' : 'Veja quanto entrou' + (S.admin ? ', quanto saiu' : '') + ' e quem está na frente no mês.') + '</p></div>' +
        '<div class="tools"><button type="button" class="month-btn" id="m-btn" aria-haspopup="dialog" aria-expanded="false" aria-label="Escolher o mês"><span id="m-label"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button></div></div>' +
        '<div class="stats" id="stats"></div><div class="actions"><button type="button" class="btn btn-primary btn-lg" data-a="cut">+ Adicionar corte</button>' + (S.admin ? '<button type="button" class="btn btn-ghost btn-lg" data-a="exp">+ Adicionar saída</button>' : '') + '</div>' +
        (S.only ? '<section class="sec"><div id="today"></div></section>' : '') + '<section class="sec"><div class="sec-h"><h2>' + (S.only ? 'Cortes do mês' : 'Ranking de cortes') + '</h2><span id="rk-sub"></span></div><div class="rk" id="rk"></div></section>' +
        (S.admin ? '<section class="sec"><div class="sec-h"><h2>Saídas do mês</h2><span id="ex-sub"></span></div><div id="ex"></div></section>' : '');
      root.addEventListener('click', async function (e) {
        var t = e.target.closest('button'); if (!t || t.closest('#md')) return;
        if (t.id === 'm-btn') return R.monthPicker(t, { y: S.y, m: S.m, max: keyOf(new Date()), onPick: function (y, m) { S.y = y; S.m = m; render(); } });
        if (t.dataset.rk) { S.closed[t.dataset.rk] = !S.closed[t.dataset.rk]; return render(); }
        if (t.dataset.a) return openForm(t.dataset.a === 'cut' ? 'corte' : 'saida');
        if (t.dataset.del) {
          var ok = await R.dialog({ title: 'Remover lançamento?', message: 'Essa ação não pode ser desfeita.', kind: 'error', confirmText: 'Remover', cancelText: 'Cancelar' });
          if (!ok) return;
          try { if (S.email) await api.barberDelCorte(S.email, t.dataset.del); else await api.deleteLancamento(t.dataset.del); toast('Removido.'); reload(); } catch (x) { R.dialog({ title: 'Não foi possível remover', message: x.message }); }
        }
      });
      await reload();
    }
  };
})();
