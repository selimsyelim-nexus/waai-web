'use strict';
/* ============ helpers ============ */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
const AR_DIGITS = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
const ar = n => String(n).replace(/\d/g, d => AR_DIGITS[+d]);
const pad = n => (n < 10 ? '0' : '') + n;
const store = {
  get(k, d) { try { const v = localStorage.getItem('waai.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('waai.' + k, JSON.stringify(v)); } catch (e) {} }
};
const bridge = window.Android || null;
let INFO = { lat: null, lon: null, loc: '', dns: '', dnsOk: false, blocked: 0, model: '', sdk: 0 };

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}
function hhmm(d) {
  let h = d.getHours(); const m = d.getMinutes();
  const ap = h < 12 ? 'ص' : 'م';
  h = h % 12; if (h === 0) h = 12;
  return ar(pad(h) + ':' + pad(m)) + ' ' + ap;
}
function hhmm24(d) { return ar(pad(d.getHours()) + ':' + pad(d.getMinutes())); }

/* ============ prayer engine (PrayTimes method) ============ */
const D2R = Math.PI / 180;
const dsin = d => Math.sin(d * D2R), dcos = d => Math.cos(d * D2R), dtan = d => Math.tan(d * D2R);
const darcsin = x => Math.asin(x) / D2R, darccos = x => Math.acos(x) / D2R;
const darctan2 = (y, x) => Math.atan2(y, x) / D2R, darctan = x => Math.atan(x) / D2R;
const fixAngle = a => { a = a - 360 * Math.floor(a / 360); return a < 0 ? a + 360 : a; };
const fixHour = a => { a = a - 24 * Math.floor(a / 24); return a < 0 ? a + 24 : a; };

const METHODS = {
  egypt:  { name: 'الهيئة المصرية العامة للمساحة', fajr: 19.5, isha: 17.5 },
  mwl:    { name: 'رابطة العالم الإسلامي', fajr: 18, isha: 17 },
  makkah: { name: 'أم القرى (مكة)', fajr: 18.5, isha: '90' },
  isna:   { name: 'أمريكا الشمالية (الجمعية الإسلامية)', fajr: 15, isha: 15 },
  karachi:{ name: 'جامعة كراتشي', fajr: 18, isha: 18 }
};

function julianDate(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}
function sunPos(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * dsin(g) + 0.020 * dsin(2 * g));
  const e = 23.439 - 0.00000036 * D;
  const RA = fixHour(darctan2(dcos(e) * dsin(L), dcos(L)) / 15);
  const eqt = q / 15 - RA;
  const decl = darcsin(dsin(e) * dsin(L));
  return { decl, eqt };
}

function computePrayers(date, lat, lon, methodKey) {
  const M = METHODS[methodKey] || METHODS.egypt;
  const jd = julianDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const tz = -date.getTimezoneOffset() / 60;
  const decl = sunPos(jd).decl;
  const noonRaw = fixHour(12 - sunPos(jd).eqt);
  const noon = noonRaw + tz - lon / 15;

  function angleTime(angle, dir) {
    const c = (-dsin(angle) - dsin(decl) * dsin(lat)) / (dcos(decl) * dcos(lat));
    if (c > 1 || c < -1) return null;
    const t = darccos(c) / 15;
    return noon + (dir === 'ccw' ? -t : t);
  }
  const asrAngle = -darctan(1 / (1 + dtan(Math.abs(lat - decl))));
  const asr = angleTime(asrAngle, 'cw');
  const sunrise = angleTime(0.833, 'ccw');
  const maghrib = angleTime(0.833, 'cw');
  let fajr = angleTime(M.fajr, 'ccw');
  let isha = (typeof M.isha === 'number') ? angleTime(M.isha, 'cw') : (maghrib === null ? null : maghrib + 90 / 60);

  const toDate = h => {
    if (h === null || isNaN(h)) return null;
    const base = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
    const ms = base.getTime() + h * 3600000;
    return new Date(Math.round(ms / 60000) * 60000);
  };
  return {
    fajr: toDate(fajr), sunrise: toDate(sunrise), dhuhr: toDate(noon + 1 / 60),
    asr: toDate(asr), maghrib: toDate(maghrib), isha: toDate(isha)
  };
}

const PRAYER_ORDER = [
  { key: 'fajr', name: 'الفجر' }, { key: 'sunrise', name: 'الشروق' },
  { key: 'dhuhr', name: 'الظهر' }, { key: 'asr', name: 'العصر' },
  { key: 'maghrib', name: 'المغرب' }, { key: 'isha', name: 'العشاء' }
];
const ADHAN_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

function prayerList(date, lat, lon, method) {
  const t = computePrayers(date, lat, lon, method);
  return PRAYER_ORDER.filter(p => t[p.key]).map(p => ({ key: p.key, name: p.name, at: t[p.key] }));
}
function nextPrayer(lat, lon, method) {
  const now = new Date();
  const today = prayerList(now, lat, lon, method).filter(p => p.key !== 'sunrise');
  for (const p of today) if (p.at > now) return { p, tomorrow: false };
  const tom = prayerList(new Date(now.getTime() + 864e5), lat, lon, method).filter(p => p.key !== 'sunrise');
  return { p: tom[0], tomorrow: true };
}

const COUNTRIES = [["مصر", "egypt", [["القاهرة", 30.0444, 31.2357], ["الجيزة", 30.0131, 31.2089], ["الإسكندرية", 31.2001, 29.9187], ["بورسعيد", 31.2653, 32.3019], ["السويس", 29.9668, 32.5498], ["دمياط", 31.4165, 31.8133], ["الدقهلية (المنصورة)", 31.0409, 31.3785], ["الشرقية (الزقازيق)", 30.5877, 31.502], ["القليوبية (بنها)", 30.4661, 31.1848], ["كفر الشيخ", 31.1107, 30.9388], ["الغربية (طنطا)", 30.7865, 31.0004], ["المنوفية (شبين الكوم)", 30.5972, 30.9876], ["البحيرة (دمنهور)", 31.0341, 30.4682], ["الإسماعيلية", 30.5965, 32.2715], ["الفيوم", 29.3084, 30.8428], ["بني سويف", 29.0661, 31.0994], ["المنيا", 28.1099, 30.7503], ["أسيوط", 27.1809, 31.1837], ["سوهاج", 26.5591, 31.6948], ["قنا", 26.1551, 32.716], ["الأقصر", 25.6872, 32.6396], ["أسوان", 24.0889, 32.8998], ["البحر الأحمر (الغردقة)", 27.2579, 33.8116], ["الوادي الجديد (الخارجة)", 25.439, 30.5586], ["مطروح", 31.3543, 27.2373], ["شمال سيناء (العريش)", 31.1316, 33.7984], ["جنوب سيناء (شرم الشيخ)", 27.9158, 34.33]]], ["السعودية", "makkah", [["مكة المكرمة", 21.3891, 39.8579], ["المدينة المنورة", 24.5247, 39.5692], ["الرياض", 24.7136, 46.6753], ["جدة", 21.4858, 39.1925], ["الدمام", 26.4207, 50.0888]]], ["الإمارات", "makkah", [["دبي", 25.2048, 55.2708], ["أبوظبي", 24.4539, 54.3773], ["الشارقة", 25.3463, 55.4209]]], ["الكويت", "makkah", [["مدينة الكويت", 29.3759, 47.9774]]], ["قطر", "makkah", [["الدوحة", 25.2854, 51.531]]], ["البحرين", "makkah", [["المنامة", 26.2285, 50.586]]], ["عُمان", "makkah", [["مسقط", 23.588, 58.3829], ["صلالة", 17.0151, 54.0924]]], ["اليمن", "makkah", [["صنعاء", 15.3694, 44.191], ["عدن", 12.7855, 45.0187]]], ["الأردن", "mwl", [["عمّان", 31.9454, 35.9284], ["إربد", 32.5556, 35.8479], ["العقبة", 29.5321, 35.0063]]], ["فلسطين", "mwl", [["القدس", 31.7683, 35.2137], ["غزة", 31.5017, 34.4668], ["رام الله", 31.9038, 35.2034]]], ["لبنان", "mwl", [["بيروت", 33.8938, 35.5018], ["طرابلس", 34.4367, 35.8497]]], ["سوريا", "mwl", [["دمشق", 33.5138, 36.2765], ["حلب", 36.2021, 37.1343]]], ["العراق", "mwl", [["بغداد", 33.3152, 44.3661], ["البصرة", 30.5085, 47.7804], ["الموصل", 36.3489, 43.1577]]], ["تركيا", "mwl", [["إسطنبول", 41.0082, 28.9784], ["أنقرة", 39.9334, 32.8597], ["إزمير", 38.4237, 27.1428]]], ["ليبيا", "egypt", [["طرابلس", 32.8872, 13.1913], ["بنغازي", 32.1167, 20.0667]]], ["السودان", "egypt", [["الخرطوم", 15.5007, 32.5599]]], ["تونس", "mwl", [["تونس", 36.8065, 10.1815], ["صفاقس", 34.7406, 10.7603]]], ["الجزائر", "mwl", [["الجزائر", 36.7538, 3.0588], ["وهران", 35.6971, -0.6308]]], ["المغرب", "mwl", [["الرباط", 34.0209, -6.8416], ["الدار البيضاء", 33.5731, -7.5898], ["مراكش", 31.6295, -7.9811]]], ["باكستان", "karachi", [["كراتشي", 24.8607, 67.0011], ["لاهور", 31.5204, 74.3587], ["إسلام آباد", 33.6844, 73.0479]]], ["الهند", "karachi", [["دلهي", 28.6139, 77.209], ["مومباي", 19.076, 72.8777]]], ["بنجلاديش", "karachi", [["دكا", 23.8103, 90.4125]]], ["إندونيسيا", "mwl", [["جاكرتا", -6.2088, 106.8456]]], ["ماليزيا", "mwl", [["كوالالمبور", 3.139, 101.6869]]], ["بريطانيا", "mwl", [["لندن", 51.5074, -0.1278], ["مانشستر", 53.4808, -2.2426]]], ["فرنسا", "mwl", [["باريس", 48.8566, 2.3522]]], ["ألمانيا", "mwl", [["برلين", 52.52, 13.405]]], ["الولايات المتحدة", "isna", [["نيويورك", 40.7128, -74.006], ["لوس أنجلوس", 34.0522, -118.2437], ["شيكاغو", 41.8781, -87.6298]]], ["كندا", "isna", [["تورنتو", 43.6532, -79.3832]]], ["أستراليا", "mwl", [["سيدني", -33.8688, 151.2093]]]];
/* ============ router ============ */
let screen = 'home';
function go(name) {
  screen = name;
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === 's-' + name));
  $$('#tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.go === name));
  $('#screens').scrollTop = 0;
  if (name === 'home') renderHome();
  if (name === 'salah') renderSalah();
  if (name === 'block') renderBlock();
  if (name === 'chat') renderChat(true);
  if (name === 'quran') renderSurahList();
  if (name === 'hadith') hRender();
  if (name === 'morning' || name === 'evening') adRender(name);
  if (name === 'duas') duaRender();
  if (name === 'settings') themeRender();
}
$$('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));

/* ============ settings ============ */
function lat() { return store.get('lat', 31.2001); }
function lon() { return store.get('lon', 29.9187); }
function method() { return store.get('method', 'egypt'); }
function locName() { return store.get('loc', 'الإسكندرية'); }
function notifOn() { return store.get('notif', true); }

/* ============ home ============ */
const DAILY = [
  [2, 286], [94, 5], [13, 28], [65, 3], [39, 53], [2, 152], [3, 139], [40, 60], [2, 186], [29, 69]
];

function renderHome() {
  updateLocBanner();
  const h = new Date().getHours();
  const g = h < 5 ? 'قايم بدري كده؟' : h < 12 ? 'صباح الخير' : h < 17 ? 'نهارك سعيد' : h < 21 ? 'مساء الخير' : 'سهرة طويلة';
  $('#greet').style.display = 'none';
  try {
    const d = new Date();
    const hj = new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura', {day:'numeric', month:'long', year:'numeric', timeZone:'Africa/Cairo'}).format(d);
    const gr = new Intl.DateTimeFormat('ar-EG-u-ca-gregory', {weekday:'long', day:'numeric', month:'long', year:'numeric', timeZone:'Africa/Cairo'}).format(d);
    $('#datebar').textContent = hj + '  ·  ' + gr;
  } catch (e) {}
  $('#topmeta').textContent = locName();

  const np = nextPrayer(lat(), lon(), method());
  $('#nextName').textContent = np.p.name;
  $('#nextTime').textContent = hhmm(np.p.at);
  $('#nextSub').textContent = (np.tomorrow ? 'بكرة · ' : 'النهاردة · ') + locName();

  const today = prayerList(new Date(), lat(), lon(), method());
  $('#todayRow').innerHTML = today.filter(p => p.key !== 'sunrise').map(p =>
    `<div class="pill${p.key === np.p.key && !np.tomorrow ? ' on' : ''}"><div class="pn">${p.name}</div><div class="pt">${hhmm24(p.at)}</div></div>`
  ).join('');

  const lr = store.get('lastRead', null);
  $('#lastRead').textContent = lr ? `كمّل ${surahName(lr.n)} · آية ${ar(lr.a)}` : 'ابدأ من الفاتحة';
  $('#locHome').textContent = locName();
  updateBlockChip();

  const idx = Math.floor((Date.now() / 864e5)) % DAILY.length;
  const [sn, an] = DAILY[idx];
  const s = Q ? Q[sn - 1] : null;
  if (s) {
    $('#dailyVerse').innerHTML = `${s.ayahs[an - 1] || ''}<span class="ref">${surahName(sn)} · آية ${ar(an)}</span>`;
  }
}

function updateBlockChip() {
  const on = INFO.dnsOk;
  $('#blockHome').textContent = on ? 'شغال على الموبايل كله' : 'الحجب الكامل في نسخة الأندرويد';
}

/* ============ salah screen ============ */
function renderSalah() {
  fillCities();
  $('#salahLoc').textContent = locName();
  $('#locName').textContent = locName() + (store.get('gps', false) ? ' (موقعك)' : '');
  const rows = prayerList(new Date(), lat(), lon(), method());
  const np = nextPrayer(lat(), lon(), method());
  $('#salahTable').innerHTML = rows.map(p =>
    `<div class="cardrow" style="padding:9px 0;border-bottom:1px solid var(--line)">
      <div class="v">${p.name}${p.key === 'sunrise' ? '<span class="k"> (مش صلاة)</span>' : ''}</div>
      <div class="v" style="direction:ltr;${p.key === np.p.key && !np.tomorrow ? 'color:var(--green)' : ''}">${hhmm(p.at)}</div>
    </div>`).join('').replace(/border-bottom:1px solid var\(--line\)"$/, '') ;

  const sel = $('#methodSel');
  if (!sel.options.length) {
    sel.innerHTML = Object.keys(METHODS).map(k => `<option value="${k}">${METHODS[k].name}</option>`).join('');
  }
  sel.value = method();
  $('#notifToggle').checked = notifOn();
  $('#notifState').textContent = notifOn() ? 'شغال' : 'مقفول';
}

$('#methodSel').addEventListener('change', e => {
  store.set('method', e.target.value); store.set('methodManual', true); schedule(); renderSalah(); renderHome(); toast('تم');
});
$('#notifToggle').addEventListener('change', e => {
  store.set('notif', e.target.checked);
  $('#notifState').textContent = e.target.checked ? 'شغال' : 'مقفول';
  if (e.target.checked) {
    if (bridge && bridge.requestNotifPermission) bridge.requestNotifPermission();
    schedule(); toast('هيوصلك تنبيه الأذان');
  } else {
    if (bridge && bridge.clearPrayers) bridge.clearPrayers();
    toast('اتقفل');
  }
});
$('#btnLoc').addEventListener('click', () => {
  if (bridge && bridge.requestLocation) { toast('بحدد موقعك…'); bridge.requestLocation(); }
  else { toast('الموقع مش متاح في المتصفح'); }
});

function setCity(ci, ni) {
  const co = COUNTRIES[ci]; if (!co) return; const c = co[2][ni]; if (!c) return;
  store.set('lat', c[1]); store.set('lon', c[2]); store.set('loc', c[0] + ' · ' + co[0]); store.set('gps', false); store.set('locSet', true);
  store.set('method', co[1]); store.set('country', ci);
  schedule(); renderSalah(); renderHome(); toast('تم اختيار ' + c[0] + '، والطريقة: ' + METHODS[co[1]].name);
}
function fillCities() {
  const cs = $('#countrySel'), s = $('#citySel'); if (!cs || !s || cs.options.length) return;
  cs.innerHTML = '<option value="">اختار الدولة…</option>' + COUNTRIES.map((c, i) => `<option value="${i}">${c[0]}</option>`).join('');
  const fillC = i => { s.innerHTML = '<option value="">اختار المدينة…</option>' + COUNTRIES[i][2].map((c, k) => `<option value="${k}">${c[0]}</option>`).join(''); };
  cs.addEventListener('change', () => { if (cs.value !== '') { fillC(+cs.value); s.value = ''; } });
  s.addEventListener('change', () => { if (cs.value !== '' && s.value !== '') setCity(+cs.value, +s.value); });
}
function updateLocBanner() {
  const b = $('#locBanner'); if (!b) return;
  b.style.display = store.get('locSet', false) ? 'none' : 'block';
}
$('#btnLoc2') && $('#btnLoc2').addEventListener('click', () => { if (bridge && bridge.requestLocation) { toast('بحدد موقعك…'); bridge.requestLocation(); } else toast('الموقع مش متاح في المتصفح'); });
$('#btnCity2') && $('#btnCity2').addEventListener('click', () => { go('salah'); });
$('#btnOverlay') && $('#btnOverlay').addEventListener('click', () => { if (bridge && bridge.requestOverlay) bridge.requestOverlay(); else toast('متاح على الموبايل بس'); });
$('#btnNotifPerm') && $('#btnNotifPerm').addEventListener('click', () => { if (bridge && bridge.requestNotifPermission) bridge.requestNotifPermission(); else toast('متاح على الموبايل بس'); });

function nearestCity(la, lo) {
  let best = null;
  COUNTRIES.forEach((co, ci) => co[2].forEach((c, ni) => {
    const dLa = (c[1] - la) * D2R, dLo = (c[2] - lo) * D2R;
    const x = Math.sin(dLa / 2) ** 2 + Math.cos(la * D2R) * Math.cos(c[1] * D2R) * Math.sin(dLo / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(x));
    if (!best || km < best.km) best = { km, ci, ni };
  }));
  return best;
}
window.__onLocation = function (latv, lonv, name) {
  if (typeof latv === 'number' && !isNaN(latv)) {
    store.set('lat', latv); store.set('lon', lonv); store.set('gps', true); store.set('locSet', true);
    const nc = nearestCity(latv, lonv);
    let label = name && name !== 'موقعك الحالي' ? name : null;
    if (nc) {
      const co = COUNTRIES[nc.ci];
      if (!label) label = nc.km < 120 ? co[2][nc.ni][0] + ' · ' + co[0] : 'موقعك الحالي (قرب ' + co[2][nc.ni][0] + ')';
      if (nc.km < 1500 && !store.get('methodManual', false)) store.set('method', co[1]);
    }
    store.set('loc', label || 'موقعك الحالي');
    schedule(); renderSalah(); renderHome(); toast('تم تحديد موقعك: ' + store.get('loc', ''));
  } else {
    toast('مش عارف أجيب موقعك. اتأكد من إذن الموقع أو اختار مدينة.');
  }
};

/* ============ notifications ============ */
function schedule() {
  if (!bridge || !bridge.schedulePrayers || !notifOn()) return;
  const out = [];
  const now = Date.now();
  for (let i = 0; i < 4; i++) {
    const d = new Date(now + i * 864e5);
    prayerList(d, lat(), lon(), method()).forEach(p => {
      if (ADHAN_KEYS.indexOf(p.key) < 0) return;
      if (p.at.getTime() <= now + 30000) return;
      out.push({ t: p.at.getTime(), name: p.name });
    });
  }
  try { bridge.schedulePrayers(JSON.stringify(out)); } catch (e) {}
}

/* ============ quran ============ */
let Q = null;
const SURAH_NAME = n => (Q && Q[n - 1]) ? Q[n - 1].name.replace(/^سُورَةُ\s*/, '') : '';
const surahName = n => SURAH_NAME(n);

function loadJSON(path) {
  const viaBridge = () => new Promise((res, rej) => {
    setTimeout(() => {
      try { const t = bridge && bridge.readAsset ? bridge.readAsset(path) : ''; if (t) res(JSON.parse(t)); else rej(new Error('no data ' + path)); } catch (e) { rej(e); }
    }, 0);
  });
  const viaFetch = fetch(path).then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + path)), 6000));
  return Promise.race([viaFetch, timeout]).catch(() => viaBridge());
}
function loadFail(box, what) {
  if (box) box.innerHTML = '<div class="hint" style="color:var(--danger)">مش قادر أحمّل ' + what + '. اقفل التطبيق وافتحه تاني، ولو فضلت المشكلة ابعتلي.</div>';
}
function loadQuran() {
  return loadJSON('quran.json').then(d => { Q = d; });
}

