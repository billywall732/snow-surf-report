// The emails people get, each { subject, text, html, push }:
//   surfAlert   a beach you follow is rated at or above your minimum (4 by default)
//   snowAlert   an open mountain you follow is getting your inches in the next few days
//   weekendPlanner  Fridays: surf and snow together; a sport with nothing worth doing is left out
//   confirmationEmail  "confirm your address"
// `push` is the one phone notification that goes with an alert email.
//
// Shared by scripts/email/send-emails.mjs and the previews on the Notifications tab.
// Design: design/redesign/.../src/emails.mjs (approved). Email apps are pickier than
// browsers: tables, inline styles, 600px wide, a <style> block for phones (PHONE) and
// dark mode. Every emoji sits next to a text label. Cams are links only. No images,
// no tracking pixels.
import { layersFor, uvAdvice, waterTemp, wetsuitFor } from './gear.js';

const LIGHT = { page: '#f3efe6', card: '#fffdf8', ink: '#161513', ink2: '#4a4741', muted: '#6f6b62', rule: '#ddd7c9', tile: '#f1ece1',
  accent: '#14a39a', accentInk: '#0b6b62', accentBg: '#dcefeb', go: '#17803f', goBg: '#e1f0e5', look: '#8a6500', lookBg: '#f4ead0',
  btn: '#ff5a1f', btnInk: '#141311', link: '#b33d0c', snow: '#2f63c4' };
const DARK = { page: '#121110', card: '#1c1b19', ink: '#f1ede4', ink2: '#c4bfb3', muted: '#8f8a7f', rule: '#33302b', tile: '#262420',
  accent: '#14a39a', accentInk: '#5fd0c7', accentBg: '#163330', go: '#5fd38d', goBg: '#1d3225', look: '#ffd23f', lookBg: '#38311a',
  btn: '#ff6a33', btnInk: '#141311', link: '#ff8a5c', snow: '#8fb8ff' };
const c = LIGHT; // inline colors are light; DARK comes in through the media query
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif";
const DISPLAY = "'Bricolage Grotesque',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const BRAND = 'Snow & Surf';

// ---------- Small helpers ----------

export const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const ok = (b) => b?.status === 'ok';
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const place = (item) => (item.city ? `${item.city}, ${item.region}` : item.region);
const dayShort = (date) => new Date(`${date}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
const dayLong = (date) => new Date(`${date}T12:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
const nextDate = (date) => new Date(Date.parse(`${date}T12:00Z`) + 86400e3).toISOString().slice(0, 10);
const firstName = (user) => (user?.name ? user.name.trim().split(/\s+/)[0] : '');
const inch = (n) => `${n}″`;
const hourFmt = (h) => (h === 12 ? 'noon' : `${h % 12 || 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`);
// 13, 19 -> "1–7 PM";  5, 19 -> "5 AM–7 PM"
const hourRange = (a, b) => ((a < 12) === (b < 12) && a !== 12 && b !== 12 ? `${a % 12 || 12}–${hourFmt(b)}` : `${hourFmt(a)}–${hourFmt(b)}`);
const passName = (r) => (r.passes ?? []).map((p) => p.pass).join(' · ');
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg) => (deg == null ? '' : COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]);

// "rated 4 or 5" / "rated 3 or better" / "rated 5"
const ratedText = (min) => (min >= 5 ? 'rated 5' : min === 4 ? 'rated 4 or 5' : `rated ${min} or better`);
const verdictWord = (score) => (score >= 4 ? 'a Go' : 'worth a look');

