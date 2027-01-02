// Carte (Leaflet) : profils, trajets, stations fixes et stations en continu.
// Leaflet n'a besoin ni de WebGL ni de "web worker" : la carte marche aussi en
// ouvrant index.html directement depuis le dossier, et sur les vieux ordinateurs.
(function () {
const point = (lon, lat, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: props });
const line = (coords, props) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords },
  properties: props });

// Couleurs des repères : écrites une seule fois, en haut de css/style.css
const COL = {};
for (const n of ['ink', 'acc', 'sel', 'route', 'track'])
  COL[n] = getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim();

// Fonds de carte gratuits, sans clé d'API.
// Les serveurs d'OpenStreetMap refusent les pages ouvertes depuis un fichier
// (pas d'en-tête Referer) : dans ce cas on n'en propose pas, et la carte
// nationale swisstopo sert de fond par défaut.
const FROM_FILE = location.protocol === 'file:';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/';

// Relief du fond des lacs suisses (swissBATHY3D, swisstopo), recoloré dans le navigateur :
// swisstopo le livre en arc-en-ciel (rouge peu profond → violet profond) ; on lit la teinte
// de chaque pixel pour retrouver la profondeur, et on la redessine du bleu clair au bleu nuit
// en gardant l'ombrage du relief.
const BATHY_URL =
  'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissbathy3d-reliefschattierung/default/current/3857/{z}/{x}/{y}.png';
const SHALLOW = [150, 190, 205], DEEP = [22, 40, 66];
// Table précalculée (couleur arrondie à 6 bits par canal → nouvelle couleur) : on la calcule
// une seule fois, puis chaque pixel ne coûte plus qu'une lecture dans la table.
let LUT = null;
function buildLut() {
  LUT = new Uint8Array(64 * 64 * 64 * 3);
  for (let ri = 0; ri < 64; ri++) for (let gi = 0; gi < 64; gi++) for (let bi = 0; bi < 64; bi++) {
    const r = (ri * 4 + 2) / 255, g = (gi * 4 + 2) / 255, b = (bi * 4 + 2) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
    let h = 0;
    if (c) h = mx === r ? 60 * (((g - b) / c) % 6) : mx === g ? 60 * ((b - r) / c + 2) : 60 * ((r - g) / c + 4);
    if (h < 0) h += 360;
    const t = h > 340 ? 0 : Math.pow(Math.min(h / 300, 1), .8);
    const shade = Math.max(.55, Math.min(1.25, .35 + mx * .8)), o = ((ri << 12) | (gi << 6) | bi) * 3;
    for (let k = 0; k < 3; k++) LUT[o + k] = Math.min(255, (SHALLOW[k] + (DEEP[k] - SHALLOW[k]) * t) * shade);
  }
}
function recolor(d) {
  if (!LUT) buildLut();
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const o = (((d[i] >> 2) << 12) | ((d[i + 1] >> 2) << 6) | (d[i + 2] >> 2)) * 3;
    d[i] = LUT[o]; d[i + 1] = LUT[o + 1]; d[i + 2] = LUT[o + 2];
  }
}
// Le recoloriage se fait dans un "worker" (calcul en arrière-plan) : pendant ce temps le zoom
// et le déplacement restent fluides. Le worker est créé à partir d'un texte (Blob), ce qui
// marche aussi en ouvrant index.html directement. S'il est refusé, on recolore sur place.
const WORKER_SRC = `const SHALLOW=${JSON.stringify(SHALLOW)},DEEP=${JSON.stringify(DEEP)};
${buildLut.toString()}
${recolor.toString()}
let LUT=null;
onmessage=async e=>{const {id,url}=e.data;
  let r;try{r=await fetch(url,{mode:'cors'});}catch(_){postMessage({id,fail:true});return}
  if(!r.ok){postMessage({id});return}
  try{
    const bmp=await createImageBitmap(await r.blob());
    const c=new OffscreenCanvas(bmp.width,bmp.height),x=c.getContext('2d');x.drawImage(bmp,0,0);bmp.close();
    const im=x.getImageData(0,0,c.width,c.height);recolor(im.data);x.putImageData(im,0,0);
    const out=c.transferToImageBitmap();postMessage({id,bmp:out},[out]);
  }catch(_){postMessage({id,fail:true})}};`;
