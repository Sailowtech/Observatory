// Mode démo : même interface que les données publiées (data.js), avec des données
// d'exemple générées en mémoire.
(function () {
// Zones connues (copie de zones.json du dépôt de données), pour les vérifications en mode démo
// Lieux suivis régulièrement (fictifs ici) : en vrai, sites.json du dépôt de données
const SITES = [
  { id: 'ouchy', name: 'Au large d’Ouchy', lat: 46.4925, lon: 6.625, radius_m: 900,
    description: 'Lieu fictif de la démonstration : deux sorties, en juillet et en septembre.' }
];
const ZONES = [
  {
    name: 'Léman', name_en: 'Lake Geneva',
    polygon: [[6.148,46.207],[6.152,46.225],[6.165,46.255],[6.170,46.285],[6.195,46.315],[6.225,46.350],[6.240,46.378],
      [6.268,46.398],[6.300,46.415],[6.338,46.455],[6.380,46.462],[6.430,46.468],[6.470,46.478],[6.500,46.502],
      [6.540,46.510],[6.580,46.515],[6.630,46.505],[6.680,46.498],[6.720,46.488],[6.780,46.475],[6.840,46.460],
      [6.880,46.443],[6.910,46.425],[6.928,46.400],[6.905,46.385],[6.860,46.388],[6.805,46.388],[6.750,46.398],
      [6.680,46.405],[6.610,46.402],[6.560,46.398],[6.510,46.390],[6.470,46.378],[6.420,46.372],[6.380,46.360],
      [6.345,46.355],[6.330,46.368],[6.310,46.372],[6.290,46.358],[6.250,46.330],[6.230,46.300],[6.205,46.270],
      [6.175,46.240],[6.158,46.212]],
    margin_km: 1   // tolérance autour du contour (approximatif) : stations sur la rive
  },
  {
    name: 'Atlantique Nord', name_en: 'North Atlantic',   // contour grossier : expéditions en mer (Atlantea)
    polygon: [[-1,50.5],[-2,49],[-4,47.5],[-1.5,46.5],[-1.5,43.5],[-8.5,43.8],[-9.5,42],[-9,38.5],[-9.5,37],[-6.5,36.5],
      [-6,35.5],[-10,30],[-16,22],[-17.5,14.5],[-15,10],[-10,5],[-50,5],[-60,10],[-62,10.5],[-66,10.5],[-72,11.5],
      [-77,9],[-84,10],[-87,15],[-87,21.5],[-81,25],[-80,31],[-76,35],[-74,40],[-70,41.5],[-66,44],[-61,45],[-60,47],
      [-56,51.5],[-60,55],[-62,58],[-65,60.5],[-58,64],[-53,67],[-55,70],[-50,70],[-44,60],[-40,65],[-30,68],[-20,70],
      [-10,70],[0,62],[-5,58],[-10,58],[-10.5,54],[-6,52],[-5.5,50]],
    margin_km: 30
  }
];
const CATALOGUE = [
  ['temperature', 'Température de l’eau', 'Water temperature', '°C', -2, 35, 'water'],
  ['oxygen', 'Oxygène dissous', 'Dissolved oxygen', 'µmol/L', 0, 600, 'water'],
  ['conductivity', 'Conductivité', 'Conductivity', 'µS/cm', 0, 60000, 'water'],
  ['salinity', 'Salinité', 'Salinity', 'PSU', 0, 42, 'water'],
  ['tds', 'Solides dissous (TDS)', 'Total dissolved solids (TDS)', 'ppm', 0, 40000, 'water'],
  ['chlorophyll', 'Chlorophylle a', 'Chlorophyll a', 'µg/L', 0, 500, 'water'],
  ['co2', 'CO2', 'CO2', 'ppm', 250, 3000, 'air'],
  ['air_temperature', 'Température de l’air', 'Air temperature', '°C', -40, 50, 'air'],
  ['wind_speed', 'Vent', 'Wind', 'm/s', 0, 60, 'air'],
  ['air_pressure', 'Pression', 'Pressure', 'hPa', 850, 1090, 'air'],
  ['humidity', 'Humidité', 'Humidity', '%', 0, 100, 'air']
].map(([name, label, label_en, unit, min_value, max_value, medium]) => ({ name, label, label_en, unit, min_value, max_value, medium,
  max_step: { temperature: 3, oxygen: 100, conductivity: 200, salinity: 2, tds: 200, chlorophyll: 50, co2: 200,
    air_temperature: 6, wind_speed: 25, air_pressure: 4, humidity: 30 }[name] }));

const R = Obs.demoRandom(7);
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
    for (const k of vars)
      out.push({ time: iso(t), lat, lon, depth_m: z, variable: k, value: +v[k].toFixed(2), instrument_id: instr,
        quality_flag: 1 });
    t += 2000;
  }
  return out;
}