// The Status tile: [label, short value, detail], from the same status as statusText()
// Nothing checks live status, so a passed opening date is "season started", never "open".
const shortDate = (d) => new Date(`${d}T12:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
// Closed before an announced opening date (not after the season ended)
const beforeOpening = (s) => Boolean(s.opensOn && s.opensOn > new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }));
function statusTile(r) {
  const s = r.season ?? {};
  if (s.status === 'open') return s.assumed ? ['Status', 'Likely open', 'peak season'] : ['Status', 'Season started', `${shortDate(s.opensOn)} · not live-checked`];
  if (s.status === 'closed') return beforeOpening(s) ? ['Status', 'Opens', shortDate(s.opensOn)] : ['Status', 'Closed', 'for the season'];
  return ['Status', 'Not checked', 'no live feed'];
}

// Open status in words. Unknown is never worded as closed.
export function statusText(r) {
  const s = r.season ?? {};
  if (s.status === 'open') return s.assumed ? 'likely open' : `season started ${shortDate(s.opensOn)} · not live-checked`;
  if (s.status === 'closed') return beforeOpening(s) ? `opens ${shortDate(s.opensOn)}` : 'closed for the season';
  return 'status not checked';
}

// ---------- Layout (ported from the approved design) ----------

// Phone layout rules: every tile in a row the same size, buttons full width.
export const PHONE = [
  ['.wrap', 'width:100%'],
  ['.outer', 'padding:12px 8px'],
  ['.px', 'padding-left:18px;padding-right:18px'],
  ['.cardpad', 'padding:18px'],
  ['.hdr', 'padding:0 4px 12px 4px'],
  ['.h1', 'font-size:26px;line-height:1.1'],
  ['.big', 'font-size:38px;padding:14px 0 12px 0'],
  ['.score', 'width:46px;height:46px;line-height:46px;font-size:20px'],
  ['.tilepad', 'padding:9px 8px'],
  ['.tilev', 'font-size:15px'],
  ['.btnrow', 'width:100%'],
  ['.btncell', 'display:block;width:100%;padding:0 0 10px 0'],
  ['.btnt', 'width:100%'],
  ['.btna', 'display:block;text-align:center'],
  ['.hidephone', 'display:none'],
];
const important = (v) => v.split(';').map((d) => `${d} !important`).join(';');
const phoneMedia = () => `@media (max-width:620px){${PHONE.map(([k, v]) => `${k}{${important(v)}}`).join('')}}`;

// Dark mode for mail apps that support it (Apple Mail, iOS Mail; Outlook.com via [data-ogsc])
function darkCss(d) {
  const rules = [
    ['bg', `background-color:${d.page}`], ['card', `background-color:${d.card};border-color:${d.rule}`], ['tile', `background-color:${d.tile}`],
    ['ink', `color:${d.ink}`], ['ink2', `color:${d.ink2}`], ['muted', `color:${d.muted}`], ['rule', `border-color:${d.rule}`],
    ['go', `color:${d.go};background-color:${d.goBg}`], ['look', `color:${d.look};background-color:${d.lookBg}`],
    ['kick', `color:${d.accentInk};background-color:${d.accentBg}`], ['lnk', `color:${d.link}`], ['btn', `background-color:${d.btn}`], ['snw', `color:${d.snow}`],
  ];
  const body = rules.map(([k, v]) => `.${k}{${important(v)}}`).join('\n');
  const ogsc = rules.map(([k, v]) => `[data-ogsc] .${k}{${important(v)}}`).join('\n');
  return `@media (prefers-color-scheme: dark){\n${body}\n}\n${ogsc}`;
}

function shell({ title, preheader, body }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escape(title)}</title>
<style>body{margin:0;padding:0;}table{border-collapse:collapse;}img{border:0;}a{text-decoration:none;}
${phoneMedia()}
${darkCss(DARK)}
</style></head><body class="bg" style="margin:0;padding:0;background-color:${c.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escape(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="bg" style="background-color:${c.page};">
<tr><td align="center" class="outer" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="wrap" style="width:600px;max-width:600px;">
${body}
</table></td></tr></table></body></html>`;
}

const header = (dateLabel, icon) => `<tr><td class="hdr" style="padding:0 8px 16px 8px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="width:36px;"><div class="kick" style="width:34px;height:34px;line-height:34px;border-radius:10px;background-color:${c.accentBg};color:${c.accentInk};text-align:center;font-size:18px;">${icon}</div></td>
    <td style="padding-left:10px;font-family:${DISPLAY};font-size:17px;font-weight:800;letter-spacing:-0.3px;"><span class="ink" style="color:${c.ink};">Snow &amp; Surf</span></td>
    <td align="right" class="muted" style="font-family:${FONT};font-size:13px;color:${c.muted};">${escape(dateLabel)}</td>
  </tr></table></td></tr>`;

const kicker = (text) => `<span class="kick" style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:${c.accentBg};color:${c.accentInk};font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">${text}</span>`;

const button = (href, label) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btnt"><tr>
  <td class="btn" align="center" style="border-radius:999px;background-color:${c.btn};">
  <a href="${escape(href)}" class="btna" style="display:inline-block;padding:13px 24px;font-family:${FONT};font-size:15px;font-weight:700;color:${c.btnInk};text-decoration:none;border-radius:999px;">${escape(label)}</a></td></tr></table>`;

const ghostButton = (href, label) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btnt"><tr>
  <td class="rule" align="center" style="border-radius:999px;border:1.5px solid ${c.rule};">
  <a href="${escape(href)}" class="ink btna" style="display:inline-block;padding:11px 24px;font-family:${FONT};font-size:15px;font-weight:600;color:${c.ink};text-decoration:none;border-radius:999px;">&#127909;&nbsp; ${escape(label)}</a></td></tr></table>`;

