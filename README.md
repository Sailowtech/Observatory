# Sailowtech Observatory

Sailowtech's open-data site: measurements from Lake Geneva (CTD, Open SeaO2, weather station,
autonomous boat) and from partners, checked, mapped and downloadable.

- **Map**: CTD profiles, boat tracks coloured by the measured value, lab samples, plankton (PlanktoScope
  images sorted on EcoTaxa, in green), stations with
  their latest value, and monitored sites that group the measurements (CTD profiles, samples, plankton) taken in the same
  place. Zooming in goes from the lake to its sectors (`sectors.json` in the data repository: Haut-Lac,
  Morges – Lausanne…), then to the sites and the points.
- **Continuous stations**: history of the instruments and their calibrations, quality control,
  charts over 24 h, 7 days, 30 days or 1 year.
- **Charts**: depth profiles (with thermocline detection), time series, profiles of a site over time,
  sample comparisons.
- **Contribute**: you drop a CSV (standard format or Sailowtech CTD export), the site checks it,
  then opens the GitHub form already filled in. A validator reviews it before publication.
  The **Plankton** tab (`#contribuer/plancton`) does the same for plankton sorted on EcoTaxa: no file.
  A drop-down lists the samples of the EcoTaxa project not yet on the Observatory, grouped by the
  start of their name (one group = one outing). The site reads them on EcoTaxa's public API (dates,
  positions, share of images checked by a person) and opens the *plancton.yml* form.
- **One page per dataset**, with its own address (`#fiche/campagne/<id>`,
  `#fiche/station/<short-name>`): Chart, Data, Download, Reproduce (instrument, calibration,
  original file, checks, code used) and Information (citation) tabs.
- **Report a problem**: each dataset page opens a prefilled GitHub form.
- **Tools** (`#outils`): the instruments Sailowtech builds, their state, authors and links to their plans.
- **About** (`#apropos`): who Sailowtech is, what is measured, how a measurement gets published.
- **English or French**: English by default, the EN / FR button in the header switches the
  interface (the choice is remembered in the browser). Campaign and site names and descriptions
  stay in the language their author wrote them in.

## How it is built

Two repositories, everything on GitHub, no server and no database:

```
Sailowtech/Observatory       the site's code          ──► GitHub Pages: sailowtech.github.io/Observatory/
Sailowtech/Observatory-data  the data (CSV, JSON)     ──► GitHub Pages: sailowtech.github.io/Observatory-data/
                              forms, Actions                (index.json and files, read by the site)
```

- **Permissions** are set per repository: validators write to the data, not to the site.
- **A contribution** = an issue (form) → a bot checks it and opens a pull request →
  a validator accepts → the data are published a minute later.
- **A station** (Raspberry Pi) pushes its measurements to the data repository every hour, with
  a deploy key limited to that repository.
- The **checks** use the same code (`js/csv.js` in this repository) on the site and in the
  data repository's Actions.

How the data repository works is described in its own README.

| Folder | Content |
|---|---|
| `index.html`, `css/` | the pages |
| `js/app/` | the pages, one file per subject (list below) |
| `js/i18n.js` | language switch (English by default, French); `L('English', 'Français')` in the scripts |
| `js/csv.js` | file reading (standard format and CTD export), checks, averages; also used by the data repository's Actions |
| `js/map.js`, `js/charts.js` | map (Leaflet; by default an Esri grey basemap with the recoloured swissBATHY3D lake relief) and charts (Plotly) |
| `js/data.js` | reading the published data, links to the GitHub forms |
| `js/demo.js`, `js/demo-stations.js` | demo mode: sample data, when `DATA_URL` is empty |
| `js/config.js` | data address, repositories, initial map view |
| `tools/station_upload.py` | script to run on a station's device |
| `tests/` | automatic test: opens every page in a real browser and reports errors |
| `.github/workflows/deploy.yml` | runs the test, then publishes the site on GitHub Pages, at each push to `main` |

No build step: edit the files and push. The comments in the code are in French.

## Taking over the project

You need to know some HTML, CSS and JavaScript; there is no framework to learn. Start with
`js/app/state.js`: it lists everything the pages share (the `S` object), with a comment on each line.

### Where things are

| File in `js/app/` | Subject |
|---|---|
| `common.js` | number, date and text formatting, small pieces of page |
| `state.js` | shared state, access to campaigns, stations, sites and lake areas |
| `plankton.js` | plankton: taxon colours, composition charts, the map's Plankton mode, sample panel |
| `map-view.js` | Map page: filters, points, labels, selection |
| `panel.js` | panel next to the map: latest campaigns, profiles, tracks |
| `stations.js` | continuous stations: panel, page, setting a period aside |
| `sites.js` | monitored sites: panel and page |
| `datasets.js` | dataset pages and their tabs, Campaigns page, download, citation |
| `contribute.js` | Contribute page: the measurements and plankton forms |
| `main.js` | start-up, navigation, language, buttons, refresh |

