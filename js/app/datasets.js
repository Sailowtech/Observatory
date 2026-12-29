// Fiches (une adresse par jeu de données), page Campagnes, téléchargement et citation.
(function () {
const {
  L, createMap, CONFIG, line, point, repoUrl, issueUrl, fDate, toast, $, TXT, esc, badge, n0, checksHTML, fDT,
  n2, descHtml, descShort, fail, startOf, permSt, S, camp, isLive, liveBadge, ficheHash, stOf, posOf, rows,
  varsOf, dataBase, ficheUrl, nOf, pub, renderPanel, calTxt, depsHTML
} = Obs;

function parseFiche() {
  const [v, kind, id, tab] = location.hash.slice(1).split('/').map(decodeURIComponent);
  if (v !== 'fiche') return null;
  if (kind === 'station') {
    const st = S.perm.find(s => s.slug === id);
    return st ? { kind: 'station', st, tab } : { missing: true };
  }
  const c = camp(id);
  return c ? { kind: 'campaign', c, tab } : { missing: true };
}

const targetOf = f => f.kind === 'station'
  ? { kind: 'station', id: f.st.id, slug: f.st.slug, name: f.st.name }
  : { kind: 'campaign', id: f.c.id, name: f.c.name };
async function renderFiche() {
  const f = parseFiche(), root = $('#v-fiche');
  if (!f || f.missing) {
    S.ficheKey = null; S.fmap = null; S.sel = null;
    document.title = 'Sailowtech Observatory';
    root.innerHTML = `<p class="crumb"><a href="#carte">${L('Map',
      'Carte')}</a> / ${L('Details',
        'Fiche')}</p><h2>${L('Dataset not found',
          'Fiche introuvable')}</h2><p class="lead">${L('This dataset does not exist, is not validated yet, or has been removed.',
            'Ce jeu de données n’existe pas, n’est pas encore validé, ou a été retiré.')}</p>`;
    return;
  }
  const t = targetOf(f), tab = TXT.TABS.some(([k]) => k === f.tab) ? f.tab : 'graphique';
  const k = t.kind + t.id;
  if (S.ficheKey !== k) {                         // nouvelle fiche : en-tête, onglets, mini-carte
    S.ficheKey = k;
    S.panelTok++;                                 // l'ancien panneau disparaît : son graphique en chargement aussi
    const c = f.c, st = f.st;
    const sub = c ? `${TXT.KIND[c.kind]}, ${esc(c.organization)} ${badge(c.status)}`
      : `${st.kind === 'mobile'
        ? L('Mobile station', 'Station mobile')
        : L('Continuous station', 'Station en continu')}, ${esc(st.organization)} ${isLive(st)
          ? liveBadge()
          : `<span class="badge b-rejected">${L('Silent', 'Silencieuse')}</span>`}`;
    root.innerHTML = `<p class="crumb"><a href="#carte">${L('Map',
      'Carte')}</a> / ${c
        ? `<a href="#campagnes">${L('Campaigns', 'Campagnes')}</a>`
        : '<a href="#stations">Stations</a>'}</p>
      <div class="row between fhead"><div><h2>${esc(t.name)}</h2><p>${sub}</p></div>
        <div class="row"><button data-copylink="1">${L('Copy link',
          'Copier le lien')}</button><button data-report="${t.kind}:${esc(t.id)}">${L('Report a problem',
            'Signaler un problème')}</button></div></div>
      <nav class="tabs" role="tablist" aria-label="${L('Sections',
        'Sections de la fiche')}">${TXT.TABS.map(([k, l]) =>
          `<a role="tab" href="${ficheHash(t)}/${k}" data-tab="${k}">${l}</a>`)
          .join('')}</nav>
      <div id="ft-graphique" class="mapgrid"><div><div id="fmap" class="map small"></div><div class="legend" id="flegend"></div></div><aside class="panel" id="fpanel"></aside></div>
      <div id="ft-other"></div>`;
    S.fmap = createMap($('#fmap'), CONFIG, s => { S.sel = s; S.fmap.select(s); renderPanel(); });
    ficheMapData(f);
    // le profil déjà choisi le reste (changement de langue, nouvelles données, arrivée depuis la carte)
    if (c ? S.sel?.cid !== c.id : S.sel?.sid !== st.id) S.sel = c ? { cid: c.id, kind: c.kind, lat: stOf(c.id)[0]?.lat,
      lon: stOf(c.id)[0]?.lon }
        : { sid: st.id, kind: 'station', lat: posOf(st)?.[0] ?? null, lon: posOf(st)?.[1] ?? null };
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
    o.innerHTML = await ({ donnees: tabData, telecharger: tabDownload, reproduire: tabReproduce,
      infos: tabInfo })[tab](f);
  } catch (e) { o.innerHTML = `<p>${L('Loading failed: ', 'Chargement impossible : ')}${esc(e.message)}</p>`; }
}

function ficheMapData(f) {
  const points = [], lines = [], coords = [];
  if (f.c) {
    const st = stOf(f.c.id);
    st.forEach(s => coords.push([s.lon, s.lat]));
    if (f.c.kind === 'track' && st.length > 1)
      lines.push(line(st.slice().sort((a, b) => a.t_start < b.t_start ? -1 : 1).map(s => [s.lon, s.lat]),
        { cid: f.c.id, kind: 'track' }));
    else st.forEach(s => points.push(point(s.lon, s.lat, { cid: f.c.id, kind: f.c.kind, lat: s.lat, lon: s.lon })));
    S.fmap.setStations([]);
  } else {
    const p = posOf(f.st);
    if (p) coords.push([p[1], p[0]]);
    S.fmap.setStations(p
      ? [{ sid: f.st.id, name: f.st.name, lat: p[0], lon: p[1], live: isLive(f.st), label: '' }]
      : []);
  }
  S.fmap.setData({ points, lines });
  S.fmap.fit(coords);
}

// Données : les premières lignes, telles qu'on les télécharge
async function tabData(f) {
  let R, total, note;
  if (f.c) {
    R = await rows(f.c.id); total = R.length;
    R = R.slice(0, 100)
      .map(r => ({ time: r.time, lat: r.lat, lon: r.lon, depth_m: r.depth_m, variable: r.variable, value: r.value,
        quality_flag: r.quality_flag }));
    note = L(`The first 100 measurements out of ${n0(total)}.`, `Les 100 premières mesures sur ${n0(total)}.`);
  } else {
    const t1 = new Date(Date.now() + 6e4).toISOString(), t0 = new Date(Date.now() - 864e5).toISOString();
    R = (await Promise.all(varsOf(f.st)
      .map(async v => (await S.be.series(f.st.id, v, t0, t1, 0)).map(r => ({ ...r, variable: v })))))
      .flat().sort((a, b) => a.time < b.time ? 1 : -1);
    total = R.length; R = R.slice(0, 100);
    note = L(`The 100 most recent measurements out of ${n0(total)} received in the last 24 hours.`,
      `Les 100 mesures les plus récentes sur ${n0(total)} reçues ces dernières 24 heures.`);
  }
  const cols = f.c
    ? ['time', 'lat', 'lon', 'depth_m', 'variable', 'value', 'quality_flag']
    : ['time', 'variable', 'value', 'quality_flag', 'qc_reason'];
  const cell = (r, k) => k === 'time'
    ? new Date(r.time).toISOString().replace('.000', '')
    : k === 'value'
    ? `${r.value} ${esc(S.cat[r.variable]?.unit || '')}`
    : esc(r[k] ?? '');
  return `<p class="note">${note} ${L('Times in UTC. Quality flag: 1 good, 3 doubtful, 4 bad.',
    'Heures en UTC. Drapeau qualité : 1 bon, 3 douteux, 4 mauvais.')}</p>
    <div class="scroll"><table><thead><tr>${cols.map(k => `<th>${k === 'time' ? 'time_utc' : k}</th>`)
      .join('')}</tr></thead>
    <tbody>${R.map(r => `<tr class="${r.quality_flag >= 3
      ? 'q' + r.quality_flag
      : ''}">${cols.map(k => `<td>${cell(r, k)}</td>`).join('')}</tr>`)
      .join('')}</tbody></table></div>`;
}

function tabDownload(f) {
  const b = dataBase();
  if (f.c) {
    const url = `${b}campaigns/${f.c.id}/data.csv`;
    return `<div class="cols2"><div>
      <h3 class="h4">${L('CSV file',
        'Fichier CSV')}</h3><p>${L('All the measurements of the campaign, in the site’s standard format, with their quality flag.',
          'Toutes les mesures de la campagne, au format standard du site, avec leur drapeau qualité.')}</p>
      <div class="row"><button class="pri" data-dl="${esc(f.c.id)}">${L('Download CSV',
        'Télécharger le CSV')}</button>${f.c.raw_file && S.be.fileUrl('')
          ? `<a class="btn" href="${esc(S.be.fileUrl(`campaigns/${f.c.id}/${f.c.raw_file}`))}">${L('Original file',
            'Fichier d’origine')}</a>`
          : ''}</div>
      <p class="note">Licence ${esc(f.c.license)}${L(': ',
        ' : ')}${f.c.license === 'CC0 1.0'
          ? L('no conditions.', 'aucune condition.')
          : L('free reuse, citing the source (Information tab).',
            'réutilisation libre en citant la source (onglet Informations).')}</p></div>
    <div><h3 class="h4">${L('In code', 'Par programme')}</h3>
      <pre>${esc(url)}</pre>
      <pre>import pandas as pd
df = pd.read_csv("${esc(url)}")
df = df[df.quality_flag == 1]</pre></div></div>`;
  }
  const months = f.st.months?.length ? f.st.months.slice(-2) : [new Date().toISOString().slice(0, 7)];
  return `<div class="cols2"><div>
      <h3 class="h4">${L('CSV file',
        'Fichier CSV')}</h3><p>${L('Raw measurements of every variable, with quality flag, instrument and calibration date.',
          'Mesures brutes de toutes les variables, avec drapeau qualité, instrument et date d’étalonnage.')}</p>
      <div class="seg" role="group" aria-label="${L('Period',
        'Période')}">${Object.entries(TXT.PERIODS)
          .map(([k, [l]]) => `<button data-period="${k}" aria-pressed="${k === S.period}">${l}</button>`)
          .join('')}</div>
      <div class="row" style="margin-top:8px"><button class="pri" data-sdl="${esc(f.st.id)}">${L('Download CSV',
        'Télécharger le CSV')}</button></div>
      <p class="note">Licence ${esc(f.st.license)}.</p></div>
    <div><h3 class="h4">${L('In code', 'Par programme')}</h3>
      <p class="note">${L('One file per month: ',
        'Un fichier par mois : ')}<code>time_utc, variable, value, quality_flag, qc_reason, lat, lon</code>.</p>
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
    const c = f.c,
      repo = Object.entries(CONFIG.INSTRUMENT_CODE || {})
        .find(([k]) => c.instrument.toLowerCase().includes(k.toLowerCase()));
    return `<ol class="steps">
      <li><b>${L('Measurement',
        'Mesure')}</b><span>${esc(c.instrument)}${c.serial_number
          ? `, n° ${esc(c.serial_number)}`
          : ''}${c.kind === 'plankton' ? '' : `, ${calTxt(c.calibration_date)}`}.
        ${repo ? `${L('Instrument code (firmware, interface): ',
          'Code de l’instrument (firmware, interface) : ')}<a href="${esc(repo[1])}">${esc(repo[1].replace('https://',
            ''))}</a>.`
            : ''}</span></li>
      ${c.ecotaxa ? `<li><b>Source</b><span>${L('Images and their classes: EcoTaxa project',
        'Images et leurs classes : projet EcoTaxa')} <a href="${esc(c.ecotaxa.url)}">n° ${+c.ecotaxa.project}</a>${L(', open to all.',
          ', ouvert à tous.')}</span></li>`
          : ''}
      <li><b>${L('File submitted',
        'Fichier déposé')}</b><span>${c.raw_file
          ? (S.be.fileUrl('')
            ? `${L('The original file is kept as is: ',
              'Le fichier d’origine est conservé tel quel : ')}<a href="${esc(S.be.fileUrl(`campaigns/${c.id}/${c.raw_file}`))}">${L('download',
                'télécharger')}</a>.`
            : L('The original file is kept as is (no file in demo mode).',
              'Le fichier d’origine est conservé tel quel (pas de fichier en mode démo).'))
          : ''}
        ${c.submitted_at
          ? `${L('Submitted on',
            'Déposé le')} ${fDate(c.submitted_at)}${c.submitted_by
              ? ` ${L('by', 'par')} @${esc(c.submitted_by)}`
              : ''}${c.issue
                ? `, <a href="${repoUrl()}/issues/${+c.issue}">${L('see the discussion', 'voir la discussion')}</a>`
                : ''}.`
          : ''}</span></li>
      <li><b>${L('Conversion and automatic checks',
        'Conversion et vérifications automatiques')}</b><span>${c.converter
          ? `${L('Converted from the source by',
            'Converti depuis la source par')} <a href="${repoUrl()}/blob/main/${esc(c.converter)}">${esc(c.converter)}</a>${L(', in the data repository. Anyone can run it again and get the same figures:',
              ', dans le dépôt de données. Chacun peut le relancer et retrouver les mêmes chiffres :')} <code>python ${esc(c.converter)}</code>. ${L('The result is checked before publication by',
                'Le résultat est vérifié avant publication par')} <a href="${repoUrl()}/blob/main/tools/verify.mjs">tools/verify.mjs</a>.</span>`
          : `${L('The file is converted to the standard format (one row per measurement) by',
            'Le fichier est converti au format standard (une ligne par mesure) par')}
        ${code ? `<a href="${esc(code)}/blob/main/js/csv.js">js/csv.js</a>` : '<code>js/csv.js</code>'}${L(', then checked: first on the site, then by the data repository’s bot, with the same code. Result (in the language of the submission):',
          ', puis vérifié : d’abord sur le site, puis par le robot du dépôt de données, avec le même code. Résultat :')}</span>
        <ul class="checks">${checksHTML(c.checks || [])
          || `<li class="c-info"><b>i</b><span>${L('No check recorded.',
            'Aucune vérification enregistrée.')}</span></li>`}</ul>`}</li>
      <li><b>${L('Review',
        'Relecture')}</b><span>${L(`Validated${c.published_at
          ? ' on ' + fDate(c.published_at)
          : ''} by a validator from the team (pull request accepted on GitHub).`,
          `Validée${c.published_at
            ? ' le ' + fDate(c.published_at)
            : ''} par un validateur de l’équipe (demande d’ajout acceptée sur GitHub).`)}
        <a href="${repoUrl()}/commits/main/campaigns/${encodeURIComponent(c.id)}">${L('Change history',
          'Historique des modifications')}</a>.</span></li>
    </ol>`;
  }
  const st = f.st, vars = varsOf(st);
  return `<ol class="steps">
    <li><b>${L('Instruments and calibrations',
      'Instruments et étalonnages')}</b><span>${L('Each measurement is linked to the instrument installed at its time.',
        'Chaque mesure est liée à l’instrument installé à son heure.')}</span>${depsHTML(st, false)}</li>
    <li><b>${L('Upload',
      'Envoi')}</b><span>${L(`The station’s device measures every ${st.interval_s >= 60
        ? n0(st.interval_s / 60) + ' min'
        : st.interval_s + ' s'} and sends its raw measurements every hour to the`,
        `L’appareil de la station mesure toutes les ${st.interval_s >= 60
          ? n0(st.interval_s / 60) + ' min'
          : st.interval_s + ' s'} et envoie ses mesures brutes toutes les heures dans le`)} <a href="${repoUrl()}/tree/main/stations/${encodeURIComponent(st.slug)}">${L('data repository',
          'dépôt de données')}</a>, ${L('with',
            'avec')} ${code
              ? `<a href="${esc(code)}/blob/main/tools/station_upload.py">tools/station_upload.py</a>`
              : '<code>tools/station_upload.py</code>'}.</span></li>
    <li><b>${L('Quality control at publication',
      'Contrôle qualité à la publication')}</b><span>${L('Rules applied by',
        'Règles appliquées par')} <a href="${repoUrl()}/blob/main/tools/build.mjs">tools/build.mjs</a> ${L('in the data repository:',
          'du dépôt de données :')}</span>
      <div class="scroll"><table><thead><tr><th>Variable</th><th>${L('Plausible range (otherwise: bad)',
        'Plage plausible (sinon : mauvais)')}</th><th>${L('Largest jump between two measurements (otherwise: doubtful)',
          'Saut maximal entre deux mesures (sinon : douteux)')}</th></tr></thead>
      <tbody>${vars.map(v => {
        const c = S.cat[v];
        return `<tr><td>${esc(c.label)}</td><td>${c.min_value ?? '–'} ${L('to',
          'à')} ${c.max_value ?? '–'} ${esc(c.unit)}</td><td>${c.max_step ?? '–'} ${esc(c.unit)}</td></tr>`;
      })
        .join('')}</tbody></table></div>
      <span class="note">${L('Also: the same value 6 times in a row is flagged doubtful (stuck sensor), except zero wind.',
        'Et : la même valeur 6 fois de suite est marquée douteuse (capteur bloqué), sauf un vent nul.')}</span></li>
    <li><b>${L('Review',
      'Relecture')}</b><span>${L('A validator can flag a whole period as bad (sensor under snow, broken…), in',
        'Un validateur peut marquer une période entière comme mauvaise (capteur sous la neige, en panne…), dans')} <a href="${repoUrl()}/blob/main/stations/${encodeURIComponent(st.slug)}/flags.csv">flags.csv</a>. ${L('Hourly and daily means only count good measurements.',
          'Les moyennes horaires et journalières ne comptent que les mesures bonnes.')}</span></li>
  </ol>`;
}

