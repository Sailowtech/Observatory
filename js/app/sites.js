// Lieux suivis : panneau et page d’un lieu.
(function () {
const {
  L, createMap, CONFIG, point, esc, pl, TXT, fDate, $, n2, n0, fDT, n1, siteById, S, siteVisits, panelEl,
  ptsTxt, ficheHash, rows, chartRows, C25, c25Note, siteOf, distM, castsOf, profileBins, fewChecked, sortingList, FEW_WHY,
  composition, openCampaign, setTitle
} = Obs;

function renderSitePanel() {
  const s = siteById(S.sel.id), v = siteVisits(s.id), n = v.reduce((a, x) => a + x.pos.length, 0);
  panelEl().innerHTML = `<h2>${esc(s.name)}</h2>
    <p>${L('Monitored site', 'Lieu suivi')} · ${ptsTxt(n)} · ${pl(v.length, 'outing', 'sortie')}</p>
    ${s.description ? `<p class="note">${esc(s.description)}</p>` : ''}
    <h3 class="h4">${L('Outings here', 'Sorties ici')}</h3>
    <p class="note">${L('Pick an outing to see its measurements.', 'Choisissez une sortie pour voir ses mesures.')}</p>
    <ul class="visits">${v.map(x =>
      `<li><button data-openat="${esc(x.c.id)}|${x.pos[0].lat}|${x.pos[0].lon}" title="${L('See the measurements of this outing',
      'Voir les mesures de cette sortie')}"><span><b>${esc(x.c.name)}</b><span class="note">${TXT.KIND[x.c.kind]} · ${fDate(x.t)} · ${ptsTxt(x.pos.length)}</span></span><span class="go">${x.c.kind === 'profile'
        ? L('See the profiles ›', 'Voir les profils ›')
        : L('See the samples ›', 'Voir les échantillons ›')}</span></button></li>`)
      .join('')
      || `<li class="note">${L('No measurements here yet.', 'Aucune mesure ici pour l’instant.')}</li>`}</ul>
    <div class="row"><a class="btn" href="#lieu/${encodeURIComponent(s.id)}">${L('Everything measured here',
      'Tout ce qui a été mesuré ici')}</a></div>`;
}

async function renderSitePage() {
  const id = decodeURIComponent(location.hash.slice(1).split('/')[1] || ''), s = siteById(id), root = $('#v-lieu');
  if (!s) {
    S.siteKey = null;
    setTitle();
    root.innerHTML = `<p class="crumb"><a href="#carte">${L('Map',
      'Carte')}</a> / ${L('Site', 'Lieu')}</p><h2>${L('Site not found', 'Lieu introuvable')}</h2>`;
    return;
  }
  const v = siteVisits(id), all = v.flatMap(x => x.pos.map(p => ({ ...p, c: x.c })));
  if (S.siteKey !== id) {
    S.siteKey = id;
    const t0 = all.reduce((a, p) => !a || p.t_start < a ? p.t_start : a, null),
      t1 = all.reduce((a, p) => !a || p.t_start > a ? p.t_start : a, null);
    root.innerHTML = `<p class="crumb"><a href="#carte">${L('Map', 'Carte')}</a> / ${L('Site', 'Lieu')}</p>
      <div class="fhead"><h2>${esc(s.name)}</h2><p>${L('Monitored site',
        'Lieu suivi')} · ${ptsTxt(all.length)} · ${pl(v.length, 'outing',
          'sortie')}${t0
            ? ` · ${fDate(t0) === fDate(t1)
              ? fDate(t0)
              : L(`from ${fDate(t0)} to ${fDate(t1)}`, `du ${fDate(t0)} au ${fDate(t1)}`)}`
            : ''}</p></div>
      ${s.description ? `<p class="lead">${esc(s.description)}</p>` : ''}
      <div class="mapgrid"><div><div id="lmap" class="map small"></div><p class="note">${L(`Centre ${n2(s.lat)} N, ${n2(s.lon)} E · radius ${n0(s.radius_m)} m: any measurement taken inside this circle belongs to the site.`,
        `Centre ${n2(s.lat)} N, ${n2(s.lon)} E · rayon ${n0(s.radius_m)} m : toute mesure faite dans ce cercle est rattachée au lieu.`)}</p></div>
        <aside class="panel">
        ${v.some(x => x.c.kind === 'profile') || !v.some(x => x.c.kind === 'plankton')
          ? `<h3 class="h4">${L('Profiles over time',
            'Profils au fil du temps')}</h3><div class="seg" role="group" aria-label="Variable" id="lvars"></div><div id="lchart" class="chart"></div><p class="note caption" id="lcap"></p>`
          : ''}
        ${v.some(x => x.c.kind === 'plankton')
          ? `<h3 class="h4">${L('Plankton composition',
            'Composition du plancton')}</h3><div id="lfew" class="few" hidden></div><div id="lcomp" class="chart"></div><p class="note caption">${L('Share of each taxon among the organisms checked by a person, sample by sample, from oldest to most recent. In brackets: organisms counted.',
              'Part de chaque taxon parmi les organismes vérifiés par une personne, échantillon par échantillon, du plus ancien au plus récent. Entre parenthèses : organismes comptés.')}</p>`
          : ''}</aside></div>
      <h3>${L('All measurements', 'Toutes les mesures')}</h3>
      <div class="scroll"><table><thead><tr><th>${L('Start',
        'Début')}</th><th>${L('Campaign',
          'Campagne')}</th><th>Type</th><th>${L('Max depth', 'Profondeur max')}</th><th></th></tr></thead><tbody>
      ${all.sort((a, b) => a.t_start < b.t_start ? 1 : -1)
        .map(p => `<tr><td>${fDT(p.t_start)}</td><td>${esc(p.c.name)}</td><td>${TXT.KIND[p.c.kind]}</td><td>${p.max_depth != null
          ? n1(p.max_depth) + ' m'
          : '–'}</td>
        <td><div class="row"><button data-openat="${esc(p.c.id)}|${p.lat}|${p.lon}">${L('Map',
          'Carte')}</button><a class="btn" href="${ficheHash({ kind: 'campaign', id: p.c.id })}">${L('Details',
            'Fiche')}</a></div></td></tr>`)
          .join('')}</tbody></table></div>`;
    setTitle(s.name);
    S.lmap = createMap($('#lmap'), CONFIG, x => { if (x.cid) openCampaign(x.cid, x); });
    S.lmap.setData({ points: all.flatMap(p => Obs.markersOf(p.c, p).map(m => point(p.lon, p.lat, m))),
      lines: [] });
    S.lmap.setSites([{ ...s, grouped: false, count: all.length, labelDy: 0 }]);
    S.lmap.fit([[s.lon, s.lat], ...all.map(p => [p.lon, p.lat])]);
    S.lmap.setSites([{ ...s, grouped: false, count: all.length, labelDy: S.lmap.pxOf(s.lat, s.lon, s.radius_m) }]);
  }
  await Promise.all([renderSiteChart(s, v), renderSitePlankton(s, v)]);
}

