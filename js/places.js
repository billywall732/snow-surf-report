// The parts the Snow and Surf tabs share, in the redesign's layout (approved
// prototype, design/redesign/.../site-prototype.html):
//   page head · "Your profile" strip · hero "Picked for you" card · your pinned spots
//   as chips · filter chips + search + region · map beside a list grouped Go /
//   Worth a look (Skip folded away) · the Alerts card.
// The detail view (#snow/<id>, #surf/<id>) opens as a sheet: score ring, tiles,
// the week, why it's rated that way, then the tab's full detail content.
//
// Each tab calls createPlacesTab() with what's different (its tiles, row numbers,
// week, filters, detail content). Pins and list choices are saved in this browser.
import { createMap, legendIcon } from './map.js';
import { drawCharts, h, state } from './ui.js';
import { verdictFor } from './verdict.js';
import { arrow, ico } from './icons.js';
import { fitFor, inRange, onRiderChange, openProfile, pickFor, profileSet, riderLine } from './rider.js';
import { onProfileChange } from './skill.js';

const MAX_PINS = 4;
const instances = [];

// Redraw every tab's map (after a resize, or when a tab becomes visible).
export function redrawMaps() {
  for (const t of instances) t.redrawMap();
}

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

// "Mammoth Lakes, CA"
export const place = (item) => (item.city ? `${item.city}, ${item.region}` : item.region);

const STATE_NAMES = {
  AK: 'Alaska', AL: 'Alabama', AR: 'Arkansas', AZ: 'Arizona', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', IA: 'Iowa', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', MA: 'Massachusetts', MD: 'Maryland', ME: 'Maine', MI: 'Michigan',
  MN: 'Minnesota', MO: 'Missouri', MS: 'Mississippi', MT: 'Montana', NC: 'North Carolina', ND: 'North Dakota',
  NE: 'Nebraska', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NV: 'Nevada', NY: 'New York', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VA: 'Virginia', VT: 'Vermont', WA: 'Washington', WI: 'Wisconsin',
  WV: 'West Virginia', WY: 'Wyoming',
};
// A "State" filter for a tab: only the states that have places, A–Z by name.
export function stateFilter(items) {
  const codes = [...new Set(items.map((x) => x.region))];
  const options = codes.map((c) => [c, STATE_NAMES[c] ?? c]).sort((a, b) => a[1].localeCompare(b[1]));
  return { id: 'state', label: 'State', allLabel: 'All states', options, test: (x, v) => x.region === v };
}
export const stateName = (code) => STATE_NAMES[code] ?? code;

// ---------- Small pieces from the design ----------

// Verdict -> the design's three colors: go, look (worth a look), skip (also not open / not rated)
export const vkey = (item) => ({ go: 'go', maybe: 'look' })[verdictFor(item).key] ?? 'skip';
const vpill = (item) => h('span', { class: `pill ${vkey(item)}` }, verdictFor(item).label);
const svgEl = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstElementChild; };

// The score ring: five segments around the number
export function ring(item, size = 60) {
  const sc = item.rating.score;
  const w = size >= 56 ? 5 : 4;
  const r = (size - w) / 2 - 1;
  let segs = '';
  for (let i = 0; i < 5; i++) {
    segs += `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" pathLength="100" fill="none" stroke-width="${w}" stroke-linecap="round" stroke="${sc != null && i < sc ? 'var(--c)' : 'var(--surface-2)'}" stroke-dasharray="14 86" stroke-dashoffset="${-(i * 20 + 3)}"/>`;
  }
  const el = h('span', { class: `ring v-${vkey(item)}`, style: `width:${size}px;height:${size}px;--rs:${Math.round(size * 0.36)}px`, role: 'img', 'aria-label': sc == null ? 'Not rated' : `Rated ${sc} of 5` },
    h('b', {}, sc ?? '–'), size >= 56 ? h('small', {}, 'OF 5') : null);
  el.prepend(svgEl(`<svg viewBox="0 0 ${size} ${size}" aria-hidden="true">${segs}</svg>`));
  return el;
}

