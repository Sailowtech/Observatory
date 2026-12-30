// Outils communs : écriture des nombres, des dates et des textes, petits morceaux de page.
(function () {
const {
  loc, L
} = Obs;

// Textes qui dépendent de la langue, remplis par texts() au démarrage et à chaque changement de langue
const TXT = {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '')
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = 'Europe/Zurich';
const fDate = t => new Date(t).toLocaleDateString(loc(),
  { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });
const fMonth = t => new Date(t).toLocaleDateString(loc(), { month: 'short', year: 'numeric', timeZone: TZ });
const fDT = t => new Date(t).toLocaleString(loc(),
  { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ });
const n0 = v => Math.round(v).toLocaleString(loc());
const n1 = v => (+(+v).toFixed(1)).toLocaleString(loc());
const n2 = v => (+(+v).toFixed(2)).toLocaleString(loc());
// petites valeurs (ng/g) : 3 chiffres significatifs
const n2s = v => v >= 10 ? n1(v) : (+(+v).toPrecision(3)).toLocaleString(loc());
const pl = (n, en, fr) => `${n} ${L(en, fr)}${n > 1 ? 's' : ''}`;   // « 3 profiles », « 3 profils »
const key = (lat, lon) => (+lat).toFixed(5) + ',' + (+lon).toFixed(5);
function texts() {
  TXT.KIND = L({ profile: 'Vertical profiles', track: 'Track', fixed: 'Fixed station', sample: 'Samples',
    plankton: 'Plankton' },
    { profile: 'Profils verticaux', track: 'Trajet', fixed: 'Station fixe', sample: 'Échantillons',
      plankton: 'Plancton' });
  TXT.MATRIX = L({ sediment: 'sediment', plankton: 'plankton' }, { sediment: 'sédiments', plankton: 'plancton' });
  TXT.STATUS = L({ validated: 'Validated', pending: 'Pending', rejected: 'Rejected' },
    { validated: 'Validé', pending: 'En attente', rejected: 'Rejeté' });
  TXT.PERIODS = { '24h': [L('24 hours', '24 heures'), 864e5], '7j': [L('7 days', '7 jours'), 7 * 864e5],
    '30j': [L('30 days', '30 jours'), 30 * 864e5], '1an': [L('1 year', '1 an'), 365 * 864e5] };
  TXT.FLAG = L({ 1: 'good', 3: 'doubtful', 4: 'bad' }, { 1: 'bonne', 3: 'douteuse', 4: 'mauvaise' });
  TXT.BUCKET = L({ 3600: 'hourly means', 86400: 'daily means' },
    { 3600: 'moyennes horaires', 86400: 'moyennes journalières' });
  TXT.TABS = [['graphique', L('Chart', 'Graphique')], ['donnees', L('Data', 'Données')],
    ['telecharger', L('Download', 'Télécharger')], ['reproduire', L('Reproduce', 'Reproduire')],
    ['infos', L('Information', 'Informations')]];
}

texts();
const ICON = { ok: '✓', info: 'i', warn: '!', err: '✕' };
const badge = s => `<span class="badge b-${s}">${TXT.STATUS[s]}</span>`;
const checksHTML = C =>
  C.map(c => `<li class="c-${c.level}"><b aria-label="${c.level}">${ICON[c.level]}</b><span>${esc(c.text)}</span></li>`)
  .join('');
function fAgo(t) {
  const s = (Date.now() - Date.parse(t)) / 1000;
  if (s < 90) return L('just now', 'à l’instant');
  if (s < 3600) return L(`${Math.round(s / 60)} min ago`, `il y a ${Math.round(s / 60)} min`);
  if (s < 86400 * 1.5) return L(`${Math.round(s / 3600)} h ago`, `il y a ${Math.round(s / 3600)} h`);
  return L(`${Math.round(s / 86400)} days ago`, `il y a ${Math.round(s / 86400)} jours`);
}

function toast(t) {
  const e = $('#toast'); e.textContent = t; e.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => e.classList.remove('on'), 3000);
}

const fail = (e, where) => { console.error(e); toast(`${where}${L(": ", " : ")}${e.message || e}`); };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
// Description d'une campagne : paragraphes séparés par une ligne vide ; « Titre : texte » donne une partie titrée.
function descParts(t) {
  return String(t || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).map(x => {
    const m = x.match(/^([^:\n]{2,40}?) ?: ([\s\S]+)$/);
    return m && !/[.,;]/.test(m[1])
      ? { title: m[1], body: m[2][0].toUpperCase() + m[2].slice(1) }
      : { title: '', body: x };
  });
}

const descHtml = t => descParts(t)
  .map(p => `<div class="dpart">${p.title
    ? `<h4>${esc(p.title)}</h4>`
    : ''}<p>${esc(p.body).replace(/\n/g, '<br>')}</p></div>`)
  .join('');
const descShort = t => {
  const b = descParts(t)[0]?.body || '';
  return b.length > 180 ? b.slice(0, 177).replace(/\s+\S*$/, '') + '…' : b;
};

const calibLine = c => `<div><span>${L('Calibration', 'Étalonnage')}</span><b>${c.calibration_date
  ? fDate(c.calibration_date + 'T12:00:00Z')
  : L('not given', 'non indiqué')}</b></div>`;

// Fichier CSV proposé au téléchargement
const csvCell = s => /[",\n]/.test(s ?? '') ? `"${String(s).replace(/"/g, '""')}"` : (s ?? '');
function saveCsv(name, lines) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = name + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

Object.assign(Obs, {
  calibLine, csvCell, saveCsv,
  $, key, n0, esc, fail, fDate, fMonth, n1, n2, pl, fDT, descHtml, badge, cap, n2s, fAgo, toast, checksHTML,
  descShort, texts, TXT
});
})();
