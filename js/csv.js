// Lecture des fichiers déposés et vérifications automatiques.
// Utilisé par le site, et par les Actions du dépôt de données (même code, mêmes règles).
// Deux formats reconnus :
//  * le format standard (une ligne par mesure) ;
//  * l'export CSV de l'interface de la CTD Sailowtech (ctd_interface.html).
(function () {
// Grandeurs de la CTD -> variables du catalogue (les autres sont ignorées)
const CTD_QUANTITIES = {
  'temperature': 'temperature',
  'dissolved oxygen': 'oxygen',
  'conductivity': 'conductivity',
  'salinity': 'salinity',
  'tds': 'tds',
  'channel 0 (chl-a)': 'chlorophyll'
};

const COLUMN_ALIASES = {
  time_utc: 'time', utc_time: 'time', time: 'time', datetime: 'time', date_utc: 'time',
  lat: 'lat', latitude: 'lat',
  lon: 'lon', lng: 'lon', longitude: 'lon',
  depth_m: 'depth', depth: 'depth', profondeur: 'depth', profondeur_m: 'depth',
  variable: 'variable',
  value: 'value', valeur: 'value',
  unit: 'unit', unite: 'unit', 'unité': 'unit',
  instrument_id: 'instrument_id', instrument: 'instrument_id',
  quality_flag: 'quality_flag'
};

// Écritures courantes d'une unité -> écriture du catalogue
const UNIT_ALIASES = {
  'degc': '°C', 'deg c': '°C', 'c': '°C', '°c': '°C',
  'us/cm': 'µS/cm', 'μs/cm': 'µS/cm', 'µs/cm': 'µS/cm',
  'umol/l': 'µmol/L', 'μmol/l': 'µmol/L', 'µmol/l': 'µmol/L',
  'ug/l': 'µg/L', 'μg/l': 'µg/L', 'µg/l': 'µg/L',
  'psu': 'PSU', 'ppm': 'ppm', 'hpa': 'hPa', 'm/s': 'm/s', '%': '%'
};
const canonUnit = u => UNIT_ALIASES[String(u ?? '').trim().toLowerCase()] ?? String(u ?? '').trim();

// Découpe un CSV (guillemets, ; ou , ou tabulation, BOM)
function parseDelimited(text) {
  text = String(text || '').replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const count = ch => first.split(ch).length - 1;
  const sep = count('\t') > count(';') && count('\t') > count(',') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const clean = rows.filter(r => r.some(x => x.trim() !== ''));
  return { sep, header: (clean[0] || []).map(h => h.trim()), rows: clean.slice(1) };
}

const num = (s, sep) => {
  s = String(s ?? '').trim();
  if (s === '') return NaN;
  if (sep === ';') s = s.replace(',', '.');
  return Number(s);
};

// Date UTC : ISO avec ou sans Z, "2026-12-15 14:03:22.123" (export CTD, en UTC), secondes Unix
function parseTime(s) {
  s = String(s ?? '').trim();
  if (!s) return NaN;
  if (/^\d{9,13}$/.test(s)) return s.length > 11 ? +s : +s * 1000;
  if (/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(s)) return Date.parse(s.replace(' ', 'T') + 'Z');
  return Date.parse(s);
}

// Lit un fichier et renvoie des lignes normalisées
// defaults : { lat, lon, depth } pour les lignes qui n'en ont pas
function readTable(text, defaults = {}) {
  const p = parseDelimited(text);
  const H = p.header.map(h => h.toLowerCase());
  const out = { format: 'standard', cols: H, raw: p, rows: [], skipped: {}, missingCols: [] };
  if (!p.rows.length) return out;
  const dnum = s => num(String(s ?? '').replace(',', '.'), ',');
  const dLat = dnum(defaults.lat), dLon = dnum(defaults.lon), dDepth = dnum(defaults.depth);

  if (H.includes('quantity') && H.includes('utc_time') && H.includes('sensor_name')) {
    out.format = 'ctd';
    const ix = Object.fromEntries(H.map((h, i) => [h, i]));
    for (const r of p.rows) {
      const q = String(r[ix.quantity] ?? '').trim().toLowerCase();
      const variable = CTD_QUANTITIES[q];
      if (!variable) {
        out.skipped[r[ix.quantity] || '(vide)'] = (out.skipped[r[ix.quantity] || '(vide)'] || 0) + 1;
        continue;
      }
      const lat = num(r[ix.latitude], p.sep), lon = num(r[ix.longitude], p.sep);
      out.rows.push({
        time: parseTime(r[ix.utc_time]),
        lat: isNaN(lat) ? dLat : lat,
        lon: isNaN(lon) ? dLon : lon,
        depth: isNaN(dDepth) ? null : dDepth,
        variable,
        value: num(r[ix.value], p.sep),
        unit: canonUnit(r[ix.unit]),
        instrument_id: String(r[ix.sensor_name] ?? '').trim(),
        quality_flag: 1
      });
    }
    return out;
  }

  const ix = {};
  H.forEach((h, i) => { const k = COLUMN_ALIASES[h]; if (k && !(k in ix)) ix[k] = i; });
  out.missingCols = ['time', 'variable', 'value', 'unit'].filter(k => !(k in ix));
  if (!('lat' in ix) && isNaN(dLat)) out.missingCols.push('lat');
  if (!('lon' in ix) && isNaN(dLon)) out.missingCols.push('lon');
  if (out.missingCols.length) return out;
  for (const r of p.rows) {
    const lat = 'lat' in ix ? num(r[ix.lat], p.sep) : NaN, lon = 'lon' in ix ? num(r[ix.lon], p.sep) : NaN;
    const depth = 'depth' in ix ? num(r[ix.depth], p.sep) : NaN;
    out.rows.push({
      time: parseTime(r[ix.time]),
      lat: isNaN(lat) ? dLat : lat,
      lon: isNaN(lon) ? dLon : lon,
      depth: isNaN(depth) ? (isNaN(dDepth) ? null : dDepth) : depth,
      variable: String(r[ix.variable] ?? '').trim().toLowerCase(),
      value: num(r[ix.value], p.sep),
      unit: canonUnit(r[ix.unit]),
      instrument_id: 'instrument_id' in ix ? String(r[ix.instrument_id] ?? '').trim() : '',
      quality_flag: 1
    });
  }
  return out;
}

// --- Géographie -----------------------------------------------------------
function inPolygon(lon, lat, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function kmToPolygon(lon, lat, poly) {
  const kx = 111.32 * Math.cos(lat * Math.PI / 180), ky = 110.57;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = (poly[j][0] - lon) * kx, ay = (poly[j][1] - lat) * ky, bx = (poly[i][0] - lon) * kx,
      by = (poly[i][1] - lat) * ky;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
function zoneOf(lon, lat, zones) {
  return zones.find(z => inPolygon(lon, lat, z.polygon) || kmToPolygon(lon, lat, z.polygon) <= (z.margin_km ?? 0))?.name
    ?? null;
}

// --- Vérifications ----------------------------------------------------------
// Renvoie [{level: ok|info|warn|err, text}] et marque les valeurs douteuses (drapeau 3)
function runChecks(table, meta, catalogue, zones) {
  const C = [], add = (level, text) => C.push({ level, text });
  // Langue du site (js/i18n.js) ; hors du site (robot du dépôt de données, Node) : français, comme les formulaires
  // GitHub
  const L = Obs.L || ((en, fr) => fr), loc = Obs.loc ? Obs.loc() : 'fr-CH';
  const fmtN = n => n.toLocaleString(loc);
  const fmtT = t => new Date(t).toLocaleString(loc,
    { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
    + ' UTC';

  const req = [[L('campaign name', 'nom de la campagne'), meta.name],
    [L('organisation', 'organisation'), meta.organization], ['instrument', meta.instrument]]
    .filter(x => !String(x[1] || '').trim()).map(x => x[0]);
  if (req.length)
    add('err', L('Required fields missing: ', 'Champs obligatoires manquants : ') + req.join(', ') + '.');

  if (!table || !table.raw.rows.length) {
    add('err', L('No data: drop a file or paste its content.',
      'Aucune donnée : déposez un fichier ou collez son contenu.'));
    return C;
  }
  if (table.missingCols.length) {
    add('err', L('Missing columns: ', 'Colonnes manquantes : ') + table.missingCols.join(', ')
      + L('. See the standard format below.', '. Voir le format standard plus bas.'));
    return C;
  }
  const rows = table.rows;
  add('ok', L(`${table.format === 'ctd'
    ? 'Sailowtech CTD export'
    : 'Standard format'} recognised: ${fmtN(rows.length)} measurements.`,
    `${table.format === 'ctd'
      ? 'Export de la CTD Sailowtech'
      : 'Format standard'} reconnu : ${fmtN(rows.length)} mesures.`));
  const sk = Object.entries(table.skipped);
  if (sk.length)
    add('info', L('Ignored, not in the catalogue: ', 'Ignoré, hors catalogue : ')
      + sk.map(([q, n]) => `${q} (${fmtN(n)})`).join(', ') + '.');
  if (!rows.length) {
    add('err', L('No recognised quantity in the file.', 'Aucune grandeur reconnue dans le fichier.'));
    return C;
  }

  const badT = rows.filter(r => isNaN(r.time)).length;
  const ts = rows.filter(r => !isNaN(r.time)).map(r => r.time);
  if (badT) add('err',
    L(`${fmtN(badT)} measurement(s) without a readable date${table.format === 'ctd'
      ? ': was the probe’s clock set?'
      : '. Expected format: 2026-07-14T08:40:00Z.'}`,
      `${fmtN(badT)} mesure(s) sans date lisible${table.format === 'ctd'
        ? ' : l’horloge de la sonde était-elle réglée ?'
        : '. Format attendu : 2026-07-14T08:40:00Z.'}`));
  if (ts.length) {
    const lo = Math.min(...ts), hi = Math.max(...ts);
    if (hi > Date.now() + 864e5)
      add('err', L('Some dates are in the future: check the clock or the time zone (UTC expected).',
        'Des dates sont dans le futur : vérifiez l’horloge ou le fuseau (UTC attendu).'));
    else add('ok', `Dates${L(':', ' :')} ${fmtT(lo)} → ${fmtT(hi)}.`);
  }

  const noPos = rows.filter(r => isNaN(r.lat) || isNaN(r.lon)).length;
  if (noPos) add('err',
    L(`${fmtN(noPos)} measurement(s) without a position: give it in “Position or depth missing from the file”.`,
      `${fmtN(noPos)} mesure(s) sans position : indiquez-la dans « Position ou profondeur absentes du fichier ».`));
  const pos = new Map();
  rows.forEach(r => { if (!isNaN(r.lat) && !isNaN(r.lon)) pos.set(r.lat.toFixed(5) + ',' + r.lon.toFixed(5), r); });
  const out = [...pos.values()].filter(r => !zoneOf(r.lon, r.lat, zones));
  const zn = Obs.localName || (z => z);
  if (out.length)
    add('warn', L(`${out.length} position(s) outside the known areas (${out.slice(0, 2).map(r => r.lat + ', ' + r.lon)
      .join('; ')}): a typo?`,
      `${out.length} position(s) hors des zones connues (${out.slice(0, 2).map(r => r.lat + ', ' + r.lon)
        .join(' ; ')}) : faute de frappe ?`));
  else if (pos.size) {
    const zs = [...new Set([...pos.values()].map(r => zn(zoneOf(r.lon, r.lat, zones))))].join(', ');
    add('ok', L(`${fmtN(pos.size)} position(s), all in a known area (${zs}).`,
      `${fmtN(pos.size)} position(s), toutes dans une zone connue (${zs}).`));
  }
  if (meta.kind === 'fixed' && pos.size > 1)
    add('warn', L(`Fixed station, but ${pos.size} different positions in the file.`,
      `Station fixe, mais ${pos.size} positions différentes dans le fichier.`));

  const unk = [...new Set(rows.filter(r => !catalogue[r.variable]).map(r => r.variable))];
  if (unk.length)
    add('err', L('Unknown variable(s): ', 'Variable(s) inconnue(s) : ') + unk.join(', ')
      + L('. See the list of accepted variables.', '. Voir la liste des variables acceptées.'));
  const badU = [...new Set(rows.filter(r => catalogue[r.variable] && r.unit !== catalogue[r.variable].unit)
    .map(r => `« ${r.unit || 'vide'} » pour ${r.variable} (attendu ${catalogue[r.variable].unit})`))];
  if (badU.length) add('err', L('Unexpected unit(s): ', 'Unité(s) inattendue(s) : ') + badU.join(' ; ') + '.');
  if (!unk.length && !badU.length)
    add('ok', L('Variables and units as expected: ', 'Variables et unités conformes : ')
      + [...new Set(rows.map(r => catalogue[r.variable].label.toLowerCase()))].join(', ') + '.');

  const badV = rows.filter(r => isNaN(r.value)).length;
  if (badV) add('err',
    L(`${fmtN(badV)} empty or non-numeric value(s).`, `${fmtN(badV)} valeur(s) vide(s) ou non numérique(s).`));
  let oor = 0;
  rows.forEach(r => {
    const v = catalogue[r.variable];
    if (v && !isNaN(r.value)
      && ((v.min_value != null && r.value < v.min_value) || (v.max_value != null && r.value > v.max_value))) {
        r.quality_flag = 3;
        oor++;
      }
  });
  if (oor) add('warn',
    L(`${fmtN(oor)} value(s) outside the plausible ranges: they will be flagged “doubtful”.`,
      `${fmtN(oor)} valeur(s) hors des plages plausibles : elles seront marquées « douteuses ».`));

  const withDepth = rows.filter(r => r.depth != null && !isNaN(r.depth)).length;
  if (meta.kind === 'profile' && !withDepth)
    add('warn', L('No depth: without a pressure sensor, the profiles will be shown against time.',
      'Aucune profondeur : sans capteur de pression, les profils s’afficheront en fonction du temps.'));
  if (rows.some(r => r.depth != null && r.depth < 0))
    add('err', L('Negative depths: depth counts downwards, in metres.',
      'Profondeurs négatives : la profondeur se compte vers le bas, en mètres.'));

  if (meta.kind === 'plankton')
    add('ok', L('Plankton imaged with the PlanktoScope: no calibration date needed, the classes are checked by a person on EcoTaxa.',
      'Plancton photographié au PlanktoScope : pas de date d’étalonnage à donner, les classes sont vérifiées par une personne sur EcoTaxa.'));
  else if (meta.kind === 'sample')
    add('ok', L('Samples analysed in a laboratory: calibration is the laboratory’s job (internal standards, blanks).',
      'Échantillons analysés en laboratoire : l’étalonnage relève du laboratoire (étalons internes, blancs).'));
  else if (!meta.calibration_date)
    add('err', L('Date of the last calibration missing: essential for the data to be usable for science.',
      'Date du dernier étalonnage manquante : indispensable pour que les données servent à la science.'));
  else if (ts.length) {
    const mo = (Math.min(...ts) - Date.parse(meta.calibration_date)) / (30.44 * 864e5);
    if (mo < 0) add('warn',
      L('The calibration is later than the measurements: check the date.',
        'L’étalonnage est postérieur aux mesures : vérifiez la date.'));
    else if (mo > 12)
      add('warn', L(`Calibrated ${Math.round(mo)} months before the measurements: more than 12 months, to be explained in the description.`,
        `Étalonnage ${Math.round(mo)} mois avant les mesures : plus de 12 mois, à expliquer dans la description.`));
    else add('ok',
      L(`Calibrated ${Math.round(mo)} month(s) before the measurements.`,
        `Étalonné ${Math.round(mo)} mois avant les mesures.`));
  }
  add('ok', L(`Licence ${meta.license}: free reuse${meta.license === 'CC BY 4.0' ? ' with citation' : ''}.`,
    `Licence ${meta.license} : réutilisation libre${meta.license === 'CC BY 4.0' ? ' avec citation' : ''}.`));
  return C;
}
// --- Séries des stations ------------------------------------------------------
// Moyennes par tranche de bucket_s secondes, sur les mesures bonnes seulement (drapeau < 3).
// bucket_s = 0 : mesures brutes. arr : [{t (ms), value, quality_flag, qc_reason}] triées.
const EPOCH = Date.parse('2000-01-01T00:00:00Z');
function bucketize(arr, bucket_s) {
  const iso = t => new Date(t).toISOString();
  if (!bucket_s)
    return arr.map(m => ({ time: iso(m.t), value: m.value, vmin: m.value, vmax: m.value, n: 1,
      quality_flag: m.quality_flag, qc_reason: m.qc_reason || null }));
  const B = bucket_s * 1000, g = new Map();
  for (const m of arr) {
    if (m.quality_flag >= 3) continue;
    const k = EPOCH + Math.floor((m.t - EPOCH) / B) * B;
    const s = g.get(k) || (g.set(k, { sum: 0, n: 0, min: Infinity, max: -Infinity }), g.get(k));
    s.sum += m.value; s.n++; s.min = Math.min(s.min, m.value); s.max = Math.max(s.max, m.value);
  }
  return [...g].sort((x, y) => x[0] - y[0])
    .map(([k, s]) => ({ time: iso(k), value: s.sum / s.n, vmin: s.min, vmax: s.max, n: s.n, quality_flag: 1,
      qc_reason: null }));
}
  const key = (lat, lon) => (+lat).toFixed(5) + ',' + (+lon).toFixed(5);

  // Profils d'une campagne : même position, mais séparés s'il y a plus de 5 min sans mesure
  // (plusieurs descentes au même endroit). Renvoie r => identifiant « position|numéro ».
  function castsOf(R) {
    const byPos = new Map(), id = new Map();
    for (const r of R) { const k = key(r.lat, r.lon); if (!byPos.has(k)) byPos.set(k, []); byPos.get(k).push(r); }
    for (const [k, g] of byPos) {
      const times = [...new Set(g.map(r => r.time))].sort();
      let n = 0, prev = null;
      for (const t of times) {
        if (prev && Date.parse(t) - Date.parse(prev) > 300e3) n++;
        id.set(k + '@' + t, `${k}|${n}`);
        prev = t;
      }
    }
    return r => id.get(key(r.lat, r.lon) + '@' + r.time);
  }

  // Nombre de profils, sans les mesures mauvaises (lu aussi par tools/build.mjs du dépôt de données)
  function countCasts(R) {
    const ok = R.filter(r => +r.quality_flag !== 4);
    return new Set(ok.map(castsOf(ok))).size;
  }
  Object.assign(Obs, { parseDelimited, parseTime, readTable, zoneOf, runChecks, bucketize, key, castsOf, countCasts });
})();
