// The Snow tab: everything specific to mountains. The shared parts (pins, list,
// detail view, map) come from places.js.
import { dayChart, timeChart } from './charts.js';
import { createPlacesTab, stateFilter, tilesEl } from './places.js';
import { ico } from './icons.js';
import { snowComing } from './alert-rules.js';
import { nextAlertCard, notifyButton } from './alerts.js';
import { loadRider, openProfile } from './rider.js';
import { distanceMi, hasSkiRider, skiFit, skiText } from './recommend.js';
import { layersFor } from './gear.js';
import {
  chartSlot, dataTable, drawCharts, formatDay, formatShortDate,
  h, num, ok, sourceName, stat, unavailable,
} from './ui.js';

const AREAS = ['West', 'Pacific NW', 'Rockies', 'Midwest', 'East'];
const PASSES = ['Ikon', 'Epic'];

const fresh = (r) => (ok(r.observed) ? r.observed.data.newSnow.h48 ?? 0 : 0);
const coming = (r) => (ok(r.forecast) ? r.forecast.data.next72hIn ?? 0 : 0);
const days = () => tab?.days() ?? 3; // the list's "Look ahead" choice
const base = (r) => (ok(r.observed) ? r.observed.data.depthNow ?? 0 : 0);
const passNames = (r) => (r.passes ?? []).map((p) => p.pass);

// A two-letter search like 'ut' means a state; otherwise match the name, town, area or pass.
const STATE_CODES = new Set(['ak', 'ca', 'co', 'id', 'in', 'me', 'mi', 'mn', 'mo', 'mt', 'nh', 'nm', 'ny', 'oh', 'or', 'pa', 'ut', 'vt', 'wa', 'wi', 'wv', 'wy']);
function matches(r, q) {
  if (STATE_CODES.has(q)) return r.region.toLowerCase() === q;
  return r.name.toLowerCase().includes(q) ||
    (r.city ?? '').toLowerCase().includes(q) ||
    (r.area ?? '').toLowerCase().includes(q) ||
    passNames(r).some((p) => p.toLowerCase() === q);
}

// 'pass-ikon' / 'pass-epic': colors the list row, map icon and card by pass
const passClass = (r) => passNames(r).map((p) => `pass-${p.toLowerCase()}`).join(' ');

// Small "IKON" / "EPIC" labels (and "SKIERS ONLY" where snowboards aren't allowed)
function passTags(r) {
  return [
    ...passNames(r).map((p) => h('span', { class: `pass-tag pass-${p.toLowerCase()}` }, p)),
    r.skiersOnly ? h('span', { class: 'pass-tag skiers-only', title: 'No snowboarding' }, 'Skiers only') : null,
  ];
}

let tab;
let section;
let buildupMountainId = null;
const buildupCard = h('details', { class: 'card snow-buildup', open: '' });
buildupCard.addEventListener('toggle', () => { if (buildupCard.open) drawCharts(); });

