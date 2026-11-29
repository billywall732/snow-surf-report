// Alerts by email and phone notification. Run by the GitHub Action after the report is built:
//   node scripts/email/send-emails.mjs              (real: reads Supabase, sends via Gmail + web push)
//   node scripts/email/send-emails.mjs --dry-run sample-users.json
//                                                   (test: prints what it would send, sends nothing;
//                                                   FRIDAY=1 also builds the weekend planner)
//   SAMPLE=1 node scripts/email/send-emails.mjs     (example surf, snow and planner emails from
//                                                   today's report, sent to GMAIL_USER; nobody
//                                                   else gets anything)
//
// Every run (hourly):
//   - Confirms new email addresses. Someone who wants alerts at an address other
//     than their Google one gets a confirmation link first; once they tap it, the
//     address is added to their verifiedEmails and alerts go there.
// Morning runs only (MORNING=1, set by the workflow 5-11 AM Pacific):
//   - For each signed-in person, works out their alerts with the SAME rules the app
//     uses (js/alert-rules.js) and, only when something is new, emails them (at most
//     one surf and one snow email a day; designs in js/email-templates.js) with one phone
//     notification per email. Fridays add the weekend planner (email only).
//
// Real runs need these (see README "Email and phone alerts"):
//   SUPABASE_URL              the Supabase project's address (a repo variable)
//   SUPABASE_SECRET_KEY       its secret key: reads everyone's alert settings (a secret)
//   GMAIL_USER                the Gmail address emails are sent from
//   GMAIL_APP_PASSWORD        an App Password for that Gmail account
//   VAPID_PRIVATE_KEY         signs phone notifications (public half: js/push-config.js)
// and the packages @supabase/supabase-js, nodemailer and web-push (the workflow installs them).
// Without the Gmail secrets it skips email; without VAPID_PRIVATE_KEY it skips push.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { computeAlerts, DEFAULT_SETTINGS, snowComing, snowWaiting, watching } from '../../js/alert-rules.js';
import { fitDays, hasProfile } from '../../js/fit.js';
import { normalizeRider, surfBlockers } from '../../js/recommend.js';
import { vapidPublicKey } from '../../js/push-config.js';
import { confirmationEmail, snowAlert, surfAlert, weekendPlanner } from '../../js/email-templates.js';

const SITE_URL = process.env.SITE_URL || 'https://offthewall.dev/snow-surf/'; // short address: redirects to /snow-surf-report/, keeping the #hash
const dryRunIndex = process.argv.indexOf('--dry-run');
const dryRun = dryRunIndex !== -1;
const sample = process.env.SAMPLE === '1';
const morning = dryRun || process.env.MORNING === '1';
const canEmail = dryRun || Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
const canPush = dryRun || Boolean(process.env.VAPID_PRIVATE_KEY);
const root = new URL('../../', import.meta.url);
const report = JSON.parse(await fs.readFile(new URL('data/report.json', root), 'utf8'));
const today = report.generatedAt.slice(0, 10);
const now = new Date().toISOString().slice(0, 10);

// ---------- The database (Supabase) ----------
// ssr_users                one row per signed-in person: email, name, email_alerts, alert_email,
//                          verified_emails, push_subs, settings, profile, pins, rider, last_sent_date ...
// ssr_email_pending        confirmation we emailed { user_id, email, token, sent_date, sends } (only this script)
// ssr_email_confirmations  { token, at }: written by the app when a confirmation link is tapped
// The secret key bypasses the row-level security that keeps people to their own rows.

