const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const page = () => location.hash.slice(1) || 'member';
let scanner, busy = false;

async function api(action, data = {}) {
  const r = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, ...data }) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error);
  return j.data;
}
// Satu pintu untuk aksi: kunci ganda klik + tampilkan error
async function run(fn) {
  if (busy) return; busy = true;
  document.querySelectorAll('button').forEach(b => b.disabled = true);
  try { await fn(); }
  catch (e) {
    alert(e.message === 'Failed to fetch' ? 'Koneksi gagal. Cek internet, lalu ulangi.' : e.message);
    if (e.message.startsWith('SESSION')) { localStorage.removeItem('member'); sessionStorage.clear(); render(); }
  }
  busy = false;
  document.querySelectorAll('button').forEach(b => b.disabled = false);
}
function form(id, fn) { $(id).onsubmit = e => { e.preventDefault(); run(() => fn(Object.fromEntries(new FormData(e.target)))); }; }
const list = (a, f) => a.length ? a.map(x => `<div class="row">${f(x)}</div>`).join('') : '<div class="row">Belum ada data.</div>';
const cardHtml = c => `<div class="card"><b>${esc(c.name)}</b><br><small>${esc(c.memberId)}, kartu ke-${c.cycle}</small>
<div class="grid">${Array.from({ length: c.target }, (_, i) => `<div class="s ${i < c.stamps ? 'on' : ''}">${i < c.stamps ? '☕' : i + 1}</div>`).join('')}</div>
<b>${c.stamps}/${c.target} stempel</b><br><small>${c.rewardReady ? '🎉 1 cup GRATIS siap diklaim di kasir!' : `${c.target - c.stamps} cup lagi untuk 1 cup gratis`}</small></div>`;

function render() {
  if (scanner) { const s = scanner; scanner = null; s.stop().catch(() => {}); }
  if (!API_URL) return app.innerHTML = '<h2>Belum terhubung</h2><p>Isi API_URL di config.js (lihat PANDUAN.md).</p>';
  page() === 'member' ? member() : staff();
}

function member() {
  const token = localStorage.getItem('member');
  if (!token) {
    app.innerHTML = `<h2>Daftar member</h2><form id="reg"><input name="name" placeholder="Nama" required><input name="whatsapp" type="tel" placeholder="Nomor WhatsApp" required><input name="pin" type="password" inputmode="numeric" pattern="\\d{6}" placeholder="Buat PIN 6 angka" required><button>Daftar</button></form>
<h2>Sudah punya kartu?</h2><form id="in"><input name="whatsapp" type="tel" placeholder="Nomor WhatsApp" required><input name="pin" type="password" inputmode="numeric" placeholder="PIN" required><button class="alt">Masuk</button></form>`;
    const enter = async (a, d) => { const r = await api(a, d); localStorage.setItem('member', r.token); render(); };
    form('#reg', d => enter('register', d)); form('#in', d => enter('memberLogin', d));
    return;
  }
  app.innerHTML = '<p>Memuat kartu…</p><button id="retry">Muat ulang</button>';
  const load = () => run(async () => {
    const c = await api('myCard', { token });
    if (page() !== 'member') return;
    app.innerHTML = cardHtml(c) + `<div id="qr"></div><p style="text-align:center"><small>Tunjukkan QR ini ke kasir</small></p><button id="retry">Perbarui kartu</button>
<h2>Riwayat stempel</h2>${list(c.history, t => `+1 stempel, ${esc(t.createdAt)}<br>${esc(t.txId)}, kartu ke-${esc(t.cycle)}`)}
<h2>Riwayat hadiah</h2>${list(c.redemptions, r => `1 cup gratis, ${esc(r.createdAt)}<br>${esc(r.redemptionId)}`)}<button class="alt" id="out">Keluar</button>`;
    new QRCode($('#qr'), { text: c.qrCode, width: 200, height: 200 });
    $('#retry').onclick = load;
    $('#out').onclick = () => { localStorage.removeItem('member'); render(); };
  });
  $('#retry').onclick = load; load();
}

function staff() {
  const s = JSON.parse(sessionStorage.getItem('staff') || 'null');
  if (!s) {
    app.innerHTML = `<h2>Login ${page() === 'admin' ? 'admin' : 'kasir'}</h2><form id="f"><input name="username" placeholder="Username" autocapitalize="none" required><input name="password" type="password" placeholder="Password" required><button>Masuk</button></form>`;
    return form('#f', async d => { sessionStorage.setItem('staff', JSON.stringify(await api('staffLogin', d))); render(); });
  }
  const nav = `<nav><button class="alt" onclick="location.href='pos.html'">Penjualan</button><button class="alt" onclick="location.hash='kasir'">Kasir</button>${s.role === 'admin' ? '<button class="alt" onclick="location.hash=\'admin\'">Admin</button>' : ''}<button class="alt" id="out">Keluar</button></nav>`;
  page() === 'admin' && s.role === 'admin' ? admin(s, nav) : cashier(s, nav);
  $('#out').onclick = () => { sessionStorage.clear(); render(); };
}

