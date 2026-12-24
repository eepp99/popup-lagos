// ─────────────────────────────────────────────────────────────
//  Eventbrite source (official API). Works alongside the Google sweep:
//  every Eventbrite ticket link the sweep finds tells us an organiser, and the bot then
//  pulls all of that organiser's upcoming Lagos events, with exact venue positions.
//  Needs EVENTBRITE_TOKEN (a free "private token" from eventbrite.com/platform).
//  EVENTBRITE_ORGANIZERS can list extra organiser ids to always follow, comma separated.
// ─────────────────────────────────────────────────────────────
const TOKEN = () => process.env.EVENTBRITE_TOKEN || "";
const API = "https://www.eventbriteapi.com/v3";

let limited = false; // Eventbrite allows about 2,000 calls an hour; once it says stop, make no more this run
async function get(path) {
  if (limited) throw new Error("eventbrite 429");
  const r = await fetch(API + path, { headers: { Authorization: "Bearer " + TOKEN() }, signal: AbortSignal.timeout(10000) });
  if (r.status === 429) limited = true;
  if (!r.ok) throw new Error("eventbrite " + r.status);
  return r.json();
}
const idFromLink = (u) => (String(u).match(/eventbrite\.[a-z.]+\/e\/[^?#]*?(\d{9,})/) || [])[1];
const inLagos = (v) => v && +v.latitude > 6.3 && +v.latitude < 6.8 && +v.longitude > 2.7 && +v.longitude < 4.1;
// anywhere in Nigeria
const inNigeria = (v) => v && +v.latitude > 4.2 && +v.latitude < 13.9 && +v.longitude > 2.6 && +v.longitude < 14.7;

function toPopUp(ev, categoryOf, priceText) {
  const v = ev.venue;
  if (!inNigeria(v)) return null;
  // online-only sessions aren't something to go to
  if (ev.online_event || /\b(webinar|virtual|online|zoom|information session)\b/i.test(ev.name?.text || "")) return null;
  const start = Date.parse(ev.start?.utc), end = Date.parse(ev.end?.utc);
  if (!start || end < Date.now()) return null;
  const hours = end > start ? Math.min(16, Math.round(((end - start) / 3600e3) * 2) / 2) : 3;
  const title = ev.name?.text || "";
  return {
    id: "eb-" + ev.id, source: "eventbrite", title,
    category: categoryOf(title + " " + (ev.summary || "")),
    venue: v.name || v.address?.localized_address_display || "Lagos",
    lat: +v.latitude, lng: +v.longitude, start, hours,
    price: ev.is_free ? "Free" : priceText(ev), deal: "", host: ev.organizer?.name || v.name || "Eventbrite",
    image: ev.logo?.original?.url || ev.logo?.url || "", description: (ev.summary || "").slice(0, 400),
    links: { tickets: ev.url },
  };
}
const priceText = (ev) => {
  const p = ev.ticket_availability?.minimum_ticket_price;
  return p?.major_value ? (p.currency === "NGN" ? "₦" : p.currency + " ") + Number(p.major_value).toLocaleString("en") : "";
};

// Eventbrite's public Lagos listing (the same pages anyone browses), read only for event ids;
// every event's details then come from the official API.
// other Nigerian cities (Eventbrite searches around each one)
const CITIES = [["abuja", 5], ["port-harcourt", 2], ["ibadan", 4], ["abeokuta", 2], ["enugu", 1], ["benin-city", 1], ["owerri", 1], ["ilorin", 1], ["akure", 1], ["asaba", 1], ["calabar", 1], ["uyo", 1], ["warri", 1], ["kano", 1]];
const LISTS = [["all-events", 8], ["events--next-month", 3], ["events--this-weekend", 2], ["free--events", 2], ["nightlife--events", 1], ["arts--events", 1], ["music--events", 1], ["food-and-drink--events", 1]];
async function listingIds() {
  const UA = "Mozilla/5.0 (compatible; PopUpLagos/1.0; +https://popuplagos.vercel.app)";
  const urls = [...LISTS.map(([k, n]) => ["lagos", k, n]), ...CITIES.map(([c, n]) => [c, "all-events", n])]
    .flatMap(([c, k, n]) => Array.from({ length: n }, (_, i) => "https://www.eventbrite.com/d/nigeria--" + c + "/" + k + "/?page=" + (i + 1)));
  const htmls = await Promise.all(urls.map((u) =>
    fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) })
      .then((r) => (r.ok ? r.text() : "")).catch(() => "")));
  const ids = new Set();
  for (const h of htmls) for (const m of h.matchAll(/eventbrite\.[a-z.]+\/e\/[^"?#\s]*?-(\d{9,})/g)) ids.add(m[1]);
  return [...ids];
}
// a few at a time, so the API isn't flooded
async function inBatches(items, n, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += n) out.push(...(await Promise.all(items.slice(i, i + n).map(fn))));
  return out;
}

// googleLinks: ticket links the Google sweep found. Returns { events, placed } where placed maps
// Eventbrite event id → venue position (used to pin Google results that point at Eventbrite).
async function collectEventbrite(googleLinks, categoryOf) {
  if (!TOKEN()) return { events: [], placed: {}, on: false };
  limited = false;
  const expand = "?expand=venue,organizer,ticket_availability";
  const fromGoogle = [...new Set(googleLinks.map(idFromLink).filter(Boolean))].slice(0, 40);
  const listed = await listingIds().catch(() => []);
  const ids = [...new Set([...fromGoogle, ...listed])].slice(0, 520);
  const placed = {}, orgs = new Set((process.env.EVENTBRITE_ORGANIZERS || "").split(",").map((s) => s.trim()).filter(Boolean));
  const seen = await inBatches(ids, 45, (id) => get(`/events/${id}/${expand}`).catch(() => null));
  for (const ev of seen) {
    if (!ev) continue;
    if (inLagos(ev.venue)) placed[ev.id] = { lat: +ev.venue.latitude, lng: +ev.venue.longitude };
    if (ev.organizer_id) orgs.add(ev.organizer_id);
  }
  const lists = await inBatches([...orgs].slice(0, 200), 45, (o) =>
    get(`/organizers/${o}/events/${expand}&status=live&order_by=start_asc`).then((j) => j.events || []).catch(() => []));
  const events = [...seen.filter(Boolean), ...lists.flat()].map((ev) => toPopUp(ev, categoryOf, priceText)).filter(Boolean);
  const uniq = new Map(events.map((e) => [e.id, e]));
  return { events: [...uniq.values()], placed, on: true, listed: listed.length, limited };
}

module.exports = { collectEventbrite, idFromLink };
