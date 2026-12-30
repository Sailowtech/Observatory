// Plancton : couleurs des taxons, composition des échantillons, mode Plancton de la carte, panneau d’un échantillon.
(function () {
const {
  L, localName, $, n0, fail, fDate, fMonth, esc, key, cap, TXT, badge, fDT, n1, n2, n2s, S, pub, rows, zoneAt,
  LAKE_ZOOM, SECTOR_ZOOM, sectorAt, siteOf, inSpan, SITE_ZOOM
} = Obs;

// Échantillon de plancton trop peu trié pour que ses proportions soient fiables
const FEW_SHARE = 0.05, FEW_ORGANISMS = 100;
const fewChecked = s => s.organisms_validated > 0
  && (s.organisms_validated < FEW_ORGANISMS || (s.images_total > 0 && s.images_validated / s.images_total < FEW_SHARE));
// Tri inachevé qui fausse les proportions : texte écrit à la main dans campaign.json (ecotaxa.fixes)
const sortingText = s => s.sorting
  ? `<b>${L('Sorting in progress',
    'Tri en cours')}</b>${L(': ', ' : ')}${esc(L(s.sorting.en || s.sorting.fr, s.sorting.fr || s.sorting.en))}`
  : '';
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
function composition(el, list) {
  const bars = list.map(s => ({ name: s.name, main: s.main, shares: mainShares(s.vals) }));
  Obs.compositionChart(el, bars,
    [...MAIN_TAXA, '_other'].filter(k => bars.some(s => s.shares[k]))
      .map(k => ({ key: k, label: taxonLabel(k), color: taxonColor(k) })));
}

async function loadPlankton() {
  const l = await Promise.all(pub().filter(c => c.kind === 'plankton').map(async c => {
    const R = await rows(c.id);
    return (c.samples || []).map(x => ({ cid: c.id, id: x.id, lat: +x.lat, lon: +x.lon, t: x.time_utc,
      n: x.organisms_validated, mesh: c.net_mesh_um, partial: !!x.sorting || fewChecked(x), zone: zoneAt(+x.lon, +x.lat),
      vals: Object.fromEntries(R.filter(r => r.instrument_id === x.id && r.quality_flag !== 4)
        .map(r => [r.variable, +r.value])) }))
        .filter(x => Object.keys(x.vals).length);
  }));
  return l.flat();
}

function setMode(m) {
  S.mode = m;
  document.querySelectorAll('#f-mode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
  $('#types').hidden = m !== 'all'; $('#taxonbox').hidden = m !== 'plankton';
  Obs.renderCampSelect();
}

const RING_PX = 42;          // deux anneaux plus proches que ça à l'écran n'en font plus qu'un
function ringGroups(list) {
  const z = S.map.zoom(), g = new Map(),
    add = (k, o, s) => { if (!g.has(k)) g.set(k, { ...o, l: [] }); g.get(k).l.push(s); };
  for (const s of list) {
    const sector = z >= LAKE_ZOOM && z < SECTOR_ZOOM && sectorAt(s.lon, s.lat);
    if (sector) add('s:' + sector, { name: sector, def: S.sectors.find(x => x.name === sector) }, s);
    else if (z < SECTOR_ZOOM && s.zone)
      add('z:' + s.zone, { name: s.zone, def: S.zones.find(x => x.name === s.zone) }, s);
    else add(s.cid + s.id, {}, s);
  }
  let out = [...g.values()]
    .map(x => ({ ...x,
      lat: x.def?.label && x.l.length > 1 ? x.def.label[1] : x.l.reduce((a, s) => a + s.lat, 0) / x.l.length,
      lon: x.def?.label && x.l.length > 1 ? x.def.label[0] : x.l.reduce((a, s) => a + s.lon, 0) / x.l.length }));
  // Anneaux qui se toucheraient : réunis, les deux plus proches d'abord
  for (;;) {
    const px = out.map(o => S.map.px(o.lat, o.lon));
    let best = null;
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const d = Math.hypot(px[i][0] - px[j][0], px[i][1] - px[j][1]),
        min = RING_PX + (out[i].l.length > 1 ? 9 : 0) + (out[j].l.length > 1 ? 9 : 0);
      if (d < min && (!best || d < best.d)) best = { i, j, d };
    }
    if (!best) break;
    const a = out[best.i], b = out[best.j], l = [...a.l, ...b.l], n = l.length,
      w = k => (a[k] * a.l.length + b[k] * b.l.length) / n;
    out = [...out.filter(o => o !== a && o !== b), { l, lat: w('lat'), lon: w('lon') }];
  }
  out = out.map(o => {
    if (o.name || o.l.length < 2) return o;
    // nom commun aux échantillons réunis : le lieu, le secteur, le lac, puis le groupe de lacs (« Suisse »)
    for (const f of [s => siteOf(s.lat, s.lon)?.name, s => sectorAt(s.lon, s.lat), s => s.zone,
      s => S.zones.find(x => x.name === s.zone)?.group]) {
      const k = f(o.l[0]); if (k && o.l.every(s => f(s) === k)) return { ...o, name: k };
    }
    return o;
  });
  // un secteur coupé en plusieurs anneaux : son nom ne serait vrai pour aucun, on ne l'écrit pas sur la carte
  return out.map(o => ({ ...o, tag: o.name && out.filter(x => x.name === o.name).length === 1 ? o.name : null }));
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
const meshBubble = l => [...meshesOf(l), ...(noMesh(l) ? ['?'] : [])];
const meshText = l => {
  const m = meshesOf(l);
  return [m.length && L(`${m.length > 1 ? 'nets' : 'net'} ${and(m)} µm`, `${m.length > 1 ? 'filets' : 'filet'} ${and(m)} µm`),
    noMesh(l) && L('net unknown', 'filet inconnu')].filter(Boolean).join(L(' and ', ' et '));
};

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
    const head = many
      ? `${o.name ? localName(o.name) + L(': ', ' : ') : ''}${L(`mean of ${o.l.length} samples`,
        `moyenne de ${o.l.length} échantillons`)}`
      : `${one.id}, ${fDate(one.t)}`;
    const partial = o.l.some(s => s.partial);
    const text = tx
      ? `${taxonLabel(tx)} ${pct(vals[tx] || 0)}`
      : inOrder(sh).map(k => `${taxonLabel(k)} ${pct(sh[k])}`).join(', ');
    const name = many ? (o.tag ? esc(localName(o.tag)) : '') : map.zoom() >= SITE_ZOOM ? esc(one.id) : '';
    return {
      lat: o.lat, lon: o.lon, group: many, count: o.l.length, partial,
      ...(tx ? { size: { share: vals[tx] || 0,
        color: MAIN_TAXA.includes(tx) ? taxonColor(tx) : 'var(--brand)' } }
          : { parts: inOrder(sh).map(k => ({ share: sh[k], color: taxonColor(k) })) }),
      label: tx ? `${name ? name + ' · ' : ''}${pct(vals[tx] || 0)}` : name,
      when: monthBubble(o.l), mesh: `${meshBubble(o.l).join('/')} µm`, mixed: meshBubble(o.l).length > 1,
      title: `${[head, many && monthsOf(o.l), meshText(o.l)].filter(Boolean).join(', ')}. ${text}${partial ? L('. Sorting in progress', '. Tri en cours') : ''}`,
      has: s => o.l.some(x => x.cid === s.cid && (s.cast ? x.id === s.cast : key(x.lat, x.lon) === key(s.lat, s.lon))),
      open: () => {
        const spread = new Set(o.l.map(s => key(s.lat, s.lon))).size > 1;
        if (many && spread && map.zoom() < 16)
          return map.fit(o.l.map(s => [s.lon, s.lat]), Math.min(16, map.zoom() + 1), 16);
        Obs.select({ cid: one.cid, kind: 'plankton', lat: one.lat, lon: one.lon, cast: one.id });
      }
    };
  }));
  map.select(S.sel);
  planktonLegend(list);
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
function planktonLegend(list) {
  const el = $('#legend');
  if (!list.length) {
    el.innerHTML = `<span>${NO_SAMPLE()}</span>`;
    return;
  }
  const seen = new Set(list.flatMap(s => Object.keys(mainShares(s.vals))));
  el.innerHTML = (S.taxon
    ? `<span>${L('Coloured area: share of ', 'Surface colorée : part de ')}<b>${esc(taxonLabel(S.taxon))}</b></span>`
    : [...MAIN_TAXA, '_other'].filter(k => seen.has(k))
      .map(k => `<span class="key"><i style="background:${taxonColor(k)}"></i>${esc(taxonLabel(k))}</span>`)
      .join(''))
    + (list.some(s => s.partial)
      ? `<span class="key"><i class="dash"></i>${L('sorting in progress', 'tri en cours')}</span>`
      : '')
    + `<span class="key bubkey"><i class="bub">${monthBubble(list.slice(0, 1))}</i>${L('month', 'mois')}</span>`
    + `<span class="key bubkey"><i class="bub">${meshesOf(list)[0] || '?'} µm</i>${L('net mesh', 'maille du filet')}${
      noMesh(list) ? L(' (?: unknown)', ' (? : inconnue)') : ''}</span>`
    + `<span class="warnline">${L('A finer net keeps smaller organisms: compare rings with the same mesh and the same season.',
      'Un filet plus fin retient des organismes plus petits : comparez des anneaux de même maille et de même saison.')}</span>`;
}

