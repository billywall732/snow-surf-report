// The Surf tab: everything specific to beaches. The shared parts (pins, list,
// detail view, map) come from places.js.
import { dayChart, svg, timeChart } from './charts.js';
import { setTideLevel } from './background.js';
import { createPlacesTab, stateFilter, tilesEl } from './places.js';
import { arrow, ico } from './icons.js';
import { nextAlertCard, notifyButton } from './alerts.js';
import { loadRider, openProfile } from './rider.js';
import { distanceMi, surfBlockers } from './recommend.js';
import { uvAdvice, waterTemp, wetsuitFor } from './gear.js';
import { fitDays, hasProfile, onProfileChange, profileText, setSkills } from './skill.js';
import {
  add, chartSlot, compass, dataTable, drawCharts, formatShortDate, formatTime,
  h, num, ok, unavailable,
} from './ui.js';

const AREAS = ['Southern California', 'Central & NorCal', 'Pacific Northwest', 'Hawaii', 'Gulf Coast', 'Southeast', 'Mid-Atlantic', 'Northeast'];
const STATE_CODES = new Set(['ca', 'or', 'wa', 'hi', 'tx', 'fl', 'sc', 'nc', 'va', 'md', 'nj', 'ny', 'ri', 'ma', 'nh', 'me']);

let section;
let tab;
let tideStationId = null; // station shown in the "Today's tide" card
let tideBeachId = null;
// Collapsed to one line ("next high · next low") until you tap it for the chart
const tideCard = h('details', { class: 'card tide' });
tideCard.addEventListener('toggle', () => { if (tideCard.open) drawCharts(); }); // charts draw once visible

const waveFt = (s) => (ok(s.waves) ? s.waves.data.heightFt ?? 0 : 0);
// Period: the buoy's measured one if it's reporting, else the model's (same rule as the rating)
const period = (s) => (ok(s.buoy) && s.buoy.data.dominantPeriodS) || (ok(s.waves) ? s.waves.data.periodS : null);

function matches(s, q) {
  if (STATE_CODES.has(q)) return s.region.toLowerCase() === q;
  return s.name.toLowerCase().includes(q) || (s.city ?? '').toLowerCase().includes(q) || (s.area ?? '').toLowerCase().includes(q);
}

export function renderSurf(surfSection) {
  section = surfSection;
  setSkills(section.skills);
  tab = createPlacesTab({
    key: 'surf',
    panelId: 'panel-surf',
    section,
    words: {
      one: 'beach',
      many: 'beaches',
      mine: 'My beaches',
      all: 'All beaches',
      allNote: `${section.items.length} US surf spots`,
    },
    pinKey: 'ssr-surf-pinned',
    listKey: 'ssr-surf-list-v3', // (v3: redesign; best rating first, filter chips)
    filters: [
      { id: 'area', label: 'Area', allLabel: 'All areas', options: AREAS, test: (s, v) => s.area === v },
      stateFilter(section.items),
    ],
    lookAhead: true,
    sorts: [
      { value: 'rating', label: 'Best rating', compare: (a, b) => (b.rating.score ?? 0) - (a.rating.score ?? 0) || (period(b) ?? 0) - (period(a) ?? 0) },
      { value: 'name', label: 'A–Z', compare: () => 0 }, // (ties are always broken A–Z)
      { value: 'waves', label: 'Biggest waves', compare: (a, b) => waveFt(b) - waveFt(a) },
      { value: 'period', label: 'Longest period', compare: (a, b) => (period(b) ?? 0) - (period(a) ?? 0) },
    ],
    searchPlaceholder: 'Search by beach, town or state',
    matches,
    rowMeta: (s) => {
      const w = ok(s.wind) ? s.wind.data : null;
      const t = waterTemp(s);
      const mi = milesAway(s);
      return [
        w ? [arrow(w.directionDeg), `${w.speedMph} mph ${REL[w.relative] ?? w.relative}`] : null,
        t ? [ico('drop'), `${t.f}°`] : null,
        mi != null ? [ico('pin'), `${mi} mi`] : null,
      ];
    },
    rowValue: (s) => (ok(s.waves) ? [`${s.waves.data.heightFt} ft`, `@ ${num(period(s), ' s')}`] : ['—', 'no wave data']),
    week: waveWeek,
    tiles: surfTiles,
    summary: (s) => {
      const w = ok(s.wind) ? ` with ${s.wind.data.speedMph} mph ${s.wind.data.relative} wind` : '';
      return ok(s.waves) ? `${s.waves.data.heightFt} ft at ${num(period(s), ' s')}${w}.` : s.rating.reason;
    },
    detailPill: (s) => (s.beachFacingDeg != null ? h('span', { class: 'pill' }, `Faces ${compass(s.beachFacingDeg)} (${s.beachFacingDeg}°)`) : null),
    detailBody,
    detailButtons: (s) => notifyButton('surf', s),
    afterMine: (pinnedIds) => [drawTideCard(pinnedIds)],
    mapLabel: 'surf spots',
    after: () => nextAlertCard('surf'),
  });
  // When your levels/boards change (here or on the Notifications page), re-filter.
  onProfileChange(() => tab.refreshList());
  return tab;
}

