(function () {
  'use strict';
  var R = window.Resenha, esc = R.esc;
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var brl = function (n) { return 'R$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var css = document.createElement('style');
  css.textContent = [
    '.rk-bar{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center;justify-content:space-between;margin-bottom:16px}',
    '.rk-month{display:flex;align-items:center;gap:12px}.rk-month b{font:800 1.6rem var(--font-display);text-transform:uppercase;min-width:11ch;text-align:center}@media(max-width:420px){.rk-month b{min-width:0;font-size:1.3rem}.rk-bar{gap:10px}}',
    '.rk-list{display:grid;gap:14px;margin-top:8px}',
    '.rk-card{background:var(--surface);border:1px solid var(--line);border-left:4px solid var(--line)}',
    '.rk-card.p1{border-color:var(--accent);background:linear-gradient(135deg,rgba(212,175,55,.14),var(--surface) 55%)}',
    '.rk-card.p2{border-left-color:#c0c0c0}.rk-card.p3{border-left-color:#b87333}',
    '.rk-card summary{list-style:none;cursor:pointer;padding:18px;display:grid;grid-template-columns:56px minmax(0,1fr) auto;gap:6px 16px;align-items:center}',
    '.rk-card summary::-webkit-details-marker{display:none}',
    '.rk-pos{font:800 2.6rem/1 var(--font-display);color:var(--muted)}.p1 .rk-pos{color:var(--accent)}',
    '.rk-name{font:800 1.5rem/1.1 var(--font-display);text-transform:uppercase}.rk-spec{color:var(--muted);font-size:.9rem}',
    '.rk-total{font:800 1.8rem var(--font-display);text-align:right}',
    '.rk-metrics{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px 24px;color:var(--muted);font-size:.9rem}.rk-metrics b{color:var(--fg)}',
    '.rk-track{grid-column:1/-1;height:6px;background:var(--surface-2);border-radius:3px;overflow:hidden}.rk-track i{display:block;height:100%;background:var(--accent)}',
    '.rk-body{border-top:1px solid var(--line);padding:0 18px 14px;overflow-x:auto}.rk-body table{min-width:520px}',
    '@media(max-width:600px){.rk-card summary{grid-template-columns:40px minmax(0,1fr)}.rk-total{grid-column:1/-1;text-align:left}}',
    '.cf{display:grid;gap:20px}.cf-sec{background:var(--surface);border:1px solid var(--line);padding:clamp(14px,4vw,22px);display:grid;gap:14px}.cf-sec h3{font-size:1.5rem;color:var(--accent)}',
    '.cf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}.cf-grid .wide{grid-column:1/-1}',
    '.cf textarea,.cf select,.cf input[type=time],.cf input[type=number]{font:inherit;background:var(--bg);color:var(--fg);border:1px solid var(--line);padding:10px;border-radius:2px;width:100%}',
    '.cf .field input{background:var(--bg)}',
    '.cf-row{display:grid;gap:10px;align-items:center;padding:12px 0;border-top:1px dotted var(--line)}',
    '.cf-row.svc{grid-template-columns:minmax(140px,1fr) minmax(140px,2fr) 120px auto}.cf-row.brb{grid-template-columns:minmax(140px,1fr) minmax(180px,1.2fr) auto auto}.cf-row.hr{grid-template-columns:110px auto 120px 120px}.cf-row.hr{overflow-wrap:anywhere}',
    '.cf-row input[type=text],.cf-row input:not([type]){background:var(--bg)}',
    '@media(max-width:900px){.cf-row.svc{grid-template-columns:minmax(120px,1fr) minmax(120px,2fr) 100px auto}.cf-row.hr{grid-template-columns:100px auto 1fr 1fr}}@media(max-width:760px){.cf-row.svc,.cf-row.brb,.cf-row.hr{grid-template-columns:minmax(0,1fr)}.cf-act .btn{flex:1 1 100%}}',
    '.cf-chk{display:flex;gap:8px;align-items:center;white-space:nowrap}.cf-chk input{width:auto}',
    '.cf-act{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.cf-msg{font-size:.9rem;color:var(--muted)}.cf-msg.err{color:var(--bad)}'
  ].join('');
  document.head.appendChild(css);

  /* ---------- Ranking ---------- */
  var S = { month: null, mode: 'ativos', appts: [], el: null };
  function clientsOf(list) {
    var map = {};
    list.forEach(function (a) {
      var c = map[a.phone] || (map[a.phone] = { name: a.name, phone: a.phone, visits: 0, total: 0, last: '', services: {} });
      c.visits++; c.total += a.price; if (a.date > c.last) { c.last = a.date; c.name = a.name; }
      var sv = R.services.filter(function (s) { return s.id === a.serviceId; })[0]; c.services[sv ? sv.name : a.serviceId] = 1;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) { return y.visits - x.visits || y.total - x.total; });
  }
  function drawRanking() {
    var el = S.el, y = S.month.getFullYear(), m = S.month.getMonth(), prefix = y + '-' + pad(m + 1) + '-';
    var svcPrice = function (a) { var s = R.services.filter(function (x) { return x.id === a.serviceId; })[0]; return Number(a.price) || (s ? s.price : 0); };
    var list = S.appts.filter(function (a) { return a.date.indexOf(prefix) === 0 && (S.mode === 'concluidos' ? a.status === 'concluido' : a.status !== 'cancelado'); })
      .map(function (a) { return Object.assign({}, a, { price: svcPrice(a) }); });
    var rows = R.barbers.map(function (b) {
      var mine = list.filter(function (a) { return a.barberId === b.id; }), cl = clientsOf(mine), total = mine.reduce(function (s, a) { return s + a.price; }, 0);
      return { b: b, n: mine.length, clients: cl, total: total };
    }).filter(function (r) { return r.b.active || r.n; }).sort(function (x, y) { return y.clients.length - x.clients.length || y.total - x.total; });
    var all = clientsOf(list), grand = list.reduce(function (s, a) { return s + a.price; }, 0), top = Math.max(1, rows.length ? rows[0].clients.length : 1);
    var chip = function (id, label) { return '<button type="button" class="chip" data-rk-mode="' + id + '" aria-pressed="' + (S.mode === id) + '">' + label + '</button>'; };
    el.innerHTML =
      '<div class="rk-bar"><div class="rk-month"><button type="button" class="btn btn-ghost btn-sm" data-rk-nav="-1" aria-label="Mês anterior">‹</button><b>' + MONTHS[m] + ' ' + y + '</b><button type="button" class="btn btn-ghost btn-sm" data-rk-nav="1" aria-label="Próximo mês">›</button></div>' +
      '<div class="chips">' + chip('ativos', 'Confirmados e concluídos') + chip('concluidos', 'Só concluídos') + '</div></div>' +
      '<div class="stats"><div><span class="s-l">Faturamento do mês</span><span class="s-v tnum">' + brl(grand) + '</span></div>' +
      '<div><span class="s-l">Atendimentos</span><span class="s-v tnum">' + list.length + '</span></div>' +
      '<div><span class="s-l">Clientes diferentes</span><span class="s-v tnum">' + all.length + '</span></div>' +
      '<div><span class="s-l">Ticket médio</span><span class="s-v tnum">' + brl(list.length ? grand / list.length : 0) + '</span></div></div>' +
      '<div class="rk-list">' + rows.map(function (r, i) {
        var body = r.clients.length ? '<table><thead><tr><th>Cliente</th><th>WhatsApp</th><th>Visitas</th><th>Serviços</th><th>Valor</th><th>Última visita</th></tr></thead><tbody>' +
          r.clients.map(function (c) {
            var d = c.last.split('-');
            return '<tr><td><b>' + esc(c.name) + '</b></td><td class="tnum">' + esc(c.phone) + ' · <a href="https://wa.me/55' + esc(c.phone) + '" target="_blank" rel="noopener">WhatsApp</a></td><td class="tnum">' + c.visits + '</td><td>' + esc(Object.keys(c.services).join(', ')) + '</td><td class="tnum">' + brl(c.total) + '</td><td class="tnum">' + d[2] + '/' + d[1] + '</td></tr>';
          }).join('') + '</tbody></table>' : '<p class="empty-box" style="padding:18px 0">Nenhum cliente neste mês.</p>';
        return '<details class="rk-card p' + (i + 1) + '"' + (i === 0 && r.n ? ' open' : '') + '><summary><span class="rk-pos tnum">' + (i + 1) + 'º</span>' +
          '<span><span class="rk-name">' + esc(r.b.name) + (r.b.active ? '' : ' (inativo)') + '</span><br><span class="rk-spec">' + esc(r.b.spec) + '</span></span><span class="rk-total tnum">' + brl(r.total) + '</span>' +
          '<span class="rk-metrics"><span><b class="tnum">' + r.clients.length + '</b> clientes</span><span><b class="tnum">' + r.n + '</b> atendimentos</span><span>ticket médio <b class="tnum">' + brl(r.n ? r.total / r.n : 0) + '</b></span></span>' +
          '<span class="rk-track"><i style="width:' + Math.round(r.clients.length / top * 100) + '%"></i></span></summary><div class="rk-body">' + body + '</div></details>';
      }).join('') + '</div>';
  }
  function renderRanking(el, appts) {
    if (!S.month) { var t = new Date(); S.month = new Date(t.getFullYear(), t.getMonth(), 1); }
    S.appts = appts; S.el = el;
    if (!el._rk) {
      el._rk = true;
      el.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b.dataset.rkNav) { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + Number(b.dataset.rkNav), 1); drawRanking(); }
        if (b.dataset.rkMode) { S.mode = b.dataset.rkMode; drawRanking(); }
      });
    }
    drawRanking();
  }

  /* ---------- Configurações ---------- */
  var slug = function (s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'item'; };
  var rid = function () { return Math.random().toString(36).slice(2, 6); };
  var q = function (r, f) { return r.querySelector('[data-f="' + f + '"]'); };
  function svcRow(s) {
    s = s || { id: '', name: '', desc: '', price: 0 };
    return '<div class="cf-row svc" data-id="' + esc(s.id) + '"><input data-f="name" value="' + esc(s.name) + '" placeholder="Nome do corte" aria-label="Nome do corte"><input data-f="desc" value="' + esc(s.desc) + '" placeholder="Descrição (opcional)" aria-label="Descrição"><input data-f="price" type="number" min="0" step="0.01" value="' + s.price + '" aria-label="Valor em reais"><button type="button" class="btn btn-ghost btn-sm" data-svc-del="1" aria-label="Remover corte">Remover</button></div>';
  }
  function brbRow(b) {
    b = b || { id: '', name: '', active: true };
    return '<div class="cf-row brb" data-id="' + esc(b.id) + '"><input data-f="name" value="' + esc(b.name) + '" placeholder="Nome completo" aria-label="Nome"><input data-f="email" type="email" value="' + esc(b.email || '') + '" placeholder="E-mail de acesso do barbeiro" aria-label="E-mail de acesso"><label class="cf-chk"><input type="checkbox" data-f="active"' + (b.active ? ' checked' : '') + '> Ativo</label><button type=\"button\" class=\"btn btn-ghost btn-sm\" data-brb-del=\"1\" aria-label=\"Remover barbeiro\">Remover</button></div>';
  }
  function renderConfig(el, onSaved) {
    var sec = function (key, title, inner, extra) { return '<section class="cf-sec" data-sec="' + key + '"><h3>' + title + '</h3>' + inner + '<div class="cf-act"><button type="button" class="btn btn-primary" data-cf-save="' + key + '">Salvar</button>' + (extra || '') + '<span class="cf-msg" role="status"></span></div></section>'; };
    el.innerHTML = '<div class="cf">' +
      sec('services', 'Cortes e valores', '<div id="cf-svc">' + R.services.filter(function (s) { return s.active !== false; }).map(svcRow).join('') + '</div>', '<button type="button" class="btn btn-ghost" data-cf-add="svc">Adicionar corte</button>') +
      sec('admins', 'Administradores (e-mails aprovados)', '<p class="sum-hint">Só estes e-mails acessam o painel do dono. A pessoa cria a conta em “Primeiro acesso” na tela de login e confirma o e-mail.</p><div id="cf-adm"></div><div class="field"><label for="cf-adm-new">Adicionar e-mail</label><input id="cf-adm-new" type="email" placeholder="barbeiro@exemplo.com"></div>', '') +
      sec('painel', 'Paineldono (acesso exclusivo)', '<p class="sum-hint">Só estes e-mails entram em <b>paineldono.html</b>. Quem está aqui tem as mesmas funções do dono. Os outros administradores não conseguem abrir o paineldono. A pessoa cria a conta em “Primeiro acesso” e confirma o e-mail.</p><div id="cf-pnl"></div><div class="field"><label for="cf-pnl-new">Adicionar e-mail</label><input id="cf-pnl-new" type="email" placeholder="pessoa@exemplo.com"></div>', '') +
      sec('barbers', 'Barbeiros', '<p class="sum-hint">Preencha o nome e o e-mail de cada barbeiro. Ele abre <b>barbeiro.html</b>, digita nome e e-mail e entra, sem verificar e-mail. Os cortes que ele lança ficam salvos na conta dele, aparecem aqui no seu painel e entram no ranking.</p><div id="cf-brb">' + R.barbers.map(brbRow).join('') + '</div>', '<button type="button" class="btn btn-ghost" data-cf-add="brb">Adicionar barbeiro</button>') + '</div>';
    drawAdmins(el);
    drawPainel(el);
    loadBarberEmails(el);
    if (el._cf) return;
    el._cf = true;
    el.addEventListener('click', async function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.cfAdd) { el.querySelector('#cf-' + b.dataset.cfAdd).insertAdjacentHTML('beforeend', b.dataset.cfAdd === 'svc' ? svcRow() : brbRow()); return; }
      if (b.dataset.svcDel) {
        var row = b.closest('.cf-row.svc'), nm = q(row, 'name').value.trim() || 'este corte';
        if (!(await window.Resenha.dialog({ title: 'Remover corte?', message: '“' + nm + '” será removido da lista de cortes e valores.', kind: 'error', confirmText: 'Remover', cancelText: 'Cancelar' }))) return;
        try {
          if (row.dataset.id) await window.bookingApi.removeService(row.dataset.id);
          row.remove();
          await R.load(false); onSaved();
        } catch (error) { window.Resenha.dialog({ title: 'Não foi possível remover', message: error.message }); }
        return;
      }
      if (b.dataset.brbDel) {
        var brow = b.closest('.cf-row.brb'), bnm = q(brow, 'name').value.trim() || 'este barbeiro';
        if (!(await window.Resenha.dialog({ title: 'Remover barbeiro?', message: '“' + bnm + '” será removido da equipe e perderá o acesso ao painel. Se ele já tiver cortes lançados, será apenas desativado para manter o histórico.', kind: 'error', confirmText: 'Remover', cancelText: 'Cancelar' }))) return;
        try {
          if (brow.dataset.id) {
            var res = await window.bookingApi.removeBarber(brow.dataset.id);
            if (res === 'inativo') {
              q(brow, 'active').checked = false;
              window.Resenha.dialog({ title: 'Barbeiro desativado', message: bnm + ' já tem cortes ou agendamentos registrados, então foi apenas desativado para não perder o histórico.' });
            } else brow.remove();
          } else brow.remove();
          await R.load(false); onSaved();
        } catch (error) { window.Resenha.dialog({ title: 'Não foi possível remover', message: error.message }); }
        return;
      }
      if (b.dataset.pnlDel) {
        try { await window.bookingApi.removePainelEmail(b.dataset.pnlDel); drawPainel(el); } catch (error) { window.Resenha.dialog({ title: 'Não foi possível remover', message: error.message }); }
        return;
      }
      if (b.dataset.admDel) {
        try { await window.bookingApi.removeAdminEmail(b.dataset.admDel); drawAdmins(el); } catch (error) { window.Resenha.dialog({ title: 'Não foi possível remover', message: error.message }); }
        return;
      }
      var key = b.dataset.cfSave; if (!key) return;
      var box = b.closest('.cf-sec'), msg = box.querySelector('.cf-msg'), api = window.bookingApi, v = function (id) { return box.querySelector('#cf-' + id).value.trim(); };
      var fail = function (t) { msg.textContent = t; msg.className = 'cf-msg err'; };
      msg.className = 'cf-msg'; msg.textContent = 'Salvando…'; b.disabled = true;
      try {
        if (key === 'services') {
          var sv = [].map.call(box.querySelectorAll('.cf-row.svc'), function (r, n) { var name = q(r, 'name').value.trim(); return { id: r.dataset.id || (slug(name) + '-' + rid()), name: name, description: q(r, 'desc').value.trim(), minutes: 30, price: Number(q(r, 'price').value), active: true, sort: n + 1 }; });
          if (sv.some(function (x) { return !x.name || !(x.price >= 0); })) return fail('Preencha nome e valor de todos os cortes.');
          await api.saveServices(sv);
        } else if (key === 'painel') {
          var pm = v('pnl-new').toLowerCase();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(pm)) return fail('Informe um e-mail válido.');
          await api.addPainelEmail(pm);
          box.querySelector('#cf-pnl-new').value = '';
          await drawPainel(el);
          msg.textContent = 'E-mail liberado no paineldono.'; return;
        } else if (key === 'admins') {
          var em = v('adm-new').toLowerCase();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return fail('Informe um e-mail válido.');
          await api.addAdminEmail(em);
          box.querySelector('#cf-adm-new').value = '';
          await drawAdmins(el);
          msg.textContent = 'E-mail aprovado.'; return;
        } else {
          var bs = [].map.call(box.querySelectorAll('.cf-row.brb'), function (r, n) { var name = q(r, 'name').value.trim(); return { id: r.dataset.id || (slug(name) + '-' + rid()), name: name, short_name: name.split(' ')[0], active: q(r, 'active').checked, sort: n + 1 }; });
          if (bs.some(function (x) { return !x.name; })) return fail('Preencha o nome de todos os barbeiros.');
          var badMail = [].some.call(box.querySelectorAll('.cf-row.brb'), function (r) { var m = String(q(r, 'email').value || '').trim(); return m && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m); });
          if (badMail) return fail('Confira os e-mails dos barbeiros.');
          if (!bs.some(function (x) { return x.active; })) return fail('Deixe pelo menos um barbeiro ativo.');
          await api.saveBarbers(bs);
          await api.saveBarberEmails([].map.call(box.querySelectorAll('.cf-row.brb'), function (r, n) { return { barber_id: bs[n].id, email: String(q(r, 'email').value || '').trim().toLowerCase() }; }));
        }
        await R.load(false);
        onSaved();
        var again = el.querySelector('[data-sec="' + key + '"] .cf-msg'); if (again) { again.textContent = 'Salvo. Já aparece no painel do barbeiro.'; again.className = 'cf-msg'; }
      } catch (error) { fail(error.message); }
      finally { b.disabled = false; }
    });
  }
  async function loadBarberEmails(el) {
    try {
      var map = await window.bookingApi.listBarberEmails();
      [].forEach.call(el.querySelectorAll('.cf-row.brb'), function (r) { var i = q(r, 'email'); if (i && r.dataset.id && map[r.dataset.id]) i.value = map[r.dataset.id]; });
    } catch (e) { /* migração ainda não rodada */ }
  }
  async function drawAdmins(el) {
    var box = el.querySelector('#cf-adm'); if (!box) return;
    try {
      var me = await window.bookingApi.currentEmail(), list = await window.bookingApi.listAdminEmails();
      box.innerHTML = list.length ? list.map(function (m) {
        return '<div class="cf-row" style="grid-template-columns:minmax(0,1fr) auto"><span>' + esc(m) + (m === me ? ' (você)' : '') + '</span>' + (m === me ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-adm-del="' + esc(m) + '">Remover</button>') + '</div>';
      }).join('') : '<p class="sum-hint">Nenhum e-mail aprovado ainda. Seu acesso atual vem da tabela de administradores.</p>';
    } catch (error) { box.innerHTML = '<p class="cf-msg err">' + esc(error.message) + '</p>'; }
  }
  async function drawPainel(el) {
    var box = el.querySelector('#cf-pnl'); if (!box) return;
    try {
      var list = await window.bookingApi.listPainelEmails();
      box.innerHTML = list.length ? list.map(function (m) {
        return '<div class="cf-row" style="grid-template-columns:minmax(0,1fr) auto"><span>' + esc(m) + '</span><button type="button" class="btn btn-ghost btn-sm" data-pnl-del="' + esc(m) + '">Remover</button></div>';
      }).join('') : '<p class="sum-hint">Nenhum e-mail liberado no paineldono ainda.</p>';
    } catch (error) { box.innerHTML = '<p class="cf-msg err">' + esc(error.message) + '</p>'; }
  }
  window.PanelExtra = { renderRanking: renderRanking, renderConfig: renderConfig };
})();
