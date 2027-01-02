// Panneau à droite de la carte (et onglet Graphique d’une fiche) : dernières campagnes, profils, trajets.
(function () {
const {
  L, profileChart, seriesChart, point, esc, descHtml, TXT, fDate, key, badge, fDT, n2, $, n0, S, ficheHash,
  panelEl, permSt, siteById, camp, pub, startOf, posOf, isLive, liveBadge, tilesLine, chartRows, C25, c25Note, castsOf, siteOf,
  profileBins, curMap, renderLakesPanel, renderSamplePanel, legend, calibLine, newestFirst
} = Obs;

// Avertissement sous le graphique quand toutes les valeurs affichées sont marquées douteuses
const doubtNote = label =>
  `<p class="doubt" role="note">${L(`Doubtful values: all ${esc(label.toLowerCase())} measurements of this campaign are flagged as doubtful. The reasons are in the description.`,
  `Valeurs douteuses : toutes les mesures de ${esc(label.toLowerCase())} de cette campagne sont marquées douteuses. Les raisons sont dans la description.`)}</p>`;
// Bas d’un panneau de campagne : boutons (fiche, CSV, citer, signaler) et « À propos ».
// Dans une fiche, tout cela est déjà dans l’en-tête et les autres onglets : un renvoi suffit.
const campButtons = c => `<div class="row"><a class="btn" href="${ficheHash({ kind: 'campaign', id: c.id })}">${L('Full details',
    'Fiche complète')}</a><button data-dl="${esc(c.id)}">${L('Download CSV',
    'Télécharger le CSV')}</button><button data-cite="${esc(c.id)}">${L('Cite',
      'Citer')}</button><button data-report="campaign:${esc(c.id)}">${L('Report a problem',
        'Signaler un problème')}</button></div>`;
const campAbout = c => c.description
  ? `<details class="about" open><summary>${L('About this campaign',
    'À propos de cette campagne')}</summary>${descHtml(c.description)}<p class="note">${L('Licence',
      'Licence')} ${esc(c.license)}.</p></details>`
  : `<p class="note">${L('Licence', 'Licence')} ${esc(c.license)}.</p>`;
const campFoot = (c, extra = '') => `<div class="pb pb-foot">${S.view === 'fiche'
  ? `<p class="note"><a href="${ficheHash({ kind: 'campaign', id: c.id })}/infos">${L('Description, licence and citation',
    'Description, licence et citation')}</a></p>${extra}`
  : campButtons(c) + extra + campAbout(c)}</div>`;
// Les blocs .pb se suivent dans le panneau de la carte ; dans une fiche, ils occupent toute la largeur (style.css)
async function renderPanel() {
  const tok = ++S.panelTok, p = panelEl();
  if (!p) return;
  if (S.sel?.kind === 'station' && permSt(S.sel.sid)) return Obs.renderStationPanel(tok);
  if (S.sel?.kind === 'site' && siteById(S.sel.id)) return Obs.renderSitePanel();
  delete p.dataset.sid;
  const c = S.sel && camp(S.sel.cid);
  if (!c && S.mode === 'plankton' && S.view !== 'fiche') return renderLakesPanel(p, tok);
  if (!c) {
    const latest = pub().slice().sort(newestFirst).slice(0, 6);
    const sts = S.perm.filter(s => posOf(s));
    p.innerHTML = `${sts.length
      ? `<h2>Stations</h2><ul class="latest">${sts.map(s =>
        `<li><button data-station="${esc(s.id)}"><b>${esc(s.name)} ${isLive(s)
        ? liveBadge()
        : ''}</b><span class="note">${tilesLine(s.id)}</span></button></li>`)
        .join('')}</ul>`
      : ''}
      <h2${sts.length ? ' class="gap"' : ''}>${L('Latest campaigns', 'Dernières campagnes')}</h2>
      <ul class="latest">${latest.map(c =>
        `<li><button data-open="${esc(c.id)}"><b>${esc(c.name)}</b><span class="note">${TXT.KIND[c.kind]}, ${startOf(c.id)
        ? fDate(startOf(c.id))
        : ''}, ${esc(c.organization)}</span></button></li>`)
        .join('')
        || `<li>${L('No validated campaign yet.', 'Aucune campagne validée pour l’instant.')}</li>`}</ul>`;
    return;
  }
  if (!S.cache.has(c.id)) p.innerHTML = `<p class="note">${L('Loading measurements…', 'Chargement des mesures…')}</p>`;
  let R;
  try {
    R = await chartRows(c);
  } catch (e) {
    p.innerHTML = `<p>${L('Could not load the measurements: ',
      'Impossible de charger les mesures : ')}${esc(e.message)}</p>`;
    return;
  }
  if (tok !== S.panelTok) return;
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
    let k = keys.includes(S.sel.cast) ? S.sel.cast : keys.find(x => x.startsWith(pk + '|')) || keys[0];
    if (S.sel.auto) {                        // campagne ouverte sans choisir de profil : le premier qui a des mesures valables
      const good = new Set(R.filter(r => +r.quality_flag < 3).map(cast)), p = profs.find(x => good.has(x.k));
      if (p) k = p.k;
      const { lat, lon } = profs.find(x => x.k === k);
      S.sel = { cid: c.id, kind: c.kind, lat, lon, cast: k };
      curMap()?.select(S.sel);
    }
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
    <div class="pb pb-info"><p class="sub">${TXT.KIND[c.kind]}${c.kind === 'profile' && nSt > 1
      ? L(`, profile ${stationIdx + 1} of ${nSt}`, `, profil ${stationIdx + 1} sur ${nSt}`)
      : ''} ${badge(c.status)}</p>
    <div class="meta">
      <div><span>${c.kind === 'profile'
        ? 'Date'
        : L('Period', 'Période')}</span><b>${times.length
          ? fDT(times[0]) + (c.kind === 'profile' ? '' : ' – ' + fDT(times.at(-1)))
          : '–'}</b></div>
      ${c.kind !== 'track'
        ? `<div><span>Position</span><b>${(+f.lat).toFixed(3)} N, ${(+f.lon).toFixed(3)} E</b></div>`
        : ''}
      ${depths.length
        ? `<div><span>${L('Max depth', 'Profondeur max')}</span><b>${n2(Math.max(...depths))} m</b></div>`
        : ''}
      <div><span>Organisation</span><b>${esc(c.organization)}</b></div>
      ${siteOf(f.lat, f.lon)
        ? `<div><span>${L('Monitored site',
          'Lieu suivi')}</span><b><a href="#lieu/${encodeURIComponent(siteOf(f.lat,
            f.lon).id)}">${esc(siteOf(f.lat, f.lon).name)}</a></b></div>`
        : ''}
      <div><span>Instrument</span><b>${esc(c.instrument)}${c.serial_number
        ? ` (${esc(c.serial_number)})`
        : ''}</b></div>
      ${c.route?.length
        ? `<div><span>${L('Boat route',
          'Route du bateau')}</span><b>${L('solid line: GPS track',
            'trait plein : trace GPS')}${c.route.some(l => l.approx)
              ? L('; dotted: rebuilt from the ports of call', ' ; pointillés : reconstruite d’après les escales')
              : ''}</b></div>`
        : ''}
      ${calibLine(c)}
    </div></div>
    <div class="pb pb-chart">
    ${nSt > 1 ? `<div class="pbar" role="group" aria-label="${L('Profile shown', 'Profil affiché')}">
      <button data-pstep="-1" aria-label="${L('Previous profile',
        'Profil précédent')}" ${stationIdx ? '' : 'disabled'}>‹</button>
      <select id="psel" aria-label="${L('Choose the profile',
        'Choisir le profil')}">${profs.map((x, i) => `<option value="${esc(x.k)}"${i === stationIdx
          ? ' selected'
          : ''}>${L(`Profile ${i + 1} of ${nSt}`, `Profil ${i + 1} sur ${nSt}`)} · ${esc(fDT(x.t))}</option>`)
          .join('')}</select>
      <button data-pstep="1" aria-label="${L('Next profile',
        'Profil suivant')}" ${stationIdx < nSt - 1 ? '' : 'disabled'}>›</button>
    </div>` : ''}
    <div class="seg" role="group" aria-label="Variable">${vars.map(v =>
      `<button data-pv="${esc(v)}" aria-pressed="${v === S.pv}">${esc(S.cat[v].label)}</button>`)
      .join('')}</div>
    <div id="pchart" class="chart"></div>
    ${c.kind === 'profile' && nSt > 1 ? `<div class="seg" role="group" aria-label="${L('Scale of the chart', 'Échelle du graphique')}">
      <button data-wide="" aria-pressed="${!S.wideChart}">${L('This profile', 'Ce profil')}</button><button data-wide="1" aria-pressed="${S.wideChart}">${
        L('All profiles', 'Tous les profils')}</button></div>` : ''}
    <p class="insight" id="insight"></p>
    <p class="note caption" id="pcap"></p></div>
    ${campFoot(c)}`;

  const sel = here.filter(r => r.variable === S.pv);
  const vals = sel.map(r => +r.value);
  const el = $('#pchart'), ins = $('#insight');
  if (c.kind === 'profile' && sel.some(r => r.depth_m != null)) {
    const groups = new Map(), cast = castsOf(R);
    R.filter(r => r.variable === S.pv && r.depth_m != null).forEach(r => {
      const k = cast(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r);
    });
    const zmax = Math.max(...R.filter(r => r.depth_m != null).map(r => +r.depth_m));
    const step = zmax <= 3 ? .2 : zmax <= 15 ? .5 : zmax <= 120 ? 1 : 5;
    const mainK = cast(f);
    let doubtful = false;
    const profiles = [...groups].map(([k, g], i) => {
      const b = profileBins(g, step); if (b.doubtful && k === mainK) doubtful = true;
      return { name: `Station ${i + 1}`, x: b.v, y: b.z, main: k === mainK, doubtful: b.doubtful };
    }).filter(t => t.main || !t.doubtful);   // un autre profil tout entier douteux écraserait l'échelle
    profileChart(el, profiles, `${V.label} (${V.unit})`, V.unit, S.wideChart || nSt < 2);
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
      ? L(`Thermocline around ${n0(best.z)} m: the water goes from ${n2(m[0].value)} °C at the surface to ${n2(m.at(-1).value)} °C at the bottom.`,
        `Thermocline vers ${n0(best.z)} m : l’eau passe de ${n2(m[0].value)} °C en surface à ${n2(m.at(-1).value)} °C au fond.`)
      : L(`${V.label}: ${n2(m[0].value)} ${V.unit} at ${n2(m[0].depth_m)} m, ${n2(m.at(-1).value)} ${V.unit} at ${n2(m.at(-1).depth_m)} m.${S.pv === 'temperature'
        ? ' No marked thermocline.'
        : ''}`,
          `${V.label} : ${n2(m[0].value)} ${V.unit} à ${n2(m[0].depth_m)} m, ${n2(m.at(-1).value)} ${V.unit} à ${n2(m.at(-1).depth_m)} m.${S.pv === 'temperature'
            ? ' Pas de thermocline marquée.'
            : ''}`);
    if (doubtful) el.insertAdjacentHTML('afterend', doubtNote(V.label));
    $('#pcap').textContent = L(`${nSt > 1
      ? `In orange, this profile; in grey, ${nSt === 2 ? 'the other one' : `the ${nSt - 1} others`}${S.wideChart ? '' : ', where they fit the scale'}. `
      : ''}Median per ${n2(step)} m layer, surface layer left out${doubtful ? '' : ', doubtful measurements excluded'}.`,
      `${nSt > 1 ? `En orange, ce profil ; en gris, ${nSt === 2
        ? 'l’autre'
        : `les ${nSt - 1} autres`}${S.wideChart ? '' : ', s’ils tiennent dans l’échelle'}. ` : ''}Médiane par tranche de ${n2(step)} m, sans celle de la surface${doubtful
        ? ''
        : ', mesures douteuses exclues'}.`)
      + (vars.includes(C25.name) && S.pv.startsWith('conductivity') ? c25Note(S.pv) : '');
  } else {
    const s = sel.slice().sort((a, b) => a.time < b.time ? -1 : 1);
    seriesChart(el, [{ name: V.label, x: s.map(r => r.time), y: s.map(r => r.value) }], `${V.label} (${V.unit})`,
      V.unit);
    if (s.length && s.every(r => +r.quality_flag >= 3)) el.insertAdjacentHTML('afterend', doubtNote(V.label));
    const mean = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    ins.textContent = vals.length
      ? L(`${V.label}: mean ${n2(mean)} ${V.unit}, from ${n2(Math.min(...vals))} to ${n2(Math.max(...vals))} ${V.unit} (${n0(vals.length)} measurements).`,
        `${V.label} : moyenne ${n2(mean)} ${V.unit}, de ${n2(Math.min(...vals))} à ${n2(Math.max(...vals))} ${V.unit} (${n0(vals.length)} mesures).`)
      : L('No measurement for this variable.', 'Aucune mesure pour cette variable.');
  }
  if (c.kind === 'track') {
    const lo = Math.min(...vals), hi = Math.max(...vals);
    curMap().values(sel.map(r => point(+r.lon, +r.lat,
      { cid: c.id, kind: 'track', t: hi > lo ? (r.value - lo) / (hi - lo) : .5 })));
    legend({ label: V.label, min: lo, max: hi, unit: V.unit });
  }
}

Object.assign(Obs, {
  renderPanel, campFoot
});
})();