// Forecast button, and the cam button when the place has a cam
const buttons = (item, siteUrl, kind) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btnrow"><tr>
  <td class="btncell" valign="middle" style="padding:0 10px 0 0;">${button(`${siteUrl}#${kind}/${item.id}`, `See ${item.name}’s forecast`)}</td>
  ${item.camUrl ? `<td class="btncell" valign="middle">${ghostButton(item.camUrl, 'Watch the cam')}</td>` : ''}</tr></table>`;

const camLink = (item, label = 'Live cam') => (item.camUrl ? `<div style="padding-top:4px;font-family:${FONT};font-size:13px;"><a href="${escape(item.camUrl)}" class="lnk" style="color:${c.link};font-weight:600;text-decoration:none;">&#127909;&nbsp;${label}</a></div>` : '');

// Equal tiles: fixed table layout, the same width, padding and height in every cell
const fact = (k, v, sub) => `<td width="33%" valign="top" style="width:33.33%;padding:0 3px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;"><tr><td class="tile tilepad" height="64" valign="top" style="height:64px;background-color:${c.tile};border-radius:12px;padding:11px 12px;">
  <div class="muted" style="font-family:${FONT};font-size:10.5px;font-weight:700;letter-spacing:0.7px;text-transform:uppercase;color:${c.muted};white-space:nowrap;">${escape(k)}</div>
  <div class="ink tilev" style="font-family:${FONT};font-size:16px;line-height:20px;font-weight:700;color:${c.ink};padding-top:3px;overflow-wrap:anywhere;">${escape(v)}</div>
  <div class="ink2" style="font-family:${FONT};font-size:12.5px;color:${c.ink2};padding-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sub ? escape(sub) : '&nbsp;'}</div>
  </td></tr></table></td>`;
const tiles = (list) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;"><tr>${list.map((t) => fact(...t)).join('')}</tr></table>`;

// Icon lines: [icon, label, text]; empty ones are left out
const tipLines = (lines) => {
  const shown = lines.filter((l) => l && l[2]);
  if (!shown.length) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 18px 0;">${shown.map(([icon, k, v], i) => {
    const pad = i ? '10px' : '0';
    return `<tr><td width="30" valign="top" style="padding:${pad} 0 0 0;font-size:16px;line-height:20px;">${icon}</td>
  <td valign="top" style="padding:${pad} 0 0 0;font-family:${FONT};font-size:13.5px;line-height:20px;"><span class="ink" style="color:${c.ink};font-weight:700;">${escape(k)}:</span> <span class="ink2" style="color:${c.ink2};">${escape(v)}</span></td></tr>`;
  }).join('')}</table>`;
};

const card = (inner, top = false) => `<tr><td style="padding:0 0 12px 0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="card" style="background-color:${c.card};border:1px solid ${c.rule};border-radius:18px;${top ? `border-top:3px solid ${c.accent};` : ''}">
  <tr><td class="cardpad" style="padding:22px 24px;">${inner}</td></tr></table></td></tr>`;

const title = (text, sub) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr>
  <td valign="top"><div class="ink h1" style="font-family:${DISPLAY};font-size:32px;line-height:1.05;font-weight:800;letter-spacing:-0.8px;color:${c.ink};">${escape(text)}</div>
    <div class="muted" style="font-family:${FONT};font-size:14px;color:${c.muted};padding-top:4px;">${escape(sub)}</div></td>`;

const scoreBadge = (score, size = 36, cls = '') => {
  const good = score >= 4;
  return `<div class="${good ? 'go' : 'look'} ${cls}" style="width:${size}px;height:${size}px;line-height:${size}px;border-radius:${size > 40 ? '50%' : '11px'};text-align:center;background-color:${good ? c.goBg : c.lookBg};color:${good ? c.go : c.look};font-family:${DISPLAY};font-size:${size > 40 ? 24 : 16}px;font-weight:800;">${score ?? '–'}</div>`;
};

const runner = ({ score, name, line, href, first, item }) => `<tr>
  <td width="44" valign="middle" class="rule" style="padding:12px 0;${first ? '' : `border-top:1px solid ${c.rule};`}">${scoreBadge(score)}</td>
  <td valign="middle" class="rule" style="padding:12px 0 12px 10px;${first ? '' : `border-top:1px solid ${c.rule};`}">
    <a href="${escape(href)}" class="ink" style="font-family:${FONT};font-size:15px;font-weight:700;color:${c.ink};text-decoration:none;">${escape(name)}</a>
    <div class="ink2" style="font-family:${FONT};font-size:13px;line-height:1.45;color:${c.ink2};">${escape(line)}</div>${camLink(item)}</td></tr>`;