// ---------- The redesign's tiles, week and row numbers ----------

const REL = { offshore: 'off', onshore: 'on', 'cross-shore': 'cross' };
const hour12 = (hr) => `${hr % 12 || 12} ${hr >= 12 ? 'PM' : 'AM'}`;
function milesAway(s) {
  const r = loadRider();
  return r.home ? distanceMi(r.home, s) : null;
}

// Wave height for the next 7 days (bold on days 3 ft+ at 11 s+; shortcut: no per-day rating in the data)
function waveWeek(s) {
  if (!ok(s.waves) || !s.waves.data.days?.length) return null;
  const days = s.waves.data.days.slice(0, 7);
  return {
    label: 'Wave height this week',
    vals: days.map((d) => d.ft),
    dates: days.map((d) => d.date),
    color: 'var(--water)',
    hot: (v, i) => v >= 3 && (days[i].s ?? 0) >= 11,
    fmt: (v) => (v == null ? '–' : Number(v).toFixed(1)),
  };
}

function surfTiles(s, { detail = false } = {}) {
  const w = ok(s.waves) ? s.waves.data : null;
  const wind = ok(s.wind) ? s.wind.data : null;
  const g = gear(s);
  const st = section.tideStations[s.tideStation];
  const tide = nextTides(st);
  const first = tide && [tide.high, tide.low].filter(Boolean).sort((a, b) => Date.parse(a.t) - Date.parse(b.t))[0];
  const second = tide && [tide.high, tide.low].find((e) => e && e !== first);
  const win = wind?.days?.[0]?.window;
  const uvTip = g.uv != null ? uvAdvice(g.uv) : null;
  const rip = ok(s.rip) ? s.rip.data.risk : null;
  return [
    { k: 'Waves', icon: ico('wave'), c: 'var(--water)', v: w ? `${w.heightFt} ft` : '—', s: w ? `@ ${num(period(s), ' s')}` : 'No data' },
    { k: 'Swell', icon: arrow(w?.directionDeg), c: 'var(--water)', v: w ? compass(w.directionDeg) : '—', s: w ? `from ${w.directionDeg}°` : '' },
    { k: 'Wind', icon: arrow(wind?.directionDeg), v: wind ? `${wind.speedMph} mph` : '—', s: wind ? wind.relative[0].toUpperCase() + wind.relative.slice(1) : 'No data', tone: wind?.relative === 'offshore' ? 'good' : wind?.relative === 'onshore' ? 'warn' : '', title: wind ? `Gusts ${wind.gustMph} mph` : '' },
    { k: 'Water', icon: ico('drop'), c: 'var(--water)', v: g.t ? `${g.t.f}°` : '—', s: g.suit?.suit ?? '' },
    { k: 'Air', icon: ico('temp'), c: 'var(--look)', v: g.air != null ? `${g.air}°` : '—', s: g.airHigh != null ? `High ${g.airHigh}°` : '' },
    { k: 'UV', icon: ico('sun'), c: 'var(--look)', v: g.uv != null ? String(Math.round(g.uv)) : '—', s: uvTip?.level ?? 'No data', tone: g.uv >= 6 ? 'warn' : '' },
    first
      ? { k: first.type === 'H' ? 'High tide' : 'Low tide', icon: ico('tide'), c: 'var(--water)', v: formatTime(first.t, st.timezone), s: second ? `${second.type === 'H' ? 'High' : 'Low'} ${formatTime(second.t, st.timezone)}` : `${first.ft.toFixed(1)} ft` }
      : { k: 'Tide', icon: ico('tide'), c: 'var(--water)', v: '—', s: 'No station' },
    { k: 'Best', icon: ico('clock'), c: 'var(--go)', v: win?.from != null ? `${hour12(win.from)}–${hour12(win.to)}` : '—', s: win?.from != null ? 'Cleanest wind' : 'No clean window', tone: win?.from != null ? 'good' : '' },
    // Rip current risk from the NWS surf zone forecast; only in the detail view, and only where the NWS gives one
    detail && rip ? { k: 'Rip current', icon: ico('flag'), c: rip === 'Low' ? 'var(--go)' : 'var(--look)', v: rip, s: 'NWS risk today', tone: rip === 'Low' ? '' : 'warn' } : null,
  ];
}

