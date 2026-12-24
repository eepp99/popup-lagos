// Pop Up server logic, shared by Vercel (api/index.js) and the local server (server.js).
// Everything here is stateless, so it works on serverless hosting.
const crypto = require("crypto");

const env = (k) => process.env[k] || "";
const TM_KEY = env("TICKETMASTER_API_KEY");

// ── small helpers ──
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const json = (res, code, data, extra = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...extra }); res.end(JSON.stringify(data)); };
const redirect = (res, to, cookies = []) => { res.writeHead(302, { Location: to, ...(cookies.length ? { "Set-Cookie": cookies } : {}) }); res.end(); };
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(/;\s*/)) { const i = part.indexOf("="); if (i > 0) out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1)); }
  return out;
}
function origin(req) {
  const proto = (req.headers["x-forwarded-proto"] || "").split(",")[0] || (req.socket?.encrypted ? "https" : "http");
  const host = (req.headers["x-forwarded-host"] || req.headers.host || "localhost:5173").split(",")[0];
  return proto + "://" + host;
}
// signed, short-lived cookie values (key = the Snap secret, which never leaves the server)
const sign = (obj) => { const body = b64url(JSON.stringify({ ...obj, exp: Date.now() + 10 * 60e3 })); return body + "." + b64url(crypto.createHmac("sha256", env("SNAP_CLIENT_SECRET")).update(body).digest()); };
function unsign(v) {
  if (!v || !env("SNAP_CLIENT_SECRET")) return null;
  const [body, mac] = v.split(".");
  const good = b64url(crypto.createHmac("sha256", env("SNAP_CLIENT_SECRET")).update(body || "").digest());
  if (!mac || mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
  try { const o = JSON.parse(Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString()); return o.exp > Date.now() ? o : null; } catch { return null; }
}
const cookie = (req, name, value, path, maxAge) => `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${origin(req).startsWith("https") ? "; Secure" : ""}`;

// ── Continue with Snapchat (Snap Login Kit, server-side OAuth2 + PKCE) ──
// Only the person's display name and their own Bitmoji are requested. Tokens are used once
// and thrown away; nothing from Snapchat is stored on the server.
const SNAP = {
  auth: "https://accounts.snapchat.com/accounts/oauth2/auth",
  token: "https://accounts.snapchat.com/accounts/oauth2/token",
  me: "https://kit.snapchat.com/v1/me",
  scopes: ["user.display_name", "user.bitmoji.avatar"].map((s) => "https://auth.snapchat.com/oauth2/api/" + s),
};
const snapOn = () => false; // Snapchat sign-in removed; code kept for reference
const snapRedirect = (req) => env("SNAP_REDIRECT_URI") || origin(req) + "/auth/snap/callback";

function snapStart(req, res) {
  const state = b64url(crypto.randomBytes(24)), verifier = b64url(crypto.randomBytes(48));
  const q = new URLSearchParams({
    client_id: env("SNAP_CLIENT_ID"), redirect_uri: snapRedirect(req), response_type: "code", scope: SNAP.scopes.join(" "), state,
    code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256",
  });
  redirect(res, SNAP.auth + "?" + q, [cookie(req, "snap_pkce", sign({ state, verifier }), "/auth/snap", 600)]);
}
async function snapFinish(req, url) {
  if (url.searchParams.get("error")) throw new Error(url.searchParams.get("error") === "access_denied" ? "Sign-in cancelled" : "Snapchat sign-in failed");
  const p = unsign(cookies(req).snap_pkce), code = url.searchParams.get("code");
  if (!p || !code || p.state !== url.searchParams.get("state")) throw new Error("Sign-in expired, try again");
  const id = env("SNAP_CLIENT_ID"), secret = env("SNAP_CLIENT_SECRET");
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: snapRedirect(req), client_id: id, client_secret: secret, code_verifier: p.verifier });
  const tr = await fetch(SNAP.token, {
    method: "POST", body, signal: AbortSignal.timeout(10e3),
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64") },
  });
  const tok = await tr.json().catch(() => ({}));
  if (!tr.ok || !tok.access_token) throw new Error(tok.error_description || "Snapchat didn't accept the sign-in");
  const q = encodeURIComponent("{me{displayName bitmoji{avatar}}}");
  const ur = await fetch(`${SNAP.me}?query=${q}`, { headers: { Authorization: "Bearer " + tok.access_token }, signal: AbortSignal.timeout(10e3) });
  const me = (await ur.json().catch(() => ({})))?.data?.me;
  if (!me) throw new Error("Couldn't read your Snapchat profile");
  return { name: me.displayName || "", bitmoji: me.bitmoji?.avatar || "" };
}

