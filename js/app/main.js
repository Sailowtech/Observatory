// Démarrage : navigation, changement de langue, boutons, rafraîchissement.
(function () {
const {
  repoUrl, L, resizeCharts, createBackend, createMap, CONFIG, $, esc, fail, texts, toast, S, dataBase,
  selInSpan, GROUP_ZOOM, permSt, camp, ficheUrl, siteById, siteVisits, renderTaxa, setMode, renderHeader,
  renderMap, renderCampSelect, renderSpanSelect, openCampaign, visible, pickProfile, openStation, select,
  renderPanel, renderStationsPage, downloadStation, applyFlag, zoomRange, renderSitePage, renderSiteChart,
  renderFiche, renderCampaigns, reportUrl, parseFiche, targetOf, citeStation, download, cite, showCtab,
  renderContrib, ctdVars, FIELDS, recompute, clearForm, send, PFIELDS, pcheckSoon, pcheck, loadPick, pclear, psend,
  setTitle
} = Obs;

// ---- pages fixes
function renderStatic() {
  document.querySelectorAll('a.repo').forEach(e => { e.href = `${repoUrl()}/${e.dataset.path}`.replace(/\/$/, ''); });
  $('#ghlink').href = repoUrl();
  const SPEC = [['time_utc', L('UTC date and time, ISO 8601', 'Date et heure UTC, ISO 8601'), '2026-07-14T08:40:00Z'],
    ['lat, lon', L('Decimal degrees, WGS84', 'Degrés décimaux WGS84'), '46.4880, 6.6300'],
    ['depth_m', L('Depth in metres, empty for the surface', 'Profondeur en mètres, vide pour la surface'), '12.5'],
    ['variable', L('Standard name, see the next table', 'Nom standard, voir le tableau suivant'), 'temperature'],
    ['value', L('Number', 'Nombre'), '21.84'], ['unit', L('Catalogue unit', 'Unité du catalogue'), '°C'],
    ['instrument_id', L('Device identifier (optional)', 'Identifiant de l’appareil (facultatif)'), 'CTD-SLT-01']];
  $('#spec').innerHTML = SPEC.map(r =>
    `<tr><td><code>${r[0]}</code></td><td>${r[1]}</td><td><code>${r[2]}</code></td></tr>`)
    .join('');
  $('#vars').innerHTML = Object.values(ctdVars())
    .map(v => `<tr><td><code>${esc(v.name)}</code></td><td>${esc(v.label)}</td><td>${esc(v.unit)}</td><td>${v.min_value ?? ''} ${L('to',
      'à')} ${v.max_value ?? ''}</td></tr>`)
    .join('');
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

// ---- navigation
const VIEWS = ['carte', 'stations', 'campagnes', 'contribuer', 'donnees', 'outils', 'apropos', 'fiche', 'lieu'];
// Retour d'une fiche : son jeu de données reste sélectionné si la carte le montre, sinon rien ne l'est
function backToMap() {
  S.mapStale = false;
  const s = S.sel;
  const shown = !s || (s.kind === 'station'
    ? S.mode !== 'plankton' && $('#k-fixed').checked
    : visible().some(c => c.id === s.cid) && selInSpan());
  select(shown ? s : null);
}

function route() {
  const h = location.hash.slice(1).split('/')[0], v = VIEWS.includes(h) ? h : 'carte', was = S.view;
  VIEWS.forEach(x => { $('#v-' + x).hidden = x !== v; });
  document.querySelectorAll('#nav a')
    .forEach(a => a.getAttribute('href') === '#' + v
      ? a.setAttribute('aria-current', 'page')
      : a.removeAttribute('aria-current'));
  // petit écran : le menu défile, l'onglet actif reste visible
  const nav = $('#nav'), tab = nav.querySelector('[aria-current]');
  if (tab) nav.scrollLeft = tab.offsetLeft - nav.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
  S.view = v;
  document.body.dataset.view = v;
  // ménage de la page quittée, quelle que soit la suivante
  if (was === 'lieu' && v !== 'lieu') {
    $('#v-lieu').innerHTML = ''; S.siteKey = null; S.lmap = null;
    setTitle();
  }
  if (was === 'fiche' && v !== 'fiche') {
    $('#v-fiche').innerHTML = ''; S.ficheKey = null; S.fmap = null; S.mapStale = true;
    S.panelTok++;                                      // un graphique encore en chargement n'a plus où s'afficher
    setTitle();
  }
  if (v === 'lieu') {
    if (was !== 'lieu') window.scrollTo(0, 0);
    S.siteKey = null;
    renderSitePage().catch(e => fail(e, L('Site', 'Lieu')));
  }
  if (v === 'fiche') {
    if (was !== 'fiche') { $('#panel').innerHTML = ''; window.scrollTo(0, 0); }
    renderFiche();
  }
  if (v === 'carte') {
    S.map.resize();
    if (S.mapStale) backToMap(); else resizeCharts($('#panel'));
  }
  if (v === 'contribuer') showCtab();
}

function renderAll() {
  renderStatic();
  renderHeader(); renderCampSelect(); renderSpanSelect(); renderTaxa(); renderMap(!S.fitted); S.fitted = true;
  renderPanel(); renderCampaigns(); renderContrib(); renderStationsPage();
  if (S.view === 'fiche') { S.ficheKey = null; renderFiche(); }
  if (S.view === 'lieu') { S.siteKey = null; renderSitePage().catch(e => fail(e, L('Site', 'Lieu'))); }
}

async function reload() {
  S.cache.clear(); S.zoneOf.clear(); S.plk = null;
  S.cat = Obs.catLabels(Object.fromEntries([...await S.be.catalogue(), Obs.C25].map(v => [v.name, v])));
  S.zones = await S.be.zones();
  [S.camps, S.stations, S.perm, S.latest, S.sites,
    S.sectors] = await Promise.all([S.be.campaigns(), S.be.stations(), S.be.permStations(), S.be.latest(),
      S.be.sites ? S.be.sites() : [], S.be.sectors ? S.be.sectors() : []]);
  Obs.learnNames([...Object.values(S.cat), ...S.zones, ...S.sectors]);
  renderAll();
}

// Changement de langue : tout ce qui est écrit par le script est redessiné (la carte garde son cadrage)
function relang() {
  texts();
  Obs.catLabels(S.cat);
  renderAll();
  if (S.view === 'carte') resizeCharts($('#panel'));
}

// Nouvelles données : index relu toutes les 4 minutes (en démo, une mesure arrive toutes les 20 s)
async function tick() {
  if (document.hidden || $('#flagform')?.open) return;    // un formulaire en cours ne doit pas être redessiné
  try { if (await S.be.refresh()) return reload(); S.latest = await S.be.latest(); } catch { return; }
  renderHeader();
  if (S.view === 'carte') renderMap(false);
  else if (S.view !== 'fiche') return;                 // ni carte ni fiche à l'écran : rien à redessiner
  const busy = document.activeElement?.matches('.panel input, .panel select, .panel textarea');
  if (S.sel?.kind === 'station' ? !busy && S.period !== '1an' : !S.sel) renderPanel();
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
    // vue du monde : on s'approche des lacs
    setMode(m); renderMap(m === 'plankton' && !S.sel && S.map.zoom() < GROUP_ZOOM); renderPanel();
  });
  $('#f-unit').addEventListener('click', e => {
    const u = e.target.closest('[data-unit]')?.dataset.unit;
    if (!u || u === S.unit) return;
    S.unit = u;
    document.querySelectorAll('#f-unit button').forEach(b => b.setAttribute('aria-pressed', b.dataset.unit === u));
    renderMap(false); renderPanel();
  });
  $('#f-taxon').addEventListener('change', e => { S.taxon = e.target.value; renderMap(false); });
  $('#f-camp').addEventListener('change', e => {
    if (e.target.value !== 'all') return openCampaign(e.target.value);
    S.sel = null; renderMap(true); renderPanel();
  });
  ['#k-profile', '#k-track', '#k-sample', '#k-plankton', '#k-fixed'].forEach(s =>
    $(s).addEventListener('change', () => {
    if (S.sel && (S.sel.kind === 'station' ? !$('#k-fixed').checked : !visible().some(c => c.id === S.sel.cid))) {
      S.sel = null;
      $('#f-camp').value = 'all';
    }
    renderMap(false); renderPanel();
  }));
  $('#q').addEventListener('input', renderCampaigns);
  FIELDS.forEach(id => $('#' + id).addEventListener('input', () => {
    if (id === 'f-csv') { S.text = $('#f-csv').value; S.file = null; }
    recompute();
  }));
  $('#f-lic').addEventListener('change', recompute);
  $('#f-file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    S.file = f; S.text = await f.text();
    $('#f-csv').value = S.text.length < 200000 ? S.text : '';
    recompute();
  });
  $('#clear').addEventListener('click', clearForm);
  $('#send').addEventListener('click', send);
  PFIELDS.forEach(id => $('#' + id).addEventListener(id === 'p-lic' ? 'change' : 'input', pcheckSoon));
  $('#p-pick').addEventListener('change', pcheck);
  let projTimer;
  $('#p-proj').addEventListener('input', () => { clearTimeout(projTimer); projTimer = setTimeout(loadPick, 500); });
  $('#p-clear').addEventListener('click', pclear);
  $('#p-send').addEventListener('click', psend);
  document.addEventListener('change', e => { if (e.target.id === 'psel') pickProfile(e.target.value); });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.pv) { S.pv = d.pv; renderPanel(); }
    else if (d.wide != null) { S.wideChart = !!d.wide; renderPanel(); }
    else if (d.pstep) {
      const i = S.profiles.findIndex(p => p.k === $('#psel')?.value) + +d.pstep;
      if (S.profiles[i]) pickProfile(S.profiles[i].k);
    }
    else if (d.sv) { S.sv = d.sv; renderPanel(); }
    else if (d.period) { S.period = d.period; S.view === 'fiche' ? renderFiche() : renderPanel(); }
    else if (d.report) {
      const [k, id] = d.report.split(':'), st = k === 'station' && permSt(id), c = k === 'campaign' && camp(id);
      window.open(reportUrl(st
        ? { kind: 'station', id, slug: st.slug, name: st.name }
        : { kind: 'campaign', id, name: c.name }),
        '_blank', 'noopener');
    }
    else if (d.copylink) {
      const f = parseFiche();
      const u = ficheUrl(targetOf(f));
      try {
        await navigator.clipboard.writeText(u);
        toast(L('Link copied', 'Lien copié'));
      } catch { prompt(L('Link:', 'Lien :'), u); }
    }
    else if (d.copytext) {
      try {
        await navigator.clipboard.writeText(d.copytext);
        toast(L('Copied', 'Copié'));
      } catch { prompt(L('Text:', 'Texte :'), d.copytext); }
    }
    else if (d.station) openStation(d.station);
    else if (d.sdl) downloadStation(d.sdl);
    else if (d.scite) citeStation(d.scite);
    else if (d.flag) applyFlag(d.flag);
    else if (d.zoomrange) zoomRange();
    else if (d.open) openCampaign(d.open);
    else if (d.openat) { const [cid, lat, lon] = d.openat.split('|'); openCampaign(cid, { lat: +lat, lon: +lon }); }
    else if (d.lv) { S.lv = d.lv; const s = siteById(S.siteKey); if (s) renderSiteChart(s, siteVisits(s.id)); }
    else if (d.dl) download(d.dl);
    else if (d.cite) cite(d.cite);
  });
}

async function boot() {
  try {
    S.be = await createBackend();
    $('#demo').hidden = S.be.mode !== 'demo';
    document.body.classList.toggle('has-demo', S.be.mode === 'demo');
    S.map = createMap($('#map'), CONFIG, select, () => renderMap(false));
    Obs.fillChoices(await S.be.settings());
    wire();
    await reload();
    route();
    setInterval(tick, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  } catch (e) {
    console.error(e);
    $('#panel').innerHTML = `<h2>${L('Loading failed',
      'Chargement impossible')}</h2><p>${esc(e.message || e)}</p><p class="note">${L('Check DATA_URL in js/config.js, and that the data repository’s publication succeeded (Actions tab on GitHub).',
        'Vérifiez DATA_URL dans js/config.js, et que la publication du dépôt de données a réussi (onglet Actions sur GitHub).')}</p>`;
  }
}

boot();
})();