// ---------- Tides ----------

const ms = (iso) => Date.parse(iso);

// The next high and low from now. If the report is old enough that none are
// left, the day's own high and low (better than showing blanks).
function nextTides(station) {
  if (!ok(station)) return null;
  const { events } = station.data;
  const upcoming = events.filter((e) => ms(e.t) > Date.now());
  const find = (type) => upcoming.find((e) => e.type === type) ?? events.find((e) => e.type === type);
  return { high: find('H'), low: find('L') };
}

// Today's tide curve for one station, with highs/lows labelled and a "Now" line.
function tideChart(st) {
  const tz = st.timezone;
  const { curve, events, date } = st.data;
  const start = ms(curve[0].t);
  const end = ms(curve.at(-1).t);
  const todays = events.filter((e) => ms(e.t) >= start && ms(e.t) <= end);
  const hourTick = (hr) => {
    const p = curve.find((c) => Number(c.t.slice(11, 13)) === hr && c.t.slice(14, 16) === '00');
    return p && { x: ms(p.t), label: hr === 0 ? '12a' : hr === 12 ? '12p' : hr < 12 ? `${hr}a` : `${hr - 12}p` };
  };
  return [
    chartSlot((el) => timeChart(el, {
      title: `Tide at ${st.name} on ${formatShortDate(date)}: ` +
        todays.map((e) => `${e.type === 'H' ? 'high' : 'low'} ${e.ft} feet at ${formatTime(e.t, tz)}`).join(', ') + '.',
      points: curve.map((c) => ({ x: ms(c.t), y: c.ft, t: c.t })),
      xDomain: [start, end],
      xTicks: [0, 6, 12, 18].map(hourTick).filter(Boolean),
      unit: ' ft',
      area: true,
      markers: todays.map((e) => ({
        x: ms(e.t), y: e.ft, below: e.type === 'L',
        label: `${e.type === 'H' ? 'High' : 'Low'} ${formatTime(e.t, tz)}`,
      })),
      nowX: Date.now(),
      height: 190,
      tooltip: (p) => `${formatTime(p.t, tz)} · ${p.y.toFixed(1)} ft`,
    })),
    dataTable(`Tides at ${st.name}`, ['Tide', 'Time', 'Height'],
      todays.map((e) => [e.type === 'H' ? 'High' : 'Low', formatTime(e.t, tz), `${e.ft.toFixed(1)} ft`])),
  ];
}