function build() {
  const C = [], M = {};
  const camp = (c, rows) => {
    C.push({ license: 'CC BY 4.0', serial_number: null, checks: null, raw_file: null, review_comment: null,
      submitted_by: 'demo', ...c });
    M[c.id] = rows;
  };

  camp({ id: 'c1', name: 'Transect Ouchy – Évian, profils CTD', organization: 'Sailowtech', kind: 'profile',
    instrument: 'CTD Sailowtech #1', serial_number: 'CTD-SLT-01', calibration_date: '2026-06-20', status: 'validated',
    submitted_at: '2026-07-15T10:00:00Z', description: 'Trois profils pendant la traversée, lac stratifié.' },
    [
    ...cast(46.488, 6.63, '2026-07-14T06:40:00Z', 60, 22.5, 5.9, 11, 3, ['temperature', 'oxygen', 'conductivity'],
      'CTD-SLT-01'),
    ...cast(46.45, 6.605, '2026-07-14T08:15:00Z', 100, 23.1, 5.7, 12, 3, ['temperature', 'oxygen', 'conductivity'],
      'CTD-SLT-01'),
    ...cast(46.414, 6.592, '2026-07-14T09:50:00Z', 60, 23.4, 5.9, 10, 3, ['temperature', 'oxygen', 'conductivity'],
      'CTD-SLT-01')
  ]);

  const track = [];
  for (let i = 0; i < 120; i++) {
    const f = i / 119, t = iso(Date.parse('2026-07-14T06:30:00Z') + f * 3.5 * 36e5);
    const lat = 46.50 + (46.412 - 46.50) * f, lon = 6.627 + (6.592 - 6.627) * f + 0.012 * Math.sin(f * Math.PI);
    track.push({ time: t, lat, lon, depth_m: 0.3, variable: 'temperature',
      value: +(22.3 + 1.2 * f + .4 * Math.sin(f * 9) + nz(.05)).toFixed(2), instrument_id: 'Sonde de surface',
      quality_flag: 1 });
    track.push({ time: t, lat, lon, depth_m: null, variable: 'co2',
      value: +(425 - 18 * f + 8 * Math.sin(f * 6 + 1) + nz(1.5)).toFixed(1), instrument_id: 'Open CO2',
      quality_flag: 1 });
  }
  camp({ id: 'c2', name: 'Transect Ouchy – Évian, surface', organization: 'Sailowtech', kind: 'track',
    instrument: 'Bateau autonome (essai), Open CO2', calibration_date: '2026-06-20', status: 'validated',
    submitted_at: '2026-07-15T10:30:00Z',
    description: 'Température de l’eau et CO2 de l’air en continu pendant la traversée.' },
    track);

  camp({ id: 'c3', name: 'Profils CTD Ouchy – Pully', organization: 'Sailowtech', kind: 'profile',
    instrument: 'CTD Sailowtech #1', serial_number: 'CTD-SLT-01', calibration_date: '2026-06-20', status: 'validated',
    submitted_at: '2026-09-03T09:00:00Z', description: 'Deux profils pour suivre la thermocline en fin d’été.' },
    [
    ...cast(46.497, 6.62, '2026-09-02T07:05:00Z', 50, 19.6, 6.0, 18, 4, ['temperature', 'oxygen', 'conductivity'],
      'CTD-SLT-01'),
    ...cast(46.49, 6.668, '2026-09-02T08:30:00Z', 50, 19.2, 6.0, 19, 4, ['temperature', 'oxygen', 'conductivity'],
      'CTD-SLT-01')
  ]);

  camp({ id: 'c5', name: 'Plongée du 20 novembre au large de Nyon', organization: 'Club de plongée (exemple)',
    kind: 'profile', instrument: 'CTD prêtée par Sailowtech', serial_number: 'CTD-PLG-02',
    calibration_date: '2026-03-02', status: 'pending', submitted_at: '2026-11-21T09:00:00Z', submitted_by: 'club',
    description: 'Profil fait depuis le bateau du club.',
    checks: [{ level: 'ok', text: 'Format standard reconnu : 160 mesures.' },
      { level: 'ok', text: '1 position, toutes dans une zone connue (Léman).' },
      { level: 'ok', text: 'Variables et unités conformes : température de l’eau, conductivité.' },
      { level: 'ok', text: 'Étalonné 9 mois avant les mesures.' }]
  }, cast(46.372, 6.268, '2026-11-20T10:05:00Z', 40, 11.4, 6.1, 27, 5, ['temperature', 'conductivity'], 'CTD-PLG-02')
    .filter(r => r.depth_m % 1 === 0));
  return { C, M };
}

