// Page Contribuer : formulaires des mesures et du plancton, vérifiés ici puis envoyés à GitHub.
(function () {
const {
  repoUrl, L, readTable, runChecks, issueUrl, zoneOf, $, esc, fAgo, checksHTML, n0, S
} = Obs;

const FIELDS = ['f-name', 'f-org', 'f-instr', 'f-instr-name', 'f-serial', 'f-calib', 'f-lic', 'f-desc', 'f-lat',
  'f-lon', 'f-depth', 'f-csv'];
// Pour l'instant, ce formulaire ne prend que des profils CTD : seules les grandeurs de l'eau sont acceptées.
// Pour rouvrir aux trajets et aux stations : remettre un choix du type ici, et toutes les grandeurs dans ctdVars.
const KIND = 'profile';
const ctdVars = () => Object.fromEntries(Object.entries(S.cat).filter(([, v]) => v.medium === 'water'));
// Instrument choisi dans la liste, ou nom écrit à la main (« Autre instrument… »)
const otherInstr = () => $('#f-instr').value === 'other';
const meta = () => ({
  name: $('#f-name').value.trim(), organization: $('#f-org').value.trim(), kind: KIND,
  instrument: (otherInstr() ? $('#f-instr-name') : $('#f-instr')).value.trim(), serial_number: $('#f-serial').value.trim() || null,
  calibration_date: $('#f-calib').value || null, license: $('#f-lic').value,
    description: $('#f-desc').value.trim() || null
});

// Choix proposés : settings.json du dépôt de données
function fillChoices(settings) {
  for (const id of ['#f-lic', '#p-lic'])
    $(id).innerHTML = settings.licenses.map(l => `<option>${esc(l)}</option>`).join('');
  $('#p-proj').defaultValue = settings.ecotaxa_project;
}
function renderContrib() { recompute(); loadPick(); renderPending(); }
async function renderPending() {
  const el = $('#pending'),
    all = `<p class="note"><a href="${repoUrl()}/pulls">${L('All pull requests on GitHub',
      'Toutes les demandes d’ajout sur GitHub')}</a></p>`;
  try {
    const P = await S.be.pending();
    el.innerHTML = (P.length
      ? `<ul>${P.map(p => `<li><a href="${esc(p.url)}">${esc(p.title)}</a> <span class="note">${L('submitted',
        'proposée')} ${p.by ? `${L('by', 'par')} @${esc(p.by)}, ` : ''}${fAgo(p.created_at)}</span></li>`)
        .join('')}</ul>`
      : `<p class="note">${L('No contribution pending.', 'Aucune contribution en attente.')}</p>`)
      + all;
  } catch { el.innerHTML = all; }
}

function recompute() {
  $('#instrbox').hidden = !otherInstr();
  const f = S.file, ko = f && n0(f.size / 1024);
  $('#filenote').textContent = f ? L(`${f.name} loaded (${ko} kB).`, `${f.name} chargé (${ko} ko).`) : '';
  const m = meta();
  if (!S.text.trim() && !m.name) {
    S.table = null; S.checks = [];
    $('#checks').innerHTML = `<li class="c-info"><b>i</b><span>${L('Fill in the form and add a file: the checks appear here.',
      'Remplissez le formulaire et ajoutez un fichier : les vérifications s’affichent ici.')}</span></li>`;
    $('#preview').innerHTML = ''; $('#send').disabled = true; $('#sendnote').textContent = '';
    return;
  }
  S.table = S.text.trim()
    ? readTable(S.text, { lat: $('#f-lat').value, lon: $('#f-lon').value, depth: $('#f-depth').value })
    : null;
  S.checks = runChecks(S.table, m, ctdVars(), S.zones);
  $('#checks').innerHTML = checksHTML(S.checks);
  const R = S.table?.rows || [];
  $('#preview').innerHTML = R.length
    ? `<table><thead><tr><th>time_utc</th><th>lat</th><th>lon</th><th>depth_m</th><th>variable</th><th>value</th><th>unit</th></tr></thead><tbody>
    ${R.slice(0, 5)
      .map(r => `<tr><td>${isNaN(r.time)
        ? '?'
        : esc(new Date(r.time).toISOString().replace('.000',
          ''))}</td><td>${esc(r.lat)}</td><td>${esc(r.lon)}</td><td>${esc(r.depth ?? '')}</td><td>${esc(r.variable)}</td><td>${esc(r.value)}</td><td>${esc(r.unit)}</td></tr>`)
      .join('')}
    </tbody></table><p class="note">${L(`Preview after conversion: first 5 measurements out of ${n0(R.length)}.`,
      `Aperçu après conversion : 5 premières mesures sur ${n0(R.length)}.`)}</p>`
      : '';
  const errs = S.checks.filter(c => c.level === 'err').length;
  $('#send').disabled = !!errs || !R.length;
  $('#sendnote').textContent = errs
    ? L(`${errs} error${errs > 1 ? 's' : ''} to fix before sending.`,
      `${errs} erreur${errs > 1 ? 's' : ''} à corriger avant l’envoi.`)
    : S.checks.some(c => c.level === 'warn')
    ? L('The validator will see the warnings.', 'Les avertissements seront visibles par le validateur.')
    : '';
}

function clearForm() {
  FIELDS.forEach(id => { if (id !== 'f-lic') $('#' + id).value = ''; });
  $('#f-file').value = ''; S.text = ''; S.file = null;
  $('#howto').hidden = true;
  recompute();
}

// Ouvre le formulaire GitHub déjà rempli. Le fichier y va directement s'il est petit ;
// sinon on explique comment le joindre. Le robot du dépôt de données refait les vérifications.
async function send() {
  const m = meta();
  const f = { title: `[Contribution] ${m.name}`, nom: m.name, organisation: m.organization,
    type: 'profils',
    instrument: m.instrument, serie: m.serial_number, etalonnage: m.calibration_date, licence: m.license,
      description: m.description,
    lat: $('#f-lat').value.trim(), lon: $('#f-lon').value.trim(), profondeur: $('#f-depth').value.trim() };
  let url = issueUrl('contribution.yml', f), how;
  const full = issueUrl('contribution.yml', { ...f, donnees: '```csv\n' + S.text.trim() + '\n```' });
  // le formulaire GitHub est en français : on cite le nom de son champ tel quel
  if (full.length <= 7500) {
    url = full;
    how = L('The file is already in the form: check it, then click <b>Create</b>.',
      'Le fichier est déjà dans le formulaire : vérifiez, puis cliquez sur <b>Create</b>.');
  }
  else if (S.file)
    how = L(`Drag your file <b>${esc(S.file.name)}</b> into the “Fichier de mesures” field, then click <b>Create</b>.`,
      `Glissez votre fichier <b>${esc(S.file.name)}</b> dans le champ « Fichier de mesures », puis cliquez sur <b>Create</b>.`);
  else {
    try {
      await navigator.clipboard.writeText(S.text);
      how = L('The content is copied: paste it (Ctrl+V) into the “Fichier de mesures” field, then click <b>Create</b>.',
        'Le contenu est copié : collez-le (Ctrl+V) dans le champ « Fichier de mesures », puis cliquez sur <b>Create</b>.');
    }
    catch {
      how = L('Copy your content into the “Fichier de mesures” field, then click <b>Create</b>.',
        'Copiez votre contenu dans le champ « Fichier de mesures », puis cliquez sur <b>Create</b>.');
    }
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

// ---- contribuer : plancton (EcoTaxa)
// Lit les échantillons directement sur l'API publique d'EcoTaxa (CORS ouvert), puis ouvre le
// formulaire GitHub plancton.yml déjà rempli. Le robot du dépôt de données (tools/import/plankton.py)
// refait la lecture, compte les organismes et vérifie les classes.
const ECOTAXA = 'https://ecotaxa.obs-vlfr.fr/';
const PFIELDS = ['p-name', 'p-org', 'p-label', 'p-lic', 'p-desc'];
const pmeta = () => ({
  name: $('#p-name').value.trim(), organization: $('#p-org').value.trim(),
    project: $('#p-proj').value.replace(/\D/g, ''),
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

const ecoShort = (name, pats, label) => {
  const r = ecoMatch(name, pats);
  return !r ? name : label ? `${label} ${r}` : r;
};

async function eco(path, body) {
  const r = await fetch(ECOTAXA + 'api/' + path,
    body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw Object.assign(new Error(`EcoTaxa ${r.status}`), { status: r.status });
  return r.json();
}

const ecoProject = p => {
  S.eco ??= new Map();
  if (!S.eco.has(p))
    S.eco.set(p, Promise.all([eco(`projects/${p}`), eco(`samples/search?project_ids=${p}&id_pattern=`)])
    .then(async ([pr, samples]) => {
      const stats = {};
      for (let i = 0; i < samples.length; i += 100)
        for (const x of await eco('sample_set/taxo_stats?sample_ids='
          + samples.slice(i, i + 100).map(s => s.sampleid).join(',')))
          stats[x.sample_id] = x;
      return { title: pr.title, samples, stats };
    })
    .catch(e => { S.eco.delete(p); throw e; }));
  return S.eco.get(p);
};

// Échantillons déjà publiés (toutes les campagnes de plancton de ce projet)
const ecoPublished = p => new Set(S.camps.filter(c => c.kind === 'plankton' && +(c.ecotaxa?.project) === +p)
  .flatMap(c => (c.samples || []).map(x => x.ecotaxa_sample)));
// Une sortie = les échantillons qui ont le même début de nom (Kilian sample 1_1, 2_1… -> « Kilian sample »)
const ecoStem = n => n.replace(/\d+([_-]\d+)*$/, '').replace(/(^|[_\s-])[A-Z]$/, '$1') || n;
let pickSeq = 0;
async function loadPick() {
  const seq = ++pickSeq, sel = $('#p-pick'), keep = sel.value, p = $('#p-proj').value.replace(/\D/g, '');
  const opt = (v, t, dis) => `<option value="${esc(v)}"${dis ? ' disabled' : ''}>${esc(t)}</option>`;
  S.pgroups = new Map();
  if (!p) {
    sel.innerHTML = opt('', L('Enter the EcoTaxa project number first', 'Entrez d’abord le numéro du projet EcoTaxa'));
    return pcheck();
  }
  sel.innerHTML = opt('', L('Reading EcoTaxa…', 'Lecture d’EcoTaxa…'));
  let P;
  try {
    P = await ecoProject(p);
  } catch {
    if (seq === pickSeq) {
      sel.innerHTML = opt('', L('Project unreadable on EcoTaxa', 'Projet illisible sur EcoTaxa'));
      pcheck();
    }
    return;
  }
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
  sel.innerHTML = opt('',
    groups.length
      ? L('— Choose the samples of the outing —', '— Choisissez les échantillons de la sortie —')
      : L('All the samples of this project are already on the Observatory',
        'Tous les échantillons de ce projet sont déjà sur l’Observatory'))
    + groups.map(([k, g]) => opt(k,
      `${g.names.length === 1
        ? g.names[0]
        : k.trim() + '…'}  ·  ${g.names.length === 1
          ? L('1 sample', '1 échantillon')
          : L(`${g.names.length} samples`, `${g.names.length} échantillons`)}${g.checked
            ? (g.checked < g.names.length
              ? L(`, ${g.checked} with checked images`, `, ${g.checked} avec images vérifiées`)
              : '')
            : L(' · no checked image yet', ' · aucune image vérifiée')}`,
      !g.checked))
      .join('');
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
    $('#p-sendnote').textContent = errs
      ? L(`${errs} error${errs > 1 ? 's' : ''} to fix before sending.`,
        `${errs} erreur${errs > 1 ? 's' : ''} à corriger avant l’envoi.`)
      : '';
  };
  if (!m.name && !m.patterns.length && !m.description) {
    $('#p-checks').innerHTML = `<li class="c-info"><b>i</b><span>${L('Fill in the form: the samples are read on EcoTaxa and checked here.',
      'Remplissez le formulaire : les échantillons sont lus sur EcoTaxa et vérifiés ici.')}</span></li>`;
    $('#p-preview').innerHTML = ''; $('#p-send').disabled = true; $('#p-sendnote').textContent = ''; return;
  }
  if (!m.name) add('err', L('Outing name missing.', 'Nom de la sortie manquant.'));
  if (!m.organization) add('err', L('Organisation missing.', 'Organisation manquante.'));
  if (!m.description)
    add('err', L('Description missing: place, boat, net, who was there.',
      'Description manquante : lieu, bateau, filet, qui était là.'));
  if (!m.project)
    add('err', L('EcoTaxa project number missing (the number in the project’s address).',
      'Numéro du projet EcoTaxa manquant (le nombre dans l’adresse du projet).'));
  if (!m.patterns.length)
    add('err', L('Choose the samples of the outing in the list.',
      'Choisissez les échantillons de la sortie dans la liste.'));
  if (m.patterns.some(p => p === '*'))
    add('err', L('“*” alone would take the whole project: give the start of the names, e.g. Lake_Bret_*.',
      '« * » seul prendrait tout le projet : donnez le début des noms, par exemple Lake_Bret_*.'));
  if (!m.project || !m.patterns.length || m.patterns.includes('*')) return show();
  $('#p-checks').innerHTML = checksHTML([...C, { level: 'info', text: L('Reading EcoTaxa…', 'Lecture d’EcoTaxa…') }]);
  let P;
  try { P = await ecoProject(m.project); }
  catch (e) {
    add('err', e.status
      ? L(`EcoTaxa project no. ${m.project} cannot be read without an account (error ${e.status}): it must be visible to all visitors.`,
        `Projet EcoTaxa n° ${m.project} illisible sans compte (erreur ${e.status}) : il doit être visible par tous les visiteurs.`)
      : L('EcoTaxa does not answer: check your connection, or try again later.',
        'EcoTaxa ne répond pas : vérifiez la connexion, ou réessayez plus tard.'));
    return show();
  }
  const found = P.samples.filter(s => ecoMatch(s.orig_id, m.patterns) != null)
    .sort((a, b) => a.orig_id.localeCompare(b.orig_id, undefined, { numeric: true }));
  if (!found.length) {
    add('err', L(`No sample of the project “${P.title}” matches these names.`,
      `Aucun échantillon du projet « ${P.title} » ne correspond à ces noms.`));
    return show();
  }
  const taken = found.flatMap(s => S.camps.filter(c => c.kind === 'plankton' && +(c.ecotaxa?.project) === +m.project
    && (c.samples || []).some(x => x.ecotaxa_sample === s.orig_id))
    .map(c => `${s.orig_id} (${c.name})`));
  if (taken.length) add('err', L(`Already published: ${taken.join(', ')}.`, `Déjà publiés : ${taken.join(', ')}.`));
  const stats = P.stats, first = {};
  try {
    await Promise.all(found.filter(s => stats[s.sampleid]?.nb_validated).map(async s => {
      const r = await eco(`object_set/${m.project}/query?window_start=0&window_size=1&fields=obj.objdate,obj.objtime`,
        { statusfilter: 'V', samples: String(s.sampleid) });
      if (r.details?.[0]) first[s.sampleid] = `${r.details[0][0]} ${(r.details[0][1] || '').slice(0, 5)}`;
    }));
  } catch {
    add('err', L('EcoTaxa does not answer: try again later.', 'EcoTaxa ne répond pas : réessayez plus tard.'));
    return show();
  }
  if (seq !== pSeq) return;
  const val = found.filter(s => stats[s.sampleid]?.nb_validated),
    none = found.filter(s => !stats[s.sampleid]?.nb_validated);
  const tot = s => {
    const x = stats[s.sampleid] || {};
    return (x.nb_validated || 0) + (x.nb_predicted || 0) + (x.nb_dubious || 0) + (x.nb_unclassified || 0);
  };
  if (val.length)
    add('ok', L(`${val.length} sample${val.length > 1
      ? 's'
      : ''} with images checked by a person, on the EcoTaxa project “${P.title}”.`,
      `${val.length} échantillon${val.length > 1
        ? 's'
        : ''} avec des images vérifiées par une personne, sur le projet EcoTaxa « ${P.title} ».`));
  else add('err',
    L('No image checked by a person yet in these samples: validate some on EcoTaxa first.',
      'Aucune image vérifiée par une personne dans ces échantillons : validez-en d’abord sur EcoTaxa.'));
  if (none.length && val.length)
    add('info', L(`Without any checked image, left aside for now: ${none.map(s => s.orig_id)
      .join(', ')}. They will be added automatically once images are checked.`,
      `Sans image vérifiée, laissés de côté pour l’instant : ${none.map(s => s.orig_id)
        .join(', ')}. Ils seront ajoutés tout seuls quand des images seront vérifiées.`));
  const nopos = val.filter(s => s.latitude == null || s.longitude == null),
    out = val.filter(s => s.latitude != null && s.longitude != null && !zoneOf(s.longitude, s.latitude, S.zones));
  if (nopos.length)
    add('err', L(`No position on EcoTaxa for: ${nopos.map(s => s.orig_id).join(', ')}.`,
      `Pas de position sur EcoTaxa pour : ${nopos.map(s => s.orig_id).join(', ')}.`));
  if (out.length)
    add('warn', L(`Outside the known areas (typo?): ${out.map(s => `${s.orig_id} (${s.latitude}, ${s.longitude})`)
      .join(', ')}. The validator will check.`,
      `Hors des zones connues (faute de frappe ?) : ${out.map(s => `${s.orig_id} (${s.latitude}, ${s.longitude})`)
        .join(', ')}. Le validateur vérifiera.`));
  add('info', L('The bot then counts the organisms (bubbles, detritus and blurred images left out) and checks the classes.',
    'Le robot compte ensuite les organismes (bulles, détritus et images floues écartés) et vérifie les classes.'));
  const pct = s => tot(s) ? `${n0(100 * (stats[s.sampleid]?.nb_validated || 0) / tot(s))} %` : '–';
  show(`<table><thead><tr><th>${L('Sample',
    'Échantillon')}</th><th>${L('On EcoTaxa',
      'Sur EcoTaxa')}</th><th>${L('First image (local time)',
        'Première image (heure locale)')}</th><th>${L('Position',
          'Position')}</th><th>${L('Images', 'Images')}</th><th>${L('Checked', 'Vérifiées')}</th></tr></thead><tbody>
    ${found.map(s => `<tr${stats[s.sampleid]?.nb_validated
      ? ''
      : ' class="mute"'}><td>${esc(ecoShort(s.orig_id, m.patterns,
        m.label))}</td><td><code>${esc(s.orig_id)}</code></td><td>${esc(first[s.sampleid] || '–')}</td>
      <td>${s.latitude != null
        ? `<a href="https://www.openstreetmap.org/?mlat=${+s.latitude}&mlon=${+s.longitude}#map=13/${+s.latitude}/${+s.longitude}" target="_blank" rel="noopener">${(+s.latitude).toFixed(4)}, ${(+s.longitude).toFixed(4)}</a>`
        : '–'}</td>
      <td>${n0(tot(s))}</td><td>${pct(s)}</td></tr>`).join('')}
    </tbody></table><p class="note"><a href="${ECOTAXA}prj/${+m.project}" target="_blank" rel="noopener">${L('Open the project on EcoTaxa',
      'Ouvrir le projet sur EcoTaxa')}</a></p>`);
}

function pclear() {
  PFIELDS.forEach(id => { if (id !== 'p-lic') $('#' + id).value = ''; });
  $('#p-proj').value = $('#p-proj').defaultValue; $('#p-pick').value = '';
  $('#p-howto').hidden = true; loadPick();
}

function psend() {
  const m = pmeta();
  const url = issueUrl('plancton.yml',
    { title: `[Plancton] ${m.name}`, nom: m.name, organisation: m.organization, projet: m.project,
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

Object.assign(Obs, {
  fillChoices, showCtab, renderContrib, ctdVars, FIELDS, recompute, clearForm, send, PFIELDS, pcheckSoon, pcheck, loadPick, pclear,
  psend
});
})();