const sectionTitle = (text) => `<div class="ink" style="font-family:${DISPLAY};font-size:18px;font-weight:800;color:${c.ink};padding-bottom:4px;">${escape(text)}</div>`;
const moreLink = (href, text) => `<div style="padding-top:10px;font-family:${FONT};font-size:14px;"><a href="${escape(href)}" class="lnk" style="color:${c.link};font-weight:600;text-decoration:underline;">${escape(text)}</a></div>`;

const footer = (siteUrl, why) => `<tr><td class="hdr" style="padding:6px 8px 0 8px;font-family:${FONT};font-size:12.5px;line-height:1.6;color:${c.muted};">
  <span class="muted" style="color:${c.muted};">${escape(why)} Conditions are forecasts, not guarantees.</span><br>
  <a href="${escape(siteUrl)}#alerts" class="lnk" style="color:${c.link};text-decoration:underline;">Change alerts</a> &nbsp;·&nbsp;
  <a href="${escape(siteUrl)}#alerts" class="lnk" style="color:${c.link};text-decoration:underline;">Unsubscribe</a> &nbsp;·&nbsp;
  <span class="muted" style="color:${c.muted};">Snow &amp; Surf by Off the Wall</span></td></tr>`;
const footerText = (siteUrl, why) => `${why} Conditions are forecasts, not guarantees.\nChange alerts or unsubscribe: ${siteUrl}#alerts`;

// ---------- Surf facts ----------

// The session hour's facts for one beach, in words. Reuses the site's gear rules.
function surfFacts(spot) {
  const w = ok(spot.waves) ? spot.waves.data : null;
  const wind = ok(spot.wind) ? spot.wind.data : null;
  const today = wind?.days?.[0];
  const win = today?.window;
  const sst = waterTemp(spot)?.f ?? null; // buoy first, like the site
  const suit = wetsuitFor(sst, { airF: wind?.airTempF, windMph: wind?.speedMph });
  const uv = uvAdvice(wind?.uvIndexMax);
  const windowText = win?.from != null ? hourRange(win.from, win.to) : null;
  const windLine = !wind ? null
    : win?.badFrom != null ? `${cap(wind.relative)} ${wind.speedMph} mph early, turning ${win.badRel ?? 'windy'} after ${hourFmt(win.badFrom)}.`
    : `${cap(wind.relative)} and ${wind.speedMph} mph${windowText ? `, clean ${windowText}` : ''}.`;
  const next = (w?.days ?? []).slice(1, 4).map((d) => `${dayShort(d.date)} ${d.ft} ft${d.score != null ? ` (${d.score}/5)` : ''}`).join(', ');
  return {
    ft: w?.heightFt, s: w?.periodS != null ? Math.round(w.periodS) : null,
    window: windowText, sst, suit, uv, windLine, next,
    windTile: wind ? [`${wind.speedMph} mph`, cap(wind.relative)] : ['–', ''],
    bugs: wind?.bugs === 'likely' ? `Calm and ${wind.airHighF}°, so kelp flies are likely on the sand. Keep your bag off the kelp line.` : null,
    line: [w ? `${w.heightFt} ft @ ${Math.round(w.periodS)} s` : null, windowText, wind ? `${wind.speedMph} mph ${wind.relative}` : null].filter(Boolean).join(' · '),
  };
}

