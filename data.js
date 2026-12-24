// Pop Up — data sources
//   • Real events: Ticketmaster, through /api/events on our own server (key stays private)
//   • Shared posts, sign-in, "I'm going", photos: Supabase (keys in config.js)
// Everything here is optional: with nothing configured the app runs on sample events.
const PopData = (() => {
  const cfg = window.POPUP_CONFIG || {};
  const sb = cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase
    ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
    : null;
  let user = null;
  const FALLBACK_IMG = "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=800&q=70";

  async function init(onChange) {
    if (!sb) return;
    const { data } = await sb.auth.getSession();
    user = data.session?.user || null;
    sb.auth.onAuthStateChange((_ev, session) => {
      const was = user?.id;
      user = session?.user || null;
      if (was !== user?.id) onChange("auth");
    });
    let t;
    const ping = () => { clearTimeout(t); t = setTimeout(() => onChange("data"), 400); };
    let t2;
    const fxPing = () => { clearTimeout(t2); t2 = setTimeout(() => onChange("fx"), 400); };
    sb.channel("popup-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "events" }, ping)
      .on("postgres_changes", { event: "*", schema: "public", table: "going" }, ping)
      .on("postgres_changes", { event: "*", schema: "public", table: "brands" }, fxPing)
      .on("postgres_changes", { event: "*", schema: "public", table: "items" }, fxPing)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, fxPing)
      .subscribe();
  }

  // ── Ticketmaster (via server.js) ──
  const getJSON = (u) => fetch(u).then((r) => (r.ok ? r.json() : { configured: false, events: [] })).catch(() => ({ configured: false, events: [] }));
  // events the server couldn't place: look the address up from the phone (Photon, OpenStreetMap search), remembered
  const GEO = "popup:geo2"; // v2: older guesses (before name checking) are dropped
  let placing = false, placedOnce = false; // one background pass per visit
  const geoMemo = () => { try { return JSON.parse(localStorage.getItem(GEO)) || {}; } catch (_) { return {}; } };
  const spot = (e, p) => { const h = [...e.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); e.lat = p[0] + ((h & 255) / 255 - 0.5) * 0.002; e.lng = p[1] + (((h >> 8) & 255) / 255 - 0.5) * 0.002; };
  // already looked up before: place straight away from memory
  function placeKnown(list) { const m = geoMemo(); for (const e of list) if (e.lat == null && e.where) { const q = e.where.map((w) => (w.includes("Lagos") ? w : w + ", Lagos")).find((w) => m[w]); if (q) spot(e, m[q]); } }
  // only trust a match whose name really is the venue (free finders guess otherwise, e.g. "Zuma" → city centre)
  const words = (t) => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !/^(lagos|nigeria|the|and|club|night|restaurant|lounge|place|centre|center|house|hotel|bar)$/.test(w));
  const sameName = (want, got) => { const a = words(want), b = new Set(words(got)); if (!a.length || !b.size) return false; return a.filter((w) => b.has(w)).length / a.length >= 0.6; };
  async function placeOnPhone(list) {
    const memo = geoMemo();
    const todo = list.filter((e) => e.lat == null && e.where?.length);
    const save = () => { try { localStorage.setItem(GEO, JSON.stringify(memo)); } catch (_) {} };
    // Photon first, then OpenStreetMap's geocoder (one lookup a second); answers remembered on this phone
    const find = async (q) => {
      if (q in memo) return memo[q];
      try { // Photon matches venue names best
        const r = await fetch("https://photon.komoot.io/api/?" + new URLSearchParams({ q, limit: "1", bbox: "2.70,6.35,4.10,6.75", lang: "en" }), { signal: AbortSignal.timeout(5000) });
        const f = r.ok ? (await r.json()).features?.[0] : null;
        if (f && sameName(q, f.properties?.name)) return (memo[q] = [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 1100));
      try {
        const r = await fetch("https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "json", limit: "1", countrycodes: "ng", viewbox: "2.70,6.75,4.10,6.35", bounded: "1" }), { signal: AbortSignal.timeout(6000) });
        const j = r.ok ? await r.json() : null;
        if (!j) return undefined;
        return (memo[q] = j[0] && sameName(q, j[0].name || j[0].display_name.split(",")[0]) ? [+j[0].lat, +j[0].lon] : null);
      } catch (_) { return undefined; }
    };
    let n = 0;
    for (const e of todo) {
      let p = null; for (const q of e.where) { p = await find(q.includes("Lagos") ? q : q + ", Lagos"); if (p) break; }
      if (p) spot(e, p);
      if (++n % 6 === 0) { save(); window.dispatchEvent(new Event("popup:placed")); }
    }
    save();
  }
  async function realEvents(place) {
    // Ticketmaster near the place + everything the collection bot found across Lagos
    const [tm, lagos] = await Promise.all([getJSON(`/api/events?lat=${place.lat}&lng=${place.lng}&radius=15`), getJSON("/api/lagos?r=15")]);
    // place the rest in the background; the app reloads its list once they have spots on the map
    if (!placing && !placedOnce && (lagos.events || []).some((e) => e.lat == null && e.where?.length)) {
      placing = placedOnce = true; placeKnown(lagos.events); placeOnPhone(lagos.events).finally(() => { placing = false; window.dispatchEvent(new Event("popup:placed")); });
    } else placeKnown(lagos.events || []);
    // events with no map spot yet are all in Lagos (the Google sweep covers Lagos), so only show them around Lagos
    const inLagos = Math.abs(place.lat - 6.455) < 0.6 && Math.abs(place.lng - 3.41) < 0.8;
    const near = (e) => e.lat == null ? inLagos : Math.abs(e.lat - place.lat) < 0.6 && Math.abs(e.lng - place.lng) < 0.8;
    const events = [...(tm.events || []), ...(lagos.events || []).filter(near)].map((e) => ({ ...e, image: e.image || FALLBACK_IMG }));
    return { configured: !!(tm.configured || lagos.configured), events, error: tm.error };
  }

  // ── Supabase: shared posts ──
  const toEvent = (r) => ({
    id: r.id, source: "popup", title: r.title, category: r.category, venue: r.venue,
    lat: r.lat, lng: r.lng, start: Date.parse(r.starts_at), hours: +r.hours, price: r.price,
    description: r.description, image: r.image_url || FALLBACK_IMG, links: r.links || {}, deal: r.deal || "", promo: r.promo || "",
    host: r.profiles?.name || "Someone", hostSeed: r.profiles?.avatar_seed || r.user_id, hostStyle: r.profiles?.avatar_style || "avataaars",
    userId: r.user_id, mine: !!user && r.user_id === user.id,
  });
  async function sharedEvents(place) {
    if (!sb) return null;
    const now = Date.now(), all = [];
    for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("events")
      .select("*, profiles(name, avatar_seed, avatar_style)")
      .gte("starts_at", new Date(now - 72 * 3600e3).toISOString())
      .lte("starts_at", new Date(now + 7 * 24 * 3600e3).toISOString())
      .gte("lat", place.lat - 0.3).lte("lat", place.lat + 0.3)
      .gte("lng", place.lng - 0.5).lte("lng", place.lng + 0.5)
      .order("starts_at").range(from, from + 999);
    if (error) { console.warn("Supabase events:", error.message); break; }
    all.push(...data);
    if (data.length < 1000) break;
    }
    return all.map(toEvent);
  }
  async function myPosts() {
    if (!sb || !user) return [];
    const { data } = await sb.from("events").select("*, profiles(name, avatar_seed, avatar_style)").eq("user_id", user.id).order("starts_at", { ascending: false });
    return (data || []).map(toEvent);
  }

  // ── going ──
  async function going(ids) {
    if (!sb || !ids.length) return {};
    const out = {};
    for (let i = 0; i < ids.length; i += 150) {
      const { data } = await sb.from("going").select("event_id, user_id, profiles(name, avatar_seed, avatar_style)").in("event_id", ids.slice(i, i + 150));
      for (const g of data || []) (out[g.event_id] ||= []).push({ userId: g.user_id, name: g.profiles?.name, seed: g.profiles?.avatar_seed || g.user_id, style: g.profiles?.avatar_style || "avataaars" });
    }
    return out;
  }
  async function setGoing(eventId, on) {
    if (!sb || !user) throw new Error("signin");
    const q = on ? sb.from("going").insert({ event_id: eventId }) : sb.from("going").delete().eq("event_id", eventId).eq("user_id", user.id);
    const { error } = await q;
    if (error && !/duplicate/i.test(error.message)) throw error;
  }

  // ── auth + profile ──
  async function signIn(email) {
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
    if (error) throw error;
  }
  async function signOut() { await sb.auth.signOut(); }
  // "Continue with Google": turn on the Google provider in Supabase first (SETUP.md, section 2b)
  async function signInWithGoogle() {
    if (!sb) throw new Error("Google sign-in turns on once Supabase is set up");
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin } });
    if (error) throw error;
  }
  async function token() { if (!sb) return null; const { data } = await sb.auth.getSession(); return data.session?.access_token || null; }
  async function loadProfile() {
    if (!sb || !user) return null;
    const { data } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
    return data;
  }
  async function saveProfile(me) {
    if (!sb || !user) return;
    await sb.from("profiles").upsert({ id: user.id, name: me.name.slice(0, 24) || "Someone", avatar_seed: me.seed, avatar_style: me.style, updated_at: new Date().toISOString() });
  }

  // ── posting ──
  async function createPost(p, imageDataUrl) {
    if (!sb || !user) throw new Error("signin");
    let image_url = null;
    if (imageDataUrl && /^https?:/.test(imageDataUrl)) image_url = imageDataUrl; // image taken from a pasted link
    else if (imageDataUrl) {
      const blob = await (await fetch(imageDataUrl)).blob();
      const path = `${user.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from("event-images").upload(path, blob, { contentType: "image/jpeg" });
      if (error) throw error;
      image_url = sb.storage.from("event-images").getPublicUrl(path).data.publicUrl;
    }
    const { data, error } = await sb.from("events").insert({
      title: p.title, category: p.category, venue: p.venue, lat: p.lat, lng: p.lng,
      starts_at: new Date(p.start).toISOString(), hours: p.hours, price: p.price,
      description: p.description, image_url, links: p.links, deal: p.deal || "", promo: p.promo || "",
    }).select("*, profiles(name, avatar_seed, avatar_style)").single();
    if (error) throw error;
    return toEvent(data);
  }
  async function deletePost(id) {
    if (!sb || !user) return;
    await sb.from("events").delete().eq("id", id).eq("user_id", user.id);
  }

  // ── Fashion: brands, 3D pieces, follows, orders (tables in supabase/schema.sql) ──
  const toBrand = (r) => ({ id: r.id, name: r.name, tagline: r.tagline, area: r.area, color: r.color, logo: r.logo_url || "",
    ownerId: r.owner_id, mine: !!user && r.owner_id === user.id, shared: true });
  const toItem = (r) => ({ id: r.id, brandId: r.brand_id, name: r.name, slot: r.slot, style: r.style, color: r.color, accent: r.accent,
    pattern: r.pattern, print: r.print, printImg: r.print_url || "", printMode: r.print_mode, glb: r.model_url || "", price: r.price,
    sizes: r.sizes || [], description: r.description, dropAt: r.drop_at ? Date.parse(r.drop_at) : 0, created: Date.parse(r.created_at),
    ownerId: r.owner_id, shared: true });
  const toOrder = (r) => ({ id: r.code ? "PU-" + r.code : r.id, rowId: r.id, itemId: r.item_id, brandId: r.brand_id, name: r.item_name, size: r.size,
    total: r.total, delivery: r.delivery, address: r.address, phone: r.phone, status: r.status, at: Date.parse(r.created_at),
    buyerId: r.buyer_id, mine: !!user && r.buyer_id === user.id, shared: true });
  async function fxCatalog() {
    if (!sb) return null;
    const [b, i] = await Promise.all([
      sb.from("brands").select("*").order("created_at", { ascending: false }).limit(500),
      sb.from("items").select("*").order("created_at", { ascending: false }).limit(2000),
    ]);
    if (b.error || i.error) { console.warn("Supabase fashion:", (b.error || i.error).message); return null; }
    return { brands: b.data.map(toBrand), items: i.data.map(toItem) };
  }
  // logos, artwork and .glb files go to the brand-files bucket, in the uploader's own folder
  async function uploadFile(dataUrl, ext, type) {
    if (!dataUrl || /^https?:/.test(dataUrl)) return dataUrl || null; // already uploaded
    const blob = await (await fetch(dataUrl)).blob();
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from("brand-files").upload(path, blob, { contentType: type });
    if (error) throw error;
    return sb.storage.from("brand-files").getPublicUrl(path).data.publicUrl;
  }
  async function saveBrand(b) {
    if (!sb || !user) throw new Error("signin");
    const row = { name: b.name, tagline: b.tagline || "", area: b.area || "", color: b.color, logo_url: await uploadFile(b.logo, "png", "image/png") };
    const q = b.shared ? sb.from("brands").update(row).eq("id", b.id) : sb.from("brands").upsert({ ...row, owner_id: user.id }, { onConflict: "owner_id" });
    const { data, error } = await q.select().single();
    if (error) throw error;
    return toBrand(data);
  }
  async function saveItem(it) {
    if (!sb || !user) throw new Error("signin");
    const { data, error } = await sb.from("items").insert({
      brand_id: it.brandId, name: it.name, slot: it.slot, style: it.style, color: it.color, accent: it.accent, pattern: it.pattern,
      print: it.print || "", print_mode: it.printMode || "chest", price: it.price, sizes: it.sizes, description: it.description || "",
      print_url: await uploadFile(it.printImg, "png", "image/png"),
      model_url: await uploadFile(it.glb, "glb", "model/gltf-binary"),
      drop_at: it.dropAt ? new Date(it.dropAt).toISOString() : null,
    }).select().single();
    if (error) throw error;
    return toItem(data);
  }
  async function deleteItem(id) {
    if (!sb || !user) return;
    const { error } = await sb.from("items").delete().eq("id", id).eq("owner_id", user.id);
    if (error) throw error;
  }
  async function myFollows() {
    if (!sb || !user) return null;
    const { data } = await sb.from("follows").select("brand_id").eq("user_id", user.id);
    return (data || []).map((f) => f.brand_id);
  }
  async function setFollow(brandId, on) {
    if (!sb || !user) return;
    const { error } = on ? await sb.from("follows").insert({ brand_id: brandId }) : await sb.from("follows").delete().eq("brand_id", brandId).eq("user_id", user.id);
    if (error && !/duplicate/i.test(error.message)) throw error;
  }
  async function followerCount(brandId) {
    if (!sb || !user) return null;
    const { count } = await sb.from("follows").select("*", { count: "exact", head: true }).eq("brand_id", brandId);
    return count;
  }
  async function placeOrder(o) {
    if (!sb || !user) throw new Error("signin");
    const { data, error } = await sb.from("orders").insert({
      item_id: o.itemId, brand_id: o.brandId, item_name: o.name.slice(0, 40), size: o.size, total: o.total,
      delivery: o.delivery, address: o.address || "", phone: o.phone || "",
    }).select().single();
    if (error) throw error;
    return toOrder(data);
  }
  // orders you bought, plus orders for your brand (the database rules decide which you can see)
  async function fxOrders() {
    if (!sb || !user) return [];
    const { data, error } = await sb.from("orders").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) { console.warn("Supabase orders:", error.message); return []; }
    return data.map(toOrder);
  }
  async function setOrderStatus(rowId, status) {
    if (!sb || !user) return;
    const { error } = await sb.from("orders").update({ status }).eq("id", rowId);
    if (error) throw error;
  }

  return {
    get shared() { return !!sb; },
    get user() { return user; },
    init, realEvents, sharedEvents, myPosts, going, setGoing,
    signIn, signOut, signInWithGoogle, token, loadProfile, saveProfile, createPost, deletePost,
    fxCatalog, saveBrand, saveItem, deleteItem, myFollows, setFollow, followerCount, placeOrder, fxOrders, setOrderStatus,
  };
})();