function tabInfo(f) {
  const t = targetOf(f), url = ficheUrl(t);
  if (f.c) {
    const c = f.c, st = stOf(c.id);
    const t0 = st.reduce((a, s) => !a || s.t_start < a ? s.t_start : a, null),
      t1 = st.reduce((a, s) => !a || s.t_end > a ? s.t_end : a, null);
    const depth = Math.max(0, ...st.map(s => +s.max_depth || 0));
    const vars = [...new Set(st.flatMap(s => s.variables || []))];
    return `<div class="cols2"><div><div class="meta">
        <div><span>Organisation</span><b>${esc(c.organization)}</b></div>
        <div><span>Type</span><b>${TXT.KIND[c.kind]}</b></div>
        <div><span>${L('Period',
          'Période')}</span><b>${t0 ? fDT(t0) + (t1 && t1 !== t0 ? ' – ' + fDT(t1) : '') : '–'}</b></div>
        <div><span>Positions</span><b>${st.length}</b></div>
        ${depth ? `<div><span>${L('Max depth', 'Profondeur max')}</span><b>${n2(depth)} m</b></div>` : ''}
        <div><span>${L('Measurements', 'Mesures')}</span><b>${n0(nOf(c.id))}</b></div>
        <div><span>Instrument</span><b>${esc(c.instrument)}${c.serial_number
          ? ` (${esc(c.serial_number)})`
          : ''}</b></div>
        <div><span>${L('Calibration',
          'Étalonnage')}</span><b>${c.calibration_date
            ? fDate(c.calibration_date + 'T12:00:00Z')
            : L('not given', 'non indiqué')}</b></div>
        <div><span>Licence</span><b>${esc(c.license)}</b></div>
      </div>
      ${c.description ? `<div class="about">${descHtml(c.description)}</div>` : ''}
      ${vars.length
        ? `<p class="note">${L('Quantities: ',
          'Grandeurs : ')}${vars.map(v => esc(S.cat[v]?.label || v)).join(', ')}.</p>`
        : ''}</div>
      <div>${citeBlock(campCite(c, url), url)}</div></div>`;
  }
  const st = f.st, pos = posOf(st);
  return `<div class="cols2"><div><div class="meta">
      <div><span>Organisation</span><b>${esc(st.organization)}</b></div>
      <div><span>Type</span><b>${st.kind === 'mobile'
        ? L('Mobile station', 'Station mobile')
        : L('Fixed station', 'Station fixe')}</b></div>
      ${pos ? `<div><span>Position</span><b>${(+pos[0]).toFixed(4)} N, ${(+pos[1]).toFixed(4)} E</b></div>` : ''}
      ${st.elevation_m != null
        ? `<div><span>${L('Elevation', 'Altitude')}</span><b>${n0(st.elevation_m)} m</b></div>`
        : ''}
      <div><span>${L('In service since',
        'En service depuis')}</span><b>${st.deployments.length
          ? fDate(st.deployments.map(d => d.started_at).sort()[0])
          : '–'}</b></div>
      <div><span>${L('Planned rate',
        'Cadence prévue')}</span><b>${st.interval_s >= 60
          ? `${n0(st.interval_s / 60)} min`
          : `${st.interval_s} s`}</b></div>
      <div><span>Licence</span><b>${esc(st.license)}</b></div>
    </div>${st.description ? `<p>${esc(st.description)}</p>` : ''}
    <p class="note">${L('Quantities: ',
      'Grandeurs : ')}${varsOf(st).map(v => esc(S.cat[v].label)).join(', ')
        || L('none yet', 'aucune pour l’instant')}.</p></div>
    <div>${citeBlock(stCite(st, url), url)}</div></div>`;
}

