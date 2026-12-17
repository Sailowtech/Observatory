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
    separators: ', ', showlegend: false, hovermode: 'closest',
    hoverlabel: { font: { family: 'Inter, sans-serif' } },
    ...extra,
    xaxis: { ...ax, ...(extra.xaxis || {}) },
    yaxis: { ...ax, ...(extra.yaxis || {}) }
  };
}
const OPTS = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'] };

// traces : [{ name, x: valeurs, y: profondeurs, main: bool }]
function profileChart(el, traces, xTitle, unit) {
  const acc = color('--acc'), mute = color('--mute');
  const data = traces.map(t => ({
    type: 'scatter', mode: 'lines', x: t.x, y: t.y, name: t.name,
    line: { color: t.main ? acc : mute, width: t.main ? 2.5 : 1.2 }, opacity: t.main ? 1 : .45,
    hovertemplate: `%{x:.2f} ${unit} à %{y:.1f} m<extra>${t.name}</extra>`
  }));
  data.sort((a, b) => (a.line.color === acc) - (b.line.color === acc));
  Plotly.react(el, data, layout({ xaxis: { title: { text: xTitle } }, yaxis: { title: { text: 'Profondeur (m)' }, autorange: 'reversed' } }), OPTS);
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
    data.push({ type: 'scatter', mode: 'lines', x: d.x, y: d.lo, line: { width: 0 }, hoverinfo: 'skip', connectgaps: false });
    data.push({ type: 'scatter', mode: 'lines', x: d.x, y: d.hi, line: { width: 0 }, fill: 'tonexty', fillcolor: 'rgba(11,79,108,.14)', hoverinfo: 'skip', connectgaps: false });
  }
  data.push({ type: 'scatter', mode: d.x.length > 300 ? 'lines' : 'lines+markers', x: d.x, y: d.y, connectgaps: false,
    line: { color: brand, width: 1.8 }, marker: { size: 4 },
    hovertemplate: `%{y:.2f} ${unit}<br>%{x|%d.%m.%Y %H:%M}<extra>${d.lo ? 'moyenne' : ''}</extra>` });
  for (const [f, name, col, sym] of [[3, 'douteux', warn, 'circle'], [4, 'mauvais', err, 'x']]) {
    const p = (d.flagged || []).filter(m => m.flag === f);
    if (p.length) data.push({ type: 'scatter', mode: 'markers', x: p.map(m => m.x), y: p.map(m => m.y), text: p.map(m => m.reason || ''),
      marker: { color: col, size: f === 4 ? 7 : 6, symbol: sym, line: { width: f === 4 ? 1.5 : 0, color: col } },
      hovertemplate: `%{y:.2f} ${unit}<br>%{x|%d.%m.%Y %H:%M}<br>${name} : %{text}<extra></extra>` });
  }
  Plotly.react(el, data, layout({ xaxis: { type: 'date' }, yaxis: { title: { text: yTitle } } }), OPTS);
}

const resizeCharts = root => root.querySelectorAll('.js-plotly-plot').forEach(el => Plotly.Plots.resize(el));
  Object.assign(Obs, { profileChart, seriesChart, stationChart, resizeCharts });
})();