let pool = null, fails = 0, oks = 0;
const pending = new Map();
let nextId = 0;
function workers() {
  if (pool !== null) return pool;
  pool = [];
  try {
    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return pool;
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    const n = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(url);
      w.onmessage = e => {
        const cb = pending.get(e.data.id); pending.delete(e.data.id);
        // le worker n'arrive pas à télécharger (ex. fichier local) : on arrête de l'utiliser
        if (e.data.fail && ++fails >= 3 && !oks) pool.length = 0;
        if (e.data.bmp) oks++;
        cb && cb(e.data.bmp, e.data.fail);
      };
      w.onerror = () => { pool = []; for (const cb of pending.values()) cb(undefined, true); pending.clear(); };
      pool.push(w);
    }
  } catch { pool = []; }
  return pool;
}
// tuiles déjà recoloriées, gardées en mémoire pour un retour instantané (les 300 dernières)
const cache = new Map();
function remember(key, bmp) {
  cache.set(key, bmp);
  if (cache.size > 300) { const k = cache.keys().next().value; cache.get(k)?.close?.(); cache.delete(k); }
}
const Bathy = L.GridLayer.extend({
  createTile(co, done) {
    const tile = L.DomUtil.create('canvas'), size = this.getTileSize();
    tile.width = size.x; tile.height = size.y;
    const key = `${co.z}/${co.x}/${co.y}`, url = L.Util.template(BATHY_URL, { z: co.z, x: co.x, y: co.y });
    const draw = bmp => { if (bmp) tile.getContext('2d').drawImage(bmp, 0, 0, size.x, size.y); done(null, tile); };
    if (cache.has(key)) {                               // déjà calculée : affichée tout de suite
      const bmp = cache.get(key); cache.delete(key); cache.set(key, bmp);
      setTimeout(() => draw(bmp), 0); return tile;
    }
    const onMain = () => {                              // repli : recoloriage sur place
      const img = new Image();
      img.crossOrigin = 'anonymous';                    // swisstopo l'autorise : nécessaire pour lire les pixels
      img.onload = () => {
        const ctx = tile.getContext('2d');
        ctx.drawImage(img, 0, 0, size.x, size.y);
        try {
          const im = ctx.getImageData(0, 0, size.x, size.y);
          recolor(im.data);
          ctx.putImageData(im, 0, 0);
        } catch { /* laissé tel quel */ }
        done(null, tile);
      };
      img.onerror = () => done(null, tile);            // hors des lacs : tuile vide
      img.src = url;
    };
    const ws = workers();
    if (!ws.length) { onMain(); return tile; }
    const id = ++nextId;
    // filet de sécurité : sans réponse du worker après 4 s, on recolore sur place
    const timer = setTimeout(() => {
      if (!pending.delete(id)) return;
      if (++fails >= 2 && !oks) pool.length = 0;
      onMain();
    }, 4000);
    pending.set(id, (bmp, failed) => {
      clearTimeout(timer);
      if (failed) return onMain();
      remember(key, bmp || null);                       // tuile vide (hors des lacs) aussi : pas de nouvelle requête
      draw(bmp);
    });
    ws[id % ws.length].postMessage({ id, url });
    return tile;
  }
});
// Aux zooms intermédiaires, le navigateur arrondit la place de chaque tuile : un trait clair apparaissait entre deux
// tuiles. Chacune déborde donc d'un pixel sur ses voisines (et css/style.css coupe le mélange de couleurs de Leaflet).
const initTile = L.GridLayer.prototype._initTile;
L.GridLayer.include({
  _initTile(tile) {
    initTile.call(this, tile);
    const size = this.getTileSize();
    tile.style.width = size.x + 1 + 'px'; tile.style.height = size.y + 1 + 'px';
  }
});
// Sur un grand écran, une carte compte 3 à 4 fois plus de tuiles que sur un téléphone, et chaque couche
// en charge pour chaque niveau traversé pendant un zoom. On ne charge donc les tuiles qu'à la fin du zoom
// (updateWhenZooming: false) et on garde moins de tuiles hors de l'écran.
const TILE = { updateWhenZooming: false, keepBuffer: 2 };
// Sous-couche du fond gris : la même carte, 3 niveaux plus bas et agrandie 8 fois. Elle charge aussi un écran de marge
// tout autour (quelques tuiles en tout) : un dézoom ne laisse plus voir de bandes vides avant l'arrivée des tuiles nettes.
const Underlay = L.TileLayer.extend({
  _getTiledPixelBounds(center) {
    const b = L.TileLayer.prototype._getTiledPixelBounds.call(this, center), size = b.getSize();
    return L.bounds(b.min.subtract(size), b.max.add(size));
  }
});
// Textes des fonds de carte : dans la langue choisie au chargement de la page (Leaflet occupe déjà le nom L)
const T = Obs.L || ((en, fr) => fr);
const lakeBase = () => L.layerGroup([
  new Underlay(ESRI + 'World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    { minZoom: 3, maxZoom: 16, tileSize: 2048, zoomOffset: -3, zIndex: 0 }),
  L.tileLayer(ESRI + 'World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    { ...TILE, maxZoom: 16, zIndex: 1, attribution: T('Basemap © Esri', 'Fond © Esri') }),
  new Bathy({ ...TILE, maxZoom: 16,
    maxNativeZoom: 13,   // au-delà du zoom 13, tuiles agrandies : relief lisse, rien à retélécharger
    zIndex: 2, bounds: [[45.8, 5.9], [47.9, 10.6]],
    attribution: T('Lake relief: swissBATHY3D ©', 'Relief du lac : swissBATHY3D ©')
      + ' <a href="https://www.swisstopo.admin.ch">swisstopo</a>' }),
  L.tileLayer(ESRI + 'World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { ...TILE, maxZoom: 16, zIndex: 3 })
]);
const SWISSTOPO = { maxZoom: 18, attribution: '© <a href="https://www.swisstopo.admin.ch">swisstopo</a>' };
const BASES = {
  [T('Grey basemap and lake relief', 'Fond gris et relief du lac')]: lakeBase,
  ...(FROM_FILE
    ? {}
    : { [T('Street map (OpenStreetMap)', 'Plan (OpenStreetMap)')]: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    { maxZoom: 19,
      attribution: `© <a href="https://www.openstreetmap.org/copyright">${T('OpenStreetMap contributors',
        'contributeurs OpenStreetMap')}</a>` }] }),
  [T('National map (swisstopo)',
    'Carte nationale (swisstopo)')]: ['https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg',
    SWISSTOPO],
  [T('Grey national map (swisstopo)',
    'Carte nationale grise (swisstopo)')]: ['https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-grau/default/current/3857/{z}/{x}/{y}.jpeg',
    SWISSTOPO],
  [T('Grey basemap (Esri)',
    'Fond gris (Esri)')]: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 16, attribution: T('Basemap © Esri', 'Fond © Esri') }]
};

