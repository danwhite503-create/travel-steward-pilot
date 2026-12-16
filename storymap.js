// The storybook trip map (D-591; built 16 Dec on his "Move sequentially through all of these").
// Drawn in the browser from two things only: public geography on this site (geo/*.json: Natural Earth 1:10m land,
// lakes, country and state lines; no trip or person data) and the coordinates the plan already holds on its parts
// (places: [{name, lat, lng}], D-566). Nothing new leaves the page: geography loads from this site, and the city
// circles are small views of the same OpenStreetMap tiles the trip map already shows (privacy notice v6).
// The poster band art is drawn by kind for a few places (storyart.js); anywhere else gets the plain landscape.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg", W = 390, MAP = [0, 150, 390, 600], Q = 1000, STEP = 10;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const tiles = new Map();
  async function tile(key) {
    if (!tiles.has(key)) tiles.set(key, fetch("geo/" + key + ".json", { credentials: "omit" }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    return tiles.get(key);
  }
  async function geography(b) {
    const keys = [];
    for (let x = Math.floor(b[0] / STEP) * STEP; x <= b[2]; x += STEP) for (let y = Math.floor(b[1] / STEP) * STEP; y <= b[3]; y += STEP) keys.push(x + "_" + y);
    const got = await Promise.all(keys.slice(0, 16).map(tile));
    const out = { land: [], lake: [], adm0: [], adm1: [] };
    for (const t of got) if (t) for (const k of Object.keys(out)) for (const r of t[k] || []) out[k].push(r);
    return out;
  }
  // Projection with an optional rotation about the frame's centre.
  function Proj(lon0, lat0, K, x0, y0, rot) {
    const c = Math.cos(lat0 * Math.PI / 180), cr = Math.cos(rot * Math.PI / 180), sr = Math.sin(rot * Math.PI / 180);
    const f = (lon, lat) => { const dx = (lon - lon0) * c * K, dy = -(lat - lat0) * K; return [x0 + dx * cr - dy * sr, y0 + dx * sr + dy * cr]; };
    f.inv = (x, y) => { const dx = x - x0, dy = y - y0, ux = dx * cr + dy * sr, uy = -dx * sr + dy * cr; return [lon0 + ux / (c * K), lat0 - uy / K]; };
    f.box = (r) => { const p = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].map(([x, y]) => f.inv(x, y)); return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]; };
    f.rot = rot; f.K = K; return f;
  }
  // Tightest frame for the route inside box; a rotation (up to 20°) must buy at least 0.6% zoom per degree.
  function autoFrame(pts, box) {
    const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length, lon0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const bw = box[2] - box[0], bh = box[3] - box[1]; let best = null;
    for (let r = -20; r <= 20; r += 2) {
      const P = Proj(lon0, lat0, 1, 0, 0, r), q = pts.map((p) => P(p[0], p[1]));
      const w = Math.max(...q.map((p) => p[0])) - Math.min(...q.map((p) => p[0])) || 1e-9, h = Math.max(...q.map((p) => p[1])) - Math.min(...q.map((p) => p[1])) || 1e-9;
      const K = Math.min(bw / w, bh / h, 4000), s = K * (1 - 0.006 * Math.abs(r));
      if (!best || s > best.s) best = { s, r, K, q };
    }
    const q = best.q, cx = (Math.max(...q.map((p) => p[0])) + Math.min(...q.map((p) => p[0]))) / 2 * best.K, cy = (Math.max(...q.map((p) => p[1])) + Math.min(...q.map((p) => p[1]))) / 2 * best.K;
    return Proj(lon0, lat0, best.K, (box[0] + box[2]) / 2 - cx, (box[1] + box[3]) / 2 - cy, best.r);
  }
  function clipPoly(pts, r) {
    const pass = (p, ins, cut) => { const o = []; for (let i = 0; i < p.length; i++) { const a = p[(i + p.length - 1) % p.length], b = p[i]; if (ins(b)) { if (!ins(a)) o.push(cut(a, b)); o.push(b); } else if (ins(a)) o.push(cut(a, b)); } return o; };
    const cx = (X) => (a, b) => [X, a[1] + (b[1] - a[1]) * (X - a[0]) / ((b[0] - a[0]) || 1e-9)], cy = (Y) => (a, b) => [a[0] + (b[0] - a[0]) * (Y - a[1]) / ((b[1] - a[1]) || 1e-9), Y];
    for (const [ins, cut] of [[(p) => p[0] >= r[0], cx(r[0])], [(p) => p[0] <= r[2], cx(r[2])], [(p) => p[1] >= r[1], cy(r[1])], [(p) => p[1] <= r[3], cy(r[3])]]) { pts = pass(pts, ins, cut); if (!pts.length) break; }
    return pts;
  }
  function clipLine(pts, r) {
    const runs = []; let cur = [];
    for (const p of pts) { const ins = p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3]; if (ins) cur.push(p); else if (cur.length) { cur.push(p); runs.push(cur); cur = []; } }
    if (cur.length) runs.push(cur); return runs.filter((x) => x.length > 1);
  }
  const d = (pts, close) => pts.length > 1 ? "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L") + (close ? " Z" : "") : "";
  const thin = (pts, t) => pts.filter((p, i) => !i || Math.abs(p[0] - pts[i - 1][0]) >= t || Math.abs(p[1] - pts[i - 1][1]) >= t);
  function rounded(P, r) {
    let s = "M" + P[0][0].toFixed(1) + " " + P[0][1].toFixed(1);
    for (let i = 1; i < P.length - 1; i++) {
      const tw = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = Math.min(r / L, 0.45); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
      const a = tw(P[i], P[i - 1]), b = tw(P[i], P[i + 1]);
      s += " L" + a[0].toFixed(1) + " " + a[1].toFixed(1) + " Q" + P[i][0].toFixed(1) + " " + P[i][1].toFixed(1) + " " + b[0].toFixed(1) + " " + b[1].toFixed(1);
    }
    const z = P[P.length - 1]; return s + " L" + z[0].toFixed(1) + " " + z[1].toFixed(1);
  }
  const textW = (t, fs) => [...String(t)].reduce((w, ch) => w + (ch === " " ? 0.27 : /[A-Z]/.test(ch) ? 0.66 : /\d/.test(ch) ? 0.55 : 0.5), 0) * fs;
  const over = (a, b) => !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
  function Placer(bounds) {
    const boxes = [];
    return {
      boxes, occupy: (b) => boxes.push(b),
      place(x, y, text, fs, r0) {
        const w = textW(text, fs), h = fs; let best = null;
        for (const [tx, ty, a] of [[x + r0 + 3, y + h * 0.35, "start"], [x, y + r0 + h + 1, "middle"], [x - r0 - 3, y + h * 0.35, "end"], [x, y - r0 - 4, "middle"]]) {
          const x0 = a === "start" ? tx : a === "end" ? tx - w : tx - w / 2, b = [x0, ty - h * 0.8, x0 + w, ty + h * 0.25];
          let cost = boxes.reduce((s, o) => s + Math.max(0, Math.min(b[2], o[2]) - Math.max(b[0], o[0])) * Math.max(0, Math.min(b[3], o[3]) - Math.max(b[1], o[1])), 0);
          if (b[0] < bounds[0] || b[1] < bounds[1] || b[2] > bounds[2] || b[3] > bounds[3]) cost += 1e5;
          if (!best || cost < best.cost) best = { cost, tx, ty, a, b };
          if (!cost) break;
        }
        boxes.push(best.b); return best;
      }
    };
  }
  const label = (p, text, fs, fill, weight) => '<text x="' + p.tx.toFixed(1) + '" y="' + p.ty.toFixed(1) + '" text-anchor="' + p.a + '" class="sm-label" font-size="' + fs + '"' + (weight ? ' font-weight="' + weight + '"' : "") + ' fill="' + (fill || "#4a3826") + '">' + esc(text) + "</text>";
  const TRANSPORT = new Set(["rail", "air", "bus", "coach", "ferry", "drive", "car", "train", "transit"]);
  const km = (a, b) => Math.hypot((a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180), a.lat - b.lat) * 111;
  const near = (a, b, k) => km(a, b) < (k || 15);  // a city: places within 15 km; a repeated stop: within 2 km
  // The trip's shape from its parts: transport parts in order give the route; everything else gives the city circles.
  function shape(legs) {
    const ok = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
    const route = [], modes = [];
    for (const g of legs) if (TRANSPORT.has(String(g.by || "").toLowerCase())) for (const p of (g.places || []).filter(ok)) {
      if (!route.length || !near(route[route.length - 1], p, 2)) { route.push(p); modes.push(String(g.by).toLowerCase()); }
    }
    const spots = []; for (const g of legs) if (!TRANSPORT.has(String(g.by || "").toLowerCase())) for (const p of (g.places || []).filter(ok)) spots.push({ p, g });
    if (route.length < 2) for (const s of spots) if (!route.length || !near(route[route.length - 1], s.p, 2)) { route.push(s.p); modes.push("stay"); }
    const clusters = [];
    for (const s of spots) { const c = clusters.find((k) => near(k.c, s.p)); if (c) c.items.push(s); else clusters.push({ c: s.p, items: [s] }); }
    clusters.sort((a, b) => b.items.length - a.items.length);
    return { route, modes, cities: clusters.slice(0, 2) };
  }
  // A place's name for a circle: the route stop nearest the cluster, else its first place.
  const clean = (n) => String(n).split(",")[0].replace(/ (Central|Centralstation|Centralen|Station|Hbf|C|H)$/i, "").trim();
  const cityName = (cl, route) => { const r = route.find((p) => near(p, cl.c)); return clean((r || cl.c).name).slice(0, 18); };

  async function render(host, opts) {
    const { legs, title, sub, line, onCity } = opts;
    const sh = shape(legs || []);
    if (sh.route.length < 2 && !sh.cities.length) { host.hidden = true; return null; }
    const two = sh.cities.length > 1, R = two ? 80 : 90;
    const circles = sh.cities.map((cl, i) => ({ cl, r: R, cy: 600 - R - 30, cx: two ? (i ? 296 : 94) : 290 }));
    const routeBox = [40, 222, 350, (circles.length ? circles[0].cy - R : 560) - 26];
    const pts = sh.route.length ? sh.route.map((p) => [p.lng, p.lat]) : sh.cities.map((c) => [c.c.lng, c.c.lat]);
    if (pts.length === 1) pts.push([pts[0][0] + 0.05, pts[0][1] + 0.05]);
    const P = autoFrame(pts, routeBox), gb = P.box([MAP[0] - 20, MAP[1] - 20, MAP[2] + 20, MAP[3] + 20]);
    const geo = await geography(gb);
    const proj = (q) => P(q[0] / Q, q[1] / Q), CR = [MAP[0] - 20, MAP[1] - 20, MAP[2] + 20, MAP[3] + 20];
    const poly = (rs) => rs.map((r) => d(thin(clipPoly(r.map(proj), CR), 0.4), true)).filter(Boolean).map((x) => '<path d="' + x + '"/>').join("");
    const lines = (rs) => rs.flatMap((r) => clipLine(r.map(proj), CR)).map((x) => '<path d="' + d(thin(x, 0.4), false) + '"/>').join("");
    const landD = poly(geo.land);
    // Sorting cities left to right so the circles sit under them.
    circles.sort((a, b) => P(a.cl.c.lng, a.cl.c.lat)[0] - P(b.cl.c.lng, b.cl.c.lat)[0]).forEach((c, i) => { c.cx = two ? (i ? 296 : 94) : 290; });
    const pl = Placer(MAP);
    pl.occupy([210, 152, 390, 166]);
    for (const c of circles) pl.occupy([c.cx - c.r, c.cy - c.r, c.cx + c.r, c.cy + c.r + 16]);
    const S = sh.route.map((p) => P(p.lng, p.lat));
    for (let i = 0; i < S.length - 1; i++) { const n = Math.max(1, Math.round(Math.hypot(S[i + 1][0] - S[i][0], S[i + 1][1] - S[i][1]) / 8)); for (let j = 0; j <= n; j++) { const x = S[i][0] + (S[i + 1][0] - S[i][0]) * j / n, y = S[i][1] + (S[i + 1][1] - S[i][1]) * j / n; pl.occupy([x - 4, y - 4, x + 4, y + 4]); } }
    let north = "";
    if (Math.abs(P.rot) > 0.5) { pl.occupy([353, 178, 379, 213]); north = '<g data-mark="north" transform="translate(366 200) rotate(' + P.rot.toFixed(1) + ')"><circle r="11" fill="#fbf4e2" stroke="#7a4b2a"/><path d="M0 -8 L4 3 L0 1 L-4 3 Z" fill="#c0392b"/></g><text x="366" y="222" text-anchor="middle" class="sm-small">N</text>'; }
    // The route: rail and stays as the cased red metro line; flights dashed grey; buses dashed red.
    let route = "";
    if (S.length > 1) {
      const rd = rounded(S, 10);
      route = '<path d="' + rd + '" class="sm-case"/>';
      for (let i = 0; i < S.length - 1; i++) {
        const m = sh.modes[i + 1] || "rail", seg = d([S[i], S[i + 1]], false);
        route += '<path d="' + seg + '" class="sm-line sm-' + (m === "air" ? "air" : /bus|coach/.test(m) ? "bus" : "rail") + '"/>';
      }
    }
    let marks = "";
    S.forEach((s, i) => {
      const p = sh.route[i], end = i === 0 || i === S.length - 1;
      if (end) {
        const name = clean(p.name).toUpperCase().slice(0, 18), w = name.length * 8 + 18; let best = null;
        for (const [ox, oy] of [[14, -10], [-w - 14, -10], [-w / 2, -38], [-w / 2, 16]]) {
          const b = [s[0] + ox, s[1] + oy, s[0] + ox + w, s[1] + oy + 20];
          const cost = pl.boxes.reduce((t, o) => t + Math.max(0, Math.min(b[2], o[2]) - Math.max(b[0], o[0])) * Math.max(0, Math.min(b[3], o[3]) - Math.max(b[1], o[1])), 0) + (b[0] < 0 || b[2] > W || b[1] < 168 ? 1e5 : 0);
          if (!best || cost < best.cost) best = { cost, b }; if (!cost) break;
        }
        pl.occupy(best.b);
        marks += '<circle cx="' + s[0].toFixed(1) + '" cy="' + s[1].toFixed(1) + '" r="8" class="sm-end"/><path data-mark="' + esc(name) + '" d="M' + best.b[0].toFixed(1) + " " + best.b[1].toFixed(1) + " h" + w + " l-6 10 l6 10 h-" + w + ' l6 -10 Z" fill="' + (i ? "#3f6d5c" : "#c0392b") + '"/><text x="' + (best.b[0] + w / 2).toFixed(1) + '" y="' + (best.b[1] + 14.5).toFixed(1) + '" text-anchor="middle" class="sm-flag">' + esc(name) + "</text>";
      } else {
        marks += '<circle data-mark="' + esc(p.name) + '" cx="' + s[0].toFixed(1) + '" cy="' + s[1].toFixed(1) + '" r="3.6" class="sm-stop"/>';
        marks += label(pl.place(s[0], s[1], String(p.name).split(",")[0].slice(0, 22), 9.5, 5), String(p.name).split(",")[0].slice(0, 22), 9.5);
      }
    });
    let conn = "";
    for (const c of circles) { const [x, y] = P(c.cl.c.lng, c.cl.c.lat), a = Math.atan2(y - c.cy, x - c.cx); conn += '<line x1="' + x.toFixed(1) + '" y1="' + y.toFixed(1) + '" x2="' + (c.cx + c.r * Math.cos(a)).toFixed(1) + '" y2="' + (c.cy + c.r * Math.sin(a)).toFixed(1) + '" class="sm-conn"/>'; }
    const art = (window.STORYART && window.STORYART.pick(sh.route.length ? sh.route : sh.cities.map((c) => c.c))) || "";
    const svg = '<svg xmlns="' + NS + '" viewBox="0 0 390 600" class="sm-svg" role="img" aria-label="' + esc("Map of the trip: " + (title || "")) + '">'
      + '<defs><filter id="sm-paper"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0.42  0 0 0 0 0.35  0 0 0 0 0.22  0 0 0 0.10 0"/><feComposite in2="SourceGraphic" operator="in"/></filter></defs>'
      + '<rect width="390" height="600" class="sm-sea"/>'
      + '<g class="sm-coast">' + landD + '</g><g class="sm-land">' + landD + '</g><g class="sm-lake">' + poly(geo.lake) + '</g>'
      + '<g class="sm-adm1">' + lines(geo.adm1) + '</g><g class="sm-adm0">' + lines(geo.adm0) + '</g>'
      + route + marks + conn + north
      + '<text x="384" y="162" text-anchor="end" class="sm-small">Natural Earth · © OpenStreetMap contributors</text>'
      + '<rect width="390" height="600" filter="url(#sm-paper)" opacity=".7" pointer-events="none"/>'
      + '<g class="sm-band"><rect width="390" height="150" class="sm-sky"/><circle cx="312" cy="92" r="50" class="sm-sun"/>' + (art || '<path d="M0 124 L50 112 L96 120 L150 104 L206 120 L268 100 L330 120 L390 106 L390 150 L0 150 Z" class="sm-hill"/>')
      + '<rect y="146" width="390" height="6" fill="#16213e"/>'
      + '<text x="18" y="90" class="sm-t1" textLength="' + Math.min(352, textW(title, 34) * 0.92).toFixed(0) + '" lengthAdjust="spacingAndGlyphs">' + esc(String(title || "").toUpperCase()) + "</text>"
      + (sub ? '<text x="18" y="116" class="sm-t2">' + esc(String(sub).toUpperCase()) + "</text>" : "")
      + (line ? '<rect x="12" y="125" width="' + Math.min(366, textW(line, 11) * 1.25 + 16).toFixed(0) + '" height="17" rx="3" fill="#16213e"/><text x="20" y="137" class="sm-t3" data-backed="1">' + esc(String(line).toUpperCase()) + "</text>" : "")
      + "</g></svg>";
    host.replaceChildren();
    host.hidden = false;
    const frame = document.createElement("div"); frame.className = "sm-frame"; frame.innerHTML = svg; host.append(frame);
    // City circles: small views of the OpenStreetMap tiles the trip map already uses, tinted for the storybook look.
    for (const c of circles) {
      const b = document.createElement("button"); b.type = "button"; b.className = "sm-circle";
      const nm = cityName(c.cl, sh.route);
      b.setAttribute("aria-label", "Open " + nm + " on the map");
      b.style.left = ((c.cx - c.r) / W * 100) + "%"; b.style.top = ((c.cy - c.r) / 600 * 100) + "%"; b.style.width = (2 * c.r / W * 100) + "%";
      const inner = document.createElement("div"); inner.className = "sm-mini"; b.append(inner);
      const tag = document.createElement("span"); tag.className = "sm-tag"; tag.textContent = nm + " ›"; b.append(tag);
      b.addEventListener("click", () => onCity && onCity(c.cl.items.map((s) => s.p)));
      frame.append(b);
      if (window.L) {
        try {
          const m = window.L.map(inner, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, tap: false });
          window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 17, referrerPolicy: "strict-origin-when-cross-origin" }).addTo(m);
          const g = window.L.featureGroup().addTo(m);
          for (const s of c.cl.items) window.L.circleMarker([s.p.lat, s.p.lng], { radius: 6, color: "#3b2a5a", weight: 2, fillColor: "#7a4fa3", fillOpacity: 0.9 }).addTo(g);
          const fit = () => { m.invalidateSize(); const bb = g.getBounds(); if (bb.isValid()) m.fitBounds(bb.pad(0.6), { maxZoom: 15 }); };
          fit(); requestAnimationFrame(fit); setTimeout(fit, 400);
          b._map = m;
        } catch (_) { /* the circle stays a plain disc */ }
      }
    }
    return { rot: P.rot, kmPx: P.K / 111, circles: circles.length, route: sh.route.length };
  }
  window.StoryMap = { render, _shape: shape, _autoFrame: autoFrame };
})();