export function renderSnow(snowSection) {
  section = snowSection;
  tab = createPlacesTab({
    key: 'snow',
    panelId: 'panel-snow',
    section,
    words: {
      one: 'mountain',
      many: 'mountains',
      mine: 'My mountains',
      all: 'All mountains',
      allNote: `${section.items.length} US mountains on the Ikon and Epic passes`,
    },
    pinKey: 'ssr-pinned', // (kept from before, so existing pins survive)
    listKey: 'ssr-snow-list-v3', // (v3: redesign; best rating first, filter chips)
    filters: [
      { id: 'area', label: 'Area', allLabel: 'All areas', options: AREAS, test: (r, v) => r.area === v },
      { id: 'pass', label: 'Pass', allLabel: 'All passes', options: PASSES, test: (r, v) => passNames(r).includes(v) },
      stateFilter(section.items),
    ],
    lookAhead: true,
    sorts: [
      { value: 'rating', label: 'Best rating', compare: (a, b) => (b.rating.score ?? 0) - (a.rating.score ?? 0) || (fresh(b) + coming(b)) - (fresh(a) + coming(a)) },
      { value: 'name', label: 'A–Z', compare: () => 0 }, // (ties are always broken A–Z)
      { value: 'new', label: 'Most new snow (48h)', compare: (a, b) => fresh(b) - fresh(a) },
      { value: 'forecast', label: 'Most snow coming', compare: (a, b) => snowComing(b, days()) - snowComing(a, days()) },
      { value: 'base', label: 'Deepest base', compare: (a, b) => base(b) - base(a) },
    ],
    searchPlaceholder: 'Search by name, town, state or pass',
    matches,
    rowExtras: passTags,
    itemClass: passClass,
    rowMeta: (r) => {
      const home = loadRider().home;
      const d0 = ok(r.forecast) ? r.forecast.data.days[0] : null;
      return [
        [ico('layers'), `${inch(ok(r.observed) ? r.observed.data.depthNow : null)} base`],
        d0 ? [ico('temp'), `${d0.tempHigh}°`] : null,
        home ? [ico('pin'), `${distanceMi(home, r)} mi`] : null,
      ];
    },
    rowValue: (r) => (ok(r.forecast) ? [inch(snowComing(r, days())), `${days()} days`] : ['—', 'no forecast']),
    week: snowWeek,
    tiles: snowTiles,
    // Fit chips that repeat a tile: steepness (Steep) and snow amounts (Coming, Last 48h)
    inTiles: (r) => /% advanced terrain$|" (fresh|coming)\b/.test(r),
    summary: (r) => {
      const wk = snowWeek(r);
      const best = wk && wk.vals.reduce((b, v, i) => (v > wk.vals[b] ? i : b), 0);
      const most = wk && wk.vals[best] > 0 ? `, most on ${new Date(`${wk.dates[best]}T12:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}` : '';
      return ok(r.forecast) ? `${inch(coming(r))} in the next 3 days${most}. ${statusText(r.season)}.` : r.rating.reason;
    },
    detailPill: (r) => seasonPill(r.season),
    detailButtons: (r) => notifyButton('snow', r),
    detailBody,
    afterMine: (pinnedIds) => [drawSnowBuildup(pinnedIds)],
    mapLabel: 'Ikon and Epic mountains',
    after: () => nextAlertCard('snow'),
  });
  return tab;
}

// ---------- The redesign's tiles, week and row numbers ----------

const inch = (v) => (v == null ? '—' : `${Number(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10}″`);
// Nothing checks live status, so a passed opening date reads "Season started", never "Open"
const startedText = (season) => `Season started ${formatShortDate(season.opensOn)} · not live-checked`;
// Closed before an announced opening date (not after the season ended) reads "Opens Dec 5"
const beforeOpening = (s) => Boolean(s.opensOn && s.opensOn > new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }));
const statusText = (season) => (season.status === 'open' ? (season.assumed ? 'Likely open (peak season)' : startedText(season)) : season.status === 'closed' ? (beforeOpening(season) ? `Opens ${formatShortDate(season.opensOn)}` : 'Closed for the season') : 'Open status not checked');

// Snowfall for the next 7 days (bold on days with 2″ or more)
function snowWeek(r) {
  if (!ok(r.forecast)) return null;
  const d = r.forecast.data.days.slice(0, 7);
  return { label: 'Snowfall this week', vals: d.map((x) => x.snowfall ?? 0), dates: d.map((x) => x.date), color: 'var(--snowc)', hot: (v) => v >= 2, fmt: (v) => (v ? inch(v).replace('″', '') : '0') }; // same rounding as the tiles
}

function snowTiles(r) {
  const obs = ok(r.observed) ? r.observed.data : null;
  const d = ok(r.forecast) ? r.forecast.data.days : [];
  const d0 = d[0];
  const best = d.slice(0, 7).reduce((b, x) => ((x.snowfall ?? 0) > (b?.snowfall ?? 0) ? x : b), null);
  const s = r.season;
  const adv = r.terrain ? (r.terrain.advanced ?? 0) + (r.terrain.expert ?? 0) : null;
  return [
    { k: 'Coming', icon: ico('snow'), c: 'var(--snowc)', v: inch(ok(r.forecast) ? coming(r) : null), s: 'next 3 days', tone: coming(r) >= 6 ? 'good' : '' },
    { k: 'Last 48h', icon: ico('clock'), c: 'var(--snowc)', v: inch(obs?.newSnow.h48), s: 'new snow' },
    { k: 'Base', icon: ico('layers'), c: 'var(--snowc)', v: inch(obs?.depthNow), s: obs ? (obs.depthNow < 24 ? 'Thin' : 'Solid') : 'No data', tone: obs && obs.depthNow < 24 ? 'warn' : '' },
    { k: 'Best day', icon: ico('cal'), c: 'var(--snowc)', v: best ? new Date(`${best.date}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) : '—', s: best ? inch(best.snowfall) : 'No snow' },
    { k: 'Temp', icon: ico('temp'), c: 'var(--look)', v: d0 ? `${d0.tempHigh}°` : '—', s: d0 ? `Low ${d0.tempLow}°` : '' },
    { k: 'Wind', icon: ico('wind'), v: d0 ? `${d0.windMax} mph` : '—', s: d0 ? `Gusts ${d0.gustMax}` : '', tone: d0?.gustMax >= 40 ? 'warn' : '' },
    { k: 'Steep', icon: ico('mountain'), v: adv != null ? `${adv}%` : '—', s: 'advanced' },
    s.status === 'open'
      ? (s.assumed
        ? { k: 'Status', icon: ico('flag'), c: 'var(--go)', v: 'Likely open', s: 'peak season' }
        : { k: 'Status', icon: ico('flag'), c: 'var(--go)', v: 'Started', s: `${formatShortDate(s.opensOn)} · not live-checked` })
      : s.status === 'closed'
        ? (beforeOpening(s)
          ? { k: 'Status', icon: ico('flag'), c: 'var(--look)', v: 'Opens', s: formatShortDate(s.opensOn) }
          : { k: 'Status', icon: ico('flag'), c: 'var(--look)', v: 'Closed', s: 'for the season', tone: 'warn' })
        : { k: 'Status', icon: ico('flag'), v: '—', s: 'not checked' },
  ];
}

