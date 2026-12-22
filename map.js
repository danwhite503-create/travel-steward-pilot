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
  let mk = null, map = null, pending = null;

  window.initMapKit = function () {
    mk = window.mapkit || null;
    if (!mk || !mk.Map) { say("The map couldn't load just now."); tell({ type: "map-failed" }); return; }
    map = new mk.Map("map", { showsPointsOfInterest: false, isRotationEnabled: false });
    say("");
    tell({ type: "map-ready" });
    if (pending) { const p = pending; pending = null; Array.isArray(p) ? show(p) : explore(p); }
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
  async function show(pins) {
    if (!map) { pending = pins; return; }
    map.removeAnnotations(shown); shown = [];
    const missing = [];
    for (const p of pins) {
      const at = await find(p);
      if (!at) { missing.push(p.id); continue; }
      const a = new mk.MarkerAnnotation(at, { title: p.name, subtitle: p.hotel ? "Your stay" : [p.area, p.kindLabel].filter(Boolean).join(" · "),
        glyphText: p.hotel ? "★" : "", color: p.hotel ? "#1d1d1f" : (p.kind === "eat" ? "#c9341c" : p.kind === "drink" ? "#7a3fb0" : "#0071e3") });
      a.data = { id: p.id };
      shown.push(a);
    }
    if (shown.length) map.showItems(shown, { animate: false, padding: { top: 48, right: 32, bottom: 32, left: 32 } });
    say(shown.length ? "" : "None of these places could be found on the map.");
    tell({ type: "map-shown", shown: shown.length, missing });
  }
  // Explore (his pick 21 Dec 19:51, "Behind"; mockup 14): a muted map behind Arlo's box, home as a capsule station
  // and a line out to each place on his trips and saved lists. Only city names go to Apple's search; nothing it
  // finds comes back but a place's id when he taps it.
  const station = (big, label, dark) => () => {
    const d = document.createElement("div");
    d.className = "st" + (big ? " st-home" : "") + (dark ? " st-past" : "");
    const dot = document.createElement("span"); dot.className = "st-dot"; d.appendChild(dot);
    const t = document.createElement("span"); t.className = "st-label"; t.textContent = label; d.appendChild(t);
    return d;
  };
  async function findCity(name) {
    try {
      const r = await new mk.Search({ includePointsOfInterest: false }).search(String(name));
      const h = r && r.places && r.places[0];
      return h && h.coordinate ? h.coordinate : null;
    } catch (_) { return null; }
  }
  let overlays = [];
  async function explore(d) {
    if (!map) { pending = d; return; }
    const MT = mk.Map && mk.Map.MapTypes; if (MT && MT.MutedStandard) map.mapType = MT.MutedStandard;
    map.removeAnnotations(shown); shown = [];
    if (overlays.length) map.removeOverlays(overlays); overlays = [];
    const home = d.home ? await findCity(d.home) : null;
    const missing = [];
    for (const s of d.stops) {
      const at = await findCity(s.name);
      if (!at) { missing.push(s.id); continue; }
      const a = new mk.Annotation(at, station(false, s.label || s.name, s.kind === "past"), { title: s.name, anchorOffset: new DOMPoint(0, 7) });
      a.data = { id: s.id };
      shown.push(a);
      if (home && mk.PolylineOverlay && mk.Style) overlays.push(new mk.PolylineOverlay([home, at], { style: new mk.Style({ strokeColor: s.kind === "past" ? "#8e8e93" : "#d6452f", lineWidth: 5, lineCap: "round" }) }));
    }
    if (home) { const h = new mk.Annotation(home, station(true, "Home", false), { title: "Home", anchorOffset: new DOMPoint(0, 10) }); h.data = { home: true }; shown.push(h); }
    if (overlays.length) map.addOverlays(overlays);
    if (shown.length) map.showItems(shown, { animate: false, padding: { top: 56, right: 40, bottom: 72, left: 40 } });
    say(shown.length ? "" : "Add a home city on You, or a trip, to see your map.");
    tell({ type: "explore-shown", shown: shown.length - (home ? 1 : 0), home: !!home, missing });
  }
  let wantPick = false, wired = false;
  function pickable() {
    wantPick = true; if (wired || !map) return; wired = true;
    map.addEventListener("select", (e) => { const a = e.annotation; if (a && a.data && a.data.id) tell({ type: "pick", id: a.data.id }); });
  }
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    const d = e.data;
    if (d && d.type === "pins" && Array.isArray(d.pins)) show(d.pins.slice(0, 60));
    if (d && d.type === "explore" && Array.isArray(d.stops)) { document.body.classList.add("explore"); pickable(); explore({ home: d.home ? String(d.home).slice(0, 80) : "", stops: d.stops.slice(0, 22).map((x) => ({ id: String(x.id), name: String(x.name).slice(0, 80), kind: String(x.kind), label: x.label ? String(x.label).slice(0, 60) : "" })) }); }
  });
  tell({ type: "map-hello" });
})();