// Panneau de droite sans sélection : une barre par lac
async function renderLakesPanel(p, tok) {
  if (!S.plk) p.innerHTML = `<p class="note">${L('Loading measurements…', 'Chargement des mesures…')}</p>`;
  let all;
  try { all = S.plk || await loadPlankton(); } catch (e) { p.innerHTML = `<p>${esc(e.message)}</p>`; return; }
  if (tok !== S.panelTok || S.mode !== 'plankton') return;
  const by = new Map();
  for (const s of all.filter(s => inSpan(s.t))) {
    const k = `${s.zone || ''}|${s.cid}`;            // une barre par sortie : même saison et même filet
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(s);
  }
  p.innerHTML = `<h2>${L('Plankton by outing', 'Plancton par sortie')}</h2>
    <p>${L('Click a ring on the map to zoom in, then to open a sample.',
      'Cliquez sur un anneau de la carte pour vous approcher, puis pour ouvrir un échantillon.')}</p>
    ${by.size ? `<div id="zcomp" class="chart"></div>
    <p class="note caption">${L('Mean of the samples of each outing (number in brackets), among the organisms checked by a person. These are shares, not quantities.',
      'Moyenne des échantillons de chaque sortie (nombre entre parenthèses), parmi les organismes vérifiés par une personne. Ce sont des parts, pas des quantités.')}</p>
    <p class="few">${L('<b>To compare with care:</b> the net mesh is written under each bar. A finer net keeps smaller organisms. The seasons and the progress of the sorting differ too.',
      '<b>À comparer avec prudence :</b> la maille du filet est écrite sous chaque barre. Un filet plus fin retient des organismes plus petits. Les saisons et l’avancement du tri diffèrent aussi.')}</p>`
    : `<p class="note">${NO_SAMPLE()}</p>`}`;
  if (by.size)
    composition($('#zcomp'),
      [...by.values()].sort((a, b) => a[0].t < b[0].t ? -1 : 1)
        .map(l => ({ name: [l[0].zone ? localName(l[0].zone) : L('Elsewhere', 'Ailleurs'), monthsOf(l),
          `${meshText(l)} (${l.length})`, ...(2 * l.filter(s => s.partial).length > l.length
            ? [L('sorting in progress', 'tri en cours')] : [])].map(esc).join('<br>'), vals: meanVals(l) })));
}