const citeBlock = (text, url) => `<h3 class="h4">${L('Cite this data',
  'Citer ces données')}</h3><p class="cite">${esc(text)}</p>
  <div class="row"><button data-copytext="${esc(text)}">${L('Copy citation', 'Copier la citation')}</button></div>
  <h3 class="h4">${L('Address of this page',
    'Adresse de cette fiche')}</h3><p><code class="url">${esc(url)}</code></p>`;

// ---- signalements (formulaire GitHub)
const reportUrl = t => issueUrl('signalement.yml',
  { title: `[Signalement] ${t.name}`, cible: t.name, lien: ficheUrl(t) });

// ---- campagnes
function renderCampaigns() {
  const q = $('#q').value.trim().toLowerCase();
  const list = pub()
    .filter(c => [c.name, c.organization, c.instrument, c.description].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (startOf(b.id) || '').localeCompare(startOf(a.id) || ''));
  $('#camps').innerHTML = list.map(c => `<tr>
    <td><b>${esc(c.name)}</b>${c.description
      ? `<br><span class="note">${esc(descShort(c.description))}</span>`
      : ''}</td>
    <td data-l="Type">${TXT.KIND[c.kind]}</td><td data-l="Date">${startOf(c.id)
      ? fDate(startOf(c.id))
      : ''}</td><td data-l="Organisation">${esc(c.organization)}</td><td data-l="Instrument">${esc(c.instrument)}</td><td data-l="${L('Measurements',
        'Mesures')}">${n0(nOf(c.id))}</td>
    <td><div class="row"><a class="btn" href="${ficheHash({ kind: 'campaign', id: c.id })}">${L('Details',
      'Fiche')}</a><button data-open="${esc(c.id)}">${L('Map',
        'Carte')}</button><button data-dl="${esc(c.id)}">CSV</button><button data-cite="${esc(c.id)}">${L('Cite',
          'Citer')}</button></div></td></tr>`)
      .join('')
    || `<tr><td colspan="7">${L('No campaign matches.', 'Aucune campagne ne correspond.')}</td></tr>`;
}