// Dégradé bleu-vert → jaune → orange, t entre 0 et 1
function ramp(t) {
  t = Math.max(0, Math.min(1, t));
  const S = [[47, 180, 182], [255, 209, 102], [255, 122, 47]], i = t < .5 ? 0 : 1, f = t < .5 ? t * 2 : (t - .5) * 2;
  return `rgb(${S[i].map((x, k) => Math.round(x + (S[i + 1][k] - x) * f)).join(',')})`;
}

// Marqueur du mode Plancton. parts : [{ share, color }] (en %) → anneau ; size : { share, color } → disque dont
// l'aire suit la part ; pie : disque partagé entre les parts, d'aire pie (en %) ; unknown : « ? ».
// Contour en pointillé : tri des images en cours.
function ringSvg(r) {
  const R = r.group ? 27 : 18, c = R + 5, w = r.group ? 10 : 8;
  const radius = share => share > 0 ? Math.max(3, R * Math.sqrt(share / 100)) : 0;
  const disc = `<circle cx="${c}" cy="${c}" r="${R}" fill="#fff" fill-opacity=".72" stroke="#fff"/>`;
  const arcs = (mid, w, gap) => {
    const C = 2 * Math.PI * mid, total = r.parts.reduce((a, p) => a + p.share, 0) || 1;
    let at = 0;
    return r.parts.map(p => {
      const len = C * p.share / total;
      at += len;
      return `<circle cx="${c}" cy="${c}" r="${mid}" fill="none" stroke="${p.color}" stroke-width="${w}" stroke-dasharray="${Math.max(.6,
        len - gap)} ${C}" stroke-dashoffset="${len - at}" transform="rotate(-90 ${c} ${c})"/>`;
    }).join('');
  };
  let s = '';
  if (r.unknown) {
    s = disc + `<text x="${c}" y="${c}" dy=".36em" text-anchor="middle">?</text>`;
  } else if (r.pie != null) {
    const q = radius(r.pie);
    s = disc + arcs(q / 2, q, 0);
  } else if (r.size) {
    const q = radius(r.size.share);
    s = disc + (q ? `<circle cx="${c}" cy="${c}" r="${q}" fill="${r.size.color}"/>` : `<circle cx="${c}" cy="${c}" r="4" fill="none" stroke="${Obs.OTHER_COLOR}" stroke-width="1.5"/>`);
  } else {
    s = `<circle cx="${c}" cy="${c}" r="${R + 1}" fill="#fff"/>` + arcs(R - w / 2, w, r.parts.length > 1 ? 1.5 : 0);
    if (r.count > 1) s += `<text x="${c}" y="${c}" dy=".36em" text-anchor="middle">${r.count}</text>`;
  }
  // tri en cours : tirets sur un fond blanc, pour se voir aussi sur le lac foncé
  if (r.partial) s += `<circle cx="${c}" cy="${c}" r="${R + 2.5}" fill="none" stroke="#fff" stroke-width="3"/>`;
  s += `<circle class="edge" cx="${c}" cy="${c}" r="${R + 2.5}" fill="none" stroke-width="1.6"${r.partial
    ? ' stroke-dasharray="4 3"'
    : ''}/>`;
  return `<svg width="${2 * c}" height="${2 * c}" viewBox="0 0 ${2 * c} ${2 * c}" aria-hidden="true">${s}</svg>`;
}

