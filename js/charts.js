// Tiny inline-SVG chart helpers — no chart library.
// One function, timeChart(), draws both the snow-depth line and the tide curve.
//
// How an SVG chart works: we pick a pixel box (width × height), then use two
// "scale" functions to turn data values into pixel positions:
//   sx(time)  -> how far from the left
//   sy(value) -> how far from the top (SVG's y axis points DOWN, so big values get small y)

const NS = 'http://www.w3.org/2000/svg';

// Create an SVG element: svg('circle', { cx: 5, cy: 5, r: 4 })
export function svg(tag, attrs = {}, text) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text; // textContent never runs HTML — safe for any data
  return el;
}

// "Nice" axis ticks: steps of 1, 2 or 5 × a power of ten.
function niceTicks(min, max, count = 4) {
  const raw = (max - min) / count || 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  const ticks = [];
  // Keep adding ticks until the top one covers max (else the tallest value draws above the chart)
  for (let v = Math.floor(min / step) * step; ; v += step) {
    ticks.push(Math.round(v * 100) / 100);
    if (v >= max - step * 0.001) break;
  }
  return ticks;
}

/**
 * Draw a single-series line chart over time into `container`.
 * opts = {
 *   title:    text description for screen readers (the chart's "alt text")
 *   points:   [{ x: epochMs, y: number }]
 *   xDomain:  [startMs, endMs]
 *   xTicks:   [{ x: epochMs, label }]
 *   yMin, yMinSpan: lowest y value / smallest y range to show
 *   unit:     appended to y labels, e.g. '"' or ' ft'
 *   area:     true to shade under the line
 *   markers:  [{ x, y, label, below }]  labelled dots (tide highs and lows)
 *   endLabel: true to label the last value
 *   nowX:     epochMs for a "Now" line, or null
 *   tooltip:  (point) => string shown on hover
 *   height:   pixels (default 150)
 * }
 */
