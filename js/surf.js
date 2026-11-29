// The Surf tab: everything specific to beaches. The shared parts (pins, list,
// detail view, map) come from places.js.
import { svg, timeChart } from './charts.js';
import { setTideLevel } from './background.js';
import { createPlacesTab, stateFilter } from './places.js';
import { nextAlertCard, notifyButton } from './alerts.js';
import { inRangeBestBetCard, loadRider, openProfile, recommendPill } from './rider.js';
import { distanceMi, surfBlockers } from './recommend.js';
import { uvAdvice, wetsuitFor } from './gear.js';
import { fitDays, fitToday, hasProfile, onProfileChange, profileText, setSkills } from './skill.js';
import {
  add, chartSlot, compass, dataTable, drawCharts, formatShortDate, formatTime,
  h, num, ok, stat, unavailable,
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
const waterTemp = (s) => (ok(s.buoy) && s.buoy.data.waterTempF != null
  ? { f: Math.round(s.buoy.data.waterTempF), modelled: false }
  : ok(s.waves) && s.waves.data.seaSurfaceTempF != null ? { f: Math.round(s.waves.data.seaSurfaceTempF), modelled: true } : null);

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
    listKey: 'ssr-surf-list-v2', // (v2: the default sort became A–Z)
    filters: [
      { id: 'area', label: 'Area', allLabel: 'All areas', options: AREAS, test: (s, v) => s.area === v },
      stateFilter(section.items),
    ],
    lookAhead: true,
    sorts: [
      { value: 'name', label: 'A–Z', compare: () => 0 }, // (ties are always broken A–Z)
      { value: 'rating', label: 'Best rating', compare: (a, b) => (b.rating.score ?? 0) - (a.rating.score ?? 0) || (period(b) ?? 0) - (period(a) ?? 0) },
      { value: 'waves', label: 'Biggest waves', compare: (a, b) => waveFt(b) - waveFt(a) },
      { value: 'period', label: 'Longest period', compare: (a, b) => (period(b) ?? 0) - (period(a) ?? 0) },
    ],
    searchPlaceholder: 'Search by beach, town or state',
    matches,
    // Your level and board come from your Rider Profile (changed only on the
    // Profile tab). Here: just a switch to show only beaches that fit you.
    extraControls: fitControls,
    extraFilter: (s) => !fitOnly || !hasProfile() || Boolean(firstFit(s)),
    // A small tag on beaches that suit your level/board in the look-ahead window
    rowExtras: (s) => {
      const d = hasProfile() ? firstFit(s) : null;
      return d ? h('span', { class: 'fit-tag' }, `✓ Fits you ${d.label}`) : null;
    },
    rowStats: (s) => {
      const w = ok(s.wind) ? ` · ${s.wind.data.speedMph} mph ${s.wind.data.relative}` : '';
      const t = waterTemp(s);
      const uv = ok(s.wind) && s.wind.data.uvIndexMax != null ? ` · UV ${Math.round(s.wind.data.uvIndexMax)}` : '';
      return `${ok(s.waves) ? `${s.waves.data.heightFt} ft` : '—'} @ ${num(period(s), ' s')}${w}${t ? ` · Water ${t.f}°F` : ''}${uv}`;
    },
    tile: spotTile,
    detailPill: (s) => (s.beachFacingDeg != null ? h('span', { class: 'pill' }, `Faces ${compass(s.beachFacingDeg)} (${s.beachFacingDeg}°)`) : null),
    detailBody,
    detailButtons: (s) => notifyButton('surf', s),
    top: () => [inRangeBestBetCard('surf', (id) => tab.openDetail(id))],
    recs: () => recommendPill('surf', (id) => tab.openDetail(id)),
    afterMine: (pinnedIds) => [drawTideCard(pinnedIds)],
    mapIcon: 'wave',
    mapLabel: 'surf spots',
    after: () => nextAlertCard('surf'),
  });
  // When your levels/boards change (here or on the Notifications page), re-filter.
  onProfileChange(() => tab.refreshList());
  return tab;
}