// Seven little bars for the row (no labels)
function spark({ vals, color, hot }) {
  const w = 64; const ht = 22; const max = Math.max(1, ...vals.map((v) => v ?? 0)); const bw = w / Math.max(1, vals.length);
  return svgEl(`<svg class="spark" width="${w}" height="${ht}" viewBox="0 0 ${w} ${ht}" aria-hidden="true">${vals.map((v, i) => {
    const bh = Math.max(2, ((v ?? 0) / max) * (ht - 2));
    return `<rect x="${i * bw + 1}" y="${ht - bh}" width="${bw - 2.5}" height="${bh}" rx="1.5" fill="${color}" opacity="${hot(v, i) ? 1 : 0.35}"/>`;
  }).join('')}</svg>`);
}

// The week: a labelled bar per day
const DOW = (date) => new Date(`${date}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
export function weekStrip({ vals, dates, color, hot, fmt, label }) {
  const max = Math.max(1, ...vals.map((v) => v ?? 0));
  return h('div', { class: 'week', style: `--bc:${color}`, role: 'img', 'aria-label': `${label}: ${vals.map((v, i) => `${i ? DOW(dates[i]) : 'today'} ${fmt(v)}`).join(', ')}` },
    vals.map((v, i) => h('div', { class: `d${hot(v, i) ? ' hot' : ''}${i === 0 ? ' today' : ''}` },
      h('span', { class: 'v' }, fmt(v)),
      h('span', { class: 'bar', style: `height:${Math.round(6 + ((v ?? 0) / max) * 46)}px` }),
      h('span', {}, i === 0 ? 'Today' : DOW(dates[i])))));
}

// Condition tiles: [{ k, icon (node), c (color), v, s, tone: 'good' | 'warn' }]
export function tilesEl(list) {
  return h('div', { class: 'ctiles' }, list.filter(Boolean).map((t) => h('div', { class: `ctile ${t.tone ?? ''}`, title: t.title ?? '' },
    h('span', { class: 'tk' }, t.k),
    h('span', { class: 'ti', style: `--tc:${t.c ?? 'var(--ink-2)'}` }, t.icon),
    h('span', { class: 'tv' }, t.v),
    h('span', { class: 'ts' }, t.s || ' '))));
}

const secTitle = (icon, text, extra) => h('div', { class: 'sec-title' }, ico(icon), text, extra ?? null);
// "+1 long period (13 s)" -> a green chip "long period (13 s)"; "-1 …" -> amber
const whyChips = (factors = []) => h('div', { class: 'why' }, factors.length
  ? factors.map((f) => h('span', { class: f.startsWith('+') ? 'up' : f.startsWith('-') ? 'down' : '' }, f.replace(/^[+-]\d\s*/, '')))
  : h('span', {}, 'Starts at 2; nothing today moved it up or down'));

/**
 * opts = {
 *   key:        'snow' | 'surf' (address prefix, element ids)
 *   panelId:    id of the tab's <section>
 *   section:    report.sections.snow / .surf
 *   words:      { one: 'mountain', many: 'mountains', mine: 'My mountains', all: 'All mountains', allNote }
 *   pinKey, listKey:  localStorage keys
 *   filters:    [{ id, label, allLabel, options, test(item, value), initial?(), onChange?(value) }]
 *               The first one (Area) sits in the toolbar; the rest are under "More filters".
 *   lookAhead:  true adds a "Look ahead" choice (next 3, 5 or 7 days); the tab reads it with tab.days()
 *   sorts:      [{ value, label, compare(a, b) }]   (first one is the default)
 *   searchPlaceholder, matches(item, query)
 *   rowExtras(item)   -> tags after the name (e.g. pass tags)
 *   extraControls()   -> more controls under "More filters"
 *   extraFilter(item) -> false hides an item from the list and fades it on the map
 *   rowMeta(item)     -> [[icon node, text], ...] the small line under a row's name
 *   rowValue(item)    -> [big, small] on the right of a row (e.g. ['4.3 ft', '@ 13 s'])
 *   week(item)        -> { label, vals, dates, color, hot(v, i), fmt(v) } for the 7-day strip and row spark
 *   tiles(item)       -> condition tiles for the hero and the detail view
 *   summary(item)     -> one sentence under the verdict in the detail view
 *   heroExtra(item)   -> nodes in the hero after the tiles (e.g. the tide)
 *   detailPill(item)  -> a pill shown next to the buttons in the detail view
 *   detailBody(item)  -> nodes for the detail view, after the design's summary
 *   detailButtons(item) -> extra buttons beside Pin in the detail view (e.g. Notify me)
 *   afterMine(pinnedIds) -> nodes after the pinned chips (e.g. the tide card)
 *   itemClass(item)   -> extra CSS classes for the list row and map pin (e.g. 'pass-ikon')
 *   mapLabel:   'Ikon and Epic mountains'
 *   after()           -> nodes at the very end (e.g. the "Alerts" card)
 *   onPinsChange(pinnedIds)
 * }
 */
export function createPlacesTab(opts) {
  const { key, section, words } = opts;
  const byId = (id) => section.items.find((x) => x.id === id);
  const known = new Set(section.items.map((x) => x.id));
  const isSurf = key === 'surf';

  let pinned = load(opts.pinKey, []).filter((id) => known.has(id)).slice(0, MAX_PINS);
  const defaults = Object.fromEntries(opts.filters.map((f) => [f.id, 'all']));
  let list = { ...defaults, sort: opts.sorts[0].value, days: 3, ...load(opts.listKey, {}), query: '' };
  // Filter chips: fit (fits me), near (in range), pins (my spots), all
  if (!['fit', 'near', 'pins', 'all'].includes(list.chip)) list.chip = profileSet(key) ? 'fit' : 'all';
  let pendingPin = null; // a place waiting to replace a pin (when all 4 are taken)
  let selectedId = null; // the place open in the detail view
  let openedByUs = false; // did this page add the #key/<id> history entry?
  let visibleIds = new Set();
  const filterSelects = {}; // filter id -> its <select>
  let mapView = null; // built the first time the map scrolls near the screen
  let mapWanted = false;
  const isPinned = (id) => pinned.includes(id);

  const els = {
    profile: h('a', { class: 'foryou', href: '#profile' }),
    hero: h('div'),
    spots: h('div', { class: 'myspots-wrap' }),
    pinMsg: h('p', { class: 'pin-msg', role: 'status' }),
    chips: h('div', { class: 'fchips', role: 'group', 'aria-label': 'Show' }),
    count: h('span', { class: 'muted list-count', 'aria-live': 'polite' }),
    listTitle: h('h2', { id: `${key}-h-all` }),
    list: h('div', { class: 'plist' }),
    map: h('div', { class: 'map-wrap' }),
    mapNote: h('p', { class: 'fine map-note', 'aria-live': 'polite' }),
    afterMine: h('div'),
  };
  els.profile.addEventListener('click', (e) => { e.preventDefault(); openProfile(); });

  const dialog = h('dialog', { id: `${key}-detail`, class: 'detail', 'aria-labelledby': `${key}-detail-title` });
  document.body.append(dialog);

  const updatedOn = state.report?.generatedAt
    ? new Date(state.report.generatedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';
  const [search, region, more] = toolbarControls();
  const allSection = h('section', { class: 'card split-list', id: `${key}-all`, 'aria-labelledby': `${key}-h-all` },
    h('div', { class: 'list-head' }, els.listTitle, els.count),
    els.list);
  const legend = [['v-go', 'Go'], ['v-look', 'Worth a look'], ['v-skip', 'Skip']];

  document.getElementById(opts.panelId).replaceChildren(
    h('div', { class: 'page-head' },
      h('p', { class: 'eyebrow' }, updatedOn),
      h('h1', {}, isSurf ? 'Surf' : 'Snow')),
    h('div', { class: 'stack' },
      els.profile,
      els.hero,
      els.spots,
      els.pinMsg,
      els.afterMine,
      h('div', { class: 'toolbar' }, els.chips, search, region),
      more,
      h('div', { class: 'split' },
        h('section', { 'aria-labelledby': `${key}-h-map`, class: 'card split-map' },
          h('h2', { id: `${key}-h-map`, class: 'visually-hidden' }, 'Map'),
          els.mapNote,
          els.map,
          h('div', { class: 'map-legend' },
            legend.map(([cls, text]) => h('span', {}, legendIcon('dot', cls), text)),
            h('span', { class: 'hint' }, 'Tap a pin for details. Pinch or + to zoom.'))),
        allSection),
      opts.after?.() ?? ''),
  );

  // The map is far down the page, so don't draw it until it's about to scroll
  // into view. (IntersectionObserver tells us when an element nears the screen.)
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        mapWanted = true;
        io.disconnect();
        redrawMap();
      }
    }, { rootMargin: '600px' });
    io.observe(els.map);
  } else {
    mapWanted = true;
  }

  // ---------- Re-draw ----------

  function update() {
    updateTop();
    updateList();
    drawCharts();
  }

  // The profile strip, the hero card, and your spots
  function updateTop() {
    els.profile.replaceChildren(ico('user'),
      h('span', { class: 'fy-t' }, h('b', {}, `Your ${key} profile`), h('span', {}, riderLine(key))),
      h('span', { class: 'linkish' }, profileSet(key) ? 'Edit' : 'Set up'));
    els.hero.replaceChildren(heroCard() ?? '');
    els.spots.replaceChildren(spotChips());
    els.afterMine.replaceChildren(...(opts.afterMine?.(pinned) ?? []));
  }

  function heroCard() {
    const pick = pickFor(key);
    if (!pick) return null;
    const { item } = pick;
    const more = h('button', { type: 'button', class: 'btn sm ghost hero-more' }, 'Details', ico('right'));
    more.addEventListener('click', () => openDetail(item.id));
    // Fit chips, minus any fact a tile below already shows (opts.inTiles)
    const fits = pick.reasons.filter((r) => !opts.inTiles?.(r));
    const reasons = [...pick.blockers.map((b) => h('span', { class: 'no' }, ico('x'), b)), ...fits.slice(0, 3).map((r) => h('span', {}, ico('check'), r))];
    // "Rated 4 for fresh snow, snow on the way": the amounts are in the tiles, so drop "(13″ / 48h)"
    const up = (item.rating.factors ?? []).filter((f) => f.startsWith('+')).map((f) => f.replace(/^\+\d\s*/, '').replace(/\s*\([^)]*\)$/, '')).slice(0, 2);
    // A Skip day: say so, rather than "Picked for you"
    const slow = !isSurf && vkey(item) === 'skip';
    const wk = opts.week(item);
    return h('article', { class: 'card pick hero' },
      h('div', { class: 'pick-top' },
        h('span', { class: 'kicker' }, ico(isSurf ? 'wave' : 'snow'), slow ? 'Slow day · best near you' : pick.mine ? 'Picked for you' : `Best ${key} today`),
        vpill(item)),
      h('div', { class: 'pick-main' },
        ring(item, 62),
        h('div', { style: 'min-width:0' },
          h('h2', {}, item.name),
          h('div', { class: 'loc' }, [place(item), item.area].filter(Boolean).join(' · '))),
        more),
      reasons.length ? h('div', { class: 'hero-reasons' }, reasons) : null,
      tilesEl(opts.tiles(item)),
      opts.heroExtra?.(item) ?? null,
      wk ? h('div', { class: 'hero-week' }, secTitle('cal', wk.label), weekStrip(wk)) : null,
      up.length ? h('p', { class: 'hero-why' }, ico('check'), `Rated ${item.rating.score} for ${up.join(', ')}.`) : null);
  }

  function spotChips() {
    const add = h('button', { type: 'button', class: 'spot-chip add' }, ico('plus'), pinned.length ? 'Pin more' : `Pin a ${words.one}`);
    add.addEventListener('click', () => { setChip('all'); allSection.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); });
    return h('div', { class: 'myspots', role: 'group', 'aria-label': `Your ${words.many}` },
      h('span', { class: 'lbl' }, ico('star'), 'Your spots'),
      pinned.map((id) => {
        const x = byId(id);
        const b = h('button', { type: 'button', class: 'spot-chip' }, h('span', { class: `rate sm v-${vkey(x)}` }, x.rating.score ?? '–'), x.name);
        b.addEventListener('click', () => openDetail(id));
        return b;
      }),
      pinned.length < MAX_PINS ? add : null);
  }

  function updateList() {
    const rows = filteredSorted();
    const go = rows.filter((x) => vkey(x) === 'go');
    const look = rows.filter((x) => vkey(x) === 'look');
    const rest = rows.filter((x) => vkey(x) === 'skip');
    const head = (item) => h('div', { class: 'group-head' }, vpill(item));
    const nodes = [];
    if (go.length) nodes.push(h('div', { class: 'group-head' }, vpill(go[0]), h('span', { class: 'group-n' }, String(go.length))), ...go.map(listRow));
    if (look.length) nodes.push(h('div', { class: 'group-head' }, vpill(look[0]), h('span', { class: 'group-n' }, String(look.length))), ...look.map(listRow));
    if (rest.length && (go.length || look.length) && !list.query) {
      // Folded away, remembering whether you opened it
      const fold = h('details', { class: 'more-list' },
        h('summary', {}, ico('down'), `Show ${rest.length} rated Skip or not open`),
        h('div', { class: 'plist' }, rest.map(listRow)));
      fold.open = restOpen;
      fold.addEventListener('toggle', () => { restOpen = fold.open; });
      nodes.push(fold);
    } else if (rest.length) {
      nodes.push(head(rest[0]), ...rest.map(listRow));
    }
    if (!rows.length) {
      const msg = list.query ? `Nothing matches “${list.query}”.` : list.chip === 'fit' ? 'Nothing fits your profile today. ' : list.chip === 'pins' ? `No pinned ${words.many} yet. Open one and tap Pin. ` : `No ${words.many} match these filters. `;
      const all = h('button', { type: 'button', class: 'linkish' }, 'Show all');
      all.addEventListener('click', () => setChip('all'));
      nodes.push(h('p', { class: 'muted empty-list' }, msg, list.chip !== 'all' && !list.query ? all : null));
    }
    els.list.replaceChildren(...nodes);
    els.listTitle.textContent = `${rows.length} ${rows.length === 1 ? words.one : words.many}`;
    const total = section.items.length;
    els.count.textContent = rows.length < total ? `of ${total}` : '';

    visibleIds = new Set(rows.map((x) => x.id));
    redrawMap();
  }

  let restOpen = false; // "Show N more" in the list
  const filtering = () => list.chip !== 'all' || opts.filters.some((f) => list[f.id] !== 'all');
  let fitPending = filtering(); // zoom to the saved filters once the map is drawn

  function redrawMap() {
    if (!mapWanted || document.getElementById(opts.panelId).hidden) return; // drawn when shown
    // Build the map the first time, or again only if its width changed
    const width = els.map.clientWidth;
    if (!mapView || Math.abs(mapView.width - width) > 1) {
      mapView = createMap(els.map, { items: section.items, icon: 'dot', label: opts.mapLabel, width, onSelect: openDetail, classFor: (x) => `${opts.itemClass?.(x) ?? ''} v-${vkey(x)}` });
      fitPending ||= filtering();
    }
    mapView.update({ pinned: new Set(pinned), selected: selectedId, visible: visibleIds });
    if (fitPending) {
      fitPending = false;
      mapView.fit(filtering() ? visibleIds : new Set());
    }
    const n = visibleIds.size;
    els.mapNote.textContent = filtering() && !n ? `No ${words.many} match these filters.` : '';
  }

  function refresh() {
    update();
    if (dialog.open && selectedId) renderDetail(selectedId);
  }
  // The hero and "Fits me" depend on your Rider Profile and surf level/board
  onRiderChange(refresh);
  onProfileChange(refresh);

  // ---------- Pins ----------

  function togglePin(id) {
    const item = byId(id);
    pendingPin = null;
    if (isPinned(id)) {
      pinned = pinned.filter((p) => p !== id);
      els.pinMsg.textContent = `Unpinned ${item.name}.`;
    } else if (pinned.length >= MAX_PINS) {
      // All slots taken: ask which pin to swap out, right where you tapped.
      pendingPin = id;
      els.pinMsg.textContent = `${words.mine} is full. Choose one to replace with ${item.name}.`;
      refresh();
      document.querySelector(`#${key}-detail .pin-replace button`)?.focus();
      return;
    } else {
      pinned = [...pinned, id];
      els.pinMsg.textContent = `Pinned ${item.name}.`;
    }
    pinsChanged();
  }

  function replacePin(oldId) {
    const newId = pendingPin;
    pinned = pinned.map((p) => (p === oldId ? newId : p)); // keeps its position
    pendingPin = null;
    els.pinMsg.textContent = `Replaced ${byId(oldId).name} with ${byId(newId).name}.`;
    pinsChanged();
  }

  // Replace all pins at once (e.g. with the pins saved in your account).
  function setPinned(ids) {
    pinned = (ids ?? []).filter((id) => known.has(id)).slice(0, MAX_PINS);
    save(opts.pinKey, pinned);
    refresh();
  }

  function pinsChanged() {
    save(opts.pinKey, pinned);
    opts.onPinsChange?.(pinned);
    api.onPinsChange?.(pinned);
    refresh();
  }

  function replacePrompt(id) {
    const cancel = h('button', { type: 'button', class: 'cancel' }, 'Cancel');
    cancel.addEventListener('click', (e) => {
      e.stopPropagation();
      pendingPin = null;
      els.pinMsg.textContent = '';
      refresh();
    });
    return h('div', { class: 'pin-replace', role: 'group', 'aria-label': `Replace a pinned ${words.one} with ${byId(id).name}` },
      h('p', {}, `${words.mine} is full (${MAX_PINS}). Replace one with ${byId(id).name}?`),
      h('div', { class: 'pin-replace-options' },
        pinned.map((p) => {
          const b = h('button', { type: 'button' }, `Replace ${byId(p).name}`);
          b.addEventListener('click', (e) => { e.stopPropagation(); replacePin(p); });
          return b;
        }),
        cancel));
  }

  function pinButton(item) {
    const on = isPinned(item.id);
    const b = h('button', { type: 'button', class: `btn ${on ? 'ghost' : 'primary'}`, 'aria-pressed': String(on) }, ico('star'), on ? 'Pinned' : 'Pin this spot');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePin(item.id);
    });
    return b;
  }

  // ---------- Toolbar and list ----------

  // Change a filter from outside (e.g. the Notifications page changed your level).
  function setFilter(id, value) {
    const sel = filterSelects[id];
    if (!sel) return;
    const v = [...sel.options].some((o) => o.value === value) ? value : 'all';
    sel.value = v;
    list[id] = v;
    fitPending = true;
    updateList();
  }

  const remember = () => {
    const { query, ...choices } = list;
    save(opts.listKey, choices);
  };

  function setChip(v) {
    list.chip = v;
    remember();
    drawChips();
    fitPending = true;
    updateList();
  }
  function drawChips() {
    const labels = isSurf
      ? [['fit', 'Fits me'], ['near', 'In range'], ['pins', 'My spots'], ['all', 'All']]
      : [['fit', 'For me'], ['near', 'In range'], ['pins', 'My mountains'], ['all', 'All']];
    els.chips.replaceChildren(...labels.map(([v, l]) => {
      const b = h('button', { type: 'button', class: 'fchip', 'aria-pressed': String(list.chip === v) }, v === 'fit' ? ico('user') : null, l);
      b.addEventListener('click', () => setChip(v));
      return b;
    }));
  }

  function filterControl(f, { pillSelect = false } = {}) {
    const choices = f.options.map((o) => (Array.isArray(o) ? o : [o, o])); // [value, label]
    const sel = h('select', { id: `${key}-${f.id}`, class: pillSelect ? 'pselect' : null, 'aria-label': f.label },
      h('option', { value: 'all' }, f.allLabel),
      choices.map(([value, label]) => h('option', { value }, label)));
    const start = f.initial ? f.initial() ?? 'all' : list[f.id];
    list[f.id] = choices.some(([value]) => value === start) ? start : 'all';
    sel.value = list[f.id];
    sel.addEventListener('change', () => {
      list[f.id] = sel.value;
      remember();
      f.onChange?.(sel.value);
      fitPending = true; // zoom the map to what's left
      updateList();
    });
    filterSelects[f.id] = sel;
    return pillSelect ? sel : h('label', { class: 'control' }, h('span', {}, f.label), sel);
  }

  // [search box, region select, "More filters"]
  function toolbarControls() {
    drawChips();
    const input = h('input', { type: 'search', id: `${key}-search`, placeholder: opts.searchPlaceholder, autocomplete: 'off', 'aria-label': opts.searchPlaceholder });
    input.addEventListener('input', () => { list.query = input.value.trim().toLowerCase(); updateList(); });
    const searchBox = h('label', { class: 'psearch' }, ico('search'), input);

    const [first, ...others] = opts.filters;
    let days = null;
    if (opts.lookAhead) {
      const sel = h('select', { id: `${key}-days` }, [3, 5, 7].map((n) => h('option', { value: n }, `Next ${n} days`)));
      list.days = [3, 5, 7].includes(Number(list.days)) ? Number(list.days) : 3;
      sel.value = String(list.days);
      sel.addEventListener('change', () => { list.days = Number(sel.value); remember(); updateList(); });
      days = h('label', { class: 'control' }, h('span', {}, 'Look ahead'), sel);
    }
    const sort = h('select', { id: `${key}-sort` }, opts.sorts.map((s) => h('option', { value: s.value }, s.label)));
    sort.value = opts.sorts.some((s) => s.value === list.sort) ? list.sort : opts.sorts[0].value;
    list.sort = sort.value;
    sort.addEventListener('change', () => { list.sort = sort.value; remember(); updateList(); });

    const moreBox = h('details', { class: 'more-filters' },
      h('summary', {}, ico('filter'), 'More filters', ico('down')),
      h('div', { class: 'list-controls' }, others.map((f) => filterControl(f)), days, h('label', { class: 'control' }, h('span', {}, 'Sort'), sort)),
      opts.extraControls?.());
    return [searchBox, first ? filterControl(first, { pillSelect: true }) : null, moreBox];
  }

  function chipTest(x) {
    if (list.chip === 'pins') return isPinned(x.id);
    if (list.chip === 'near') return inRange(key, x);
    if (list.chip === 'fit') {
      if (!profileSet(key)) return true;
      const f = fitFor(key, x);
      return f.ok && f.fits !== false;
    }
    return true;
  }

  function filteredSorted({ ignoreQuery = false } = {}) {
    const rows = section.items.filter((x) =>
      chipTest(x) &&
      opts.filters.every((f) => list[f.id] === 'all' || f.test(x, list[f.id])) &&
      opts.extraFilter?.(x) !== false &&
      (ignoreQuery || !list.query || opts.matches(x, list.query)));
    const sorter = opts.sorts.find((s) => s.value === list.sort) ?? opts.sorts[0];
    // Every sort ends with A–Z, so ties are in a predictable order.
    return rows.sort((a, b) => sorter.compare(a, b) || a.name.localeCompare(b.name));
  }

  function listRow(item) {
    const score = item.rating.score;
    const fit = list.chip !== 'fit' && profileSet(key) ? fitFor(key, item) : null;
    const [big, small] = opts.rowValue(item);
    const wk = opts.week(item);
    const b = h('button', {
      type: 'button',
      class: `prow ${opts.itemClass?.(item) ?? ''}${isPinned(item.id) ? ' is-pinned' : ''}`,
      'aria-label': `${item.name}, ${place(item)}. ${verdictFor(item).label}, ${score ?? 'not rated'} of 5. ${item.rating.reason}. Open details.`,
    },
      h('span', { class: `rate v-${vkey(item)}` }, score ?? '–'),
      h('span', { class: 'body' },
        h('span', { class: 'title' }, h('span', { class: 'nm' }, item.name), isPinned(item.id) ? ico('star') : null,
          fit?.ok && fit.fits !== false ? h('span', { class: 'fit-tag' }, isSurf ? 'Fits you' : 'For you') : null,
          opts.rowExtras?.(item) ?? null),
        h('span', { class: 'meta-icons' }, opts.rowMeta(item).filter(Boolean).map(([icon, text]) => h('span', {}, icon, text)))),
      wk ? spark(wk) : null,
      h('span', { class: 'val' }, big, h('small', {}, small)));
    b.addEventListener('click', () => openDetail(item.id));
    return b;
  }

  // ---------- Detail view ----------

  // Esc key: handle it ourselves so the address is fixed too.
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeDetail();
  });
  // Clicking the dimmed backdrop (outside the panel) closes it too.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) closeDetail(); });

  // Every way of closing comes here. If we added the #key/<id> history entry, go
  // Back (the hashchange handler then closes the panel), so the browser's Back
  // button doesn't reopen it. If you arrived on a shared link, just swap the
  // address to #key without leaving the site.
  function closeDetail() {
    if (location.hash.startsWith(`#${key}/`)) {
      if (openedByUs) {
        openedByUs = false;
        history.back();
        return;
      }
      // (the page you're looking at, which may not be this tab's)
      const page = document.querySelector('main > section:not([hidden])')?.id.replace('panel-', '') ?? key;
      history.replaceState(null, '', `#${page}`);
    }
    hideDetail();
  }

  function hideDetail() {
    selectedId = null;
    if (dialog.open) dialog.close();
    redrawMap();
  }

  function openDetail(id) {
    openedByUs = true;
    location.hash = `${key}/${id}`; // the hashchange handler opens the dialog
  }

  function syncDialogWithHash() {
    const m = location.hash.match(new RegExp(`^#${key}/([\\w-]+)$`));
    const item = m && byId(m[1]);
    if (item) {
      selectedId = item.id;
      renderDetail(item.id);
      if (!dialog.open) dialog.showModal(); // showModal traps focus inside and enables Esc
      drawCharts();
      redrawMap();
    } else if (dialog.open) {
      openedByUs = false;
      hideDetail();
    }
  }

  function renderDetail(id) {
    const item = byId(id);
    const close = h('button', { type: 'button', class: 'close-button', 'aria-label': 'Close details' }, ico('x'));
    close.addEventListener('click', closeDetail);
    const v = verdictFor(item);
    const wk = opts.week(item);
    dialog.replaceChildren(
      h('div', { class: 'detail-head' },
        h('div', { style: 'min-width:0' },
          h('span', { class: 'kicker' }, ico(isSurf ? 'wave' : 'snow'), item.area ?? stateName(item.region)),
          h('h2', { id: `${key}-detail-title` }, item.name),
          h('div', { class: 'loc' }, place(item), opts.rowExtras?.(item) ? [' · ', opts.rowExtras(item)] : null)),
        close),
      h('div', { class: 'detail-body' },
        h('div', { class: 'verdict-line' }, ring(item, 58),
          h('div', {}, h('div', { class: 't' }, `${v.label}${item.rating.score >= 4 ? ' today' : ''}`), h('div', { class: 's' }, opts.summary(item)))),
        h('div', { class: 'detail-actions' }, opts.detailPill?.(item) ?? h('span'),
          h('div', { class: 'detail-buttons' }, opts.detailButtons?.(item), pinButton(item))),
        pendingPin === id ? replacePrompt(id) : null,
        tilesEl(opts.tiles(item, { detail: true })),
        item.camUrl ? h('a', { class: 'cam-row', href: item.camUrl, target: '_blank', rel: 'noopener' },
          ico('cam'), h('span', {}, (item.camLabel || 'Live cam').replace(/\s*→$/, '')), ico('ext')) : null,
        wk ? h('div', {}, secTitle('cal', wk.label), weekStrip(wk)) : null,
        h('div', {}, secTitle('check', `Why it’s rated ${item.rating.score ?? '–'}`), whyChips(item.rating.factors)),
        opts.detailBody(item)),
    );
  }

  window.addEventListener('hashchange', syncDialogWithHash);
  update();
  // Arrived on a link like #surf/el-porto (e.g. from an alert email)? Open it once
  // the rest of the page (other tabs, Notifications) has finished setting up.
  setTimeout(syncDialogWithHash, 0);

  const api = { redrawMap, openDetail, pinned: () => [...pinned], refresh, setFilter, days: () => list.days ?? 3, refreshList: () => updateList(), setPinned, openList: () => setChip('all'), onPinsChange: null };
  instances.push(api);
  return api;
}

export { arrow };
