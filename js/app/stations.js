// Stations en continu : panneau d’une station, page Stations, mise à l’écart d’une période, téléchargement.
(function () {
const {
  L, stationChart, repoUrl, TXT, esc, fAgo, n1, n0, $, n2, fDT, fDate, toast, fail, panelEl, permSt, S, varsOf,
  latestOf, isLive, lastTime, posOf, liveBadge, ficheHash, tilesLine
} = Obs;

const flagN = (f, n) => TXT.FLAG[f] + (n > 1 ? L('', 's') : '');
// Mesures brutes tant qu'il y en a moins de 2500 sur la période, sinon moyennes horaires, puis journalières
const bucketFor = (st, ms) => [0, 3600, 86400].find(b => ms / 1000 / Math.max(b, st.interval_s) <= 2500) ?? 86400;

async function renderStationPanel(tok) {
  const p = panelEl(), st = permSt(S.sel.sid), vars = varsOf(st);
  if (!vars.includes(S.sv)) S.sv = vars.find(v => latestOf(st.id).some(m => m.variable === v)) || vars[0];
  const V = S.cat[S.sv] || { label: '', unit: '' }, live = isLive(st), last = lastTime(st.id), pos = posOf(st);
  const [plabel, span] = TXT.PERIODS[S.period], t1 = new Date(Date.now() + 6e4).toISOString(),
    t0 = new Date(Date.now() - span).toISOString();
  const bucket = bucketFor(st, span);
  if (p.dataset.sid !== st.id) p.innerHTML = `<p class="note">${L('Loading…', 'Chargement…')}</p>`;
  p.dataset.sid = st.id;
  let R = [];
  try {
    if (S.sv) R = await S.be.series(st.id, S.sv, t0, t1, bucket);
  } catch (e) {
    p.innerHTML = `<p>${L('Could not load the series: ', 'Impossible de charger la série : ')}${esc(e.message)}</p>`;
    return;
  }
  if (tok !== S.panelTok) return;

  const tiles = latestOf(st.id).filter(m => S.cat[m.variable])
    .sort((a, b) => vars.indexOf(a.variable) - vars.indexOf(b.variable));
  p.innerHTML = `<h2>${esc(st.name)}</h2>
    <p>${st.kind === 'mobile'
      ? L('Mobile station', 'Station mobile')
      : L('Continuous station', 'Station en continu')} ${live
        ? liveBadge()
        : `<span class="badge b-rejected">${last
          ? L('Silent', 'Silencieuse')
          : L('No measurements yet', 'Pas encore de mesures')}</span>`}
    ${last ? `<span class="note">${L('last measurement', 'dernière mesure')} ${fAgo(last)}</span>` : ''}</p>
    ${tiles.length
      ? `<div class="tiles" role="group" aria-label="Variable">${tiles.map(m =>
        `<button data-sv="${esc(m.variable)}" aria-pressed="${m.variable === S.sv}"><span>${esc(S.cat[m.variable].label)}</span><b>${n1(m.value)} <small>${esc(S.cat[m.variable].unit)}</small></b>${m.quality_flag === 3
        ? `<em>${L('doubtful', 'douteuse')}</em>`
        : ''}</button>`)
        .join('')}</div>`
      : ''}
    ${vars.length
      ? `${tiles.length
        ? ''
        : `<div class="seg" role="group" aria-label="Variable">${vars.map(v =>
          `<button data-sv="${esc(v)}" aria-pressed="${v === S.sv}">${esc(S.cat[v].label)}</button>`)
          .join('')}</div>`}
    <div class="seg" role="group" aria-label="${L('Period',
      'Période')}">${Object.entries(TXT.PERIODS)
        .map(([k, [l]]) => `<button data-period="${k}" aria-pressed="${k === S.period}">${l}</button>`)
        .join('')}</div>
    <div id="pchart" class="chart"></div><p class="insight" id="insight"></p>`
      : `<p class="note">${L('No instrument declared in the station sheet.',
        'Aucun instrument déclaré dans la fiche de la station.')}</p>`}
    <div class="meta">
      ${pos ? `<div><span>Position${st.kind === 'mobile'
        ? L(' (last)', ' (dernière)')
        : ''}</span><b>${(+pos[0]).toFixed(3)} N, ${(+pos[1]).toFixed(3)} E</b></div>` : ''}
      ${st.elevation_m != null
        ? `<div><span>${L('Elevation', 'Altitude')}</span><b>${n0(st.elevation_m)} m</b></div>`
        : ''}
      <div><span>${L('Planned rate',
        'Cadence prévue')}</span><b>${st.interval_s >= 60
          ? L(`every ${n0(st.interval_s / 60)} min`, `toutes les ${n0(st.interval_s / 60)} min`)
          : L(`every ${st.interval_s} s`, `toutes les ${st.interval_s} s`)}</b></div>
      <div><span>Organisation</span><b>${esc(st.organization)}</b></div>
    </div>
    <h3 class="h4">Instruments</h3>${depsHTML(st, false)}
    ${st.description ? `<p class="note">${esc(st.description)}</p>` : ''}
    <div class="row" style="margin-top:12px">${S.view === 'fiche'
      ? ''
      : `<a class="btn" href="${ficheHash({ kind: 'station', slug: st.slug })}">${L('Full details',
        'Fiche complète')}</a>`}${vars.length
        ? `<button data-sdl="${esc(st.id)}">${L('CSV of the period', 'CSV de la période')}</button>`
        : ''}<button data-scite="${esc(st.id)}">${L('Cite',
          'Citer')}</button><button data-report="station:${esc(st.id)}">${L('Report a problem',
            'Signaler un problème')}</button></div>
    <p class="note">Licence ${esc(st.license)}.</p>
    ${vars.length ? flagFormHTML(st) : ''}`;
  if (!vars.length) return;

  // Série : on coupe la ligne aux trous (plus de 3 intervalles sans mesure)
  const step = Math.max(bucket, st.interval_s) * 1000 * 3, x = [], y = [], lo = [], hi = [], flagged = [], gaps = [];
  let prev = null;
  for (const r of R) {
    const t = Date.parse(r.time);
    if (r.quality_flag >= 3) {
      flagged.push({ x: r.time, y: r.value, flag: r.quality_flag, reason: r.qc_reason });
      continue;
    }
    if (prev && t - prev > step) {
      x.push(new Date(prev + 1000).toISOString());
      y.push(null);
      lo.push(null);
      hi.push(null);
      gaps.push([prev, t]);
    }
    x.push(r.time); y.push(r.value); lo.push(r.vmin); hi.push(r.vmax); prev = t;
  }
  stationChart($('#pchart'), { x, y, ...(bucket ? { lo, hi } : {}), flagged }, `${V.label} (${V.unit})`, V.unit);
  const vals = y.filter(v => v != null), los = bucket ? lo.filter(v => v != null) : vals,
    his = bucket ? hi.filter(v => v != null) : vals;
  const why = {};
  flagged.forEach(f => { const k = f.flag + '|' + (f.reason || ''); why[k] = (why[k] || 0) + 1; });
  const big = gaps.filter(([a, b]) => b - a >= 36e5);
  const mean = vals.length ? n2(vals.reduce((a, b) => a + b, 0) / vals.length) : '';
  $('#insight').innerHTML = !vals.length
    ? L(`No valid measurement over ${plabel}.`, `Aucune mesure valable sur ${plabel}.`)
    : L(`${esc(V.label)} over ${plabel}${bucket
      ? ` (${TXT.BUCKET[bucket]})`
      : ''}: mean ${mean} ${esc(V.unit)}, from ${n2(Math.min(...los))} to ${n2(Math.max(...his))} ${esc(V.unit)}.`,
        `${esc(V.label)} sur ${plabel}${bucket
          ? ` (${TXT.BUCKET[bucket]})`
          : ''} : moyenne ${mean} ${esc(V.unit)}, de ${n2(Math.min(...los))} à ${n2(Math.max(...his))} ${esc(V.unit)}.`)
      + (Object.keys(why).length
        ? `<span class="qc">${L('Left out of the line: ',
          'Écartées de la courbe : ')}${Object.entries(why)
            .map(([k, n]) => {
              const [f, r] = k.split('|');
              return `${n0(n)} ${flagN(f, n)}${r ? ` (${esc(r)})` : ''}`;
            })
            .join(', ')}.</span>`
        : '')
      + (big.length
        ? `<span class="qc">${L('No valid measurement: ',
          'Sans mesure valable : ')}${big.slice(0, 3)
            .map(([a, b]) => L(`${Math.round((b - a) / 36e5)} h from ${fDT(a)}`,
              `${Math.round((b - a) / 36e5)} h à partir du ${fDT(a)}`))
            .join(' ; ')}${big.length > 3
            ? L(` and ${big.length - 3} other period(s)`, ` et ${big.length - 3} autre(s) période(s)`)
            : ''}.</span>`
        : '')
      + (bucket ? `<span class="qc note">${L('Means only count valid measurements. The “24 hours” period shows every measurement.',
        'Les moyennes ne comptent que les mesures valables. La période « 24 heures » montre chaque mesure.')}</span>`
          : '');
}