Each file begins with the names it takes from the others (`const { … } = Obs;`) and ends with those it
provides (`Object.assign(Obs, { … });`). `index.html` loads them in the order of this table,
from `common.js` to `main.js`: a file can only take names from files loaded before it. To call a function
from a file loaded later, write `Obs.name()` inside a function.

### Common tasks

| To do | Where |
|---|---|
| Add or correct a campaign, a station, a site | data repository only; the site follows |
| Add a lake | one line in `zones.json` (data repository), with its English name (`name_en`) |
| Add a taxon | one line in `variables.json` (data repository): names, group and EcoTaxa class numbers |
| Give a taxon its own colour | `MAIN_TAXA` in `js/app/plankton.js`, in the order of `GROUP_COLORS` (`js/charts.js`) |
| Change a map symbol | its drawing in `index.html` (`mk-profile`, `mk-sample`, `mk-plankton`), its colour at the top of `css/style.css` |
| Add a measured quantity | one line in `variables.json` (data repository), with its English name (`label_en`) |
| Change our EcoTaxa project or the licences offered | `settings.json` in the data repository, then its two GitHub forms: its publication stops and says which line if one is forgotten |
| Change a fixed text (About, Data…) | `index.html`, in both languages |
| Add a page | a `<section id="v-name">` and a menu link in `index.html`, its name in `VIEWS` (`js/app/main.js`), and a step in `tests/` |

Nothing else to update: when publishing, `deploy.yml` adds the version to the address of each script and of the
stylesheet, so visitors never keep an old file. The colours shared by the pages and the map are written once, at the
top of `css/style.css`.

`js/csv.js` must keep its name and place: the data repository's Actions read it.

Copies kept on purpose: the demo mode has its own small catalogue (`js/demo.js`), to work without the data
repository; the fields of the Contribute page match those of the GitHub forms; and the EcoTaxa checks exist twice,
on the site to answer at once (`js/app/contribute.js`) and in the bot, which decides (`tools/import/plankton.py`).

### Testing

```
node tests/site.mjs
```

It needs Node 22 or later and Chrome or Edge, nothing to install. It opens every page, in English and in
French, with the published data and with the sample data, and stops on a script error, an empty page or an
`undefined` in a text. It takes about a minute.

GitHub runs the same test at each push to `main` and on each pull request. If it fails, the site online stays
as it was: the *Actions* tab says which page and which step.

## Translating

- In `index.html`: one element per language, the other is hidden by the CSS
  (`<p data-l="en">…</p><p data-l="fr">…</p>`), or, for a short text, an option or an attribute,
  the English text in the element and the French one in `data-fr`, `data-fr-placeholder`,
  `data-fr-aria-label`…
- In the scripts: `L('English text', 'Texte français')`.
- Names of quantities, taxa and lakes: in the data repository, French and English side by side
  (`variables.json`, `zones.json`, `sectors.json`).
- The checks in `js/csv.js` follow the site's language; run by the data repository's bot, they
  stay in French, like the GitHub forms.

## Running locally

Double-clicking `index.html` is enough (an internet connection is needed for the map and the
libraries). As long as `DATA_URL` is empty in `js/config.js`, the site runs in **demo mode**.

The scripts are classic scripts (not ES modules), loaded in order by `index.html`;
each one publishes its functions in the global `Obs` object.

## Going online (once)

With a free GitHub organisation, Pages only works for **public** repositories. Both
repositories must therefore be public, which suits open data.

### 1. The site

1. `Sailowtech/Observatory` repository public (*Settings > General > Change visibility*).
2. **Settings > Pages**: *Source* = **GitHub Actions**. The `deploy.yml` workflow then publishes
   the site at each push to `main`.
3. The site is online at `https://sailowtech.github.io/Observatory/` (mind the capital letter:
   the address follows the repository name). A domain name (for example `data.sailowtech.ch`) can
   be added on the same page.

### 2. The data

1. Create the public `Sailowtech/Observatory-data` repository and push the `Observatory-data` folder to it.
2. Follow the "Setup" part of its README: Pages through Actions, bot permissions,
   protection of `main`, validators team.
3. In this repository's `js/config.js`: `DATA_URL: 'https://sailowtech.github.io/Observatory-data/'`,
   then push. The site leaves demo mode.

## Stations

A station's folder in the data repository: `stations/<short-name>/station.json` (position,
instruments, calibrations) and `stations/<short-name>/data/YYYY-MM.csv` (raw measurements).

On the device:

