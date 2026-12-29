// Langue du site : anglais par défaut, français au choix (bouton EN / FR de l'en-tête, mémorisé dans le navigateur).
//
// Dans les scripts : L('English text', 'Texte français') renvoie le texte de la langue choisie.
// Dans index.html :
//   * un élément par langue, l'autre est caché par le CSS : <span data-l="en">Map</span><span data-l="fr">Carte</span>
//   * pour une <option> ou un attribut : data-fr="Carte", data-fr-placeholder="…", data-fr-aria-label="…"
//     (le texte anglais est celui de l'élément, gardé de côté au premier changement).
// Les données elles-mêmes (noms et descriptions des campagnes, des lieux) restent dans la langue de leur auteur.
window.Obs = window.Obs || {};
(function () {
  const KEY = 'obs-lang';
  let lang = 'en';
  try { lang = localStorage.getItem(KEY) === 'fr' ? 'fr' : 'en'; } catch { /* stockage bloqué (fichier local…) */ }
  const subs = [];

  const L = (en, fr) => lang === 'fr' ? fr : en;
  const loc = () => lang === 'fr' ? 'fr-CH' : 'en-GB';

  // Grandeurs du catalogue (variables.json, écrit en français) : nom anglais
  const VAR_EN = {
    temperature: 'Water temperature', oxygen: 'Dissolved oxygen', conductivity: 'Conductivity', salinity: 'Salinity',
    tds: 'Total dissolved solids (TDS)', chlorophyll: 'Chlorophyll a', co2: 'CO2', air_temperature: 'Air temperature',
    wind_speed: 'Wind', air_pressure: 'Pressure', humidity: 'Humidity',
    synurales: 'Synurales (other)', dinoflagellate_other: 'Other dinoflagellates', zooplankton: 'Zooplankton'
  };
  // Zones connues (zones.json) : nom affiché en anglais
  const ZONE_EN = { 'Léman': 'Lake Geneva', 'Atlantique Nord': 'North Atlantic', 'Lac de Bret': 'Lake Bret',
    'Centre du Léman': 'Central Lake Geneva', 'Suisse': 'Switzerland' };
  const zoneName = z => lang === 'en' ? ZONE_EN[z] || z : z;

  // Met le libellé de chaque grandeur dans la langue choisie (le libellé français d'origine est gardé dans label_fr)
  function catLabels(cat) {
    for (const v of Object.values(cat)) {
      if (v.label_fr == null) v.label_fr = v.label;
      v.label = lang === 'en' ? VAR_EN[v.name] || v.label_fr : v.label_fr;
    }
    return cat;
  }

  const ATTRS = ['placeholder', 'aria-label', 'title', 'content'];
  function apply(root = document) {
    document.documentElement.lang = lang;
    document.documentElement.dataset.lang = lang;
    root.querySelectorAll('[data-fr]').forEach(e => {
      if (e.dataset.en == null) e.dataset.en = e.textContent;
      e.textContent = lang === 'fr' ? e.dataset.fr : e.dataset.en;
    });
    for (const a of ATTRS) root.querySelectorAll(`[data-fr-${a}]`).forEach(e => {
      if (!e.hasAttribute('data-en-' + a)) e.setAttribute('data-en-' + a, e.getAttribute(a) || '');
      e.setAttribute(a, e.getAttribute(`data-${lang}-${a}`));
    });
    const b = document.getElementById('lang');
    if (b) {
      b.textContent = lang === 'fr' ? 'EN' : 'FR';
      b.setAttribute('aria-label', lang === 'fr' ? 'Switch to English' : 'Passer en français');
      b.title = b.getAttribute('aria-label');
    }
  }
  function setLang(l) {
    lang = l === 'fr' ? 'fr' : 'en';
    try { localStorage.setItem(KEY, lang); } catch { /* rien à garder */ }
    apply();
    subs.forEach(f => f(lang));
  }

  Object.assign(Obs,
    { L, loc, lang: () => lang, setLang, onLang: f => subs.push(f), applyLang: apply, catLabels, zoneName });
})();