function stationsOf(cid, rows) {
  const g = new Map();
  for (const r of rows) {
    const lat = +r.lat.toFixed(5), lon = +r.lon.toFixed(5), k = lat + ',' + lon;
    let s = g.get(k);
    if (!s) g.set(k,
      s = { campaign_id: cid, lat, lon, t_start: r.time, t_end: r.time, n: 0, max_depth: null, variables: [] });
    s.n++;
    if (r.time < s.t_start) s.t_start = r.time;
    if (r.time > s.t_end) s.t_end = r.time;
    if (r.depth_m != null) s.max_depth = Math.max(s.max_depth ?? 0, r.depth_m);
    if (!s.variables.includes(r.variable)) s.variables.push(r.variable);
  }
  for (const s of g.values()) s.casts = Obs.countCasts(rows.filter(r => Obs.key(r.lat, r.lon) === Obs.key(s.lat, s.lon)));
  return [...g.values()];
}

function demoBackend() {
  const { C, M } = build();
  const pub = C.filter(c => c.status === 'validated');
  return {
    mode: 'demo',
    async settings() { return { ecotaxa_project: 16120, licenses: ['CC BY 4.0', 'CC0 1.0'] }; },
    async catalogue() { return CATALOGUE; },
    async zones() { return ZONES; },
    async sites() { return SITES; },
    async refresh() { return false; },
    async campaigns() { return pub.map(c => ({ ...c, published_at: c.submitted_at,
      ...(c.kind === 'profile' ? { profiles: Obs.countCasts(M[c.id]) } : {}) })); },
    async stations() { return pub.flatMap(c => stationsOf(c.id, M[c.id])); },
    async measurements(cid) { return M[cid] || []; },
    fileUrl: () => null,
    // Contributions en attente : en vrai, les pull requests ouvertes du dépôt de données
    async pending() {
      return C.filter(c => c.status === 'pending')
        .map(c => ({ title: c.name, url: Obs.repoUrl() + '/pulls', created_at: c.submitted_at, by: 'club-plongee' }));
    },
    ...Obs.demoStations(CATALOGUE)
  };
}
  Object.assign(Obs, { demoBackend });
})();
