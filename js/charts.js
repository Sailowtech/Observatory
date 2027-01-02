// Graphiques (Plotly) : profils verticaux et séries temporelles.
(function () {
// Résout une variable CSS (y compris light-dark()) en couleur utilisable par Plotly
function color(name) {
  const s = document.createElement('span');
  s.style.color = `var(${name})`;
  document.body.appendChild(s);
  const c = getComputedStyle(s).color;
  s.remove();
  return c;
}

function layout(extra) {
  const ink = color('--mute'), grid = color('--line');
  const ax = { gridcolor: grid, zeroline: false, linecolor: grid, automargin: true };
  return {
    margin: { l: 56, r: 12, t: 8, b: 44 },
    paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: 'Inter, system-ui, sans-serif', size: 12, color: ink },
    separators: Obs.lang && Obs.lang() === 'en' ? '.,' : ', ', showlegend: false, hovermode: 'closest',
    hoverlabel: { font: { family: 'Inter, sans-serif' } },
    ...extra,
    xaxis: { ...ax, ...(extra.xaxis || {}) },
    yaxis: { ...ax, ...(extra.yaxis || {}) }
  };
}
const OPTS = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'] };

// Axe des valeurs d'un profil. Une eau bien mélangée donne des valeurs presque constantes : on garde une échelle
// minimale pour ne pas transformer le bruit du capteur (quelques centièmes) en zigzags.
function valueAxis(traces, xTitle, unit) {
  const xs = traces.flatMap(t => t.x.map(Number)).filter(Number.isFinite);
  const xaxis = { title: { text: xTitle } };
  if (xs.length) {
    const lo = Math.min(...xs), hi = Math.max(...xs), mid = (lo + hi) / 2;
    const span = unit === '°C' ? .4 : Math.abs(mid) * .01;
    if (hi - lo < span) xaxis.range = [mid - span / 2, mid + span / 2];
  }
  return xaxis;
}

// traces : [{ name, x: valeurs, y: profondeurs, main: bool }]. wide : cadré sur tous les profils, sinon sur le principal
function profileChart(el, traces, xTitle, unit, wide) {
  const acc = color('--acc'), mute = color('--mute');
  const data = traces.map(t => ({
    type: 'scatter', x: t.x, y: t.y, name: t.name,
    mode: t.main && t.x.length < 40 ? 'lines+markers' : 'lines', marker: { size: 5 },
    line: { color: t.main ? acc : mute, width: t.main ? 2.5 : 1.1 }, opacity: t.main
      ? 1
      : traces.length > 8
      ? .4
      : .5,
    hovertemplate: `%{x:.2f} ${unit} ${Obs.L ? Obs.L('at', 'à') : 'à'} %{y:.1f} m<extra>${t.name}</extra>`
  }));
  data.sort((a, b) => (a.line.color === acc) - (b.line.color === acc));
  const main = traces.filter(t => t.main && t.x.length), one = !wide && main.length > 0;
  const xaxis = valueAxis(one ? main : traces, xTitle, unit), yaxis = { title: { text: Obs.L('Depth (m)', 'Profondeur (m)') } };
  if (one) {
    const xs = main[0].x.map(Number), lo = Math.min(...xs), hi = Math.max(...xs), z = Math.max(...main[0].y);
    xaxis.range ||= [lo - (hi - lo) * .08, hi + (hi - lo) * .08];
    yaxis.range = [z * 1.04, 0];
  } else yaxis.autorange = 'reversed';
  Plotly.react(el, data, layout({ xaxis, yaxis }), OPTS);
}

// traces : [{ name, x: dates ISO, y: valeurs }]
function seriesChart(el, traces, yTitle, unit) {
  const acc = color('--acc');
  const data = traces.map((t, i) => ({
    type: 'scatter', mode: t.x.length > 400 ? 'lines' : 'lines+markers', x: t.x, y: t.y, name: t.name,
    line: { color: i ? color('--mute') : color('--brand'), width: 1.8 }, marker: { size: 4 },
    hovertemplate: `%{y:.2f} ${unit}<br>%{x|%d.%m.%Y %H:%M}<extra></extra>`
  }));
  Plotly.react(el, data, layout({ xaxis: { type: 'date' }, yaxis: { title: { text: yTitle } } }), OPTS);
}

// Série d'une station : ligne des mesures valables, bande min–max pour les moyennes,
// points douteux (orange) et mauvais (croix rouges) par-dessus.
// d : { x, y, lo?, hi?, flagged: [{ x, y, flag, reason }] }
function stationChart(el, d, yTitle, unit) {
  const brand = color('--brand'), warn = color('--warn'), err = color('--err');
  const data = [];
  if (d.lo) {
    data.push({ type: 'scatter', mode: 'lines', x: d.x, y: d.lo, line: { width: 0 }, hoverinfo: 'skip',
      connectgaps: false });
    data.push({ type: 'scatter', mode: 'lines', x: d.x, y: d.hi, line: { width: 0 }, fill: 'tonexty',
      fillcolor: 'rgba(11,79,108,.14)', hoverinfo: 'skip', connectgaps: false });
  }
  data.push({ type: 'scatter', mode: d.x.length > 300 ? 'lines' : 'lines+markers', x: d.x, y: d.y, connectgaps: false,
    line: { color: brand, width: 1.8 }, marker: { size: 4 },
    hovertemplate: `%{y:.2f} ${unit}<br>%{x|%d.%m.%Y %H:%M}<extra>${d.lo ? 'moyenne' : ''}</extra>` });
  for (const [f, name, col, sym] of [[3, 'douteux', warn, 'circle'], [4, 'mauvais', err, 'x']]) {
    const p = (d.flagged || []).filter(m => m.flag === f);
    if (p.length)
      data.push({ type: 'scatter', mode: 'markers', x: p.map(m => m.x), y: p.map(m => m.y),
        text: p.map(m => m.reason || ''),
      marker: { color: col, size: f === 4 ? 7 : 6, symbol: sym, line: { width: f === 4 ? 1.5 : 0, color: col } },
      hovertemplate: `%{y:.2f} ${unit}<br>%{x|%d.%m.%Y %H:%M}<br>${name} : %{text}<extra></extra>` });
  }
  Plotly.react(el, data, layout({ xaxis: { type: 'date' }, yaxis: { title: { text: yTitle } } }), OPTS);
}

// Profils d'un même lieu à des dates différentes : du plus ancien (clair) au plus récent (foncé).
// traces : [{ name, x: valeurs, y: profondeurs }] triées par date
function timeProfilesChart(el, traces, xTitle, unit) {
  const a = [168, 214, 226], b = [7, 43, 93], n = traces.length;
  const col = i => {
    const f = n > 1 ? i / (n - 1) : 1;
    return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`;
  };
  const data = traces.map((t, i) => ({
    type: 'scatter', mode: 'lines', x: t.x, y: t.y, name: t.name,
    line: { color: col(i), width: 2.2 },
    hovertemplate: `%{x:.2f} ${unit} ${Obs.L ? Obs.L('at', 'à') : 'à'} %{y:.1f} m<extra>${t.name}</extra>`
  }));
  const xaxis = valueAxis(traces, xTitle, unit);
  // au-delà de 8 profils la légende prend trop de place : la date reste au survol
  Plotly.react(el, data,
    layout({ showlegend: n <= 8, legend: { orientation: 'h', x: 0, y: -0.32, yanchor: 'top', font: { size: 11 } },
      margin: { l: 56, r: 12, t: 8, b: n <= 8 ? 96 : 48 },
    xaxis, yaxis: { title: { text: Obs.L('Depth (m)', 'Profondeur (m)') }, autorange: 'reversed' } }), OPTS);
}

// Échantillons d'une campagne pour un composé : une barre par échantillon (null = non détecté)
// items : [{ name, value, doubtful, main }]
function samplesChart(el, items, yTitle, unit) {
  const acc = color('--acc'), base = color('--brand');
  const x = items.map(i => i.name), y = items.map(i => i.value ?? 0);
  const data = [{
    type: 'bar', x, y,
    marker: { color: items.map(i => i.main ? acc : base), opacity: items.map(i => i.doubtful ? .35 : i.main ? 1 : .8) },
    text: items.map(i => i.value == null ? (i.main ? '<b>n.d.</b>' : 'n.d.') : ''), textposition: 'outside',
      cliponaxis: false,
    textfont: { color: items.map(i => i.main ? acc : color('--mute')) },
    customdata: items.map(i => i.value == null
      ? Obs.L('not detected', 'non détecté')
      : (+i.value.toPrecision(3)).toLocaleString(Obs.loc()) + ' ' + unit
        + (i.doubtful ? Obs.L(' (doubtful)', ' (douteuse)') : '')),
    hovertemplate: '%{customdata}<extra>%{x}</extra>'
  }];
  Plotly.react(el, data, layout({ margin: { l: 56, r: 12, t: 16, b: 96 }, bargap: .25,
    xaxis: { tickangle: -45, tickfont: { size: 10 }, type: 'category', tickvals: x,
      ticktext: items.map(i => i.main ? `<b><span style="color:${acc}">${i.name}</span></b>` : i.name) },
        yaxis: { title: { text: yTitle }, rangemode: 'tozero' } }),
        OPTS);
}

// Composition des échantillons (plancton) : une barre empilée par échantillon, un segment par groupe (part en %,
// ou quantité dans l'unité donnée).
// samples : [{ name, main, shares: { clé: % } }] ; groups : [{ key, label }], 5 au plus dans l'ordre fixe des couleurs,
// plus « _other » en gris.
const GROUP_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'], OTHER_COLOR = '#5b6673';
function compositionChart(el, samples, groups, unit = '%') {
  const acc = color('--acc'), x = samples.map(s => s.name);
  const flat = x.length < 5 && x.some(n => n.includes('<br>'));   // noms sur plusieurs lignes : écrits droit
  const data = groups.map((g, i) => ({
    type: 'bar', name: g.label, x, y: samples.map(s => s.shares[g.key] || 0),
    marker: { color: g.color || (g.key === '_other' ? OTHER_COLOR : GROUP_COLORS[i]),
      line: { color: '#ffffff', width: 2 } },
    hovertemplate: `${g.label} : %{y:.1f} ${unit}<extra>%{x}</extra>`.replace(' : ', Obs.L(': ', ' : '))
  }));
  Plotly.react(el, data, layout({ barmode: 'stack', bargap: .25, showlegend: true,
    legend: { orientation: 'h', x: 0, y: -0.42, yanchor: 'top', font: { size: 11 }, traceorder: 'normal' },
    margin: { l: 48, r: 12, t: 8, b: 120 },
    xaxis: { tickangle: flat ? 0 : -45, tickfont: { size: 10 }, type: 'category', tickvals: x,
      ticktext: samples.map(s => s.main ? `<b><span style="color:${acc}">${s.name}</span></b>` : s.name) },
    yaxis: { title: { text: unit }, ...(unit === '%' ? { range: [0, 100] } : { rangemode: 'tozero' }) } }), OPTS);
}

const resizeCharts = root => root.querySelectorAll('.js-plotly-plot').forEach(el => Plotly.Plots.resize(el));
  Object.assign(Obs,
    { profileChart, seriesChart, stationChart, timeProfilesChart, samplesChart, compositionChart, GROUP_COLORS,
      OTHER_COLOR, resizeCharts });
})();