// ---------- Surf alert ----------
// top: the best beach that's new or rated higher than last time; others: every other
// matching beach (best first). min: the person's minimum rating.
export function surfAlert({ top, others = [], min = 4, siteUrl, dateLabel }) {
  const f = surfFacts(top);
  const score = top.rating?.score;
  const head = `${top.name} is ${verdictWord(score)}`;
  const runners = others.slice(0, 2);
  const rest = others.length - runners.length;
  const why = `You get this when a beach you follow is ${ratedText(min)}. One surf alert a day at most.`;
  const tips = [
    ['&#128168;', 'Wind', f.windLine],
    ['&#129439;', 'Bugs', f.bugs],
    ['&#127940;', 'What to wear', f.suit && `${f.sst}° water: ${f.suit.suit}. ${f.suit.note}.`],
    ['&#9728;&#65039;', 'UV', f.uv && `${Math.round(top.wind.data.uvIndexMax)}, ${f.uv.level.toLowerCase()}. ${f.uv.note}.`],
    ['&#128200;', 'Next days', f.next],
  ];
  const hero = `${kicker('&#127754; Top pick · Surf')}
    ${title(head, `${place(top)} · rated ${score} of 5`)}
      <td align="right" valign="top" width="64">${scoreBadge(score, 58, 'score')}</td></tr></table>
    <div class="ink big" style="font-family:${DISPLAY};font-size:46px;line-height:1;font-weight:800;letter-spacing:-1.6px;color:${c.ink};padding:18px 0 16px 0;">${f.ft} ft <span class="ink2" style="font-family:${FONT};font-size:16px;white-space:nowrap;font-weight:600;letter-spacing:0;color:${c.ink2};">@ ${f.s} s</span></div>
    ${tiles([['Window', f.window ?? '–', 'Today'], ['Wind', ...f.windTile], ['Water', f.sst != null ? `${f.sst}°` : '–', f.suit?.suit ?? '']])}
    ${tipLines(tips)}
    ${buttons(top, siteUrl, 'surf')}`;
  const also = runners.length ? card(`${sectionTitle('Also good today')}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${runners.map((s, i) => runner({ score: s.rating?.score, name: s.name, line: surfFacts(s).line, href: `${siteUrl}#surf/${s.id}`, first: !i, item: s })).join('')}
    </table>${rest > 0 ? moreLink(`${siteUrl}#surf`, `${rest} more beach${rest === 1 ? '' : 'es'} you follow ${rest === 1 ? 'is' : 'are'} ${ratedText(min)} today`) : ''}`) : '';
  const preheader = [f.window && `Best ${f.window}.`, f.windLine, runners.length && `${runners.map((s) => s.name).join(' and ')} ${runners.length === 1 ? 'is' : 'are'} good too.`].filter(Boolean).join(' ');
  const subject = `${head}: ${f.ft} ft @ ${f.s} s, rated ${score}/5`;
  const text = [
    `${head} (${place(top)}, rated ${score} of 5)`,
    `${f.ft} ft @ ${f.s} s · Window ${f.window ?? '–'} · Wind ${f.windTile.join(' ')} · Water ${f.sst ?? '–'}°`,
    ...tips.filter((t) => t[2]).map((t) => `${t[1]}: ${t[2]}`),
    `Forecast: ${siteUrl}#surf/${top.id}`,
    top.camUrl ? `Cam: ${top.camUrl}` : null,
    runners.length ? `\nAlso good today:\n${runners.map((s) => `- ${s.name} (${s.rating?.score}/5): ${surfFacts(s).line}`).join('\n')}` : null,
    rest > 0 ? `${rest} more: ${siteUrl}#surf` : null,
    `\n${footerText(siteUrl, why)}`,
  ].filter(Boolean).join('\n');
  return {
    subject, text,
    html: shell({ title: `${BRAND}: ${head}`, preheader, body: header(dateLabel, '&#127754;') + card(hero, true) + also + footer(siteUrl, why) }),
    push: { title: head, body: `${f.ft} ft @ ${f.s} s${f.window ? `, best ${f.window}` : ''}`, hash: `surf/${top.id}` },
  };
}

// ---------- Snow facts ----------

// When to go: the morning after a snowy evening, else the snowiest day itself
function bestDay(days, forecast) {
  const big = days.reduce((m, d) => (d.inches > (m?.inches ?? 0) ? d : m), null);
  if (!big) return null;
  const f = forecast.find((d) => d.date === big.date);
  const [am, day, pm] = f?.snowParts ?? [big.inches, 0, 0];
  if (pm > am + day) return { date: nextDate(big.date), text: `${dayLong(nextDate(big.date))} morning, after ${inch(big.inches)} ${dayShort(big.date)} evening.` };
  return { date: big.date, text: `${dayLong(big.date)}, with ${inch(big.inches)} ${am >= day ? 'overnight' : 'during the day'}.` };
}

function wearText(day) {
  const w = layersFor(day);
  if (!w) return null;
  const { base, mid, outer, extras } = w.layers;
  const parts = [base, mid === 'No mid layer' ? null : mid.toLowerCase(), outer.toLowerCase(), extras.toLowerCase()].filter(Boolean);
  return `${parts.join(', ')}. ${w.feelsLike ? 'Feels' : 'Temps'} ${w.low}° to ${w.high}°.${w.notes.length ? ` ${w.notes.join('. ')}.` : ''}`;
}

const dayBar = (d, max, pos, count) => `<td width="${Math.floor(100 / count)}%" valign="bottom" align="center" style="padding:${pos === 0 ? '0 4px 0 0' : pos === count - 1 ? '0 0 0 4px' : '0 2px'};">
    <div class="ink" style="font-family:${FONT};font-size:14px;font-weight:700;color:${c.ink};padding-bottom:5px;">${inch(d.inches)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="snwbar" style="height:${Math.max(6, Math.round((d.inches / max) * 56))}px;border-radius:8px 8px 3px 3px;background-color:${c.snow};font-size:0;line-height:0;">&nbsp;</td></tr></table>
    <div class="muted" style="font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:${c.muted};padding-top:6px;">${dayShort(d.date)}</div></td>`;

