// Étapes du test du site : chaque fonction s'exécute dans la page. Elle rend 'absent' si le jeu de données
// ne permet pas l'étape, ou une liste [[nom, adresse]] de pages à visiter ensuite.
// Aides disponibles dans la page : T.wait(ms) ; T.set(champ, valeur) remplit un champ comme un visiteur ;
// await T.filled(sélecteur, nom) attend que l'endroit soit rempli, et échoue s'il reste vide.
// Pour tester une nouvelle page ou un nouveau bouton : ajouter une ligne ici.
export const STEPS = [
  ['carte, chaque campagne', async () => {
    const f = document.querySelector('#f-camp');
    for (const o of [...f.options].map(o => o.value)) {
      T.set(f, o); await T.wait(400);
      await T.filled('#panel h2', o);
      document.querySelector('#panel [data-pstep="1"]:not(:disabled)')?.click(); await T.wait(200);
      for (const w of ['1', '']) { document.querySelector(`#panel [data-wide="${w}"]`)?.click(); await T.wait(150); }
      [...document.querySelectorAll('#panel [data-pv]')].at(-1)?.click(); await T.wait(200);
      document.querySelector('#panel .c25 summary')?.click();
    }
  }],
  ['carte, périodes et types', async () => {
    const f = document.querySelector('#f-span');
    for (const o of [...f.options].map(o => o.value).concat('all')) {
      T.set(f, o); await T.wait(100);
    }
    document.querySelectorAll('.types input').forEach(e => e.click()); await T.wait(200);
    document.querySelectorAll('.types input').forEach(e => e.click()); await T.wait(200);
  }],
  ['carte, étiquettes et zoom', async () => {
    for (let i = 0; i < 4; i++) { document.querySelector('.sitemark')?.click(); await T.wait(400); }
    for (let i = 0; i < 6; i++) { document.querySelector('.leaflet-control-zoom-out').click(); await T.wait(350); }
  }],
  ['carte, mode plancton', async () => {
    document.querySelector('[data-mode=plankton]').click(); await T.wait(900);
    if (!document.querySelector('.ringmark')) { document.querySelector('[data-mode=all]').click(); await T.wait(200); return 'absent'; }
    const t = document.querySelector('#f-taxon');
    for (const o of [...t.options].map(o => o.value).concat('')) {
      T.set(t, o); await T.wait(60);
    }
    // pourcentage ou concentration : carte, légende et graphique par sortie
    document.querySelector('[data-unit=conc]').click(); await T.wait(300);
    for (const o of [[...t.options].at(-1).value, '']) { T.set(t, o); await T.wait(60); }
    for (let i = 0; i < 5 && !document.querySelector('.ringmark.on'); i++) { document.querySelector('.ringmark').click(); await T.wait(400); }
    await T.filled('#panel #pcomp', 'fiche de l’échantillon');
    document.querySelector('[data-unit=share]').click(); await T.wait(300);
  }],
  ['carte, retour au mode Tout', async () => {
    document.querySelector('[data-mode=all]').click(); await T.wait(400);
  }],
  ['station sur la carte', async () => {
    const f = document.querySelector('#f-camp');
    T.set(f, 'all'); await T.wait(300);
    const b = document.querySelector('#panel [data-station]'); if (!b) return 'absent';
    b.click(); await T.wait(600);
    await T.filled('#panel .js-plotly-plot', 'graphique de la station');
    [...document.querySelectorAll('#panel [data-sv]')].at(-1)?.click(); await T.wait(400);
    for (const p of ['24h', '30j', '1an']) { document.querySelector(`#panel [data-period="${p}"]`)?.click(); await T.wait(400); }
  }],
  ['pages simples', () => ['stations', 'donnees', 'outils', 'apropos'].map(h => [h, h])],
  ['campagnes, recherche', async () => {
    const q = document.querySelector('#q');
    location.hash = 'campagnes'; await T.wait(200);
    T.set(q, 'ctd'); await T.wait(100);
    T.set(q, ''); await T.wait(100);
  }],
  ['contribuer, mesures', async () => {
    location.hash = 'contribuer/mesures'; await T.wait(200);
    T.set('#f-csv', 'time_utc,lat,lon,depth_m,variable,value,unit\n2026-07-14T08:40:00Z,46.488,6.63,1,temperature,99,°C'); await T.wait(100);
    if (!document.querySelector('#send').disabled) throw new Error('un fichier faux est accepté');
    T.set('#f-csv', 'time_utc,lat,lon,depth_m,variable,value,unit\n2026-07-14T08:40:00Z,46.488,6.63,1,temperature,20.1,°C\n2026-07-14T08:40:10Z,46.488,6.63,2,temperature,19.8,°C');
    T.set('#f-name', 'Essai'); T.set('#f-org', 'Test'); T.set('#f-instr', 'other'); T.set('#f-calib', '2026-06-01'); await T.wait(200);
    if (!document.querySelector('#send').disabled) throw new Error('un instrument sans nom est accepté');
    T.set('#f-instr-name', 'CTD'); await T.wait(200);
    if (document.querySelector('#send').disabled) throw new Error('un fichier correct est refusé : ' + document.querySelector('#checks').innerText);
    document.querySelector('#send').click(); await T.wait(200);
    if (!/issues\/new\?template=contribution/.test(window.__opened.at(-1))) throw new Error('le formulaire GitHub ne s’ouvre pas');
    document.querySelector('#clear').click(); await T.wait(100);
  }],
  ['contribuer, plancton', async () => {
    location.hash = 'contribuer/plancton'; await T.wait(1500);
    if (!document.querySelector('#p-proj').value || !document.querySelector('#p-lic').value || !document.querySelector('#f-lic').value)
      throw new Error('projet EcoTaxa ou licences non proposés (settings.json du dépôt de données)');
    T.set('#p-name', 'Essai'); await T.wait(900);
    document.querySelector('#p-clear').click(); await T.wait(1200);
  }],
  ['fiches', async () => {
    location.hash = 'campagnes'; await T.wait(200);
    const camps = [...document.querySelectorAll('a[href^="#fiche/"]')].map(a => a.getAttribute('href').slice(1));
    location.hash = 'stations'; await T.wait(200);
    const all = [...new Set([...camps, ...[...document.querySelectorAll('a[href^="#fiche/"]')].map(a => a.getAttribute('href').slice(1))])];
    return all.flatMap(h => ['graphique', 'donnees', 'telecharger', 'reproduire', 'infos'].map(t => [`${h.split('/').at(-1)} ${t}`, `${h}/${t}`]));
  }],
  ['lieux', async () => {
    const r = await Obs.createBackend(), sites = r.sites ? await r.sites() : [];
    return sites.map(s => [s.id, 'lieu/' + s.id]);
  }],
  ['téléchargements', async () => {
    const files = [], make = URL.createObjectURL, wait = async (sel, head) => {
      const b = document.querySelector(sel); if (!b) return;
      b.click();
      for (let i = 0; i < 100 && !files.length; i++) await T.wait(100);
      const text = files.length ? await files.pop().text() : '';
      if (!text.startsWith(head) || text.split('\n').length < 2) throw new Error('fichier CSV vide ou absent : ' + sel);
    };
    URL.createObjectURL = b => { files.push(b); return make.call(URL, b); };
    try {
      location.hash = 'campagnes'; await T.wait(200);
      await wait('#v-campagnes [data-dl]', 'time_utc,lat,lon');
      const st = Obs.S.perm[0];
      if (st) { location.hash = `fiche/station/${st.slug}/telecharger`; await T.wait(400); await wait('#v-fiche [data-sdl]', 'time_utc,variable'); }
    } finally { URL.createObjectURL = make; }
  }],
  // Rien ne doit rester de la page précédente
  ['restes entre deux pages', async () => {
    const S = Obs.S, go = async h => { location.hash = h; await T.wait(400); };
    const must = (ok, what) => { if (!ok) throw new Error('il reste quelque chose de la page précédente : ' + what); };
    const c = S.camps.find(c => c.kind === 'profile' && S.stations.filter(s => s.campaign_id === c.id).length > 1);
    const fiche = 'fiche/campagne/' + c.id;
    await go(fiche); await T.filled('#fpanel h2', fiche);
    must(document.title.startsWith(c.name), 'titre de la fiche');
    if (S.sites.length) {
      await go('lieu/' + S.sites[0].id);
      must(!document.querySelector('#v-fiche').innerHTML, 'la fiche, sous le lieu');
      await go('carte'); await T.filled('#panel h2', 'panneau de la carte');
      must(!document.title.includes('–'), 'titre du lieu');
      await go(fiche); await T.filled('#fpanel h2', fiche);
      must(document.title.startsWith(c.name), 'titre du lieu, sur la fiche');
    }
    // page quittée pendant que ses mesures se chargent
    for (const h of [fiche, 'lieu/' + (S.sites[0]?.id || ''), 'stations', fiche, 'carte', fiche]) { S.cache.clear(); location.hash = h; await T.wait(15); }
    await T.filled('#fpanel h2', fiche);
    // le profil choisi survit au changement de langue
    document.querySelector('#fpanel [data-pstep="1"]').click(); await T.wait(500);
    const chosen = document.querySelector('#psel').value;
    for (let i = 0; i < 2; i++) { document.querySelector('#lang').click(); await T.wait(600); }
    await T.filled('#fpanel h2', fiche);
    must(document.querySelector('#psel').value === chosen, 'le premier profil au lieu de celui choisi');
    await go(fiche + '/reproduire');
    for (let i = 0; i < 2; i++) { S.cache.clear(); document.querySelector('#lang').click(); await T.wait(600); }
    await go('fiche/campagne/inconnue');
    must(!document.title.includes('–') && !S.sel, 'la fiche d’avant');
    // retour à la carte : la sélection et la liste des campagnes disent la même chose
    await go(fiche); await T.filled('#fpanel h2', fiche);
    await go('carte'); await T.filled('#panel h2', 'panneau de la carte');
    must(document.querySelector('#f-camp').value === (S.sel?.cid || 'all'), 'une autre campagne dans la liste');
  }],
  ['changement de langue', async () => {
    location.hash = 'carte'; await T.wait(300);
    document.querySelector('#lang').click(); await T.wait(700);
    document.querySelector('#lang').click(); await T.wait(700);
  }]
];
