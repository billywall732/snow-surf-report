// The FAQs page (from More → FAQs): how to use the app, and common questions.
// Each answer is a list of paragraphs. Edit freely: it's just text. (A paragraph can
// also be a function that builds something live, like the list of sources.)
import { formatTime, h, state } from './ui.js';

// Walk the report and find every block with a source, so we can say when each
// source was last fetched and whether anything failed.
function collectBlocks(node, out = []) {
  if (node && typeof node === 'object') {
    if (typeof node.source === 'string' && node.fetchedAt) out.push(node);
    for (const v of Object.values(node)) collectBlocks(v, out);
  }
  return out;
}

// Sources, with the latest fetch time from today's report
function sourcesList() {
  const report = state.report;
  if (!report) return null;
  const blocks = collectBlocks(report.sections);
  return h('ul', { class: 'faq-sources' }, Object.entries(report.sources)
    .filter(([id]) => blocks.some((b) => b.source === id))
    .map(([id, s]) => {
      const mine = blocks.filter((b) => b.source === id);
      const latest = mine.map((b) => b.fetchedAt).sort().at(-1);
      const failed = mine.filter((b) => b.status !== 'ok').length;
      return h('li', {},
        s.url ? h('a', { href: s.url, rel: 'noopener' }, s.name) : s.name,
        ` — fetched ${formatTime(latest)}`,
        failed ? h('span', { class: 'warn' }, ` · ${failed} unavailable`) : null);
    }));
}