// ---------- Snow alert ----------
// alerts: [{ item, inches, days: [{date, inches}] }] best first (the first is the top pick);
// waiting: [{ item, inches }] mountains with the snow but not confirmed open.
export function snowAlert({ alerts, waiting = [], inches: minInches = 6, lookAhead = 3, siteUrl, dateLabel }) {
  const [topA, ...others] = alerts;
  const r = topA.item;
  const forecast = ok(r.forecast) ? r.forecast.data.days : [];
  const days = topA.days;
  const max = Math.max(...days.map((d) => d.inches), 0.1);
  const best = bestDay(days, forecast);
  const bestForecast = forecast.find((d) => d.date === best?.date) ?? forecast[0];
  const obs = ok(r.observed) ? r.observed.data : null;
  const highs = forecast.slice(0, days.length).map((d) => d.tempHigh).filter((t) => t != null);
  const head = `${r.name} gets ${inch(topA.inches)}`;
  const status = statusText(r);
  const why = `You get this when a mountain you follow is open and getting ${inch(minInches)} or more in ${lookAhead} days. One snow alert a day at most.`;
  const tips = [
    ['&#128197;', 'Best day to go', best?.text],
    ['&#129509;', `What to wear${bestForecast ? ` ${dayLong(bestForecast.date)}` : ''}`, wearText(bestForecast)],
  ];
  const hero = `${kicker(`&#10052; Fresh snow · ${cap(statusText(r))}`)}
    ${title(head, `${place(r)}${passName(r) ? ` · ${passName(r)}` : ''} · over the next ${days.length} days`)}</tr></table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 16px 0;table-layout:fixed;"><tr>
      ${days.map((d, i) => dayBar(d, max, i, days.length)).join('')}
    </tr></table>
    ${tiles([
      statusTile(r),
      ['Base', obs?.depthNow != null ? inch(obs.depthNow) : '–', obs ? (r.observed.modelled ? 'modelled' : 'measured') : ''],
      ['Highs', highs.length ? `${Math.min(...highs)}–${Math.max(...highs)}°` : '–', days.length ? `${dayShort(days[0].date)} to ${dayShort(days.at(-1).date)}` : ''],
    ])}
    ${tipLines(tips)}
    ${buttons(r, siteUrl, 'snow')}`;
  const runners = others.slice(0, 2);
  const also = runners.length ? card(`${sectionTitle('Also getting snow')}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${runners.map((a, i) => runner({ score: a.item.rating?.score, name: a.item.name, line: `${inch(a.inches)} in ${a.days.length} days · ${statusText(a.item)}`, href: `${siteUrl}#snow/${a.item.id}`, first: !i, item: a.item })).join('')}
    </table>`) : '';
  const wait = waiting.slice(0, 3).map((w) => card(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td width="44" valign="top"><div class="tile snw" style="width:36px;height:36px;line-height:36px;border-radius:11px;text-align:center;background-color:${c.tile};color:${c.snow};font-size:17px;">&#10052;</div></td>
    <td valign="top" style="padding-left:10px;font-family:${FONT};">
      <div class="ink" style="font-size:15px;font-weight:700;color:${c.ink};">${escape(w.item.name)} is getting ${inch(w.inches)} too</div>
      <div class="ink2" style="font-size:13.5px;line-height:1.45;color:${c.ink2};padding-top:2px;">It isn’t confirmed open yet (${escape(statusText(w.item))}), so it waits for Friday’s planner.</div></td></tr></table>`)).join('');
  const snowy = days.filter((d) => d.inches > 0);
  const biggest = days.reduce((m, d) => (d.inches > m.inches ? d : m), days[0]);
  const preheader = `${r.name}: ${status}${snowy.length ? `, and most of the snow lands ${dayLong(biggest.date)}` : ''}.`;
  const text = [
    `${head} over the next ${days.length} days (${place(r)}, ${status})`,
    days.map((d) => `${dayShort(d.date)} ${inch(d.inches)}`).join(' · '),
    `Base ${obs?.depthNow != null ? inch(obs.depthNow) : '–'} · Highs ${highs.length ? `${Math.min(...highs)}–${Math.max(...highs)}°` : '–'}`,
    ...tips.filter((t) => t[2]).map((t) => `${t[1]}: ${t[2]}`),
    `Forecast: ${siteUrl}#snow/${r.id}`,
    r.camUrl ? `Cam: ${r.camUrl}` : null,
    runners.length ? `\nAlso getting snow:\n${runners.map((a) => `- ${a.item.name}: ${inch(a.inches)}`).join('\n')}` : null,
    waiting.length ? `\nNot confirmed open (waits for Friday): ${waiting.slice(0, 3).map((w) => `${w.item.name} ${inch(w.inches)} (${statusText(w.item)})`).join(', ')}` : null,
    `\n${footerText(siteUrl, why)}`,
  ].filter(Boolean).join('\n');
  return {
    subject: `${head} in the next ${days.length} days`,
    text,
    html: shell({ title: `${BRAND}: ${head}`, preheader, body: header(dateLabel, '&#10052;') + card(hero, true) + also + wait + footer(siteUrl, why) }),
    push: { title: head, body: `Next ${days.length} days: ${snowy.map((d) => `${dayShort(d.date)} ${inch(d.inches)}`).join(' · ')}`, hash: `snow/${r.id}` },
  };
}

