// Which alerts match right now? Pure rules (no page, no storage), shared by the
// Notifications tab in the browser and the morning email script in Node.
//
// computeAlerts(report, settings, profile, pins, rider) -> [{ id, kind, hash, itemId, value, title, detail, days }]
//   value: today's rating (surf) or inches coming (snow), for the "only when it goes up" email rule
//   settings: { snowOn, snowInches, snowDays, snowScope, snowWatch, surfOn, surfMinRating, surfScope, surfWatch, plannerOn }
//   Surf: rated surfMinRating+ today (and fits your level and board, when set).
//   Snow: an OPEN mountain getting snowInches+ in snowDays days. Not-open ones: snowWaiting().
//             snowDays / surfDays: how far ahead to look (3, 5 or 7 days)
//             scope: 'pinned' (your pinned spots), 'chosen' (the ids in snowWatch / surfWatch)
//                    or 'nearby' (everywhere within your travel distance, from your Rider Profile)
//   profile:  { levels: [...], boards: [...] }
//   pins:     { snow: [ids], surf: [ids] }
//   rider:    your Rider Profile (see recommend.js). Snowboarders never get alerts for
//             skiers-only mountains; beaches colder than your coldest water are skipped.
import { fitDays, hasProfile } from './fit.js';
import { EMPTY_RIDER, noSnowboards, normalizeRider, onYourPass, surfBlockers, withinReach } from './recommend.js';

export const DEFAULT_SETTINGS = {
  snowOn: true,
  snowInches: 6, // an OPEN mountain getting this much in the next snowDays days
  snowDays: 3, // look this many days ahead
  snowScope: 'pinned',
  snowWatch: [], // mountains you chose for alerts (when snowScope is 'chosen')
  surfOn: true,
  surfMinRating: 4, // a beach rated this or better today (4 or 5; can lower to 3)
  surfDays: 3,
  surfScope: 'pinned',
  surfWatch: [],
  plannerOn: true, // the Friday weekend planner email
};
export const SURF_RATINGS = [5, 4, 3];
const minRating = (n) => (SURF_RATINGS.includes(Number(n)) ? Number(n) : 4);

// Is this place covered by your alerts? ('all' is from an older version of the app)
function covered(kind, scope, item, pinned, watch, rider) {
  if (scope === 'all') return true;
  if (scope === 'nearby') return Boolean(rider.home && rider.homeExplicit) && withinReach(item, rider, kind);
  return scope === 'chosen' ? watch.includes(item.id) : pinned.includes(item.id);
}

export const LOOK_AHEAD = [3, 5, 7];
const lookAhead = (n) => (LOOK_AHEAD.includes(Number(n)) ? Number(n) : 3);

// Inches of snow forecast at a mountain over the next `days` days. (For 3 days,
// the report's own 72-hour total.)
export function snowComing(r, days = 3) {
  if (r.forecast?.status !== 'ok') return 0;
  if (days === 3 && r.forecast.data.next72hIn != null) return r.forecast.data.next72hIn;
  return Math.round(r.forecast.data.days.slice(0, days).reduce((t, d) => t + (d.snowfall ?? 0), 0) * 10) / 10;
}