function renderSurahList() {
  const box = $('#surahList');
  if (!Q) { box.innerHTML = '<div class="hint">بتحميل…</div>'; return; }
  const q = ($('#qsearch').value || '').trim();
  let list = Q;
  if (q) {
    const t = q.replace(/^سورة\s*/, '').replace(/[أإآ]/g, 'ا');
    list = Q.filter(s => s.name.indexOf(t) >= 0 || String(s.n) === q);
  }
  box.innerHTML = list.map(s => `
    <div class="srow" data-s="${s.n}">
      <div class="snum">${ar(s.n)}</div>
      <div style="flex:1 1 auto">
        <div class="sname">${s.name.replace(/^سُورَةُ\s*/, '')}</div>
        <div class="smeta">${s.type} · ${ar(s.ayahs.length)} آية</div>
      </div>
    </div>`).join('') || '<div class="hint">مفيش سورة بالاسم ده.</div>';
  $$('.srow', box).forEach(r => r.addEventListener('click', () => openSurah(+r.dataset.s)));
}
$('#qsearch').addEventListener('input', renderSurahList);

let curSurah = 0, fontSize = store.get('font', 25), markedAyah = null;

function openSurah(n) {
  if (!Q) return;
  curSurah = n;
  const s = Q[n - 1];
  const lr = store.get('lastRead', null);
  markedAyah = (lr && lr.n === n) ? lr.a : null;
  $('#rName').textContent = s.name.replace(/^سُورَةُ\s*/, '');
  $('#rMeta').textContent = `${s.type} · ${ar(s.ayahs.length)} آية`;
  $('#rPos').textContent = `${ar(n)} / ${ar(114)}`;
  $('#rFont').textContent = 'أ+';
  const body = $('#rBody');
  body.style.fontSize = fontSize + 'px';
  let html = (n !== 1 && n !== 9) ? '<div class="bism">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>' : '';
  html += s.ayahs.map((a, i) => `<span class="ayah${markedAyah === i + 1 ? ' hl' : ''}" id="a${i + 1}">${a}<span class="amark">${ar(i + 1)}</span></span>`).join(' ');
  body.innerHTML = html;
  $('#reader').classList.add('open');
  if (markedAyah) setTimeout(() => { const el = $('#a' + markedAyah); if (el) el.scrollIntoView({ block: 'center' }); }, 60);
  else body.scrollTop = 0;
  store.set('lastRead', { n: n, a: markedAyah || 1 });
  $('#rMark').classList.toggle('on', !!markedAyah);
}
function closeReader() { $('#reader').classList.remove('open'); renderHome(); }
$('#rBack').addEventListener('click', closeReader);
$('#rFont').addEventListener('click', () => {
  fontSize = fontSize >= 34 ? 21 : fontSize + 3;
  store.set('font', fontSize);
  $('#rBody').style.fontSize = fontSize + 'px';
});
$('#rMark').addEventListener('click', () => {
  const a = markedAyah || 1;
  store.set('lastRead', { n: curSurah, a: a });
  toast('اتحفظت علامة ' + surahName(curSurah) + ' آية ' + ar(a));
  $('#rMark').classList.add('on');
});
$('#rPrev').addEventListener('click', () => { if (curSurah > 1) openSurah(curSurah - 1); });
$('#rNext').addEventListener('click', () => { if (curSurah < 114) openSurah(curSurah + 1); });

