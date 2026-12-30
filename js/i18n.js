// Langue du site : anglais par défaut, français au choix (bouton EN / FR de l'en-tête, mémorisé dans le navigateur).
//
// Dans les scripts : L('English text', 'Texte français') renvoie le texte de la langue choisie.
// Dans index.html :
//   * un élément par langue, l'autre est caché par le CSS : <span data-l="en">Map</span><span data-l="fr">Carte</span>
//   * pour une <option> ou un attribut : data-fr="Carte", data-fr-placeholder="…", data-fr-aria-label="…"
//     (le texte anglais est celui de l'élément, gardé de côté au premier changement).
// Les noms des grandeurs, des espèces et des lacs viennent des données, en deux langues (label_en, name_en).
// Le reste des données (noms et descriptions des campagnes, des lieux) restent dans la langue de leur auteur.
window.Obs = window.Obs || {};
(function () {
  const KEY = 'obs-lang';
  let lang = 'en';
  try { lang = localStorage.getItem(KEY) === 'fr' ? 'fr' : 'en'; } catch { /* stockage bloqué (fichier local…) */ }
  const subs = [];

  const L = (en, fr) => lang === 'fr' ? fr : en;
  const loc = () => lang === 'fr' ? 'fr-CH' : 'en-GB';

  // Noms écrits en français dans les données (lacs, secteurs, groupes de lacs et de plancton) : leur nom anglais
  // est à côté, dans le même fichier (name_en, group_en, taxon_group_en)
  const names = new Map();
  function learnNames(list) {
    for (const x of list) for (const k of ['name', 'group', 'taxon_group'])
      if (x[k + '_en']) names.set(x[k], x[k + '_en']);
  }
  const localName = n => lang === 'en' ? names.get(n) || n : n;

  // Met le libellé de chaque grandeur dans la langue choisie (le libellé français d'origine est gardé dans label_fr)
  function catLabels(cat) {
    for (const v of Object.values(cat)) {
      if (v.label_fr == null) v.label_fr = v.label;
      v.label = lang === 'en' ? v.label_en || v.label_fr : v.label_fr;
    }
    return cat;
  }

  const ATTRS = ['placeholder', 'aria-label', 'title', 'content', 'alt'];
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
    { L, loc, lang: () => lang, setLang, onLang: f => subs.push(f), applyLang: apply, catLabels, learnNames,
      localName });
})();
