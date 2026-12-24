// Pop Up — a playful map of things happening near you
(() => {
  const HOUR = 3600e3;
  const LOADED_AT = Date.now();
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const phone = $("#phone");
  phone.addEventListener("scroll", () => { phone.scrollTop = 0; phone.scrollLeft = 0; }); // focus can scroll the frame

  // ───────── storage ─────────
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem("popup:" + k)) ?? d; } catch { return d; } },
    set: (k, v) => localStorage.setItem("popup:" + k, JSON.stringify(v)),
  };
  let place = store.get("place", null);              // { name, sub, lat, lng }
  let saved = new Set(store.get("saved", []));
  let wantSnaps = store.get("wantSnaps", {});   // id -> small copy, so past saves still show
  let been = store.get("been", []);             // [{ id, title, image, category, venue, lat, lng, at }]
  const snap = (e) => ({ id: e.id, title: e.title, image: e.image, category: e.category, venue: e.venue, lat: e.lat, lng: e.lng, start: e.start });
  let posts = store.get("posts", []);
  const postDB = (mode, fn) => new Promise((ok, fail) => {
    const req = indexedDB.open("popup", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => { const tx = req.result.transaction("kv", mode), r = fn(tx.objectStore("kv")); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => fail(tx.error); };
    req.onerror = () => fail(req.error);
  });
  const savePosts = (list) => postDB("readwrite", (s) => s.put(list, "posts")).then(() => localStorage.removeItem("popup:posts"));
  let me = store.get("me", null) || { name: "You", seed: "popup-" + Math.random().toString(36).slice(2, 7), style: "sand" };
  store.set("me", me);

  // ───────── people: initials on a soft colour (no cartoon avatars) ─────────
  const TONES = { sand: "#E9D8BE", sage: "#CFE0C3", clay: "#F1C9B5", sky: "#C9DDF0", plum: "#E2CDE6", ink: "#2A2A2A" };
  const toneOf = (t, name = "") => TONES[t] || Object.values(TONES)[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % 5];
  const initials = (name = "?") => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  // People are shown as initials. Your own Bitmoji (from "Continue with Snapchat") is shown only to you:
  // Snap's rules don't allow showing one person's Bitmoji to others.
  delete me.look;
  const face = (name, _seed, cls = "", extra = "") =>
    `<span class="pp ${cls}" style="background:${toneOf(null, name)};${extra}" title="${esc(name)}">${esc(initials(name))}</span>`;
  delete me.avatar;
  const meFace = (cls = "") => me.photo
    ? `<img class="pp photo ${cls}" src="${esc(me.photo)}" alt="Your photo">`
    : `<span class="pp ${cls}" style="background:${toneOf(null, me.name)}">${esc(initials(me.name))}</span>`;
  const CROWD = ["Tolu", "Kemi", "Ade", "Chidi", "Ife", "Musa", "Ngozi", "Seyi", "Amaka", "Dami"];
  const CAT_ICON = { party: "sparkles", music: "music", dayparty: "sun", food: "utensils", beach: "waves", comedy: "mic", art: "palette", markets: "bag", active: "activity", film: "film" };

  // ───────── events ─────────
  // live data from Ticketmaster + Supabase (see data.js); samples only when neither is set up
  const live = { real: [], shared: null, going: {}, realOn: false, loading: false, error: "" };
  let cache = null;
  function allEvents() {
    if (!place) return [];
    if (cache) return cache;
    const k = Math.cos((place.lat * Math.PI) / 180);
    const Q = 15 * 60e3;
    const useSamples = !live.realOn && !PopData.shared;
    const far = distKm(place, HOME_CITY) > 60;
    const dLat = far ? place.lat - HOME_CITY.lat : 0, dLng = far ? place.lng - HOME_CITY.lng : 0;
    const samples = !useSamples ? [] : SAMPLE_EVENTS.map((e) => {
      const start = Math.round((LOADED_AT + e.startsIn * HOUR) / Q) * Q;
      return { ...e, sample: true, lat: e.lat + dLat, lng: e.lng + dLng, start, hostStyle: null };
    });
    const mine = PopData.shared ? (live.shared || []) : posts.map((p) => ({ ...p, mine: true }));
    const list = [...mine, ...live.real, ...samples]
      .map((e) => ({ ...e, end: e.start + (e.hours || 3) * HOUR }))
      .filter((e) => e.end > Date.now());
    // spread out events that share the exact same spot (e.g. several shows at one venue)
    const spots = {};
    for (const e of list) {
      if (e.lat == null) continue;
      const key = e.lat.toFixed(5) + "," + e.lng.toFixed(5);
      const n = (spots[key] = (spots[key] || 0) + 1) - 1;
      if (n) { const a = n * 2.4, r = 0.00035 * Math.sqrt(n); e.lat += r * Math.sin(a); e.lng += (r * Math.cos(a)) / k; }
    }
    return (cache = list);
  }
  const invalidate = () => { cache = null; };

  async function loadLive() {
    if (!place) return;
    live.loading = true; if (state.view === "home") renderHome();
    const [real, shared] = await Promise.all([PopData.realEvents(place), PopData.sharedEvents(place).catch(() => [])]);
    live.real = real.events; live.realOn = real.configured; live.error = real.error || "";
    live.shared = shared;
    live.going = await PopData.going([...(shared || []), ...real.events].map((e) => e.id)).catch(() => ({}));
    live.loading = false;
    invalidate();
    if (state.view === "event" && state.activeId) { renderPins(visible()); openEvent(state.activeId, { keepCamera: true }); }
    else refresh(false);
  }
  function distKm(a, b) {
    const R = 6371, t = Math.PI / 180;
    const x = (b.lng - a.lng) * t * Math.cos(((a.lat + b.lat) / 2) * t), y = (b.lat - a.lat) * t;
    return Math.sqrt(x * x + y * y) * R;
  }
  const byId = (id) => allEvents().find((e) => e.id === id);
  const hasSpot = (e) => e.lat != null && e.lng != null;
  // directions by venue name when an event has no exact spot yet
  const mapsTo = (e) => hasSpot(e) && !e.approx ? `${e.lat},${e.lng}` : encodeURIComponent([e.venue, "Lagos"].join(", "));
  const isLive = (e) => e.start <= Date.now() && Date.now() < e.end;

  const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(":00", "").toLowerCase();
  const fmtDay = (ms) => {
    const a = new Date(ms).setHours(0, 0, 0, 0), b = new Date().setHours(0, 0, 0, 0);
    const d = Math.round((a - b) / (24 * HOUR));
    return d === 0 ? "Today" : d === 1 ? "Tomorrow" : new Date(ms).toLocaleDateString([], { weekday: "long" });
  };
  function whenText(e) {
    if (isLive(e)) return `Happening now · until ${fmtTime(e.end)}`;
    const mins = Math.round((e.start - Date.now()) / 60e3);
    if (mins < 60) return `Starts in ${mins} min`;
    return `${fmtDay(e.start)} · ${fmtTime(e.start)}`;
  }

  const state = { when: "now", cat: "all", view: "home", activeId: null, snap: "peek", q: "" };
  // time filter: "now" (on or starting within 3h), "week" (next 7 days) or one calendar day "d<ms of midnight>"
  const dayStart = (offset) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return d.getTime(); };
  const onDay = (e, t0) => e.start < t0 + 24 * HOUR && (e.end || e.start + HOUR) > t0;
  function inWindow(e) {
    const ahead = e.start - Date.now();
    if (state.when === "now") return ahead <= 3 * HOUR;
    if (state.when.startsWith("d")) return onDay(e, +state.when.slice(1));
    return ahead <= 7 * 24 * HOUR;
  }
  const norm = (t) => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const matches = (e, q) => q.split(/\s+/).every((w) => norm([e.title, e.venue, e.host, CATEGORIES[e.category], e.description, e.deal].join(" ")).includes(w));
  const visible = () => allEvents().filter((e) => state.q ? matches(e, norm(state.q.trim())) : inWindow(e) && (state.cat === "all" || e.category === state.cat))
    .sort((a, b) => (isLive(b) - isLive(a)) || a.start - b.start);

  // ───────── map ─────────
  const map = new maplibregl.Map({
    container: "map",
    style: "https://tiles.openfreemap.org/styles/liberty",
    center: place ? [place.lng, place.lat] : [HOME_CITY.lng, HOME_CITY.lat],
    zoom: place ? 1.6 : 3,
    pitch: 0,
    attributionControl: false,
  });

  // map credits (required by OpenStreetMap / OpenMapTiles / Esri): quiet text, no box or button
  const credits = document.createElement("a");
  credits.className = "credits"; credits.href = "https://www.openstreetmap.org/copyright"; credits.target = "_blank"; credits.rel = "noopener";
  credits.textContent = "© OpenStreetMap · OpenMapTiles · Esri, Maxar";
  document.getElementById("map").appendChild(credits);
  window.popupMap = map;
  requestAnimationFrame(() => moveDrop($("#nav"), $("#nav button.on"), false));

  const PALETTE = { land: "#FBF1DF", water: "#4FC3F7", park: "#8FDB7E", sand: "#FFE3A3", building: "#F6E6D3" };
  // taller buildings get cooler pastel tones, so the skyline pops
  const BUILDING_COLOR = ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 8],
    0, "#FFE7CF", 12, "#FFD6C9", 30, "#FFCFE0", 60, "#E4D6FF", 120, "#C7E3FF"];
  // "photo" = aerial imagery with 3D buildings on top; "colour" = the illustrated look
  const MAP_LOOK = "photo";
  function addAerial() {
    if (map.getSource("sat")) return;
    map.addSource("sat", {
      type: "raster", tileSize: 256, maxzoom: 19,
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    });
    const first = map.getStyle().layers.find((l) => l.type !== "background");
    map.addLayer({ id: "sat", type: "raster", source: "sat",
      paint: { "raster-saturation": 0.28, "raster-contrast": 0.12, "raster-brightness-min": 0.04, "raster-fade-duration": 250 } }, first && first.id);
  }
  function restylePhoto() {
    addAerial();
    for (const l of map.getStyle().layers) {
      const id = l.id, sl = l["source-layer"] || "";
      try {
        if (id === "sat" || id.startsWith("route") || id === "heat") continue;
        if (l.type === "fill" || l.type === "background") map.setLayoutProperty(id, "visibility", "none");
        else if (l.type === "fill-extrusion") {
          map.setPaintProperty(id, "fill-extrusion-color", ["interpolate", ["linear"], ["get", "render_height"], 0, "#F3E6D6", 25, "#EADCCB", 60, "#DCE4EE"]);
          map.setPaintProperty(id, "fill-extrusion-opacity", 0.78);
        }
        else if (l.type === "line" && sl === "transportation") {
          const major = /motorway|trunk|primary/.test(id);
          if (/casing|rail|transit|path|pier|ferry/.test(id) || !major) map.setLayoutProperty(id, "visibility", "none");
          else { map.setPaintProperty(id, "line-color", "#FFE7A3"); map.setPaintProperty(id, "line-opacity", 0.55); }
        }
        else if (l.type === "line") map.setLayoutProperty(id, "visibility", "none");
        else if (l.type === "symbol" && /poi|transit|aerialway|housenumber/.test(sl + id)) map.setLayoutProperty(id, "visibility", "none");
        else if (l.type === "symbol") {
          map.setPaintProperty(id, "text-color", "#FFFFFF");
          map.setPaintProperty(id, "text-halo-color", "rgba(10,20,30,.75)");
          map.setPaintProperty(id, "text-halo-width", 1.4);
          map.setPaintProperty(id, "icon-opacity", 0);
        }
      } catch (_) { /* layer without that property */ }
    }
  }

  function restyle() {
    if (MAP_LOOK === "photo") return restylePhoto();
    for (const l of map.getStyle().layers) {
      const id = l.id, sl = l["source-layer"] || "";
      try {
        if (l.type === "background") map.setPaintProperty(id, "background-color", PALETTE.land);
        else if (l.type === "fill" && sl === "water") { map.setPaintProperty(id, "fill-color", PALETTE.water); map.setPaintProperty(id, "fill-opacity", 1); }
        else if (l.type === "fill" && /sand|beach/.test(id)) map.setPaintProperty(id, "fill-color", PALETTE.sand);
        else if (l.type === "line" && sl === "waterway") map.setPaintProperty(id, "line-color", PALETTE.water);
        else if (l.type === "fill" && (sl === "park" || /park|grass|wood|forest|landcover|cemetery|pitch/.test(id))) { map.setPaintProperty(id, "fill-color", PALETTE.park); map.setPaintProperty(id, "fill-opacity", 0.9); }
        else if (l.type === "fill" && /residential|landuse/.test(id)) map.setPaintProperty(id, "fill-color", "#F7EAD6");
        else if (l.type === "fill" && sl === "building") map.setPaintProperty(id, "fill-color", PALETTE.building);
        else if (l.type === "fill-extrusion") { map.setPaintProperty(id, "fill-extrusion-color", BUILDING_COLOR); map.setPaintProperty(id, "fill-extrusion-opacity", 0.95); }
        else if (l.type === "line" && sl === "transportation" && !/rail|transit|ferry|path|pier/.test(id)) {
          const major = /motorway|trunk|primary/.test(id);
          map.setPaintProperty(id, "line-color", /casing/.test(id) ? (major ? "#F2C14E" : "#EADBC4") : (major ? "#FFE9A8" : "#FFFFFF"));
        }
        else if (l.type === "symbol" && /poi|transit|aerialway/.test(sl)) map.setLayoutProperty(id, "visibility", "none");
      } catch (_) { /* layer without that property */ }
    }
  }

  let mapReady = false;
  map.on("load", () => {
    restyle();
    try { map.setLight({ anchor: "viewport", color: "#FFF4E6", intensity: 0.32, position: [1.3, 210, 35] }); } catch (_) {}
    document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    map.addSource("events", { type: "geojson", data: geo([]) });
    map.addLayer({
      id: "heat", type: "heatmap", source: "events",
      paint: {
        "heatmap-weight": ["get", "w"],
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 30, 16, 90],
        "heatmap-intensity": 0.8,
        "heatmap-opacity": 0.35,
        "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(255,59,48,0)", 0.4, "rgba(255,120,90,.5)", 1, "rgba(255,59,48,.9)"],
      },
    });
    mapReady = true;
    if (place) intro();
  });

  function geo(evs) {
    return { type: "FeatureCollection", features: evs.filter(hasSpot).map((e) => ({ type: "Feature", properties: { w: isLive(e) ? 1 : 0.4 }, geometry: { type: "Point", coordinates: [e.lng, e.lat] } })) };
  }

  // Find a centre + zoom that fits every pin above the panel when the map is tilted.
  // (fitBounds assumes a flat map, so tilted views push the near pins off-screen.)
  function tiltedFrame(evs, pitch, bearing, pad) {
    evs = evs.filter(hasSpot); if (!evs.length) return null;
    const saved = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), padding: map.getPadding() };
    const W = phone.clientWidth, H = phone.clientHeight;
    const box = { l: 34, r: W - 34, t: 150, b: H - pad.bottom - 14 }; // t leaves room for the character above each pin
    const b = new maplibregl.LngLatBounds();
    evs.forEach((e) => b.extend([e.lng, e.lat]));
    let c = b.getCenter(), z = 15.5;
    for (let i = 0; i < 24; i++) {
      map.jumpTo({ center: c, zoom: z, pitch, bearing, padding: pad });
      const pts = evs.map((e) => map.project([e.lng, e.lat]));
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      // slide so the pins sit in the middle of the free area
      const mid = map.project(c);
      c = map.unproject([mid.x + ((x0 + x1) / 2 - (box.l + box.r) / 2), mid.y + ((y0 + y1) / 2 - (box.t + box.b) / 2)]);
      if (x1 - x0 <= box.r - box.l && y1 - y0 <= box.b - box.t) break;
      z -= 0.25;
    }
    map.jumpTo(saved);
    return { center: [c.lng, c.lat], zoom: Math.max(9, z) };
  }

  function intro() {
    if (state.view === "event") return; // don't yank the camera away from an open event
    renderPins([]);
    state.flying = true;
    // frame the events (not just the city centre) so pins land above the panel
    let center = [place.lng, place.lat], zoom = place.city ? 11.6 : 13.2;
    const near = visible().filter((e) => distKm(place, e) < (place.city ? 40 : 8));
    const pad = { top: 0, left: 0, right: 0, bottom: snapHeight("peek") };
    if (near.length) {
      // open close in, on the busiest cluster, so the aerial view shows rooftops not a blur
      const hub = near.reduce((best, e) => {
        const n = near.filter((o) => distKm(e, o) < 3).length;
        return n > best.n ? { e, n } : best;
      }, { e: near[0], n: 0 }).e;
      const group = near.filter((o) => distKm(hub, o) < 3.5);
      ({ center, zoom } = tiltedFrame(group, 55, -18, pad));
      if (zoom < 14.4) { // too spread out: zoom in on the middle of the group instead
        zoom = 14.4;
        center = [hub.lng, hub.lat];
      }
    }
    map.flyTo({ center, zoom, pitch: 55, bearing: -18, duration: 3800, curve: 1.5, essential: true, padding: pad });
    map.once("moveend", () => { state.flying = false; renderPins(visible()); placeMe(); });
  }

  // markers
  const markers = new Map();
  function renderPins(evs) {
    markers.forEach((m) => m.remove()); markers.clear();
    evs = evs.filter(hasSpot);
    evs.forEach((e, i) => {
      const el = document.createElement("div");
      el.className = "mk" + (e.approx ? " approx" : "") + (isLive(e) ? " live" : "") + (state.activeId === e.id ? " active" : "");
      el.style.setProperty("--d", `${i * 0.06}s`);
      el.style.setProperty("--b", `${(i % 5) * 0.35}s`);
      el.innerHTML = `<div class="mk-body"><div class="mk-float"><div class="mk-photo" style="background-image:url('${esc(e.image)}')"></div><span class="mk-cat">${icon(CAT_ICON[e.category] || "sparkles", 13)}</span><span class="mk-tip"></span></div><span class="mk-shadow"></span></div>`;
      el.addEventListener("click", (ev) => { ev.stopPropagation(); openEvent(e.id); });
      markers.set(e.id, new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([e.lng, e.lat]).addTo(map));
    });
    if (mapReady) map.getSource("events").setData(geo(evs));
  }
  function markActive() { markers.forEach((m, id) => m.getElement().classList.toggle("active", id === state.activeId)); }

  let meMarker = null, mePos = null;
  function placeMe() {
    const pos = mePos || (place && [place.lng, place.lat]);
    if (!pos) return;
    if (!meMarker) {
      const el = document.createElement("div"); el.className = "me";
      meMarker = new maplibregl.Marker({ element: el, anchor: "bottom" });
    }
    meMarker.getElement().innerHTML = me.photo
      ? `<span class="me-ring"></span><span class="me-pin"><img src="${esc(me.photo)}" alt=""></span>`
      : `<span class="me-ring"></span><span class="me-dot"></span>`;
    meMarker.getElement().classList.toggle("has-av", !!me.photo);
    meMarker.setLngLat(pos).addTo(map);
  }

  map.on("click", () => { if (state.view === "event") goHome("peek"); });

  let lastTouch = Date.now(), spinning = false;
  const touched = () => { lastTouch = Date.now(); };
  ["pointerdown", "wheel", "touchstart", "keydown"].forEach((t) => map.getCanvasContainer().addEventListener(t, touched, { passive: true }));
  map.on("movestart", () => { if (!spinning) touched(); });
  (function spin() {
    requestAnimationFrame(spin);
    if (!mapReady || !place || state.flying || state.view !== "home" || document.hidden) return;
    if (Date.now() - lastTouch < 7000 || map.isZooming() || map.isRotating()) return;
    spinning = true; map.setBearing(map.getBearing() + 0.035); spinning = false;
  })();

  // ───────── bottom sheet ─────────
  const sheet = $("#sheet"), sheetTop = $("#sheetTop"), header = $("#sheetHeader"), scroll = $("#sheetScroll");
  function snapHeight(s) {
    const H = phone.clientHeight;
    if (s === "full") return H;
    if (s === "half") return Math.round(H * 0.58);
    return Math.min(H * 0.5, sheetTop.offsetHeight + 84);
  }
  function setSnap(s) {
    state.snap = s;
    sheet.dataset.snap = s;
    sheet.style.transform = `translateY(${phone.clientHeight - snapHeight(s)}px)`;
    if (s !== "full") scroll.scrollTop = 0;
  }
  window.addEventListener("resize", () => setSnap(state.snap));

  // drag to peek / half / full
  (() => {
    let startY = 0, startT = 0, lastY = 0, lastT = 0, vel = 0, dragging = false, down = false, fromScroll = false;
    const curT = () => phone.clientHeight - snapHeight(state.snap);
    sheet.addEventListener("pointerdown", (e) => {
      fromScroll = scroll.contains(e.target);
      if (fromScroll && state.snap === "full" && scroll.scrollTop > 0) return;
      if (e.target.closest(".cats")) return;
      down = true; dragging = false;
      startY = lastY = e.clientY; startT = curT(); lastT = performance.now(); vel = 0;
    });
    sheet.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dy = e.clientY - startY;
      if (!dragging) {
        if (Math.abs(dy) < 8) return;
        if (fromScroll && state.snap === "full" && dy < 0) { down = false; return; } // let content scroll
        dragging = true; sheet.classList.add("dragging"); sheet.setPointerCapture(e.pointerId);
      }
      const now = performance.now();
      vel = (e.clientY - lastY) / Math.max(1, now - lastT); lastY = e.clientY; lastT = now;
      const t = Math.max(0, Math.min(phone.clientHeight - 120, startT + dy));
      sheet.style.transform = `translateY(${t}px)`;
    });
    const end = () => {
      if (!down) return; down = false;
      if (!dragging) return;
      sheet.classList.remove("dragging");
      const H = phone.clientHeight;
      const m = new DOMMatrix(getComputedStyle(sheet).transform);
      const vis = H - m.m42 - vel * 180; // fling
      const opts = ["peek", "half", "full"].map((s) => [s, Math.abs(snapHeight(s) - vis)]).sort((a, b) => a[1] - b[1]);
      setSnap(opts[0][0]);
      const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      sheet.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => sheet.removeEventListener("click", swallow, { capture: true }), 50);
    };
    sheet.addEventListener("pointerup", end);
    sheet.addEventListener("pointercancel", end);
  })();
  sheetTop.addEventListener("dblclick", () => setSnap(state.snap === "full" ? "half" : "full"));

  // ───────── views ─────────
  // ── Front page: the day's headline pick, then rows people check every day ──
  const isFree = (e) => /^\s*free/i.test(e.price || "");
  const dealOf = (e) => e.deal || "";
  function frontPage() {
    const all = allEvents(), now = Date.now();
    if (all.length < 4) return "";
    const today = dayStart(1), d = new Date().getDay(); // 0 Sun … 6 Sat
    const satStart = dayStart(((6 - d) + 7) % 7), wkStart = d === 0 ? dayStart(0) : satStart - 6 * HOUR, wkEnd = (d === 0 ? dayStart(1) : satStart + 2 * 24 * HOUR);
    const score = (e) => (dealOf(e) ? 3 : 0) + (e.links?.tickets ? 1 : 0) + Math.min(3, (e.going || 0) / 150) + (e.image && !/unsplash|FALLBACK/.test(e.image) ? 1 : 0);
    const soon = all.filter((e) => e.start < now + 3 * 24 * HOUR).sort((a, b) => score(b) - score(a) || a.start - b.start);
    const pick = soon[0];
    const rows = [
      ["Tonight", all.filter((e) => (e.start < today && e.end > now) && new Date(Math.max(e.start, now)).getHours() >= 16)],
      ["Deals", all.filter((e) => dealOf(e))],
      ["This weekend", all.filter((e) => e.start < wkEnd && e.end > wkStart && e.start >= wkStart - 12 * HOUR)],
      ["Free", all.filter(isFree)],
      ["Just added", all.filter((e) => e.source === "popup" || e.mine).slice(0, 12)],
    ].map(([t, l]) => [t, l.filter((e) => e !== pick).sort((a, b) => a.start - b.start).slice(0, 14)]).filter(([, l]) => l.length >= 2);
    const card = (e) => `<button class="pcard hl" data-id="${esc(e.id)}"><span class="pimg" style="background-image:url('${esc(e.image)}')">${dealOf(e) ? `<i class="deal-tag">${icon("tag", 12)}Deal</i>` : ""}</span><b>${esc(e.title)}</b><small>${isLive(e) ? "On now" : whenText(e)}</small></button>`;
    return (pick ? `<button class="pick" data-id="${esc(pick.id)}" style="background-image:linear-gradient(180deg,rgba(0,0,0,0) 35%,rgba(0,0,0,.72)),url('${esc(pick.image)}')">
        <span class="pick-k">Pick of the day</span><b>${esc(pick.title)}</b><small>${isLive(pick) ? "On now" : whenText(pick)} · ${esc(pick.venue)}</small></button>` : "")
      + rows.map(([t, l]) => `<div class="section-label">${t}</div><div class="prow-scroll">${l.map(card).join("")}</div>`).join("")
      + `<div class="section-label">Everything</div>`;
  }

  function itemHTML(e) {
    return `<button class="item" data-id="${e.id}">
      <div class="thumb" style="background-image:url('${esc(e.image)}')"></div>
      <div class="item-txt">
        <b>${esc(e.title)}</b>
        <small>${icon("pin", 14)}${esc(e.venue)}</small>
        <small class="${isLive(e) ? "when-live" : ""}">${icon("clock", 14)}${whenText(e)}</small>
      </div>
      ${icon("chevronRight", 18, "chev")}
    </button>`;
  }

  // ── liquid droplet: one bubble that slides, stretches and settles on the chosen option ──
  function moveDrop(container, target, animate = true) {
    if (!container || !target) return;
    let drop = container.querySelector(":scope > .drop");
    if (!drop) { drop = document.createElement("span"); drop.className = "drop"; container.prepend(drop); }
    const ix = Math.min(6, target.offsetWidth * .08), iy = 4; // sits a little inside the button: small, not a box
    const to = { x: target.offsetLeft + ix, w: target.offsetWidth - 2 * ix, y: target.offsetTop + iy, h: target.offsetHeight - 2 * iy };
    const from = drop._pos;
    const place = (p) => Object.assign(drop.style, { left: p.x + "px", width: p.w + "px", top: p.y + "px", height: p.h + "px" });
    if (from && from.x === to.x && from.w === to.w && from.y === to.y) return; // already there: let any glide finish
    drop.getAnimations?.().forEach((a) => a.cancel());
    if (animate && from && drop.animate && (from.x !== to.x || from.w !== to.w)) {
      const lo = Math.min(from.x, to.x), hi = Math.max(from.x + from.w, to.x + to.w), dir = to.x > from.x ? 1 : -1;
      drop.animate([
        { left: from.x + "px", width: from.w + "px", transform: "scale(1,1) skewX(0deg)" },
        { left: lo + "px", width: hi - lo + "px", transform: `scale(1,.7) skewX(${-8 * dir}deg)`, offset: 0.38 },
        { left: to.x + dir * 4 + "px", width: to.w + "px", transform: `scale(.94,1.12) skewX(${4 * dir}deg)`, offset: 0.7 },
        { left: to.x + "px", width: to.w + "px", transform: "scale(1,1) skewX(0deg)" },
      ], { duration: 560, easing: "cubic-bezier(.3,.7,.2,1)" });
    }
    place(to); drop._pos = to;
  }
  function pick(container, key) {
    const b = [...container.querySelectorAll("[data-k]")].find((x) => x.dataset.k === key);
    container.querySelectorAll("[data-k]").forEach((x) => x.classList.toggle("on", x === b));
    return b;
  }

  // day strip: Now, every day of the coming week with its date, then the whole week
  function daysHTML() {
    const evs = allEvents().filter((e) => state.cat === "all" || e.category === state.cat);
    const btn = (k, top, big, n) => `<button data-k="${k}" class="${state.when === k ? "on" : ""}"><small>${top}</small><b>${big}</b><i class="${n ? "" : "none"}">${n ? n : ""}</i></button>`;
    const out = [btn("now", "Right", "now", evs.filter((e) => e.start - Date.now() <= 3 * HOUR && (e.end || e.start + HOUR) > Date.now()).length)];
    for (let i = 0; i < 7; i++) {
      const t = dayStart(i), d = new Date(t);
      const top = i === 0 ? "Today" : i === 1 ? "Tmrw" : d.toLocaleDateString("en-GB", { weekday: "short" });
      out.push(btn("d" + t, top, d.getDate() + (d.getDate() === 1 || i === 0 ? " " + d.toLocaleDateString("en-GB", { month: "short" }) : ""), evs.filter((e) => onDay(e, t)).length));
    }
    out.push(btn("week", "All", "7 days", evs.filter((e) => e.start - Date.now() <= 7 * 24 * HOUR).length));
    return out.join("");
  }

  function renderHome(force) {
    state.view = "home";
    if (state.when.startsWith("d") && +state.when.slice(1) < dayStart(0)) state.when = "now";
    const cats = [["all", "All"], ...Object.entries(CATEGORIES)];
    const built = $("#seg") && header.dataset.place === (place?.name || "");
    if (!built || force) {
      header.dataset.place = place?.name || "";
      header.innerHTML = `
        <div class="row-head">
          <button class="place-btn" id="placeBtn">${icon("pin", 18)}<span>${esc(place ? place.name : "Choose a place")}</span>${icon("chevronDown", 16)}</button>
          <button class="icon-btn" id="locBtn" aria-label="Use my location">${icon("locate", 20)}</button>
          <button class="icon-btn" id="findBtn" aria-label="Search events">${icon("search", 20)}</button>
          <button class="icon-btn" id="rollBtn" aria-label="Surprise me">${icon("shuffle", 20)}</button>
        </div>
        <div class="find" id="findRow" ${state.q ? "" : "hidden"}>${icon("search", 18)}<input id="findIn" type="search" placeholder="Search events, venues, artists" value="${esc(state.q)}" autocomplete="off" enterkeyhint="search"><button class="link-btn quiet" id="findX">Cancel</button></div>
        <div class="days" id="seg">${daysHTML()}</div>
        <div class="cats" id="cats">${cats.map(([k, l]) => `<button class="cat ${state.cat === k ? "on" : ""}" data-k="${k}">${l}</button>`).join("")}</div>`;
      requestAnimationFrame(() => { moveDrop($("#seg"), $("#seg .on"), false); moveDrop($("#cats"), $("#cats .on"), false); });
      $("#placeBtn").onclick = () => openLocPage(true);
      $("#locBtn").onclick = useMyLocation;
      $("#rollBtn").onclick = surprise;
      const findIn = $("#findIn");
      $("#findBtn").onclick = () => { $("#findRow").hidden = false; setSnap("full"); findIn.focus(); };
      let findT; findIn.oninput = () => { clearTimeout(findT); findT = setTimeout(() => { state.q = findIn.value; refresh(!!state.q.trim()); }, 180); };
      findIn.onkeydown = (ev) => { if (ev.key === "Enter") findIn.blur(); };
      $("#findX").onclick = () => { state.q = ""; findIn.value = ""; $("#findRow").hidden = true; refresh(true); };
      $("#seg").onclick = (ev) => {
        const b = ev.target.closest("[data-k]"); if (!b || b.dataset.k === state.when) return;
        const sg = $("#seg"); sg.scrollTo({ left: b.offsetLeft - (sg.clientWidth - b.offsetWidth) / 2, behavior: "smooth" });
        state.when = b.dataset.k; refresh(true);
      };
      $("#cats").onclick = (ev) => {
        const b = ev.target.closest("[data-k]"); if (!b || b.dataset.k === state.cat) return;
        const c = $("#cats"); c.scrollTo({ left: b.offsetLeft - (c.clientWidth - b.offsetWidth) / 2, behavior: "smooth" });
        state.cat = b.dataset.k; refresh(true);
      };
    } else {
      // keep the header (so the droplet can glide) and just sync the selection
      const drop = $("#seg .drop"), x = $("#seg").scrollLeft;
      $("#seg").innerHTML = daysHTML(); if (drop) $("#seg").prepend(drop); $("#seg").scrollLeft = x;
      const s = pick($("#seg"), state.when), c = pick($("#cats"), state.cat);
      moveDrop($("#seg"), s); moveDrop($("#cats"), c);
    }

    const evs = visible();
    const happening = evs.filter(isLive), soon = evs.filter((e) => !isLive(e));
    const note = "";
    header.classList.toggle("searching", !!state.q.trim());
    if (state.q.trim()) {
      scroll.innerHTML = evs.length
        ? `<div class="section-label">${evs.length} result${evs.length === 1 ? "" : "s"}</div>${evs.map(itemHTML).join("")}`
        : `<div class="empty">${icon("search", 32)}Nothing matches "${esc(state.q.trim())}" yet.</div>`;
      return;
    }
    scroll.innerHTML = (state.cat === "all" ? frontPage() : "") + (!evs.length
      ? `<div class="empty">${icon("sparkles", 32)}${live.loading ? "Finding what's on…" : "Nothing here yet. Try another filter, or post something yourself."}</div>`
      : (happening.length ? `<div class="section-label">Happening now <span class="count">${happening.length}</span></div>${happening.map(itemHTML).join("")}` : "") +
        (soon.length ? `<div class="section-label">Coming up</div>${soon.map(itemHTML).join("")}` : "")) + note;
  }

  function refresh(fit) {
    if (state.view === "home") renderHome();
    if (state.view === "saved") renderSaved();
    const evs = visible(), pinned = evs.filter(hasSpot);
    if (!state.flying) renderPins(evs);
    if (fit && pinned.length && place) {
      const b = new maplibregl.LngLatBounds();
      pinned.forEach((e) => b.extend([e.lng, e.lat]));
      map.fitBounds(b, { padding: { top: 90, left: 50, right: 50, bottom: snapHeight(state.snap) + 30 }, maxZoom: 15.5, pitch: 50, duration: 1200 });
    }
    requestAnimationFrame(() => setSnap(state.snap));
  }

  function goHome(snap = "peek") {
    state.activeId = null; markActive(); clearRoute(); dropStep();
    renderHome(); setNav("map");
    requestAnimationFrame(() => setSnap(snap));
  }

  function linkRow(href, kind, title) {
    let host = "";
    try { host = new URL(href).hostname.replace(/^www\./, ""); } catch (_) { return ""; }
    const logo = kind === "instagram" ? `<div class="logo ig">${icon("instagram", 20)}</div>`
      : kind === "tiktok" ? `<div class="logo tt">${icon("tiktok", 18)}</div>`
      : `<div class="logo"><img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64" alt=""></div>`;
    return `<a class="link" href="${esc(href)}" target="_blank" rel="noopener">${logo}<div class="t"><b>${title}</b><small>${esc(host)}</small></div>${icon("external", 18)}</a>`;
  }

  // ── Getting there ──
  // Uber accepts the drop-off in its link. Bolt and inDrive don't offer that publicly, so their
  // rows open the app and put the venue address on the clipboard to paste in.
  // Android and iPhone open the installed app straight away (else its website / download page).
  // Neither Bolt nor inDrive accepts a destination in a link, so the address is copied to paste.
  const isAndroid = /Android/i.test(navigator.userAgent), isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  // iPhone: each company's own app link (opens the app when installed, else its download page)
  const openApp = (pkg, iosLink, web) => isAndroid ? `intent://#Intent;package=${pkg};S.browser_fallback_url=${encodeURIComponent(web)};end`
    : isIOS ? iosLink : web;
  const RIDES = {
    uber: { name: "Uber", domain: "uber.com", note: "Drop-off already filled in",
      href: (e) => "https://m.uber.com/ul/?" + new URLSearchParams(hasSpot(e) && !e.approx
        ? { action: "setPickup", pickup: "my_location", "dropoff[latitude]": e.lat, "dropoff[longitude]": e.lng, "dropoff[nickname]": e.venue || e.title }
        : { action: "setPickup", pickup: "my_location", "dropoff[formatted_address]": [e.venue, "Lagos"].join(", ") }) },
    bolt: { name: "Bolt", domain: "bolt.eu",
      // iPhone: Bolt's own booking link sets the drop-off (tested on a phone); falls back to the download page if Bolt isn't installed
      direct: (e) => isIOS && hasSpot(e) && !e.approx,
      note: (e) => isIOS && hasSpot(e) && !e.approx ? "Opens Bolt with the drop-off set" : "Opens Bolt, address copied to paste",
      href: (e) => isIOS && hasSpot(e) && !e.approx
        ? "taxify://action/bookaride?" + new URLSearchParams({ pickup: "my_location", dropoff_latitude: e.lat, dropoff_longitude: e.lng, dropoff_title: e.venue || e.title })
        : openApp("ee.mtakso.client", "https://bolt.onelink.me/UdR6/", "https://bolt.eu/en-ng/"),
      fallback: "https://bolt.onelink.me/UdR6/" },
    indrive: { name: "inDrive", domain: "indrive.com", note: "Opens inDrive, address copied to paste", href: () => openApp("sinet.startup.inDriver", "https://apps.apple.com/app/id780125801", "https://indrive.com/en-ng/") },
  };
  function rideRow(k, e) {
    const r = RIDES[k], direct = r.direct && r.direct(e), note = typeof r.note === "function" ? r.note(e) : r.note;
    const copy = k === "uber" || direct ? (direct ? ` data-fallback="${esc(r.fallback)}"` : "") : ` data-copy="${esc([e.venue, place?.name].filter(Boolean).join(", "))}"`;
    return `<a class="link" href="${esc(r.href(e))}" target="_blank" rel="noopener"${copy}>
      <div class="logo"><img src="https://www.google.com/s2/favicons?domain=${r.domain}&sz=64" alt=""></div>
      <div class="t"><b>${r.name}</b><small>${note}</small></div>${icon("external", 18)}</a>`;
  }
  const fmtDur = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60 ? (m % 60) + " min" : ""); };
  let routeReq = 0;
  async function myPos() {
    if (mePos) return mePos;
    const [lat, lng] = await getPosition();
    mePos = [lng, lat]; placeMe(); return mePos;
  }
  function clearRoute() {
    routeReq++; tripCache = { id: null, html: "" };
    if (map.getSource("route")) map.getSource("route").setData({ type: "FeatureCollection", features: [] });
  }
  let tripCache = { id: null, html: "" };
  const routeCache = new Map();
  async function showTrip(e, keep = false) {
    // data refreshes re-draw the event; keep the route we already have instead of refetching
    if (keep && tripCache.id === e.id) { const t = $("#trip"); if (t) t.innerHTML = tripCache.html; return; }
    const req = ++routeReq, box = () => (state.activeId === e.id && req === routeReq ? $("#trip") : null);
    let from;
    try { from = await myPos(); }
    catch (_) {
      const b = box(); if (b) b.innerHTML = `${icon("nav", 20)}<div class="t"><b>Turn on location to see your route</b></div><button class="link-btn" id="tripRetry">Try again</button>`;
      const r = $("#tripRetry"); if (r) r.onclick = () => showTrip(e);
      return;
    }
    // road route (cached per event); if the route server is slow or down, a straight dashed line instead,
    // so every event always shows how to get there
    let r = routeCache.get(e.id + "@" + from.join(","));
    if (!r) {
      const u = `https://router.project-osrm.org/route/v1/driving/${from[0]},${from[1]};${e.lng},${e.lat}?overview=full&geometries=geojson`;
      for (let tries = 0; tries < 2 && !r; tries++) {
        try { r = (await (await fetch(u, { signal: AbortSignal.timeout(7000) })).json()).routes?.[0]; } catch (_) {}
      }
      if (r) routeCache.set(e.id + "@" + from.join(","), r);
    }
    if (!box()) return;
    const straight = !r;
    const geom = r ? r.geometry : { type: "LineString", coordinates: [from, [e.lng, e.lat]] };
    if (r) {
      const km = r.distance / 1000;
      box().innerHTML = `${icon("nav", 20)}<div class="t"><b>${fmtDur(r.duration)} drive</b><small>${km < 10 ? km.toFixed(1) : Math.round(km)} km from you · times can run longer in traffic</small></div>`;
    } else {
      const km = distKm({ lat: from[1], lng: from[0] }, e);
      box().innerHTML = `${icon("nav", 20)}<div class="t"><b>About ${km < 10 ? km.toFixed(1) : Math.round(km)} km away</b><small>As the crow flies. Google Maps below has turn-by-turn directions.</small></div>`;
    }
    tripCache = { id: e.id, html: box().innerHTML };
    const data = { type: "Feature", geometry: geom, properties: {} };
    if (map.getSource("route")) map.getSource("route").setData(data);
    else {
      map.addSource("route", { type: "geojson", data });
      map.addLayer({ id: "route-casing", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 8, 16, 16], "line-opacity": .95, "line-blur": 1 } });
      map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#2D7CFF", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4.5, 16, 9] } });
    }
    map.setPaintProperty("route", "line-dasharray", straight ? [1.2, 1.6] : [1, 0]);
    map.setPaintProperty("route-casing", "line-opacity", straight ? 0 : .95);
    // let the fly-in to the venue finish, then pull back to show the whole trip above the panel
    await new Promise((res) => setTimeout(res, 1800));
    if (!box()) return;
    map.stop();
    const cs = geom.coordinates, step = Math.max(1, Math.floor(cs.length / 60));
    const pts = cs.filter((_, i) => i % step === 0).concat([cs[cs.length - 1], from]).map(([lng, lat]) => ({ lng, lat }));
    const pad = { top: 0, left: 0, right: 0, bottom: snapHeight("half") };
    const f = tiltedFrame(pts, 45, map.getBearing(), pad);
    map.easeTo({ center: f.center, zoom: Math.min(15.5, f.zoom), pitch: 45, padding: pad, duration: 1400, essential: true });
    setSnap("half");
  }

  // "I'm here": records the event in Been there. Only offered while it's on (or just ended)
  // and you're within ~400 m of the venue, so the lifestyle score can't be faked from the sofa.
  function hereButton(e) {
    const slot = $("#hereSlot"); if (!slot) return;
    const done = been.some((b) => b.id === e.id);
    const window = Date.now() >= e.start - HOUR && Date.now() <= (e.end || e.start + 3 * HOUR) + 6 * HOUR;
    if (done) { slot.innerHTML = `<div class="here done">${icon("check", 18)}You were here</div>`; return; }
    if (!window) return;
    slot.innerHTML = `<button class="btn ghost here-btn" id="hereBtn">${icon("pin", 20)}I'm here</button><div class="hint" id="hereMsg"></div>`;
    $("#hereBtn").onclick = async () => {
      const msg = $("#hereMsg"); msg.textContent = "Checking where you are…";
      try {
        mePos = null; const p = await myPos();
        const d = distKm({ lat: p[1], lng: p[0] }, e);
        if (d > 0.4) { msg.textContent = `You're about ${d < 10 ? d.toFixed(1) : Math.round(d)} km away. Check in when you get there.`; return; }
        been = [{ ...snap(e), at: Date.now() }, ...been.filter((b) => b.id !== e.id)];
        store.set("been", been); hereButton(e);
      } catch (_) { msg.textContent = "Turn on location to check in"; }
    };
  }

  function openEvent(id, opts = {}) {
    const e = byId(id); if (!e) return;
    state.view = "event"; state.activeId = id;
    closePages(); setNav("map"); markActive();
    const L = e.links || {};
    const isSaved = saved.has(e.id);
    header.innerHTML = `
      <div class="ev-head">
        <button class="back-btn" id="backBtn">${icon("chevronLeft", 22)}<span>Back</span></button>
        <div class="grow">${esc(e.title)}</div>
        <button class="icon-btn ${isSaved ? "saved" : ""}" id="saveBtn" aria-label="Save">${icon("heart", 20)}</button>
        <button class="icon-btn" id="shareBtn" aria-label="Share">${icon("share", 20)}</button>
      </div>`;
    const goers = live.going[e.id] || [];
    const iGo = !!PopData.user && goers.some((g) => g.userId === PopData.user.id);
    let crowd = "";
    if (e.sample) {
      const off = e.going % 5;
      crowd = `<div class="crowd">${CROWD.slice(off, off + 5).map((s, i) => face(s, null, "", `--d:${i * 0.15}s`, "idle")).join("")}<span>${e.going.toLocaleString()} going</span></div>`;
    } else if (goers.length) {
      crowd = `<div class="crowd">${goers.slice(0, 5).map((g, i) => face(g.name || "?", g.seed, "", `--d:${i * 0.15}s`, "idle")).join("")}<span>${goers.length} going on Pop Up</span></div>`;
    } else if (PopData.shared) {
      crowd = `<div class="hint" style="padding:0 2px 4px">No one on Pop Up has said they're going yet</div>`;
    }
    const goBtn = PopData.shared && !e.sample
      ? `<button class="btn ghost ${iGo ? "is-going" : ""}" id="goBtn" style="margin-top:10px">${icon(iGo ? "check" : "users", 20)}${iGo ? "You're going" : "I'm going"}</button>` : "";
    const primary = L.tickets ? ["tickets", e.sample ? "Find tickets in Lagos" : "Get tickets", "ticket"] : L.website ? ["website", "Visit website", "globe"]
      : L.instagram ? ["instagram", "Open on Instagram", "instagram"] : L.tiktok ? ["tiktok", "Open on TikTok", "tiktok"] : null;
    scroll.innerHTML = `
      <div class="hero" style="background-image:url('${esc(e.image)}')">
        <div class="badge ${isLive(e) ? "live" : ""}">${isLive(e) ? "Live" : fmtDay(e.start)}</div>
      </div>
      <div class="ev-cat">${CATEGORIES[e.category] || "Event"}</div>
      <h1 class="ev-title">${esc(e.title)}</h1>
      ${dealOf(e) ? `<div class="deal">${icon("tag", 18)}<div class="t"><b>${esc(dealOf(e))}</b>${e.promo ? `<small>Code <code>${esc(e.promo)}</code></small>` : ""}</div>${e.promo ? `<button class="link-btn" id="copyPromo">Copy code</button>` : ""}</div>` : ""}
      <div class="facts">
        <div class="fact">${icon("clock", 20)}${whenText(e)}</div>
        <div class="fact">${icon("pin", 20)}${esc(e.venue)}</div>
        <div class="fact">${icon("ticket", 20)}${esc(e.price || (e.source === "ticketmaster" ? "Prices on the ticket site" : "Free"))}</div>
      </div>
      <div class="host">${(e.mine ? meFace("lg") : face(e.host, e.hostSeed, "lg"))}
        <div><small>${e.source === "ticketmaster" ? "Listed on Ticketmaster by" : e.source === "google" ? "Found from" : e.source === "eventbrite" ? "Listed on Eventbrite by" : "Posted by"}</small><b>${esc(e.host)}${e.mine && e.host !== "You" ? " (you)" : ""}</b></div></div>
      ${crowd}
      ${e.description ? `<p class="desc">${esc(e.description)}</p>` : ""}
      ${primary ? `<a class="btn" href="${esc(L[primary[0]])}" target="_blank" rel="noopener">${icon(primary[2], 20)}${primary[1]}</a>` : ""}
      ${goBtn}
      <div id="hereSlot"></div>
      <div class="links">
        ${L.tickets ? linkRow(L.tickets, "tickets", e.sample ? "Similar events in Lagos" : "Tickets") : ""}
        ${L.website ? linkRow(L.website, "website", e.sample ? "More Lagos events" : "Website") : ""}
        ${L.instagram ? linkRow(L.instagram, "instagram", e.sample ? "Lagos posts on Instagram" : "Instagram") : ""}
        ${L.tiktok ? linkRow(L.tiktok, "tiktok", e.sample ? "Lagos videos on TikTok" : "TikTok") : ""}
      </div>
      <div class="section-label">Getting there</div>
      <div class="trip" id="trip">${icon("nav", 20)}<div class="t"><b>Finding your route…</b></div></div>
      <div class="rides">
        ${rideRow("uber", e)}${rideRow("bolt", e)}${rideRow("indrive", e)}
        <a class="link" href="https://www.google.com/maps/dir/?api=1&destination=${mapsTo(e)}" target="_blank" rel="noopener">
          <div class="logo"><img src="https://www.google.com/s2/favicons?domain=maps.google.com&sz=64" alt=""></div><div class="t"><b>Google Maps</b><small>Step-by-step directions</small></div>${icon("external", 18)}</a>
      </div>
      ${e.sample ? `<div class="sample-note">Sample event, shown so you can try the app</div>` : ""}`;

    $("#backBtn").onclick = () => goHome("half");
    if ($("#copyPromo")) $("#copyPromo").onclick = (ev) => { try { navigator.clipboard.writeText(e.promo); ev.currentTarget.textContent = "Copied"; } catch (_) {} };
    if (!opts.keepCamera) pushStep();
    if (hasSpot(e) && e.approx) { const t = $("#trip"); if (t) t.innerHTML = `${icon("pin", 20)}<div class="t"><b>${esc(e.venue)}</b><small>Pinned to the area, not the exact building. Directions below go by the venue name.</small></div>`; }
    else if (hasSpot(e)) showTrip(e, !!opts.keepCamera);
    else { const t = $("#trip"); if (t) t.innerHTML = `${icon("pin", 20)}<div class="t"><b>${esc(e.venue)}</b><small>Not pinned on the map yet. Directions below go by the venue name.</small></div>`; }
    hereButton(e);
    // app-only links: open in place; if the app isn't installed the page stays visible, so go to the download page
    $(".rides [data-fallback]").forEach((a) => a.addEventListener("click", (ev) => {
      ev.preventDefault();
      const t = setTimeout(() => { if (!document.hidden) location.href = a.dataset.fallback; }, 1600);
      document.addEventListener("visibilitychange", () => clearTimeout(t), { once: true });
      location.href = a.href;
    }));
    $(".rides [data-copy]").forEach((a) => a.addEventListener("click", () => {
      try { navigator.clipboard.writeText(a.dataset.copy); } catch (_) {}
    }));
    if ($("#goBtn")) $("#goBtn").onclick = async (ev) => {
      if (!PopData.user) { setNav("profile"); openProfilePage("Sign in to say you're going"); return; }
      const btn = ev.currentTarget; btn.disabled = true;
      const list = (live.going[e.id] ||= []);
      try {
        await PopData.setGoing(e.id, !iGo);
        if (iGo) live.going[e.id] = list.filter((g) => g.userId !== PopData.user.id);
        else list.push({ userId: PopData.user.id, name: me.name, seed: me.seed, style: me.style });
      } catch (_) { /* leave as is */ }
      openEvent(e.id, { keepCamera: true });
    };
    $("#saveBtn").onclick = (ev) => {
      if (saved.has(e.id)) { saved.delete(e.id); delete wantSnaps[e.id]; } else { saved.add(e.id); wantSnaps[e.id] = snap(e); }
      store.set("saved", [...saved]); store.set("wantSnaps", wantSnaps);
      ev.currentTarget.classList.toggle("saved", saved.has(e.id));
      updateSavedDot();
    };
    $("#shareBtn").onclick = async (ev) => {
      const btn = ev.currentTarget;
      const url = e.sample ? location.href : (L.tickets || L.website || L.instagram || location.href);
      const text = `${e.title} at ${e.venue}, ${whenText(e)}`;
      try {
        if (navigator.share) await navigator.share({ title: e.title, text, url });
        else { await navigator.clipboard.writeText(`${text} ${url}`); flashIcon(btn); }
      } catch (_) {}
    };

    if (opts.keepCamera || !hasSpot(e)) { if (!hasSpot(e)) requestAnimationFrame(() => setSnap(state.snap === "full" ? "full" : "half")); return; }
    requestAnimationFrame(() => {
      setSnap(state.snap === "full" ? "full" : "half");
      map.flyTo({ center: [e.lng, e.lat], zoom: 16.2, pitch: 60, bearing: map.getBearing() + 25, duration: 1600, essential: true,
        padding: { bottom: snapHeight("half"), top: 0, left: 0, right: 0 } });
    });
  }

  function flashIcon(btn) {
    const old = btn.innerHTML; btn.innerHTML = icon("check", 20); setTimeout(() => (btn.innerHTML = old), 1200);
  }

  function renderSaved() {
    state.view = "saved"; state.activeId = null; markActive();
    header.innerHTML = `<div class="row-head"><div style="flex:1;font-size:20px;font-weight:800;letter-spacing:-.4px;padding-left:4px">Saved</div>
      <button class="icon-btn" id="savedClose" aria-label="Close">${icon("x", 20)}</button></div>`;
    const evs = allEvents().filter((e) => saved.has(e.id));
    scroll.innerHTML = evs.length ? evs.map(itemHTML).join("") : `<div class="empty">${icon("heart", 32)}Tap the heart on any event and it shows up here.</div>`;
    $("#savedClose").onclick = () => goHome("peek");
  }
  scroll.addEventListener("click", (ev) => { const b = ev.target.closest(".item, .pick, .pcard.hl"); if (b) openEvent(b.dataset.id); });

  function updateSavedDot() {
    const b = $('[data-tab="saved"]'); if (!b) return;
    b.querySelector(".dot")?.remove();
    if (saved.size) b.insertAdjacentHTML("beforeend", '<i class="dot"></i>');
  }

  function surprise(ev) {
    let pool = visible(); if (!pool.length) pool = allEvents();
    if (pool.length > 1) pool = pool.filter((e) => e.id !== state.lastRoll);
    const pick = pool[Math.floor(Math.random() * pool.length)]; if (!pick) return;
    state.lastRoll = pick.id;
    const btn = ev.currentTarget; btn.classList.remove("spin"); void btn.offsetWidth; btn.classList.add("spin");
    if (!markers.has(pick.id)) { state.when = "week"; state.cat = "all"; renderPins(visible()); }
    setTimeout(() => openEvent(pick.id), 250);
  }

  // ───────── places (Photon / OpenStreetMap) ─────────
  async function searchPlaces(q, near) {
    const u = new URL("https://photon.komoot.io/api/");
    u.searchParams.set("q", q); u.searchParams.set("limit", "6"); u.searchParams.set("lang", "en");
    if (near) { u.searchParams.set("lat", near.lat); u.searchParams.set("lon", near.lng); }
    const r = await fetch(u); const j = await r.json();
    return j.features.map((f) => {
      const p = f.properties;
      const name = p.name || p.street || p.city || "Unnamed place";
      const sub = [p.city !== name ? p.city : null, p.state, p.country].filter(Boolean).join(", ");
      return { name, sub, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
    });
  }
  async function reversePlace(lat, lng) {
    try {
      const r = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`);
      const p = (await r.json()).features[0]?.properties || {};
      return { name: p.district || p.locality || p.city || p.name || "Near you", sub: [p.city, p.country].filter(Boolean).join(", "), lat, lng };
    } catch { return { name: "Near you", sub: "", lat, lng }; }
  }
  function getPosition() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error("Location isn't available on this device"));
      navigator.geolocation.getCurrentPosition((p) => res([p.coords.latitude, p.coords.longitude]),
        () => rej(new Error("Couldn't get your location. Check location permission.")), { enableHighAccuracy: true, timeout: 10000 });
    });
  }

  function setPlace(p, here = false) {
    place = p; store.set("place", p);
    mePos = here ? [p.lng, p.lat] : null;
    state.activeId = null;
    closePages(); renderHome(); setNav("map");
    requestAnimationFrame(() => setSnap("peek"));
    invalidate(); live.real = []; live.shared = null; live.going = {};
    if (mapReady) intro();
    loadLive();
  }

  async function useMyLocation(ev) {
    const btn = ev?.currentTarget; btn?.classList.add("on");
    try { const [lat, lng] = await getPosition(); setPlace(await reversePlace(lat, lng), true); }
    catch (err) { if (btn) { btn.classList.remove("on"); btn.title = err.message; } }
  }

  // ───────── full pages ─────────
  const locPage = $("#locPage"), postPage = $("#postPage"), profilePage = $("#profilePage");
  // ── back gesture: opening an event or a page adds one history step, so the phone's back goes to the map ──
  let inStack = false, skipPop = false;
  const pushStep = () => { if (!inStack) { history.pushState({ popup: 1 }, ""); inStack = true; } };
  const dropStep = () => { if (inStack) { inStack = false; skipPop = true; history.back(); } };
  window.addEventListener("popstate", () => {
    if (skipPop) { skipPop = false; return; }
    inStack = false;
    if ($(".page.open") && !phone.classList.contains("onboarding")) { closePages(); setNav("map"); return; }
    if (state.view === "event") goHome("half");
  });
  function leaveToMap() { dropStep(); closePages(); setNav("map"); }
  function closePages() { $$(".page.open").forEach((p) => p.classList.remove("open")); phone.classList.remove("onboarding"); }
  function openPage(p) { closePages(); p.classList.add("open"); if (!phone.classList.contains("onboarding")) pushStep(); }

  function placeResults(list, box, onPick) {
    box.innerHTML = list.length ? list.map((r, i) => `<button type="button" class="result" data-i="${i}">${icon("pin", 20)}<div><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></div></button>`).join("")
      : `<div class="hint">No places found</div>`;
    box.onclick = (ev) => { const b = ev.target.closest(".result"); if (b) onPick(list[+b.dataset.i]); };
  }
  function bindSearch(input, box, onPick) {
    let t;
    input.addEventListener("input", () => {
      clearTimeout(t);
      const q = input.value.trim();
      if (q.length < 2) { box.innerHTML = ""; return; }
      t = setTimeout(async () => {
        try { placeResults(await searchPlaces(q, place), box, onPick); }
        catch { box.innerHTML = `<div class="hint">Search isn't reachable right now</div>`; }
      }, 280);
    });
    input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") ev.preventDefault(); });
  }

  function openLocPage(closable) {
    locPage.innerHTML = `
      ${closable ? `<div class="page-head"><h2></h2><button class="icon-btn" id="locClose" aria-label="Close">${icon("x", 20)}</button></div>` : ""}
      <div class="loc-hero" ${closable ? 'style="padding-top:0"' : ""}>
        <h1>Where are you heading out?</h1>
        <p>Pick an area and see what's on around it.</p>
      </div>
      <div class="page-body" style="padding-top:0">
        <div class="search">${icon("search", 20)}<input id="locInput" placeholder="Search an area, street or venue" autocomplete="off" /></div>
        <div class="areas" id="areas">
          <button type="button" class="cat" data-a="city">All of ${esc(HOME_CITY.name)}</button>
          ${AREAS.map((a, i) => `<button type="button" class="cat" data-a="${i}">${esc(a.name)}</button>`).join("")}
        </div>
        <div class="areas-label">Other cities</div>
        <div class="areas" id="cities">
          ${CITIES.map((c, i) => `<button type="button" class="cat" data-c="${i}">${esc(c.name)}</button>`).join("")}
        </div>
        <button class="result" id="hereBtn">${icon("locate", 20)}<div><b>Use my current location</b><small id="hereMsg">Find events around you</small></div></button>
        <div id="locResults"></div>
      </div>`;
    openPage(locPage);
    phone.classList.toggle("onboarding", !closable);
    if (closable) $("#locClose").onclick = closePages;
    bindSearch($("#locInput"), $("#locResults"), (p) => setPlace(p));
    $("#areas").onclick = (ev) => {
      const b = ev.target.closest("[data-a]"); if (!b) return;
      setPlace(b.dataset.a === "city" ? { ...HOME_CITY, city: true } : AREAS[+b.dataset.a]);
    };
    $("#cities").onclick = (ev) => { const b = ev.target.closest("[data-c]"); if (b) setPlace(CITIES[+b.dataset.c]); };
    $("#hereBtn").onclick = async () => {
      $("#hereMsg").textContent = "Finding you…";
      try { const [lat, lng] = await getPosition(); setPlace(await reversePlace(lat, lng), true); }
      catch (err) { $("#hereMsg").textContent = err.message; }
    };
    setTimeout(() => $("#locInput")?.focus({ preventScroll: true }), 550);
  }

  // email sign-in (Supabase magic link)
  function signInHTML(title) {
    return `<div class="signin">
      <b>${esc(title || "Sign in to post and say you're going")}</b>
      <small>We'll email you a sign-in link. No password needed.</small>
      <form class="search" id="siForm" style="margin:12px 0 10px">${icon("mail", 18)}<input type="email" id="siEmail" placeholder="you@example.com" autocomplete="email" required></form>
      <button class="btn" id="siBtn">Send sign-in link</button>
      <div class="hint" id="siMsg"></div>
    </div>`;
  }
  function bindSignIn() {
    const go = async (ev) => {
      ev?.preventDefault();
      const email = $("#siEmail").value.trim(), msg = $("#siMsg");
      if (!/^\S+@\S+\.\S+$/.test(email)) { msg.textContent = "Enter a valid email address"; return; }
      $("#siBtn").disabled = true; msg.textContent = "Sending…";
      try { await PopData.signIn(email); msg.textContent = "Check your inbox and tap the link to finish signing in."; }
      catch (err) { msg.textContent = err.message || "Couldn't send the link. Try again."; $("#siBtn").disabled = false; }
    };
    $("#siBtn").onclick = go; $("#siForm").onsubmit = go;
  }

  // post an event
  function openPostPage() {
    if (PopData.shared && !PopData.user) {
      postPage.innerHTML = `<div class="page-head"><h2>Post an event</h2><button class="icon-btn" id="postClose" aria-label="Close">${icon("x", 20)}</button></div>
        <div class="page-body">${signInHTML("Sign in to post an event")}</div>`;
      openPage(postPage); bindSignIn();
      $("#postClose").onclick = leaveToMap;
      return;
    }
    const d = new Date(Date.now() + HOUR); d.setMinutes(0, 0, 0);
    const local = new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
    let where = place ? { name: place.name, lat: map.getCenter().lat, lng: map.getCenter().lng } : null;
    let image = "";
    const row = (ic, label, inner) => `<label class="prow">${icon(ic, 20)}<span class="pl">${label}</span>${inner}</label>`;
    postPage.innerHTML = `
      <div class="page-head"><h2>New event</h2><button class="icon-btn" id="postClose" aria-label="Close">${icon("x", 20)}</button></div>
      <form class="page-body post" id="postForm" novalidate>
        <label class="upload" id="upload"><div class="up-txt">${icon("image", 24)}<span>Add a cover photo</span></div><input type="file" accept="image/*" id="upInput"></label>
        <input class="p-title" name="title" placeholder="Event name" maxlength="60" required autocomplete="off">
        <div class="p-link">${icon("link", 18)}<input id="linkIn" type="url" inputmode="url" placeholder="Or paste a link and we'll fill it in" autocomplete="off"><button type="button" class="link-btn" id="linkGo">Fill in</button></div>
        <div class="hint" id="linkMsg"></div>

        <div class="cats" id="postCats">${Object.entries(CATEGORIES).map(([k, l], i) => `<button type="button" class="cat ${i === 0 ? "on" : ""}" data-k="${k}">${l}</button>`).join("")}</div>

        <div class="pgroup">
          ${row("clock", "Starts", `<input type="datetime-local" name="start" value="${local}" required>`)}
          ${row("activity", "Hours", `<input type="number" name="hours" value="3" min="0.5" max="72" step="0.5" inputmode="decimal">`)}
          ${row("ticket", "Price", `<input name="price" placeholder="Free">`)}
          ${row("tag", "Deal", `<input name="deal" placeholder="e.g. 20% off before 10pm" maxlength="60">`)}
          ${row("tag", "Promo code", `<input name="promo" placeholder="Optional" maxlength="24" autocapitalize="characters">`)}
        </div>

        <div class="pgroup">
          ${row("pin", "Venue", `<input name="venue" placeholder="Name of the place">`)}
          <div class="prow">${icon("search", 20)}<input id="postWhere" class="full" placeholder="Search the address" autocomplete="off"></div>
          <div class="pick-results" id="postWhereRes"></div>
          <div class="chosen" id="postChosen">${where ? "Pinned at the centre of the map" : "Search to pin it on the map"}</div>
        </div>

        <textarea class="p-about" name="description" placeholder="What should people know?" maxlength="400"></textarea>

        <div class="pgroup">
          ${row("ticket", "Tickets", `<input name="tickets" type="url" placeholder="Link" inputmode="url">`)}
          ${row("instagram", "Instagram", `<input name="instagram" placeholder="@handle">`)}
          ${row("music", "TikTok", `<input name="tiktok" placeholder="@handle">`)}
          ${row("globe", "Website", `<input name="website" type="url" placeholder="Link" inputmode="url">`)}
        </div>

        <div class="err" id="postErr"></div>
        <div class="p-submit"><button class="btn" type="submit">Post</button></div>
      </form>`;
    openPage(postPage);
    $("#postClose").onclick = leaveToMap;
    let cat = Object.keys(CATEGORIES)[0];
    $("#postCats").onclick = (ev) => { const b = ev.target.closest(".cat"); if (!b) return; cat = b.dataset.k; $$("#postCats .cat").forEach((x) => x.classList.toggle("on", x === b)); };
    bindSearch($("#postWhere"), $("#postWhereRes"), (p) => {
      where = p; $("#postWhereRes").innerHTML = ""; $("#postWhere").value = "";
      $("#postChosen").textContent = p.name + (p.sub ? ", " + p.sub : "");
      const v = postPage.querySelector('[name="venue"]'); if (!v.value) v.value = p.name;
    });
    const toLocal = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
    const fillFromLink = async () => {
      const raw = $("#linkIn").value.trim(), msg = $("#linkMsg");
      if (!raw) { msg.textContent = "Paste a link first"; return; }
      msg.textContent = "Reading the link…"; $("#linkGo").disabled = true;
      try {
        const r = await fetch("/api/preview?url=" + encodeURIComponent(/^https?:/.test(raw) ? raw : "https://" + raw));
        const p = await r.json().catch(() => ({ error: "Couldn't read that link" }));
        if (p.error) throw new Error(p.error);
        const F = (n) => postPage.querySelector(`[name="${n}"]`);
        const set = (n, v) => { if (v && !F(n).value.trim()) F(n).value = v; };
        set("title", p.title.slice(0, 60)); set("description", p.description); set("venue", p.venue); set("price", p.price);
        if (p.start) F("start").value = toLocal(p.start);
        if (p.start && p.end && p.end > p.start) F("hours").value = Math.min(72, Math.round(((p.end - p.start) / HOUR) * 2) / 2);
        if (p.kind === "instagram") F("instagram").value = p.url; else if (p.kind === "tiktok") F("tiktok").value = p.url; else F("tickets").value = p.url;
        if (p.image) { image = p.image; const up = $("#upload"); up.style.backgroundImage = `url('${p.image.replace(/'/g, "%27")}')`; up.classList.add("has"); }
        let found = "";
        if (p.lat && p.lng) { where = { name: p.venue || p.address || "From the link", lat: p.lat, lng: p.lng }; found = where.name; }
        else if (p.address || p.venue) {
          const hits = await searchPlaces(p.address || p.venue, place).catch(() => []);
          if (hits[0]) { where = hits[0]; found = hits[0].name + (hits[0].sub ? ", " + hits[0].sub : ""); }
        }
        if (found) $("#postChosen").textContent = found;
        msg.textContent = `Filled in from ${p.host}`;
      } catch (e) { msg.textContent = e.message || "Couldn't read that link. You can still fill it in yourself."; }
      $("#linkGo").disabled = false;
    };
    $("#linkGo").onclick = fillFromLink;
    $("#linkIn").addEventListener("paste", () => setTimeout(fillFromLink, 30));
    $("#linkIn").addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); fillFromLink(); } });
    $("#upInput").onchange = async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      image = await shrink(f);
      const up = $("#upload"); up.style.backgroundImage = `url('${image}')`; up.classList.add("has");
    };
    $("#postForm").onsubmit = async (ev) => {
      ev.preventDefault();
      const f = Object.fromEntries(new FormData(ev.target));
      const err = $("#postErr");
      if (!f.title.trim()) return (err.textContent = "Give your event a name");
      if (!where) return (err.textContent = "Pick a location");
      const start = new Date(f.start).getTime();
      if (!start) return (err.textContent = "Pick a start time");
      // only keep links that are real web addresses
      const url = (v) => {
        v = (v || "").trim(); if (!v) return undefined;
        try { const u = new URL(/^https?:\/\//i.test(v) ? v : "https://" + v); return /\.[a-z]{2,}$/i.test(u.hostname) ? u.href : undefined; } catch (_) { return undefined; }
      };
      // "@name", "name", "instagram.com/name" or a full link all become a working profile link
      const handle = (v, base) => {
        v = (v || "").trim(); if (!v) return undefined;
        if (/^https?:\/\//i.test(v)) return url(v);
        const name = v.replace(/^(www\.)?(instagram\.com|tiktok\.com)\/+/i, "").replace(/^@/, "").split(/[/?#\s]/)[0];
        return /^[\w.]{1,30}$/.test(name) ? base + name : undefined;
      };
      const post = {
        id: "p-" + Date.now(), title: f.title.trim(), category: cat,
        venue: f.venue.trim() || where.name, lat: where.lat, lng: where.lng,
        start, hours: Math.max(0.5, +f.hours || 3), price: f.price.trim() || "Free", deal: (f.deal || "").trim(), promo: (f.promo || "").trim().toUpperCase(),
        description: f.description.trim(), going: 1,
        host: me.name, hostSeed: me.seed, hostStyle: me.style,
        image: image || "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=800&q=70",
        links: { tickets: url(f.tickets), website: url(f.website), instagram: handle(f.instagram, "https://instagram.com/"), tiktok: handle(f.tiktok, "https://tiktok.com/@") },
      };
      let id = post.id;
      if (PopData.shared) {
        const btn = ev.target.querySelector('[type="submit"]'); btn.disabled = true; err.textContent = "";
        try {
          const saved = await PopData.createPost({ ...post, category: cat }, image);
          live.shared = [saved, ...(live.shared || [])]; id = saved.id;
        } catch (e) { btn.disabled = false; return (err.textContent = e.message === "signin" ? "Sign in on your Profile first" : "Couldn't post: " + (e.message || "try again")); }
      } else {
        try { await savePosts([post, ...posts]); posts = [post, ...posts]; }
        catch { return (err.textContent = "Couldn't save the post on this phone. Try again."); }
      }
      invalidate();
      state.when = "week"; state.cat = "all";
      closePages(); renderHome(); renderPins(visible());
      openEvent(id);
    };
  }
  function shrink(file) {
    return new Promise((res) => {
      const r = new FileReader();
      r.onload = () => {
        const im = new Image();
        im.onload = () => {
          const s = Math.min(1, 900 / Math.max(im.width, im.height));
          const c = document.createElement("canvas"); c.width = im.width * s; c.height = im.height * s;
          c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
          res(c.toDataURL("image/jpeg", 0.75));
        };
        im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }

  // profile
  let profileSaveT;
  function nearestArea(e) {
    let best = null, bd = 1e9;
    for (const a of AREAS) { const d = distKm(a, e); if (d < bd) { bd = d; best = a.name; } }
    return bd < 6 ? best : "Around Lagos";
  }
  function lifestyle() {
    const month = been.filter((b) => b.at > Date.now() - 30 * 24 * HOUR);
    const kinds = new Set(month.map((b) => b.category)).size;
    const areas = {}; been.forEach((b) => { const n = nearestArea(b); areas[n] = (areas[n] || 0) + 1; });
    const n = month.length;
    const level = n >= 10 ? ["Always outside", "You might live at the function"]
      : n >= 6 ? ["Out and about", "Lagos knows your face"]
      : n >= 3 ? ["Weekend regular", "You show up when it counts"]
      : n >= 1 ? ["Easing in", "A few outings this month"]
      : ["Fresh face", "Check in at an event to start your score"];
    const byCat = (c) => been.filter((b) => b.category === c).length;
    const badges = [];
    const topArea = Object.entries(areas).sort((x, y) => y[1] - x[1])[0];
    if (topArea && topArea[1] >= 3 && topArea[0] !== "Around Lagos") badges.push([topArea[0] + " regular", "pin"]);
    if (byCat("food") >= 3) badges.push(["Foodie", "utensils"]);
    if (byCat("party") + byCat("music") + byCat("dayparty") >= 3) badges.push(["Party starter", "music"]);
    if (byCat("art") + byCat("film") >= 3) badges.push(["Culture fan", "palette"]);
    if (byCat("active") >= 3) badges.push(["Early riser", "activity"]);
    if (Object.keys(areas).length >= 4) badges.push(["Explorer", "nav"]);
    if (been.filter((b) => new Date(b.start || b.at).getHours() >= 22).length >= 3) badges.push(["Night owl", "sparkles"]);
    return { n, kinds, areaCount: Object.keys(areas).length, level, badges, topAreas: Object.entries(areas).sort((x, y) => y[1] - x[1]).slice(0, 3).map((x) => x[0]) };
  }

  function squarePhoto(file) {
    return new Promise((ok, fail) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = 320;
        c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 320, 320);
        URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); fail(new Error("bad image")); };
      img.src = url;
    });
  }

  function openProfilePage(signInMsg) {
    const L = lifestyle();
    const want = [...saved].map((id) => byId(id) || wantSnaps[id]).filter(Boolean);
    const card = (e, extra = "") => `<button class="pcard" data-open="${esc(e.id)}"><span class="pimg" style="background-image:url('${esc(e.image)}')"></span><b>${esc(e.title)}</b><small>${extra || esc(e.venue || "")}</small></button>`;
    profilePage.innerHTML = `
      <div class="page-head"><h2>Profile</h2><button class="icon-btn" id="profClose" aria-label="Close">${icon("x", 20)}</button></div>
      <div class="page-body">
        <div class="me-card">
          <div id="meBig">${meFace("xl")}</div>
          <input id="meName" value="${esc(me.name)}" maxlength="24" aria-label="Your name">
        </div>
        <div class="pic-actions">
          ${me.photo
            ? `<button class="link-btn" id="photoPick">Change photo</button><button class="link-btn quiet" id="photoOff">Remove photo</button>`
            : `<button class="link-btn" id="photoPick">Add a photo</button>`}
          <input type="file" id="photoIn" accept="image/*" hidden>
        </div>
        ${!PopData.shared ? "" : `<div class="section-label">Account</div>`}
        ${!PopData.shared ? ""
          : PopData.user ? `<div class="list-row">${icon("mail", 20)}<div class="t"><b>${esc(PopData.user.email || "Signed in")}</b><small>Signed in</small></div><button class="icon-btn" id="signOut" aria-label="Sign out" style="width:auto;padding:0 12px;font-weight:700;font-size:13px">Sign out</button></div>`
          : signInHTML(signInMsg)}
        <div class="stats">
          <div><b>${been.length}</b><small>Been</small></div>
          <div><b>${want.length}</b><small>Want to go</small></div>
          <div><b>${L.areaCount}</b><small>Areas</small></div>
        </div>
        <div class="vibe">${L.n ? `${L.level[0]} · ${L.n} this month` : L.level[0]}${L.badges.length ? ` · ${L.badges.map(([t]) => esc(t)).join(", ")}` : ""}</div>


        <div class="section-label">Want to go <span class="count">${want.length || ""}</span></div>
        ${want.length ? `<div class="prow-scroll">${want.map((e) => card(e, e.start ? fmtDay(e.start) : "")).join("")}</div>`
          : `<div class="hint">Tap the heart on an event to save it here</div>`}

        <div class="section-label">Been there <span class="count">${been.length || ""}</span></div>
        ${been.length ? `<div class="prow-scroll">${been.map((e) => card(e, new Date(e.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }))).join("")}</div>`
          : `<div class="hint">When you're at an event, tap "I'm here" to add it</div>`}

        <div class="section-label">Location</div>
        <button class="result" id="profLoc">${icon("pin", 20)}<div style="flex:1"><b>${esc(place?.name || "Not set")}</b><small>${esc(place?.sub || "Tap to change")}</small></div>${icon("chevronRight", 18)}</button>
        <div class="section-label">Your posts</div>
        <div id="myPosts">${(PopData.shared ? [] : posts).length ? posts.map((p) => `<div class="list-row"><div class="thumb" style="background-image:url('${esc(p.image)}')"></div>
            <div class="t"><b>${esc(p.title)}</b><small>${fmtDay(p.start)} · ${fmtTime(p.start)}</small></div>
            <button class="icon-btn" data-del="${p.id}" aria-label="Delete">${icon("trash", 18)}</button></div>`).join("")
          : `<div class="hint">${PopData.shared && PopData.user ? "Loading…" : "Nothing posted yet. Tap + to post your first event."}</div>`}</div>
        <div class="legal"><a href="/terms.html">Terms</a><span>·</span><a href="/privacy.html">Privacy</a></div>
      </div>`;
    openPage(profilePage);
    const save = () => {
      store.set("me", me); placeMe();
      clearTimeout(profileSaveT); profileSaveT = setTimeout(() => PopData.saveProfile(me), 600);
    };
    if (PopData.shared && !PopData.user) bindSignIn();
    if ($("#signOut")) $("#signOut").onclick = async () => { await PopData.signOut(); };
    if (PopData.shared && PopData.user) PopData.myPosts().then((list) => {
      const box = $("#myPosts"); if (!box) return;
      box.innerHTML = list.length ? list.map((p) => `<div class="list-row"><div class="thumb" style="background-image:url('${esc(p.image)}')"></div>
          <div class="t"><b>${esc(p.title)}</b><small>${fmtDay(p.start)} · ${fmtTime(p.start)}</small></div>
          <button class="icon-btn" data-del="${p.id}" aria-label="Delete">${icon("trash", 18)}</button></div>`).join("")
        : `<div class="hint">Nothing posted yet. Tap + to post your first event.</div>`;
    });
    $("#profClose").onclick = leaveToMap;
    $("#meName").oninput = (ev) => { me.name = ev.target.value.trim() || "You"; save(); };
    $("#photoPick").onclick = () => $("#photoIn").click();
    $("#photoIn").onchange = async (ev) => {
      const f = ev.target.files?.[0]; if (!f) return;
      try { me.photo = await squarePhoto(f); store.set("me", me); placeMe(); openProfilePage(); } catch (_) {}
    };
    if ($("#photoOff")) $("#photoOff").onclick = () => { delete me.photo; store.set("me", me); placeMe(); openProfilePage(); };
    $("#profLoc").onclick = () => openLocPage(true);
    $$("#profilePage [data-open]").forEach((b) => b.onclick = () => { if (byId(b.dataset.open)) { leaveToMap(); openEvent(b.dataset.open); } });
    profilePage.querySelector(".page-body").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-del]"); if (!b) return;
      if (PopData.shared) { b.disabled = true; PopData.deletePost(b.dataset.del).then(() => { openProfilePage(); loadLive(); }); return; }
      posts = posts.filter((p) => p.id !== b.dataset.del); savePosts(posts).catch(() => {});
      invalidate(); openProfilePage(); refresh(false);
    });
  }

  // ───────── nav ─────────
  const NAV_ICONS = { map: "map", saved: "heart", post: "plus", profile: "user" };
  $$("#nav button").forEach((b) => (b.innerHTML = icon(NAV_ICONS[b.dataset.tab], 21)));
  function setNav(tab) {
    let t = null;
    $$("#nav button").forEach((b) => { const on = b.dataset.tab === tab; b.classList.toggle("on", on); if (on) t = b; });
    moveDrop($("#nav"), t, !!$("#nav .drop"));
  }
  $("#nav").onclick = (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    const t = b.dataset.tab;
    if (t === "map") { closePages(); goHome(state.view === "home" && state.snap === "peek" ? "half" : "peek"); }
    if (t === "saved") { closePages(); setNav("saved"); renderSaved(); requestAnimationFrame(() => setSnap("half")); }
    if (t === "post") { setNav("post"); openPostPage(); }
    if (t === "profile") { setNav("profile"); openProfilePage(); }
    updateSavedDot();
  };

  // for fashion.js (shop, closet, brand studio, notifications)
  window.PopApp = {
    openPage, closePages, leaveToMap, setNav, openPostPage, openProfilePage,
    openEvent: (id) => openEvent(id),
    events: () => allEvents(),
    me: () => me,
    setName: (name) => { me.name = name; store.set("me", me); placeMe(); PopData.saveProfile(me); },
  };

  // ───────── start ─────────
  renderHome();
  updateSavedDot();
  requestAnimationFrame(() => setSnap("peek"));
  const askPlace = () => { if (!place) openLocPage(false); };
  askPlace();
  setInterval(() => { invalidate(); if (state.view === "home") renderHome(); }, 60e3);

  // load posts kept in IndexedDB (and move over any old ones from localStorage)
  postDB("readonly", (s) => s.get("posts")).then((list) => {
    if (Array.isArray(list)) posts = list; else if (posts.length) savePosts(posts).catch(() => {});
    if (place) loadLive();
  }).catch(() => {});

  window.addEventListener("popup:placed", () => { if (place) loadLive(); });

  PopData.init(async (what) => {
    if (what === "auth" && PopData.user) {
      const p = await PopData.loadProfile();
      if (p) { me = { ...me, name: p.name || me.name, seed: p.avatar_seed, style: p.avatar_style }; store.set("me", me); placeMe(); }
      else await PopData.saveProfile(me);
    }
    if (profilePage.classList.contains("open")) openProfilePage();
    if (what === "auth" && postPage.classList.contains("open")) openPostPage();
    loadLive();
  }).then(async () => {
    if (PopData.user) { const p = await PopData.loadProfile(); if (p) { me = { ...me, name: p.name || me.name, seed: p.avatar_seed, style: p.avatar_style }; store.set("me", me); } }
    if (place) loadLive();
  });
})();
