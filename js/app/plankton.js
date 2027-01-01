// Plancton : couleurs des taxons, composition des échantillons, mode Plancton de la carte, panneau d’un échantillon.
(function () {
const {
  L, localName, $, n0, fail, fDate, fMonth, esc, key, cap, TXT, badge, fDT, n1, n2, n2s, S, pub, rows, zoneAt,
  GROUP_ZOOM, siteOf, inSpan, SITE_ZOOM
} = Obs;

// Échantillon de plancton trop peu trié pour que ses proportions soient fiables
const FEW_SHARE = 0.05, FEW_ORGANISMS = 100;
const fewChecked = s => s.organisms_validated > 0
  && (s.organisms_validated < FEW_ORGANISMS || (s.images_total > 0 && s.images_validated / s.images_total < FEW_SHARE));
// Tri inachevé : plus de 5 % des images attendent encore une personne (images_to_check, écrit par l'import EcoTaxa).
// L'avertissement apparaît et disparaît donc tout seul ; ecotaxa.fixes peut seulement en préciser la raison (sorting).
const SORTED_SHARE = 0.05;
const toCheck = s => s.images_to_check ?? (s.images_total || 0) - (s.images_validated || 0);
const inProgress = s => s.images_total > 0 && toCheck(s) / s.images_total > SORTED_SHARE;
const sortingWhy = s => s.sorting
  ? esc(cap(L(s.sorting.en || s.sorting.fr, s.sorting.fr || s.sorting.en)))
  : L('The shares may still change.', 'Les parts peuvent encore changer.');
const sortingHead = () => `<b>${L('Sorting in progress', 'Tri en cours')}</b>${L(': ', ' : ')}`;
const leftPct = (left, total) => `${Math.round(100 * left / total)} %`;
const leftTxt = (left, total) => L(`${n0(left)} of ${n0(total)} images still to be checked (${leftPct(left, total)}).`,
  `${n0(left)} images sur ${n0(total)} restent à vérifier (${leftPct(left, total)}).`);
// « 77 % vérifiées, 15 % douteuses » : les douteuses ont été vues par une personne qui n'a pas pu trancher ;
// avec les images à vérifier de l'avertissement, le compte fait 100 %
function checkedTxt(s) {
  const ok = leftPct(s.images_validated, s.images_total), doubt = s.images_total - s.images_validated - toCheck(s);
  return L(`${ok} checked by a person`, `${ok} vérifiées`)
    + (doubt / s.images_total >= .005 ? L(`, ${leftPct(doubt, s.images_total)} doubtful`, `, ${leftPct(doubt, s.images_total)} douteuses`) : '');
}
const sortingText = s => inProgress(s)
  ? `${sortingHead()}${leftTxt(toCheck(s), s.images_total)} ${sortingWhy(s)}`
  : '';
// Le même avertissement pour plusieurs échantillons d'un lieu : une ligne par raison
function sortingList(samples) {
  const by = new Map();
  for (const s of samples.filter(inProgress)) by.set(sortingWhy(s), [...by.get(sortingWhy(s)) || [], s]);
  return [...by].map(([why, l]) => `${sortingHead()}${l.map(s =>
    `${esc(s.id)} (${L(`${leftPct(toCheck(s), s.images_total)} to check`, `${leftPct(toCheck(s), s.images_total)} à vérifier`)})`)
    .join(', ')}. ${why}`);
}
// … et pour une campagne entière
function sortingCamp(c) {
  const all = c.kind === 'plankton' ? c.samples || [] : [], l = all.filter(inProgress);
  if (!l.length) return '';
  const sum = f => all.reduce((a, s) => a + f(s), 0);
  return `${sortingHead()}${leftTxt(sum(toCheck), sum(s => s.images_total || 0))} ${
    L('The shares may still change.', 'Les parts peuvent encore changer.')}`;
}

// ---- concentration : organismes par litre d'eau filtrée, estimés d'après les trois volumes de l'échantillon
// (filtré, concentré, photographié) et la part des images déjà vérifiées. null s'il manque un volume.
function concOf(s) {
  const { volume_filtered_l: V, volume_concentrated_ml: pot, volume_imaged_ml: seen, organisms_validated: n } = s;
  if (!(V > 0 && pot > 0 && seen > 0 && n > 0)) return null;
  const least = n * pot / seen / V, done = s.images_validated / (s.images_validated + toCheck(s));
  return { least, total: least / done };      // least : les seuls organismes déjà vérifiés
}
const UNIT = () => 'org./L';
const conc = v => v > 0 && v < .1 ? L('< 0.1', '< 0,1') : v < 10 ? n1(v) : n0(v);
const times = (vals, total) => Object.fromEntries(Object.entries(vals).map(([v, x]) => [v, x * total / 100]));
const sumOf = vals => Object.values(vals).reduce((a, x) => a + x, 0);
const CONC_WHY = () => L('Estimate: organisms per litre of filtered water, from the checked images, assuming the images still to check are alike. One image counts as one organism, even for a colony.',
  'Estimation : organismes par litre d’eau filtrée, d’après les images vérifiées, en supposant que les images restantes leur ressemblent. Une image compte pour un organisme, même pour une colonie.');

const FEW_WHY = () => L('The proportions are only indicative and may not represent the lake.',
  'Les proportions sont indicatives et ne représentent pas forcément le lac.');

// ---- mode Plancton : la composition de chaque échantillon à la place des points
// Couleur fixe par taxon, la même sur la carte et dans tous les graphiques de composition ; les autres sont en gris.
const MAIN_TAXA = ['asterionella', 'fragilaria_crotonensis', 'dinobryon', 'zooplankton', 'diatoma_tenuis'];
const taxonColor = v => Obs.GROUP_COLORS[MAIN_TAXA.indexOf(v)] || Obs.OTHER_COLOR;
const taxonLabel = v => v === '_other' ? L('Other taxa', 'Autres taxons') : S.cat[v]?.label || v;
function mainShares(vals) {
  const out = {};
  for (const [v, x] of Object.entries(vals))
    if (x) { const k = MAIN_TAXA.includes(v) ? v : '_other'; out[k] = (out[k] || 0) + x; }
  return out;
}

const inOrder = shares => [...MAIN_TAXA, '_other'].filter(k => shares[k] > 0);
// Moyenne des échantillons, chacun comptant autant quel que soit son nombre d'organismes
function meanVals(l) {
  const out = {};
  for (const s of l) for (const [v, x] of Object.entries(s.vals)) out[v] = (out[v] || 0) + x / l.length;
  return out;
}

// Parts empilées : les taxons principaux dans leur couleur fixe (celle de la carte), le reste regroupé
function composition(el, list, unit) {
  const bars = list.map(s => ({ name: s.name, main: s.main, shares: mainShares(s.vals) }));
  Obs.compositionChart(el, bars,
    [...MAIN_TAXA, '_other'].filter(k => bars.some(s => s.shares[k]))
      .map(k => ({ key: k, label: taxonLabel(k), color: taxonColor(k) })), unit);
}

async function loadPlankton() {
  const l = await Promise.all(pub().filter(c => c.kind === 'plankton').map(async c => {
    const R = await rows(c.id);
    return (c.samples || []).map(x => ({ cid: c.id, id: x.id, lat: +x.lat, lon: +x.lon, t: x.time_utc,
      n: x.organisms_validated, mesh: c.net_mesh_um, partial: inProgress(x) || fewChecked(x), conc: concOf(x), zone: zoneAt(+x.lon, +x.lat),
      vals: Object.fromEntries(R.filter(r => r.instrument_id === x.id && r.quality_flag !== 4)
        .map(r => [r.variable, +r.value])) }))
        .filter(x => Object.keys(x.vals).length);
  }));
  return l.flat();
}

function setMode(m) {
  S.mode = m;
  document.querySelectorAll('#f-mode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
  $('#types').hidden = m !== 'all'; $('#taxonbox').hidden = $('#f-unit').hidden = m !== 'plankton';
  Obs.renderHeader(); Obs.renderCampSelect();
}

const RING_PX = 68;          // deux échantillons d'une sortie plus proches que ça à l'écran n'en font plus qu'un
const OUTING_PX = 84;        // place gardée entre les anneaux de deux sorties (avec leur nom)
// Ce que montre un anneau : de près (SITE_ZOOM), un échantillon ; de plus loin, une sortie sur un lac ; de très loin
// (GROUP_ZOOM), un groupe de lacs. Deux sorties ne sont jamais mélangées avant : saison et filet diffèrent.
function ringGroups(list) {
  const z = S.map.zoom(), near = z >= SITE_ZOOM, far = z < GROUP_ZOOM, g = new Map();
  for (const s of list) {
    const name = far ? S.zones.find(x => x.name === s.zone)?.group || s.zone : s.zone,
      k = near ? s.cid + s.id : far && name ? name : `${s.zone || ''}|${s.cid}`;
    if (!g.has(k)) g.set(k, { name, l: [] });
    g.get(k).l.push(s);
  }
  const mean = (l, k) => l.reduce((a, s) => a + s[k], 0) / l.length,
    dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let out = [...g.values()].map(o => {
    const lat = mean(o.l, 'lat'), lon = mean(o.l, 'lon'), [x, y] = S.map.px(lat, lon);
    return { ...o, lat, lon, x, y, far, outing: !near && !far };
  });
  // De près : échantillons d'une même sortie qui se toucheraient, réunis, les deux plus proches d'abord
  while (near) {
    let best = null;
    out.forEach((a, i) => out.slice(i + 1).forEach(b => {
      const d = dist(a, b), min = RING_PX + (a.l.length > 1 ? 9 : 0) + (b.l.length > 1 ? 9 : 0);
      if (a.l[0].cid === b.l[0].cid && d < min && (!best || d < best.d)) best = { a, b, d };
    }));
    if (!best) break;
    const { a, b } = best, l = [...a.l, ...b.l], lat = mean(l, 'lat'), lon = mean(l, 'lon'), [x, y] = S.map.px(lat, lon);
    out = [...out.filter(o => o !== a && o !== b), { ...a, l, lat, lon, x, y }];
  }
  // Sorties différentes au même endroit : écartées juste assez pour se lire
  for (let n = 0, moved = true; moved && n < 40; n++) {
    moved = false;
    out.forEach((a, i) => out.slice(i + 1).forEach(b => {
      const d = dist(a, b), min = near ? RING_PX : OUTING_PX;
      if (d > min - 1 || a.l[0].cid === b.l[0].cid) return;
      const ux = d ? (b.x - a.x) / d : 1, uy = d ? (b.y - a.y) / d : 0, m = (min - d) / 2;
      a.x -= ux * m; a.y -= uy * m; b.x += ux * m; b.y += uy * m;
      a.moved = b.moved = moved = true;
    }));
  }
  return out.map(o => o.moved ? { ...o, ...S.map.at(o.x, o.y) } : o);
}

// Ce qui aide à comparer deux anneaux : le mois et la maille du filet (campaign.json, net_mesh_um ; « ? » si inconnue)
const and = l => l.length < 3 ? l.join(L(' and ', ' et ')) : `${l[0]} – ${l.at(-1)}`;
const monthsOf = l => and([...new Set(l.slice().sort((a, b) => a.t < b.t ? -1 : 1).map(s => fMonth(s.t)))]);
const meshesOf = l => [...new Set(l.map(s => s.mesh).filter(Boolean))].sort((a, b) => a - b);
// Bulle du mois, sans l'année (écrite au survol) : la saison compte pour comparer. « févr. », ou « nov.–févr. »
const monthBubble = l => {
  const m = l.map(s => s.t).sort().map(t => fMonth(t).split(' ')[0]);
  return m[0] === m.at(-1) ? m[0] : `${m[0]}–${m.at(-1)}`;
};
const noMesh = l => l.some(s => !s.mesh);
const meshText = l => {
  const m = meshesOf(l);
  return [m.length && L(`${m.length > 1 ? 'nets' : 'net'} ${and(m)} µm`, `${m.length > 1 ? 'filets' : 'filet'} ${and(m)} µm`),
    noMesh(l) && L('net unknown', 'filet inconnu')].filter(Boolean).join(L(' and ', ' et '));
};

const pct = v => `${v > 0 && v < 1 ? '< 1' : n0(v)} %`;
const NO_VOLUME = () => L('Concentration unknown: volume of water filtered missing',
  'Concentration inconnue : il manque le volume d’eau filtré');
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
  const byConc = S.unit === 'conc', top = Math.max(0, ...list.map(s => !s.conc ? 0 : tx ? (s.vals[tx] || 0) * s.conc.total / 100 : s.conc.total));
  map.setRings(ringGroups(list).map(o => {
    // en concentration, seuls les échantillons aux volumes connus comptent dans la moyenne
    const used = byConc ? o.l.filter(s => s.conc).map(s => ({ vals: times(s.vals, s.conc.total) })) : o.l;
    const many = o.l.length > 1, vals = meanVals(used), sh = mainShares(vals), one = o.l[0], unknown = !used.length;
    const txt = v => byConc ? `${conc(v)} ${UNIT()}` : pct(v), area = v => byConc ? 100 * v / (top || 1) : v;
    const shown = unknown ? '?' : tx || byConc ? txt(tx ? vals[tx] || 0 : sumOf(vals)) : '';
    const head = many
      ? `${o.name ? localName(o.name) + L(': ', ' : ') : ''}${L(`mean of ${used.length || o.l.length} samples`,
        `moyenne de ${used.length || o.l.length} échantillons`)}`
      : `${one.id}, ${fDate(one.t)}`;
    const partial = o.l.some(s => s.partial);
    const text = unknown ? NO_VOLUME() : tx
      ? `${taxonLabel(tx)} ${shown}`
      : (byConc ? `${shown}${L(': ', ' : ')}` : '') + inOrder(sh).map(k => `${taxonLabel(k)} ${txt(sh[k])}`).join(', ');
    const name = o.outing ? esc(monthsOf(o.l)) : o.far ? esc(localName(o.name || '')) : many ? '' : esc(one.id);
    return {
      lat: o.lat, lon: o.lon, group: many, count: o.l.length, partial,
      ...(unknown ? { unknown } : tx ? { size: { share: area(vals[tx] || 0),
        color: MAIN_TAXA.includes(tx) ? taxonColor(tx) : 'var(--brand)' } }
          : { ...(byConc ? { pie: area(sumOf(vals)) } : {}),
            parts: inOrder(sh).map(k => ({ share: sh[k], color: taxonColor(k) })) }),
      label: [name, unknown ? '' : shown].filter(Boolean).join(' · '),
      when: o.outing || o.far ? '' : monthBubble(o.l), mesh: o.far ? '' : `${one.mesh || '?'} µm`,
      title: `${[head, many && monthsOf(o.l), meshText(o.l)].filter(Boolean).join(', ')}. ${text}${partial ? L('. Sorting in progress', '. Tri en cours') : ''}`,
      has: s => o.l.some(x => x.cid === s.cid && (s.cast ? x.id === s.cast : key(x.lat, x.lon) === key(s.lat, s.lon))),
      open: () => {
        const spread = new Set(o.l.map(s => key(s.lat, s.lon))).size > 1;
        if (many && spread && map.zoom() < 16)
          return map.fit(o.l.map(s => [s.lon, s.lat]), o.far ? GROUP_ZOOM : Math.max(SITE_ZOOM, Math.min(16, map.zoom() + 1)), o.far ? SITE_ZOOM - 1 : 16);
        Obs.select({ cid: one.cid, kind: 'plankton', lat: one.lat, lon: one.lon, cast: one.id });
      }
    };
  }));
  map.select(S.sel);
  planktonLegend(list, top);
  if (fit) map.fit(list.map(s => [s.lon, s.lat]));
}

function renderTaxa() {
  const f = $('#f-taxon'),
    all = [...new Set((S.plk || []).flatMap(s => Object.keys(s.vals)))]
      .sort((a, b) => taxonLabel(a).localeCompare(taxonLabel(b)));
  f.innerHTML = `<option value="">${L('All (composition)', 'Tous (composition)')}</option>`
    + all.map(v => `<option value="${esc(v)}">${esc(taxonLabel(v))}</option>`).join('');
  if (S.plk && !all.includes(S.taxon)) S.taxon = '';
  f.value = S.taxon;
}

const NO_SAMPLE = () => L('No plankton sample in this period.', 'Aucun échantillon de plancton dans cette période.');
function planktonLegend(list, top) {
  const el = $('#legend');
  if (!list.length) {
    el.innerHTML = `<span>${NO_SAMPLE()}</span>`;
    return;
  }
  const seen = new Set(list.flatMap(s => Object.keys(mainShares(s.vals)))), byConc = S.unit === 'conc';
  el.innerHTML = (S.taxon
    ? `<span>${byConc ? L('Coloured area: concentration of ', 'Surface colorée : concentration de ')
      : L('Coloured area: share of ', 'Surface colorée : part de ')}<b>${esc(taxonLabel(S.taxon))}</b></span>`
    : [...MAIN_TAXA, '_other'].filter(k => seen.has(k))
      .map(k => `<span class="key"><i style="background:${taxonColor(k)}"></i>${esc(taxonLabel(k))}</span>`)
      .join(''))
    + (byConc ? `<span>${top ? L(`full disc: ${conc(top)} organisms per litre`, `disque plein : ${conc(top)} organismes par litre`) : ''}${
      list.some(s => !s.conc) ? `${top ? L('; ', ' ; ') : ''}${L('“?”: volume unknown', '« ? » : volume inconnu')}` : ''}</span>` : '')
    + (list.some(s => s.partial)
      ? `<span class="key"><i class="dash"></i>${L('sorting in progress', 'tri en cours')}</span>`
      : '')
    + (S.map.zoom() >= SITE_ZOOM
      ? `<span class="key bubkey"><i class="bub">${monthBubble(list.slice(0, 1))}</i>${L('month', 'mois')}</span>`
      : '')
    + `<span class="key bubkey"><i class="bub">${meshesOf(list)[0] || '?'} µm</i>${L('net mesh', 'maille du filet')}${
      noMesh(list) ? L(' (?: unknown)', ' (? : inconnue)') : ''}</span>`
    + `<span class="warnline">${L('A finer net keeps smaller organisms: compare rings with the same mesh and the same season.',
      'Un filet plus fin retient des organismes plus petits : comparez des anneaux de même maille et de même saison.')}${
      byConc ? L(' Concentrations are estimates.', ' Les concentrations sont des estimations.') : ''}</span>`;
}

// Panneau de droite sans sélection : une barre par lac
async function renderLakesPanel(p, tok) {
  if (!S.plk) p.innerHTML = `<p class="note">${L('Loading measurements…', 'Chargement des mesures…')}</p>`;
  let all;
  try { all = S.plk || await loadPlankton(); } catch (e) { p.innerHTML = `<p>${esc(e.message)}</p>`; return; }
  if (tok !== S.panelTok || S.mode !== 'plankton') return;
  const byConc = S.unit === 'conc', here = all.filter(s => inSpan(s.t)), none = byConc ? here.filter(s => !s.conc) : [];
  const by = new Map();
  for (const s of here.filter(s => !byConc || s.conc)) {
    const k = `${s.zone || ''}|${s.cid}`;            // une barre par sortie : même saison et même filet
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(s);
  }
  p.innerHTML = `<h2>${L('Plankton by outing', 'Plancton par sortie')}</h2>
    <p>${L('Click a ring on the map to zoom in, then to open a sample.',
      'Cliquez sur un anneau de la carte pour vous approcher, puis pour ouvrir un échantillon.')}</p>
    ${by.size ? `<div id="zcomp" class="chart"></div>
    <p class="note caption">${byConc
      ? `${L('Mean of the samples of each outing (number in brackets).',
        'Moyenne des échantillons de chaque sortie (nombre entre parenthèses).')} ${CONC_WHY()}`
      : L('Mean of the samples of each outing (number in brackets), among the organisms checked by a person. These are shares, not quantities.',
        'Moyenne des échantillons de chaque sortie (nombre entre parenthèses), parmi les organismes vérifiés par une personne. Ce sont des parts, pas des quantités.')}</p>
    ${none.length ? `<p class="note">${L('Volume unknown, not counted here: ', 'Volume inconnu, non comptés ici : ')}${
      none.map(s => esc(s.id)).join(', ')}.</p>` : ''}
    <p class="few">${L('<b>To compare with care:</b> the net mesh is written under each bar. A finer net keeps smaller organisms. The seasons and the progress of the sorting differ too.',
      '<b>À comparer avec prudence :</b> la maille du filet est écrite sous chaque barre. Un filet plus fin retient des organismes plus petits. Les saisons et l’avancement du tri diffèrent aussi.')}</p>`
    : `<p class="note">${none.length ? `${NO_VOLUME()}.` : NO_SAMPLE()}</p>`}`;
  if (by.size)
    composition($('#zcomp'),
      [...by.values()].sort((a, b) => a[0].t < b[0].t ? -1 : 1)
        .map(l => ({ name: [l[0].zone ? localName(l[0].zone) : L('Elsewhere', 'Ailleurs'), monthsOf(l),
          `${meshText(l)} (${l.length})`, ...(2 * l.filter(s => s.partial).length > l.length
            ? [L('sorting in progress', 'tri en cours')] : [])].map(esc).join('<br>'),
          vals: meanVals(byConc ? l.map(s => ({ vals: times(s.vals, s.conc.total) })) : l) })), byConc ? UNIT() : '%');
}

// Vignettes EcoTaxa : quelques images vérifiées par taxon, servies par EcoTaxa
function gallery(c, s) {
  if (!s.images || !c.ecotaxa?.vault) return '';
  const items = Object.entries(s.images).filter(([v]) => S.cat[v]).flatMap(([v, a]) =>
    a.slice(0, 2).map(im => [v, im]));
  if (!items.length) return '';
  return `<div class="gallery">${items.map(([v, im]) =>
    `<figure><a href="https://ecotaxa.obs-vlfr.fr/objectdetails/${im.object}" target="_blank" rel="noopener" title="${esc(S.cat[v].label)}"><img loading="lazy" src="${esc(c.ecotaxa.vault + im.file)}" alt="${esc(S.cat[v].label)}"></a><figcaption>${esc(S.cat[v].label)}</figcaption></figure>`)
    .join('')}</div>
    <p class="note">${L('Images: PlanktoScope, via EcoTaxa.', 'Images : PlanktoScope, via EcoTaxa.')}</p>`;
}

// ---- échantillons : analysés en laboratoire (PFAS…,
// kind sample)
// ou plancton photographié au PlanktoScope et trié sur EcoTaxa (kind plankton)
// Un échantillon = une fiche de campaign.json (samples) ; ses mesures portent son identifiant dans instrument_id.
// Un composé recherché (analytes) sans mesure n'a pas été détecté.
function renderSamplePanel(c, R, p) {
  const meta = c.samples?.length
    ? c.samples
    : [...new Set(R.map(r => r.instrument_id))]
      .map(id => {
        const r = R.find(x => x.instrument_id === id);
        return { id, time_utc: r.time, lat: +r.lat, lon: +r.lon };
      });
  const list = meta.slice()
    .sort((a, b) => a.time_utc < b.time_utc ? -1 : a.time_utc > b.time_utc ? 1 : a.id < b.id ? -1 : 1);
  S.profiles = list.map(s => ({ k: s.id, lat: s.lat, lon: s.lon, t: s.time_utc }));
  const pk = key(S.sel.lat, S.sel.lon);
  const cur = list.find(s => s.id === S.sel.cast) || list.find(s => key(s.lat, s.lon) === pk) || list[0];
  const idx = list.indexOf(cur), n = list.length;
  const analytes = (c.analytes || [...new Set(R.map(r => r.variable))]).filter(v => S.cat[v]);
  const val = (id, v) => R.find(r => r.instrument_id === id && r.variable === v);
  // composés détectés au moins une fois, du plus souvent détecté au moins souvent
  const det = analytes.map(v => [v, list.filter(s => val(s.id, v)).length]).filter(x => x[1]).sort((a, b) =>
    b[1] - a[1])
    .map(x => x[0]);
  if (!det.includes(S.pv)) S.pv = det.includes('pfos') ? 'pfos' : det[0];
  const V = S.cat[S.pv] || { label: S.pv, unit: '' };
  const mine = analytes.map(v => ({ v, r: val(cur.id, v) })),
    found = mine.filter(x => x.r).sort((a, b) => b.r.value - a.r.value), nd = mine.filter(x => !x.r);
  const dup = list.filter(s => s !== cur && s.time_utc === cur.time_utc && key(s.lat, s.lon) === key(cur.lat, cur.lon));
  const site = siteOf(cur.lat, cur.lon);
  const img = c.kind === 'plankton' || c.method === 'imaging', grp = v => localName(c.groups?.[v]) || '';
  const pics = img ? gallery(c, cur) : '';
  // le choix « Concentration » de la carte vaut aussi pour ce panneau, si les volumes sont connus
  const cc = img && concOf(cur), byConc = !!cc && S.unit === 'conc' && S.mode === 'plankton' && S.view !== 'fiche';
  const unit = v => byConc ? UNIT() : S.cat[v].unit;
  const inUnit = (s, v) => byConc ? v * concOf(s).total / 100 : v;
  const shownList = byConc ? list.filter(concOf) : list;
  p.innerHTML = `<h2>${esc(c.name)}</h2>
    <div class="pb"><p class="sub">${L(`${c.matrix
      ? cap(TXT.MATRIX[c.matrix] || esc(c.matrix)) + ' samples'
      : 'Samples'}, sample ${idx + 1} of ${n}`,
      `${TXT.KIND.sample}${c.matrix
        ? ` de ${TXT.MATRIX[c.matrix] || esc(c.matrix)}`
        : ''}, échantillon ${idx + 1} sur ${n}`)} ${badge(c.status)}</p>
    <div class="meta">
      <div><span>${L('Sample',
        'Échantillon')}</span><b>${esc(cur.id)}${cur.site
          ? ` · ${esc(cur.site)}`
          : ''}${dup.length
            ? ` <span class="note">(${L('duplicate: ', 'duplicat : ')}${dup.map(d => esc(d.id)).join(', ')})</span>`
            : ''}</b></div>
      ${cur.ecotaxa_sample
        ? `<div><span>${L('Name on EcoTaxa', 'Nom sur EcoTaxa')}</span><b>${esc(cur.ecotaxa_sample)}</b></div>`
        : ''}
      <div><span>Date</span><b>${fDT(cur.time_utc)}</b></div>
      <div><span>Position</span><b>${(+cur.lat).toFixed(4)} N, ${(+cur.lon).toFixed(4)} E</b></div>
      ${cur.water_depth_m != null
        ? `<div><span>${c.matrix === 'plankton'
          ? L('Bottom depth', 'Profondeur du fond')
          : L('Water depth', 'Profondeur d’eau')}</span><b>${n1(cur.water_depth_m)} m</b></div>`
        : ''}
      ${cur.water_temperature_c != null
        ? `<div><span>${L('Water', 'Eau')}</span><b>${n1(cur.water_temperature_c)} °C</b></div>`
        : ''}
      ${cur.mass_g != null
        ? `<div><span>${L('Mass analysed', 'Masse analysée')}</span><b>${n2(cur.mass_g)} g</b></div>`
        : ''}
      ${img && cur.images_total
        ? `<div><span>Images</span><b>${n0(cur.images_total)}${L(', ', ', dont ')}${checkedTxt(cur)}</b></div>`
        : ''}
      ${img && cur.organisms_validated != null
        ? `<div><span>${L('Organisms counted', 'Organismes comptés')}</span><b>${n0(cur.organisms_validated)}</b></div>`
        : ''}
      ${img
        ? `<div><span>${L('Net mesh', 'Maille du filet')}</span><b>${c.net_mesh_um ? `${n0(c.net_mesh_um)} µm` : L('unknown', 'inconnue')}</b></div>`
        : ''}
      ${img && cur.volume_filtered_l != null
        ? `<div><span>${L('Water filtered', 'Eau filtrée')}</span><b>${n1(cur.volume_filtered_l / 1000)} m³</b></div>`
        : ''}
      ${cc
        ? `<div><span>Concentration</span><b>${L(`about ${conc(cc.total)} organisms/L`, `environ ${conc(cc.total)} organismes/L`)}${
          conc(cc.least) !== conc(cc.total) ? ` <span class="note">(${L(`at least ${conc(cc.least)}, already checked`,
            `au moins ${conc(cc.least)}, déjà vérifiés`)})</span>` : ''}</b></div>`
        : ''}
      ${site ? `<div><span>${L('Monitored site',
        'Lieu suivi')}</span><b><a href="#lieu/${encodeURIComponent(site.id)}">${esc(site.name)}</a></b></div>` : ''}
      <div><span>${img ? L('Method', 'Méthode') : L('Analysis', 'Analyse')}</span><b>${esc(c.instrument)}</b></div>
    </div>
    ${cur.note ? `<p class="note">${L('Field note: ', 'Note de terrain : ')}${esc(cur.note)}</p>` : ''}
    ${n > 1 ? `<div class="pbar" role="group" aria-label="${L('Sample shown', 'Échantillon affiché')}">
      <button data-pstep="-1" aria-label="${L('Previous sample',
        'Échantillon précédent')}" ${idx ? '' : 'disabled'}>‹</button>
      <select id="psel" aria-label="${L('Choose the sample',
        'Choisir l’échantillon')}">${list.map((s, i) => `<option value="${esc(s.id)}"${i === idx
          ? ' selected'
          : ''}>${esc(s.id)}${s.site ? ' · ' + esc(s.site) : ''} · ${esc(fDate(s.time_utc))}</option>`)
          .join('')}</select>
      <button data-pstep="1" aria-label="${L('Next sample',
        'Échantillon suivant')}" ${idx < n - 1 ? '' : 'disabled'}>›</button>
    </div>` : ''}</div>
    <div class="pb"><h3 class="h4">${L('In this sample', 'Dans cet échantillon')}</h3>
    ${img && inProgress(cur) ? `<p class="few">${sortingText(cur)}</p>` : ''}
    ${img && fewChecked(cur)
      ? `<p class="few"><b>${L('Few images checked',
        'Peu d’images vérifiées')}</b>${L(': ',
          ' : ')}${n0(cur.organisms_validated)} ${cur.organisms_validated > 1
            ? L('organisms counted', 'organismes comptés')
            : L('organism counted', 'organisme compté')}${cur.images_total
              ? L(` out of ${n0(cur.images_total)} images`, ` sur ${n0(cur.images_total)} images`)
              : ''}. ${FEW_WHY()}</p>`
      : ''}
    ${found.length
      ? `<table class="samp"><tbody>${found.map(x => `<tr${x.r.quality_flag === 3
        ? ' class="dim"'
        : ''}><td>${esc(S.cat[x.v].label)}</td><td>${byConc ? conc(inUnit(cur, +x.r.value)) : n2s(x.r.value)} ${esc(unit(x.v))}</td><td>${img
          ? esc(grp(x.v))
          : x.r.quality_flag === 3
          ? L('doubtful', 'douteuse')
          : ''}</td></tr>`)
        .join('')}</tbody></table>`
      : `<p class="note">${img
        ? L('No organism checked yet.', 'Aucun organisme vérifié pour l’instant.')
        : L('No compound detected.', 'Aucun composé détecté.')}</p>`}
    ${img && S.unit === 'conc' && S.mode === 'plankton' && S.view !== 'fiche' ? `<p class="note">${
      byConc ? CONC_WHY() : `${NO_VOLUME()}. ${L('Percentages are shown instead.', 'Les pourcentages sont affichés à la place.')}`}</p>` : ''}
    ${img && !byConc ? `<p class="note">${L('Share of each taxon among the organisms whose class was checked by a person.',
      'Part de chaque taxon parmi les organismes dont la classe a été vérifiée par une personne.')}</p>`
        : ''}</div>
    ${pics || nd.length ? `<div class="pb">${pics ? `<h3 class="h4">${L('Checked images', 'Images vérifiées')}</h3>${pics}` : ''}
    ${nd.length ? `<p class="note">${img
      ? L(`Not seen among the checked images of ${esc(cur.id)}: `,
        `Pas vus parmi les images vérifiées de ${esc(cur.id)} : `)
      : L(`Not detected in ${esc(cur.id)} (${nd.length}): `,
        `Non détectés dans ${esc(cur.id)} (${nd.length}) : `)}${nd.map(x => esc(S.cat[x.v].label))
        .join(', ')}.</p>`
        : ''}</div>` : ''}
    ${img ? `<div class="pb"><h3 class="h4">${L('Composition of the samples', 'Composition des échantillons')}</h3>
    <div id="pcomp" class="chart"></div>
    <p class="note caption">${byConc
      ? L(`Estimated organisms per litre; in orange, ${esc(cur.id)}.`, `Organismes par litre, estimés ; en orange, ${esc(cur.id)}.`)
      : L(`Share of the main taxa among the checked organisms; in orange, ${esc(cur.id)}.`,
        `Part des principaux taxons parmi les organismes vérifiés ; en orange, ${esc(cur.id)}.`)}</p></div>`
      : ''}
    <div class="pb"><h3 class="h4">${L('Compare the samples', 'Comparer les échantillons')}</h3>
    <div class="seg" role="group" aria-label="${img
      ? 'Taxon'
      : L('Compound',
        'Composé')}">${det.map(v =>
          `<button data-pv="${esc(v)}" aria-pressed="${v === S.pv}">${esc(S.cat[v].label)}</button>`)
        .join('')}</div>
    <div id="pchart" class="chart"></div>
    <p class="note caption">${img
      ? L(`All the samples of the campaign; in orange, ${esc(cur.id)}. “n.d.”: not seen among the checked images.`,
        `Tous les échantillons de la campagne ; en orange, ${esc(cur.id)}. « n.d. » : pas vu parmi les images vérifiées.`)
      : L(`All the samples of the campaign; in orange, ${esc(cur.id)}. Light bars: doubtful values. “n.d.”: not detected.`,
        `Tous les échantillons de la campagne ; en orange, ${esc(cur.id)}. Barres claires : valeurs douteuses. « n.d. » : non détecté.`)}</p></div>
    ${Obs.campFoot(c, img && c.ecotaxa
      ? `<p class="note"><a href="${esc(c.ecotaxa.url)}">${L('All the images on EcoTaxa',
        'Toutes les images sur EcoTaxa')}</a></p>`
      : '')}`;
  if (img) composition($('#pcomp'),
    shownList.map(s => ({ name: s.id, main: s === cur,
      vals: Object.fromEntries(analytes.map(v => [v, inUnit(s, +val(s.id, v)?.value || 0)])) })), byConc ? UNIT() : '%');
  Obs.samplesChart($('#pchart'),
    shownList.map(s => {
      const r = val(s.id, S.pv);
      return { name: s.id + (s.site ? ' · ' + s.site : ''), value: r ? inUnit(s, +r.value) : null, doubtful: r?.quality_flag === 3,
        main: s === cur };
    }),
    `${V.label} (${byConc ? UNIT() : V.unit})`, byConc ? UNIT() : V.unit);
}

Object.assign(Obs, {
  renderPlanktonMap, setMode, fewChecked, sortingText, sortingList, sortingCamp, FEW_WHY, composition, renderLakesPanel,
  renderSamplePanel, renderTaxa
});
})();