/* ============ blocking ============ */
const KNOWN_DNS = ['dns.adguard-dns.com', 'dns.adguard.com', 'family.adguard-dns.com', '1.1.1.3', '1.0.0.3', 'family.cloudflare-dns.com', 'security.cloudflare-dns.com', 'doh.cleanbrowsing.org'];

function renderBlock() {
  const dns = (INFO.dns || '').trim();
  const ok = INFO.dnsOk;
  $('#dnsPulse').className = 'pulse ' + (ok ? 'ok' : 'bad');
  if (dns) {
    $('#dnsTitle').textContent = ok ? 'الـ دي إن إس الخاص شغال' : 'الـ دي إن إس الخاص مش مفلتر';
    $('#dnsHint').textContent = 'المزوّد الحالي: ' + dns + (ok ? ' — الحجب شغال على الموبايل كله.' : ' — غيّره لـ dns.adguard-dns.com عشان يفلتر كل التطبيقات.');
  } else {
    $('#dnsTitle').textContent = 'الـ دي إن إس الخاص مقفول';
    $('#dnsHint').textContent = 'افتح الإعداد وحط dns.adguard-dns.com في خانة اسم المضيف. ده بيمنع المواقع في كل التطبيقات من غير في بي إن.';
  }
  $('#blockCount').textContent = ar(INFO.blocked || 0);
  renderCustom();
  updateBlockChip();
}
function renderCustom() {
  const list = store.get('custom', []);
  $('#customList').innerHTML = list.map(d => `<button data-d="${d}">${d} ✕</button>`).join('');
  $$('#customList button').forEach(b => b.addEventListener('click', () => {
    const l = store.get('custom', []).filter(x => x !== b.dataset.d);
    store.set('custom', l); pushCustom(); renderCustom();
  }));
}
function pushCustom() { if (bridge && bridge.setCustomBlocked) bridge.setCustomBlocked(JSON.stringify(store.get('custom', []))); }
$('#btnAddCustom').addEventListener('click', () => {
  let v = ($('#customInput').value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!v || v.indexOf('.') < 0) { toast('اكتب اسم موقع صح'); return; }
  const l = store.get('custom', []); if (l.indexOf(v) < 0) l.push(v);
  store.set('custom', l); $('#customInput').value = ''; pushCustom(); renderCustom(); toast('اتزود');
});
$('#btnDns').addEventListener('click', () => {
  if (bridge && bridge.openPrivateDns) bridge.openPrivateDns();
  else toast('الإعداد ده في الموبايل بس');
});
$('#btnBrowser').addEventListener('click', () => {
  if (bridge && bridge.openBrowser) bridge.openBrowser('https://www.google.com');
  else window.open('https://www.google.com', '_blank');
});
$('#btnResetCount').addEventListener('click', () => {
  if (bridge && bridge.resetBlocked) bridge.resetBlocked();
  INFO.blocked = 0; $('#blockCount').textContent = ar(0);
});