// "Today's tide" card: one pinned beach at a time, in the user's pin order.
let lastPinned = [];
function drawTideCard(pinnedIds = lastPinned) {
  lastPinned = pinnedIds;
  const pinnedSpots = pinnedIds.map((id) => section.items.find((s) => s.id === id));
  if (!pinnedSpots.length) {
    tideBeachId = null;
    tideCard.replaceChildren(
      h('summary', { class: 'tide-summary' }, h('span', { class: 'tide-title' }, "Today's tide"), h('span', { class: 'tide-next' }, 'Pin a beach to see its tide')),
      h('p', { class: 'fine' }, 'Pin a beach to see its tide here.'));
    return tideCard;
  }
  if (!pinnedSpots.some((s) => s.id === tideBeachId)) tideBeachId = pinnedSpots[0].id;
  const beach = pinnedSpots.find((s) => s.id === tideBeachId);
  tideStationId = beach.tideStation;
  const st = section.tideStations[beach.tideStation];
  const step = (direction) => {
    const index = pinnedSpots.findIndex((s) => s.id === tideBeachId);
    tideBeachId = pinnedSpots[(index + direction + pinnedSpots.length) % pinnedSpots.length].id;
    drawTideCard();
    drawCharts();
  };
  const previous = h('button', { type: 'button', class: 'stepper-arrow', 'aria-label': 'Previous pinned beach', hidden: pinnedSpots.length < 2 }, '‹');
  const nextBeach = h('button', { type: 'button', class: 'stepper-arrow', 'aria-label': 'Next pinned beach', hidden: pinnedSpots.length < 2 }, '›');
  previous.addEventListener('click', () => step(-1));
  nextBeach.addEventListener('click', () => step(1));
  const switcher = h('div', { class: 'beach-stepper', role: 'group', 'aria-label': 'Select a pinned beach' },
    previous, h('span', { class: 'beach-stepper-name', title: beach.name }, beach.name), nextBeach);

  // The one-line summary: next high and low at the chosen station
  const next = nextTides(st);
  const at = (e) => (e ? formatTime(e.t, st.timezone) : '—');
  const body = h('div', { class: 'tide-body' }, h('div', { class: 'tide-head' }, h('p', { class: 'region' }, `${beach.city ?? beach.name}, ${beach.region}`), switcher));
  if (!ok(st)) {
    add(body, unavailable('Tide predictions', st));
  } else {
    add(body, tideChart(st),
      h('p', { class: 'fine' }, `Heights in feet above ${st.data.datum} (mean lower low water), local time. The water in the background rises and falls with this tide.`));
  }
  tideCard.replaceChildren(
    h('summary', { class: 'tide-summary' },
      h('span', { class: 'tide-title', id: 'h-tide' }, "Today's tide"),
      h('span', { class: 'tide-next' }, next ? `High ${at(next.high)} · Low ${at(next.low)}` : (st?.name ?? '')),
      h('span', { class: 'chevron', 'aria-hidden': 'true' })),
    body);
  updateTideBackground();
  return tideCard;
}

// Where is the tide right now, as a fraction of today's range? (0 = lowest, 1 = highest)
function tideFraction(station) {
  if (!ok(station)) return 0.5;
  const curve = station.data.curve;
  const now = Date.now();
  const i = curve.findIndex((p) => ms(p.t) > now);
  let ft;
  if (i === -1) ft = curve.at(-1).ft;
  else if (i === 0) ft = curve[0].ft;
  else {
    const a = curve[i - 1];
    const b = curve[i];
    ft = a.ft + (b.ft - a.ft) * ((now - ms(a.t)) / (ms(b.t) - ms(a.t)));
  }
  const heights = curve.map((p) => p.ft);
  const lo = Math.min(...heights);
  const hi = Math.max(...heights);
  return (ft - lo) / (hi - lo || 1);
}

