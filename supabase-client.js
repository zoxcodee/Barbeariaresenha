(function () {
  'use strict';

  var config = window.BARBEARIA_SUPABASE_CONFIG || {};
  var configured = Boolean(config.url && config.anonKey);
  var client = configured && window.supabase
    ? window.supabase.createClient(config.url, config.anonKey)
    : null;

  function requireClient() {
    if (!configured) {
      throw new Error('Configure a URL do projeto e a chave publicável em supabase-config.js.');
    }
    if (!client) {
      throw new Error('Não foi possível carregar o cliente Supabase. Verifique a conexão e tente novamente.');
    }
    return client;
  }

  function friendly(msg) {
    var m = String(msg || '');
    var perm = m.match(/permission denied for (?:table|function|relation) ([\w.]+)/i);
    if (perm) return 'O banco de dados negou o acesso a “' + perm[1] + '”. Falta liberar a permissão no Supabase: rode o arquivo 20261203010000_fix_permissoes.sql no SQL Editor e tente de novo.';
    if (/rate limit/i.test(m)) return 'Muitos e-mails enviados em pouco tempo. O envio padrão do Supabase permite só alguns por hora. Aguarde cerca de 1 hora ou configure um SMTP próprio em Authentication → SMTP.';
    var wait = m.match(/after (\d+) seconds?/i);
    if (wait) return 'Aguarde ' + wait[1] + ' segundos para pedir um novo link.';
    if (/row-level security/i.test(m)) return 'Você não tem permissão para fazer essa alteração. Entre com um e-mail liberado como administrador.';
    if (/duplicate key|already exists/i.test(m)) return 'Esse item já existe.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
    return m;
  }
  function fail(error) {
    if (error) {
      if (window.console) console.error('Supabase:', error);
      throw new Error(friendly(error.message) || 'Falha ao comunicar com o Supabase.');
    }
  }

  function mapAppointment(row) {
    var parts = row.starts_at.split(':').map(Number);
    return {
      id: row.id,
      date: row.appointment_date,
      start: parts[0] * 2 + Math.floor(parts[1] / 30),
      slots: row.duration_minutes / 30,
      serviceId: row.service_id,
      barberId: row.barber_id,
      name: row.customer_name,
      phone: row.customer_phone,
      price: Number(row.price) || 0,
      status: row.status,
      isNew: false
    };
  }

  async function verifyAdmin(api) {
    var auth = await api.auth.getUser();
    fail(auth.error);
    if (!auth.data.user) return false;
    var result = await api.rpc('is_admin');
    fail(result.error);
    return result.data === true;
  }

  async function verifyPainel(api) {
    var auth = await api.auth.getUser();
    fail(auth.error);
    if (!auth.data.user) return false;
    var p = await api.rpc('is_painel');
    fail(p.error);
    return p.data === true;
  }

  /* Registra no log do Discord (entrada, saída, acesso negado). Nunca atrapalha o uso do painel. */
  async function logAcesso(api, tipo, painel) {
    try { await api.rpc('log_acesso', { p_tipo: tipo, p_painel: painel }); } catch (e) {}
  }

  window.bookingApi = {
    isConfigured: function () { return configured; },

    listBusy: async function (startDate, endDate) {
      var api = requireClient();
      var result = await api.rpc('get_public_busy_slots', {
        p_start_date: startDate,
        p_end_date: endDate
      });
      fail(result.error);
      return result.data.map(function (row) {
        var start = Number(row.start_slot);
        return {
          id: row.appointment_date + '-' + row.barber_id + '-' + start,
          date: row.appointment_date,
          start: start,
          slots: Number(row.duration_minutes) / 30,
          serviceId: '',
          barberId: row.barber_id,
          name: '',
          phone: '',
          status: 'confirmado',
          isNew: false
        };
      });
    },

    createBooking: async function (booking) {
      var api = requireClient();
      if (booking.website) throw new Error('Requisição inválida.');
      var result = await api.rpc('create_booking', {
        p_date: booking.date,
        p_start_slot: booking.start,
        p_service_id: booking.serviceId,
        p_barber_id: booking.barberId,
        p_customer_name: booking.name,
        p_customer_phone: booking.phone
      });
      fail(result.error);
      var row = result.data;
      return {
        id: row.id,
        date: row.appointment_date,
        start: Number(row.start_slot),
        slots: Number(row.duration_minutes) / 30,
        serviceId: row.service_id,
        barberId: row.barber_id,
        name: row.customer_name,
        phone: booking.phone,
        price: Number(row.price) || 0,
        status: 'confirmado',
        isNew: true
      };
    },

    listAppointments: async function () {
      var api = requireClient();
      var rows = [];
      var start = 0;
      var pageSize = 1000;
      while (true) {
        var result = await api
          .from('appointments')
          .select('id, appointment_date, starts_at, duration_minutes, service_id, barber_id, customer_name, customer_phone, status, price')
          .order('appointment_date')
          .order('starts_at')
          .range(start, start + pageSize - 1);
        fail(result.error);
        rows = rows.concat(result.data);
        if (result.data.length < pageSize) break;
        start += pageSize;
      }
      return rows.map(mapAppointment);
    },

    updateStatus: async function (id, status) {
      var api = requireClient();
      var result = await api.rpc('update_appointment_status', {
        p_appointment_id: id,
        p_status: status
      });
      fail(result.error);
    },

    getConfig: async function () {
      var api = requireClient();
      var r = await Promise.all([
        api.from('shop_settings').select('*').eq('id', 1).maybeSingle(),
        api.from('business_hours').select('*').order('weekday'),
        api.from('services').select('*').order('sort').order('name'),
        api.from('barbers').select('*').order('sort').order('name')
      ]);
      r.forEach(function (x) { fail(x.error); });
      return { settings: r[0].data, hours: r[1].data, services: r[2].data, barbers: r[3].data };
    },
    saveSettings: async function (values) {
      var res = await requireClient().from('shop_settings').upsert(Object.assign({ id: 1 }, values));
      fail(res.error);
    },
    saveHours: async function (rows) {
      var res = await requireClient().from('business_hours').upsert(rows, { onConflict: 'weekday' });
      fail(res.error);
    },
    saveServices: async function (rows) {
      var res = await requireClient().from('services').upsert(rows, { onConflict: 'id' });
      fail(res.error);
    },
    /* Apaga o serviço; se já houver agendamentos ligados a ele, apenas o desativa (o histórico fica intacto). */
    removeService: async function (id) {
      var api = requireClient();
      var r = await api.from('services').delete().eq('id', id);
      if (r.error && (r.error.code === '23503' || /foreign key|violates/i.test(r.error.message || ''))) {
        var u = await api.from('services').update({ active: false }).eq('id', id);
        fail(u.error);
        return 'inativo';
      }
      fail(r.error);
      return 'apagado';
    },
    removeBarber: async function (id) {
      var api = requireClient();
      var r = await api.from('barbers').delete().eq('id', id);
      if (r.error && (r.error.code === '23503' || /foreign key|violates/i.test(r.error.message || ''))) {
        var u = await api.from('barbers').update({ active: false }).eq('id', id);
        fail(u.error);
        return 'inativo';
      }
      fail(r.error);
      return 'apagado';
    },
    saveBarbers: async function (rows) {
      var res = await requireClient().from('barbers').upsert(rows, { onConflict: 'id' });
      fail(res.error);
    },

    signUp: async function (email, password) {
      var result = await requireClient().auth.signUp({ email: email, password: password, options: { emailRedirectTo: location.href.split('#')[0] } });
      fail(result.error);
    },
    currentEmail: async function () {
      var r = await requireClient().auth.getUser();
      return r.data && r.data.user ? String(r.data.user.email || '').toLowerCase() : '';
    },
    listAdminEmails: async function () {
      var r = await requireClient().from('admin_emails').select('email').order('email');
      fail(r.error);
      return r.data.map(function (x) { return x.email; });
    },
    addAdminEmail: async function (email) {
      var r = await requireClient().from('admin_emails').insert({ email: email });
      fail(r.error);
    },
    removeAdminEmail: async function (email) {
      var r = await requireClient().from('admin_emails').delete().eq('email', email);
      fail(r.error);
    },
    /* ---------- Barbeiro ---------- */
    myBarberId: async function () {
      var r = await requireClient().rpc('my_barber_id');
      fail(r.error);
      return r.data || '';
    },
    signInBarber: async function (email, password) {
      var api = requireClient();
      var result = await api.auth.signInWithPassword({ email: email, password: password });
      fail(result.error);
      var r = await api.rpc('my_barber_id');
      fail(r.error);
      if (!r.data) {
        await api.auth.signOut();
        throw new Error('Este e-mail não está liberado como barbeiro. Peça ao dono para cadastrar seu e-mail.');
      }
      return r.data;
    },
    denied: false,
    restoreBarberSession: async function () {
      var api = requireClient();
      var session = await api.auth.getSession();
      fail(session.error);
      if (!session.data.session) return '';
      var r = await api.rpc('my_barber_id');
      fail(r.error);
      if (r.data) return r.data;
      this.denied = true;
      await api.auth.signOut();
      return '';
    },
    sendBarberLink: async function (email) {
      var r = await requireClient().auth.signInWithOtp({
        email: email,
        options: { emailRedirectTo: location.href.split('#')[0].split('?')[0], shouldCreateUser: true }
      });
      fail(r.error);
    },
    verifyBarberCode: async function (email, code) {
      var api = requireClient();
      var r = await api.auth.verifyOtp({ email: email, token: code, type: 'email' });
      fail(r.error);
      var m = await api.rpc('my_barber_id');
      fail(m.error);
      if (!m.data) {
        await api.auth.signOut();
        throw new Error('Este e-mail ainda não foi liberado como barbeiro. Peça ao dono para cadastrá-lo em Configurações → Barbeiros.');
      }
      return m.data;
    },
    listMyHours: async function (barberId) {
      var r = await requireClient().from('barber_hours').select('*').eq('barber_id', barberId);
      fail(r.error);
      return r.data;
    },
    saveMyHours: async function (rows) {
      var r = await requireClient().from('barber_hours').upsert(rows, { onConflict: 'barber_id,weekday' });
      fail(r.error);
    },
    listBlocks: async function (barberId) {
      var r = await requireClient().from('barber_blocks').select('*').eq('barber_id', barberId).order('block_date').order('start_slot');
      fail(r.error);
      return r.data;
    },
    addBlock: async function (row) {
      var r = await requireClient().from('barber_blocks').insert(row);
      fail(r.error);
    },
    removeBlock: async function (id) {
      var r = await requireClient().from('barber_blocks').delete().eq('id', id);
      fail(r.error);
    },

    /* ---------- Dono: e-mails de acesso dos barbeiros ---------- */
    listBarberEmails: async function () {
      var r = await requireClient().from('barber_emails').select('barber_id, email');
      fail(r.error);
      var map = {};
      r.data.forEach(function (x) { map[x.barber_id] = x.email; });
      return map;
    },
    saveBarberEmails: async function (rows) {
      var api = requireClient();
      var keep = rows.filter(function (x) { return x.email; });
      var drop = rows.filter(function (x) { return !x.email; }).map(function (x) { return x.barber_id; });
      if (drop.length) { var d = await api.from('barber_emails').delete().in('barber_id', drop); fail(d.error); }
      if (keep.length) { var u = await api.from('barber_emails').upsert(keep, { onConflict: 'barber_id' }); fail(u.error); }
    },

    /* ---------- Barbeiro sem verificação de e-mail ---------- */
    barberEnter: async function (email) { var r = await requireClient().rpc('barber_enter', { p_email: email }); fail(r.error); return r.data || ''; },
    /* Busca TODAS as páginas (o Supabase devolve no máximo 1000 linhas por vez; antes o que passava disso sumia da tela). */
    barberListCortes: async function (email) {
      var a = requireClient(), rows = [], from = 0, size = 1000;
      for (var i = 0; i < 200; i++) {
        var r = await a.rpc('barber_list_cortes', { p_email: email }).range(from, from + size - 1);
        fail(r.error);
        rows = rows.concat(r.data || []);
        if (!r.data || r.data.length < size) break;
        from += size;
      }
      return rows;
    },
    barberAddCorte: async function (email, row) { var r = await requireClient().rpc('barber_add_corte', { p_email: email, p_barber_id: row.barber_id, p_date: row.entry_date, p_desc: row.description, p_amount: row.amount }); fail(r.error); },
    barberDelCorte: async function (email, id) { var r = await requireClient().rpc('barber_del_corte', { p_email: email, p_id: id }); fail(r.error); },
    /* ---------- Financeiro (cortes e saídas) ---------- */
    listLancamentos: async function () {
      var a = requireClient(), u = await a.auth.getUser(), id = u.data && u.data.user ? u.data.user.id : '';
      var rows = [], from = 0, size = 1000;
      for (var i = 0; i < 200; i++) {
        /* ordem estável (data, criação, id): sem isso a paginação pode pular ou repetir lançamentos */
        var r = await a.from('lancamentos').select('*').order('entry_date', { ascending: false }).order('created_at', { ascending: false }).order('id').range(from, from + size - 1);
        fail(r.error);
        rows = rows.concat(r.data || []);
        if (!r.data || r.data.length < size) break;
        from += size;
      }
      return rows.map(function (x) { x.mine = x.created_by === id; return x; });
    },
    /* Histórico guardado no banco (auditoria): entradas, saídas, alterações e remoções, com quem fez. Só administrador. */
    listHistorico: async function () { var r = await requireClient().rpc('admin_historico', { p_limite: 500 }); fail(r.error); return r.data || []; },
    addLancamento: async function (row) { var r = await requireClient().from('lancamentos').insert(row); fail(r.error); },
    deleteLancamento: async function (id) { var r = await requireClient().from('lancamentos').delete().eq('id', id); fail(r.error); },

    /* ---------- paineldono (mesmas funções do dono; a lista de e-mails só se altera pelo SQL Editor do Supabase) ---------- */
    signInPainel: async function (email, password) {
      var api = requireClient();
      var result = await api.auth.signInWithPassword({ email: email, password: password });
      fail(result.error);
      if (!await verifyPainel(api)) {
        await logAcesso(api, 'negado', 'paineldono');
        await api.auth.signOut();
        throw new Error('Este painel é de acesso exclusivo. Seu e-mail não está liberado aqui.');
      }
      await logAcesso(api, 'entrada', 'paineldono');
    },
    restorePainelSession: async function () {
      var api = requireClient();
      var session = await api.auth.getSession();
      fail(session.error);
      if (!session.data.session) return false;
      if (await verifyPainel(api)) { await logAcesso(api, 'entrada', 'paineldono'); return true; }
      await logAcesso(api, 'negado', 'paineldono');
      await api.auth.signOut();
      return false;
    },

    signIn: async function (email, password) {
      var api = requireClient();
      var result = await api.auth.signInWithPassword({ email: email, password: password });
      fail(result.error);
      if (!await verifyAdmin(api)) {
        await logAcesso(api, 'negado', 'dono');
        await api.auth.signOut();
        throw new Error('Este usuário não tem acesso ao painel. Peça ao administrador para autorizá-lo.');
      }
      await logAcesso(api, 'entrada', 'dono');
    },

    restoreAdminSession: async function () {
      var api = requireClient();
      var session = await api.auth.getSession();
      fail(session.error);
      if (!session.data.session) return false;
      if (await verifyAdmin(api)) { await logAcesso(api, 'entrada', 'dono'); return true; }
      await logAcesso(api, 'negado', 'dono');
      await api.auth.signOut();
      return false;
    },

    signOut: async function (painel) {
      var api = requireClient();
      if (painel) await logAcesso(api, 'logout', painel);
      var result = await api.auth.signOut();
      fail(result.error);
    }
  };
})();
