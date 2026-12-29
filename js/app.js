// Sailowtech Observatory : pages Carte, Stations, Campagnes, Contribuer, Données, et une fiche par jeu de données.
// Le site ne fait que lire les données publiées : les ajouts passent par GitHub (formulaire, demande d'ajout, validation).
(function () {
  const { CONFIG, createBackend, issueUrl, repoUrl, readTable, runChecks, zoneOf, createMap, point, line, profileChart, seriesChart, stationChart, resizeCharts, L, loc, zoneName } = Obs;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = 'Europe/Zurich';
const fDate = t => new Date(t).toLocaleDateString(loc(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });
const fDT = t => new Date(t).toLocaleString(loc(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ });
const n0 = v => Math.round(v).toLocaleString(loc());
const n1 = v => (+(+v).toFixed(1)).toLocaleString(loc());
const n2 = v => (+(+v).toFixed(2)).toLocaleString(loc());
const pl = (n, en, fr) => `${n} ${L(en, fr)}${n > 1 ? 's' : ''}`;   // « 3 profiles », « 3 profils »
const key = (lat, lon) => (+lat).toFixed(5) + ',' + (+lon).toFixed(5);
// Libellés qui dépendent de la langue : recalculés à chaque changement (texts())
let KIND, MATRIX, STATUS, PERIODS, FLAG, BUCKET, TABS;
function texts() {
  KIND = L({ profile: 'Vertical profiles', track: 'Track', fixed: 'Fixed station', sample: 'Samples', plankton: 'Plankton' },
    { profile: 'Profils verticaux', track: 'Trajet', fixed: 'Station fixe', sample: 'Échantillons', plankton: 'Plancton' });
  MATRIX = L({ sediment: 'sediment', plankton: 'plankton' }, { sediment: 'sédiments', plankton: 'plancton' });
  STATUS = L({ validated: 'Validated', pending: 'Pending', rejected: 'Rejected' }, { validated: 'Validé', pending: 'En attente', rejected: 'Rejeté' });
  PERIODS = { '24h': [L('24 hours', '24 heures'), 864e5], '7j': [L('7 days', '7 jours'), 7 * 864e5], '30j': [L('30 days', '30 jours'), 30 * 864e5], '1an': [L('1 year', '1 an'), 365 * 864e5] };
  FLAG = L({ 1: 'good', 3: 'doubtful', 4: 'bad' }, { 1: 'bonne', 3: 'douteuse', 4: 'mauvaise' });
  BUCKET = L({ 3600: 'hourly means', 86400: 'daily means' }, { 3600: 'moyennes horaires', 86400: 'moyennes journalières' });
  TABS = [['graphique', L('Chart', 'Graphique')], ['donnees', L('Data', 'Données')], ['telecharger', L('Download', 'Télécharger')], ['reproduire', L('Reproduce', 'Reproduire')], ['infos', L('Information', 'Informations')]];
}
texts();
const ICON = { ok: '✓', info: 'i', warn: '!', err: '✕' };
const badge = s => `<span class="badge b-${s}">${STATUS[s]}</span>`;

const S = { be: null, view: 'carte', mode: 'all', taxon: '', plk: null, fmap: null, zones: [], sites: [], sectors: [], span: 'all', cat: {}, camps: [], stations: [], perm: [], latest: [], period: '7j', sv: null, sel: null, pv: null, cache: new Map(), text: '', file: null, table: null, checks: [], map: null, fitted: false };
const dataBase = () => S.be.base || 'https://sailowtech.github.io/Observatory-data/';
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
// Active : une mesure dans les 2 dernières heures (les stations envoient leurs mesures toutes les heures)
const isLive = st => { const t = lastTime(st.id); return !!t && Date.now() - Date.parse(t) < Math.max(3 * st.interval_s, 7200) * 1000; };
const posOf = st => {                       // station mobile : dernière position connue
  if (st.lat != null) return [st.lat, st.lon];
  const m = latestOf(st.id).filter(m => m.lat != null).sort((a, b) => a.time < b.time ? 1 : -1)[0];
  return m ? [m.lat, m.lon] : null;
};
function fAgo(t) {
  const s = (Date.now() - Date.parse(t)) / 1000;
  if (s < 90) return L('just now', 'à l’instant');
  if (s < 3600) return L(`${Math.round(s / 60)} min ago`, `il y a ${Math.round(s / 60)} min`);
  if (s < 86400 * 1.5) return L(`${Math.round(s / 3600)} h ago`, `il y a ${Math.round(s / 3600)} h`);
  return L(`${Math.round(s / 86400)} days ago`, `il y a ${Math.round(s / 86400)} jours`);
}
const startOf = cid => stOf(cid).reduce((a, s) => !a || s.t_start < a ? s.t_start : a, null);

// ---------------------------------------------------------------- lieux et période
// Distance en mètres (assez précise à l'échelle d'un lac)
const distM = (a1, o1, a2, o2) => { const k = Math.PI / 180, x = (o2 - o1) * k * Math.cos((a1 + a2) / 2 * k), y = (a2 - a1) * k; return Math.hypot(x, y) * 6371e3; };
const siteById = id => S.sites.find(s => s.id === id);
// Lieu suivi d'une position : le plus proche dont le rayon la contient
function siteOf(lat, lon) {
  let best = null, bd = Infinity;
  for (const s of S.sites) { const d = distM(+lat, +lon, s.lat, s.lon); if (d <= s.radius_m && d < bd) { best = s; bd = d; } }
  return best;
}
// Mesures ponctuelles rattachées à un lieu (toutes périodes) : profils, échantillons, plancton.
// Les trajets le traversent seulement : ils n'en font pas partie.
const AT_SITE = new Set(['profile', 'sample', 'plankton']);
const posAtSite = id => S.stations.filter(p => { const c = camp(p.campaign_id); return c?.status === 'validated' && AT_SITE.has(c.kind) && siteOf(p.lat, p.lon)?.id === id; });
// Période choisie sous la carte : 'all', '12m' ou une année
function inSpan(t) {
  if (S.span === 'all' || !t) return true;
  if (S.span === '12m') return Date.now() - Date.parse(t) <= 365.25 * 864e5;
  return t.slice(0, 4) === S.span;
}
// La sélection a-t-elle encore quelque chose à montrer dans la période choisie ?
// Point d'une campagne : ce point-là (ou, pour un trajet, n'importe quel point) ; lieu : une de ses mesures.
function selInSpan() {
  const s = S.sel;
  if (s.kind === 'site') return posAtSite(s.id).some(p => inSpan(p.t_start));
  if (!s.cid) return true;
  const pts = S.stations.filter(p => p.campaign_id === s.cid);
  const here = s.lat != null ? pts.filter(p => key(p.lat, p.lon) === key(s.lat, s.lon)) : [];
  return (here.length ? here : pts).some(p => inSpan(p.t_start));
}
function renderSpanSelect() {
  const f = $('#f-span'); if (!f) return;
  const years = [...new Set(S.stations.map(p => (p.t_start || '').slice(0, 4)).filter(Boolean))].sort().reverse();
  f.innerHTML = `<option value="all">${L('All time', 'Toute la période')}</option><option value="12m">${L('Last 12 months', '12 derniers mois')}</option>${years.map(y => `<option value="${y}">${y}</option>`).join('')}`;
  f.value = [...f.options].some(o => o.value === S.span) ? S.span : 'all';
  S.span = f.value;
}
const SITE_ZOOM = 12;        // en dessous : les mesures d'un lieu sont regroupées sous son étiquette
const SECTOR_ZOOM = 10.5;    // en dessous : les mesures d'un secteur du lac (Haut-Lac…) n'ont plus qu'une étiquette
const LAKE_ZOOM = 9.75;      // en dessous : un lac découpé en secteurs n'a plus qu'une étiquette
const GROUP_ZOOM = 9;        // en dessous : les lacs d'un même groupe (« Suisse », zones.json) partagent une étiquette
const ZONE_PX = 120;         // une zone dont les mesures tiennent dans moins de 120 px n'a plus qu'une étiquette
const zoneCache = new Map();
const zoneAt = (lon, lat) => { const k = key(lat, lon); if (!zoneCache.has(k)) zoneCache.set(k, zoneOf(lon, lat, S.zones)); return zoneCache.get(k); };
// Secteur d'une position (sectors.json) : contours larges, donc valables seulement dans leur zone (le Haut-Lac n'est pas le lac de Bret)
const sectorAt = (lon, lat) => { const z = zoneAt(lon, lat); return z && zoneOf(lon, lat, S.sectors.filter(s => s.zone === z)); };

function rows(cid) {
  if (!S.cache.has(cid)) S.cache.set(cid, S.be.measurements(cid).catch(e => { S.cache.delete(cid); throw e; }));
  return S.cache.get(cid);
}
function toast(t) {
  const e = $('#toast'); e.textContent = t; e.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => e.classList.remove('on'), 3000);
}
const fail = (e, where) => { console.error(e); toast(`${where}${L(": ", " : ")}${e.message || e}`); };

// ---------------------------------------------------------------- en-tête
function renderHeader() {
  const val = pub(), n = val.reduce((a, c) => a + nOf(c.id), 0), live = S.perm.filter(isLive).length;
  $('#kpis').innerHTML = `<div class="kpi"><b>${val.length}</b><span>${L('validated campaigns', 'campagnes validées')}</span></div>
    <div class="kpi"><b>${n0(n)}</b><span>${L('open measurements', 'mesures ouvertes')}</span></div>
    <div class="kpi"><b>${live}</b><span>${L(`active station${live > 1 ? 's' : ''}`, `station${live > 1 ? 's' : ''} active${live > 1 ? 's' : ''}`)}</span></div>`;
}

// ---------------------------------------------------------------- carte
function renderCampSelect() {
  const f = $('#f-camp'), cur = f.value;
  f.innerHTML = `<option value="all">${L('Overview', 'Vue d’ensemble')}</option>` + pub().filter(c => S.mode === 'all' || c.kind === S.mode).sort((a, b) => (startOf(b.id) || '').localeCompare(startOf(a.id) || ''))
    .map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  f.value = [...f.options].some(o => o.value === cur) ? cur : 'all';
}

// ---- mode Plancton : la composition de chaque échantillon à la place des points
// Couleur fixe par taxon, la même sur la carte et dans tous les graphiques de composition ; les autres sont en gris.
const MAIN_TAXA = ['asterionella', 'fragilaria_crotonensis', 'dinobryon', 'zooplankton', 'diatoma_tenuis'];
const taxonColor = v => Obs.GROUP_COLORS[MAIN_TAXA.indexOf(v)] || Obs.OTHER_COLOR;
const taxonLabel = v => v === '_other' ? L('Other taxa', 'Autres taxons') : S.cat[v]?.label || v;
function mainShares(vals) {
  const out = {};
  for (const [v, x] of Object.entries(vals)) if (x) { const k = MAIN_TAXA.includes(v) ? v : '_other'; out[k] = (out[k] || 0) + x; }
  return out;
}
const inOrder = shares => [...MAIN_TAXA, '_other'].filter(k => shares[k] > 0);
// Moyenne des échantillons, chacun comptant autant quel que soit son nombre d'organismes
function meanVals(l) {
  const out = {};
  for (const s of l) for (const [v, x] of Object.entries(s.vals)) out[v] = (out[v] || 0) + x / l.length;
  return out;
}
async function loadPlankton() {
  const l = await Promise.all(pub().filter(c => c.kind === 'plankton').map(async c => {
    const R = await rows(c.id);
    return (c.samples || []).map(x => ({ cid: c.id, id: x.id, lat: +x.lat, lon: +x.lon, t: x.time_utc, n: x.organisms_validated, partial: !!x.sorting || fewChecked(x), zone: zoneAt(+x.lon, +x.lat),
      vals: Object.fromEntries(R.filter(r => r.instrument_id === x.id && r.quality_flag !== 4).map(r => [r.variable, +r.value])) })).filter(x => Object.keys(x.vals).length);
  }));
  return l.flat();
}
function setMode(m) {
  S.mode = m;
  document.querySelectorAll('#f-mode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
  $('#types').hidden = m !== 'all'; $('#taxonbox').hidden = m !== 'plankton';
  renderCampSelect();
}
const RING_PX = 42;          // deux anneaux plus proches que ça à l'écran n'en font plus qu'un
function ringGroups(list) {
  const z = S.map.zoom(), g = new Map(), add = (k, o, s) => { if (!g.has(k)) g.set(k, { ...o, l: [] }); g.get(k).l.push(s); };
  for (const s of list) {
    const sector = z >= LAKE_ZOOM && z < SECTOR_ZOOM && sectorAt(s.lon, s.lat);
    if (sector) add('s:' + sector, { name: sector, def: S.sectors.find(x => x.name === sector) }, s);
    else if (z < SECTOR_ZOOM && s.zone) add('z:' + s.zone, { name: s.zone, def: S.zones.find(x => x.name === s.zone) }, s);
    else add(s.cid + s.id, {}, s);
  }
  let out = [...g.values()].map(x => ({ ...x, lat: x.def?.label && x.l.length > 1 ? x.def.label[1] : x.l.reduce((a, s) => a + s.lat, 0) / x.l.length, lon: x.def?.label && x.l.length > 1 ? x.def.label[0] : x.l.reduce((a, s) => a + s.lon, 0) / x.l.length }));
  // Anneaux qui se toucheraient : réunis, les deux plus proches d'abord
  for (;;) {
    const px = out.map(o => S.map.px(o.lat, o.lon));
    let best = null;
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const d = Math.hypot(px[i][0] - px[j][0], px[i][1] - px[j][1]), min = RING_PX + (out[i].l.length > 1 ? 9 : 0) + (out[j].l.length > 1 ? 9 : 0);
      if (d < min && (!best || d < best.d)) best = { i, j, d };
    }
    if (!best) break;
    const a = out[best.i], b = out[best.j], l = [...a.l, ...b.l], n = l.length, w = k => (a[k] * a.l.length + b[k] * b.l.length) / n;
    out = [...out.filter(o => o !== a && o !== b), { l, lat: w('lat'), lon: w('lon') }];
  }
  out = out.map(o => {
    if (o.name || o.l.length < 2) return o;
    // nom commun aux échantillons réunis : le lieu, le secteur, le lac, puis le groupe de lacs (« Suisse »)
    for (const f of [s => siteOf(s.lat, s.lon)?.name, s => sectorAt(s.lon, s.lat), s => s.zone, s => S.zones.find(x => x.name === s.zone)?.group]) {
      const k = f(o.l[0]); if (k && o.l.every(s => f(s) === k)) return { ...o, name: k };
    }
    return o;
  });
  // un secteur coupé en plusieurs anneaux : son nom ne serait vrai pour aucun, on ne l'écrit pas sur la carte
  return out.map(o => ({ ...o, tag: o.name && out.filter(x => x.name === o.name).length === 1 ? o.name : null }));
}
const pct = v => `${v > 0 && v < 1 ? '< 1' : n0(v)} %`;
let plkTok = 0;
async function renderPlanktonMap(fit) {
  const tok = ++plkTok, map = S.map;
  map.setData({ points: [], lines: [] }); map.setSites([]); map.setStations([]); map.values([]);
  if (!S.plk) {
    let l;
    try { l = await loadPlankton(); } catch (e) { return fail(e, L('Plankton', 'Plancton')); }
    if (tok !== plkTok || S.mode !== 'plankton') return;
    S.plk = l;
    renderTaxa();
  }
  const list = S.plk.filter(s => inSpan(s.t)), tx = S.taxon;
  map.setRings(ringGroups(list).map(o => {
    const many = o.l.length > 1, vals = meanVals(o.l), sh = mainShares(vals), one = o.l[0];
    const head = many ? `${o.name ? zoneName(o.name) + L(': ', ' : ') : ''}${L(`mean of ${o.l.length} samples`, `moyenne de ${o.l.length} échantillons`)}` : `${one.id}, ${fDate(one.t)}`;
    const partial = o.l.some(s => s.partial);
    const text = tx ? `${taxonLabel(tx)} ${pct(vals[tx] || 0)}` : inOrder(sh).map(k => `${taxonLabel(k)} ${pct(sh[k])}`).join(', ');
    const name = many ? (o.tag ? esc(zoneName(o.tag)) : '') : map.zoom() >= SITE_ZOOM ? esc(one.id) : '';
    return {
      lat: o.lat, lon: o.lon, group: many, count: o.l.length, partial,
      ...(tx ? { size: { share: vals[tx] || 0, color: MAIN_TAXA.includes(tx) ? taxonColor(tx) : '#1b708a' } } : { parts: inOrder(sh).map(k => ({ share: sh[k], color: taxonColor(k) })) }),
      label: tx ? `${name ? name + ' · ' : ''}${pct(vals[tx] || 0)}` : name,
      title: `${head}. ${text}${partial ? L('. Sorting in progress', '. Tri en cours') : ''}`,
      has: s => o.l.some(x => x.cid === s.cid && (s.cast ? x.id === s.cast : key(x.lat, x.lon) === key(s.lat, s.lon))),
      open: () => {
        const spread = new Set(o.l.map(s => key(s.lat, s.lon))).size > 1;
        if (many && spread && map.zoom() < 16) return map.fit(o.l.map(s => [s.lon, s.lat]), Math.min(16, map.zoom() + 1), 16);
        select({ cid: one.cid, kind: 'plankton', lat: one.lat, lon: one.lon, cast: one.id });
      }
    };
  }));
  map.select(S.sel);
  planktonLegend(list);
  if (fit) map.fit(list.map(s => [s.lon, s.lat]));
}
function renderTaxa() {
  const f = $('#f-taxon'), all = [...new Set((S.plk || []).flatMap(s => Object.keys(s.vals)))].sort((a, b) => taxonLabel(a).localeCompare(taxonLabel(b)));
  f.innerHTML = `<option value="">${L('All (composition)', 'Tous (composition)')}</option>` + all.map(v => `<option value="${esc(v)}">${esc(taxonLabel(v))}</option>`).join('');
  if (S.plk && !all.includes(S.taxon)) S.taxon = '';
  f.value = S.taxon;
}
function planktonLegend(list) {
  const el = $('#legend');
  if (!list.length) { el.innerHTML = `<span>${L('No plankton sample in this period.', 'Aucun échantillon de plancton dans cette période.')}</span>`; return; }
  const seen = new Set(list.flatMap(s => Object.keys(mainShares(s.vals))));
  el.innerHTML = (S.taxon ? `<span>${L('Coloured area: share of ', 'Surface colorée : part de ')}<b>${esc(taxonLabel(S.taxon))}</b></span>`
    : [...MAIN_TAXA, '_other'].filter(k => seen.has(k)).map(k => `<span class="key"><i style="background:${taxonColor(k)}"></i>${esc(taxonLabel(k))}</span>`).join(''))
    + (list.some(s => s.partial) ? `<span class="key"><i class="dash"></i>${L('sorting in progress', 'tri en cours')}</span>` : '')
    + `<span class="warnline">${L('Nets, seasons and progress of the sorting differ: compare lakes with care.', 'Filets, saisons et avancement du tri diffèrent : à comparer avec prudence.')}</span>`;
}
// Panneau de droite sans sélection : une barre par lac
async function renderLakesPanel(p, tok) {
  if (!S.plk) p.innerHTML = `<p class="note">${L('Loading measurements…', 'Chargement des mesures…')}</p>`;
  let all;
  try { all = S.plk || await loadPlankton(); } catch (e) { p.innerHTML = `<p>${esc(e.message)}</p>`; return; }
  if (tok !== panelTok || S.mode !== 'plankton') return;
  const by = new Map();
  for (const s of all.filter(s => inSpan(s.t))) { const k = s.zone || L('Elsewhere', 'Ailleurs'); if (!by.has(k)) by.set(k, []); by.get(k).push(s); }
  p.innerHTML = `<h2>${L('Plankton by lake', 'Plancton par lac')}</h2>
    <p>${L('Click a ring on the map to zoom in, then to open a sample.', 'Cliquez sur un anneau de la carte pour vous approcher, puis pour ouvrir un échantillon.')}</p>
    ${by.size ? `<div id="zcomp" class="chart"></div>
    <p class="note caption">${L('Mean of the samples of each lake (number in brackets), among the organisms checked by a person. These are shares, not quantities.', 'Moyenne des échantillons de chaque lac (nombre entre parenthèses), parmi les organismes vérifiés par une personne. Ce sont des parts, pas des quantités.')}</p>
    <p class="few">${L('<b>To compare with care:</b> the nets, the seasons and the progress of the sorting are not the same from one lake to another.', '<b>À comparer avec prudence :</b> les filets, les saisons et l’avancement du tri ne sont pas les mêmes d’un lac à l’autre.')}</p>`
    : `<p class="note">${L('No plankton sample in this period.', 'Aucun échantillon de plancton dans cette période.')}</p>`}`;
  if (by.size) composition($('#zcomp'), [...by].sort((a, b) => b[1].length - a[1].length).map(([k, l]) => ({ name: `${zoneName(k)} (${l.length})`, vals: meanVals(l) })));
}
// La liste « Campagne » ne cache rien : elle sert à aller voir une campagne (zoom + sélection).
function visible() {
  if (S.mode === 'plankton') return pub().filter(c => c.kind === 'plankton');
  const k = { profile: $('#k-profile').checked, track: $('#k-track').checked, fixed: $('#k-fixed').checked, sample: $('#k-sample').checked, plankton: $('#k-plankton').checked };
  return pub().filter(c => k[c.kind]);
}
function renderMap(fit) {
  if (S.mode === 'plankton') return renderPlanktonMap(fit);
  S.map.setRings([]);
  const vis = visible(), points = [], lines = [], coords = [];
  const wide = S.map.zoom() < SITE_ZOOM, bySite = new Map();
  for (const c of vis) {
    // route du bateau (trace GPS simplifiée), une ligne par étape, sous les mesures
    for (const l of c.route || []) if (inSpan(l.t_start)) lines.push(line(l.coords, { cid: c.id, kind: 'route', approx: !!l.approx, sel: S.sel?.cid === c.id }));
    const st = stOf(c.id).filter(s => inSpan(s.t_start));
    st.forEach(s => coords.push([s.lon, s.lat]));
    if (c.kind === 'track' && st.length > 1) {
      lines.push(line(st.slice().sort((a, b) => a.t_start < b.t_start ? -1 : 1).map(s => [s.lon, s.lat]), { cid: c.id, kind: 'track', sel: S.sel?.cid === c.id }));
    } else st.forEach(s => {
      const site = AT_SITE.has(c.kind) && siteOf(s.lat, s.lon);
      if (site) { if (!bySite.has(site.id)) bySite.set(site.id, []); bySite.get(site.id).push(s); }
      points.push(point(s.lon, s.lat, { cid: c.id, kind: c.kind, lat: s.lat, lon: s.lon, site: site ? site.id : null }));
    });
  }
  // Vue très large : quand les mesures d'une zone (le Léman…) se tassent à l'écran, elles n'ont plus qu'une
  // étiquette, posée au milieu des mesures (donc sur l'eau). Une zone étendue (l'Atlantique d'une expédition) reste en points.
  const byZone = new Map();
  if (S.map.zoom() < SITE_ZOOM) {
    const add = (z, lon, lat, item) => { if (!byZone.has(z)) byZone.set(z, { items: [], ll: [] }); const g = byZone.get(z); g.items.push(item); g.ll.push([lat, lon]); };
    for (const p of points) { const [lon, lat] = p.geometry.coordinates, z = zoneAt(lon, lat); if (z) add(z, lon, lat, p); }
    for (const l of lines.filter(l => l.properties.kind === 'track')) for (const [lon, lat] of l.geometry.coordinates) { const z = zoneAt(lon, lat); if (z) { add(z, lon, lat, l); break; } }
    for (const [z, g] of byZone) {
      g.lat = g.ll.reduce((a, p) => a + p[0], 0) / g.ll.length; g.lon = g.ll.reduce((a, p) => a + p[1], 0) / g.ll.length;
      if (S.sectors.some(s => s.zone === z)) { if (g.items.length < 2 || S.map.zoom() >= LAKE_ZOOM) byZone.delete(z); continue; }
      const px = g.ll.map(([a, o]) => S.map.px(a, o)), xs = px.map(p => p[0]), ys = px.map(p => p[1]);
      if (g.items.length < 2 || Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > ZONE_PX) byZone.delete(z);
    }
  }
  const hidden = new Set([...byZone.values()].flatMap(g => g.items));
  // Un cran plus près : une étiquette par secteur du lac, posée au milieu de ses mesures
  const bySector = new Map();
  if (S.map.zoom() < SECTOR_ZOOM) {
    for (const p of points) {
      if (hidden.has(p)) continue;
      const [lon, lat] = p.geometry.coordinates, k = sectorAt(lon, lat);
      if (!k) continue;
      if (!bySector.has(k)) bySector.set(k, { items: [], lat: 0, lon: 0 });
      const g = bySector.get(k); g.items.push(p); g.lat += lat; g.lon += lon;
    }
    for (const [k, g] of bySector) {
      if (g.items.length < 2) { bySector.delete(k); continue; }
      g.lat /= g.items.length; g.lon /= g.items.length;
      g.items.forEach(p => hidden.add(p));
    }
  }
  // Vue large : un lieu qui a au moins 2 mesures remplace ses points par une étiquette
  const grouped = new Set(wide ? [...bySite].filter(([, l]) => l.length > 1).map(([id]) => id) : []);
  S.map.setData({ points: points.filter(p => !hidden.has(p) && !grouped.has(p.properties.site)), lines: lines.filter(l => !hidden.has(l)) });
  // La sélection (un point, un trajet) est rangée dans une étiquette : c'est l'étiquette qui passe en orange, pas d'anneau.
  const isSel = f => S.sel?.cid && f.properties.cid === S.sel.cid && (f.properties.kind === 'track' || key(f.properties.lat, f.properties.lon) === key(S.sel.lat, S.sel.lon));
  const selPt = S.sel?.cid ? points.find(isSel) : null;
  const selSite = S.sel?.kind === 'site' && siteById(S.sel.id);   // un lieu choisi, rangé dans l'étiquette de sa zone
  const zoneOn = selSite ? (byZone.has(zoneAt(selSite.lon, selSite.lat)) ? zoneAt(selSite.lon, selSite.lat) : undefined)
    : [...byZone].find(([, g]) => g.items.some(isSel))?.[0];
  const sectorOn = zoneOn ? undefined : selSite ? sectorAt(selSite.lon, selSite.lat) : [...bySector].find(([, g]) => g.items.some(isSel))?.[0];
  const inLabel = s => byZone.has(zoneAt(s.lon, s.lat)) || bySector.has(sectorAt(s.lon, s.lat));   // lieu déjà rangé dans une étiquette plus large
  const siteOn = !zoneOn && !bySector.has(sectorOn) && selPt && grouped.has(selPt.properties.site) ? selPt.properties.site : null;
  // Étiquettes des zones, au point choisi dans zones.json (milieu du lac) ou au milieu des mesures.
  const at = (def, g) => def?.label ? { lat: def.label[1], lon: def.label[0], centred: true } : { lat: g.lat, lon: g.lon };
  let zoneLabels = [...byZone].map(([z, g]) => ({ id: 'zone:' + z, zone: z, name: zoneName(z), ...at(S.zones.find(x => x.name === z), g), grouped: true, count: g.items.length, hot: z === zoneOn }));
  // Vue la plus large : les lacs d'un même groupe n'ont plus qu'une étiquette, posée sur celui qui a le plus de mesures
  if (S.map.zoom() < GROUP_ZOOM) {
    const groupOf = l => S.zones.find(z => z.name === l.zone)?.group;
    for (const name of new Set(zoneLabels.map(groupOf).filter(Boolean))) {
      const l = zoneLabels.filter(x => groupOf(x) === name);
      if (l.length < 2) continue;
      const main = l.reduce((a, b) => b.count > a.count ? b : a);
      zoneLabels = [...zoneLabels.filter(x => !l.includes(x)), { ...main, id: 'group:' + name, zone: null, zones: l.map(x => x.zone), name: zoneName(name), count: l.reduce((a, x) => a + x.count, 0), hot: l.some(x => x.hot) }];
    }
  }
  S.map.setSites([
    ...zoneLabels,
    ...[...bySector].map(([k, g]) => ({ id: 'sector:' + k, sector: k, name: zoneName(k), ...at(S.sectors.find(x => x.name === k), g), grouped: true, count: g.items.length, hot: k === sectorOn })),
    ...[...bySite].filter(([id]) => !inLabel(siteById(id))).map(([id, l]) => {
      const s = siteById(id);
      return { ...s, grouped: grouped.has(id), count: l.length, labelDy: S.map.pxOf(s.lat, s.lon, s.radius_m), hot: id === siteOn };
    })
  ]);
  const showSt = $('#k-fixed').checked;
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
    ? `<span>${L('Line: valid measurements. Orange dots: doubtful. Red crosses: bad, set aside.', 'Courbe : mesures valables. Points orange : douteuses. Croix rouges : mauvaises, écartées.')}</span>`
    : range
    ? `<span>${esc(range.label)}</span><span>${n2(range.min)}</span><span class="grad" aria-hidden="true"></span><span>${n2(range.max)} ${esc(range.unit)}</span>`
    : `<span>${L('Click a point to see its measurements.', 'Cliquez sur un point pour voir ses mesures.')}</span>`;
}
// Change le profil affiché depuis la barre au-dessus du graphique (et le suit sur la carte)
function pickProfile(k) {
  const p = (S.profiles || []).find(x => x.k === k); if (!p || !S.sel) return;
  S.sel = { ...S.sel, lat: p.lat, lon: p.lon, cast: k };
  (S.view === 'fiche' ? S.fmap : S.map)?.select(S.sel);
  renderPanel();
}
function select(s) {
  if (s?.kind === 'zone') {                     // clic sur une zone : on s'en approche, rien d'autre ne change
    const z = S.zones.find(z => z.name === s.id);
    if (z) S.map.fit(z.polygon, S.sectors.some(x => x.zone === z.name) ? LAKE_ZOOM : 0);
    return;
  }
  if (s?.kind === 'group') {                    // clic sur « Suisse » : juste assez près pour voir ses lacs
    S.map.fit(S.zones.filter(z => s.zones.includes(z.name)).flatMap(z => z.polygon), GROUP_ZOOM, LAKE_ZOOM - .25);
    return;
  }
  if (s?.kind === 'sector') {                   // clic sur un secteur : assez près pour voir ses lieux et ses points
    const pts = S.stations.filter(p => sectorAt(p.lon, p.lat) === s.id && inSpan(p.t_start)).map(p => [p.lon, p.lat]);
    S.map.fit(pts, SECTOR_ZOOM);
    return;
  }
  if (s?.kind === 'site') {                     // clic sur un lieu : on s'en approche et on le décrit
    const site = siteById(s.id), l = posAtSite(s.id);
    if (S.view !== 'fiche' && site) { if (S.map.zoom() < SITE_ZOOM + 1) S.map.fit(l.length ? l.map(p => [p.lon, p.lat]) : [[site.lon, site.lat]]); }
  }
  if (S.mode === 'plankton' && s && s.kind !== 'plankton') setMode('all');
  S.sel = s;
  if ($('#f-camp')) $('#f-camp').value = s?.cid && [...$('#f-camp').options].some(o => o.value === s.cid) ? s.cid : 'all';
  renderMap(false);
  renderPanel();
}
// Description d'une campagne : paragraphes séparés par une ligne vide ; « Titre : texte » donne une partie titrée.
function descParts(t) {
  return String(t || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).map(x => {
    const m = x.match(/^([^:\n]{2,40}?) ?: ([\s\S]+)$/);
    return m && !/[.,;]/.test(m[1]) ? { title: m[1], body: m[2][0].toUpperCase() + m[2].slice(1) } : { title: '', body: x };
  });
}
const descHtml = t => descParts(t).map(p => `<div class="dpart">${p.title ? `<h4>${esc(p.title)}</h4>` : ''}<p>${esc(p.body).replace(/\n/g, '<br>')}</p></div>`).join('');
const descShort = t => { const b = descParts(t)[0]?.body || ''; return b.length > 180 ? b.slice(0, 177).replace(/\s+\S*$/, '') + '…' : b; };

// Avertissement sous le graphique quand toutes les valeurs affichées sont marquées douteuses
const doubtNote = label => `<p class="doubt" role="note">${L(`Doubtful values: all ${esc(label.toLowerCase())} measurements of this campaign are flagged as doubtful. The reasons are in the description.`, `Valeurs douteuses : toutes les mesures de ${esc(label.toLowerCase())} de cette campagne sont marquées douteuses. Les raisons sont dans la description.`)}</p>`;

// Profils d'une campagne : même position, mais séparés s'il y a plus de 5 min sans mesure
// (plusieurs descentes au même endroit). Renvoie r => identifiant « position|numéro ».
function castsOf(R) {
  const byPos = new Map(), id = new Map();
  for (const r of R) { const k = key(r.lat, r.lon); if (!byPos.has(k)) byPos.set(k, []); byPos.get(k).push(r); }
  for (const [k, g] of byPos) {
    const times = [...new Set(g.map(r => r.time))].sort();
    let n = 0, prev = null;
    for (const t of times) { if (prev && Date.parse(t) - Date.parse(prev) > 300e3) n++; id.set(k + '@' + t, `${k}|${n}`); prev = t; }
  }
  return r => id.get(key(r.lat, r.lon) + '@' + r.time);
}

// Profil lisible : médiane par tranche de profondeur (descente, palier et remontée confondus).
// Les mesures douteuses ou mauvaises sont écartées, sauf s'il n'y a qu'elles.
function profileBins(rows, step) {
  const good = rows.filter(r => !(+r.quality_flag >= 3));
  const use = (good.length ? good : rows).filter(r => +r.depth_m >= 0);
  const bins = new Map();
  for (const r of use) {
    const b = Math.round(+r.depth_m / step);
    if (!bins.has(b)) bins.set(b, []); bins.get(b).push(+r.value);
  }
  const med = a => { a.sort((x, y) => x - y); const h = a.length >> 1; return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };
  const ks = [...bins.keys()].sort((a, b) => a - b);
  return { z: ks.map(k => k * step), v: ks.map(k => med(bins.get(k))), doubtful: !good.length && rows.length > 0 };
}

// pos (facultatif) : ouvre directement ce profil-là et s'en approche
function openCampaign(cid, pos) {
  const c = camp(cid), st = stOf(cid);
  if (!c || !st.length) return;
  if (S.mode === 'plankton' && c.kind !== 'plankton') setMode('all');
  $('#f-camp').value = c.status === 'validated' ? cid : 'all';
  $('#k-' + c.kind).checked = true;
  if (!st.every(s => inSpan(s.t_start))) { S.span = 'all'; $('#f-span').value = 'all'; }
  S.sel = { cid, kind: c.kind, lat: pos ? pos.lat : st[0].lat, lon: pos ? pos.lon : st[0].lon };
  location.hash = 'carte';
  renderMap(false);
  S.map.fit(pos ? [[pos.lon, pos.lat]] : st.map(s => [s.lon, s.lat]));   // on va voir ses points, les autres restent affichés
  renderPanel();
}

// ---------------------------------------------------------------- lieux : panneau et page
// Sorties faites à un lieu : une ligne par campagne, avec ses profils, de la plus récente à la plus ancienne
function siteVisits(id) {
  const by = new Map();
  for (const p of posAtSite(id)) { if (!by.has(p.campaign_id)) by.set(p.campaign_id, []); by.get(p.campaign_id).push(p); }
  return [...by].map(([cid, l]) => ({ c: camp(cid), pos: l.sort((a, b) => a.t_start < b.t_start ? -1 : 1), t: l.reduce((a, p) => !a || p.t_start < a ? p.t_start : a, null) }))
    .sort((a, b) => a.t < b.t ? 1 : -1);
}
const ptsTxt = n => L(`${n} measurement point${n > 1 ? 's' : ''}`, `${n} point${n > 1 ? 's' : ''} de mesure`);
function renderSitePanel() {
  const s = siteById(S.sel.id), v = siteVisits(s.id), n = v.reduce((a, x) => a + x.pos.length, 0);
  panelEl().innerHTML = `<h2>${esc(s.name)}</h2>
    <p>${L('Monitored site', 'Lieu suivi')} · ${ptsTxt(n)} · ${pl(v.length, 'outing', 'sortie')}</p>
    ${s.description ? `<p class="note">${esc(s.description)}</p>` : ''}
    <h3 class="h4">${L('Outings here', 'Sorties ici')}</h3>
    <p class="note">${L('Pick an outing to see its measurements.', 'Choisissez une sortie pour voir ses mesures.')}</p>
    <ul class="visits">${v.map(x => `<li><button data-openat="${esc(x.c.id)}|${x.pos[0].lat}|${x.pos[0].lon}" title="${L('See the measurements of this outing', 'Voir les mesures de cette sortie')}"><span><b>${esc(x.c.name)}</b><span class="note">${KIND[x.c.kind]} · ${fDate(x.t)} · ${ptsTxt(x.pos.length)}</span></span><span class="go">${x.c.kind === 'profile' ? L('See the profiles ›', 'Voir les profils ›') : L('See the samples ›', 'Voir les échantillons ›')}</span></button></li>`).join('') || `<li class="note">${L('No measurements here yet.', 'Aucune mesure ici pour l’instant.')}</li>`}</ul>
    <div class="row"><a class="btn" href="#lieu/${encodeURIComponent(s.id)}">${L('Everything measured here', 'Tout ce qui a été mesuré ici')}</a></div>`;
}

// #lieu/<id> : tout ce qui a été mesuré à un lieu, avec les profils superposés au fil du temps
let siteKey = null;
async function renderSitePage() {
  const id = decodeURIComponent(location.hash.slice(1).split('/')[1] || ''), s = siteById(id), root = $('#v-lieu');
  if (!s) { siteKey = null; root.innerHTML = `<p class="crumb"><a href="#carte">${L('Map', 'Carte')}</a> / ${L('Site', 'Lieu')}</p><h2>${L('Site not found', 'Lieu introuvable')}</h2>`; return; }
  const v = siteVisits(id), all = v.flatMap(x => x.pos.map(p => ({ ...p, c: x.c })));
  if (siteKey !== id) {
    siteKey = id;
    const t0 = all.reduce((a, p) => !a || p.t_start < a ? p.t_start : a, null), t1 = all.reduce((a, p) => !a || p.t_start > a ? p.t_start : a, null);
    root.innerHTML = `<p class="crumb"><a href="#carte">${L('Map', 'Carte')}</a> / ${L('Site', 'Lieu')}</p>
      <div class="fhead"><h2>${esc(s.name)}</h2><p>${L('Monitored site', 'Lieu suivi')} · ${ptsTxt(all.length)} · ${pl(v.length, 'outing', 'sortie')}${t0 ? ` · ${fDate(t0) === fDate(t1) ? fDate(t0) : L(`from ${fDate(t0)} to ${fDate(t1)}`, `du ${fDate(t0)} au ${fDate(t1)}`)}` : ''}</p></div>
      ${s.description ? `<p class="lead">${esc(s.description)}</p>` : ''}
      <div class="mapgrid"><div><div id="lmap" class="map small"></div><p class="note">${L(`Centre ${n2(s.lat)} N, ${n2(s.lon)} E · radius ${n0(s.radius_m)} m: any measurement taken inside this circle belongs to the site.`, `Centre ${n2(s.lat)} N, ${n2(s.lon)} E · rayon ${n0(s.radius_m)} m : toute mesure faite dans ce cercle est rattachée au lieu.`)}</p></div>
        <aside class="panel">
        ${v.some(x => x.c.kind === 'profile') || !v.some(x => x.c.kind === 'plankton') ? `<h3 class="h4">${L('Profiles over time', 'Profils au fil du temps')}</h3><div class="seg" role="group" aria-label="Variable" id="lvars"></div><div id="lchart" class="chart"></div><p class="note caption" id="lcap"></p>` : ''}
        ${v.some(x => x.c.kind === 'plankton') ? `<h3 class="h4">${L('Plankton composition', 'Composition du plancton')}</h3><div id="lfew" class="few" hidden></div><div id="lcomp" class="chart"></div><p class="note caption">${L('Share of each taxon among the organisms checked by a person, sample by sample, from oldest to most recent. In brackets: organisms counted.', 'Part de chaque taxon parmi les organismes vérifiés par une personne, échantillon par échantillon, du plus ancien au plus récent. Entre parenthèses : organismes comptés.')}</p>` : ''}</aside></div>
      <h3>${L('All measurements', 'Toutes les mesures')}</h3>
      <div class="scroll"><table><thead><tr><th>${L('Start', 'Début')}</th><th>${L('Campaign', 'Campagne')}</th><th>Type</th><th>${L('Max depth', 'Profondeur max')}</th><th></th></tr></thead><tbody>
      ${all.sort((a, b) => a.t_start < b.t_start ? 1 : -1).map(p => `<tr><td>${fDT(p.t_start)}</td><td>${esc(p.c.name)}</td><td>${KIND[p.c.kind]}</td><td>${p.max_depth != null ? n1(p.max_depth) + ' m' : '–'}</td>
        <td><div class="row"><button data-openat="${esc(p.c.id)}|${p.lat}|${p.lon}">${L('Map', 'Carte')}</button><a class="btn" href="${ficheHash({ kind: 'campaign', id: p.c.id })}">${L('Details', 'Fiche')}</a></div></td></tr>`).join('')}</tbody></table></div>`;
    document.title = `${s.name} – Sailowtech Observatory`;
    S.lmap = createMap($('#lmap'), CONFIG, x => { if (x.cid) openCampaign(x.cid, x); });
    S.lmap.setData({ points: all.map(p => point(p.lon, p.lat, { cid: p.c.id, kind: p.c.kind, lat: p.lat, lon: p.lon })), lines: [] });
    S.lmap.setSites([{ ...s, grouped: false, count: all.length, labelDy: 0 }]);
    S.lmap.fit([[s.lon, s.lat], ...all.map(p => [p.lon, p.lat])]);
    S.lmap.setSites([{ ...s, grouped: false, count: all.length, labelDy: S.lmap.pxOf(s.lat, s.lon, s.radius_m) }]);
  }
  await Promise.all([renderSiteChart(s, v), renderSitePlankton(s, v)]);
}
// Échantillon de plancton trop peu trié pour que ses proportions soient fiables
const FEW_SHARE = 0.05, FEW_ORGANISMS = 100;
const fewChecked = s => s.organisms_validated > 0 && (s.organisms_validated < FEW_ORGANISMS || (s.images_total > 0 && s.images_validated / s.images_total < FEW_SHARE));
// Tri inachevé qui fausse les proportions : texte écrit à la main dans campaign.json (ecotaxa.fixes)
const sortingText = s => s.sorting ? `<b>${L('Sorting in progress', 'Tri en cours')}</b>${L(': ', ' : ')}${esc(L(s.sorting.en || s.sorting.fr, s.sorting.fr || s.sorting.en))}` : '';
const FEW_WHY = () => L('The proportions are only indicative and may not represent the lake.', 'Les proportions sont indicatives et ne représentent pas forcément le lac.');
// Plancton du lieu : une barre par échantillon, toutes sorties confondues
async function renderSitePlankton(s, v) {
  const el = $('#lcomp'); if (!el) return;
  const list = (await Promise.all(v.filter(x => x.c.kind === 'plankton').map(async ({ c }) => {
    const R = await rows(c.id);
    return (c.samples || []).filter(x => siteOf(x.lat, x.lon)?.id === s.id)
      .map(x => ({ t: x.time_utc, id: x.id, few: fewChecked(x), sorting: sortingText(x), name: `${x.id} (${n0(x.organisms_validated)})`, vals: Object.fromEntries(R.filter(r => r.instrument_id === x.id).map(r => [r.variable, +r.value])) }));
  }))).flat().sort((a, b) => a.t < b.t ? -1 : 1);
  if (!el.isConnected) return;
  const few = list.filter(x => x.few), w = $('#lfew');
  const warn = list.filter(x => x.sorting).map(x => `${esc(x.id)} – ${x.sorting}`);
  if (few.length) warn.unshift(`<b>${L('Few images checked', 'Peu d’images vérifiées')}</b> ${few.length === list.length && few.length > 1 ? L('in all these samples', 'dans tous ces échantillons') : L('in ', 'dans ') + few.map(x => esc(x.id)).join(', ')}. ${FEW_WHY()}`);
  w.hidden = !warn.length;
  w.innerHTML = warn.join('<br>');
  composition(el, list);
}
// Parts empilées : les taxons principaux dans leur couleur fixe (celle de la carte), le reste regroupé
function composition(el, list) {
  const bars = list.map(s => ({ name: s.name, main: s.main, shares: mainShares(s.vals) }));
  Obs.compositionChart(el, bars, [...MAIN_TAXA, '_other'].filter(k => bars.some(s => s.shares[k])).map(k => ({ key: k, label: taxonLabel(k), color: taxonColor(k) })));
}
async function renderSiteChart(s, v) {
  const el = $('#lchart'); if (!el) return;
  // mesures de chaque sortie faites dans le cercle du lieu, découpées en profils
  const R = (await Promise.all(v.filter(x => x.c.kind === 'profile').map(x => rows(x.c.id)))).flat()
    .filter(r => r.depth_m != null && r.quality_flag !== 4 && distM(+r.lat, +r.lon, s.lat, s.lon) <= s.radius_m);
  const vars = [...new Set(R.map(r => r.variable))].filter(x => S.cat[x]);
  if (!vars.length) { el.innerHTML = `<p class="note">${L('No profile at this site yet.', 'Pas encore de profil à ce lieu.')}</p>`; $('#lvars').innerHTML = ''; return; }
  if (!vars.includes(S.lv)) S.lv = vars.includes('temperature') ? 'temperature' : vars[0];
  $('#lvars').innerHTML = vars.map(x => `<button data-lv="${esc(x)}" aria-pressed="${x === S.lv}">${esc(S.cat[x].label)}</button>`).join('');
  const V = S.cat[S.lv], sel = R.filter(r => r.variable === S.lv), cast = castsOf(sel);
  const zmax = Math.max(...sel.map(r => +r.depth_m)), step = zmax <= 15 ? .5 : zmax <= 120 ? 1 : 5;
  const groups = new Map();
  for (const r of sel) { const k = cast(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const traces = [...groups.values()].map(g => {
    const b = profileBins(g, step), t = g.reduce((a, r) => !a || r.time < a ? r.time : a, null);
    return { name: fDT(t), t, x: b.v, y: b.z, doubtful: b.doubtful };
  }).filter(x => x.x.length).sort((a, b) => a.t < b.t ? -1 : 1);
  Obs.timeProfilesChart(el, traces, `${V.label} (${V.unit})`, V.unit);
  $('#lcap').textContent = L(`${pl(traces.length, 'profile', 'profile')}, from oldest (light) to most recent (dark). Median per ${n2(step)} m layer${traces.some(x => x.doubtful) ? '; some profiles only have doubtful measurements' : ', doubtful measurements excluded'}.`,
    `${pl(traces.length, 'profil', 'profil')}, du plus ancien (clair) au plus récent (foncé). Médiane par tranche de ${n2(step)} m${traces.some(x => x.doubtful) ? ' ; certains profils n’ont que des mesures douteuses' : ', mesures douteuses exclues'}.`);
}

let panelTok = 0;
const liveBadge = () => `<span class="badge b-live">${L('Active', 'Active')}</span>`;
// Boutons communs aux panneaux de campagne (fiche, CSV, citer, signaler) et bloc « À propos »
const campButtons = c => `<div class="row">${S.view === 'fiche' ? '' : `<a class="btn" href="${ficheHash({ kind: 'campaign', id: c.id })}">${L('Full details', 'Fiche complète')}</a>`}<button data-dl="${esc(c.id)}">${L('Download CSV', 'Télécharger le CSV')}</button><button data-cite="${esc(c.id)}">${L('Cite', 'Citer')}</button><button data-report="campaign:${esc(c.id)}">${L('Report a problem', 'Signaler un problème')}</button></div>`;
const campAbout = c => c.description ? `<details class="about" open><summary>${L('About this campaign', 'À propos de cette campagne')}</summary>${descHtml(c.description)}<p class="note">${L('Licence', 'Licence')} ${esc(c.license)}.</p></details>` : `<p class="note">${L('Licence', 'Licence')} ${esc(c.license)}.</p>`;
async function renderPanel() {
  const tok = ++panelTok, p = panelEl();
  if (!p) return;
  if (S.sel?.kind === 'station' && permSt(S.sel.sid)) return renderStationPanel(tok);
  if (S.sel?.kind === 'site' && siteById(S.sel.id)) return renderSitePanel();
  delete p.dataset.sid;
  const c = S.sel && camp(S.sel.cid);
  if (!c && S.mode === 'plankton' && S.view !== 'fiche') return renderLakesPanel(p, tok);
  if (!c) {
    const latest = pub().slice().sort((a, b) => (startOf(b.id) || '').localeCompare(startOf(a.id) || '')).slice(0, 6);
    const sts = S.perm.filter(s => posOf(s));
    p.innerHTML = `${sts.length ? `<h2>Stations</h2><ul class="latest">${sts.map(s => `<li><button data-station="${esc(s.id)}"><b>${esc(s.name)} ${isLive(s) ? liveBadge() : ''}</b><span class="note">${tilesLine(s.id)}</span></button></li>`).join('')}</ul>` : ''}
      <h2${sts.length ? ' class="gap"' : ''}>${L('Latest campaigns', 'Dernières campagnes')}</h2>
      <ul class="latest">${latest.map(c => `<li><button data-open="${esc(c.id)}"><b>${esc(c.name)}</b><span class="note">${KIND[c.kind]}, ${startOf(c.id) ? fDate(startOf(c.id)) : ''}, ${esc(c.organization)}</span></button></li>`).join('') || `<li>${L('No validated campaign yet.', 'Aucune campagne validée pour l’instant.')}</li>`}</ul>`;
    return;
  }
  if (!S.cache.has(c.id)) p.innerHTML = `<p class="note">${L('Loading measurements…', 'Chargement des mesures…')}</p>`;
  let R;
  try { R = await rows(c.id); } catch (e) { p.innerHTML = `<p>${L('Could not load the measurements: ', 'Impossible de charger les mesures : ')}${esc(e.message)}</p>`; return; }
  if (tok !== panelTok) return;
  R = R.filter(r => r.quality_flag !== 4);
  if (c.kind === 'sample' || c.kind === 'plankton') return renderSamplePanel(c, R, p);

  let here = R, stationIdx = 0, nSt = 1, profs = [];
  if (c.kind === 'profile') {
    const cast = castsOf(R), first = new Map();
    for (const r of R) { const k = cast(r); if (!first.has(k) || r.time < first.get(k).time) first.set(k, r); }
    profs = [...first].map(([k, r]) => ({ k, lat: +r.lat, lon: +r.lon, t: r.time })).sort((a, b) => a.t < b.t ? -1 : 1);
    const keys = profs.map(p => p.k);
    nSt = keys.length;
    const pk = key(S.sel.lat, S.sel.lon);
    const k = keys.includes(S.sel.cast) ? S.sel.cast : keys.find(x => x.startsWith(pk + '|')) || keys[0];
    stationIdx = keys.indexOf(k);
    here = R.filter(r => cast(r) === k);
  }
  S.profiles = profs;
  const vars = [...new Set(here.map(r => r.variable))].filter(v => S.cat[v]);
  if (!vars.includes(S.pv)) S.pv = vars[0];
  const V = S.cat[S.pv] || { label: S.pv, unit: '' };
  const times = here.map(r => r.time).sort();
  const depths = here.filter(r => r.depth_m != null).map(r => +r.depth_m);
  const f = here[0] || {};

  p.innerHTML = `<h2>${esc(c.name)}</h2>
    <p>${KIND[c.kind]}${c.kind === 'profile' && nSt > 1 ? L(`, profile ${stationIdx + 1} of ${nSt}`, `, profil ${stationIdx + 1} sur ${nSt}`) : ''} ${badge(c.status)}</p>
    <div class="meta">
      <div><span>${c.kind === 'profile' ? 'Date' : L('Period', 'Période')}</span><b>${times.length ? fDT(times[0]) + (c.kind === 'profile' ? '' : ' – ' + fDT(times.at(-1))) : '–'}</b></div>
      ${c.kind !== 'track' ? `<div><span>Position</span><b>${(+f.lat).toFixed(3)} N, ${(+f.lon).toFixed(3)} E</b></div>` : ''}
      ${depths.length ? `<div><span>${L('Max depth', 'Profondeur max')}</span><b>${n2(Math.max(...depths))} m</b></div>` : ''}
      <div><span>Organisation</span><b>${esc(c.organization)}</b></div>
      ${siteOf(f.lat, f.lon) ? `<div><span>${L('Monitored site', 'Lieu suivi')}</span><b><a href="#lieu/${encodeURIComponent(siteOf(f.lat, f.lon).id)}">${esc(siteOf(f.lat, f.lon).name)}</a></b></div>` : ''}
      <div><span>Instrument</span><b>${esc(c.instrument)}${c.serial_number ? ` (${esc(c.serial_number)})` : ''}</b></div>
      ${c.route?.length ? `<div><span>${L('Boat route', 'Route du bateau')}</span><b>${L('solid line: GPS track', 'trait plein : trace GPS')}${c.route.some(l => l.approx) ? L('; dotted: rebuilt from the ports of call', ' ; pointillés : reconstruite d’après les escales') : ''}</b></div>` : ''}
      <div><span>${L('Calibration', 'Étalonnage')}</span><b>${c.calibration_date ? fDate(c.calibration_date + 'T12:00:00Z') : L('not given', 'non indiqué')}</b></div>
    </div>
    ${nSt > 1 ? `<div class="pbar" role="group" aria-label="${L('Profile shown', 'Profil affiché')}">
      <button data-pstep="-1" aria-label="${L('Previous profile', 'Profil précédent')}" ${stationIdx ? '' : 'disabled'}>‹</button>
      <select id="psel" aria-label="${L('Choose the profile', 'Choisir le profil')}">${profs.map((x, i) => `<option value="${esc(x.k)}"${i === stationIdx ? ' selected' : ''}>${L(`Profile ${i + 1} of ${nSt}`, `Profil ${i + 1} sur ${nSt}`)} · ${esc(fDT(x.t))}</option>`).join('')}</select>
      <button data-pstep="1" aria-label="${L('Next profile', 'Profil suivant')}" ${stationIdx < nSt - 1 ? '' : 'disabled'}>›</button>
    </div>` : ''}
    <div class="seg" role="group" aria-label="Variable">${vars.map(v => `<button data-pv="${esc(v)}" aria-pressed="${v === S.pv}">${esc(S.cat[v].label)}</button>`).join('')}</div>
    <div id="pchart" class="chart"></div>
    <p class="insight" id="insight"></p>
    <p class="note caption" id="pcap"></p>
    ${campButtons(c)}
    ${campAbout(c)}`;

  const sel = here.filter(r => r.variable === S.pv);
  const vals = sel.map(r => +r.value);
  const el = $('#pchart'), ins = $('#insight');
  if (c.kind === 'profile' && sel.some(r => r.depth_m != null)) {
    const groups = new Map(), cast = castsOf(R);
    R.filter(r => r.variable === S.pv && r.depth_m != null).forEach(r => {
      const k = cast(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r);
    });
    const zmax = Math.max(...R.filter(r => r.depth_m != null).map(r => +r.depth_m));
    const step = zmax <= 15 ? .5 : zmax <= 120 ? 1 : 5;
    const mainK = cast(f);
    let doubtful = false;
    const profiles = [...groups].map(([k, g], i) => {
      const b = profileBins(g, step); if (b.doubtful && k === mainK) doubtful = true;
      return { name: `Station ${i + 1}`, x: b.v, y: b.z, main: k === mainK };
    });
    profileChart(el, profiles, `${V.label} (${V.unit})`, V.unit);
    const mp = profiles.find(t => t.main) || { x: [], y: [] };
    const m = mp.y.map((z, i) => ({ depth_m: z, value: mp.x[i] }));
    let best = null;
    if (S.pv === 'temperature') {
      for (let i = 1; i < m.length; i++) {
        const dz = m[i].depth_m - m[i - 1].depth_m; if (dz <= 0) continue;
        const g = (m[i - 1].value - m[i].value) / dz;
        if (!best || g > best.g) best = { g, z: (m[i].depth_m + m[i - 1].depth_m) / 2 };
      }
    }
    ins.textContent = !m.length ? L('No valid measurement for this profile.', 'Aucune mesure valable pour ce profil.')
      : best && best.g > .3 && m[0].value - m.at(-1).value > 1
      ? L(`Thermocline around ${n0(best.z)} m: the water goes from ${n2(m[0].value)} °C at the surface to ${n2(m.at(-1).value)} °C at the bottom.`, `Thermocline vers ${n0(best.z)} m : l’eau passe de ${n2(m[0].value)} °C en surface à ${n2(m.at(-1).value)} °C au fond.`)
      : L(`${V.label}: ${n2(m[0].value)} ${V.unit} at ${n2(m[0].depth_m)} m, ${n2(m.at(-1).value)} ${V.unit} at ${n2(m.at(-1).depth_m)} m.${S.pv === 'temperature' ? ' No marked thermocline.' : ''}`,
          `${V.label} : ${n2(m[0].value)} ${V.unit} à ${n2(m[0].depth_m)} m, ${n2(m.at(-1).value)} ${V.unit} à ${n2(m.at(-1).depth_m)} m.${S.pv === 'temperature' ? ' Pas de thermocline marquée.' : ''}`);
    if (doubtful) el.insertAdjacentHTML('afterend', doubtNote(V.label));
    $('#pcap').textContent = L(`${nSt > 1 ? `In orange, this profile; in grey, ${nSt === 2 ? 'the other one' : `the ${nSt - 1} others`}. ` : ''}Median per ${n2(step)} m layer${doubtful ? '' : ', doubtful measurements excluded'}.`,
      `${nSt > 1 ? `En orange, ce profil ; en gris, ${nSt === 2 ? 'l’autre' : `les ${nSt - 1} autres`}. ` : ''}Médiane par tranche de ${n2(step)} m${doubtful ? '' : ', mesures douteuses exclues'}.`);
  } else {
    const s = sel.slice().sort((a, b) => a.time < b.time ? -1 : 1);
    seriesChart(el, [{ name: V.label, x: s.map(r => r.time), y: s.map(r => r.value) }], `${V.label} (${V.unit})`, V.unit);
    if (s.length && s.every(r => +r.quality_flag >= 3)) el.insertAdjacentHTML('afterend', doubtNote(V.label));
    const mean = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    ins.textContent = vals.length ? L(`${V.label}: mean ${n2(mean)} ${V.unit}, from ${n2(Math.min(...vals))} to ${n2(Math.max(...vals))} ${V.unit} (${n0(vals.length)} measurements).`, `${V.label} : moyenne ${n2(mean)} ${V.unit}, de ${n2(Math.min(...vals))} à ${n2(Math.max(...vals))} ${V.unit} (${n0(vals.length)} mesures).`)
      : L('No measurement for this variable.', 'Aucune mesure pour cette variable.');
  }
  if (c.kind === 'track') {
    const lo = Math.min(...vals), hi = Math.max(...vals);
    curMap().values(sel.map(r => point(+r.lon, +r.lat, { cid: c.id, kind: 'track', t: hi > lo ? (r.value - lo) / (hi - lo) : .5 })));
    legend({ label: V.label, min: lo, max: hi, unit: V.unit });
  }
}

// ---------------------------------------------------------------- échantillons : analysés en laboratoire (PFAS…, kind sample)
// ou plancton photographié au PlanktoScope et trié sur EcoTaxa (kind plankton)
// Un échantillon = une fiche de campaign.json (samples) ; ses mesures portent son identifiant dans instrument_id.
// Un composé recherché (analytes) sans mesure n'a pas été détecté.
function renderSamplePanel(c, R, p) {
  const meta = c.samples?.length ? c.samples : [...new Set(R.map(r => r.instrument_id))].map(id => { const r = R.find(x => x.instrument_id === id); return { id, time_utc: r.time, lat: +r.lat, lon: +r.lon }; });
  const list = meta.slice().sort((a, b) => a.time_utc < b.time_utc ? -1 : a.time_utc > b.time_utc ? 1 : a.id < b.id ? -1 : 1);
  S.profiles = list.map(s => ({ k: s.id, lat: s.lat, lon: s.lon, t: s.time_utc }));
  const pk = key(S.sel.lat, S.sel.lon);
  const cur = list.find(s => s.id === S.sel.cast) || list.find(s => key(s.lat, s.lon) === pk) || list[0];
  const idx = list.indexOf(cur), n = list.length;
  const analytes = (c.analytes || [...new Set(R.map(r => r.variable))]).filter(v => S.cat[v]);
  const val = (id, v) => R.find(r => r.instrument_id === id && r.variable === v);
  // composés détectés au moins une fois, du plus souvent détecté au moins souvent
  const det = analytes.map(v => [v, list.filter(s => val(s.id, v)).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  if (!det.includes(S.pv)) S.pv = det.includes('pfos') ? 'pfos' : det[0];
  const V = S.cat[S.pv] || { label: S.pv, unit: '' };
  const mine = analytes.map(v => ({ v, r: val(cur.id, v) })), found = mine.filter(x => x.r).sort((a, b) => b.r.value - a.r.value), nd = mine.filter(x => !x.r);
  const dup = list.filter(s => s !== cur && s.time_utc === cur.time_utc && key(s.lat, s.lon) === key(cur.lat, cur.lon));
  const site = siteOf(cur.lat, cur.lon);
  const img = c.kind === 'plankton' || c.method === 'imaging', grp = v => groupName(c.groups?.[v]);
  p.innerHTML = `<h2>${esc(c.name)}</h2>
    <p>${L(`${c.matrix ? cap(MATRIX[c.matrix] || esc(c.matrix)) + ' samples' : 'Samples'}, sample ${idx + 1} of ${n}`, `${KIND.sample}${c.matrix ? ` de ${MATRIX[c.matrix] || esc(c.matrix)}` : ''}, échantillon ${idx + 1} sur ${n}`)} ${badge(c.status)}</p>
    <div class="meta">
      <div><span>${L('Sample', 'Échantillon')}</span><b>${esc(cur.id)}${cur.site ? ` · ${esc(cur.site)}` : ''}${dup.length ? ` <span class="note">(${L('duplicate: ', 'duplicat : ')}${dup.map(d => esc(d.id)).join(', ')})</span>` : ''}</b></div>
      <div><span>Date</span><b>${fDT(cur.time_utc)}</b></div>
      <div><span>Position</span><b>${(+cur.lat).toFixed(4)} N, ${(+cur.lon).toFixed(4)} E</b></div>
      ${cur.water_depth_m != null ? `<div><span>${c.matrix === 'plankton' ? L('Bottom depth', 'Profondeur du fond') : L('Water depth', 'Profondeur d’eau')}</span><b>${n1(cur.water_depth_m)} m</b></div>` : ''}
      ${cur.water_temperature_c != null ? `<div><span>${L('Water', 'Eau')}</span><b>${n1(cur.water_temperature_c)} °C</b></div>` : ''}
      ${cur.mass_g != null ? `<div><span>${L('Mass analysed', 'Masse analysée')}</span><b>${n2(cur.mass_g)} g</b></div>` : ''}
      ${img && cur.images_total ? `<div><span>Images</span><b>${n0(cur.images_total)}, ${L(`${Math.round(100 * cur.images_validated / cur.images_total)} % checked by a person`, `dont ${Math.round(100 * cur.images_validated / cur.images_total)} % vérifiées`)}</b></div>` : ''}
      ${img && cur.organisms_validated != null ? `<div><span>${L('Organisms counted', 'Organismes comptés')}</span><b>${n0(cur.organisms_validated)}</b></div>` : ''}
      ${img && cur.volume_filtered_l != null ? `<div><span>${L('Water filtered', 'Eau filtrée')}</span><b>${n1(cur.volume_filtered_l / 1000)} m³</b></div>` : ''}
      ${site ? `<div><span>${L('Monitored site', 'Lieu suivi')}</span><b><a href="#lieu/${encodeURIComponent(site.id)}">${esc(site.name)}</a></b></div>` : ''}
      <div><span>${img ? L('Method', 'Méthode') : L('Analysis', 'Analyse')}</span><b>${esc(c.instrument)}</b></div>
    </div>
    ${cur.note ? `<p class="note">${L('Field note: ', 'Note de terrain : ')}${esc(cur.note)}</p>` : ''}
    ${n > 1 ? `<div class="pbar" role="group" aria-label="${L('Sample shown', 'Échantillon affiché')}">
      <button data-pstep="-1" aria-label="${L('Previous sample', 'Échantillon précédent')}" ${idx ? '' : 'disabled'}>‹</button>
      <select id="psel" aria-label="${L('Choose the sample', 'Choisir l’échantillon')}">${list.map((s, i) => `<option value="${esc(s.id)}"${i === idx ? ' selected' : ''}>${esc(s.id)}${s.site ? ' · ' + esc(s.site) : ''} · ${esc(fDate(s.time_utc))}</option>`).join('')}</select>
      <button data-pstep="1" aria-label="${L('Next sample', 'Échantillon suivant')}" ${idx < n - 1 ? '' : 'disabled'}>›</button>
    </div>` : ''}
    <h3 class="h4">${L('In this sample', 'Dans cet échantillon')}</h3>
    ${img && cur.sorting ? `<p class="few">${sortingText(cur)}</p>` : ''}
    ${img && fewChecked(cur) ? `<p class="few"><b>${L('Few images checked', 'Peu d’images vérifiées')}</b>${L(': ', ' : ')}${n0(cur.organisms_validated)} ${cur.organisms_validated > 1 ? L('organisms counted', 'organismes comptés') : L('organism counted', 'organisme compté')}${cur.images_total ? L(` out of ${n0(cur.images_total)} images`, ` sur ${n0(cur.images_total)} images`) : ''}. ${FEW_WHY()}</p>` : ''}
    ${found.length ? `<table class="samp"><tbody>${found.map(x => `<tr${x.r.quality_flag === 3 ? ' class="dim"' : ''}><td>${esc(S.cat[x.v].label)}</td><td>${n2s(x.r.value)} ${esc(S.cat[x.v].unit)}</td><td>${img ? esc(grp(x.v)) : x.r.quality_flag === 3 ? L('doubtful', 'douteuse') : ''}</td></tr>`).join('')}</tbody></table>` : `<p class="note">${img ? L('No organism checked yet.', 'Aucun organisme vérifié pour l’instant.') : L('No compound detected.', 'Aucun composé détecté.')}</p>`}
    ${img ? `<p class="note">${L('Share of each taxon among the organisms whose class was checked by a person.', 'Part de chaque taxon parmi les organismes dont la classe a été vérifiée par une personne.')}</p>${gallery(c, cur)}` : ''}
    ${nd.length ? `<p class="note">${img ? L(`Not seen among the checked images of ${esc(cur.id)}: `, `Pas vus parmi les images vérifiées de ${esc(cur.id)} : `) : L(`Not detected in ${esc(cur.id)} (${nd.length}): `, `Non détectés dans ${esc(cur.id)} (${nd.length}) : `)}${nd.map(x => esc(S.cat[x.v].label)).join(', ')}.</p>` : ''}
    ${img ? `<h3 class="h4">${L('Composition of the samples', 'Composition des échantillons')}</h3>
    <div id="pcomp" class="chart"></div>
    <p class="note caption">${L(`Share of the main taxa among the checked organisms; in orange, ${esc(cur.id)}.`, `Part des principaux taxons parmi les organismes vérifiés ; en orange, ${esc(cur.id)}.`)}</p>` : ''}
    <h3 class="h4">${L('Compare the samples', 'Comparer les échantillons')}</h3>
    <div class="seg" role="group" aria-label="${img ? 'Taxon' : L('Compound', 'Composé')}">${det.map(v => `<button data-pv="${esc(v)}" aria-pressed="${v === S.pv}">${esc(S.cat[v].label)}</button>`).join('')}</div>
    <div id="pchart" class="chart"></div>
    <p class="note caption">${img ? L(`All the samples of the campaign; in orange, ${esc(cur.id)}. “n.d.”: not seen among the checked images.`, `Tous les échantillons de la campagne ; en orange, ${esc(cur.id)}. « n.d. » : pas vu parmi les images vérifiées.`) : L(`All the samples of the campaign; in orange, ${esc(cur.id)}. Light bars: doubtful values. “n.d.”: not detected.`, `Tous les échantillons de la campagne ; en orange, ${esc(cur.id)}. Barres claires : valeurs douteuses. « n.d. » : non détecté.`)}</p>
    ${campButtons(c)}
    ${img && c.ecotaxa ? `<p class="note"><a href="${esc(c.ecotaxa.url)}">${L('All the images on EcoTaxa', 'Toutes les images sur EcoTaxa')}</a></p>` : ''}
    ${campAbout(c)}`;
  if (img) composition($('#pcomp'), list.map(s => ({ name: s.id, main: s === cur, vals: Object.fromEntries(analytes.map(v => [v, +val(s.id, v)?.value || 0])) })));
  Obs.samplesChart($('#pchart'), list.map(s => { const r = val(s.id, S.pv); return { name: s.id + (s.site ? ' · ' + s.site : ''), value: r ? +r.value : null, doubtful: r?.quality_flag === 3, main: s === cur }; }), `${V.label} (${V.unit})`, V.unit);
}
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
// Groupes de plancton (campaign.json, groups) : nom anglais
const GROUP_EN = { 'Diatomées': 'Diatoms', 'Chrysophycées': 'Golden algae', 'Dinoflagellés': 'Dinoflagellates', 'Algues vertes': 'Green algae', 'Zooplancton': 'Zooplankton' };
const groupName = g => g ? (Obs.lang() === 'en' ? GROUP_EN[g] || g : g) : '';
// Vignettes EcoTaxa : quelques images vérifiées par taxon, servies par EcoTaxa
function gallery(c, s) {
  if (!s.images || !c.ecotaxa?.vault) return '';
  const items = Object.entries(s.images).filter(([v]) => S.cat[v]).flatMap(([v, a]) => a.slice(0, 2).map(im => [v, im]));
  if (!items.length) return '';
  return `<div class="gallery">${items.map(([v, im]) => `<figure><a href="https://ecotaxa.obs-vlfr.fr/prj/${c.ecotaxa.project}?objid=${im.object}" title="${esc(S.cat[v].label)}"><img loading="lazy" src="${esc(c.ecotaxa.vault + im.file)}" alt="${esc(S.cat[v].label)}"></a><figcaption>${esc(S.cat[v].label)}</figcaption></figure>`).join('')}</div>
    <p class="note">${L('Images: PlanktoScope, via EcoTaxa.', 'Images : PlanktoScope, via EcoTaxa.')}</p>`;
}
// petites valeurs (ng/g) : 3 chiffres significatifs
const n2s = v => v >= 10 ? n1(v) : (+(+v).toPrecision(3)).toLocaleString(loc());

// ---------------------------------------------------------------- stations en continu
const flagN = (f, n) => FLAG[f] + (n > 1 ? L('', 's') : '');
const tilesLine = sid => latestOf(sid).filter(m => S.cat[m.variable]).map(m => `${esc(S.cat[m.variable].label)} ${n1(m.value)} ${esc(S.cat[m.variable].unit)}`).join(' ; ') || L('No measurements yet', 'Pas encore de mesures');
// Mesures brutes tant qu'il y en a moins de 2500 sur la période, sinon moyennes horaires, puis journalières
const bucketFor = (st, ms) => [0, 3600, 86400].find(b => ms / 1000 / Math.max(b, st.interval_s) <= 2500) ?? 86400;
const varsOf = st => [...new Set(st.deployments.flatMap(d => d.variables))].filter(v => S.cat[v]);

function openStation(sid) {
  const st = permSt(sid), p = st && posOf(st);
  if (!st) return;
  if (S.mode === 'plankton') setMode('all');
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
  if (p.dataset.sid !== st.id) p.innerHTML = `<p class="note">${L('Loading…', 'Chargement…')}</p>`;
  p.dataset.sid = st.id;
  let R = [];
  try { if (S.sv) R = await S.be.series(st.id, S.sv, t0, t1, bucket); } catch (e) { p.innerHTML = `<p>${L('Could not load the series: ', 'Impossible de charger la série : ')}${esc(e.message)}</p>`; return; }
  if (tok !== panelTok) return;

  const tiles = latestOf(st.id).filter(m => S.cat[m.variable]).sort((a, b) => vars.indexOf(a.variable) - vars.indexOf(b.variable));
  p.innerHTML = `<h2>${esc(st.name)}</h2>
    <p>${st.kind === 'mobile' ? L('Mobile station', 'Station mobile') : L('Continuous station', 'Station en continu')} ${live ? liveBadge() : `<span class="badge b-rejected">${last ? L('Silent', 'Silencieuse') : L('No measurements yet', 'Pas encore de mesures')}</span>`}
    ${last ? `<span class="note">${L('last measurement', 'dernière mesure')} ${fAgo(last)}</span>` : ''}</p>
    ${tiles.length ? `<div class="tiles" role="group" aria-label="Variable">${tiles.map(m => `<button data-sv="${esc(m.variable)}" aria-pressed="${m.variable === S.sv}"><span>${esc(S.cat[m.variable].label)}</span><b>${n1(m.value)} <small>${esc(S.cat[m.variable].unit)}</small></b>${m.quality_flag === 3 ? `<em>${L('doubtful', 'douteuse')}</em>` : ''}</button>`).join('')}</div>` : ''}
    ${vars.length ? `${tiles.length ? '' : `<div class="seg" role="group" aria-label="Variable">${vars.map(v => `<button data-sv="${esc(v)}" aria-pressed="${v === S.sv}">${esc(S.cat[v].label)}</button>`).join('')}</div>`}
    <div class="seg" role="group" aria-label="${L('Period', 'Période')}">${Object.entries(PERIODS).map(([k, [l]]) => `<button data-period="${k}" aria-pressed="${k === S.period}">${l}</button>`).join('')}</div>
    <div id="pchart" class="chart"></div><p class="insight" id="insight"></p>` : `<p class="note">${L('No instrument declared in the station sheet.', 'Aucun instrument déclaré dans la fiche de la station.')}</p>`}
    <div class="meta">
      ${pos ? `<div><span>Position${st.kind === 'mobile' ? L(' (last)', ' (dernière)') : ''}</span><b>${(+pos[0]).toFixed(3)} N, ${(+pos[1]).toFixed(3)} E</b></div>` : ''}
      ${st.elevation_m != null ? `<div><span>${L('Elevation', 'Altitude')}</span><b>${n0(st.elevation_m)} m</b></div>` : ''}
      <div><span>${L('Planned rate', 'Cadence prévue')}</span><b>${st.interval_s >= 60 ? L(`every ${n0(st.interval_s / 60)} min`, `toutes les ${n0(st.interval_s / 60)} min`) : L(`every ${st.interval_s} s`, `toutes les ${st.interval_s} s`)}</b></div>
      <div><span>Organisation</span><b>${esc(st.organization)}</b></div>
    </div>
    <h3 class="h4">Instruments</h3>${depsHTML(st, false)}
    ${st.description ? `<p class="note">${esc(st.description)}</p>` : ''}
    <div class="row" style="margin-top:12px">${S.view === 'fiche' ? '' : `<a class="btn" href="${ficheHash({ kind: 'station', slug: st.slug })}">${L('Full details', 'Fiche complète')}</a>`}${vars.length ? `<button data-sdl="${esc(st.id)}">${L('CSV of the period', 'CSV de la période')}</button>` : ''}<button data-scite="${esc(st.id)}">${L('Cite', 'Citer')}</button><button data-report="station:${esc(st.id)}">${L('Report a problem', 'Signaler un problème')}</button></div>
    <p class="note">Licence ${esc(st.license)}.</p>
    ${vars.length ? flagFormHTML(st) : ''}`;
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
  const mean = vals.length ? n2(vals.reduce((a, b) => a + b, 0) / vals.length) : '';
  $('#insight').innerHTML = !vals.length ? L(`No valid measurement over ${plabel}.`, `Aucune mesure valable sur ${plabel}.`)
    : L(`${esc(V.label)} over ${plabel}${bucket ? ` (${BUCKET[bucket]})` : ''}: mean ${mean} ${esc(V.unit)}, from ${n2(Math.min(...los))} to ${n2(Math.max(...his))} ${esc(V.unit)}.`,
        `${esc(V.label)} sur ${plabel}${bucket ? ` (${BUCKET[bucket]})` : ''} : moyenne ${mean} ${esc(V.unit)}, de ${n2(Math.min(...los))} à ${n2(Math.max(...his))} ${esc(V.unit)}.`)
      + (Object.keys(why).length ? `<span class="qc">${L('Left out of the line: ', 'Écartées de la courbe : ')}${Object.entries(why).map(([k, n]) => { const [f, r] = k.split('|'); return `${n0(n)} ${flagN(f, n)}${r ? ` (${esc(r)})` : ''}`; }).join(', ')}.</span>` : '')
      + (big.length ? `<span class="qc">${L('No valid measurement: ', 'Sans mesure valable : ')}${big.slice(0, 3).map(([a, b]) => L(`${Math.round((b - a) / 36e5)} h from ${fDT(a)}`, `${Math.round((b - a) / 36e5)} h à partir du ${fDT(a)}`)).join(' ; ')}${big.length > 3 ? L(` and ${big.length - 3} other period(s)`, ` et ${big.length - 3} autre(s) période(s)`) : ''}.</span>` : '')
      + (bucket ? `<span class="qc note">${L('Means only count valid measurements. The “24 hours” period shows every measurement.', 'Les moyennes ne comptent que les mesures valables. La période « 24 heures » montre chaque mesure.')}</span>` : '');
}

// « calibrated on 3 May 2025 » / « étalonné le 3 mai 2025 »
const calTxt = d => d ? L('calibrated on ', 'étalonné le ') + fDate(d + 'T12:00:00Z') : L('calibrated (date not given)', 'étalonné (date non indiquée)');
function depsHTML(st, admin) {
  if (!st.deployments.length) return `<p class="note">${L('No instrument installed.', 'Aucun instrument installé.')}</p>`;
  const ds = st.deployments.slice().sort((a, b) => b.started_at.localeCompare(a.started_at));
  return `<ul class="deps">${ds.map(d => {
    const on = !d.ended_at || Date.parse(d.ended_at) > Date.now();
    return `<li class="${on ? 'on' : ''}"><b>${esc(d.instrument)}</b>${d.serial_number ? ` <span class="note">n° ${esc(d.serial_number)}</span>` : ''}
      <span class="note">${on ? L('In service since ', 'En service depuis le ') + fDate(d.started_at) : L(`From ${fDate(d.started_at)} to ${fDate(d.ended_at)}`, `Du ${fDate(d.started_at)} au ${fDate(d.ended_at)}`)}, ${calTxt(d.calibration_date)}${d.height_m != null ? L(`, sensor at ${n1(d.height_m)} m`, `, capteur à ${n1(d.height_m)} m`) : ''}</span>
      <span class="note">${d.variables.map(v => esc(S.cat[v]?.label || v)).join(', ')}${d.notes ? '. ' + esc(d.notes) : ''}</span>
      ${admin && on ? `<button data-enddep="${esc(d.id)}">${L('Remove the instrument', 'Retirer l’instrument')}</button>` : ''}</li>`;
  }).join('')}</ul>`;
}

const localInput = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
function flagFormHTML(st) {
  return `<details id="flagform" class="flagform"><summary>${L('Set a period aside (validators)', 'Écarter une période (validateurs)')}</summary>
    <p class="note">${L('For example “sensor under snow”. The period is added to the station’s <code>flags.csv</code> file, through an edit on GitHub reviewed like the others. Measurements flagged bad disappear from the lines and the means, but stay in the downloads with their flag.', 'Par exemple « capteur sous la neige ». La période s’ajoute au fichier <code>flags.csv</code> de la station, par une modification sur GitHub relue comme les autres. Les mesures marquées mauvaises disparaissent des courbes et des moyennes, mais restent dans les téléchargements avec leur drapeau.')}</p>
    <div class="fields">
      <label>Variable<select id="fl-var"><option value="">${L('All', 'Toutes')}</option>${varsOf(st).map(v => `<option value="${esc(v)}"${v === S.sv ? ' selected' : ''}>${esc(S.cat[v].label)}</option>`).join('')}</select></label>
      <label>${L('New state', 'Nouvel état')}<select id="fl-flag"><option value="4">${L('Bad (set aside)', 'Mauvaises (écarter)')}</option><option value="3">${L('Doubtful', 'Douteuses')}</option><option value="1">${L('Good (restore)', 'Bonnes (rétablir)')}</option></select></label>
      <label>${L('From', 'Du')}<input type="datetime-local" id="fl-t0" value="${localInput(Date.now() - 864e5)}"></label>
      <label>${L('To', 'Au')}<input type="datetime-local" id="fl-t1" value="${localInput(Date.now())}"></label>
      <label class="full">${L('Reason', 'Raison')}<input type="text" id="fl-why" placeholder="${L('Sensor covered in snow', 'Capteur couvert de neige')}"></label>
    </div>
    <div class="row" style="margin-top:10px"><button data-zoomrange="1">${L('Use the range shown on the chart', 'Prendre la zone affichée du graphique')}</button><button class="pri" data-flag="${esc(st.id)}">${L('Prepare on GitHub', 'Préparer sur GitHub')}</button></div>
    <div id="flagnote"></div>
  </details>`;
}
// Prépare la ligne de flags.csv et ouvre le fichier sur GitHub (modification ou création)
async function applyFlag(sid) {
  const st = permSt(sid), t0 = $('#fl-t0').value, t1 = $('#fl-t1').value;
  if (!t0 || !t1 || t1 <= t0) return toast(L('Choose a valid period', 'Choisissez une période valide'));
  const z = v => new Date(v).toISOString().replace('.000Z', 'Z');
  const line = [z(t0), z(t1), $('#fl-var').value, $('#fl-flag').value, $('#fl-why').value.trim().replace(/[",\r\n]+/g, ' ')].join(',');
  const dir = `stations/${encodeURIComponent(st.slug)}`;
  let url, how;
  if (st.has_flags) {
    url = `${repoUrl()}/edit/main/${dir}/flags.csv`;
    try { await navigator.clipboard.writeText(line); how = L('The line is copied: paste it at the end of the file', 'La ligne est copiée : collez-la à la fin du fichier'); } catch { how = L('Copy this line at the end of the file', 'Copiez cette ligne à la fin du fichier'); }
  } else {
    url = `${repoUrl()}/new/main/${dir}?filename=flags.csv&value=${encodeURIComponent('t0,t1,variable,flag,reason\n' + line + '\n')}`;
    how = L('The file is already filled in', 'Le fichier est déjà rempli');
  }
  window.open(url, '_blank', 'noopener');
  $('#flagnote').innerHTML = `<p class="note">${how}${L(', then “Commit changes” and “Propose changes”. Another validator accepts, and the period is set aside at the next publication.', ', puis « Commit changes » et « Propose changes ». Un autre validateur accepte, et la période est écartée à la publication suivante.')}</p><pre>${esc(line)}</pre>`;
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
    const out = ['time_utc,variable,value,unit,quality_flag,qc_reason,instrument,serial_number,calibration_date'];
    const q = s => /[",\n]/.test(s ?? '') ? `"${String(s).replace(/"/g, '""')}"` : (s ?? '');
    for (const v of varsOf(st)) {
      for (const r of await S.be.series(sid, v, t0, t1, 0)) {
        const d = st.deployments.find(d => d.variables.includes(v) && d.started_at <= r.time && (!d.ended_at || d.ended_at > r.time));
        out.push([new Date(r.time).toISOString(), v, r.value, S.cat[v].unit, r.quality_flag, q(r.qc_reason), q(d?.instrument), q(d?.serial_number), d?.calibration_date || ''].join(','));
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `${st.slug}_${S.period}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { fail(e, L('Download failed', 'Téléchargement impossible')); }
}
// Textes de citation (jeu de données d'une station, d'une campagne)
const stCite = (st, url) => L(`${st.organization} (${new Date().getFullYear()}). ${st.name}, continuous measurements [dataset]. Sailowtech Observatory. Licence ${st.license}. Accessed ${fDate(Date.now())}. ${url}`,
  `${st.organization} (${new Date().getFullYear()}). ${st.name}, mesures en continu [jeu de données]. Sailowtech Observatory. Licence ${st.license}. Consulté le ${fDate(Date.now())}. ${url}`);
const campCite = (c, url) => `${c.organization} (${(startOf(c.id) || c.submitted_at || '').slice(0, 4)}). ${c.name} [${L('dataset', 'jeu de données')}]. Sailowtech Observatory. Licence ${c.license}. ${url}`;
async function citeStation(sid) {
  const st = permSt(sid);
  const t = stCite(st, `${location.origin}${location.pathname}`);
  try { await navigator.clipboard.writeText(t); toast(L('Citation copied', 'Citation copiée')); } catch { prompt('Citation :', t); }
}

// ---------------------------------------------------------------- page Stations
function renderStationsPage() {
  $('#st-list').innerHTML = S.perm.map(st => `<article class="subcard">
    <div class="sh"><h3>${esc(st.name)}</h3>${isLive(st) ? liveBadge() : `<span class="badge b-rejected">${lastTime(st.id) ? `${L('Silent', 'Silencieuse')} ${L(`(last measurement ${fAgo(lastTime(st.id))})`, `depuis ${fAgo(lastTime(st.id)).replace('il y a ', '')}`)}` : L('No measurements yet', 'Pas encore de mesures')}</span>`}</div>
    <p class="note">${st.kind === 'mobile' ? L('Mobile station', 'Station mobile') : L('Fixed station', 'Station fixe')}, ${esc(st.organization)}</p><p class="note">${tilesLine(st.id)}</p>
    ${st.description ? `<p>${esc(st.description)}</p>` : ''}
    <div class="cols">
      <div><h3 class="h4">Instruments</h3>${depsHTML(st, false)}</div>
      <div><h3 class="h4">${L('Data', 'Données')}</h3><p class="note">${L('Measurements sent roughly every hour. Each gets a quality flag (out of range, sudden jump, stuck value), and a validator can set a period aside.', 'Mesures envoyées toutes les heures environ. Chacune reçoit un drapeau qualité (hors plage, saut brutal, valeur bloquée), et un validateur peut écarter une période.')}</p>
        <div class="row" style="margin-top:10px"><a class="btn" href="${ficheHash({ kind: 'station', slug: st.slug })}">${L('Details', 'Fiche')}</a>${posOf(st) && varsOf(st).length ? `<button data-station="${esc(st.id)}">${L('On the map', 'Sur la carte')}</button>` : ''}<button data-scite="${esc(st.id)}">${L('Cite', 'Citer')}</button><a class="btn" href="${repoUrl()}/tree/main/stations/${encodeURIComponent(st.slug)}">${L('On GitHub', 'Sur GitHub')}</a></div></div>
    </div>
  </article>`).join('') || `<p class="note">${L('No station yet.', 'Aucune station pour l’instant.')}</p>`;
}
// Nouvelles données : index relu toutes les 4 minutes (en démo, une mesure arrive toutes les 20 s)
async function tick() {
  if (document.hidden) return;
  try { if (await S.be.refresh()) return reload(); S.latest = await S.be.latest(); } catch { return; }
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
    root.innerHTML = `<p class="crumb"><a href="#carte">${L('Map', 'Carte')}</a> / ${L('Details', 'Fiche')}</p><h2>${L('Dataset not found', 'Fiche introuvable')}</h2><p class="lead">${L('This dataset does not exist, is not validated yet, or has been removed.', 'Ce jeu de données n’existe pas, n’est pas encore validé, ou a été retiré.')}</p>`;
    return;
  }
  const t = targetOf(f), tab = TABS.some(([k]) => k === f.tab) ? f.tab : 'graphique';
  const k = t.kind + t.id;
  if (ficheKey !== k) {                         // nouvelle fiche : en-tête, onglets, mini-carte
    ficheKey = k;
    const c = f.c, st = f.st;
    const sub = c ? `${KIND[c.kind]}, ${esc(c.organization)} ${badge(c.status)}`
      : `${st.kind === 'mobile' ? L('Mobile station', 'Station mobile') : L('Continuous station', 'Station en continu')}, ${esc(st.organization)} ${isLive(st) ? liveBadge() : `<span class="badge b-rejected">${L('Silent', 'Silencieuse')}</span>`}`;
    root.innerHTML = `<p class="crumb"><a href="#carte">${L('Map', 'Carte')}</a> / ${c ? `<a href="#campagnes">${L('Campaigns', 'Campagnes')}</a>` : '<a href="#stations">Stations</a>'}</p>
      <div class="row between fhead"><div><h2>${esc(t.name)}</h2><p>${sub}</p></div>
        <div class="row"><button data-copylink="1">${L('Copy link', 'Copier le lien')}</button><button data-report="${t.kind}:${esc(t.id)}">${L('Report a problem', 'Signaler un problème')}</button></div></div>
      <nav class="tabs" role="tablist" aria-label="${L('Sections', 'Sections de la fiche')}">${TABS.map(([k, l]) => `<a role="tab" href="${ficheHash(t)}/${k}" data-tab="${k}">${l}</a>`).join('')}</nav>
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
  o.innerHTML = `<p class="note">${L('Loading…', 'Chargement…')}</p>`;
  try {
    o.innerHTML = await ({ donnees: tabData, telecharger: tabDownload, reproduire: tabReproduce, infos: tabInfo })[tab](f);
  } catch (e) { o.innerHTML = `<p>${L('Loading failed: ', 'Chargement impossible : ')}${esc(e.message)}</p>`; }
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
    note = L(`The first 100 measurements out of ${n0(total)}.`, `Les 100 premières mesures sur ${n0(total)}.`);
  } else {
    const t1 = new Date(Date.now() + 6e4).toISOString(), t0 = new Date(Date.now() - 864e5).toISOString();
    R = (await Promise.all(varsOf(f.st).map(async v => (await S.be.series(f.st.id, v, t0, t1, 0)).map(r => ({ ...r, variable: v })))))
      .flat().sort((a, b) => a.time < b.time ? 1 : -1);
    total = R.length; R = R.slice(0, 100);
    note = L(`The 100 most recent measurements out of ${n0(total)} received in the last 24 hours.`, `Les 100 mesures les plus récentes sur ${n0(total)} reçues ces dernières 24 heures.`);
  }
  const cols = f.c ? ['time', 'lat', 'lon', 'depth_m', 'variable', 'value', 'quality_flag'] : ['time', 'variable', 'value', 'quality_flag', 'qc_reason'];
  const cell = (r, k) => k === 'time' ? new Date(r.time).toISOString().replace('.000', '') : k === 'value' ? `${r.value} ${esc(S.cat[r.variable]?.unit || '')}` : esc(r[k] ?? '');
  return `<p class="note">${note} ${L('Times in UTC. Quality flag: 1 good, 3 doubtful, 4 bad.', 'Heures en UTC. Drapeau qualité : 1 bon, 3 douteux, 4 mauvais.')}</p>
    <div class="scroll"><table><thead><tr>${cols.map(k => `<th>${k === 'time' ? 'time_utc' : k}</th>`).join('')}</tr></thead>
    <tbody>${R.map(r => `<tr class="${r.quality_flag >= 3 ? 'q' + r.quality_flag : ''}">${cols.map(k => `<td>${cell(r, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function tabDownload(f) {
  const b = dataBase();
  if (f.c) {
    const url = `${b}campaigns/${f.c.id}/data.csv`;
    return `<div class="cols2"><div>
      <h3 class="h4">${L('CSV file', 'Fichier CSV')}</h3><p>${L('All the measurements of the campaign, in the site’s standard format, with their quality flag.', 'Toutes les mesures de la campagne, au format standard du site, avec leur drapeau qualité.')}</p>
      <div class="row"><button class="pri" data-dl="${esc(f.c.id)}">${L('Download CSV', 'Télécharger le CSV')}</button>${f.c.raw_file && S.be.fileUrl('') ? `<a class="btn" href="${esc(S.be.fileUrl(`campaigns/${f.c.id}/${f.c.raw_file}`))}">${L('Original file', 'Fichier d’origine')}</a>` : ''}</div>
      <p class="note">Licence ${esc(f.c.license)}${L(': ', ' : ')}${f.c.license === 'CC0 1.0' ? L('no conditions.', 'aucune condition.') : L('free reuse, citing the source (Information tab).', 'réutilisation libre en citant la source (onglet Informations).')}</p></div>
    <div><h3 class="h4">${L('In code', 'Par programme')}</h3>
      <pre>${esc(url)}</pre>
      <pre>import pandas as pd
df = pd.read_csv("${esc(url)}")
df = df[df.quality_flag == 1]</pre></div></div>`;
  }
  const months = f.st.months?.length ? f.st.months.slice(-2) : [new Date().toISOString().slice(0, 7)];
  return `<div class="cols2"><div>
      <h3 class="h4">${L('CSV file', 'Fichier CSV')}</h3><p>${L('Raw measurements of every variable, with quality flag, instrument and calibration date.', 'Mesures brutes de toutes les variables, avec drapeau qualité, instrument et date d’étalonnage.')}</p>
      <div class="seg" role="group" aria-label="${L('Period', 'Période')}">${Object.entries(PERIODS).map(([k, [l]]) => `<button data-period="${k}" aria-pressed="${k === S.period}">${l}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px"><button class="pri" data-sdl="${esc(f.st.id)}">${L('Download CSV', 'Télécharger le CSV')}</button></div>
      <p class="note">Licence ${esc(f.st.license)}.</p></div>
    <div><h3 class="h4">${L('In code', 'Par programme')}</h3>
      <p class="note">${L('One file per month: ', 'Un fichier par mois : ')}<code>time_utc, variable, value, quality_flag, qc_reason, lat, lon</code>.</p>
      <pre>${esc(`${b}stations/${f.st.slug}/${months.at(-1)}.csv`)}</pre>
      <pre>import pandas as pd
months = [${months.map(m => `"${m}"`).join(', ')}]
df = pd.concat(pd.read_csv(f"${esc(b)}stations/${esc(f.st.slug)}/{m}.csv") for m in months)
df = df[df.quality_flag == 1]</pre></div></div>`;
}

// Reproduire : d'où viennent les chiffres, et avec quel code
function tabReproduce(f) {
  const code = CONFIG.CODE_URL;
  if (f.c) {
    const c = f.c, repo = Object.entries(CONFIG.INSTRUMENT_CODE || {}).find(([k]) => c.instrument.toLowerCase().includes(k.toLowerCase()));
    return `<ol class="steps">
      <li><b>${L('Measurement', 'Mesure')}</b><span>${esc(c.instrument)}${c.serial_number ? `, n° ${esc(c.serial_number)}` : ''}${c.kind === 'plankton' ? '' : `, ${calTxt(c.calibration_date)}`}.
        ${repo ? `${L('Instrument code (firmware, interface): ', 'Code de l’instrument (firmware, interface) : ')}<a href="${esc(repo[1])}">${esc(repo[1].replace('https://', ''))}</a>.` : ''}</span></li>
      ${c.ecotaxa ? `<li><b>Source</b><span>${L('Images and their classes: EcoTaxa project', 'Images et leurs classes : projet EcoTaxa')} <a href="${esc(c.ecotaxa.url)}">n° ${+c.ecotaxa.project}</a>${L(', open to all.', ', ouvert à tous.')}</span></li>` : ''}
      <li><b>${L('File submitted', 'Fichier déposé')}</b><span>${c.raw_file ? (S.be.fileUrl('') ? `${L('The original file is kept as is: ', 'Le fichier d’origine est conservé tel quel : ')}<a href="${esc(S.be.fileUrl(`campaigns/${c.id}/${c.raw_file}`))}">${L('download', 'télécharger')}</a>.` : L('The original file is kept as is (no file in demo mode).', 'Le fichier d’origine est conservé tel quel (pas de fichier en mode démo).')) : ''}
        ${c.submitted_at ? `${L('Submitted on', 'Déposé le')} ${fDate(c.submitted_at)}${c.submitted_by ? ` ${L('by', 'par')} @${esc(c.submitted_by)}` : ''}${c.issue ? `, <a href="${repoUrl()}/issues/${+c.issue}">${L('see the discussion', 'voir la discussion')}</a>` : ''}.` : ''}</span></li>
      <li><b>${L('Conversion and automatic checks', 'Conversion et vérifications automatiques')}</b><span>${c.converter ? `${L('Converted from the source by', 'Converti depuis la source par')} <a href="${repoUrl()}/blob/main/${esc(c.converter)}">${esc(c.converter)}</a>${L(', in the data repository. Anyone can run it again and get the same figures:', ', dans le dépôt de données. Chacun peut le relancer et retrouver les mêmes chiffres :')} <code>python ${esc(c.converter)}</code>. ${L('The result is checked before publication by', 'Le résultat est vérifié avant publication par')} <a href="${repoUrl()}/blob/main/tools/verify.mjs">tools/verify.mjs</a>.</span>` : `${L('The file is converted to the standard format (one row per measurement) by', 'Le fichier est converti au format standard (une ligne par mesure) par')}
        ${code ? `<a href="${esc(code)}/blob/main/js/csv.js">js/csv.js</a>` : '<code>js/csv.js</code>'}${L(', then checked: first on the site, then by the data repository’s bot, with the same code. Result (in the language of the submission):', ', puis vérifié : d’abord sur le site, puis par le robot du dépôt de données, avec le même code. Résultat :')}</span>
        <ul class="checks">${checksHTML(c.checks || []) || `<li class="c-info"><b>i</b><span>${L('No check recorded.', 'Aucune vérification enregistrée.')}</span></li>`}</ul>`}</li>
      <li><b>${L('Review', 'Relecture')}</b><span>${L(`Validated${c.published_at ? ' on ' + fDate(c.published_at) : ''} by a validator from the team (pull request accepted on GitHub).`, `Validée${c.published_at ? ' le ' + fDate(c.published_at) : ''} par un validateur de l’équipe (demande d’ajout acceptée sur GitHub).`)}
        <a href="${repoUrl()}/commits/main/campaigns/${encodeURIComponent(c.id)}">${L('Change history', 'Historique des modifications')}</a>.</span></li>
    </ol>`;
  }
  const st = f.st, vars = varsOf(st);
  return `<ol class="steps">
    <li><b>${L('Instruments and calibrations', 'Instruments et étalonnages')}</b><span>${L('Each measurement is linked to the instrument installed at its time.', 'Chaque mesure est liée à l’instrument installé à son heure.')}</span>${depsHTML(st, false)}</li>
    <li><b>${L('Upload', 'Envoi')}</b><span>${L(`The station’s device measures every ${st.interval_s >= 60 ? n0(st.interval_s / 60) + ' min' : st.interval_s + ' s'} and sends its raw measurements every hour to the`, `L’appareil de la station mesure toutes les ${st.interval_s >= 60 ? n0(st.interval_s / 60) + ' min' : st.interval_s + ' s'} et envoie ses mesures brutes toutes les heures dans le`)} <a href="${repoUrl()}/tree/main/stations/${encodeURIComponent(st.slug)}">${L('data repository', 'dépôt de données')}</a>, ${L('with', 'avec')} ${code ? `<a href="${esc(code)}/blob/main/tools/station_upload.py">tools/station_upload.py</a>` : '<code>tools/station_upload.py</code>'}.</span></li>
    <li><b>${L('Quality control at publication', 'Contrôle qualité à la publication')}</b><span>${L('Rules applied by', 'Règles appliquées par')} <a href="${repoUrl()}/blob/main/tools/build.mjs">tools/build.mjs</a> ${L('in the data repository:', 'du dépôt de données :')}</span>
      <div class="scroll"><table><thead><tr><th>Variable</th><th>${L('Plausible range (otherwise: bad)', 'Plage plausible (sinon : mauvais)')}</th><th>${L('Largest jump between two measurements (otherwise: doubtful)', 'Saut maximal entre deux mesures (sinon : douteux)')}</th></tr></thead>
      <tbody>${vars.map(v => { const c = S.cat[v]; return `<tr><td>${esc(c.label)}</td><td>${c.min_value ?? '–'} ${L('to', 'à')} ${c.max_value ?? '–'} ${esc(c.unit)}</td><td>${c.max_step ?? '–'} ${esc(c.unit)}</td></tr>`; }).join('')}</tbody></table></div>
      <span class="note">${L('Also: the same value 6 times in a row is flagged doubtful (stuck sensor), except zero wind.', 'Et : la même valeur 6 fois de suite est marquée douteuse (capteur bloqué), sauf un vent nul.')}</span></li>
    <li><b>${L('Review', 'Relecture')}</b><span>${L('A validator can flag a whole period as bad (sensor under snow, broken…), in', 'Un validateur peut marquer une période entière comme mauvaise (capteur sous la neige, en panne…), dans')} <a href="${repoUrl()}/blob/main/stations/${encodeURIComponent(st.slug)}/flags.csv">flags.csv</a>. ${L('Hourly and daily means only count good measurements.', 'Les moyennes horaires et journalières ne comptent que les mesures bonnes.')}</span></li>
  </ol>`;
}

function tabInfo(f) {
  const t = targetOf(f), url = ficheUrl(t);
  if (f.c) {
    const c = f.c, st = stOf(c.id);
    const t0 = st.reduce((a, s) => !a || s.t_start < a ? s.t_start : a, null), t1 = st.reduce((a, s) => !a || s.t_end > a ? s.t_end : a, null);
    const depth = Math.max(0, ...st.map(s => +s.max_depth || 0));
    const vars = [...new Set(st.flatMap(s => s.variables || []))];
    return `<div class="cols2"><div><div class="meta">
        <div><span>Organisation</span><b>${esc(c.organization)}</b></div>
        <div><span>Type</span><b>${KIND[c.kind]}</b></div>
        <div><span>${L('Period', 'Période')}</span><b>${t0 ? fDT(t0) + (t1 && t1 !== t0 ? ' – ' + fDT(t1) : '') : '–'}</b></div>
        <div><span>Positions</span><b>${st.length}</b></div>
        ${depth ? `<div><span>${L('Max depth', 'Profondeur max')}</span><b>${n2(depth)} m</b></div>` : ''}
        <div><span>${L('Measurements', 'Mesures')}</span><b>${n0(nOf(c.id))}</b></div>
        <div><span>Instrument</span><b>${esc(c.instrument)}${c.serial_number ? ` (${esc(c.serial_number)})` : ''}</b></div>
        <div><span>${L('Calibration', 'Étalonnage')}</span><b>${c.calibration_date ? fDate(c.calibration_date + 'T12:00:00Z') : L('not given', 'non indiqué')}</b></div>
        <div><span>Licence</span><b>${esc(c.license)}</b></div>
      </div>
      ${c.description ? `<div class="about">${descHtml(c.description)}</div>` : ''}
      ${vars.length ? `<p class="note">${L('Quantities: ', 'Grandeurs : ')}${vars.map(v => esc(S.cat[v]?.label || v)).join(', ')}.</p>` : ''}</div>
      <div>${citeBlock(campCite(c, url), url)}</div></div>`;
  }
  const st = f.st, pos = posOf(st);
  return `<div class="cols2"><div><div class="meta">
      <div><span>Organisation</span><b>${esc(st.organization)}</b></div>
      <div><span>Type</span><b>${st.kind === 'mobile' ? L('Mobile station', 'Station mobile') : L('Fixed station', 'Station fixe')}</b></div>
      ${pos ? `<div><span>Position</span><b>${(+pos[0]).toFixed(4)} N, ${(+pos[1]).toFixed(4)} E</b></div>` : ''}
      ${st.elevation_m != null ? `<div><span>${L('Elevation', 'Altitude')}</span><b>${n0(st.elevation_m)} m</b></div>` : ''}
      <div><span>${L('In service since', 'En service depuis')}</span><b>${st.deployments.length ? fDate(st.deployments.map(d => d.started_at).sort()[0]) : '–'}</b></div>
      <div><span>${L('Planned rate', 'Cadence prévue')}</span><b>${st.interval_s >= 60 ? `${n0(st.interval_s / 60)} min` : `${st.interval_s} s`}</b></div>
      <div><span>Licence</span><b>${esc(st.license)}</b></div>
    </div>${st.description ? `<p>${esc(st.description)}</p>` : ''}
    <p class="note">${L('Quantities: ', 'Grandeurs : ')}${varsOf(st).map(v => esc(S.cat[v].label)).join(', ') || L('none yet', 'aucune pour l’instant')}.</p></div>
    <div>${citeBlock(stCite(st, url), url)}</div></div>`;
}
const citeBlock = (text, url) => `<h3 class="h4">${L('Cite this data', 'Citer ces données')}</h3><p class="cite">${esc(text)}</p>
  <div class="row"><button data-copytext="${esc(text)}">${L('Copy citation', 'Copier la citation')}</button></div>
  <h3 class="h4">${L('Address of this page', 'Adresse de cette fiche')}</h3><p><code class="url">${esc(url)}</code></p>`;

// ---------------------------------------------------------------- signalements (formulaire GitHub)
const reportUrl = t => issueUrl('signalement.yml', { title: `[Signalement] ${t.name}`, cible: t.name, lien: ficheUrl(t) });

// ---------------------------------------------------------------- campagnes
function renderCampaigns() {
  const q = $('#q').value.trim().toLowerCase();
  const list = pub().filter(c => [c.name, c.organization, c.instrument, c.description].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (startOf(b.id) || '').localeCompare(startOf(a.id) || ''));
  $('#camps').innerHTML = list.map(c => `<tr>
    <td><b>${esc(c.name)}</b>${c.description ? `<br><span class="note">${esc(descShort(c.description))}</span>` : ''}</td>
    <td data-l="Type">${KIND[c.kind]}</td><td data-l="Date">${startOf(c.id) ? fDate(startOf(c.id)) : ''}</td><td data-l="Organisation">${esc(c.organization)}</td><td data-l="Instrument">${esc(c.instrument)}</td><td data-l="${L('Measurements', 'Mesures')}">${n0(nOf(c.id))}</td>
    <td><div class="row"><a class="btn" href="${ficheHash({ kind: 'campaign', id: c.id })}">${L('Details', 'Fiche')}</a><button data-open="${esc(c.id)}">${L('Map', 'Carte')}</button><button data-dl="${esc(c.id)}">CSV</button><button data-cite="${esc(c.id)}">${L('Cite', 'Citer')}</button></div></td></tr>`).join('')
    || `<tr><td colspan="7">${L('No campaign matches.', 'Aucune campagne ne correspond.')}</td></tr>`;
}
async function download(cid) {
  const c = camp(cid);
  try {
    const R = await rows(cid);
    const q = s => /[",\n]/.test(s ?? '') ? `"${String(s).replace(/"/g, '""')}"` : (s ?? '');
    const out = ['time_utc,lat,lon,depth_m,variable,value,unit,quality_flag,instrument_id'];
    R.forEach(r => out.push([new Date(r.time).toISOString(), r.lat, r.lon, r.depth_m ?? '', r.variable, r.value, S.cat[r.variable]?.unit ?? '', r.quality_flag, q(r.instrument_id)].join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = c.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').toLowerCase() + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { fail(e, L('Download failed', 'Téléchargement impossible')); }
}
async function cite(cid) {
  const t = campCite(camp(cid), `${location.origin}${location.pathname}`);
  try { await navigator.clipboard.writeText(t); toast(L('Citation copied', 'Citation copiée')); } catch { prompt('Citation :', t); }
}

// ---------------------------------------------------------------- contribuer
const FIELDS = ['f-name', 'f-org', 'f-kind', 'f-instr', 'f-serial', 'f-calib', 'f-lic', 'f-desc', 'f-lat', 'f-lon', 'f-depth', 'f-csv'];
const meta = () => ({
  name: $('#f-name').value.trim(), organization: $('#f-org').value.trim(), kind: $('#f-kind').value,
  instrument: $('#f-instr').value.trim(), serial_number: $('#f-serial').value.trim() || null,
  calibration_date: $('#f-calib').value || null, license: $('#f-lic').value, description: $('#f-desc').value.trim() || null
});
function renderContrib() { recompute(); loadPick(); renderPending(); }
async function renderPending() {
  const el = $('#pending'), all = `<p class="note"><a href="${repoUrl()}/pulls">${L('All pull requests on GitHub', 'Toutes les demandes d’ajout sur GitHub')}</a></p>`;
  try {
    const P = await S.be.pending();
    el.innerHTML = (P.length ? `<ul>${P.map(p => `<li><a href="${esc(p.url)}">${esc(p.title)}</a> <span class="note">${L('submitted', 'proposée')} ${p.by ? `${L('by', 'par')} @${esc(p.by)}, ` : ''}${fAgo(p.created_at)}</span></li>`).join('')}</ul>` : `<p class="note">${L('No contribution pending.', 'Aucune contribution en attente.')}</p>`) + all;
  } catch { el.innerHTML = all; }
}
function recompute() {
  const m = meta();
  if (!S.text.trim() && !m.name) {
    S.table = null; S.checks = [];
    $('#checks').innerHTML = `<li class="c-info"><b>i</b><span>${L('Fill in the form and add a file: the checks appear here.', 'Remplissez le formulaire et ajoutez un fichier : les vérifications s’affichent ici.')}</span></li>`;
    $('#preview').innerHTML = ''; $('#send').disabled = true; $('#sendnote').textContent = '';
    return;
  }
  S.table = S.text.trim() ? readTable(S.text, { lat: $('#f-lat').value, lon: $('#f-lon').value, depth: $('#f-depth').value }) : null;
  S.checks = runChecks(S.table, m, S.cat, S.zones);
  $('#checks').innerHTML = checksHTML(S.checks);
  const R = S.table?.rows || [];
  $('#preview').innerHTML = R.length ? `<table><thead><tr><th>time_utc</th><th>lat</th><th>lon</th><th>depth_m</th><th>variable</th><th>value</th><th>unit</th></tr></thead><tbody>
    ${R.slice(0, 5).map(r => `<tr><td>${isNaN(r.time) ? '?' : esc(new Date(r.time).toISOString().replace('.000', ''))}</td><td>${esc(r.lat)}</td><td>${esc(r.lon)}</td><td>${esc(r.depth ?? '')}</td><td>${esc(r.variable)}</td><td>${esc(r.value)}</td><td>${esc(r.unit)}</td></tr>`).join('')}
    </tbody></table><p class="note">${L(`Preview after conversion: first 5 measurements out of ${n0(R.length)}.`, `Aperçu après conversion : 5 premières mesures sur ${n0(R.length)}.`)}</p>` : '';
  const errs = S.checks.filter(c => c.level === 'err').length;
  $('#send').disabled = !!errs || !R.length;
  $('#sendnote').textContent = errs ? L(`${errs} error${errs > 1 ? 's' : ''} to fix before sending.`, `${errs} erreur${errs > 1 ? 's' : ''} à corriger avant l’envoi.`) : S.checks.some(c => c.level === 'warn') ? L('The validator will see the warnings.', 'Les avertissements seront visibles par le validateur.') : '';
}
const checksHTML = C => C.map(c => `<li class="c-${c.level}"><b aria-label="${c.level}">${ICON[c.level]}</b><span>${esc(c.text)}</span></li>`).join('');
function clearForm() {
  FIELDS.forEach(id => { if (!['f-kind', 'f-lic'].includes(id)) $('#' + id).value = ''; });
  $('#f-file').value = ''; S.text = ''; S.file = null; $('#filenote').textContent = '';
  $('#howto').hidden = true;
  recompute();
}
// Ouvre le formulaire GitHub déjà rempli. Le fichier y va directement s'il est petit ;
// sinon on explique comment le joindre. Le robot du dépôt de données refait les vérifications.
async function send() {
  const m = meta();
  const f = { title: `[Contribution] ${m.name}`, nom: m.name, organisation: m.organization, type: { profile: 'profils', track: 'trajet', fixed: 'station fixe' }[m.kind],
    instrument: m.instrument, serie: m.serial_number, etalonnage: m.calibration_date, licence: m.license, description: m.description,
    lat: $('#f-lat').value.trim(), lon: $('#f-lon').value.trim(), profondeur: $('#f-depth').value.trim() };
  let url = issueUrl('contribution.yml', f), how;
  const full = issueUrl('contribution.yml', { ...f, donnees: '```csv\n' + S.text.trim() + '\n```' });
  // le formulaire GitHub est en français : on cite le nom de son champ tel quel
  if (full.length <= 7500) { url = full; how = L('The file is already in the form: check it, then click <b>Create</b>.', 'Le fichier est déjà dans le formulaire : vérifiez, puis cliquez sur <b>Create</b>.'); }
  else if (S.file) how = L(`Drag your file <b>${esc(S.file.name)}</b> into the “Fichier de mesures” field, then click <b>Create</b>.`, `Glissez votre fichier <b>${esc(S.file.name)}</b> dans le champ « Fichier de mesures », puis cliquez sur <b>Create</b>.`);
  else {
    try { await navigator.clipboard.writeText(S.text); how = L('The content is copied: paste it (Ctrl+V) into the “Fichier de mesures” field, then click <b>Create</b>.', 'Le contenu est copié : collez-le (Ctrl+V) dans le champ « Fichier de mesures », puis cliquez sur <b>Create</b>.'); }
    catch { how = L('Copy your content into the “Fichier de mesures” field, then click <b>Create</b>.', 'Copiez votre contenu dans le champ « Fichier de mesures », puis cliquez sur <b>Create</b>.'); }
  }
  window.open(url, '_blank', 'noopener');
  $('#howto').hidden = false;
  $('#howto').innerHTML = L(`<b>The GitHub form opens in a new tab.</b>
    <ol><li>Sign in to GitHub if needed (free account).</li><li>${how}</li>
    <li>A bot checks the file again and replies on the page in about a minute. If it finds a problem, edit the page: the check runs again.</li>
    <li>A validator from the team reviews it. Once accepted, the campaign appears on the map.</li></ol>
    <p class="note">Nothing opened? <a href="${esc(url)}" target="_blank" rel="noopener">Open the form</a>.</p>`,
    `<b>Le formulaire GitHub s’ouvre dans un nouvel onglet.</b>
    <ol><li>Connectez-vous à GitHub si besoin (compte gratuit).</li><li>${how}</li>
    <li>Un robot revérifie le fichier et répond sur la page en une minute environ. S’il trouve un problème, modifiez la page : la vérification se relance.</li>
    <li>Un validateur de l’équipe relit. Une fois acceptée, la campagne apparaît sur la carte.</li></ol>
    <p class="note">Rien ne s’est ouvert ? <a href="${esc(url)}" target="_blank" rel="noopener">Ouvrir le formulaire</a>.</p>`);
}

// ---------------------------------------------------------------- contribuer : plancton (EcoTaxa)
// Lit les échantillons directement sur l'API publique d'EcoTaxa (CORS ouvert), puis ouvre le
// formulaire GitHub plancton.yml déjà rempli. Le robot du dépôt de données (tools/import/plankton.py)
// refait la lecture, compte les organismes et vérifie les classes.
const ECOTAXA = 'https://ecotaxa.obs-vlfr.fr/';
const PFIELDS = ['p-name', 'p-org', 'p-label', 'p-lic', 'p-desc'];
const pmeta = () => ({
  name: $('#p-name').value.trim(), organization: $('#p-org').value.trim(), project: $('#p-proj').value.replace(/\D/g, ''),
  patterns: S.pgroups?.get($('#p-pick').value)?.patterns || [],
  label: $('#p-label').value.trim(), license: $('#p-lic').value, description: $('#p-desc').value.trim()
});
const ecoMatch = (name, pats) => {
  for (const p of pats) {
    if (p.endsWith('*') && name.startsWith(p.slice(0, -1))) return name.slice(p.length - 1);
    if (name === p) return '';
  }
  return null;
};
const ecoShort = (name, pats, label) => { const r = ecoMatch(name, pats); return !r ? name : label ? `${label} ${r}` : r; };
async function eco(path, body) {
  const r = await fetch(ECOTAXA + 'api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw Object.assign(new Error(`EcoTaxa ${r.status}`), { status: r.status });
  return r.json();
}
const ecoProject = p => {
  S.eco ??= new Map();
  if (!S.eco.has(p)) S.eco.set(p, Promise.all([eco(`projects/${p}`), eco(`samples/search?project_ids=${p}&id_pattern=`)])
    .then(async ([pr, samples]) => {
      const stats = {};
      for (let i = 0; i < samples.length; i += 100)
        for (const x of await eco('sample_set/taxo_stats?sample_ids=' + samples.slice(i, i + 100).map(s => s.sampleid).join(','))) stats[x.sample_id] = x;
      return { title: pr.title, samples, stats };
    })
    .catch(e => { S.eco.delete(p); throw e; }));
  return S.eco.get(p);
};
// Échantillons déjà publiés (toutes les campagnes de plancton de ce projet)
const ecoPublished = p => new Set(S.camps.filter(c => c.kind === 'plankton' && +(c.ecotaxa?.project) === +p).flatMap(c => (c.samples || []).map(x => x.ecotaxa_sample)));
// Une sortie = les échantillons qui ont le même début de nom (Kilian sample 1_1, 2_1… -> « Kilian sample »)
const ecoStem = n => n.replace(/\d+([_-]\d+)*$/, '').replace(/(^|[_\s-])[A-Z]$/, '$1') || n;
let pickSeq = 0;
async function loadPick() {
  const seq = ++pickSeq, sel = $('#p-pick'), keep = sel.value, p = $('#p-proj').value.replace(/\D/g, '');
  const opt = (v, t, dis) => `<option value="${esc(v)}"${dis ? ' disabled' : ''}>${esc(t)}</option>`;
  S.pgroups = new Map();
  if (!p) { sel.innerHTML = opt('', L('Enter the EcoTaxa project number first', 'Entrez d’abord le numéro du projet EcoTaxa')); return pcheck(); }
  sel.innerHTML = opt('', L('Reading EcoTaxa…', 'Lecture d’EcoTaxa…'));
  let P;
  try { P = await ecoProject(p); } catch { if (seq === pickSeq) { sel.innerHTML = opt('', L('Project unreadable on EcoTaxa', 'Projet illisible sur EcoTaxa')); pcheck(); } return; }
  if (seq !== pickSeq) return;
  const pub = ecoPublished(p), free = P.samples.filter(s => !pub.has(s.orig_id)), G = new Map();
  for (const s of free) { const k = ecoStem(s.orig_id); if (!G.has(k)) G.set(k, []); G.get(k).push(s); }
  for (const [stem, list] of [...G].sort((a, b) => a[0].localeCompare(b[0]))) {
    const names = list.map(s => s.orig_id).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    // « début* » si ce motif ne prend que ces échantillons dans tout le projet, sinon les noms un par un
    const exact = names.length === 1 || P.samples.filter(s => s.orig_id.startsWith(stem)).length !== names.length;
    const checked = list.filter(s => P.stats[s.sampleid]?.nb_validated).length;
    S.pgroups.set(stem, { patterns: exact ? names : [stem + '*'], names, checked });
  }
  const groups = [...S.pgroups];
  sel.innerHTML = opt('', groups.length ? L('— Choose the samples of the outing —', '— Choisissez les échantillons de la sortie —') : L('All the samples of this project are already on the Observatory', 'Tous les échantillons de ce projet sont déjà sur l’Observatory'))
    + groups.map(([k, g]) => opt(k, `${g.names.length === 1 ? g.names[0] : k.trim() + '…'}  ·  ${g.names.length === 1 ? L('1 sample', '1 échantillon') : L(`${g.names.length} samples`, `${g.names.length} échantillons`)}${g.checked ? (g.checked < g.names.length ? L(`, ${g.checked} with checked images`, `, ${g.checked} avec images vérifiées`) : '') : L(' · no checked image yet', ' · aucune image vérifiée')}`, !g.checked)).join('');
  if (S.pgroups.get(keep)?.checked) sel.value = keep;
  pcheck();
}
let pTimer = null, pSeq = 0;
const pcheckSoon = () => { clearTimeout(pTimer); pTimer = setTimeout(pcheck, 500); };
async function pcheck() {
  const seq = ++pSeq, m = pmeta(), C = [], add = (level, text) => C.push({ level, text });
  const show = (html = '') => {
    if (seq !== pSeq) return;
    $('#p-checks').innerHTML = checksHTML(C); $('#p-preview').innerHTML = html;
    const errs = C.filter(c => c.level === 'err').length;
    S.pok = !errs && !!html;
    $('#p-send').disabled = !S.pok;
    $('#p-sendnote').textContent = errs ? L(`${errs} error${errs > 1 ? 's' : ''} to fix before sending.`, `${errs} erreur${errs > 1 ? 's' : ''} à corriger avant l’envoi.`) : '';
  };
  if (!m.name && !m.patterns.length && !m.description) {
    $('#p-checks').innerHTML = `<li class="c-info"><b>i</b><span>${L('Fill in the form: the samples are read on EcoTaxa and checked here.', 'Remplissez le formulaire : les échantillons sont lus sur EcoTaxa et vérifiés ici.')}</span></li>`;
    $('#p-preview').innerHTML = ''; $('#p-send').disabled = true; $('#p-sendnote').textContent = ''; return;
  }
  if (!m.name) add('err', L('Outing name missing.', 'Nom de la sortie manquant.'));
  if (!m.organization) add('err', L('Organisation missing.', 'Organisation manquante.'));
  if (!m.description) add('err', L('Description missing: place, boat, net, who was there.', 'Description manquante : lieu, bateau, filet, qui était là.'));
  if (!m.project) add('err', L('EcoTaxa project number missing (the number in the project’s address).', 'Numéro du projet EcoTaxa manquant (le nombre dans l’adresse du projet).'));
  if (!m.patterns.length) add('err', L('Choose the samples of the outing in the list.', 'Choisissez les échantillons de la sortie dans la liste.'));
  if (m.patterns.some(p => p === '*')) add('err', L('“*” alone would take the whole project: give the start of the names, e.g. Lake_Bret_*.', '« * » seul prendrait tout le projet : donnez le début des noms, par exemple Lake_Bret_*.'));
  if (!m.project || !m.patterns.length || m.patterns.includes('*')) return show();
  $('#p-checks').innerHTML = checksHTML([...C, { level: 'info', text: L('Reading EcoTaxa…', 'Lecture d’EcoTaxa…') }]);
  let P;
  try { P = await ecoProject(m.project); }
  catch (e) {
    add('err', e.status ? L(`EcoTaxa project no. ${m.project} cannot be read without an account (error ${e.status}): it must be visible to all visitors.`, `Projet EcoTaxa n° ${m.project} illisible sans compte (erreur ${e.status}) : il doit être visible par tous les visiteurs.`)
      : L('EcoTaxa does not answer: check your connection, or try again later.', 'EcoTaxa ne répond pas : vérifiez la connexion, ou réessayez plus tard.'));
    return show();
  }
  const found = P.samples.filter(s => ecoMatch(s.orig_id, m.patterns) != null).sort((a, b) => a.orig_id.localeCompare(b.orig_id, undefined, { numeric: true }));
  if (!found.length) { add('err', L(`No sample of the project “${P.title}” matches these names.`, `Aucun échantillon du projet « ${P.title} » ne correspond à ces noms.`)); return show(); }
  const taken = found.flatMap(s => S.camps.filter(c => c.kind === 'plankton' && +(c.ecotaxa?.project) === +m.project && (c.samples || []).some(x => x.ecotaxa_sample === s.orig_id)).map(c => `${s.orig_id} (${c.name})`));
  if (taken.length) add('err', L(`Already published: ${taken.join(', ')}.`, `Déjà publiés : ${taken.join(', ')}.`));
  const stats = P.stats, first = {};
  try {
    await Promise.all(found.filter(s => stats[s.sampleid]?.nb_validated).map(async s => {
      const r = await eco(`object_set/${m.project}/query?window_start=0&window_size=1&fields=obj.objdate,obj.objtime`, { statusfilter: 'V', samples: String(s.sampleid) });
      if (r.details?.[0]) first[s.sampleid] = `${r.details[0][0]} ${(r.details[0][1] || '').slice(0, 5)}`;
    }));
  } catch { add('err', L('EcoTaxa does not answer: try again later.', 'EcoTaxa ne répond pas : réessayez plus tard.')); return show(); }
  if (seq !== pSeq) return;
  const val = found.filter(s => stats[s.sampleid]?.nb_validated), none = found.filter(s => !stats[s.sampleid]?.nb_validated);
  const tot = s => { const x = stats[s.sampleid] || {}; return (x.nb_validated || 0) + (x.nb_predicted || 0) + (x.nb_dubious || 0) + (x.nb_unclassified || 0); };
  if (val.length) add('ok', L(`${val.length} sample${val.length > 1 ? 's' : ''} with images checked by a person, on the EcoTaxa project “${P.title}”.`, `${val.length} échantillon${val.length > 1 ? 's' : ''} avec des images vérifiées par une personne, sur le projet EcoTaxa « ${P.title} ».`));
  else add('err', L('No image checked by a person yet in these samples: validate some on EcoTaxa first.', 'Aucune image vérifiée par une personne dans ces échantillons : validez-en d’abord sur EcoTaxa.'));
  if (none.length && val.length) add('info', L(`Without any checked image, left aside for now: ${none.map(s => s.orig_id).join(', ')}. They will be added automatically once images are checked.`, `Sans image vérifiée, laissés de côté pour l’instant : ${none.map(s => s.orig_id).join(', ')}. Ils seront ajoutés tout seuls quand des images seront vérifiées.`));
  const nopos = val.filter(s => s.latitude == null || s.longitude == null), out = val.filter(s => s.latitude != null && s.longitude != null && !zoneOf(s.longitude, s.latitude, S.zones));
  if (nopos.length) add('err', L(`No position on EcoTaxa for: ${nopos.map(s => s.orig_id).join(', ')}.`, `Pas de position sur EcoTaxa pour : ${nopos.map(s => s.orig_id).join(', ')}.`));
  if (out.length) add('warn', L(`Outside the known areas (typo?): ${out.map(s => `${s.orig_id} (${s.latitude}, ${s.longitude})`).join(', ')}. The validator will check.`, `Hors des zones connues (faute de frappe ?) : ${out.map(s => `${s.orig_id} (${s.latitude}, ${s.longitude})`).join(', ')}. Le validateur vérifiera.`));
  add('info', L('The bot then counts the organisms (bubbles, detritus and blurred images left out) and checks the classes.', 'Le robot compte ensuite les organismes (bulles, détritus et images floues écartés) et vérifie les classes.'));
  const pct = s => tot(s) ? `${n0(100 * (stats[s.sampleid]?.nb_validated || 0) / tot(s))} %` : '–';
  show(`<table><thead><tr><th>${L('Sample', 'Échantillon')}</th><th>${L('On EcoTaxa', 'Sur EcoTaxa')}</th><th>${L('First image (local time)', 'Première image (heure locale)')}</th><th>${L('Position', 'Position')}</th><th>${L('Images', 'Images')}</th><th>${L('Checked', 'Vérifiées')}</th></tr></thead><tbody>
    ${found.map(s => `<tr${stats[s.sampleid]?.nb_validated ? '' : ' class="mute"'}><td>${esc(ecoShort(s.orig_id, m.patterns, m.label))}</td><td><code>${esc(s.orig_id)}</code></td><td>${esc(first[s.sampleid] || '–')}</td>
      <td>${s.latitude != null ? `<a href="https://www.openstreetmap.org/?mlat=${+s.latitude}&mlon=${+s.longitude}#map=13/${+s.latitude}/${+s.longitude}" target="_blank" rel="noopener">${(+s.latitude).toFixed(4)}, ${(+s.longitude).toFixed(4)}</a>` : '–'}</td>
      <td>${n0(tot(s))}</td><td>${pct(s)}</td></tr>`).join('')}
    </tbody></table><p class="note"><a href="${ECOTAXA}prj/${+m.project}" target="_blank" rel="noopener">${L('Open the project on EcoTaxa', 'Ouvrir le projet sur EcoTaxa')}</a></p>`);
}
function pclear() {
  PFIELDS.forEach(id => { if (id !== 'p-lic') $('#' + id).value = ''; });
  $('#p-proj').value = '16120'; $('#p-pick').value = '';
  $('#p-howto').hidden = true; loadPick();
}
function psend() {
  const m = pmeta();
  const url = issueUrl('plancton.yml', { title: `[Plancton] ${m.name}`, nom: m.name, organisation: m.organization, projet: m.project,
    echantillons: m.patterns.join('\n'), court: m.label, description: m.description, licence: m.license });
  window.open(url, '_blank', 'noopener');
  $('#p-howto').hidden = false;
  $('#p-howto').innerHTML = L(`<b>The GitHub form opens in a new tab, already filled in.</b>
    <ol><li>Sign in to GitHub if needed (free account).</li><li>Check it, then click <b>Create</b>.</li>
    <li>A bot reads EcoTaxa again and replies on the page in about a minute, with a table of the samples.</li>
    <li>A validator from the team checks that the outing took place. Once accepted, it appears on the map in green.</li></ol>
    <p class="note">Nothing opened? <a href="${esc(url)}" target="_blank" rel="noopener">Open the form</a>.</p>`,
    `<b>Le formulaire GitHub s’ouvre dans un nouvel onglet, déjà rempli.</b>
    <ol><li>Connectez-vous à GitHub si besoin (compte gratuit).</li><li>Vérifiez, puis cliquez sur <b>Create</b>.</li>
    <li>Un robot relit EcoTaxa et répond sur la page en une minute environ, avec le tableau des échantillons.</li>
    <li>Un validateur de l’équipe vérifie que la sortie a bien eu lieu. Une fois acceptée, elle apparaît en vert sur la carte.</li></ol>
    <p class="note">Rien ne s’est ouvert ? <a href="${esc(url)}" target="_blank" rel="noopener">Ouvrir le formulaire</a>.</p>`);
}
function showCtab() {
  const t = location.hash.split('/')[1] === 'plancton' ? 'plancton' : 'mesures';
  document.querySelectorAll('[data-ctab]').forEach(e => { e.hidden = e.dataset.ctab !== t; });
  document.querySelectorAll('[data-ctab-link]').forEach(a => a.setAttribute('aria-selected', a.dataset.ctabLink === t));
}

// ---------------------------------------------------------------- pages fixes
function renderStatic() {
  document.querySelectorAll('a.repo').forEach(e => { e.href = `${repoUrl()}/${e.dataset.path}`.replace(/\/$/, ''); });
  $('#ghlink').href = repoUrl();
  const SPEC = [['time_utc', L('UTC date and time, ISO 8601', 'Date et heure UTC, ISO 8601'), '2026-07-14T08:40:00Z'], ['lat, lon', L('Decimal degrees, WGS84', 'Degrés décimaux WGS84'), '46.4880, 6.6300'], ['depth_m', L('Depth in metres, empty for the surface', 'Profondeur en mètres, vide pour la surface'), '12.5'], ['variable', L('Standard name, see the next table', 'Nom standard, voir le tableau suivant'), 'temperature'], ['value', L('Number', 'Nombre'), '21.84'], ['unit', L('Catalogue unit', 'Unité du catalogue'), '°C'], ['instrument_id', L('Device identifier (optional)', 'Identifiant de l’appareil (facultatif)'), 'CTD-SLT-01']];
  $('#spec').innerHTML = SPEC.map(r => `<tr><td><code>${r[0]}</code></td><td>${r[1]}</td><td><code>${r[2]}</code></td></tr>`).join('');
  $('#vars').innerHTML = Object.values(S.cat).map(v => `<tr><td><code>${esc(v.name)}</code></td><td>${esc(v.label)}</td><td>${esc(v.unit)}</td><td>${v.min_value ?? ''} ${L('to', 'à')} ${v.max_value ?? ''}</td></tr>`).join('');
  const b = dataBase();
  $('#api').textContent = L(`# Campaigns and stations, with the list of their files
${b}index.json

# Measurements of a campaign (standard format)
${b}campaigns/<id>/data.csv

# Measurements of a station: one file per month, with quality flag
${b}stations/<station>/<YYYY-MM>.csv
`, `# Campagnes et stations, avec la liste de leurs fichiers
${b}index.json

# Mesures d'une campagne (format standard)
${b}campaigns/<id>/data.csv

# Mesures d'une station : un fichier par mois, avec drapeau qualité
${b}stations/<station>/<AAAA-MM>.csv
`) + `
# Python
import pandas as pd, requests
index = requests.get("${b}index.json").json()
c = index["campaigns"][0]
df = pd.read_csv("${b}campaigns/" + c["id"] + "/data.csv")`;
}

// ---------------------------------------------------------------- navigation
const VIEWS = ['carte', 'stations', 'campagnes', 'contribuer', 'donnees', 'apropos', 'fiche', 'lieu'];
function route() {
  const h = location.hash.slice(1).split('/')[0], v = VIEWS.includes(h) ? h : 'carte', was = S.view;
  VIEWS.forEach(x => { $('#v-' + x).hidden = x !== v; });
  document.querySelectorAll('#nav a').forEach(a => a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const nav = $('#nav'), tab = nav.querySelector('[aria-current]');   // petit écran : le menu défile, l'onglet actif reste visible
  if (tab) nav.scrollLeft = tab.offsetLeft - nav.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
  S.view = v;
  document.body.dataset.view = v;
  if (v === 'lieu') { if (was !== 'lieu') window.scrollTo(0, 0); siteKey = null; renderSitePage().catch(e => fail(e, L('Site', 'Lieu'))); return; }
  if (was === 'lieu') { $('#v-lieu').innerHTML = ''; siteKey = null; S.lmap = null; document.title = 'Sailowtech Observatory'; }
  if (v === 'fiche') {
    if (was !== 'fiche') { $('#panel').innerHTML = ''; window.scrollTo(0, 0); }
    renderFiche();
    return;
  }
  if (was === 'fiche') { $('#v-fiche').innerHTML = ''; ficheKey = null; S.fmap = null; document.title = 'Sailowtech Observatory'; renderPanel(); }
  if (v === 'carte') { S.map.resize(); resizeCharts($('#panel')); }
  if (v === 'contribuer') showCtab();
}
function renderAll() {
  renderHeader(); renderCampSelect(); renderSpanSelect(); renderTaxa(); renderMap(!S.fitted); S.fitted = true;
  renderPanel(); renderCampaigns(); renderContrib(); renderStationsPage();
  if (S.view === 'fiche') { ficheKey = null; renderFiche(); }
  if (S.view === 'lieu') { siteKey = null; renderSitePage().catch(e => fail(e, L('Site', 'Lieu'))); }
}
async function reload() {
  S.cache.clear(); S.plk = null;
  [S.camps, S.stations, S.perm, S.latest, S.sites, S.sectors] = await Promise.all([S.be.campaigns(), S.be.stations(), S.be.permStations(), S.be.latest(), S.be.sites ? S.be.sites() : [], S.be.sectors ? S.be.sectors() : []]);
  renderAll();
}

// Changement de langue : tout ce qui est écrit par le script est redessiné (la carte garde son cadrage)
function relang() {
  texts();
  Obs.catLabels(S.cat);
  renderStatic();
  renderAll();
  if (S.view === 'carte') resizeCharts($('#panel'));
}
function wire() {
  addEventListener('hashchange', route);
  $('#lang').addEventListener('click', () => Obs.setLang(Obs.lang() === 'fr' ? 'en' : 'fr'));
  Obs.onLang(relang);
  $('#f-span').addEventListener('change', e => {   // on reste au même endroit
    S.span = e.target.value;
    if (S.sel && !selInSpan()) { S.sel = null; $('#f-camp').value = 'all'; renderPanel(); }
    else if (!S.sel && S.mode === 'plankton') renderPanel();
    renderMap(false);
  });
  $('#f-mode').addEventListener('click', e => {
    const m = e.target.closest('[data-mode]')?.dataset.mode;
    if (!m || m === S.mode) return;
    if (m === 'plankton' && S.sel?.kind !== 'plankton') S.sel = null;
    if (m === 'all') $('#k-plankton').checked = $('#k-plankton').checked || !!S.sel;
    setMode(m); renderMap(m === 'plankton' && !S.sel && S.map.zoom() < GROUP_ZOOM); renderPanel();   // vue du monde : on s'approche des lacs
  });
  $('#f-taxon').addEventListener('change', e => { S.taxon = e.target.value; renderMap(false); });
  $('#f-camp').addEventListener('change', e => {
    if (e.target.value !== 'all') return openCampaign(e.target.value);
    S.sel = null; renderMap(true); renderPanel();
  });
  ['#k-profile', '#k-track', '#k-sample', '#k-plankton', '#k-fixed'].forEach(s => $(s).addEventListener('change', () => {
    if (S.sel && (S.sel.kind === 'station' ? !$('#k-fixed').checked : !visible().some(c => c.id === S.sel.cid))) { S.sel = null; $('#f-camp').value = 'all'; }
    renderMap(false); renderPanel();
  }));
  $('#q').addEventListener('input', renderCampaigns);
  FIELDS.forEach(id => $('#' + id).addEventListener('input', () => {
    if (id === 'f-csv') { S.text = $('#f-csv').value; S.file = null; $('#filenote').textContent = ''; }
    recompute();
  }));
  ['#f-kind', '#f-lic'].forEach(s => $(s).addEventListener('change', recompute));
  $('#f-file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    S.file = f; S.text = await f.text();
    $('#f-csv').value = S.text.length < 200000 ? S.text : '';
    $('#filenote').textContent = L(`${f.name} loaded (${n0(f.size / 1024)} kB).`, `${f.name} chargé (${n0(f.size / 1024)} ko).`);
    recompute();
  });
  $('#clear').addEventListener('click', clearForm);
  $('#send').addEventListener('click', send);
  PFIELDS.forEach(id => $('#' + id).addEventListener(id === 'p-lic' ? 'change' : 'input', pcheckSoon));
  $('#p-pick').addEventListener('change', pcheck);
  let projTimer; $('#p-proj').addEventListener('input', () => { clearTimeout(projTimer); projTimer = setTimeout(loadPick, 500); });
  $('#p-clear').addEventListener('click', pclear);
  $('#p-send').addEventListener('click', psend);
  document.addEventListener('change', e => { if (e.target.id === 'psel') pickProfile(e.target.value); });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.pv) { S.pv = d.pv; renderPanel(); }
    else if (d.pstep) { const i = S.profiles.findIndex(p => p.k === $('#psel')?.value) + +d.pstep; if (S.profiles[i]) pickProfile(S.profiles[i].k); }
    else if (d.sv) { S.sv = d.sv; renderPanel(); }
    else if (d.period) { S.period = d.period; S.view === 'fiche' ? renderFiche() : renderPanel(); }
    else if (d.report) {
      const [k, id] = d.report.split(':'), st = k === 'station' && permSt(id), c = k === 'campaign' && camp(id);
      window.open(reportUrl(st ? { kind: 'station', id, slug: st.slug, name: st.name } : { kind: 'campaign', id, name: c.name }), '_blank', 'noopener');
    }
    else if (d.copylink) { const f = parseFiche(); const u = ficheUrl(targetOf(f)); try { await navigator.clipboard.writeText(u); toast(L('Link copied', 'Lien copié')); } catch { prompt(L('Link:', 'Lien :'), u); } }
    else if (d.copytext) { try { await navigator.clipboard.writeText(d.copytext); toast(L('Copied', 'Copié')); } catch { prompt(L('Text:', 'Texte :'), d.copytext); } }
    else if (d.station) openStation(d.station);
    else if (d.sdl) downloadStation(d.sdl);
    else if (d.scite) citeStation(d.scite);
    else if (d.flag) applyFlag(d.flag);
    else if (d.zoomrange) zoomRange();
    else if (d.open) openCampaign(d.open);
    else if (d.openat) { const [cid, lat, lon] = d.openat.split('|'); openCampaign(cid, { lat: +lat, lon: +lon }); }
    else if (d.lv) { S.lv = d.lv; const s = siteById(siteKey); if (s) renderSiteChart(s, siteVisits(s.id)); }
    else if (d.dl) download(d.dl);
    else if (d.cite) cite(d.cite);
  });
}

async function boot() {
  try {
    S.be = await createBackend();
    $('#demo').hidden = S.be.mode !== 'demo';
    document.body.classList.toggle('has-demo', S.be.mode === 'demo');
    S.cat = Obs.catLabels(Object.fromEntries((await S.be.catalogue()).map(v => [v.name, v])));
    S.zones = await S.be.zones();
    S.map = createMap($('#map'), CONFIG, select, () => renderMap(false));
    renderStatic();
    wire();
    await reload();
    route();
    setInterval(tick, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  } catch (e) {
    console.error(e);
    $('#panel').innerHTML = `<h2>${L('Loading failed', 'Chargement impossible')}</h2><p>${esc(e.message || e)}</p><p class="note">${L('Check DATA_URL in js/config.js, and that the data repository’s publication succeeded (Actions tab on GitHub).', 'Vérifiez DATA_URL dans js/config.js, et que la publication du dépôt de données a réussi (onglet Actions sur GitHub).')}</p>`;
  }
}
boot();
})();