let users; // [{ id, email, name, emailAlerts, ... }]: the same shape the dry-run file uses
let sb = null;
// alert_state is a newer column. Until it's added, alerts fall back to one send per morning.
let hasAlertState = true;
if (dryRun) {
  users = JSON.parse(await fs.readFile(process.argv[dryRunIndex + 1], 'utf8'));
} else if (sample) {
  users = []; // examples only: the database isn't touched
} else {
  const { createClient } = await import('@supabase/supabase-js');
  sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const rows = await must(sb.from('ssr_users').select('*'));
  hasAlertState = !rows.length || 'alert_state' in rows[0];
  if (!hasAlertState) console.log('No alert_state column yet: one alert send per person per morning, no repeat check.');
  users = rows.map((r) => ({
    id: r.user_id,
    email: r.email,
    name: r.name,
    emailAlerts: r.email_alerts,
    alertEmail: r.alert_email ?? '',
    verifiedEmails: r.verified_emails ?? [],
    pushSubs: r.push_subs ?? {},
    settings: r.settings ?? undefined,
    profile: r.profile ?? undefined,
    pins: r.pins ?? undefined,
    rider: r.rider ?? undefined,
    lastSentDate: r.last_sent_date ?? undefined,
    alertState: r.alert_state ?? undefined,
  }));
}
// Supabase answers { data, error } instead of throwing: make errors throw
async function must(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
const updateUser = (id, fields) => must(sb.from('ssr_users').update(fields).eq('user_id', id));

// ---------- Sending ----------

let transport = null;

// Gmail said no to the login: describe the two secrets without showing them,
// so a typo is easy to spot in the Action's log.
function explainLoginFailure() {
  const user = process.env.GMAIL_USER ?? '';
  const pass = process.env.GMAIL_APP_PASSWORD ?? '';
  const letters = pass.replace(/\s/g, '');
  console.error([
    'Gmail rejected the login. What the secrets look like (values hidden):',
    `  GMAIL_USER: ${user.length} characters, ${/^[^@\s]+@gmail\.com$/i.test(user.trim()) ? 'looks like a Gmail address' : 'does NOT look like name@gmail.com'}${user !== user.trim() ? ', has spaces at the start or end' : ''}`,
    `  GMAIL_APP_PASSWORD: ${letters.length} letters${letters.length === 16 ? ' (right length)' : ' (an app password has 16)'}${pass !== letters ? ', contains spaces' : ''}${/^[a-z]{16}$/.test(letters) ? '' : ', not all lowercase letters'}`,
    'Make a new app password at https://myaccount.google.com/apppasswords while signed in as the GMAIL_USER account.',
  ].join('\n'));
}

async function sendEmail(to, { subject, text, html }) {
  if (dryRun) {
    console.log(`\n=== Email to: ${to}\nSubject: ${subject}\n\n${text}`);
    if (process.env.EMAIL_PREVIEW_DIR) {
      // Save the HTML too, to look at in a browser
      const file = `${process.env.EMAIL_PREVIEW_DIR}/${to.replace(/[^a-z0-9]+/gi, '_')}-${subject.split(':')[0].replace(/\W+/g, '_')}.html`;
      await fs.writeFile(file, html);
    }
    return;
  }
  if (!transport) {
    const nodemailer = (await import('nodemailer')).default;
    transport = nodemailer.createTransport({
      service: 'gmail',
      // (spaces in an app password, as Google shows it, are fine: they're removed)
      auth: { user: process.env.GMAIL_USER.trim(), pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, '') },
    });
    try {
      await transport.verify();
    } catch (err) {
      transport = null; // try again for the next email
      if (err.code === 'EAUTH') explainLoginFailure();
      throw err;
    }
  }
  await transport.sendMail({
    from: `"Snow & Surf Report" <${process.env.GMAIL_USER}>`,
    to,
    subject,
    text,
    html,
    // No List-Unsubscribe header: mail apps show it as a one-tap "Unsubscribe" button,
    // and the only page we could point it at (#alerts) needs signing in first. Add it
    // back once there's a real one-tap unsubscribe link.
  });
  await new Promise((r) => setTimeout(r, 1000)); // gentle on Gmail's limits (~500/day)
}