// Repère d'un point de mesure : pastille de couleur et pictogramme. Couleurs : css/style.css ; dessins : index.html
const FAR_ZOOM = 9;
const BUBBLE_ZOOM = 12;      // le zoom où les échantillons affichent leur nom (SITE_ZOOM, js/app/state.js)
const markIcon = kind => `<span class="mk ${kind}"><svg aria-hidden="true"><use href="#mk-${kind}"/></svg></span>`;

// Repères au même endroit, ou qui se toucheraient à l'écran : écartés, et reliés à leur vrai point par un trait fin.
// Le marqueur reste au vrai point ; seul son dessin est décalé (css/style.css, .apart).
// L'écartement grandit avec le zoom : nul au premier, complet au second. De plus loin, seuls les repères exactement au
// même endroit sont un peu décalés, côte à côte.
const SPREAD_ZOOM = [12, 13];
const SPREAD_MS = 320;       // durée du glissement vers la nouvelle place
const MARK_PX = 28;          // place gardée à l'écran pour chaque repère
// pts : [{ x, y }] en pixels -> [{ dx, dy, lx, ly }] : décalage du repère, et bout du trait.
// Les repères d'un même point restent collés et bougent ensemble, avec un seul trait.
function spreadMarks(pts) {
  const same = new Map();
  pts.forEach((p, i) => { const k = `${p.x},${p.y}`; same.set(k, [...same.get(k) || [], i]); });
  const groups = [...same.values()].map(ids => {
    const { x, y } = pts[ids[0]], n = ids.length;
    return { ids, ax: x, ay: y, x, y: n > 1 ? y - 30 : y, w: n * MARK_PX / 2, h: MARK_PX / 2 };
  });
  // éloigne deux rectangles qui se recouvrent, par le plus court chemin ; part : ce que chacun fait du chemin
  const push = (a, b, part) => {
    const ox = a.w + b.w - Math.abs(a.x - b.x), oy = a.h + b.h - Math.abs(a.y - b.y);
    if (ox < .5 || oy < .5) return false;
    const k = ox < oy ? 'x' : 'y', s = (a[k] <= b[k] ? -1 : 1) * Math.min(ox, oy);
    a[k] += s * part; b[k] -= s * (1 - part);
    return true;
  };
  const off = g => Math.hypot(g.x - g.ax, g.y - g.ay) > 3;
  for (let n = 0, moved = true; moved && n < 80; n++) {
    moved = false;
    groups.forEach((a, i) => groups.forEach((b, j) => {
      if (i < j && push(a, b, .5)) moved = true;
      // le vrai point d'un repère décalé doit rester visible
      if (i !== j && off(b) && push(a, { x: b.ax, y: b.ay, w: 5, h: 5 }, 1)) moved = true;
    }));
  }
  const out = [];
  for (const g of groups) {
    const lx = Math.round(g.x - g.ax), ly = Math.round(g.y - g.ay);
    g.ids.forEach((id, i) => { out[id] = { dx: lx + (i - (g.ids.length - 1) / 2) * (MARK_PX - 2), dy: ly, lx, ly }; });
  }
  return out;
}
const STALK = '<svg class="stalk" aria-hidden="true"><line/><line/><circle r="4"/></svg>';