export function updateTideBackground() {
  if (section && tideStationId) setTideLevel(tideFraction(section.tideStations[tideStationId]));
}

// ---------- Cards ----------

// Wetsuit for today's water (one step warmer if the air is cold or windy) and
// sun protection for the UV index
function gear(s) {
  const t = waterTemp(s);
  const wind = ok(s.wind) ? s.wind.data : null;
  return {
    t,
    suit: wetsuitFor(t?.f, { airF: wind?.airTempF, windMph: wind?.speedMph }),
    uv: wind?.uvIndexMax ?? null,
    uvTip: uvAdvice(wind?.uvIndexMax),
    air: wind?.airTempF ?? null,
    airHigh: wind?.airHighF ?? null,
  };
}

// "Wetsuit" and "UV index" rows for a facts list (long = with the tips)
// The detail view's "What to wear" section
function gearSection(s) {
  const g = gear(s);
  const hour = section.sessionHour ?? 7;
  return [
    h('h4', {}, 'What to wear'),
    tilesEl([
      { k: 'Water', icon: ico('drop'), c: 'var(--water)', v: g.t ? `${g.t.f}°${g.t.modelled ? '*' : ''}` : '—', s: g.t?.modelled ? 'modelled' : 'buoy' },
      { k: `Air ${hour} AM`, icon: ico('temp'), c: 'var(--look)', v: g.air != null ? `${g.air}°` : '—', s: 'session start' },
      { k: 'Air high', icon: ico('sun'), c: 'var(--look)', v: g.airHigh != null ? `${g.airHigh}°` : '—', s: 'today' },
      { k: 'UV max', icon: ico('sun'), v: g.uv != null ? String(Math.round(g.uv)) : '—', s: g.uvTip?.level ?? '', tone: g.uv >= 6 ? 'warn' : '' },
    ]),
    h('div', { class: 'wear-rows' },
      h('div', { class: 'wear-row' }, h('span', { class: 'wr-i' }, ico('drop')), h('span', { class: 'wr-k' }, 'Wetsuit'),
        h('span', { class: 'wr-v' }, g.suit ? [h('strong', {}, g.suit.suit), ` — ${g.suit.note}`] : 'No water temperature today')),
      h('div', { class: 'wear-row' }, h('span', { class: 'wr-i' }, ico('sun')), h('span', { class: 'wr-k' }, 'UV'),
        h('span', { class: 'wr-v' }, g.uv != null
          ? [h('span', { class: `uv uv-${g.uvTip.level.toLowerCase().replace(' ', '-')}` }, `${Math.round(g.uv)} ${g.uvTip.level}`), ` — ${g.uvTip.note}`]
          : '—'))),
    h('p', { class: 'fine' }, 'Wetsuit from a common water-temperature chart; UV is today’s peak (usually around midday). Everyone runs a little warmer or colder.'),
  ];
}

function windText(s) {
  const wind = s.wind;
  return ok(wind)
    ? `${wind.data.speedMph} mph from ${compass(wind.data.directionDeg)}, gusts ${wind.data.gustMph} mph · ${wind.data.relative}`
    : `Unavailable${wind.reason ? ` — ${wind.reason}` : ''}`;
}

function buoyText(s) {
  const b = s.buoy;
  if (!b) return 'No reporting buoy nearby';
  if (!ok(b)) return `Unavailable — ${b.reason}`;
  return `${b.stationName} (${b.stationId}${b.distanceKm != null ? `, ${b.distanceKm} km` : ''}): ${num(b.data.waveHeightFt, ' ft')} @ ${num(b.data.dominantPeriodS, ' s')}, measured ${formatTime(b.data.observedAt, s.timezone)}`;
}