// Vignettes EcoTaxa : quelques images vérifiées par taxon, servies par EcoTaxa
function gallery(c, s) {
  if (!s.images || !c.ecotaxa?.vault) return '';
  const items = Object.entries(s.images).filter(([v]) => S.cat[v]).flatMap(([v, a]) =>
    a.slice(0, 2).map(im => [v, im]));
  if (!items.length) return '';
  return `<div class="gallery">${items.map(([v, im]) =>
    `<figure><a href="https://ecotaxa.obs-vlfr.fr/prj/${c.ecotaxa.project}?objid=${im.object}" title="${esc(S.cat[v].label)}"><img loading="lazy" src="${esc(c.ecotaxa.vault + im.file)}" alt="${esc(S.cat[v].label)}"></a><figcaption>${esc(S.cat[v].label)}</figcaption></figure>`)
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
  p.innerHTML = `<h2>${esc(c.name)}</h2>
    <p>${L(`${c.matrix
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
        ? `<div><span>Images</span><b>${n0(cur.images_total)}, ${L(`${Math.round(100 * cur.images_validated / cur.images_total)} % checked by a person`,
          `dont ${Math.round(100 * cur.images_validated / cur.images_total)} % vérifiées`)}</b></div>`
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
    </div>` : ''}
    <h3 class="h4">${L('In this sample', 'Dans cet échantillon')}</h3>
    ${img && cur.sorting ? `<p class="few">${sortingText(cur)}</p>` : ''}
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
        : ''}><td>${esc(S.cat[x.v].label)}</td><td>${n2s(x.r.value)} ${esc(S.cat[x.v].unit)}</td><td>${img
          ? esc(grp(x.v))
          : x.r.quality_flag === 3
          ? L('doubtful', 'douteuse')
          : ''}</td></tr>`)
        .join('')}</tbody></table>`
      : `<p class="note">${img
        ? L('No organism checked yet.', 'Aucun organisme vérifié pour l’instant.')
        : L('No compound detected.', 'Aucun composé détecté.')}</p>`}
    ${img ? `<p class="note">${L('Share of each taxon among the organisms whose class was checked by a person.',
      'Part de chaque taxon parmi les organismes dont la classe a été vérifiée par une personne.')}</p>${gallery(c,
        cur)}`
        : ''}
    ${nd.length ? `<p class="note">${img
      ? L(`Not seen among the checked images of ${esc(cur.id)}: `,
        `Pas vus parmi les images vérifiées de ${esc(cur.id)} : `)
      : L(`Not detected in ${esc(cur.id)} (${nd.length}): `,
        `Non détectés dans ${esc(cur.id)} (${nd.length}) : `)}${nd.map(x => esc(S.cat[x.v].label))
        .join(', ')}.</p>`
        : ''}
    ${img ? `<h3 class="h4">${L('Composition of the samples', 'Composition des échantillons')}</h3>
    <div id="pcomp" class="chart"></div>
    <p class="note caption">${L(`Share of the main taxa among the checked organisms; in orange, ${esc(cur.id)}.`,
      `Part des principaux taxons parmi les organismes vérifiés ; en orange, ${esc(cur.id)}.`)}</p>`
      : ''}
    <h3 class="h4">${L('Compare the samples', 'Comparer les échantillons')}</h3>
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
        `Tous les échantillons de la campagne ; en orange, ${esc(cur.id)}. Barres claires : valeurs douteuses. « n.d. » : non détecté.`)}</p>
    ${Obs.campButtons(c)}
    ${img && c.ecotaxa
      ? `<p class="note"><a href="${esc(c.ecotaxa.url)}">${L('All the images on EcoTaxa',
        'Toutes les images sur EcoTaxa')}</a></p>`
      : ''}
    ${Obs.campAbout(c)}`;
  if (img) composition($('#pcomp'),
    list.map(s => ({ name: s.id, main: s === cur,
      vals: Object.fromEntries(analytes.map(v => [v, +val(s.id, v)?.value || 0])) })));
  Obs.samplesChart($('#pchart'),
    list.map(s => {
      const r = val(s.id, S.pv);
      return { name: s.id + (s.site ? ' · ' + s.site : ''), value: r ? +r.value : null, doubtful: r?.quality_flag === 3,
        main: s === cur };
    }),
    `${V.label} (${V.unit})`, V.unit);
}

Object.assign(Obs, {
  renderPlanktonMap, setMode, fewChecked, sortingText, FEW_WHY, composition, renderLakesPanel,
  renderSamplePanel, renderTaxa
});
})();