/* ============ واعي: persona chat ============ */
const normAr = s => String(s)
  .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[؟?؟!.,،]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

const PICK = a => a[Math.floor(Math.random() * a.length)];

const OPENERS = ['أيوه', 'تمام', 'خد عندك', 'أهلاً', 'ماشي'];

function timesText() {
  const rows = prayerList(new Date(), lat(), lon(), method());
  return rows.filter(r => r.key !== 'sunrise')
    .map(r => `${r.name}: ${hhmm(r.at)}`).join('\n') + `\n\n(${locName()} · ${METHODS[method()].name})`;
}

function nextText() {
  const np = nextPrayer(lat(), lon(), method());
  const ms = np.p.at.getTime() - Date.now();
  const mins = Math.max(0, Math.round(ms / 60000));
  const hh = Math.floor(mins / 60), mm = mins % 60;
  const left = hh > 0 ? `${ar(hh)} ساعة و${ar(mm)} دقيقة` : `${ar(mm)} دقيقة`;
  return `الصلاة الجاية ${np.p.name} الساعة ${hhmm(np.p.at)}${np.tomorrow ? ' بكرة' : ''}، فاضل ${left}.`;
}

function findSurah(text) {
  if (!Q) return null;
  const t = normAr(text).replace(/^.*?سوره\s+/, '').replace(/\s+.*$/, '');
  if (!t) return null;
  let best = null;
  Q.forEach(s => {
    const nm = normAr(s.name.replace(/^سُورَةُ\s*/, ''));
    if (nm === t || nm.indexOf(t) === 0) best = best || s;
    if (!best && nm.indexOf(t) >= 0) best = s;
  });
  return best;
}