const FAQ = [
  ['Getting started', [
    ['What is this?', [
      'Up-to-date snow conditions at every US Ikon and Epic Pass mountain and surf at 52 US beaches, with a simple 1–5 “should I go?” rating for each.',
      'It updates every hour (GitHub sometimes runs a few minutes late). The time of the latest update is at the top of the page, and if you leave the app open, a “New conditions available” bar offers to refresh when there’s a newer report.',
      'Ratings look at today’s morning session (7 AM). Forecasts go 7 days out: use “Look ahead” in the All mountains / All beaches list, or in each alert, to look 3, 5 or 7 days ahead.',
    ]],
    ['How do I get around?', [
      'Use the bar at the bottom (on a computer, down the left side): Snow and Surf for conditions, Notifications for alerts, Profile for how you ride, and More for light, dark or blueprint mode, animations and these FAQs.',
    ]],
    ['What’s the “Start Shredding” screen?', [
      'The welcome screen you see when you first open the site: it loads today’s report and shows the best snow and surf of the day. It appears once per visit (not on every reload), and links straight to a mountain or beach skip it.',
      'To see it again, tap More → Replay intro.',
    ]],
    ['What is the Rider Profile?', [
      'Tell the app whether you ski or snowboard, your level (Beginner to Expert), what you’re after (powder, groomers, terrain parks, steeps), your pass, how you surf, the coldest water you’ll surf and where you’re coming from.',
      'New here? The first visit asks a few questions, one at a time, only for the sports you pick. On the Profile tab, “Walk me through it” on the Surfing or Skiing card asks just that sport’s questions again.',
      'It powers the “Recommended Mountains For You” and “Recommended Beaches For You” pills on the Snow and Surf tabs, the “For you” notes in each detail view, and “near me” alerts. Snowboarders never get skiers-only mountains (like Alta and Deer Valley) in their picks or alerts.',
    ]],
    ['How are “Recommended for you” picks chosen?', [
      'Each place starts from today’s 1–5 rating. Mountains get extra points for size (skiable acres, so a big resort like Mammoth beats a small local hill), for terrain that matches your level (from Wikipedia’s trail mix), for what you’re after (fresh and incoming snow, calm dry days, terrain parks, lots of black runs) and, a little, for being closer.',
      'Great places just past your travel distance (up to 1.5 times as far) are listed under “Worth a longer trip”, so they’re never silently hidden.',
      'Beaches get extra points when the waves fit your level and board today, and for being closer. Places on another pass, farther than you’ll travel, closed to snowboards (if you only snowboard) or in water colder than you like are left out.',
    ]],
    ['How do I keep my favorite spots at the top?', [
      'Nothing is pinned at first. Tap “☆ Pin favorite mountains” (or beaches), “☆ Pin favorites” next to the heading, or an empty “+ Pin” tile: the full list opens with search and filters, and you tap the ☆ next to a place. You can pin up to 4 on each tab; they show as small tiles under “My mountains” or “My beaches”.',
      'If all 4 are taken, you’ll be asked which one to replace. Your pins are saved on this device.',
    ]],
    ['How do I see more detail about a place?', [
      'Tap its tile, its row in the list, or its icon on the map. The detail view shows why it got its rating, the forecast, charts and where the data comes from. On a phone it slides up from the bottom.',
      'The list is grouped into Go and Worth a look; places rated Skip or not open fold under “Show N more” (searching shows everything).',
      'Close it with ✕, the Back button, or by tapping outside it.',
    ]],
    ['How do I use the map?', [
      'Tap an icon to open that place. Zoom with the + and − buttons, by pinching, or with a double-click (Ctrl + scroll on a computer). Once zoomed in, drag to move around; ⟲ resets the view.',
      'Pick an Area or State above the map (New Jersey, say) and it zooms in to fit those places; the rest fade. The same filters apply to the list.',
      'Pinned places are larger and outlined; the one you have open is orange. On the Snow map, teal means Ikon and violet means Epic.',
    ]],
  ]],
  ['Ratings', [
    ['How are the ratings worked out?', [
      'Every place starts at 2 and gains or loses points by simple rules, shown under “Why this rating” in each detail view.',
      'Snow: fresh snow in the last 48 hours, base depth, and snow forecast in the next 3 days. A closed resort is capped at 1.',
      'Surf: wave size, wave period (longer is better), and wind (light or offshore is best). Each region has its own idea of “good”: a good day in Hawaii is much bigger than a good day on the Gulf.',
    ]],
    ['Are the ratings advice?', [
      'No. They’re simple rules, not a forecast from a person. Always check the resort or the beach, and surf within your ability.',
    ]],
  ]],
  ['Snow', [
    ['Why does a mountain say “modelled” snow?', [
      'Measured snow depth comes from USDA SNOTEL weather stations, which only exist in the western US and Alaska. For mountains without a station nearby, the app shows Open-Meteo’s computer-modelled estimate instead.',
    ]],
    ['Why don’t the numbers match the resort’s snow report?', [
      'The stations aren’t on the ski runs, and new snow is estimated from day-to-day changes in depth, which settling makes a little low. Treat the numbers as a guide.',
    ]],
    ['Is a resort open?', [
      'There’s no free live source for this. Opening dates come from a settings file. Without a date, a mountain is “Likely open” from December 1 to April 7 and “Open status not checked” the rest of the year, so check the resort’s website.',
    ]],
    ['How is “What to wear” worked out?', [
      'From how cold it feels (temperature with wind chill) between 9 AM and 4 PM, from Open-Meteo. Colder means warmer base and mid layers; snow adds waterproof gear and a low-light goggle lens, and strong wind adds face cover.',
      'It’s for the mountain’s listed location. The summit is usually colder: about 3–5°F less for every 1,000 ft you climb.',
    ]],
  ]],
  ['Surf', [
    ['What do my level and board do?', [
      'Set your levels (Beginner, Intermediate, Advanced, Pro for 15+ ft waves) and boards on the Profile tab. On the Surf tab, “Only beaches that fit me” then shows just the beaches whose waves fit you in the “Look ahead” window, a “✓ Fits you” tag says when, and each beach’s detail view shows “For you” for each of the next 7 days.',
      'With several picked, a day fits if it suits at least one of your levels with at least one of your boards. Tap a chip again to un-pick it, or Clear to start over.',
      'A day fits when the wave height suits both your level and your board, the period is long enough for your board, and the wind isn’t too strong for your level (offshore wind is fine).',
      'Some beaches, like Pipeline, are marked for advanced surfers only, whatever the waves are doing.',
    ]],
    ['What do “period” and “offshore” mean?', [
      'Period is the time between waves, in seconds. Longer periods (12 s+) usually mean more powerful, better-shaped waves; short periods (under 8 s) are often weak and choppy.',
      'Offshore wind blows from the land out to sea and cleans up the waves; onshore wind blows in from the sea and makes them messy.',
    ]],
    ['How is the wetsuit chosen? What’s the UV index?', [
      'From the water temperature (the buoy’s reading, or the model’s if there’s no buoy) and a common wetsuit chart: boardshorts at 75°F+, a spring suit around 65–69°F, a 3/2 full suit in the low 60s, a 4/3 in the mid 50s, and hoods, booties and gloves below that. If the air is under 55°F or the wind is 15 mph or more, it suggests one step warmer.',
      'The UV index is today’s peak sun strength (usually around midday): 0–2 low, 3–5 moderate, 6–7 high, 8–10 very high, 11+ extreme. Water reflects sunlight, so use water-resistant sunscreen and a rash guard when it’s high.',
    ]],
    ['Where do the tides come from?', [
      'NOAA tide predictions for the nearest tide station to each beach. The “Today’s tide” card shows the stations your pinned beaches use, and the water in the background rises and falls with it.',
    ]],
  ]],
  ['Notifications', [
    ['How do alerts work?', [
      'On the Notifications tab, “What to alert me about” has one line each for snow and surf; tap Change to pick how many inches and which mountains or beaches. With “… I choose”, tap Choose to pick from a list you can search and filter by area, pass, chosen/pinned/near you, and sort A–Z or closest first. “Near me” covers every place within how far you’ll travel for that sport (set separately for snow and surf in your Rider Profile).',
      'Anything that matches is listed there, and the Notifications tab shows a red badge with the count.',
      '“What the emails look like” shows the real surf and snow emails built from today’s report. If nothing of yours matches, it uses the best beaches and snowiest mountains as an example. The Friday weekend planner has its own on/off switch.',
    ]],
    ['Can I get alerts by email?', [
      'Yes. Tap Sign in (top right, or on the opening screen) and sign in with Google. Each morning (around 5 AM Pacific) you can get a surf email (a beach you follow rated 4 or 5, or 3 if you choose) and a snow email (an open mountain you follow getting your inches). That’s at most one of each a day, and only when something is new or got better. Mountains not confirmed open wait for Friday’s weekend planner, which covers surf and snow together.',
      'Your settings (alerts, Rider Profile, pinned spots) save to your account automatically, so you can change them in the app on any device. To stop emails, turn off “Email me a morning summary” on the Notifications tab.',
      'Emails go to your Google address. To use a different one, tap Change next to “Sending to”. We’ll email that address a confirmation link within the hour; once you tap it, alerts go there.',
    ]],
    ['Can I get alerts on my phone when the app is closed?', [
      'Yes. Sign in with Google, then turn on “Notify me on this device” and allow notifications. Each morning something matches, you’ll get one notification, even when the app is closed. Turn it on separately on each phone or computer you want them on.',
      'Not signed in, the app can still show a notification for anything new each time you open it.',
      'On iPhone, notifications only work in the Home Screen app: in Safari tap Share → Add to Home Screen, open Snow and Surf from your Home Screen, and turn it on there.',
    ]],
    ['I chose mountains but they aren’t under “Today”', [
      '“Today” only lists places that match right now (for example, 6" or more of snow coming to an open mountain). Tap “Watching …” just below it to see every mountain and beach your alerts cover, with how each looks today.',
    ]],
  ]],
  ['Data and privacy', [
    ['Where does the data come from?', [
      'Open-Meteo (mountain and surf forecasts), NOAA (tides and wave buoys), and USDA SNOTEL (measured snow depth). All free, public sources. Here they are, with when each was last fetched:',
      sourcesList,
      'Season dates and beach directions come from the config file. Ratings are simple rules, not advice — check the resort and the beach before you go.',
    ]],
    ['What do you store about me?', [
      'If you don’t sign in: nothing on a server. Your pins, filters, Rider Profile, alert settings, light/dark choice and animation setting are saved only in this browser.',
      'If you sign in with Google: your name, email address, alert settings, Rider Profile (including your home area, rounded to about 7 miles) and pinned spots are saved in your account (in Supabase, the sign-in service every app on offthewall.dev shares), so we can send your alerts. If you choose another email address or turn on phone notifications, that address and each device’s notification address are saved too. Only you can see or change them. We never get access to your Gmail. Use “Delete my saved data” at the bottom of the Notifications tab (under “Your data”) to remove everything: it clears this device and, if you’re signed in, your account’s copy.',
      () => h('p', {}, 'Anonymous visit counts, no cookies. ', h('a', { href: '/privacy/' }, 'Privacy policy')),
    ]],
    ['The page looks broken or old after an update', [
      'Close the tab and open the site again. The site updates every hour, and your browser may briefly hold on to the previous version.',
    ]],
  ]],
];

export function renderFaq() {
  const panel = document.getElementById('panel-faq');
  panel.replaceChildren(
    h('div', { class: 'page-head' },
      h('p', { class: 'eyebrow' }, 'Help'),
      h('h1', {}, 'FAQs'),
      h('p', { class: 'fine' }, 'How to use the app, and answers to common questions.')),
    // ("..." spreads the list: the browser's replaceChildren() takes separate items, not a list)
    ...FAQ.map(([group, items]) => h('section', { class: 'faq-group' },
      h('h3', {}, group),
      items.map(([q, paragraphs]) => h('details', { class: 'faq' },
        h('summary', {}, q),
        paragraphs.map((p) => (typeof p === 'function' ? p() : h('p', {}, p))))))),
  );
}