// Petite bulle posée sur le bord d'un anneau : mois à gauche, maille du filet à droite
const bubble = (cls, text) => text ? `<i class="bub ${cls}">${text}</i>` : '';

function createMap(el, cfg, onSelect, onZoom) {
  // fadeAnimation coupé : sinon, quand le navigateur ralentit l'animation (onglet en arrière-plan),
  // les tuiles du zoom précédent restent affichées (noms de lieux géants et flous)
  const map = L.map(el, { zoomSnap: .25, preferCanvas: true, fadeAnimation: false, scrollWheelZoom: false })
    .setView([cfg.MAP_CENTER[1], cfg.MAP_CENTER[0]], cfg.MAP_ZOOM);
  // Molette maison : le zoom de Leaflet additionne tout ce qui arrive pendant un court délai, si bien qu'un même
  // geste zoome tantôt peu, tantôt beaucoup (selon la souris, le pavé tactile, la vitesse). Ici chaque geste fait
  // toujours le même pas, centré sur la souris, et on ignore la suite du geste pendant l'animation.
  const STEP = .5, WAIT = 260;
  let acc = 0, busy = false;
  el.addEventListener('wheel', e => {
    e.preventDefault();
    if (busy) return;
    acc += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    if (Math.abs(acc) < 40) return;                  // pavé tactile : on attend un vrai mouvement
    const z = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), map.getZoom() + (acc < 0 ? STEP : -STEP)));
    acc = 0;
    if (z === map.getZoom()) return;
    busy = true;
    map.setZoomAround(map.mouseEventToContainerPoint(e), z);
    setTimeout(() => { busy = false; acc = 0; }, WAIT);
  }, { passive: false });
  const layers = Object.fromEntries(Object.entries(BASES)
    .map(([k, v]) => [k, typeof v === 'function' ? v() : L.tileLayer(v[0], { ...TILE, ...v[1] })]));
  layers[Object.keys(layers)[0]].addTo(map);
  L.control.layers(layers, null, { position: 'topright' }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');

  const renderer = L.canvas({ padding: .2, tolerance: 6 });
  const gLines = L.layerGroup().addTo(map), gValues = L.layerGroup().addTo(map);
  const gSites = L.layerGroup().addTo(map);
  let sites = [], labels = [], selSite = null;
  const gPoints = L.layerGroup().addTo(map), gStations = L.layerGroup().addTo(map), gSel = L.layerGroup().addTo(map),
    gRings = L.layerGroup().addTo(map);
  let rings = [], marks = [], ptKey = '';
  // vue large : les repères se réduisent à de petits points (css/style.css)
  const far = () => {
    el.classList.toggle('far', map.getZoom() < FAR_ZOOM);
  };
  map.on('zoomend', far); far();
  const place = m => {
    const e = m.getElement(), { dx, dy, lx, ly } = m.shift;
    if (!e) return;
    e.classList.toggle('apart', Math.hypot(dx, dy) > 1);
    e.style.setProperty('--dx', dx + 'px'); e.style.setProperty('--dy', dy + 'px');
    e.querySelector('.stalk').style.opacity = Math.min(1, Math.hypot(lx, ly) / 24);      // le trait apparaît en s'allongeant
    e.querySelectorAll('line').forEach(l => { l.setAttribute('x2', lx); l.setAttribute('y2', ly); });
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  // Place les repères pour le zoom z, en glissant depuis leur place actuelle (les nouveaux sont posés directement)
  const spread = (z = map.getZoom()) => {
    const pts = marks.map(({ m }) => map.project(m.getLatLng(), z)), [z0, z1] = SPREAD_ZOOM;
    const t = Math.max(0, Math.min(1, (z - z0) / (z1 - z0))), full = t ? spreadMarks(pts) : null;
    const todo = [];
    marks.forEach(({ m }, i) => {
      const l = pts.filter(q => q.equals(pts[i])), side = z < FAR_ZOOM ? 0 : (l.indexOf(pts[i]) - (l.length - 1) / 2) * 15;
      const o = full?.[i] || { dx: 0, dy: 0, lx: 0, ly: 0 };
      const to = { dx: side * (1 - t) + o.dx * t, dy: o.dy * t, lx: o.lx * t, ly: o.ly * t };
      if (m.shift && !calm.matches && !document.hidden) todo.push({ m, from: { ...m.shift }, to });
      else { m.shift = to; place(m); }
    });
    cancelAnimationFrame(frame);
    const start = performance.now();
    const step = now => {
      const k = Math.max(0, Math.min(1, (now - start) / SPREAD_MS)), s = k * k * (3 - 2 * k);
      for (const { m, from, to } of todo) {
        for (const c in to) m.shift[c] = k < 1 ? from[c] + (to[c] - from[c]) * s : to[c];
        place(m);
      }
      if (k < 1) frame = requestAnimationFrame(step);
    };
    if (todo.length) step(start);
  };
  let goal = null;                                   // zoom vers lequel les repères glissent déjà
  map.on('zoomanim', e => { goal = e.zoom; spread(goal); });      // en même temps que la carte
  map.on('zoomend', () => { if (goal !== map.getZoom()) spread(); goal = null; });
  // Bulles des anneaux : de près, toujours affichées ; de plus loin, cachées (légende comprise) quand tous les
  // anneaux à l'écran ont le même mois et la même maille
  const sameNet = () => {
    const b = map.getBounds(), seen = rings.filter(r => b.contains(r.m.getLatLng()));
    el.parentElement?.classList.toggle('samenet',
      map.getZoom() < BUBBLE_ZOOM && new Set(seen.map(r => `${r.when}|${r.mesh}`)).size < 2);
  };
  map.on('moveend', sameNet);
  if (onZoom) map.on('zoomend', () => onZoom(map.getZoom()));
  const ll = ([lon, lat]) => [lat, lon];
  let stKey = '';

  return {
    setData({ points, lines }) {
      gLines.clearLayers();
      for (const f of lines) {
        const p = f.properties;
        if (p.kind === 'route') {                       // route du bateau : trait fin, sans clic
          // pointillés : parcours reconstruit (pas de trace GPS)
          L.polyline(f.geometry.coordinates.map(ll),
            { renderer, color: p.sel ? COL.sel : COL.route, weight: p.sel ? 2.6 : 1.6, opacity: p.sel ? .9 : .55,
              dashArray: p.approx ? '2 6' : null, lineCap: 'round', interactive: false })
            .addTo(gLines);
          continue;
        }
        L.polyline(f.geometry.coordinates.map(ll),
          { renderer, color: COL.track, weight: p.sel ? 7 : 5, opacity: .9, lineCap: 'round' })
          .on('click', e => onSelect({ cid: p.cid, kind: 'track', lat: e.latlng.lat, lon: e.latlng.lng }))
          .addTo(gLines);
      }
      const key = JSON.stringify(points);
      if (key === ptKey) return;                        // mêmes points : on garde les repères (et le focus du clavier)
      ptKey = key;
      gPoints.clearLayers();
      const id = p => [p.cid, p.lat, p.lon, p.cast].join('|'), old = new Map(marks.map(({ m, p }) => [id(p), m.shift]));
      marks = points.map(f => {
        const p = f.properties;
        const m = L.marker(ll(f.geometry.coordinates),
          { icon: L.divIcon({ className: 'ptmark', html: STALK + markIcon(p.kind), iconSize: [26, 26], iconAnchor: [13, 13] }),
            title: Obs.TXT.KIND[p.kind], alt: Obs.TXT.KIND[p.kind], keyboard: true, riseOnHover: true,
            zIndexOffset: -500 })                       // sous les étiquettes des lacs et les stations
          .on('click', () => onSelect({ cid: p.cid, kind: p.kind, lat: p.lat, lon: p.lon, cast: p.cast }))
          .addTo(gPoints);
        m.shift = old.get(id(p));                         // un repère redessiné repart de là où il était
        if (m.shift) place(m);
        return { m, p };
      });
      spread();
    },
    // Stations en continu : losange avec la dernière valeur ; anneau animé si elles émettent
    setStations(list) {
      const key = JSON.stringify(list);
      if (key === stKey) return;                        // rien n'a changé : on garde les marqueurs (et leur animation)
      stKey = key;
      gStations.clearLayers();
      for (const s of list) {
        const html = `<span class="stm${s.live ? ' live' : ''}"><i></i>${s.label ? `<b>${s.label}</b>` : ''}</span>`;
        L.marker([s.lat, s.lon],
          { icon: L.divIcon({ className: 'stmark', html, iconSize: [22, 22], iconAnchor: [11, 11] }), title: s.name,
            keyboard: true, riseOnHover: true })
          .on('click', () => onSelect({ sid: s.sid, kind: 'station', lat: s.lat, lon: s.lon }))
          .addTo(gStations);
      }
    },
    // Lieux suivis. Vue large : une étiquette par lieu (nom + nombre de mesures) à la place de ses points.
    // Vue rapprochée : un cercle discret montre son rayon, les points sont affichés.
    // Le lieu choisi passe en orange (cercle et étiquette) au lieu d'un anneau au centre.
    setSites(list) {
      // étiquettes déjà à l'écran : celle qui change de forme (nom au bord du cercle <-> pastille) glisse vers sa nouvelle place
      const box = m => m.getElement()?.firstElementChild?.getBoundingClientRect();
      const was = new Map(labels.map(l => [l.id, { grouped: l.grouped, r: box(l.m) }]));
      labels = [];
      const label = (s, m) => {
        m.addTo(gSites); labels.push({ id: s.id, grouped: !!s.grouped, m });
        const o = was.get(s.id), r = o?.r?.width && o.grouped !== !!s.grouped && !calm.matches && box(m);
        if (r) m.getElement().firstElementChild.animate([
          { translate: `${o.r.x + o.r.width / 2 - r.x - r.width / 2}px ${o.r.y + o.r.height / 2 - r.y - r.height / 2}px` },
          { translate: '0px 0px' }], { duration: SPREAD_MS, easing: 'ease-in-out' });
      };
      sites = list;
      gSites.clearLayers();
      for (const s of list) {
        const on = s.id === selSite || s.hot;     // hot : la sélection est rangée dans cette étiquette
        if (s.grouped) {
          const html = `<span class="sitem${on
            ? ' on'
            : ''}${s.zone || s.sector || s.zones
              ? ' zone'
              : ''}${s.centred ? ' ctr' : ''}"><b>${s.count}</b><span>${s.name}</span></span>`;
          label(s, L.marker([s.lat, s.lon],
            { icon: L.divIcon({ className: 'sitemark', html, iconSize: null,
              iconAnchor: s.centred ? [0, 0] : [14, 14] }),
              title: s.name, keyboard: true, riseOnHover: true })
            .on('click', () => onSelect(s.zones
              ? { kind: 'group', zones: s.zones }
              : s.sector
              ? { kind: 'sector', id: s.sector }
              : s.zone
              ? { kind: 'zone', id: s.zone }
              : { kind: 'site', id: s.id, lat: s.lat, lon: s.lon })));
        } else {
          // trait clair bordé de sombre : visible sur l'eau foncée comme sur les fonds clairs
          L.circle([s.lat, s.lon],
            { renderer, radius: s.radius_m, color: COL.ink, opacity: .45, weight: 3.5, fill: true, fillColor: '#fff',
              fillOpacity: .07, interactive: false })
            .addTo(gSites);
          L.circle([s.lat, s.lon],
            { renderer, radius: s.radius_m, color: on ? COL.acc : '#fff', opacity: on ? 1 : .9,
              weight: on ? 2.6 : 1.4, dashArray: '5 4', fill: false, interactive: false })
            .addTo(gSites);
          // nom posé sur le bord nord du cercle : il le suit pendant le zoom
          label(s, L.marker([s.lat + s.radius_m / 111195, s.lon],
            { icon: L.divIcon({ className: 'sitelabel' + (on ? ' on' : ''), html: `<span>${s.name}</span>`,
              iconSize: null, iconAnchor: [0, 20] }),
              interactive: true, keyboard: false })
            .on('click', () => onSelect({ kind: 'site', id: s.id, lat: s.lat, lon: s.lon })));
        }
      }
    },
    // Mode Plancton : un anneau (ou un disque) par échantillon, ou par sortie vue de loin
    setRings(list) {
      gRings.clearLayers();
      rings = list.map(r => {
        const n = (r.group ? 27 : 18) * 2 + 10;
        const html = `<span class="ring${r.group ? ' big' : ''}">${ringSvg(r)}${bubble('when', r.when)}${bubble('mesh', r.mesh)}${r.label
          ? `<span>${r.label}</span>`
          : ''}</span>`;
        const m = L.marker([r.lat, r.lon],
          { icon: L.divIcon({ className: 'ringmark', html, iconSize: [n, n], iconAnchor: [n / 2, n / 2] }),
            title: r.title, alt: r.title, keyboard: true, riseOnHover: true })
          .on('click', () => r.open()).addTo(gRings);
        m.getElement()?.setAttribute('aria-label', r.title);
        return { m, has: r.has, when: r.when, mesh: r.mesh };
      });
      sameNet();
    },
    zoom: () => map.getZoom(),
    px(lat, lon) { const p = map.latLngToContainerPoint([lat, lon]); return [p.x, p.y]; },
    at(x, y) { const p = map.containerPointToLatLng([x, y]); return { lat: p.lat, lon: p.lng }; },
    flyTo(lat, lon, z) { map.setView([lat, lon], z, { animate: false }); },
    select(s) {
      gSel.clearLayers();
      const site = s && s.kind === 'site' ? s.id : null;
      if (site !== selSite) { selSite = site; this.setSites(sites); }
      const same = p => !!s && p.cid === s.cid && Obs.key(p.lat, p.lon) === Obs.key(s.lat, s.lon)
        && (!p.cast || p.cast === (s.cast || Obs.key(s.lat, s.lon) + '|0'));
      let found = false;                                // le repère choisi grandit et prend un anneau orange
      for (const { m, p } of marks) {
        const on = same(p); found = found || on;
        m.getElement()?.classList.toggle('on', on);
        m.setZIndexOffset(on ? 500 : -500);
      }
      if (rings.length) {                               // mode Plancton : l'anneau lui-même passe en orange
        rings.forEach(r => r.m.getElement()?.classList.toggle('on', !!(s && s.cid && r.has(s))));
        return;
      }
      if (site || sites.some(x => x.hot && x.grouped)) return;   // sélection cachée dans une étiquette orange
      // même renderer que les points : un second canvas recouvrirait la carte et bloquerait les clics
      if (s && !found && s.kind !== 'track' && s.lat != null)
        L.circleMarker([s.lat, s.lon],
          { renderer, radius: s.kind === 'station' ? 17 : 13, color: COL.acc, weight: 3, fill: false,
            interactive: false })
          .addTo(gSel);
    },
    // Points du trajet colorés selon la valeur (propriété t entre 0 et 1)
    values(features) {
      gValues.clearLayers();
      for (const f of features) {
        const p = f.properties;
        L.circleMarker(ll(f.geometry.coordinates),
          { renderer, radius: 5, color: '#ffffff', weight: .6, fillColor: ramp(p.t), fillOpacity: 1 })
          .on('click', e => onSelect({ cid: p.cid, kind: 'track', lat: e.latlng.lat, lon: e.latlng.lng }))
          .addTo(gValues);
      }
    },
    // minZoom (facultatif) : ne pas rester plus loin que ce zoom, quitte à laisser déborder les bords ; maxZoom : ne pas aller plus près
    fit(coords, minZoom, maxZoom = 13) {
      if (coords.length) {
        // laisse la place au cadre des filtres quand il est posé sur la carte (en haut à gauche ; sur petit écran il est au-dessus)
        const box = el.parentElement && el.parentElement.querySelector('.mapctrl');
        const w = box && getComputedStyle(box).position === 'absolute' ? box.offsetWidth + 90 : 40, h = 40;
        const b = L.latLngBounds(coords.map(ll));
        map.fitBounds(b, { paddingTopLeft: [w, 40], paddingBottomRight: [40, h], maxZoom, animate: false });
        if (minZoom && map.getZoom() < minZoom) {
          // centré dans la partie de la carte que le cadre ne couvre pas
          const c = map.project(b.getCenter(), minZoom).subtract([(w - 40) / 2, (40 - h) / 2]);
          map.setView(map.unproject(c, minZoom), minZoom, { animate: false });
        }
      }
    },
    resize() { map.invalidateSize(); }
  };
}
  Object.assign(Obs, { createMap, point, line });
})();