let webpush = null;
// Returns false when the device is gone (app deleted, notifications turned off).
async function sendPush(sub, payload) {
  if (dryRun) {
    console.log(`\n=== Notification to ${sub.device ?? 'a device'}: ${payload.title}\n${payload.body}`);
    return true;
  }
  if (!webpush) {
    webpush = (await import('web-push')).default;
    const contact = process.env.GMAIL_USER ? `mailto:${process.env.GMAIL_USER}` : SITE_URL;
    webpush.setVapidDetails(contact, vapidPublicKey, process.env.VAPID_PRIVATE_KEY);
  }
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), { TTL: 6 * 3600 });
    return true;
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 410) return false;
    throw err;
  }
}

// ---------- 1. Confirm new email addresses (every run) ----------

const verified = (u) => {
  const want = (u.alertEmail ?? '').toLowerCase();
  return !want || want === (u.email ?? '').toLowerCase() || (u.verifiedEmails ?? []).includes(want);
};

let confirmed = 0;
let confirmSent = 0;
async function confirmAddresses() {
  for (const user of users) {
    if (verified(user)) continue;
    const want = user.alertEmail.toLowerCase();
    if (dryRun) {
      await sendEmail(want, confirmationEmail({ user, link: `${SITE_URL}#confirm/<code>` }));
      continue;
    }
    const pendingRow = await must(sb.from('ssr_email_pending').select('*').eq('user_id', user.id).maybeSingle());
    const pending = pendingRow && { email: pendingRow.email, token: pendingRow.token, sentDate: pendingRow.sent_date, sends: pendingRow.sends };
    if (pending?.email === want) {
      const click = await must(sb.from('ssr_email_confirmations').select('token').eq('token', pending.token).maybeSingle());
      if (click) {
        user.verifiedEmails = [...new Set([...(user.verifiedEmails ?? []), want])];
        await updateUser(user.id, { verified_emails: user.verifiedEmails });
        await must(sb.from('ssr_email_pending').delete().eq('user_id', user.id));
        await must(sb.from('ssr_email_confirmations').delete().eq('token', pending.token));
        confirmed++;
        continue;
      }
      // Already sent: resend at most once a day, and stop after 3 tries
      if (pending.sentDate === now || pending.sends >= 3) continue;
    }
    if (!canEmail) continue;
    const token = pending?.email === want ? pending.token : crypto.randomBytes(24).toString('hex');
    try {
      await sendEmail(want, confirmationEmail({ user, link: `${SITE_URL}#confirm/${token}` }));
      await must(sb.from('ssr_email_pending').upsert({ user_id: user.id, email: want, token, sent_date: now, sends: (pending?.email === want ? pending.sends ?? 0 : 0) + 1 }));
      confirmSent++;
    } catch (err) {
      console.error(`Couldn't send a confirmation email: ${err.message}`);
    }
  }
  // Links nobody's waiting for (old, or never ours): clear them out after 2 days
  if (!dryRun) {
    await must(sb.from('ssr_email_confirmations').delete().lt('at', new Date(Date.now() - 2 * 86400e3).toISOString()));
  }
}

// ---------- 2. Morning alerts ----------
// Rules (same as the app, js/alert-rules.js): a followed beach rated at or above your
// minimum (and fitting your level and board when set); an OPEN followed mountain getting
// your inches. Limits: at most one surf email and one snow email a day, one phone
// notification per alert email, a place is only sent again when its rating (beach) or
// total (mountain) goes up, and nothing is sent when nothing is new.
//
// alert_state (jsonb on ssr_users, written only by this script):
//   { sent: { surf: date, snow: date, planner: date }, surf: { id: score }, snow: { id: inches } }
// A place that stops matching is dropped, so it alerts again the next time it matches.