// ── Ticketmaster → Pop Up event shape ──
function category(c = {}) {
  const seg = c.segment?.name || "", genre = c.genre?.name || "";
  if (/comedy/i.test(genre)) return "comedy";
  if (seg === "Music") return /dance|electronic|hip-hop|r&b|club/i.test(genre) ? "nightlife" : "music";
  if (seg === "Sports") return "active";
  if (seg === "Film") return "film";
  if (seg === "Arts & Theatre") return "art";
  if (/fair|festival|market/i.test(genre)) return "markets";
  return "music";
}
function price(pr) {
  const p = pr?.[0];
  if (!p || p.min == null) return "";
  try { return "From " + new Intl.NumberFormat("en", { style: "currency", currency: p.currency, maximumFractionDigits: 0 }).format(p.min); }
  catch { return `From ${p.min} ${p.currency}`; }
}
function toPopUp(e) {
  const v = e._embedded?.venues?.[0];
  const lat = +v?.location?.latitude, lng = +v?.location?.longitude;
  if (!lat || !lng) return null;
  const startStr = e.dates?.start?.dateTime || (e.dates?.start?.localDate && `${e.dates.start.localDate}T${e.dates.start.localTime || "19:00:00"}`);
  const start = startStr ? Date.parse(startStr) : NaN;
  if (!start) return null;
  const img = (e.images || []).filter((i) => i.ratio === "16_9").sort((a, b) => b.width - a.width).find((i) => i.width <= 1200) || e.images?.[0];
  return {
    id: "tm-" + e.id,
    source: "ticketmaster",
    title: e.name,
    category: category(e.classifications?.[0]),
    venue: v.name || "",
    lat, lng, start, hours: 3,
    price: price(e.priceRanges),
    host: e.promoter?.name || v.name || "Ticketmaster",
    image: img?.url || "",
    description: e.info || e.pleaseNote || "",
    links: { tickets: e.url },
  };
}

// ── Link preview: paste a Tix Africa / Eventbrite / Instagram / any event link → fill the post form ──
const dns = require("dns").promises;
const net = require("net");
function privateIp(ip) {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateIp(v.slice(7));
    return v === "::1" || v === "::" || /^f[cd]|^fe[89ab]/.test(v);
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
async function safeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error("That doesn't look like a link"); }
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http(s) links work");
  const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => { throw new Error("Couldn't find that website"); });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error("That link isn't allowed");
  return u;
}
async function fetchPage(raw) {
  let u = await safeUrl(raw);
  for (let hop = 0; hop < 5; hop++) {
    const r = await fetch(u, {
      redirect: "manual", signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; PopUpPreview/1.0)", "Accept": "text/html", "Accept-Language": "en" },
    });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { u = await safeUrl(new URL(r.headers.get("location"), u).href); continue; }
    if (!r.ok) throw new Error(`The site answered ${r.status}`);
    // read at most 1.5 MB
    const reader = r.body.getReader(); const chunks = []; let size = 0;
    while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; chunks.push(value); if (size > 1.5e6) { reader.cancel(); break; } }
    return { url: u.href, html: Buffer.concat(chunks).toString("utf8") };
  }
  throw new Error("Too many redirects");
}
const decode = (s = "") => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).trim();
function meta(html, name) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0]; if (!tag) return "";
  return decode(tag.match(/content=["']([^"']*)["']/i)?.[1] || "");
}
function jsonLdEvent(html) {
  const blocks = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const all = [];
  const walk = (n) => { if (!n) return; if (Array.isArray(n)) return n.forEach(walk); if (typeof n === "object") { all.push(n); if (n["@graph"]) walk(n["@graph"]); } };
  for (const b of blocks) { try { walk(JSON.parse(b.trim())); } catch (_) {} }
  return all.find((n) => [].concat(n["@type"] || []).some((t) => /Event$/.test(t)));
}
function money(amount, currency) {
  if (amount == null || amount === "") return "";
  if (+amount === 0) return "Free";
  try { return new Intl.NumberFormat("en-NG", { style: "currency", currency: currency || "NGN", maximumFractionDigits: 0 }).format(+amount); }
  catch { return `${amount} ${currency || ""}`.trim(); }
}
async function preview(raw) {
  const { url, html } = await fetchPage(raw.trim());
  const host = new URL(url).hostname.replace(/^www\./, "");
  const kind = /instagram\.com$/.test(host) ? "instagram" : /tiktok\.com$/.test(host) ? "tiktok" : null;
  const ev = jsonLdEvent(html) || {};
  const loc = [].concat(ev.location || [])[0] || {};
  const addr = typeof loc.address === "string" ? loc.address : [loc.address?.streetAddress, loc.address?.addressLocality, loc.address?.addressRegion].filter(Boolean).join(", ");
  const offer = [].concat(ev.offers || [])[0] || {};
  const img = [].concat(ev.image || [])[0];
  const out = {
    url, host, kind,
    title: decode(ev.name || meta(html, "og:title") || html.match(/<title[^>]*>([^<]*)/i)?.[1] || ""),
    description: decode(typeof ev.description === "string" ? ev.description : meta(html, "og:description") || meta(html, "description")).slice(0, 400),
    image: (typeof img === "string" ? img : img?.url) || meta(html, "og:image") || meta(html, "twitter:image") || "",
    start: ev.startDate ? Date.parse(ev.startDate) || null : null,
    end: ev.endDate ? Date.parse(ev.endDate) || null : null,
    venue: decode(loc.name || ""),
    address: decode(addr || ""),
    lat: +loc.geo?.latitude || null,
    lng: +loc.geo?.longitude || null,
    price: money(offer.lowPrice ?? offer.price, offer.priceCurrency),
  };
  if (out.image && !/^https?:/.test(out.image)) { try { out.image = new URL(out.image, url).href; } catch { out.image = ""; } }
  if (!out.title && !out.image) throw new Error("Couldn't read anything from that link. You can still fill it in yourself.");
  return out;
}