// « calibrated on 3 May 2025 » / « étalonné le 3 mai 2025 »
const calTxt = d => d
  ? L('calibrated on ', 'étalonné le ') + fDate(d + 'T12:00:00Z')
  : L('calibrated (date not given)', 'étalonné (date non indiquée)');
function depsHTML(st, admin) {
  if (!st.deployments.length)
    return `<p class="note">${L('No instrument installed.', 'Aucun instrument installé.')}</p>`;
  const ds = st.deployments.slice().sort((a, b) => b.started_at.localeCompare(a.started_at));
  return `<ul class="deps">${ds.map(d => {
    const on = !d.ended_at || Date.parse(d.ended_at) > Date.now();
    return `<li class="${on
      ? 'on'
      : ''}"><b>${esc(d.instrument)}</b>${d.serial_number
        ? ` <span class="note">n° ${esc(d.serial_number)}</span>`
        : ''}
      <span class="note">${on
        ? L('In service since ', 'En service depuis le ') + fDate(d.started_at)
        : L(`From ${fDate(d.started_at)} to ${fDate(d.ended_at)}`,
          `Du ${fDate(d.started_at)} au ${fDate(d.ended_at)}`)}, ${calTxt(d.calibration_date)}${d.height_m != null
          ? L(`, sensor at ${n1(d.height_m)} m`, `, capteur à ${n1(d.height_m)} m`)
          : ''}</span>
      <span class="note">${d.variables.map(v => esc(S.cat[v]?.label || v)).join(', ')}${d.notes
        ? '. ' + esc(d.notes)
        : ''}</span>
      ${admin && on
        ? `<button data-enddep="${esc(d.id)}">${L('Remove the instrument', 'Retirer l’instrument')}</button>`
        : ''}</li>`;
  }).join('')}</ul>`;
}

