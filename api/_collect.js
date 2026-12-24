// ─────────────────────────────────────────────────────────────
//  Pop Up collection bot
//  Gathers real Lagos events from Google's event listings (through SerpApi, which is
//  allowed to read them). Google already pulls events in from Eventbrite, Tix Africa,
//  organiser websites, venues and more, so one source covers most of what's on.
//  For each event it works out the time, the place on the map, the category, and the
//  ticket / Instagram / TikTok / website links.
//  Needs SERPAPI_KEY in the server settings. Results are cached by Vercel for a day,
//  so a free SerpApi plan is enough.
// ─────────────────────────────────────────────────────────────
const KEY = () => process.env.SERPAPI_KEY || "";
// Google's event filter by date returns a different set each time, so the bot sweeps the calendar:
// [search, date filter, pages]. About 20 searches a run; a run every 3 days stays inside the free plan.
const SWEEP = [
  ["events in Lagos", "date:today", 1], ["events in Lagos", "date:tomorrow", 1], ["events in Lagos", "date:weekend", 2],
  ["events in Lagos", "date:week", 2], ["events in Lagos", "date:next_week", 2], ["events in Lagos", "date:month", 2],
  ["events in Lagos", "date:next_month", 1], ["parties in Lagos", "date:week", 1], ["parties in Lagos", "date:month", 1],
  ["concerts in Lagos", "date:month", 1], ["comedy show Lagos", "", 1], ["art exhibition Lagos", "", 1],
  ["brunch Lagos", "", 1], ["festival Lagos", "", 1],
];

// Lagos areas, used to place an event when the exact address can't be found
const AREAS = [
  ["banana island", 6.4630, 3.4510], ["eko atlantic", 6.4170, 3.4070], ["victoria island", 6.4281, 3.4219], ["oniru", 6.4380, 3.4490],
  ["lekki phase 1", 6.4478, 3.4723], ["ikate", 6.4400, 3.4980], ["chevron", 6.4430, 3.5280], ["ikota", 6.4560, 3.5480],
  ["osapa", 6.4380, 3.5190], ["jakande", 6.4410, 3.5370], ["sangotedo", 6.4700, 3.6280], ["ajah", 6.4670, 3.5700], ["lekki", 6.4500, 3.5000],
  ["ikoyi", 6.4549, 3.4350], ["obalende", 6.4500, 3.4030], ["lagos island", 6.4541, 3.3947], ["marina", 6.4510, 3.3900],
  ["yaba", 6.5095, 3.3711], ["surulere", 6.5010, 3.3580], ["ebute metta", 6.4870, 3.3800], ["gbagada", 6.5530, 3.3880],
  ["maryland", 6.5710, 3.3670], ["ikeja gra", 6.5810, 3.3560], ["opebi", 6.5900, 3.3600], ["allen", 6.6010, 3.3530], ["oregun", 6.6090, 3.3700],
  ["ikeja", 6.5960, 3.3420], ["ilupeju", 6.5530, 3.3560], ["ogudu", 6.5740, 3.3940], ["magodo", 6.6200, 3.3830], ["ojota", 6.5840, 3.3800],
  ["ketu", 6.5970, 3.3880], ["agege", 6.6180, 3.3260], ["festac", 6.4670, 3.2830], ["apapa", 6.4490, 3.3590], ["epe", 6.5840, 3.9830],
  ["badagry", 6.4150, 2.8810], ["ikorodu", 6.6190, 3.5100], ["ojo", 6.4600, 3.1900],
];
// well-known streets and landmarks → their area
const STREETS = [
  // well-known venues
  [/eko convention|eko hotel|federal palace|harbour point|terra kulture|landmark (beach|centre|center|event)|hard rock cafe|quilox|shiro|muri okunola|eko atlantic|oriental hotel|the podium/i, "victoria island"],
  [/j\.? ?randle|muson|freedom park|tafawa balewa square|onikan|city hall lagos|cms bookshop/i, "lagos island"],
  [/lekki coliseum|tlc lekki|lekki conservation|novare|circle mall|elegushi beach|landmark beach lekki/i, "lekki"],
  [/sheraton|balmoral|afrika shrine|kalakuta|ndubuisi kanu|ikeja city mall|muri park ikeja/i, "ikeja"],
  [/national theatre|national stadium|teslim balogun|iganmu/i, "surulere"],
[/ozumba mbadiwe|adeola odeku|akin adesola|ahmadu bello|adetokunbo ademola|kofo abayomi|sanusi fafunwa|wilmot point|eko hotel|landmark|muri okunola|ajose adeogun|saka tinubu|idowu taylor/i, "victoria island"],
  [/admiralty|fola osibo|freedom way|t\.?f\.? kuboye|providence st/i, "lekki phase 1"], [/awolowo|bourdillon|kingsway|glover|alexander|keffi|parkview/i, "ikoyi"],
  [/herbert macaulay|tejuosho|unilag|sabo/i, "yaba"], [/adeniran ogunsanya|bode thomas|national stadium|teslim balogun/i, "surulere"],
  [/isaac john|joel ogunnaike|toyin st|obafemi awolowo way|allen avenue|computer village/i, "ikeja"], [/elegushi|lekki-epe|abraham adesanya/i, "lekki"]];