const dayName = (date) => new Date(`${date}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
const ok = (b) => b?.status === 'ok';

// Followed mountains getting your inches, split by whether they're open. Only open
// ones alert ('open' includes "likely open" in peak season); the rest wait for Friday.
function snowMatches(report, s, pins, rider) {
  const open = [];
  const waiting = [];
  if (!s.snowOn) return { open, waiting };
  const n = lookAhead(s.snowDays);
  for (const r of report.sections.snow.items) {
    if (!covered('snow', s.snowScope, r, pins.snow ?? [], s.snowWatch ?? [], rider)) continue;
    if (noSnowboards(r, rider)) continue; // skiers only, and you snowboard
    if (s.snowScope === 'nearby' && !onYourPass(r, rider)) continue;
    const coming = snowComing(r, n);
    if (coming < s.snowInches) continue;
    (r.season?.status === 'open' ? open : waiting).push({ r, coming, n });
  }
  return { open, waiting };
}

// Mountains getting your inches that aren't confirmed open: [{ item, inches }]
export function snowWaiting(report, settings, pins, riderIn = EMPTY_RIDER) {
  return snowMatches(report, { ...DEFAULT_SETTINGS, ...settings }, pins, normalizeRider(riderIn)).waiting
    .map(({ r, coming }) => ({ item: r, inches: coming }));
}

export function computeAlerts(report, settings, profile, pins, riderIn = EMPTY_RIDER) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const rider = normalizeRider(riderIn);
  const alerts = [];
  const date = report.generatedAt.slice(0, 10);

  for (const { r, coming, n } of snowMatches(report, s, pins, rider).open) {
    const days = r.forecast.data.days.slice(0, n).map((d) => ({ date: d.date, inches: d.snowfall ?? 0 }));
    const snowyDays = days.filter((d) => d.inches > 0).map((d) => `${dayName(d.date)} ${d.inches}"`);
    alerts.push({ id: `snow:${r.id}:${date}`, kind: 'snow', hash: `snow/${r.id}`, itemId: r.id, value: coming, title: `${r.name}: ${coming}" of snow coming`, detail: `Next ${n} days: ${snowyDays.join(' · ') || 'see forecast'}`, days });
  }

  if (s.surfOn) {
    const skills = report.sections.surf.skills;
    const min = minRating(s.surfMinRating);
    for (const spot of report.sections.surf.items) {
      if (!covered('surf', s.surfScope, spot, pins.surf ?? [], s.surfWatch ?? [], rider)) continue;
      if (surfBlockers(spot, rider, { checkDistance: false }).length) continue; // water too cold for you
      const score = spot.rating?.score;
      if (score == null || score < min) continue;
      // With a level and board set, today's waves must also fit you
      const today = fitDays(spot, profile, skills)[0];
      if (!today || (hasProfile(profile) && !today.fits)) continue;
      alerts.push({
        id: `surf:${spot.id}:${today.date}`,
        kind: 'surf',
        hash: `surf/${spot.id}`,
        itemId: spot.id,
        value: score,
        days: [{ date: today.date, ft: today.ft, s: today.s, wind: today.wind, when: 'today' }],
        title: `${spot.name}: rated ${score}/5 today`,
        detail: `${today.ft} ft @ ${today.s} s${today.wind ? `, ${today.wind.mph} mph ${today.wind.relative}` : ''}`,
      });
    }
  }
  return alerts;
}

// Every place your alerts cover, with how it looks right now, so the Notifications
// tab can show what you're watching even on days nothing matches.
// watching(...) -> { snow: [{ item, status, match }], surf: [...] }
export function watching(report, settings, profile, pins, riderIn = EMPTY_RIDER) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const rider = normalizeRider(riderIn);
  const matched = new Set(computeAlerts(report, settings, profile, pins, rider).map((a) => a.hash));
  const out = { snow: [], surf: [] };
  if (s.snowOn) {
    for (const r of report.sections.snow.items) {
      if (!covered('snow', s.snowScope, r, pins.snow ?? [], s.snowWatch ?? [], rider)) continue;
      if (s.snowScope === 'nearby' && !onYourPass(r, rider)) continue;
      const n = lookAhead(s.snowDays);
      const coming = snowComing(r, n);
      const fresh = ok(r.observed) ? r.observed.data.newSnow.h48 ?? 0 : 0;
      const notOpen = r.season?.status === 'open' ? '' : ' · not confirmed open, so Friday only';
      const status = noSnowboards(r, rider)
        ? 'Skiers only, so no alerts for you'
        : `${coming}" in the next ${n} days · ${fresh}" fresh (alerts at ${s.snowInches}")${notOpen}`;
      out.snow.push({ item: r, status, match: matched.has(`snow/${r.id}`) });
    }
  }
  if (s.surfOn) {
    const skills = report.sections.surf.skills;
    for (const spot of report.sections.surf.items) {
      if (!covered('surf', s.surfScope, spot, pins.surf ?? [], s.surfWatch ?? [], rider)) continue;
      const cold = surfBlockers(spot, rider, { checkDistance: false })[0];
      let status;
      const score = spot.rating?.score;
      const today = fitDays(spot, profile, skills)[0];
      if (cold) status = cold;
      else if (score == null) status = 'No rating today';
      else if (score < minRating(s.surfMinRating)) status = `Rated ${score}/5 today (alerts at ${minRating(s.surfMinRating)}+)`;
      else if (hasProfile(profile) && !today?.fits) status = `Rated ${score}/5, but not for you: ${today?.reasons[0] ?? 'no forecast'}`;
      else status = `Rated ${score}/5 today`;
      out.surf.push({ item: spot, status, match: matched.has(`surf/${spot.id}`) });
    }
  }
  return out;
}