// Plancton du lieu : une barre par échantillon, toutes sorties confondues
async function renderSitePlankton(s, v) {
  const el = $('#lcomp'); if (!el) return;
  const list = (await Promise.all(v.filter(x => x.c.kind === 'plankton').map(async ({ c }) => {
    const R = await rows(c.id);
    return (c.samples || []).filter(x => siteOf(x.lat, x.lon)?.id === s.id)
      .map(x => ({ t: x.time_utc, id: x.id, few: fewChecked(x), sample: x,
        name: `${x.id} (${n0(x.organisms_validated)})`,
        vals: Object.fromEntries(R.filter(r => r.instrument_id === x.id).map(r => [r.variable, +r.value])) }));
  }))).flat().sort((a, b) => a.t < b.t ? -1 : 1);
  if (!el.isConnected) return;
  const few = list.filter(x => x.few), w = $('#lfew');
  const warn = sortingList(list.map(x => x.sample));
  if (few.length)
    warn.unshift(`<b>${L('Few images checked',
      'Peu d’images vérifiées')}</b> ${few.length === list.length && few.length > 1
        ? L('in all these samples', 'dans tous ces échantillons')
        : L('in ', 'dans ') + few.map(x => esc(x.id)).join(', ')}. ${FEW_WHY()}`);
  w.hidden = !warn.length;
  w.innerHTML = warn.join('<br>');
  composition(el, list);
}

async function renderSiteChart(s, v) {
  const el = $('#lchart'); if (!el) return;
  // mesures de chaque sortie faites dans le cercle du lieu, découpées en profils
  const R = (await Promise.all(v.filter(x => x.c.kind === 'profile').map(x => chartRows(x.c)))).flat()
    .filter(r => r.depth_m != null && r.quality_flag !== 4 && distM(+r.lat, +r.lon, s.lat, s.lon) <= s.radius_m);
  if (!el.isConnected) return;                   // page quittée pendant le chargement
  const vars = [...new Set(R.map(r => r.variable))].filter(x => S.cat[x]);
  if (!vars.length) {
    el.innerHTML = `<p class="note">${L('No profile at this site yet.', 'Pas encore de profil à ce lieu.')}</p>`;
    $('#lvars').innerHTML = '';
    return;
  }
  if (!vars.includes(S.lv)) S.lv = vars.includes('temperature') ? 'temperature' : vars[0];
  $('#lvars').innerHTML = vars.map(x =>
    `<button data-lv="${esc(x)}" aria-pressed="${x === S.lv}">${esc(S.cat[x].label)}</button>`)
    .join('');
  const V = S.cat[S.lv], sel = R.filter(r => r.variable === S.lv), cast = castsOf(sel);
  const zmax = Math.max(...sel.map(r => +r.depth_m)), step = zmax <= 15 ? .5 : zmax <= 120 ? 1 : 5;
  const groups = new Map();
  for (const r of sel) { const k = cast(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const all = [...groups.values()].map(g => {
    const b = profileBins(g, step), t = g.reduce((a, r) => !a || r.time < a ? r.time : a, null);
    return { name: fDT(t), t, x: b.v, y: b.z, doubtful: b.doubtful };
  }).filter(x => x.x.length).sort((a, b) => a.t < b.t ? -1 : 1);
  const good = all.filter(x => !x.doubtful), traces = good.length ? good : all;   // un profil tout entier douteux écraserait l'échelle
  Obs.timeProfilesChart(el, traces, `${V.label} (${V.unit})`, V.unit);
  $('#lcap').textContent = L(`${pl(traces.length, 'profile',
    'profile')}, from oldest (light) to most recent (dark). Median per ${n2(step)} m layer${traces.some(x => x.doubtful)
      ? '; some profiles only have doubtful measurements'
      : ', doubtful measurements excluded'}.`,
    `${pl(traces.length, 'profil',
      'profil')}, du plus ancien (clair) au plus récent (foncé). Médiane par tranche de ${n2(step)} m${traces.some(x =>
        x.doubtful)
        ? ' ; certains profils n’ont que des mesures douteuses'
        : ', mesures douteuses exclues'}.`)
    + (vars.includes(C25.name) && S.lv.startsWith('conductivity') ? c25Note(S.lv) : '');
}

Object.assign(Obs, {
  renderSitePanel, renderSitePage, renderSiteChart
});
})();
