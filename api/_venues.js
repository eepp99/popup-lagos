// ─────────────────────────────────────────────────────────────
//  Lagos venue directory, built from Overture Maps (free open map data: places
//  from Meta, Microsoft and others, CDLA-Permissive-2.0 licence). No key, no cost.
//  lagos-venues.json rows: [name, category, lat, lng, confidence]. Rebuild with
//  scripts/build-venues.mjs when you want fresher data.
//  find("Zuma Lagos") → { lat, lng, name } only when the place's name really matches.
// ─────────────────────────────────────────────────────────────
let rows = null, index = null;
const STOP = /^(lagos|nigeria|the|and|of|club|night|nightclub|restaurant|lounge|place|centre|center|house|hotel|bar|ltd|limited|event|events|hall|venue)$/;
const words = (t) => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ")
  .split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.test(w));

function load() {
  if (index) return;
  try { rows = require("./lagos-venues.json"); } catch (_) { rows = []; }
  index = new Map();
  rows.forEach((r, i) => { for (const w of new Set(words(r[0]))) { let l = index.get(w); if (!l) index.set(w, (l = [])); l.push(i); } });
}

// venues looked up by hand (address found online, position checked on OpenStreetMap)
const KNOWN = [
  [/\b(tbs|tafawa balewa)\b/i, 6.44707, 3.40151, "Tafawa Balewa Square"],
  [/casa ?45/i, 6.43770, 3.41210, "Casa 45, The Wings, Ozumba Mbadiwe Avenue"],
  [/ilashe/i, 6.40648, 3.27887, "Ilashe beach"],
];
function find(name) {
  for (const [re, lat, lng, n] of KNOWN) if (re.test(name || "")) return { lat, lng, name: n };
  load();
  const want = [...new Set(words(String(name).replace(/\|.*$/, "")))];
  if (!want.length) return null;
  // start from the rarest word, then score every candidate on how much of each name the other covers
  const lists = want.map((w) => index.get(w) || []).filter((l) => l.length).sort((a, b) => a.length - b.length);
  if (!lists.length) return null;
  let best = null;
  for (const i of lists[0].slice(0, 400)) {
    const got = new Set(words(rows[i][0]));
    const hit = want.filter((w) => got.has(w)).length;
    const cover = hit / want.length, back = hit / got.size;
    if (cover < 0.75 || back < 0.75) continue; // "Zuma" must not match "Zuma Electricals"
    const score = cover + back + (rows[i][4] || 0) * 0.5;
    if (!best || score > best.score) best = { score, i };
  }
  if (!best) return null;
  const r = rows[best.i];
  return { lat: r[2], lng: r[3], name: r[0] };
}

module.exports = { find, words };