function randomAyah() {
  if (!Q) return '';
  const s = Q[Math.floor(Math.random() * Q.length)];
  const i = Math.floor(Math.random() * s.ayahs.length);
  return `${s.ayahs[i]}\n\n— ${s.name.replace(/^سُورَةُ\s*/, '')}، آية ${ar(i + 1)}`;
}

let reply = function (text) {
  const t = normAr(text);

  if (/(^|\s)(سلام|السلام|هاي|هلا|اهلا|ازيك|ازايك|صباح|مساء)/.test(t))
    return { text: PICK(['وعليكم السلام', 'أهلاً، عامل إيه؟', 'سلام، نورت.']) };

  if (/(مواعيد|ميعاد|امتي|وقت|كام).*(صلاه|فجر|ظهر|عصر|مغرب|عشاء)|مواعيد الصلاه|الصلاة النهاردة/.test(t))
    return { text: 'مواقيت النهاردة:\n\n' + timesText() };

  if (/(الصلاه الجايه|الصلاه القادمه|فاضل|باقي|كام ساعه)/.test(t))
    return { text: nextText() };

  if (/سوره/.test(t)) {
    const s = findSurah(text);
    if (s) return { text: `تمام، بفتحلك ${s.name.replace(/^سُورَةُ\s*/, '')} — ${ar(s.ayahs.length)} آية.`, action: () => openSurah(s.n) };
    return { text: 'مفيش سورة بالاسم ده. اكتب مثلًا: افتح سورة الكهف.' };
  }

  if (/(اقرا|ايه من القران|ايه حلوه|اية|آية)/.test(t) && !/(امتي|وقت)/.test(t))
    return { text: randomAyah() };

  if (/(حجب|محجوب|اباحي|بورن|vpn|dns|فلتر|في بي ان)/.test(t))
    return { text: 'الحجب عندنا بطريقتين من غير في بي إن خالص:\n\n١. متصفح واعي: بيمنع أكتر من ١٢٠ ألف موقع قبل ما يفتح.\n٢. الـ دي إن إس الخاص: فلتر على مستوى الموبايل كله، بيتظبط مرة واحدة ويشتغل في كل التطبيقات.\n\nتحب أفتحلك صفحة الحجب؟', action: () => go('block') };

  if (/(انت مين|مين انت|اسمك|انت ايه)/.test(t))
    return { text: 'أنا واعي — اللي معاك جوه التطبيق. بفتحلك القرآن، بقولك مواعيد الصلاة، وبظبطلك الحجب. أي حاجة محتاجها قولي.' };

  if (/(شكرا|تسلم|جزاك|ربنا يكرمك)/.test(t))
    return { text: PICK(['العفو، ده واجبي.', 'تسلم، أنا موجود دايمًا.', 'أي وقت']) };

  if (/(ادعيلي|دعاء|ادعي)/.test(t))
    return { text: 'ربنا يوفقك ويسعدك ويباركلك في وقتك وعملك، ويجعله في ميزان حسناتك. آمين.' };

  if (/(حلال|حرام|فتوي|يجوز|طلاق|ميراث|طلاق|زكاه)/.test(t))
    return { text: 'الأسئلة الدينية اللي فيها حكم شرعي محتاجة شيخ تشوف حالتك بالظبط، مش أنا. أنا بساعدك في القرآن والمواعيد والحجب.' };

  if (/(ازاي|اعمل ايه|استخدم|شرح)/.test(t))
    return { text: 'بسيطة:\n• القرآن: دوس على تاب القرآن واختار أي سورة.\n• الصلاة: فعّل تنبيه الأذان مرة واحدة وهيجيلك إشعار باسم كل صلاة.\n• الحجب: ظبط الـ دي إن إس الخاص مرة واحدة + استخدم متصفح واعي.' };

  if (/(اذكار|سبح|تسبيح|ذكر)/.test(t))
    return { text: 'سبحان الله وبحمده، سبحان الله العظيم.' };

  if (/(ازيك|عامل ايه|اخبارك)/.test(t))
    return { text: 'أنا تمام، المهم انت عامل إيه؟ لو عايز حاجة أنا هنا.' };

  return { text: PICK([
    'مش متأكد إني فهمت. جرب: "مواعيد الصلاة"، "افتح سورة يس"، "إزاي الحجب شغال؟"',
    'قولي تاني بطريقة تانية. أنا شغال في القرآن، مواقيت الصلاة، والحجب.',
    'ممكن أساعدك في حاجة من دول؟ مواعيد الصلاة · فتح سورة · الحجب.'
  ]) };
}


