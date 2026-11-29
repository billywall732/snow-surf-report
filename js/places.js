// The parts the Snow and Surf tabs share: pin your top 4, a searchable and
// filterable list of every place, a detail view, and a map.
//
// Each tab calls createPlacesTab() with a description of what's different
// (its cards, filters, sorts, detail content and map icon). Everything else —
// saving pins, the "replace which pin?" prompt, the list, the dialog and its
// #snow/<id> or #surf/<id> address — lives here once.
//
// Pins and dropdown choices are saved in this browser (localStorage).
import { ratingBar } from './charts.js';
import { createMap, legendIcon } from './map.js';
import { drawCharts, h, rating, scoreLabel, state } from './ui.js';
import { verdictFor } from './verdict.js';

// List rows read "5/5 · GO" (rating, then label) to the left of the bar.
// Not open yet / not rated: just the label.
function rowVerdict(item) {
  const v = verdictFor(item);
  const s = item.rating.score;
  return h('span', { class: `rating-score verdict-${v.key}` }, v.key === 'closed' || s == null ? v.label : `${s}/5 · ${v.label}`);
}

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

// Tags after a place's name (passes, "Fits you"), each with a real separator in
// the text, so screen readers and copied text read "Rockies · Ikon, Epic", not "RockiesIkonEpic".
// visible: the first " · " shows on screen too (the detail view's header line)
function extrasWithSeparators(nodes, { visible = false } = {}) {
  const list = [nodes].flat(Infinity).filter(Boolean);
  if (!list.length) return null;
  return list.flatMap((n, i) => [
    i === 0 && visible ? ' · ' : h('span', { class: 'visually-hidden' }, i === 0 ? ' · ' : ', '),
    n,
  ]);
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

/**
 * opts = {
 *   key:        'snow' | 'surf' (address prefix, element ids)
 *   panelId:    id of the tab's <section>
 *   section:    report.sections.snow / .surf
 *   words:      { one: 'mountain', many: 'mountains', mine: 'My mountains', all: 'All mountains', allNote }
 *   pinKey, listKey:  localStorage keys
 *   filters:    [{ id, label, allLabel, options, test(item, value), initial?(), onChange?(value) }]
 *               options: ['West', ...] or [['beginner', 'Beginner'], ...] (value, label)
 *               initial/onChange: let a filter mirror a setting saved elsewhere
 *               The same dropdowns sit above the map too; changing one zooms the
 *               map to fit what's left.
 *   lookAhead:  true adds a "Look ahead" choice (next 3, 5 or 7 days) to the list;
 *               the tab reads it with tab.days()
 *   sorts:      [{ value, label, compare(a, b) }]   (first one is the default)
 *   searchPlaceholder, matches(item, query)
 *   rowExtras(item)   -> nodes after the place name (e.g. pass tags)
 *   extraControls()   -> extra filter controls shown under the dropdowns (e.g. skill chips)
 *   extraFilter(item) -> false hides an item from the list and fades it on the map
 *   rowStats(item)    -> one line of numbers under the name
 *   tile(item)        -> what a pinned place's small tile shows: { stats: ['2.3 ft @ 6 s', ...], insight }
 *                        (tapping the tile opens the full detail view)
 *   detailPill(item)  -> a pill shown next to the Pin button in the detail view
 *   detailBody(item)  -> nodes for the detail view, after the rating
 *   detailButtons(item) -> extra buttons beside Pin in the detail view (e.g. Notify me)
 *   top()             -> nodes shown above "My …" (e.g. the best-bet card)
 *   afterMine(pinnedIds) -> nodes shown after the pinned tiles (e.g. the tide card)
 *   itemClass(item)   -> extra CSS classes for the list row and map icon (e.g. 'pass-ikon')
 *   legend:     [[classes, label], ...] for the map legend (default: place / pinned / open)
 *   mapIcon:    'peak' | 'wave'
 *   mapLabel:   'Ikon and Epic mountains'
 *   after()           -> nodes at the very end (e.g. the "Alerts" card)
 *   onPinsChange(pinnedIds)
 * }
 */
export function createPlacesTab(opts) {
  const { key, section, words } = opts;
  const byId = (id) => section.items.find((x) => x.id === id);
  const known = new Set(section.items.map((x) => x.id));

  // Nothing is pinned until you pin it (first-time visitors get a "Pin favorite …" button)
  let pinned = load(opts.pinKey, []).filter((id) => known.has(id)).slice(0, MAX_PINS);
  const defaults = Object.fromEntries(opts.filters.map((f) => [f.id, 'all']));
  let list = { ...defaults, sort: opts.sorts[0].value, days: 3, ...load(opts.listKey, {}), query: '' };
  let pendingPin = null; // a place waiting to replace a pin (when all 4 are taken)
  let selectedId = null; // the place open in the detail view
  let openedByUs = false; // did this page add the #key/<id> history entry?
  let visibleIds = new Set();
  const filterSelects = {}; // filter id -> its <select>s (list and map), kept in step
  let mapView = null; // built the first time the map scrolls near the screen
  let mapWanted = false;
  const isPinned = (id) => pinned.includes(id);

  const els = {
    pinned: h('div', { class: 'tiles' }),
    pinMsg: h('p', { class: 'pin-msg', role: 'status' }),
    pinHeadButton: h('button', { type: 'button', class: 'text-button pin-favorites-link' }),
    pinHint: h('p', { class: 'pin-hint' }),
    count: h('p', { class: 'fine list-count', 'aria-live': 'polite' }),
    list: h('ul', { class: 'resort-list' }),
    map: h('div', { class: 'map-wrap' }),
    mapNote: h('p', { class: 'fine map-note', 'aria-live': 'polite' }),
    afterMine: h('div'),
  };

  // Every place: search, filters and the list (grouped Go / Worth a look, the rest
  // folded away), side by side with the map on wide screens.
  const allBody = h('div', { id: `${key}-all-body`, class: 'all-body' }, els.pinHint, listControls(), els.count, els.list);
  function setListOpen() { /* (always open now; kept for the "Pin favorite …" button) */ }

  // "Pin favorite mountains": open the full list (search, filters, ☆ buttons),
  // bring it into view and put the cursor in the search box.
  function startPinning() {
    setListOpen(true);
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    allSection.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    document.getElementById(`${key}-search`)?.focus({ preventScroll: true });
  }
  els.pinHeadButton.addEventListener('click', startPinning);

  const allSection = h('section', { class: 'all-mountains card split-list', id: `${key}-all`, 'aria-labelledby': `${key}-h-all` },
    h('div', { class: 'section-head' },
      h('h2', { id: `${key}-h-all` }, words.all),
      h('p', { class: 'fine' }, `${words.allNote} · search, filter and pin`)),
    allBody);

  const dialog = h('dialog', { id: `${key}-detail`, class: 'detail', 'aria-labelledby': `${key}-detail-title` });
  document.body.append(dialog);

  // Top 6 today: best-rated places stay behind a collapsed heading until requested.
  // Places you can't ride yet (a closed mountain) never make the six.
  function topSix() {
    const six = [...section.items]
      .filter((x) => x.rating.score != null && verdictFor(x).key !== 'closed')
      // Ties: the day's best bet first (it already broke the tie), then A–Z
      .sort((a, b) => b.rating.score - a.rating.score || (b.id === section.bestBet?.id) - (a.id === section.bestBet?.id) || a.name.localeCompare(b.name))
      .slice(0, 6);
    if (!six.length) return null;
    return h('details', { class: 'pill-details top-six', 'aria-labelledby': `${key}-h-top` },
      // A pill you tap to open: "Top 6 Mountains Today ⌄"
      h('summary', { class: 'pill-summary' },
        h('span', { id: `${key}-h-top`, class: 'pill-title', role: 'heading', 'aria-level': '2' },
          `Top ${six.length} ${key === 'snow' ? 'Mountains' : 'Beaches'} Today`),
        h('span', { class: 'chevron', 'aria-hidden': 'true' })),
      h('div', { class: 'top-six-row' }, six.map((item) => {
        const b = h('button', { type: 'button', class: 'top-six-card', 'aria-label': `${item.name}, ${place(item)}. ${verdictFor(item).label}, ${item.rating.score} of 5. ${item.rating.reason}. Open details.` },
          h('span', { class: 'top-six-name', title: item.name }, item.name),
          h('span', { class: 'top-six-where' }, place(item)),
          h('span', { class: 'tile-rating' }, ratingBar(item.rating.score), scoreLabel(item)),
          h('span', { class: 'top-six-why' }, item.rating.reason));
        b.addEventListener('click', () => openDetail(item.id));
        return b;
      })));
  }

  const updatedOn = state.report?.generatedAt
    ? new Date(state.report.generatedAt).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
    : '';
  document.getElementById(opts.panelId).replaceChildren(
    h('div', { class: 'page-head' },
      h('p', { class: 'eyebrow' }, updatedOn),
      h('h1', {}, key === 'snow' ? 'Snow' : 'Surf')),
    h('div', { class: 'top-grid' }, opts.top?.() ?? []),
    // Two pills, closed until tapped: Recommended For You, then Top 6 Today
    opts.recs?.() ?? '',
    topSix() ?? '',
    h('section', { 'aria-labelledby': `${key}-h-mine` },
      h('div', { class: 'section-head' },
        h('h2', { id: `${key}-h-mine` }, words.mine),
        els.pinHeadButton),
      els.pinMsg,
      els.pinned),
    els.afterMine,
    h('div', { class: 'split' },
    allSection,
    h('section', { 'aria-labelledby': `${key}-h-map`, class: 'map-section card split-map' },
      h('div', { class: 'section-head' },
        h('h2', { id: `${key}-h-map`, class: 'visually-hidden' }, 'Map'),
        h('p', { class: 'fine map-legend' },
          (opts.legend ?? [
            ['', `${words.one[0].toUpperCase()}${words.one.slice(1)}`],
            ['is-pinned', 'Pinned'],
          ]).map(([cls, text]) => h('span', { class: 'legend-item' }, legendIcon(opts.mapIcon, cls), ` ${text}`))),
        h('p', { class: 'fine map-hint' }, 'Tap one for details. Pinch or + to zoom; zoomed in, places close together spread apart.')),
      els.mapNote,
      els.map)),
    opts.after?.() ?? '',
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
  // Two parts, so typing in the search box doesn't rebuild the pinned cards
  // (and their charts) on every keystroke.

  function update() {
    updatePins();
    updateList();
    drawCharts();
  }

  function updatePins() {
    // Next to the heading: "Pin favorites" (or "Change pins" once all 4 are set)
    els.pinHeadButton.hidden = pinned.length === 0; // (the big button below does it then)
    els.pinHeadButton.textContent = pinned.length < MAX_PINS ? '☆ Pin favorites' : 'Change pins';
    // In the list: how pinning works, and how many are left
    els.pinHint.textContent = `Tap ☆ next to a ${words.one} to pin it, ★ to unpin. ${pinned.length} of ${MAX_PINS} pinned.`;

    if (!pinned.length) {
      // Nothing pinned yet: one clear button instead of four empty tiles
      const go = h('button', { type: 'button', class: 'action-button pin-start', id: `${key}-pin-start` }, `☆ Pin favorite ${words.many}`);
      go.addEventListener('click', startPinning);
      els.pinned.replaceChildren(h('div', { class: 'card pin-empty' },
        h('p', { class: 'pin-empty-title' }, `Pick up to ${MAX_PINS} favorite ${words.many}`),
        h('p', { class: 'fine' }, `They’ll show here with today’s conditions at a glance, and your alerts watch them.`),
        go));
      els.afterMine.replaceChildren(...(opts.afterMine?.(pinned) ?? []));
      return;
    }
    const empty = Array.from({ length: MAX_PINS - pinned.length }, () => {
      const b = h('button', { type: 'button', class: 'tile tile-empty' },
        h('span', { class: 'tile-plus', 'aria-hidden': 'true' }, '+'),
        h('span', {}, `Pin a ${words.one}`));
      b.addEventListener('click', startPinning); // the full list, search box ready
      return b;
    });
    els.pinned.replaceChildren(...pinned.map((id) => tile(byId(id))), ...empty);
    els.afterMine.replaceChildren(...(opts.afterMine?.(pinned) ?? []));
  }

  // A pinned place's tile: name, rating and a couple of numbers; on wider screens
  // also the town, a one-line insight and "Details". Tap it for everything else.
  function tile(item) {
    const { stats = [], insight = '' } = opts.tile(item);
    const score = item.rating.score;
    const b = h('button', {
      type: 'button',
      class: `tile ${opts.itemClass?.(item) ?? ''}`,
      'aria-label': `${item.name}, ${place(item)}. ${score ?? 'Not rated'} of 5. ${stats.join(', ')}. ${insight} Open details.`,
    },
      h('span', { class: 'tile-name', title: item.name }, item.name),
      h('span', { class: 'tile-where' }, place(item)),
      h('span', { class: 'tile-rating' }, ratingBar(score), scoreLabel(item)),
      h('span', { class: 'tile-stats' }, stats.map((s) => h('span', { class: 'tile-stat' }, s))),
      insight ? h('span', { class: 'tile-insight' }, insight) : null,
      h('span', { class: 'tile-more', 'aria-hidden': 'true' }, 'Details →'));
    b.addEventListener('click', () => openDetail(item.id));
    return b;
  }

  function updateList() {
    const rows = filteredSorted();
    // Every match is listed; the list is a fixed-height box you scroll inside (CSS)
    const shown = rows;
    const good = rows.filter((x) => (x.rating.score ?? 0) >= 3 && verdictFor(x).key !== 'closed');
    const rest = rows.filter((x) => !good.includes(x));
    const go = good.filter((x) => x.rating.score >= 4);
    const look = good.filter((x) => x.rating.score === 3);
    const head = (text, n, cls) => h('li', { class: `group-head ${cls}` }, h('span', { class: 'group-dot', 'aria-hidden': 'true' }), text, h('span', { class: 'group-n' }, String(n)));
    const restLabel = `Skip or not open`;
    let restNodes = [];
    if (rest.length && good.length && !list.query) {
      // Folded away, remembering whether you opened it
      const more = h('details', { class: 'more-list' },
        h('summary', {}, `Show ${rest.length} more (${restLabel.toLowerCase()})`),
        h('ul', { class: 'resort-list' }, rest.map(listRow)));
      more.open = restOpen;
      more.addEventListener('toggle', () => { restOpen = more.open; });
      restNodes = [h('li', { class: 'more-li' }, more)];
    } else if (rest.length) {
      restNodes = [head(restLabel, rest.length, 'is-skip'), ...rest.map(listRow)];
    }
    els.list.replaceChildren(
      ...(go.length ? [head('Go', go.length, 'is-go'), ...go.map(listRow)] : []),
      ...(look.length ? [head('Worth a look', look.length, 'is-look'), ...look.map(listRow)] : []),
      ...restNodes);
    const total = section.items.length;
    // Out of how many? The places your filters leave, before the search box narrows them
    const filtered = list.query ? filteredSorted({ ignoreQuery: true }).length : rows.length;
    els.count.textContent = `Showing ${shown.length} of ${filtered}${filtered < total ? ` matches (${total} total)` : ''}`;
    if (list.query && !rows.length) els.count.textContent += `. No ${words.many} match “${list.query}”.`;

    visibleIds = new Set(rows.map((x) => x.id));
    redrawMap();
  }

  let restOpen = false; // "Show N more" in the list
  const filtering = () => opts.filters.some((f) => list[f.id] !== 'all');
  let fitPending = filtering(); // zoom to the saved filters once the map is drawn

  function redrawMap() {
    if (!mapWanted || document.getElementById(opts.panelId).hidden) return; // drawn when shown
    // Build the map the first time, or again only if its width changed
    // (sizes on the map depend on width); otherwise just update it.
    const width = els.map.clientWidth;
    if (!mapView || Math.abs(mapView.width - width) > 1) {
      mapView = createMap(els.map, { items: section.items, icon: opts.mapIcon, label: opts.mapLabel, width, onSelect: openDetail, classFor: opts.itemClass });
      fitPending ||= filtering();
    }
    mapView.update({ pinned: new Set(pinned), selected: selectedId, visible: visibleIds });
    if (fitPending) {
      fitPending = false;
      mapView.fit(filtering() ? visibleIds : new Set());
    }
    const n = visibleIds.size;
    els.mapNote.textContent = filtering()
      ? (n ? `Showing ${n} ${n === 1 ? words.one : words.many}. The rest are faded.` : `No ${words.many} match these filters.`)
      : '';
  }

  function refresh() {
    update();
    if (dialog.open && selectedId) renderDetail(selectedId);
  }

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
      document.querySelector(`#${opts.panelId} .pin-replace button, #${key}-detail .pin-replace button`)?.focus();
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

  function pinButton(item, { withText = false } = {}) {
    const on = isPinned(item.id);
    const b = h('button', {
      type: 'button',
      class: withText ? 'pin-button with-text' : 'pin-button',
      'aria-pressed': String(on),
      'aria-label': withText ? null : `Pin ${item.name}`,
    }, h('span', { 'aria-hidden': 'true' }, on ? '★' : '☆'), withText ? (on ? ' Pinned' : ' Pin') : null);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePin(item.id);
    });
    return b;
  }

  function detailsButton(item) {
    const b = h('button', { type: 'button', class: 'text-button' }, 'Details');
    b.addEventListener('click', () => openDetail(item.id));
    return b;
  }

  const ui = { pinButton, detailsButton, openDetail };

  // ---------- List ----------

  // Change a filter from outside (e.g. the Notifications page changed your level).
  function setFilter(id, value) {
    const sels = filterSelects[id];
    if (!sels) return;
    const v = [...sels[0].options].some((o) => o.value === value) ? value : 'all';
    for (const sel of sels) sel.value = v;
    list[id] = v;
    fitPending = true;
    updateList();
  }

  const remember = () => {
    const { query, ...choices } = list;
    save(opts.listKey, choices);
  };

  // One filter dropdown. Each filter appears twice (in the list and above the
  // map); both copies always show the same choice.
  function filterControl(f, where) {
    const choices = f.options.map((o) => (Array.isArray(o) ? o : [o, o])); // [value, label]
    const sel = h('select', { id: where === 'map' ? `${key}-map-${f.id}` : `${key}-${f.id}` },
      h('option', { value: 'all' }, f.allLabel),
      choices.map(([value, label]) => h('option', { value }, label)));
    if (!filterSelects[f.id]) {
      // First copy: decide the starting value
      const start = f.initial ? f.initial() ?? 'all' : list[f.id];
      list[f.id] = choices.some(([value]) => value === start) ? start : 'all';
    }
    sel.value = list[f.id];
    sel.addEventListener('change', () => {
      for (const other of filterSelects[f.id]) other.value = sel.value;
      list[f.id] = sel.value;
      remember();
      f.onChange?.(sel.value);
      fitPending = true; // zoom the map to what's left
      updateList();
    });
    (filterSelects[f.id] ??= []).push(sel);
    return h('label', { class: 'control' }, h('span', {}, f.label), sel);
  }

  function listControls() {
    const search = h('input', { type: 'search', id: `${key}-search`, placeholder: opts.searchPlaceholder, autocomplete: 'off' });
    search.addEventListener('input', () => { list.query = search.value.trim().toLowerCase(); updateList(); });

    const selects = opts.filters.map((f) => filterControl(f, 'list'));

    // How far ahead the list looks (snow coming, waves that fit you)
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

    return [
      h('div', { class: 'list-controls' },
        h('label', { class: 'control grow' }, h('span', {}, 'Search'), search),
        selects,
        days,
        h('label', { class: 'control' }, h('span', {}, 'Sort'), sort)),
      opts.extraControls?.(),
    ];
  }

  function filteredSorted({ ignoreQuery = false } = {}) {
    const rows = section.items.filter((x) =>
      opts.filters.every((f) => list[f.id] === 'all' || f.test(x, list[f.id])) &&
      opts.extraFilter?.(x) !== false &&
      (ignoreQuery || !list.query || opts.matches(x, list.query)));
    const sorter = opts.sorts.find((s) => s.value === list.sort) ?? opts.sorts[0];
    // Every sort ends with A–Z, so ties are in a predictable order.
    return rows.sort((a, b) => sorter.compare(a, b) || a.name.localeCompare(b.name));
  }

  function listRow(item) {
    const score = item.rating.score;
    const main = h('button', {
      type: 'button',
      class: 'row-main',
      'aria-label': `${item.name}, ${place(item)}. ${score ?? 'Not rated'} of 5. ${item.rating.reason}. Open details.`,
    },
      h('span', { class: 'row-title' },
        h('span', { class: 'row-name' }, item.name),
        h('span', { class: 'visually-hidden' }, ', '),
        h('span', { class: 'row-region' }, [place(item), item.area].filter(Boolean).join(' · ')),
        extrasWithSeparators(opts.rowExtras?.(item))),
      // "5/5 · GO" first, then the colored bar on the far right
      h('span', { class: 'row-rating' }, rowVerdict(item), ratingBar(score)),
      h('span', { class: 'row-stats' }, opts.rowStats(item)));
    main.prepend(h('span', { class: `rate v-${verdictFor(item).key}`, 'aria-hidden': 'true' }, score ?? '–'));
    main.addEventListener('click', () => openDetail(item.id));
    return h('li', { class: `resort-row ${opts.itemClass?.(item) ?? ''}${isPinned(item.id) ? ' is-pinned' : ''}` },
      h('div', { class: 'row-line' }, pinButton(item), main),
      pendingPin === item.id ? replacePrompt(item.id) : null);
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
    const close = h('button', { type: 'button', class: 'close-button', 'aria-label': 'Close details' }, '×');
    close.addEventListener('click', closeDetail);
    const why = item.rating.factors?.length
      ? h('ul', { class: 'factors' }, item.rating.factors.map((f) => h('li', {}, f)))
      : h('p', { class: 'fine' }, 'Starts at 2; nothing today moved it up or down.');

    dialog.replaceChildren(
      h('div', { class: 'detail-head' },
        h('div', {},
          h('p', { class: 'kicker' }, [place(item), item.area].filter(Boolean).join(' · '), extrasWithSeparators(opts.rowExtras?.(item), { visible: true })),
          h('h2', { id: `${key}-detail-title` }, item.name)),
        close),
      h('div', { class: 'detail-body' },
        h('div', { class: 'detail-actions' }, opts.detailPill?.(item) ?? h('span'),
          h('div', { class: 'detail-buttons' }, opts.detailButtons?.(item), pinButton(item, { withText: true }))),
        pendingPin === id ? replacePrompt(id) : null,
        rating(item.rating, item),
        h('h4', {}, 'Why this rating'),
        why,
        opts.detailBody(item)),
    );
  }

  window.addEventListener('hashchange', syncDialogWithHash);
  update();
  // Arrived on a link like #surf/el-porto (e.g. from an alert email)? Open it once
  // the rest of the page (other tabs, Notifications) has finished setting up.
  setTimeout(syncDialogWithHash, 0);

  const api = { redrawMap, openDetail, pinned: () => [...pinned], refresh, setFilter, days: () => list.days ?? 3, refreshList: () => updateList(), setPinned, openList: () => setListOpen(true), onPinsChange: null };
  instances.push(api);
  return api;
}