// ---------- Friday weekend planner ----------
// surfDays: [{ date, item, day }] the best beach you follow each weekend day (day = its
// waves day, with .score); snow: [{ item, inches }] followed mountains worth a look.
// Returns null when both are empty (nothing is sent).
export function weekendPlanner({ surfDays = [], snow = [], siteUrl }) {
  const surfWorth = surfDays.some((d) => (d.day.score ?? 0) >= 3);
  if (!surfWorth && !snow.length) return null;
  const parts = [];
  const textParts = [];
  let first = true;

  if (surfWorth) {
    const top = surfDays.reduce((m, d) => ((d.day.score ?? 0) > (m.day.score ?? 0) ? d : m));
    const tied = surfDays.filter((d) => d.day.score === top.day.score).length > 1;
    const head = tied ? 'Both days look good' : `${dayLong(top.date)} is the day`;
    const rows = surfDays.map((d, i) => {
      const win = ok(d.item.wind) ? d.item.wind.data.days.find((x) => x.date === d.date)?.window : null;
      const line = `${d.day.ft} ft @ ${Math.round(d.day.s)} s${win?.from != null ? ` · best ${hourRange(win.from, win.to)}` : ''}`;
      const sc = d.day.score ?? 0;
      const border = i ? `border-top:1px solid ${c.rule};` : '';
      return { text: `${dayShort(d.date)}: ${d.item.name} (${sc}/5) ${line}`, html: `<tr>
    <td width="48" valign="middle" class="rule" style="padding:12px 0;${border}font-family:${FONT};font-size:13px;font-weight:700;"><span class="muted" style="color:${c.muted};">${dayShort(d.date)}</span></td>
    <td valign="middle" class="rule" style="padding:12px 0;${border}"><a href="${escape(`${siteUrl}#surf/${d.item.id}`)}" class="ink" style="font-family:${FONT};font-size:15px;font-weight:700;color:${c.ink};text-decoration:none;">${escape(d.item.name)}</a>
      <div class="ink2" style="font-family:${FONT};font-size:13px;line-height:1.45;color:${c.ink2};">${escape(line)}</div>${camLink(d.item)}</td>
    <td align="right" valign="middle" width="40" class="rule" style="padding:12px 0;${border}">${scoreBadge(sc, 32)}</td></tr>` };
    });
    parts.push(card(`${kicker('&#127754; Surf this weekend')}
    <div class="ink h1" style="font-family:${DISPLAY};font-size:28px;line-height:1.1;font-weight:800;letter-spacing:-0.6px;color:${c.ink};padding:12px 0 6px 0;">${escape(head)}</div>
    <div class="ink2" style="font-family:${FONT};font-size:14px;color:${c.ink2};padding-bottom:8px;">Best beach you follow each day, rated out of 5.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.map((x) => x.html).join('')}</table>`, first));
    textParts.push({ lead: head, body: rows.map((x) => x.text).join('\n'), label: 'SURF THIS WEEKEND' });
    first = false;
  }

  if (snow.length) {
    const list = [...snow].sort((a, b) => b.inches - a.inches).slice(0, 5);
    const max = Math.max(...list.map((s) => s.inches), 0.1);
    const lead = list[0];
    const leadText = lead.item.season?.status === 'open' ? `${lead.item.name} (${statusText(lead.item)}) has ${inch(lead.inches)} coming` : `${lead.item.name} has ${inch(lead.inches)} coming`;
    const note = (s) => {
      const obs = ok(s.item.observed) ? s.item.observed.data : null;
      return [passName(s.item), obs?.depthNow != null ? `${inch(obs.depthNow)} base` : null, statusText(s.item)].filter(Boolean).join(' · ');
    };
    const bars = list.map((s, i) => `<tr><td class="rule" style="padding:11px 0;${i ? `border-top:1px solid ${c.rule};` : ''}">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td class="ink" style="font-family:${FONT};font-size:15px;font-weight:700;color:${c.ink};"><a href="${escape(`${siteUrl}#snow/${s.item.id}`)}" class="ink" style="color:${c.ink};text-decoration:none;">${escape(s.item.name)}</a></td>
      <td align="right" class="ink" style="font-family:${FONT};font-size:15px;font-weight:700;color:${c.ink};">${inch(s.inches)}</td></tr>
    <tr><td colspan="2" style="padding-top:6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td width="${Math.max(2, Math.round((s.inches / max) * 100))}%" style="height:8px;border-radius:999px;background-color:${c.snow};font-size:0;line-height:0;">&nbsp;</td>
      <td class="tile" style="height:8px;background-color:${c.tile};font-size:0;line-height:0;border-radius:999px;">&nbsp;</td></tr></table></td></tr>
    <tr><td class="muted" style="font-family:${FONT};font-size:12.5px;line-height:1.45;color:${c.muted};padding-top:5px;">${escape(note(s))}</td>
      <td align="right" valign="top" style="padding-top:5px;padding-left:8px;white-space:nowrap;font-family:${FONT};font-size:12.5px;">${s.item.camUrl ? `<a href="${escape(s.item.camUrl)}" class="lnk" style="color:${c.link};font-weight:600;text-decoration:none;">&#127909;&nbsp;Cam</a>` : ''}</td></tr></table></td></tr>`).join('');
    parts.push(card(`${kicker('&#10052; Snow this weekend')}
    <div class="ink" style="font-family:${DISPLAY};font-size:20px;font-weight:800;color:${c.ink};padding:12px 0 2px 0;">${escape(leadText)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${bars}</table>
    ${moreLink(`${siteUrl}#snow`, 'See all mountains')}`, first));
    textParts.push({ lead: leadText, body: list.map((s) => `${s.item.name}: ${inch(s.inches)} (${note(s)})`).join('\n'), label: 'SNOW THIS WEEKEND' });
  }

  const why = 'Sent Fridays when the planner is on. A sport with nothing worth doing is left out.';
  return {
    subject: `Weekend planner: ${textParts.map((t) => t.lead).join(' · ')}`,
    text: `${textParts.map((t) => `${t.label}: ${t.lead}\n${t.body}`).join('\n\n')}\n\nFull report: ${siteUrl}\n\n${footerText(siteUrl, why)}`,
    html: shell({
      title: `${BRAND}: weekend planner`,
      preheader: textParts.map((t) => `${t.lead}.`).join(' '),
      body: header('Weekend planner', '&#128197;') + parts.join('') + `<tr><td style="padding:0 0 12px 0;">${button(siteUrl, 'Open the full report')}</td></tr>` + footer(siteUrl, why),
    }),
  };
}

// ---------- Confirm a new address ----------

export function confirmationEmail({ user, link: href }) {
  const name = firstName(user);
  const subject = 'Confirm your email for Snow & Surf alerts';
  const body = card(`${kicker('Confirm your email')}
    <div class="ink" style="font-family:${DISPLAY};font-size:24px;font-weight:800;color:${c.ink};padding:12px 0 10px 0;">Get your Snow &amp; Surf alerts here?</div>
    <p class="ink2" style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:1.5;color:${c.ink2};">${name ? `Hi ${escape(name)}, tap` : 'Tap'} the button to send your alerts to this address.</p>
    ${button(href, 'Confirm my email')}
    <p class="muted" style="margin:16px 0 0;font-family:${FONT};font-size:13px;line-height:1.6;color:${c.muted};">Or copy this link into your browser:<br><span style="word-break:break-all;">${escape(href)}</span></p>`, true)
    + `<tr><td class="hdr" style="padding:6px 8px 0 8px;font-family:${FONT};font-size:12.5px;line-height:1.6;"><span class="muted" style="color:${c.muted};">If you didn’t ask for this, ignore this email and nothing will be sent here.</span></td></tr>`;
  const text = `${name ? `Hi ${name},` : 'Hi,'}\n\nTap this link to get ${BRAND} alerts at this address:\n\n${href}\n\nIf you didn't ask for this, ignore this email and nothing will be sent here.`;
  return { subject, text, html: shell({ title: subject, preheader: 'One tap to start getting alerts at this address.', body }) };
}
