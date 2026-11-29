// The first-visit walkthrough: welcome, where you ride from, then one question per
// screen for each sport you're here for, notifications, done. openSportSetup('surf' |
// 'snow') runs just one sport's questions (from the Profile page).
//
// It runs once, for someone new: if this browser already has a profile, pins or alert
// settings saved, it never shows (and is marked done). Skip on any step ends it; More →
// Replay walkthrough runs it again. Every answer is saved the moment you pick it, into
// the same fields the Profile and Notifications pages use (no Save button), and nothing
// you already had is cleared. Email alerts need Google sign-in: the walkthrough says so
// and offers it, but never requires it.
import { h } from './ui.js';
import { CITIES } from './cities.js';
import { RIDE_TYPES, SKI_LEVELS, SKI_WANTS, TRAVEL_MILES } from './recommend.js';
import { boards, levels, loadProfile, saveProfile } from './skill.js';
import { goToPage, loadRider, locateHome, saveRider, WATER_TEMPS } from './rider.js';
import { alertSettings, updateAlertSettings } from './alerts.js';
import { account, isConfigured, onAccountChange, signIn } from './account.js';

const KEY = 'ssr-welcome'; // 'done' or 'skipped'
// Saved before this page changed anything (app.js saves the open tab as soon as it starts)
const KEEP = ['ssr-theme', 'ssr-motion', 'ssr-intro-seen', 'ssr-tab', KEY];
const hadData = (() => {
  try { return Object.keys(localStorage).some((k) => k.startsWith('ssr-') && !KEEP.includes(k)); } catch { return true; }
})();
const seen = () => { try { return Boolean(localStorage.getItem(KEY)); } catch { return true; } };
const mark = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private mode */ } };

let dialog = null;
let step = 1;
let mode = 'full'; // 'full' (the walkthrough) or 'surf' / 'snow' (one sport's questions)
// Signing in from the notifications step redraws it (one listener; does nothing when closed)
onAccountChange(() => { if (dialog && stepId() === 'notify') draw(); });

// Called once the page is drawn. New visitors get the walkthrough after the intro screen.
export function maybeStartWalkthrough() {
  wireReplay();
  if (seen()) return;
  if (hadData) { mark('done'); return; } // returning visitor from before the walkthrough existed
  if (location.hash.includes('/')) return; // a link straight to a place (e.g. from an email): next time
  const go = () => openWalkthrough();
  if (document.documentElement.classList.contains('intro-open')) {
    const watch = new MutationObserver(() => {
      if (!document.documentElement.classList.contains('intro-open')) { watch.disconnect(); setTimeout(go, 300); }
    });
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  } else go();
}

function wireReplay() {
  const b = document.getElementById('replay-walkthrough');
  if (!b || b.dataset.wired) return;
  b.dataset.wired = '1';
  b.addEventListener('click', () => {
    document.getElementById('more-menu').hidden = true;
    document.getElementById('more-button').setAttribute('aria-expanded', 'false');
    openWalkthrough();
  });
}

export function openWalkthrough(which = 'full') {
  if (dialog?.open) return;
  mode = which;
  step = 1;
  locateMsg = '';
  dialog = h('dialog', { class: 'detail walkthrough', 'aria-labelledby': 'walk-title' });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); skip(); }); // Esc = Skip
  document.body.append(dialog);
  draw();
  dialog.showModal();
  focusTitle(); // start screen readers at the step title, not on Skip
}
// Just one sport's questions (Profile page)
export const openSportSetup = (kind) => openWalkthrough(kind);

function close() {
  dialog?.close();
  dialog?.remove();
  dialog = null;
}
function skip() {
  if (mode === 'full') mark(seen() ? localStorage.getItem(KEY) : 'skipped');
  close();
}
function finish() {
  if (mode !== 'full') { close(); goToPage(mode); return; }
  mark('done');
  const here = wantsOf(alertSettings());
  close();
  goToPage(here === 'surf' ? 'surf' : 'snow');
}

// ---------- What's saved (read back from the same places the app uses) ----------

// 'snow', 'surf' or 'both', from which alerts are on
const wantsOf = (s) => (s.snowOn && !s.surfOn ? 'snow' : s.surfOn && !s.snowOn ? 'surf' : 'both');
let wants = null; // this run's answer to "what are you here for?" (null = not answered yet)
let locateMsg = ''; // "Use my location": 'Finding you…', an error, or ''