export function timeChart(container, opts) {
  container.replaceChildren();
  // (drawCharts() measures widths up front and passes them in data-width)
  const width = Math.max(260, Number(container.dataset.width) || container.clientWidth);
  const height = opts.height ?? 150;
  const hasMarkers = Boolean(opts.markers?.length);
  const labelsBelow = (opts.markers ?? []).some((mk) => mk.below);
  // Extra room at the bottom when labels sit under points (e.g. low tides), so they
  // don't collide with the time labels along the bottom.
  const m = { top: hasMarkers ? 32 : 22, right: opts.endLabel ? 40 : 14, bottom: labelsBelow ? 36 : 24, left: 34 };

  const ys = opts.points.map((p) => p.y);
  const yLo = Math.min(opts.yMin ?? Infinity, ...ys);
  // Leave ~15% headroom above the highest point when there are labels to fit up there.
  const yHi = Math.max(yLo + (opts.yMinSpan ?? 1), ...ys) * (hasMarkers ? 1.15 : 1);
  const yTicks = niceTicks(yLo, yHi, 3);
  const [y0, y1] = [yTicks[0], yTicks.at(-1)];
  const [x0, x1] = opts.xDomain;

  const sx = (x) => m.left + ((x - x0) / (x1 - x0)) * (width - m.left - m.right);
  const sy = (y) => m.top + (1 - (y - y0) / (y1 - y0 || 1)) * (height - m.top - m.bottom);

  const root = svg('svg', {
    width, height, viewBox: `0 0 ${width} ${height}`,
    role: 'img', 'aria-label': opts.title, class: 'chart',
  });

  // Gridlines + y labels (recessive: thin and gray)
  for (const t of yTicks) {
    root.append(svg('line', { x1: m.left, x2: width - m.right, y1: sy(t), y2: sy(t), class: t === y0 ? 'axis' : 'grid' }));
    root.append(svg('text', { x: m.left - 6, y: sy(t) + 4, 'text-anchor': 'end', class: 'tick' }, `${t}${opts.unit ?? ''}`));
  }
  // X labels
  for (const t of opts.xTicks) {
    root.append(svg('text', { x: sx(t.x), y: height - 6, 'text-anchor': 'middle', class: 'tick' }, t.label));
  }

  // The data: shaded area, then the 2px line on top
  const pts = opts.points.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`);
  if (opts.area) {
    root.append(svg('path', {
      d: `M${sx(opts.points[0].x)},${sy(y0)} L${pts.join(' L')} L${sx(opts.points.at(-1).x)},${sy(y0)} Z`,
      class: 'area',
    }));
  }
  root.append(svg('path', { d: `M${pts.join(' L')}`, class: 'line' }));

  // "Now" marker
  if (opts.nowX != null && opts.nowX >= x0 && opts.nowX <= x1) {
    const nx = sx(opts.nowX);
    // If a label above a marker (e.g. "High 8:26 AM") is close by, put "Now" at the bottom instead.
    const crowded = (opts.markers ?? []).some((mk) => !mk.below && Math.abs(sx(mk.x) - nx) < 55);
    root.append(svg('line', { x1: nx, x2: nx, y1: crowded ? m.top : m.top - 6, y2: height - m.bottom, class: 'now' }));
    root.append(crowded
      ? svg('text', { x: nx + 4, y: height - m.bottom - 6, 'text-anchor': 'start', class: 'tick now-label' }, 'Now')
      : svg('text', { x: nx, y: m.top - 10, 'text-anchor': 'middle', class: 'tick now-label' }, 'Now'));
  }

  // Labelled markers (e.g. high and low tide)
  for (const mk of opts.markers ?? []) {
    const cx = sx(mk.x);
    const cy = sy(mk.y);
    const anchor = cx < m.left + 30 ? 'start' : cx > width - m.right - 30 ? 'end' : 'middle';
    root.append(svg('circle', { cx, cy, r: 4, class: 'dot' }));
    root.append(svg('text', { x: cx, y: mk.below ? cy + 16 : cy - 9, 'text-anchor': anchor, class: 'mark-label' }, mk.label));
  }

  // End label: the latest value, next to the last point
  if (opts.endLabel) {
    const last = opts.points.at(-1);
    root.append(svg('circle', { cx: sx(last.x), cy: sy(last.y), r: 4, class: 'dot' }));
    root.append(svg('text', { x: sx(last.x) + 8, y: sy(last.y) + 4, class: 'mark-label' }, `${last.y}${opts.unit ?? ''}`));
  }

  // Hover layer: a vertical crosshair snaps to the nearest point, with a tooltip.
  const cross = svg('line', { y1: m.top, y2: height - m.bottom, class: 'crosshair', visibility: 'hidden' });
  const hoverDot = svg('circle', { r: 4, class: 'dot', visibility: 'hidden' });
  const hit = svg('rect', { x: m.left, y: 0, width: width - m.left - m.right, height, fill: 'transparent' });
  root.append(cross, hoverDot, hit);

  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;

  const show = (e) => {
    const box = root.getBoundingClientRect();
    const px = e.clientX - box.left;
    let best = opts.points[0];
    for (const p of opts.points) if (Math.abs(sx(p.x) - px) < Math.abs(sx(best.x) - px)) best = p;
    const cx = sx(best.x);
    cross.setAttribute('x1', cx);
    cross.setAttribute('x2', cx);
    hoverDot.setAttribute('cx', cx);
    hoverDot.setAttribute('cy', sy(best.y));
    cross.setAttribute('visibility', 'visible');
    hoverDot.setAttribute('visibility', 'visible');
    tip.textContent = opts.tooltip(best);
    tip.hidden = false;
    // Keep the tooltip inside the chart's box
    tip.style.left = `${Math.min(Math.max(cx - tip.offsetWidth / 2, 0), width - tip.offsetWidth)}px`;
  };
  // Mouse: follow the pointer. Phone: a tap (pointerdown) or a sideways drag shows
  // the value too, since there's no hover on a touch screen.
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointerleave', (e) => {
    // On a touch screen the finger "leaves" as soon as it lifts; keep the value
    // showing until the next tap instead of making it vanish instantly.
    if (e.pointerType === 'touch') return;
    cross.setAttribute('visibility', 'hidden');
    hoverDot.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });

  container.append(root, tip);
}

/**
 * One bar per day, with an optional line or high/low band on a second (right) axis.
 * opts = {
 *   title:  text description for screen readers
 *   days:   [{ label, bar, barClass, barLabel, line, lo, hi, under: 'off'|'cross'|'on'|null, deg, tip }]
 *           under + deg draw a wind arrow below the bar (pointing where the wind blows)
 *   barUnit, rightUnit, rightMin (e.g. 0 for wind), height (default 180)
 * }
 * Hover or tap a bar for its tip (an SVG <title>). Pair it with a data table.
 */
export function dayChart(container, opts) {
  container.replaceChildren();
  const width = Math.max(260, Number(container.dataset.width) || container.clientWidth);
  const height = opts.height ?? 180;
  const days = opts.days;
  const right = days.flatMap((d) => [d.line, d.lo, d.hi]).filter((v) => v != null);
  const arrows = days.some((d) => d.under);
  const m = { top: 20, right: right.length ? 34 : 8, bottom: arrows ? 44 : 24, left: 30 };
  const plotH = height - m.top - m.bottom;
  const colW = (width - m.left - m.right) / days.length;
  const cx = (i) => m.left + colW * (i + 0.5);

  const bTicks = niceTicks(0, Math.max(opts.barMinSpan ?? 1, ...days.map((d) => d.bar ?? 0)), 3);
  const by = (v) => m.top + (1 - v / bTicks.at(-1)) * plotH;
  const rTicks = right.length ? niceTicks(Math.min(opts.rightMin ?? Infinity, ...right), Math.max(...right), 3) : [];
  const ry = (v) => m.top + (1 - (v - rTicks[0]) / (rTicks.at(-1) - rTicks[0] || 1)) * plotH;

  const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': opts.title, class: 'chart day-chart' });
  for (const t of bTicks) {
    root.append(svg('line', { x1: m.left, x2: width - m.right, y1: by(t), y2: by(t), class: t ? 'grid' : 'axis' }));
    root.append(svg('text', { x: m.left - 6, y: by(t) + 4, 'text-anchor': 'end', class: 'tick' }, `${t}${opts.barUnit ?? ''}`));
  }
  for (const t of rTicks) root.append(svg('text', { x: width - m.right + 6, y: ry(t) + 4, class: 'tick tick-right' }, `${t}${opts.rightUnit ?? ''}`));

  // High/low band behind the bars (e.g. temperature)
  const band = days.map((d, i) => (d.lo != null && d.hi != null ? [cx(i), ry(d.hi), ry(d.lo)] : null)).filter(Boolean);
  if (band.length > 1) {
    root.append(svg('path', { class: 'band', d: `M${band.map(([x, hi]) => `${x},${hi}`).join('L')}L${band.reverse().map(([x, , lo]) => `${x},${lo}`).join('L')}Z` }));
  }

  days.forEach((d, i) => {
    const bw = Math.min(30, colW * 0.6);
    if (d.bar != null) {
      const y = by(d.bar);
      const rect = svg('rect', { x: cx(i) - bw / 2, y: Math.min(y, by(0) - 2), width: bw, height: Math.max(2, by(0) - y), rx: 4, class: `bar ${d.barClass ?? ''}` });
      if (d.tip) rect.append(svg('title', {}, d.tip));
      root.append(rect);
      if (d.barLabel) root.append(svg('text', { x: cx(i), y: Math.min(y, by(0) - 2) - 5, 'text-anchor': 'middle', class: 'bar-label' }, d.barLabel));
    }
    if (d.under) {
      // An arrow pointing where the wind blows (it comes FROM d.deg)
      const g = svg('g', { class: `wind-arrow rel-${d.under}`, transform: `translate(${cx(i)},${height - m.bottom + 13}) rotate(${(d.deg ?? 0) + 180})` });
      g.append(svg('path', { d: 'M0,7V-6M-4,-2L0,-6L4,-2' }));
      root.append(g);
    }
    root.append(svg('text', { x: cx(i), y: height - 5, 'text-anchor': 'middle', class: `tick${i === 0 ? ' tick-today' : ''}` }, d.label));
  });

  const line = days.map((d, i) => (d.line != null ? [cx(i), ry(d.line)] : null)).filter(Boolean);
  if (line.length > 1) root.append(svg('polyline', { class: 'line2', points: line.map((p) => p.join(',')).join(' ') }));
  for (const [x, y] of line) root.append(svg('circle', { cx: x, cy: y, r: 3, class: 'line2-dot' }));

  container.append(root);
}

// The 5-segment rating bar (red -> green). The number is always printed next
// to it too, so the rating never depends on seeing color.
export function ratingBar(score) {
  const root = svg('svg', { width: 90, height: 10, viewBox: '0 0 90 10', 'aria-hidden': 'true', class: 'rating-bar' });
  for (let i = 0; i < 5; i++) {
    root.append(svg('rect', {
      x: i * 18, y: 0, width: 16, height: 10, rx: 2, // 16px segment + 2px gap
      class: score != null && i < score ? `seg seg-${i + 1}` : 'seg seg-off',
    }));
  }
  return root;
}