const VI = /\bv\.?\s?i\b/i;
const areaOf = (text) => {
  const t = text.toLowerCase();
  const st = STREETS.find(([re]) => re.test(t));
  const hit = (st && AREAS.find(([n]) => n === st[1])) || AREAS.find(([n]) => t.includes(n)) || (VI.test(text) ? AREAS.find(([n]) => n === "victoria island") : null);
  return hit ? { lat: hit[1], lng: hit[2] } : null;
};

// spread events that share an area a little, so their pins don't sit on top of each other
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const jitter = (p, seed) => { const h = hash(seed); return { lat: p.lat + ((h & 1023) / 1023 - 0.5) * 0.008, lng: p.lng + (((h >> 10) & 1023) / 1023 - 0.5) * 0.008 }; };

// exact address → map position (OpenStreetMap's geocoder: one lookup a second, results kept)
const geoCache = new Map();
async function geocode(q) {
  if (geoCache.has(q)) return geoCache.get(q);
  let p = null;
  try {
    const u = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "json", limit: "1", countrycodes: "ng", viewbox: "2.70,6.75,4.10,6.35", bounded: "1" });
    const r = await fetch(u, { headers: { "User-Agent": "PopUp-events-map/1.0" }, signal: AbortSignal.timeout(6000) });
    const j = r.ok ? await r.json() : [];
    if (j[0]) p = { lat: +j[0].lat, lng: +j[0].lon };
  } catch (_) {}
  geoCache.set(q, p);
  return p;
}

const placeCache = new Map();
async function placeSearch(name) {
  if (placeCache.has(name)) return placeCache.get(name);
  let p = null;
  try {
    const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": process.env.GOOGLE_MAPS_KEY, "X-Goog-FieldMask": "places.location,places.formattedAddress" },
      body: JSON.stringify({ textQuery: /lagos/i.test(name) ? name : name + ", Lagos", pageSize: 1,
        locationRestriction: { rectangle: { low: { latitude: 6.35, longitude: 2.70 }, high: { latitude: 6.75, longitude: 4.10 } } } }),
    });
    const j = r.ok ? await r.json() : null;
    const hit = j?.places?.[0];
    if (hit?.location) p = { lat: hit.location.latitude, lng: hit.location.longitude, address: hit.formattedAddress || "" };
  } catch (_) {}
  placeCache.set(name, p);
  return p;
}

async function photon(q) {
  if (!q || q.length < 4) return null;
  try {
    const u = "https://photon.komoot.io/api/?" + new URLSearchParams({ q, limit: "1", bbox: "2.70,6.35,4.10,6.75", lang: "en" });
    const r = await fetch(u, { headers: { "User-Agent": "PopUp-events-map/1.0" }, signal: AbortSignal.timeout(5000) });
    geoLog[r.status] = (geoLog[r.status] || 0) + 1;
    const c = r.ok ? (await r.json()).features?.[0]?.geometry?.coordinates : null;
    return c ? { lat: c[1], lng: c[0] } : null;
  } catch (err) { geoLog[err.name] = (geoLog[err.name] || 0) + 1; return null; }
}
const geoLog = {};