const cache = new Map(); // 5-minute cache so we stay well inside the free rate limit
async function events(q) {
  if (!TM_KEY) return { configured: false, events: [] };
  const lat = (+q.get("lat")).toFixed(2), lng = (+q.get("lng")).toFixed(2);
  const radius = Math.min(50, Math.max(1, +q.get("radius") || 15));
  const key = `${lat},${lng},${radius}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 5 * 60e3) return hit.data;

  const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
  const u = new URL("https://app.ticketmaster.com/discovery/v2/events.json");
  u.searchParams.set("apikey", TM_KEY);
  u.searchParams.set("latlong", `${lat},${lng}`);
  u.searchParams.set("radius", radius);
  u.searchParams.set("unit", "km");
  u.searchParams.set("size", "200");
  u.searchParams.set("sort", "date,asc");
  u.searchParams.set("startDateTime", iso(new Date(Date.now() - 4 * 3600e3)));
  u.searchParams.set("endDateTime", iso(new Date(Date.now() + 7 * 24 * 3600e3)));
  const raw = [];
  for (let page = 0; page < 5; page++) {
    u.searchParams.set("page", page);
    const r = await fetch(u);
    if (!r.ok) { if (page) break; throw new Error(`Ticketmaster ${r.status}`); }
    const j = await r.json();
    raw.push(...(j._embedded?.events || []));
    if (page + 1 >= (j.page?.totalPages || 0)) break;
  }
  const seen = new Set();
  const list = raw.map(toPopUp).filter((e) => e && !seen.has(e.title + e.venue + e.start) && seen.add(e.title + e.venue + e.start));
  const data = { configured: true, events: list };
  cache.set(key, { t: Date.now(), data });
  return data;
}


// ── email alerts (orders, drops, pop-ups) ──
// Sends only to the signed-in person's own address: the Supabase session is checked here, so this
// can't be used to email anyone else. Needs RESEND_API_KEY, SUPABASE_URL and SUPABASE_ANON_KEY (SETUP.md, section 4).
const mailLog = new Map(); // user id -> send times, at most 20 an hour
const htmlEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body; // Vercel parses it already
  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 8000) break; }
  try { return JSON.parse(raw || "{}"); } catch (_) { return {}; }
}
async function notifyEmail(req, res) {
  const key = process.env.RESEND_API_KEY, sbUrl = (process.env.SUPABASE_URL || "").replace(/\/$/, ""), anon = process.env.SUPABASE_ANON_KEY;
  if (req.method !== "POST") return json(res, 405, { error: "POST only" });
  if (!key || !sbUrl || !anon) return json(res, 200, { sent: false, configured: false });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return json(res, 401, { error: "Sign in first" });
  const who = await fetch(sbUrl + "/auth/v1/user", { headers: { apikey: anon, Authorization: "Bearer " + token } });
  if (!who.ok) return json(res, 401, { error: "Sign-in expired" });
  const user = await who.json();
  if (!user.email) return json(res, 400, { error: "No email on this account" });
  const now = Date.now(), sent = (mailLog.get(user.id) || []).filter((t) => now - t < 3600e3);
  if (sent.length >= 20) return json(res, 429, { error: "Too many emails this hour" });
  const body = await readJson(req);
  const title = String(body.title || "Pop Up").slice(0, 120), text = String(body.text || "").slice(0, 800);
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || "Pop Up <onboarding@resend.dev>",
      to: [user.email], subject: title,
      html: `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#141414"><h2 style="margin:0 0 8px">${htmlEsc(title)}</h2><p style="margin:0 0 16px">${htmlEsc(text)}</p><p style="color:#8a8781;font-size:13px">You get these because email alerts are on in Pop Up. Turn them off in the app under Notifications.</p></div>`,
    }),
  });
  if (!r.ok) return json(res, 502, { error: "Email service refused: " + r.status });
  sent.push(now); mailLog.set(user.id, sent);
  return json(res, 200, { sent: true });
}