1. Create an SSH key: `ssh-keygen -t ed25519 -f ~/.ssh/observatory_station -N ""`.
2. In the data repository on GitHub, **Settings > Deploy keys > Add deploy key**: paste
   `~/.ssh/observatory_station.pub`, tick **Allow write access**. One key per station: if
   the device is lost, its key is deleted and nothing else is affected.
3. Clone the data repository with this key:
   `GIT_SSH_COMMAND="ssh -i ~/.ssh/observatory_station" git clone git@github.com:Sailowtech/Observatory-data.git`
4. Copy `tools/station_upload.py` and `tools/station.env.example` (renamed `station.env`, to
   fill in), write the `read_sensors()` function for your sensors, then:

   ```
   python3 station_upload.py --test   # adds a simulated measurement and sends it
   python3 station_upload.py          # loops; start it at boot (systemd or cron @reboot)
   ```

Measurements are written on the device every 10 minutes and sent every hour. Without a
network, they wait and leave when the connection is back. Quality control is done at
publication: **4 bad** outside the plausible range, **3 doubtful** sudden jump or the same value
6 times in a row (stuck sensor), **1 good** otherwise. A validator sets a whole period aside from
the station's page (*Set a period aside*), which edits `flags.csv` on GitHub.

## Data format

One row per measurement ("long" format), `,` or `;` separator:

```
time_utc,lat,lon,depth_m,variable,value,unit,instrument_id
2026-07-14T08:40:00Z,46.4880,6.6300,12.5,temperature,21.84,°C,CTD-SLT-01
```

- `time_utc` always in UTC; `lat`, `lon` in decimal degrees; `depth_m` empty for the surface.
- `variable` and `unit` must match the catalogue (`variables.json` in the data repository):
  `temperature` °C, `oxygen` µmol/L, `conductivity` µS/cm, `salinity` PSU, `tds` ppm,
  `chlorophyll` µg/L, `co2` ppm, `air_temperature` °C, `wind_speed` m/s, `air_pressure` hPa, `humidity` %,
  and PFAS compounds in ng/g for lab samples (`pfos`, `pfoa`…).
- The CSV export of the CTD interface is recognised as is. If the position was not entered,
  it is given in the form.
- For the Make CTD, whose conductivity is raw, the charts also show it at 25 °C (1.91 % per °C), computed by the site:
  the files only hold the measured value.
- **The CTD does not have a pressure sensor yet**: without depth, its measurements are shown
  against time.

Quality flag: 1 good, 3 doubtful, 4 bad.

## Reading the data in code

Everything is plain files, no account or key needed:

```python
import pandas as pd, requests

BASE = "https://sailowtech.github.io/Observatory-data/"
index = requests.get(BASE + "index.json").json()          # campaigns, stations, catalogue

c = index["campaigns"][0]
df = pd.read_csv(BASE + f"campaigns/{c['id']}/data.csv")

st = index["stations"][0]                                  # one file per month
s = pd.concat(pd.read_csv(BASE + f"stations/{st['slug']}/{m}.csv") for m in st["months"])
s = s[s.quality_flag == 1]
```

## Later

- A DOI per data version through Zenodo, linked to the data repository.
- Submitting directly from the site, without the GitHub form: a small online function
  (Cloudflare Workers) and a GitHub App limited to the data repository.
- The autonomous boat: split its outings into missions and draw them as tracks.
- Alerts when a station has been silent for more than a few hours.
- NetCDF export for Datalakes (Eawag).

## Author

Designed and developed by **Tom Romand** ([@Stadivarius](https://github.com/Stadivarius)) for the
[Sailowtech](https://sailowtech.ch) association. To cite the site, use GitHub's "Cite this repository"
button (from [CITATION.cff](CITATION.cff)); to cite data, use the citation given on each dataset's page.

## Licence

The code of this site is under the [MIT licence](LICENSE): free to reuse, modify and redistribute,
keeping the copyright notice. Not covered: the Sailowtech logo (`img/logo-sailowtech.png`), which
remains the association's; the libraries loaded from their own servers (Leaflet, BSD-2-Clause;
Plotly, MIT); and the base maps (Esri, swisstopo, OpenStreetMap contributors), which follow their
providers' terms. The data shown come from [Observatory-data](https://github.com/Sailowtech/Observatory-data),
each dataset under its own licence. The logo and the photos in `img/` belong to
Sailowtech and are not covered by the MIT licence, except `img/sailowctd-labo.jpg` (Max Peseux and Tom Romand)
and `img/sailowbuoy-lac.jpg` (Sara Maisonhaute), cropped from the repositories of these tools, under CC BY 4.0. `img/open-seao2-lac.jpg` is cropped from the cover of the
Open SeaO2 report by Raphaëlle Simonet (EPFL, June 2026).