// ---------- Fits you ----------

// "Only beaches that fit me" (remembered on this device; on unless you turn it off)
let fitOnly = (() => { try { return localStorage.getItem('ssr-surf-fitonly') !== '0'; } catch { return true; } })();

// The first day in the "Look ahead" window when this beach fits you: { label: 'today' | 'Sat' }
function firstFit(s) {
  const days = fitDays(s).slice(0, tab?.days() ?? 3);
  const i = days.findIndex((d) => d.fits);
  if (i === -1) return null;
  return { label: i === 0 ? 'today' : new Date(`${days[i].date}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) };
}

// Under the list's dropdowns: your profile (read-only) and the switch
function fitControls() {
  const wrap = h('div', { class: 'fit-controls' });
  const draw = () => {
    const link = h('button', { type: 'button', class: 'text-button inline-link' }, hasProfile() ? 'Change in Profile' : 'Set it in your Profile');
    link.addEventListener('click', openProfile);
    if (!hasProfile()) {
      wrap.replaceChildren(h('p', { class: 'fine' }, 'Add your level and board to see which beaches fit you. ', link));
      return;
    }
    const box = h('input', { type: 'checkbox', id: 'surf-fit-only' });
    box.checked = fitOnly;
    box.addEventListener('change', () => {
      fitOnly = box.checked;
      try { localStorage.setItem('ssr-surf-fitonly', fitOnly ? '1' : '0'); } catch { /* ignore */ }
      tab.refreshList();
    });
    wrap.replaceChildren(
      h('label', { class: 'switch-row', for: 'surf-fit-only' }, box, h('span', {}, 'Only beaches that fit me')),
      h('p', { class: 'fine' }, `For ${/^[aeiou]/i.test(profileText()) ? 'an' : 'a'} ${profileText()}, from your Rider Profile. `, link));
  };
  draw();
  onProfileChange(draw);
  return wrap;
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

function waveStats(s) {
  const w = s.waves;
  const t = waterTemp(s);
  return h('div', { class: 'stats' },
    stat('Waves', ok(w) ? `${w.data.heightFt} ft` : '—'),
    stat('Period', num(period(s), ' s')),
    stat(ok(w) ? `From ${w.data.directionDeg}°` : 'From', ok(w) ? compass(w.data.directionDeg) : '—'),
    stat('Water', t ? `${t.f}°F${t.modelled ? '*' : ''}` : '—'));
}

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
function gearFacts(s, { long = false } = {}) {
  const g = gear(s);
  return [
    h('dt', {}, 'Wetsuit'),
    h('dd', {}, g.suit ? [h('strong', {}, g.suit.suit), long ? ` — ${g.suit.note}` : ''] : 'No water temperature today'),
    h('dt', {}, 'UV index'),
    h('dd', {}, g.uv != null
      ? [h('span', { class: `uv uv-${g.uvTip.level.toLowerCase().replace(' ', '-')}` }, `${Math.round(g.uv)} ${g.uvTip.level}`), long ? ` — ${g.uvTip.note}` : '']
      : '—'),
  ];
}

// The detail view's "What to wear" section
function gearSection(s) {
  const g = gear(s);
  const hour = section.sessionHour ?? 7;
  return [
    h('h4', {}, 'What to wear'),
    h('div', { class: 'stats' },
      stat('Water', g.t ? `${g.t.f}°F${g.t.modelled ? '*' : ''}` : '—'),
      stat(`Air at ${hour} AM`, g.air != null ? `${g.air}°F` : '—'),
      stat('Air high', g.airHigh != null ? `${g.airHigh}°F` : '—'),
      stat('UV max', g.uv != null ? String(Math.round(g.uv)) : '—')),
    h('dl', { class: 'facts' }, gearFacts(s, { long: true })),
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

// A pinned beach's tile: waves and water, plus whether it fits you, the wind
// and the wetsuit. Details has the rest.
function spotTile(s) {
  const t = waterTemp(s);
  const g = gear(s);
  const parts = [];
  if (hasProfile() && fitToday(s).fits) parts.push('✓ Fits you');
  if (ok(s.wind)) parts.push(`${s.wind.data.speedMph} mph ${s.wind.data.relative}`);
  if (g.suit) parts.push(g.suit.suit);
  return {
    stats: [
      ok(s.waves) ? `${s.waves.data.heightFt} ft @ ${num(period(s), ' s')}` : 'Waves —',
      t ? `Water ${t.f}°F` : 'Water —',
    ],
    insight: parts.join(' · ') || s.rating.reason,
  };
}

// ---------- Detail view ----------

function detailBody(s) {
  const st = section.tideStations[s.tideStation];
  const t = waterTemp(s);
  return [
    h('h4', {}, 'Conditions'),
    waveStats(s),
    t?.modelled ? h('p', { class: 'fine' }, '* Water temperature is modelled; no buoy reading.') : null,
    h('dl', { class: 'facts' },
      h('dt', {}, 'Wind'), h('dd', {}, windText(s)),
      h('dt', {}, 'Buoy'), h('dd', {}, buoyText(s))),
    forYou(s),
    gearSection(s),
    directionCompass(s),
    hourlyChart(s),
    h('h4', {}, "Today's tide"),
    ok(st) ? [tideChart(st), h('p', { class: 'fine' }, `${st.name} station, feet above ${st.data.datum}, local time.`)] : unavailable('Tide predictions', st),
    h('h4', {}, 'About'),
    h('dl', { class: 'facts' },
      h('dt', {}, 'Faces'), h('dd', {}, s.beachFacingDeg != null ? `${compass(s.beachFacingDeg)} (${s.beachFacingDeg}°)` : '—'),
      h('dt', {}, 'Best for'), h('dd', {}, s.minLevel ? `${section.skills.levels[s.minLevel].label} surfers and up${s.minLevelNote ? ` — ${s.minLevelNote}` : ''}` : 'All levels (in the right conditions)'),
      h('dt', {}, 'Tide station'), h('dd', {}, st ? `${st.name} (${s.tideStation})` : '—'),
      h('dt', {}, 'Wave model'), h('dd', {}, ok(s.waves) ? `Open-Meteo grid point ${s.waves.data.gridPoint.lat.toFixed(2)}, ${s.waves.data.gridPoint.lon.toFixed(2)}` : '—'),
      h('dt', {}, 'Location'), h('dd', {}, `${s.lat.toFixed(3)}, ${s.lon.toFixed(3)}`),
      h('dt', {}, 'Fetched'), h('dd', {}, ok(s.waves) ? new Date(s.waves.fetchedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—')),
  ];
}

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
  const days = fitDays(s);
  return [
    h('h4', {}, 'For you'),
    notes,
    h('p', { class: 'fine' }, `As ${/^[aeiou]/i.test(profileText()) ? 'an' : 'a'} ${profileText()}, at ${section.sessionHour ?? 7} AM each day:`),
    h('ul', { class: 'fit-days' }, days.map((d, i) => h('li', { class: d.fits ? 'fits' : 'no-fit' },
      h('span', { class: 'fit-mark', 'aria-hidden': 'true' }, d.fits ? '✓' : '✗'),
      h('span', { class: 'fit-day' }, dayName(d.date, i)),
      h('span', { class: 'fit-what' },
        `${d.ft} ft @ ${d.s} s${d.wind ? `, ${d.wind.mph} mph ${d.wind.relative}` : ''}`,
        h('span', { class: 'fit-why' }, d.fits ? 'Fits you' : d.reasons[0])),
    ))),
  ];
}
