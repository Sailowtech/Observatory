// Page Carte : en-tête, filtres, points et étiquettes, sélection.
(function () {
const {
  L, line, point, localName, $, n0, esc, key, n1, n2, S, pub, samplesOf, imagesOf, profilesOf, isLive, SITE_ZOOM, inSpan, stOf, AT_SITE,
  siteOf, zoneAt, LAKE_ZOOM, ZONE_PX, SECTOR_ZOOM, sectorAt, siteById, GROUP_ZOOM, posOf, latestOf,
  posAtSite, camp, permSt, renderPlanktonMap, setMode, newestFirst
} = Obs;

// Compteurs en haut à droite : l'ensemble des données, ou le détail du plancton dans le mode Plancton
function renderHeader() {
  const val = pub(), of = kind => val.filter(c => c.kind === kind), sum = (l, f) => l.reduce((a, c) => a + f(c), 0);
  const plk = of('plankton'), smp = sum(plk, samplesOf), s = n => n > 1 ? 's' : '';
  let kpis;
  if (S.mode === 'plankton') {
    const img = sum(plk, imagesOf), types = new Set(plk.flatMap(c => stOf(c.id)).flatMap(p => p.variables)
      .filter(v => S.cat[v] && S.cat[v].taxon_group !== 'Non identifiés')).size;
    kpis = [[smp, L(`sample${s(smp)}`, `échantillon${s(smp)}`)],
      [types, L(`type${s(types)} of plankton`, `type${s(types)} de plancton`)],
      [img, L(`checked image${s(img)}`, `image${s(img)} vérifiée${s(img)}`)]];
  } else {
    const casts = sum(of('profile'), profilesOf), live = S.perm.filter(isLive).length;
    kpis = [[val.length, L(`campaign${s(val.length)}`, `campagne${s(val.length)}`)],
      [casts, L(`probe profile${s(casts)}`, `profil${s(casts)} de sonde`)],
      [smp, L(`plankton sample${s(smp)}`, `échantillon${s(smp)} de plancton`)],
      [live, L(`active station${s(live)}`, `station${s(live)} active${s(live)}`)]];
  }
  $('#kpis').innerHTML = kpis.filter(([n], i) => n || !i)          // un compteur à zéro n'apprend rien
    .map(([n, t]) => `<div class="kpi"><b>${n0(n)}</b><span>${t}</span></div>`).join('');
}

// ---- carte
function renderCampSelect() {
  const f = $('#f-camp'), cur = f.value;
  f.innerHTML = `<option value="all">${L('Overview', 'Vue d’ensemble')}</option>`
    + pub().filter(c => S.mode === 'all' || c.kind === S.mode)
      .sort(newestFirst)
    .map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  f.value = [...f.options].some(o => o.value === cur) ? cur : 'all';
}

function renderSpanSelect() {
  const f = $('#f-span'); if (!f) return;
  const years = [...new Set(S.stations.map(p => (p.t_start || '').slice(0, 4)).filter(Boolean))].sort().reverse();
  f.innerHTML = `<option value="all">${L('All time',
    'Toute la période')}</option><option value="12m">${L('Last 12 months',
      '12 derniers mois')}</option>${years.map(y => `<option value="${y}">${y}</option>`).join('')}`;
  f.value = [...f.options].some(o => o.value === S.span) ? S.span : 'all';
  S.span = f.value;
}

// La liste « Campagne » ne cache rien : elle sert à aller voir une campagne (zoom + sélection).
function visible() {
  if (S.mode === 'plankton') return pub().filter(c => c.kind === 'plankton');
  const k = { profile: $('#k-profile').checked, track: $('#k-track').checked, fixed: $('#k-fixed').checked,
    sample: $('#k-sample').checked, plankton: $('#k-plankton').checked };
  return pub().filter(c => k[c.kind]);
}

function renderMap(fit) {
  if (S.mode === 'plankton') return renderPlanktonMap(fit);
  S.map.setRings([]);
  const vis = visible(), points = [], lines = [], coords = [];
  const wide = S.map.zoom() < SITE_ZOOM, bySite = new Map();
  for (const c of vis) {
    // route du bateau (trace GPS simplifiée), une ligne par étape, sous les mesures
    for (const l of c.route || [])
      if (inSpan(l.t_start))
        lines.push(line(l.coords, { cid: c.id, kind: 'route', approx: !!l.approx, sel: S.sel?.cid === c.id }));
    const st = stOf(c.id).filter(s => inSpan(s.t_start));
    st.forEach(s => coords.push([s.lon, s.lat]));
    if (c.kind === 'track' && st.length > 1) {
      lines.push(line(st.slice().sort((a, b) => a.t_start < b.t_start ? -1 : 1).map(s => [s.lon, s.lat]),
        { cid: c.id, kind: 'track', sel: S.sel?.cid === c.id }));
    } else st.forEach(s => {
      const site = AT_SITE.has(c.kind) && siteOf(s.lat, s.lon);
      if (site) { if (!bySite.has(site.id)) bySite.set(site.id, []); bySite.get(site.id).push(s); }
      points.push(point(s.lon, s.lat, { cid: c.id, kind: c.kind, lat: s.lat, lon: s.lon, site: site
        ? site.id
        : null }));
    });
  }
  // Vue très large : quand les mesures d'une zone (le Léman…) se tassent à l'écran, elles n'ont plus qu'une
  // étiquette, posée au milieu des mesures (donc sur l'eau). Une zone étendue (l'Atlantique d'une expédition) reste
  // en points.
  const byZone = new Map();
  if (S.map.zoom() < SITE_ZOOM) {
    const add = (z, lon, lat, item) => {
      if (!byZone.has(z)) byZone.set(z, { items: [], ll: [] });
      const g = byZone.get(z);
      g.items.push(item);
      g.ll.push([lat, lon]);
    };
    for (const p of points) {
      const [lon, lat] = p.geometry.coordinates, z = zoneAt(lon, lat);
      if (z) add(z, lon, lat, p);
    }
    for (const l of lines.filter(l => l.properties.kind === 'track'))
      for (const [lon, lat] of l.geometry.coordinates) {
        const z = zoneAt(lon, lat);
        if (z) { add(z, lon, lat, l); break; }
      }
    for (const [z, g] of byZone) {
      g.lat = g.ll.reduce((a, p) => a + p[0], 0) / g.ll.length;
      g.lon = g.ll.reduce((a, p) => a + p[1], 0) / g.ll.length;
      if (S.sectors.some(s => s.zone === z)) {
        if (g.items.length < 2 || S.map.zoom() >= LAKE_ZOOM) byZone.delete(z);
        continue;
      }
      const px = g.ll.map(([a, o]) => S.map.px(a, o)), xs = px.map(p => p[0]), ys = px.map(p => p[1]);
      if (g.items.length < 2 || Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > ZONE_PX)
        byZone.delete(z);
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
  S.map.setData({ points: points.filter(p => !hidden.has(p) && !grouped.has(p.properties.site)),
    lines: lines.filter(l => !hidden.has(l)) });
  // La sélection (un point, un trajet) est rangée dans une étiquette : c'est l'étiquette qui passe en orange, pas
  // d'anneau.
  const isSel = f => S.sel?.cid && f.properties.cid === S.sel.cid
    && (f.properties.kind === 'track' || key(f.properties.lat, f.properties.lon) === key(S.sel.lat, S.sel.lon));
  const selPt = S.sel?.cid ? points.find(isSel) : null;
  const selSite = S.sel?.kind === 'site' && siteById(S.sel.id);   // un lieu choisi, rangé dans l'étiquette de sa zone
  const zoneOn = selSite ? (byZone.has(zoneAt(selSite.lon, selSite.lat)) ? zoneAt(selSite.lon, selSite.lat) : undefined)
    : [...byZone].find(([, g]) => g.items.some(isSel))?.[0];
  const sectorOn = zoneOn
    ? undefined
    : selSite
    ? sectorAt(selSite.lon, selSite.lat)
    : [...bySector].find(([, g]) => g.items.some(isSel))?.[0];
  // lieu déjà rangé dans une étiquette plus large
  const inLabel = s => byZone.has(zoneAt(s.lon, s.lat)) || bySector.has(sectorAt(s.lon, s.lat));
  const siteOn = !zoneOn && !bySector.has(sectorOn) && selPt && grouped.has(selPt.properties.site)
    ? selPt.properties.site
    : null;
  // Étiquettes des zones, au point choisi dans zones.json (milieu du lac) ou au milieu des mesures.
  const at = (def, g) => def?.label
    ? { lat: def.label[1], lon: def.label[0], centred: true }
    : { lat: g.lat, lon: g.lon };
  let zoneLabels = [...byZone]
    .map(([z, g]) => ({ id: 'zone:' + z, zone: z, name: localName(z), ...at(S.zones.find(x => x.name === z), g),
      grouped: true, count: g.items.length, hot: z === zoneOn }));
  // Vue la plus large : les lacs d'un même groupe n'ont plus qu'une étiquette, posée sur celui qui a le plus de mesures
  if (S.map.zoom() < GROUP_ZOOM) {
    const groupOf = l => S.zones.find(z => z.name === l.zone)?.group;
    for (const name of new Set(zoneLabels.map(groupOf).filter(Boolean))) {
      const l = zoneLabels.filter(x => groupOf(x) === name);
      if (l.length < 2) continue;
      const main = l.reduce((a, b) => b.count > a.count ? b : a);
      zoneLabels = [...zoneLabels.filter(x => !l.includes(x)),
        { ...main, id: 'group:' + name, zone: null, zones: l.map(x => x.zone), name: localName(name),
          count: l.reduce((a, x) => a + x.count, 0), hot: l.some(x => x.hot) }];
    }
  }
  S.map.setSites([
    ...zoneLabels,
    ...[...bySector]
      .map(([k, g]) => ({ id: 'sector:' + k, sector: k, name: localName(k), ...at(S.sectors.find(x => x.name === k), g),
        grouped: true, count: g.items.length, hot: k === sectorOn })),
    ...[...bySite].filter(([id]) => !inLabel(siteById(id))).map(([id, l]) => {
      const s = siteById(id);
      return { ...s, grouped: grouped.has(id), count: l.length, labelDy: S.map.pxOf(s.lat, s.lon, s.radius_m),
        hot: id === siteOn };
    })
  ]);
  const showSt = $('#k-fixed').checked;
  const st = showSt ? S.perm.map(s => ({ s, p: posOf(s) })).filter(x => x.p) : [];
  st.forEach(x => coords.push([x.p[1], x.p[0]]));
  S.map.setStations(st.map(({ s, p }) => {
    const v = ['air_temperature', 'temperature', 'co2'].map(n => latestOf(s.id).find(m => m.variable === n))
      .find(Boolean);
    return { sid: s.id, name: s.name, lat: p[0], lon: p[1], live: isLive(s),
      label: v ? `${n1(v.value)} ${S.cat[v.variable]?.unit || ''}` : '' };
  }));
  S.map.select(S.sel);
  if (!(S.sel?.kind === 'track' && vis.some(c => c.id === S.sel.cid))) {
    S.map.values([]);
    legend(S.sel?.kind === 'station' ? { station: true } : undefined);
  }
  if (fit) S.map.fit(coords);
}

function legend(range) {
  const el = S.view === 'fiche' ? $('#flegend') : $('#legend');
  if (!el) return;
  el.innerHTML = range?.station
    ? `<span>${L('Line: valid measurements. Orange dots: doubtful. Red crosses: bad, set aside.',
      'Courbe : mesures valables. Points orange : douteuses. Croix rouges : mauvaises, écartées.')}</span>`
    : range
    ? `<span>${esc(range.label)}</span><span>${n2(range.min)}</span><span class="grad" aria-hidden="true"></span><span>${n2(range.max)} ${esc(range.unit)}</span>`
    : `<span>${L('Click a point to see its measurements.', 'Cliquez sur un point pour voir ses mesures.')}</span>`;
}

// Change le profil affiché depuis la barre au-dessus du graphique (et le suit sur la carte)
function pickProfile(k) {
  const p = (S.profiles || []).find(x => x.k === k); if (!p || !S.sel) return;
  S.sel = { ...S.sel, lat: p.lat, lon: p.lon, cast: k };
  (S.view === 'fiche' ? S.fmap : S.map)?.select(S.sel);
  Obs.renderPanel();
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
    if (S.view !== 'fiche' && site) {
      if (S.map.zoom() < SITE_ZOOM + 1) S.map.fit(l.length ? l.map(p => [p.lon, p.lat]) : [[site.lon, site.lat]]);
    }
  }
  if (S.mode === 'plankton' && s && s.kind !== 'plankton') setMode('all');
  S.sel = s;
  if ($('#f-camp'))
    $('#f-camp').value = s?.cid && [...$('#f-camp').options].some(o => o.value === s.cid) ? s.cid : 'all';
  renderMap(false);
  Obs.renderPanel();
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
  // on va voir ses points, les autres restent affichés
  S.map.fit(pos ? [[pos.lon, pos.lat]] : st.map(s => [s.lon, s.lat]));
  Obs.renderPanel();
}

function openStation(sid) {
  const st = permSt(sid), p = st && posOf(st);
  if (!st) return;
  if (S.mode === 'plankton') setMode('all');
  $('#f-camp').value = 'all'; $('#k-fixed').checked = true;
  S.sel = { sid, kind: 'station', lat: p?.[0] ?? null, lon: p?.[1] ?? null };
  location.hash = 'carte';
  renderMap(false); Obs.renderPanel();
}

Object.assign(Obs, {
  renderCampSelect, select, openCampaign, legend, renderHeader, renderMap, renderSpanSelect, visible,
  pickProfile, openStation
});
})();