const localInput = t => {
  const d = new Date(t);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function flagFormHTML(st) {
  return `<details id="flagform" class="flagform"><summary>${L('Set a period aside (validators)',
    'Écarter une période (validateurs)')}</summary>
    <p class="note">${L('For example “sensor under snow”. The period is added to the station’s <code>flags.csv</code> file, through an edit on GitHub reviewed like the others. Measurements flagged bad disappear from the lines and the means, but stay in the downloads with their flag.',
      'Par exemple « capteur sous la neige ». La période s’ajoute au fichier <code>flags.csv</code> de la station, par une modification sur GitHub relue comme les autres. Les mesures marquées mauvaises disparaissent des courbes et des moyennes, mais restent dans les téléchargements avec leur drapeau.')}</p>
    <div class="fields">
      <label>Variable<select id="fl-var"><option value="">${L('All',
        'Toutes')}</option>${varsOf(st)
          .map(v => `<option value="${esc(v)}"${v === S.sv ? ' selected' : ''}>${esc(S.cat[v].label)}</option>`)
          .join('')}</select></label>
      <label>${L('New state',
        'Nouvel état')}<select id="fl-flag"><option value="4">${L('Bad (set aside)',
          'Mauvaises (écarter)')}</option><option value="3">${L('Doubtful',
            'Douteuses')}</option><option value="1">${L('Good (restore)',
              'Bonnes (rétablir)')}</option></select></label>
      <label>${L('From',
        'Du')}<input type="datetime-local" id="fl-t0" value="${localInput(Date.now() - 864e5)}"></label>
      <label>${L('To', 'Au')}<input type="datetime-local" id="fl-t1" value="${localInput(Date.now())}"></label>
      <label class="full">${L('Reason',
        'Raison')}<input type="text" id="fl-why" placeholder="${L('Sensor covered in snow',
          'Capteur couvert de neige')}"></label>
    </div>
    <div class="row" style="margin-top:10px"><button data-zoomrange="1">${L('Use the range shown on the chart',
      'Prendre la zone affichée du graphique')}</button><button class="pri" data-flag="${esc(st.id)}">${L('Prepare on GitHub',
        'Préparer sur GitHub')}</button></div>
    <div id="flagnote"></div>
  </details>`;
}

// Prépare la ligne de flags.csv et ouvre le fichier sur GitHub (modification ou création)
async function applyFlag(sid) {
  const st = permSt(sid), t0 = $('#fl-t0').value, t1 = $('#fl-t1').value;
  if (!t0 || !t1 || t1 <= t0) return toast(L('Choose a valid period', 'Choisissez une période valide'));
  const z = v => new Date(v).toISOString().replace('.000Z', 'Z');
  const line = [z(t0), z(t1), $('#fl-var').value, $('#fl-flag').value,
    $('#fl-why').value.trim().replace(/[",\r\n]+/g, ' ')]
    .join(',');
  const dir = `stations/${encodeURIComponent(st.slug)}`;
  let url, how;
  if (st.has_flags) {
    url = `${repoUrl()}/edit/main/${dir}/flags.csv`;
    try {
      await navigator.clipboard.writeText(line);
      how = L('The line is copied: paste it at the end of the file',
        'La ligne est copiée : collez-la à la fin du fichier');
    } catch { how = L('Copy this line at the end of the file', 'Copiez cette ligne à la fin du fichier'); }
  } else {
    url = `${repoUrl()}/new/main/${dir}?filename=flags.csv&value=${encodeURIComponent('t0,t1,variable,flag,reason\n' + line + '\n')}`;
    how = L('The file is already filled in', 'Le fichier est déjà rempli');
  }
  window.open(url, '_blank', 'noopener');
  $('#flagnote').innerHTML = `<p class="note">${how}${L(', then “Commit changes” and “Propose changes”. Another validator accepts, and the period is set aside at the next publication.',
    ', puis « Commit changes » et « Propose changes ». Un autre validateur accepte, et la période est écartée à la publication suivante.')}</p><pre>${esc(line)}</pre>`;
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
  const st = permSt(sid), span = TXT.PERIODS[S.period][1], t1 = new Date(Date.now() + 6e4).toISOString(),
    t0 = new Date(Date.now() - span).toISOString();
  try {
    const out = ['time_utc,variable,value,unit,quality_flag,qc_reason,instrument,serial_number,calibration_date'];
    const q = s => /[",\n]/.test(s ?? '') ? `"${String(s).replace(/"/g, '""')}"` : (s ?? '');
    for (const v of varsOf(st)) {
      for (const r of await S.be.series(sid, v, t0, t1, 0)) {
        const d = st.deployments.find(d => d.variables.includes(v) && d.started_at <= r.time
          && (!d.ended_at || d.ended_at > r.time));
        out.push([new Date(r.time).toISOString(), v, r.value, S.cat[v].unit, r.quality_flag, q(r.qc_reason),
          q(d?.instrument), q(d?.serial_number), d?.calibration_date || '']
          .join(','));
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `${st.slug}_${S.period}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { fail(e, L('Download failed', 'Téléchargement impossible')); }
}

// ---- page Stations
function renderStationsPage() {
  $('#st-list').innerHTML = S.perm.map(st => `<article class="subcard">
    <div class="sh"><h3>${esc(st.name)}</h3>${isLive(st)
      ? liveBadge()
      : `<span class="badge b-rejected">${lastTime(st.id)
        ? `${L('Silent',
          'Silencieuse')} ${L(`(last measurement ${fAgo(lastTime(st.id))})`,
            `depuis ${fAgo(lastTime(st.id)).replace('il y a ', '')}`)}`
        : L('No measurements yet', 'Pas encore de mesures')}</span>`}</div>
    <p class="note">${st.kind === 'mobile'
      ? L('Mobile station', 'Station mobile')
      : L('Fixed station', 'Station fixe')}, ${esc(st.organization)}</p><p class="note">${tilesLine(st.id)}</p>
    ${st.description ? `<p>${esc(st.description)}</p>` : ''}
    <div class="cols">
      <div><h3 class="h4">Instruments</h3>${depsHTML(st, false)}</div>
      <div><h3 class="h4">${L('Data',
        'Données')}</h3><p class="note">${L('Measurements sent roughly every hour. Each gets a quality flag (out of range, sudden jump, stuck value), and a validator can set a period aside.',
          'Mesures envoyées toutes les heures environ. Chacune reçoit un drapeau qualité (hors plage, saut brutal, valeur bloquée), et un validateur peut écarter une période.')}</p>
        <div class="row" style="margin-top:10px"><a class="btn" href="${ficheHash({ kind: 'station',
          slug: st.slug })}">${L('Details',
          'Fiche')}</a>${posOf(st) && varsOf(st).length
            ? `<button data-station="${esc(st.id)}">${L('On the map', 'Sur la carte')}</button>`
            : ''}<button data-scite="${esc(st.id)}">${L('Cite',
              'Citer')}</button><a class="btn" href="${repoUrl()}/tree/main/stations/${encodeURIComponent(st.slug)}">${L('On GitHub',
                'Sur GitHub')}</a></div></div>
    </div>
  </article>`).join('') || `<p class="note">${L('No station yet.', 'Aucune station pour l’instant.')}</p>`;
}

Object.assign(Obs, {
  renderStationPanel, calTxt, depsHTML, renderStationsPage, downloadStation, applyFlag, zoomRange
});
})();