// ---------- Pieces ----------

function seasonPill(season) {
  let text = 'Open status not checked';
  if (season.status === 'open') text = season.assumed ? 'Likely open (peak season)' : startedText(season);
  else if (season.status === 'closed') {
    text = beforeOpening(season) ? `Opens ${formatShortDate(season.opensOn)}` : 'Closed for the season';
  }
  return h('span', { class: `pill pill-${season.status}` }, text);
}

function snowStats(obs) {
  const d = obs.data;
  // Base depth: thin under 24", solid from there (same rule as the top tile); 48"+ shows green
  const base = d.depthNow;
  const depth = base == null ? null : base < 24 ? ['Thin', 'warn'] : base < 48 ? ['Solid', ''] : ['Solid', 'good'];
  return [
    tilesEl([
      { k: 'New 24h', icon: ico('snow'), c: 'var(--snowc)', v: num(d.newSnow.h24, '″'), s: 'last day' },
      { k: 'New 48h', icon: ico('snow'), c: 'var(--snowc)', v: num(d.newSnow.h48, '″'), s: 'two days', tone: d.newSnow.h48 >= 6 ? 'good' : '' },
      { k: 'New 7d', icon: ico('cal'), c: 'var(--snowc)', v: num(d.newSnow.d7, '″'), s: 'this week' },
      { k: 'Base', icon: ico('layers'), c: depth?.[1] === 'warn' ? 'var(--look)' : depth?.[1] === 'good' ? 'var(--go)' : 'var(--snowc)', v: num(base, '″'), s: depth?.[0] ?? 'No data', tone: depth?.[1] ?? '' },
    ]),
    h('p', { class: 'fine' },
      obs.modelled
        ? `Modelled by ${sourceName(obs.source)}. ${obs.note ?? 'No SNOTEL station nearby.'}`
        : `Measured at SNOTEL ${obs.stationName} (${obs.distanceKm} km away). New snow = daily depth gains.`),
  ];
}