async function download(cid) {
  const c = camp(cid);
  try {
    const R = await rows(cid);
    const q = s => /[",\n]/.test(s ?? '') ? `"${String(s).replace(/"/g, '""')}"` : (s ?? '');
    const out = ['time_utc,lat,lon,depth_m,variable,value,unit,quality_flag,instrument_id'];
    R.forEach(r => out.push([new Date(r.time).toISOString(), r.lat, r.lon, r.depth_m ?? '', r.variable, r.value,
      S.cat[r.variable]?.unit ?? '', r.quality_flag, q(r.instrument_id)]
      .join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = c.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '')
      .toLowerCase()
      + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { fail(e, L('Download failed', 'Téléchargement impossible')); }
}

async function cite(cid) {
  const t = campCite(camp(cid), `${location.origin}${location.pathname}`);
  try {
    await navigator.clipboard.writeText(t);
    toast(L('Citation copied', 'Citation copiée'));
  } catch { prompt('Citation :', t); }
}

// Textes de citation (jeu de données d'une station, d'une campagne)
const stCite = (st, url) =>
  L(`${st.organization} (${new Date().getFullYear()}). ${st.name}, continuous measurements [dataset]. Sailowtech Observatory. Licence ${st.license}. Accessed ${fDate(Date.now())}. ${url}`,
  `${st.organization} (${new Date().getFullYear()}). ${st.name}, mesures en continu [jeu de données]. Sailowtech Observatory. Licence ${st.license}. Consulté le ${fDate(Date.now())}. ${url}`);
const campCite = (c, url) => `${c.organization} (${(startOf(c.id) || c.submitted_at || '').slice(0,
  4)}). ${c.name} [${L('dataset', 'jeu de données')}]. Sailowtech Observatory. Licence ${c.license}. ${url}`;
async function citeStation(sid) {
  const st = permSt(sid);
  const t = stCite(st, `${location.origin}${location.pathname}`);
  try {
    await navigator.clipboard.writeText(t);
    toast(L('Citation copied', 'Citation copiée'));
  } catch { prompt('Citation :', t); }
}

Object.assign(Obs, {
  renderFiche, renderCampaigns, reportUrl, parseFiche, targetOf, citeStation, download, cite
});
})();
