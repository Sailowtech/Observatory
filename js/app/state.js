// État du site (S) et accès aux données chargées : campagnes, stations, lieux, période choisie, zones de la carte.
(function () {
const {
  zoneOf, L, $, key, esc, n0, n1, pl, TXT
} = Obs;

// Tout ce que les pages partagent
const S = {
  // données lues au démarrage (voir js/data.js)
  be: null,                 // accès aux données : dépôt GitHub, ou démonstration
  cat: {},                  // grandeurs (variables.json), par nom
  camps: [], stations: [],  // campagnes ; leurs points de mesure
  perm: [], latest: [],     // stations en continu ; leurs dernières mesures
  zones: [], sectors: [], sites: [],
  cache: new Map(),         // mesures déjà lues, par campagne
  zoneOf: new Map(),        // zone (lac) de chaque position déjà cherchée
  plk: null,                // échantillons de plancton, pour le mode Plancton

  // ce qui est affiché
  view: 'carte',            // page ouverte
  mode: 'all', taxon: '',   // mode de la carte ('all' ou 'plankton') et espèce choisie
  unit: 'share',            // mode Plancton : 'share' (pourcentage) ou 'conc' (organismes par litre)
  span: 'all',              // période de la carte
  sel: null,                // sélection : { kind, cid, lat, lon… }
  c25Open: false,           // explication de la conductivité à 25 °C dépliée
  wideChart: false,         // graphique d'un profil : cadré sur lui (false) ou sur tous ceux de la campagne (true)
  pv: null, sv: null, lv: null,   // grandeur affichée : campagne, station, lieu
  period: '7j',             // période du graphique d'une station
  profiles: null,           // profils ou échantillons que l'on peut faire défiler
  map: null, fmap: null, lmap: null,   // cartes : accueil, fiche, lieu
  mapStale: false,          // une fiche a changé la sélection : la carte est à redessiner au retour
  fitted: false,            // la carte a-t-elle déjà été cadrée ?
  panelTok: 0,              // numéro du dernier affichage du panneau : une réponse arrivée trop tard est ignorée
  ficheKey: null, siteKey: null,   // fiche et lieu déjà affichés

  // formulaires de contribution
  text: '', file: null, table: null, checks: [], pok: false,
  eco: null,                // projets EcoTaxa déjà lus
  pgroups: null             // échantillons proposés dans la liste, par sortie
};

const dataBase = () => S.be.base || 'https://sailowtech.github.io/Observatory-data/';
// Le panneau de mesures s'affiche sur la carte, ou dans l'onglet Graphique d'une fiche
const panelEl = () => S.view === 'fiche' ? $('#fpanel') : $('#panel');
const curMap = () => S.view === 'fiche' ? S.fmap : S.map;
const camp = id => S.camps.find(c => c.id === id);
const pub = () => S.camps.filter(c => c.status === 'validated');
const stOf = cid => S.stations.filter(s => s.campaign_id === cid);
const nOf = cid => stOf(cid).reduce((a, s) => a + +s.n, 0);
// Ce qu'une campagne contient, compté selon son type : une ligne de fichier ne veut pas dire la même chose
// pour une sonde (un instant) et pour le plancton (une espèce dans un échantillon).
const samplesOf = c => c.samples?.length || stOf(c.id).length;
const imagesOf = c => (c.samples || []).reduce((a, x) => a + (+x.images_validated || 0), 0);
// Repères d'une position : un par descente de sonde (casts, compté par tools/build.mjs), sinon un seul
const markersOf = (c, s) => {
  const p = { cid: c.id, kind: c.kind, lat: s.lat, lon: s.lon };
  return c.kind === 'profile' && s.casts > 1
    ? Array.from({ length: s.casts }, (_, i) => ({ ...p, cast: `${Obs.key(s.lat, s.lon)}|${i}` })) : [p];
};
const profilesOf = c => c.profiles ?? stOf(c.id).length;
const contentTxt = c => c.kind === 'profile' ? pl(profilesOf(c), 'profile', 'profil')
  : c.kind === 'plankton' || c.kind === 'sample' ? pl(samplesOf(c), 'sample', 'échantillon')
    + (imagesOf(c) ? L(`, ${n0(imagesOf(c))} checked images`, `, ${n0(imagesOf(c))} images vérifiées`) : '')
  : L(`${n0(nOf(c.id))} measurements`, `${n0(nOf(c.id))} mesures`);
const permSt = sid => S.perm.find(s => s.id === sid);
const latestOf = sid => S.latest.filter(m => m.station_id === sid);
const lastTime = sid => latestOf(sid).reduce((a, m) => !a || m.time > a ? m.time : a, null);
// Active : une mesure dans les 2 dernières heures (les stations envoient leurs mesures toutes les heures)
const isLive = st => {
  const t = lastTime(st.id);
  return !!t && Date.now() - Date.parse(t) < Math.max(3 * st.interval_s, 7200) * 1000;
};

const posOf = st => {                       // station mobile : dernière position connue
  if (st.lat != null) return [st.lat, st.lon];
  const m = latestOf(st.id).filter(m => m.lat != null).sort((a, b) => a.time < b.time ? 1 : -1)[0];
  return m ? [m.lat, m.lon] : null;
};

const startOf = cid => stOf(cid).reduce((a, s) => !a || s.t_start < a ? s.t_start : a, null);

// ---- lieux et période
// Distance en mètres (assez précise à l'échelle d'un lac)
const distM = (a1, o1, a2, o2) => {
  const k = Math.PI / 180, x = (o2 - o1) * k * Math.cos((a1 + a2) / 2 * k), y = (a2 - a1) * k;
  return Math.hypot(x, y) * 6371e3;
};

const siteById = id => S.sites.find(s => s.id === id);
// Lieu suivi d'une position : le plus proche dont le rayon la contient
function siteOf(lat, lon) {
  let best = null, bd = Infinity;
  for (const s of S.sites) {
    const d = distM(+lat, +lon, s.lat, s.lon);
    if (d <= s.radius_m && d < bd) { best = s; bd = d; }
  }
  return best;
}

// Mesures ponctuelles rattachées à un lieu (toutes périodes) : profils, échantillons, plancton.
// Les trajets le traversent seulement : ils n'en font pas partie.
const AT_SITE = new Set(['profile', 'sample', 'plankton']);
const posAtSite = id => S.stations.filter(p => {
  const c = camp(p.campaign_id);
  return c?.status === 'validated' && AT_SITE.has(c.kind) && siteOf(p.lat, p.lon)?.id === id;
});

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

const SITE_ZOOM = 12;        // en dessous : les mesures d'un lieu sont regroupées sous son étiquette
const SECTOR_ZOOM = 10.5;    // en dessous : les mesures d'un secteur du lac (Haut-Lac…) n'ont plus qu'une étiquette
const LAKE_ZOOM = 9.75;      // en dessous : un lac découpé en secteurs n'a plus qu'une étiquette
const GROUP_ZOOM = 9;        // en dessous : les lacs d'un même groupe (« Suisse », zones.json) partagent une étiquette
const ZONE_PX = 120;         // une zone dont les mesures tiennent dans moins de 120 px n'a plus qu'une étiquette
const zoneAt = (lon, lat) => {
  const k = key(lat, lon);
  if (!S.zoneOf.has(k)) S.zoneOf.set(k, zoneOf(lon, lat, S.zones));
  return S.zoneOf.get(k);
};

// Secteur d'une position (sectors.json) : contours larges, donc valables seulement dans leur zone (le Haut-Lac
// n'est pas le lac de Bret)
const sectorAt = (lon, lat) => {
  const z = zoneAt(lon, lat);
  return z && zoneOf(lon, lat, S.sectors.filter(s => s.zone === z));
};

function rows(cid) {
  if (!S.cache.has(cid)) S.cache.set(cid, S.be.measurements(cid).catch(e => { S.cache.delete(cid); throw e; }));
  return S.cache.get(cid);
}

// Conductivité ramenée à 25 °C, calculée à l'affichage (les fichiers gardent la mesure brute) : sans elle, deux eaux
// identiques mais de températures différentes n'ont pas la même conductivité. Correction usuelle en eau douce.
// Seulement pour les sondes connues pour donner la valeur brute : d'autres corrigent déjà elles-mêmes.
const RAW_CONDUCTIVITY = ['Make CTD'];
const C25 = { name: 'conductivity_25', label: 'Conductivité à 25 °C', label_en: 'Conductivity at 25 °C', unit: 'µS/cm',
  medium: 'computed' };
const C25_PER_DEG = .0191;
function addC25(R) {
  const pairs = new Map(), out = [];
  for (const r of R) {
    out.push(r);
    if (r.variable !== 'conductivity' && r.variable !== 'temperature') continue;
    const k = [r.time, r.lat, r.lon, r.depth_m].join(), p = pairs.get(k) || {};
    p[r.variable] = r; pairs.set(k, p);
    const c = p.conductivity, t = p.temperature;
    if (c && t) {
      out.push({ ...c, variable: C25.name, value: c.value / (1 + C25_PER_DEG * (t.value - 25)),
        quality_flag: Math.max(c.quality_flag, t.quality_flag) });
      pairs.delete(k);
    }
  }
  return out;
}
// Mesures d'une campagne avec les grandeurs calculées, pour les graphiques
const chartRows = c => rows(c.id).then(R => RAW_CONDUCTIVITY.includes(c.instrument) ? addC25(R) : R);
const C25_HELP = () => L(`<p>It is the conductivity the water <b>would have if it were at 25&nbsp;°C</b>.</p>
  <p>Conductivity tells how easily an electric current passes through the water. It depends on two things:</p>
  <ul><li><b>dissolved salts</b> (calcium, bicarbonates…): the more there are, the better the current passes. This is what we want to know;</li>
  <li><b>temperature</b>: in warmer water the current passes better, about 2&nbsp;% more per degree, even if the water is the same.</li></ul>
  <p>Two raw values can therefore differ just because of the temperature. Bringing them all to 25&nbsp;°C, the usual convention, removes this effect.</p>
  <p><b>Example, Lake Geneva, 22 March 2026:</b> 196.4&nbsp;µS/cm in water at 9.2&nbsp;°C and 193.5&nbsp;µS/cm in water at 8.7&nbsp;°C.
  At 25&nbsp;°C, both give 281&nbsp;µS/cm: about the same amount of salts, one is just a little warmer.</p>
  <p>The value at 25&nbsp;°C is the one to compare between places and dates. The raw value is what the probe measured, and the one kept in the files.</p>`,
  `<p>C’est la conductivité que l’eau <b>aurait si elle était à 25&nbsp;°C</b>.</p>
  <p>La conductivité dit à quel point l’eau laisse passer le courant électrique. Elle dépend de deux choses :</p>
  <ul><li><b>les sels dissous</b> (calcium, bicarbonates…) : plus il y en a, mieux le courant passe. C’est ce qu’on cherche à connaître ;</li>
  <li><b>la température</b> : dans une eau plus chaude, le courant passe mieux, environ 2&nbsp;% de plus par degré, même si l’eau est la même.</li></ul>
  <p>Deux valeurs brutes peuvent donc être différentes juste à cause de la température. Les ramener toutes à 25&nbsp;°C, la convention habituelle, enlève cet effet.</p>
  <p><b>Exemple, Léman, 22 mars 2026 :</b> 196,4&nbsp;µS/cm dans une eau à 9,2&nbsp;°C et 193,5&nbsp;µS/cm dans une eau à 8,7&nbsp;°C.
  À 25&nbsp;°C, les deux donnent 281&nbsp;µS/cm : à peu près autant de sels, l’une est juste un peu plus chaude.</p>
  <p>C’est la valeur à 25&nbsp;°C qu’il faut comparer entre lieux et dates. La valeur brute est celle que la sonde a mesurée, et celle que gardent les fichiers.</p>`);
// Sous la légende d'un graphique de conductivité : une phrase, et l'explication à déplier
// v : grandeur affichée, vars : celles du graphique
function c25Note(cap, v, vars) {
  cap.parentElement.querySelector('.c25')?.remove();
  if (!vars.includes(C25.name) || !v.startsWith('conductivity')) return;
  cap.textContent += v === C25.name
    ? L(' Computed from the raw conductivity and the temperature (1.91 % per °C).',
      ' Calculée à partir de la conductivité brute et de la température (1,91 % par °C).')
    : L(' Raw conductivity: it rises by about 2 % per °C, even if the water is the same.',
      ' Conductivité brute : elle monte d’environ 2 % par °C, même si l’eau est la même.');
  cap.insertAdjacentHTML('afterend', `<details class="c25"${S.c25Open ? ' open' : ''}><summary>${
    L('What is conductivity at 25 °C?', 'C’est quoi, la conductivité à 25 °C ?')}</summary>${C25_HELP()}</details>`);
  const d = cap.nextElementSibling;
  d.addEventListener('toggle', () => { S.c25Open = d.open; });
}

// Profil lisible : médiane par tranche de profondeur (descente, palier et remontée confondus).
// Les mesures douteuses ou mauvaises sont écartées, sauf s'il n'y a qu'elles. La tranche de surface aussi : la sonde n'y est
// pas toujours entièrement dans l'eau.
function profileBins(rows, step) {
  const good = rows.filter(r => !(+r.quality_flag >= 3));
  const use = (good.length ? good : rows).filter(r => +r.depth_m >= 0);
  const bins = new Map();
  for (const r of use) {
    const b = Math.round(+r.depth_m / step);
    if (!bins.has(b)) bins.set(b, []); bins.get(b).push(+r.value);
  }
  const med = a => {
    a.sort((x, y) => x - y);
    const h = a.length >> 1;
    return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
  };
  const ks = [...bins.keys()].sort((a, b) => a - b);
  if (ks.length > 2 && ks[0] === 0) ks.shift();
  return { z: ks.map(k => k * step), v: ks.map(k => med(bins.get(k))), doubtful: !good.length && rows.length > 0 };
}

const varsOf = st => [...new Set(st.deployments.flatMap(d => d.variables))].filter(v => S.cat[v]);
const tilesLine = sid => latestOf(sid).filter(m => S.cat[m.variable])
  .map(m => `${esc(S.cat[m.variable].label)} ${n1(m.value)} ${esc(S.cat[m.variable].unit)}`)
  .join(' ; ')
  || L('No measurements yet', 'Pas encore de mesures');
const liveBadge = () => `<span class="badge b-live">${L('Active', 'Active')}</span>`;

// #fiche/campagne/<id>  ou  #fiche/station/<slug>
const ficheHash = t => t.kind === 'station'
  ? `#fiche/station/${encodeURIComponent(t.slug)}`
  : `#fiche/campagne/${encodeURIComponent(t.id)}`;
const ficheUrl = t => location.href.split('#')[0] + ficheHash(t);

// Sorties faites à un lieu : une ligne par campagne, avec ses profils, de la plus récente à la plus ancienne
function siteVisits(id) {
  const by = new Map();
  for (const p of posAtSite(id)) {
    if (!by.has(p.campaign_id)) by.set(p.campaign_id, []);
    by.get(p.campaign_id).push(p);
  }
  return [...by]
    .map(([cid, l]) => ({ c: camp(cid), pos: l.sort((a, b) => a.t_start < b.t_start ? -1 : 1),
      t: l.reduce((a, p) => !a || p.t_start < a ? p.t_start : a, null) }))
    .sort((a, b) => a.t < b.t ? 1 : -1);
}

const ptsTxt = n => L(`${n} measurement point${n > 1 ? 's' : ''}`, `${n} point${n > 1 ? 's' : ''} de mesure`);

const newestFirst = (a, b) => (startOf(b.id) || '').localeCompare(startOf(a.id) || '');   // campagnes
const periodButtons = () => `<div class="seg" role="group" aria-label="${L('Period', 'Période')}">${
  Object.entries(TXT.PERIODS)
    .map(([k, [l]]) => `<button data-period="${k}" aria-pressed="${k === S.period}">${l}</button>`)
    .join('')}</div>`;
// Titre de l'onglet du navigateur : le nom de la page ouverte, puis celui du site (écrit dans index.html)
const SITE_NAME = document.title;
const setTitle = page => { document.title = page ? `${page} – ${SITE_NAME}` : SITE_NAME; };

Object.assign(Obs, {
  newestFirst, periodButtons, setTitle, samplesOf, imagesOf, profilesOf, markersOf, contentTxt,
  S, pub, nOf, isLive, startOf, rows, chartRows, C25, c25Note, zoneAt, LAKE_ZOOM, SECTOR_ZOOM, sectorAt, siteOf, inSpan, SITE_ZOOM,
  stOf, AT_SITE, ZONE_PX, siteById, GROUP_ZOOM, posOf, latestOf, posAtSite, camp, siteVisits, panelEl, ptsTxt,
  ficheHash, distM, profileBins, permSt, liveBadge, tilesLine, curMap, varsOf, lastTime, dataBase,
  ficheUrl, selInSpan
});
})();