function setWants(v) {
  wants = v;
  updateAlertSettings({ snowOn: v !== 'surf', surfOn: v !== 'snow' });
  draw();
}
function setRider(fn) { const r = loadRider(); saveRider(fn(r)); draw(); }
function setSurfer(fn) { saveProfile(fn(loadProfile())); draw(); }
const toggleIn = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// ---------- The steps, in order ----------

const SURF_Q = ['surf-level', 'surf-boards', 'surf-water', 'surf-travel'];
const SNOW_Q = ['snow-ride', 'snow-level', 'snow-wants', 'snow-pass', 'snow-travel'];
function flow() {
  if (mode !== 'full') return [...(mode === 'surf' ? SURF_Q : SNOW_Q), 'sport-done'];
  const here = wants ?? wantsOf(alertSettings());
  return ['welcome', 'home', ...(here !== 'snow' ? SURF_Q : []), ...(here !== 'surf' ? SNOW_Q : []), 'notify', 'done'];
}
const stepId = () => flow()[step - 1];

// ---------- Building blocks ----------

function chipGroup(title, entries, isOn, onPick, note) {
  return h('div', { class: 'chip-row', role: 'group', 'aria-label': title },
    h('span', { class: 'chip-row-label' }, title, note ? h('span', { class: 'fine' }, ` (${note})`) : null),
    h('div', { class: 'chips' }, entries.map(([value, label, hint]) => {
      const b = h('button', { type: 'button', class: 'chip', 'aria-pressed': String(isOn(value)) }, label, hint ? h('span', { class: 'chip-note' }, hint) : null);
      b.addEventListener('click', () => onPick(value));
      return b;
    })));
}
// One question's answers as big option cards: [value, label, hint]
function options(title, entries, isOn, onPick) {
  return h('div', { class: 'opts', role: 'group', 'aria-label': title }, entries.map(([value, label, hint]) => {
    const b = h('button', { type: 'button', class: 'opt', 'aria-pressed': String(isOn(value)) },
      h('span', { class: 'ot' }, h('b', {}, label), hint ? h('span', {}, hint) : null),
      h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'));
    b.addEventListener('click', () => onPick(value));
    return b;
  }));
}
function selectBox(label, opts, value, onChange) {
  const sel = h('select', {}, opts.map(([v, l]) => {
    const o = h('option', { value: String(v) }, l);
    if (String(v) === String(value)) o.selected = true;
    return o;
  }));
  sel.addEventListener('change', () => onChange(sel.value));
  return h('label', { class: 'control' }, h('span', {}, label), sel);
}
function btn(text, onClick, cls = 'action-button') {
  const b = h('button', { type: 'button', class: cls }, text);
  b.addEventListener('click', onClick);
  return b;
}

// ---------- Drawing ----------

let drawnStep = '';
function draw() {
  if (!dialog) return;
  const steps = flow();
  step = Math.min(step, steps.length);
  const id = stepId();
  const focusAfter = dialog.querySelector(':focus')?.textContent;
  // Every pick redraws the step. Keep the scroll position, or the list jumps back to
  // the top each time you tap a choice (very noticeable on iPhone).
  const keepScroll = drawnStep === id ? dialog.querySelector('.walk-body')?.scrollTop ?? 0 : 0;
  drawnStep = id;
  const s = STEPS[id]();
  const last = step === steps.length;
  dialog.replaceChildren(
    h('div', { class: 'walk-head' },
      h('div', { class: 'walk-progress', 'aria-hidden': 'true' }, steps.map((_, i) => h('span', { class: i < step ? 'on' : '' }))),
      h('p', { class: 'walk-step' }, s.kicker ?? `Step ${step} of ${steps.length}`),
      h('h2', { id: 'walk-title' }, s.title),
      s.sub ? h('p', { class: 'walk-sub' }, s.sub) : null,
      btn(mode === 'full' ? 'Skip' : 'Close', skip, 'text-button walk-skip')),
    h('div', { class: 'walk-body' }, s.body),
    h('div', { class: 'walk-foot' },
      step > 1 ? btn('Back', () => { step -= 1; draw(); focusTitle(); }, 'text-button') : h('span'),
      last
        ? btn(mode === 'full' ? 'Let’s Ride' : 'Done', finish) // opens Snow, or Surf if that's all you're here for
        : btn(id === 'welcome' ? 'Let’s set it up' : 'Next', () => { step += 1; draw(); focusTitle(); })));
  // Keep keyboard focus on the button you just pressed when the step redraws
  const again = focusAfter && [...dialog.querySelectorAll('button')].find((b) => b.textContent === focusAfter);
  if (again) again.focus({ preventScroll: true });
  if (keepScroll) dialog.querySelector('.walk-body').scrollTop = keepScroll;
}
function focusTitle() {
  const t = dialog?.querySelector('#walk-title');
  if (t) { t.tabIndex = -1; t.focus(); }
}

const PASSES = [['Ikon', 'Ikon', 'Mammoth, Palisades, Big Bear…'], ['Epic', 'Epic', 'Vail resorts: Heavenly, Kirkwood…'], ['both', 'Both'], ['none', 'No pass', 'Show every mountain']];
const passKey = (r) => (r.ski.passes.length === 2 ? 'both' : r.ski.passes[0] ?? 'none');
const travelStep = (kind) => () => ({
  kicker: kind === 'surf' ? '🏄 Surf' : '❄️ Snow',
  title: `How far will you drive for ${kind}?`,
  sub: `Measured from home. ${kind === 'surf' ? 'Snow' : 'Surf'} has its own distance.`,
  body: options('Distance', TRAVEL_MILES.map(([v, l]) => [v ?? 'any', l]), (v) => (loadRider().travelMi[kind] ?? 'any') === v,
    (v) => setRider((r) => ({ ...r, travelMi: { ...r.travelMi, [kind]: v === 'any' ? null : v } }))),
});

const STEPS = {
  welcome: () => ({
    kicker: 'Welcome',
    title: 'Snow & Surf, rated for you',
    body: [
      h('p', { class: 'walk-lede' }, 'Snow & Surf Report rates ski mountains and surf spots every morning from the latest forecasts, and tells you when conditions match what you like.'),
      h('ul', { class: 'walk-points' },
        h('li', {}, h('span', { 'aria-hidden': 'true' }, '❄️ '), 'Mountains rated for fresh snow, base, wind and temperature'),
        h('li', {}, h('span', { 'aria-hidden': 'true' }, '🏄 '), 'Surf spots rated for waves, wind and tides, and for your level and board'),
        h('li', {}, h('span', { 'aria-hidden': 'true' }, '🔔 '), 'Alerts on this device or by email when your spots look good')),
      h('p', { class: 'fine' }, 'A few quick questions, one at a time. Skip any time; everything can be changed later under Profile and Notifications.'),
    ],
  }),
  home: () => {
    const s = alertSettings();
    const here = wants ?? wantsOf(s);
    const rider = loadRider();
    const cityNow = rider.homeExplicit && rider.home && CITIES.some(([n]) => n === rider.home.label) ? rider.home.label : '';
    const nearby = s.snowScope === 'nearby' || s.surfScope === 'nearby';
    return {
      title: 'What are you here for?',
      sub: 'We’ll only ask about the sports you pick.',
      body: [
        options('Sports', [['surf', '🏄 Surf'], ['snow', '❄️ Snow'], ['both', 'Both']], (v) => v === here, setWants),
        // Travel questions are measured from home
        h('fieldset', { class: 'walk-set' }, h('legend', {}, '📍 Where you ride from'),
          h('p', {}, rider.homeExplicit ? ['Home: ', h('strong', {}, rider.home.label)] : 'Pasadena is the default. Use your location or pick a city.'),
          btn(locateMsg === 'Finding you…' ? 'Finding you…' : '📍 Use my location', () => locateHome((m) => { locateMsg = m; draw(); }), 'action-button secondary walk-locate'),
          locateMsg && locateMsg !== 'Finding you…' ? h('p', { class: 'fine warn', role: 'status' }, locateMsg) : null,
          h('div', { class: 'list-controls' },
            selectBox('Or pick a city', [['', rider.homeExplicit && rider.home && !cityNow ? `(${rider.home.label})` : 'Choose a city'], ...CITIES.map(([n]) => [n, n])], cityNow, (v) => {
              const c = CITIES.find(([n]) => n === v);
              if (c) setRider((r) => ({ ...r, home: { label: c[0], lat: c[1], lon: c[2] }, homeExplicit: true }));
            }))),
        rider.homeExplicit ? h('label', { class: 'switch-row' }, (() => {
          const box = h('input', { type: 'checkbox' });
          box.checked = nearby;
          box.addEventListener('change', () => {
            const scope = box.checked ? 'nearby' : 'pinned';
            updateAlertSettings({ snowScope: scope, surfScope: scope });
            draw();
          });
          return box;
        })(), h('span', {}, 'Alert me about places within my travel distance (asked next)')) : h('p', { class: 'fine' }, 'Set your home for nearby alerts, or skip it and pin your favorite spots with ☆ later.'),
      ],
    };
  },
  'surf-level': () => ({
    kicker: '🏄 Surf',
    title: 'How would you describe your surfing?',
    sub: 'Pick one or more. We use this to say which beaches fit you.',
    body: options('Surf level', levels().map(([k, v]) => [k, v.label, v.minFt != null ? `${v.minFt}–${v.maxFt} ft waves` : '']),
      (v) => loadProfile().levels.includes(v), (v) => setSurfer((p) => ({ ...p, levels: toggleIn(p.levels, v) }))),
  }),
  'surf-boards': () => ({
    kicker: '🏄 Surf',
    title: 'What do you ride?',
    sub: 'Pick every board you’d take out.',
    body: options('Boards', boards().map(([k, v]) => [k, v.label, v.minFt != null ? `${v.minFt}–${v.maxFt} ft` : '']),
      (v) => loadProfile().boards.includes(v), (v) => setSurfer((p) => ({ ...p, boards: toggleIn(p.boards, v) }))),
  }),
  'surf-water': () => ({
    kicker: '🏄 Surf',
    title: 'How cold is too cold?',
    sub: 'Beaches colder than this drop out of your picks and alerts.',
    body: options('Coldest water', WATER_TEMPS.map(([v, l, note]) => [v === '' ? 'any' : v, v === '' ? l : `${l} and up`, note]),
      (v) => (loadRider().surf.minWaterF ?? 'any') === v, (v) => setRider((r) => ({ ...r, surf: { minWaterF: v === 'any' ? null : v } }))),
  }),
  'surf-travel': travelStep('surf'),
  'snow-ride': () => ({
    kicker: '❄️ Snow',
    title: 'How do you get down the mountain?',
    sub: 'Pick one or both.',
    body: options('Ride', RIDE_TYPES, (v) => loadRider().ski.ride.includes(v), (v) => setRider((r) => ({ ...r, ski: { ...r.ski, ride: toggleIn(r.ski.ride, v) } }))),
  }),
  'snow-level': () => ({
    kicker: '❄️ Snow',
    title: 'What’s your level?',
    sub: 'Pick any that fit.',
    body: options('Ski level', SKI_LEVELS, (v) => loadRider().ski.levels.includes(v), (v) => setRider((r) => ({ ...r, ski: { ...r.ski, levels: toggleIn(r.ski.levels, v) } }))),
  }),
  'snow-wants': () => ({
    kicker: '❄️ Snow',
    title: 'What makes a great day for you?',
    sub: 'Pick any. These push mountains up your list.',
    body: options('Great day', SKI_WANTS, (v) => loadRider().ski.wants.includes(v), (v) => setRider((r) => ({ ...r, ski: { ...r.ski, wants: toggleIn(r.ski.wants, v) } }))),
  }),
  'snow-pass': () => ({
    kicker: '❄️ Snow',
    title: 'Which pass do you have?',
    sub: 'Mountains off your pass drop out of your picks.',
    body: options('Pass', PASSES, (v) => passKey(loadRider()) === v,
      (v) => setRider((r) => ({ ...r, ski: { ...r.ski, passes: v === 'both' ? ['Ikon', 'Epic'] : v === 'none' ? [] : [v] } }))),
  }),
  'snow-travel': travelStep('snow'),
  'sport-done': () => ({
    kicker: mode === 'surf' ? '🏄 Surf' : '❄️ Snow',
    title: 'You’re all set',
    body: [
      h('p', { class: 'walk-lede' }, `Saved. The ${mode === 'surf' ? 'Surf' : 'Snow'} tab’s picks and your alerts now use these answers.`),
      summary(mode === 'surf' ? 'surf' : 'snow'),
    ],
  }),
  notify: notifyStep,
  done: () => ({
    title: 'You’re all set',
    body: [
      h('p', { class: 'walk-lede' }, 'Here’s what’s set. It’s already saved; change anything on the Profile and Notifications tabs.'),
      summary(wantsOf(alertSettings())),
      h('p', { class: 'fine' }, 'Replay this walkthrough any time from More → Replay walkthrough.'),
    ],
  }),
};

function notifyStep() {
  const s = alertSettings();
  const deviceOn = s.deviceOn && 'Notification' in window && Notification.permission === 'granted';
  const canDevice = 'Notification' in window;
  const deviceButton = btn(deviceOn ? 'On for this device' : 'Turn on for this device', () => {
    // The same switch as on the Notifications page (it asks the browser for permission)
    const box = document.getElementById('alerts-device');
    if (!box || box.checked) return;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    setTimeout(draw, 1500);
  }, 'action-button secondary');
  if (deviceOn) deviceButton.disabled = true;
  const signedIn = Boolean(account.user);
  return {
    title: 'How you’ll hear about it',
    body: [
      h('p', { class: 'walk-lede' }, 'Two ways to hear about it. Both are optional, and you can turn them on later on the Notifications tab.'),
      h('section', { class: 'walk-card' },
        h('h3', {}, h('span', { 'aria-hidden': 'true' }, '📱 '), 'Notifications on this device'),
        h('p', {}, 'A notification when something new matches your alerts each time you open the app. No sign-in needed.'),
        canDevice ? deviceButton : h('p', { class: 'fine warn' }, /iPhone|iPad/.test(navigator.userAgent)
          ? 'On iPhone, notifications work in the Home Screen app: tap Share → Add to Home Screen, open it from there, then turn them on.'
          : 'This browser can’t show notifications.')),
      h('section', { class: 'walk-card' },
        h('h3', {}, h('span', { 'aria-hidden': 'true' }, '✉️ '), 'Email alerts'),
        isConfigured
          ? h('p', {}, 'A morning email when your mountains or beaches match, even when the app is closed. ', h('b', {}, 'Email alerts need you to sign in with Google'), ' (we only use your name and email address, never your Gmail).')
          : h('p', {}, 'Coming soon: a morning email when your mountains or beaches match. Sign-in is switched off for now, so your setup stays on this device.'),
        signedIn
          ? h('p', { class: 'fine' }, `Signed in as ${account.user.email}. Email alerts are set up on the Notifications tab.`)
          : isConfigured ? [btn(account.busy ? 'Signing in…' : 'Sign in with Google', () => signIn(), 'action-button secondary google'), account.error ? h('p', { class: 'fine warn', role: 'status' }, account.error) : null] : null,
        isConfigured ? h('p', { class: 'fine' }, 'Not now? Carry on: you can finish setting up and add email alerts any time.') : null),
    ],
  };
}

// What's set, for 'surf', 'snow' or 'both'
function summary(here) {
  const s = alertSettings(), rider = loadRider(), surfer = loadProfile();
  const label = (list, all) => list.map((k) => (all.find(([v]) => v === k) ?? [k, k])[1]).join(', ');
  const travel = (k) => (rider.travelMi[k] ? `Up to ${rider.travelMi[k].toLocaleString('en-US')} miles` : 'Any distance');
  const lines = [
    mode === 'full' ? ['Here for', here === 'both' ? 'Snow and surf' : here === 'snow' ? 'Snow' : 'Surf'] : null,
    here !== 'surf' ? ['On the mountain', [label(rider.ski.ride, RIDE_TYPES), label(rider.ski.levels, SKI_LEVELS)].filter(Boolean).join(' · ') || 'Not set'] : null,
    here !== 'surf' ? ['Great day', label(rider.ski.wants, SKI_WANTS) || 'Not set'] : null,
    here !== 'surf' ? ['Pass', rider.ski.passes.join(' and ') || 'No pass'] : null,
    here !== 'snow' ? ['In the water', [label(surfer.levels, levels().map(([k, v]) => [k, v.label])), label(surfer.boards, boards().map(([k, v]) => [k, v.label]))].filter(Boolean).join(' · ') || 'Not set'] : null,
    here !== 'snow' ? ['Coldest water', rider.surf.minWaterF ? `${rider.surf.minWaterF}°F` : 'Any'] : null,
    ['Home', rider.home ? rider.home.label : 'Not set'],
    here !== 'surf' ? ['Travel for snow', travel('snow')] : null,
    here !== 'snow' ? ['Travel for surf', travel('surf')] : null,
    mode === 'full' ? ['Alerts', [s.snowOn ? 'snow' : null, s.surfOn ? 'surf' : null].filter(Boolean).join(' and ') + (s.snowScope === 'nearby' || s.surfScope === 'nearby' ? ', for places near home' : ', for spots you pin with ☆')] : null,
    mode === 'full' ? ['Notifications', [s.deviceOn ? 'this device' : null, account.user ? 'email (signed in)' : null].filter(Boolean).join(' and ') || 'None yet (Notifications tab)'] : null,
  ].filter(Boolean);
  return h('dl', { class: 'walk-summary' }, lines.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
}
