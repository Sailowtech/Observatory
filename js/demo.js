// Mode démo : même interface que la base Supabase (data.js), avec des données
// d'exemple générées en mémoire. Rien n'est enregistré.
(function () {
const CATALOGUE = [
  ['temperature', 'Température de l’eau', '°C', -2, 35, 'water'],
  ['oxygen', 'Oxygène dissous', 'µmol/L', 0, 600, 'water'],
  ['conductivity', 'Conductivité', 'µS/cm', 0, 60000, 'water'],
  ['salinity', 'Salinité', 'PSU', 0, 42, 'water'],
  ['tds', 'Solides dissous (TDS)', 'ppm', 0, 40000, 'water'],
  ['chlorophyll', 'Chlorophylle a', 'µg/L', 0, 500, 'water'],
  ['co2', 'CO2', 'ppm', 250, 3000, 'air'],
  ['air_temperature', 'Température de l’air', '°C', -40, 50, 'air'],
  ['wind_speed', 'Vent', 'm/s', 0, 60, 'air'],
  ['air_pressure', 'Pression', 'hPa', 850, 1090, 'air'],
  ['humidity', 'Humidité', '%', 0, 100, 'air']
].map(([name, label, unit, min_value, max_value, medium]) => ({ name, label, unit, min_value, max_value, medium,
  max_step: { temperature: 3, oxygen: 100, conductivity: 200, salinity: 2, tds: 200, chlorophyll: 50, co2: 200, air_temperature: 6, wind_speed: 25, air_pressure: 4, humidity: 30 }[name] }));

let seed = 7;
const R = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const nz = a => (R() - .5) * 2 * a;
const iso = t => new Date(t).toISOString();

// Profil vertical réaliste du Léman : thermocline à zc mètres
function cast(lat, lon, start, maxZ, ts, td, zc, w, vars, instr) {
  const out = [];
  let t = Date.parse(start);
  for (let z = 0.5; z <= maxZ; z += z < 30 ? 0.5 : 1) {
    const f = 1 / (1 + Math.exp((z - zc) / w));
    const v = {
      temperature: td + (ts - td) * f + nz(.06),
      oxygen: 262 + 68 * Math.exp(-((z - zc) ** 2) / 30) + 30 * f + nz(3),
      conductivity: 282 + 14 * (1 - f) + nz(.6)
    };
    for (const k of vars) out.push({ time: iso(t), lat, lon, depth_m: z, variable: k, value: +v[k].toFixed(2), instrument_id: instr, quality_flag: 1 });
    t += 2000;
  }
  return out;
}

function build() {
  const C = [], M = {};
  const camp = (c, rows) => { C.push({ license: 'CC BY 4.0', serial_number: null, checks: null, raw_file: null, review_comment: null, submitted_by: 'demo', ...c }); M[c.id] = rows; };

  camp({ id: 'c1', name: 'Transect Ouchy – Évian, profils CTD', organization: 'Sailowtech', kind: 'profile', instrument: 'CTD Sailowtech #1', serial_number: 'CTD-SLT-01', calibration_date: '2026-06-20', status: 'validated', submitted_at: '2026-07-15T10:00:00Z', description: 'Trois profils pendant la traversée, lac stratifié.' }, [
    ...cast(46.488, 6.63, '2026-07-14T06:40:00Z', 60, 22.5, 5.9, 11, 3, ['temperature', 'oxygen', 'conductivity'], 'CTD-SLT-01'),
    ...cast(46.45, 6.605, '2026-07-14T08:15:00Z', 100, 23.1, 5.7, 12, 3, ['temperature', 'oxygen', 'conductivity'], 'CTD-SLT-01'),
    ...cast(46.414, 6.592, '2026-07-14T09:50:00Z', 60, 23.4, 5.9, 10, 3, ['temperature', 'oxygen', 'conductivity'], 'CTD-SLT-01')
  ]);

  const track = [];
  for (let i = 0; i < 120; i++) {
    const f = i / 119, t = iso(Date.parse('2026-07-14T06:30:00Z') + f * 3.5 * 36e5);
    const lat = 46.50 + (46.412 - 46.50) * f, lon = 6.627 + (6.592 - 6.627) * f + 0.012 * Math.sin(f * Math.PI);
    track.push({ time: t, lat, lon, depth_m: 0.3, variable: 'temperature', value: +(22.3 + 1.2 * f + .4 * Math.sin(f * 9) + nz(.05)).toFixed(2), instrument_id: 'Sonde de surface', quality_flag: 1 });
    track.push({ time: t, lat, lon, depth_m: null, variable: 'co2', value: +(425 - 18 * f + 8 * Math.sin(f * 6 + 1) + nz(1.5)).toFixed(1), instrument_id: 'Open CO2', quality_flag: 1 });
  }
  camp({ id: 'c2', name: 'Transect Ouchy – Évian, surface', organization: 'Sailowtech', kind: 'track', instrument: 'Bateau autonome (essai), Open CO2', calibration_date: '2026-06-20', status: 'validated', submitted_at: '2026-07-15T10:30:00Z', description: 'Température de l’eau et CO2 de l’air en continu pendant la traversée.' }, track);

  camp({ id: 'c3', name: 'Profils CTD Ouchy – Pully', organization: 'Sailowtech', kind: 'profile', instrument: 'CTD Sailowtech #1', serial_number: 'CTD-SLT-01', calibration_date: '2026-06-20', status: 'validated', submitted_at: '2026-09-03T09:00:00Z', description: 'Deux profils pour suivre la thermocline en fin d’été.' }, [
    ...cast(46.497, 6.62, '2026-09-02T07:05:00Z', 50, 19.6, 6.0, 18, 4, ['temperature', 'oxygen', 'conductivity'], 'CTD-SLT-01'),
    ...cast(46.49, 6.668, '2026-09-02T08:30:00Z', 50, 19.2, 6.0, 19, 4, ['temperature', 'oxygen', 'conductivity'], 'CTD-SLT-01')
  ]);


  camp({ id: 'c5', name: 'Plongée du 20 novembre au large de Nyon', organization: 'Club de plongée (exemple)', kind: 'profile', instrument: 'CTD prêtée par Sailowtech', serial_number: 'CTD-PLG-02', calibration_date: '2026-03-02', status: 'pending', submitted_at: '2026-11-21T09:00:00Z', submitted_by: 'club', description: 'Profil fait depuis le bateau du club.',
    checks: [{ level: 'ok', text: 'Format standard reconnu : 160 mesures.' }, { level: 'ok', text: '1 position, toutes dans une zone connue (Léman).' }, { level: 'ok', text: 'Variables et unités conformes : température de l’eau, conductivité.' }, { level: 'ok', text: 'Étalonné 9 mois avant les mesures.' }]
  }, cast(46.372, 6.268, '2026-11-20T10:05:00Z', 40, 11.4, 6.1, 27, 5, ['temperature', 'conductivity'], 'CTD-PLG-02').filter(r => r.depth_m % 1 === 0));
  return { C, M };
}

function stationsOf(cid, rows) {
  const g = new Map();
  for (const r of rows) {
    const lat = +r.lat.toFixed(5), lon = +r.lon.toFixed(5), k = lat + ',' + lon;
    let s = g.get(k);
    if (!s) g.set(k, s = { campaign_id: cid, lat, lon, t_start: r.time, t_end: r.time, n: 0, max_depth: null, variables: [] });
    s.n++;
    if (r.time < s.t_start) s.t_start = r.time;
    if (r.time > s.t_end) s.t_end = r.time;
    if (r.depth_m != null) s.max_depth = Math.max(s.max_depth ?? 0, r.depth_m);
    if (!s.variables.includes(r.variable)) s.variables.push(r.variable);
  }
  return [...g.values()];
}

function demoBackend() {
  const { C, M } = build();
  const user = { id: 'demo', email: 'demo@exemple.org' };
  const profile = { role: 'admin', display_name: 'Démo', organization: 'Sailowtech' };
  const ISSUES = [{ id: 'i1', target_kind: 'station', target_id: 'st-epfl', target_name: 'Station météo EPFL', category: 'values', variable: 'humidity',
    t0: new Date(Date.now() - 5 * 864e5).toISOString(), t1: new Date(Date.now() - 5 * 864e5 + 2 * 36e5).toISOString(),
    message: 'L’humidité reste à 100 % pendant deux heures alors qu’il ne pleuvait pas. Capteur bloqué ?', contact: 'marie@exemple.ch',
    created_at: new Date(Date.now() - 4 * 864e5).toISOString(), status: 'open', resolution: null, resolved_at: null }];
  const day = n => new Date(Date.now() - n * 864e5).toISOString();
  const MEMBERS = [
    { id: 'demo', email: 'demo@exemple.org', display_name: 'Démo', organization: 'Sailowtech', role: 'admin', created_at: day(90), last_sign_in_at: day(0) },
    { id: 'u-marie', email: 'marie@exemple.ch', display_name: 'Marie', organization: 'Sailowtech', role: 'validator', created_at: day(80), last_sign_in_at: day(3) },
    { id: 'club', email: 'plongee@exemple.ch', display_name: 'Club de plongée', organization: 'Club de plongée (exemple)', role: 'contributor', created_at: day(30), last_sign_in_at: day(26) },
    { id: 'u-leo', email: 'leo@exemple.ch', display_name: 'Léo', organization: 'EPFL', role: 'contributor', created_at: day(2), last_sign_in_at: null }
  ];
  return {
    mode: 'demo',
    async catalogue() { return CATALOGUE; },
    async session() { return { user, profile }; },
    onAuth() {},
    async signIn() { return { demo: true }; },
    async signOut() {},
    async campaigns() { return C.map(c => ({ ...c })); },
    async stations() { return C.flatMap(c => stationsOf(c.id, M[c.id])); },
    async measurements(cid) { return M[cid] || []; },
    async submit(meta, rows, file, onProgress) {
      const id = 'd' + Date.now().toString(36);
      C.push({ ...meta, id, status: 'pending', submitted_at: iso(Date.now()), submitted_by: 'demo', raw_file: file ? file.name : null, review_comment: null });
      M[id] = rows.map(r => ({ ...r }));
      onProgress?.(1);
      return id;
    },
    async review(id, decision, comment) {
      const c = C.find(x => x.id === id);
      if (c) Object.assign(c, { status: decision, review_comment: comment || null, reviewed_at: iso(Date.now()) });
    },
    async remove(id) { const i = C.findIndex(x => x.id === id); if (i >= 0) C.splice(i, 1); delete M[id]; },
    async rawFileUrl() { return null; },
    // Signalements (démo)
    async report(o) { ISSUES.unshift({ ...o, id: 'i' + Math.random().toString(36).slice(2, 8), created_at: new Date().toISOString(), status: 'open', resolution: null, resolved_at: null }); },
    async issues() { return ISSUES.map(i => ({ ...i })); },
    async resolveIssue(id, decision, comment) { const i = ISSUES.find(x => x.id === id); if (i) Object.assign(i, { status: decision, resolution: comment || null, resolved_at: decision === 'open' ? null : new Date().toISOString() }); },
    async members() { return MEMBERS.map(u => ({ ...u, n_campaigns: C.filter(c => (c.submitted_by || 'demo') === u.id).length })); },
    async setMemberRole(uid, role) {
      if (uid === user.id) throw new Error('Vous ne pouvez pas changer votre propre rôle');
      const u = MEMBERS.find(x => x.id === uid);
      if (!u) throw new Error('Compte introuvable');
      u.role = role;
    },
    ...Obs.demoStations(CATALOGUE),
    apiBase: 'https://VOTRE-PROJET.supabase.co'
  };
}
  Object.assign(Obs, { demoBackend });
})();