function cashier(s, nav) {
  app.innerHTML = nav + '<div id="box"><button id="scan">Scan QR member</button><div id="reader"></div></div>';
  $('#scan').onclick = () => run(async () => {
    if (scanner) return;
    const cam = scanner = new Html5Qrcode('reader');
    let found = false;
    await cam.start({ facingMode: 'environment' }, { fps: 10, qrbox: 230 }, async code => {
      if (found) return; found = true;
      await cam.stop(); scanner = null;
      run(async () => show(s, await api('scan', { token: s.token, qrCode: code })));
    }).catch(() => { scanner = null; throw new Error('Kamera tidak bisa dibuka. Pakai HTTPS dan izinkan kamera.'); });
  });
}
function show(s, c) {
  if (page() === 'member' || !$('#box')) return;
  const st = JSON.parse(localStorage.getItem('nn-struk') || 'null');
  $('#box').innerHTML = cardHtml(c) + `<div class="row">WhatsApp: ${esc(c.whatsapp)}</div>` + (c.rewardReady
    ? '<button id="red">REDEEM HADIAH</button>'
    : '<form id="st"><input name="receiptNo" value="' + esc(st ? st.no : '') + '" placeholder="Nomor struk pembelian" required><input name="cupNo" type="number" min="1" max="20" value="' + (st ? st.next : 1) + '" aria-label="Cup ke- pada struk" required><small>Cup ke- pada struk ini. Cup gratis tidak diberi stempel.</small><button>TAMBAH 1 STEMPEL</button></form>') + '<button class="alt" onclick="render()">Scan member lain</button>';
  if (c.rewardReady) $('#red').onclick = () => {
    if (confirm(`Berikan 1 cup GRATIS untuk ${c.name}?`)) run(async () => {
      const n = await api('redeem', { token: s.token, memberId: c.memberId, cycle: c.cycle });
      alert('Redeem berhasil. Kartu baru dimulai.'); show(s, n);
    });
  };
  else {
    // ID tetap sama bila kirim ulang setelah koneksi putus
    const requestId = crypto.randomUUID();
    form('#st', async d => {
      if (!confirm(`Tambah 1 stempel untuk ${c.name}?\nStruk ${d.receiptNo}, cup ke-${d.cupNo}`)) return;
      const n = await api('addStamp', { token: s.token, memberId: c.memberId, requestId, ...d });
      if (st && d.receiptNo === st.no) { st.next = Number(d.cupNo) + 1; st.next > Math.min(st.cup, 20) ? localStorage.removeItem('nn-struk') : localStorage.setItem('nn-struk', JSON.stringify(st)); }
      alert(n.rewardReady ? `🎉 ${n.target} stempel! Member berhak 1 cup GRATIS.` : `Tersimpan: ${n.stamps}/${n.target}`);
      show(s, n);
    });
  }
}

function csv(name, rows) {
  if (!rows.length) return alert('Belum ada data.');
  const cell = v => '"' + String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"';
  const text = [Object.keys(rows[0]), ...rows.map(Object.values)].map(r => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' }));
  a.download = name + '.csv'; a.click();
}
function admin(s, nav) {
  app.innerHTML = nav + '<p>Memuat…</p>';
  run(async () => {
    const d = await api('adminData', { token: s.token });
    if (page() !== 'admin') return;
    const who = id => esc((d.members.find(m => m.memberId === id) || {}).name || id);
    app.innerHTML = nav + `<div class="stats">${[['Member', d.members], ['Stempel', d.transactions], ['Redeem', d.redemptions]].map(([n, a]) => `<div class="row"><b>${a.length}</b>${n}</div>`).join('')}</div>
<h2>Member</h2><input id="q" placeholder="Cari nama atau WhatsApp"><div id="m"></div>
<h2>Transaksi (100 terbaru)</h2>${list(d.transactions.slice(-100).reverse(), t => `${who(t.memberId)}, struk ${esc(t.receiptNo)} cup ${esc(t.cupNo)}<br>${esc(t.txId)}, ${esc(t.cashier)}, ${esc(t.createdAt)}`)}
<h2>Redeem (100 terbaru)</h2>${list(d.redemptions.slice(-100).reverse(), r => `${who(r.memberId)}, kartu ke-${esc(r.cycle)}<br>${esc(r.redemptionId)}, ${esc(r.cashier)}, ${esc(r.createdAt)}`)}
<h2>Akun kasir</h2>${list(d.users.filter(u => u.role === 'kasir'), u => `${esc(u.username)} (${u.active === 'YES' ? 'aktif' : 'nonaktif'})<button class="alt" data-u="${esc(u.username)}" data-a="${u.active === 'YES' ? 'NO' : 'YES'}">${u.active === 'YES' ? 'Nonaktifkan' : 'Aktifkan'}</button>`)}
<form id="k"><input name="username" placeholder="Username kasir" required><input name="password" type="password" placeholder="Password (min. 8)" required><button name="mode">Simpan kasir</button><small>Username yang sudah ada akan diganti passwordnya.</small></form>
<h2>Export CSV</h2>${['members', 'transactions', 'redemptions'].map(n => `<button data-x="${n}">Export ${n}</button>`).join('')}`;
    const search = () => { const q = $('#q').value.toLowerCase().replace(/^0/, '62'); $('#m').innerHTML = list(d.members.filter(m => (m.name + ' ' + m.whatsapp).toLowerCase().includes(q)).slice(0, 100), m => `<b>${esc(m.name)}</b>, ${esc(m.whatsapp)}<br>${esc(m.memberId)}, daftar ${esc(m.createdAt)}`); };
    $('#q').oninput = search; search();
    const save = async data => { await api('saveCashier', { token: s.token, ...data }); alert('Akun tersimpan.'); setTimeout(render); };
    form('#k', f => save({ ...f, create: !d.users.some(u => u.username === f.username.toLowerCase()) }));
    document.querySelectorAll('[data-u]').forEach(b => b.onclick = () => run(() => save({ username: b.dataset.u, active: b.dataset.a })));
    document.querySelectorAll('[data-x]').forEach(b => b.onclick = () => csv(b.dataset.x, d[b.dataset.x]));
    $('#out').onclick = () => { sessionStorage.clear(); render(); };
  });
}
addEventListener('hashchange', render); render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
