// Live data for redesign.html. No real sales data is stored in this file.
(function () {
  const SUPABASE_URL = 'https://vutvdsmuordptjvaybtp.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1dHZkc211b3JkcHRqdmF5YnRwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxNzQyMDksImV4cCI6MjExMjc1MDIwOX0.513Ll-gSEhsRgeLI9K1xtos4E9A9nPMHmhnyQApDHo0';
  const BRAND_ALIASES = {"FLO Cake":"FLO","Chai Wala Cake":"CW Plain Cake",
  "Chai Wala Biskut":"CW Plain Cake",
  "Lotus Cake":"Lotus","Zeera":"Zeera Cookies",
  "Classic Chocolate Chip Cake":"Chocolate Chip Cake"};
  const OFF_WEEKDAY = 5; // Friday
  const MVR_BRAND_CATEGORIES = [
  {name:"Core",brands:["Cocomo","Chocolatto","Rite","Novita","Cake Rusk","Chocolate Chip"]},
  {name:"Prime",brands:["Day Dream","Butter","Chip Hop","Digestive","Divine","Eclipse","Mi Amor","Perfetto"]},
  {name:"Cakes",brands:["FLO","CW Plain Cake","Chocolate Chip Cake","Chocolate Coated Cake","Coffee Cake","Fudge Brownie","Lotus","Rollies","Very Strawberry"]},
  {name:"Others",brands:["Zeera Cookies"]}
];

  // Same session as the old app, so people who are signed in stay signed in.
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {persistSession: true, autoRefreshToken: true}
  });
  const LOCK_ADMIN = true;
  const PUBLISH_RANKS = true;
  let cache = null, cachedAt = 0, owners = new Map(), me = null, scope = null, staff = [], field = [], published = false, raw = null;

  const canon = s => { const k = String(s || '').trim(); return BRAND_ALIASES[k] || k; };

  function normName(s) {
    const key = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    for (const p of ['MUHAMMAD', 'MOHAMMAD', 'MOHAMMED', 'MD']) {
      if (key.startsWith(p) && key.length > p.length) return key.slice(p.length);
    }
    return key.startsWith('M') && key.length > 1 ? key.slice(1) : key;
  }

  async function profile() {
    const {data} = await sb.auth.getSession();
    if (!data.session) return null;
    const result = await sb.from('profiles').select('user_id, username, display_name, role, tsm, dsr_code').eq('user_id', data.session.user.id).single();
    if (result.error) throw result.error;
    return result.data;
  }

  // Same device id and hash as the current app, so both share one registration.
  async function device() {
    let id = '', platform = 'web';
    try {
      const bridge = window.AndroidBridge;
      if (bridge && typeof bridge.getDeviceId === 'function') id = String(bridge.getDeviceId() || '');
      if (id) platform = 'apk';
    } catch (err) { id = ''; }
    if (!id) {
      try {
        id = localStorage.getItem('bisconni_device_id') || '';
        if (!id) {
          id = crypto.randomUUID ? crypto.randomUUID() : 'web-' + Date.now() + '-' + Math.random().toString(16).slice(2);
          localStorage.setItem('bisconni_device_id', id);
        }
      } catch (err) { id = 'web-session'; }
    }
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('bisconni:' + id));
    return {platform, hash: [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')};
  }

  async function deviceAllowed() {
    if (me.role === 'admin' && !LOCK_ADMIN) return true;
    const d = await device();
    const {data, error} = await sb.rpc('claim_dsr_device', {
      p_device_hash: d.hash, p_platform: d.platform, p_label: navigator.userAgent.slice(0, 120)
    });
    if (error) { console.warn('Device lock not available:', error.message); return true; }
    return !(data && data.status === 'blocked');
  }

  // Returns 'in', 'out' or 'blocked'.
  async function check() {
    me = await profile();
    if (!me) return 'out';
    if (!['admin', 'tsm', 'dsr'].includes(me.role)) { await signOut(); return 'out'; }
    if (!await deviceAllowed()) return 'blocked';
    const bridge = window.AndroidBridge;
    sb.rpc('record_app_activity', {p_platform: bridge && typeof bridge.getDeviceId === 'function' ? 'apk' : 'web', p_label: navigator.userAgent.slice(0, 160)})
      .then(({error}) => { if (error) console.warn('Activity not recorded', error.message); });
    return 'in';
  }

  async function askReset() {
    const d = await device();
    const {error} = await sb.from('device_reset_requests').upsert({
      user_id: me.user_id, username: me.username, dsr_code: me.dsr_code,
      device_hash: d.hash, platform: d.platform, requested_at: new Date().toISOString()
    }, {onConflict: 'user_id'});
    if (error) throw error;
  }

  async function signOut() {
    stopSharing();
    cache = null;
    me = null;
    scope = null;
    staff = [];
    await sb.auth.signOut({scope: 'local'});
  }

  async function signIn(user, pass) {
    const name = user.trim().replace(/^@/, '').toLowerCase();
    const {error} = await sb.auth.signInWithPassword({email: name + '@bisconni.local', password: pass});
    if (error) return /fetch|network/i.test(error.message) ? 'No internet. Try again.' : 'Wrong user name or password.';
    cache = null;
    const state = await check();
    return state === 'in' ? '' : state === 'blocked' ? 'blocked' : 'This account has no role yet. Ask your admin.';
  }

  function setScope(next) {
    scope = next;
    cache = null;
  }

  function load() {
    if (!cache || Date.now() - cachedAt > 5000) {
      cachedAt = Date.now();
      cache = build();
      cache.catch(() => { cache = null; });
    }
    return cache;
  }

  async function build() {
    const viewer = scope || {role: me.role, tsm: me.tsm, code: me.dsr_code, name: me.display_name || me.username};
    const inScope = (code, tsm) => viewer.role === 'admin' || (viewer.role === 'tsm' ? tsm === viewer.tsm : code === viewer.code);
    const [app, people, places, board] = await Promise.all([
      sb.from('app_data').select('dsr_code, dataset, payload').in('dataset', ['dump', 'universe', 'target', 'shop_contacts', 'kpi', 'penetration', 'fieldtime', 'sku_bill_baseline', 'stock']),
      sb.from('profiles').select('dsr_code, display_name, tsm').eq('role', 'dsr'),
      sb.from('dsr_locations').select('dsr_code, lat, lng, updated_at'),
      sb.from('best_dsr_public').select('payload, updated_at').eq('id', 1).maybeSingle()
    ]);
    if (app.error) throw app.error;
    if (people.error) throw people.error;
    if (me.role === 'admin') staff = people.data.filter(p => p.dsr_code).map(p => ({code: p.dsr_code, name: p.display_name || p.dsr_code, tsm: p.tsm || ''}));

    const data = {dump: [], universe: [], target: [], shop_contacts: [], kpi: [], penetration: [], fieldtime: []};
    const baseline = {dsr: {}, tsm: {}, area: {}}, directory = [], loose = [];
    let stock = null;
    app.data.forEach(row => {
      const value = row.payload;
      if (row.dataset === 'stock') stock = value;
      else if (row.dataset === 'sku_bill_baseline') {
        if (row.dsr_code !== '__meta__') baseline.dsr[row.dsr_code] = value;
        else if (value) { baseline.tsm = value.tsm || {}; baseline.area = value.area || {}; }
      } else if (Array.isArray(value)) {
        const unmatched = row.dataset === 'target' && String(row.dsr_code).startsWith('TGT-');
        value.forEach(r => (unmatched ? loose : data[row.dataset]).push(r));
      }
    });
    if (!data.dump.length || !(data.target.length || loose.length)) {
      throw Object.assign(new Error('No data'), {help: 'No sales or target data has been uploaded yet.'});
    }

    owners = new Map(data.universe.map(r => [String(r[2]).trim(), r[0]]));
    const towns = new Map(data.universe.map(r => [r[2], r[6]]));
    const contacts = new Map(data.shop_contacts.map(r => [r[0], {phone: r[1] || '', location: r[2] ? r[2] + ',' + r[3] : ''}]));
    const contact = code => contacts.get(String(code).trim()) || {phone: '', location: ''};
    const team = new Map(), byName = new Map();
    people.data.forEach(p => {
      if (!p.dsr_code || !inScope(p.dsr_code, p.tsm)) return;
      team.set(p.dsr_code, {code: p.dsr_code, name: p.display_name || p.dsr_code, route: p.tsm || 'No TSM', target: 0, sold: 0, visited: 0, shops: 0, productive: 0, calls: 0, goodCalls: 0, eco: 0, ecoGood: 0, own: new Set(), invoices: new Set(), lines: new Set()});
      byName.set(normName(p.display_name), p.dsr_code);
      directory.push({dsr: p.dsr_code, name: p.display_name || '', tsm: p.tsm || ''});
    });
    const addName = (code, name) => {
      const key = normName(name);
      if (key && team.has(code) && !byName.has(key)) {
        byName.set(key, code);
        directory.push({dsr: code, name, tsm: team.get(code).route});
      }
    };
    if (me.role !== 'admin') data.universe.forEach(r => {
      if (!r[0] || team.has(r[0]) || (viewer.role === 'dsr' && r[0] !== viewer.code)) return;
      team.set(r[0], {code: r[0], name: (data.universe.find(u => u[0] === r[0] && u[1]) || [])[1] || r[0], route: viewer.tsm || viewer.name, target: 0, sold: 0, visited: 0, shops: 0, productive: 0, calls: 0, goodCalls: 0, eco: 0, ecoGood: 0, own: new Set(), invoices: new Set(), lines: new Set()});
    });
    data.universe.forEach(r => addName(r[0], r[1]));
    data.dump.forEach(r => addName(r[1], r[2]));

    const day = data.dump.reduce((latest, r) => r[0] > latest ? r[0] : latest, '');
    const month = day.slice(0, 7);
    const [year, mon, date] = day.split('-').map(Number);
    let total = 0, done = 0;
    for (let n = 1; n <= new Date(year, mon, 0).getDate(); n++) {
      if (new Date(year, mon - 1, n).getDay() !== OFF_WEEKDAY) { total++; if (n <= date) done++; }
    }
    const pace = done / total;

    const brands = new Map();
    const brand = name => {
      if (!brands.has(name)) brands.set(name, {name, target: 0, sold: 0, day: 0, shops: new Set()});
      return brands.get(name);
    };

    // A target saved without a DSR code counts only when that DSR has no target of their own.
    const hasTarget = new Set(data.target.map(r => byName.get(r[0])));
    loose.forEach(r => { if (!hasTarget.has(byName.get(r[0]))) data.target.push(r); });
    let target = 0;
    data.target.forEach(r => {
      const person = team.get(byName.get(r[0]));
      if (!person) return;
      const ctn = Number(r[4]) || 0;
      target += ctn;
      person.target += ctn;
      brand(canon(r[3])).target += ctn;
    });
    if (!target) throw Object.assign(new Error('No target'), {help: 'No target has been uploaded for this team yet.'});

    const soldByDay = {}, bought = new Set(), last = new Map(), today = new Map(), soldByShop = new Map();
    data.dump.forEach(r => {
      const person = team.get(r[1]);
      if (!person) return;
      if (r[0].slice(0, 7) !== month) {
        if (r[0] > (last.get(r[3]) || '')) last.set(r[3], r[0]);
        return;
      }
      const ctn = Number(r[10]) || 0, n = Number(r[0].slice(8, 10)), b = brand(canon(r[8]));
      soldByDay[n] = (soldByDay[n] || 0) + ctn;
      person.sold += ctn;
      b.sold += ctn;
      b.shops.add(r[3]);
      bought.add(r[3]);
      soldByShop.set(r[3], (soldByShop.get(r[3]) || 0) + ctn);
      person.own.add(r[3]);
      person.invoices.add(r[5]);
      person.lines.add(r[5] + '|' + r[9]);
      if (r[0] === day) {
        const shop = today.get(r[3]) || {code: r[3], dsr: person.name, name: r[4] || r[3], pjp: r[6], ctn: 0};
        shop.ctn += ctn;
        b.day += ctn;
        today.set(r[3], shop);
      }
    });

    const label = iso => {
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
    };
    // Estimated potential for a zero-order shop: average cartons sold this month
    // per universe shop in the same channel, in this viewer's scope. It is an
    // estimate for sorting only, never a rupee value or a promise.
    const channelOf = new Map(), channelShops = new Map();
    data.universe.forEach(r => {
      if (!team.has(r[0]) || channelOf.has(r[2])) return;
      channelOf.set(r[2], r[5] || '');
      channelShops.set(r[5] || '', (channelShops.get(r[5] || '') || 0) + 1);
    });
    const channelSold = new Map();
    soldByShop.forEach((ctn, code) => {
      if (!channelOf.has(code)) return;
      const ch = channelOf.get(code);
      channelSold.set(ch, (channelSold.get(ch) || 0) + ctn);
    });
    const allSold = [...channelSold.values()].reduce((a, v) => a + v, 0);
    const allShops = [...channelShops.values()].reduce((a, v) => a + v, 0);
    const potentialOf = channel => {
      const shops = channelShops.get(channel || '') || 0;
      const avg = shops && channelSold.has(channel || '')
        ? channelSold.get(channel || '') / shops
        : allShops ? allSold / allShops : 0;
      return Math.round(avg * 10) / 10;
    };
    const seen = new Set(), noOrder = [];
    data.universe.forEach(r => {
      const person = team.get(r[0]);
      if (!person || seen.has(r[2])) return;
      seen.add(r[2]);
      person.shops++;
      if (person.own.has(r[2])) person.productive++;
      if (bought.has(r[2])) { person.visited++; return; }
      const place = [r[4], r[6]].filter(Boolean).join(', ');
      noOrder.push({name: r[3] || r[2], detail: place + (last.has(r[2]) ? ', last order ' + label(last.get(r[2])) : ''), ...contact(r[2]), dsr: person.name, town: r[6] || '', code: r[2], pjp: r[4] || '', channel: r[5] || '', potential: potentialOf(r[5] || '')});
    });
    noOrder.sort((a, b) => b.potential - a.potential || a.detail.localeCompare(b.detail) || a.name.localeCompare(b.name));

    // Ranking, same score as the current app: achievement 35, calls 25, shops 20, products per bill 10, strike 10.
    field = data.fieldtime;
    data.kpi.forEach(r => {
      const p = team.get(r[0]);
      if (p) { p.calls += Number(r[2]) || 0; p.goodCalls += Number(r[3]) || 0; }
    });
    data.penetration.forEach(r => {
      const p = team.get(r[0]);
      if (p) { p.eco += Number(r[2]) || 0; p.ecoGood += Number(r[3]) || 0; }
    });
    const cap = v => Math.max(0, Math.min(100, v || 0));
    team.forEach(p => {
      p.kpi = {
        ach: p.target ? 100 * p.sold / p.target : 0,
        cp: p.calls ? 100 * p.goodCalls / p.calls : 0,
        up: p.shops ? 100 * p.productive / p.shops : 0,
        lppc: p.invoices.size ? p.lines.size / p.invoices.size : 0,
        strike: p.eco ? 100 * p.ecoGood / p.eco : 0
      };
      p.score = (35 * cap(p.kpi.ach) + 25 * cap(p.kpi.cp) + 20 * cap(p.kpi.up) + 10 * cap(p.kpi.strike)) / 100 + 10 * Math.min(p.kpi.lppc, 6) / 6;
    });
    const rank = rows => [...rows].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .map((p, i) => ({rank: i + 1, dsr: p.code, name: p.name, kpi: p.kpi, score: p.score}));
    const saved = (board.data && board.data.payload) || {};
    const source = Array.isArray(saved) ? {Hafizabad: saved} : saved.belts || {};
    const belts = {};
    Object.keys(source).forEach(name => {
      const rows = Array.isArray(source[name]) ? source[name] : [];
      if (viewer.role !== 'admin') {
        belts[name] = [...rows].sort((a, b) => (a.rank || 99) - (b.rank || 99) || b.score - a.score);
        return;
      }
      const lead = rows.map(r => team.get(r.dsr)).find(Boolean);
      belts[name] = rank([...team.values()].filter(p => name === 'All Area' || (lead && p.route === lead.route)));
    });
    if (viewer.role === 'admin' && !belts['All Area']) belts['All Area'] = rank(team.values());
    const areas = Object.keys(belts).sort((a, b) => (b === 'All Area') - (a === 'All Area') || a.localeCompare(b));
    const isMine = r => viewer.role === 'dsr' ? r.dsr === viewer.code : team.has(r.dsr);
    const area = viewer.role === 'admin' ? 'All Area' : areas.find(n => n !== 'All Area' && belts[n].some(isMine)) || areas[0] || '';
    const top = (belts[area] || [])[0];
    const best = top && top.score > 0 ? {name: top.name, dsr: top.dsr, score: Number(top.score), area} : null;
    const ranks = {belts, areas, area, code: viewer.role === 'dsr' ? viewer.code : '', updated: viewer.role !== 'admin' && board.data ? board.data.updated_at : ''};
    if (PUBLISH_RANKS && viewer.role === 'admin' && !published) {
      published = true;
      const cut = (n, d) => Number(Number(n).toFixed(d)), out = {};
      areas.forEach(n => {
        out[n] = belts[n].map(r => ({...r, score: cut(r.score, 1), kpi: {ach: cut(r.kpi.ach, 1), cp: cut(r.kpi.cp, 1), up: cut(r.kpi.up, 1), lppc: cut(r.kpi.lppc, 2), strike: cut(r.kpi.strike, 1)}}));
      });
      sb.from('best_dsr_public').upsert({id: 1, payload: {v: 2, belts: out}, updated_at: new Date().toISOString()})
        .then(({error}) => { if (error) published = false; });
    }
    const spots = new Map((places.data || []).map(p => [p.dsr_code, p]));
    const members = [...team.values()].filter(p => p.target || p.sold || p.shops).map(p => {
      const spot = spots.get(p.code);
      return {...p, phone: '',
        onRoute: !!spot && Date.now() - new Date(spot.updated_at) < 30 * 60000,
        seen: spot ? new Date(spot.updated_at).toLocaleString('en-GB', {timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true}) : '',
        location: spot ? spot.lat + ',' + spot.lng : ''};
    });

    const products = [...brands.values()].filter(b => b.target || Math.abs(b.sold) >= 0.5).sort((a, b) => b.target - a.target);
    const worst = products.map(b => ({name: b.name, gap: Math.round(b.target * pace - b.sold)})).sort((a, b) => b.gap - a.gap)[0];
    const behind = members.filter(p => Math.round(p.sold - p.target * pace) < 0).length;
    const fixes = [];
    if (noOrder.length) fixes.push({icon: 'shops', title: noOrder.length.toLocaleString('en-US') + ' shops have not ordered', detail: 'This month, up to ' + label(day), screen: 'shops'});
    if (worst && worst.gap > 0) fixes.push({icon: 'box', title: worst.name + ' is ' + worst.gap.toLocaleString('en-US') + ' cartons behind', detail: 'Biggest product gap this month', screen: 'reports'});
    if (behind && viewer.role !== 'dsr') fixes.push({icon: 'team', title: behind + (behind === 1 ? ' DSR is' : ' DSRs are') + ' behind', detail: 'See who needs support', screen: 'team'});

    const soldAll = members.reduce((a, p) => a + p.sold, 0), leftDays = total - done;
    const focus = [];
    if (leftDays > 0 && soldAll < target) focus.push({icon: 'target', title: 'Sell ' + Math.ceil((target - soldAll) / leftDays).toLocaleString('en-US') + ' cartons a day', detail: leftDays + (leftDays === 1 ? ' working day' : ' working days') + ' left this month', screen: 'reports'});
    if (noOrder.length) focus.push({icon: 'shops', title: 'Visit ' + Math.min(3, noOrder.length) + ' shops with no order', detail: noOrder.slice(0, 3).map(s => s.name).join(', '), screen: 'shops'});
    if (worst && worst.gap > 0) focus.push({icon: 'box', title: 'Push ' + worst.name, detail: worst.gap.toLocaleString('en-US') + ' cartons behind pace', screen: 'reports'});
    if (behind && viewer.role !== 'dsr' && focus.length < 3) focus.push({icon: 'team', title: 'Support ' + behind + (behind === 1 ? ' DSR' : ' DSRs') + ' behind pace', detail: 'See who needs support', screen: 'team'});

    // Totals for everyone in view, with the same formulas as the ranking.
    const sum = get => [...team.values()].reduce((a, p) => a + get(p), 0);
    const whole = n => Math.round(n).toLocaleString('en-US');
    const part = (name, good, all, unit) => ({name, value: all ? (100 * good / all).toFixed(1) + '%' : 'No data', detail: all ? whole(good) + ' of ' + whole(all) + unit : 'Report not uploaded yet'});
    const bills = sum(p => p.invoices.size);
    const keys = [
      part('Strike rate', sum(p => p.ecoGood), sum(p => p.eco), ''),
      part('CP', sum(p => p.goodCalls), sum(p => p.calls), ' calls'),
      part('UP', sum(p => p.productive), sum(p => p.shops), ' shops'),
      {name: 'LPPC', value: bills ? (sum(p => p.lines.size) / bills).toFixed(2) : 'No data', detail: 'Products per bill'}
    ];
    raw = {data, team, directory, baseline, stock, viewer, day, done, contact, names: byName};
    return {
      home: {sample: false, area: (viewer.role === 'admin' ? 'All areas' : viewer.name) + ', data to ' + label(day), year, month: mon, today: date, target, holidays: [], soldByDay, fixes, best, keys, focus: focus.slice(0, 3)},
      lists: {
        dayLabel: label(day), noOrder, team: members, ranks,
        today: [...today.values()].filter(s => s.ctn > 0).sort((a, b) => b.ctn - a.ctn)
          .map(s => ({name: s.name, detail: (s.pjp ? s.pjp + ', ' : '') + s.ctn.toFixed(1) + ' cartons', ...contact(s.code), dsr: s.dsr, town: towns.get(s.code) || '', code: s.code, pjp: s.pjp || ''})),
        universe: seen.size,
        month: products.map(b => ({name: b.name, target: b.target, sold: b.sold, shops: b.shops.size})),
        day: products.map(b => ({name: b.name, target: b.target / total, sold: b.day}))
      }
    };
  }

  const problem = text => Object.assign(new Error(text), {help: text});

  function loadReader() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
      s.onload = ok;
      s.onerror = () => { s.remove(); fail(problem('The Excel reader could not load. Check your internet and try again.')); };
      document.head.append(s);
    });
  }

  function cleanPhone(value) {
    for (const part of String(value == null ? '' : value).split(/[\/,;|]|\s{2,}/)) {
      let d = part.replace(/\D/g, '').replace(/^00/, '');
      if (d.startsWith('92') && d.length >= 11) d = d.slice(2);
      d = '0' + d.replace(/^0+/, '');
      if (/^0\d{9,10}$/.test(d) && !/^0(\d)\1+$/.test(d)) return d;
    }
    return '';
  }

  function cleanPlace(a, b) {
    let lat = parseFloat(a), lng = parseFloat(b);
    if (lat > 59 && lng < 40) { const swap = lat; lat = lng; lng = swap; }
    return lat > 23 && lat < 38 && lng > 60 && lng < 79 ? [Number(lat.toFixed(6)), Number(lng.toFixed(6))] : null;
  }

  // Reads the outlet list and finds the phone and location columns by their headings.
  async function readOutlets(file) {
    await loadReader();
    if (!owners.size) await load();
    const book = window.XLSX.read(await file.arrayBuffer(), {type: 'array'});
    const tidy = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const isCode = k => /^(store|outlet|shop|customer)(code|id|no)$/.test(k);
    let rows = null, top = -1;
    for (const name of book.SheetNames) {
      const sheet = window.XLSX.utils.sheet_to_json(book.Sheets[name], {header: 1, raw: true, defval: ''});
      top = sheet.slice(0, 20).findIndex(line => line.some(h => isCode(tidy(h))));
      if (top >= 0) { rows = sheet; break; }
    }
    if (!rows) throw problem('This does not look like the outlet list. No Store Code column was found.');

    const heads = rows[top].map(h => String(h).trim()), keys = heads.map(tidy), body = rows.slice(top + 1);
    const find = test => keys.map((k, i) => test(k) ? i : -1).filter(i => i >= 0);
    const matches = i => body.filter(r => owners.has(String(r[i]).trim())).length;
    const code = find(isCode).sort((a, b) => matches(b) - matches(a))[0];
    const phoneCols = find(k => /phone|mobile|cell|contact|whatsapp/.test(k) && !/person|name|email|type|status|date|verif|booker|dsr|distributor|tsm|cnic/.test(k));
    const lat = keys.findIndex(k => /latitude/.test(k) || /^(store|outlet|shop|gps|geo)?lat$/.test(k));
    const lng = keys.findIndex(k => /longitude/.test(k) || /^(store|outlet|shop|gps|geo)?(lng|lon|long)$/.test(k));
    const pair = lat >= 0 && lng >= 0 && lat !== lng;
    const placeCols = find(k => /location|coordinate|latlng|latlong|latitude|geo|gps|map/.test(k));

    const groups = new Map(), seen = new Set(), phoneFrom = new Set(), placeFrom = new Set();
    let total = 0, unknown = 0, phones = 0, places = 0;
    body.forEach(r => {
      const shop = String(r[code]).trim();
      if (!shop || seen.has(shop)) return;
      seen.add(shop);
      total++;
      const dsr = owners.get(shop);
      if (!dsr) { unknown++; return; }
      let phone = '', spot = null;
      for (const i of phoneCols) {
        phone = cleanPhone(r[i]);
        if (phone) { phones++; phoneFrom.add(heads[i]); break; }
      }
      if (pair) spot = cleanPlace(r[lat], r[lng]);
      if (spot) placeFrom.add(heads[lat] + ' and ' + heads[lng]);
      else {
        for (const i of placeCols) {
          const m = String(r[i]).match(/(-?\d{1,3}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/);
          spot = m && cleanPlace(m[1], m[2]);
          if (spot) { placeFrom.add(heads[i]); break; }
        }
      }
      if (spot) places++;
      if (!phone && !spot) return;
      if (!groups.has(dsr)) groups.set(dsr, []);
      groups.get(dsr).push([shop, phone, spot ? spot[0] : '', spot ? spot[1] : '']);
    });
    return {total, unknown, phones, places, heads: heads.filter(Boolean), phoneFrom: [...phoneFrom], placeFrom: [...placeFrom], groups};
  }

  async function saveContacts(groups) {
    const rows = [...groups].map(([dsr_code, payload]) => ({dsr_code, dataset: 'shop_contacts', payload}));
    for (let i = 0; i < rows.length; i += 50) {
      const {error} = await sb.from('app_data').upsert(rows.slice(i, i + 50), {onConflict: 'dsr_code,dataset'});
      if (error) throw problem('Could not save: ' + error.message);
    }
    cache = null;
  }

  // DSR live location. Same tables and hours as the current app.
  let hours = {start: 9, end: 18}, timer = null, watchId = null, lastSent = 0, sharing = false, report = () => {};

  function pktHour() {
    return Number(new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Karachi', hour: 'numeric', hour12: false}).format(new Date())) % 24;
  }

  async function startSharing(onChange) {
    stopSharing();
    if (!me || me.role !== 'dsr' || !me.dsr_code) return;
    report = onChange;
    const {data} = await sb.from('app_settings').select('settings').limit(1).maybeSingle();
    const s = (data && data.settings) || {};
    if (Number.isFinite(s.trackStart) && Number.isFinite(s.trackEnd)) hours = {start: s.trackStart, end: s.trackEnd};
    if (!me) return;
    tick();
    timer = setInterval(tick, 30000);
  }

  function tick() {
    const h = pktHour(), open = h >= hours.start && h < hours.end;
    if (open && !sharing) begin();
    if (!open) { if (sharing) halt(); report('off', hours); }
  }

  async function begin() {
    sharing = true;
    report('waiting', hours);
    const name = String(me.username).replace(/^@/, ''), code = me.dsr_code, full = me.display_name || name;
    const {data} = await sb.auth.getSession();
    if (!sharing) return;
    const bridge = window.AndroidBridge;
    if (bridge && typeof bridge.startLocationSharing === 'function' && data.session) {
      bridge.startLocationSharing(name, code, full, data.session.access_token, data.session.refresh_token, SUPABASE_URL, SUPABASE_ANON_KEY);
      report('on', hours);
      return;
    }
    if (!navigator.geolocation) { report('denied', hours); return; }
    watchId = navigator.geolocation.watchPosition(async pos => {
      if (!sharing || Date.now() - lastSent < 55000) return;
      lastSent = Date.now();
      const {latitude: lat, longitude: lng} = pos.coords, accuracy = pos.coords.accuracy || null;
      const saved = await sb.from('dsr_location_history').insert({dsr_code: code, username: name, lat, lng, accuracy});
      let failed = saved.error;
      if (accuracy && accuracy <= 100) {
        const live = await sb.from('dsr_locations').upsert({
          dsr_code: code, username: name, display_name: full, lat, lng, accuracy, updated_at: new Date().toISOString()
        }, {onConflict: 'dsr_code'});
        failed = failed || live.error;
      }
      if (sharing) report(failed ? 'waiting' : 'on', hours);
    }, err => report(err.code === 1 ? 'denied' : 'waiting', hours), {enableHighAccuracy: true, maximumAge: 30000, timeout: 20000});
  }

  function halt() {
    sharing = false;
    lastSent = 0;
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.stopLocationSharing === 'function') window.AndroidBridge.stopLocationSharing();
    } catch (err) { console.warn('Could not stop location sharing', err); }
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  function stopSharing() {
    if (timer) clearInterval(timer);
    timer = null;
    if (sharing) halt();
  }

  // Admin: app users and their registered phones.
  async function users() {
    const [all, phones, asks, use] = await Promise.all([
      sb.from('profiles').select('user_id, username, display_name, role, tsm, dsr_code').order('role').order('display_name'),
      sb.from('dsr_devices').select('*'),
      sb.from('device_reset_requests').select('*'),
      sb.from('app_activity').select('*')
    ]);
    const failed = all.error || phones.error || asks.error;
    if (failed) throw failed;
    const index = result => new Map((result.data || []).map(r => [r.user_id, r]));
    const phone = index(phones), ask = index(asks), activity = index(use);
    return all.data.map(p => ({...p, phone: phone.get(p.user_id) || null, request: ask.get(p.user_id) || null, activity: activity.get(p.user_id) || null}));
  }

  async function rejectPhone(id) {
    const {error} = await sb.from('device_reset_requests').delete().eq('user_id', id);
    if (error) throw problem('Could not reject: ' + error.message);
  }

  async function unlockPhone(id) {
    const {error} = await sb.from('dsr_devices').delete().eq('user_id', id);
    if (error) throw problem('Could not unlock: ' + error.message);
    await rejectPhone(id);
    const left = await sb.from('dsr_devices').select('user_id').eq('user_id', id);
    if (left.error || left.data.length) throw problem('The phone is still registered. Check that this account has Admin rights.');
  }

  // Admin: one DSR's recorded route for one day, Pakistan time.
  async function route(code, date) {
    const start = new Date(date + 'T00:00:00+05:00'), end = new Date(start.getTime() + 86400000), points = [];
    for (let i = 0; ; i += 1000) {
      const {data, error} = await sb.from('dsr_location_history').select('lat, lng, accuracy, recorded_at')
        .eq('dsr_code', code).gte('recorded_at', start.toISOString()).lt('recorded_at', end.toISOString())
        .order('recorded_at').range(i, i + 999);
      if (error) throw error;
      points.push(...data);
      if (data.length < 1000) break;
    }
    return points.map(p => ({lat: Number(p.lat), lng: Number(p.lng), accuracy: p.accuracy, time: new Date(p.recorded_at).getTime()}))
      .filter(p => p.lat && p.lng && (p.accuracy == null || p.accuracy <= 100));
  }

  // First and last recorded location for each DSR in view, plus field hours from the uploaded file.
  async function visits(date) {
    const start = new Date(date + 'T00:00:00+05:00').toISOString(), end = new Date(new Date(start).getTime() + 86400000).toISOString();
    const {lists} = await (cache || load());
    return Promise.all(lists.team.map(async p => {
      const ask = ascending => sb.from('dsr_location_history').select('recorded_at', {count: 'exact'}).eq('dsr_code', p.code)
        .gte('recorded_at', start).lt('recorded_at', end).order('recorded_at', {ascending}).limit(1);
      const [first, last] = await Promise.all([ask(true), ask(false)]);
      if (first.error || last.error) throw first.error || last.error;
      const mine = field.filter(r => r[0] === p.code && (!r[3] || r[3] <= date));
      const latest = mine.reduce((a, r) => (r[3] || '') > a ? r[3] : a, '');
      const hours = mine.filter(r => (r[3] || '') === latest).reduce((a, r) => a + (Number(r[2]) || 0), 0);
      return {name: p.name, route: p.route, first: first.data.length ? first.data[0].recorded_at : '', last: last.data.length ? last.data[0].recorded_at : '', updates: first.count || 0, hours: mine.length ? hours : null};
    }));
  }
  const ready = () => cache || load();
  const weekday = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
  const pjpKey = v => String(v || '').replace(/\s+/g, ' ').trim().toUpperCase();

  // Shops on a DSR's route for one date: the route from the latest earlier sales day with the same weekday.
  function routeShops(code, date) {
    const sales = raw.data.dump.filter(r => r[1] === code && r[0] < date && weekday(r[0]) === weekday(date));
    const last = sales.reduce((a, r) => r[0] > a ? r[0] : a, '');
    const rows = sales.filter(r => r[0] === last), shops = raw.data.universe.filter(r => r[0] === code);
    let keys = new Set(rows.map(r => pjpKey(r[6])).filter(k => k && !/^UN[ -]?PLANNED/.test(k)));
    if (!shops.some(r => keys.has(pjpKey(r[4])))) {
      const sold = new Set(rows.map(r => r[3]));
      keys = new Set(shops.filter(r => sold.has(r[2])).map(r => pjpKey(r[4])));
    }
    return shops.filter(r => keys.has(pjpKey(r[4])));
  }

  // Same as the current app: the plan for a date is the next working day's route. Fridays are off.
  function nextWorkingDay(iso) {
    const d = new Date(iso + 'T00:00:00Z');
    do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === OFF_WEEKDAY);
    return d.toISOString().slice(0, 10);
  }

  async function coverage(date) {
    await ready();
    const visited = new Set();
    for (let i = 0; ; i += 1000) {
      let ask = sb.from('mvr_visits').select('dsr_code, shop_code').eq('visit_date', date);
      if (raw.viewer.role === 'dsr') ask = ask.eq('dsr_code', raw.viewer.code);
      const {data, error} = await ask.order('created_at').range(i, i + 999);
      if (error) throw error;
      data.forEach(v => visited.add(v.dsr_code + '|' + v.shop_code));
      if (data.length < 1000) break;
    }
    return [...raw.team.values()].map(p => {
      const shops = routeShops(p.code, nextWorkingDay(date)).map(r => ({name: r[3] || r[2], detail: [r[4], r[6]].filter(Boolean).join(', '), done: visited.has(p.code + '|' + r[2])}));
      return {name: p.name, planned: shops.length, visited: shops.filter(s => s.done).length, shops};
    }).filter(p => p.planned);
  }

  // Today's planned shops for everyone in this viewer's scope, with the saved
  // shop phone and location. Same plan rule as coverage and MVR: the next
  // working day's route, Fridays off. Shops without a location keep lat null
  // so the screen can list them below the map.
  async function routeMap() {
    await ready();
    const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Karachi'});
    const plannedDay = nextWorkingDay(today), shops = [], seen = new Set();
    [...raw.team.values()].forEach(p => {
      routeShops(p.code, plannedDay).forEach(r => {
        const key = p.code + '|' + r[2];
        if (seen.has(key)) return;
        seen.add(key);
        const c = raw.contact(r[2]);
        const parts = String(c.location || '').split(',').map(Number);
        const ok = parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])
          && Math.abs(parts[0]) <= 90 && Math.abs(parts[1]) <= 180 && (parts[0] || parts[1]);
        shops.push({code: r[2], name: r[3] || r[2], pjp: r[4] || '', channel: r[5] || '', town: r[6] || '',
          dsr: p.name, phone: c.phone || '', location: ok ? c.location : '',
          lat: ok ? parts[0] : null, lng: ok ? parts[1] : null});
      });
    });
    shops.sort((a, b) => a.dsr.localeCompare(b.dsr) || a.pjp.localeCompare(b.pjp) || a.name.localeCompare(b.name));
    return {date: today, plannedDay, shops};
  }

  async function stockRows() {
    await ready();
    const {data, team, stock, viewer, day, done} = raw;
    if (!stock) return null;
    const dist = new Map(), sold = new Map(), month = day.slice(0, 7);
    data.universe.forEach(r => { if (team.has(r[0]) && r[8] && !dist.has(r[0])) dist.set(r[0], r[8]); });
    data.dump.forEach(r => { if (team.has(r[1]) && r[13] && !dist.has(r[1])) dist.set(r[1], r[13]); });
    data.dump.forEach(r => {
      if (!team.has(r[1]) || r[0].slice(0, 7) !== month) return;
      const key = dist.get(r[1]) + '|' + canon(r[8]);
      sold.set(key, (sold.get(key) || 0) + (Number(r[10]) || 0));
    });
    const end = stock.closing || {}, open = stock.opening || {}, closing = [], alerts = [];
    new Set(dist.values()).forEach(name => {
      Object.entries((end.rows || {})[name] || {}).forEach(([brand, ctn]) => closing.push({brand, dist: name, ctn: Number(ctn) || 0}));
      const start = (open.rows || {})[name];
      if (!start) return;
      const extra = [...sold].filter(([key, ctn]) => ctn > 0 && key.startsWith(name + '|')).map(([key]) => key.slice(name.length + 1));
      new Set([...Object.keys(start), ...extra]).forEach(brand => {
        const line = start[brand] || {}, opening = Math.max(0, Number(line.o) || 0), received = Number(line.r) || 0;
        const out = sold.get(name + '|' + brand) || 0, rest = opening + received - out, daily = out / Math.max(1, done);
        const cover = rest < 0 ? 0 : daily > 0 ? rest / daily : null;
        alerts.push({brand, dist: name, opening, received, sold: out, left: Math.max(0, rest), shortage: Math.max(0, -rest), cover, level: cover === null || cover >= 7 ? 2 : cover < 2 ? 0 : 1});
      });
    });
    closing.sort((a, b) => a.brand.localeCompare(b.brand) || a.dist.localeCompare(b.dist));
    alerts.sort((a, b) => a.level - b.level || (a.cover === null ? 1e9 : a.cover) - (b.cover === null ? 1e9 : b.cover) || a.brand.localeCompare(b.brand));
    // One DSR's sales are not the distributor's full sales, so DSRs see end stock only.
    return {closing, alerts: viewer.role === 'dsr' ? [] : alerts, closingDate: end.date || '', receivingDate: open.receivingDate || open.date || ''};
  }

  async function incentive() {
    await ready();
    const {data, team, directory, baseline, viewer, day} = raw, I = window.Incentive, list = [];
    I.setBaseline(baseline);
    const people = [...team.values()].filter(p => p.target || p.sold || p.shops).sort((a, b) => a.name.localeCompare(b.name));
    const codes = people.map(p => p.code);
    if (viewer.role === 'admin') {
      list.push({group: 'Area', name: 'All areas', ...I.team(data, directory, codes, day, baseline.area.AREA, I.ASM_AMOUNTS)});
      [...new Set(people.map(p => p.route))].filter(n => n !== 'No TSM').sort().forEach(tsm => {
        const own = people.filter(p => p.route === tsm).map(p => p.code);
        list.push({group: 'TSM', name: tsm, ...I.team(data, directory, own, day, baseline.tsm[tsm], I.TSM_AMOUNTS)});
      });
    }
    if (viewer.role === 'tsm') list.push({group: 'TSM', name: viewer.name, ...I.team(data, directory, codes, day, baseline.tsm[viewer.tsm], I.TSM_AMOUNTS)});
    people.forEach(p => list.push({group: 'DSR', name: p.name, ...I.dsr(data, directory, p.code, day)}));
    return list;
  }

  async function excel() {
    await loadReader();
    const {home, lists} = await ready(), X = window.XLSX, book = X.utils.book_new();
    const two = n => Math.round((Number(n) || 0) * 100) / 100, one = n => Math.round((Number(n) || 0) * 10) / 10;
    const add = (name, head, rows) => X.utils.book_append_sheet(book, X.utils.aoa_to_sheet([head, ...rows]), name);
    add('DSR', ['DSR', 'Team', 'Target CTN', 'Ach CTN', 'Ach %', 'Universe', 'Prod MTD', 'Zero Purchase MTD', 'CP %', 'LPPC', 'Strike %'],
      lists.team.map(p => [p.name, p.route, two(p.target), two(p.sold), one(p.kpi.ach), p.shops, p.productive, p.shops - p.productive, one(p.kpi.cp), two(p.kpi.lppc), one(p.kpi.strike)]));
    add('Brands', ['Brand', 'Target CTN', 'Ach CTN', 'Remaining CTN', 'Ach %', 'Universe', 'Prod Shops', 'UP %'],
      lists.month.map(b => [b.name, two(b.target), two(b.sold), two(Math.max(0, b.target - b.sold)), b.target ? one(100 * b.sold / b.target) : '', lists.universe, b.shops, lists.universe ? one(100 * b.shops / lists.universe) : 0]));
    add('Zero purchase', ['Shop Name', 'Code', 'PJP', 'Channel', 'Town', 'DSR'], lists.noOrder.map(s => [s.name, s.code, s.pjp, s.channel, s.town, s.dsr]));
    add('Leaderboard', ['Area', 'Rank', 'DSR', 'Score', 'Ach %', 'CP %', 'UP %', 'LPPC', 'Strike %'],
      lists.ranks.areas.flatMap(a => lists.ranks.belts[a].map((r, i) => {
        const k = r.kpi || {};
        return [a, r.rank || i + 1, r.name, one(r.score), one(k.ach), one(k.cp), one(k.up), two(k.lppc), one(k.strike)];
      })));
    const s = await stockRows();
    if (s && s.alerts.length) add('Stock', ['Brand', 'Distributor', 'Opening CTN', 'Receiving CTN', 'Secondary Sale CTN', 'Closing Stock CTN', 'Shortage CTN', 'Cover Days'],
      s.alerts.map(a => [a.brand, a.dist, two(a.opening), two(a.received), two(a.sold), two(a.left), two(a.shortage), a.cover === null ? '' : one(a.cover)]));
    X.writeFile(book, 'Bisconni_' + home.year + '-' + String(home.month).padStart(2, '0') + '.xlsx');
  }

  async function changePassword(password) {
    const {error} = await sb.auth.updateUser({password});
    if (error) throw problem(/different/i.test(error.message) ? 'Choose a password that is different from the current one.' : 'Could not change the password: ' + error.message);
  }

  // Admin: read a Salesflo report and describe it before anything is saved.
  async function readSales(key, file) {
    await loadReader();
    await ready();
    const rows = window.Uploads.standardise(key, await window.Uploads.readUpload(file)) || [];
    if (!rows.length) throw problem('No data was found in this file. Check that you chose the right report.');
    const groups = new Map(), column = key === 'dump' ? 1 : 0;
    rows.forEach(r => {
      const code = key === 'target' ? raw.names.get(r[0]) || 'TGT-' + r[0] : String(r[column] || '').trim();
      if (!code) return;
      if (!groups.has(code)) groups.set(code, []);
      groups.get(code).push(r);
    });
    if (!groups.size) throw problem('No DSR codes were found in this file. Check that you chose the right report.');
    const saved = await sb.from('app_data').select('dsr_code').eq('dataset', key);
    if (saved.error) throw saved.error;

    const whole = n => Math.round(n).toLocaleString('en-US'), sum = i => rows.reduce((a, r) => a + (Number(r[i]) || 0), 0);
    const lines = [whole(rows.length) + ' rows for ' + groups.size + ' DSRs.'], warnings = [];
    if (key === 'dump') {
      const first = list => list.reduce((a, r) => !a || r[0] < a ? r[0] : a, ''), to = rows.reduce((a, r) => r[0] > a ? r[0] : a, '');
      const month = to.slice(0, 7), inMonth = r => r[0].slice(0, 7) === month;
      const from = first(rows.filter(inMonth)), before = first(raw.data.dump.filter(inMonth));
      lines.push('Sales from ' + from + ' to ' + to + ', ' + whole(sum(10)) + ' cartons.');
      if (to < raw.day) warnings.push('This file ends on ' + to + ', but the app already has sales to ' + raw.day + '.');
      if (before && from > before) warnings.push('This file starts on ' + from + ', but the app has sales from ' + before + '. Saving removes the earlier days.');
    }
    if (key === 'target') {
      lines.push('Total target ' + whole(sum(4)) + ' cartons.');
      const lost = [...groups.keys()].filter(c => c.startsWith('TGT-')).length;
      if (lost) warnings.push(lost + (lost === 1 ? ' name does' : ' names do') + ' not match any DSR in the app.');
    }
    const kept = saved.data.filter(r => r.dsr_code !== '__meta__' && !groups.has(r.dsr_code)).length;
    if (kept) warnings.push(kept + (kept === 1 ? ' DSR is' : ' DSRs are') + ' not in this file and will keep the old data.');
    return {key, file, groups, lines, warnings};
  }

  async function saveSales(upload) {
    const rows = [...upload.groups].map(([dsr_code, payload]) => ({dsr_code, dataset: upload.key, payload}));
    for (let i = 0; i < rows.length; i += 50) {
      const {error} = await sb.from('app_data').upsert(rows.slice(i, i + 50), {onConflict: 'dsr_code,dataset'});
      if (error) throw problem('Could not save everything: ' + error.message + '. Upload the same file again.');
    }
    cache = null;
    if (upload.key !== 'universe') return '';
    await load();
    const found = await readOutlets(upload.file);
    if (!found.phones && !found.places) return ' No phone numbers or locations were in this file, so the old ones stay.';
    await saveContacts(found.groups);
    return ' Also saved ' + found.phones.toLocaleString('en-US') + ' phone numbers and ' + found.places.toLocaleString('en-US') + ' locations.';
  }
  // Market visits. Same table, photo bucket and rules as the current app.
  async function mvrVisits(date) {
    await ready();
    const rows = [];
    for (let i = 0; ; i += 1000) {
      let ask = sb.from('mvr_visits').select('dsr_code, shop_code, shop_name, town, pjp, brands, photo_path, created_at').eq('visit_date', date);
      if (raw.viewer.role === 'dsr') ask = ask.eq('dsr_code', raw.viewer.code);
      const {data, error} = await ask.order('created_at', {ascending: false}).range(i, i + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return rows.filter(r => raw.team.has(r.dsr_code)).map(r => ({...r, dsr: raw.team.get(r.dsr_code).name}));
  }

  async function mvrShops() {
    const date = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Karachi'});
    const saved = new Map((await mvrVisits(date)).map(v => [String(v.shop_code), v]));
    const planned = new Set(routeShops(me.dsr_code, nextWorkingDay(date)).map(r => r[2]));
    const shops = raw.data.universe.filter(r => r[0] === me.dsr_code)
      .map(r => ({code: r[2], name: r[3] || r[2], pjp: r[4] || '', town: r[6] || '', planned: planned.has(r[2]), visit: saved.get(String(r[2])) || null}))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {date, shops};
  }

  function mvrBrands() {
    const groups = MVR_BRAND_CATEGORIES.slice(0, 3).map(g => ({name: g.name, brands: g.brands.map(canon)}));
    const listed = new Set(groups.flatMap(g => g.brands)), all = new Set(MVR_BRAND_CATEGORIES.flatMap(g => g.brands.map(canon)));
    raw.data.dump.forEach(r => all.add(canon(r[8])));
    raw.data.target.forEach(r => all.add(canon(r[3])));
    const others = [...all].filter(b => b && !listed.has(b)).sort();
    if (others.length) groups.push({name: 'Others', brands: others});
    return groups;
  }

  async function saveMvr(shop, date, brands, photo) {
    let path = shop.visit ? shop.visit.photo_path : '';
    if (photo) {
      path = me.dsr_code + '/' + date + '/' + String(shop.code).replace(/[^A-Za-z0-9_-]/g, '_') + '-' + Date.now() + '.jpg';
      const sent = await sb.storage.from('mvr-photos').upload(path, photo, {contentType: 'image/jpeg', upsert: true});
      if (sent.error) throw problem('The photo did not upload. Check your internet and tap Save again.');
    }
    const row = {dsr_code: me.dsr_code, username: String(me.username).replace(/^@/, ''), shop_code: shop.code, shop_name: shop.name, town: shop.town, pjp: shop.pjp, visit_date: date, brands, photo_path: path};
    const {error} = await sb.from('mvr_visits').upsert(row, {onConflict: 'dsr_code,shop_code,visit_date'});
    if (error) throw problem('The visit was not saved. Check your internet and tap Save again.');
    return {...row, created_at: new Date().toISOString()};
  }

  async function mvrPhoto(path) {
    const {data, error} = await sb.storage.from('mvr-photos').createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  }


  // DSR suit photos live in a private bucket; signed URLs only, never in GitHub.
  // Path: <dsr_code>.jpg in bucket dsr-photos. Missing photo returns '' (initials shown).
  async function dsrPhoto(code) {
    const clean = String(code || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!clean) return '';
    const {data, error} = await sb.storage.from('dsr-photos').createSignedUrl(clean + '.jpg', 3600);
    return error ? '' : data.signedUrl;
  }

  window.Live = {check, signIn, signOut, load, readOutlets, saveContacts, askReset, setScope, startSharing, users, unlockPhone, rejectPhone, route, visits, coverage, routeMap, stockRows, incentive, excel, changePassword, readSales, saveSales, mvrVisits, mvrShops, mvrBrands, saveMvr, mvrPhoto, dsrPhoto, user: () => me, staff: () => staff};
})();