// "Sat, Dec 27, 8 – 11 PM" / "Sat, Dec 27, 8 PM – Sun, Dec 28, 4 AM" → start time + length (Lagos is UTC+1)
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function when(date = {}) {
  const md = (date.start_date || "").match(/([A-Za-z]{3})[a-z]*\s+(\d{1,2})/) || (date.when || "").match(/([A-Za-z]{3})[a-z]*\s+(\d{1,2})/);
  if (!md) return null;
  const m = MONTHS.indexOf(md[1].toLowerCase()); if (m < 0) return null;
  const d = +md[2], now = new Date();
  let y = now.getUTCFullYear();
  if (Date.UTC(y, m, d) < Date.now() - 60 * 864e5) y++;
  const w = (date.when || "").replace(/[–—]/g, "-");
  const times = [...w.matchAll(/(?:^|[\s,])(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?(?=\s|$|-)/gi)]
    .map((x) => ({ h: +x[1], min: +(x[2] || 0), ap: x[3] && x[3].toUpperCase() }))
    .filter((t) => t.h >= 1 && t.h <= 12 && !(t.h === d && !t.ap && !t.min));
  const apAll = times.map((t) => t.ap).filter(Boolean);
  const to24 = (t, fallbackAp) => { const ap = t.ap || fallbackAp || "PM"; return (t.h % 12) + (ap === "PM" ? 12 : 0) + t.min / 60; };
  const sh = times[0] ? to24(times[0], apAll[0]) : 19;
  let hours = 3;
  if (times[1]) { hours = to24(times[1], times[1].ap || apAll[apAll.length - 1]) - sh; if (hours <= 0) hours += 24; if (hours > 16) hours = 3; }
  const start = Date.UTC(y, m, d) + (sh - 1) * 3600e3;
  return { start, hours: Math.round(hours * 2) / 2 };
}

const CATS = [
  ["comedy", /\b(comedy|stand[- ]?up|laughs?|open mic)\b/i], ["food", /\b(brunch|drunch|food|dinner|chef|tasting|cocktails?|wine)\b/i],
  ["beach", /\b(beach|pool party|boat|yacht)\b/i], ["dayparty", /\b(day ?party|afternoon|sunday social|daytime)\b/i],
  ["markets", /\b(markets?|souk|fair|bazaar|pop[- ]?ups?|flea|vendors)\b/i],
  ["art", /\b(art|arts|exhibition|gallery|museum|theatre|theater|theatrical|plays?|poetry|fashion show)\b/i], ["film", /\b(film|cinema|movies?|screening)\b/i],
  ["active", /\b(run|5k|10k|fitness|yoga|workout|hike|marathon)\b/i],
  ["music", /\b(concert|live|band|jazz|gig|tour|afrobeats|amapiano|music|fest|festival)\b/i], ["party", /\b(party|rave|club|night|owambe|dj|ball)\b/i],
];
const categoryOf = (t) => (CATS.find(([, re]) => re.test(t)) || ["party"])[0];

function linksOf(e) {
  const L = {};
  for (const t of e.ticket_info || []) {
    let host = ""; try { host = new URL(t.link).hostname; } catch (_) { continue; }
    if (/instagram\.com$/.test(host)) L.instagram ||= t.link;
    else if (/tiktok\.com$/.test(host)) L.tiktok ||= t.link;
    else if (t.link_type === "tickets") L.tickets ||= t.link;
    else L.website ||= t.link;
  }
  if (!L.tickets && !L.website && e.link) L.website = e.link;
  return L;
}
const priceOf = (e) => {
  const s = JSON.stringify(e.ticket_info || []) + " " + (e.description || "");
  const n = s.match(/(?:₦|NGN\s?)\s?([\d,]{3,})/i);
  return /\bfree\b/i.test(s) && !n ? "Free" : n ? "₦" + n[1] : "";
};

function dealOf(e) {
  const s = (e.description || "") + " " + (e.ticket_info || []).map((t) => t.source).join(" ");
  const m = s.match(/early ?bird[^.,;]{0,30}|\d{1,2}\s?% off[^.,;]{0,25}|(?:discount|promo)[^.,;]{0,30}/i);
  return m ? m[0].trim().replace(/^./, (c) => c.toUpperCase()).slice(0, 50) : "";
}

async function search(q, start, chips) {
  const u = "https://serpapi.com/search.json?" + new URLSearchParams({ engine: "google_events", q, hl: "en", gl: "ng", location: "Lagos, Nigeria", start: String(start), ...(chips ? { htichips: chips } : {}), api_key: KEY() });
  const r = await fetch(u, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error("search " + r.status);
  return (await r.json()).events_results || [];
}

let memo = null; // { t, data } — warm functions reuse it
async function collect() {
  if (!KEY()) return { configured: false, events: [] };
  if (memo && Date.now() - memo.t < 72 * 3600e3) return memo.data;
  const pages = Math.max(1, Math.min(5, +process.env.COLLECT_PAGES || 1));
  const jobs = [];
  for (const [q, chips, n] of SWEEP) for (let p = 0; p < n * pages; p++) jobs.push(search(q, p * 10, chips).catch(() => []));
  const stats = { found: 0, noDate: 0, outOfRange: 0, repeat: 0, unplaced: 0 };
  const raw = (await Promise.all(jobs)).flat();

  const seen = new Set(), out = [];
  let lookups = 0; const began = Date.now();
  const horizon = Date.now() + 120 * 864e5; // about 4 months ahead
  stats.found = raw.length;
  for (const e of raw) {
    const t = when(e.date); if (!t) { stats.noDate++; continue; }
    if (t.start + t.hours * 3600e3 < Date.now() || t.start > horizon) { stats.outOfRange++; continue; }
    const key = (e.title || "").toLowerCase().replace(/\W+/g, "") + t.start;
    if (!e.title || seen.has(key)) { stats.repeat++; continue; } seen.add(key);
    const addr = (e.address || []).join(", ");
    const venue = e.venue?.name || (e.address || [])[0] || "Lagos";
    // known area or street first (instant); the rest are looked up together after this loop
    const exact = require("./_venues").find(venue);
    const area = exact ? null : areaOf(addr + " " + venue + " " + e.title);
    const pos = exact ? { lat: exact.lat, lng: exact.lng } : area ? { ...jitter(area, key), approx: true } : geoCache.get(addr) || null;
    out.push({ _addr: addr, _venue: venue,
      id: "g-" + hash(key).toString(36), source: "google", title: e.title,
      category: categoryOf(e.title + " " + (e.description || "")),
      venue, lat: pos ? pos.lat : null, lng: pos ? pos.lng : null, approx: !!(pos && pos.approx), start: t.start, hours: t.hours,
      price: priceOf(e), deal: dealOf(e), host: e.venue?.name || (e.ticket_info?.[0]?.source) || "Lagos",
      image: e.image || e.thumbnail || "", description: (e.description || "").slice(0, 400),
      links: linksOf(e),
    });
  }
  // Eventbrite: follow the organisers behind Eventbrite links, and pin those events exactly
  try {
    const { collectEventbrite, idFromLink } = require("./_eventbrite");
    const eb = await collectEventbrite(out.map((e) => e.links.tickets || e.links.website || ""), categoryOf);
    if (eb.on) {
      for (const e of out) { const id = idFromLink(e.links.tickets || e.links.website || ""); const p = id && eb.placed[id]; if (p) { e.lat = p.lat; e.lng = p.lng; e.approx = false; } }
      const have = new Set(out.map((e) => e.title.toLowerCase().replace(/\W+/g, "") + new Date(e.start).toISOString().slice(0, 10)));
      const linked = new Set(out.map((e) => idFromLink(e.links.tickets || e.links.website || "")).filter(Boolean));
      let added = 0;
      for (const e of eb.events) {
        const k = e.title.toLowerCase().replace(/\W+/g, "") + new Date(e.start).toISOString().slice(0, 10);
        if (linked.has(e.id.slice(3)) || have.has(k) || e.start > horizon) continue; have.add(k); out.push(e); added++;
      }
      stats.eventbrite = added; stats.eventbriteListed = eb.listed; if (eb.limited) stats.eventbriteLimited = true;
    }
  } catch (_) { stats.eventbrite = "error"; }
  // repeating series (daily tours, weekly classes): keep one date per week, so they don't flood the lists
  {
    const last = new Map(); let dropped = 0;
    out.sort((x, y) => x.start - y.start);
    for (let i = 0; i < out.length; i++) {
      const k = out[i].title.toLowerCase().replace(/\W+/g, "").slice(0, 40), prev = last.get(k);
      if (prev != null && out[i].start - prev < 6.5 * 864e5) { out.splice(i--, 1); dropped++; continue; }
      last.set(k, out[i].start);
    }
    stats.repeatDates = dropped;
  }
  // open venue directory (Overture Maps): venues Google lists by name only, e.g. "Zuma Lagos"
  try {
    const V = require("./_venues"); let named = 0;
    for (const e of out) if (e.lat == null) { const p = V.find(e._venue) || V.find((e._addr || "").split(",")[0]); if (p) { e.lat = p.lat; e.lng = p.lng; e.approx = false; named++; } }
    stats.directory = named;
  } catch (_) {}
  // Google Places: finds venues listed by name only ("Zuma Lagos"), with GOOGLE_MAPS_KEY. Results kept per warm server.
  if (process.env.GOOGLE_MAPS_KEY) {
    const need = out.filter((e) => e.lat == null);
    const names = [...new Set(need.map((e) => e._venue || e._addr).filter(Boolean))].slice(0, 60);
    let found = 0;
    await Promise.all(names.map(async (n) => {
      const p = await placeSearch(n); if (!p) return;
      for (const e of need) if ((e._venue || e._addr) === n) { e.lat = p.lat; e.lng = p.lng; e.approx = false; if (p.address) e.address = p.address; found++; }
    }));
    stats.google = found;
  }
  // OpenStreetMap's address finders refuse requests from cloud servers, so events whose area we
  // couldn't tell go out with their address and the phone places them (see data.js)
  const todo = out.filter((e) => e.lat == null);
  stats.unplaced = todo.length;
  for (const e of out) { if (e.lat == null) e.where = [e._addr, e._venue].filter(Boolean); delete e._addr; delete e._venue; }
  out.sort((a, b) => a.start - b.start);
  stats.todo = todo.length;
  const data = { configured: true, events: out, at: Date.now(), stats };
  if (out.length) memo = { t: Date.now(), data };
  return data;
}

module.exports = { collect, when, areaOf, categoryOf };