// ── routes: returns true when it handled the request ──
async function handle(req, res) {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;

  if (p === "/api/events") {
    try { return json(res, 200, await events(url.searchParams)), true; }
    catch (err) { return json(res, 502, { configured: true, events: [], error: err.message }), true; }
  }
  if (p === "/api/lagos") {
    // collected Lagos events; Vercel keeps the answer for a day and refreshes it in the background
    try { const d = await require("./_collect").collect(); // a thin run (a source rate-limited or down) is kept 6 hours only, so a full one replaces it soon
      const full = d.events.length && !d.stats?.eventbriteLimited && typeof d.stats?.eventbrite === "number" && d.stats.eventbrite >= 30;
      return json(res, 200, d, { "Cache-Control": full ? "public, s-maxage=259200, stale-while-revalidate=259200" : d.events.length ? "public, s-maxage=21600" : "no-store" }), true; }
    catch (err) { return json(res, 200, { configured: true, events: [], error: "collect" }, { "Cache-Control": "no-store" }), true; }
  }
  if (p === "/api/notify") {
    try { return await notifyEmail(req, res), true; }
    catch (err) { return json(res, 502, { error: "Couldn't send the email" }), true; }
  }
  if (p === "/api/config") return json(res, 200, { snap: snapOn() }, { "Cache-Control": "no-store" }), true;
  if (p === "/api/preview") {
    try { return json(res, 200, await preview(url.searchParams.get("url") || "")), true; }
    catch (err) { return json(res, 200, { error: err.message || "Couldn't read that link" }), true; }
  }
  if (p === "/auth/snap/start") {
    if (!snapOn()) return redirect(res, "/?snap_error=" + encodeURIComponent("Snapchat sign-in isn't set up yet")), true;
    return snapStart(req, res), true;
  }
  if (p === "/auth/snap/callback") {
    const clear = cookie(req, "snap_pkce", "", "/auth/snap", 0);
    try {
      const profile = await snapFinish(req, url);
      return redirect(res, "/?snap=1", [clear, cookie(req, "snap_profile", sign({ profile }), "/api/snap", 120)]), true;
    } catch (err) { return redirect(res, "/?snap_error=" + encodeURIComponent(err.message), [clear]), true; }
  }
  if (p === "/api/snap/profile") {
    const v = unsign(cookies(req).snap_profile);
    return json(res, v ? 200 : 404, v ? v.profile : { error: "expired" }, { "Cache-Control": "no-store", "Set-Cookie": cookie(req, "snap_profile", "", "/api/snap", 0) }), true;
  }
  return false;
}

module.exports = { handle, snapOn, toPopUp, preview, privateIp, TM_KEY };