/* ===== free-text layer (offline, religious domain only) ===== */
const HBOOKS = [['bukhari','بخاري'],['muslim','مسلم'],['abudawud','داود'],['tirmidhi','ترمذي'],['nasai','نسائي'],['ibnmajah','ماجه'],['malik','مالك']];
const D2N = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
function hijriText() {
  try { return 'التاريخ الهجري: ' + new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura', { dateStyle: 'full' }).format(new Date()); }
  catch (e) { return 'مقدرش أحسب التاريخ الهجري على الجهاز ده.'; }
}
function pickAdhkar(kind) {
  return loadJSON('adhkar.json').then(all => {
    const want = kind === 'm' ? [0, 1] : [0, 2];
    const it = all.filter(x => want.indexOf(x.ty) >= 0);
    const x = it[Math.floor(Math.random() * it.length)];
    return { text: (kind === 'm' ? 'من أذكار الصباح:\n\n' : 'من أذكار المساء:\n\n') + x.t + '\n\nالمصدر: ' + x.src };
  });
}
function pickDua() {
  return loadJSON('duas.json').then(all => { const x = all[Math.floor(Math.random() * all.length)]; return { text: x.t + '\n\n' + x.src }; });
}
function hadithLookup(t, raw) {
  const bk = HBOOKS.find(b => t.indexOf(b[1]) >= 0);
  const m = D2N(raw).match(/\d+/);
  if (bk && m) {
    const n = +m[0];
    return hLoadCol(bk[0]).then(d => {
      const i = d.items.find(x => x[0] === n);
      if (!i) return { text: 'الحديث رقم ' + ar(n) + ' مش موجود في ' + d.name + ' ضمن الأحاديث الصحيحة اللي في التطبيق.' };
      return { text: i[2] + '\n\n' + d.name + '، حديث رقم ' + ar(i[0]) + '\n' + i[3] };
    });
  }
  const q = normAr(raw.replace(/(حديث|احاديث|أحاديث|عن|في|عايز|اعطني|هات|لي|لو سمحت)/g, ' ')).trim();
  if (q.length < 3) return Promise.resolve({ text: 'اكتب موضوع الحديث، مثلًا: حديث عن الصدق. أو رقم الحديث مع الكتاب، مثلًا: حديث ١ البخاري.' });
  const words = q.split(/\s+/).filter(w => w.length > 1);
  return Promise.all([hLoadCol('bukhari'), hLoadCol('muslim')]).then(cols => {
    for (const d of cols) {
      const f = d.items.filter(i => { const n = normAr(i[2]); return words.every(w => n.indexOf(w) >= 0); });
      if (f.length) { const i = f[Math.floor(Math.random() * Math.min(f.length, 40))];
        return { text: i[2] + '\n\n' + d.name + '، حديث رقم ' + ar(i[0]) + '\n' + i[3] + '\n\n(لقيت ' + ar(f.length) + ' حديث. تقدر تدور في كل الكتب من تاب الأحاديث.)' }; }
    }
    return { text: 'مالقيتش حديث صحيح بالكلمات دي في البخاري ومسلم. جرب كلمة تانية، أو دوّر في تاب الأحاديث.' };
  });
}
function ayahLookup(raw) {
  const m = D2N(raw).match(/(\d+)\s*[:\s]\s*(\d+)/);
  if (!m || !Q) return null;
  const s = Q[+m[1] - 1]; if (!s) return null;
  const a = s.ayahs[+m[2] - 1]; if (!a) return { text: 'السورة دي فيها ' + ar(s.ayahs.length) + ' آية بس.' };
  return { text: a + '\n\n— ' + s.name.replace(/^سُورَةُ\s*/, '') + '، آية ' + ar(+m[2]) };
}
const BASE_REPLY = reply;
reply = function (text) {
  const t = normAr(text);
  if (/(حلال|حرام|فتوي|فتوى|يجوز|طلاق|ميراث|زكاه|حكم)/.test(t))
    return { text: 'الأسئلة اللي فيها حكم شرعي محتاجة شيخ يعرف حالتك. اسأل شيخ أو دار الإفتاء. أنا بساعدك في القرآن والصلاة والأذكار والأدعية والأحاديث والحجب.' };
  if (/(تاريخ|هجري|هجريه|التاريخ)/.test(t)) return { text: hijriText() };
  if (/(اذكار الصباح|ذكر الصباح|اذكار صباح)/.test(t)) return pickAdhkar('m');
  if (/(اذكار المساء|ذكر المساء|اذكار مساء)/.test(t)) return pickAdhkar('e');
  if (/(اذكار|ذكر|اذكر)/.test(t)) return { text: 'عندي أذكار الصباح وأذكار المساء. اكتب "أذكار الصباح" أو "أذكار المساء"، أو افتح تاب الأذكار.' };
  if (/(دعاء|ادعيه|دعا)/.test(t) && !/(ادعيلي)/.test(t)) return pickDua();
  if (/(حديث|احاديث)/.test(t)) return hadithLookup(t, text);
  const ay = (/(اية|ايه|آية)/.test(t) || /\d+\s*[:]\s*\d+/.test(D2N(text))) ? ayahLookup(text) : null;
  if (ay) return ay;
  const r = BASE_REPLY(text);
  if (r && /^(مش متأكد|قولي تاني|ممكن أساعدك)/.test(r.text))
    return { text: 'أنا بتكلم في ده بس: القرآن (افتح سورة، آية ٢:٢٥٥)، مواعيد الصلاة، الأذكار، الأدعية، الأحاديث الصحيحة (حديث ١ البخاري، أو حديث عن الصدق)، التاريخ الهجري، وإزاي الحجب شغال.' };
  return r;
};

function chatLog() { return store.get('chat', []); }
function saveChat(l) { store.set('chat', l.slice(-60)); }

function renderChat(fresh) {
  const box = $('#chatLog');
  const l = chatLog();
  if (!l.length) {
    l.push({ me: false, t: 'أهلاً\nأنا واعي. اسألني عن مواعيد الصلاة، افتح أي سورة، أو اسألني إزاي الحجب شغال.' });
    saveChat(l);
  }
  box.innerHTML = l.map(m => `<div class="msg ${m.me ? 'me' : 'ai'}">${m.me ? '' : '<div class="who">واعي</div>'}${esc(m.t)}</div>`).join('');
  if (fresh) box.scrollTop = box.scrollHeight;
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function sendChat(text) {
  text = (text || '').trim(); if (!text) return;
  const l = chatLog();
  l.push({ me: true, t: text }); saveChat(l); renderChat();
  Promise.resolve().then(() => reply(text)).catch(() => ({ text: 'حصلت مشكلة وأنا بدوّر. جرب تاني.' })).then(r => setTimeout(() => {
    const l2 = chatLog(); l2.push({ me: false, t: r.text }); saveChat(l2); renderChat();
    if (r.action) setTimeout(r.action, 350);
  }, 300));
}
$('#chatSend').addEventListener('click', () => { const v = $('#chatInput').value; $('#chatInput').value = ''; sendChat(v); });
$('#chatInput').addEventListener('focus', () => document.body.classList.add('kb'));
$('#chatInput').addEventListener('blur', () => document.body.classList.remove('kb'));
$('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') { const v = e.target.value; e.target.value = ''; sendChat(v); } });
$$('#quickChips button').forEach(b => b.addEventListener('click', () => sendChat(b.dataset.q)));