function depthChart(r) {
  const hist = r.observed.data.depthHistory;
  const toMs = (date) => Date.parse(`${date}T12:00Z`);
  const allZero = hist.every((p) => p.depth === 0);
  return [
    h('h4', {}, 'Snow depth, last 10 days'),
    chartSlot((el) => timeChart(el, {
      title: `Snow depth at ${r.name} over the last ${hist.length} days, from ${hist[0].depth} inches on ${formatShortDate(hist[0].date)} to ${hist.at(-1).depth} inches on ${formatShortDate(hist.at(-1).date)}.`,
      points: hist.map((p) => ({ x: toMs(p.date), y: p.depth, date: p.date })),
      xDomain: [toMs(hist[0].date), toMs(hist.at(-1).date)],
      xTicks: [hist[0], hist.at(-1)].map((p) => ({ x: toMs(p.date), label: formatShortDate(p.date) })),
      yMin: 0,
      yMinSpan: 10,
      unit: '"',
      area: true,
      endLabel: true,
      height: 130,
      tooltip: (p) => `${formatShortDate(p.date)}: ${p.y}" on the ground`,
    })),
    allZero ? h('p', { class: 'fine' }, 'No snow on the ground here yet.') : null,
    dataTable(`Snow depth at ${r.name}`, ['Date', 'Depth'], hist.map((p) => [formatShortDate(p.date), `${p.depth}"`])),
  ];
}