// ---------- Detail view ----------

function detailBody(s) {
  const st = section.tideStations[s.tideStation];
  const t = waterTemp(s);
  return [
    h('h4', {}, 'Conditions'),
    t?.modelled ? h('p', { class: 'fine' }, '* Water temperature is modelled; no buoy reading.') : null,
    h('ul', { class: 'about-list' },
      iconRow('wind', 'Wind', windText(s)),
      // A rule of thumb (light wind, warm air), so only ever "likely"
      ok(s.wind) && s.wind.data.bugs === 'likely' ? iconRow('sun', 'Bugs', 'Kelp flies likely: light wind and warm air') : null,
      iconRow('wave', 'Buoy', buoyText(s))),
    forYou(s),
    gearSection(s),
    directionCompass(s),
    hourlyChart(s),
    h('h4', {}, "Today's tide"),
    ok(st) ? [tideChart(st), h('p', { class: 'fine' }, `${st.name} station, feet above ${st.data.datum}, local time.`)] : unavailable('Tide predictions', st),
    h('h4', {}, 'About'),
    h('ul', { class: 'about-list' },
      iconRow('compass', 'Faces', s.beachFacingDeg != null ? `${compass(s.beachFacingDeg)} (${s.beachFacingDeg}°)` : '—'),
      iconRow('user', 'Best for', s.minLevel ? `${section.skills.levels[s.minLevel].label} surfers and up${s.minLevelNote ? ` — ${s.minLevelNote}` : ''}` : 'All levels (in the right conditions)'),
      iconRow('tide', 'Tide station', st ? `${st.name} (${s.tideStation})` : '—'),
      iconRow('layers', 'Wave model', ok(s.waves) ? `Open-Meteo grid point ${s.waves.data.gridPoint.lat.toFixed(2)}, ${s.waves.data.gridPoint.lon.toFixed(2)}` : '—'),
      iconRow('pin', 'Location', `${s.lat.toFixed(3)}, ${s.lon.toFixed(3)}`),
      iconRow('clock', 'Fetched', s.waves?.fetchedAt ? new Date(s.waves.fetchedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' }) + ' PT' : '—')),
  ];
}

// One icon row, like the snow sheet's About list
const iconRow = (icon, k, v) => h('li', {}, ico(icon), h('span', { class: 'ab-k' }, k), h('span', { class: 'ab-v' }, v));

// Wave height for every hour of today, with period and wind in the tooltip.
function hourlyChart(s) {
  if (!ok(s.waves) || !s.waves.data.hourly?.length) return null;
  const tz = s.timezone;
  const hours = s.waves.data.hourly.filter((p) => p.ft != null);
  const windAt = Object.fromEntries((ok(s.wind) ? s.wind.data.hourly ?? [] : []).map((w) => [w.t, w]));
  const label = (iso) => {
    const hr = Number(iso.slice(11, 13));
    return hr === 0 ? '12a' : hr === 12 ? '12p' : hr < 12 ? `${hr}a` : `${hr - 12}p`;
  };
  const ticks = hours.filter((p) => [0, 6, 12, 18].includes(Number(p.t.slice(11, 13))));
  const biggest = hours.reduce((a, b) => (b.ft > a.ft ? b : a), hours[0]);
  return [
    h('h4', {}, 'Waves today, hour by hour'),
    chartSlot((el) => timeChart(el, {
      title: `Forecast wave height at ${s.name} today, peaking at ${biggest.ft} feet around ${formatTime(biggest.t, tz)}.`,
      points: hours.map((p) => ({ x: ms(p.t), y: p.ft, t: p.t, s: p.s })),
      xDomain: [ms(hours[0].t), ms(hours.at(-1).t)],
      xTicks: ticks.map((p) => ({ x: ms(p.t), label: label(p.t) })),
      yMin: 0,
      yMinSpan: 2,
      unit: ' ft',
      area: true,
      nowX: Date.now(),
      height: 150,
      tooltip: (p) => {
        const w = windAt[p.t];
        return `${formatTime(p.t, tz)} · ${p.y} ft @ ${p.s} s${w ? ` · wind ${w.mph} mph ${compass(w.deg)}` : ''}`;
      },
    })),
    dataTable(`Hourly forecast at ${s.name}`, ['Time', 'Waves', 'Period', 'Wind'],
      hours.map((p) => {
        const w = windAt[p.t];
        return [formatTime(p.t, tz), `${p.ft} ft`, `${p.s} s`, w ? `${w.mph} mph ${compass(w.deg)}` : '—'];
      })),
  ];
}

// A small compass: the beach's shoreline, the way it faces, and arrows showing
// where the swell and the wind are coming from.
function directionCompass(s) {
  if (s.beachFacingDeg == null || !ok(s.waves)) return null;
  const size = 132;
  const c = size / 2;
  const r = 50;
  const rad = (deg) => ((deg - 90) * Math.PI) / 180; // compass degrees -> SVG angle (0 = up)
  const pt = (deg, dist) => [c + Math.cos(rad(deg)) * dist, c + Math.sin(rad(deg)) * dist];
  const root = svg('svg', {
    viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'direction-compass', role: 'img',
    'aria-label': `The beach faces ${compass(s.beachFacingDeg)}. Swell from ${compass(s.waves.data.directionDeg)}` +
      (ok(s.wind) ? `, wind from ${compass(s.wind.data.directionDeg)} (${s.wind.data.relative}).` : '.'),
  });
  root.append(svg('circle', { cx: c, cy: c, r, class: 'compass-ring' }));
  for (const [deg, txt] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']]) {
    const [x, y] = pt(deg, r + 9);
    root.append(svg('text', { x, y: y + 4, 'text-anchor': 'middle', class: 'compass-label' }, txt));
  }
  // Shoreline: a line across the circle, at right angles to the way the beach faces,
  // with the land side shaded.
  const [x1, y1] = pt(s.beachFacingDeg + 90, r);
  const [x2, y2] = pt(s.beachFacingDeg - 90, r);
  root.append(svg('path', { d: `M${x1},${y1} A${r},${r} 0 0 1 ${x2},${y2} Z`, class: 'compass-land' }));
  root.append(svg('line', { x1, y1, x2, y2, class: 'compass-shore' }));
  // An arrow from the edge (where it comes from) toward the middle
  const arrow = (deg, cls) => {
    const [ax, ay] = pt(deg, r - 4);
    const [bx, by] = pt(deg, 12);
    const [h1x, h1y] = [bx + Math.cos(rad(deg) + 0.5) * 9, by + Math.sin(rad(deg) + 0.5) * 9];
    const [h2x, h2y] = [bx + Math.cos(rad(deg) - 0.5) * 9, by + Math.sin(rad(deg) - 0.5) * 9];
    root.append(svg('path', { d: `M${ax},${ay} L${bx},${by} M${h1x},${h1y} L${bx},${by} L${h2x},${h2y}`, class: `compass-arrow ${cls}` }));
  };
  arrow(s.waves.data.directionDeg, 'swell');
  if (ok(s.wind)) arrow(s.wind.data.directionDeg, 'wind');
  return h('div', { class: 'compass-wrap' },
    root,
    h('ul', { class: 'compass-key' },
      h('li', {}, h('span', { class: 'key swell' }), `Swell from ${compass(s.waves.data.directionDeg)} (${s.waves.data.directionDeg}°)`),
      ok(s.wind) ? h('li', {}, h('span', { class: 'key wind' }), `Wind from ${compass(s.wind.data.directionDeg)}, ${s.wind.data.relative}`) : null,
      h('li', {}, h('span', { class: 'key land' }), `Land side; beach faces ${compass(s.beachFacingDeg)}`)));
}

// ---------- For you ----------

const dayName = (date, i) => (i === 0 ? 'Today' : new Date(`${date}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }));

// Does this beach suit your level and board today and over the next week?
function forYou(s) {
  // Water temperature and distance, from your Rider Profile
  const rider = loadRider();
  const notes = [
    ...surfBlockers(s, rider).map((x) => h('p', { class: 'fine warn' }, `✗ ${x}`)),
    rider.home && !surfBlockers(s, rider).some((x) => x.includes(' mi away')) ? h('p', { class: 'fine' }, `${distanceMi(rider.home, s)} mi from ${rider.home.label}`) : null,
  ];
  if (!hasProfile()) {
    const b = h('button', { type: 'button', class: 'text-button inline-link' }, 'Rider Profile');
    b.addEventListener('click', openProfile);
    return [
      h('h4', {}, 'For you'),
      notes,
      h('p', { class: 'fine' }, 'Set your level and board in your ', b, ' to see whether this beach suits you.'),
    ];
  }
  const days = fitDays(s).slice(0, 7);
  const rel = (r) => ({ offshore: 'off', onshore: 'on' })[r] ?? 'cross';
  const why = (d) => (d.fits ? 'Fits you' : d.reasons[0]);
  const fits = days.filter((d) => d.fits).length;
  return [
    h('h4', {}, 'For you'),
    notes,
    h('p', { class: 'fine' }, `As ${/^[aeiou]/i.test(profileText()) ? 'an' : 'a'} ${profileText()}, at ${section.sessionHour ?? 7} AM each day. ${fits ? `${fits} of ${days.length} days fit you.` : 'No day this week fits you.'}`),
    // Bars: wave height, green when it fits you. Line: wind (mph). Arrows: wind direction.
    chartSlot((el) => dayChart(el, {
      title: `Wave height and wind for the next ${days.length} days. ${days.map((d, i) => `${dayName(d.date, i)}: ${d.ft} ft at ${d.s} s, ${d.wind ? `${d.wind.mph} mph ${d.wind.relative}` : 'wind unknown'}, ${why(d)}`).join('. ')}.`,
      barUnit: ' ft',
      rightUnit: '',
      rightMin: 0,
      days: days.map((d, i) => ({
        label: i === 0 ? 'Today' : dayName(d.date, i).slice(0, 3),
        bar: d.ft,
        barClass: d.fits ? 'fits' : 'no-fit',
        barLabel: `${Math.round(d.s)}s`,
        line: d.wind?.mph ?? null,
        under: d.wind ? rel(d.wind.relative) : null,
        deg: d.wind?.deg,
        tip: `${dayName(d.date, i)}: ${d.ft} ft @ ${d.s} s${d.wind ? `, ${d.wind.mph} mph ${d.wind.relative}` : ''}. ${d.fits ? '✓' : '✗'} ${why(d)}`,
      })),
    })),
    h('div', { class: 'chart-key' },
      h('span', {}, h('i', { class: 'k-fits' }), 'Fits you'), h('span', {}, h('i', { class: 'k-nofit' }), 'Doesn’t fit'),
      h('span', {}, h('i', { class: 'k-line' }), 'Wind (mph, right)'), h('span', {}, 'Labels: swell period'),
      h('span', {}, h('b', { class: 'rel-off' }, '↓'), 'off'), h('span', {}, h('b', { class: 'rel-cross' }, '↓'), 'cross'), h('span', {}, h('b', { class: 'rel-on' }, '↓'), 'onshore')),
    dataTable('Wave height, period and wind by day, and whether it fits you', ['Day', 'Waves', 'Wind', 'For you'],
      days.map((d, i) => [dayName(d.date, i), `${d.ft} ft @ ${d.s} s`, d.wind ? `${d.wind.mph} mph ${d.wind.relative}` : '—', `${d.fits ? '✓' : '✗'} ${why(d)}`])),
  ];
}