/* ============ countdown / init ============ */
function tick() {
  const np = nextPrayer(lat(), lon(), method());
  const ms = np.p.at.getTime() - Date.now();
  const mins = Math.max(0, Math.round(ms / 60000));
  const hh = Math.floor(mins / 60), mm = mins % 60;
  $('#countdown').textContent = hh > 0 ? `فاضل ${ar(hh)} س و${ar(mm)} د` : `فاضل ${ar(mm)} دقيقة`;
  const today = prayerList(new Date(), lat(), lon(), method()).filter(p => p.key !== 'sunrise');
  let prev = null;
  for (const p of today) if (p.at <= new Date()) prev = p;
  const total = prev ? (np.p.at - prev.at) : (np.p.at - new Date().setHours(0, 0, 0, 0));
  const done = prev ? (Date.now() - prev.at.getTime()) : 0;
  const frac = Math.max(0, Math.min(1, done / total));
  $('#ringfg').style.strokeDashoffset = String(327 * frac);
}

function applyInfo() {
  if (!bridge || !bridge.getInfo) return;
  try {
    const j = JSON.parse(bridge.getInfo() || '{}');
    INFO = Object.assign(INFO, j);
    if (j.lat && j.lat !== 0) { store.set('lat', j.lat); store.set('lon', j.lon); store.set('gps', true); }
    if (j.dnsOk) store.set('dnsOk', true);
  } catch (e) {}
}

function init() {
  applyInfo();
  if (bridge && bridge.setCustomBlocked) pushCustom();
  loadQuran().then(() => {
    renderSurahList();
    renderHome();
    if (bridge && bridge.requestLocation && INFO.locGranted && (!store.get('locSet', false) || store.get('gps', false))) setTimeout(() => bridge.requestLocation(), 600);
    if (store.get('firstRun', true)) {
      store.set('firstRun', false);
      /* permissions are requested natively at launch */
    }
  }).catch(() => { $('#surahList').innerHTML = '<div class="hint">القرآن مش متحمّل.</div>'; });
  renderHome();
  renderSalah();
  renderBlock();
  renderChat(true);
  tick(); setInterval(tick, 20000);
  schedule();
  if (bridge && bridge.requestNotifPermission) bridge.requestNotifPermission();
}

window.__blockedCount = n => { INFO.blocked = n; const el = $('#blockCount'); if (el) el.textContent = ar(n); };
window.__dnsChanged = (name, ok) => { INFO.dns = name; INFO.dnsOk = ok; renderBlock(); };

document.addEventListener('DOMContentLoaded', init);
if (document.readyState !== 'loading') init();