const dayLabel = new Date(`${today}T12:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const items = new Map([...report.sections.snow.items, ...report.sections.surf.items].map((x) => [x.id, x]));
const isFriday = (dryRun && process.env.FRIDAY === '1') || new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Los_Angeles' }) === 'Fri';
const profileOf = (user) => user.profile ?? { levels: [], boards: [] };
const ok = (b) => b?.status === 'ok';

// This morning's alert emails for one person (only kinds with something new), and the new state
function alertEmails(user) {
  const settings = { ...DEFAULT_SETTINGS, ...user.settings };
  const state = user.alertState ?? {};
  const sent = state.sent ?? {};
  const alerts = computeAlerts(report, settings, profileOf(user), user.pins ?? {}, user.rider);
  const next = { ...state, sent: { ...sent } };
  const out = [];
  for (const kind of ['surf', 'snow']) {
    if (sent[kind] === today) continue; // this kind already went out today
    const matches = alerts.filter((a) => a.kind === kind).sort((a, b) => b.value - a.value || a.itemId.localeCompare(b.itemId));
    const before = state[kind] ?? {};
    // Remember every current match at the highest value sent; places that stopped matching drop out
    next[kind] = Object.fromEntries(matches.map((a) => [a.itemId, Math.max(a.value, before[a.itemId] ?? -Infinity)]));
    const fresh = matches.filter((a) => before[a.itemId] == null || a.value > before[a.itemId]);
    if (!fresh.length) continue;
    next.sent[kind] = today;
    if (kind === 'surf') {
      const [top, ...others] = fresh.map((a) => items.get(a.itemId));
      out.push(surfAlert({ top, others, min: settings.surfMinRating, siteUrl: SITE_URL, dateLabel: dayLabel }));
    } else {
      out.push(snowAlert({
        alerts: fresh.map((a) => ({ item: items.get(a.itemId), inches: a.value, days: a.days })),
        waiting: snowWaiting(report, settings, user.pins ?? {}, user.rider),
        inches: settings.snowInches, lookAhead: settings.snowDays, siteUrl: SITE_URL, dateLabel: dayLabel,
      }));
    }
  }
  return { emails: out, state: next };
}

// ---------- Friday weekend planner ----------
// Surf: the best followed beach (that fits you, when your level and board are set) each
// weekend day, by that day's rating. Snow: followed mountains getting your inches, open
// or not. Either can be empty; when both are, nothing is sent.
const isWeekend = (date) => ['Sat', 'Sun'].includes(new Date(`${date}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }));
function plannerFor(user) {
  const settings = { ...DEFAULT_SETTINGS, ...user.settings };
  if (!settings.plannerOn) return null;
  const profile = profileOf(user);
  const rider = normalizeRider(user.rider);
  const skills = report.sections.surf.skills;
  const best = new Map(); // date -> { date, item, day }
  for (const { item } of watching(report, settings, profile, user.pins ?? {}, user.rider).surf) {
    if (surfBlockers(item, rider, { checkDistance: false }).length) continue; // water too cold for you
    const fits = fitDays(item, profile, skills);
    (ok(item.waves) ? item.waves.data.days : []).slice(0, 3).forEach((day, i) => {
      if (!isWeekend(day.date) || day.score == null) return;
      if (hasProfile(profile) && !fits[i]?.fits) return;
      const cur = best.get(day.date);
      if (!cur || day.score > cur.day.score) best.set(day.date, { date: day.date, item, day });
    });
  }
  const snow = [
    ...computeAlerts(report, settings, profile, user.pins ?? {}, user.rider).filter((a) => a.kind === 'snow').map((a) => ({ item: items.get(a.itemId), inches: a.value })),
    ...snowWaiting(report, settings, user.pins ?? {}, user.rider),
  ];
  return weekendPlanner({ surfDays: [...best.values()].sort((a, b) => a.date.localeCompare(b.date)), snow, siteUrl: SITE_URL });
}

