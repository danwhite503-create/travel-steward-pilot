// The Places map (D-585 stage 4): Apple MapKit JS 6, inside its own framed page.
// The app sends the pins by postMessage (same origin only); this page asks Apple's search for each one and shows it.
// Apple's terms (Developer Program Licence Agreement, Attachment 6): map data shows only on Apple's map (2.4), and
// isn't stored beyond what the map needs (2.5): coordinates live in this page's memory and are never sent back or kept.
(function () {
  "use strict";
  const CFG = window.PILOT_CONFIG || {};
  const msg = document.getElementById("msg");
  const say = (t) => { msg.textContent = t; msg.hidden = !t; };
  if (window.parent === window) { say("Open the map from the Places tab."); return; }
  if (!CFG.MAPKIT_TOKEN) { say("The map isn't set up yet."); return; }
  // Nothing goes to Apple before the notice names it (v11; 18 Dec): checked here too, for a direct visit to this page.
  { const m = /^pilot-(\d{4})-(\d{2})-v(\d+)$/.exec(String(CFG.NOTICE_VERSION || ""));
    if (!m || !(m[1] + m[2] > "202612" || (m[1] + m[2] === "202612" && Number(m[3]) >= 11))) { say("The map starts with the next notice."); return; } }
  const tell = (m) => window.parent.postMessage(m, location.origin);
  const noticeOk = (n) => { const v = /^pilot-(\d{4})-(\d{2})-v(\d+)$/.exec(String(CFG.NOTICE_VERSION || "")); return !!v && (v[1] + v[2] > "202612" || (v[1] + v[2] === "202612" && Number(v[3]) >= n)); };
  // Home as a chip at the map's edge (30 Dec): a New York to Japan trip frames Japan, and home points off the map.
  let edgeHome = null;
  function edgeChip() {
    let c = document.getElementById("edge-home");
    if (!edgeHome || !map || !map.convertCoordinateToPointOnPage) { if (c) c.hidden = true; return; }
    if (!c) { c = document.createElement("div"); c.id = "edge-home"; c.className = "edge-home"; document.body.appendChild(c); }
    let p; try { p = map.convertCoordinateToPointOnPage(edgeHome.at); } catch (_) { c.hidden = true; return; }
    const W = innerWidth, H = innerHeight, m = 14;
    if (p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H) { c.hidden = true; return; }
    const cx = W / 2, cy = H / 2, dx = p.x - cx, dy = p.y - cy, side = Math.abs(dx) / W > Math.abs(dy) / H ? (dx > 0 ? "r" : "l") : (dy > 0 ? "b" : "t");
    c.textContent = side === "l" ? "‹ " + edgeHome.label : side === "t" ? "↑ " + edgeHome.label : side === "b" ? "↓ " + edgeHome.label : edgeHome.label + " ›";
    c.hidden = false;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), bot = edgeHome.bottom || 0;
    const top = side === "t" ? m + 40 : side === "b" ? H - bot - 40 : clamp(cy + dy * (W / 2 - m) / Math.max(1, Math.abs(dx)), m + 40, H - bot - 40);
    const left = side === "l" ? m : side === "r" ? null : clamp(cx + dx * (H / 2 - m) / Math.max(1, Math.abs(dy)), m, W - 120);
    c.style.top = top + "px";
    if (left === null) { c.style.left = ""; c.style.right = m + "px"; } else { c.style.right = ""; c.style.left = left + "px"; }
  }
  let mk = null, map = null, pending = null;

  window.initMapKit = function () {
    mk = window.mapkit || null;
    if (!mk || !mk.Map) { say("The map couldn't load just now."); tell({ type: "map-failed" }); return; }
    map = new mk.Map("map", { showsPointsOfInterest: false, isRotationEnabled: false });
    say("");
    tell({ type: "map-ready" });
    if (pending) { const p = pending; pending = null; Array.isArray(p) ? show(p) : p.lines ? trip(p) : explore(p); }
    if (wantPick) pickable();
  };
  const s = document.createElement("script");
  s.src = "https://cdn.apple-mapkit.com/mk/6/mapkit.core.js";
  s.crossOrigin = "anonymous"; s.async = true;
  s.dataset.callback = "initMapKit"; s.dataset.libraries = "services,full-map"; s.dataset.token = String(CFG.MAPKIT_TOKEN);
  s.onerror = () => { say("The map couldn't load just now."); tell({ type: "map-failed" }); };
  document.head.appendChild(s);

  const lc = (v) => String(v || "").toLowerCase();
  // One pin: the place's own words go to Apple's search; the first result in the right city is taken.
  async function find(p) {
    const q = [p.name, p.address, p.city].filter(Boolean).join(", ");
    try {
      const r = await new mk.Search({ includePointsOfInterest: true }).search(q);
      const hits = (r && r.places) || [];
      const cities = (p.cities || [p.city]).filter(Boolean).map(lc);
      const ok = hits.find((h) => !cities.length || cities.some((c) => lc([h.locality, h.formattedAddress, h.administrativeArea].join(" ")).includes(c)));
      return ok && ok.coordinate ? ok.coordinate : null;
    } catch (_) { return null; }
  }
  let shown = [];
  // Each draw takes a number; a newer one makes an older one stop after its next search (30 Dec 20:03: switching trips
  // left the last trip's slow searches drawing its pins over the new trip).
  let drawGen = 0;
  async function show(pins) {
    if (!map) { pending = pins; return; }
    const gen = ++drawGen;
    map.removeAnnotations(shown); shown = [];
    const missing = [];
    for (const p of pins) {
      // A pin that brings its own coordinates (an event from the plan) is put there; nothing is searched for it.
      const own = Array.isArray(p.at) && p.at.length === 2 && p.at.every(Number.isFinite) && Math.abs(p.at[0]) <= 90 && Math.abs(p.at[1]) <= 180;
      const at = own ? new mk.Coordinate(p.at[0], p.at[1]) : await find(p);
      if (gen !== drawGen) return;
      if (!at) { missing.push(p.id); continue; }
      const a = new mk.MarkerAnnotation(at, { title: p.name, subtitle: p.hotel ? "Your stay" : [p.when, p.area, p.kindLabel].filter(Boolean).join(" · "),
        glyphText: p.hotel ? "★" : "", color: p.hotel ? "#1d1d1f" : (p.kind === "eat" ? "#c9341c" : p.kind === "drink" || p.kind === "event" ? "#7a3fb0" : "#0071e3") });
      a.data = { id: p.id };
      shown.push(a);
    }
    if (shown.length) map.showItems(shown, { animate: false, padding: { top: 48, right: 32, bottom: 32, left: 32 } });
    say(shown.length ? "" : "None of these places could be found on the map.");
    tell({ type: "map-shown", shown: shown.length, missing });
  }
  // Explore, Airbnb-style (his note 21 Dec 20:29, board 17; upgraded after his recording 21 Dec 21:01): a white pill
  // per place with its time by train; tapped, it turns black and names the place. Places close together gather into
  // one "3 places" pill that opens them. Home is a capsule station. A place with a station of its own (Rhinecliff for
  // Rhinebeck) is put at the station. Only place names go to Apple's search; nothing comes back but an id on a tap.
  // Each pill now names its place and points to it (his ask 30 Dec 23:50, "more clearly marked"; his pick: pin with name):
  // the element is a dot on the exact spot, the pill sits above it on a short tail. Groups keep the range and the count.
  const pillEl = (time, name, cls, count) => {
    const w = document.createElement("div"); w.className = "pin" + (cls ? " " + cls : "");
    const d = document.createElement("div"); d.className = "pill" + (cls ? " " + cls : "");
    const tail = document.createElement("span"); tail.className = "pin-tail"; tail.setAttribute("aria-hidden", "true");
    w.append(d, tail);
    const t = document.createElement("span"); t.className = "pill-t"; t.textContent = time; d.appendChild(t);
    if (count) { const c = document.createElement("span"); c.className = "pill-c"; c.textContent = String(count); d.appendChild(c); }
    if (name) { const n = document.createElement("span"); n.className = "pill-n"; n.textContent = String(name).split(",")[0].slice(0, 40); d.prepend(n); }
    return w;
  };
  // Every marker's dot sits on its spot (30 Dec 23:50). Apple anchors an element at its bottom centre, and an offset of
  // minus half the dot's height moves that anchor up to the dot's centre (Apple's ImageAnnotation example: (0, -16) for a
  // 32-pixel image). The offsets had been positive, which lifted each dot a dot's height above its place.
  const stationEl = (label, cls) => {
    const d = document.createElement("div"); d.className = "st " + (cls || "");
    const dot = document.createElement("span"); dot.className = "st-dot"; d.appendChild(dot);
    if (label) { const t = document.createElement("span"); t.className = "st-label"; t.textContent = label; d.appendChild(t); }
    return d;
  };
  // With a country (the brief's, 30 Dec), only a result in that country counts ("Snow monkey park" had landed in America).
  // With `strict` (a brief's or the team's place, his ask 30 Dec 21:48), a result counts only when its name is among the
  // words given, or they are its name, and a whole country only when the country itself was named: "Ski areas in Japan"
  // had pinned a street in Tokyo.
  const fold = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function named(h, q) {
    const n = fold(h.name), w = " " + fold(q) + " ", first = fold(String(q).split(",")[0]);
    if (!n) return false;
    const isCountry = h.country && fold(h.country) === n;
    if (isCountry) return first === n;
    return w.includes(" " + n + " ") || n.includes(first);
  }
  async function findCity(name, cc, strict) {
    try {
      const r = await new mk.Search({ includePointsOfInterest: false }).search(String(name));
      const ps = ((r && r.places) || []).filter((x) => !cc || String(x.countryCode || "").toUpperCase() === cc);
      const h = strict ? ps.find((x) => named(x, name)) : ps[0];
      return h && h.coordinate ? h.coordinate : null;
    } catch (_) { return null; }
  }
  async function findStation(name) {
    try {
      const r = await new mk.Search({ includePointsOfInterest: true }).search(String(name));
      const h = r && r.places && r.places.find((p) => /station|rail|amtrak|train/i.test([p.name, p.pointOfInterestCategory].join(" ")));
      return h && h.coordinate ? h.coordinate : null;
    } catch (_) { return null; }
  }
  const byId = {};
  let edgeWired = false;

  function inView(as) {
    try { const r = map.region.toBoundingRegion(), w = r.westLongitude, e = r.eastLongitude;
      return as.some((a) => { const c = a.coordinate; return c.latitude <= r.northLatitude && c.latitude >= r.southLatitude && (w <= e ? c.longitude >= w && c.longitude <= e : c.longitude >= w || c.longitude <= e); });
    } catch (_) { return false; }
  }
  // Moving the map by hand tells the page, once per gesture, so its sheet can shrink out of the way (30 Dec).
  { const host = document.getElementById("map"); let down = null, told = false, wt = 0;
    const moved = () => { if (document.body.classList.contains("explore")) tell({ type: "map-move" }); };
    if (host) {
      host.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; told = false; }, { passive: true });
      host.addEventListener("pointermove", (e) => { if (!down || told) return; if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) { told = true; moved(); } }, { passive: true });
      addEventListener("pointerup", () => { down = null; }, { passive: true }); addEventListener("pointercancel", () => { down = null; }, { passive: true });
      host.addEventListener("wheel", () => { const n = Date.now(); if (n - wt > 800) { wt = n; moved(); } }, { passive: true });
    } }
  async function explore(d) {
    if (!map) { pending = d; return; }
    const gen = ++drawGen, stale = () => gen !== drawGen;
    const MT = mk.Map && mk.Map.MapTypes; if (MT && MT.MutedStandard) map.mapType = MT.MutedStandard;
    const CS = mk.Map && mk.Map.ColorSchemes; if (CS) map.colorScheme = d.dark ? CS.Dark : CS.Light;
    document.body.classList.toggle("dark", !!d.dark);
    if (overlaysOn()) map.removeOverlays(map.overlays);
    map.removeAnnotations(shown); shown = [];
    for (const k of Object.keys(byId)) delete byId[k];
    const home = d.home ? await findCity(d.home) : null;
    if (stale()) return;
    const missing = [], CM = mk.Annotation && mk.Annotation.CollisionMode;
    for (const s of d.stops) {
      const at = (s.at ? await findStation(s.at) : null) || await findCity(s.q || s.name, s.cc || "", s.kind === "trip" || s.kind === "explore");
      if (stale()) return;
      if (!at) { missing.push(s.id); continue; }
      const pill = s.kind === "train";
      const el = pill ? pillEl(s.label, s.title || s.name) : stationEl(s.label || s.name, s.kind === "saved" ? "st-saved" : s.kind === "explore" ? "st-explore" : "");
      const a = new mk.Annotation(at, () => el, { title: s.name, anchorOffset: new DOMPoint(0, pill ? -5 : -7),
        clusteringIdentifier: pill ? "places" : null, ...(CM ? { collisionMode: CM.Circle } : {}), displayPriority: 750 });
      a.data = { id: s.id, minutes: s.minutes || 0 }; a._el = el; byId[s.id] = a;
      if (a.addEventListener) { a.addEventListener("select", () => el.classList.add("on")); a.addEventListener("deselect", () => el.classList.remove("on")); }
      shown.push(a);
    }
    const items = shown.slice();
    if (d.here) { const y = new mk.Annotation(new mk.Coordinate(d.here[0], d.here[1]), () => stationEl("You", "st-you"), { title: "You", anchorOffset: new DOMPoint(0, -9), enabled: false, displayPriority: 1000 }); y.data = { here: true }; shown.push(y); }
    if (home) { const h = new mk.Annotation(home, () => stationEl("Home", "st-home"), { title: "Home", anchorOffset: new DOMPoint(0, -10), enabled: false, displayPriority: 1000 }); h.data = { home: true }; shown.push(h); }
    // A change of way keeps the view when some of the new pins are already in it (his recording 30 Dec: it re-zoomed on
    // every swipe); otherwise it moves to them, smoothly.
    const keep = d.keep && inView(items.length ? items : shown);
    // On a trip, the map frames the trip's places and home sits at the edge (30 Dec); on Explore, home is in the view.
    const fit = d.homeEdge && items.length ? shown.filter((a) => !(a.data && a.data.home)) : shown;
    if (shown.length && !keep) map.showItems(fit, { animate: !!d.keep, padding: { top: 60, right: 40, bottom: d.bottom || 220, left: d.left || 40 } });
    edgeHome = d.homeEdge && home ? { at: home, label: d.home.split(",")[0], bottom: d.bottom || 0 } : null;
    setTimeout(edgeChip, 60);
    if (!edgeWired && map.addEventListener) { edgeWired = true; map.addEventListener("region-change-end", edgeChip); }
    say(shown.length ? "" : "Add a home city on You, or a trip, to see your map.");
    tell({ type: "explore-shown", shown: items.length, home: !!home, missing });
  }
  // The trip's own line (board 15; notice v13): the stops come with their coordinates from the plan, so nothing is
  // searched and no place name goes to Apple; MapKit draws them on the device. Each stop is a station on the line, in
  // the About page's style: booked legs solid, tentative dashed, flights grey.
  const tripOn = () => { const m = /^pilot-(\d{4})-(\d{2})-v(\d+)$/.exec(String(CFG.NOTICE_VERSION || "")); return !!m && (m[1] + m[2] > "202612" || (m[1] + m[2] === "202612" && Number(m[3]) >= 13)); };
  const LINE = { rail: "#2f6f4e", air: "#8e8e93", other: "#0071e3" };
  async function trip(d) {
    if (!map) { pending = d; return; }
    const gen = ++drawGen;
    const MT = mk.Map && mk.Map.MapTypes; if (MT && MT.MutedStandard) map.mapType = MT.MutedStandard;
    const CS = mk.Map && mk.Map.ColorSchemes; if (CS) map.colorScheme = d.dark ? CS.Dark : CS.Light;
    document.body.classList.toggle("dark", !!d.dark);
    if (overlaysOn()) map.removeOverlays(map.overlays);
    map.removeAnnotations(shown); shown = [];
    for (const k of Object.keys(byId)) delete byId[k];
    const C = (p) => new mk.Coordinate(p[0], p[1]);
    const lines = [];
    if (mk.PolylineOverlay && mk.Style) for (const l of d.lines) {
      const kind = l.by === "air" ? "air" : /^(rail|train)$/.test(l.by) ? "rail" : "other";
      lines.push(new mk.PolylineOverlay(l.path.map(C), { style: new mk.Style({ strokeColor: LINE[kind], lineWidth: kind === "air" ? 3 : 5, lineCap: "round",
        lineDash: l.booked ? [] : (kind === "air" ? [2, 8] : [10, 8]), strokeOpacity: 0.95 }) }));
    }
    if (lines.length) map.addOverlays(lines);
    for (const s of d.stops) {
      const el = stationEl(s.name, "st-trip" + (s.booked ? " st-booked" : s.picked ? " st-picked" : "") + (s.ends ? " st-end" : ""));
      const a = new mk.Annotation(C(s.at), () => el, { title: s.name, anchorOffset: new DOMPoint(0, s.ends ? -8 : -7), displayPriority: s.ends ? 1000 : 750 });
      a.data = { id: s.id }; a._el = el; byId[s.id] = a;
      if (a.addEventListener) { a.addEventListener("select", () => el.classList.add("on")); a.addEventListener("deselect", () => el.classList.remove("on")); }
      shown.push(a);
    }
    // Places the team suggests (notice v20): searched by name and shown hollow, as being explored.
    if (Array.isArray(d.explore) && d.explore.length && noticeOk(20)) for (const x of d.explore) {
      const at = await findCity(x.name, "", true); if (gen !== drawGen) return; if (!at) continue;
      const el = stationEl(x.label, "st-explore");
      const a = new mk.Annotation(at, () => el, { title: x.name, anchorOffset: new DOMPoint(0, -7), displayPriority: 700 });
      a.data = { id: x.id }; a._el = el; byId[x.id] = a;
      if (a.addEventListener) { a.addEventListener("select", () => el.classList.add("on")); a.addEventListener("deselect", () => el.classList.remove("on")); }
      shown.push(a);
    }
    edgeHome = null; edgeChip();
    if (shown.length) map.showItems(shown, { animate: false, padding: { top: 40, right: 90, bottom: d.bottom || 40, left: 40 } });
    say(""); tell({ type: "trip-shown", shown: shown.length });
  }
  const overlaysOn = () => map && Array.isArray(map.overlays) && map.overlays.length && typeof map.removeOverlays === "function";
  // Places close together gather into one pill (his recording: 1 h 37 and 1 h 25 sat on top of each other).
  function clusters() {
    if (!map || map._clusters) return; map._clusters = true;
    // A group says what's in it (his recording 21 Dec 21:52: "3 places" told him nothing): the range of times, then how
    // many places, e.g. "1 h 25–1 h 58 · 3".
    const hm = (m) => Math.floor(m / 60) ? Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : "") : m + " min";
    map.annotationForCluster = (c) => {
      const ms = (c.memberAnnotations || []).map((x) => x.data && x.data.minutes).filter((x) => x > 0).sort((a, b) => a - b), n = (c.memberAnnotations || []).length;
      const range = ms.length ? (ms[0] === ms[ms.length - 1] ? hm(ms[0]) : hm(ms[0]) + "–" + hm(ms[ms.length - 1])) : n + " places";
      const a = new mk.Annotation(c.coordinate, () => pillEl(range, "", "pill-cluster", n), { title: n + " places", anchorOffset: new DOMPoint(0, -5) });
      a.data = { cluster: true }; return a;
    };
  }
  // I know where (his ask 29 Dec 11:14; notice v18): the place he typed goes to Apple's search; the map draws the way
  // there from where he is (or home) and tells the page the two points, to measure the distance. Nothing is kept.
  async function dest(d) {
    if (!map) { pending = d; return; }
    const gen = ++drawGen;
    if (overlaysOn()) map.removeOverlays(map.overlays);
    map.removeAnnotations(shown); shown = [];
    const from = d.here ? new mk.Coordinate(d.here[0], d.here[1]) : (d.home ? await findCity(d.home) : null);
    const to = await findCity(d.name);
    if (gen !== drawGen) return;
    if (!to) { tell({ type: "dest-missing", name: d.name }); return; }
    const a = new mk.Annotation(to, () => stationEl(d.name.split(",")[0], "st-trip st-end"), { title: d.name, anchorOffset: new DOMPoint(0, -8), displayPriority: 1000 });
    shown.push(a);
    if (from) {
      const f = new mk.Annotation(from, () => stationEl(d.here ? "You" : "Home", d.here ? "st-you" : "st-home"), { title: "From", anchorOffset: new DOMPoint(0, d.here ? -9 : -10), enabled: false, displayPriority: 1000 });
      shown.push(f);
      if (mk.PolylineOverlay && mk.Style) map.addOverlays([new mk.PolylineOverlay([from, to], { style: new mk.Style({ strokeColor: "#d6452f", lineWidth: 6, lineCap: "round", strokeOpacity: 0.95 }) })]);
    }
    map.showItems(shown, { animate: true, padding: { top: 60, right: 60, bottom: d.bottom || 260, left: d.left || 60 } });
    tell({ type: "dest-found", name: d.name, at: [to.latitude, to.longitude], ...(from ? { from: [from.latitude, from.longitude] } : {}) });
  }
  let wantPick = false, wired = false;
  function pickable() {
    wantPick = true; if (wired || !map) return; wired = true;
    map.addEventListener("select", (e) => { const a = e.annotation; if (!a) return;
      if (a.memberAnnotations && a.memberAnnotations.length) { map.showItems(a.memberAnnotations, { animate: true, padding: { top: 160, right: 60, bottom: 240, left: 60 } }); return; }
      if (a.data && a.data.id) tell({ type: "pick", id: a.data.id }); });
  }
  const exploreOf = (v) => (Array.isArray(v) ? v : []).slice(0, 8).filter((x) => x && typeof x.name === "string" && /^x\d+$/.test(String(x.id)))
    .map((x) => ({ id: String(x.id), name: String(x.name).slice(0, 80), label: String(x.name).split(",")[0].slice(0, 40) }));
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    const d = e.data;
    const num = (v, lim) => Number.isFinite(v) && Math.abs(v) <= lim;
    const pt = (p) => Array.isArray(p) && num(p[0], 90) && num(p[1], 180) ? [p[0], p[1]] : null;
    if (d && d.type === "pins" && Array.isArray(d.pins)) show(d.pins.slice(0, 60));
    if (d && d.type === "explore" && Array.isArray(d.stops)) { document.body.classList.add("explore"); pickable(); clusters(); explore({ here: pt(d.here), home: d.home ? String(d.home).slice(0, 80) : "", dark: d.dark === true, bottom: Number(d.bottom) > 0 ? Math.min(420, Number(d.bottom)) : 0, left: Number(d.left) > 0 ? Math.min(520, Number(d.left)) : 0, keep: d.keep === true,
      stops: d.stops.slice(0, 22).map((x) => ({ id: String(x.id), name: String(x.name).slice(0, 80), kind: String(x.kind), label: x.label ? String(x.label).slice(0, 60) : "", title: x.title ? String(x.title).slice(0, 60) : "", at: x.at ? String(x.at).slice(0, 80) : "", minutes: Number.isInteger(x.minutes) ? x.minutes : 0 })) }); }
    if (d && d.type === "trip" && Array.isArray(d.stops) && Array.isArray(d.lines)) {
      if (!tripOn()) { say("The map starts with the next notice."); return; }
      document.body.classList.add("explore"); pickable();
      trip({ dark: d.dark === true, bottom: Number(d.bottom) > 0 ? Math.min(560, Number(d.bottom)) : 0, explore: exploreOf(d.explore),
        stops: d.stops.slice(0, 40).map((x) => ({ id: String(x.id), name: String(x.name).slice(0, 90), at: pt(x.at), booked: x.booked === true, picked: x.picked === true, ends: x.ends === true })).filter((x) => x.at),
        lines: d.lines.slice(0, 40).map((x) => ({ path: (Array.isArray(x.path) ? x.path.slice(0, 30) : []).map(pt).filter(Boolean), by: String(x.by || "").toLowerCase().slice(0, 12), booked: x.booked === true })).filter((x) => x.path.length >= 2) });
    }
    // The Trip tab before there's a plan (his pick 30 Dec 16:48; notice v19): the trip's home city and the cities its brief
    // names go to Apple's search, as on Explore, and show as stations. Nothing else about the trip comes with them.
    if (d && d.type === "trip-brief" && Array.isArray(d.places)) {
      const m19 = /^pilot-(\d{4})-(\d{2})-v(\d+)$/.exec(String(CFG.NOTICE_VERSION || "")); const ok = !!m19 && (m19[1] + m19[2] > "202612" || (m19[1] + m19[2] === "202612" && Number(m19[3]) >= 19));
      if (!ok) { say("The map starts with the next notice."); return; }
      document.body.classList.add("explore"); pickable();
      explore({ here: null, home: d.home ? String(d.home).slice(0, 80) : "", dark: d.dark === true, bottom: Number(d.bottom) > 0 ? Math.min(560, Number(d.bottom)) : 0, left: 0, keep: false,
        homeEdge: true,
        stops: d.places.slice(0, 12).map((p, i) => { const o = typeof p === "string" ? { name: p } : (p || {}), n = String(o.name || "").slice(0, 80);
            const cc = /^[A-Z]{2}$/.test(String(o.cc || "")) ? String(o.cc) : "", region = o.region ? String(o.region).slice(0, 60) : "";
            return { id: "b" + i, name: n, q: [n, region].filter(Boolean).join(", "), cc, kind: "trip", label: n.split(",")[0].slice(0, 40), title: n.slice(0, 60), at: "", minutes: 0 }; }).filter((x) => x.name)
          .concat(noticeOk(20) ? exploreOf(d.explore).map((x) => ({ id: x.id, name: x.name, kind: "explore", label: x.label, title: x.name, at: "", minutes: 0 })) : []) });
    }
    if (d && d.type === "dest" && typeof d.name === "string") {
      const m = /^pilot-(\d{4})-(\d{2})-v(\d+)$/.exec(String(CFG.NOTICE_VERSION || "")); const on = !!m && (m[1] + m[2] > "202612" || (m[1] + m[2] === "202612" && Number(m[3]) >= 18));
      if (on) dest({ name: String(d.name).slice(0, 80), here: pt(d.here), home: d.home ? String(d.home).slice(0, 80) : "", bottom: Number(d.bottom) > 0 ? Math.min(420, Number(d.bottom)) : 260, left: Number(d.left) > 0 ? Math.min(520, Number(d.left)) : 0 });
    }
    if (d && d.type === "fit" && map && Array.isArray(d.ids)) { const a = d.ids.map((i) => byId[i]).filter(Boolean); if (a.length) map.showItems(a, { animate: true, padding: { top: 60, right: 90, bottom: 60, left: 60 } }); }
    if (d && d.type === "select" && map && byId[d.id]) {
      const a = byId[d.id];
      try { map.setCenterAnimated(a.coordinate, true); } catch (_) { /* older MapKit */ }
      if (mk.CoordinateRegion && mk.CoordinateSpan && map.region && map.region.span && map.region.span.latitudeDelta > 1.2) {
        try { map.setRegionAnimated(new mk.CoordinateRegion(a.coordinate, new mk.CoordinateSpan(1.2, 1.2)), true); } catch (_) { /* keep the view */ } }
      setTimeout(() => { map.selectedAnnotation = a; }, 450);
    }
  });
  tell({ type: "map-hello" });
})();