function drawSnowBuildup(pinnedIds = []) {
  const mountains = pinnedIds.map((id) => section.items.find((r) => r.id === id)).filter(Boolean);
  if (!mountains.some((r) => r.id === buildupMountainId)) buildupMountainId = mountains[0]?.id ?? null;
  const mountain = mountains.find((r) => r.id === buildupMountainId);
  const previous = h('button', { type: 'button', class: 'stepper-arrow', 'aria-label': 'Previous pinned mountain', hidden: mountains.length < 2 }, '‹');
  const next = h('button', { type: 'button', class: 'stepper-arrow', 'aria-label': 'Next pinned mountain', hidden: mountains.length < 2 }, '›');
  const step = (direction) => {
    const index = mountains.findIndex((r) => r.id === buildupMountainId);
    buildupMountainId = mountains[(index + direction + mountains.length) % mountains.length].id;
    drawSnowBuildup(pinnedIds);
    drawCharts();
  };
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));

  const body = [];
  if (!mountain) {
    body.push(h('p', { class: 'fine' }, 'Pin a mountain to see its snow buildup here.'));
  } else {
    const obs = mountain.observed;
    const forecast = mountain.forecast;
    const fcDays = ok(forecast) ? forecast.data.days.slice(0, 7) : [];
    const chartDays = fcDays.filter((d) => Number.isFinite(d.snowfall));
    body.push(
      h('div', { class: 'snow-buildup-stats' },
        stat('Base', num(ok(obs) ? obs.data.depthNow : null, '"')),
        stat('New 48h', num(ok(obs) ? obs.data.newSnow.h48 : null, '"')),
        stat('New 7d', num(ok(obs) ? obs.data.newSnow.d7 : null, '"'))),
      h('p', { class: 'fine' }, ok(obs)
        ? obs.modelled
          ? `Base modelled by ${sourceName(obs.source)}; natural snow only, snowmaking is not included.`
          : `Base reported by SNOTEL ${obs.stationName}; natural/snowmaking split is not reported by this feed.`
        : 'Snow base and past snowfall are unavailable from the report.'),
      h('h4', {}, fcDays.length >= 7 ? '7-day forecast' : `Next ${fcDays.length || 3} days`),
      chartDays.length
        ? chartSlot((el) => {
          const points = chartDays.map((d) => ({
            x: Date.parse(`${d.date}T12:00Z`), y: d.snowfall, date: d.date,
            dayIndex: fcDays.findIndex((forecastDay) => forecastDay.date === d.date),
          }));
          const start = points[0].x;
          const end = points.at(-1).x;
          timeChart(el, {
            title: `Projected snowfall at ${mountain.name} over the next ${fcDays.length} days.`,
            points,
            xDomain: points.length > 1 ? [start, end] : [start - 43_200_000, end + 43_200_000],
            xTicks: points.map((p) => ({ x: p.x, label: formatDay(p.date, p.dayIndex) })),
            yMin: 0,
            yMinSpan: 1,
            unit: '"',
            area: true,
            height: 150,
            tooltip: (p) => `${formatShortDate(p.date)}: ${p.y}" forecast`,
          });
        })
        : ok(forecast) ? h('p', { class: 'fine' }, 'Forecast snowfall values are —.') : unavailable('Snowfall forecast', forecast),
      fcDays.length
        ? dataTable(`Projected snowfall at ${mountain.name}`, ['Day', 'Snow'], fcDays.map((d, i) => [formatDay(d.date, i), num(d.snowfall, '"')]))
        : null,
      h('p', { class: 'fine' }, 'The report does not include resort-reported natural versus snowmaking totals, so no split is estimated.'),
    );
  }
  buildupCard.replaceChildren(
    h('summary', { class: 'snow-buildup-summary' },
      h('span', { class: 'snow-buildup-title' }, 'Snow buildup'),
      h('span', { class: 'snow-buildup-mountain' }, mountain?.name ?? 'Pinned mountains'),
      h('span', { class: 'chevron', 'aria-hidden': 'true' })),
    h('div', { class: 'snow-buildup-body' },
      mountain ? h('div', { class: 'mountain-stepper', role: 'group', 'aria-label': 'Select a pinned mountain' },
        previous, h('span', { class: 'mountain-stepper-name', title: mountain.name }, mountain.name), next) : null,
      body));
  return buildupCard;
}