let emailed = 0;
let pushed = 0;
let skipped = 0;
async function morningAlerts() {
  for (const user of users) {
    // Without the alert_state column, fall back to one morning send per person
    if (!hasAlertState && user.lastSentDate === today) { skipped++; continue; }
    const wantsEmail = canEmail && user.emailAlerts !== false && Boolean(user.email);
    const devices = canPush ? Object.entries(user.pushSubs ?? {}) : [];
    if (!wantsEmail && !devices.length) { skipped++; continue; }
    const { emails, state } = alertEmails(user);
    const planner = isFriday && wantsEmail && user.alertState?.sent?.planner !== today ? plannerFor(user) : null;
    if (planner) state.sent.planner = today;
    if (!emails.length && !planner) {
      skipped++;
      // Still save places that stopped matching, so they alert again when they come back
      const changed = JSON.stringify(state) !== JSON.stringify(user.alertState ?? {});
      if (dryRun) console.log(`\n(nothing new for ${user.email ?? user.id}: no email${changed ? `; alert_state would become ${JSON.stringify(state)}` : ''})`);
      else if (changed && hasAlertState) await updateUser(user.id, { alert_state: state });
      continue;
    }

    const to = verified(user) && user.alertEmail ? user.alertEmail : user.email;
    let sent = false;
    for (const email of [...emails, planner].filter(Boolean)) {
      if (wantsEmail) {
        try {
          await sendEmail(to, email);
          emailed++;
          sent = true;
        } catch (err) {
          console.error(`Couldn't email user ${user.id}: ${err.message}`); // keep going for everyone else
        }
      }
      if (!email.push) continue; // the planner has no notification
      for (const [deviceId, sub] of devices) {
        try {
          if (await sendPush(sub, { ...email.push, tag: `ssr-${today}-${email.push.hash.split('/')[0]}` })) {
            pushed++;
            sent = true;
          } else if (!dryRun) {
            const { [deviceId]: gone, ...rest } = user.pushSubs ?? {}; // the device is gone
            user.pushSubs = rest;
            await updateUser(user.id, { push_subs: rest });
          }
        } catch (err) {
          console.error(`Couldn't notify a device of user ${user.id}: ${err.message}`);
        }
      }
    }
    if (dryRun) console.log(`\n(alert_state would become ${JSON.stringify(state)})`);
    else if (sent) await updateUser(user.id, { last_sent_date: today, ...(hasAlertState ? { alert_state: state } : {}) });
  }
}

// ---------- Example emails ----------
// The best-rated beaches and snowiest mountains in today's report, as if someone
// followed them, so every design has content. Sent only to SAMPLE_TO / GMAIL_USER.
async function sendSamples() {
  const to = process.env.SAMPLE_TO || process.env.GMAIL_USER;
  if (!to && !dryRun) { console.log('No GMAIL_USER secret, so no example emails.'); return; }
  const beaches = [...report.sections.surf.items].sort((a, b) => (b.rating.score ?? 0) - (a.rating.score ?? 0)).slice(0, 4).map((s) => s.id);
  const snowiest = [...report.sections.snow.items].sort((a, b) => snowComing(b, 3) - snowComing(a, 3)).slice(0, 3).map((r) => r.id);
  const user = { settings: { surfScope: 'chosen', surfWatch: beaches, surfMinRating: 3, snowScope: 'chosen', snowWatch: snowiest, snowInches: 0.1 } };
  const { emails } = alertEmails(user);
  for (const email of [...emails, plannerFor(user)].filter(Boolean)) {
    await sendEmail(to ?? 'you@example.com', { ...email, subject: `[SAMPLE] ${email.subject}` });
    console.log(`Sent an example: ${email.subject}`);
  }
}

if (sample) {
  await sendSamples();
  process.exit(0);
}

await confirmAddresses();
console.log(`Email confirmations: ${confirmSent} sent, ${confirmed} confirmed`);
if (morning) {
  await morningAlerts();
  console.log(`Morning alerts: ${emailed} emails, ${pushed} phone/computer notifications, ${skipped} people skipped (nothing matched, already sent today, or alerts off), ${users.length} signed-up people${dryRun ? ' [dry run: nothing actually sent]' : ''}`);
  if (!canEmail) console.log('No Gmail secrets, so no emails.');
  if (!canPush) console.log('No VAPID_PRIVATE_KEY secret, so no phone notifications.');
} else {
  console.log('Not morning (5-11 AM Pacific), so no alerts this run.');
}