/* ============ hadith ============ */
const H = { idx: null, cache: {}, col: null, book: null, page: 0, q: '' };
const HPER = 25;
function hLoadIdx() { return H.idx ? Promise.resolve(H.idx) : loadJSON('hadith-index.json').then(d => (H.idx = d)); }
function hLoadCol(k) { return H.cache[k] ? Promise.resolve(H.cache[k]) : loadJSON('hadith-' + k + '.json').then(d => (H.cache[k] = d)); }
function hRender() {
  const list = $('#hList'), crumb = $('#hCrumb');
  $('#hPager').style.display = 'none'; $('#hSearchWrap').style.display = 'none';
  if (!H.col) {
    crumb.textContent = '';
    hLoadIdx().then(idx => {
      list.innerHTML = idx.map(c => `<div class="srow" data-k="${c.k}"><div style="flex:1 1 auto"><div class="sname">${c.name}</div><div class="smeta">${ar(c.count)} حديث صحيح${c.mode === 'all' ? '' : ' من ' + ar(c.total)}</div></div></div>`).join('');
      $$('.srow', list).forEach(r => r.addEventListener('click', () => { H.col = r.dataset.k; H.book = null; H.page = 0; H.q = ''; hRender(); }));
    }).catch(() => loadFail(list, 'الأحاديث'));
    return;
  }
  list.innerHTML = '<div class="hint">بتحميل…</div>';
  hLoadCol(H.col).then(d => {
    $('#hSearchWrap').style.display = 'block';
    if (H.book === null && !H.q) {
      crumb.innerHTML = `<a href="#" id="hUp1">← الكتب</a> · ${d.name}`;
      list.innerHTML = Object.keys(d.books).map(b => {
        const n = d.items.filter(i => String(i[1]) === b).length;
        return `<div class="srow" data-b="${b}"><div class="snum">${ar(b)}</div><div style="flex:1 1 auto"><div class="sname">${(d.booksAr && d.booksAr[b]) || 'كتاب رقم ' + ar(b)}</div><div class="smeta">${ar(n)} حديث</div></div></div>`;
      }).join('');
      $$('.srow', list).forEach(r => r.addEventListener('click', () => { H.book = r.dataset.b; H.page = 0; hRender(); }));
      $('#hUp1').addEventListener('click', e => { e.preventDefault(); H.col = null; hRender(); });
      return;
    }
    let items = d.items;
    if (H.q) { const nq = normAr(H.q); items = items.filter(i => normAr(i[2]).indexOf(nq) >= 0); crumb.innerHTML = `<a href="#" id="hUp2">← ${d.name}</a> · نتائج البحث: ${ar(items.length)}`; }
    else { items = items.filter(i => String(i[1]) === H.book); crumb.innerHTML = `<a href="#" id="hUp2">← ${d.name}</a> · ${(d.booksAr && d.booksAr[H.book]) || 'كتاب رقم ' + ar(H.book)}`; }
    const pages = Math.max(1, Math.ceil(items.length / HPER)); H.page = Math.min(H.page, pages - 1);
    const sl = items.slice(H.page * HPER, H.page * HPER + HPER);
    list.innerHTML = sl.map(i => `<div class="hcard"><div class="htext">${esc(i[2])}</div><div class="hsrc"><span>${d.name}</span><span>حديث رقم ${ar(i[0])}</span><span class="gr">${i[3]}</span></div></div>`).join('') || '<div class="hint">مفيش نتايج.</div>';
    $('#hPager').style.display = 'flex'; $('#hPos').textContent = `${ar(H.page + 1)} / ${ar(pages)}`;
    $('#hUp2').addEventListener('click', e => { e.preventDefault(); H.book = null; H.q = ''; $('#hSearch').value = ''; hRender(); });
    $('#screens').scrollTop = 0;
  }).catch(() => loadFail(list, 'الأحاديث'));
}
$('#hPrev').addEventListener('click', () => { if (H.page > 0) { H.page--; hRender(); } });
$('#hNext').addEventListener('click', () => { H.page++; hRender(); });
let hT; $('#hSearch').addEventListener('input', e => { clearTimeout(hT); hT = setTimeout(() => { H.q = e.target.value.trim(); H.page = 0; hRender(); }, 350); });

/* ============ adhkar / duas / theme ============ */
let ADK = null, DUA = null;
const dayKey = () => new Date().toISOString().slice(0, 10);
function adRender(kind) {
  const box = $('#' + kind + 'List');
  (ADK ? Promise.resolve(ADK) : loadJSON('adhkar.json').then(d => (ADK = d))).then(all => {
    const want = kind === 'morning' ? [0, 1] : [0, 2];
    const items = all.filter(x => want.indexOf(x.ty) >= 0);
    const st = store.get('adk.' + kind + '.' + dayKey(), {});
    box.innerHTML = items.map((x, i) => { const left = st[i] === undefined ? x.n : st[i];
      return `<div class="dcard${left === 0 ? ' done' : ''}" data-i="${i}"><div class="dcnt">${ar(left)}</div><div class="dtext">${esc(x.t)}</div><div class="dsrc">${x.n > 1 ? 'التكرار: ' + ar(x.n) + ' مرات<br>' : ''}المصدر: ${esc(x.src)}</div></div>`; }).join('');
    $$('.dcard', box).forEach(c => c.addEventListener('click', () => {
      const i = +c.dataset.i, s2 = store.get('adk.' + kind + '.' + dayKey(), {});
      const cur = s2[i] === undefined ? items[i].n : s2[i]; s2[i] = Math.max(0, cur - 1);
      store.set('adk.' + kind + '.' + dayKey(), s2); adRender(kind);
    }));
  }).catch(() => loadFail(box, 'الأذكار'));
}
function duaRender() {
  (DUA ? Promise.resolve(DUA) : loadJSON('duas.json').then(d => (DUA = d))).then(all => {
    $('#duasList').innerHTML = all.map(x => `<div class="dcard"><div class="dtext">${esc(x.t)}</div><div class="dsrc">${esc(x.src)}</div></div>`).join('');
  }).catch(() => loadFail($('#duasList'), 'الأدعية'));
}
function applyTheme() {
  const m = store.get('theme', 'dark');
  const light = m === 'light' || (m === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
  const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = light ? '#f5f1e6' : '#0a1512';
  if (bridge && bridge.setBars) { try { bridge.setBars(light); } catch (e) {} }
}
function themeRender() { const m = store.get('theme', 'dark'); $$('#themeChips button').forEach(b => b.classList.toggle('on', b.dataset.th === m)); }
$$('#themeChips button').forEach(b => b.addEventListener('click', () => { store.set('theme', b.dataset.th); applyTheme(); themeRender(); }));
applyTheme();
