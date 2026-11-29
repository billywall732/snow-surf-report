// NWS Surf Zone Forecast (api.weather.gov, free, no key): today's rip current risk.
// Each coastal office issues one text product with a section per group of beach
// zones. Not every office issues one, and some leave rip risk out off-season:
// then the risk is null (not an error).
import { getJSON } from '../http.mjs';

// One fetch per office per run, shared by every beach in it.
const byOffice = new Map();
function latestSrf(office) {
  if (!byOffice.has(office)) {
    byOffice.set(office, (async () => {
      const list = await getJSON(`https://api.weather.gov/products/types/SRF/locations/${office}`);
      const id = list['@graph']?.[0]?.id;
      if (!id) return null;
      const p = await getJSON(`https://api.weather.gov/products/${id}`);
      return { text: p.productText, issued: p.issuanceTime };
    })());
  }
  return byOffice.get(office);
}

// "CAZ362-364-291130-" -> ['CAZ362', 'CAZ364'];  "HIZ006-032>035-300300-" also expands the range
export function zoneIds(ugc) {
  const out = [];
  let prefix = '';
  for (const tok of ugc.split('-')) {
    const m = tok.match(/^([A-Z]{2}Z)?(\d{3})(?:>(\d{3}))?$/);
    if (!m) continue; // the 6-digit expiry time, or blank
    if (m[1]) prefix = m[1];
    for (let n = +m[2]; n <= +(m[3] ?? m[2]); n++) out.push(prefix + String(n).padStart(3, '0'));
  }
  return out;
}

// zone = { id, name, office } from config (scripts/find-surf-stations.mjs fills it in)
export async function ripRisk(zone) {
  const srf = await latestSrf(zone.office);
  if (!srf) return { risk: null, note: `${zone.office} issues no surf zone forecast` };
  const sections = srf.text.split('$$').map((s) => {
    const m = s.match(/^([A-Z]{2}Z[\d>-]+)-\s*\n((?:.*-\s*\n)+)/m);
    return m && { ids: zoneIds(m[1]), names: m[2].toLowerCase(), body: s };
  }).filter(Boolean);
  // Zone ids change now and then before the product catches up, so fall back to the name
  const sec = sections.find((s) => s.ids.includes(zone.id)) ?? sections.find((s) => s.names.includes(zone.name.toLowerCase()));
  if (!sec) return { risk: null, note: `${zone.id} not in ${zone.office}'s surf zone forecast` };
  // The first "Rip Current Risk*....High." field line is today's; some offices split it
  // by shore on the next line ("   East Coast....High."). Headlines and the legend
  // after "&&" also mention rip risk, so only the dotted field line counts.
  const risk = sec.body.split('&&')[0].match(/Rip Current Risk\*?\.{2,}(?:\s*\n\s+[^\n.]+\.{2,})?\s*(Low|Moderate|High)\b/)?.[1] ?? null;
  return { risk, issued: srf.issued };
}
