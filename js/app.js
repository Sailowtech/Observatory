// Sailowtech Observatory : pages Carte, Stations, Campagnes, Contribuer, Validation, Données, et une fiche par jeu de données.
(function () {
  const { CONFIG, createBackend, readTable, runChecks, createMap, point, line, profileChart, seriesChart, stationChart, resizeCharts } = Obs;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = 'Europe/Zurich';
const fDate = t => new Date(t).toLocaleDateString('fr-CH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });
const fDT = t => new Date(t).toLocaleString('fr-CH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ });
const n0 = v => Math.round(v).toLocaleString('fr-CH');
const n1 = v => (+(+v).toFixed(1)).toLocaleString('fr-CH');
const n2 = v => (+(+v).toFixed(2)).toLocaleString('fr-CH');
const key = (lat, lon) => (+lat).toFixed(5) + ',' + (+lon).toFixed(5);
const KIND = { profile: 'Profils verticaux', track: 'Trajet', fixed: 'Station fixe' };
const STATUS = { validated: 'Validé', pending: 'En attente', rejected: 'Rejeté' };
const ROLE = { contributor: 'contributeur', validator: 'validateur', admin: 'administrateur' };
const ICON = { ok: '✓', info: 'i', warn: '!', err: '✕' };
const badge = s => `<span class="badge b-${s}">${STATUS[s]}</span>`;

const S = { be: null, view: 'carte', fmap: null, issues: [], cat: {}, camps: [], stations: [], perm: [], latest: [], period: '7j', sv: null, newKey: null, user: null, profile: null, sel: null, pv: null, cache: new Map(), text: '', file: null, table: null, checks: [], map: null, fitted: false };
const isVal = () => ['validator', 'admin'].includes(S.profile?.role);
const isAdmin = () => S.profile?.role === 'admin';
// Le panneau de mesures s'affiche sur la carte, ou dans l'onglet Graphique d'une fiche
const panelEl = () => S.view === 'fiche' ? $('#fpanel') : $('#panel');
const curMap = () => S.view === 'fiche' ? S.fmap : S.map;
const camp = id => S.camps.find(c => c.id === id);
const pub = () => S.camps.filter(c => c.status === 'validated');
const stOf = cid => S.stations.filter(s => s.campaign_id === cid);
const nOf = cid => stOf(cid).reduce((a, s) => a + +s.n, 0);
const permSt = sid => S.perm.find(s => s.id === sid);
const latestOf = sid => S.latest.filter(m => m.station_id === sid);
const lastTime = sid => latestOf(sid).reduce((a, m) => !a || m.time > a ? m.time : a, null);
const isLive = st => { const t = lastTime(st.id); return !!t && Date.now() - Date.parse(t) < Math.max(3 * st.interval_s, 1800) * 1000; };
const posOf = st => {                       // station mobile : dernière position connue
  if (st.lat != null) return [st.lat, st.lon];
  const m = latestOf(st.id).filter(m => m.lat != null).sort((a, b) => a.time < b.time ? 1 : -1)[0];
  return m ? [m.lat, m.lon] : null;
};
function fAgo(t) {
  const s = (Date.now() - Date.parse(t)) / 1000;
  if (s < 90) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400 * 1.5) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86400)} jours`;
}
const startOf = cid => stOf(cid).reduce((a, s) => !a || s.t_start < a ? s.t_start : a, null);

function rows(cid) {
  if (!S.cache.has(cid)) S.cache.set(cid, S.be.measurements(cid).catch(e => { S.cache.delete(cid); throw e; }));
  return S.cache.get(cid);
}
function toast(t) {
  const e = $('#toast'); e.textContent = t; e.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => e.classList.remove('on'), 3000);
}
const fail = (e, where) => { console.error(e); toast(`${where} : ${e.message || e}`); };

// ---------------------------------------------------------------- en-tête
function renderHeader() {
  const val = pub(), n = val.reduce((a, c) => a + nOf(c.id), 0);
  const pend = S.camps.filter(c => c.status === 'pending').length + S.issues.filter(i => i.status === 'open').length;
  $('#kpis').innerHTML = `<div class="kpi"><b>${val.length}</b><span>campagnes validées</span></div>
    <div class="kpi"><b>${n0(n)}</b><span>mesures ouvertes</span></div>
    <div class="kpi"><b>${S.perm.filter(isLive).length}</b><span>station${S.perm.filter(isLive).length > 1 ? 's' : ''} en direct</span></div>
    ${isVal() ? `<div class="kpi${pend ? ' hot' : ''}"><b>${pend}</b><span>à relire</span></div>` : ''}`;
  $('#nav-val').hidden = !isVal();
  $('#nav-mem').hidden = !isAdmin();
  $('#npend').textContent = pend; $('#npend').hidden = !pend || !isVal();
  const a = $('#auth');
  if (S.be.mode === 'demo') a.innerHTML = `<span>Démo (${ROLE[S.profile.role]})</span>`;
  else if (S.user) a.innerHTML = `<span>${esc(S.profile?.display_name || S.user.email)} (${ROLE[S.profile?.role] || 'contributeur'})</span><button id="logout">Se déconnecter</button>`;
  else a.innerHTML = `<a href="#contribuer">Se connecter</a>`;
}

// ---------------------------------------------------------------- carte
function renderCampSelect() {
  const f = $('#f-camp'), cur = f.value;
  f.innerHTML = '<option value="all">Toutes</option>' + pub().slice().sort((a, b) => (startOf(b.id) || '').localeCompare(startOf(a.id) || ''))
    .map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  f.value = [...f.options].some(o => o.value === cur) ? cur : 'all';
}
function visible() {
  const f = $('#f-camp').value;
  const k = { profile: $('#k-profile').checked, track: $('#k-track').checked, fixed: $('#k-fixed').checked };
  return pub().filter(c => (f === 'all' || c.id === f) && k[c.kind]);
}
function renderMap(fit) {
  const vis = visible(), points = [], lines = [], coords = [];
  for (const c of vis) {
    const st = stOf(c.id);
    st.forEach(s => coords.push([s.lon, s.lat]));
    if (c.kind === 'track' && st.length > 1) {
      lines.push(line(st.slice().sort((a, b) => a.t_start < b.t_start ? -1 : 1).map(s => [s.lon, s.lat]), { cid: c.id, kind: 'track', sel: S.sel?.cid === c.id }));
    } else st.forEach(s => points.push(point(s.lon, s.lat, { cid: c.id, kind: c.kind, lat: s.lat, lon: s.lon })));
  }
  S.map.setData({ points, lines });
  const showSt = $('#k-fixed').checked && $('#f-camp').value === 'all';
  const st = showSt ? S.perm.map(s => ({ s, p: posOf(s) })).filter(x => x.p) : [];
  st.forEach(x => coords.push([x.p[1], x.p[0]]));
  S.map.setStations(st.map(({ s, p }) => {
    const v = ['air_temperature', 'temperature', 'co2'].map(n => latestOf(s.id).find(m => m.variable === n)).find(Boolean);
    return { sid: s.id, name: s.name, lat: p[0], lon: p[1], live: isLive(s), label: v ? `${n1(v.value)} ${S.cat[v.variable]?.unit || ''}` : '' };
  }));
  S.map.select(S.sel);
  if (!(S.sel?.kind === 'track' && vis.some(c => c.id === S.sel.cid))) { S.map.values([]); legend(S.sel?.kind === 'station' ? { station: true } : undefined); }
  if (fit) S.map.fit(coords);
}
function legend(range) {
  const el = S.view === 'fiche' ? $('#flegend') : $('#legend');
  if (!el) return;
  el.innerHTML = range?.station
    ? `<span>Courbe : mesures valables. Points orange : douteuses. Croix rouges : mauvaises, écartées.</span>`
    : range
    ? `<span>${esc(range.label)}</span><span>${n2(range.min)}</span><span class="grad" aria-hidden="true"></span><span>${n2(range.max)} ${esc(range.unit)}</span>`
    : `<span>Cliquez sur un point pour voir ses mesures.</span>`;
}
function select(s) {
  S.sel = s;
  renderMap(false);
  renderPanel();
}
function openCampaign(cid) {
  const c = camp(cid), st = stOf(cid);
  if (!c || !st.length) return;
  $('#f-camp').value = c.status === 'validated' ? cid : 'all';
  for (const k of ['profile', 'track', 'fixed']) $('#k-' + k).checked = true;
  S.sel = { cid, kind: c.kind, lat: st[0].lat, lon: st[0].lon };
  location.hash = 'carte';
  renderMap(true);
  renderPanel();
}

let panelTok = 0;
async function renderPanel() {
  const tok = ++panelTok, p = panelEl();
  if (!p) return;
  if (S.sel?.kind === 'station' && permSt(S.sel.sid)) return renderStationPanel(tok);
  delete p.dataset.sid;
  const c = S.sel && camp(S.sel.cid);
  if (!c) {
    const latest = pub().slice().sort((a, b) => (startOf(b.id) || '').localeCompare(startOf(a.id) || '')).slice(0, 6);
    const sts = S.perm.filter(s => posOf(s));
    p.innerHTML = `${sts.length ? `<h2>Stations</h2><ul class="latest">${sts.map(s => `<li><button data-station="${esc(s.id)}"><b>${esc(s.name)} ${isLive(s) ? '<span class="badge b-live">En direct</span>' : ''}</b><span class="note">${tilesLine(s.id)}</span></button></li>`).join('')}</ul>` : ''}
      <h2${sts.length ? ' class="gap"' : ''}>Dernières campagnes</h2>
      <ul class="latest">${latest.map(c => `<li><button data-open="${esc(c.id)}"><b>${esc(c.name)}</b><span class="note">${KIND[c.kind]}, ${startOf(c.id) ? fDate(startOf(c.id)) : ''}, ${esc(c.organization)}</span></button></li>`).join('') || '<li>Aucune campagne validée pour l’instant.</li>'}</ul>`;
    return;
  }
  if (!S.cache.has(c.id)) p.innerHTML = '<p class="note">Chargement des mesures…</p>';
  let R;
  try { R = await rows(c.id); } catch (e) { p.innerHTML = `<p>Impossible de charger les mesures : ${esc(e.message)}</p>`; return; }
  if (tok !== panelTok) return;
  R = R.filter(r => r.quality_flag !== 4);

  let here = R, stationIdx = 0, nSt = 1;
  if (c.kind === 'profile') {
    const keys = [...new Set(R.map(r => key(r.lat, r.lon)))];
    nSt = keys.length;
    const k = keys.includes(key(S.sel.lat, S.sel.lon)) ? key(S.sel.lat, S.sel.lon) : keys[0];
    stationIdx = keys.indexOf(k);
    here = R.filter(r => key(r.lat, r.lon) === k);
  }
  const vars = [...new Set(here.map(r => r.variable))].filter(v => S.cat[v]);
  if (!vars.includes(S.pv)) S.pv = vars[0];
  const V = S.cat[S.pv] || { label: S.pv, unit: '' };
  const times = here.map(r => r.time).sort();
  const depths = here.filter(r => r.depth_m != null).map(r => +r.depth_m);
  const f = here[0] || {};

  p.innerHTML = `<h2>${esc(c.name)}</h2>
    <p>${KIND[c.kind]}${c.kind === 'profile' && nSt > 1 ? `, station ${stationIdx + 1} sur ${nSt}` : ''} ${badge(c.status)}</p>
    <div class="meta">
      <div><span>${c.kind === 'profile' ? 'Date' : 'Période'}</span><b>${times.length ? fDT(times[0]) + (c.kind === 'profile' ? '' : ' – ' + fDT(times.at(-1))) : '–'}</b></div>
      ${c.kind !== 'track' ? `<div><span>Position</span><b>${(+f.lat).toFixed(3)} N, ${(+f.lon).toFixed(3)} E</b></div>` : ''}
      ${depths.length ? `<div><span>Profondeur max</span><b>${n2(Math.max(...depths))} m</b></div>` : ''}
      <div><span>Organisation</span><b>${esc(c.organization)}</b></div>
      <div><span>Instrument</span><b>${esc(c.instrument)}${c.serial_number ? ` (${esc(c.serial_number)})` : ''}</b></div>
      <div><span>Étalonnage</span><b>${c.calibration_date ? fDate(c.calibration_date + 'T12:00:00Z') : 'non indiqué'}</b></div>
    </div>
    <div class="seg" role="group" aria-label="Variable">${vars.map(v => `<button data-pv="${esc(v)}" aria-pressed="${v === S.pv}">${esc(S.cat[v].label)}</button>`).join('')}</div>
    <div id="pchart" class="chart"></div>
    <p class="insight" id="insight"></p>
    ${c.description ? `<p class="note">${esc(c.description)}</p>` : ''}
    <div class="row">${S.view === 'fiche' ? '' : `<a class="btn" href="${ficheHash({ kind: 'campaign', id: c.id })}">Fiche complète</a>`}<button data-dl="${esc(c.id)}">Télécharger le CSV</button><button data-cite="${esc(c.id)}">Citer</button><button data-report="campaign:${esc(c.id)}">Signaler un problème</button></div>
    <p class="note">Licence ${esc(c.license)}.</p>`;

  const sel = here.filter(r => r.variable === S.pv);
  const vals = sel.map(r => +r.value);
  const el = $('#pchart'), ins = $('#insight');
  if (c.kind === 'profile' && sel.some(r => r.depth_m != null)) {
    const groups = new Map();
    R.filter(r => r.variable === S.pv && r.depth_m != null).forEach(r => {
      const k = key(r.lat, r.lon); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r);
    });
    const mainK = key(f.lat, f.lon);
    const traces = [...groups].map(([k, g], i) => {
      g.sort((a, b) => a.depth_m - b.depth_m);
      return { name: `Station ${i + 1}`, x: g.map(r => r.value), y: g.map(r => r.depth_m), main: k === mainK };
    });
    profileChart(el, traces, `${V.label} (${V.unit})`, V.unit);
    const m = sel.slice().sort((a, b) => a.depth_m - b.depth_m);
    let best = null;
    if (S.pv === 'temperature') {
      for (let i = 1; i < m.length; i++) {
        const dz = m[i].depth_m - m[i - 1].depth_m; if (dz <= 0) continue;
        const g = (m[i - 1].value - m[i].value) / dz;
        if (!best || g > best.g) best = { g, z: (m[i].depth_m + m[i - 1].depth_m) / 2 };
      }
    }
    ins.textContent = best && best.g > .3
      ? `Thermocline vers ${n0(best.z)} m : l’eau passe de ${n2(m[0].value)} °C en surface à ${n2(m.at(-1).value)} °C au fond.`
      : `${V.label} : ${n2(m[0].value)} ${V.unit} à ${n2(m[0].depth_m)} m, ${n2(m.at(-1).value)} ${V.unit} à ${n2(m.at(-1).depth_m)} m.${S.pv === 'temperature' ? ' Pas de thermocline marquée.' : ''}`;
    ins.insertAdjacentHTML('afterend', nSt > 1 ? `<p class="note">En orange, cette station. En gris, ${nSt === 2 ? 'l’autre station' : `les ${nSt - 1} autres stations`} de la campagne.</p>` : '');
  } else {
    const s = sel.slice().sort((a, b) => a.time < b.time ? -1 : 1);
    seriesChart(el, [{ name: V.label, x: s.map(r => r.time), y: s.map(r => r.value) }], `${V.label} (${V.unit})`, V.unit);
    const mean = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    ins.textContent = vals.length ? `${V.label} : moyenne ${n2(mean)} ${V.unit}, de ${n2(Math.min(...vals))} à ${n2(Math.max(...vals))} ${V.unit} (${n0(vals.length)} mesures).` : 'Aucune mesure pour cette variable.';
  }
  if (c.kind === 'track') {
    const lo = Math.min(...vals), hi = Math.max(...vals);
    curMap().values(sel.map(r => point(+r.lon, +r.lat, { cid: c.id, kind: 'track', t: hi > lo ? (r.value - lo) / (hi - lo) : .5 })));
    legend({ label: V.label, min: lo, max: hi, unit: V.unit });
  }
}

// ---------------------------------------------------------------- stations en continu
const PERIODS = { '24h': ['24 heures', 864e5], '7j': ['7 jours', 7 * 864e5], '30j': ['30 jours', 30 * 864e5], '1an': ['1 an', 365 * 864e5] };
const FLAG = { 1: 'bonne', 3: 'douteuse', 4: 'mauvaise' };
const flagN = (f, n) => FLAG[f] + (n > 1 ? 's' : '');
const tilesLine = sid => latestOf(sid).filter(m => S.cat[m.variable]).map(m => `${esc(S.cat[m.variable].label)} ${n1(m.value)} ${esc(S.cat[m.variable].unit)}`).join(' ; ') || 'Pas encore de mesures';
// Mesures brutes tant qu'il y en a moins de 2500 sur la période, sinon moyennes horaires, puis journalières
const bucketFor = (st, ms) => [0, 3600, 86400].find(b => ms / 1000 / Math.max(b, st.interval_s) <= 2500) ?? 86400;
const BUCKET = { 3600: 'moyennes horaires', 86400: 'moyennes journalières' };
const varsOf = st => [...new Set(st.deployments.flatMap(d => d.variables))].filter(v => S.cat[v]);

function openStation(sid) {
  const st = permSt(sid), p = st && posOf(st);
  if (!st) return;
  $('#f-camp').value = 'all'; $('#k-fixed').checked = true;
  S.sel = { sid, kind: 'station', lat: p?.[0] ?? null, lon: p?.[1] ?? null };
  location.hash = 'carte';
  renderMap(false); renderPanel();
}

async function renderStationPanel(tok) {
  const p = panelEl(), st = permSt(S.sel.sid), vars = varsOf(st);
  if (!vars.includes(S.sv)) S.sv = vars.find(v => latestOf(st.id).some(m => m.variable === v)) || vars[0];
  const V = S.cat[S.sv] || { label: '', unit: '' }, live = isLive(st), last = lastTime(st.id), pos = posOf(st);
  const [plabel, span] = PERIODS[S.period], t1 = new Date(Date.now() + 6e4).toISOString(), t0 = new Date(Date.now() - span).toISOString();
  const bucket = bucketFor(st, span);
  if (p.dataset.sid !== st.id) p.innerHTML = '<p class="note">Chargement…</p>';
  p.dataset.sid = st.id;
  let R = [];
  try { if (S.sv) R = await S.be.series(st.id, S.sv, t0, t1, bucket); } catch (e) { p.innerHTML = `<p>Impossible de charger la série : ${esc(e.message)}</p>`; return; }
  if (tok !== panelTok) return;

  const tiles = latestOf(st.id).filter(m => S.cat[m.variable]).sort((a, b) => vars.indexOf(a.variable) - vars.indexOf(b.variable));
  p.innerHTML = `<h2>${esc(st.name)}</h2>
    <p>${st.kind === 'mobile' ? 'Station mobile' : 'Station en continu'} ${live ? '<span class="badge b-live">En direct</span>' : `<span class="badge b-rejected">${last ? 'Silencieuse' : 'Pas encore de mesures'}</span>`}
    ${last ? `<span class="note">dernière mesure ${fAgo(last)}</span>` : ''}</p>
    ${tiles.length ? `<div class="tiles" role="group" aria-label="Variable">${tiles.map(m => `<button data-sv="${esc(m.variable)}" aria-pressed="${m.variable === S.sv}"><span>${esc(S.cat[m.variable].label)}</span><b>${n1(m.value)} <small>${esc(S.cat[m.variable].unit)}</small></b>${m.quality_flag === 3 ? '<em>douteuse</em>' : ''}</button>`).join('')}</div>` : ''}
    ${vars.length ? `${tiles.length ? '' : `<div class="seg" role="group" aria-label="Variable">${vars.map(v => `<button data-sv="${esc(v)}" aria-pressed="${v === S.sv}">${esc(S.cat[v].label)}</button>`).join('')}</div>`}
    <div class="seg" role="group" aria-label="Période">${Object.entries(PERIODS).map(([k, [l]]) => `<button data-period="${k}" aria-pressed="${k === S.period}">${l}</button>`).join('')}</div>
    <div id="pchart" class="chart"></div><p class="insight" id="insight"></p>` : '<p class="note">Aucun instrument installé : ajoutez-en un depuis la page Stations.</p>'}
    <div class="meta">
      ${pos ? `<div><span>Position${st.kind === 'mobile' ? ' (dernière)' : ''}</span><b>${(+pos[0]).toFixed(3)} N, ${(+pos[1]).toFixed(3)} E</b></div>` : ''}
      ${st.elevation_m != null ? `<div><span>Altitude</span><b>${n0(st.elevation_m)} m</b></div>` : ''}
      <div><span>Cadence prévue</span><b>${st.interval_s >= 60 ? `toutes les ${n0(st.interval_s / 60)} min` : `toutes les ${st.interval_s} s`}</b></div>
      <div><span>Organisation</span><b>${esc(st.organization)}</b></div>
    </div>
    <h3 class="h4">Instruments</h3>${depsHTML(st, false)}
    ${st.description ? `<p class="note">${esc(st.description)}</p>` : ''}
    <div class="row" style="margin-top:12px">${S.view === 'fiche' ? '' : `<a class="btn" href="${ficheHash({ kind: 'station', slug: st.slug })}">Fiche complète</a>`}${vars.length ? `<button data-sdl="${esc(st.id)}">CSV de la période</button>` : ''}<button data-scite="${esc(st.id)}">Citer</button><button data-report="station:${esc(st.id)}">Signaler un problème</button></div>
    <p class="note">Licence ${esc(st.license)}.</p>
    ${isVal() && vars.length ? flagFormHTML(st) : ''}`;
  if (!vars.length) return;

  // Série : on coupe la ligne aux trous (plus de 3 intervalles sans mesure)
  const step = Math.max(bucket, st.interval_s) * 1000 * 3, x = [], y = [], lo = [], hi = [], flagged = [], gaps = [];
  let prev = null;
  for (const r of R) {
    const t = Date.parse(r.time);
    if (r.quality_flag >= 3) { flagged.push({ x: r.time, y: r.value, flag: r.quality_flag, reason: r.qc_reason }); continue; }
    if (prev && t - prev > step) { x.push(new Date(prev + 1000).toISOString()); y.push(null); lo.push(null); hi.push(null); gaps.push([prev, t]); }
    x.push(r.time); y.push(r.value); lo.push(r.vmin); hi.push(r.vmax); prev = t;
  }
  stationChart($('#pchart'), { x, y, ...(bucket ? { lo, hi } : {}), flagged }, `${V.label} (${V.unit})`, V.unit);
  const vals = y.filter(v => v != null), los = bucket ? lo.filter(v => v != null) : vals, his = bucket ? hi.filter(v => v != null) : vals;
  const why = {};
  flagged.forEach(f => { const k = f.flag + '|' + (f.reason || ''); why[k] = (why[k] || 0) + 1; });
  const big = gaps.filter(([a, b]) => b - a >= 36e5);
  $('#insight').innerHTML = !vals.length ? `Aucune mesure valable sur ${plabel}.`
    : `${esc(V.label)} sur ${plabel}${bucket ? ` (${BUCKET[bucket]})` : ''} : moyenne ${n2(vals.reduce((a, b) => a + b, 0) / vals.length)} ${esc(V.unit)}, de ${n2(Math.min(...los))} à ${n2(Math.max(...his))} ${esc(V.unit)}.`
      + (Object.keys(why).length ? `<span class="qc">Écartées de la courbe : ${Object.entries(why).map(([k, n]) => { const [f, r] = k.split('|'); return `${n0(n)} ${flagN(f, n)}${r ? ` (${esc(r)})` : ''}`; }).join(', ')}.</span>` : '')
      + (big.length ? `<span class="qc">Sans mesure valable : ${big.slice(0, 3).map(([a, b]) => `${Math.round((b - a) / 36e5)} h à partir du ${fDT(a)}`).join(' ; ')}${big.length > 3 ? ` et ${big.length - 3} autre(s) période(s)` : ''}.</span>` : '')
      + (bucket ? '<span class="qc note">Les moyennes ne comptent que les mesures valables. La période « 24 heures » montre chaque mesure.</span>' : '');
}

function depsHTML(st, admin) {
  if (!st.deployments.length) return '<p class="note">Aucun instrument installé.</p>';
  const ds = st.deployments.slice().sort((a, b) => b.started_at.localeCompare(a.started_at));
  return `<ul class="deps">${ds.map(d => {
    const on = !d.ended_at || Date.parse(d.ended_at) > Date.now();
    return `<li class="${on ? 'on' : ''}"><b>${esc(d.instrument)}</b>${d.serial_number ? ` <span class="note">n° ${esc(d.serial_number)}</span>` : ''}
      <span class="note">${on ? 'En service depuis le ' + fDate(d.started_at) : 'Du ' + fDate(d.started_at) + ' au ' + fDate(d.ended_at)}, étalonné ${d.calibration_date ? 'le ' + fDate(d.calibration_date + 'T12:00:00Z') : '(date non indiquée)'}${d.height_m != null ? `, capteur à ${n1(d.height_m)} m` : ''}</span>
      <span class="note">${d.variables.map(v => esc(S.cat[v]?.label || v)).join(', ')}${d.notes ? '. ' + esc(d.notes) : ''}</span>
      ${admin && on ? `<button data-enddep="${esc(d.id)}">Retirer l’instrument</button>` : ''}</li>`;
  }).join('')}</ul>`;
}

const localInput = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
function flagFormHTML(st) {
  return `<details id="flagform" class="flagform"><summary>Marquer une période (validateurs)</summary>
    <p class="note">Par exemple « capteur sous la neige » : les mesures marquées mauvaises disparaissent des courbes et des moyennes, mais restent dans les téléchargements avec leur drapeau.</p>
    <div class="fields">
      <label>Variable<select id="fl-var"><option value="">Toutes</option>${varsOf(st).map(v => `<option value="${esc(v)}"${v === S.sv ? ' selected' : ''}>${esc(S.cat[v].label)}</option>`).join('')}</select></label>
      <label>Nouvel état<select id="fl-flag"><option value="4">Mauvaises (écarter)</option><option value="3">Douteuses</option><option value="1">Bonnes (rétablir)</option></select></label>
      <label>Du<input type="datetime-local" id="fl-t0" value="${localInput(Date.now() - 864e5)}"></label>
      <label>Au<input type="datetime-local" id="fl-t1" value="${localInput(Date.now())}"></label>
      <label class="full">Raison<input type="text" id="fl-why" placeholder="Capteur couvert de neige"></label>
    </div>
    <div class="row" style="margin-top:10px"><button data-zoomrange="1">Prendre la zone affichée du graphique</button><button class="pri" data-flag="${esc(st.id)}">Appliquer</button></div>
  </details>`;
}
async function applyFlag(sid) {
  const t0 = $('#fl-t0').value, t1 = $('#fl-t1').value;
  if (!t0 || !t1 || t1 <= t0) return toast('Choisissez une période valide');
  const flag = +$('#fl-flag').value, v = $('#fl-var').value;
  if (flag === 4 && !confirm(`Marquer comme mauvaises les mesures${v ? ' de ' + S.cat[v].label.toLowerCase() : ''} du ${fDT(new Date(t0))} au ${fDT(new Date(t1))} ?`)) return;
  try {
    const n = await S.be.flagPeriod(sid, v, new Date(t0).toISOString(), new Date(t1).toISOString(), flag, $('#fl-why').value.trim());
    S.latest = await S.be.latest();
    toast(`${n0(n)} mesure${n > 1 ? 's' : ''} marquée${n > 1 ? 's' : ''} ${flagN(flag, n)}`);
    renderMap(false); renderPanel();
  } catch (e) { fail(e, 'Marquage impossible'); }
}
function zoomRange() {
  const r = $('#pchart')?.layout?.xaxis?.range;
  if (!r) return;
  // Plotly donne la plage en heure UTC, sans fuseau : "2026-12-14 03:20:00.123"
  const utc = v => Date.parse(String(v).replace(' ', 'T') + (/[Z+]/.test(String(v)) ? '' : 'Z'));
  $('#fl-t0').value = localInput(utc(r[0]));
  $('#fl-t1').value = localInput(utc(r[1]));
}
async function downloadStation(sid) {
  const st = permSt(sid), span = PERIODS[S.period][1], t1 = new Date(Date.now() + 6e4).toISOString(), t0 = new Date(Date.now() - span).toISOString();
  try {
    const L = ['time_utc,variable,value,unit,quality_flag,qc_reason,instrument,serial_number,calibration_date'];
    const q = s => /[",\n]/.test(s ?? '') ? `"${String(s).replace(/"/g, '""')}"` : (s ?? '');
    for (const v of varsOf(st)) {
      for (const r of await S.be.series(sid, v, t0, t1, 0)) {
        const d = st.deployments.find(d => d.variables.includes(v) && d.started_at <= r.time && (!d.ended_at || d.ended_at > r.time));
        L.push([new Date(r.time).toISOString(), v, r.value, S.cat[v].unit, r.quality_flag, q(r.qc_reason), q(d?.instrument), q(d?.serial_number), d?.calibration_date || ''].join(','));
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([L.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `${st.slug}_${S.period}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { fail(e, 'Téléchargement impossible'); }
}
async function citeStation(sid) {
  const st = permSt(sid);
  const t = `${st.organization} (${new Date().getFullYear()}). ${st.name}, mesures en continu [jeu de données]. Sailowtech Observatory. Licence ${st.license}. Consulté le ${fDate(Date.now())}. ${location.origin}${location.pathname}`;
  try { await navigator.clipboard.writeText(t); toast('Citation copiée'); } catch { prompt('Citation :', t); }
}

// ---------------------------------------------------------------- page Stations
let pageTok = 0;
async function renderStationsPage() {
  const tok = ++pageTok, admin = isVal();
  $('#st-admin').hidden = !admin;
  const keys = admin ? Object.fromEntries(await Promise.all(S.perm.map(async s => [s.id, await S.be.stationKeys(s.id).catch(() => [])]))) : {};
  if (tok !== pageTok) return;
  const open = [...document.querySelectorAll('#st-list details[open]')].map(d => d.id);
  $('#st-list').innerHTML = S.perm.map(st => `<article class="subcard">
    <div class="sh"><h3>${esc(st.name)}</h3>${isLive(st) ? '<span class="badge b-live">En direct</span>' : `<span class="badge b-rejected">${lastTime(st.id) ? `Silencieuse depuis ${fAgo(lastTime(st.id)).replace('il y a ', '')}` : 'Pas encore de mesures'}</span>`}</div>
    <p class="note">${st.kind === 'mobile' ? 'Station mobile' : 'Station fixe'}, ${esc(st.organization)}</p><p class="note">${tilesLine(st.id)}</p>
    ${st.description ? `<p>${esc(st.description)}</p>` : ''}
    <div class="cols">
      <div><h3 class="h4">Instruments</h3>${depsHTML(st, admin)}${admin ? depFormHTML(st) : ''}</div>
      <div>${admin ? keysHTML(st, keys[st.id] || []) : `<h3 class="h4">Données</h3><p class="note">Les mesures arrivent automatiquement. Chacune reçoit un drapeau qualité dès son arrivée (hors plage, saut brutal, valeur bloquée), et un validateur peut écarter une période.</p>`}
        <div class="row" style="margin-top:10px"><a class="btn" href="${ficheHash({ kind: 'station', slug: st.slug })}">Fiche</a>${posOf(st) && varsOf(st).length ? `<button data-station="${esc(st.id)}">Sur la carte</button>` : ''}<button data-scite="${esc(st.id)}">Citer</button></div></div>
    </div>
  </article>`).join('') || '<p class="note">Aucune station pour l’instant.</p>';
  open.forEach(id => { const d = document.getElementById(id); if (d) d.open = true; });
  if (S.newKey) {
    const box = document.getElementById('key-' + S.newKey.sid);
    if (box) box.innerHTML = `<div class="newkey"><b>Nouvelle clé, affichée une seule fois :</b><pre>${esc(S.newKey.key)}</pre><p class="note">Mettez-la dans le fichier <code>station.env</code> de l’appareil. Elle permet seulement d’ajouter des mesures à cette station. Si elle est perdue ou a fuité : révoquez-la et créez-en une autre.</p><button data-copykey="1">Copier la clé</button></div>`;
  }
  renderIngestDoc();
}
function depFormHTML(st) {
  const id = st.id;
  return `<details class="flagform" id="dep-${esc(id)}"><summary>Installer un instrument</summary>
    <p class="note">Nouveau capteur ou nouvel étalonnage : retirez l’ancien instrument puis installez le nouveau. Chaque mesure reste liée à l’étalonnage du moment.</p>
    <div class="fields">
      <label>Instrument *<input type="text" id="d-instr-${esc(id)}" placeholder="Open CO2 #2"></label>
      <label>Numéro de série<input type="text" id="d-serial-${esc(id)}"></label>
      <label>Étalonnage *<input type="date" id="d-calib-${esc(id)}"></label>
      <label>Hauteur du capteur (m)<input type="text" id="d-height-${esc(id)}" inputmode="decimal" placeholder="2"></label>
      <label>En service depuis<input type="datetime-local" id="d-start-${esc(id)}" value="${localInput(Date.now())}"></label>
      <label>Notes<input type="text" id="d-notes-${esc(id)}"></label>
      <fieldset class="full vpick"><legend>Variables mesurées *</legend>${Object.values(S.cat).map(v => `<label class="ck"><input type="checkbox" value="${esc(v.name)}" name="d-vars-${esc(id)}">${esc(v.label)}</label>`).join('')}</fieldset>
    </div>
    <div class="row" style="margin-top:10px"><button class="pri" data-adddep="${esc(id)}">Installer</button></div></details>`;
}
function keysHTML(st, keys) {
  return `<h3 class="h4">Clés d’envoi</h3>
    ${keys.length ? `<ul class="deps">${keys.map(k => `<li class="${k.revoked ? '' : 'on'}"><b>${esc(k.label || 'Clé sans nom')}</b>
      <span class="note">${k.revoked ? 'révoquée' : k.last_used_at ? `dernier envoi ${fAgo(k.last_used_at)}` : 'jamais utilisée'}, créée le ${fDate(k.created_at)}</span>
      ${k.revoked ? '' : `<button data-revoke="${esc(k.id)}">Révoquer</button>`}</li>`).join('')}</ul>` : '<p class="note">Aucune clé : l’appareil ne peut pas encore envoyer.</p>'}
    <div class="row"><input type="text" id="k-label-${esc(st.id)}" placeholder="Nom de l’appareil (Raspberry Pi du toit)" style="flex:1 1 200px;width:auto"><button data-newkey="${esc(st.id)}">Créer une clé</button></div>
    <div id="key-${esc(st.id)}"></div>`;
}
async function addDeployment(sid) {
  const g = k => document.getElementById(`d-${k}-${sid}`).value.trim();
  const vars = [...document.querySelectorAll(`[name="d-vars-${sid}"]:checked`)].map(e => e.value);
  if (!g('instr') || !g('calib') || !vars.length) return toast('Indiquez l’instrument, la date d’étalonnage et au moins une variable');
  const h = g('height').replace(',', '.');
  try {
    await S.be.createDeployment({ station_id: sid, instrument: g('instr'), serial_number: g('serial') || null, calibration_date: g('calib'), variables: vars,
      height_m: h === '' ? null : +h, notes: g('notes') || null, started_at: new Date(g('start') || Date.now()).toISOString(), ended_at: null });
    await reloadStations(); toast('Instrument installé');
  } catch (e) { fail(e, 'Installation impossible'); }
}
async function addStation() {
  const g = k => $('#ns-' + k).value.trim(), num = k => g(k) === '' ? null : +g(k).replace(',', '.');
  const slug = g('name').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const kind = $('#ns-kind').value;
  if (!g('name') || !g('org') || slug.length < 3) return toast('Indiquez au moins le nom et l’organisation');
  if (kind === 'fixed' && [num('lat'), num('lon')].some(v => v == null || isNaN(v))) return toast('Une station fixe a besoin de sa position');
  try {
    await S.be.createStation({ slug, name: g('name'), kind, lat: kind === 'fixed' ? num('lat') : null, lon: kind === 'fixed' ? num('lon') : null, elevation_m: num('elev'),
      organization: g('org'), description: g('desc') || null, license: $('#ns-lic').value, interval_s: Math.max(1, Math.round((num('every') || 10) * 60)), public: true });
    ['name', 'lat', 'lon', 'elev', 'desc', 'every'].forEach(k => { $('#ns-' + k).value = ''; });
    $('#ns-form').open = false;
    await reloadStations(); toast('Station créée : installez maintenant ses instruments');
  } catch (e) { fail(e, 'Création impossible'); }
}
function renderIngestDoc() {
  $('#ingest-doc').textContent = `POST ${S.be.apiBase}/rest/v1/rpc/ingest
apikey: <clé anon publique du site>
Content-Type: application/json

{ "station_key": "<clé de la station>",
  "readings": [
    { "time": "2026-12-16T10:00:00Z", "variable": "air_temperature", "value": 4.2 },
    { "time": "2026-12-16T10:00:00Z", "variable": "humidity", "value": 81 }
  ] }`;
  const t = new Date(Math.floor(Date.now() / 6e4) * 6e4).toISOString().replace('.000', '');
  if (!$('#try-json').value) $('#try-json').value = JSON.stringify([
    { time: t, variable: 'air_temperature', value: 4.6 }, { time: t, variable: 'humidity', value: 104 }, { time: t, variable: 'salinity', value: 0.2 }], null, 1);
  if (!$('#try-key').value && S.be.mode === 'demo') $('#try-key').value = 'slt_demo';
}
async function tryIngest() {
  let readings;
  try { readings = JSON.parse($('#try-json').value); } catch { return toast('Le contenu n’est pas du JSON valide'); }
  try {
    const r = await S.be.ingest($('#try-key').value.trim(), readings);
    $('#try-out').innerHTML = `<li class="c-ok"><b>✓</b><span>${r.recues} reçue(s), ${r.enregistrees} enregistrée(s)${r.doublons ? `, ${r.doublons} déjà présente(s)` : ''}.</span></li>`
      + (r.refusees || []).map(x => `<li class="c-err"><b>✕</b><span>${esc(x.mesure?.variable || '?')} : ${esc(x.raison)}</span></li>`).join('');
    await reloadStations();
  } catch (e) { $('#try-out').innerHTML = `<li class="c-err"><b>✕</b><span>${esc(e.message)}</span></li>`; }
}
async function reloadStations() {
  [S.perm, S.latest] = await Promise.all([S.be.permStations(), S.be.latest()]);
  renderHeader(); renderMap(false); renderStationsPage();
  if (S.sel?.kind === 'station' || !S.sel) renderPanel();
}
// "En direct" : dernières valeurs toutes les 30 s
async function tick() {
  if (document.hidden) return;
  try { S.latest = await S.be.latest(); } catch { return; }
  renderHeader();
  if (S.view === 'carte') renderMap(false);
  else if (S.view !== 'fiche') return;                 // ni carte ni fiche à l'écran : rien à redessiner
  const busy = document.activeElement?.matches('#panel input, #panel select, #panel textarea') || $('#flagform')?.open;
  if (S.sel?.kind === 'station' ? !busy && S.period !== '1an' : !S.sel) renderPanel();
}

// ---------------------------------------------------------------- fiches (une adresse par jeu de données)
// #fiche/campagne/<id>  ou  #fiche/station/<slug>
const ficheHash = t => t.kind === 'station' ? `#fiche/station/${encodeURIComponent(t.slug)}` : `#fiche/campagne/${encodeURIComponent(t.id)}`;
const ficheUrl = t => location.href.split('#')[0] + ficheHash(t);
const TABS = [['graphique', 'Graphique'], ['donnees', 'Données'], ['telecharger', 'Télécharger'], ['reproduire', 'Reproduire'], ['infos', 'Informations']];
const CATS = { values: 'Valeurs bizarres', position: 'Position ou profondeur', metadata: 'Informations (instrument, date, organisation…)', other: 'Autre' };

function parseFiche() {
  const [v, kind, id, tab] = location.hash.slice(1).split('/').map(decodeURIComponent);
  if (v !== 'fiche') return null;
  if (kind === 'station') { const st = S.perm.find(s => s.slug === id); return st ? { kind: 'station', st, tab } : { missing: true }; }
  const c = camp(id);
  return c ? { kind: 'campaign', c, tab } : { missing: true };
}
const targetOf = f => f.kind === 'station' ? { kind: 'station', id: f.st.id, slug: f.st.slug, name: f.st.name } : { kind: 'campaign', id: f.c.id, name: f.c.name };

let ficheKey = null;
async function renderFiche() {
  const f = parseFiche(), root = $('#v-fiche');
  if (!f || f.missing) {
    ficheKey = null;
    root.innerHTML = `<p class="crumb"><a href="#carte">Carte</a> / Fiche</p><h2>Fiche introuvable</h2><p class="lead">Ce jeu de données n’existe pas, n’est pas encore validé, ou a été retiré.</p>`;
    return;
  }
  const t = targetOf(f), tab = TABS.some(([k]) => k === f.tab) ? f.tab : 'graphique';
  const k = t.kind + t.id;
  if (ficheKey !== k) {                         // nouvelle fiche : en-tête, onglets, mini-carte
    ficheKey = k;
    const c = f.c, st = f.st;
    const sub = c ? `${KIND[c.kind]}, ${esc(c.organization)} ${badge(c.status)}`
      : `${st.kind === 'mobile' ? 'Station mobile' : 'Station en continu'}, ${esc(st.organization)} ${isLive(st) ? '<span class="badge b-live">En direct</span>' : '<span class="badge b-rejected">Silencieuse</span>'}`;
    root.innerHTML = `<p class="crumb"><a href="#carte">Carte</a> / ${c ? '<a href="#campagnes">Campagnes</a>' : '<a href="#stations">Stations</a>'}</p>
      <div class="row between fhead"><div><h2>${esc(t.name)}</h2><p>${sub}</p></div>
        <div class="row"><button data-copylink="1">Copier le lien</button><button data-report="${t.kind}:${esc(t.id)}">Signaler un problème</button></div></div>
      <nav class="tabs" role="tablist" aria-label="Sections de la fiche">${TABS.map(([k, l]) => `<a role="tab" href="${ficheHash(t)}/${k}" data-tab="${k}">${l}</a>`).join('')}</nav>
      <div id="ft-graphique" class="mapgrid"><div><div id="fmap" class="map small"></div><div class="legend" id="flegend"></div></div><aside class="panel" id="fpanel"></aside></div>
      <div id="ft-other"></div>`;
    S.fmap = createMap($('#fmap'), CONFIG, s => { S.sel = s; S.fmap.select(s); renderPanel(); });
    ficheMapData(f);
    S.sel = c ? { cid: c.id, kind: c.kind, lat: stOf(c.id)[0]?.lat, lon: stOf(c.id)[0]?.lon } : { sid: st.id, kind: 'station', lat: posOf(st)?.[0] ?? null, lon: posOf(st)?.[1] ?? null };
    S.fmap.select(S.sel);
    document.title = `${t.name} – Sailowtech Observatory`;
  }
  root.querySelectorAll('[data-tab]').forEach(a => a.setAttribute('aria-selected', a.dataset.tab === tab));
  $('#ft-graphique').hidden = tab !== 'graphique';
  $('#ft-other').hidden = tab === 'graphique';
  if (tab === 'graphique') { S.fmap.resize(); renderPanel(); return; }
  const o = $('#ft-other');
  o.innerHTML = '<p class="note">Chargement…</p>';
  try {
    o.innerHTML = await ({ donnees: tabData, telecharger: tabDownload, reproduire: tabReproduce, infos: tabInfo })[tab](f);
  } catch (e) { o.innerHTML = `<p>Chargement impossible : ${esc(e.message)}</p>`; }
}
function ficheMapData(f) {
  const points = [], lines = [], coords = [];
  if (f.c) {
    const st = stOf(f.c.id);
    st.forEach(s => coords.push([s.lon, s.lat]));
    if (f.c.kind === 'track' && st.length > 1) lines.push(line(st.slice().sort((a, b) => a.t_start < b.t_start ? -1 : 1).map(s => [s.lon, s.lat]), { cid: f.c.id, kind: 'track' }));
    else st.forEach(s => points.push(point(s.lon, s.lat, { cid: f.c.id, kind: f.c.kind, lat: s.lat, lon: s.lon })));
    S.fmap.setStations([]);
  } else {
    const p = posOf(f.st);
    if (p) coords.push([p[1], p[0]]);
    S.fmap.setStations(p ? [{ sid: f.st.id, name: f.st.name, lat: p[0], lon: p[1], live: isLive(f.st), label: '' }] : []);
  }
  S.fmap.setData({ points, lines });
  S.fmap.fit(coords);
}

// Données : les premières lignes, telles qu'on les télécharge
async function tabData(f) {
  let R, total, note;
  if (f.c) {
    R = await rows(f.c.id); total = R.length;
    R = R.slice(0, 100).map(r => ({ time: r.time, lat: r.lat, lon: r.lon, depth_m: r.depth_m, variable: r.variable, value: r.value, quality_flag: r.quality_flag }));
    note = `Les 100 premières mesures sur ${n0(total)}.`;
  } else {
    const t1 = new Date(Date.now() + 6e4).toISOString(), t0 = new Date(Date.now() - 864e5).toISOString();
    R = (await Promise.all(varsOf(f.st).map(async v => (await S.be.series(f.st.id, v, t0, t1, 0)).map(r => ({ ...r, variable: v })))))
      .flat().sort((a, b) => a.time < b.time ? 1 : -1);
    total = R.length; R = R.slice(0, 100);
    note = `Les 100 mesures les plus récentes sur ${n0(total)} reçues ces dernières 24 heures.`;
  }
  const cols = f.c ? ['time', 'lat', 'lon', 'depth_m', 'variable', 'value', 'quality_flag'] : ['time', 'variable', 'value', 'quality_flag', 'qc_reason'];
  const cell = (r, k) => k === 'time' ? new Date(r.time).toISOString().replace('.000', '') : k === 'value' ? `${r.value} ${esc(S.cat[r.variable]?.unit || '')}` : esc(r[k] ?? '');
  return `<p class="note">${note} Heures en UTC. Drapeau qualité : 1 bon, 3 douteux, 4 mauvais.</p>
    <div class="scroll"><table><thead><tr>${cols.map(k => `<th>${k === 'time' ? 'time_utc' : k}</th>`).join('')}</tr></thead>
    <tbody>${R.map(r => `<tr class="${r.quality_flag >= 3 ? 'q' + r.quality_flag : ''}">${cols.map(k => `<td>${cell(r, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function tabDownload(f) {
  const base = S.be.apiBase;
  if (f.c) return `<div class="cols2"><div>
      <h3 class="h4">Fichier CSV</h3><p>Toutes les mesures de la campagne, au format standard du site, avec leur drapeau qualité.</p>
      <div class="row"><button class="pri" data-dl="${esc(f.c.id)}">Télécharger le CSV</button></div>
      <p class="note">Licence ${esc(f.c.license)} : ${f.c.license === 'CC0 1.0' ? 'aucune condition.' : 'réutilisation libre en citant la source (onglet Informations).'}</p></div>
    <div><h3 class="h4">Par programme</h3>
      <pre>GET ${esc(base)}/rest/v1/measurements?campaign_id=eq.${esc(f.c.id)}&select=time,lat,lon,depth_m,variable,value,quality_flag&order=time
apikey: &lt;clé anon publique du site&gt;</pre>
      <pre>import pandas as pd, requests
URL = "${esc(base)}/rest/v1/measurements"
q = {"campaign_id": "eq.${esc(f.c.id)}", "select": "time,lat,lon,depth_m,variable,value,quality_flag", "order": "time"}
df = pd.DataFrame(requests.get(URL, params=q, headers={"apikey": "CLE_ANON"}).json())</pre></div></div>`;
  return `<div class="cols2"><div>
      <h3 class="h4">Fichier CSV</h3><p>Mesures brutes de toutes les variables, avec drapeau qualité, instrument et date d’étalonnage.</p>
      <div class="seg" role="group" aria-label="Période">${Object.entries(PERIODS).map(([k, [l]]) => `<button data-period="${k}" aria-pressed="${k === S.period}">${l}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px"><button class="pri" data-sdl="${esc(f.st.id)}">Télécharger le CSV</button></div>
      <p class="note">Licence ${esc(f.st.license)}.</p></div>
    <div><h3 class="h4">Par programme</h3>
      <pre>POST ${esc(base)}/rest/v1/rpc/station_series
apikey: &lt;clé anon publique du site&gt;
{ "sid": "${esc(f.st.id)}", "vname": "${esc(varsOf(f.st)[0] || 'air_temperature')}",
  "t0": "2026-12-01T00:00:00Z", "t1": "2026-12-16T00:00:00Z",
  "bucket_s": 0 }</pre>
      <p class="note"><code>bucket_s</code> : 0 pour les mesures brutes, 3600 pour des moyennes horaires, 86400 pour des moyennes journalières.</p></div></div>`;
}

// Reproduire : d'où viennent les chiffres, et avec quel code
function tabReproduce(f) {
  const code = CONFIG.CODE_URL;
  if (f.c) {
    const c = f.c, repo = Object.entries(CONFIG.INSTRUMENT_CODE || {}).find(([k]) => c.instrument.toLowerCase().includes(k.toLowerCase()));
    return `<ol class="steps">
      <li><b>Mesure</b><span>${esc(c.instrument)}${c.serial_number ? `, n° ${esc(c.serial_number)}` : ''}, étalonné ${c.calibration_date ? 'le ' + fDate(c.calibration_date + 'T12:00:00Z') : '(date non indiquée)'}.
        ${repo ? `Code de l’instrument (firmware, interface) : <a href="${esc(repo[1])}">${esc(repo[1].replace('https://', ''))}</a>.` : ''}</span></li>
      <li><b>Fichier déposé</b><span>${c.raw_file ? `Le fichier d’origine est conservé tel quel. ${S.be.mode === 'demo' ? '(Pas de fichier en mode démo.)' : `<button data-rawpub="${esc(c.raw_file)}">Télécharger le fichier d’origine</button>`}` : 'Contenu collé dans le formulaire, sans fichier.'}
        ${c.submitted_at ? `Déposé le ${fDate(c.submitted_at)}.` : ''}</span></li>
      <li><b>Conversion et vérifications automatiques</b><span>Le fichier est converti au format standard (une ligne par mesure) par
        ${code ? `<a href="${esc(code)}/blob/main/js/csv.js">js/csv.js</a>` : '<code>js/csv.js</code>'}, puis vérifié. Résultat au moment du dépôt :</span>
        <ul class="checks">${checksHTML(c.checks || []) || '<li class="c-info"><b>i</b><span>Aucune vérification enregistrée.</span></li>'}</ul></li>
      <li><b>Relecture</b><span>${c.status === 'validated' ? `Validée${c.reviewed_at ? ' le ' + fDate(c.reviewed_at) : ''} par un validateur de l’équipe.` : c.status === 'pending' ? 'En attente de relecture.' : 'Rejetée.'}
        ${c.review_comment ? `Commentaire : « ${esc(c.review_comment)} »` : ''}</span></li>
    </ol>`;
  }
  const st = f.st, vars = varsOf(st);
  return `<ol class="steps">
    <li><b>Instruments et étalonnages</b><span>Chaque mesure est liée à l’instrument installé à son heure.</span>${depsHTML(st, false)}</li>
    <li><b>Envoi</b><span>L’appareil de la station envoie ses mesures avec ${code ? `<a href="${esc(code)}/blob/main/tools/station_upload.py">tools/station_upload.py</a>` : '<code>tools/station_upload.py</code>'}, toutes les ${st.interval_s >= 60 ? n0(st.interval_s / 60) + ' min' : st.interval_s + ' s'} environ.</span></li>
    <li><b>Contrôle qualité à l’arrivée</b><span>Règles appliquées par la base (fonction <code>qc_check</code> de ${code ? `<a href="${esc(code)}/blob/main/supabase/schema.sql">supabase/schema.sql</a>` : '<code>supabase/schema.sql</code>'}) :</span>
      <div class="scroll"><table><thead><tr><th>Variable</th><th>Plage plausible (sinon : mauvais)</th><th>Saut maximal entre deux mesures (sinon : douteux)</th></tr></thead>
      <tbody>${vars.map(v => { const c = S.cat[v]; return `<tr><td>${esc(c.label)}</td><td>${c.min_value ?? '–'} à ${c.max_value ?? '–'} ${esc(c.unit)}</td><td>${c.max_step ?? '–'} ${esc(c.unit)}</td></tr>`; }).join('')}</tbody></table></div>
      <span class="note">Et : la même valeur 6 fois de suite est marquée douteuse (capteur bloqué), sauf un vent nul.</span></li>
    <li><b>Relecture</b><span>Un validateur peut marquer une période entière comme mauvaise (capteur sous la neige, en panne…). Les moyennes horaires et journalières ne comptent que les mesures bonnes.</span></li>
  </ol>`;
}

function tabInfo(f) {
  const t = targetOf(f), url = ficheUrl(t);
  if (f.c) {
    const c = f.c, st = stOf(c.id), y = (startOf(c.id) || c.submitted_at || '').slice(0, 4);
    const t0 = st.reduce((a, s) => !a || s.t_start < a ? s.t_start : a, null), t1 = st.reduce((a, s) => !a || s.t_end > a ? s.t_end : a, null);
    const depth = Math.max(0, ...st.map(s => +s.max_depth || 0));
    const vars = [...new Set(st.flatMap(s => s.variables || []))];
    return `<div class="cols2"><div><div class="meta">
        <div><span>Organisation</span><b>${esc(c.organization)}</b></div>
        <div><span>Type</span><b>${KIND[c.kind]}</b></div>
        <div><span>Période</span><b>${t0 ? fDT(t0) + (t1 && t1 !== t0 ? ' – ' + fDT(t1) : '') : '–'}</b></div>
        <div><span>Positions</span><b>${st.length}</b></div>
        ${depth ? `<div><span>Profondeur max</span><b>${n2(depth)} m</b></div>` : ''}
        <div><span>Mesures</span><b>${n0(nOf(c.id))}</b></div>
        <div><span>Instrument</span><b>${esc(c.instrument)}${c.serial_number ? ` (${esc(c.serial_number)})` : ''}</b></div>
        <div><span>Étalonnage</span><b>${c.calibration_date ? fDate(c.calibration_date + 'T12:00:00Z') : 'non indiqué'}</b></div>
        <div><span>Licence</span><b>${esc(c.license)}</b></div>
      </div>
      ${c.description ? `<p>${esc(c.description)}</p>` : ''}
      ${vars.length ? `<p class="note">Grandeurs : ${vars.map(v => esc(S.cat[v]?.label || v)).join(', ')}.</p>` : ''}</div>
      <div>${citeBlock(`${c.organization} (${y}). ${c.name} [jeu de données]. Sailowtech Observatory. Licence ${c.license}. ${url}`, url)}</div></div>`;
  }
  const st = f.st, pos = posOf(st);
  return `<div class="cols2"><div><div class="meta">
      <div><span>Organisation</span><b>${esc(st.organization)}</b></div>
      <div><span>Type</span><b>${st.kind === 'mobile' ? 'Station mobile' : 'Station fixe'}</b></div>
      ${pos ? `<div><span>Position</span><b>${(+pos[0]).toFixed(4)} N, ${(+pos[1]).toFixed(4)} E</b></div>` : ''}
      ${st.elevation_m != null ? `<div><span>Altitude</span><b>${n0(st.elevation_m)} m</b></div>` : ''}
      <div><span>En service depuis</span><b>${st.deployments.length ? fDate(st.deployments.map(d => d.started_at).sort()[0]) : '–'}</b></div>
      <div><span>Cadence prévue</span><b>${st.interval_s >= 60 ? `${n0(st.interval_s / 60)} min` : `${st.interval_s} s`}</b></div>
      <div><span>Licence</span><b>${esc(st.license)}</b></div>
    </div>${st.description ? `<p>${esc(st.description)}</p>` : ''}
    <p class="note">Grandeurs : ${varsOf(st).map(v => esc(S.cat[v].label)).join(', ') || 'aucune pour l’instant'}.</p></div>
    <div>${citeBlock(`${st.organization} (${new Date().getFullYear()}). ${st.name}, mesures en continu [jeu de données]. Sailowtech Observatory. Licence ${st.license}. Consulté le ${fDate(Date.now())}. ${url}`, url)}</div></div>`;
}
const citeBlock = (text, url) => `<h3 class="h4">Citer ces données</h3><p class="cite">${esc(text)}</p>
  <div class="row"><button data-copytext="${esc(text)}">Copier la citation</button></div>
  <h3 class="h4">Adresse de cette fiche</h3><p><code class="url">${esc(url)}</code></p>`;

// ---------------------------------------------------------------- signalements
let reportTarget = null;
function openReport(t) {
  reportTarget = t;
  const d = $('#report'), vars = t.kind === 'station' ? varsOf(permSt(t.id)) : [...new Set(stOf(t.id).flatMap(s => s.variables || []))];
  $('#rp-target').textContent = t.name;
  $('#rp-var').innerHTML = '<option value="">Toutes ou sans objet</option>' + vars.filter(v => S.cat[v]).map(v => `<option value="${esc(v)}">${esc(S.cat[v].label)}</option>`).join('');
  $('#rp-msg').value = ''; $('#rp-t0').value = ''; $('#rp-t1').value = ''; $('#rp-cat').value = 'values';
  $('#rp-contact').value = S.user?.email && S.be.mode !== 'demo' ? S.user.email : '';
  $('#rp-out').textContent = '';
  d.showModal();
}
async function sendReport(e) {
  e.preventDefault();
  const msg = $('#rp-msg').value.trim(), t0 = $('#rp-t0').value, t1 = $('#rp-t1').value;
  if (msg.length < 10) { $('#rp-out').textContent = 'Décrivez le problème en une phrase au moins.'; return; }
  if (t0 && t1 && t1 <= t0) { $('#rp-out').textContent = 'La fin de la période doit être après le début.'; return; }
  try {
    await S.be.report({ target_kind: reportTarget.kind, target_id: reportTarget.id, target_name: reportTarget.name, category: $('#rp-cat').value,
      variable: $('#rp-var').value || null, t0: t0 ? new Date(t0).toISOString() : null, t1: t1 ? new Date(t1).toISOString() : null,
      message: msg, contact: $('#rp-contact').value.trim() || null });
    $('#report').close();
    toast('Merci ! Un validateur va regarder.');
    await reloadIssues();
  } catch (err) { $('#rp-out').textContent = 'Envoi impossible : ' + (err.message || err); }
}
async function reloadIssues() {
  try { S.issues = isVal() ? await S.be.issues() : []; } catch { S.issues = []; }
  renderHeader(); renderValidation();
}
function issuesHTML() {
  const open = S.issues.filter(i => i.status === 'open'), done = S.issues.filter(i => i.status !== 'open').slice(0, 5);
  if (!S.issues.length) return '';
  const link = i => {
    const st = i.target_kind === 'station' ? permSt(i.target_id) : null, c = i.target_kind === 'campaign' ? camp(i.target_id) : null;
    return st ? ficheHash({ kind: 'station', slug: st.slug }) : c ? ficheHash({ kind: 'campaign', id: c.id }) : null;
  };
  const card = i => `<article class="subcard issue">
    <div class="sh"><h3>${esc(i.target_name)}</h3><span class="badge ${i.status === 'open' ? 'b-pending' : 'b-rejected'}">${i.status === 'open' ? 'À traiter' : i.status === 'resolved' ? 'Résolu' : 'Sans suite'}</span></div>
    <p class="note">${CATS[i.category]}${i.variable ? ', ' + esc(S.cat[i.variable]?.label || i.variable) : ''}${i.t0 ? `, du ${fDT(i.t0)}${i.t1 ? ' au ' + fDT(i.t1) : ''}` : ''}. Signalé le ${fDate(i.created_at)}${i.contact ? `, contact : ${esc(i.contact)}` : ''}</p>
    <p>${esc(i.message)}</p>
    ${i.status === 'open' ? `<label class="lab" for="ir-${esc(i.id)}">Réponse ou action faite<input type="text" id="ir-${esc(i.id)}" placeholder="Période marquée mauvaise, merci !"></label>
    <div class="row" style="margin-top:10px">${link(i) ? `<a class="btn" href="${link(i)}">Ouvrir la fiche</a>` : ''}<button class="pri" data-issue="${esc(i.id)}" data-decision="resolved">Résolu</button><button data-issue="${esc(i.id)}" data-decision="dismissed">Sans suite</button></div>`
    : i.resolution ? `<p class="note">Réponse : ${esc(i.resolution)}</p>` : ''}
  </article>`;
  return `<h3 class="gap">Signalements</h3><p class="note">${open.length ? `${open.length} à traiter.` : 'Aucun signalement en attente.'} Pour une station, la période se marque depuis la fiche (onglet Graphique, « Marquer une période »).</p>
    ${open.map(card).join('')}${done.length ? `<details class="flagform"><summary>Signalements traités récemment</summary>${done.map(card).join('')}</details>` : ''}`;
}
async function decideIssue(id, decision) {
  try { await S.be.resolveIssue(id, decision, ($('#ir-' + id)?.value || '').trim()); await reloadIssues(); toast(decision === 'resolved' ? 'Signalement résolu' : 'Signalement classé sans suite'); }
  catch (e) { fail(e, 'Décision non enregistrée'); }
}

// ---------------------------------------------------------------- campagnes
function renderCampaigns() {
  const q = $('#q').value.trim().toLowerCase();
  const list = pub().filter(c => [c.name, c.organization, c.instrument, c.description].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (startOf(b.id) || '').localeCompare(startOf(a.id) || ''));
  $('#camps').innerHTML = list.map(c => `<tr>
    <td><b>${esc(c.name)}</b>${c.description ? `<br><span class="note">${esc(c.description)}</span>` : ''}</td>
    <td data-l="Type">${KIND[c.kind]}</td><td data-l="Date">${startOf(c.id) ? fDate(startOf(c.id)) : ''}</td><td data-l="Organisation">${esc(c.organization)}</td><td data-l="Instrument">${esc(c.instrument)}</td><td data-l="Mesures">${n0(nOf(c.id))}</td>
    <td><div class="row"><a class="btn" href="${ficheHash({ kind: 'campaign', id: c.id })}">Fiche</a><button data-open="${esc(c.id)}">Carte</button><button data-dl="${esc(c.id)}">CSV</button><button data-cite="${esc(c.id)}">Citer</button></div></td></tr>`).join('')
    || `<tr><td colspan="7">Aucune campagne ne correspond.</td></tr>`;
}
async function download(cid) {
  const c = camp(cid);
  try {
    const R = await rows(cid);
    const q = s => /[",\n]/.test(s ?? '') ? `"${String(s).replace(/"/g, '""')}"` : (s ?? '');
    const L = ['time_utc,lat,lon,depth_m,variable,value,unit,quality_flag,instrument_id'];
    R.forEach(r => L.push([new Date(r.time).toISOString(), r.lat, r.lon, r.depth_m ?? '', r.variable, r.value, S.cat[r.variable]?.unit ?? '', r.quality_flag, q(r.instrument_id)].join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([L.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = c.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').toLowerCase() + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { fail(e, 'Téléchargement impossible'); }
}
async function cite(cid) {
  const c = camp(cid), y = (startOf(cid) || c.submitted_at || '').slice(0, 4);
  const t = `${c.organization} (${y}). ${c.name} [jeu de données]. Sailowtech Observatory. Licence ${c.license}. ${location.origin}${location.pathname}`;
  try { await navigator.clipboard.writeText(t); toast('Citation copiée'); } catch { prompt('Citation :', t); }
}

// ---------------------------------------------------------------- contribuer
const FIELDS = ['f-name', 'f-org', 'f-kind', 'f-instr', 'f-serial', 'f-calib', 'f-lic', 'f-desc', 'f-lat', 'f-lon', 'f-depth', 'f-csv'];
const meta = () => ({
  name: $('#f-name').value.trim(), organization: $('#f-org').value.trim(), kind: $('#f-kind').value,
  instrument: $('#f-instr').value.trim(), serial_number: $('#f-serial').value.trim() || null,
  calibration_date: $('#f-calib').value || null, license: $('#f-lic').value, description: $('#f-desc').value.trim() || null
});
function renderContrib() {
  const on = !!S.user;
  $('#login').hidden = on; $('#contrib').hidden = !on;
  if (on && !$('#f-org').value && S.profile?.organization) $('#f-org').value = S.profile.organization;
  const mine = S.camps.filter(c => c.submitted_by === S.user?.id).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
  $('#mine').innerHTML = mine.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Campagne</th><th>Déposée le</th><th>Mesures</th><th>Statut</th><th>Commentaire</th><th></th></tr></thead><tbody>
    ${mine.map(c => `<tr><td>${esc(c.name)}</td><td>${fDate(c.submitted_at)}</td><td>${n0(nOf(c.id))}</td><td>${badge(c.status)}</td><td>${esc(c.review_comment || '')}</td>
    <td>${c.status === 'pending' ? `<button data-del="${esc(c.id)}">Retirer</button>` : c.status === 'validated' ? `<button data-open="${esc(c.id)}">Carte</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="note">Aucun dépôt pour l’instant.</p>';
  recompute();
}
function recompute() {
  const m = meta();
  if (!S.text.trim() && !m.name) {
    S.table = null; S.checks = [];
    $('#checks').innerHTML = '<li class="c-info"><b>i</b><span>Remplissez le formulaire et ajoutez un fichier : les vérifications s’affichent ici.</span></li>';
    $('#preview').innerHTML = ''; $('#send').disabled = true; $('#sendnote').textContent = '';
    return;
  }
  S.table = S.text.trim() ? readTable(S.text, { lat: $('#f-lat').value, lon: $('#f-lon').value, depth: $('#f-depth').value }) : null;
  S.checks = runChecks(S.table, m, S.cat, CONFIG.ZONES);
  $('#checks').innerHTML = checksHTML(S.checks);
  const R = S.table?.rows || [];
  $('#preview').innerHTML = R.length ? `<table><thead><tr><th>time_utc</th><th>lat</th><th>lon</th><th>depth_m</th><th>variable</th><th>value</th><th>unit</th></tr></thead><tbody>
    ${R.slice(0, 5).map(r => `<tr><td>${isNaN(r.time) ? '?' : esc(new Date(r.time).toISOString().replace('.000', ''))}</td><td>${esc(r.lat)}</td><td>${esc(r.lon)}</td><td>${esc(r.depth ?? '')}</td><td>${esc(r.variable)}</td><td>${esc(r.value)}</td><td>${esc(r.unit)}</td></tr>`).join('')}
    </tbody></table><p class="note">Aperçu après conversion : 5 premières mesures sur ${n0(R.length)}.</p>` : '';
  const errs = S.checks.filter(c => c.level === 'err').length;
  $('#send').disabled = !!errs || !R.length;
  $('#sendnote').textContent = errs ? `${errs} erreur${errs > 1 ? 's' : ''} à corriger avant l’envoi.` : S.checks.some(c => c.level === 'warn') ? 'Les avertissements seront visibles par le validateur.' : '';
}
const checksHTML = C => C.map(c => `<li class="c-${c.level}"><b aria-label="${c.level}">${ICON[c.level]}</b><span>${esc(c.text)}</span></li>`).join('');
function clearForm() {
  FIELDS.forEach(id => { if (!['f-kind', 'f-lic'].includes(id)) $('#' + id).value = ''; });
  $('#f-file').value = ''; S.text = ''; S.file = null; $('#filenote').textContent = '';
  if (S.profile?.organization) $('#f-org').value = S.profile.organization;
  recompute();
}
async function send() {
  const m = { ...meta(), checks: S.checks };
  const R = S.table.rows.map(r => ({ time: new Date(r.time).toISOString(), lat: r.lat, lon: r.lon, depth_m: r.depth, variable: r.variable, value: r.value, instrument_id: r.instrument_id || null, quality_flag: r.quality_flag }));
  const file = S.file || new File([S.text], 'contenu_colle.csv', { type: 'text/csv' });
  $('#send').disabled = true;
  $('#sendnote').innerHTML = '<span class="progress"><div id="prog"></div></span>';
  try {
    await S.be.submit(m, R, file, p => { const b = $('#prog'); if (b) b.style.width = Math.round(p * 100) + '%'; });
    clearForm();
    await reload();
    toast('Envoyé : en attente de validation');
  } catch (e) { $('#send').disabled = false; $('#sendnote').textContent = ''; fail(e, 'Envoi impossible'); }
}

// ---------------------------------------------------------------- validation
function renderValidation() {
  if (!isVal()) {
    $('#val-intro').textContent = 'Réservé aux validateurs. Un administrateur peut vous donner ce rôle.';
    $('#subs').innerHTML = '';
    $('#issues').innerHTML = '';
    return;
  }
  const pend = S.camps.filter(c => c.status === 'pending').sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
  const done = S.camps.filter(c => c.status !== 'pending' && c.reviewed_at).sort((a, b) => b.reviewed_at.localeCompare(a.reviewed_at)).slice(0, 8);
  $('#val-intro').textContent = pend.length ? `${pend.length} contribution${pend.length > 1 ? 's' : ''} en attente, la plus ancienne en premier. Une campagne validée devient publique aussitôt.` : 'Rien à relire pour l’instant.';
  const card = c => `<article class="subcard">
    <div class="sh"><h3>${esc(c.name)}</h3>${badge(c.status)}</div>
    <p class="note">${esc(c.organization)}, déposée le ${fDate(c.submitted_at)}. ${KIND[c.kind]}, ${n0(nOf(c.id))} mesures, ${stOf(c.id).length} position(s).</p>
    <div class="cols">
      <div class="meta" style="align-content:start">
        <div><span>Instrument</span><b>${esc(c.instrument)}</b></div><div><span>N° de série</span><b>${esc(c.serial_number || 'non indiqué')}</b></div>
        <div><span>Étalonnage</span><b>${c.calibration_date ? fDate(c.calibration_date + 'T12:00:00Z') : 'non indiqué'}</b></div><div><span>Licence</span><b>${esc(c.license)}</b></div>
        ${c.description ? `<div style="grid-column:1/-1"><span>Description</span><b>${esc(c.description)}</b></div>` : ''}
      </div>
      <ul class="checks">${checksHTML(c.checks || [])}</ul>
    </div>
    ${c.status === 'pending' ? `<div id="pv-${esc(c.id)}" class="chart small" hidden></div>
    <div class="row"><button data-preview="${esc(c.id)}">Aperçu des données</button>${c.raw_file && S.be.mode !== 'demo' ? `<button data-raw="${esc(c.raw_file)}">Fichier d’origine</button>` : ''}</div>
    <label class="lab" for="cm-${esc(c.id)}" style="margin-top:12px">Commentaire au contributeur<input type="text" id="cm-${esc(c.id)}" placeholder="Merci ! Pensez à…"></label>
    <div class="row" style="margin-top:10px"><button class="pri" data-ok="${esc(c.id)}">Valider et publier</button><button data-rej="${esc(c.id)}">Rejeter</button></div>`
    : c.review_comment ? `<p class="note">Commentaire : ${esc(c.review_comment)}</p>` : ''}
  </article>`;
  $('#subs').innerHTML = pend.map(card).join('') + (done.length ? `<h3 class="gap">Décisions récentes</h3>${done.map(card).join('')}` : '');
  $('#issues').innerHTML = issuesHTML();
}
async function preview(cid) {
  const el = $('#pv-' + cid), c = camp(cid);
  el.hidden = false;
  try {
    const R = (await rows(cid)).filter(r => S.cat[r.variable]);
    const v = R.some(r => r.variable === 'temperature') ? 'temperature' : R[0]?.variable;
    const V = S.cat[v], sel = R.filter(r => r.variable === v);
    if (c.kind === 'profile' && sel.some(r => r.depth_m != null)) {
      const g = new Map(); sel.forEach(r => { const k = key(r.lat, r.lon); if (!g.has(k)) g.set(k, []); g.get(k).push(r); });
      profileChart(el, [...g.values()].map((a, i) => (a.sort((x, y) => x.depth_m - y.depth_m), { name: `Station ${i + 1}`, x: a.map(r => r.value), y: a.map(r => r.depth_m), main: true })), `${V.label} (${V.unit})`, V.unit);
    } else seriesChart(el, [{ name: V.label, x: sel.map(r => r.time), y: sel.map(r => r.value) }], `${V.label} (${V.unit})`, V.unit);
  } catch (e) { el.textContent = 'Aperçu impossible : ' + e.message; }
}
async function review(cid, decision) {
  try {
    await S.be.review(cid, decision, ($('#cm-' + cid)?.value || '').trim());
    await reload();
    toast(decision === 'validated' ? 'Validé : la campagne est publique' : 'Contribution rejetée');
  } catch (e) { fail(e, 'Décision non enregistrée'); }
}

// ---------------------------------------------------------------- pages fixes
function renderStatic() {
  const SPEC = [['time_utc', 'Date et heure UTC, ISO 8601', '2026-07-14T08:40:00Z'], ['lat, lon', 'Degrés décimaux WGS84', '46.4880, 6.6300'], ['depth_m', 'Profondeur en mètres, vide pour la surface', '12.5'], ['variable', 'Nom standard, voir le tableau suivant', 'temperature'], ['value', 'Nombre', '21.84'], ['unit', 'Unité du catalogue', '°C'], ['instrument_id', 'Identifiant de l’appareil (facultatif)', 'CTD-SLT-01']];
  $('#spec').innerHTML = SPEC.map(r => `<tr><td><code>${r[0]}</code></td><td>${r[1]}</td><td><code>${r[2]}</code></td></tr>`).join('');
  $('#vars').innerHTML = Object.values(S.cat).map(v => `<tr><td><code>${esc(v.name)}</code></td><td>${esc(v.label)}</td><td>${esc(v.unit)}</td><td>${v.min_value ?? ''} à ${v.max_value ?? ''}</td></tr>`).join('');
  $('#api').textContent = `# Campagnes validées\nGET ${S.be.apiBase}/rest/v1/campaigns?status=eq.validated&select=id,name,organization,kind,license\n\n# Mesures d'une campagne\nGET ${S.be.apiBase}/rest/v1/measurements?campaign_id=eq.<id>&select=time,lat,lon,depth_m,variable,value,quality_flag\n\n# Stations en continu et leurs dernières valeurs\nGET ${S.be.apiBase}/rest/v1/stations?select=id,name,lat,lon,deployments(*)\nGET ${S.be.apiBase}/rest/v1/station_latest\n\n# Série d'une station (bucket_s : 0 = brut, 3600 = moyennes horaires, 86400 = journalières)\nPOST ${S.be.apiBase}/rest/v1/rpc/station_series\n{ "sid": "<id>", "vname": "air_temperature", "t0": "2026-12-01T00:00:00Z", "t1": "2026-12-16T00:00:00Z", "bucket_s": 3600 }\n\nEn-tête : apikey: <clé anon publique du site>`;
}

// ---------------------------------------------------------------- membres (administrateurs)
S.members = null;
async function loadMembers() {
  if (!isAdmin()) { S.members = null; return renderMembers(); }
  $('#mem-intro').textContent = 'Chargement…';
  try { S.members = await S.be.members(); } catch (e) { S.members = []; fail(e, 'Liste des membres'); }
  renderMembers();
}
function renderMembers() {
  const ok = isAdmin();
  $('#mem-wrap').hidden = $('#mem-help').hidden = $('#mq').parentElement.hidden = !ok;
  if (!ok) { $('#mem-intro').textContent = 'Réservé aux administrateurs.'; $('#members').innerHTML = ''; return; }
  if (!S.members) return;
  const q = $('#mq').value.trim().toLowerCase(), me = S.user?.id;
  const list = S.members.filter(u => [u.email, u.display_name, u.organization].join(' ').toLowerCase().includes(q));
  const count = r => S.members.filter(u => u.role === r).length;
  $('#mem-intro').textContent = `${S.members.length} compte${S.members.length > 1 ? 's' : ''} : ${count('admin')} administrateur${count('admin') > 1 ? 's' : ''}, ${count('validator')} validateur${count('validator') > 1 ? 's' : ''}, ${count('contributor')} contributeur${count('contributor') > 1 ? 's' : ''}.`;
  $('#members').innerHTML = list.map(u => `<tr${u.id === me ? ' class="me"' : ''}>
    <td class="who"><b>${esc(u.display_name || u.email.split('@')[0])}</b><span>${esc(u.email)}</span></td>
    <td data-l="Organisation">${esc(u.organization || '')}</td>
    <td data-l="Inscription">${fDate(u.created_at)}</td>
    <td data-l="Connexion">${u.last_sign_in_at ? fAgo(u.last_sign_in_at) : 'jamais'}</td>
    <td data-l="Dépôts">${n0(u.n_campaigns || 0)}</td>
    <td data-l="Rôle">${u.id === me ? `${ROLE[u.role]} (vous)`
      : `<select data-member="${esc(u.id)}" aria-label="Rôle de ${esc(u.email)}">${Object.entries(ROLE).map(([k, l]) => `<option value="${k}"${k === u.role ? ' selected' : ''}>${l}</option>`).join('')}</select>`}</td>
  </tr>`).join('') || '<tr><td colspan="6">Aucun compte ne correspond.</td></tr>';
}
async function changeRole(sel) {
  const u = S.members.find(x => x.id === sel.dataset.member), role = sel.value;
  if (!u || role === u.role) return;
  if (!confirm(`Donner le rôle ${ROLE[role]} à ${u.email} ?`)) { sel.value = u.role; return; }
  sel.disabled = true;
  try { await S.be.setMemberRole(u.id, role); toast(`${u.email} est maintenant ${ROLE[role]}.`); await loadMembers(); }
  catch (e) { sel.value = u.role; sel.disabled = false; fail(e, 'Changement de rôle'); }
}

// ---------------------------------------------------------------- navigation
const VIEWS = ['carte', 'stations', 'campagnes', 'contribuer', 'validation', 'membres', 'donnees', 'fiche'];
function route() {
  const h = location.hash.slice(1).split('/')[0], v = VIEWS.includes(h) ? h : 'carte', was = S.view;
  VIEWS.forEach(x => { $('#v-' + x).hidden = x !== v; });
  document.querySelectorAll('#nav a').forEach(a => a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  S.view = v;
  document.body.dataset.view = v;
  if (v === 'fiche') {
    if (was !== 'fiche') { $('#panel').innerHTML = ''; window.scrollTo(0, 0); }
    renderFiche();
    return;
  }
  if (was === 'fiche') { $('#v-fiche').innerHTML = ''; ficheKey = null; S.fmap = null; document.title = 'Sailowtech Observatory'; renderPanel(); }
  if (v === 'carte') { S.map.resize(); resizeCharts($('#panel')); }
  if (v === 'membres') loadMembers();
}
function renderAll() {
  renderHeader(); renderCampSelect(); renderMap(!S.fitted); S.fitted = true;
  renderPanel(); renderCampaigns(); renderContrib(); renderValidation(); renderStationsPage();
  if (S.view === 'fiche') { ficheKey = null; renderFiche(); }
  if (S.view === 'membres') loadMembers();
}
async function reload() {
  S.cache.clear();
  [S.camps, S.stations, S.perm, S.latest] = await Promise.all([S.be.campaigns(), S.be.stations(), S.be.permStations(), S.be.latest()]);
  try { S.issues = isVal() ? await S.be.issues() : []; } catch { S.issues = []; }
  renderAll();
}

function wire() {
  addEventListener('hashchange', route);
  ['#f-camp', '#k-profile', '#k-track', '#k-fixed'].forEach(s => $(s).addEventListener('change', () => {
    if (S.sel && (S.sel.kind === 'station' ? !($('#k-fixed').checked && $('#f-camp').value === 'all') : !visible().some(c => c.id === S.sel.cid))) S.sel = null;
    renderMap(true); renderPanel();
  }));
  $('#q').addEventListener('input', renderCampaigns);
  $('#mq').addEventListener('input', renderMembers);
  $('#members').addEventListener('change', e => { if (e.target.matches('select[data-member]')) changeRole(e.target); });
  FIELDS.forEach(id => $('#' + id).addEventListener('input', () => {
    if (id === 'f-csv') { S.text = $('#f-csv').value; S.file = null; $('#filenote').textContent = ''; }
    recompute();
  }));
  ['#f-kind', '#f-lic'].forEach(s => $(s).addEventListener('change', recompute));
  $('#f-file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    S.file = f; S.text = await f.text();
    $('#f-csv').value = S.text.length < 200000 ? S.text : '';
    $('#filenote').textContent = `${f.name} chargé (${n0(f.size / 1024)} ko).`;
    recompute();
  });
  $('#clear').addEventListener('click', clearForm);
  $('#report-form').addEventListener('submit', sendReport);
  $('#rp-cancel').addEventListener('click', () => $('#report').close());
  $('#send').addEventListener('click', send);
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('#l-email').value.trim();
    try { await S.be.signIn(email); $('#login-msg').textContent = `Lien envoyé à ${email}. Ouvrez-le sur cet appareil pour vous connecter.`; }
    catch (err) { $('#login-msg').textContent = 'Envoi impossible : ' + err.message; }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (b.id === 'logout') await S.be.signOut();
    else if (d.pv) { S.pv = d.pv; renderPanel(); }
    else if (d.sv) { S.sv = d.sv; renderPanel(); }
    else if (d.period) { S.period = d.period; S.view === 'fiche' ? renderFiche() : renderPanel(); }
    else if (d.report) { const [k, id] = d.report.split(':'); const st = k === 'station' && permSt(id), c = k === 'campaign' && camp(id); openReport(st ? { kind: 'station', id, slug: st.slug, name: st.name } : { kind: 'campaign', id, name: c.name }); }
    else if (d.copylink) { const f = parseFiche(); const u = ficheUrl(targetOf(f)); try { await navigator.clipboard.writeText(u); toast('Lien copié'); } catch { prompt('Lien :', u); } }
    else if (d.copytext) { try { await navigator.clipboard.writeText(d.copytext); toast('Copié'); } catch { prompt('Texte :', d.copytext); } }
    else if (d.issue) decideIssue(d.issue, d.decision);
    else if (d.rawpub) { const u = await (S.be.publicRawUrl || S.be.rawFileUrl)(d.rawpub); if (u) window.open(u, '_blank', 'noopener'); else toast('Fichier introuvable'); }
    else if (d.station) openStation(d.station);
    else if (d.sdl) downloadStation(d.sdl);
    else if (d.scite) citeStation(d.scite);
    else if (d.flag) applyFlag(d.flag);
    else if (d.zoomrange) zoomRange();
    else if (d.adddep) addDeployment(d.adddep);
    else if (d.enddep && confirm('Retirer cet instrument ? Les mesures qu’il enverrait ensuite seront refusées.')) { try { await S.be.endDeployment(d.enddep, new Date().toISOString()); await reloadStations(); toast('Instrument retiré'); } catch (err) { fail(err, 'Retrait impossible'); } }
    else if (d.newkey) { try { S.newKey = { sid: d.newkey, key: await S.be.createKey(d.newkey, $('#k-label-' + d.newkey).value.trim()) }; await renderStationsPage(); } catch (err) { fail(err, 'Création de clé impossible'); } }
    else if (d.copykey) { try { await navigator.clipboard.writeText(S.newKey.key); toast('Clé copiée'); } catch { prompt('Clé :', S.newKey.key); } }
    else if (d.revoke && confirm('Révoquer cette clé ? L’appareil qui l’utilise ne pourra plus envoyer.')) { try { await S.be.revokeKey(d.revoke); S.newKey = null; await renderStationsPage(); toast('Clé révoquée'); } catch (err) { fail(err, 'Révocation impossible'); } }
    else if (b.id === 'ns-add') addStation();
    else if (b.id === 'try-send') tryIngest();
    else if (d.open) openCampaign(d.open);
    else if (d.dl) download(d.dl);
    else if (d.cite) cite(d.cite);
    else if (d.preview) preview(d.preview);
    else if (d.ok) review(d.ok, 'validated');
    else if (d.rej) review(d.rej, 'rejected');
    else if (d.raw) { const u = await S.be.rawFileUrl(d.raw); if (u) window.open(u, '_blank', 'noopener'); else toast('Fichier introuvable'); }
    else if (d.del && confirm('Retirer ce dépôt ? Ses mesures seront supprimées.')) { try { await S.be.remove(d.del); await reload(); toast('Dépôt retiré'); } catch (err) { fail(err, 'Retrait impossible'); } }
  });
}

async function boot() {
  try {
    S.be = await createBackend();
    $('#demo').hidden = S.be.mode !== 'demo';
    document.body.classList.toggle('has-demo', S.be.mode === 'demo');
    S.cat = Object.fromEntries((await S.be.catalogue()).map(v => [v.name, v]));
    Object.assign(S, await S.be.session());
    S.be.onAuth(async () => { Object.assign(S, await S.be.session()); await reload(); });
    S.map = createMap($('#map'), CONFIG, select);
    renderStatic();
    wire();
    await reload();
    route();
    setInterval(tick, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  } catch (e) {
    console.error(e);
    $('#panel').innerHTML = `<h2>Chargement impossible</h2><p>${esc(e.message || e)}</p><p class="note">Vérifiez js/config.js et que supabase/schema.sql a bien été exécuté.</p>`;
  }
}
boot();
})();