function detailBody(r) {
  const obs = r.observed;
  const fc = r.forecast;
  const station = !ok(obs) ? '—'
    : obs.modelled ? `Modelled (${sourceName(obs.source)})`
    : `SNOTEL ${obs.stationName} (${obs.stationId}), ${obs.distanceKm} km away`;
  return [
    h('h4', {}, 'Snow on the ground'),
    ok(obs) ? snowStats(obs) : unavailable('Snow depth', obs),
    forYou(r),
    ok(fc) ? wearSection(fc.data.days[0]) : null,
    ok(fc) ? forecastTable(fc) : unavailable('Forecast', fc),
    ok(obs) && obs.data.depthHistory.length > 1 ? depthChart(r) : null,
    h('h4', {}, 'Terrain mix'),
    terrainBar(r.terrain),
    h('h4', {}, 'About'),
    h('ul', { class: 'about-list' },
      (r.passes ?? []).map((p) => aboutRow('star', `${p.pass} Pass`, p.access)),
      aboutRow('flag', 'Terrain parks', r.terrainParks === true ? 'Yes' : r.terrainParks === false ? 'No' : 'Not listed'),
      aboutRow('board', 'Snowboarding', r.skiersOnly ? 'Not allowed (skiers only)' : 'Allowed'),
      aboutRow('cal', 'Season', seasonText(r.season)),
      aboutRow('layers', 'Snow data', station),
      aboutRow('pin', 'Location', `${r.lat.toFixed(3)}, ${r.lon.toFixed(3)}`),
      aboutRow('clock', 'Fetched', fc?.fetchedAt ? new Date(fc.fetchedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' }) + ' PT' : '—')),
  ];
}

// "Started Nov 23 · closes Apr 19 (announcement)", from the dates in config/locations.json
function seasonText(s) {
  if (!s.opensOn && !s.closesOn) return 'Dates not announced';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const parts = [
    s.opensOn ? `${s.opensOn <= today ? 'Started' : 'Opens'} ${formatShortDate(s.opensOn)}` : null,
    s.closesOn ? `closes ${formatShortDate(s.closesOn)}` : 'closing date not announced',
  ].filter(Boolean);
  return [parts.join(' · '), s.sourceUrl ? [' (', h('a', { href: s.sourceUrl, target: '_blank', rel: 'noopener' }, 'announcement'), ')'] : null];
}

const aboutRow = (icon, k, v) => h('li', {}, ico(icon), h('span', { class: 'ab-k' }, k), h('span', { class: 'ab-v' }, v));

// "15% beginner · 30% intermediate · 55% advanced (20% expert)"
// The terrain mix as a stacked bar: green beginner, blue intermediate, black advanced
function terrainBar(t) {
  if (!t) return h('span', {}, 'Not listed');
  const parts = [['beginner', t.beginner, 'green'], ['intermediate', t.intermediate, 'blue'], ['advanced', t.advanced, 'black']].filter(([, v]) => v != null);
  const text = `${parts.map(([k, v]) => `${v}% ${k}`).join(', ')}${t.expert ? ` (${t.expert}% expert)` : ''}`;
  return h('div', { class: 'terrain-mix' },
    h('div', { class: 'terrain-bar', role: 'img', 'aria-label': `Terrain: ${text}` },
      parts.map(([k, v, c]) => h('span', { class: `t-${c}`, style: `width:${v}%`, title: `${v}% ${k}` }))),
    h('div', { class: 'terrain-key', 'aria-hidden': 'true' },
      parts.map(([k, v, c]) => h('span', {}, h('i', { class: `t-${c}` }), `${v}% ${k}`)),
      t.expert ? h('span', {}, `(${t.expert}% expert)`) : null));
}

// Does this mountain suit you? Uses your Rider Profile.
// Does this mountain suit you? Uses your Rider Profile. One chip per reason.
function forYou(r) {
  const rider = loadRider();
  if (!hasSkiRider(rider)) {
    const b = h('button', { type: 'button', class: 'text-button inline-link' }, 'Set up your Rider Profile');
    b.addEventListener('click', openProfile);
    return [h('h4', {}, 'For you'), h('p', { class: 'fine' }, b, ' to see whether this mountain suits how you ride.')];
  }
  const { blockers, reasons } = skiFit(r, rider);
  // Reasons that are really downsides are marked as such
  const bad = /^(No terrain park|Little beginner terrain|Terrain mix unknown)/;
  const icon = (x) => (/park/i.test(x) ? 'flag' : /beginner|learn/i.test(x) ? 'user' : /steep|advanced|expert|terrain/i.test(x) ? 'mountain'
    : /skiers only|snowboard/i.test(x) ? 'board' : /mi\b|away|drive/i.test(x) ? 'pin' : /pass|ikon|epic/i.test(x) ? 'star' : /snow|powder/i.test(x) ? 'snow' : 'check');
  const chip = (good, x) => h('span', { class: `fy-chip ${good ? 'up' : 'down'}` }, ico(icon(x)), h('span', { class: 'visually-hidden' }, good ? 'Good: ' : 'Not for you: '), x);
  return [
    h('h4', {}, 'For you'),
    h('p', { class: 'fine' }, `As a ${skiText(rider) || 'rider'}:`),
    h('div', { class: 'fy-chips' },
      blockers.map((x) => chip(false, x)),
      reasons.filter(Boolean).map((x) => chip(!bad.test(x), x))),
  ];
}

// The detail view's "What to wear today" section
// The detail view's "What to wear today" section: four tiles, then the layers as icon rows
function wearSection(day) {
  const w = layersFor(day);
  if (!w) return null;
  const row = (icon, k, v) => h('div', { class: 'wear-row' }, h('span', { class: 'wr-i' }, ico(icon)), h('span', { class: 'wr-k' }, k), h('span', { class: 'wr-v' }, v));
  return [
    h('h4', {}, 'What to wear today'),
    tilesEl([
      { k: 'High', icon: ico('temp'), c: 'var(--look)', v: `${day.tempHigh}°`, s: 'at the base' },
      { k: 'Low', icon: ico('moon'), c: 'var(--snowc)', v: `${day.tempLow}°`, s: 'overnight' },
      { k: 'Feels like', icon: ico('user'), v: w.feelsLike ? `${w.low}–${w.high}°` : '—', s: '9 AM–4 PM' },
      { k: 'Wind', icon: ico('wind'), v: `${day.windMax} mph`, s: `Gusts ${day.gustMax}`, tone: day.gustMax >= 40 ? 'warn' : '' },
    ]),
    h('div', { class: 'wear-rows' },
      row('temp', 'Base', w.layers.base),
      row('layers', 'Mid', w.layers.mid),
      row('wind', 'Outer', w.layers.outer),
      row('plus', 'Extras', w.layers.extras)),
    w.notes.map((n) => h('p', { class: 'fine' }, n)),
    w.warning ? h('p', { class: 'fine warn' }, w.warning) : null,
    h('p', { class: 'fine' }, '“Feels like” includes wind chill, from 9 AM to 4 PM at the mountain’s location. It’s colder up top: about 3–5°F less for every 1,000 ft you climb.'),
  ];
}

// 7-day forecast: a chart first (snow bars, high/low band), the full table behind "Show table"
function forecastTable(fc) {
  const days = fc.data.days.slice(0, 7);
  return [
    h('h4', {}, '7-day forecast'),
    chartSlot((el) => dayChart(el, {
      title: `Snowfall and temperature for the next ${days.length} days. ${days.map((d, i) => `${formatDay(d.date, i)}: ${d.snowfall > 0 ? d.snowfall : 0} inches of snow, ${d.tempLow} to ${d.tempHigh}°F`).join('. ')}.`,
      barUnit: '″',
      rightUnit: '°',
      days: days.map((d, i) => ({
        label: i === 0 ? 'Today' : formatDay(d.date, i).slice(0, 3),
        bar: d.snowfall > 0 ? d.snowfall : 0,
        barClass: 'snow',
        barLabel: d.snowfall > 0 ? `${d.snowfall}″` : '',
        lo: d.tempLow,
        hi: d.tempHigh,
        tip: `${formatDay(d.date, i)}: ${d.snowfall > 0 ? d.snowfall : 0}″ snow, ${d.tempLow}–${d.tempHigh}°F, wind ${d.windMax} mph`,
      })),
    })),
    h('div', { class: 'chart-key' }, h('span', {}, h('i', { class: 'k-snow' }), 'Snow (inches)'), h('span', {}, h('i', { class: 'k-band' }), 'Low to high °F (right)')),
    h('details', { class: 'data-table' },
      h('summary', {}, 'Show table'),
      h('div', { class: 'table-scroll' },
        h('table', { class: 'forecast-table' },
          h('thead', {}, h('tr', {},
            ['Day', 'Snow', 'High', 'Low', 'Feels like', 'Wind', 'Gusts'].map((x) => h('th', { scope: 'col' }, x)))),
          h('tbody', {}, fc.data.days.map((d, i) => h('tr', {},
            h('th', { scope: 'row' }, formatDay(d.date, i)),
            h('td', {}, `${d.snowfall > 0 ? d.snowfall : 0}"`),
            h('td', {}, `${d.tempHigh}°`),
            h('td', {}, `${d.tempLow}°`),
            h('td', {}, d.feelsLow != null ? `${d.feelsLow}–${d.feelsHigh}°` : '—'),
            h('td', {}, `${d.windMax} mph`),
            h('td', {}, `${d.gustMax} mph`))))))),
  ];
}
