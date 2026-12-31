// Live data for redesign.html. No real sales data is stored in this file.
(function () {
  const SUPABASE_URL = 'https://vutvdsmuordptjvaybtp.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1dHZkc211b3JkcHRqdmF5YnRwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxNzQyMDksImV4cCI6MjExMjc1MDIwOX0.513Ll-gSEhsRgeLI9K1xtos4E9A9nPMHmhnyQApDHo0';
  const BRAND_ALIASES = {"FLO Cake":"FLO","Chai Wala Cake":"CW Plain Cake",
  "Chai Wala Biskut":"CW Plain Cake",
  "Lotus Cake":"Lotus","Zeera":"Zeera Cookies",
  "Classic Chocolate Chip Cake":"Chocolate Chip Cake"};
  const OFF_WEEKDAY = 5; // Friday

  // Separate session, so this preview never signs the current app in or out.
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {storageKey: 'bisconni-redesign', persistSession: true, autoRefreshToken: true}
  });
  let cache = null, cachedAt = 0;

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
    const result = await sb.from('profiles').select('role').eq('user_id', data.session.user.id).single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function signedIn() {
    const me = await profile();
    return !!me && me.role === 'admin';
  }

  async function signOut() {
    cache = null;
    await sb.auth.signOut({scope: 'local'});
  }

  async function signIn(user, pass) {
    const name = user.trim().replace(/^@/, '').toLowerCase();
    const {error} = await sb.auth.signInWithPassword({email: name + '@bisconni.local', password: pass});
    if (error) return /fetch|network/i.test(error.message) ? 'No internet. Try again.' : 'Wrong user name or password.';
    if (await signedIn()) { cache = null; return ''; }
    await signOut();
    return 'This preview is for Admin only. Please use the current app.';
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
    const [app, people, places] = await Promise.all([
      sb.from('app_data').select('dsr_code, dataset, payload').in('dataset', ['dump', 'universe', 'target']),
      sb.from('profiles').select('dsr_code, display_name, tsm').eq('role', 'dsr'),
      sb.from('dsr_locations').select('dsr_code, lat, lng, updated_at')
    ]);
    if (app.error) throw app.error;
    if (people.error) throw people.error;

    const data = {dump: [], universe: [], target: []};
    app.data.forEach(row => {
      if (Array.isArray(row.payload)) row.payload.forEach(r => data[row.dataset].push(r));
    });
    if (!data.dump.length || !data.target.length) {
      throw Object.assign(new Error('No data'), {help: 'No sales or target data has been uploaded yet.'});
    }

    const team = new Map(), byName = new Map();
    people.data.forEach(p => {
      if (!p.dsr_code) return;
      team.set(p.dsr_code, {code: p.dsr_code, name: p.display_name || p.dsr_code, route: p.tsm || 'No TSM', target: 0, sold: 0, visited: 0, shops: 0});
      byName.set(normName(p.display_name), p.dsr_code);
    });
    const addName = (code, name) => {
      const key = normName(name);
      if (key && team.has(code) && !byName.has(key)) byName.set(key, code);
    };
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
      if (!brands.has(name)) brands.set(name, {name, target: 0, sold: 0, day: 0});
      return brands.get(name);
    };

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

    const soldByDay = {}, bought = new Set(), last = new Map(), today = new Map();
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
      bought.add(r[3]);
      if (r[0] === day) {
        const shop = today.get(r[3]) || {name: r[4] || r[3], pjp: r[6], ctn: 0};
        shop.ctn += ctn;
        b.day += ctn;
        today.set(r[3], shop);
      }
    });

    const label = iso => {
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
    };
    const seen = new Set(), noOrder = [];
    data.universe.forEach(r => {
      const person = team.get(r[0]);
      if (!person || seen.has(r[2])) return;
      seen.add(r[2]);
      person.shops++;
      if (bought.has(r[2])) { person.visited++; return; }
      const place = [r[4], r[6]].filter(Boolean).join(', ');
      noOrder.push({name: r[3] || r[2], detail: place + (last.has(r[2]) ? ', last order ' + label(last.get(r[2])) : ''), phone: '', location: ''});
    });
    noOrder.sort((a, b) => a.detail.localeCompare(b.detail) || a.name.localeCompare(b.name));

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
    if (behind) fixes.push({icon: 'team', title: behind + (behind === 1 ? ' DSR is' : ' DSRs are') + ' behind', detail: 'See who needs support', screen: 'team'});

    return {
      home: {sample: false, area: 'All areas, data to ' + label(day), year, month: mon, today: date, target, holidays: [], soldByDay, fixes},
      lists: {
        dayLabel: label(day), noOrder, team: members,
        today: [...today.values()].filter(s => s.ctn > 0).sort((a, b) => b.ctn - a.ctn)
          .map(s => ({name: s.name, detail: (s.pjp ? s.pjp + ', ' : '') + s.ctn.toFixed(1) + ' cartons', phone: '', location: ''})),
        month: products.map(b => ({name: b.name, target: b.target, sold: b.sold})),
        day: products.map(b => ({name: b.name, target: b.target / total, sold: b.day}))
      }
    };
  }

  window.Live = {signedIn, signIn, signOut, load};
})();
