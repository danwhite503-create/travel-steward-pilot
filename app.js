// Pilot page v0.2 (D-538; Google sign-in, D-541). Static; talks only to the pilot's Supabase project.
// All text from the database is shown with textContent, never as HTML.
(function () {
  "use strict";
  const CFG = window.PILOT_CONFIG || {};
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const PENDING = "pilot.pendingConsent";
  const SECTIONS = [
    ["mobility", "Getting there (rail, air)"], ["lodging", "Where you stay"], ["food", "Food"],
    ["around", "Getting around"], ["events", "Events"], ["pace", "Pace"], ["values", "Values"], ["budget", "Budget"]
  ].concat(noticeAtLeast(16) ? [["interests", "What you're into"]] : []);

  // ---------- small helpers ----------
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") n.className = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v);
    }
    for (const k of kids) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return n;
  }
  // Dates are stored as YYYY-MM-DD; show them as "Tue, Mar 9, 2027", read in UTC so they never shift a day.
  function fmtDate(d) {
    if (!d) return "";
    const t = new Date(d + "T00:00:00Z");
    return isNaN(t) ? d : t.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
  function nights(a, b) {
    if (!a || !b) return null;
    const n = Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
    return isNaN(n) || n < 0 ? null : n;
  }
  // Each trip gets one of four intercity liveries once its main country is chosen: Italy, Japan, Spain and
  // France by that country; any other country one of the four, fixed by the trip's id so it never changes
  // between visits. Before a main country is chosen, the trip wears the base livery in the line colours (D-572).
  const LIVERIES = ["lv-it", "lv-jp", "lv-es", "lv-fr"];
  const BY_COUNTRY = { IT: "lv-it", JP: "lv-jp", ES: "lv-es", FR: "lv-fr" };
  function livery(id, country) {
    if (!country) return "lv-base";
    if (BY_COUNTRY[country]) return BY_COUNTRY[country];
    let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return LIVERIES[h % LIVERIES.length];
  }
  // ISO 3166 alpha-2 codes; names come from the browser, in English.
  const COUNTRY_CODES = ("AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ " +
    "DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN " +
    "KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL " +
    "PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TZ UA UG US UY UZ VA VC VE VN VU WS YE ZA ZM ZW " +
    "HK MO PR TW GL FO AW CW BM KY VI GU PF NC RE GP MQ").split(" ");
  const countryName = (() => { try { const d = new Intl.DisplayNames(["en"], { type: "region" }); return (c) => d.of(c) || c; } catch (e) { return (c) => c; } })();
  // In a sentence some names take "the" ("entry rules for the Netherlands"); lists and menus keep the bare name.
  const THE = new Set(["NL", "US", "GB", "AE", "PH", "BS", "GM", "DO", "CF", "MV", "SC", "CZ", "KY", "FO", "MH", "SB", "CK", "VG", "VI", "TC"]);
  const countryInText = (c) => { const n = countryName(c); return THE.has(String(c).toUpperCase()) && !/^the /i.test(n) && !/^Czechia$/.test(n) ? "the " + n : n; };
  // The brief of each trip, by trip id: { id, payload }. Kept as a trip item of kind "brief".
  let briefs = {};
  // Mercury's cards answered in this page load: id → what was said. Declared here, before anything can render the thread.
  const cardDone = new Map();
  const openCards = new Set(), cardRows = new Map(), tapped = new Map();   // open now; id → card; tapped, not yet told
  let plans = {};
  // What a plan amounts to (D-550): a refusal, or options that all break a hard rule, is never "ready" (D-544(1)).
  function planState(p) {
    if (!p) return null;
    if (p.status === "refused") return "refused";
    const opts = Array.isArray(p.options) ? p.options : [];
    const breaks = (o) => (Array.isArray(o.tier_a) ? o.tier_a : []).some((r) => r && r.ok === false);
    if (opts.length && opts.every(breaks)) return "breaks";
    if (p.status === "working") return "working";
    return p.status === "checked" ? "checked" : "draft";
  }
  const CHIP = { refused: ["Can't be done as asked", " bad"], breaks: ["Breaks a hard rule", " bad"], working: ["Team at work", ""], checked: ["Plan ready", " checked"], draft: ["Plan in progress", ""] };
  let travelerRows = [];
  function placesOf(p) { return (p && Array.isArray(p.places) ? p.places : []).filter(Boolean); }
  // Every place pinned down (his ask 15 Dec 23:29, "log the specific locations, incl country, state, province"): the brief
  // keeps stops [{name, region, cc}] beside places. A line reads "City, state or province, country"; "City, NY" is a US
  // state; a city on the built-in list fills in what's left out.
  const US_STATES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico" };
  const REGION_CODES = { US: US_STATES,
    CA: { ON: "Ontario", QC: "Quebec", BC: "British Columbia", AB: "Alberta", MB: "Manitoba", SK: "Saskatchewan", NS: "Nova Scotia", NB: "New Brunswick", NL: "Newfoundland and Labrador", PE: "Prince Edward Island", YT: "Yukon", NT: "Northwest Territories", NU: "Nunavut" },
    AU: { NSW: "New South Wales", VIC: "Victoria", QLD: "Queensland", WA: "Western Australia", SA: "South Australia", TAS: "Tasmania", ACT: "Australian Capital Territory", NT: "Northern Territory" } };
  const CITY_STATES = new Set(["SG", "MC", "VA", "SM", "LI", "AD", "MT", "LU", "BH", "QA", "HK", "MO"]);
  const CC_ALIAS = { usa: "US", "u.s.": "US", "u.s.a.": "US", "united states of america": "US", uk: "GB", "u.k.": "GB", britain: "GB", "great britain": "GB", england: "GB", scotland: "GB", wales: "GB", holland: "NL" };
  function ccOf(tok) {
    const t = String(tok || "").trim(), low = t.toLowerCase(); if (!t) return null;
    if (/^[A-Za-z]{2}$/.test(t) && COUNTRY_CODES.includes(t.toUpperCase())) return t.toUpperCase();
    return CC_ALIAS[low] || COUNTRY_CODES.find((c) => countryName(c).toLowerCase() === low) || null;
  }
  function regionIn(tok, cc) {
    const t = String(tok || "").trim(), up = t.toUpperCase(), low = t.toLowerCase();
    for (const [k, m] of Object.entries(REGION_CODES)) if (!cc || cc === k) { if (m[up]) return { region: m[up], cc: k }; const hit = Object.values(m).find((n) => n.toLowerCase() === low); if (hit) return { region: hit, cc: k }; }
    return { region: t || null, cc: cc || null };
  }
  function parseStop(line, fallbackCC) {
    const parts = String(line || "").split(",").map((x) => x.trim()).filter(Boolean), name = parts[0] || "", rest = parts.slice(1);
    let region = null, cc = null;
    if (rest.length === 1 && US_STATES[rest[0].toUpperCase()] && rest[0].length === 2) { region = US_STATES[rest[0].toUpperCase()]; cc = "US"; }   // "San Diego, CA" is California
    else if (rest.length) {
      cc = ccOf(rest[rest.length - 1]);
      const mid = (cc ? rest.slice(0, -1) : rest).join(", ");
      if (mid) { const r = regionIn(mid, cc); region = r.region; cc = cc || r.cc; }
    }
    if (!region || !cc) {
      const hits = (window.PILOT_CITIES || []).filter((c) => c.city.toLowerCase() === name.toLowerCase() && (!cc || c.cc === cc));
      if (hits.length === 1) { cc = cc || hits[0].cc; region = region || (REGION_CODES[hits[0].cc] && REGION_CODES[hits[0].cc][hits[0].region]) || hits[0].region || null; }
    }
    if (!cc && !rest.length && fallbackCC) cc = fallbackCC;
    return { name, region: region || null, cc: cc || null };
  }
  const stopLabel = (x) => [x.name, x.region, x.cc ? (x.cc === "US" ? "US" : countryName(x.cc)) : ""].filter(Boolean).join(", ");
  // A brief's stops, or ones read from its places for a brief saved before stops (shown, not saved, until he saves it).
  function stopsOf(p) {
    const ps = placesOf(p), st = p && Array.isArray(p.stops) ? p.stops.filter((x) => x && x.name) : [];
    if (st.length && st.length === ps.length) return st;
    const one = p && p.country && !(Array.isArray(p.also) && p.also.length) ? p.country : null;
    return ps.map((x) => parseStop(x, one));
  }
  window.__parseStop = parseStop;   // for the page tests
  const pinnedDown = (x) => !!(x && x.cc && (x.region || CITY_STATES.has(x.cc)));
  // Where a trip runs, as on a departure board: from, then each place in order.
  function stations(p) {
    const stops = [p.from, ...placesOf(p)].filter(Boolean);
    // A brief with no route yet says so, rather than "not started" (found in the recap recordings).
    const started = p && Object.keys(p).some((k) => k !== "v" && p[k] !== null && !(Array.isArray(p[k]) && !p[k].length) && p[k] !== "");
    return stops.length ? el("div", { class: "stations" }, stops.join(" → ")) : el("div", { class: "stations empty" }, started ? "Route not set yet" : "Brief not started");
  }
  // A trip's dates as a short route: departure, a line, return; nights underneath.
  function route(a, b, extra) {
    const n = nights(a, b);
    const box = el("div", { class: "route" + (a && b ? "" : " undated") },
      el("span", {}, a ? fmtDate(a) : "Dates not set"), el("span", { class: "track", "aria-hidden": "true" }), el("span", {}, b ? fmtDate(b) : ""));
    const note = [n === null ? "" : n === 1 ? "1 night" : n + " nights", extra || ""].filter(Boolean).join(", ");
    if (note) box.append(el("span", { class: "nights" }, note));
    return box;
  }
  function flash(msg, kind) {
    const f = $("#flash"); f.textContent = msg; f.className = "flash " + (kind || ""); f.hidden = false;
    clearTimeout(flash.t); flash.t = setTimeout(() => { f.hidden = true; }, 7000);
  }
  // Turn a database error into plain words. The never-kept trigger raises check_violation.
  function explain(err) {
    if (!err) return "Something went wrong.";
    const m = String(err.message || err);
    const refused = m.match(/refused, this looks like (.+?), which the pilot never keeps/);
    if (refused) return "Not saved: this looks like " + refused[1] + ", which the pilot never keeps. Please reword it.";
    if (err.code === "23514") return "Not saved: a value is outside what's allowed (for example a 2-letter nationality, or an end date before the start).";
    if (err.code === "42501") return "Not allowed: " + m.replace(/^pilot store: /, "");
    return m;
  }
  // The held agreement lives in this tab only (sessionStorage): the Google round trip returns to the same tab,
  // and another person signing in later in another tab or window can't pick it up.
  function store(k, v) { try { if (v === undefined) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function load(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }
  function download(name, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  // Small removals confirm with one button. The deletes that can't be undone confirm by pulling a lever:
  // the handle slid to the end of its track (mouse, touch or keyboard). Released early, it springs back.
  function confirmBox(text, lever, yesLabel) {
    return new Promise((resolve) => {
      const Y = $("#confirm-yes"); Y.textContent = yesLabel || "Delete"; Y.className = yesLabel ? "" : "danger";
      const L = $("#confirm-lever"), fill = $("#confirm-lever-fill"), wrap = $("#confirm-lever-wrap");
      $("#confirm-text").textContent = text;
      wrap.hidden = !lever; $("#confirm-yes").hidden = !!lever;
      const paint = () => { fill.style.width = L.value + "%"; L.setAttribute("aria-valuetext", Number(L.value) >= 100 ? "Pulled: deleting" : L.value + " percent pulled"); };
      L.value = 0; paint();
      let settled = false, pointer = false;
      const done = (ok) => {
        if (settled) return; settled = true;
        $("#confirm").hidden = true; $("#confirm-yes").hidden = false;
        $("#confirm-yes").onclick = $("#confirm-no").onclick = L.oninput = L.onchange = L.onpointerdown = L.onpointerup = L.onpointercancel = null;
        resolve(ok);
      };
      const springBack = () => { wrap.classList.add("springing"); L.value = 0; paint(); setTimeout(() => wrap.classList.remove("springing"), 300); };
      L.oninput = paint;
      L.onpointerdown = () => { pointer = true; };
      L.onpointerup = L.onpointercancel = () => { pointer = false; setTimeout(() => { if (!settled && Number(L.value) < 100) springBack(); }, 0); };
      L.onchange = () => { if (Number(L.value) >= 100) done(true); else if (!pointer) paint(); };
      $("#confirm").hidden = false;
      $("#confirm-yes").onclick = () => done(!lever);
      $("#confirm-no").onclick = () => done(false);
      (lever ? L : $("#confirm-yes")).focus();
    });
  }
  const draft = /^draft/i.test(CFG.NOTICE_VERSION || "draft");
  // Notice versions compared by number: "pilot-2026-12-v10" is after v9 (a string compare would put it before).
  // The map page carries this release's cache tag (his recording 21 Dec 21:01: Safari kept an old map.html, so the
  // previous map code ran). The tag is the one on app.js's own script line.
  const MAP_SRC = (() => { const m = /[?&]v=([\w-]+)/.exec((document.querySelector("script[src*='app.js']") || {}).src || ""); return "map.html" + (m ? "?v=" + m[1] : ""); })();
  function noticeAtLeast(n) { const m = /^pilot-(\d{4})-(\d{2})-v(\d+)$/.exec(String(CFG.NOTICE_VERSION || "")); return !!m && (m[1] + m[2] > "202612" || (m[1] + m[2] === "202612" && Number(m[3]) >= n)); }

  // ---------- config text ----------
  for (const n of $$("[data-cfg]")) n.textContent = CFG[n.dataset.cfg] || n.textContent;
  if (CFG.PILOT_NAME) document.title = CFG.PILOT_NAME;
  if (CFG.NOTICE_URL) for (const a of $$('a[href="notice.html"]')) a.href = CFG.NOTICE_URL;
  if (draft) $("#draft-banner").hidden = false;

  // Refuse a secret key: it bypasses every access rule, and this page is public.
  function secretKey(k) {
    if (!k) return false;
    if (/^sb_secret_/i.test(k)) return true;
    const parts = k.split(".");
    if (parts.length === 3) { try { const p = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))); return p.role !== "anon"; } catch (e) { return true; } }
    return false;
  }
  if (secretKey(CFG.SUPABASE_PUBLISHABLE_KEY)) {
    $("#config-banner").textContent = "Stopped: config.js holds a secret key. Remove it at once, and replace it with the publishable (anon) key.";
    $("#config-banner").hidden = false; $("#view-consent").hidden = false; $("#consent-submit").disabled = true; return;
  }
  const sb = window.__PILOT_CLIENT__ ||
    (CFG.SUPABASE_URL && CFG.SUPABASE_PUBLISHABLE_KEY && window.supabase
      ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: true, detectSessionInUrl: true, flowType: "pkce" } })
      : null);
  if (!sb) { $("#config-banner").hidden = false; $("#view-consent").hidden = false; $("#consent-submit").disabled = true; return; }

  let user = null, trips = [], current = null, homeCity = "";

  // ---------- consent and sign-in ----------
  // Agree to all (his ask 15 Dec 10:35): one tap ticks the three; the three stay shown, and ticking them one by one works too.
  (function agreeAll() {
    const f = $("#consent-form"), all = $("#agree-all"); if (!f || !all) return;
    const boxes = () => [f.adult, f.agree, f.others];
    const sync = () => { const n = boxes().filter((b) => b.checked).length; all.checked = n === 3; all.indeterminate = n > 0 && n < 3; };
    all.addEventListener("change", () => { for (const b of boxes()) b.checked = all.checked; sync(); });
    for (const b of boxes()) b.addEventListener("change", sync);
  })();
  $("#consent-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    if (draft) return flash("Sign-up is off until the notice is approved.", "bad");
    if (!f.adult.checked || !f.agree.checked || !f.others.checked) return flash("Please tick all three boxes.", "bad");
    const scope = { adult: true, agree: true, others_agreed: true, ticked_at: new Date().toISOString() };
    if (user) return agreeNow(scope);   // already signed in: write the agreement now
    // Held in this tab only until sign-in finishes, good for 15 minutes.
    store(PENDING, { notice_version: CFG.NOTICE_VERSION, scope, at: Date.now() });
    // Closed pilot: Supabase refuses a Google account whose email Daniel hasn't added
    // (sign-ups are off in the project), and the page asks for nothing beyond Google's basic sign-in.
    try {
      // Always show Google's account chooser (his phone, 18 Dec 06:27: no way to switch if the wrong account was picked).
      const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } } });
      if (error) { store(PENDING); flash(explain(error), "bad"); }
    } catch (err) { store(PENDING); flash(explain(err), "bad"); }
  });
  async function agreeNow(scope) {
    if (draft) return flash("Sign-up is off until the notice is approved.", "bad");
    const ins = await sb.from("consents").insert({ notice_version: CFG.NOTICE_VERSION, scope });
    if (ins.error && ins.error.code !== "23505") return flash(explain(ins.error), "bad");
    store(PENDING);
    running = null; return onSession({ user });
  }

  async function ensureConsent() {
    const { data, error } = await sb.from("consents").select("id, notice_version, agreed_at, withdrawn_at").is("withdrawn_at", null);
    if (error) throw error;
    if ((data || []).some((c) => c.notice_version === CFG.NOTICE_VERSION)) { store(PENDING); return true; }
    const p = load(PENDING);
    const fresh = p && p.notice_version === CFG.NOTICE_VERSION && Date.now() - (p.at || 0) < 900e3;
    if (fresh && !draft) {
      const ins = await sb.from("consents").insert({ notice_version: p.notice_version, scope: p.scope });
      if (ins.error && ins.error.code !== "23505") throw ins.error;   // 23505: already agreed (another tab)
      store(PENDING);
      return true;
    }
    if (p && !fresh) store(PENDING);
    return false;
  }

  // One render at a time: a second call waits for the first, then runs only if the user changed.
  let running = null, renderedFor;
  function onSession(session) {
    const id = session && session.user ? session.user.id : null;
    const go = async () => { if (id === renderedFor && id !== null) return; renderedFor = id; await render(session); };
    running = (running || Promise.resolve()).then(go, go);
    return running;
  }
  function showConsent(signedIn) {
    $("#view-app").hidden = true; $("#view-consent").hidden = false;
    $("#signin-note").hidden = signedIn;
    $("#consent-submit").textContent = signedIn ? "Agree and continue" : "Agree and sign in with Google";
    $("#nc-data").hidden = !signedIn;
  }
  async function render(session) {
    user = session && session.user;
    if (!user && offlineNow() && showOffline(storedUserId())) { renderedFor = undefined; return; }   // no signal and a sign-in that expired here: the saved trips, not the sign-in screen (review 26 Dec)
    if (!user) { showConsent(false); $("#who").textContent = ""; $("#who-badge").hidden = true; $("#head-signout").hidden = true; return; }
    $("#who").textContent = user.email || ""; $("#who-badge").hidden = false; $("#head-signout").hidden = false;
    if (!navigator.onLine && showOffline()) { renderedFor = undefined; return; }   // no signal: the saved trips, not the sign-in
    let ok = false;
    try { ok = await ensureConsent(); } catch (e) { if (netFail(e) && showOffline()) { renderedFor = undefined; return; } flash(explain(e), "bad"); }   // "connected" but nothing gets through (a hotel Wi-Fi login page): the saved trips (review 26 Dec)
    if (!ok) {
      // Signed in without an agreement on this version: ask for it, write nothing else,
      // and keep download and delete within reach.
      renderedFor = undefined;
      showConsent(true);
      flash(draft ? "The notice isn't approved yet, so there's nothing to agree to. You can still download or delete your data below." : "Please read and agree to this version before going on.", "bad");
      return;
    }
    $("#view-consent").hidden = true; $("#view-app").hidden = false; appShown = true;
    // The app opens on Explore, the first tab (his report 29 Dec 06:21 ET: it kept landing on Trips). A link to a trip still opens it.
    if (!landed) { landed = true; const ex = $(".tabs [data-tab=explore]"); if (ex && !new URLSearchParams(location.search + "&" + location.hash.replace(/^#/, "")).get("trip")) ex.click(); }
    await Promise.all([loadProfile(), loadTrips(), loadTravellers(), loadPrefs()]);
  }

  // ---------- tabs ----------
  for (const b of $$("[data-tab]")) b.addEventListener("click", () => {
    // Travelers lives on You now (his pick 17 Dec 17:21): every way in that pressed the Travelers tab lands on its section.
    if (b.dataset.tab === "travellers") { const y = $(".tabs [data-tab=profile]"); if (y) y.click(); if (user) loadTravellers();
      const sec = $("#you-travelers"); if (sec) setTimeout(() => sec.scrollIntoView({ behavior: "smooth", block: "start" }), 60); return; }
    for (const x of $$("[data-tab]")) x.setAttribute("aria-selected", String(x === b));
    for (const p of $$("[data-panel]")) p.hidden = p.dataset.panel !== b.dataset.tab;
    if (b.dataset.tab === "profile" && user) paintPoints();   // the You tab's wallet stays current with edits made in a trip
    if (b.dataset.tab === "profile" && user) loadTravellers();   // Travelers, on You, current on open (a notice or store change shows here)
    undockAll();
    if (b.dataset.tab === "explore") paintExplore();
    if (b.dataset.tab === "profile" || b.dataset.tab === "about") loadAbout();   // ready before the swipe from You
  });

  // A bar at the foot of the screen on a phone (his ask 14 Dec 13:01, from the mockup; Apple-style, five places at most):
  // Trips, Team, Travelers, You, and More for Preferences and Your data. It presses the same tabs as the row at the top,
  // which wider screens keep.
  // A swipe that follows the finger (his recording 16 Dec 16:00: the switch was "too abrupt"). The page moves with the
  // finger once the gesture is clearly sideways; let go past a quarter of the width, or with a quick flick, and it slides
  // out and the next page slides in from the other side; otherwise it springs back. At the first or last page it gives
  // a little and springs back. Vertical scrolling stays the browser's own (touch-action in the styles).
  function swipePager(panels, keyOf, order, go, skip) {
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sideScroll = (n) => { for (let x = n; x && x !== document.body; x = x.parentElement) {
      if (x.matches && x.matches(skip)) return true;
      const st = getComputedStyle(x); if (/(auto|scroll)/.test(st.overflowX) && x.scrollWidth > x.clientWidth + 2) return true; }
      return false; };
    let g = null;
    // Not Explore's map page (30 Dec): its map and sheet are fixed to the screen, and sliding the panel would carry them.
    const set = (pn, x, ms) => { if (pn.classList.contains("ex-sheet-on") || false) return; pn.style.transition = ms ? "transform " + ms + "ms cubic-bezier(.2,.8,.2,1), opacity " + ms + "ms ease-out" : "none";
      pn.style.transform = x ? "translate3d(" + x + "px,0,0)" : ""; pn.style.opacity = x ? String(Math.max(.35, 1 - Math.abs(x) / (pn.clientWidth * 1.4))) : ""; };
    for (const pn of panels) {
      pn.classList.add("swipe-page");
      pn.addEventListener("touchstart", (e) => {
        g = e.touches.length === 1 && !sideScroll(e.target) ? { pn, x0: e.touches[0].clientX, y0: e.touches[0].clientY, t0: performance.now(), lock: null, dx: 0, v: 0, tl: performance.now(), xl: e.touches[0].clientX } : null;
      }, { passive: true });
      pn.addEventListener("touchmove", (e) => {
        if (!g || g.pn !== pn) return;
        const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
        if (!g.lock) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; g.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y"; }
        if (g.lock !== "x") return;
        const ks = order(), i = ks.indexOf(keyOf(pn)), edge = (dx > 0 && i <= 0) || (dx < 0 && i >= ks.length - 1);
        const now = performance.now(); g.v = (t.clientX - g.xl) / Math.max(1, now - g.tl); g.tl = now; g.xl = t.clientX;
        g.dx = edge ? dx * .25 : dx; if (!reduce) set(pn, g.dx, 0);
      }, { passive: true });
      const end = () => {
        if (!g || g.pn !== pn) return; const s = g; g = null;
        if (s.lock !== "x") { set(pn, 0, 0); return; }
        const ks = order(), i = ks.indexOf(keyOf(pn)), dir = s.dx < 0 ? 1 : -1, j = i + dir, W = pn.clientWidth || 360;
        const commit = j >= 0 && j < ks.length && (Math.abs(s.dx) > W * .25 || (Math.abs(s.v) > .45 && Math.abs(s.dx) > 30));
        if (!commit) { set(pn, 0, reduce ? 0 : 220); return; }
        if (reduce) { set(pn, 0, 0); go(ks[j]); return; }
        set(pn, -dir * W, 160);
        setTimeout(() => {
          set(pn, 0, 0); go(ks[j]);
          const nx = panels.find((x) => keyOf(x) === ks[j]); if (!nx) return;
          set(nx, dir * W * .35, 0); void nx.offsetWidth; set(nx, 0, 240);
          setTimeout(() => { nx.style.transition = ""; }, 260);
        }, 150);
      };
      pn.addEventListener("touchend", end, { passive: true });
      pn.addEventListener("touchcancel", () => { if (g && g.pn === pn) { set(pn, 0, 220); g = null; } }, { passive: true });
    }
  }
  (function bottomBar() {
    const app = $("#view-app"), top = app && app.querySelector("nav.tabs"); if (!top) return;
    const tab = (k) => top.querySelector('[data-tab="' + k + '"]');
    const bar = el("nav", { class: "bottom-bar", "aria-label": "Main" });
    const sheet = el("div", { class: "more-sheet", hidden: "", role: "menu", "aria-label": "More" });
    const items = [["explore", "Explore"], ["trips", "Trips"], ["team", "Team"], ["profile", "You"]];
    for (const [k, label] of items) {
      if (!tab(k)) continue;
      // A station per tab on one line (his pick 16 Dec 21:45, "the bar is the line"): no icons, the stop carries the colour.
      const b = el("button", { type: "button", "data-go": k, style: "--c:" + getComputedStyle(tab(k)).getPropertyValue("--c") }, el("span", { class: "bb-stop", "aria-hidden": "true" }), label);
      b.addEventListener("click", () => { sheet.hidden = true; tab(k).click(); window.scrollTo({ top: 0 }); });
      bar.append(b);
    }
    const more = el("button", { type: "button", "data-go": "more", "aria-haspopup": "menu", "aria-expanded": "false" }, el("span", { class: "bb-stop", "aria-hidden": "true" }), "More");
    more.addEventListener("click", () => { sheet.hidden = !sheet.hidden; more.setAttribute("aria-expanded", String(!sheet.hidden)); });
    bar.append(more);
    for (const [k, label] of [["prefs", "Preferences"], ["data", "Your data"]]) {
      if (!tab(k)) continue;
      const b = el("button", { type: "button", role: "menuitem" }, label);
      b.addEventListener("click", () => { sheet.hidden = true; more.setAttribute("aria-expanded", "false"); tab(k).click(); window.scrollTo({ top: 0 }); });
      sheet.append(b);
    }
    // About (his ask 16 Dec 19:30): the brand page, its own file, opened from More.
    { const a = el("a", { href: "about.html", role: "menuitem", class: "more-link" }, "About Stella Duce");
      a.addEventListener("click", (e) => { e.preventDefault(); sheet.hidden = true; more.setAttribute("aria-expanded", "false"); tab("about").click(); window.scrollTo({ top: 0, behavior: "instant" }); });
      sheet.append(a); }
    const mark = () => {
      const on = (top.querySelector('[aria-selected="true"]') || {}).dataset || {};
      for (const b of bar.querySelectorAll("button")) b.setAttribute("aria-current", String(b.dataset.go === on.tab || (b.dataset.go === "more" && (on.tab === "prefs" || on.tab === "data" || on.tab === "about")) ? "page" : "false"));
      route();
    };
    // The page's left line runs into the bar and along it to the station you're on (Nav A, his pick 16 Dec 21:45): the
    // route takes the colour of the page's own line, and slides to the new station as you tap or swipe.
    // The line runs on through the bar to the foot of the screen (his recording 16 Dec 22:18), the branch to your station
    // off it. Inside a trip it carries the trip tab's colour, so the line down the cards runs on unbroken.
    const track = el("span", { class: "bb-track", "aria-hidden": "true" }), rail = el("span", { class: "bb-rail", "aria-hidden": "true" }),
      line = el("span", { class: "bb-route", "aria-hidden": "true" });
    bar.prepend(track, rail, line);
    const rail2 = el("span", { class: "line-rail", "aria-hidden": "true" }); app.prepend(rail2);
    // Nothing below the bar (his recording 17 Dec 07:09): a floor in the page's colour, the bar sits on it.
    app.append(el("span", { class: "bb-floor", "aria-hidden": "true" }));
    let rq = 0; window.addEventListener("scroll", () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; route(); }); }, { passive: true });
    const centre = (b) => { const r = b.getBoundingClientRect(), o = bar.getBoundingClientRect(); return r.left + r.width / 2 - o.left - bar.clientLeft; };
    function route() {
      const btns = [...bar.querySelectorAll("button")], cur = bar.querySelector('button[aria-current="page"]');
      if (!btns.length || !bar.offsetWidth) return;
      const a = centre(btns[0]), z = centre(btns[btns.length - 1]);
      bar.style.setProperty("--t0", a + "px"); bar.style.setProperty("--tw", (z - a) + "px");
      const pn = $$("[data-panel]").find((p) => !p.hidden && p.offsetParent !== null), det = $("#trip-detail");
      const inTrip = pn && pn.dataset.panel === "trips" && det && !det.hidden && det.classList.contains("tabbed");
      // One colour per line (his question 31 Dec 10:40): inside a trip the line keeps the Trips colour on every section,
      // instead of taking each section's own.
      const c = pn ? getComputedStyle(pn).getPropertyValue("--pl").trim() : "";
      bar.style.setProperty("--ac", c || "var(--gray)"); rail2.style.setProperty("--ac", c || "var(--gray)");
      // where the line starts on screen: the page's first station, or inside a trip the top of the tab's cards
      const from = inTrip ? det.querySelector(".tab-panel:not([hidden])") : pn;
      const st = inTrip && $("#trip-sticky"), y = from ? Math.max(from.getBoundingClientRect().top + (inTrip ? 0 : 22), st ? st.getBoundingClientRect().bottom : 0) : innerHeight;
      rail2.style.setProperty("--rail-top", Math.max(0, Math.round(y)) + "px");

      bar.style.setProperty("--rw", cur ? Math.max(0, centre(cur) - 9) + "px" : "0px");   // the route starts 9px in, under the page's line
    }
    window.addEventListener("resize", route);
    { const det = $("#trip-detail"); if (det) new MutationObserver(() => route()).observe(det, { attributes: true, attributeFilter: ["hidden", "data-tab", "class"] }); }
    new MutationObserver(mark).observe(top, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    // Swipe between the main places too (his ask 16 Dec 15:28): Trips, Team, Travelers, You, as on the bar. Not inside an
    // open trip (its own tabs swipe).
    // Past You, the About page (his ask 16 Dec 21:33: "swipe in and out of the about page"); it swipes back to here.
    // About is a page of the app now (his ask 17 Dec 22:56): the same slide as every other tab, and back to You.
    const order = items.map(([k]) => k).filter((k) => tab(k)).concat(["about"]);
    try { const back = sessionStorage.getItem("ts.returnTab"); if (back && tab(back)) { sessionStorage.removeItem("ts.returnTab"); tab(back).click(); } } catch (e) { /* no storage */ }
    // A swipe moves along the line (his ask 29 Dec 10:49): through Explore's three ways, then on to the next tab; the bar
    // swipes the same way. On a phone the open tab's stations come first, as the bar draws them.
    const WAYS = ["surprise", "where", "around"];
    const flat = () => order.flatMap((k) => k === "explore" && $("#explore-ways") ? WAYS.map((w) => "explore:" + w) : [k]);
    const keyNow = (pn) => pn.dataset.panel === "explore" && $("#explore-ways") ? "explore:" + (pn.dataset.way || "where") : pn.dataset.panel;
    const goFlat = (k) => { sheet.hidden = true; const [t, w] = k.split(":"); const pe = $("[data-panel=explore]");
      if (!w || !pe || pe.hidden) tab(t).click(); if (w && typeof exploreWay === "function") exploreWay(w); window.scrollTo({ top: 0, behavior: "instant" }); };
    window.__lineStep = (dir) => { const ks = flat(), pn = $$("[data-panel]").find((p) => !p.hidden); if (!pn) return false; const i = ks.indexOf(keyNow(pn)), j = i + dir; if (i < 0 || j < 0 || j >= ks.length) return false; goFlat(ks[j]); return true; };
    swipePager($$("[data-panel]"), keyNow, flat, goFlat,
      "#trip-detail, input, textarea, select, iframe, .leaflet-container, .story-wrap, [data-noswipe], .more-sheet, .ex-sheet-on .ex-sheet");
    document.addEventListener("click", (e) => { if (!sheet.hidden && !e.target.closest(".more-sheet, [data-go=more]")) { sheet.hidden = true; more.setAttribute("aria-expanded", "false"); } });
    // The bar is the line (his edit 29 Dec 06:49, mockups 23-26): the tab you're in widens and carries its own stations,
    // its sub-tabs; the other tabs shrink to small stops either side. Inside a trip the stations are the trip's sections, and
    // the caption above them goes back to All trips. Tabs with no sections stay a plain station.
    const subs = el("div", { class: "bb-subs", hidden: "" }),
      cap = el("button", { type: "button", class: "bb-cap" }),
      row = el("div", { class: "bb-stations", role: "tablist", "aria-label": "Sections" });
    const prevB = el("button", { type: "button", class: "bb-step bb-prev", "aria-label": "Previous" }, "‹"), nextB = el("button", { type: "button", class: "bb-step bb-next", "aria-label": "Next" }, "›");
    subs.append(cap, row, prevB, nextB);
    // Step along the line: inside a trip through its sections; elsewhere through the tab's stations and on to the next tab.
    function stepLine(dir) {
      const bs = [...row.querySelectorAll("button")], i = bs.findIndex((b) => b.classList.contains("on"));
      if (!$("#trip-detail").hidden && bs.length) { const b = bs[i + dir]; if (b) { b.click(); return true; } return false; }
      return window.__lineStep ? window.__lineStep(dir) : false;
    }
    prevB.addEventListener("click", () => stepLine(-1)); nextB.addEventListener("click", () => stepLine(1));
    // The bar swipes too: a sideways flick along it moves one station (not while the stations row itself scrolls).
    { let t0 = null;
      bar.addEventListener("touchstart", (e) => { const r = e.target.closest(".bb-stations"); t0 = e.touches.length === 1 && !(r && r.scrollWidth > r.clientWidth + 2) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
      bar.addEventListener("touchend", (e) => { if (!t0) return; const t = e.changedTouches[0], dx = t.clientX - t0.x, dy = t.clientY - t0.y; t0 = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) stepLine(dx < 0 ? 1 : -1); }, { passive: true }); }
    // Said once, the first few times the line has stations: you can swipe along it (his ask 29 Dec 10:49).
    function hintSwipe() {
      let n = 0; try { n = +localStorage.getItem("sd-swipe-hint") || 0; } catch (e) { /* no storage */ }
      if (n >= 3 || $(".bb-hint")) return; try { localStorage.setItem("sd-swipe-hint", String(n + 1)); } catch (e) { /* no storage */ }
      const h = el("div", { class: "bb-hint", role: "status" }, "‹  Swipe along the line to move between these  ›");
      bar.append(h); bar.classList.add("bb-nudge"); setTimeout(() => { h.remove(); bar.classList.remove("bb-nudge"); }, 3600);
    }
    cap.addEventListener("click", () => { const back = $("#trip-back"); if (back && !$("#trip-detail").hidden) back.click(); else { const c = bar.querySelector('button[aria-current="page"]'); if (c) c.click(); } window.scrollTo({ top: 0 }); });
    function stations() {
      const det = $("#trip-detail"), tabs = $$("#trip-tabs [role=tab]");
      const pn = $$("[data-panel]").find((p) => !p.hidden);
      if (pn && pn.dataset.panel === "trips" && det && !det.hidden && tabs.length) {
        const t = ($("#trip-title") || {}).textContent || "";
        // The caption is the way back (his recording 30 Dec 16:31: the title was said three times, with "← All trips" too).
        // No Chat station on a phone (his pick 1 Jan 14:40): every section has the box, and the whole chat opens from it.
        void t; return { go: "trips", cap: "‹ All trips", list: tabs.filter((b) => !(tsOn && b.id === "tab-chat")).map((b) => ({ label: (b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild.textContent : b.textContent).trim(), on: b.classList.contains("on") || b.getAttribute("aria-selected") === "true", dot: !!b.querySelector(".tab-dot:not([hidden])"), press: () => b.click() })) };
      }
      const ways = $$("#explore-ways [role=tab]");
      if (pn && pn.dataset.panel === "explore" && ways.length)
        return { go: "explore", cap: "Explore", list: ways.map((b) => ({ label: b.textContent.trim(), on: b.getAttribute("aria-selected") === "true", dot: false, press: () => b.click() })) };
      return null;
    }
    let lastKey = "";
    function paintSubs() {
      const st = stations(), key = st ? st.go + "|" + st.cap + "|" + st.list.map((x) => x.label + (x.on ? "*" : "") + (x.dot ? "!" : "")).join(",") : "";
      bar.classList.toggle("has-subs", !!st); document.body.classList.toggle("bar-subs", !!st); subs.hidden = !st;
      for (const b of bar.querySelectorAll("button[data-go]")) b.classList.toggle("bb-open", !!st && b.dataset.go === st.go);
      if (key === lastKey) return; lastKey = key;
      if (!st) { row.replaceChildren(); return; }
      row.classList.toggle("few", st.list.length <= 4);
      { const k = st.list.findIndex((x) => x.on); prevB.hidden = k <= 0; nextB.hidden = k >= st.list.length - 1 && st.go !== "explore"; }
      if (matchMedia("(max-width:720px)").matches) setTimeout(hintSwipe, 600);
      cap.textContent = st.cap; cap.setAttribute("aria-label", st.go === "trips" ? "Back to All trips" : st.cap);
      const open = bar.querySelector('button[data-go="' + st.go + '"]'); if (open && subs.previousElementSibling !== open) open.after(subs);
      row.replaceChildren(...st.list.map((x) => { const b = el("button", { type: "button", role: "tab", "aria-selected": String(x.on), class: x.on ? "on" : "" }, el("span", { class: "bb-stop", "aria-hidden": "true" }), el("span", { class: "bb-sl" }, x.label), x.dot ? el("span", { class: "bb-new" }, el("span", { class: "sr-only" }, " (new)")) : "");
        b.addEventListener("click", () => { x.press(); paintSubs(); }); return b; }));
      const on = row.querySelector(".on"); if (on && on.scrollIntoView) requestAnimationFrame(() => { try { on.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) { /* old browser */ } });
    }
    { const det = $("#trip-detail"); if (det) new MutationObserver(() => paintSubs()).observe(det, { subtree: true, attributes: true, attributeFilter: ["hidden", "class", "aria-selected", "data-tab"] }); }
    new MutationObserver(() => paintSubs()).observe(top, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    { const ew = $("#explore-ways"); if (ew) new MutationObserver(() => paintSubs()).observe(ew, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] }); }
    { const pe = $("[data-panel=explore]"); if (pe) new MutationObserver(() => paintSubs()).observe(pe, { attributes: true, attributeFilter: ["hidden"] }); }
    { const tt = $("#trip-title"); if (tt) new MutationObserver(() => paintSubs()).observe(tt, { childList: true, characterData: true, subtree: true }); }
    app.append(sheet, bar); mark(); requestAnimationFrame(route); paintSubs();
    // Room above the browser's own bar (his screenshot 16 Dec 15:51: the tab bar half under Safari's floating address bar,
    // which grows and shrinks as he scrolls). Where the visible area ends above the layout's bottom, the bar lifts by the
    // difference; the safe-area padding in the styles covers the rest.
    const vv = window.visualViewport;
    if (vv) { const lift = () => { const gap = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)); document.documentElement.style.setProperty("--vv-lift", gap + "px"); route(); };
      vv.addEventListener("resize", lift); vv.addEventListener("scroll", lift); window.addEventListener("orientationchange", lift); lift(); }
  })();

  // ---------- readiness: the essentials and the extras, worked out from what's already entered ----------
  // The five essentials (his choice, D-549): what the planner needs to start any trip. Passport dates are
  // checked per trip instead, where the trip goes abroad (paintDocs), so a trip at home never stalls on them.
  const ready = { name: false, city: false, traveler: false, prefSections: new Set(), travelers: 0, brief: false, datedTrip: false };
  const ESSENTIALS = [
    ["name", "Display name", "add your display name below"],
    ["city", "Home city", "add your home city below"],
    ["traveler", "A traveler", "add yourself under Travelers, on You"],
    ["prefs", "A preference", "add at least one line on the Preferences tab"],
    ["brief", "A trip brief", "start a trip and save its brief on the Trips tab"]
  ];
  function essentialsDone() { return ESSENTIALS.map(([k]) => k === "prefs" ? ready.prefSections.size > 0 : !!ready[k]); }
  function earned() {
    const done = essentialsDone(), n = done.filter(Boolean).length;
    return { progress: n / ESSENTIALS.length, hat: ready.prefSections.size >= 3, gear: ready.datedTrip, pin: ready.travelers, n, done };
  }
  function paintReady() {
    const e = earned();
    const ul = $("#essentials"); ul.replaceChildren();
    ESSENTIALS.forEach(([k, label], i) => ul.append(el("li", { class: (e.done[i] ? "done" : "") + (e.done[i] && i > 0 && e.done[i - 1] ? " joined" : "") }, el("span", { class: "sr" }, e.done[i] ? "Done: " : "To do: "), label)));
    const next = ESSENTIALS.find((x, i) => !e.done[i]);
    $("#essentials-note").textContent = e.n === ESSENTIALS.length
      ? "All five done: the planner has what it needs to start a trip."
      : e.n + " of " + ESSENTIALS.length + " done. Next: " + next[2] + ".";
    const ex = $("#extras"); ex.replaceChildren();
    for (const [got, what, how] of [
      [e.hat, "Hat", "fill in 3 preference sections (" + ready.prefSections.size + " so far)"],
      [e.gear, "Gear for your scene", "add a trip with dates"],
      [e.pin > 1, "Companion pin", "add a second traveler"]
    ]) ex.append(el("li", { class: got ? "got" : "" }, el("span", { class: "who" }, what), el("span", { class: "muted grow" }, got ? "Earned" : "To earn: " + how)));
    if (window.__paintBadge) window.__paintBadge();
  }

  // ---------- traveler badge (this browser only; see avatar.js) ----------
  function setupBadge() {
    const A = window.TravelAvatar; if (!A) return;
    const v = A.load();
    const paint = () => {
      const e = earned();
      A.render($("#badge"), v, "Your traveler badge, " + e.n + " of 5 essentials done", e);
      A.render($("#who-badge"), v, "Your traveler badge", e);
      $("#badge-skin").hidden = v.figure === "none";
    };
    for (const r of $$("#badge-figure input")) { r.checked = r.value === v.figure; r.addEventListener("change", () => { v.figure = r.value; A.save(v); paint(); }); }
    for (const r of $$("#badge-skin input")) { r.checked = Number(r.value) === Number(v.skin); r.addEventListener("change", () => { v.skin = Number(r.value); A.save(v); paint(); }); }
    const sel = $("#badge-theme"); sel.value = A.THEMES[v.theme] ? v.theme : "season";
    sel.addEventListener("change", () => { v.theme = sel.value; A.save(v); paint(); });
    window.__paintBadge = paint;
    paint();
  }
  setupBadge();

  // ---------- levers on an agent (his observations 15 Dec, D-586, P-21's pilot) ----------
  // Settings each person sets on a teammate, kept as lines in their own preferences (the section the agent reads), so the
  // team reads them on that person's turns as it reads any preference (notice v6: the owner's travel preferences). A lever
  // changes what's suggested first, never what's disclosed, and never a Tier A rule. Vesta first.
  const AGENT_LEVERS = {
    stay: { section: "lodging", levers: [
      { key: "stay.price", q: "Price a night, per room", opts: [["", "No preference"], ["150", "Up to $150"], ["250", "Up to $250"], ["400", "Up to $400"], ["600", "Up to $600"]], label: (v) => "Up to $" + v + " a night per room" },
      { key: "stay.kind", q: "Kind of place", opts: [["", "Either"], ["independent", "Independent first"], ["chain", "Chains are fine"]], label: (v) => (v === "independent" ? "Independent hotels first" : "Chain hotels are fine") },
      { key: "stay.transit", q: "Walk to a station or stop", opts: [["", "Any"], ["5", "Up to 5 min"], ["10", "Up to 10 min"], ["15", "Up to 15 min"]], label: (v) => "Within a " + v + "-minute walk of a station or stop" },
      { key: "stay.feel", q: "Location", opts: [["", "Either"], ["central", "In the middle of things"], ["quiet", "Quieter streets, a short ride in"]], label: (v) => (v === "central" ? "Central, in the middle of things" : "Quieter streets, a short ride from the centre") },
      { key: "stay.cancel", q: "Cancellation", opts: [["", "No preference"], ["free", "Free cancellation first"]], label: () => "Free cancellation first" },
      { key: "stay.breakfast", q: "Breakfast", opts: [["", "No preference"], ["in", "Included"], ["out", "Out, at a local spot"]], label: (v) => (v === "in" ? "Breakfast included" : "Breakfast out, at a local spot") }
    ] }
  };
  function leverSheet(m) {
    const spec = AGENT_LEVERS[m.key];
    const form = el("form", { class: "stack lever-form", autocomplete: "off" });
    const sels = spec.levers.map((l) => el("select", { name: l.key, "aria-label": l.q }, ...l.opts.map(([v, t]) => el("option", { value: v }, t))));
    spec.levers.forEach((l, i) => form.append(el("label", { class: "field lever" }, l.q, sels[i])));
    form.append(el("p", { class: "muted small" }, m.name + " reads these on your turns, as a preference: they change what's suggested first, never what's shown or the trip's firm rules (rail first, no short flights, carbon, rentals, arrival days)."),
      el("button", { type: "submit" }, "Save " + m.name + "'s settings"));
    const load = async () => {
      if (!user) return;
      const r = await sb.from("prefs").select("items").eq("section", spec.section).maybeSingle();
      const items = (r.data && Array.isArray(r.data.items) ? r.data.items : []);
      spec.levers.forEach((l, i) => { const it = items.find((x) => x && x.lever === l.key); sels[i].value = it && typeof it.lv === "string" ? it.lv : ""; });
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await sb.from("prefs").select("items").eq("section", spec.section).maybeSingle();
      if (r.error) return flash(explain(r.error), "bad");
      const keep = (r.data && Array.isArray(r.data.items) ? r.data.items : []).filter((x) => !(x && typeof x.lever === "string" && x.lever.startsWith(m.key + ".")));
      const set = spec.levers.map((l, i) => [l, sels[i].value]).filter(([, v]) => v).map(([l, v]) => ({ label: m.name + ": " + l.label(v), lever: l.key, lv: v }));
      const w = await sb.from("prefs").upsert({ user_id: user.id, section: spec.section, items: keep.concat(set), updated_at: new Date().toISOString() }, { onConflict: "user_id,section" });
      if (w.error) return flash(explain(w.error), "bad");
      flash(m.name + "'s settings saved.", "ok"); loadPrefs();
    });
    const d = el("details", { class: "add-more lever-sheet" }, el("summary", {}, m.name + "'s settings"), form);
    d.addEventListener("toggle", () => { if (d.open) load(); });
    return d;
  }

  // ---------- the desk chat on Team, Travelers and You (his ask 17 Dec 08:07) ----------
  // A box at the top of each page that drops to the lower third, above the tab bar, once he scrolls past it. He says what
  // to change; Mercury answers and proposes each change as a card. Nothing is written until he taps Save, which writes it
  // with his own sign-in (row security applies), repaints the page and offers Undo. The server keeps nothing but the
  // day's count; the last six turns of each box live only in this page.
  const DESK = {
    team: { ph: "Tell a teammate what you like…", chips: ["Tell Vesta: independent hotels under $250", "Tell Ceres: no tasting menus", "Tell Janus: quiet coach on long trains"],
      help: [["Change a teammate's preferences", "Pick them in Your team, or name them: \"Tell Vesta: breakfast out, at a local spot.\" It's saved as a line in the preferences that teammate reads, shown on their card below and under Preferences in More. Their recommendations use it from the next plan."],
        ["What a preference can't change", "It changes what's suggested first, never what's disclosed, and never the firm rules: rail first, no flights under 1,000 km where there's a surface option, the daily carbon limit, the rental rule, and an easy arrival day."],
        ["Vesta's settings", "Her price, kind of place, walk to a station and more are also set by hand under her card's settings."]] },
    travelers: { ph: "Add or update a traveler…", chips: ["Add my partner Sam, British", "Ally's passport expires 2031-05-20", "Add my friend Chrissy from Chicago"],
      help: [["Add a traveler", "Say their first name, and anything you know: last name, nationality, how you know them, their home city. Or use Add a traveler at the end of the list."],
        ["Passports", "Only the expiry date is kept, never the number, so the team can flag a passport that runs out before a trip. Type the date as 2031-05-20."],
        ["Phone and email", "Added by hand with Edit on their card, never through this box."],
        ["Who's on a trip", "Tick them in the trip's brief, or tell Mercury in the trip's chat."]] },
    you: { ph: "Add a traveler, update your rewards…", chips: ["Add my partner Sam, British", "Add Marriott Bonvoy, Gold, 120,000 points", "My home city is Brooklyn"],
      help: [["Add a traveler", "Say their first name, and anything you know: last name, nationality, how you know them, their home city. Or use Add a traveler under Who you travel with."],
        ["Passports", "Only the expiry date is kept, never the number, so the team can flag a passport that runs out before a trip. Type the date as 2031-05-20."],
        ["Phone and email", "Added by hand with Edit on a traveler's card, never through this box."],["Rewards and loyalty", "Say the programme, your tier and your balance: \"Hilton Honors, Diamond, 80,000 points.\" Membership and card numbers are never kept: leave them out."],
        ["Home city", "A city only, never a street address. The team plans door to door from there."],
        ["Your account", "Your name, badge and agreements are changed on this page by hand; deleting your data is under Your data in More."]] } };
  const DESK_COMMON = [["Nothing saves until you tap Save", "Mercury proposes each change as a card. Save writes it with your sign-in; Undo takes it back. Mercury never books, buys or sends."],
    ["What Mercury reads", "Your message, the last few lines in this box, your travelers' names, nationalities and whether a passport date is set, your programmes' names and tiers, your preference lines and your home city. Never contact details or balances. Messages here count toward the day's 40."]];
  const deskHist = { team: [], travelers: [], you: [] };
  // See and pick your team (his ask 18 Dec 10:37): on Team, the box opens on a row of the teammates; picking one sends
  // what he says to that teammate's preferences, which is what their recommendations read from the next plan on.
  const AGENT_TRY = {
    steward: ["Keep first days light", "Fewer, longer stays", "Ask before early starts"],
    rail: ["Quiet coach on long trains", "First class over 3 hours", "No changes under 15 minutes"],
    air: ["Aisle seat, nonstop only", "No red-eyes", "One alliance when it's close"],
    stay: ["Independent hotels under $250", "A bathtub when possible", "Walkable to a station"],
    dining: ["No tasting menus", "Natural wine bars", "Early dinners, 6 to 7 pm"],
    events: ["Live music when it's on", "A match over a museum", "Skip the big festivals"],
    around: ["Bike over taxi under 5 km", "Day passes when they pay off", "Walk up to 30 minutes"],
    impact: ["Keep well under the carbon limit", "Away from the crowds", "Locally owned first"],
    booking: ["Pay later when the rate allows", "Free cancellation first", "Remind me 3 days before"],
    suitcase: ["Carry-on only", "I run most mornings", "Plan a laundry stop midway"] };
  let deskAgent = null, pickAgent = () => {};
  function deskChat(page) {
    const d = DESK[page];
    const input = el("input", { type: "text", class: "dc-in", maxlength: "700", autocomplete: "off", placeholder: d.ph, "aria-label": "Ask or tell an agent" });
    const send = el("button", { type: "submit", class: "dc-send", "aria-label": "Send" }, "↑");
    const info = el("button", { type: "button", class: "dc-info", "aria-expanded": "false", "aria-label": "How this works" }, "i");
    const form = el("form", { class: "dc-form", autocomplete: "off" }, input, info, send);
    const chips = el("div", { class: "dc-chips" }, ...d.chips.map((c) => { const b = el("button", { type: "button", class: "dc-chip" }, c); b.addEventListener("click", () => { input.value = c; input.focus(); }); return b; }));
    const out = el("div", { class: "dc-out", "aria-live": "polite" });
    const help = el("div", { class: "dc-help", hidden: "" }, ...d.help.concat(DESK_COMMON).map(([h, t]) => el("div", { class: "dc-h" }, el("strong", {}, h), el("p", {}, t))));
    const kids = [form, chips, out, help];
    const T = window.TravelTeam;
    if (page === "team" && T) {
      const who = el("p", { class: "dc-who" });
      const row = el("div", { class: "dc-team", role: "radiogroup", "aria-label": "Your team: pick who to tell" });
      const fill = (key) => {
        const m = key && T.TEAM.find((x) => x.key === key);
        who.replaceChildren(m ? el("span", {}, "Telling ", el("strong", {}, m.name), ", " + m.role.toLowerCase() + ". Their next recommendations use it.") : el("span", {}, "Pick a teammate, or name one in what you say."));
        input.placeholder = m ? "Tell " + m.name + " what you like…" : d.ph;
        chips.replaceChildren(...(m ? AGENT_TRY[key] : d.chips).map((c) => { const b = el("button", { type: "button", class: "dc-chip" }, c); b.addEventListener("click", () => { input.value = c; input.focus(); }); return b; }));
        for (const b of row.children) b.setAttribute("aria-checked", String(b.dataset.agent === key));
      };
      for (const m of T.TEAM.filter((x) => AGENT_TRY[x.key])) {
        const face = el("span", { class: "face" }); face.innerHTML = T.svg(m.key);
        const b = el("button", { type: "button", role: "radio", class: "dc-mate", "data-agent": m.key, "aria-checked": "false", "aria-label": m.name + ", " + m.role }, face, el("span", { class: "dc-mate-n" }, m.name));
        b.addEventListener("click", () => { deskAgent = deskAgent === m.key ? null : m.key; fill(deskAgent); });
        row.append(b);
      }
      pickAgent = (key) => { deskAgent = key; fill(key); const sec = $("[data-desk=team]"); if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" }); setTimeout(() => input.focus({ preventScroll: true }), 350); };
      fill(null);
      kids.unshift(el("div", { class: "dc-pick" }, el("p", { class: "dc-pick-h" }, "Your team"), row, who));
    }
    const box = el("div", { class: "dc-box" }, ...kids);
    const sec = el("section", { class: "desk-chat", "data-desk": page, "aria-label": "Ask or tell an agent" }, box);
    info.addEventListener("click", () => { help.hidden = !help.hidden; info.setAttribute("aria-expanded", String(!help.hidden)); });
    let busy = false;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = input.value.trim(); if (!text || busy) return;
      const nk = neverKept(text);
      if (nk) { out.replaceChildren(el("p", { class: "dc-note bad" }, "Not sent: this looks like " + nk + ", which the pilot never keeps. Reword it and try again.")); return; }
      busy = true; send.disabled = true; out.replaceChildren(el("p", { class: "dc-you" }, text), el("p", { class: "dc-note" }, "Mercury is thinking…"));
      const { data, error } = await sb.functions.invoke("steward-chat", { body: { scope: "desk", page, text, history: deskHist[page].slice(-6), ...(page === "team" && deskAgent ? { agent: deskAgent } : {}) } });
      busy = false; send.disabled = false;
      if (error) {
        const st = error.context && error.context.status;
        let why = "Mercury couldn't answer just now. Try again in a minute.";
        if (st === 503) why = "Mercury isn't switched on yet.";
        else if (st === 400) why = "That message wasn't sent: it was empty, too long, or looked like a number or code the pilot never keeps.";
        else if (st === 403) why = "Please agree to the updated notice first (reload the page).";
        else if (st === 429) why = "That's today's limit for messages. Try again tomorrow.";
        out.replaceChildren(el("p", { class: "dc-you" }, text), el("p", { class: "dc-note bad" }, why)); return;
      }
      input.value = "";
      deskHist[page].push({ role: "user", text }, { role: "assistant", text: data.reply || "" });
      const acts = Array.isArray(data.actions) ? data.actions : [];
      const cards = acts.map((a) => deskCard(a));
      out.replaceChildren(el("p", { class: "dc-you" }, text), el("p", { class: "dc-reply" }, el("strong", {}, "Mercury "), data.reply || ""), ...cards);
      if (cards.length > 1) {
        const all = el("button", { type: "button", class: "secondary small dc-all" }, "Save all " + cards.length);
        all.addEventListener("click", async () => { all.disabled = true; for (const c of cards) { const b = c.querySelector(".dc-save"); if (b && !b.disabled) await b._go(); } all.remove(); });
        out.append(all);
      }
    });
    dockOnScroll(sec, box);
    return sec;
  }
  // At the top at first; docked above the tab bar once its place has scrolled away, and back when it returns. Docked,
  // the box moves out of the page into the app's own layer (a page mid-swipe is a transform, which would carry it).
  const dockers = [];
  // A page switch puts every docked box back in its place: an observer only fires on a change, and a box docked on one
  // tab would otherwise stay up over the next (seen on Explore with Team's box, 18 Dec).
  function undockAll() { for (const f of dockers) f(false); }
  function dockOnScroll(sec, box) {
    const set = (dock) => {
      if (dock === box.classList.contains("docked")) return;
      const typing = box.contains(document.activeElement) ? document.activeElement : null;
      if (dock) { sec.style.minHeight = sec.offsetHeight + "px"; ($("#view-app") || document.body).append(box); }
      else { sec.append(box); sec.style.minHeight = ""; }
      box.classList.toggle("docked", dock);
      if (typing) typing.focus({ preventScroll: true });
    };
    dockers.push(set);
    new IntersectionObserver(([en]) => set(!en.isIntersecting && en.boundingClientRect.top < 0 && !sec.closest("[hidden]")), { threshold: 0 }).observe(sec);
  }
  const deskLine = (a) => a.type === "pref" ? a.line
    : a.type === "traveler" ? ((travelerRows || []).some((t) => foldName(t.first_name) === foldName(a.first_name)) ? "Update " : "Add ") + [a.first_name, a.last_name].filter(Boolean).join(" ")
      + [a.relationship, a.nationality, a.home_city, a.passport_expires && "passport to " + a.passport_expires].filter(Boolean).map((x) => " · " + x).join("")
    : a.type === "points" ? a.programme + (a.tier ? " · " + a.tier : "") + (Number.isInteger(a.balance) ? " · " + a.balance.toLocaleString("en-US") + " " + a.unit : "")
    : a.type === "home" ? "Home city: " + a.city : "";
  const deskWhere = (a) => a.type === "pref" ? "Preferences · " + a.section : a.type === "traveler" ? "Travelers" : a.type === "points" ? "Rewards, on You" : "You";
  function deskCard(a) {
    const save = el("button", { type: "button", class: "dc-save" }, "Save"), no = el("button", { type: "button", class: "link small" }, "Not now");
    const msg = el("span", { class: "dc-msg muted small" });
    const card = el("div", { class: "dc-card" }, el("div", { class: "dc-what" }, el("strong", {}, deskLine(a)), el("span", { class: "muted small" }, deskWhere(a))), el("div", { class: "dc-do" }, save, no), msg);
    no.addEventListener("click", () => { card.classList.add("dc-skip"); save.disabled = true; no.remove(); msg.textContent = "Not saved."; });
    save._go = async () => {
      save.disabled = true; no.hidden = true; msg.textContent = "Saving…";
      const r = await deskApply(a);
      if (r.error) { save.disabled = false; no.hidden = false; msg.textContent = explain(r.error); return; }
      card.classList.add("dc-done"); save.textContent = "Saved"; msg.textContent = "";
      const undo = el("button", { type: "button", class: "link small" }, "Undo");
      undo.addEventListener("click", async () => { undo.disabled = true; const u = await r.undo(); if (u && u.error) { undo.disabled = false; msg.textContent = explain(u.error); return; } card.classList.remove("dc-done"); save.textContent = "Undone"; undo.remove(); });
      msg.append(undo);
    };
    save.addEventListener("click", () => save._go());
    return card;
  }
  async function deskApply(a) {
    const now = new Date().toISOString();
    if (a.type === "pref") {
      const cur = await sb.from("prefs").select("items").eq("section", a.section).maybeSingle(); if (cur.error) return { error: cur.error };
      const before = (cur.data && cur.data.items) || [], items = before.concat([{ label: a.line }]);
      const w = await sb.from("prefs").upsert({ user_id: user.id, section: a.section, items, updated_at: now }, { onConflict: "user_id,section" }); if (w.error) return { error: w.error };
      loadPrefs();
      return { undo: async () => { const c = await sb.from("prefs").select("items").eq("section", a.section).maybeSingle(); if (c.error) return { error: c.error };
        const left = ((c.data && c.data.items) || []); const i = left.map((x) => x && x.label).lastIndexOf(a.line); if (i >= 0) left.splice(i, 1);
        const u = await sb.from("prefs").upsert({ user_id: user.id, section: a.section, items: left, updated_at: new Date().toISOString() }, { onConflict: "user_id,section" }); loadPrefs(); return u; } };
    }
    if (a.type === "traveler") {
      const fields = {}; for (const k of ["last_name", "nationality", "passport_expires", "relationship", "home_city"]) if (a[k] !== undefined) fields[k] = a[k];
      const match = (travelerRows || []).find((t) => foldName(t.first_name) === foldName(a.first_name) && (!a.last_name || !t.last_name || foldName(t.last_name) === foldName(a.last_name)));
      if (match) {
        const old = {}; for (const k of Object.keys(fields)) old[k] = match[k] === undefined ? null : match[k];
        const w = await sb.from("travellers").update(fields).eq("id", match.id); if (w.error) return { error: w.error };
        await loadTravellers();
        return { undo: async () => { const u = await sb.from("travellers").update(old).eq("id", match.id); await loadTravellers(); return u; } };
      }
      const id = crypto.randomUUID();
      const w = await sb.from("travellers").insert({ id, first_name: a.first_name, ...fields }); if (w.error) return { error: w.error };
      await loadTravellers();
      return { undo: async () => { const u = await sb.from("travellers").delete().eq("id", id); await loadTravellers(); return u; } };
    }
    if (a.type === "points") {
      const cur = await sb.from("points").select("id, programme, tier, balance, unit, kind, as_of");
      if (cur.error) return { error: cur.error };
      const old = (cur.data || []).find((p) => foldName(p.programme) === foldName(a.programme));
      const today = now.slice(0, 10);
      if (old) {
        const set = {}; if (a.tier) set.tier = a.tier; if (Number.isInteger(a.balance)) { set.balance = a.balance; set.as_of = today; set.unit = a.unit; } if (a.kind && a.kind !== "other") set.kind = a.kind;
        const back = {}; for (const k of Object.keys(set)) back[k] = old[k];
        const w = await sb.from("points").update(set).eq("id", old.id); if (w.error) return { error: w.error };
        paintPoints();
        return { undo: async () => { const u = await sb.from("points").update(back).eq("id", old.id); paintPoints(); return u; } };
      }
      const row = { programme: a.programme, kind: a.kind || "other", unit: a.unit || "points", tier: a.tier || null, balance: Number.isInteger(a.balance) ? a.balance : 0, as_of: today };
      const w = await sb.from("points").insert(row).select("id").single(); if (w.error) return { error: w.error };
      paintPoints();
      return { undo: async () => { const u = await sb.from("points").delete().eq("id", w.data.id); paintPoints(); return u; } };
    }
    if (a.type === "home") {
      const cur = await sb.from("profiles").select("display_name, home_city").maybeSingle(); if (cur.error) return { error: cur.error };
      const name = (cur.data && cur.data.display_name) || (user.email || "Me").split("@")[0], was = cur.data ? cur.data.home_city : null;
      const w = await sb.from("profiles").upsert({ user_id: user.id, display_name: name, home_city: a.city, updated_at: now }, { onConflict: "user_id" }); if (w.error) return { error: w.error };
      loadProfile();
      return { undo: async () => { const u = await sb.from("profiles").upsert({ user_id: user.id, display_name: name, home_city: was, updated_at: new Date().toISOString() }, { onConflict: "user_id" }); loadProfile(); return u; } };
    }
    return { error: { message: "This change needs the latest version of the page. Reload, then try again." } };
  }
  { const at = { team: ".team-lede", you: "[data-panel=profile] .page-title" };   // Travelers is on You now: one box there for both
    if (noticeAtLeast(10)) for (const [k, q] of Object.entries(at)) { const n = $(q); if (n) n.after(deskChat(k)); } }

  // ---------- the planning team (see team.js) ----------
  (function paintTeam() {
    const T = window.TravelTeam; if (!T) return;
    // In the redesign (his screenshot 15 Dec 13:53): Mercury as a dark lead card, the specialists as one grouped list,
    // the inspector on her own card; section titles like the other tabs.
    const ul = $("#team-list");
    const head = (t, sub) => el("li", { class: "team-h", role: "presentation" }, el("h3", {}, t), sub ? el("p", { class: "muted small" }, sub) : "");
    const card = (m, cls) => {
      const face = el("span", { class: "face" }); face.innerHTML = T.svg(m.key);
      const body = el("div", { class: "member-body" }, el("p", { class: "role" }, m.role), el("span", { class: "who" }, m.name), el("p", { class: "does" }, m.does));
      // What this teammate knows about you (his ask 18 Dec 10:37): their preference lines, and a way to tell them more.
      if (AGENT_TRY[m.key]) body.append(el("div", { class: "knows", "data-knows": m.key }), el("button", { type: "button", class: "tell", onclick: () => pickAgent(m.key) }, "Tell " + m.name));
      if (AGENT_LEVERS[m.key]) body.append(leverSheet(m));
      return el("li", { class: "member " + cls + " tm-" + m.key }, face, body);
    };
    const lead = T.TEAM.find((m) => m.key === "steward"), critic = T.TEAM.find((m) => m.key === "critic");
    const specs = T.TEAM.filter((m) => m !== lead && m !== critic);
    if (lead) ul.append(card(lead, "lead"));
    ul.append(head("The specialists", specs.length + " of them, each on one part of the trip. Mercury briefs whoever the trip needs."));
    specs.forEach((m, i) => ul.append(card(m, "spec" + (i === 0 ? " first" : "") + (i === specs.length - 1 ? " last" : ""))));
    if (critic) { ul.append(head("Before a plan reaches you")); ul.append(card(critic, "inspector")); }
  })();

  // ---------- the team in one chat, and the trip's tabs (his direction, 11 Nov 21:08) ----------
  // With the live steward on, a trip opens on tabs: Chat · Trip · Wallet & passport · Suitcase. The chat stays one
  // thread; the team sits beside it (a strip on a phone, a column on a computer) and whoever spoke last comes forward.
  // The other parts of the trip page are moved into the tabs, not rebuilt, so every existing control keeps working.
  const LIVE_TEAM = ["steward", "critic", "stay", "rail", "air", "dining", "events", "around", "suitcase"];   // his message 14 Nov 11:21; Minerva, the inspector, 15 Dec 21:46
  const ALWAYS_ON = new Set(["steward", "critic"]);   // Mercury runs the trip and Minerva checks every plan: always working (his ask 15 Dec 21:46)
  // Tabs by kind (his ask 15 Dec; "Move sequentially through all of these", 16 Dec 10:43): the plan's parts sorted into
  // Lodging, Transport (between cities / getting around), Food & drink and Culture & sites, each with its teammates.
  const TAB_KEYS = ["chat", "trip", "stays", "transport", "food", "culture", "wallet", "suitcase"];   // Places folded into Food & drink and Culture & sites (his screenshot 16 Dec 14:30)
  const TAB_LABEL = { chat: "Chat", trip: "Itinerary", stays: "Lodging", transport: "Transport", food: "Food & drink", culture: "Sights & events", places: "Places", wallet: "Wallet & passport", suitcase: "Suitcase" };
  const KIND_TABS = {
    stays: { segs: [{ label: "", bys: ["stay"], team: ["stay"] }], none: "No place to stay on the itinerary yet." },
    transport: { segs: [{ label: "Between cities", bys: ["rail", "air", "coach", "ferry", "bus", "train"], team: ["rail", "air"] }, { label: "Getting around", bys: ["around"], team: ["around"] }], none: "Nothing on the itinerary here yet." },
    food: { segs: [{ label: "", bys: ["dining"], team: ["dining"] }], none: "No tables on the itinerary yet." },
    // Sights & events (his pick 16 Dec 14:3x): what's on during the trip's days, and sights with his saved See list.
    culture: { segs: [{ label: "What's on", bys: ["events"], team: ["events"], whatsOn: true, keep: (g) => !!cleanEvent(g.event) }, { label: "Sights", bys: ["events"], team: ["events"], places: true, keep: (g) => !cleanEvent(g.event) }], none: "Nothing on the itinerary here yet." }
  };
  const kindSeg = {};
  // The trip's days, one row on every section (his ask 1 Jan 16:17: "Make it collapsible and then add to each one"). The day
  // chosen follows him from section to section; whether the row is open is kept for the trip in this browser only, and until
  // he sets it, it's open once a part has a date.
  let dayPick = { trip: "", day: "" };
  const dayOn = () => current && dayPick.trip === current.id && tripDays(current).includes(dayPick.day) ? dayPick.day : "";
  const daysKey = () => "ts-days-" + (current && current.id);
  function daysOpen() { try { const v = localStorage.getItem(daysKey()); if (v) return v === "1"; } catch { /* storage off */ } return daysOpen.now != null && daysOpen.trip === current.id ? daysOpen.now : (kindLegs || []).some((g) => partDates(g)); }
  // The first and last day of a part: an event's own dates; a stay's nights (not the morning he leaves); else its day.
  function partDates(g) {
    const e = cleanEvent(g.event); if (e) return [String(e.start).slice(0, 10), String(e.end || e.start).slice(0, 10)];
    const n = Number(g.day); if (!(n >= 1) || !current || !current.date_from) return null;
    const at = (i) => new Date(Date.parse(current.date_from + "T12:00:00Z") + i * 864e5).toISOString().slice(0, 10);
    return [at(n - 1), at(n - 1 + (g.by === "stay" ? Math.max(nightsOf(g), 1) - 1 : 0))];
  }
  const partOn = (g, d) => { const r = partDates(g); return !!r && r[0] <= d && d <= r[1]; };
  function dayRow(k, parts) {
    if (!current || !current.date_from) return null;
    const days = tripDays(current); if (days.length < 2) return null;
    const on = dayOn(), open = daysOpen(), long = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
    const redraw = (sel) => { paintKinds(kindLegs); const P = $("#panel-" + k), t = P && P.querySelector(sel); if (t) t.focus({ preventScroll: true }); };
    const head = el("button", { type: "button", class: "days-head", "aria-expanded": String(open), "aria-controls": "days-" + k }, el("span", { class: "dh-k" }, "Days"), el("span", { class: "dh-v" }, on ? long(on) : "All days"), el("span", { class: "dh-c", "aria-hidden": "true" }));
    head.addEventListener("click", () => { daysOpen.trip = current.id; daysOpen.now = !open; try { localStorage.setItem(daysKey(), open ? "0" : "1"); } catch { /* storage off */ } redraw(".days-head"); });
    const line = el("div", { class: "day-line", id: "days-" + k, role: "tablist", "aria-label": "Days of the trip" }, ...["", ...days].map((d) => {
      const has = !!d && parts.some((g) => partOn(g, d));
      const b = el("button", { type: "button", role: "tab", "aria-selected": String(d === on), class: (d === on ? "on" : "") + (has ? " has" : ""), ...(d ? { "aria-label": long(d) + (has ? ", something planned" : "") } : {}) }, el("span", { class: "dl-stop", "aria-hidden": "true" }), el("span", { class: "dl-l" }, d ? dayLabel(d) : "All days"));
      b.addEventListener("click", () => { dayPick = { trip: current.id, day: d }; redraw(".day-line button.on"); }); return b; }));
    line.hidden = !open;
    return el("div", { class: "days-row" + (open ? " open" : "") }, head, line);
  }
  // The chosen day in view: a redraw, or a section just opened, would otherwise start the row at the first day again.
  function dayInView() { for (const l of document.querySelectorAll(".days-row .day-line")) { const b = l.querySelector("button.on"); if (b && l.clientWidth) l.scrollLeft = b.offsetLeft - (l.clientWidth - b.offsetWidth) / 2; } }
  const sightsMapOn = () => !!CFG.MAPKIT_TOKEN && noticeAtLeast(17);
  function tripDays(t) {
    const a = Date.parse(t.date_from + "T12:00:00Z"), b = Date.parse((t.date_to || t.date_from) + "T12:00:00Z"); if (isNaN(a) || isNaN(b) || b < a) return [];
    const out = []; for (let x = a; x <= b && out.length < 120; x += 864e5) out.push(new Date(x).toISOString().slice(0, 10)); return out;
  }
  const dayLabel = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", day: "numeric", timeZone: "UTC" });
  // The events' map: an event with a place in the plan is put at its coordinates (nothing searched); one without goes to
  // Apple's search as its title and the trip's cities (notice v17). Nothing Apple finds is kept.
  let evFrame = null, evPins = [];
  function eventsMap(parts) {
    const cities = tripCities(current);
    evPins = parts.slice(0, 40).map((g, i) => { const e = cleanEvent(g.event), pl = Array.isArray(g.places) ? g.places.find(okPlace) : null;
      const when = String(e.start).length > 10 ? dayLabel(String(e.start).slice(0, 10)) + " " + String(e.start).slice(11, 16) : dayLabel(String(e.start).slice(0, 10));
      return Object.assign({ id: "e" + i, name: String(g.title || "").slice(0, 80), kind: "event", kindLabel: "What's on", when, cities }, pl ? { at: [pl.lat, pl.lng] } : {}); });
    if (!evFrame) {
      evFrame = el("iframe", { class: "places-map events-map", title: "Map of what's on", src: MAP_SRC, loading: "lazy", referrerpolicy: "no-referrer" });
      window.addEventListener("message", (ev) => {
        if (!evFrame || ev.origin !== location.origin || ev.source !== evFrame.contentWindow) return;
        const d = ev.data || {};
        if (d.type === "map-hello" || d.type === "map-ready") evFrame.contentWindow.postMessage({ type: "pins", pins: evPins }, location.origin);
        if (d.type === "map-shown") { const n = $("#events-map-note"); if (n) n.textContent = d.shown + " on the map" + ((d.missing || []).length ? "; " + d.missing.length + " not found" : "") + ". Places come from the plan or Apple Maps search; check the venue before you go."; }
        if (d.type === "map-failed") { const n = $("#events-map-note"); if (n) n.textContent = "Apple's map didn't load just now. The list below has everything."; }
      });
    } else if (evFrame.contentWindow) setTimeout(() => evFrame.contentWindow && evFrame.contentWindow.postMessage({ type: "pins", pins: evPins }, location.origin), 0);
    return el("section", { class: "events-map-wrap", "aria-label": "Map of what's on" }, evFrame, el("p", { class: "muted small", id: "events-map-note", "aria-live": "polite" }, "Finding " + evPins.length + (evPins.length === 1 ? " event" : " events") + " on Apple's map…"));
  }
  let tabsOn = false, todoRefresh = () => {}, glanceLine = "", tripRoute = () => {};
  function setupTripTabs() {
    if (tabsOn || CFG.STEWARD_LIVE !== true) return;
    const detail = $("#trip-detail"), anchor = $("#trip-edit");
    if (!detail || !anchor) return;
    tabsOn = true;
    const nav = el("div", { class: "trip-tabs", id: "trip-tabs", role: "tablist", "aria-label": "Trip sections" },
      ...TAB_KEYS.map((k) => el("button", { type: "button", role: "tab", id: "tab-" + k, "aria-controls": "panel-" + k, "aria-selected": "false", tabindex: "-1",
        onclick: () => showTab(k) }, TAB_LABEL[k], el("span", { class: "tab-dot", hidden: "" }, el("span", { class: "sr-only" }, " (new)")))));
    // Arrow keys move between tabs, Home and End jump (review L11).
    nav.addEventListener("keydown", (e) => {
      const i = TAB_KEYS.findIndex((k) => $("#tab-" + k).classList.contains("on"));
      const j = e.key === "ArrowRight" ? (i + 1) % TAB_KEYS.length : e.key === "ArrowLeft" ? (i + TAB_KEYS.length - 1) % TAB_KEYS.length : e.key === "Home" ? 0 : e.key === "End" ? TAB_KEYS.length - 1 : -1;
      if (j < 0) return; e.preventDefault(); showTab(TAB_KEYS[j]); $("#tab-" + TAB_KEYS[j]).focus();
    });
    const panels = TAB_KEYS.map((k) => el("div", { class: "tab-panel", id: "panel-" + k, role: "tabpanel", "aria-labelledby": "tab-" + k, tabindex: "0", hidden: "" }));
    const P = Object.fromEntries(TAB_KEYS.map((k, i) => [k, panels[i]]));
    // Swipe between tabs (his ask 16 Dec 14:50; made fluid after his recording 16 Dec 16:00): the page follows the finger.
    swipePager(panels, (pn) => pn.id.replace(/^panel-/, ""), () => TAB_KEYS, (k) => { showTab(k); const b = $("#tab-" + k); if (b && b.scrollIntoView) b.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }); },
      "input, textarea, select, iframe, .leaflet-container, .story-wrap, .sm-circle, [data-noswipe]");
    const rail = el("aside", { class: "team-rail", id: "team-rail", "aria-label": "Your team in this chat" });
    for (const key of LIVE_TEAM) {
      const T = window.TravelTeam, m = T && T.TEAM.find((x) => x.key === key); if (!m) continue;
      const face = el("span", { class: "face" }); face.innerHTML = T.svg(key);
      rail.append(el("button", { type: "button", class: "mate", "data-agent": key, title: "Ask " + m.name + " (" + m.role + ")",
        onclick: () => { showTab("chat"); const t = $("#talk-text"); if (t.disabled) return; const names = LIVE_TEAM.map((k) => (T.TEAM.find((x) => x.key === k) || {}).name).filter(Boolean);
          const rest = t.value.replace(new RegExp("^(" + names.join("|") + "), ?"), "");   // one name at the front, never a pile (review L12)
          t.value = ALWAYS_ON.has(key) ? rest : m.name + ", " + rest; t.focus(); } },
        face, el("span", { class: "mate-name" }, m.name), el("span", { class: "mate-role" }, key === "steward" ? "Travel agent" : m.role)));
    }
    // Two groups (his ask 15 Dec 21:46): who's working on this trip, in colour and larger, and who's on call, smaller and
    // faded. Mercury and Minerva are always working; the others join once they've spoken on the trip.
    const W = el("div", { class: "rail-group working", id: "rail-working" }, el("span", { class: "rail-label" }, "Working")),
      I = el("div", { class: "rail-group idle", id: "rail-idle" }, el("span", { class: "rail-label" }, "On call"));
    for (const b of [...rail.querySelectorAll(".mate")]) { (ALWAYS_ON.has(b.dataset.agent) ? W : I).append(b); b.classList.toggle("working", ALWAYS_ON.has(b.dataset.agent)); }
    rail.prepend(W, I);
    rail.append(el("p", { class: "muted small rail-note" }, "Carbon and booking work behind the scenes on the plan."));
    // Everything after the edit form moves: the chat to Chat, the suitcase to Suitcase, documents to Wallet, the rest to Trip.
    const moving = []; for (let n = anchor.nextElementSibling; n; n = n.nextElementSibling) moving.push(n);
    // The two warnings (plan out of date, missing passport dates) stay above the tabs, so no tab hides them.
    let at = anchor;
    for (const n of moving) {
      if (n.id === "plan-stale" || n.id === "trip-docs") at = n;
      else if (n.id === "talk") P.chat.append(n);
      else if (n.id === "packing") P.suitcase.append(n);
      else P.trip.append(n);
    }
    // The Trip tab as a summary (his choice 16 Nov 23:30 ET, "Summary first"): the trip at a glance, the map, the itinerary
    // by day, the team at work; the plan's options and the brief, notes and sharing folded below. Changes go through the chat.
    {
      const kids = [...P.trip.children], byId = (id) => kids.find((n) => n.id === id);
      const itin = byId("itinerary"), work = byId("work"), plan = byId("plan");
      const rest = kids.filter((n) => n !== itin && n !== work && n !== plan);
      const fold = (id, label, nodes) => { const d = el("details", { class: "panel fold", id }, el("summary", {}, label)); d.append(...nodes); return d; };
      P.trip.replaceChildren(el("section", { id: "story-wrap", class: "story-wrap", hidden: "", "aria-label": "The trip on a map" }),
        el("section", { id: "trip-map-wrap", class: "panel map-wrap", hidden: "", "aria-label": "Map" }, el("h3", {}, "Map"), el("div", { id: "trip-map", class: "trip-map" }),
          el("p", { class: "muted small", id: "trip-map-note" })),
        itin, work, fold("plan-fold", "Plan options", [plan]), fold("trip-more", "Brief, notes and sharing", rest));
    }
    // The trip loop's strip pinned with the tabs, so it shows on every tab (his pick of T1, 15 Dec 20:56).
    const stage = $("#trip-stage");
    const sticky = el("div", { class: "trip-sticky", id: "trip-sticky" }, ...(stage ? [stage] : []), nav);
    // The trip's tabs on a line (Nav C, his pick 16 Dec 21:45): a route drops from the tab you're on, runs left and
    // becomes the line down the tab's cards, in the tab's colour. It follows the strip as it scrolls sideways.
    const tr = el("span", { class: "tt-route", id: "tt-route", "aria-hidden": "true" }); sticky.append(tr);
    tripRoute = () => {
      const on = nav.querySelector(".on"); if (!on || !sticky.offsetWidth) return;
      const r = on.getBoundingClientRect(), o = sticky.getBoundingClientRect();
      tr.style.width = Math.max(0, Math.round(r.left + r.width / 2 - o.left - sticky.clientLeft) - 3) + "px";   // starts 6px in, over the line
    };
    nav.addEventListener("scroll", () => tripRoute(), { passive: true }); window.addEventListener("resize", () => tripRoute());
    // The trip at a glance joins the to-do card (his screenshot 15 Dec 21:14, "need to be merged"): a few facts, each a
    // figure over its label. The route and the old date line stay in the page for the ticket's code, out of view: the
    // title card already shows the dates.
    const glance = el("section", { id: "trip-summary", class: "glance-sec", "aria-label": "At a glance" },
      el("div", { id: "glance-body", class: "glance-body" }),
      el("div", { class: "glance-route", hidden: "" }, $("#trip-stations"), $("#trip-dates")));
    detail.classList.add("tabbed");
    placeSecs.food = el("section", { class: "panel places-sec", id: "places", "aria-label": "Places to eat and drink" });
    placeSecs.culture = el("section", { class: "panel places-sec", id: "places-see", "aria-label": "Places to see" });
    P.food.append(placeSecs.food); P.culture.append(placeSecs.culture);
    P.wallet.append(el("section", { class: "panel", id: "wallet-people", "aria-label": "Passports" }),
      el("section", { class: "panel", id: "wallet-bookings", "aria-label": "Bookings" }));
    // What's still to do (his screenshot 15 Dec 19:19): the two warnings in one card under the trip's header, shown
    // only while one of them is.
    {
      const stale = $("#plan-stale"), docs = $("#trip-docs"), where = el("section", { id: "trip-where", class: "docs-warn", hidden: "", "aria-label": "Places to pin down" });
      if (stale && docs) {
        // A slim status bar above the tabs, so it shows on every tab (his screenshot 15 Dec 19:43): how many things are
        // to do and what they are, in a line; tap for the details.
        // One card for what's to do and the trip at a glance (his screenshot 15 Dec 21:14): the count in bold, what the
        // items are under it, the booking count on the right; open, the items, then the facts.
        const count = el("span", { class: "todo-count" }), what = el("span", { class: "todo-what" });
        const todo = el("details", { id: "trip-todo", class: "todo-bar status-card" },
          el("summary", {}, el("span", { class: "todo-stage", id: "todo-stage" }), el("span", { class: "todo-icon", "aria-hidden": "true" }), el("span", { class: "todo-lines" }, count, what),
            el("span", { class: "glance-peek", id: "glance-peek" }), el("span", { class: "todo-chev", "aria-hidden": "true" })));
        stale.before(todo); todo.append(stale, docs, where, glance); at = todo;   // the tabs go after the card, not inside it
        // Each item shows its headline and its action; the why folds behind an info button, in smaller, lighter text
        // (his screenshot 15 Dec 21:46). The sections are redrawn by their own code, so the button is added back each time.
        const infoFor = (x) => {
          const h = x.querySelector("h4"); if (!h || h.querySelector(".info-btn") || !x.querySelector(":scope > p")) return;
          const b = el("button", { type: "button", class: "info-btn", "aria-expanded": "false", "aria-label": "More about this", title: "More about this" }, "i");
          b.addEventListener("click", (e) => { e.preventDefault(); const on = x.classList.toggle("more"); b.setAttribute("aria-expanded", on ? "true" : "false"); });
          h.append(b); x.classList.remove("more");
        };
        const sum = () => {
          const on = [stale, docs, where].filter((x) => !x.hidden);
          for (const x of on) infoFor(x);
          todo.classList.toggle("all-clear", !on.length);
          count.textContent = on.length ? on.length + " to do" : "Nothing to do";
          what.textContent = on.length ? on.map((x) => { const h = x.querySelector("h4, h3, strong"); return h ? (h.firstChild && h.firstChild.nodeType === 3 ? h.firstChild.textContent : h.textContent).trim() : x.getAttribute("aria-label") || ""; }).filter(Boolean).join(" · ") : glanceLine;
        };
        todoRefresh = sum;
        new MutationObserver(sum).observe(stale, { attributes: true, childList: true, subtree: true });
        new MutationObserver(sum).observe(docs, { attributes: true, childList: true, subtree: true });
        new MutationObserver(sum).observe(where, { attributes: true, childList: true, subtree: true });
        sum();
      }
    }
    // The chat as its own card, and under it what the team can be given (his screenshot 15 Dec 19:19).
    P.chat.append(shareCard());
    // Loyalty lives on the You tab (his ask 15 Dec 15:13): a trip's Wallet keeps its bookings and passports, and a
    // booking with a programme you hold links to it there.
    // The team comes first in reading order, as it shows on a phone; on a computer CSS moves it to the right (review L11).
    // The team sits in the chat card, under its title (his screenshot 15 Dec 19:43).
    const body = el("div", { class: "trip-body" }, el("div", { class: "trip-main" }, sticky, ...panels));
    { const talk = P.chat.querySelector("#talk"), h = talk && talk.querySelector("h3"); if (h) h.after(rail); else P.chat.prepend(rail); }
    at.after(body);
    // The to-do card above the strip and the tabs (his screenshot 16 Dec 00:24, "elevated above the tabs").
    { const todo = $("#trip-todo"); if (todo) sticky.before(todo); }
    $("#talk h3").textContent = "Talk to your team";
    $("#talk h3").classList.add("talk-title");
    $("#talk-intro").textContent = "One chat with the whole team. Mercury leads and brings in whoever a question is for; they fill the Trip, Wallet & passport and Suitcase tabs as you go. Places, prices and times are suggestions until the team checks them.";
    $("#talk-text").placeholder = "Ask or tell the team…";
    showTab("chat");
  }
  function showTab(k) {
    if (!tabsOn) return;
    const det = $("#trip-detail"); if (det) det.dataset.tab = k;   // the team's faces show with the chat only, on a phone
    for (const t of TAB_KEYS) {
      const on = t === k;
      $("#panel-" + t).hidden = !on;
      const b = $("#tab-" + t); b.setAttribute("aria-selected", on ? "true" : "false"); b.setAttribute("tabindex", on ? "0" : "-1"); b.classList.toggle("on", on);
      if (on) b.querySelector(".tab-dot").hidden = true;
    }
    tripRoute(); requestAnimationFrame(() => tripRoute());
    if (k === "chat") toLatest();
    dayInView();
    if (k === "trip" && tripMap) setTimeout(() => { try { tripMap.invalidateSize(); fitMap(); } catch (_) { /* map not ready */ } }, 50);
  }
  function dotTab(k) { if (tabsOn && !$("#tab-" + k).classList.contains("on")) $("#tab-" + k + " .tab-dot").hidden = false; }
  // Who's speaking: the last team voice comes forward; while a message is out, Mercury is "thinking".
  function paintRail(rows, thinking) {
    if (!tabsOn) return;
    const last = [...(rows || [])].reverse().find((m) => m.kind !== "user" && m.kind !== "handoff" && m.agent);
    const lead = thinking ? "steward" : last ? last.agent : "steward";
    const busy = new Set([...ALWAYS_ON, lead, ...(rows || []).filter((m) => m.kind !== "user" && m.kind !== "handoff" && m.agent).map((m) => m.agent)]);
    const W = $("#rail-working"), I = $("#rail-idle");
    if (W && I) for (const key of LIVE_TEAM) { const b = $('#team-rail .mate[data-agent="' + key + '"]'); if (b) (busy.has(key) ? W : I).append(b); }
    if (I) I.hidden = !I.querySelector(".mate");
    for (const b of document.querySelectorAll("#team-rail .mate")) {
      const on = b.dataset.agent === lead;
      b.classList.toggle("working", busy.has(b.dataset.agent));
      b.classList.toggle("speaking", on); b.classList.toggle("thinking", on && !!thinking);
      b.setAttribute("aria-current", on ? "true" : "false");
    }
  }
  let lastThread = [];
  // Wallet & passport: the travelers going on this trip, with the passport expiry the pilot keeps (dates only).
  function paintWallet(bp) {
    const box = $("#wallet-people"); if (!box) return;
    paintBookings(); paintPoints(); paintPlaces();
    const going = new Set(Array.isArray(bp && bp.who) ? bp.who : []);
    const rows = (travelerRows || []).filter((t) => going.has(t.id));
    box.replaceChildren(el("h3", {}, "Passports"));
    if (current && user && current.owner !== user.id) { box.append(el("p", { class: "muted small" }, "Only the trip's owner sees passport dates; yours are under Travelers, on You.")); return; }   // review L10
    if (!rows.length) { box.append(el("p", { class: "muted small" }, "Tick who's going in the Trip tab's brief, and their passport expiry dates show here.")); return; }
    // Each passport as a card, Wallet-style (his ask 14 Dec 19:32): the name large, then nationality and expiry, and one
    // pill measured against the trip's last day. Six months is a common entry rule, not a verdict: the pill says to check.
    const ul = el("ul", { class: "list pass-list" }), end = current && (current.date_to || current.date_from);
    rows.forEach((t, i) => {
      const exp = t.passport_expires ? Date.parse(t.passport_expires + "T00:00:00Z") : NaN, last = end ? Date.parse(end + "T00:00:00Z") : NaN;
      const six = Number.isFinite(last) ? last + 182 * 864e5 : NaN;
      const [kind, word] = !Number.isFinite(exp) ? ["none", "Expiry not added"] : Number.isFinite(last) && exp < last ? ["out", "Expires before the trip ends"]
        : Number.isFinite(six) && exp < six ? ["wait", "Under 6 months after you return · check entry rules"] : ["ok", Number.isFinite(last) ? "Over 6 months after you return" : "Expiry added"];
      ul.append(el("li", { class: "pass-card pc-" + (i % 4) },
        el("span", { class: "pass-band", "aria-hidden": "true" }),
        el("span", { class: "pass-label" }, "Passport"),
        el("span", { class: "who pass-name" }, [t.first_name, t.last_name].filter(Boolean).join(" ")),
        el("span", { class: "muted grow pass-meta" }, [t.nationality, t.passport_expires ? "passport expires " + fmtDate(t.passport_expires).replace(/^[A-Za-z]{3}, /, "") : "passport expiry not added"].filter(Boolean).join(", ")),
        el("span", { class: "fold-pill pass-pill p-" + kind }, word)));
    });
    box.append(ul, el("p", { class: "muted small" }, "Entry rules for the countries on the route are checked by the planning team at the source; Mercury's chat can't confirm them."));
  }
  // Bookings and points (store v0.2.0, his choice 11 Nov). Until the store has them (the change waits for notice v5),
  // the sections say so. Vendor, dates, amount, status and payment only: never a booking reference, ticket or member
  // number (no field for them, and the store's never-kept check refuses long numbers and codes; a short reference such
  // as a six-letter airline code can slip past it, so the form asks people not to type one).
  const BOOK_KIND = { stay: "Stay", rail: "Train", air: "Flight", coach: "Coach", ferry: "Ferry", event: "Event", dining: "Table", other: "Other" };
  const PAY_WORD = { paid: "paid", due: "due later", at_property: "pay at the property" };
  const missingTable = (e) => e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|Could not find the table/i.test(String(e.message || "")));
  const money = (a, c) => (a == null ? "" : (c || "") + " " + Number(a).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  // The binder (board 19, his "Approved" 26 Dec 16:08 PT): the trip's bookings and the picked plan's parts still to book,
  // grouped by day in time order, with filters. A part counts as booked once a booking on the trip carries its title (D-565);
  // then only the booking shows. Display only: nothing here books, and no reference is kept (D-614).
  let bookRows = null, binderLegs = [], binderFilter = "all";
  const BINDER_GROUP = { rail: "travel", air: "travel", coach: "travel", ferry: "travel", stay: "stays", dining: "tables", event: "tables" };
  const BINDER_FILTERS = [["all", "All"], ["travel", "Travel"], ["stays", "Stays"], ["tables", "Tables & tickets"], ["other", "Other"]];   // Other shows only when something is in it, so the counts add up (review 26 Dec)
  const DAY_RANK = (k) => ({ rail: 0, air: 0, coach: 0, ferry: 0, train: 0, stay: 1 }[k] ?? 2);   // within a day: getting there, then the stay, then the rest
  const LEG_BOOK_KIND = { rail: "rail", train: "rail", bus: "coach", coach: "coach", ferry: "ferry", air: "air", stay: "stay", dining: "dining", events: "event" };
  function bookingCard(b) {
      const when = [b.date_from && fmtDate(b.date_from), b.date_to && b.date_to !== b.date_from && fmtDate(b.date_to)].filter(Boolean).join(" – ");
      const cost = money(b.amount, b.currency).trim();
      const li = el("li", { class: "book-card bk-" + (BOOK_KIND[b.kind] ? b.kind : "other") + (b.status === "cancelled" ? " cancelled" : "") },
        el("div", { class: "bk-top" }, el("span", { class: "tag" }, BOOK_KIND[b.kind] || "Other"),
          el("span", { class: "state-chip", "data-state": !b.status || b.status === "booked" ? "booked" : "other" }, !b.status || b.status === "booked" ? "Booked" : String(b.status).replace(/^./, (c) => c.toUpperCase())),
          tripCanWrite ? el("button", { type: "button", class: "link small bk-remove", "aria-label": "Remove " + b.title, onclick: async () => {
            if (!(await confirmBox("Remove this booking from the trip? This doesn't cancel it with the seller."))) return;
            const r = await sb.from("bookings").delete().eq("id", b.id); r.error ? flash(explain(r.error), "bad") : paintBookings();
          } }, "Remove") : ""),
        el("div", { class: "grow" }, el("div", { class: "who" }, String(b.title)),
          el("div", { class: "bk-vendor" }, String(b.vendor)),
          when ? el("div", { class: "bk-when" }, when) : "",
          cost || b.pay ? el("div", { class: "bk-money" }, cost ? el("strong", {}, cost) : "", b.pay ? el("span", { class: "muted small" }, (cost ? " · " : "") + PAY_WORD[b.pay]) : "") : "",
          b.note ? el("div", { class: "muted small" }, String(b.note)) : "",
          (() => { const p = programmeFor(b); if (!p) return "";
            return el("div", { class: "book-loyal" }, el("span", {}, "Your " + p.programme + (p.tier ? " · " + p.tier : "") + (p.balance != null ? " · " + Number(p.balance).toLocaleString("en-US") + " " + p.unit : "")),
              el("button", { type: "button", class: "link small", onclick: () => openProgramme(p.programme) }, "Open in You")); })()));
      return li;
  }
  function partCard(g) {
    const kind = LEG_BOOK_KIND[g.by], d = legDate(g), started = startedLegs.has(String(g.title).trim().toLowerCase());
    const url = g.book && g.book.url ? fitted(g.book.url, g) : "";
    return el("li", { class: "book-card part-card bk-" + kind },
      el("div", { class: "bk-top" }, el("span", { class: "tag" }, BOOK_KIND[kind] || "Other"),
        el("span", { class: "state-chip", "data-state": started ? "started" : "tentative" }, started ? "Booking started" : "Not booked")),
      el("div", { class: "grow" }, el("div", { class: "who" }, String(g.hotel || g.title)),
        g.hotel ? el("div", { class: "bk-vendor" }, String(g.title)) : "",
        el("div", { class: "bk-when" }, [g.day ? "Day " + g.day : "", d ? fmtDate(d) : ""].filter(Boolean).join(" · ") || "No date yet"),
        url ? el("div", { class: "bk-actions small" }, (() => { const a = extLink(url, g.book.label || "Book on the seller's site", "book"); if (a.dataset) a.dataset.leg = String(g.title || "").slice(0, 120); return a; })(),   // the click records Booking started, as on the itinerary (review 26 Dec)
          tripCanWrite ? el("button", { type: "button", class: "link booked-btn", onclick: () => prefillBooking(g) }, "I've booked this") : "") : ""));
  }
  function binderList(rows) {
    const live = rows.filter((b) => b.status !== "cancelled"), done = new Set(live.flatMap((b) => String(b.title || "").split(" + ").map((t) => t.trim().toLowerCase())));
    const needsBooking = (g) => { if (!LEG_BOOK_KIND[g.by]) return false; if (g.by !== "dining" && g.by !== "events") return true;
      const ev = cleanEvent(g.event); return !!(g.book && g.book.url) || !!(ev && ev.tickets !== "free"); };   // a free sight or a walk-in table isn't something to book
    const partDate = (g) => legDate(g) || (() => { const ev = g.by === "events" ? cleanEvent(g.event) : null; return ev ? String(ev.start).slice(0, 10) : ""; })();
    const parts = (binderLegs.trip === current ? binderLegs : []).filter((g) => needsBooking(g) && !done.has(String(g.title).trim().toLowerCase()));
    const items = [...rows.map((b) => ({ date: b.date_from || "", rank: DAY_RANK(b.kind), group: BINDER_GROUP[b.kind] || "other", li: () => bookingCard(b) })),
      ...parts.map((g) => ({ date: partDate(g), rank: DAY_RANK(LEG_BOOK_KIND[g.by]), group: BINDER_GROUP[LEG_BOOK_KIND[g.by]] || "other", li: () => partCard(g) }))]
      .map((x, i) => [x, i]).sort((a, b) => (!a[0].date - !b[0].date) || a[0].date.localeCompare(b[0].date) || (a[0].rank - b[0].rank) || (a[1] - b[1])).map((x) => x[0]);
    const wrap = el("div", { class: "binder-list" });
    if (!items.length) { wrap.append(el("ul", { class: "list bookings book-list" }, el("li", { class: "empty" }, "Nothing booked yet. What you book shows here, so the whole trip is in one place."))); return wrap; }
    const count = (k) => k === "all" ? items.length : items.filter((x) => x.group === k).length;
    if (!count(binderFilter)) binderFilter = "all";
    const bar = el("div", { class: "seg-bar binder-filters", role: "tablist", "aria-label": "Show in the binder" });
    for (const [k, w] of BINDER_FILTERS) { const n = count(k); if (k !== "all" && !n) continue;
      bar.append(el("button", { type: "button", role: "tab", class: "seg", "data-filter": k, "aria-selected": String(k === binderFilter), onclick: () => { binderFilter = k; refreshBinder(); } }, w + " " + n)); }
    const ul = el("ul", { class: "list bookings book-list" });
    let day = null;
    for (const x of items) {
      if (binderFilter !== "all" && x.group !== binderFilter) continue;
      const head = x.date ? fmtDate(x.date) : "No date yet";
      if (head !== day) { ul.append(el("li", { class: "binder-day" }, el("h4", {}, head))); day = head; }
      ul.append(x.li());
    }
    wrap.append(bar, ul); return wrap;
  }
  function refreshBinder() {
    const box = $("#wallet-bookings"), old = box && box.querySelector(".binder-list");
    if (!old || !bookRows || bookRows.trip !== current) return;
    old.replaceWith(binderList(bookRows.rows));
  }
  // ---------- offline (board 18, his "Approved" 26 Dec 16:08 PT; on with notice v14) ----------
  // Each trip he opens is saved on this device: its name and dates, the plan's parts by day with their state, and the
  // bookings on the trip (kind, seller, title, dates, status, when paid; no amounts, never a reference, which the pilot
  // never keeps). Kept for the last three trips, for the person signed in; cleared on sign-out and on Delete my data.
  // With no signal the app shows that copy instead of asking for sign-in. Nothing is sent anywhere.
  const OFFLINE_KEY = "sd-offline-v1", offlineOn = () => noticeAtLeast(14);
  function readOffline() { try { const o = JSON.parse(localStorage.getItem(OFFLINE_KEY) || "null"); return o && typeof o === "object" && o.trips ? o : null; } catch (_) { return null; } }
  function clearOffline() { try { localStorage.removeItem(OFFLINE_KEY); localStorage.removeItem("sd-loc"); for (const k of Object.keys(localStorage)) if (k.startsWith("sd-drop-")) localStorage.removeItem(k); } catch (_) { /* storage off */ } }   // sign-out and delete also clear where you are (notice v18)
  let appShown = false, dropTimer = null, landed = false;
  const offlineNow = () => !navigator.onLine;
  const netFail = (e) => !!e && (e.name === "TypeError" || e.name === "AuthRetryableFetchError" || /fetch|network|load failed/i.test(String(e.message || e)));
  // The account id of the sign-in saved in this browser, even if it has expired: with no signal the library can't refresh it.
  // Read only to match the saved copy's owner; nothing is sent.
  function storedUserId() {
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!/^sb-.+-auth-token$/.test(k || "")) continue;
      const v = JSON.parse(localStorage.getItem(k) || "null"), u = v && (v.user || (v.currentSession && v.currentSession.user)); if (u && typeof u.id === "string") return u.id; } } catch (_) { /* storage off */ }
    return null;
  }
  function writeOffline(o) { try { localStorage.setItem(OFFLINE_KEY, JSON.stringify(o)); } catch (_) { /* storage full or off */ } }
  function dropOffline(ids) {   // a deleted trip, or one no longer shared with him, leaves the copy (review 26 Dec)
    const o = readOffline(); if (!o) return; const gone = ids.filter((i) => o.trips[i]); if (!gone.length) return;
    for (const i of gone) delete o.trips[i]; writeOffline(o);
  }
  function pruneOffline(liveIds) { const o = readOffline(); if (!o || !user || o.who !== user.id) return; const live = new Set(liveIds); dropOffline(Object.keys(o.trips).filter((i) => !live.has(i))); }
  const localDay = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  async function signOutHere() {   // with no signal the server never answers, so the sign-in is cleared on this device (review 26 Dec)
    clearOffline();
    let r; try { r = await sb.auth.signOut(); } catch (e) { r = { error: e }; }
    if (r && r.error) { try { await sb.auth.signOut({ scope: "local" }); } catch (_) { /* nothing more to clear */ } }
  }
  function saveOffline() {
    if (!offlineOn() || !user || !current || (binderLegs.length && binderLegs.trip !== current)) return;   // never another trip's parts (review 26 Dec)
    const t = (x) => String(x || "").trim().toLowerCase();
    const parts = (binderLegs.trip === current ? binderLegs : []).slice(0, 80).map((g) => ({ day: Number.isInteger(g.day) ? g.day : null, date: legDate(g) || null, kind: LEG_TAG[g.by] || "Other", by: KIND_OF[g.by] || "other",
      title: String(g.hotel || g.title || "").slice(0, 140), sub: g.hotel ? String(g.title || "").slice(0, 140) : "",
      state: bookedTitles.has(t(g.title)) ? "booked" : startedLegs.has(t(g.title)) ? "started" : "tentative" }));
    const books = bookRows && bookRows.trip === current ? bookRows.rows.slice(0, 80).map((b) => ({ kind: BOOK_KIND[b.kind] || "Other", k: b.kind, vendor: String(b.vendor || "").slice(0, 80), title: String(b.title || "").slice(0, 140),
      from: b.date_from || null, to: b.date_to || null, status: b.status || "booked", pay: b.pay || null })) : null;
    const o = readOffline(), keep = o && o.who === user.id ? o.trips : {};
    const prev = keep[current.id] || {};
    keep[current.id] = { title: String(current.title || "").slice(0, 120), from: current.date_from || null, to: current.date_to || null, parts, books: books || prev.books || [], savedAt: new Date().toISOString() };
    const ids = Object.keys(keep).sort((a, b) => String(keep[b].savedAt).localeCompare(String(keep[a].savedAt))).slice(0, 3);
    writeOffline({ v: 1, who: user.id, trips: Object.fromEntries(ids.map((i) => [i, keep[i]])) });
  }
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 2 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; };
  function showOffline(who) {
    const o = readOffline(), box = $("#offline-view"), me = who || (user && user.id);
    if (!box || !offlineOn() || !o || !me || o.who !== me) return false;
    const today = localDay();   // his phone's date, not UTC (review 26 Dec)
    const list = Object.values(o.trips).sort((a, b) => ((b.from <= today && today <= (b.to || b.from)) - (a.from <= today && today <= (a.to || a.from))) || String(b.savedAt).localeCompare(String(a.savedAt)));
    if (!list.length) return false;
    box.replaceChildren(el("div", { class: "offline-banner", role: "status" }, el("strong", {}, "Offline · your trips are on this phone"),
      el("span", {}, "Saved " + ago(list[0].savedAt) + ". Prices, tables and the team need a connection; the app comes back when you're online.")));
    for (const tr of list) {
      const items = [...tr.parts.filter((g) => g.state !== "booked" || !tr.books.length).map((g) => ({ date: g.date || "", rank: DAY_RANK(g.by), li: () => el("li", { class: "book-card bk-" + ({ train: "rail", air: "air", stay: "stay", table: "dining", event: "event" }[g.by] || "other") },
          el("div", { class: "bk-top" }, el("span", { class: "tag" }, g.kind), el("span", { class: "state-chip", "data-state": g.state }, { booked: "Booked", started: "Booking started", tentative: "Tentative" }[g.state] || "Tentative")),
          el("div", { class: "who" }, g.title), g.sub ? el("div", { class: "bk-vendor" }, g.sub) : "", el("div", { class: "bk-when" }, [g.day ? "Day " + g.day : "", g.date ? fmtDate(g.date) : ""].filter(Boolean).join(" · "))) })),
        ...tr.books.map((b) => ({ date: b.from || "", rank: DAY_RANK(b.k), li: () => el("li", { class: "book-card bk-" + (b.k || "other") + (b.status === "cancelled" ? " cancelled" : "") },
          el("div", { class: "bk-top" }, el("span", { class: "tag" }, b.kind), el("span", { class: "state-chip", "data-state": "booked" }, b.status === "cancelled" ? "Cancelled" : "Booked")),
          el("div", { class: "who" }, b.title), el("div", { class: "bk-vendor" }, b.vendor),
          el("div", { class: "bk-when" }, [b.from && fmtDate(b.from), b.to && b.to !== b.from && fmtDate(b.to)].filter(Boolean).join(" – ") + (b.pay ? (b.from ? " · " : "") + PAY_WORD[b.pay] : ""))) }))]
        .map((x, i) => [x, i]).sort((a, b) => (!a[0].date - !b[0].date) || a[0].date.localeCompare(b[0].date) || (a[0].rank - b[0].rank) || (a[1] - b[1])).map((x) => x[0]);
      const ul = el("ul", { class: "list book-list" }); let day = null;
      for (const x of items) { const h = x.date ? (x.date === today ? "Today · " : "") + fmtDate(x.date) : "No date yet"; if (h !== day) { ul.append(el("li", { class: "binder-day" }, el("h4", {}, h))); day = h; } ul.append(x.li()); }
      if (!items.length) ul.append(el("li", { class: "empty" }, "Nothing planned or booked was saved for this trip."));
      box.append(el("section", { class: "offline-trip" }, el("h2", {}, tr.title), el("p", { class: "muted small" }, [tr.from && fmtDate(tr.from), tr.to && tr.to !== tr.from && fmtDate(tr.to)].filter(Boolean).join(" – ")), ul));
    }
    box.hidden = false; $("#view-consent").hidden = true; $("#view-app").hidden = true;
    return true;
  }
  // A short drop (a tunnel, a lift) keeps the app as it is, with a note; only a drop of more than 10 seconds switches to the
  // saved trips. Back online, the app returns as he left it (review 26 Dec).
  window.addEventListener("offline", () => {
    if (!offlineOn() || !user) return;
    flash("No signal. What's on screen stays; changes wait until you're back online.", "bad");
    clearTimeout(dropTimer); dropTimer = setTimeout(() => { if (offlineNow()) showOffline(); }, 10000);
  });
  window.addEventListener("online", () => {
    clearTimeout(dropTimer); const box = $("#offline-view");
    if (!box || box.hidden) return;
    if (!appShown) return location.reload();   // it opened offline: load it properly now
    box.hidden = true; $("#view-app").hidden = false;
  });
  // A new release reaches an open app (his recording 30 Dec 22:27: the Home Screen app resumed the old page, and Pages
  // lets a phone keep the page for ten minutes). When the app comes to the front, and every ten minutes while it's in
  // front, it asks for the live page with no cache and compares its script's tag with the one running. On a new one it
  // reloads at once if nothing is being typed; otherwise it offers Reload. Nothing about the person is sent.
  const runningTag = (() => { const sc = document.querySelector('script[src*="app.js"]'); const m = sc && /[?&]v=([0-9a-z]+)/.exec(sc.getAttribute("src")); return m ? m[1] : ""; })();
  let updChecked = 0;
  async function checkUpdate() {
    if (!runningTag || !navigator.onLine || Date.now() - updChecked < 60000) return; updChecked = Date.now();
    try {
      const r = await fetch("index.html?nc=" + Date.now(), { cache: "no-store", credentials: "same-origin" }); if (!r.ok) return;
      const m = /app\.js\?v=([0-9a-z]+)/.exec(await r.text()); if (!m || m[1] === runningTag) return;
      const typing = [...document.querySelectorAll("input[type=text], input:not([type]), textarea")].some((x) => x.value && x.value.trim()) || (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName));
      let tried = ""; try { tried = sessionStorage.getItem("sd-upd") || ""; } catch (_) { /* storage off */ }
      if (!typing && tried !== m[1]) { try { sessionStorage.setItem("sd-upd", m[1]); } catch (_) { /* storage off */ } location.reload(); return; }
      if ($("#update-ready")) return;
      const b = el("button", { type: "button", id: "update-ready", class: "update-ready" }, "A new version is ready · Reload");
      b.addEventListener("click", () => location.reload()); document.body.append(b);
    } catch (_) { /* offline or refused: try again later */ }
  }
  window.__checkUpdate = checkUpdate;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkUpdate(); });
  setInterval(() => { if (document.visibilityState === "visible") checkUpdate(); }, 10 * 60 * 1000);
  if ("serviceWorker" in navigator) {
    if (offlineOn()) navigator.serviceWorker.register("sw.js").catch(() => { /* not on this browser */ });
    else navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => { const w = r.active || r.waiting || r.installing; if (w && /\/sw\.js$/.test(new URL(w.scriptURL).pathname)) r.unregister(); })).catch(() => { /* none */ });   // offline switched off: no worker left behind
  }
  let bookPaint = 0;
  async function paintBookings() {
    const box = $("#wallet-bookings"); if (!box || !current) return;
    // Two paints can overlap (the Wallet tab and a booking both ask); only the latest is drawn, all at once (his
    // screenshot 15 Dec 17:50 showed the empty line twice).
    const mine = ++bookPaint, trip = current;
    const { data, error } = await sb.from("bookings").select("id, kind, vendor, title, date_from, date_to, amount, currency, status, pay, note, created_by").eq("trip_id", trip.id).order("date_from");
    const out = [el("h3", {}, "The binder")];
    const draw = () => { if (mine === bookPaint && trip === current) box.replaceChildren(...out); };
    if (error) { out.push(el("p", { class: "muted small" }, missingTable(error) ? "Bookings come here once the next version of the notice is approved: vendor, dates, amount and status, never booking references or ticket numbers." : explain(error))); return draw(); }
    const rows = data || [];
    await loadMyPoints();
    if (mine !== bookPaint) return;
    markBookedLegs(new Set(rows.filter((b) => b.status !== "cancelled").flatMap((b) => String(b.title || "").split(" + ").map((t) => t.trim().toLowerCase()))));
    bookRows = { trip, rows }; saveOffline();
    out.push(el("p", { class: "muted small binder-intro" }, "The binder: every booking, and every part of the plan still to book, in time order. Each booking is what you added; references and ticket numbers stay in the seller's email."));
    out.push(binderList(rows));
    if (!tripCanWrite) return draw();
    // What loads by itself comes first, the form second (his ask 1 Jan 16:59): bookings found in his email, then the binder,
    // then a confirmation to share, then the form, folded.
    const next = noticeAtLeast(22), found = next ? await findsBox(trip, rows) : null;
    if (mine !== bookPaint) return;
    if (found) out.splice(1, 0, found);
    if (next) out.push(addMore("Add from a confirmation", shareConfirm(trip), "confirm", !rows.length));
    out.push(addMore(next ? "Add one yourself" : "Add a booking", bookForm(trip), "book", !rows.length && !next));
    draw();
  }
  // The booking form: blank, or filled from a confirmation for him to check. Adds to the trip it was drawn for.
  function bookForm(trip, b, done) {
    const f = el("form", { class: "stack " + (b ? "book-read" : "book-add"), autocomplete: "off" },
      el("div", { class: "row" },
        el("label", { class: "field" }, "What", el("select", { name: "kind" }, ...Object.entries(BOOK_KIND).map(([k, v]) => el("option", { value: k }, v)))),
        el("label", { class: "field" }, "Seller", el("input", { name: "vendor", maxlength: "80", required: "", placeholder: "e.g. the hotel or railway" }))),
      el("label", { class: "field" }, "Short description", el("input", { name: "title", maxlength: "120", required: "", placeholder: "e.g. Two nights in Sapporo" })),
      el("div", { class: "row" }, el("label", { class: "field" }, "From", el("input", { type: "date", name: "date_from" })), el("label", { class: "field" }, "To", el("input", { type: "date", name: "date_to" }))),
      el("div", { class: "row" }, el("label", { class: "field" }, "Amount", el("input", { type: "number", name: "amount", min: "0", step: "0.01", inputmode: "decimal" })),
        el("label", { class: "field" }, "Currency", el("input", { name: "currency", maxlength: "3", placeholder: "USD", autocapitalize: "characters" })),
        el("label", { class: "field" }, "Payment", el("select", { name: "pay" }, el("option", { value: "" }, "—"), ...Object.entries(PAY_WORD).map(([k, v]) => el("option", { value: k }, v))))),
      b ? partPick(b) : "",
      el("p", { class: "muted small" }, "Leave out booking references, ticket and seat numbers: they stay in the seller's email."),
      el("button", { type: "submit" }, "Add booking"));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = (n) => f.elements.namedItem(n).value.trim();
      const amount = v("amount") === "" ? null : Number(v("amount")), currency = v("currency").toUpperCase() || null;
      if ((amount === null) !== (currency === null)) return flash("Add both the amount and its currency, or neither.", "bad");
      if (currency && !/^[A-Z]{3}$/.test(currency)) return flash("Currency is a three-letter code, like USD or JPY.", "bad");
      for (const n of ["vendor", "title"]) { const nk = neverKept(v(n)); if (nk) return flash("Not added: this looks like " + nk + ", which the pilot never keeps.", "bad"); }
      const go = f.querySelector("button[type=submit]"); go.disabled = true;   // a second tap doesn't add it twice
      const r = await sb.from("bookings").insert({ trip_id: trip.id, kind: v("kind"), vendor: v("vendor"), title: (f.elements.namedItem("part") && v("part")) || v("title"), date_from: v("date_from") || null, date_to: v("date_to") || null, amount, currency, pay: v("pay") || null });
      if (r.error) { go.disabled = false; return flash(explain(r.error), "bad"); }
      flash("Booking added.", "ok"); if (done) done(); else paintBookings();
    });
    if (b) for (const n of ["kind", "vendor", "title", "date_from", "date_to", "amount", "currency", "pay"]) if (b[n] != null) f.elements.namedItem(n).value = b[n];
    return f;
  }
  // Which part of the plan a booking is: naming it marks that part booked. Suggested only when one part fits on kind and
  // day; he can change it. Nothing to show when the plan has no part of that kind left to book.
  function partPick(b) {
    const live = new Set(((bookRows && bookRows.rows) || []).filter((x) => x.status !== "cancelled").flatMap((x) => String(x.title || "").split(" + ").map((t) => t.trim().toLowerCase())));
    const parts = (binderLegs.trip === current ? binderLegs : []).filter((g) => LEG_BOOK_KIND[g.by] === b.kind && !live.has(String(g.title).trim().toLowerCase()));
    if (!parts.length) return "";
    const fits = parts.filter((g) => b.date_from && legDate(g) === b.date_from);
    const sel = el("select", { name: "part" }, el("option", { value: "" }, "None of these"), ...parts.map((g) => el("option", { value: String(g.title).slice(0, 120) }, String(g.title))));
    sel.value = fits.length === 1 ? String(fits[0].title).slice(0, 120) : "";
    return el("label", { class: "field" }, "Part of the plan", sel);
  }
  const sameBooking = (b, rows) => rows.find((x) => x.status !== "cancelled" && x.kind === b.kind && b.date_from && x.date_from === b.date_from && foldName(x.vendor) === foldName(b.vendor));
  const bookWhen = (b) => [b.date_from && fmtDate(b.date_from), b.date_to && b.date_to !== b.date_from && fmtDate(b.date_to)].filter(Boolean).join(" \u2013 ");
  // Found in his email (his ask 1 Jan 17:07; store v0.2.6, notice v22): the daily check's finds for this trip, seen only by
  // him. Nothing counts as booked until he adds it. With no check set up there's no box at all.
  async function findsBox(trip, rows) {
    const [fd, ck] = await Promise.all([sb.from("booking_finds").select("id, change, booking_id, kind, vendor, title, date_from, date_to, amount, currency, pay, found_at").eq("trip_id", trip.id).eq("state", "open").order("date_from"), sb.from("booking_checks").select("checked_at").maybeSingle()]);
    if (fd.error) { if (!missingTable(fd.error)) return el("p", { class: "muted small" }, "The bookings found in your email couldn't be loaded just now."); return null; }
    const finds = fd.data || [], at = ck && !ck.error && ck.data ? ck.data.checked_at : "";
    if (!finds.length && !at) return null;
    const when = at ? "Your email was last checked " + new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + "." : "";
    const box = el("section", { class: "finds", "aria-label": "Found in your email" }, el("h4", {}, "Found in your email" + (finds.length ? " \u00b7 " + finds.length : "")),
      el("p", { class: "muted small" }, (finds.length ? "Only you see these until you add them. " : "Nothing new for this trip. ") + when));
    for (const b of finds) {
      const old = b.change !== "new" ? rows.find((x) => x.id === b.booking_id) : null, kind = old ? b.change : "new", dup = kind === "new" ? sameBooking(b, rows) : null, pick = kind === "new" ? partPick(b) : "";
      const cost = money(b.amount, b.currency).trim(), was = (now, then) => now && then && now !== then ? " (was " + then + ")" : "";
      const yes = el("button", { type: "button", class: "chip yes" }, kind === "changed" ? "Update it" : kind === "cancelled" ? "Mark it cancelled" : "Add"), no = el("button", { type: "button", class: "chip" }, kind === "new" ? "Not this trip" : "Ignore");
      const run = async (act, said) => { yes.disabled = no.disabled = true; const r = await act(); if (r.error) { yes.disabled = no.disabled = false; return flash(explain(r.error), "bad"); } flash(said, "ok"); paintBookings(); };
      yes.addEventListener("click", () => run(() => sb.rpc("pilot_take_find", { f: b.id, part: (pick && pick.querySelector("select").value) || null }), kind === "changed" ? "Booking updated." : kind === "cancelled" ? "Marked as cancelled." : "Booking added."));
      no.addEventListener("click", () => run(() => sb.from("booking_finds").update({ state: "dismissed" }).eq("id", b.id), "Left out. It won't be offered again."));
      box.append(el("article", { class: "find-card bk-" + b.kind, "data-find": b.id },
        el("div", { class: "bk-top" }, el("span", { class: "tag" }, BOOK_KIND[b.kind] || "Other"), el("span", { class: "state-chip", "data-state": "tentative" }, kind === "changed" ? "Changed by the seller" : kind === "cancelled" ? "Cancelled by the seller" : "Not added yet")),
        el("div", { class: "who" }, String(old ? old.title : b.title)), el("div", { class: "bk-vendor" }, String(b.vendor)),
        bookWhen(b) ? el("div", { class: "bk-when" }, bookWhen(b) + (old ? was(bookWhen(b), bookWhen(old)) : "")) : "",
        cost ? el("div", { class: "bk-money" }, el("strong", {}, cost), old ? was(cost, money(old.amount, old.currency).trim()) : "", b.pay ? el("span", { class: "muted small" }, " \u00b7 " + PAY_WORD[b.pay]) : "") : "",
        dup ? el("p", { class: "small find-dup" }, "This may already be on the trip: " + dup.title + ".") : "", pick, el("div", { class: "chips" }, yes, no)));
    }
    return box;
  }
  // A confirmation he shares (his ask 1 Jan 17:07, notice v22): a screenshot, photo or PDF, or the email's text pasted in.
  // The team reads it once; each booking in it comes back as a filled form to check, and only Add booking saves it.
  // Kept while he's on the trip, so a redraw (a reply arriving, a booking added) doesn't take the cards he's checking.
  let confirmKept = null;
  function shareConfirm(trip) { if (!confirmKept || confirmKept.id !== trip.id) confirmKept = { id: trip.id, box: confirmReader(trip) }; return confirmKept.box; }
  function confirmReader(trip) {
    const file = el("input", { type: "file", accept: "image/*,application/pdf", "aria-label": "Choose a screenshot, photo or PDF of the confirmation" });
    const text = el("textarea", { rows: "3", maxlength: "12000", "aria-label": "Or paste the confirmation's text", placeholder: "Or paste the email's text" }), read = el("button", { type: "button", class: "secondary" }, "Read the text");
    const note = el("p", { class: "muted small", "aria-live": "polite" }, "A screenshot, photo or PDF of the confirmation. The team reads it once to fill in the booking; it isn't kept. Crop out card and passport numbers first."), out = el("div", { class: "read-out" });
    const busy = (on) => { file.disabled = read.disabled = text.disabled = on; };
    const send = async (body) => {
      busy(true); out.replaceChildren(); note.textContent = "Reading it\u2026";
      const { data, error } = await sb.functions.invoke("steward-chat", { body: { trip_id: trip.id, read_booking: body } });
      busy(false); file.value = "";
      if (error || !data || !Array.isArray(data.bookings)) { note.textContent = error && error.context && error.context.status === 429 ? "That's today's limit for the team. Add it yourself below, or try again tomorrow." : "It couldn't be read just now. Try again in a minute, or add it yourself below."; return; }
      if (!data.bookings.length) { note.textContent = data.cancelled ? "That says the booking is cancelled, so there's nothing to add." : "No booking found in that. Is it the confirmation itself? You can also add it yourself below."; return; }
      text.value = ""; const n = data.bookings.length;
      note.textContent = n + (n === 1 ? " booking" : " bookings") + " found. Check each against the confirmation, then add it.";
      out.replaceChildren(...data.bookings.map((b) => {
        const card = el("article", { class: "find-card read-card bk-" + b.kind }), dup = sameBooking(b, (bookRows && bookRows.trip === trip && bookRows.rows) || []), end = () => { card.remove(); const n = out.querySelectorAll(".read-card").length; note.textContent = n ? n + " left to check." : "Done. Share another any time."; if (current && current.id === trip.id) paintBookings(); };
        const form = bookForm(trip, b, end); form.append(el("button", { type: "button", class: "link", onclick: end }, "Leave it out"));
        card.append(...(dup ? [el("p", { class: "small find-dup" }, "This may already be on the trip: " + dup.title + ".")] : []), form); return card; }));
    };
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0]; if (!f) return;
      let body; try { body = await fileAsData(f); } catch (e) { file.value = ""; note.textContent = e && e.message === "big" ? "That file is too large: photos up to about 1.5 MB after shrinking, PDFs up to 3 MB." : "That isn't a photo, screenshot or PDF this page can read."; return; }
      send(body);
    });
    read.addEventListener("click", () => { const t = text.value.trim(); if (t.length < 20) { note.textContent = "Paste a bit more of the confirmation: the seller, dates and what was booked."; text.focus(); return; } send({ text: t }); });
    return el("div", { class: "stack confirm-read" }, file, text, read, note, out);
  }
  // From a plan leg to the booking form (steps 4-5): the leg's kind, seller, title and date, nothing typed for him.
  const LEG_KIND = { rail: "rail", air: "air", stay: "stay", events: "event", dining: "dining" };
  const SELLER_NAME = { "eurostar.com": "Eurostar", "sncf-connect.com": "SNCF Connect", "thetrainline.com": "Trainline", "ns.nl": "NS" };
  // A booking's dates: the card's own (flights carry theirs), else the part's day, and for a stay its nights from the title.
  function bookingDates(p, leg) {
    if (Array.isArray(p.dates) && /^\d{4}-\d{2}-\d{2}$/.test(p.dates[0] || "")) return [p.dates[0], /^\d{4}-\d{2}-\d{2}$/.test(p.dates[1] || "") ? p.dates[1] : p.dates[0]];
    const d1 = legDate(leg); if (!d1) return ["", ""];
    const n = (String(leg.title || "").match(/,\s*(\d+)\s+nights?$/i) || [])[1];
    if (!n) return [d1, d1];
    const t = new Date(d1 + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + Number(n)); return [d1, t.toISOString().slice(0, 10)];
  }
  function legDate(g) {
    const d0 = current && current.date_from ? new Date(current.date_from + "T12:00:00Z") : null, day = Number(g && g.day);
    if (!d0 || !Number.isInteger(day) || day < 1 || day > 60) return "";
    d0.setUTCDate(d0.getUTCDate() + day - 1); return d0.toISOString().slice(0, 10);
  }
// Booking links fitted to the trip (his ask 16 Nov 22:44 ET): the party size, and for stays the nights, put into the
  // seller's own link where it takes them (checked by hand 16 Nov: Eurostar's adult=, and Google's travel search reads
  // dates and party from its query text; Google Hotels read the dates but kept 2 guests when asked for 3).
  // party: people going (the traveler plus those ticked); dateFrom: the trip's first day (YYYY-MM-DD); g: the part.
  function fitLink(url, g, party, dateFrom) {
    let u; try { u = new URL(String(url)); } catch (_) { return url; }
    if (u.protocol !== "https:") return url;
    const n = Number.isInteger(party) && party > 0 && party < 10 ? party : 1, adults = n + (n === 1 ? " adult" : " adults");
    const host = u.hostname.replace(/^www\./, "");
    const dayDate = (d) => { if (!dateFrom || !Number.isInteger(d) || d < 1) return null; const t = new Date(dateFrom + "T00:00:00Z"); if (isNaN(t)) return null; t.setUTCDate(t.getUTCDate() + d - 1); return t; };
    const words = (t) => t.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).replace(",", "");
    if (host === "eurostar.com" && u.pathname.startsWith("/search")) { u.searchParams.set("adult", String(n)); return u.href; }
    // SJ's own journey search (his check 11 Dec 15:59: www.sj.se/en/search-journey/choose-journey/Stockholm%20Central/
    // Köpenhamn%20H/2027-07-10 opened on that route and day). Stations in SJ's own names; only names seen on SJ's site, or
    // SJ's "<city> Central" form for Swedish cities, are mapped, and anything else keeps the link as it was.
    if (host === "sj.se" && g && g.title) {
      const SJ_ST = { "stockholm": "Stockholm Central", "stockholm central": "Stockholm Central", "copenhagen": "Köpenhamn H", "københavn": "Köpenhamn H", "kobenhavn": "Köpenhamn H", "köpenhamn": "Köpenhamn H", "copenhagen central": "Köpenhamn H",
        "gothenburg": "Göteborg Central", "göteborg": "Göteborg Central", "malmö": "Malmö Central", "malmo": "Malmö Central", "uppsala": "Uppsala Central", "lund": "Lund Central" };
      const m = String(g.title).replace(/^(train|rail)\s*·\s*/i, "").match(/^(.+?)\s*(?:→|->|\bto\b)\s*(.+)$/i), d = dayDate(g.day);
      const a = m && SJ_ST[m[1].trim().toLowerCase()], b = m && SJ_ST[m[2].trim().toLowerCase()];
      if (a && b && d) return "https://www.sj.se/en/search-journey/choose-journey/" + encodeURIComponent(a) + "/" + encodeURIComponent(b) + "/" + d.toISOString().slice(0, 10);
      return u.href;
    }
    if (host === "google.com" && u.pathname.startsWith("/travel/flights")) {
      const q = u.searchParams.get("q"); if (q && !/adult/i.test(q)) u.searchParams.set("q", q + " for " + adults); return u.href;
    }
    if (host === "google.com" && (u.pathname.startsWith("/travel/hotels") || u.pathname.startsWith("/travel/search"))) {
      // Google Travel doesn't take dates or guests from a link (his test 12 Dec 00:45 and 01:33: dates written into the search
      // opened on its default dates, and every shorter form found nothing). The link names the hotel or area only, and the
      // card and itinerary say to set the dates and guests there. Dates and party from older links are taken off.
      const title = String((g && g.title) || ""), m = title.match(/^(.+?),\s*(\d+)\s+nights?$/i);
      const fromPath = decodeURIComponent((u.pathname.match(/^\/travel\/hotels\/([^/]+)/) || [])[1] || "");
      const q0 = (u.searchParams.get("q") || "").replace(/ from [A-Z][a-z]+ \d{1,2} \d{4}.*$/, "").replace(/ for \d+ (?:adults?|guests?).*$/, "").trim();
      const q = q0 || (m ? "hotels in " + m[1] : fromPath ? "hotels in " + fromPath : "");
      return q ? "https://www.google.com/travel/search?q=" + encodeURIComponent(q) : u.href;
    }
    return u.href;
  }
  const partyNow = () => { const bp = (current && briefs[current.id] || {}).payload || {}; return 1 + (Array.isArray(bp.who) ? bp.who.length : 0); };
  const fitted = (url, g) => fitLink(url, g, partyNow(), current && current.date_from);
  // What a link can't carry, said beside it on the itinerary (his test 11 Dec 14:07: SJ opened on its home page with no word
  // on what to set; Google Travel kept 2 guests for a party of 3). The same words the chat's cards use.
  // A train's route and day as a Google search, beside a seller link that can't carry them (his ruling 11 Dec 15:06).
  // Opening it doesn't mark the part started: it's a comparison, not a booking.
  function trainSearchLink(g) {
    const m = String((g && g.title) || "").replace(/^(train|rail|eurostar)\s*·\s*/i, "").match(/^(.+?)\s*(?:→|->|\bto\b)\s*(.+)$/i), d = legDate(g);
    if (!m || !d) return null;
    const words = new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    return "https://www.google.com/search?q=" + encodeURIComponent("train from " + m[1].trim() + " to " + m[2].trim() + " on " + words);
  }
  const SJ_DAYS = 177;   // SJ's sales window in days, as SJ showed it on 15 Dec 2026 (D-584)
  function handNote(url, g) {
    let x; try { x = new URL(url); } catch (_) { return ""; }
    const h = x.hostname.replace(/^www\./, ""), n = partyNow(), q = x.searchParams.get("q") || "";
    const sj = String(url).match(/^https:\/\/www\.sj\.se\/en\/search-journey\/choose-journey\/[^/]+\/[^/]+\/(\d{4}-\d{2}-\d{2})$/);
    if (sj) { const lim = new Date(Date.parse(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" }) + "T23:59:59Z") + SJ_DAYS * 864e5);   // SJ's window as seen on SJ 15 Dec 2026: 177 days (D-584)
      return "This opens SJ on that route and day: check it shows " + n + (n === 1 ? " traveller" : " travellers") + "." + (new Date(sj[1] + "T12:00:00Z") > lim ? " SJ sells up to about six months ahead, so this day may not be on sale yet." : ""); }
    if (h === "google.com" && /^\/travel\/(search|hotels)/.test(x.pathname)) { const d = legDate(g), m = String((g && g.title) || "").match(/,\s*(\d+)\s+nights?$/i);
      // Step by step (his ask 12 Dec 12:46), as Google Travel takes no dates, guests or rooms from a link.
      const out = d && m ? new Date(Date.parse(d + "T12:00:00Z") + Number(m[1]) * 864e5).toISOString().slice(0, 10) : "", r = g && Number.isInteger(g.rooms) && g.rooms > 1 ? g.rooms : null;
      const name = (g && g.hotel) || (!/^hotels in /i.test(q) ? q : "");
      return "On Google Travel, which can't take these from a link: 1. Set the dates" + (d ? " to " + fmtDate(d) + (out ? " – " + fmtDate(out) : "") : "") + ". 2. Set " + n + (n === 1 ? " adult" : " adults") + (r ? " in " + r + " rooms" : "") + ". 3. " + (name ? "Open " + name + " in the results" : "Pick a hotel") + " and compare the prices."; }
    if (h === "google.com" && (/tfs=/.test(url) || /adults?/i.test(q))) return "";
    if (h === "eurostar.com" && x.searchParams.get("outbound")) return "";
    if (h === "booking.com" && x.searchParams.get("checkin") && x.searchParams.get("group_adults")) return "";   // dates, guests and rooms are in the link
    // A trivago deal link comes from trivago's own search for the stay's dates, guests and rooms (his test 11 Dec 23:23: it
    // opened on 12-14 Jun, 3 guests, 2 rooms), so there is nothing to set.
    if (/(^|\.)trivago\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(h)) return "";
    const d = legDate(g);
    return "This opens " + h + ": set " + (d ? fmtDate(d) : "the day") + " and " + n + (n === 1 ? " traveller" : " travellers") + " there.";
  }
// Multi-city flights on one ticket (his ask 16 Nov 22:56 ET): a Google Flights link with every flight of the option as
  // one multi-city search, for the party, so the price is for the whole trip and the airlines' partner networks can be
  // compared against separate one-ways. Built from each flight part's air field ({from, to, date}: airport or city codes
  // and YYYY-MM-DD); checked by hand 16 Nov (New York to London, Amsterdam to New York, 2 adults: Google showed it as
  // multi-city, priced for the entire trip).
  function multiCityLink(airs, party) {
    const ok = (a) => a && /^[A-Z]{3}$/.test(a.from) && /^[A-Z]{3}$/.test(a.to) && /^\d{4}-\d{2}-\d{2}$/.test(a.date);
    if (!Array.isArray(airs) || airs.length < 2 || airs.length > 6 || !airs.every(ok)) return null;
    const vint = (n) => { const o = []; while (n > 127) { o.push((n & 127) | 128); n >>>= 7; } o.push(n); return o; };
    const ld = (f, b) => [...vint((f << 3) | 2), ...vint(b.length), ...b], vi = (f, n) => [...vint(f << 3), ...vint(n)];
    const str = (s) => Array.from(new TextEncoder().encode(s));
    const leg = (a) => [...ld(2, str(a.date)), ...ld(13, ld(2, str(a.from))), ...ld(14, ld(2, str(a.to)))];
    const n = Number.isInteger(party) && party > 0 && party < 10 ? party : 1;
    const bytes = [...airs.flatMap((a) => ld(3, leg(a))), ...Array.from({ length: n }, () => vi(8, 1)).flat(), ...vi(9, 1), ...vi(19, 3)];
    const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return "https://www.google.com/travel/flights/search?tfs=" + b64 + "&hl=en";
  }
  async function prefillBooking(g) {
    showTab("wallet"); await paintBookings();
    const f = document.querySelector("#wallet-bookings form.book-add"); if (!f) return;
    if (f.parentElement && f.parentElement.tagName === "DETAILS") f.parentElement.open = true;
    let host = ""; try { host = new URL(g.book.url).hostname.replace(/^www\./, ""); } catch (_) { /* leave blank */ }
    const set = (n, v) => { const x = f.elements.namedItem(n); if (x && v) x.value = v; };
    set("kind", LEG_BOOK_KIND[g.by] || "other"); set("vendor", host.slice(0, 80)); set("title", String(g.title || "").slice(0, 120)); set("date_from", legDate(g));   // kind from the binder's own mapping: trains, coaches and ferries land in Travel (review 26 Dec)
    flash("Filled from the plan. Check it against the seller's confirmation, add the amount, then Add booking.", "ok");
    const amt = f.elements.namedItem("amount"); if (amt) amt.focus();
    f.scrollIntoView({ block: "start" });
  }
  function markLeg(li, titles) {
    const done = titles.has(li.dataset.legTitle.trim().toLowerCase());   // a booking titled "A + B" covers A and B (see markBooked)
    const m = li.querySelector(".booked-mark"), b = li.querySelector(".booked-btn"), pl = li.querySelector(".planned-mark"), sm = li.querySelector(".started-mark");
    const started = !done && startedLegs.has(li.dataset.legTitle.trim().toLowerCase());
    if (m) m.hidden = !done; if (b) b.hidden = done; if (pl) pl.hidden = done || started; if (sm) sm.hidden = !started;
    const chip = li.querySelector(".state-chip");
    if (chip) { chip.textContent = done ? "Booked" : started ? "Booking started" : "Tentative"; chip.dataset.state = done ? "booked" : started ? "started" : "tentative"; }
  }
  // A leg shows Booked once a booking on the trip carries its title (added from the leg, or typed the same).
  function markBookedLegs(titles) {
    for (const li of document.querySelectorAll("li[data-leg-title]")) markLeg(li, titles);
    bookedTitles = titles; paintMap(); paintSummary(); paintFolds(); paintKinds(kindLegs);
  }
  // A form folds behind "+ Add …" (redesign, his screenshot 14 Dec 21:11): open while there's nothing yet, then as he left it.
  const addOpen = {};
  function addMore(label, form, key, empty) {
    const d = el("details", { class: "add-more" }, el("summary", {}, label), form);
    d.open = key in addOpen ? addOpen[key] : empty;
    d.addEventListener("toggle", () => { addOpen[key] = d.open; });
    return d;
  }
  // ---------- Places: want-to-try lists by city (D-585, his "Build stage 1", 15 Dec) ----------
  // Each person's own list per city, in their private rows; a place saved on a trip saves to its city, so it carries to the
  // next visit. The trip shows the lists of the cities in its title. Eat, Drink and See; want to try, been, or not for me.
  const PLACE_KIND = { eat: "Eat", drink: "Drink", see: "See" };
  const PLACE_SOURCE = { you: "Added by you", link: "From a link", chat: "From the chat", photo: "From a photo", pdf: "From a PDF", apple_maps: "From Apple Maps" };
  let adderKind = "eat"; const placesViewBy = { food: "list", culture: "list" };
  // Saved places live on the tabs by kind: Eat and Drink on Food & drink, See on Sights & events (its Sights segment).
  const PLACE_HOSTS = { food: { id: "places", kinds: ["eat", "drink"] }, culture: { id: "places-see", kinds: ["see"] } };
  const placesKindBy = { food: "eat", culture: "see" };
  const placeSecs = {};
  const hostOf = (kind) => kind === "see" ? "culture" : "food";
  async function paintPlaces() { await paintPlacesIn("food"); await paintPlacesIn("culture"); }
  // The Places map (D-585 stage 4, Apple MapKit JS): on once his MapKit token is in config.js and notice v9 is in force,
  // since the map sends each place's name and address to Apple to find it.
  // The Apple map waits for the notice that names Apple (v11, not yet approved): v9 and v10 don't (18 Dec, his token in).
  const mapOn = () => !!CFG.MAPKIT_TOKEN && noticeAtLeast(11);
  function tripCities(t) {
    // The brief's places first (his screenshot 16 Dec 14:30: a trip named "TEST H" offered "TEST H" as the city); the
    // trip's name only when the brief has none.
    const bp = (t && briefs[t.id] || {}).payload || {}, named = bp && (Array.isArray(bp.stops) && bp.stops.length || Array.isArray(bp.places) && bp.places.length) ? stopsOf(bp).map((x) => String(x.name || "").trim()).filter(Boolean) : [];
    if (named.length) return [...new Set(named)];
    const out = [];
    for (const p of String((t && t.title) || "").split(/\s*(?:→|->|–| to )\s*/)) { const c = p.trim(); if (/^[\p{L} .'-]{2,40}$/u.test(c) && !out.some((x) => x.toLowerCase() === c.toLowerCase())) out.push(c); }
    return out;
  }
  async function paintPlacesIn(hk) {
    const H = PLACE_HOSTS[hk], box = placeSecs[hk] || $("#" + H.id); if (!box || !current) return;   // painted even while its segment is off-screen
    let placesKind = placesKindBy[hk]; if (!H.kinds.includes(placesKind)) placesKind = H.kinds[0];
    const cities = tripCities(current), trip = current;
    // One list per place (his pick 31 Dec 10:38, "these sections seem duplicative"): the eyebrow of city names gave way to a
    // heading per place, with the team's line and what he's saved there.
    const head = el("div", { class: "places-head" }, el("h3", {}, hk === "culture" ? "Sights to see" : "Want to try"));
    const cols = "id, city, name, kind, status, area, address, url, note, source, trip_id, created_at";
    let { data, error } = await sb.from("places").select(cols + ", exhibit, next_check").order("name");
    if (error && error.code === "42703") ({ data, error } = await sb.from("places").select(cols).order("name"));   // the store before v0.2.3
    if (trip !== current) return;
    if (error) { box.replaceChildren(head, el("p", { class: "muted small" }, missingTable(error) ? "Your lists of places to eat, drink and see come here once the next version of the notice is approved. Each is yours alone, by city, and carries to your next visit." : explain(error))); return; }
    const lc = cities.map((c) => c.toLowerCase());
    placesMine = data || [];
    const rows = (data || []).filter((p) => lc.includes(String(p.city).toLowerCase()));
    const shown = rows.filter((p) => p.status !== "skip"), hidden = rows.length - shown.length;
    const seg = H.kinds.length < 2 ? "" : el("div", { class: "seg-row places-seg", role: "tablist", "aria-label": "Kind of place" }, ...Object.entries(PLACE_KIND).filter(([k]) => H.kinds.includes(k)).map(([k, v]) => {
      const n = shown.filter((p) => p.kind === k).length;
      return el("button", { type: "button", role: "tab", class: "seg", "aria-selected": String(k === placesKind), onclick: () => { placesKindBy[hk] = k; paintPlaces(); } }, v + (n ? " · " + n : ""));
    }));
    const list = el("ul", { class: "place-list" });
    const mine = shown.filter((p) => p.kind === placesKind).sort((a, b) => (a.status === "been") - (b.status === "been") || String(a.city).localeCompare(String(b.city)) || String(a.name).localeCompare(String(b.name)));
    const set = async (p, status) => { const r = await sb.from("places").update({ status }).eq("id", p.id); r.error ? flash(explain(r.error), "bad") : paintPlaces(); };
    const placeLi = (p) => {
      const url = safeLink(p.url);
      const maps = "https://maps.apple.com/?q=" + encodeURIComponent([p.name, p.address || p.area, p.city].filter(Boolean).join(", "));
      return el("li", { class: "place-card pk-" + p.kind + (p.status === "been" ? " been" : "") },
        el("div", { class: "place-kicker" }, el("span", { class: "binder-kind" }, PLACE_KIND[p.kind] || "Place"), el("span", { class: "state-chip", "data-state": p.status === "been" ? "booked" : "tentative" }, p.status === "been" ? "Been" : "Want to try")),
        el("div", { class: "place-top" }, el("span", { class: "place-name" }, String(p.name)),
          el("span", { class: "place-meta" }, [p.area, cities.length > 1 ? p.city : "", p.address ? "" : "address not matched yet"].filter(Boolean).join(" · "))),
        el("div", { class: "place-pills" }, el("span", { class: "fold-pill p-src" }, PLACE_SOURCE[p.source] || "Added by you")),
        p.address ? el("p", { class: "muted small place-addr" }, String(p.address)) : "",
        p.note ? el("p", { class: "place-note" }, String(p.note)) : "",
        p.kind === "see" && museumsOn() ? museumBox(p, trip) : "",
        el("div", { class: "place-acts" },
          el("button", { type: "button", class: "chip " + (p.status === "been" ? "" : "yes"), onclick: () => set(p, p.status === "been" ? "want" : "been") }, p.status === "been" ? "Want to try again" : "Mark been"),
          url ? extLink(url, "Website", "linkish") : "",
          extLink(maps, "Directions", "linkish"),
          el("button", { type: "button", class: "link small", "aria-label": "Not for me: " + p.name, onclick: () => set(p, "skip") }, "Not for me")));
    };
    const tp = tripPlaces(), named = tp.filter((x) => !x.vague), agent = hk === "culture" ? "events" : "dining";
    if (named.length) {
      // A heading per named place: the teammate's line (looking, picks in the chat, looked, or not yet), then his saves.
      const seen = new Set();
      for (const x of named) {
        const k = pkey(x.name), here = mine.filter((p) => pkey(p.city) === k); here.forEach((p) => seen.add(p.id));
        list.append(el("li", { class: "pg-head", "data-place": x.name }, el("p", { class: "pg-name" }, x.name), teamLine(agent, x.name, hk)));
        if (here.length) here.forEach((p) => list.append(placeLi(p)));
        else list.append(el("li", { class: "pg-empty muted small" }, "Saved: nothing yet"));
      }
      const rest = mine.filter((p) => !seen.has(p.id));
      if (rest.length) { list.append(el("li", { class: "pg-head" }, el("p", { class: "pg-name" }, "Elsewhere on the trip"))); rest.forEach((p) => list.append(placeLi(p))); }
      const vl = vagueLine(tp); if (vl) list.append(el("li", { class: "pg-vague" }, vl));
    } else for (const p of mine) list.append(placeLi(p));
    if (!named.length && !mine.length) list.append(el("li", { class: "empty" }, placesKind === "see" ? "No museums or sights saved yet. Add one below, or tap Want to try on a pick in the chat." : "Nothing saved yet. Add a place below, or tap Want to try on a pick in the chat."));
    const parts = [head, seg];
    if (mapOn()) {
      parts.push(el("div", { class: "seg-row places-view", role: "tablist", "aria-label": "Show as" }, ...[["list", "List"], ["map", "Map"]].map(([k, v]) =>
        el("button", { type: "button", role: "tab", class: "seg", "aria-selected": String(k === placesViewBy[hk]), onclick: () => { placesViewBy[hk] = k; paintPlaces(); } }, v))));
    }
    if (mapOn() && placesViewBy[hk] === "map") parts.push(await placesMap(shown.filter((p) => H.kinds.includes(p.kind)), cities, trip)); else parts.push(list);
    const hiddenHere = rows.filter((p) => p.status === "skip" && H.kinds.includes(p.kind)).length;
    if (hiddenHere) parts.push(el("p", { class: "muted small" }, hiddenHere + (hiddenHere === 1 ? " place" : " places") + " marked not for me. ", el("button", { type: "button", class: "link small", onclick: async () => {
      for (const p of rows.filter((x) => x.status === "skip" && H.kinds.includes(x.kind))) await sb.from("places").update({ status: "want" }).eq("id", p.id);
      paintPlaces(); } }, "Show again")));
    if (user) {   // a person's own list: anyone on the trip can save to theirs
      // Adding (his screenshot 15 Dec 19:18): one search-style box for a name, a link, or a whole list dropped or pasted
      // in; each line becomes a card to check before anything is saved to the city.
      adderKind = placesKind;
      const f = placeAdder(cities, rows, trip);
      parts.push(addMore(hk === "culture" ? "Add sights" : "Add places", f, "places-" + hk, !rows.some((p) => H.kinds.includes(p.kind))));
      // Reading a file sends it to Anthropic, which notice v7 doesn't name: on from notice v8 (a draft for his approval).
      if (noticeAtLeast(8)) parts.push(addMore("From a photo, screenshot or PDF", fileReader(cities, trip), "places-file-" + hk, false));
    }
    box.replaceChildren(...parts);
  }
  // One item from a line: a link (its host and path give a first guess at the name), or a name, with list bullets,
  // numbers and trailing notes after " - " or " — " taken off. He can rename any card before saving.
  function placeFromLine(line) {
    let t = String(line).replace(/^\s*(?:[-*•·▪◦]|\d{1,3}[.)])\s*/, "").trim();
    if (!t) return null;
    const m = t.match(/https?:\/\/[^\s<>"]+/i);
    if (m) {
      const url = safeLink(m[0].replace(/^http:/i, "https:").replace(/[),.;]+$/, ""));
      let name = t.replace(m[0], "").replace(/^[\s:–—-]+|[\s:–—-]+$/g, "").trim();
      if (!name && url) try {
        const u = new URL(url), segs = u.pathname.split("/").filter((x) => x && !/^([a-z]{2}(-[a-z]{2})?|index(\.\w+)?|home|en-us|about)$/i.test(x));
        name = decodeURIComponent((segs.pop() || u.hostname.replace(/^www\./, "").replace(/\.[a-z.]+$/i, "")).replace(/\.[a-z]+$/i, "")).replace(/[-_+]+/g, " ").trim();
      } catch (_) { /* keep */ }
      return url ? { name: (name || "A place").slice(0, 120), url, host: new URL(url).hostname.replace(/^www\./, "") } : null;
    }
    const [name, ...rest] = t.split(/\s+[–—-]\s+/);
    return { name: name.trim().slice(0, 120), note: rest.join(" – ").trim().slice(0, 300) || null };
  }
  let adderSeed = "";   // what's left in the box after a save (duplicates, errors), so it isn't lost on the repaint
  function placeAdder(cities, rows, trip) {
    const have = new Set(rows.map((p) => String(p.city).toLowerCase() + "|" + String(p.name).toLowerCase()));
    const box = el("textarea", { name: "q", rows: "1", maxlength: "6000", class: "place-q", placeholder: "Search a name, paste a link, or drop in a list", "aria-label": "Places to add: a name, a link, or a list, one per line" });
    const kindSel = el("div", { class: "seg-row place-kinds", role: "radiogroup", "aria-label": "Kind" });
    let kind = adderKind;
    const paintKinds = () => kindSel.replaceChildren(...Object.entries(PLACE_KIND).map(([k, v]) => el("button", { type: "button", class: "seg", role: "radio", "aria-checked": String(k === kind), onclick: () => { kind = k; paintKinds(); cards.forEach((c) => c.setKind(k)); } }, v)));
    paintKinds();
    const citySel = el("select", { name: "city", "aria-label": "City" }, ...(cities.length ? cities : ["This trip"]).map((c) => el("option", { value: c }, c)));
    if (cities.length) citySel.value = cities[cities.length - 1];
    const list = el("ul", { class: "add-cards" }), count = el("p", { class: "muted small add-count", "aria-live": "polite" });
    const save = el("button", { type: "submit", hidden: "" }, "Add");
    let cards = [];
    const draw = () => {
      const items = String(box.value).split(/\r?\n/).flatMap((l) => (l.match(/https?:\/\//g) || []).length > 1 ? l.split(/\s+(?=https?:\/\/)/) : [l]).map(placeFromLine).filter(Boolean).slice(0, 30);
      cards = items.map((it) => {
        const name = el("input", { value: it.name, maxlength: "120", "aria-label": "Name", class: "ac-name" });
        const ks = el("select", { "aria-label": "Kind for " + it.name, class: "ac-kind" }, ...Object.entries(PLACE_KIND).map(([k, v]) => el("option", { value: k }, v)));
        ks.value = kind;
        const area = el("input", { maxlength: "80", placeholder: "Area (optional)", "aria-label": "Area", class: "ac-area" });
        const li = el("li", { class: "add-card pk-" + kind },
          el("div", { class: "ac-top" }, el("span", { class: "ac-icon", "aria-hidden": "true" }, it.url ? "↗" : "⌕"), name,
            el("button", { type: "button", class: "ac-x", "aria-label": "Leave out " + it.name, onclick: () => { li.remove(); cards = cards.filter((c) => c.li !== li); tally(); } }, "×")),
          el("div", { class: "ac-meta" }, it.host ? el("span", { class: "ac-host" }, it.host) : el("span", { class: "ac-host" }, "Name only · the address is matched later"), it.note ? el("span", { class: "ac-note" }, it.note) : ""),
          el("div", { class: "ac-row" }, ks, area),
          el("p", { class: "ac-dup", hidden: "" }, "Already on your list"));
        ks.addEventListener("change", () => { li.className = "add-card pk-" + ks.value; });
        const c = { li, it, name, ks, area, setKind: (k) => { ks.value = k; li.className = "add-card pk-" + k; } };
        const dup = () => { li.querySelector(".ac-dup").hidden = !have.has(citySel.value.toLowerCase() + "|" + name.value.trim().toLowerCase()); };
        name.addEventListener("input", dup); c.dup = dup; dup();
        return c;
      });
      list.replaceChildren(...cards.map((c) => c.li)); tally();
    };
    const tally = () => {
      const n = cards.length;
      count.textContent = n > 1 ? n + " places to add. Check each card, then add them all." : n === 1 ? "Check the card, then add it." : "";
      save.hidden = !n; save.textContent = n > 1 ? "Add " + n + " places" : "Add place";
      box.style.height = "auto"; box.style.height = Math.min(box.scrollHeight + 2, 240) + "px";   // grows with what's typed (CSSOM, allowed by the page's rules)
    };
    let tm = null;
    box.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(draw, 150); });
    citySel.addEventListener("change", () => cards.forEach((c) => c.dup()));
    // A list dragged onto the box (text, or links from another page) reads like a paste.
    box.addEventListener("drop", (e) => { const t = e.dataTransfer && (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain")); if (!t) return; e.preventDefault(); box.value = (box.value ? box.value + "\n" : "") + t; draw(); });
    if (adderSeed) { box.value = adderSeed; adderSeed = ""; setTimeout(draw, 0); }
    const f = el("form", { class: "stack place-adder", autocomplete: "off" },
      el("div", { class: "place-search" }, el("span", { class: "ps-icon", "aria-hidden": "true" }), box),
      el("div", { class: "row place-defaults" }, kindSel, el("label", { class: "field ps-city" }, "City", citySel)),
      count, list,
      el("p", { class: "muted small" }, "Yours alone, saved to the city. One place per line; links and names both work."),
      save);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!cities.length) return flash("Give the trip a city in its title first, like Stockholm → Copenhagen.", "bad");
      let n = 0, dup = 0, err = null;
      for (const c of cards.slice()) {
        const name = c.name.value.trim(); if (!name) continue;
        const nk = neverKept(name + " " + c.area.value + " " + (c.it.note || "")); if (nk) { err = { message: "this looks like " + nk + ", which the pilot never keeps" }; continue; }
        const r = await sb.from("places").insert({ city: citySel.value, name: name.slice(0, 120), kind: c.ks.value, area: c.area.value.trim() || null, note: c.it.note || null, url: c.it.url || null, status: "want", source: c.it.url ? "link" : "you", trip_id: trip.id }).select("id").single();
        if (!r.error) { n++; c.li.remove(); cards = cards.filter((x) => x !== c); if (c.ks.value === "see" && museumsOn() && r.data && r.data.id) checkMuseum(r.data.id, trip); }
        else if (r.error.code === "23505") { dup++; c.li.querySelector(".ac-dup").hidden = false; } else { err = r.error; }
      }
      flash([n ? n + (n === 1 ? " place" : " places") + " saved to your " + citySel.value + " list." : "", dup ? dup + " already on your list." : "", err ? "Not saved: " + (err.message || explain(err)) : ""].filter(Boolean).join(" "), err ? "bad" : "ok");
      if (n) { placesKindBy[hostOf(kind)] = kind; adderSeed = cards.map((c) => c.it.url ? c.it.url : c.name.value).join("\n"); addOpen["places-" + hostOf(kind)] = !!adderSeed; await paintPlaces(); }
    });
    return f;
  }
  // The map: every place on the trip's cities' lists (all kinds), and the trip's stays as stars. Apple's map is framed
  // (map.html) and told only names, addresses and cities; nothing it finds comes back to the app or is kept.
  async function placesMap(rows, cities, trip) {
    const { data: books } = await sb.from("bookings").select("id, kind, title, vendor, status").eq("trip_id", trip.id);
    const stays = (books || []).filter((b) => b.kind === "stay" && b.status !== "cancelled" && (b.title || b.vendor));
    const pins = rows.map((p) => ({ id: p.id, name: String(p.name), kind: p.kind, kindLabel: PLACE_KIND[p.kind], area: p.area || "", address: p.address || "", city: p.city }))
      .concat(stays.map((b) => ({ id: b.id, name: String(b.title || b.vendor), hotel: true, cities })));
    const note = el("p", { class: "muted small", "aria-live": "polite" }, pins.length ? "Finding " + pins.length + (pins.length === 1 ? " place" : " places") + " on Apple's map…" : "Nothing to show yet: save places, or add your stay under Bookings.");
    const frame = el("iframe", { class: "places-map", title: "Map of your places", src: MAP_SRC, loading: "lazy", referrerpolicy: "no-referrer" });
    const links = el("ul", { class: "map-links" }, ...pins.map((p) => el("li", {}, el("span", {}, (p.hotel ? "★ " : "") + p.name),
      extLink("https://maps.apple.com/?q=" + encodeURIComponent([p.name, p.address || p.area, p.city || ""].filter(Boolean).join(", ")), "Directions", "linkish"))));
    const onMsg = (e) => {
      if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
      const d = e.data || {};
      if (d.type === "map-hello" && pins.length) frame.contentWindow.postMessage({ type: "pins", pins }, location.origin);
      if (d.type === "map-failed") note.textContent = "Apple's map didn't load just now. Directions below still open Apple Maps.";
      if (d.type === "map-shown") {
        const miss = pins.filter((p) => (d.missing || []).includes(p.id)).map((p) => p.name);
        note.textContent = d.shown + " on the map" + (miss.length ? "; not found by Apple: " + miss.join(", ") : "") + ". Pins come from Apple Maps search; check the address before you go.";
      }
    };
    window.addEventListener("message", onMsg);
    if (placesMap.off) placesMap.off();
    placesMap.off = () => window.removeEventListener("message", onMsg);
    return el("div", { class: "places-map-wrap" }, frame, note, pins.length ? links : "");
  }
  // Museum cards (D-585 stage 3): what's on, from the museum's own site, checked at add and about weekly. Reading the
  // web for it isn't in notice v7, so it's on from notice v8, as is reading files.
  const museumsOn = () => noticeAtLeast(8);
  const shortDay = (d) => { const t = Date.parse(String(d) + "T12:00:00Z"); return isNaN(t) ? "" : new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); };
  const museumAsks = new Set();
  async function checkMuseum(id, trip) {
    if (museumAsks.has(id)) return; museumAsks.add(id);
    const slot = document.querySelector('[data-museum="' + id + '"]'); if (slot) slot.replaceChildren(el("p", { class: "muted small" }, "Checking what's on, on the museum's own site…"));
    const { data, error } = await sb.functions.invoke("steward-chat", { body: { trip_id: trip.id, museum: { place_id: id } } });
    museumAsks.delete(id);
    if (error || !data || !data.exhibit) { if (slot) slot.replaceChildren(el("p", { class: "muted small" }, (data && data.error) || "The check didn't run just now. Try again later.")); return; }
    if (trip === current) paintPlaces();
  }
  function museumBox(p, trip) {
    const ex = p.exhibit && typeof p.exhibit === "object" ? p.exhibit : null;
    const again = el("button", { type: "button", class: "link small", onclick: () => checkMuseum(p.id, trip) }, ex ? "Check now" : "Check what's on");
    const box = el("div", { class: "museum-box", "data-museum": p.id });
    if (!ex || !ex.checked) { box.append(el("p", { class: "muted small" }, "Not checked yet. ", again)); return box; }
    const when = "Checked " + shortDay(ex.checked) + (ex.page ? " on the museum's site" : "") + (p.next_check ? " · next check " + shortDay(p.next_check) : "");
    if (ex.none || !ex.title) { box.append(el("p", { class: "muted small" }, "No current exhibition found on its own site. " + when + ". ", again)); return box; }
    const ends = ex.to && trip.date_from && ex.to < trip.date_from;
    const page = safeLink(ex.page), tix = safeLink(ex.tickets);
    box.append(
      el("p", { class: "coll-eyebrow" }, ends ? "Ends before your trip" : "On while you're there"),
      el("p", { class: "museum-title" }, String(ex.title)),
      ex.from || ex.to ? el("p", { class: "muted small" }, [ex.from ? shortDay(ex.from) : "", ex.to ? shortDay(ex.to) : ""].filter(Boolean).join(" – ") + (ends ? " · closes " + shortDay(ex.to) + ", before you arrive " + shortDay(trip.date_from) : "")) : "",
      ex.hours ? el("p", { class: "small" }, "Hours: " + String(ex.hours)) : "",
      el("div", { class: "place-acts" }, tix ? extLink(tix, "Tickets", "linkish") : "", page ? extLink(page, "Exhibition page", "linkish") : ""),
      el("p", { class: "muted small museum-when" }, when + ". ", again));
    if (ends) box.classList.add("ends");
    return box;
  }
  // Places from a screenshot, photo or PDF (D-585 stage 2): the file is shrunk on the phone (photos) and read once by the
  // team for this request, never kept; what comes back is a list to tick before anything is saved to the city.
  async function fileAsData(file) {
    if (file.type === "application/pdf") {
      if (file.size > 3e6) throw new Error("big");
      const buf = new Uint8Array(await file.arrayBuffer()); let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { media_type: "application/pdf", data: btoa(bin) };
    }
    if (!/^image\//.test(file.type)) throw new Error("type");
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    const url = cv.toDataURL("image/jpeg", 0.85), data = url.slice(url.indexOf(",") + 1);
    if (data.length > 1990000) throw new Error("big");
    return { media_type: "image/jpeg", data };
  }
  function fileReader(cities, trip) {
    const input = el("input", { type: "file", accept: "image/*,application/pdf", "aria-label": "Choose a photo, screenshot or PDF" });
    const note = el("p", { class: "muted small", "aria-live": "polite" }, "A screenshot of a list, a photo of a menu or sign, or a PDF guide. The team reads it once to find the places; the file isn't kept.");
    const out = el("div", { class: "read-out" });
    const wrap = el("div", { class: "stack place-file" }, input, note, out);
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0]; if (!file) return;
      out.replaceChildren(); note.textContent = "Reading it…"; input.disabled = true;
      let body;
      try { body = await fileAsData(file); } catch (e) { input.disabled = false; input.value = ""; note.textContent = e && e.message === "big" ? "That file is too large: photos up to about 1.5 MB after shrinking, PDFs up to 3 MB." : "That isn't a photo, screenshot or PDF this page can read."; return; }
      const { data, error } = await sb.functions.invoke("steward-chat", { body: { trip_id: trip.id, read_places: { ...body, cities } } });
      input.disabled = false; input.value = "";
      if (error || !data || !Array.isArray(data.places)) { note.textContent = (data && data.error) || "The file couldn't be read just now. Try again in a minute."; return; }
      if (!data.places.length) { note.textContent = "No places found in that file."; return; }
      note.textContent = data.places.length + (data.places.length === 1 ? " place" : " places") + " found. Untick any you don't want, then save.";
      const src = body.media_type === "application/pdf" ? "pdf" : "photo";
      const rowsEl = data.places.map((p) => {
        const box = el("input", { type: "checkbox", checked: "" });
        const kind = el("select", { "aria-label": "Kind for " + p.name }, ...Object.entries(PLACE_KIND).map(([k, v]) => el("option", { value: k }, v)));
        kind.value = p.kind;
        const city = el("select", { "aria-label": "City for " + p.name }, ...cities.map((c) => el("option", { value: c }, c)));
        city.value = cities.includes(p.city) ? p.city : cities[cities.length - 1];
        const li = el("li", { class: "read-row" }, el("label", { class: "read-pick" }, box, el("span", {}, el("strong", {}, p.name), [p.area, p.address].filter(Boolean).length ? el("span", { class: "muted small" }, " · " + [p.area, p.address].filter(Boolean).join(" · ")) : "",
          p.note ? el("span", { class: "muted small read-note" }, p.note) : "")), el("div", { class: "row read-sel" }, kind, city));
        li._get = () => box.checked ? { city: city.value, name: p.name, kind: kind.value, area: p.area || null, address: p.address || null, note: p.note || null, status: "want", source: src, trip_id: trip.id } : null;
        return li;
      });
      const save = el("button", { type: "button" }, "Save ticked to my lists");
      save.addEventListener("click", async () => {
        save.disabled = true; let n = 0, dup = 0, err = null;
        for (const li of rowsEl) { const row = li._get(); if (!row) continue;
          const r = await sb.from("places").insert(row);
          if (!r.error) n++; else if (r.error.code === "23505") dup++; else { err = r.error; break; } }
        save.disabled = false;
        if (err) return flash(explain(err), "bad");
        flash(n + (n === 1 ? " place" : " places") + " saved" + (dup ? "; " + dup + " already on your list" : "") + ".", "ok");
        out.replaceChildren(); note.textContent = "Saved. Send another file any time."; paintPlaces();
      });
      out.replaceChildren(el("ul", { class: "read-list" }, ...rowsEl), save);
    });
    return wrap;
  }
  // Want to try from a team pick in the chat (D-585): saved to the trip's city as the team named it.
  async function wantToTry(p, body) {
    const cities = tripCities(current); if (!current || !cities.length) return { error: { message: "Give the trip a city in its title first." } };
    const part = String(p.part || "").toLowerCase(), city = cities.find((c) => part.includes(c.toLowerCase()) || String(p.leg || "").toLowerCase().includes(c.toLowerCase())) || cities[cities.length - 1];
    const name = String(p.leg || "").replace(new RegExp(",\\s*" + city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i"), "").slice(0, 120);
    const r = await sb.from("places").insert({ city, name, kind: p.by === "events" || p.by === "around" ? "see" : "eat", url: safeLink(p.alt2 && p.alt2.url) || null, status: "want", source: "chat", trip_id: current.id });
    if (!r.error) paintPlaces();
    return r.error && r.error.code === "23505" ? { already: city } : r;
  }
  // ---------- Wallet: loyalty programmes (D-586, P-22's first step) ----------
  // One card per programme the person holds, grouped by kind, with tier, balance and how old the balance is. A setup list
  // to tick the ones they hold (names as of Dec 2026; any other can be typed). Names and balances only: never a member,
  // card or account number. The live steward still gets only programme names and units, never a balance or tier.
  const PROG_KIND = { airline: "Airlines", hotel: "Hotels", rail: "Rail", card: "Card rewards", other: "Other" };
  const PROG_LIST = {
    airline: [["Delta SkyMiles", "miles"], ["United MileagePlus", "miles"], ["American AAdvantage", "miles"], ["Atmos Rewards (Alaska, Hawaiian)", "points"], ["JetBlue TrueBlue", "points"], ["SAS EuroBonus", "points"], ["Flying Blue (Air France-KLM)", "miles"], ["British Airways Club", "points"]],
    hotel: [["Marriott Bonvoy", "points"], ["World of Hyatt", "points"], ["Hilton Honors", "points"], ["IHG One Rewards", "points"], ["ALL Accor", "points"]],
    rail: [["SJ Prio", "points"], ["Amtrak Guest Rewards", "points"], ["DB BahnBonus", "points"]],
    card: [["Chase Ultimate Rewards", "points"], ["Amex Membership Rewards", "points"], ["Capital One Miles", "miles"], ["Citi ThankYou Points", "points"], ["Bilt Rewards", "points"]]
  };
  const STALE_DAYS = 90;
  // Each listed programme's card in its parent brand's colours (his ask 15 Dec 17:38): colours only, never a logo or
  // wordmark; the programme's name stays plain text. Colours are approximations to tune, not brand-guide values.
  const BRAND_CLASS = {
    "delta skymiles": "delta", "united mileageplus": "united", "american aadvantage": "american", "atmos rewards (alaska, hawaiian)": "atmos",
    "jetblue trueblue": "jetblue", "sas eurobonus": "sas", "flying blue (air france-klm)": "flyingblue", "british airways club": "ba",
    "marriott bonvoy": "marriott", "world of hyatt": "hyatt", "hilton honors": "hilton", "ihg one rewards": "ihg", "all accor": "accor",
    "sj prio": "sj", "amtrak guest rewards": "amtrak", "db bahnbonus": "db",
    "chase ultimate rewards": "chase", "amex membership rewards": "amex", "capital one miles": "capone", "citi thankyou points": "citi", "bilt rewards": "bilt"
  };
  // Loyalty is evergreen (his ask 15 Dec 15:02): the same list on the You tab and in each trip's Wallet.
  async function paintPoints() { const b = $("#you-points"); if (b) await paintPointsInto(b); }
  // A booking's seller matched to a programme by brand name (names as of Dec 2026; a match by name, not a check that
  // the stay or fare earns). Only the viewer's own programmes are ever read (row security), so it says "Your …".
  const PROG_BRANDS = [
    ["Marriott Bonvoy", /marriott|westin|sheraton|ritz-carlton|st\.? regis|le m[eé]ridien|courtyard|moxy|aloft|autograph collection|tribute portfolio|luxury collection|\bw hotel/i],
    ["World of Hyatt", /hyatt|andaz|alila|thompson hotel/i],
    ["Hilton Honors", /hilton|conrad|waldorf|doubletree|hampton inn|canopy by|curio collection|tapestry collection/i],
    ["IHG One Rewards", /\bihg\b|intercontinental|kimpton|holiday inn|crowne plaza|six senses|hotel indigo|voco/i],
    ["ALL Accor", /accor|sofitel|novotel|\bibis\b|pullman|mgallery|fairmont|raffles|mercure|swiss[oô]tel/i],
    ["Delta SkyMiles", /\bdelta\b/i], ["United MileagePlus", /\bunited airlines\b|\bunited\b/i], ["American AAdvantage", /american airlines/i],
    ["Atmos Rewards (Alaska, Hawaiian)", /alaska airlines|hawaiian airlines/i], ["JetBlue TrueBlue", /jetblue/i], ["SAS EuroBonus", /\bsas\b|scandinavian airlines/i],
    ["Flying Blue (Air France-KLM)", /air france|\bklm\b/i], ["British Airways Club", /british airways/i],
    ["SJ Prio", /\bsj\b/i], ["Amtrak Guest Rewards", /amtrak/i], ["DB BahnBonus", /deutsche bahn|\bdb\b/i]
  ];
  let myPoints = [];
  async function loadMyPoints() {
    const r = await sb.from("points").select("id, programme, tier, balance, unit, kind").order("programme");
    if (r.error && r.error.code === "42703") { const r2 = await sb.from("points").select("id, programme, balance, unit").order("programme"); myPoints = r2.data || []; }
    else myPoints = r.data || [];
  }
  function programmeFor(b) {
    const text = [b.vendor, b.title].filter(Boolean).join(" ");
    for (const [name, re] of PROG_BRANDS) {
      if (!re.test(text)) continue;
      const p = myPoints.find((x) => String(x.programme).toLowerCase() === name.toLowerCase()); if (p) return p;
    }
    return myPoints.find((x) => String(x.programme).length > 3 && text.toLowerCase().includes(String(x.programme).toLowerCase())) || null;   // a programme named in full
  }
  async function openProgramme(name) {
    const tab = $("[data-tab=profile]"); if (!tab) return;
    tab.click(); await paintPoints();
    const card = [...$$("#you-points li.point-card")].find((li) => (li.querySelector(".who") || {}).textContent === name);
    if (card) { card.scrollIntoView({ block: "center", behavior: "smooth" }); card.classList.add("flash-hl"); setTimeout(() => card.classList.remove("flash-hl"), 2400); }
  }
  async function paintPointsInto(box) {
    let { data, error } = await sb.from("points").select("id, programme, balance, unit, as_of, kind, tier").order("programme");
    let full = true;
    if (error && error.code === "42703") { full = false; ({ data, error } = await sb.from("points").select("id, programme, balance, unit, as_of").order("programme")); }
    const head = el("div", { class: "places-head" }, el("p", { class: "coll-eyebrow" }, "Points, miles and card rewards · only you see these"), el("h3", {}, "Loyalty"));
    if (error) { box.replaceChildren(head, el("p", { class: "muted small" }, missingTable(error) ? "Your programmes come here once the next version of the notice is approved." : explain(error))); return; }
    const rows = data || [], today = new Date();
    const kinds = Object.keys(PROG_KIND);
    const kindOf = (p) => (kinds.includes(p.kind) ? p.kind : "other");
    const stale = (p) => p.balance != null && p.as_of && (today - new Date(p.as_of + "T12:00:00Z")) / 864e5 > STALE_DAYS;
    const parts = [head];
    if (rows.length) {
      const counts = kinds.map((k) => [k, rows.filter((p) => kindOf(p) === k).length]).filter(([, n]) => n);
      const missing = rows.filter((p) => p.balance == null).length, old = rows.filter(stale).length;
      parts.push(el("div", { class: "loyal-sum" }, el("span", { class: "ls-n" }, String(rows.length)), el("span", { class: "ls-right" },
        el("span", {}, (rows.length === 1 ? "programme" : "programmes") + ": " + counts.map(([k, n]) => n + " " + PROG_KIND[k].toLowerCase()).join(" · ")),
        (missing || old) ? el("span", { class: "muted small" }, [missing ? missing + " without a balance" : "", old ? old + " balance" + (old === 1 ? "" : "s") + " older than " + STALE_DAYS + " days" : ""].filter(Boolean).join(" · ")) : "")));
    }
    for (const k of kinds) {
      const group = rows.filter((p) => kindOf(p) === k); if (!group.length) continue;
      const ul = el("ul", { class: "list points-list pt-carousel", "aria-label": PROG_KIND[k] });
      for (const p of group) {
        const upd = el("form", { class: "point-upd", autocomplete: "off", hidden: "" },
          el("input", { type: "number", name: "balance", min: "0", step: "1", inputmode: "numeric", required: "", "aria-label": "New balance for " + p.programme, placeholder: "Balance" }),
          el("button", { type: "submit", class: "chip yes" }, "Save"));
        upd.addEventListener("submit", async (e) => {
          e.preventDefault();
          const v = Number(upd.elements.namedItem("balance").value);
          if (!Number.isInteger(v) || v < 0 || v >= 1e8) return flash("A balance is a whole number.", "bad");
          const r = await sb.from("points").update({ balance: v, as_of: today.toISOString().slice(0, 10) }).eq("id", p.id);
          r.error ? flash(explain(r.error), "bad") : paintPoints();
        });
        const bal = p.balance == null ? el("span", { class: "pt-bal none" }, "Balance not added")
          : el("span", { class: "pt-bal" }, el("strong", {}, Number(p.balance).toLocaleString("en-US")), " " + p.unit);
        const when = p.balance == null ? "" : el("span", { class: "pt-when" + (stale(p) ? " stale" : "") }, (stale(p) ? "Balance from " : "As of ") + fmtDate(p.as_of).replace(/^[A-Za-z]{3}, /, ""));
        ul.append(el("li", { class: "point-card pc-" + k + (BRAND_CLASS[String(p.programme).toLowerCase()] ? " br br-" + BRAND_CLASS[String(p.programme).toLowerCase()] : "") },
          el("div", { class: "pt-top" }, el("span", { class: "who" }, String(p.programme)), p.tier ? el("span", { class: "fold-pill p-src" }, String(p.tier)) : ""),
          el("div", { class: "pt-mid" }, bal, when),
          el("div", { class: "pt-acts" },
            el("button", { type: "button", class: "chip", onclick: () => { upd.hidden = !upd.hidden; if (!upd.hidden) upd.elements.namedItem("balance").focus(); } }, p.balance == null ? "Add balance" : "Update"),
            el("button", { type: "button", class: "link small", "aria-label": "Remove " + p.programme, onclick: async () => {
              const r = await sb.from("points").delete().eq("id", p.id); r.error ? flash(explain(r.error), "bad") : paintPoints(); } }, "Remove")),
          upd));
      }
      parts.push(el("h4", { class: "pt-kind" }, PROG_KIND[k], el("span", { class: "pt-count" }, String(group.length))), ul);
    }
    if (!rows.length) parts.push(el("p", { class: "muted small" }, "No programmes yet. Add the ones you belong to below; balances can wait."));
    // Setup by dropdowns (his ask 15 Dec 16:44): kind, then programme (the ones held are left out; Other to type one),
    // with tier and balance optional. Needs store v0.2.2 (a programme can wait for its balance).
    if (full) {
      const have = new Set(rows.map((p) => String(p.programme).toLowerCase()));
      const kindSel = el("select", { name: "kind", "aria-label": "Kind of programme" }, ...Object.entries(PROG_KIND).map(([k, v]) => el("option", { value: k }, v)));
      const progSel = el("select", { name: "pick", "aria-label": "Programme" });
      const other = el("input", { name: "programme", maxlength: "80", placeholder: "Programme name", "aria-label": "Programme name" });
      const unitSel = el("select", { name: "unit", "aria-label": "Unit" }, ...["points", "miles", "credit"].map((u) => el("option", { value: u }, u)));
      const otherRow = el("div", { class: "row prog-other" }, el("label", { class: "field" }, "Name", other), el("label", { class: "field" }, "Unit", unitSel));
      const fill = () => {
        const list = (PROG_LIST[kindSel.value] || []).filter(([n]) => !have.has(n.toLowerCase()));
        progSel.replaceChildren(...list.map(([n, u]) => el("option", { value: n + "|" + u }, n)), el("option", { value: "other" }, list.length ? "Another one…" : "Type its name…"));
        otherRow.hidden = progSel.value !== "other";
      };
      kindSel.addEventListener("change", fill); progSel.addEventListener("change", () => { otherRow.hidden = progSel.value !== "other"; if (!otherRow.hidden) other.focus(); });
      const add = el("form", { class: "stack prog-add", autocomplete: "off" },
        el("div", { class: "row" }, el("label", { class: "field" }, "Kind", kindSel), el("label", { class: "field" }, "Programme", progSel)),
        otherRow,
        el("div", { class: "row" },
          el("label", { class: "field" }, "Tier", el("input", { name: "tier", maxlength: "40", placeholder: "optional, e.g. Gold" })),
          el("label", { class: "field" }, "Balance", el("input", { type: "number", name: "balance", min: "0", step: "1", inputmode: "numeric", placeholder: "optional" }))),
        el("p", { class: "muted small" }, "Names as of Dec 2026. Never a member or card number."),
        el("button", { type: "submit" }, "Add programme"));
      fill();
      add.addEventListener("submit", async (e) => {
        e.preventDefault();
        const val = (n) => add.elements.namedItem(n).value.replace(/\s+/g, " ").trim();
        let programme, unit;
        if (progSel.value === "other") { programme = val("programme"); unit = unitSel.value; if (!programme) return flash("Type the programme's name.", "bad"); }
        else [programme, unit] = progSel.value.split("|");
        const tier = val("tier"), raw = val("balance"), balance = raw === "" ? null : Number(raw);
        const nk = neverKept(programme + " " + tier); if (nk) return flash("Not saved: this looks like " + nk + ", which the pilot never keeps.", "bad");
        if (balance !== null && (!Number.isInteger(balance) || balance < 0 || balance >= 1e8)) return flash("A balance is a whole number.", "bad");
        const r = await sb.from("points").insert({ programme, kind: kindSel.value, unit, tier: tier || null, balance, as_of: today.toISOString().slice(0, 10) });
        if (r.error) return flash(r.error.code === "23505" ? programme + " is already in your wallet." : explain(r.error), "bad");
        addOpen["progs" + box.id] = true; flash(programme + " added.", "ok"); paintPoints();
      });
      parts.push(addMore("Add a programme", add, "progs" + box.id, !rows.length));
      box.replaceChildren(...parts);
      return;
    }
    const f = el("form", { class: "stack points-add", autocomplete: "off" },
      el("label", { class: "field" }, "Programme", el("input", { name: "programme", maxlength: "80", required: "", placeholder: "e.g. an airline's miles" })),
      el("div", { class: "row" },
        full ? el("label", { class: "field" }, "Kind", el("select", { name: "kind" }, ...Object.entries(PROG_KIND).map(([k, v]) => el("option", { value: k }, v)))) : "",
        el("label", { class: "field" }, "Unit", el("select", { name: "unit" }, ...["points", "miles", "credit"].map((u) => el("option", { value: u }, u))))),
      el("div", { class: "row" },
        el("label", { class: "field" }, "Balance", el("input", { type: "number", name: "balance", min: "0", step: "1", inputmode: "numeric", ...(full ? {} : { required: "" }), placeholder: full ? "optional" : "" })),
        full ? el("label", { class: "field" }, "Tier", el("input", { name: "tier", maxlength: "40", placeholder: "optional, e.g. Gold" })) : ""),
      el("button", { type: "submit" }, "Save"));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = (n) => { const x = f.elements.namedItem(n); return x ? x.value.replace(/\s+/g, " ").trim() : ""; };
      const programme = v("programme"), raw = v("balance"), balance = raw === "" ? null : Number(raw), tier = v("tier");
      const nk = neverKept(programme + " " + tier); if (nk) return flash("Not saved: this looks like " + nk + ", which the pilot never keeps.", "bad");
      if (balance !== null && (!Number.isInteger(balance) || balance < 0)) return flash("A balance is a whole number.", "bad");
      if (balance === null && !full) return flash("Add the balance.", "bad");
      const row = { programme, balance, unit: v("unit"), as_of: today.toISOString().slice(0, 10), ...(full ? { kind: v("kind") || "other", tier: tier || null } : {}) };
      const r = await sb.from("points").upsert(row, { onConflict: "user_id,programme" });
      if (r.error) return flash(explain(r.error), "bad");
      paintPoints();
    });
    parts.push(addMore(full ? "Add another programme" : "Add a balance", f, "points" + box.id, !full && !rows.length));
    box.replaceChildren(...parts);
  }
  setupTripTabs();

  // ---------- profile ----------
  async function loadProfile() {
    const { data, error } = await sb.from("profiles").select("display_name, home_city").maybeSingle();
    if (error) return flash(explain(error), "bad");
    const f = $("#profile-form");
    f.display_name.value = (data && data.display_name) || "";
    f.home_city.value = (data && data.home_city) || ""; homeCity = f.home_city.value.trim();
    ready.name = !!f.display_name.value.trim(); ready.city = !!f.home_city.value.trim(); paintReady(); paintYou(); paintPoints(); paintExploreMap();
  }
  // Which traveler is you (his note 15 Dec 15:29, "I don't think You should include other people"): marked on the traveler
  // from store v0.2.4; before that, remembered in this browser only.
  let selfInStore = false, choosingMe = false;
  const ME_KEY = "ts.me";
  const meRow = () => {
    const rows = travelerRows || [];
    const marked = rows.find((t) => t.is_self === true); if (marked) return marked;
    if (selfInStore) return null;
    let id = null; try { id = localStorage.getItem(ME_KEY); } catch (_) { /* private mode */ }
    return rows.find((t) => t.id === id) || null;
  };
  async function setMe(id) {
    if (selfInStore) {
      const a = await sb.from("travellers").update({ is_self: false }).eq("is_self", true);
      const b = a.error ? a : await sb.from("travellers").update({ is_self: true }).eq("id", id);
      if (b.error) return flash(explain(b.error), "bad");
    } else { try { localStorage.setItem(ME_KEY, id); } catch (_) { return flash("This browser won't remember it (private mode?).", "bad"); } }
    choosingMe = false; await loadTravellers();
  }
  // The You tab's wallet (his ask 15 Dec 15:02, "the evergreen elements of your wallet"): every traveler's passport as a
  // Wallet card, measured against today (a trip's Wallet measures against its own dates), and the loyalty programmes.
  function paintYouPasses() {
    const box = $("#you-passes"); if (!box) return;
    const all = travelerRows || [], me = meRow();
    const goTravelers = () => { const t = $("[data-tab=travellers]"); if (t) t.click(); };
    if (!all.length) { box.replaceChildren(el("p", { class: "muted small" }, "Add yourself under Travelers, on You, with your passport's expiry date, and it shows here."), el("button", { type: "button", class: "chip", onclick: goTravelers }, "Go to Travelers")); return; }
    if (!me || choosingMe) {
      box.replaceChildren(el("div", { class: "me-pick you-card" }, el("p", { class: "me-q" }, "Which traveler is you?"),
        el("div", { class: "me-chips" }, ...all.map((t) => el("button", { type: "button", class: "chip" + (me && me.id === t.id ? " yes" : ""), onclick: () => setMe(t.id) }, [t.first_name, t.last_name].filter(Boolean).join(" ")))),
        el("p", { class: "muted small" }, "Only your own passport shows here; everyone else stays under Travelers, on You. ", el("button", { type: "button", class: "link small", onclick: goTravelers }, "Not on the list? Add yourself")),
        selfInStore ? "" : el("p", { class: "muted small" }, "Remembered in this browser for now.")));
      return;
    }
    const rows = [me];
    const today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + 182 * 864e5).toISOString().slice(0, 10);
    const ul = el("ul", { class: "list pass-list" });
    rows.forEach((t, i) => {
      const exp = t.passport_expires;
      const [kind, word] = !exp ? ["none", "Expiry not added"] : exp < today ? ["out", "Expired"] : exp < soon ? ["wait", "Under 6 months left · check before you book"] : ["ok", "Valid"];
      ul.append(el("li", { class: "pass-card pc-" + (i % 4) },
        el("span", { class: "pass-band", "aria-hidden": "true" }),
        el("span", { class: "pass-label" }, "Your " + (t.nationality ? t.nationality + " " : "") + "passport"),
        el("span", { class: "who pass-name" }, [t.first_name, t.last_name].filter(Boolean).join(" ")),
        el("span", { class: "muted grow pass-meta" }, exp ? "Expires " + fmtDate(exp).replace(/^[A-Za-z]{3}, /, "") : "Add the expiry date under Travelers, on You"),
        el("span", { class: "fold-pill pass-pill p-" + kind }, word)));
    });
    box.replaceChildren(ul, el("button", { type: "button", class: "link small me-change", onclick: () => { choosingMe = true; paintYouPasses(); } }, "Not you? Change"));
  }
  // The You tab's header card (redesign, his screenshot 15 Dec 14:52): the badge beside the name and home city.
  function paintYou() {
    const f = $("#profile-form"), n = $("#you-name"), c = $("#you-city"); if (!f || !n || !c) return;
    n.textContent = f.display_name.value.trim() || "Add your name";
    c.textContent = f.home_city.value.trim() ? "Home: " + f.home_city.value.trim() : "Home city not set";
  }
  $("#profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const row = { user_id: user.id, display_name: f.display_name.value.trim(), home_city: f.home_city.value.trim() || null, updated_at: new Date().toISOString() };
    const { error } = await sb.from("profiles").upsert(row, { onConflict: "user_id" });
    if (error) return flash(explain(error), "bad");
    flash("Saved.", "ok"); ready.name = !!row.display_name; ready.city = !!row.home_city; homeCity = row.home_city || ""; paintReady(); paintYou(); paintExploreMap();
  });

  // ---------- travellers ----------
  async function loadTravellers() {
    const cols = "id, first_name, last_name, nationality, passport_expires";
    let { data, error } = await sb.from("travellers").select(cols + ", is_self, " + COMP_COLS).order("created_at");
    compInStore = !error; selfInStore = !error;
    if (error && error.code === "42703") { ({ data, error } = await sb.from("travellers").select(cols + ", is_self").order("created_at")); selfInStore = !error; }   // before store v0.2.5
    if (error && error.code === "42703") ({ data, error } = await sb.from("travellers").select(cols).order("created_at"));   // before store v0.2.4
    if (error) return flash(explain(error), "bad");
    const ul = $("#traveller-list"); ul.replaceChildren();
    const rows = data || [];
    travelerRows = rows; paintYouPasses();
    ready.travelers = rows.length; ready.traveler = rows.length > 0; paintReady();
    paintCompanionForm();
    if (companionsOn()) { ul.hidden = true; paintCompanions(rows); const add0 = $("#traveller-add"); if (add0 && !rows.length) add0.open = true; return; }
    ul.hidden = false; const cbox = $("#companions"); if (cbox) cbox.replaceChildren();
    // In the redesign (his screenshot 15 Dec 14:33): one grouped list, an initial in a line colour, the passport as a pill.
    const today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + 182 * 864e5).toISOString().slice(0, 10);
    (data || []).forEach((t, i) => {
      const exp = t.passport_expires, when = exp ? new Date(exp + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "";
      const pill = !exp ? el("span", { class: "fold-pill p-none" }, t.nationality ? "No expiry date" : "No passport details")
        : exp < today ? el("span", { class: "fold-pill p-out", title: "Passport expired " + fmtDate(exp) }, "Expired " + when)
        : exp < soon ? el("span", { class: "fold-pill p-watch", title: "Passport expires " + fmtDate(exp) }, "Expires " + when)
        : el("span", { class: "fold-pill p-ok", title: "Passport valid to " + fmtDate(exp) }, "Valid to " + when);
      ul.append(el("li", { class: "trav-card pc-" + (i % 4) }, el("span", { class: "trav-initial", "aria-hidden": "true" }, String(t.first_name || "?").slice(0, 1).toUpperCase()),
        el("div", { class: "trav-body" }, el("span", { class: "who" }, [t.first_name, t.last_name].filter(Boolean).join(" "), meRow() && meRow().id === t.id ? el("span", { class: "fold-pill p-src me-tag" }, "You") : ""),
          el("span", { class: "trav-meta" }, t.nationality || exp ? el("span", { class: "trav-nat" }, t.nationality ? t.nationality + " passport" : "Passport") : "", pill)),
        el("button", { type: "button", class: "link", "aria-label": "Remove " + t.first_name, onclick: async () => {
          if (!(await confirmBox("Remove " + t.first_name + "?"))) return;
          const r = await sb.from("travellers").delete().eq("id", t.id);
          if (r.error) return flash(explain(r.error), "bad");
          await loadTravellers();
          await dropFromBriefs(t.id);
        } }, "Remove")));
    });
    if (!(data || []).length) ul.append(el("li", { class: "empty" }, "No travelers yet. Add yourself first, then anyone coming with you."));
    const add = $("#traveller-add"); if (add && !(data || []).length) add.open = true;
  }
  $("#traveller-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const row = { first_name: f.first_name.value.trim(), last_name: f.last_name.value.trim() || null,
      nationality: f.nationality.value.trim().toUpperCase() || null, passport_expires: f.passport_expires.value || null };
    if (companionsOn()) return saveCompanion(f, row);
    const { error } = await sb.from("travellers").insert(row);
    if (error) return flash(explain(error), "bad");
    f.reset(); flash("Added.", "ok"); loadTravellers();
  });

  // ---------- companions as cards (his ask 15 Dec 16:44; his answers 16:50) ----------
  // Partner or spouse, kids, family and friends, each a card with a photo, phone, email and home city, in a carousel per
  // group; you on your own card first. On from store v0.2.5 and notice v9. Kept for your eyes only: photos in a private
  // bucket under your own folder, shown by short-lived links. The team sees first name, nationality and relationship only.
  // Home city only and nothing beyond "kid" until the security build with the engineer (his answers).
  const COMP_COLS = "relationship, phone, email, home_city, photo";
  const REL = { partner: "Partner or spouse", kid: "Kids", family: "Family", friend: "Friends" };
  const REL_ONE = { partner: "Partner or spouse", kid: "Kid", family: "Family", friend: "Friend" };
  let compInStore = false, editingId = null;
  const companionsOn = () => compInStore && !!sb.storage && noticeAtLeast(9);
  const photoUrls = new Map();
  async function photoUrl(path) {
    if (!path) return null;
    const hit = photoUrls.get(path); if (hit && hit.until > Date.now()) return hit.url;
    const { data } = await sb.storage.from("companions").createSignedUrl(path, 3600);
    const url = data && data.signedUrl && /^https:\/\/[a-z0-9-]+\.supabase\.co\//.test(data.signedUrl) ? data.signedUrl : null;
    if (url) photoUrls.set(path, { url, until: Date.now() + 55 * 60e3 });
    return url;
  }
  // A photo is cropped square and shrunk to 512 px on the phone before it leaves it; only that JPEG is kept.
  async function squareJpeg(file) {
    if (!/^image\//.test(file.type)) throw new Error("type");
    const bmp = await createImageBitmap(file), side = Math.min(bmp.width, bmp.height), out = Math.min(512, side);
    const cv = document.createElement("canvas"); cv.width = cv.height = out;
    cv.getContext("2d").drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
    const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.85));
    if (!blob || blob.size > 524288) throw new Error("big");
    return blob;
  }
  function paintCompanionForm() {
    const f = $("#traveller-new"); if (!f) return;
    let extra = f.querySelector(".comp-extra");
    if (!companionsOn()) { if (extra) extra.remove(); return; }
    if (extra) return;
    extra = el("div", { class: "comp-extra stack" },
      el("label", { class: "field" }, "Who they are", el("select", { name: "relationship" }, el("option", { value: "" }, "Choose…"), el("option", { value: "me" }, "Me"),
        ...Object.entries(REL_ONE).map(([k, v]) => el("option", { value: k }, v)))),
      el("label", { class: "field" }, "Photo", el("input", { type: "file", name: "photo", accept: "image/*" })),
      el("div", { class: "row" },
        el("label", { class: "field" }, "Phone", el("input", { type: "tel", name: "phone", maxlength: "24", autocomplete: "off", placeholder: "+1 503 555 0142" })),
        el("label", { class: "field" }, "Email", el("input", { type: "email", name: "email", maxlength: "254", autocomplete: "off" }))),
      el("label", { class: "field" }, "Home city (a city, not a street address)", el("input", { name: "home_city", maxlength: "80" })),
      el("p", { class: "muted small comp-note" }, "Only you see these. Mercury and the team see first names, nationality and who someone is to you, nothing more."));
    f.querySelector(".row").before(extra);
  }
  async function saveCompanion(f, row) {
    const rel = f.relationship.value, phone = f.phone.value.trim(), email = f.email.value.trim(), city = f.home_city.value.trim();
    if (/[0-9]/.test(city)) return flash("A home city only, not a street address.", "bad");
    if (phone && !(/^\+?[0-9 ()-]{7,24}$/.test(phone) && phone.replace(/[^0-9]/g, "").length >= 7 && phone.replace(/[^0-9]/g, "").length <= 15)) return flash("That doesn't look like a phone number.", "bad");
    Object.assign(row, { relationship: REL[rel] ? rel : null, phone: phone || null, email: email || null, home_city: city || null });
    const old = editingId ? (travelerRows || []).find((t) => t.id === editingId) : null;
    const file = f.photo.files && f.photo.files[0];
    let newPhoto = null;
    if (file) {
      let blob; try { blob = await squareJpeg(file); } catch (err) { return flash(err && err.message === "big" ? "That photo is too large even after shrinking." : "That isn't a photo this page can read.", "bad"); }
      newPhoto = user.id + "/" + crypto.randomUUID() + ".jpg";
      const up = await sb.storage.from("companions").upload(newPhoto, blob, { contentType: "image/jpeg", upsert: false });
      if (up.error) return flash("The photo didn't upload: " + explain(up.error), "bad");
      row.photo = newPhoto;
    }
    const r = old ? await sb.from("travellers").update(row).eq("id", old.id).select("id").single() : await sb.from("travellers").insert(row).select("id").single();
    if (r.error) { if (newPhoto) await sb.storage.from("companions").remove([newPhoto]); return flash(explain(r.error), "bad"); }
    if (newPhoto && old && old.photo) await sb.storage.from("companions").remove([old.photo]);
    const id = (old && old.id) || (r.data && r.data.id);
    editingId = null; f.reset(); f.querySelector("button[type=submit]").textContent = "Add";
    const sum = $("#traveller-add summary"); if (sum) sum.textContent = "Add a traveler";
    flash(old ? "Saved." : "Added.", "ok");
    if (rel === "me" && id) await setMe(id); else await loadTravellers();
  }
  async function removeCompanion(t) {
    if (!(await confirmBox("Remove " + t.first_name + "? Their photo and contact details go too."))) return;
    if (t.photo) { const rm = await sb.storage.from("companions").remove([t.photo]); if (rm.error) return flash(explain(rm.error), "bad"); }
    const r = await sb.from("travellers").delete().eq("id", t.id);
    if (r.error) return flash(explain(r.error), "bad");
    await loadTravellers(); await dropFromBriefs(t.id);
  }
  function editCompanion(t) {
    const f = $("#traveller-new"), d = $("#traveller-add"); if (!f) return;
    editingId = t.id; if (d) d.open = true;
    f.first_name.value = t.first_name || ""; f.last_name.value = t.last_name || ""; f.nationality.value = t.nationality || ""; f.passport_expires.value = t.passport_expires || "";
    f.relationship.value = meRow() && meRow().id === t.id ? "me" : (t.relationship || ""); f.phone.value = t.phone || ""; f.email.value = t.email || ""; f.home_city.value = t.home_city || "";
    f.querySelector("button[type=submit]").textContent = "Save " + t.first_name;
    const sum = d && d.querySelector("summary"); if (sum) sum.textContent = "Edit " + t.first_name;
    (d || f).scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function compCard(t, big) {
    const name = [t.first_name, t.last_name].filter(Boolean).join(" ");
    const face = el("span", { class: "comp-photo", "aria-hidden": "true" }, String(t.first_name || "?").slice(0, 1).toUpperCase());
    if (t.photo) photoUrl(t.photo).then((u) => { if (u) face.replaceChildren(el("img", { src: u, alt: "", loading: "lazy" })); });
    const exp = t.passport_expires, today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + 182 * 864e5).toISOString().slice(0, 10);
    const when = exp ? new Date(exp + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "";
    const pill = !exp ? el("span", { class: "fold-pill p-none" }, "No passport date") : exp < today ? el("span", { class: "fold-pill p-out" }, "Passport expired " + when)
      : exp < soon ? el("span", { class: "fold-pill p-watch" }, "Passport " + when) : el("span", { class: "fold-pill p-ok" }, "Passport to " + when);
    const lines = [
      t.phone ? el("a", { class: "comp-line", href: "tel:" + t.phone.replace(/[^0-9+]/g, "") }, el("span", { class: "comp-k" }, "Phone"), el("span", {}, t.phone)) : "",
      t.email ? el("a", { class: "comp-line", href: "mailto:" + t.email }, el("span", { class: "comp-k" }, "Email"), el("span", {}, t.email)) : "",
      t.home_city ? el("span", { class: "comp-line" }, el("span", { class: "comp-k" }, "Home"), el("span", {}, t.home_city)) : ""
    ].filter(Boolean);
    return el("li", { class: "comp-card rel-" + (big ? "me" : t.relationship || "none") + (big ? " comp-me" : "") },
      el("div", { class: "comp-top" }, face, el("div", { class: "comp-id" }, el("span", { class: "comp-rel" }, big ? "You" : REL_ONE[t.relationship] || "Not sorted yet"),
        el("span", { class: "who comp-name" }, name), el("span", { class: "comp-nat" }, t.nationality ? t.nationality + " passport" : ""), pill)),
      lines.length ? el("div", { class: "comp-lines" }, ...lines) : el("p", { class: "muted small comp-empty" }, "No contact details yet."),
      el("div", { class: "comp-acts" }, el("button", { type: "button", class: "chip", onclick: () => editCompanion(t) }, "Edit"),
        el("button", { type: "button", class: "link small", "aria-label": "Remove " + t.first_name, onclick: () => removeCompanion(t) }, "Remove")));
  }
  function paintCompanions(rows) {
    let box = $("#companions");
    if (!box) { box = el("div", { id: "companions", class: "companions" }); $("#traveller-list").after(box); }
    const me = meRow(), parts = [];
    if (me) parts.push(el("ul", { class: "comp-you" }, compCard(me, true)));
    else if (rows.length) parts.push(el("p", { class: "muted small" }, "Mark yourself: Edit your card and choose Me under Who they are."));
    for (const k of [...Object.keys(REL), "none"]) {
      const group = rows.filter((t) => t !== me && (k === "none" ? !REL[t.relationship] : t.relationship === k)); if (!group.length) continue;
      parts.push(el("h3", { class: "comp-h" }, k === "none" ? "Not sorted yet" : REL[k], el("span", { class: "pt-count" }, String(group.length))),
        el("ul", { class: "comp-carousel", "aria-label": k === "none" ? "Not sorted yet" : REL[k] }, ...group.map((t) => compCard(t, false))));
    }
    if (!rows.length) parts.push(el("p", { class: "muted small" }, "No travelers yet. Add yourself first, then the people you travel with."));
    box.replaceChildren(...parts);
  }

  // ---------- preferences ----------
  async function loadPrefs() {
    const { data, error } = await sb.from("prefs").select("section, items");
    if (error) return flash(explain(error), "bad");
    const by = Object.fromEntries((data || []).map((r) => [r.section, r.items || []]));
    ready.prefSections = new Set(Object.keys(by).filter((k) => (by[k] || []).length)); paintReady();
    paintKnows(by);
    const wrap = $("#prefs-wrap"); wrap.replaceChildren();
    for (const [key, label] of SECTIONS) {
      const ta = el("textarea", { rows: "3", maxlength: "2000", "aria-label": label });
      ta.value = (by[key] || []).map((i) => (typeof i === "string" ? i : i.label || "")).join("\n");
      const form = el("form", { class: "stack pref" }, el("h3", {}, label), ta, el("button", { type: "submit" }, "Save " + label.toLowerCase()));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const was = new Map((by[key] || []).filter((i) => i && typeof i === "object" && i.lever).map((i) => [i.label, i]));
        const items = ta.value.split("\n").map((s) => s.trim()).filter(Boolean).map((s) => was.get(s) || { label: s });
        const { error } = await sb.from("prefs").upsert({ user_id: user.id, section: key, items, updated_at: new Date().toISOString() }, { onConflict: "user_id,section" });
        if (error) return flash(explain(error), "bad");
        flash("Saved.", "ok"); items.length ? ready.prefSections.add(key) : ready.prefSections.delete(key); paintReady();
      });
      wrap.append(form);
    }
  }

  // Each teammate's card lists the preference lines written for them ("Vesta: …", from this box or by hand).
  function paintKnows(by) {
    const T = window.TravelTeam; if (!T) return;
    for (const box of $$("[data-knows]")) {
      const m = T.TEAM.find((x) => x.key === box.dataset.knows); if (!m) continue;
      const pre = m.name.toLowerCase() + ":";
      const lines = Object.values(by).flat().map((i) => (typeof i === "string" ? i : (i && i.label) || "")).filter((l) => l.toLowerCase().startsWith(pre)).map((l) => l.slice(pre.length).trim()).filter(Boolean);
      box.replaceChildren(...(lines.length ? [el("p", { class: "knows-h" }, "What " + m.name + " knows about you"), el("ul", {}, ...lines.slice(0, 6).map((l) => el("li", {}, l))), lines.length > 6 ? el("p", { class: "muted small" }, "and " + (lines.length - 6) + " more, under Preferences in More") : ""]
        : [el("p", { class: "knows-h muted" }, "Nothing told to " + m.name + " yet.")]));
    }
  }

  // ---------- trips ----------
  async function loadTrips() {
    const { data, error } = await sb.from("trips").select("id, owner, title, date_from, date_to, status, updated_at").order("created_at", { ascending: false });
    if (error) return flash(explain(error), "bad");
    trips = data || [];
    pruneOffline(trips.map((t) => t.id));   // copies of trips deleted or no longer shared leave this device
    const b = await sb.from("trip_items").select("id, trip_id, payload, created_at, updated_at").eq("kind", "brief").order("created_at");
    briefs = {};
    for (const r of (b.data || [])) briefs[r.trip_id] = { id: r.id, payload: r.payload || {}, at: r.updated_at || r.created_at };
    const pl = await sb.from("trip_items").select("id, trip_id, payload, created_at").eq("kind", "plan").order("created_at");
    plans = {};
    for (const r of (pl.data || [])) plans[r.trip_id] = { id: r.id, payload: r.payload || {}, at: r.created_at };
    ready.datedTrip = trips.some((t) => t.owner === user.id && t.date_from && t.date_to);
    ready.brief = trips.some((t) => t.owner === user.id && briefs[t.id]); paintReady();
    paintHome(); paintExploreMap();
  }
  // The Trips home (his choices 14 Dec 19:04–19:13, from the mockups: AB4's Today feed, AB1's tiles, AB5's type, the next
  // trip biggest, AB3's blue idea card): upcoming trips as large photo cards to swipe, ideas (no dates) as blue cards, and
  // past trips as a row of tiles. Each card is one button that opens the trip, and keeps the plan's status line.
  const DAY = 864e5;
  const todayUTC = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  const dayOf = (s) => (s ? Date.parse(s + "T00:00:00Z") : NaN);
  // The trip's places from its title (his screenshot 15 Dec 10:36: "NYC to Japan: ski, cities and monkeys" found none):
  // each stop cut at a colon, a dash or brackets; home (NYC, New York, or the home city on his profile) left out.
  function tripStops(t) {
    const home = String(homeCity || "").toLowerCase();
    // The brief's route first (his screenshot 15 Dec 23:08: "TEST H" was searched as "test" and found a car at a test
    // drive); the title only when the brief has none, without the "TEST " marker test trips carry.
    const bpp = (briefs[t.id] || {}).payload || {}, bpl = Array.isArray(bpp.stops) && bpp.stops.length ? bpp.stops.map((x) => x && x.name) : bpp.places;
    if (Array.isArray(bpl) && bpl.length) {
      const ps = bpl.map((p) => String(p).trim()).filter((p) => /^[\p{L} .'-]{2,40}$/u.test(p));
      const fromHome = ps.length > 1 && (/^(nyc|new york( city)?|home|brooklyn|manhattan)$/i.test(ps[0]) || (home && ps[0].toLowerCase() === home));
      if (ps.length) return (fromHome ? ps.slice(1) : ps).slice(0, 3);
    }
    const parts = String(t.title || "").replace(/^TEST\s+/, "").split(/\s*(?:→|->|–|—|\/| to |, then | and then )\s*/i)
      .map((p) => p.split(/[:(|]| - /)[0].replace(/\b(trip|weekend|holiday|vacation)\b/gi, "").trim())
      .filter((p) => /^[\p{L} .'-]{2,40}$/u.test(p));
    const out = [];
    parts.forEach((p, i) => {
      const lp = p.toLowerCase();
      if (i === 0 && parts.length > 1 && (/^(nyc|new york( city)?|home|brooklyn|manhattan)$/i.test(p) || (home && (lp === home || home.startsWith(lp))))) return;
      if (!out.some((x) => x.toLowerCase() === lp)) out.push(p);
    });
    return out.slice(0, 3);
  }
  function tripPlace(t) {
    const st = tripStops(t);
    return st.length ? st[st.length - 1] : "";
  }
  function planLine(t) {
    if (!plans[t.id]) return "";
    const pl = plans[t.id];
    return isStale(t, pl.payload, pl.at) && ["checked", "refused"].includes(planState(pl.payload)) ? el("span", { class: "plan-chip stale" }, "Plan out of date")
      : el("span", { class: "plan-chip" + CHIP[planState(pl.payload || {})][1] }, CHIP[planState(pl.payload || {})][0]);
  }
  function tripMeta(t) {
    const p = (briefs[t.id] || {}).payload || {};
    const who = Array.isArray(p.who) ? p.who.length : 0;
    return [t.date_from ? fmtRange(t.date_from, t.date_to) : "", who ? who + (who === 1 ? " traveller" : " travellers") : "",
      ({ oneway: "one way", multi: "multi-city", open: "open-ended" })[p.shape || (p.one_way ? "oneway" : "")] || "", t.owner !== user.id ? "shared with you" : ""].filter(Boolean).join(" · ");
  }
  const fmtRange = (a, b) => {
    const o = { day: "numeric", month: "short", timeZone: "UTC" }, da = new Date(dayOf(a)), db = b ? new Date(dayOf(b)) : null;
    const y = (d) => d.getUTCFullYear();
    if (!db) return da.toLocaleDateString("en-GB", { ...o, year: "numeric" });
    return da.toLocaleDateString("en-GB", y(da) === y(db) ? o : { ...o, year: "numeric" }) + " – " + db.toLocaleDateString("en-GB", { ...o, year: "numeric" });
  };
  // No photo (his review 14 Dec 19:56): a plain panel in a line colour naming the place, never a blank grey box.
  const PANEL = ["ph-red", "ph-blue", "ph-green", "ph-ink"];
  function plainPanel(slot, t, text) {
    let h = 0; for (const c of String(t.id || t.title)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    slot.className = slot.className.replace(/\bph-empty\b/, "").trim() + " ph-none " + PANEL[h % PANEL.length];
    slot.replaceChildren(el("span", { class: "ph-none-name" }, text)); slot.setAttribute("aria-hidden", "true");
  }
  // A montage like a Photos memory or an Apple Store card (his ask 15 Dec 10:36): up to `most` pictures, one per stop
  // first, then more of the first place; one fills the card, two sit side by side, three are one large and two stacked.
  function placePhoto(t, cls, label = true, panel = true, most = 1) {
    const stops = tripStops(t), place = stops.length ? stops[stops.length - 1] : "";
    const slot = el("span", { class: cls + " ph-empty", "aria-hidden": "true" });
    const plain = () => { if (panel) plainPanel(slot, t, label ? (place || String(t.title || "")) : ""); };   // the trip page's banner just stays out of the way
    // Generic holds (his ask 15 Dec 10:52): a trip whose place isn't settled yet (no dates, or no place in its title, or
    // none found) shows rail-journey photos marked as a placeholder, until its plans give it a place of its own.
    const hold = async () => {
      if (!panel) return;
      // A trip already taken never gets the placeholder rail photos (his screenshot 15 Dec 23:11, Greenport): its own
      // photos, or a plain panel with its name.
      if (t.date_from && dayOf(t.date_to || t.date_from) < todayUTC()) return plain();
      const got = await Promise.all(HOLD_SCENES.slice(0, Math.max(1, most)).map((p) => photosFor({ place: p, scenic: true, trip_id: t.id }).then((r) => ({ p, r }))));
      if (fillMontage(slot, got, most)) { slot.classList.add("ph-hold", "tinted", tintOf(t)); slot.append(el("span", { class: "hold-tag" }, "Photos until plans are set")); } else plain();
    };
    slot._fill = async () => {
      if (!place || !t.date_from) return hold();
      const pinned = stopsOf((briefs[t.id] || {}).payload || {});
      const at = (p) => { const x = pinned.find((y) => y.name.toLowerCase() === p.toLowerCase()); return x ? { ...(x.region ? { region: x.region } : {}), ...(x.cc ? { country: countryName(x.cc) } : {}) } : {}; };
      const asks = (most > 1 ? stops : [place]).map((p) => photosFor({ place: p, ...at(p), trip_id: t.id }).then((r) => ({ p, r })));
      const got = await Promise.all(asks);
      if (fillMontage(slot, got, most)) slot.classList.add("tinted", tintOf(t)); else await hold();
    };
    if (photoSeen) photoSeen.observe(slot); else slot._fill();
    return slot;
  }
  // One quiet credit line (his ask 15 Dec 11:51: much smaller, italic, shaded down), as photo sites and Apple's own
  // pages do: author and licence, each linked to the photo's page, in one line along the bottom.
  function creditLine(use) {
    const line = el("span", { class: "mt-credits" }, "Photos: ");
    use.forEach((q, i) => {
      const c = q.x && q.x.credit, txt = c ? String(c.author).slice(0, 28) + " (" + String(c.licence).slice(0, 16) + ")" : (q.src || "LiteAPI");
      line.append(i ? ", " : "", c && safeLink(c.page) ? extLink(c.page, txt, "") : txt);
    });
    return line;
  }
  function tintOf(t) { let h = 0; for (const c of String(t.id || t.title)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PANEL[h % PANEL.length].replace("ph-", "tint-"); }
  function fillMontage(slot, got, most) {
    const pics = [];
    for (const { p, r } of got) { const x = r.photos && r.photos[0]; if (x) pics.push({ x, p, src: r.source }); }
    for (const { p, r } of got) for (const x of (r.photos || []).slice(1)) if (pics.length < most && !pics.some((q) => q.x.url === x.url)) pics.push({ x, p, src: r.source });
    const use = pics.slice(0, Math.max(1, most));
    if (!use.length) return false;
    // A photo that fails to load leaves the montage, which closes up around it (his screenshot: a broken Glacier Express tile).
    const lay = () => {
      const m = slot.querySelector(".montage"); if (!m) return;
      const n = m.children.length; m.className = "montage m-" + n;
      if (!n) { slot.replaceChildren(); slot.classList.add("ph-empty"); }
      const keep = use.filter((q) => [...m.querySelectorAll("img")].some((i) => i.getAttribute("src") === q.x.url));
      const old = slot.querySelector(".mt-credits"); if (old) old.replaceWith(creditLine(keep));
    };
    const fig = (q) => { const img = el("img", { src: q.x.url, alt: q.p, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
      img.addEventListener("error", () => { img.parentElement && img.parentElement.remove(); lay(); }, { once: true });
      return el("span", { class: "mt-ph" }, img); };
    // Credits sit together in one quiet line along the bottom edge, clear of the title over the top.
    slot.replaceChildren(el("span", { class: "montage m-" + use.length }, ...use.map(fig)), creditLine(use));
    slot.classList.remove("ph-empty");
    return true;
  }
  const DISCOVER_SCENES = ["Bernina Express", "Flåm Railway", "Glacier Express"];
  const HOLD_SCENES = ["Glacier Express", "Flåm Railway", "Bernina Express"];
  // A trip already taken, added from Look back (his ask 15 Dec 10:37: Greenport, Stockholm and Copenhagen, Chicago and
  // Madison): a title and its dates, in the past. Nothing else is asked; the trip opens like any other.
  function pastTripForm() {
    const f = el("form", { class: "stack past-add", autocomplete: "off" },
      el("label", { class: "field" }, "Where", el("input", { name: "title", maxlength: "120", required: "", placeholder: "e.g. Stockholm → Copenhagen" })),
      el("label", { class: "field" }, "Each place: city, state or province, country", el("textarea", { name: "stops", rows: "2", maxlength: "600", placeholder: "Greenport, New York, US" })),
      el("div", { class: "row" }, el("label", { class: "field" }, "From", el("input", { type: "date", name: "from", required: "" })), el("label", { class: "field" }, "To", el("input", { type: "date", name: "to", required: "" }))),
      el("button", { type: "submit" }, "Add to past trips"));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = f.elements.namedItem("title").value.replace(/\s+/g, " ").trim(), from = f.elements.namedItem("from").value, to = f.elements.namedItem("to").value;
      if (!title || !from || !to) return flash("Add where, and both dates.", "bad");
      if (to < from) return flash("The trip ends before it starts.", "bad");
      if (dayOf(to) >= todayUTC()) return flash("That trip hasn't finished yet: start it with New trip instead.", "bad");
      const nk = neverKept(title); if (nk) return flash("Not saved: this looks like " + nk + ", which the pilot never keeps.", "bad");
      const lines = f.elements.namedItem("stops").value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12);
      const stops = (lines.length ? lines : title.split(/\s*(?:→|->)\s*/)).map((x) => parseStop(x)).filter((x) => x.name);
      const r = await sb.from("trips").insert({ title, date_from: from, date_to: to });
      if (r.error) return flash(explain(r.error), "bad");
      await loadTrips();
      // The places pinned down in the trip's brief (15 Dec 23:29), so the card's photo is of the right one.
      const made = trips.find((t) => t.owner === user.id && t.title === title && t.date_from === from);
      if (made && stops.length) {
        const b = await sb.from("trip_items").insert({ trip_id: made.id, kind: "brief", payload: { v: 1, places: stops.map((x) => x.name), stops } });
        if (!b.error) await loadTrips();
      }
      flash(title + " added to your past trips." + (stops.some((x) => !pinnedDown(x)) ? " Open it to add the state or country of " + stops.filter((x) => !pinnedDown(x)).map((x) => x.name).join(", ") + "." : ""), "ok");
    });
    return addMore("Add a past trip", f, "pasttrip", false);
  }
  function paintHome() {
    const box = $("#trip-list"); if (!box) return;
    const hd = $("#home-date"); if (hd) hd.textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    const now = todayUTC();
    const up = trips.filter((t) => t.date_from && (dayOf(t.date_to || t.date_from) >= now)).sort((a, b) => dayOf(a.date_from) - dayOf(b.date_from));
    const ideas = trips.filter((t) => !t.date_from);
    const past = trips.filter((t) => t.date_from && dayOf(t.date_to || t.date_from) < now).sort((a, b) => dayOf(b.date_from) - dayOf(a.date_from));
    const parts = [];
    if (up.length) {
      const row = el("ul", { class: "home-up" + (up.length > 1 ? " many" : ""), "aria-label": "Up next" });
      up.forEach((t, i) => {
        const days = Math.round((dayOf(t.date_from) - now) / DAY);
        const when = days > 1 ? "in " + days + " days" : days === 1 ? "tomorrow" : days === 0 ? "today" : "under way";
        // One full-bleed photo in its own colours, the trip's name and dates over a fade at its foot in the trip's colour
        // (his reference screenshot 15 Dec 22:16); when it is as a chip at the top.
        row.append(el("li", {}, el("button", { type: "button", class: "link hero-card hero-full", onclick: () => openTrip(t.id) },
          placePhoto(t, "hero-photo", false, true, 1),
          el("span", { class: "hero-top" }, el("span", { class: "hero-eyebrow" }, (i ? "Then" : "Up next") + " · " + when)),
          el("span", { class: "hero-foot" }, el("span", { class: "hero-lines" }, el("span", { class: "hero-title" }, t.title), el("span", { class: "hero-meta" }, tripMeta(t)), el("span", { class: "hero-status" }, planLine(t))), el("span", { class: "hero-open", "aria-hidden": "true" }, "Open")))));
      });
      parts.push(el("section", { class: "home-sec" }, el("h3", { class: "home-h" }, "Upcoming"), row));
    }
    // One blue card always (his screenshot 14 Dec 21:08): a trip still without dates is its own idea card; with none,
    // AB3's discovery card starts the "help me find somewhere" chat with Mercury.
    for (const t of ideas) parts.push(el("section", { class: "home-sec" }, el("button", { type: "button", class: "link idea-card", onclick: () => openTrip(t.id) },
      el("span", { class: "idea-top" }, el("span", { class: "idea-eyebrow" }, "Idea · no dates yet"), el("span", { class: "idea-title" }, t.title)),
      el("span", { class: "idea-foot" }, el("span", { class: "idea-meta" }, tripMeta(t) || "With Mercury", planLine(t) ? " · " : "", planLine(t)), el("span", { class: "idea-open", "aria-hidden": "true" }, "Explore")))));
    // Ideas and "help me find somewhere" live on Explore now (his pick 17 Dec 17:21); with nothing coming up, a way there.
    if (!up.length && !ideas.length) parts.push(el("section", { class: "home-sec" }, el("h3", { class: "home-h" }, "Upcoming"),
      el("p", { class: "coll-empty muted" }, "Nothing coming up yet. ", el("button", { type: "button", class: "link", onclick: () => { const x = $(".tabs [data-tab=explore]"); if (x) x.click(); } }, "Find somewhere on Explore"), " or start one with New trip.")));
    const tileOf = (t, eyebrow) => el("li", {}, el("button", { type: "button", class: "link trip-tile", onclick: () => openTrip(t.id) },
      placePhoto(t, "tile-photo"),
      el("span", { class: "tile-body" }, el("span", { class: "tile-eyebrow" }, eyebrow), el("span", { class: "tile-title" }, t.title), el("span", { class: "tile-meta" }, planLine(t) || "Trip notes"))));
    const coll = (eyebrow, title, list, empty) => el("section", { class: "home-sec home-coll" }, el("div", { class: "coll-head" }, el("p", { class: "coll-eyebrow" }, eyebrow), el("h3", {}, title)),
      list.length ? el("ul", { class: "tile-row", "aria-label": title }, ...list) : el("p", { class: "coll-empty muted" }, empty));
    // Past trips always have their place, even before there are any (his screenshot 21:08: the section was missing).
    // Where you've been (his pick 17 Dec 17:21, Trips A): past trips as a quiet list under the upcoming ones, newest
    // first: a small photo, the trip, its month and nights.
    const nights = (t) => t.date_to ? Math.round((dayOf(t.date_to) - dayOf(t.date_from)) / DAY) : 0;
    const rowOf = (t) => el("li", {}, el("button", { type: "button", class: "link past-row", onclick: () => openTrip(t.id) },
      placePhoto(t, "past-photo", false),
      el("span", { class: "past-body" }, el("span", { class: "past-title" }, t.title),
        el("span", { class: "past-meta" }, [new Date(dayOf(t.date_from)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }), nights(t) ? nights(t) + (nights(t) === 1 ? " night" : " nights") : ""].filter(Boolean).join(" · "))),
      el("span", { class: "past-go", "aria-hidden": "true" }, "›")));
    const pastSec = el("section", { class: "home-sec home-coll home-past" }, el("div", { class: "coll-head" }, el("h3", {}, "Where you've been")),
      past.length ? el("ul", { class: "past-list", "aria-label": "Where you've been" }, ...past.map(rowOf)) : el("p", { class: "coll-empty muted" }, "Trips you've finished come here, with their notes and photos. Add ones you took before the pilot below."));
    void tileOf; void coll;
    pastSec.append(pastTripForm());
    parts.push(pastSec);
    // Your trips on the map (his ask 29 Dec 06:21): Explore's map with Your trips on; nothing new is sent (notice v12).
    if (exploreMapOn() && trips.some((t) => t.date_from && dayOf(t.date_to || t.date_from) >= todayUTC()))
      parts.unshift(el("button", { type: "button", class: "trips-map-go", id: "trips-map-go", onclick: () => { const t = $(".tabs [data-tab=explore]"); if (t) t.click(); exploreWay("where"); exFilter = exWhereFilter = "trips"; paintExploreMap(); } },
        el("span", { class: "tmg-stop", "aria-hidden": "true" }), el("span", {}, el("strong", {}, "Your trips on the map"), el("small", {}, "Where you're headed, on Explore's map"))));
    box.replaceChildren(...parts);
    if (!trips.length) box.append(el("p", { class: "empty muted" }, CFG.STEWARD_LIVE === true ? "No trips yet. Tell Mercury about one below." : "No trips yet. Add your first below: a title is enough to start, and dates help the planner."));
  }
  // Explore (his pick 17 Dec 17:21, from the mockups): "Where to?", ideas for the month, and Mercury's help finding
  // somewhere. Each starts a trip with Mercury on Trips, as New trip does: nothing is sent until he taps Start.
  function exploreStart(text, door) {
    const t = $(".tabs [data-tab=trips]"); if (t) t.click();
    if (current) { const back = $("#trip-back"); if (back) back.click(); }
    if (!$("#trip-start").hidden) {
      openStart(!door);
      const box = $("#start-text"); if (box && text) box.value = text;
      if (door) { const d = document.querySelector('[data-door="' + door + '"]'); if (d) d.click(); }
      return;
    }
    const f = $("#trip-new"); const x = f && f.querySelector("input[name=title]");
    if (x) { if (text) x.value = text.slice(0, 120); f.scrollIntoView({ behavior: "smooth", block: "start" }); setTimeout(() => x.focus(), 300); }
  }
  // Explore (his note 18 Dec 06:48): Mercury's box up top, as on Team and You, then one line through four stations: ideas
  // for the month, help finding somewhere, budget, and an event. Every tap starts a trip with Mercury on Trips; nothing is
  // sent until he taps Start.
  {
    const host = $("#explore-ask");
    if (host) {
      const input = el("input", { type: "text", class: "dc-in", id: "explore-where", maxlength: "200", autocomplete: "off", placeholder: "Lisbon in spring, by train…", "aria-label": "Where to? Ask an agent" });
      const send = el("button", { type: "submit", class: "dc-send", "aria-label": "Ask an agent" }, "↑");
      const info = el("button", { type: "button", class: "dc-info", "aria-expanded": "false", "aria-label": "How this works" }, "i");
      const form = el("form", { class: "dc-form", id: "explore-search", autocomplete: "off", role: "search" }, input, info, send);
      const chips = el("div", { class: "dc-chips" }, ...["Lisbon in spring, by train", "A long weekend within 4 hours of home", "Somewhere quiet by the sea"].map((c) => { const b = el("button", { type: "button", class: "dc-chip" }, c); b.addEventListener("click", () => { input.value = c; input.focus(); }); return b; }));
      const help = el("div", { class: "dc-help", hidden: "" }, ...[
        ["What happens", "Your words open a new trip on Trips, already typed in for your agents. Nothing is sent until you tap Start."],
        ["What every agent keeps to", "Trains first, no flights under 1,000 km where there's a surface option, and the day's carbon limit. Your preferences decide what's suggested first."],
        ["Not sure where?", "Use Help me find somewhere below: an agent suggests places by season, budget and feel."]].map(([h, t]) => el("div", { class: "dc-h" }, el("strong", {}, h), el("p", {}, t))));
      const box = el("div", { class: "dc-box ex-box" }, form, chips, help);
      info.addEventListener("click", () => { help.hidden = !help.hidden; info.setAttribute("aria-expanded", String(!help.hidden)); });
      form.addEventListener("submit", (e) => { e.preventDefault(); const v = input.value.replace(/\s+/g, " ").trim(); if (!v) return input.focus();
        const nk = neverKept(v); if (nk) return flash("Not used: this looks like " + nk + ", which the pilot never keeps.", "bad");
        input.value = ""; exploreStart(v); });
      host.append(box); dockOnScroll(host, box);
    }
  }
  // About, in the app: the story from about.html (one source), its own styles scoped to the panel (about-app.css).
  let aboutLoaded = null;
  function loadAbout() {
    const host = $("#about-host"); if (!host || aboutLoaded) return aboutLoaded;
    aboutLoaded = fetch("about.html", { cache: "no-cache" }).then((r) => r.ok ? r.text() : Promise.reject(r.status)).then((html) => {
      const doc = new DOMParser().parseFromString(html, "text/html"), main = doc.querySelector(".ab main");
      if (!main) throw "no story";
      for (const x of main.querySelectorAll("script, a[href='index.html']")) x.remove();
      host.replaceChildren(document.importNode(main, true));
    }).catch(() => { aboutLoaded = null; host.replaceChildren(el("p", { class: "muted ab-fail" }, "The story didn't load. ", el("a", { href: "about.html" }, "Open it on its own page"), ".")); });
    return aboutLoaded;
  }
  const station = (cls, kicker, title, ...kids) => el("section", { class: "fd-sec " + cls }, el("span", { class: "fd-stop", "aria-hidden": "true" }), el("p", { class: "fd-kicker" }, kicker), el("h3", {}, title), ...kids);
  const stopRow = (title, sub, go) => el("li", {}, el("button", { type: "button", class: "ex-stop", onclick: go }, el("span", { class: "ex-stop-t" }, el("strong", {}, title), sub ? el("span", {}, sub) : null), el("span", { class: "ex-stop-go", "aria-hidden": "true" }, "›")));
  // Explore's map, Airbnb-style (his note 21 Dec 20:29 and board 17, after his phone test of mockup 14): the map
  // first, zoomed to his region; a search pill that opens Mercury's box; filter chips; a pill per place showing its time
  // by train, the tapped one in black; cards under the map that move with the pins. Places come from the kept list
  // (railfrom.js) or an agent's answer; his trips and saved places show only under their chips, so far-off trips no
  // longer pull the map out to the whole world. Apple is told only city names, so it's on from notice v12.
  const exploreMapOn = () => !!CFG.MAPKIT_TOKEN && noticeAtLeast(12);
  const toTrip = (id) => { const t = $(".tabs [data-tab=trips]"); if (t) t.click(); openTrip(id); };
  let exMapFrame = null, exItems = [], exMapTimer = 0, exFilter = "", exSel = "", exWhereFilter = "";
  let exTrains = [], exTrainsBusy = false, exTrainsFrom = "";
  const hm = (m) => Math.floor(m / 60) ? Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : "") : m + " min";
  const railDay = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const railKey = (c) => { const k = String(c || "").toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim().replace(/ (ny|new york|usa|us)$/, "").replace(/ city$/, "");
    return k === "nyc" || k === "manhattan" ? "new york" : k; };
  const darkNow = () => document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const EX_CHIPS = [["u2", "Under 2 h"], ["u4", "2–4 h"], ["trips", "Your trips"], ["saved", "Saved"]];
  // The kept list (his pick 21 Dec 19:52, option C): New York for now. Shown at once, before any ask.
  function keptTrains() {
    if (exTrainsFrom === "agent") return;
    const kept = (window.RAIL_FROM || {})[railKey(homeCity)];
    if (!kept) { if (exTrainsFrom === "kept") { exTrains = []; exTrainsFrom = ""; } return; }
    exTrains = kept.places.map((p) => ({ ...p, operator: p.operator || kept.operator, checked: kept.checked, host: (() => { try { return new URL(p.page).hostname.replace(/^www\./, ""); } catch (_) { return ""; } })(), kept: true }));
    exTrainsFrom = "kept";
  }
  // A trip's places for the map: its brief's stops only (his screenshot 21 Dec: a title like "Snow …" was being
  // searched as a city when a trip had no stops).
  const briefCities = (t) => { const bp = (t && briefs[t.id] || {}).payload || {};
    return (Array.isArray(bp.stops) && bp.stops.length || Array.isArray(bp.places) && bp.places.length) ? [...new Set(stopsOf(bp).map((x) => String(x.name || "").trim()).filter(Boolean))] : []; };
  function paintExploreMap() { clearTimeout(exMapTimer); exMapTimer = setTimeout(paintExploreMapNow, 120); }
  try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (exMapFrame) paintExploreMap(); }); } catch (_) { /* old browsers */ }
  async function paintExploreMapNow() {
    const wrap = $("#explore-mapfirst"), host = $("#explore-map"), hero = $(".ex-hero"); if (!wrap || !host) return;
    if (!exploreMapOn() || !user) { wrap.hidden = true; if (hero) hero.classList.remove("has-map"); return; }
    keptTrains();
    const items = [], seen = new Set();
    const add = (it) => { const k = it.name.toLowerCase(); if (!it.name || seen.has(k) || (homeCity && railKey(it.name) === railKey(homeCity))) return; seen.add(k); items.push(it); };
    if (exFilter === "trips") {
      const now = todayUTC();
      for (const t of trips.filter((x) => x.date_from && dayOf(x.date_to || x.date_from) >= now).sort((a, b) => dayOf(a.date_from) - dayOf(b.date_from)))
        for (const c of briefCities(t)) add({ id: "t" + items.length, name: c, kind: "trip", label: c, title: c, sub: t.title, go: () => toTrip(t.id), act: "Open trip" });
    } else if (exFilter === "saved") {
      const { data: saved } = await sb.from("places").select("city, name, status");
      const by = {}; for (const p of (saved || []).filter((x) => x.status !== "skip" && x.city)) (by[p.city] = by[p.city] || []).push(p.name);
      for (const [c, names] of Object.entries(by)) add({ id: "s" + items.length, name: c, kind: "saved", label: c, title: c, sub: names.length + (names.length === 1 ? " saved place" : " saved places"), go: () => exploreStart("A trip to " + c), act: "Plan a trip" });
    } else {
      for (const p of exTrains.filter((x) => exFilter === "u2" ? x.minutes <= 120 : exFilter === "u4" ? x.minutes > 120 && x.minutes <= 240 : true))
        add({ id: "r" + p.city, name: p.city + (p.region ? ", " + p.region : ""), kind: "train", label: hm(p.minutes), title: p.city, at: p.at || "", p,
          sub: (p.kept ? "about " : "") + hm(p.minutes) + " by train", go: () => exploreStart("A trip to " + p.city + " by train from " + homeCity), act: "Plan a trip" });
    }
    exItems = items.slice(0, 22); if (!exItems.some((x) => x.id === exSel)) exSel = "";
    wrap.hidden = false; if (hero) hero.classList.add("has-map");
    exFit();
    if (!exMapFrame) buildExploreMap(host);
    if (kwOn()) askLoc();
    exMapFrame._msg = { type: "explore", ...(kwOn() && myLoc() ? { here: myLoc() } : {}), home: homeCity || "", dark: darkNow(), ...exPad(), ...(exKeep ? { keep: true } : {}), stops: exItems.map(({ id, name, kind, label, title, at, p }) => ({ id, name, kind, label, title, at: at || "", minutes: p ? p.minutes : 0 })) };
    exKeep = false;
    if (exMapFrame.contentWindow) exMapFrame.contentWindow.postMessage(exMapFrame._msg, location.origin);
    for (const b of $$("#explore-mapfirst .ex-chip, #ex-sheet .ex-chip")) b.setAttribute("aria-pressed", String(b.dataset.f === exFilter));
    const hint = kwOn() ? "From " + (myLoc() ? "where you are" : homeCity || "home") + ", trains first" : homeCity ? "By train from " + homeCity + " · any week" : "Add your home city on You";
    for (const n of $$(".ex-search small, #ex-sheet .ex-hint")) n.textContent = hint;
    exCount();
    paintExploreCards();
  }
  // The map fills the screen between the page's header and the floating tab bar, and the cards sit just above the bar
  // (his recording 21 Dec 21:01: the cards were behind it).
  function exFit() {
    const hd = $(".sign"), tabs = $("nav.tabs"), r = document.documentElement.style;
    const tr = tabs ? tabs.getBoundingClientRect() : null;
    const top = Math.round(Math.max(hd ? hd.getBoundingClientRect().height : 0, tr && tr.height && tr.top < innerHeight / 2 ? tr.bottom : 0));
    // The floating bar on a phone; the tab row elsewhere (30 Dec: measuring the top row on a phone gave the 160 px cap).
    const bb = $(".bottom-bar"), bbr = bb && getComputedStyle(bb).display !== "none" ? bb.getBoundingClientRect() : null;
    const bar = bbr && bbr.height ? Math.max(0, Math.round(innerHeight - bbr.top + 8)) : tabs ? Math.max(0, Math.round(innerHeight - tabs.getBoundingClientRect().top)) : 0;
    r.setProperty("--ex-top", top + "px"); r.setProperty("--ex-bar", Math.min(bar, 160) + "px");
  }
  addEventListener("resize", () => { if (exMapFrame) { exFit(); if (exSheet) exSize(exSheet.dataset.size); } });
  function buildExploreMap(host) {
    exMapFrame = el("iframe", { class: "ex-map-frame", title: "Map: places by train from home", src: MAP_SRC, referrerpolicy: "no-referrer" });
    const search = el("button", { type: "button", class: "ex-search" },
      el("span", { class: "ex-search-i", "aria-hidden": "true" }, "⌕"), el("span", { class: "ex-search-t" }, el("strong", {}, "Where to?"), el("small", {}, "")));
    search.addEventListener("click", () => { const i = $("#explore-where"); if (i) { i.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => i.focus(), 250); } });
    // I know where (his ask 29 Dec 11:14; notice v18): the pill is the box; type a place and the map draws the way there.
    let destForm = null;
    if (kwOn()) {
      const inp = el("input", { type: "search", id: "ex-dest", maxlength: "80", autocomplete: "off", enterkeyhint: "go", placeholder: "Where do you want to go?", "aria-label": "Where do you want to go? A city, a region or a station" });
      inp.addEventListener("focus", () => { if (exSheet && exSheet.dataset.size === "small") exSize("open"); });
      const clr = el("button", { type: "button", class: "ex-dest-x", "aria-label": "Clear", hidden: "" }, "×");
      destForm = el("form", { class: "ex-search ex-dest", role: "search" }, el("span", { class: "ex-search-i", "aria-hidden": "true" }, "⌕"),
        el("span", { class: "ex-search-t" }, inp, el("small", {}, "Type a place: the map shows the way there, trains first")), clr);
      destForm.addEventListener("submit", (e) => { e.preventDefault(); kwGo(inp.value); inp.blur(); clr.hidden = !inp.value; });
      clr.addEventListener("click", () => { inp.value = ""; clr.hidden = true; exDest = null; paintExploreMap(); if (exMapFrame && exMapFrame.contentWindow) exMapFrame.contentWindow.postMessage(exMapFrame._msg, location.origin); });
    }
    const chips = el("div", { class: "ex-chips", role: "group", "aria-label": "Show" }, ...EX_CHIPS.map(([f, t]) => {
      const b = el("button", { type: "button", class: "ex-chip", "data-f": f, "aria-pressed": "false" }, t);
      b.addEventListener("click", () => { exFilter = exFilter === f ? "" : f; paintExploreMap(); }); return b; }));
    const note = el("p", { class: "ex-map-note", "aria-live": "polite" }, "");
    host.replaceChildren(exMapFrame, note);
    buildExSheet(destForm || search, chips);
    window.addEventListener("message", (e) => {
      if (!exMapFrame || e.origin !== location.origin || e.source !== exMapFrame.contentWindow) return;
      const d = e.data || {};
      if (d.type === "map-hello") exMapFrame.contentWindow.postMessage(exMapFrame._msg, location.origin);
      if (d.type === "pick") { selectExplore(d.id, false); if (exSheet && exSheet.dataset.size === "small") exSize("open"); }
      if (d.type === "map-move" && exSheet && exSheet.dataset.size !== "small") exSize("small");
      if (d.type === "explore-shown") note.textContent = d.home ? "" : "Add your home city on You to centre the map on home.";
      if (d.type === "map-failed") note.textContent = "Apple's map didn't load just now.";
      if (d.type === "dest-found" && exDest && d.name === exDest.name) { exDest.at = d.at; exDest.from = d.from || null; exDest.state = "found"; paintExploreCards(); askRoute(exDest); }
      if (d.type === "dest-missing" && exDest && d.name === exDest.name) { exDest.state = "missing"; paintExploreCards(); }
    });
  }
  // ---- Explore as a map with a sheet (his ask 30 Dec 15:34; boards 30-32) ----
  // The map stays put behind the page. The search, the chips, the cards and each way's own content live in a sheet just
  // above the tab bar, in thumb reach, as Apple's and Google's maps do. Moving the map shrinks the sheet to one line; a tap
  // or a drag up opens it again, and dragged all the way up it shows the list. The three ways are the sheet's pages: a
  // swipe slides the sheet, never the map, so the map only changes its pins (his recording 30 Dec: it went blank and
  // re-zoomed on every swipe).
  const EX_WAYS = ["surprise", "where", "around"], EX_WAY_NAME = { surprise: "Surprise me", where: "I know where", around: "Build around" };
  let exSheet = null, exKeep = false;
  const exWide = () => matchMedia("(min-width:721px)").matches;
  const cssPx = (k, d) => parseInt(document.documentElement.style.getPropertyValue(k)) || d;
  function exSheetPx(s) {
    const avail = innerHeight - cssPx("--ex-top", 60) - (exWide() ? 32 : cssPx("--ex-bar", 90));
    if (s === "small") return 86;
    if (s === "tall") return Math.max(300, avail - (exWide() ? 0 : 56));
    return Math.round(Math.min(exWide() ? 460 : 360, Math.max(250, avail * .6)));
  }
  // The map keeps its pins clear of the sheet: below it on a phone, to its right on a wide screen.
  function exPad() {
    if (!exSheet) return { bottom: cssPx("--ex-bar", 110) + 210 };
    return exWide() ? { bottom: 40, left: 440 } : { bottom: Math.min(420, cssPx("--ex-bar", 90) + exSheetPx(exSheet.dataset.size === "small" ? "small" : "open") + 16) };
  }
  function exSize(s) {
    if (!exSheet) return;
    exSheet.dataset.size = s; exSheet.style.setProperty("--sh", exSheetPx(s) + "px");
    const g = exSheet.querySelector(".ex-grab"); if (g) { g.setAttribute("aria-expanded", String(s !== "small")); g.setAttribute("aria-label", s === "small" ? "Open the list" : s === "tall" ? "Show less" : "Show more"); }
    if (s === "tall" && (exSheet.dataset.way || "where") === "where") paintTrains();
  }
  function exCount() {
    const c = exSheet && exSheet.querySelector(".ex-count"); if (!c) return;
    const n = exItems.length;
    c.textContent = !n ? "" : n + (exFilter === "trips" ? (n === 1 ? " trip place" : " trip places") : exFilter === "saved" ? " saved" : " by train") + " ↑";
  }
  function buildExSheet(search, chips) {
    const pn = $("[data-panel=explore]"); if (!pn || exSheet) return;
    const grab = el("button", { type: "button", class: "ex-grab", "aria-expanded": "true", "aria-controls": "ex-sheet" }, el("span", { "aria-hidden": "true" }));
    const head = el("div", { class: "ex-sheet-head" },
      el("span", { class: "ex-wayname" }, EX_WAY_NAME[pn.dataset.way || "where"]),
      el("span", { class: "ex-dots", "aria-hidden": "true" }, ...EX_WAYS.map((w) => el("i", { "data-way": w, class: w === (pn.dataset.way || "where") ? "on" : "" }))),
      el("span", { class: "ex-swipe", "aria-hidden": "true" }, "swipe ‹ ›"));
    if (search.classList.contains("ex-dest")) search.append(el("span", { class: "ex-count", "aria-hidden": "true" }));
    const pages = Object.fromEntries(EX_WAYS.map((w) => [w, el("div", { class: "ex-page", "data-way": w })]));
    pages.where.append(search, el("p", { class: "ex-hint" }), chips, $("#explore-cards"), $("#ex-where"));
    pages.surprise.append($("#ex-surprise")); pages.around.append($("#ex-around"));
    const body = el("div", { class: "ex-pages" }, ...EX_WAYS.map((w) => pages[w]));
    exSheet = el("section", { class: "ex-sheet", id: "ex-sheet", "aria-label": "Explore", "data-size": "open", "data-way": pn.dataset.way || "where" }, grab, $("#explore-ways"), head, body);
    pn.append(exSheet); pn.classList.add("ex-sheet-on");
    for (const p of exSheet.querySelectorAll(".ex-page")) p.hidden = p.dataset.way !== exSheet.dataset.way;
    exSize("open");
    grab.addEventListener("click", () => { if (grab._dragged) { grab._dragged = false; return; } const s = exSheet.dataset.size; exSize(s === "small" ? "open" : s === "open" ? "tall" : "open"); });
    head.addEventListener("click", () => { if (exSheet.dataset.size === "small") exSize("open"); });
    // One gesture on the sheet: sideways it pages between the ways (and past the last one, on to the next tab, as the bar
    // does); up and down on the handle or the title it resizes the sheet. Rows that scroll sideways (the chips, the cards)
    // keep their own scroll.
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sideScroll = (n) => { for (let x = n; x && x !== exSheet; x = x.parentElement) { const st = getComputedStyle(x); if (/(auto|scroll)/.test(st.overflowX) && x.scrollWidth > x.clientWidth + 2) return true; } return false; };
    let g = null;
    exSheet.addEventListener("touchstart", (e) => {
      const t = e.touches[0], tg = e.target;
      g = e.touches.length !== 1 || tg.closest("input, textarea, select") ? null : { x0: t.clientX, y0: t.clientY, t0: performance.now(), lock: null, dx: 0, dy: 0, h0: exSheetPx(exSheet.dataset.size),
        handle: !!tg.closest(".ex-grab, .ex-sheet-head") || exSheet.dataset.size === "small", side: sideScroll(tg) };
    }, { passive: true });
    // Back to where the sheet was: only its own way's page shown, nothing slid.
    const settle = () => { const w = exSheet.dataset.way;
      for (const p of exSheet.querySelectorAll(".ex-page")) { p.hidden = p.dataset.way !== w; p.style.transform = ""; p.style.transition = ""; }
      for (const k of EX_WAYS) { const x = $("#ex-" + k); if (x) x.hidden = k !== w; } };
    const pageOf = (w) => exSheet.querySelector(".ex-page[data-way=" + w + "]");
    const place = (dx, ms) => { const w = exSheet.dataset.way, i = EX_WAYS.indexOf(w), W = exSheet.clientWidth;
      for (const [k, d] of [[EX_WAYS[i - 1], -1], [w, 0], [EX_WAYS[i + 1], 1]]) { const p = k && pageOf(k); if (!p) continue;
        if (d) { p.hidden = false; const sec = $("#ex-" + k); if (sec) sec.hidden = false; }
        p.style.transition = ms ? "transform " + ms + "ms cubic-bezier(.2,.8,.2,1)" : "none"; p.style.transform = "translate3d(" + (d * W + dx) + "px,0,0)"; } };
    exSheet.addEventListener("touchmove", (e) => {
      if (!g) return; const t = e.touches[0]; g.dx = t.clientX - g.x0; g.dy = t.clientY - g.y0;
      if (!g.lock) { if (Math.abs(g.dx) < 10 && Math.abs(g.dy) < 10) return;
        g.lock = Math.abs(g.dx) > Math.abs(g.dy) * 1.2 ? (g.side ? "none" : "x") : g.handle ? "y" : "none"; }
      if (g.lock === "x") { const i = EX_WAYS.indexOf(exSheet.dataset.way), end = (g.dx > 0 && i === 0) || (g.dx < 0 && i === EX_WAYS.length - 1); if (!reduce) place(end ? g.dx * .3 : g.dx, 0); }
      if (g.lock === "y") { exSheet.classList.add("dragging"); exSheet.style.setProperty("--sh", Math.max(60, Math.min(exSheetPx("tall"), g.h0 - g.dy)) + "px"); }
    }, { passive: true });
    const end = () => {
      if (!g) return; const s = g; g = null;
      if (s.lock === "y") { exSheet.classList.remove("dragging"); grab._dragged = true; setTimeout(() => { grab._dragged = false; }, 400);
        const h = s.h0 - s.dy, v = s.dy / Math.max(1, performance.now() - s.t0);
        const sizes = ["small", "open", "tall"].map((k) => [k, exSheetPx(k)]);
        let pick = sizes.reduce((a, b) => Math.abs(b[1] - h) < Math.abs(a[1] - h) ? b : a)[0];
        // A flick that wouldn't reach the next size on its own still moves one step.
        if (Math.abs(v) > .6 && pick === exSheet.dataset.size) { const i = ["small", "open", "tall"].indexOf(pick); pick = ["small", "open", "tall"][Math.max(0, Math.min(2, i + (v < 0 ? 1 : -1)))]; }
        exSize(pick); return; }
      if (s.lock !== "x") return;
      const w = exSheet.dataset.way, i = EX_WAYS.indexOf(w), dir = s.dx < 0 ? 1 : -1, W = exSheet.clientWidth || 360;
      const v = Math.abs(s.dx) / Math.max(1, performance.now() - s.t0);
      const commit = Math.abs(s.dx) > W * .22 || (v > .45 && Math.abs(s.dx) > 30);
      const nx = EX_WAYS[i + dir];
      if (!commit) { place(0, reduce ? 0 : 200); setTimeout(settle, reduce ? 0 : 210); return; }
      if (!nx) { place(0, reduce ? 0 : 200); setTimeout(() => { settle(); if (window.__lineStep) window.__lineStep(dir); }, reduce ? 0 : 160); return; }
      if (reduce) { exploreWay(nx); return; }
      place(-dir * W, 220); setTimeout(() => exploreWay(nx), 230);
    };
    exSheet.addEventListener("touchend", end, { passive: true });
    exSheet.addEventListener("touchcancel", () => { if (g && g.lock === "x") { place(0, 0); settle(); } g = null; exSheet.classList.remove("dragging"); exSize(exSheet.dataset.size); }, { passive: true });
  }
  // ---- I know where (his ask 29 Dec 11:14, boards 27-29; notice v18) ----
  const kwOn = () => exploreMapOn() && noticeAtLeast(18);
  let exDest = null;
  // Where he is: asked once by the browser, rounded to about 1 km and kept on this phone only; never sent to the store or
  // to Anthropic. Without it the map starts from his home city.
  // Six hours, as notice v18 says: an older reading is deleted, not only ignored (the docs check of 29 Dec found it kept).
  function myLoc() { try { const v = JSON.parse(localStorage.getItem("sd-loc") || "null"); if (v && Array.isArray(v.at) && Date.now() - v.t < 6 * 3600e3) return v.at;
    if (v) { localStorage.removeItem("sd-loc"); localStorage.removeItem("sd-loc-asked"); } return null; } catch (e) { return null; } }
  function askLoc() {
    let asked = false; try { asked = !!localStorage.getItem("sd-loc-asked"); } catch (e) { /* no storage */ }
    if (asked || myLoc() || !navigator.geolocation) return;
    try { localStorage.setItem("sd-loc-asked", "1"); } catch (e) { /* no storage */ }
    navigator.geolocation.getCurrentPosition((p) => {
      const at = [Math.round(p.coords.latitude * 100) / 100, Math.round(p.coords.longitude * 100) / 100];
      try { localStorage.setItem("sd-loc", JSON.stringify({ at, t: Date.now() })); } catch (e) { /* no storage */ }
      paintExploreMap();
    }, () => { /* declined: home city */ }, { maximumAge: 3600e3, timeout: 10000 });
  }
  function kwGo(raw) {
    const name = String(raw || "").replace(/\s+/g, " ").trim();
    if (!/^[\p{L} .,'’()-]{2,80}$/u.test(name)) { flash("Type a city, region or station.", "bad"); return; }
    exDest = { name, state: "finding" }; paintExploreCards();
    if (exMapFrame && exMapFrame.contentWindow) exMapFrame.contentWindow.postMessage({ type: "dest", name, ...(myLoc() ? { here: myLoc() } : {}), home: homeCity || "",
      ...exPad() }, location.origin);
    exSize("open");
  }
  const kmBetween = (a, b) => { const R = 6371, r = (x) => x * Math.PI / 180, dl = r(b[0] - a[0]), dn = r(b[1] - a[1]);
    const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  // The project's factors (source-registry Part 2): rail 0.033 kg CO2 per passenger-km; air 0.10 x RFI 1.7.
  const CO2 = { rail: 0.033, air: 0.10 * 1.7 };
  async function askRoute(d) {
    if (CFG.STEWARD_LIVE !== true || d.route || d.asking) return; d.asking = true;
    try {
      const { data, error } = await sb.functions.invoke("steward-chat", { body: { scope: "trains", to: d.name } });
      d.route = !error && data && data.route ? data.route : { found: false, why: "couldn't look it up just now" };
    } catch (e) { d.route = { found: false, why: "couldn't look it up just now" }; }
    d.asking = false; if (exDest === d) paintExploreCards();
  }
  function routeCard() {
    const d = exDest, from = d.from ? "from " + (myLoc() ? "where you are" : homeCity || "home") : "";
    const kids = [el("span", { class: "binder-kind" }, "I know where"), el("strong", {}, d.name)];
    if (d.state === "finding") kids.push(el("span", {}, "Finding it on the map…"));
    else if (d.state === "missing") kids.push(el("span", {}, "Apple's map didn't find that. Try the city's name, or add its region."));
    else {
      const km = d.from ? kmBetween(d.from, d.at) : null;
      const r = d.route;
      kids.push(el("div", { class: "kw-modes" },
        el("div", { class: "kw-mode kw-train" }, el("b", {}, "Train"), el("span", {}, !r ? (CFG.STEWARD_LIVE === true ? "Looking up the train…" : "Ask your travel agent for the train") : r.found ? hm(r.minutes) + (r.train ? " · " + r.train : "") + (r.changes ? " · " + r.changes + (r.changes === 1 ? " change" : " changes") : "") : "No train time on an operator's site" + (r.why ? " (" + r.why + ")" : "")),
          km ? el("small", {}, "about " + Math.round(km * CO2.rail) + " kg CO₂e") : ""),
        km != null && km < 1000 ? el("div", { class: "kw-mode kw-air" }, el("b", {}, "No flight"), el("span", {}, "Under 1,000 km: a train or coach, not a flight"))
          : el("div", { class: "kw-mode kw-air" }, el("b", {}, "Flight"), el("span", {}, "allowed over 1,000 km"), km ? el("small", {}, "about " + Math.round(km * CO2.air) + " kg CO₂e") : "")));
      kids.push(el("small", { class: "kw-note" }, (km ? "About " + Math.round(km).toLocaleString("en-US") + " km in a straight line " + from + "; carbon per person from the project's factors (air with a 1.7 uplift), a rough guide. " : "") +
        (r && r.found ? "Train time from " + r.host + ", read today: a lead to check before you book." : "")));
    }
    const go = el("button", { type: "button", class: "kw-go", onclick: () => exploreStart("A trip to " + d.name + (homeCity ? " from " + homeCity : "") + ", trains first") }, "Plan a trip to " + d.name.split(",")[0]);
    return el("div", { class: "ex-card kw-card", role: "listitem" }, el("span", { class: "ex-card-b" }, ...kids), d.state === "missing" ? "" : go);
  }
  function wayPointer(w, title, sub) {
    const b = el("button", { type: "button", class: "ex-card way-ptr", role: "listitem", onclick: () => exploreWay(w) },
      el("span", { class: "ex-card-b" }, el("span", { class: "binder-kind" }, w === "surprise" ? "‹ Surprise me" : "Build around ›"), el("strong", {}, title), el("span", {}, sub)));
    return b;
  }
  function selectExplore(id, fromCard) {
    exSel = id;
    for (const c of $$("#explore-cards .ex-card")) c.classList.toggle("on", c.dataset.id === id);
    const card = $("#explore-cards .ex-card[data-id='" + CSS.escape(id) + "']");
    if (card && !fromCard) card.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
    if (fromCard && exMapFrame && exMapFrame.contentWindow) exMapFrame.contentWindow.postMessage({ type: "select", id }, location.origin);
  }
  // A photo of the place on its card (his ask 21 Dec 20:44, "fix the missing part"): the same Wikimedia Commons and
  // Openverse look-up the trip cards use, by city and state, credited on the card. It rides on one of his trips (the
  // look-up needs one he's on); with no trips, or no photo found, the card keeps its coloured tile.
  function exCardPhoto(card, it) {
    const tile = card.querySelector(".ex-card-tile"); if (!tile || !trips.length) return;
    const STATE = { PA: "Pennsylvania", NY: "New York", CT: "Connecticut", MD: "Maryland", DC: "District of Columbia", RI: "Rhode Island", MA: "Massachusetts", NJ: "New Jersey", VT: "Vermont", WI: "Wisconsin", IL: "Illinois" };
    const reg = it.p && it.p.region ? (STATE[it.p.region] || (it.p.region.length > 2 ? it.p.region : "")) : "";
    const q = it.p ? { place: it.p.city, ...(reg ? { region: reg } : {}), scenic: true } : { place: it.title, scenic: true };
    if (!/^[\p{L} .'-]{2,40}$/u.test(q.place)) return;
    tile._fill = async () => {
      if (tile._asked) return; tile._asked = true;
      const r = await photosFor({ ...q, trip_id: trips[0].id }), x = r && r.photos && r.photos[0];
      if (!x || !safeLink(x.url)) return;
      const img = el("img", { src: x.url, alt: it.title, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
      // Credited on the photo itself, as text: the card is one button, and a link can't sit inside it.
      const credit = el("span", { class: "ex-card-credit" }, x.credit && x.credit.author ? "Photo: " + String(x.credit.author).slice(0, 40) + " · " + String(x.credit.licence || "").slice(0, 20) : "Photo: " + (r.source || "Wikimedia Commons"));
      img.addEventListener("error", () => { img.remove(); credit.remove(); tile.classList.remove("has-photo"); }, { once: true });
      tile.classList.add("has-photo"); tile.append(img);
      tile.append(credit);
    };
    if (photoSeen) photoSeen.observe(tile); else tile._fill();
  }
  function paintExploreCards() {
    const box = $("#explore-cards"); if (!box) return;
    const cards = exItems.map((it) => {
      const c = el("div", { class: "ex-card" + (it.id === exSel ? " on" : ""), role: "listitem", "data-id": it.id },
        el("button", { type: "button", class: "ex-card-hit", "aria-label": "Show " + it.title + " on the map" },
          el("span", { class: "ex-card-tile ex-k-" + it.kind, "aria-hidden": "true" }, el("span", { class: "ex-card-init" }, it.title.slice(0, 1)),
            it.kind === "train" ? el("span", { class: "ex-card-time" }, it.label) : ""),
          el("span", { class: "ex-card-b" }, el("span", { class: "binder-kind" }, { train: "By train", trip: "Your trip", saved: "Saved" }[it.kind] || "Place"), el("strong", {}, it.title + (it.p && it.p.region ? ", " + it.p.region : "")), el("span", {}, it.kind === "train" ? hm(it.p.minutes) + " by train" : it.sub),
            it.p ? el("small", {}, [it.p.train && it.p.train.replace(/ \(.*\)$/, ""), it.p.operator === "Amtrak" ? "" : it.p.operator, it.p.station ? "to " + it.p.station : ""].filter(Boolean).join(" · ")) : "")),
        el("button", { type: "button", class: "ex-card-go", onclick: it.go, "aria-label": it.act + ": " + it.title }, it.act === "Open trip" ? "Open" : "Plan"));
      c.querySelector(".ex-card-hit").addEventListener("click", () => selectExplore(it.id, true));
      exCardPhoto(c, it);
      return c;
    });
    if (CFG.STEWARD_LIVE === true && homeCity && !exFilter) {
      const more = el("div", { class: "ex-card ex-card-more", role: "listitem" },
        el("button", { type: "button", class: "ex-card-hit", onclick: askTrains }, el("span", { class: "ex-card-b" }, el("strong", {}, exTrainsBusy ? "Looking up trains…" : "More by train"), el("span", {}, "Ask an agent to read the operators' timetables"))));
      cards.push(more);
    }
    if (kwOn() && exDest) { box.replaceChildren(routeCard()); box.hidden = false; return; }
    if (kwOn()) cards.push(wayPointer("surprise", "Not sure where?", "Surprise me picks a place for you"), wayPointer("around", "Have dates or a booking?", "Build around plans around it"));
    box.replaceChildren(...cards);
    box.hidden = !cards.length;
    if (!cards.length) box.replaceChildren();
    if (!exItems.length) { const n = el("p", { class: "muted small ex-empty" }, exFilter === "trips" ? "No upcoming trips with places yet." : exFilter === "saved" ? "No saved places yet." : homeCity ? "No places by train from " + homeCity + " yet: ask an agent with More by train." : "Add your home city on You to see places by train."); box.replaceChildren(n, ...cards); box.hidden = false; }
  }
  // The same places as a list (the List button): time, train, operator and where each time came from.
  function paintTrains() {
    const box = $("#explore-trains"); if (!box) return;
    if (!exTrains.length) { box.hidden = true; return; }
    box.hidden = false;
    const k = exTrains[0], kept = !!k.kept;
    box.replaceChildren(el("h3", { class: "ex-trains-h" }, "By train from " + homeCity),
      el("ol", { class: "fd-list ex-list ex-trains-list" }, ...exTrains.map((p) => el("li", {},
        el("button", { type: "button", class: "ex-stop", onclick: () => exploreStart("A trip to " + p.city + " by train from " + homeCity) },
          el("span", { class: "ex-stop-t" }, el("strong", {}, p.city + (p.region ? ", " + p.region : "")),
            el("span", {}, (p.kept ? "about " : "") + hm(p.minutes) + " by train" + (p.train ? " · " + p.train : "") + " · " + p.operator + (p.station ? " (" + p.station + ")" : ""))),
          el("span", { class: "ex-stop-go", "aria-hidden": "true" }, "›")),
        el("a", { class: "ex-src", href: p.page, target: "_blank", rel: "noopener noreferrer" }, (p.kept ? "Timetable: " : "Time from ") + p.host), p.also ? el("span", { class: "ex-src" }, " · also " + p.also) : ""))),
      el("p", { class: "muted small" }, kept
        ? "About these times: the fastest trips in the operators' own timetables, read " + railDay(k.checked) + " through a summarising reader, so leads to check before you book. Montauk's time is from the LIRR's own timetable; Metro-North places (Beacon, Cold Spring) aren't listed yet."
        : "Each time is from one operator page, read " + (k.checked ? railDay(k.checked) : "today") + ": a lead to check before you book."));
  }
  // More by train (his pick 21 Dec 19:52, option B; notice v12): an agent reads the operators' timetables for places a
  // few hours away. Only his home city is sent (the server reads it from his profile).
  async function askTrains() {
    if (exTrainsBusy) return; exTrainsBusy = true; paintExploreCards();
    const { data, error } = await sb.functions.invoke("steward-chat", { body: { scope: "trains" } });
    exTrainsBusy = false;
    if (error || !data) {
      const st = error && error.context && error.context.status;
      flash(st === 409 ? "Trains from home start with the next notice." : st === 400 ? "Add your home city on You first." : st === 429 ? "That's today's limit for messages. Try again tomorrow." : st === 403 ? "Please agree to the updated notice first (reload the page)." : "Couldn't look up trains just now. Try again in a minute.", "bad");
      return paintExploreCards();
    }
    const got = (Array.isArray(data.places) ? data.places : []).map((p) => ({ ...p, checked: data.checked }));
    if (!got.length) { flash("No trains from " + (data.home || homeCity) + " came back with a time read on an operator's own site. Try again later.", "bad"); return paintExploreCards(); }
    exTrains = got; exTrainsFrom = "agent"; exFilter = "";
    paintExploreMap(); paintTrains();
  }
  // Three ways to start (his ask 29 Dec 06:21; mockups 23-24): Surprise me, I know where (the map, the box and the ideas,
  // as before) and Build around something. Each one starts a trip with the travel agent on Trips; nothing is sent until he
  // taps Start. I know where opens first, so nothing he used before moves.
  function exploreWay(w) {
    const pn = $("[data-panel=explore]"); if (!pn) return;
    const was = pn.dataset.way || "where";
    if (was === "where" && w !== "where") exWhereFilter = exFilter;
    exFilter = w === "around" ? "trips" : w === "surprise" ? "" : exWhereFilter;
    pn.dataset.way = w;
    for (const b of $$("#explore-ways [role=tab]")) { const on = b.dataset.way === w; b.setAttribute("aria-selected", String(on)); b.classList.toggle("on", on); b.tabIndex = on ? 0 : -1; }
    for (const id of ["surprise", "where", "around"]) { const x = $("#ex-" + id); if (x) x.hidden = id !== w; }
    if (w === "surprise") paintSurprise(); else if (w === "around") paintAround();
    if (exSheet) { exSheet.dataset.way = w; for (const p of exSheet.querySelectorAll(".ex-page")) { p.hidden = p.dataset.way !== w; p.style.transform = ""; p.style.transition = ""; }
      const nm = exSheet.querySelector(".ex-wayname"); if (nm) nm.textContent = EX_WAY_NAME[w];
      for (const i of exSheet.querySelectorAll(".ex-dots i")) i.classList.toggle("on", i.dataset.way === w);
      exSize(exSheet.dataset.size === "small" ? "small" : w === "where" ? "open" : "tall"); }
    exKeep = was !== w;
    paintExploreMap();
  }
  { const ways = $("#explore-ways");
    if (ways) { ways.addEventListener("click", (e) => { const b = e.target.closest("[role=tab]"); if (b) exploreWay(b.dataset.way); });
      ways.addEventListener("keydown", (e) => { const bs = $$("#explore-ways [role=tab]"), i = bs.indexOf(document.activeElement); if (i < 0) return;
        const j = e.key === "ArrowRight" ? (i + 1) % bs.length : e.key === "ArrowLeft" ? (i + bs.length - 1) % bs.length : e.key === "Home" ? 0 : e.key === "End" ? bs.length - 1 : -1;
        if (j < 0) return; e.preventDefault(); bs[j].focus(); exploreWay(bs[j].dataset.way); }); } }
  const SURPRISE_INTO = ["Food", "Rail journeys", "Music", "Hiking", "Museums", "Beaches", "Nature", "Nightlife"];
  function paintSurprise() {
    const box = $("#ex-surprise"); if (!box || box._built) return; box._built = true;
    const now = new Date(), months = [];
    for (let i = 0; i < 12; i++) { const d = new Date(now.getFullYear(), now.getMonth() + i + 1, 1); months.push(d.toLocaleString("en-US", { month: "long", year: "numeric" })); }
    const month = el("select", { id: "sp-month", "aria-label": "When" }, el("option", { value: "" }, "Any time"), ...months.map((m) => el("option", { value: m }, m)));
    const nights = el("input", { id: "sp-nights", type: "number", min: "1", max: "30", inputmode: "numeric", placeholder: "4", "aria-label": "Nights" });
    const budget = el("input", { id: "sp-budget", type: "number", min: "0", step: "50", inputmode: "numeric", placeholder: "1200", "aria-label": "Budget per person, all in, in dollars" });
    const chips = el("div", { class: "sp-chips", role: "group", "aria-label": "Into" }, ...SURPRISE_INTO.map((t) => { const b = el("button", { type: "button", class: "sp-chip", "aria-pressed": "false" }, t);
      b.addEventListener("click", () => b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"))); return b; }));
    const go = el("button", { type: "button", class: "fd-go", id: "sp-go" }, "Surprise me");
    go.addEventListener("click", () => {
      const into = $$("#ex-surprise .sp-chip[aria-pressed=true]").map((b) => b.textContent.toLowerCase());
      const n = parseInt(nights.value, 10), bud = parseInt(budget.value, 10);
      const bits = [month.value ? "in " + month.value : "", n > 0 ? n + (n === 1 ? " night" : " nights") : "", bud > 0 ? "about $" + bud.toLocaleString("en-US") + " a person all in" : "", into.length ? "into " + into.join(", ") : ""].filter(Boolean);
      saveInterests();
      exploreStart("Surprise me: pick one place I wouldn't expect" + (bits.length ? ", " + bits.join(", ") : "") + ". Trains first, within my carbon limit, and say why it fits.");
    });
    const f = (lab, ctl) => el("label", { class: "sp-f" }, el("span", {}, lab), ctl);
    box.replaceChildren(el("p", { class: "fd-kicker" }, "Surprise me"), el("h2", {}, "A trip you didn't see coming"),
      el("p", { class: "lede" }, "Your travel agent picks a place from the season, your budget and what you like, trains first and inside your carbon limit. Your profile fills in the rest."),
      el("div", { class: "sp-row" }, f("When", month), f("Nights", nights)), f("Budget per person, all in ($)", budget),
      el("span", { class: "sp-lab" }, "Into"), chips, go,
      el("p", { class: "fd-note", id: "sp-note" }, "This opens a new trip on Trips with your answers typed in. Nothing is sent until you tap Start." + (noticeAtLeast(16) ? " What you're into is saved on You, under What you're into." : "")),
      el("p", { class: "sp-talk-p" }, el("button", { type: "button", class: "link", id: "sp-talk", onclick: () => exploreStart("", "explore") }, "Not sure yet? Talk it through with your travel agent")),
      el("button", { type: "button", class: "way-next", onclick: () => exploreWay("where") }, el("span", {}, el("b", {}, "Know where you want to go?"), el("small", {}, "I know where shows the way there")), "›"),
      el("div", { class: "sp-ideas", id: "ex-surprise-ideas" }));
    paintExplore();
    // From notice v16 (his ask 29 Dec 09:48): what he's into is kept on You (prefs, "interests"), so it is ticked next time.
    if (noticeAtLeast(16) && user) sb.from("prefs").select("items").eq("section", "interests").maybeSingle().then(({ data }) => {
      const saved = ((data && data.items) || []).map((i) => (typeof i === "string" ? i : (i && i.label) || "").trim()).filter(Boolean);
      for (const l of saved) { let b = $$("#ex-surprise .sp-chip").find((x) => x.textContent.toLowerCase() === l.toLowerCase());
        if (!b) { b = el("button", { type: "button", class: "sp-chip", "aria-pressed": "false" }, l); b.addEventListener("click", () => b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"))); chips.append(b); }
        b.setAttribute("aria-pressed", "true"); }
      box._saved = saved.map((x) => x.toLowerCase()).sort().join("|");
    });
  }
  async function saveInterests() {
    const box = $("#ex-surprise"); if (!noticeAtLeast(16) || !user || !box) return;
    const into = $$("#ex-surprise .sp-chip[aria-pressed=true]").map((b) => b.textContent);
    const key = into.map((x) => x.toLowerCase()).sort().join("|"); if (key === (box._saved || "")) return;
    const { error } = await sb.from("prefs").upsert({ user_id: user.id, section: "interests", items: into.map((label) => ({ label })), updated_at: new Date().toISOString() }, { onConflict: "user_id,section" });
    if (!error) { box._saved = key; if (typeof loadPrefs === "function") loadPrefs(); }
  }
  function paintAround() {
    const box = $("#ex-around"); if (!box) return;
    const now = todayUTC(), booked = trips.filter((t) => t.date_from && dayOf(t.date_to || t.date_from) >= now).sort((a, b) => dayOf(a.date_from) - dayOf(b.date_from));
    let kind = box._kind || (booked.length ? "booked" : "work");
    const fmt = (d) => d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "";
    const pick = el("select", { id: "ar-trip", "aria-label": "Which trip" }, ...booked.map((t) => el("option", { value: t.id }, t.title + (t.date_from ? " · " + fmt(t.date_from) + (t.date_to ? "–" + fmt(t.date_to) : "") : ""))));
    const what = el("input", { id: "ar-what", type: "text", maxlength: "120", autocomplete: "off" }),
      where = el("input", { id: "ar-where", type: "text", maxlength: "80", autocomplete: "off", placeholder: "City" }),
      from = el("input", { id: "ar-from", type: "date" }), to = el("input", { id: "ar-to", type: "date" });
    const OPTS = [["booked", "A vacation you've booked", "Add days, places and things to do"], ["work", "A work trip", "Tack on a weekend before or after"], ["event", "An event", "A concert, a match, a wedding: plan the trip around it"]];
    const opts = el("div", { class: "ar-opts", role: "radiogroup", "aria-label": "What is it?" }, ...OPTS.map(([k, t, sub]) => {
      const b = el("button", Object.assign({ type: "button", role: "radio", class: "ar-opt", "data-k": k, "aria-checked": String(k === kind) }, k === "booked" && !booked.length ? { disabled: "" } : {}),
        el("strong", {}, t), el("small", {}, k === "booked" && !booked.length ? "No booked trips with dates yet" : sub));
      b.addEventListener("click", () => { box._kind = k; paintAround(); }); return b; }));
    const f = (lab, ctl) => el("label", { class: "sp-f" }, el("span", {}, lab), ctl);
    const fields = kind === "booked" ? [f("Which trip", pick)]
      : [f(kind === "work" ? "What it is" : "The event", what), f("Where", where), el("div", { class: "sp-row" }, f(kind === "work" ? "First day" : "Date", from), f(kind === "work" ? "Last day" : "Ends (if more than a day)", to))];
    what.placeholder = kind === "work" ? "Team offsite" : "Concert, match or wedding, or paste its link";
    const go = el("button", { type: "button", class: "fd-go", id: "ar-go" }, "Plan around it");
    go.addEventListener("click", () => {
      const d = from.value ? fmt(from.value) + (to.value && to.value !== from.value ? "–" + fmt(to.value) : "") : "";
      if (kind === "booked") { const t = booked.find((x) => String(x.id) === pick.value); if (!t) return;
        return exploreStart("Build around my booked trip " + t.title + (t.date_from ? " (" + fmt(t.date_from) + (t.date_to ? "–" + fmt(t.date_to) : "") + ")" : "") + ": add days, places and things to do, and keep what's booked as it is."); }
      const w = what.value.trim(), c = where.value.trim();
      if (kind === "work") return exploreStart("Tack a few days onto a work trip" + (w ? " (" + w + ")" : "") + (c ? " in " + c : "") + (d ? ", " + d : "") + ": before or after, around its fixed times.");
      exploreStart("Plan a trip around an event" + (w ? ": " + w : "") + (c ? " in " + c : "") + (d ? ", " + d : "") + ". Build the days around its fixed time.", "event");
    });
    box.replaceChildren(el("p", { class: "fd-kicker" }, "Build around something"), el("h2", {}, "Make more of something you're already doing"),
      el("p", { class: "lede" }, "Pick what it is. Your travel agent plans around its fixed dates and times."), opts, ...fields, go,
      el("button", { type: "button", class: "way-next way-prev", onclick: () => exploreWay("surprise") }, "‹", el("span", {}, el("b", {}, "Just looking for ideas?"), el("small", {}, "Surprise me picks a place"))),
      el("p", { class: "fd-note" }, "This opens a new trip on Trips with your answers typed in. Nothing is sent until you tap Start."));
  }
  function paintExplore() {
    { const w = ($("[data-panel=explore]") || {}).dataset; if (w && w.way === "around") paintAround(); }
    paintExploreMap();
    const box = $("#explore-body"); if (!box) return;
    const m = new Date().getMonth(), month = new Date().toLocaleString("en-US", { month: "long" });
    const ideas = el("ol", { class: "fd-list ex-list", "aria-label": "Ideas for " + month });
    const fill = () => ideas.replaceChildren(...shuffle(SEASON[m]).slice(0, 4).map((c) => stopRow(c, "Ask an agent", () => exploreStart("Something like: " + c.charAt(0).toLowerCase() + c.slice(1)))));
    fill();
    const BUDGET_WHY = { Shoestring: "Hostels and guesthouses, regional trains, free museums", "Mid-range": "Independent hotels, intercity trains, a dinner out", Treat: "A special stay, first class by rail, one meal to remember" };
    // No duplication (his note 29 Dec 09:48): budget, "help me find somewhere" and events live in Surprise me and Build
    // around; I know where is the box and the map. The month's ideas sit under Surprise me.
    box.replaceChildren();
    const sp = $("#ex-surprise-ideas");
    if (sp) sp.replaceChildren(el("h3", {}, "Or start from an idea for " + month), ideas, el("button", { type: "button", class: "link ex-more", onclick: fill }, "More ideas"));
  }

  {   // New trip: the start form below (Mercury, or the plain form without the live steward)
    const nb = $("#home-new");
    if (nb && !nb._wired) { nb._wired = true; nb.addEventListener("click", () => {
      if (!$("#trip-start").hidden) return openStart(true);
      const f = $("#trip-new"); f.scrollIntoView({ behavior: "smooth", block: "start" }); const x = f.querySelector("input"); if (x) setTimeout(() => x.focus(), 300); }); }
  }

  // Starter tiles (his choice C, 10 Nov 12:16 ET): ideas for the time of year, three at a time, shuffled on each visit
  // and on "More ideas"; and a budget row. Written ahead on the page, kept to the trip rules (trains first, a day's
  // carbon limit), so nothing is sent anywhere until he writes to Mercury; Mercury's own replies then tailor the choices.
  const SEASON = [
    ["A ski week reached by train", "A winter city break with museums", "Winter sun, one long train ride", "A cosy weekend in a small town", "Northern lights, if the timing fits"],
    ["A winter city break with museums", "A ski week reached by train", "A long weekend of food and markets", "Winter sun, one long train ride", "A quiet week by the sea out of season"],
    ["Early spring in southern Europe", "A long weekend of food and markets", "A city break before the crowds", "Spring skiing reached by train", "A week by train through two or three cities"],
    ["Spring blossom in a city of gardens", "A week by train through two or three cities", "A walking trip between villages", "A city break before the crowds", "A long weekend of food and markets"],
    ["A walking trip between villages", "A coast trip before summer", "A week by train through two or three cities", "Gardens and vineyards by train", "A city weekend under the carbon limit"],
    ["A coast trip before the peak", "Long light evenings up north", "A lake and mountain week by train", "A festival trip", "A walking trip between villages"],
    ["Long light evenings up north", "A lake and mountain week by train", "Islands reached by ferry", "A cooler mountain escape", "A festival trip"],
    ["A cooler mountain escape", "Islands reached by ferry", "Long light evenings up north", "A lake and mountain week by train", "A quiet city while locals are away"],
    ["Harvest season in wine country", "A coast trip after the crowds", "A week by train through two or three cities", "A walking trip between villages", "A city break as the season turns"],
    ["Autumn colour by train", "Harvest season in wine country", "A city break as the season turns", "A long weekend of food and markets", "A walking trip in autumn"],
    ["Early Christmas markets by train", "A winter city break with museums", "Autumn colour, if it's still out", "A cosy weekend in a small town", "Winter sun, one long train ride"],
    ["Christmas markets by train", "A cosy weekend in a small town", "A winter city break with museums", "A ski week reached by train", "New Year somewhere new"]];
  const BUDGET = [["Shoestring", "on a tight budget"], ["Mid-range", "on a mid-range budget"], ["Treat", "as a treat, budget flexible"]];
  const shuffle = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  const addToStart = (words) => { const t = $("#start-text"); const v = t.value.trim(); t.value = v ? v.replace(/[.,;]?$/, ", ") + words : words.charAt(0).toUpperCase() + words.slice(1); t.focus(); };
  // On the explore path the ideas and budget tiles sit in the chat: a tap is a message to Mercury (his choice, 11 Nov:
  // every tile starts or continues the chat; nothing just adds words to a box).
  function paintExploreTiles() {
    const box = $("#explore-tiles"); if (!box) return;
    const m = new Date().getMonth(), month = new Date().toLocaleString("en-US", { month: "long" });
    const send = (t) => { box.hidden = true; sendTalk(t); };
    box.replaceChildren(
      el("p", { class: "tiles-head" }, "Ideas for " + month),
      el("div", { class: "chips ideas" }, ...shuffle(SEASON[m]).slice(0, 3).map((c) => el("button", { type: "button", class: "chip idea", onclick: () => send("Something like: " + c.charAt(0).toLowerCase() + c.slice(1)) }, c)),
        el("button", { type: "button", class: "chip more", onclick: paintExploreTiles, "aria-label": "Show more ideas" }, "More ideas")),
      el("p", { class: "tiles-head" }, "Budget"),
      el("div", { class: "chips budget", role: "group", "aria-label": "Budget" }, ...BUDGET.map(([label, words]) => el("button", { type: "button", class: "chip money", onclick: () => send("Budget: " + words) }, label))));
  }

  // Mercury first (his direction, 10 Nov 10:51 ET): with the live steward on, a new trip starts as a message to Mercury,
  // not a form. The trip is made with the message as a working title; Mercury names it and sets its dates (set_trip).
  if (CFG.STEWARD_LIVE === true) {
    $("#trip-new").hidden = true; $("#trip-start").hidden = false;
    const T = window.TravelTeam, av = $("#start-avatar");
    if (T && T.svg && av) { av.className = "face"; av.innerHTML = T.svg("steward"); }
  }
  const workingTitle = (text) => { const t = text.replace(/\s+/g, " ").trim(); if (t.length <= 60) return t; const cut = t.slice(0, 60); return cut.slice(0, cut.lastIndexOf(" ") > 30 ? cut.lastIndexOf(" ") : 60) + "…"; };
  // Voice to text (his choice B, 10 Nov 11:35 ET): the browser's own speech service turns speech into text in the box;
  // nothing is sent until the traveler taps Send, so the never-kept check and the review of the words still apply.
  // Shown only where the browser has speech recognition; elsewhere a hint points to the phone keyboard's mic.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  // iPhone and iPad (his phone tests, 14 Nov 22:34 and 23:32 ET): Safari's speech service cuts off at pauses or stays on
  // hearing nothing. So each tap starts a fresh listener; one that ends while he's still talking is restarted with the
  // words kept; and if nothing is heard in 5 seconds (8 elsewhere) it stops and points to the keyboard's own mic.
  const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const QUIET_MS = IOS ? 5000 : 8000, MAX_RESTARTS = 20;
  let rec = null, recBtn = null, recTimer = null, wantOn = false;
  function stopMic() { wantOn = false; clearTimeout(recTimer); if (rec) { try { rec.stop(); } catch (_) {} } }
  const noteFor = (btn) => document.getElementById(btn.dataset.for === "start-text" ? "start-note" : "talk-note");
  function micNote(btn, text) { const n = noteFor(btn); if (n) n.textContent = text; }
  // Joins a session's results; drops a result that only repeats the one before it (Safari can send text again).
  function joinResults(results) {
    const parts = [];
    for (const r of results) { const t = (r && r[0] && r[0].transcript || "").trim(); if (!t) continue;
      const last = parts[parts.length - 1];
      if (last && t.toLowerCase().startsWith(last.toLowerCase())) parts[parts.length - 1] = t; else parts.push(t); }
    return parts.join(" ");
  }
  for (const btn of document.querySelectorAll("button.mic")) {
    if (CFG.STEWARD_LIVE !== true) continue;
    if (!SR) { const h = $("#start-mic-hint"); if (h && btn.dataset.for === "start-text") h.textContent = "Tip: on a phone, tap the mic on your keyboard to speak."; continue; }
    btn.hidden = false;
    if (btn.dataset.for === "start-text") { const h = $("#start-mic-hint"); if (h) h.textContent = "Tap to speak instead of typing"; }
    btn.addEventListener("click", () => {
      if (rec && recBtn === btn) { stopMic(); return; }
      stopMic();
      const box = document.getElementById(btn.dataset.for);
      const max = Number(box.maxLength) > 0 ? box.maxLength : 1000;
      let kept = box.value ? box.value.trim() : "", heard = false, restarts = 0;
      const off = () => { btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false"); rec = null; recBtn = null; };
      const quiet = () => { clearTimeout(recTimer); recTimer = setTimeout(() => {
        micNote(btn, heard ? "Stopped after a pause. Check the words, then send." : (IOS ? "Didn't hear anything. Tap the mic on your keyboard to speak instead." : "Didn't hear anything. Check the mic is allowed for this site, or type."));
        stopMic(); }, QUIET_MS); };
      const start = () => {
        const r = new SR(); rec = r; recBtn = btn; r.lang = navigator.language || "en-US"; r.interimResults = true; r.continuous = !IOS;
        let session = "";
        r.onresult = (ev) => { heard = true; quiet(); session = joinResults(ev.results); box.value = ((kept ? kept + " " : "") + session).slice(0, max); };
        r.onerror = (ev) => { if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { wantOn = false;
          micNote(btn, IOS ? "The mic is blocked for this site, or Dictation is off. Tap the mic on your keyboard instead." : "The microphone is blocked. Allow it in your browser's settings, or type instead."); } };
        r.onend = () => { if (rec !== r) return;
          if (session) kept = ((kept ? kept + " " : "") + session).slice(0, max);
          if (wantOn && restarts < MAX_RESTARTS) { restarts++; try { start(); return; } catch (_) {} }
          clearTimeout(recTimer); off();
          const n = noteFor(btn); if (n && /^Listening/.test(n.textContent)) n.textContent = box.value.trim() ? "Check the words, then send." : (IOS ? "Didn't catch that. Tap the mic on your keyboard to speak instead." : "Didn't catch that. Tap the mic and try again, or type.");
          box.focus(); };
        r.start();
      };
      wantOn = true; btn.classList.add("on"); btn.setAttribute("aria-pressed", "true"); micNote(btn, "Listening… tap the mic again to stop.");
      try { start(); quiet(); } catch (_) { wantOn = false; off(); micNote(btn, IOS ? "The mic couldn't start. Tap the mic on your keyboard instead." : "The mic couldn't start. Type instead."); }
    });
  }
  // New trip opens a sheet (his yes 15 Dec 11:08): the start form no longer sits on the home screen, where the blue card
  // already starts "Help me find somewhere" and New trip did the rest.
  let startFrom = null;
  function openStart(focus) {
    startFrom = document.activeElement;
    document.body.classList.add("sheet-open"); $("#sheet-backdrop").hidden = false;
    if (focus) setTimeout(() => { const x = $("#start-text"); if (x) x.focus(); }, 60);
  }
  function closeStart() {
    if (!document.body.classList.contains("sheet-open")) return;
    document.body.classList.remove("sheet-open"); $("#sheet-backdrop").hidden = true;
    if (startFrom && document.contains(startFrom)) startFrom.focus();
  }
  $("#sheet-close").addEventListener("click", closeStart);
  $("#sheet-backdrop").addEventListener("click", closeStart);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeStart(); });
  const DOORS = { mind: ["New trip", "I have a trip in mind."], explore: ["Exploring ideas", "Help me find somewhere to go."], event: ["Around an event", "I'm planning a trip around an event."] };
  async function startTrip(title, text) {
    const note = $("#start-note");
    $("#start-send").disabled = true; for (const d of document.querySelectorAll("[data-door]")) d.disabled = true;
    note.textContent = "Setting up your trip…";
    // The id is made here and the insert asks for nothing back (see below).
    const id = crypto.randomUUID();
    const { error } = await sb.from("trips").insert({ id, title, date_from: null, date_to: null });
    $("#start-send").disabled = false; for (const d of document.querySelectorAll("[data-door]")) d.disabled = false;
    if (error) { note.textContent = explain(error); return false; }
    note.textContent = ""; closeStart();
    await loadTrips(); await openTrip(id);
    $("#talk").scrollIntoView({ block: "start" });
    await sendTalk(text);
    return true;
  }
  for (const d of document.querySelectorAll("[data-door]")) d.addEventListener("click", () => { const [t, m] = DOORS[d.dataset.door]; startTrip(t, m); });
  { const sub = $("#door-explore-sub"); if (sub) sub.textContent = "Ideas for " + new Date().toLocaleString("en-US", { month: "long" }) + ", by budget and feel"; }
  $("#trip-start").addEventListener("submit", async (e) => {
    e.preventDefault();
    stopMic();
    const text = $("#start-text").value.trim(), note = $("#start-note");
    if (!text) { note.textContent = "Tell Mercury a little about the trip first."; return; }
    const nk = neverKept(text);
    if (nk) { note.textContent = "Not sent: this looks like " + nk + ", which the pilot never keeps. Reword it and try again."; return; }
    if (await startTrip(workingTitle(text), text)) $("#start-text").value = "";
  });
  $("#trip-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const row = { title: f.title.value.trim(), date_from: f.date_from.value || null, date_to: f.date_to.value || null };
    const { error } = await sb.from("trips").insert(row);
    if (error) return flash(explain(error), "bad");
    f.reset(); flash(CFG.STEWARD_LIVE === true ? "Trip added. Tell Mercury about it below." : "Trip added. Fill in the brief below.", "ok");
    await loadTrips();
    // Open the trip just made (his phone test, D-554): the newest trip of mine with this title.
    const made = trips.find((t) => t.owner === user.id && t.title === row.title);
    if (made) { await openTrip(made.id); const b = $("#brief-wrap"); if (b) { b.open = true; b.scrollIntoView({ block: "start" }); } }
  });
  $("#trip-back").addEventListener("click", () => { current = null; $("#trip-detail").hidden = true; $("#trip-list-wrap").hidden = false; loadTrips(); });

  // The nine stations of the trip loop (D-573): each has its own colour, a shade of its line (plan yellow, book red,
  // travel green, home blue). Where a trip stands is read from what the page already has: its dates against today,
  // then a pick or booking, then a plan or brief. Display only; nothing is stored.
  const STAGES = [["Discover", "plan"], ["Consult", "plan"], ["Book & assemble", "book"], ["Depart", "travel"], ["Outbound", "travel"],
    ["Stay", "travel"], ["Return", "travel"], ["Home", "home"], ["Review", "home"]];
  function stageOf(t, f, today) {
    const d0 = t && t.date_from, d1 = (t && t.date_to) || d0;
    if (d0 && today) {
      if (today > d1) { const n = nights(d1, today); return n !== null && n <= 2 ? 8 : 9; }
      if (today === d0) return 4;
      if (today === d1) return 7;
      if (today > d0) return 6;
    }
    if (f.picked) return 3;
    if (f.plan || f.brief) return 2;
    return 1;
  }
  window.__stageOf = stageOf;   // for the page tests
  let stageFlags = { brief: false, plan: false, picked: false };
  function paintStage() {
    const box = $("#trip-stage"); if (!box || !current) return;
    stageFlags.brief = !!briefs[current.id];
    const d = new Date(), today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const n = stageOf(current, stageFlags, today), [name] = STAGES[n - 1];
    const ol = el("ol", { class: "loop-strip", "aria-hidden": "true" },
      ...STAGES.map(([nm, line], i) => el("li", { class: "st st-" + (i + 1) + " line-" + line + (i + 1 < n ? " done" : i + 1 === n ? " here" : "") },
        el("span", { class: "dot" }, String(i + 1)))));
    box.replaceChildren(ol, el("p", { class: "loop-cap" }, el("span", { class: "st-name" }, "Station " + n + " · " + name), " ",
      el("span", { class: "muted" }, "of the trip loop")));
    box.className = "loop-stage stage-" + n; box.hidden = false;
    // The same station heads the to-do card, so the two read as one card while there's something to do (30 Dec).
    { const ts = $("#todo-stage"); if (ts) { ts.className = "todo-stage loop-stage stage-" + n; ts.replaceChildren(ol.cloneNode(true), el("span", { class: "loop-cap" }, el("span", { class: "st-name" }, "Station " + n + " · " + name), " ", el("span", { class: "muted" }, "of the trip loop"))); } }
    $("#trip-detail").dataset.stage = String(n);
  }
  // What the team can be given, each with where it goes (the notice says how each is used).
  function shareCard() {
    const SHARE_ICON = {   // inside, since the chat tab is built before this part of the script has run
      talk: '<path d="M4 5h16v11H9l-5 4z"/>', photo: '<rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8 7l2-3h4l2 3"/>',
      link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
      doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>', people: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.5c2.8-.6 5.5 1.5 5.5 5"/>',
      star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', ticket: '<path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3z" transform="translate(0 2)"/>'
    };
    const go = (tab) => () => { const b = $("[data-tab=" + tab + "]"); if (b) b.click(); };
    const row = (icon, title, body, label, onclick) => el("li", { class: "share-row" },
      (() => { const i = el("span", { class: "share-icon", "aria-hidden": "true" }); i.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + SHARE_ICON[icon] + "</svg>"; return i; })(),
      el("span", { class: "share-text" }, el("strong", {}, title), el("span", { class: "muted small" }, body)),
      label ? el("button", { type: "button", class: "chip share-go", onclick }, label) : "");
    const eyebrow = el("p", { class: "coll-eyebrow" }, "Give the team more to work with");
    eyebrow.addEventListener("click", () => { const c = $("#share-card"); if (c && c.closest(".trip-sheet-on")) c.classList.toggle("open"); });
    return el("section", { class: "share-card", id: "share-card", "aria-label": "What you can give the team" },
      eyebrow, el("h3", {}, "What you can share"),
      el("ul", { class: "share-list" },
        row("talk", "Type or speak", "Plans, questions and changes. The team keeps the trip's brief up to date as you go.", "", null),
        row("photo", "A photo of a board or sign", "With the camera button. Read for that message, not kept.", "", null),
        row("link", "Links and lists of places", "Names, links or a whole list, saved to the city.", "Food & drink", () => showTab("food")),
        row("doc", "Screenshots and PDFs", "A list, a menu, a guide: the team reads it once for the places in it.", "Food & drink", () => showTab("food")),
        row("people", "Who's coming", "First names, nationality and who each is to you. Contact details stay with you.", "Travelers", go("travellers")),
        row("star", "Your preferences", "How you like to travel: rail, rooms, food, pace.", "Preferences", go("prefs")),
        row("ticket", "What you've booked", "Seller, dates and amount, so the plan works around it.", "Wallet", () => showTab("wallet"))));
  }
  // The trip's dates in one line: "Thu, Jun 10 – Mon, Jun 14, 2027", the year once when both ends share it.
  function tripDates(t) {
    if (!t.date_from) return "Dates not set";
    const d = (x, y) => new Date(x + "T00:00:00Z").toLocaleDateString("en-US", Object.assign({ weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }, y ? { year: "numeric" } : {}));
    if (!t.date_to || t.date_to === t.date_from) return d(t.date_from, true);
    const same = t.date_from.slice(0, 4) === t.date_to.slice(0, 4);
    return d(t.date_from, !same) + " – " + d(t.date_to, true);
  }
  function tripSubMeta(t, bp) {
    const n = nights(t.date_from, t.date_to), who = 1 + (Array.isArray(bp.who) ? bp.who.length : 0);
    return [n ? n + (n === 1 ? " night" : " nights") : "", who === 1 ? "just you" : who + " travellers",
      ({ oneway: "one way", multi: "multi-city", open: "open-ended" })[bp.shape || (bp.one_way ? "oneway" : "")] || ""].filter(Boolean).join(" · ");
  }
  // The trip's eyebrow, as on its home card.
  function tripWhen(t) {
    if (!t.date_from) return "Idea · no dates yet";
    const DAYMS = 864e5, now = new Date(); now.setHours(0, 0, 0, 0);
    const from = new Date(t.date_from + "T00:00:00"), to = new Date((t.date_to || t.date_from) + "T00:00:00");
    if (to < now) return "Past trip";
    const days = Math.round((from - now) / DAYMS);
    return days > 1 ? "Up next · in " + days + " days" : days === 1 ? "Up next · tomorrow" : days === 0 ? "Today" : "Under way";
  }
  function paintTicket() {
    const bp = (briefs[current.id] || {}).payload || {};
    // The destination across the top of the trip's own page (his review 14 Dec 19:56), as on its home card.
    let hero = $("#trip-hero");
    if (!hero) { hero = el("div", { id: "trip-hero", class: "trip-hero" }); $("#trip-ticket").before(hero); }
    // As the home card (his screenshot 15 Dec 19:19): photos, or the placeholder journeys, under the trip's name.
    hero.className = "trip-hero trip-head";
    hero.replaceChildren(placePhoto(current, "hero-photo", false, true, 3),
      el("span", { class: "hero-top" }, el("span", { class: "hero-eyebrow" }, tripWhen(current)), el("span", { class: "hero-title", "aria-hidden": "true" }, current.title)));
    $("#trip-title").textContent = current.title;
    // The dates as the card's subtitle, as on the home card (his pick of T1, 15 Dec 20:56); the route and the date
    // line move into the trip's details card.
    let sub = $("#trip-sub");
    if (!sub) { sub = el("div", { id: "trip-sub", class: "trip-sub" }); $("#trip-ticket").prepend(sub); }
    sub.hidden = !tabsOn;
    // A trip built around an event (a wedding, a regatta, a match) shows it in the header (his pick 16 Dec: anchor events pin
    // to the trip header), from the brief's event.
    const anchor = bp.event && bp.event.name ? el("span", { class: "trip-anchor" }, "★ " + String(bp.event.name) + (bp.event.date ? " · " + fmtDate(bp.event.date) : "")) : "";
    sub.replaceChildren(el("span", { class: "trip-sub-dates" }, tripDates(current)), el("span", { class: "trip-sub-meta" }, tripSubMeta(current, bp)), anchor);
    $("#trip-ticket").className = "ticket " + livery(current.id, bp.country);
    $("#trip-stations").replaceWith(Object.assign(stations(bp), { id: "trip-stations" }));
    // One way: the trip's end date is the last day there, not a return (review L6).
    $("#trip-dates").replaceWith(Object.assign(route(current.date_from, current.date_to, ({ oneway: "one way, no return", multi: "multi-city", open: "open-ended" })[bp.shape || (bp.one_way ? "oneway" : "")] || ""), { id: "trip-dates" }));
    paintStage();
  }
  $("#trip-edit-btn").addEventListener("click", () => {
    const f = $("#trip-edit"); f.title.value = current.title; f.date_from.value = current.date_from || ""; f.date_to.value = current.date_to || "";
    f.hidden = false; f.title.focus();
  });
  $("#trip-edit-cancel").addEventListener("click", () => { $("#trip-edit").hidden = true; $("#trip-edit-btn").focus(); });
  $("#trip-edit").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const row = { title: f.title.value.trim(), date_from: f.date_from.value || null, date_to: f.date_to.value || null };
    const datesMoved = row.date_from !== (current.date_from || null) || row.date_to !== (current.date_to || null);
    if (!datesMoved && row.title === current.title) { f.hidden = true; $("#trip-edit-btn").focus(); return; }
    // Only a date change touches the trip's time, so a renamed trip doesn't mark its plan out of date (review L2).
    if (datesMoved) row.updated_at = new Date().toISOString();
    const { data, error } = await sb.from("trips").update(row).eq("id", current.id).select("id, updated_at");
    if (error) return flash(explain(error), "bad");
    if (Array.isArray(data) && !data.length) return flash("Not saved: only the trip's owner can change it.", "bad");   // review L3
    if (Array.isArray(data) && data[0] && data[0].updated_at) row.updated_at = data[0].updated_at;   // the store's time (v0.1.4)
    Object.assign(current, row); f.hidden = true; paintTicket(); paintStale(); flash("Trip updated.", "ok"); $("#trip-edit-btn").focus();
    // New dates move every day on the itinerary and its links (his test 11 Dec 16:26: the trip read June, its parts July).
    if (datesMoved) await loadItems();
  });
  async function openTrip(id) {
    for (const k of Object.keys(kindSeg)) delete kindSeg[k];   // each trip opens on a tab's first segment (What's on, Between cities)
    if (!current || current.id !== id) tapped.clear();   // a tap on another trip's card is never sent with this trip's (found in testing 11 Dec)
    current = trips.find((t) => t.id === id);
    if (!current) return;
    binderLegs = []; binderFilter = "all"; bookRows = null;   // a new trip starts with an empty binder and on All (review 26 Dec)
    currentPlan = null; currentPlanAt = null; shareLive = false; stageFlags = { brief: false, plan: false, picked: false };
    $("#trip-edit").hidden = true; $("#trip-edit-btn").hidden = current.owner !== user.id;
    $("#trip-list-wrap").hidden = true; $("#trip-detail").hidden = false;
    const bp = (briefs[current.id] || {}).payload || {};
    paintTicket();
    const mine = current.owner === user.id;
    for (const s of ["#share-on", "#share-off", "#trip-delete"]) $(s).disabled = !mine;
    let canWrite = mine;
    if (!mine) { const m = await sb.from("trip_members").select("role").eq("trip_id", current.id).eq("user_id", user.id).maybeSingle(); canWrite = !!(m.data && m.data.role !== "viewer"); }
    $("#item-new").hidden = !canWrite; tripCanWrite = canWrite;
    fillBrief(bp, canWrite); paintDocs(bp); paintWallet(bp);
    if (tabsOn) { showTab(tsOk() ? "trip" : "chat"); for (const k of TAB_KEYS) $("#tab-" + k + " .tab-dot").hidden = true; }   // a phone opens on the itinerary (1 Jan)
    $("#talk").hidden = CFG.STEWARD_LIVE !== true;   // shown only once he switches the live steward on (D-557)
    $("#talk-form").hidden = !canWrite; $("#talk-text").disabled = !canWrite; $("#talk-note").textContent = "";
    await Promise.all([loadItems(), loadShare(), loadThread()]);
    toLatest();
  }
  // Back into a trip, the chat opens at its latest message, just above the chat box (his recording 25 Dec 16:22: it
  // opened at the top, the box over the summary). Nothing takes the focus, so the keyboard stays down until he taps.
  function toLatest() {
    talkDock();
    const talk = $("#talk"), last = $("#thread") && $("#thread").lastElementChild;
    if (!talk || talk.offsetParent === null || !last) return;
    requestAnimationFrame(() => {
      const dock = $("#talk-dock"), top = dock && getComputedStyle(dock).position === "fixed" ? dock.getBoundingClientRect().top : innerHeight - 24;
      const gap = last.getBoundingClientRect().bottom - (top - 12);
      if (gap > 0) window.scrollBy(0, gap);
    });
  }
  // ---------- talk to the steward (D-557, S1) ----------
  // The thread lives in the store (messages); the steward-chat function writes the traveler's message as them,
  // then Mercury's reply and any brief fields it filled. Nothing is sent from here but the message and the trip id.
  async function loadThread() {
    const ol = $("#thread"); if (!ol || !current) return;
    const { data, error } = await sb.from("messages").select("id, author, agent, kind, body, chips, payload, created_at").eq("trip_id", current.id).order("created_at");
    if (error) { ol.replaceChildren(); return; }
    ol.replaceChildren();
    const rows = data || [];
    if (!rows.length) ol.append(el("li", { class: "empty" }, "Say hello, or tell Mercury where you'd like to go."));
    // Once the chat has started, the intro steps aside so the conversation gets the screen (his test 11 Dec 10:49).
    const intro = $("#talk-intro"); if (intro) intro.hidden = rows.length > 0;
    const talkBox = $("#talk"); if (talkBox) talkBox.classList.toggle("has-msgs", rows.length > 0);
    const T = window.TravelTeam;
    const wasOpen = new Set(openCards); openCards.clear();
    let quick = [];
    rows.forEach((m, i) => {
      const mine = m.kind === "user";
      if (m.kind === "handoff") { ol.append(el("li", { class: "handoff small" }, m.body)); return; }
      // A card stays open after he types, until it's answered by a tap or by what he typed (his message 12 Nov 23:25).
      if (m.kind === "proposal") { ol.append(proposalCard(m, wasOpen.has(m.id) || rows.slice(i + 1).every((r) => r.kind !== "user"))); return; }
      const tm = T && T.TEAM.find((x) => x.key === m.agent);
      const who = mine ? (m.author === user.id ? "You" : "Someone on this trip") : tm ? tm.name + " · " + (m.agent === "steward" ? "Travel agent" : tm.role) : "The team";
      const li = el("li", { class: "msg " + (mine ? "me" : "agent") + (tm && !mine ? " by-" + m.agent : ""), "data-id": m.id }, el("div", { class: "msg-who" }, who), mine ? el("div", { class: "msg-body" }, m.body) : richBody(m.body));
      if (tabsOn && tm && !mine) { const f = el("span", { class: "msg-face", "aria-hidden": "true" }); f.innerHTML = T.svg(m.agent); li.prepend(f); }
      if (m.kind === "suggestion") li.querySelector(".msg-who").append(" ", el("span", { class: "badge-sugg" }, "suggestion"));
      // Mercury's choices stay tappable when only a proposal card follows them (D-558).
      // They sit just above the message box now (Chat stage 2, 14 Dec 18:31), where his thumb is.
      const last = rows.slice(i + 1).every((r) => r.kind === "proposal");
      if (!mine && last && Array.isArray(m.chips) && m.chips.length && !$("#talk-text").disabled) quick = m.chips;
      ol.append(li);
    });
    foldParts(); groupPicks(ol); foldLong(ol); paintQuick(quick);
    // The chat condensed (his screenshot 16 Dec 00:18): the latest exchange stays, from his last message on; what came
    // before folds behind a journey map of the trip's decisions, one stop each, and a button that unfolds the whole chat.
    const lastMine = rows.map((m) => m.kind).lastIndexOf("user");
    const earlierIds = new Set(lastMine > 0 ? rows.slice(0, lastMine).map((m) => m.id) : []);
    // Questions with the planning team show at the foot of the chat until answered (his test 15 Nov 13:36 ET: an answer that
    // isn't there yet looked like nothing happened).
    const ck = await sb.from("trip_items").select("kind, payload, created_at").eq("trip_id", current.id).in("kind", ["note", "decision"]).order("created_at");
    for (const it of (ck.error ? [] : ck.data || [])) {
      const p = it.payload || {}; if (it.kind !== "note" || p.type !== "check" || p.status !== "open") continue;
      const tmc = T && T.TEAM.find((x) => x.key === p.by);
      // A quiet status line, not a quote of the request (his note 17 Nov 22:50 ET: the italic third-person line read badly).
      const q = String(p.question || "").replace(/^(the )?(traveler|traveller|he|she|they)\s+(wants|would like|asked|asks)( to (know|check))?( whether| if| that)?\s*/i, "").replace(/\.$/, "");
      ol.append(el("li", { class: "check-line small", title: String(p.question || "") }, el("span", { class: "check-dot", "aria-hidden": "true" }), el("strong", {}, (tmc ? tmc.name : "The team") + " is checking"), " ",
        el("span", { class: "check-q" }, q.charAt(0).toUpperCase() + q.slice(1))));
    }
    // Share once per trip (his choice 15 Nov 14:24 ET): once something is decided and the trip isn't with the planning
    // team yet, one prompt sits at the foot of the chat; after the share every later decision reaches the team on its own.
    const decidedAny = (ck.error ? [] : ck.data || []).some((it) => it.kind === "decision");
    paintJourney(ol, rows, earlierIds, (ck.error ? [] : ck.data || []).filter((it) => it.kind === "decision"));
    if (decidedAny && !shareLive && current.owner === user.id) {
      const btn = el("button", { type: "button", class: "chip yes" }, "Send to the team");
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const { error } = await sb.from("planner_shares").insert({ trip_id: current.id });
        if (error) { btn.disabled = false; $("#talk-note").textContent = explain(error); return; }
        await loadShare(); dotTab("trip"); loadThread();
      });
      ol.append(el("li", { class: "pending small share-prompt" }, "Your choices are saved on the trip. The planning team sees them, and everything decided after, once the trip is sent. ", btn));
    }
    ol.scrollTop = ol.scrollHeight;
    lastThread = rows; paintRail(rows, false); paintResearch(); paintAlts(); sendExplored(rows); paintStayCards(); if (tabsOn) paintPlaceCards(); applyChatFilter(); setTimeout(firstPass, 800);
    if (tsOn) { tsPeekLine(); if (tsSize() === "open") { tsMarkLong(); paintDigest(); } }
    if (tsPeek) { const r = rows.filter((m) => m.kind !== "user" && m.kind !== "proposal" && m.kind !== "handoff" && Date.parse(m.created_at) >= tsPeek.after).pop();
      if (r) { const T = window.TravelTeam, tm = T && T.TEAM.find((x) => x.key === r.agent); paintPeek((tm ? tm.name + ": " : "") + tsSummary(r.body)); tsPeek = null; } }
    // The explore path: while the trip has no places yet and Mercury's last word offers no choices of its own.
    const ex = $("#explore-tiles");
    if (ex) {
      const lastRow = rows[rows.length - 1];
      const exploring = current.title === "Exploring ideas" && CFG.STEWARD_LIVE === true && lastRow && lastRow.kind !== "user" && !(Array.isArray(lastRow.chips) && lastRow.chips.length);
      ex.hidden = !exploring; if (exploring) paintExploreTiles();
    }
  }
  // The journey map at the head of the chat (his screenshot 16 Dec 00:18): like a rail line running down the page, a stop
  // for each decision (what was chosen, by whom, when), from the trip's start to now; under it, the button that unfolds
  // the earlier messages. Earlier messages are hidden, not removed, so every card in them still works once unfolded.
  let journeyOpen = new Set(), journeyAll = new Set();
  function paintJourney(ol, rows, earlierIds, decisions) {
    // Pick rows, handoff lines and cards don't all carry a message id: everything above his last message folds.
    const keepFrom = [...ol.children].find((li) => li.dataset && li.dataset.id && !earlierIds.has(li.dataset.id) && rows.some((m) => m.id === li.dataset.id));
    const above = []; for (const li of ol.children) { if (li === keepFrom) break; above.push(li); }
    // A card still waiting for his tap never folds away (it's a decision not yet made).
    const waiting = (li) => [li, ...li.querySelectorAll(".proposal")].some((x) => x._msg && openCards.has(x._msg.id) && !cardDone.has(x._msg.id));
    const fold = earlierIds.size ? above.filter((li) => !waiting(li)) : [];
    const open = journeyOpen.has(current.id);
    for (const li of fold) li.classList.toggle("earlier", !open);
    if (!fold.length && !decisions.length) return;
    const T = window.TravelTeam, who = (k) => { const m = T && T.TEAM.find((x) => x.key === k); return m ? m.name : "You"; };
    const day = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
    // Where things stand (his recording 25 Dec 16:22): the latest choice on each question, newest first, instead of
    // every decision in turn ("Which way: Two neighbourhoods" five times). The full run is one tap away, with repeats
    // gathered ("×5").
    const topicOf = (p) => p.topic ? String(p.topic).replace(/^(Item|Stay): /, "").trim() : "";
    const rowOf = (d) => { const p = d.payload || {}; return { topic: topicOf(p), chosen: String(p.chosen || "decided"), by: p.by || "steward", when: day(p.decided_at || d.created_at) }; };
    const latest = new Map();
    for (const d of decisions) { const r = rowOf(d), k = (r.topic || r.chosen).toLowerCase(); latest.delete(k); latest.set(k, r); }
    const settled = [...latest.values()].reverse();
    const all = journeyAll.has(current.id), SHOW = 4;
    const stand = (r) => el("li", { class: "j-stop j-dec by-" + r.by }, el("span", { class: "j-dot", "aria-hidden": "true" }),
      el("span", { class: "j-text" }, r.topic ? el("span", { class: "j-topic" }, r.topic) : "", el("strong", {}, r.chosen), el("span", { class: "j-sub" }, who(r.by) + (r.when ? " · " + r.when : ""))));
    let list;
    if (all) {
      const runs = [];
      for (const d of decisions) { const r = rowOf(d), last = runs[runs.length - 1];
        if (last && last.topic === r.topic && last.chosen === r.chosen) { last.n += 1; last.when = r.when; } else runs.push({ ...r, n: 1 }); }
      list = [el("li", { class: "j-stop j-start" }, el("span", { class: "j-dot", "aria-hidden": "true" }), el("span", { class: "j-text" }, el("strong", {}, "Trip started"), el("span", { class: "j-sub" }, rows[0] ? day(rows[0].created_at) : ""))),
        ...runs.map((r) => { const li = stand(r); if (r.n > 1) li.querySelector("strong").append(el("span", { class: "j-times" }, " ×" + r.n)); return li; })];
    } else list = settled.slice(0, SHOW).map(stand);
    const allBtn = decisions.length > Math.min(SHOW, settled.length) || all ? el("button", { type: "button", class: "link j-all", "aria-expanded": all ? "true" : "false" },
      all ? "Show where things stand" : "All " + decisions.length + (decisions.length === 1 ? " decision" : " decisions") + (settled.length > SHOW ? " · " + (settled.length - SHOW) + " more settled" : "")) : "";
    if (allBtn) allBtn.addEventListener("click", () => { if (journeyAll.has(current.id)) journeyAll.delete(current.id); else journeyAll.add(current.id); loadThread(); });
    const btn = fold.length ? el("button", { type: "button", class: "secondary small j-toggle", "aria-expanded": open ? "true" : "false" }, open ? "Fold the earlier chat" : "Show the earlier chat (" + fold.filter((li) => li.classList.contains("msg") || li.classList.contains("proposal")).length + ")") : "";
    if (btn) btn.addEventListener("click", () => { if (journeyOpen.has(current.id)) journeyOpen.delete(current.id); else journeyOpen.add(current.id); loadThread(); });
    const map = el("li", { class: "journey" + (all ? " j-full" : ""), "aria-label": "Where the trip stands" },
      el("div", { class: "j-head" }, el("span", { class: "j-title" }, all ? "The journey so far" : "Where things stand"),
        el("span", { class: "j-count" }, settled.length ? settled.length + " settled" : "Nothing settled yet")),
      list.length ? el("ol", { class: "j-line" }, ...list) : el("p", { class: "muted small" }, "As you and the team decide things, they show here."),
      el("div", { class: "j-foot" }, allBtn, btn));
    ol.prepend(map);
  }
  // Mercury's proposals (D-558): a card that writes nothing until the owner taps it; then the page writes the record with
  // the owner's own sign-in (row security applies) and tells Mercury in the thread, so the chat carries on.
  const foldName = (v) => String(v || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  // A person Mercury proposed for this trip: found among the owner's travelers by name, or saved as new; then ticked as
  // going in the trip's brief (read fresh, so nothing else in it changes). The owner's own sign-in does both.
  async function addTraveler(p) {
    const match = (travelerRows || []).find((t) => foldName(t.first_name) === foldName(p.first_name) && (!p.last_name || foldName(t.last_name) === foldName(p.last_name)));
    let id = match && match.id;
    if (!id) {
      id = crypto.randomUUID();
      const row = { id, first_name: p.first_name }; if (p.last_name) row.last_name = p.last_name; if (p.nationality) row.nationality = p.nationality;
      const w = await sb.from("travellers").insert(row); if (w.error) return { error: w.error };
    }
    if (p.on_trip === false) return { said: "Saved " + p.first_name + " as a traveler." };
    const cur = await sb.from("trip_items").select("id, payload").eq("trip_id", current.id).eq("kind", "brief").maybeSingle();
    if (cur.error) return { error: cur.error };
    const payload = Object.assign({ v: 1 }, (cur.data && cur.data.payload) || {});
    const who = Array.isArray(payload.who) ? payload.who.slice() : [];
    if (!who.includes(id)) who.push(id);
    payload.who = who;
    const w = cur.data ? await sb.from("trip_items").update({ payload }).eq("id", cur.data.id) : await sb.from("trip_items").insert({ trip_id: current.id, kind: "brief", payload });
    if (w.error) return { error: w.error };
    await loadTravellers(); await loadTrips(); current = trips.find((t) => t.id === current.id) || current;
    const bp = (briefs[current.id] || {}).payload || {}; fillBrief(bp, true); paintDocs(bp); paintWallet(bp); dotTab("wallet");
    return { said: "Added " + p.first_name + " to the trip" + (match ? "." : " as a new traveler.") };
  }
  // What a yes does, the same for a tap and for a typed answer: written with the owner's own sign-in.
  // A book card's part of the trip, as the itinerary keeps it.
  // The card's other links and its price go with it, so the itinerary shows what the card did (his test 12 Dec 00:47:
  // "only Booking link and no price and avails check summarized, no secondary links").
  // The hotel's own website among the links (his ask 13 Dec 20:21: "the website for each property ... for alt booking options
  // and detailed overviews"); where the card has none, a web search for it, opened by him.
  function withSite(alts, p) {
    const list = (alts || []).slice(), host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (_) { return ""; } };
    const site = p && safeLink(p.site);
    if (site) { if (!list.some((a) => host(a.url) === host(site))) list.push({ url: site, label: "Hotel's website" }); }
    else if (p && p.by === "stay" && p.leg && !list.some((a) => /own site|website/i.test(a.label || ""))) list.push({ url: "https://www.google.com/search?q=" + encodeURIComponent(String(p.leg).replace(/, /, " ") + " hotel official website"), label: "Find its website" });
    return list;
  }
  function bookLeg(p, body) {
    const url = safeLink(p.url), part = typeof p.part === "string" && p.part ? p.part.slice(0, 120) : "";
    const alts = withSite([p.alt, p.alt2].filter((a) => a && safeLink(a.url)).map((a) => ({ url: safeLink(a.url), label: String(a.label || "Compare").slice(0, 80) })), p);
    const price = p.from === "team" ? pickPrice({ payload: p, body: body || "" }) : "", status = p.from === "team" ? priceState(p, body || "") : null;
    const social = socialOf(p.social);
    return { title: p.leg, by: p.by, day: Number.isInteger(p.day) ? p.day : null, ...(cleanEvent(p.event) ? { event: cleanEvent(p.event) } : {}), book: url ? { url, label: p.label || "" } : null, ...(part ? { part } : {}), ...(social.length ? { social } : {}), ...(alts.length ? { alts } : {}), ...(price ? { price } : {}), ...(status ? { status } : {}), ...(Number.isInteger(p.rooms) && p.rooms > 1 ? { rooms: p.rooms } : {}) };
  }
  async function doCard(p, opt) {
    if (p.type === "traveler") return addTraveler(p);
    // Sending the trip to the planning team from the chat (his direction, 15 Nov 13:41 and 13:54 ET): the same share the
    // Trip tab makes, with the owner's sign-in, and never a second live one.
    if (p.type === "share") {
      if (!shareLive) { const { error } = await sb.from("planner_shares").insert({ trip_id: current.id }); if (error) return { error, said: "" }; }
      await loadShare(); dotTab("trip");
      return { error: null, said: "Yes, send it to the planning team." };
    }
    if (p.type === "pick") return pickOption(p.option);
    // A hotel or ticket card Mercury says a typed message answered (his test 11 Dec 23:26: "This card needs the latest version"
    // after the add was retyped): the same as its Add to trip tap.
    if (p.type === "book") {
      if (p.from !== "team") return { error: null, said: "I'll book " + p.leg + " later." };
      const m0 = [...cardRows.values()].find((x) => x.payload === p);
      const r = await addItem(bookLeg(p, m0 && m0.body));
      return { error: r.error, said: "Add " + p.leg + " to the trip; I'll book it later." };
    }
    if (p.type === "choice") {   // a direction for the trip, saved as a decision item; it books nothing
      const o = (p.options || [])[opt - 1]; if (!o) return { error: { message: "pick one of the options" }, said: "" };
      const payload = { v: 1, topic: p.topic, chosen: o.label, tradeoff: o.tradeoff, options: p.options.map((x) => x.label), by: p.by, decided_at: new Date().toISOString() };
      const { error } = await sb.from("trip_items").insert({ trip_id: current.id, kind: "decision", payload });
      if (!error) { await loadItems(); dotTab("trip"); }
      return { error, said: p.topic + ": " + o.label + "." };
    }
    if (p.type === "pref") {
      const cur = await sb.from("prefs").select("items").eq("section", p.section).maybeSingle();
      const items = ((cur.data && cur.data.items) || []).concat([{ label: p.line }]);
      const { error } = await sb.from("prefs").upsert({ user_id: user.id, section: p.section, items, updated_at: new Date().toISOString() }, { onConflict: "user_id,section" });
      return { error, said: "Saved to my preferences: " + p.line };
    }
    if (p.type === "home") {
      const cur = await sb.from("profiles").select("display_name").maybeSingle();
      const name = (cur.data && cur.data.display_name) || (user.email || "Me").split("@")[0];
      const { error } = await sb.from("profiles").upsert({ user_id: user.id, display_name: name, home_city: p.city, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      return { error, said: "Saved " + p.city + " as my home city." };
    }
    // A card this copy of the page doesn't know (his test 15 Nov 15:11 ET): the server is newer than the open page.
    return { error: { message: "This card needs the latest version of the page. Reload the page, then tap it again." }, said: "" };
  }
  const noSaid = (p) => p.type === "traveler" ? "Not " + p.first_name + " for now." : p.type === "choice" ? p.topic + ": not decided yet." : p.type === "pick" ? "Not " + p.option + " yet." : p.type === "share" ? "Not sending it yet." : "Not now.";
  // Mercury said which open cards his typed message answered: do what the taps would have, and tell Mercury nothing more.
  async function applyAnswers(answered) {
    const note = $("#talk-note");
    for (const a of answered || []) {
      const m = cardRows.get(a.id); if (!m || cardDone.has(a.id)) continue;
      if (a.answer === "no") { cardDone.set(a.id, noSaid(m.payload || {})); continue; }
      const r = await doCard(m.payload || {}, a.option);
      if (r.error) { note.textContent = explain(r.error); continue; }
      cardDone.set(a.id, r.said);
    }
  }
  function proposalCard(m, open) {
    const p = m.payload || {}, mine = current && user && current.owner === user.id;
    const T = window.TravelTeam, tm = T && T.TEAM.find((x) => x.key === (((p.type === "choice" || p.type === "book") && p.by) || m.agent || "steward"));   // a choice or book card is Mercury's in the store, from p.by
    const who = tm ? tm.name + " · " + (tm.key === "steward" ? "Travel agent" : tm.role) : "Mercury · Travel agent";
    const badge = p.type === "choice" || p.type === "pick" ? "to decide" : p.type === "share" ? "to send" : p.type === "book" ? "to book" : p.type === "traveler" && p.on_trip !== false ? "who's going" : "to save";
    const li = el("li", { class: "msg agent proposal" + (p.type === "choice" ? " choice" : "") + (typeof m.agent === "string" && /^[a-z]+$/.test(m.agent) ? " by-" + m.agent : ""), ...(p.type === "book" && typeof p.part === "string" && p.part ? { "data-part": p.part.slice(0, 120).toLowerCase(), "data-leg": String(p.leg || "").toLowerCase(), "data-name": String(p.leg || "").slice(0, 120) } : {}) }, el("div", { class: "msg-who" }, who + " ", el("span", { class: "badge-prop" }, badge), p.outside ? el("span", { class: "badge-outside", title: String(p.outside) }, "outside your search") : ""), richBody(m.body, p.type === "book" && p.from === "team"));
    li._msg = m;
    if (p.type === "choice") li.append(el("ol", { class: "choice-opts" }, ...(p.options || []).map((o) => el("li", {}, el("strong", {}, o.label), " ", el("span", { class: "muted" }, o.tradeoff)))),
      el("p", { class: "muted small" }, "General, not yet checked. Choosing sets the direction; nothing is booked."));
    if (p.type === "traveler") li.append(el("p", { class: "muted small" }, "Only add people who've agreed to be on the pilot, as the notice asks."));
    if (p.type === "pick") li.append(el("p", { class: "muted small" }, "Nothing is booked. Each part shows Tentative on the itinerary until its booking is on the trip."));
    if (p.type === "book") li.append(el("p", { class: "muted small book-note" }, "Nothing is booked for you: you book and pay on the seller's page."));
    if (p.type === "share") li.append(el("p", { class: "muted small" }, "The planner reads the trip in the store and every read is logged on the Trip tab. You can stop sharing there any time."));
    // A hotel or ticket card keeps its links once answered or closed (his test 12 Dec 13:15: "removes the booking options in
    // the chat once selected. Should maintain there as well"); only the add and not-now buttons go.
    const keepLinks = () => {
      if (p.type !== "book") return;
      const u0 = safeLink(p.url), links = [u0 ? extLink(u0, /^Book: /.test(p.label || "") ? "Book now · " + p.label.slice(6) : /^Check price on /.test(p.label || "") ? p.label : "Book now", "chip yes book-link") : "",
        ...withSite([p.alt, p.alt2].filter((a) => a && safeLink(a.url)).map((a) => ({ url: safeLink(a.url), label: String(a.label || "Compare").slice(0, 80) })), p).map((a) => extLink(a.url, a.label, "chip"))].filter(Boolean);
      if (links.length) li.append(el("div", { class: "chips kept-links" }, ...links));
    };
    if (cardDone.has(m.id)) { li.classList.add("done"); li.append(el("p", { class: "small card-done" }, cardDone.get(m.id))); keepLinks(); return li; }
    if (!open || !mine || $("#talk-text").disabled) { keepLinks(); return li; }
    openCards.add(m.id); cardRows.set(m.id, m);
    const note = $("#talk-note");
    // Mercury hears back once every open card is answered, in one message, so "me, Ally and Sam" is three taps and one reply.
    const finish = (said) => {
      cardDone.set(m.id, said); tapped.set(m.id, said);
      if ([...openCards].some((id) => !cardDone.has(id) && !settledByPart(id))) { loadThread(); return; }
      const group = [...cardRows.keys()].filter((id) => tapped.has(id)).map((id) => tapped.get(id)); tapped.clear();   // in card order
      // His test 11 Dec 16:40: a hotel chosen for one stay should move the team on to the next stay that has none.
      const next = nextOpenStay();
      sendTalk(group.join(" ") + (next && /to the trip/.test(group.join(" ")) ? " Next, find hotels for " + next + "." : ""));
    };
    const no = el("button", { type: "button", class: "chip" }, "Not now");
    // Booking from the chat (his test 16 Nov 22:01 ET): the seller's link from the plan, then I've booked this, which fills
    // the Wallet's booking form from the plan's part for him to check and save.
    // Two ways forward for each item (his ask 16 Nov 22:28 ET): add it to the trip as Tentative, or book it now on the
    // seller's page and then confirm (I've booked this) or confirm later. A plan part is already on the itinerary once the
    // option is picked; an item the team suggested goes on it when added, marked not yet checked.
    if (p.type === "book") {
      const url = safeLink(p.url), fromPlan = p.from !== "team";
      const part = typeof p.part === "string" && p.part ? p.part.slice(0, 120) : "";
      const leg = bookLeg(p, m.body);
      // A hotel for one of the plan's stays (his test 11 Dec 14:54): once a hotel is on the trip for that stay, the other
      // picks for it say so and offer a swap; picks for the other stays stay open.
      const onPart = part ? partChosen.get(part.toLowerCase()) : null;
      const add = el("button", { type: "button", class: "chip" }, fromPlan ? "Book later" : onPart && onPart.toLowerCase() !== String(p.leg).toLowerCase() ? "Swap in for " + part.replace(/,\s*\d+\s+nights?$/i, "") : "Add to trip");
      if (onPart) li.append(el("p", { class: "small part-note" }, onPart.toLowerCase() === String(p.leg).toLowerCase() ? "On the trip for " + part + "." : part + " already has " + onPart.replace(/, [^,]+$/, "") + ". Swap in replaces it."));
      // A live-rate pick names the seller and total on the button (his ask 17 Nov 13:28 ET: the cheaper of seller or hotel).
      const go = url ? extLink(url, /^Book: /.test(p.label || "") ? "Book now · " + p.label.slice(6) : /^Check price on /.test(p.label || "") ? p.label : "Book now", "chip yes book-link") : "";
      if (go && go.dataset) go.dataset.leg = p.leg;
      const done = el("button", { type: "button", class: "chip yes" }, "I've booked this");
      const later = el("button", { type: "button", class: "chip" }, "Confirm later");
      // A teammate's pick (live research) carries a second link and its sources (his ruling 17 Nov 09:21 ET).
      const alt = p.alt && safeLink(p.alt.url) ? extLink(safeLink(p.alt.url), p.alt.label || "Compare", "chip") : "";
      if (alt && alt.dataset) alt.dataset.leg = p.leg;
      const alt2 = p.alt2 && safeLink(p.alt2.url) ? extLink(safeLink(p.alt2.url), p.alt2.label || "Hotel's own site", "chip") : "";   // the hotel's own site, beside Booking.com and Google (his choice 11 Dec 17:28)
      const siteChip = (() => { const extra = withSite([p.alt, p.alt2].filter((a) => a && safeLink(a.url)).map((a) => ({ url: safeLink(a.url), label: a.label || "" })), p).slice([p.alt, p.alt2].filter((a) => a && safeLink(a.url)).length); return extra.length ? extLink(extra[0].url, extra[0].label, "chip") : ""; })();
      const want = ["dining", "events", "around"].includes(p.by) ? el("button", { type: "button", class: "chip want-btn" }, "Want to try") : "";
      if (want) want.addEventListener("click", async () => {
        want.disabled = true; const r = await wantToTry(p, m.body);
        if (r.error) { want.disabled = false; note.textContent = missingTable(r.error) ? "Places lists come with the next version of the notice." : explain(r.error); return; }
        want.textContent = r.already ? "On your " + r.already + " list" : "Saved to " + (p.by === "dining" ? "Food & drink" : "Sights & events") + " ✓";
      });
      const row = el("div", { class: "chips" }, add, go, alt, alt2, siteChip, want, no), after = el("div", { class: "chips" }, done, later);
      const srcs = (Array.isArray(p.src) ? p.src : []).map(safeLink).filter(Boolean);
      if (srcs.length) li.append(el("p", { class: "muted small srcs" }, "From: ", ...srcs.flatMap((u, i) => [i ? " · " : "", extLink(u, (() => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (_) { return "source"; } })(), "")])));
      const lockAll = () => [add, no, done, later].forEach((b) => { b.disabled = true; });
      add.addEventListener("click", async () => {
        lockAll();
        if (!fromPlan) { const r = await addItem(leg); if (r.error) { [add, no].forEach((b) => { b.disabled = false; }); note.textContent = explain(r.error); return; } }
        finish(fromPlan ? "I'll book " + p.leg + " later." : "Add " + p.leg + " to the trip; I'll book it later.");
      });
      if (go) go.addEventListener("click", async () => {
        if (!fromPlan) await addItem(leg);
        row.replaceWith(after);
      });
      // I've booked this saves the booking here, in the chat (his test 16 Nov 23:28 ET: the jump to the Wallet form left him
      // with a half-filled form and nothing added). The seller is asked when the link was a search (Google), never guessed.
      done.addEventListener("click", () => {
        done.disabled = true; later.disabled = true;
        const host = (() => { try { return new URL(url || "").hostname.replace(/^www\./, ""); } catch (_) { return ""; } })();
        const seller = /(^|\.)google\./.test(host) || !host ? "" : (SELLER_NAME[host] || host);
        const [d1, d2] = bookingDates(p, leg);
        const vendor = el("input", { name: "vendor", maxlength: "80", required: "", value: seller, placeholder: p.by === "air" ? "the airline you booked with" : p.by === "stay" ? "the hotel, or the site you booked on" : "who you booked with" });
        const amount = el("input", { type: "number", name: "amount", min: "0", step: "0.01", inputmode: "decimal", placeholder: "optional" });
        const cur = el("input", { name: "currency", maxlength: "3", value: "USD", autocapitalize: "characters" });
        const save = el("button", { type: "submit", class: "chip yes" }, "Save booking");
        const form = el("form", { class: "booked-form stack", autocomplete: "off" },
          el("div", { class: "row" }, el("label", { class: "field" }, "Booked with", vendor), el("label", { class: "field" }, "Amount", amount), el("label", { class: "field" }, "Currency", cur)),
          el("p", { class: "muted small" }, (d1 ? fmtDate(d1) + (d2 && d2 !== d1 ? " to " + fmtDate(d2) : "") + ". " : "") + "Leave out booking references and ticket numbers: they stay in the seller's email."),
          el("div", { class: "chips" }, save, later));
        later.disabled = false;
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const v = vendor.value.trim(), a = amount.value.trim() === "" ? null : Number(amount.value), c = a === null ? null : (cur.value.trim().toUpperCase() || null);
          if (!v) { vendor.focus(); return; }
          if (a !== null && (!c || !/^[A-Z]{3}$/.test(c))) { note.textContent = "Currency is a three-letter code, like USD or EUR."; return; }
          const nk = neverKept(v); if (nk) { note.textContent = "Not saved: this looks like " + nk + ", which the pilot never keeps."; return; }
          save.disabled = true;
          const r = await sb.from("bookings").insert({ trip_id: current.id, kind: LEG_BOOK_KIND[p.by] || "other", vendor: v, title: String(p.leg).slice(0, 120), date_from: d1 || null, date_to: d2 || null, amount: a, currency: c, status: "booked" });
          if (r.error) { save.disabled = false; note.textContent = explain(r.error); return; }
          lockAll(); save.disabled = true;
          finish("I've booked " + p.leg + " with " + v + ".");
          paintBookings(); dotTab("trip");
        });
        after.replaceWith(form); vendor.value ? amount.focus() : vendor.focus();
      });
      later.addEventListener("click", () => { lockAll(); finish("I've started booking " + p.leg + "; I'll confirm later."); });
      no.addEventListener("click", () => { lockAll(); finish("Not " + p.leg + " for now."); });
      li.append(row);
      return li;
    }
    const picks = p.type === "choice" ? (p.options || []).map((o, i) => el("button", { type: "button", class: "chip yes", "data-opt": String(i + 1) }, o.label))
      : [el("button", { type: "button", class: "chip yes" }, p.type === "traveler" ? (p.on_trip === false ? "Save" : "Add to trip") : p.type === "share" ? "Send to the team" : p.type === "pick" ? "Go with it" : "Save")];
    const all = [...picks, no], lock = (v) => all.forEach((b) => { b.disabled = v; });
    picks.forEach((b, i) => b.addEventListener("click", async () => {
      lock(true);
      const { error, said } = await doCard(p, i + 1);
      if (error) { lock(false); note.textContent = explain(error); return; }
      finish(said);
    }));
    no.addEventListener("click", () => { lock(true); finish(noSaid(p)); });
    li.append(el("div", { class: "chips" }, ...all));
    return li;
  }
  // The never-kept check, on the page too (overnight runs, 10 Nov): a message carrying such a value never leaves the
  // phone, and the reason is named. The same patterns as the database and the function; it works by pattern.
  function neverKept(raw) {
    const t = String(raw).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, " ").replace(/\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)?)?/g, " ");
    if (/(\d[ -]?){8,}\d/.test(t)) return "a long number (card, account or document number)";
    if (/(^|[^a-z])[a-z]{1,2}\d{6,9}([^0-9]|$)/i.test(t)) return "a passport-shaped number";
    if (/(password|passcode|\bpin\b|\bcvv\b|\bcvc\b)\s*[:=]?\s*\S/i.test(t)) return "a password or code";
    if (/(\bapt\b\.?|\bunit\b|\bsuite\b|\bflat\b|#)\s*\d/i.test(t)) return "a unit number in an address";
    return null;
  }
  let researching = null, researchPoll = null, researchDone = null;
  // His test 10 Dec (10:26): the bar went when the picks landed, with nothing to say the search was done. It now ends in a
  // finished state (full bar, how many picks, a link down to them) that stays until his next message or he closes it.
  // His test 10 Dec: no bar showed, and the picks appeared only after a refresh. The bar now sits above the input, where it
  // can't scroll away, and the page also watches for the teammate's reply in the store, so the picks arrive even if the
  // phone drops the long request (Safari on a phone can, when the screen locks or the network changes).
  async function researchArrived(tripId, agent, since) {
    const { data } = await sb.from("messages").select("id").eq("trip_id", tripId).eq("agent", agent).is("author", null).gt("created_at", since).limit(1);
    return !!(data && data.length);
  }
  function endResearch() {
    researching = null; if (researchPoll) { clearInterval(researchPoll); researchPoll = null; } paintResearch();
  }
  async function runResearch(r) {
    if (researching || !current) return;
    researching = r; const tripId = current.id;
    // Server time of the newest message on screen (the hand-off note included), so the check never mistakes it for the picks.
    const since = r.since = (lastThread || []).reduce((m, x) => (x.created_at > m ? x.created_at : m), new Date(Date.now() - 60000).toISOString());
    r.t0 = Date.now(); paintResearch();
    let done = false;
    const finish = async () => {
      if (done) return; done = true;
      if (current && current.id === tripId) { try { await loadThread(); } catch (e) { /* the thread reloads on the next visit */ } }
      const fresh = (lastThread || []).filter((m) => m.created_at > since && !m.author);
      const reply = fresh.find((m) => m.agent === r.agent);
      const picks = fresh.filter((m) => m.kind === "proposal" && m.payload && m.payload.by === r.agent).length;
      researchDone = { name: r.name || "The team", agent: r.agent, picks, firstId: reply ? reply.id : null, ok: !!reply };
      endResearch(); dotTab("chat");
      if (reply) { const li = document.querySelector('#thread li[data-id="' + reply.id + '"]'); if (li) li.scrollIntoView({ inline: "nearest", behavior: "smooth", block: "start", inline: "nearest" }); }
    };
    r.finish = finish;
    const check = async () => { if (done || !current || current.id !== tripId) return; try { if (await researchArrived(tripId, r.agent, since)) { await new Promise((ok) => setTimeout(ok, 3000)); await finish(); } } catch (e) { /* the next check tries again */ } };
    researchPoll = setInterval(check, 10000);
    const { error } = await sb.functions.invoke("steward-chat", { body: { trip_id: tripId, research: { agent: r.agent, question: r.question } } });
    if (done) return;
    const st = error && error.context && error.context.status;
    if (!error) { await finish(); return; }
    if (st === 429) { done = true; endResearch(); $("#talk-note").textContent = "That's today's live searches for this trip. The team can look again tomorrow."; return; }
    // The request failed on the phone's side, but the search may still finish on the server: keep watching for 3 minutes.
    while (!done && Date.now() - r.t0 < 180000) { await new Promise((ok) => setTimeout(ok, 5000)); await check(); }
    // His test 11 Dec 11:42: the picks landed, yet the bar said she couldn't finish. A phone back from sleep runs this
    // loop's last check before its network is up, and a failed check was read as no reply. Before saying it failed, look
    // again a few times, and read the thread itself: a reply from her since the ask means it finished.
    for (let i = 0; !done && i < 4; i++) {
      try { if (await researchArrived(tripId, r.agent, since)) { await finish(); break; } } catch (e) { /* network still waking */ }
      if (i < 3) await new Promise((ok) => setTimeout(ok, 4000));
    }
    if (done) return;
    if (current && current.id === tripId) { try { await loadThread(); } catch (e) { /* below */ } }
    if (!done && (lastThread || []).some((m) => m.created_at > since && !m.author && m.agent === r.agent)) { await finish(); return; }
    if (done) return;
    done = true; researchDone = { name: r.name || "The team", agent: r.agent, picks: 0, firstId: null, ok: false, failed: true }; endResearch();
    if (current && current.id === tripId) { $("#talk-note").textContent = (r.name || "The team") + " couldn't finish the search just now. Ask again in a minute."; await loadThread(); }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && researching && current) { const r = researching; researchArrived(current.id, r.agent, r.since).then((ok) => { if (ok && researching === r && r.finish) r.finish(); }).catch(() => {}); } });
  // A progress bar while a teammate searches (his ask 17 Nov 22:50 ET). The function answers once, at the end, so the bar
  // and its steps follow the clock (a run takes about a minute), not the search itself; it says so, and it fills on done.
  const RESEARCH_STEPS = [[0, "Searching the guides"], [18, "Reading the pages"], [40, "Choosing picks"], [58, "Getting live rates"], [80, "Nearly there"]];
  let researchTick = null;
  function paintResearch() {
    const box = $("#talk-progress"); if (!box) return;
    box.replaceChildren();
    if (!researching) {
      if (researchTick) { clearInterval(researchTick); researchTick = null; }
      if (!researchDone) { box.hidden = true; return; }
      const d = researchDone, T0 = window.TravelTeam, tm0 = T0 ? T0.TEAM.find((x) => x.key === d.agent) : null, who = tm0 ? tm0.name : d.name;
      const what = d.failed ? who + " couldn't finish this search" : d.picks ? who + " is done: " + d.picks + (d.picks === 1 ? " pick" : " picks") + " in the chat" : who + " is done: the reply is in the chat";
      const go = d.firstId ? el("button", { type: "button", class: "linkish", onclick: () => { const li = document.querySelector('#thread li[data-id="' + d.firstId + '"]'); if (li) li.scrollIntoView({ inline: "nearest", behavior: "smooth", block: "start", inline: "nearest" }); } }, "Show me") : null;
      const close = el("button", { type: "button", class: "linkish rbar-close", "aria-label": "Close", onclick: () => { researchDone = null; paintResearch(); } }, "×");
      box.append(el("div", { class: "researching small rdone" + (d.failed ? " rfail" : ""), role: "status" },
        el("div", { class: "rbar-head" }, el("strong", {}, (d.failed ? "! " : "✓ ") + what), go ? " · " : "", go || "", close),
        el("div", { class: "rbar" }, el("div", { class: "rbar-fill", style: "width:100%" }))));
      box.hidden = false; return;
    }
    box.hidden = false;
    researching.t0 = researching.t0 || Date.now();
    const T = window.TravelTeam, tm = T ? T.TEAM.find((x) => x.key === researching.agent) : null;
    const steps = RESEARCH_STEPS.filter(([, l]) => researching.agent === "stay" || l !== "Getting live rates");
    const bar = el("div", { class: "rbar-fill" }), step = el("span", { class: "rbar-step" }), secs = el("span", { class: "muted" });
    const track = el("div", { class: "rbar", role: "progressbar", "aria-label": "Search progress (estimated)", "aria-valuemin": "0", "aria-valuemax": "100" }, bar);
    const li = el("div", { class: "researching small", "aria-live": "polite" },
      el("div", { class: "rbar-head" }, el("strong", {}, (tm ? tm.name : researching.name || "The team") + " is searching"), " · ", step, el("span", { class: "rbar-time" }, secs)),
      track, el("div", { class: "muted rbar-note" }, "Usually one to two minutes. The bar is an estimate; the picks appear in the chat when the search is done."));
    const tick = () => {
      const t = (Date.now() - researching.t0) / 1000, pct = Math.min(95, Math.round(100 * (1 - Math.exp(-t / 35))));
      bar.style.width = pct + "%"; track.setAttribute("aria-valuenow", String(pct));
      const cur = steps.filter(([at]) => t >= at).pop(); if (step.textContent !== cur[1]) step.textContent = cur[1];
      secs.textContent = Math.floor(t) + "s";
    };
    tick(); if (researchTick) clearInterval(researchTick); researchTick = setInterval(() => { if (!researching || !li.isConnected) return; tick(); }, 500);
    box.append(li);
  }
  // Message and card text laid out for reading (his ask 17 Nov 22:50 ET): a pick's name as a heading, its facts as labelled
  // rows, rates and lists as bullets, the caveat small at the foot. Text only (textContent), never HTML from the model.
  const ROW_LABELS = /^(Still open|Sources|Tradeoff|Price|Nearby|Named by|Live rates(?: \([^)]*\))?|Control [^:]{4,40})\s*:\s*(.+)$/;
  const hostName = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (_) { return "source"; } };
  function richBody(text, pick) {
    const box = el("div", { class: "msg-body rich" });
    const lines = String(text || "").split(/\n/);
    let list = null;
    lines.forEach((raw, i) => {
      const line = raw.trim(); if (!line) { list = null; return; }
      if (pick && i === 0) {
        const cut = line.indexOf(" · ");
        box.append(el("div", { class: "pick-name" }, cut > 0 ? line.slice(0, cut) : line), cut > 0 ? el("div", { class: "pick-meta muted small" }, line.slice(cut + 3)) : "");
        return;
      }
      if (/^(Not yet checked|All-in means)/.test(line)) { box.append(el("p", { class: "pick-foot muted small" }, line)); return; }
      if (/^[-•]\s+/.test(line)) { if (!list) { list = el("ul", { class: "rich-list" }); box.append(list); } list.append(el("li", {}, line.replace(/^[-•]\s+/, ""))); return; }
      list = null;
      const m = line.match(ROW_LABELS);
      if (!m) { box.append(el("p", {}, line)); return; }
      const ctlw = /^Control /.test(m[1]);
      const lab = ctlw ? "Control week" : m[1].replace(/ \(.*$/, ""), detail = ctlw ? m[1].slice(8) : (m[1].match(/\(([^)]*)\)/) || [])[1], val = m[2];
      const row = el("div", { class: "kv" }, el("div", { class: "k" }, lab, detail ? el("span", { class: "k-sub" }, " " + detail) : ""));
      if (lab === "Sources") {
        const links = val.split(/\s+/).map(safeLink).filter(Boolean);
        row.append(el("div", { class: "v small" }, ...links.flatMap((u, j) => [j ? " · " : "", extLink(u, hostName(u), "")])));
      } else if (lab === "Live rates" || lab === "Nearby" || lab === "Named by" || lab === "Still open") {
        let parts = val.split(lab === "Live rates" ? / · / : lab === "Still open" || /;\s/.test(val) ? /;\s+/ : /,\s+/).map((x) => x.trim()).filter(Boolean);
        // A place and its distance stay on one line (his test 11 Dec: "Odéon metro station" and "about 5 min on foot" were
        // two bullets). Older cards join places with commas, so a part that is only a distance joins the place before it.
        if (lab === "Nearby") parts = parts.reduce((a, x) => { if (a.length && /^(about|around|under|over|less than|a few|on site|next door|steps|\d)/i.test(x)) a[a.length - 1] += " · " + x; else a.push(x); return a; }, []);
        row.append(parts.length > 1 ? el("ul", { class: "v rich-list" }, ...parts.map((x) => el("li", {}, x.replace(/\.$/, "")))) : el("div", { class: "v" }, val));
      } else row.append(el("div", { class: "v" }, val));
      box.append(row);
    });
    return box;
  }
  let talking = false;
  // A photo of a departure board or sign (P-19 pilot, his yes 8 Dec): shrunk on the phone to at most 1568 px, sent with
  // one message and never stored; the thread keeps the words, marked with a camera.
  let talkPhoto = null;
  function clearPhoto() { talkPhoto = null; const c = $("#talk-photo-chip"); if (c) c.hidden = true; const f = $("#talk-photo-file"); if (f) f.value = ""; }
  async function readPhoto(file) {
    const note = $("#talk-note");
    if (!file || !/^image\//.test(file.type)) { note.textContent = "That isn't a photo."; return; }
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      const url = cv.toDataURL("image/jpeg", 0.82), data = url.slice(url.indexOf(",") + 1);
      if (data.length > 1990000) { note.textContent = "That photo is too large to send. Try again closer to the board."; return; }
      talkPhoto = { media_type: "image/jpeg", data };
      $("#talk-photo-thumb").src = url; $("#talk-photo-chip").hidden = false; note.textContent = "";
    } catch (_) { note.textContent = "That photo couldn't be opened here. Try another, or take it again."; }
  }
  async function sendTalk(text) {
    text = (text || "").trim();
    const note = $("#talk-note");
    if (talkPhoto && !talking && current) text = "📷 " + (text || "Where and when is my train?");
    if (!text || talking || !current) return;
    if (researchDone) { researchDone = null; paintResearch(); }
    const nk = neverKept(text);
    if (nk) { note.textContent = "Not sent: this looks like " + nk + ", which the pilot never keeps. Reword it and try again."; return; }
    talking = true; $("#talk-form button").disabled = true; note.textContent = tabsOn ? "The team is thinking…" : "Mercury is thinking…"; paintRail(lastThread, true);
    const open_cards = [...openCards].filter((id) => !cardDone.has(id));
    const image = talkPhoto;
    if (image) note.textContent = (tabsOn ? "The team is" : "Mercury is") + " reading your photo…";
    const { data, error } = await sb.functions.invoke("steward-chat", { body: { trip_id: current.id, text, open_cards, ...(image ? { image } : {}) } });
    talking = false; $("#talk-form button").disabled = false; paintRail(lastThread, false);
    if (error) {
      const st = error.context && error.context.status;
      let why = "Mercury couldn't answer just now. Try again in a minute.";
      if (st === 503) why = "Mercury isn't switched on yet. The brief below still works, and the planner reads it when you send the trip.";
      else if (st === 404) why = "Mercury couldn't find this trip. Go back to All trips and open it again.";
      else if (st === 400) why = "That message wasn't sent: it was empty, too long, or looked like a number or code the pilot never keeps. Reword it and try again.";
      else if (st === 403) why = "Only the trip's owner and editors can write here.";
      else if (st === 429) why = "That's today's limit for messages. Try again tomorrow.";
      try { const b = error.context && typeof error.context.json === "function" ? await error.context.clone().json() : null; if (b && typeof b.error === "string" && st !== 400) why = b.error; } catch (_) { /* keep ours */ }
      note.textContent = why;
      return;
    }
    note.textContent = ""; $("#talk-text").value = ""; clearPhoto();
    if (data && Array.isArray(data.answered) && data.answered.length) await applyAnswers(data.answered);
    await loadThread();
    const said = [];
    // Step 2: a question flagged for the planning team shows on the Trip tab until its answer is posted here.
    if (data && data.checks_failed) { said.push("That question couldn't be passed to the planning team just now. Ask again in a minute."); note.textContent = said.join(" "); }
    if (data && data.checks_added > 0) { await loadItems(); said.push(data.checks_added === 1 ? "A question is with the planning team; the answer comes back here (see Trip)." : data.checks_added + " questions are with the planning team; the answers come back here (see Trip).");
      if (!shareLive) said.push("The team can only answer once you send the trip to the planner (Trip tab)."); dotTab("trip"); note.textContent = said.join(" "); }
    if (data && data.packing_changed) { await loadItems(); said.push(tabsOn ? "Atlas updated your Suitcase." : "Atlas updated the packing list below."); dotTab("suitcase"); note.textContent = said.join(" "); }
    if (data && (data.brief_changed || data.dates_changed)) {
      await loadTrips(); current = trips.find((t) => t.id === current.id) || current;
      const bp = (briefs[current.id] || {}).payload || {};
      fillBrief(bp, !$("#brief button[type=submit]").disabled); paintDocs(bp); paintWallet(bp); paintTicket(); dotTab("trip");
      // Say only what changed (his phone, 11 Nov: "name and dates" when only the name was set).
      const tc = data.title_changed, ds = data.dates_set;
      said.push(tc && ds ? "Mercury set the trip's name and dates. Edit trip changes them."
        : ds ? "Mercury set the trip's dates. Edit trip changes them."
        : tc ? "Mercury named the trip. Edit trip changes it."
        : data.dates_changed ? "Mercury updated the trip. Edit trip changes it." : tabsOn ? "Mercury updated the brief in the Trip tab." : "Mercury updated the brief below.");
      note.textContent = said.join(" ");   // both notes when Atlas and Mercury changed things in one turn (review L9)
    }
    // What Mercury saved from the owner's own words (his choice 15 Nov 15:21 ET): said here with undo, and on the Trip tab.
    // A teammate's live run (his ruling 17 Nov 09:21 ET): the page starts it right after Mercury's reply and shows who is
    // looking; their message and picks land in the chat when it's done (up to a minute or so).
    if (data && data.research && data.research.agent) runResearch(data.research);
    const st = (data && Array.isArray(data.settled) ? data.settled : []).filter((x) => x && x.id);
    if (st.length) {
      await loadItems(); dotTab("trip");
      for (const x of st) {
        const undo = el("button", { type: "button", class: "link small" }, "Undo");
        const line = el("span", { class: "settled-note" }, " Saved: " + (x.type === "pick" ? x.chosen + ", on the itinerary as Tentative." : x.topic + ": " + x.chosen + "."), " ", undo);
        undo.addEventListener("click", async () => {
          undo.disabled = true;
          const r = await sb.from("trip_items").delete().eq("id", x.id);
          if (r.error) { undo.disabled = false; flash(explain(r.error), "bad"); return; }
          line.replaceChildren(" Undone: " + (x.type === "pick" ? x.chosen : x.topic) + " is no longer saved.");
          await loadItems(); loadThread();
        });
        note.append(line);
      }
    }
  }
  $("#talk-form").addEventListener("submit", (e) => { e.preventDefault(); stopMic(); sendTalk($("#talk-text").value); });
  $("#talk-photo").addEventListener("click", () => $("#talk-photo-file").click());
  $("#talk-photo-file").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (f) readPhoto(f); });
  $("#talk-photo-clear").addEventListener("click", clearPhoto);

  // A concrete pick (his direction 15 Nov 14:24 ET): one of the plan's options goes on the itinerary as Planned. Saved as a
  // decision (topic "Which way"), with a copy of its legs so the itinerary holds even if the plan is rewritten; a later
  // pick replaces it. Each part turns Booked only when a booking on the trip carries its title (D-500, D-501).
  const PICK_TOPIC = "Which way";
  async function pickOption(name) {
    const opts = currentPlan && Array.isArray(currentPlan.options) ? currentPlan.options : [];
    const o = opts.find((x) => foldName(x.name) === foldName(name));
    if (!o) return { error: { message: "that option isn't on the plan any more" }, said: "" };
    const legs = (Array.isArray(o.legs) ? o.legs : []).slice(0, 40).map((g) => ({ title: String(g.title || "").slice(0, 120), by: String(g.by || ""), day: Number.isInteger(g.day) ? g.day : null,
      book: g.book && safeLink(g.book.url) ? { url: safeLink(g.book.url), label: String(g.book.label || "").slice(0, 80) } : null,
      ...(g.air && /^[A-Z]{3}$/.test(g.air.from) && /^[A-Z]{3}$/.test(g.air.to) && /^\d{4}-\d{2}-\d{2}$/.test(g.air.date) ? { air: { from: g.air.from, to: g.air.to, date: g.air.date } } : {}),
      ...(Array.isArray(g.places) && g.places.some(okPlace) ? { places: g.places.filter(okPlace).slice(0, 2).map((p) => ({ name: String(p.name).slice(0, 80), lat: p.lat, lng: p.lng })) } : {}) }));
    const payload = { v: 1, type: "pick", topic: PICK_TOPIC, chosen: String(o.name || "").slice(0, 80), option_id: o.id ? String(o.id).slice(0, 4) : null, legs, by: "steward", decided_at: new Date().toISOString() };
    const { error } = await sb.from("trip_items").insert({ trip_id: current.id, kind: "decision", payload });
    if (!error) { await loadItems(); dotTab("trip"); }
    return { error, said: "Go with " + payload.chosen + "." };
  }
  // An item added from the chat (his ask 16 Nov 22:28 ET): a decision of type item, one per title, on the itinerary as
  // Tentative beside the picked option's parts.
  async function removeItems(ids, btn) {
    if (btn) btn.disabled = true;
    const r = await sb.from("trip_items").delete().in("id", ids.filter(Boolean));
    if (r.error) { if (btn) btn.disabled = false; flash(explain(r.error), "bad"); return; }
    flash("Taken off the trip. Nothing was booked.", "ok"); await loadItems(); loadThread();
  }
  async function addItem(leg) {
    const title = String(leg.title || "").slice(0, 120); if (!title) return { error: { message: "nothing to add" } };
    const part = typeof leg.part === "string" && leg.part ? leg.part.slice(0, 120) : "";
    if (itineraryTitles.has(title.toLowerCase()) && !part) return { error: null };
    // The same hotel again: kept as it is, unless this card carries a different link (his test 12 Dec 00:45: picking Villa
    // Copenhagen again from a newer card left the stay on the older card's link and price).
    const newUrl = leg.book && safeLink(leg.book.url) ? safeLink(leg.book.url) : "";
    if (part && (partChosen.get(part.toLowerCase()) || "").toLowerCase() === title.toLowerCase() && (!newUrl || partBook.get(part.toLowerCase()) === newUrl + "|" + (leg.price || ""))) return { error: null };
    const payload = { v: 1, type: "item", topic: part ? ("Stay: " + part).slice(0, 80) : "Item: " + title.slice(0, 74), chosen: title, leg: { title, by: String(leg.by || ""), day: leg.day || null, ...(part ? { part } : {}), book: leg.book && safeLink(leg.book.url) ? { url: safeLink(leg.book.url), label: String(leg.book.label || "").slice(0, 80) } : null,
      ...(Array.isArray(leg.alts) && leg.alts.length ? { alts: leg.alts.slice(0, 3).filter((a) => safeLink(a.url)).map((a) => ({ url: safeLink(a.url), label: String(a.label || "").slice(0, 80) })) } : {}),
      ...(typeof leg.price === "string" && leg.price ? { price: leg.price.slice(0, 80) } : {}),
      ...(cleanEvent(leg.event) ? { event: cleanEvent(leg.event) } : {}),
      ...(Number.isInteger(leg.rooms) && leg.rooms > 1 && leg.rooms <= 6 ? { rooms: leg.rooms } : {}),
      ...(leg.status && ["ok", "wait", "out", "none"].includes(leg.status.kind) ? { status: { kind: leg.status.kind, text: String(leg.status.text || "").slice(0, 80), ...(leg.status.why ? { why: String(leg.status.why).slice(0, 240) } : {}), ...(/^\d{4}-\d{2}-\d{2}$/.test(leg.status.on || "") ? { on: leg.status.on } : {}) } } : {}) },
      checked: false, by: leg.by || "steward", decided_at: new Date().toISOString() };
    const { error } = await sb.from("trip_items").insert({ trip_id: current.id, kind: "decision", payload });
    if (!error) { itineraryTitles.add(title.toLowerCase()); await loadItems(); dotTab("trip"); if (part) loadThread(); }
    return { error };
  }
  let itineraryTitles = new Set(), partChosen = new Map(), pickStays = [], partBook = new Map();
  // A hotel card for a stay that already has its hotel (another one) is settled: it folds and doesn't hold up the reply.
  function settledByPart(id) {
    const m = cardRows.get(id), p = (m && m.payload) || {};
    const ch = p.type === "book" && p.part ? partChosen.get(String(p.part).toLowerCase()) : null;
    return !!ch && ch.toLowerCase() !== String(p.leg || "").toLowerCase();
  }
  // The next stay on the picked option with no hotel chosen, not started or booked, and no picks for it in the chat yet.
  function nextOpenStay() {
    const asked = new Set([...document.querySelectorAll("#thread li[data-part]")].map((x) => x.dataset.part));
    const g = pickStays.find((x) => !partChosen.has(String(x.title).toLowerCase()) && !startedLegs.has(String(x.title).toLowerCase()) && !asked.has(String(x.title).toLowerCase()));
    return g ? g.title : null;
  }
  // A pick's price in a few words, for the folded line and the Trip tab (his choice 11 Dec 23:39: options 1 and 3).
  const roundMoney = (n, cur) => (cur === "USD" ? "$" : cur === "EUR" ? "€" : cur === "GBP" ? "£" : (cur ? cur + " " : "")) + Math.round(n).toLocaleString("en-US");
  // One family of words for a hotel's price everywhere (his ask 12 Dec 13:31: "harmonize the labels"): a live price, or
  // Not on sale yet (with an estimate when there is one), Likely sold out, or No price found.
  function priceState(p, body) {
    const r = p && p.rate;
    if (r && Number.isFinite(r.stay)) return { kind: "ok", text: roundMoney(r.stay, r.cur) + " for the stay" + (r.rooms > 1 ? ", " + r.rooms + " rooms" : "") };
    // Why there's no price (his ask 13 Dec 20:21): the card's own reason, else one read from its words.
    const why = p && typeof p.price_why === "string" && p.price_why ? p.price_why.slice(0, 240) : "";
    if (p && p.sale === "sold_out") return { kind: "out", text: "Likely sold out", checked: p.sale_checked || "", why: why || "trivago lists it and sellers have rates around your nights, but none for them." };
    if (p && (p.sale === "not_yet" || /Not on sale yet/i.test(body || ""))) return { kind: "wait", text: "Not on sale yet", on: /^\d{4}-\d{2}-\d{2}$/.test(p.sale_on || "") ? p.sale_on : "", checked: p.sale_checked || "", why: why || "trivago lists it, but no seller has rates for your nights yet; hotels often open sales a few months ahead." };
    if (p && p.sale === "none") return { kind: "none", text: "No price found", why: why || "trivago lists it, but no seller has rates for your nights or nearer ones: it may sell only on its own website." };
    return { kind: "none", text: "No price found", why: why || (p && p.from === "team" ? "trivago, the price source the app reads, didn't find this hotel by its name for your dates, so no seller's price could be read. Booking.com and the hotel's own website may still have it." : "") };
  }
  // An item saved before the status existed carries only its price words.
  function stateOfLeg(g) {
    if (g && g.status && g.status.kind) return g.status;
    const t = String((g && g.price) || "");
    return !t ? null : /for the stay/.test(t) ? { kind: "ok", text: t } : /sold out/i.test(t) ? { kind: "out", text: "Likely sold out" } : /not on sale/i.test(t) ? { kind: "wait", text: "Not on sale yet" }
      : { kind: "none", text: "No price found", why: "trivago, the price source the app reads, didn't find this hotel for your dates, so no seller's price could be read. Booking.com and the hotel's own website may still have it." };
  }
  function pickPrice(m) { const st = priceState((m && m.payload) || {}, m && m.body); return st.kind === "ok" ? st.text : st.text.toLowerCase(); }
  // A reminder in his own calendar (his ask 12 Dec 13:31: "a way to set up an alarm to book or check back"): an .ics file
  // the phone offers to add; nothing is sent anywhere. On the estimated sale date, else in two weeks; 09:00 that day.
  function remindButton(st, what, link, small) {
    if (!st || st.kind === "ok") return "";
    const when = st.on && st.on > new Date().toISOString().slice(0, 10) ? st.on : new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
    const label = small ? "Add a calendar reminder" : st.kind === "wait" ? "Remind me to book" : "Remind me to check back";
    const b = el("button", { type: "button", class: small ? "link remind-btn" : "chip remind-btn" }, label);
    b.addEventListener("click", () => {
      const d = when.replace(/-/g, ""), stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
      const esc = (t) => String(t).replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
      const title = (st.kind === "wait" ? "Book " : "Check prices: ") + what;
      const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Stella Duce pilot//EN", "BEGIN:VEVENT", "UID:" + stamp + "-" + Math.random().toString(36).slice(2) + "@travel-steward-pilot",
        "DTSTAMP:" + stamp, "DTSTART:" + d + "T090000", "DURATION:PT15M", "SUMMARY:" + esc(title), "DESCRIPTION:" + esc((st.on ? "Estimated on sale around now (an estimate from trivago checks). " : "") + (link || "")),
        ...(link ? ["URL:" + link] : []), "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:" + esc(title), "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); a.download = "reminder.ics"; document.body.append(a); a.click(); a.remove();
      b.textContent = "Reminder file ready: add it to your calendar";
    });
    return b;
  }
  // The on-sale watch (his ask 13 Dec 20:25: "the reminder to check should activate the agents to check periodically or
  // monitor autonomously and alert when on sale"): a trip note the scheduled run reads. Vesta re-checks trivago weekly,
  // then daily from two weeks before the estimate, and posts in the chat when a seller has a rate. Nothing is booked.
  function watchControl(st, g) {
    if (!st || st.kind === "ok" || !g || !g.hotel || g.by !== "stay" || !current) return "";
    const d = legDate(g), m = String(g.title || "").match(/,\s*(\d+)\s+nights?$/i);
    if (!d || !m) return "";
    const key = String(g.title).toLowerCase(), w = watches.get(key), mine = w && String(w.p.hotel || "").toLowerCase() === String(g.hotel).toLowerCase() ? w : null;
    const soon = st.on ? new Date(Date.parse(st.on + "T12:00:00Z") - 14 * 864e5).toISOString().slice(0, 10) : "";
    if (mine && mine.p.state === "watching") {
      const stop = tripCanWrite ? el("button", { type: "button", class: "link" }, "Stop watching") : "";
      if (stop) stop.addEventListener("click", async () => { stop.disabled = true; const { error } = await sb.from("trip_items").update({ payload: { ...mine.p, state: "stopped" } }).eq("id", mine.id); if (!error) loadItems(); else stop.disabled = false; });
      return el("p", { class: "small watch-on" }, el("strong", {}, "Vesta is watching. "), "She checks trivago " + (soon && soon > new Date().toISOString().slice(0, 10) ? "weekly, then daily from " + fmtDate(soon) : "daily") + (mine.p.last_check ? " (last checked " + fmtDate(mine.p.last_check) + ")" : "") + ", and posts in the chat when " + (st.kind === "out" ? "a room opens up" : "it's on sale") + ". ", stop);
    }
    if (mine && mine.p.state === "found") return el("p", { class: "small watch-on" }, el("strong", {}, "On sale: "), "Vesta found a price on " + fmtDate(mine.p.found) + "; it's in the chat.");
    if (!tripCanWrite) return "";
    const b = el("button", { type: "button", class: "chip yes watch-btn" }, "Watch and alert me");
    b.addEventListener("click", async () => {
      b.disabled = true;
      const out = new Date(Date.parse(d + "T12:00:00Z") + Number(m[1]) * 864e5).toISOString().slice(0, 10);
      const payload = { v: 1, type: "watch", hotel: String(g.hotel).slice(0, 80), city: String(g.hotelTitle || "").replace(/^.*, /, "").slice(0, 40), leg: String(g.hotelTitle || g.hotel).slice(0, 120), part: String(g.title).slice(0, 120),
        day: Number.isInteger(g.day) ? g.day : null, stay_from: d, stay_to: out, party: partyNow(), rooms: Number.isInteger(g.rooms) ? g.rooms : 1, ...(st.on ? { on: st.on } : {}), state: "watching",
        next_check: new Date().toISOString().slice(0, 10), at: new Date().toISOString() };
      const r = mine ? await sb.from("trip_items").update({ payload }).eq("id", mine.id) : await sb.from("trip_items").insert({ trip_id: current.id, kind: "note", payload });
      if (r.error) { b.disabled = false; b.textContent = "Couldn't start the watch: try again"; return; }
      loadItems();
    });
    return b;
  }
  const monthYear = (iso) => { const t = new Date(String(iso) + "T12:00:00Z"); return isNaN(t) ? "" : t.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }); };
  // The status line: a coloured badge, the estimate when there is one, the reminder, then the other links and, for a Google
  // compare link, the steps to set the dates and guests there (his ask 12 Dec 13:31: "Still no instructions on Google compare").
  // What the watch learned since the card (his ask 13 Dec 21:06): trivago lists it with no rates, an estimate, sold out.
  function watchedState(st, g) {
    const w = g && watches.get(String(g.title || "").toLowerCase());
    if (!st || st.kind === "ok" || !w || !g.hotel || String(w.p.hotel || "").toLowerCase() !== String(g.hotel).toLowerCase() || !w.p.last_check) return st;
    const on = /^\d{4}-\d{2}-\d{2}$/.test(w.p.on || "") ? w.p.on : st.on || "";
    if (w.p.sale === "sold_out") return { kind: "out", text: "Likely sold out", why: "trivago lists it and sellers have rates around your nights, but none for them (checked " + fmtDate(w.p.last_check) + ")." };
    if (w.p.listed === true) return { kind: "wait", text: "Not on sale yet", on, why: "trivago lists it, but no seller has rates for your nights yet (checked " + fmtDate(w.p.last_check) + ")" + (w.p.furthest ? "; sellers have rates for stays up to " + fmtDate(w.p.furthest) + ", so your nights likely open around " + monthYear(on) : "") + "." };
    return st;
  }
  // The hotel's own website, looked up when the card had none (his ask 13 Dec 21:06): saved on the hotel's item.
  // Looked up by itself once per hotel a session (his ask 13 Dec 21:52: "add the website automatically versus providing a
  // button"); the button stays only to try again after a miss.
  const siteTried = new Set();
  // A hotel's own social pages, as links only (his choice 14 Dec): one per network, opened on the network's site.
  const NETS = new Set(["Instagram", "Facebook", "X", "TikTok", "YouTube", "LinkedIn"]);
  function socialOf(list) {
    return (Array.isArray(list) ? list : []).map((x) => x && NETS.has(x.net) && safeLink(x.url) && /^https:\/\/(instagram|facebook|x|tiktok|youtube|linkedin)\.com\//.test(x.url) ? { net: x.net, url: safeLink(x.url) } : null).filter(Boolean).slice(0, 5);
  }
  function socialLinks(list) {
    const s = socialOf(list); if (!s.length) return "";
    const span = el("span", { class: "leg-social small" });
    s.forEach((x, i) => { if (i) span.append(" · "); span.append(extLink(x.url, x.net, "")); });
    return span;
  }
  // Photos (his choices 14 Dec): hotels from LiteAPI, display only; trains, and hotels LiteAPI lacks, from Wikimedia Commons,
  // openly licensed, each with its author and licence. Looked up when a picture slot comes into view, once per subject this
  // visit, through the steward function, which keeps nothing. Only images from those two hosts are shown.
  const PHOTO_HOST = /^https:\/\/(static\.cupid\.travel|(upload|thumb)\.wikimedia\.org|api\.openverse\.org)\/[\w./%()~,'-]+$/;
  const photoAsk = new Map();
  function photosFor(q) {
    const k = JSON.stringify(q).toLowerCase();
    const tid = q.trip_id || (current && current.id), body = { ...q }; delete body.trip_id;   // the Trips home asks for a trip that isn't open
    if (!photoAsk.has(k)) photoAsk.set(k, tid ? sb.functions.invoke("steward-chat", { body: { trip_id: tid, photos: body } })
      .then(({ data, error }) => (!error && data && Array.isArray(data.photos) ? { source: String(data.source || ""), name: String(data.name || ""), of: data.of === "area" ? "area" : "", photos: data.photos.filter((x) => x && PHOTO_HOST.test(x.url)).slice(0, 8) } : { photos: [] }))
      .catch(() => ({ photos: [] })) : Promise.resolve({ photos: [] }));
    return photoAsk.get(k);
  }
  const hotelCity = (g) => ({ hotel: String(g.hotel || "").replace(/, [^,]+$/, ""), city: String(g.hotelTitle || g.title || "").includes(", ") ? String(g.hotelTitle || g.title).replace(/^.*, /, "").replace(/ \d+ nights?$/, "") : "" });
  // What a part's picture is of: its hotel, or for a train the operator its booking link goes to.
  function photoQuery(g) {
    if (g.hotel && g.by === "stay") { const hc = hotelCity(g), area = String(g.title || "").replace(/, \d+ nights?$/, ""); return hc.hotel && hc.city ? { ...hc, ...(area && area !== hc.hotel ? { area } : {}) } : null; }
    if ((g.by === "rail" || g.by === "train") && g.book && safeLink(g.book.url)) return { train: safeLink(g.book.url) };
    return null;
  }
  const photoSeen = "IntersectionObserver" in window ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { photoSeen.unobserve(e.target); e.target._fill(); } }, { rootMargin: "200px" }) : null;
  // The credit a photo needs: LiteAPI's name, or the Commons author and licence linked to the file's page.
  function photoCredit(x, source) {
    const c = x && x.credit;
    if (c && safeLink(c.page)) return extLink(c.page, "Photo: " + String(c.author).slice(0, 40) + " · " + String(c.licence).slice(0, 20), "photo-credit");   // Commons or the photo's own page (Openverse)
    return el("span", { class: "photo-credit" }, "Photos: " + (source || "LiteAPI"));
  }
  // A slot that fills with the first photo, or with a strip of them; it stays out of the way when there are none.
  function photoSlot(q, strip, opts = {}) {
    const slot = el("div", { class: (strip ? "photo-strip" : "leg-photo") + " ph-empty", "aria-hidden": "true" });   // in the layout but empty, so it can be seen coming into view
    if (!q) return slot;
    slot._fill = async () => {
      const r = await photosFor(q), ph = r.photos;
      // None at all (14 Dec): the card keeps its shape with a plain panel naming the place, never a stand-in photo.
      if (!ph.length) { if (!strip && opts.tile) { slot.replaceChildren(el("span", { class: "ph-none-name" }, opts.tile)); slot.className = "leg-photo ph-none " + (q.train ? "ph-rail" : "ph-stay"); slot.removeAttribute("aria-hidden"); } return; }
      const what = q.train ? "A typical " + (r.name || "operator") + " train (yours may differ)" : r.of === "area" ? r.name + ", the area around the hotel" : q.hotel;
      const fig = (x, i) => el("figure", { class: "ph" }, el("img", { src: x.url, alt: what + (strip ? " (photo " + (i + 1) + ")" : ""), loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" }), x.credit || !i ? photoCredit(x, r.source) : "");
      if (strip) {
        slot.replaceChildren(...ph.map(fig), ...(q.train ? [el("span", { class: "photo-note" }, "Typical " + (r.name || "") + " train")] : r.of === "area" ? [el("span", { class: "photo-note" }, r.name + " · the area")] : []));
      } else {
        // A polaroid (his MTA Rewind cues, 16 Dec 16:33): a white frame, a slight tilt, the place written underneath and the
        // credit in the frame's corner; a tap opens it full screen.
        const x = ph[0], cap = q.train ? "Typical " + (r.name || "") + " train" : r.of === "area" ? r.name + " · the area" : (q.hotel || "");
        const img = el("img", { src: x.url, alt: what, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
        const open = el("button", { type: "button", class: "ph-open", "aria-label": "Enlarge the photo: " + what }, img);
        open.addEventListener("click", (e) => { e.stopPropagation(); openPolaroid(x, what, cap, r.source, open); });
        slot.replaceChildren(el("figure", { class: "ph" }, open, el("figcaption", { class: "ph-foot" }, el("span", { class: "ph-cap" }, cap), photoCredit(x, r.source))));
        slot.classList.add("polaroid");
      }
      slot.classList.remove("ph-empty"); slot.removeAttribute("aria-hidden");
    };
    if (photoSeen) photoSeen.observe(slot); else slot._fill();
    return slot;
  }
  // The polaroid, full screen: the same frame, larger and level, over a dimmed page. Closes with ×, Escape, a tap outside
  // it or a swipe down; focus returns to the photo it came from.
  function openPolaroid(x, alt, cap, source, from) {
    const close = () => { box.classList.add("out"); document.removeEventListener("keydown", key); setTimeout(() => { box.remove(); if (from && from.focus) from.focus(); }, reduceMotion() ? 0 : 160); };
    const key = (e) => { if (e.key === "Escape") close(); else if (e.key === "Tab") { e.preventDefault(); shut.focus(); } };
    const shut = el("button", { type: "button", class: "pz-close", "aria-label": "Close the photo" }, "×");
    const card = el("figure", { class: "pz-card" }, el("img", { src: x.url, alt, decoding: "async", referrerpolicy: "no-referrer" }),
      el("figcaption", { class: "ph-foot" }, el("span", { class: "ph-cap" }, cap), photoCredit(x, source)));
    const box = el("div", { class: "pz", role: "dialog", "aria-modal": "true", "aria-label": cap || alt }, shut, card);
    box.addEventListener("click", (e) => { if (e.target === box) close(); });
    shut.addEventListener("click", close);
    let y0 = null;
    box.addEventListener("touchstart", (e) => { y0 = e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
    box.addEventListener("touchend", (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 90) close(); y0 = null; }, { passive: true });
    document.addEventListener("keydown", key);
    document.body.append(box); shut.focus();
  }
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function findSiteButton(g) {
    const b = el("button", { type: "button", class: "link find-site" }, "Find its website");
    const key = String(g.hotel || g.title || "").toLowerCase();
    if (current && !siteTried.has(key)) { siteTried.add(key); setTimeout(() => { if (b.isConnected && !b.disabled) b.click(); }, 50); }
    b.addEventListener("click", async () => {
      b.disabled = true; b.textContent = "Looking for its website…";
      const hotel = String(g.hotel || g.title || "").replace(/, [^,]+$/, ""), city = String(g.hotelTitle || g.title || "").includes(", ") ? String(g.hotelTitle || g.title).replace(/^.*, /, "") : "";
      const { data, error } = await sb.functions.invoke("steward-chat", { body: { trip_id: current.id, find_site: { hotel, city } } });
      const site = !error && data && safeLink(data.site), social = socialOf(data && data.social);
      if (!site) { b.textContent = "No website found · try again"; b.disabled = false; return; }
      const id = (g.hotelIds && g.hotelIds.length ? g.hotelIds[g.hotelIds.length - 1] : g._id);
      if (id && tripCanWrite) {
        const { data: row } = await sb.from("trip_items").select("payload").eq("id", id).maybeSingle();
        if (row && row.payload && row.payload.leg) {
          const leg = row.payload.leg, alts = (Array.isArray(leg.alts) ? leg.alts : []).filter((a) => !/^Find its website$/i.test(a.label || ""));
          // An item saved with its links keeps them, the website added; an older one keeps only the site, and the plan reads
          // the rest from its card.
          await sb.from("trip_items").update({ payload: { ...row.payload, leg: { ...leg, site, ...(social.length ? { social } : {}), ...(Array.isArray(leg.alts) && leg.alts.length ? { alts: [...alts, { url: site, label: "Hotel's website" }].slice(0, 3) } : {}) } } }).eq("id", id);
          loadItems(); return;
        }
      }
      b.replaceWith(extLink(site, "Hotel's website", ""));
    });
    return b;
  }
  // The hotel's own website among a card's links, or "" (labelled "Hotel's website" or "Hotel's own site").
  const isSiteAlt = (a) => /website|own site/i.test((a && a.label) || "") && !/^Find its website$/i.test((a && a.label) || "");
  const siteOfLeg = (g) => (g && safeLink(g.site)) || ((g && g.alts) || []).filter(isSiteAlt).map((a) => safeLink(a.url)).find(Boolean) || "";
  // Next to the Book link at the top of a stay (his test 13 Dec 23:55: "Hotel website should be situated at the top and flag
  // that booking is available there as well").
  const siteLink = (u) => u ? extLink(u, "Hotel's website · book direct", "book-direct") : "";
  // Order (same test): the status and the watch; why; then each other link with its own instructions under it, so the
  // Google steps sit right below the Google link.
  function statusLine(st, g, alts, what, link) {
    st = watchedState(st, g);
    const G = /^https:\/\/www\.google\.com\/travel\/(search|hotels)/, mainGoogle = G.test(link || "");
    const rest = (alts || []).filter((a) => !isSiteAlt(a) && !(mainGoogle && G.test(fitted(a.url, g))));   // no second Google link
    return [st ? el("div", { class: "small leg-more price-status s-" + st.kind },
        el("span", { class: "status-badge" }, st.text), st.on ? el("span", { class: "est" }, "Est. on sale: " + monthYear(st.on)) : "",
        watchControl(st, g), remindButton(st, what, link, !!(g && g.hotel && g.by === "stay"))) : "",
      st && st.why && st.kind !== "ok" ? el("p", { class: "muted small price-why" }, "Why: " + st.why) : "",
      ...rest.map((a) => {
        if (/^Find its website$/i.test(a.label || "")) return el("div", { class: "small leg-more leg-link" }, current ? findSiteButton(g) : extLink(a.url, a.label, ""));
        const u = fitted(a.url, g), note = /^https:\/\/www\.google\.com\/travel\/(search|hotels)/.test(u) ? handNote(u, g) : "";
        return el("div", { class: "small leg-more leg-link" }, extLink(u, a.label, ""), note ? el("p", { class: "muted small hand-note" }, note) : "");
      })];
  }
  // The other picks for each stay, under it on the Trip tab, with a swap: they stay with the plan instead of scrolling away
  // in the chat (his choice 11 Dec 23:39). From the team's hotel cards in the chat; the latest card per hotel.
  const STR_NAME = /\b(apartments?|aparthotels?|flats?|residences?|airbnb|holiday (?:rentals?|homes?)|vacation rentals?|serviced)\b/i;
  // An SJ train past SJ's sale window (about six months; Deutsche Bahn's SJ guide, read 11 Dec 2026): the same status line,
  // with the estimated opening day and a reminder (his ask 12 Dec 13:31).
  // SJ's sales window (D-584): what SJ's own search showed on 15 Dec 2026 — 10 Jun 2027 on sale, 14 Jun not yet — so 177
  // days. A day inside it reads "On sale at SJ" (his yes 14 Dec 20:42); a later one "Not on sale yet" with the day it opens.
  function sjState(g) {
    const m = String((g && g.book && g.book.url) || "").match(/^https:\/\/www\.sj\.se\/en\/search-journey\/choose-journey\/[^/]+\/[^/]+\/(\d{4}-\d{2}-\d{2})$/); if (!m) return "";
    // Counted from today in Stockholm, as SJ opens sales by Swedish date (evening in New York is already the next day there).
    const sto = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
    const day = new Date(m[1] + "T12:00:00Z"), lim = new Date(Date.parse(sto + "T00:00:00Z") + SJ_DAYS * 864e5);
    if (m[1] < sto) return "";
    if (m[1] <= lim.toISOString().slice(0, 10)) return el("div", { class: "small leg-more price-status s-ok" }, el("span", { class: "status-badge" }, "On sale at SJ"), el("span", { class: "est" }, "Open SJ for times and fares for your party"));
    const on = new Date(day.getTime() - SJ_DAYS * 864e5);
    const st = { kind: "wait", text: "Not on sale yet", on: on.toISOString().slice(0, 10) };
    return el("div", { class: "small leg-more price-status s-wait" }, el("span", { class: "status-badge" }, st.text), el("span", { class: "est" }, "Est. on sale: " + fmtDate(st.on)), remindButton(st, g.title, g.book.url));
  }
  function paintAlts() {
    for (const li of document.querySelectorAll("#itinerary li[data-leg-title], .kind-list li[data-leg-title]")) {
      const part = li.dataset.legTitle.toLowerCase(), chosen = (partChosen.get(part) || "").toLowerCase();
      li.querySelectorAll(".leg-alts").forEach((x) => x.remove());
      const seen = new Set(), alts = []; let mine = null;
      for (const m of [...(lastThread || [])].reverse()) {
        const p = m.payload || {};
        if (m.kind !== "proposal" || p.type !== "book" || p.from !== "team" || String(p.part || "").toLowerCase() !== part) continue;
        const k = String(p.leg || "").toLowerCase(); if (!k) continue;
        if (k === chosen) { mine = mine || m; continue; }
        // A rental card from before the licence rule (deployed 11 Dec 23:58 UTC) is not shown: the rule now keeps such picks
        // off the cards (his test 12 Dec 13:14: "Central Canal Apartments 1-8" still listed under Christianshavn).
        if (STR_NAME.test(k) && String(m.created_at || "") < "2026-12-11T23:58:00Z") continue;
        if (seen.has(k)) continue;
        seen.add(k); alts.push(m);
      }
      // A hotel added before the itinerary carried prices (his test 12 Dec 13:14: "Didn't update on the plan"): its price and
      // other links come from its card in the chat.
      if (mine && !li.querySelector(".leg-more")) {
        const p = { ...mine.payload, site: mine.payload.site || (li._leg && li._leg.site) || "" }, more = withSite([p.alt, p.alt2].filter((a) => a && safeLink(a.url)).map((a) => ({ url: safeLink(a.url), label: String(a.label || "Compare").slice(0, 80) })), p);
        const g = li._leg || { title: li.dataset.legTitle };
        const top = li.querySelector(".leg-foot"), siteU = more.filter(isSiteAlt).map((a) => a.url)[0];
        if (top && siteU && !top.querySelector(".book-direct")) { const a = siteLink(siteU); a.classList.add("leg-alts"); (top.querySelector("a.book") || top.firstChild).after(a); }
        const body = li.querySelector(".leg-body"), before = body.querySelector(":scope > .hand-note");
        for (const x of statusLine(priceState(p, mine.body), g, more, String(p.leg).replace(/, [^,]+$/, "") + " (" + li.dataset.legTitle + ")", safeLink(p.url) || "")) if (x) { x.classList.add("leg-alts"); body.insertBefore(x, before); }
      }
      if (!alts.length) continue;
      alts.reverse();   // in the order the team gave them
      // A row of cards to swipe through (stage 2 of his redesign, 14 Dec 00:56): name, price status, the hotel's site, Swap in.
      const ul = el("div", { class: "leg-alts alt-row", role: "list", "aria-label": "Other picks for " + li.dataset.legTitle });
      for (const m of alts.slice(0, 5)) {
        const p = m.payload, name = String(p.leg).replace(/, [^,]+$/, ""), st = priceState(p, m.body), site = safeLink(p.site);
        const swap = tripCanWrite ? el("button", { type: "button", class: "alt-swap" }, chosen ? "Swap in" : "Choose") : "";
        if (swap) swap.addEventListener("click", async () => { swap.disabled = true; const r = await addItem(bookLeg(p, m.body)); if (r.error) { swap.disabled = false; return; } await loadThread(); });
        const altCity = String(p.leg).includes(", ") ? String(p.leg).replace(/^.*, /, "") : "";
        ul.append(el("div", { class: "leg-alt alt-card", role: "listitem" },
          photoSlot(name && altCity ? { hotel: name, city: altCity } : null),
          el("span", { class: "alt-name" }, name),
          el("span", { class: "fold-pill p-" + (st.kind === "ok" ? "ok" : st.kind) }, st.kind === "ok" ? st.text : pickPrice(m).replace(/^./, (c) => c.toUpperCase())),
          site ? extLink(site, "Hotel's website", "alt-site small") : "",
          swap));
      }
      li.querySelector(".leg-body").append(el("div", { class: "leg-alts leg-alts-h" }, el("span", {}, "Other picks for this stay:"), alts.length > 1 ? el("span", { class: "muted small", "aria-hidden": "true" }, "Swipe \u2192") : ""), ul);
    }
    paintFolds();
  }
  // Fold the picks for a stay once it has its hotel (his test 11 Dec 16:40: "A hotel choice should collapse the list it's a
  // part of"): the chosen one reads "On the trip"; the others shrink to a line with Swap in and Show.
  // Chat tab stage 1 (his go-ahead 14 Dec 17:24, from the mockup): a search's picks for one part sit in one row of cards to
  // swipe, each with its photo, instead of a card per message down the thread.
  function groupPicks(ol) {
    const kids = [...ol.children];
    for (let i = 0; i < kids.length;) {
      const li = kids[i], part = li.classList.contains("proposal") && li.dataset.part;
      let j = i + 1;
      while (part && j < kids.length && kids[j].classList.contains("proposal") && kids[j].dataset.part === part) j++;
      if (part) for (const c of kids.slice(i, j)) addPickPhoto(c);
      if (part && j - i >= 2) {
        const run = kids.slice(i, j), scroll = el("ol", { class: "pick-scroll", "aria-label": "Picks for " + part });
        const row = el("li", { class: "pick-row" }, el("div", { class: "pick-row-h" }, el("span", {}, "Picks · " + part.replace(/, \d+ nights?$/i, "").replace(/^./, (c) => c.toUpperCase())), el("span", { class: "muted small", style: "white-space:nowrap" }, run.length + " · swipe \u2192")), scroll);
        li.before(row); scroll.append(...run);
      }
      i = j;
    }
  }
  function addPickPhoto(li) {
    const p = (li._msg && li._msg.payload) || {};
    if (p.type !== "book" || li.querySelector(".leg-photo")) return;
    // A train option shows its operator's typical train (Chat stage 2), as on the Trip tab.
    if ((p.by === "rail" || p.by === "train") && safeLink(p.url)) { li.prepend(photoSlot({ train: safeLink(p.url) })); return; }
    if (p.by !== "stay" || !String(p.leg || "").includes(", ")) return;
    const hotel = String(p.leg).replace(/, [^,]+$/, ""), city = String(p.leg).replace(/^.*, /, "");
    li.prepend(photoSlot({ hotel, city }));
  }
  // Chat stage 2 (his go-ahead 14 Dec 18:31): quick replies and the message box sit together at the foot of the screen on a
  // phone, above the bar, so the next answer is always a thumb away.
  function talkDock() {
    let dock = $("#talk-dock"); const form = $("#talk-form");
    if (!dock && form) { dock = el("div", { id: "talk-dock", class: "talk-dock" }, el("div", { class: "quick-bar", role: "group", "aria-label": "Quick replies" })); form.before(dock); dock.append(form);
      // What the team is doing and the photo chip ride with the box, so they're seen where he's typing.
      for (const id of ["talk-photo-chip", "talk-note"]) { const x = $("#" + id); if (x) dock.append(x); }
      // The thread keeps room for the box, however tall it grows (quick replies, a photo).
      try { new ResizeObserver(() => document.documentElement.style.setProperty("--dock-h", Math.round(dock.getBoundingClientRect().height) + "px")).observe(dock); } catch (_) { /* old browsers */ } }
    return dock;
  }
  function paintQuick(chips) {
    const dock = talkDock(), bar = dock && dock.querySelector(".quick-bar"); if (!bar) return;
    bar.replaceChildren(...(chips || []).slice(0, 8).map((c) => el("button", { type: "button", class: "chip", onclick: () => sendTalk(c) }, String(c).slice(0, 60))));
    bar.hidden = !bar.children.length;
  }
  // Vesta's long replies fold to their first lines, with More / Less; the newest stays open, as he's reading it.
  function foldLong(ol) {
    const msgs = [...ol.querySelectorAll(":scope > li.msg.agent")];
    msgs.slice(0, -1).forEach((li) => {
      const body = li.querySelector(".msg-body"); if (!body || body.textContent.length < 240 || li.querySelector(".more-btn")) return;
      body.classList.add("clamp");
      const b = el("button", { type: "button", class: "linkish more-btn", "aria-expanded": "false" }, "More");
      b.addEventListener("click", () => { const open = body.classList.toggle("clamp") === false; b.textContent = open ? "Less" : "More"; b.setAttribute("aria-expanded", String(open)); });
      body.after(b);
    });
  }
  function foldParts() {
    for (const li of document.querySelectorAll("#thread li.proposal[data-part]")) {
      const ch = partChosen.get(li.dataset.part), mine = ch && ch.toLowerCase() === li.dataset.leg;
      li.querySelectorAll(".fold-sum").forEach((x) => x.remove()); li.classList.remove("folded");
      if (!ch) continue;
      const name = String(mine ? ch : li.dataset.name || "").replace(/, [^,]+$/, "");
      const show = el("button", { type: "button", class: "linkish" }, "Show");
      show.addEventListener("click", () => { li.classList.toggle("folded"); show.textContent = li.classList.contains("folded") ? "Show" : "Hide"; });
      const swapBtn = [...li.querySelectorAll("button.chip")].find((b) => /^Swap in/.test(b.textContent));
      const swap = !mine && swapBtn ? el("button", { type: "button", class: "chip" }, swapBtn.textContent) : null;
      if (swap) swap.addEventListener("click", () => swapBtn.click());
      li.classList.add("folded");
      // The chosen hotel's folded line keeps its booking links (his test 12 Dec 13:15).
      const pp = (li._msg && li._msg.payload) || {}, mineLinks = mine ? [pp.url ? { url: pp.url, label: /^Book: /.test(pp.label || "") ? "Book now · " + pp.label.slice(6) : pp.label || "Book now" } : null, pp.alt, pp.alt2]
        .filter((a) => a && safeLink(a.url)).flatMap((a, i) => [i ? " · " : " ", extLink(safeLink(a.url), String(a.label || "Compare").slice(0, 80), "")]) : [];
      li.insertBefore(el("div", { class: "fold-sum small" }, el("span", {}, mine ? "On the trip for " + li.dataset.part.replace(/^./, (c) => c.toUpperCase()) + ": " + name + " · " + pickPrice(li._msg) + "." : "Also suggested: " + name + " · " + pickPrice(li._msg) + "."), ...mineLinks, " ", swap || "", " ", show), li.children[1] || null);
    }
  }
  // The map (his ask 16 Nov 23:30 ET): OpenStreetMap through the vendored Leaflet, no key and no tracking script; each pin
  // opens the place in Apple Maps (his preference: Apple Maps; an Apple map on the page needs a MapKit JS token from his
  // Apple developer account, so it waits for that). Places come from the plan's parts (places: [{name, lat, lng}], the
  // planning team's coordinates); a part without them isn't pinned. Pins: hollow = tentative, filled = booked.
  let tripMap = null, mapLayer = null, mapLegs = [], bookedTitles = new Set();
  function planMapLegs() { const o = currentPlan && Array.isArray(currentPlan.options) ? currentPlan.options[0] : null; return o && Array.isArray(o.legs) ? o.legs : []; }
  const okPlace = (p) => p && typeof p.name === "string" && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
  function fitMap() {
    if (!tripMap || !mapLayer) return;
    const b = mapLayer.getBounds(); if (b.isValid()) tripMap.fitBounds(b, { padding: [24, 24], maxZoom: 12 });
  }
  // A kind tab: the parts of that kind, each with its status and booking link, a jump to its card on the Trip tab, and the
  // teammates for that kind in the corner (one chat; the tab only sets who's asked).
  function askMate(key) {
    const T = window.TravelTeam, m = T && T.TEAM.find((x) => x.key === key); if (!m) return;
    showTab("chat"); const t = $("#talk-text"); if (!t || t.disabled) return;
    const names = LIVE_TEAM.map((k) => (T.TEAM.find((x) => x.key === k) || {}).name).filter(Boolean);
    t.value = m.name + ", " + t.value.replace(new RegExp("^(" + names.join("|") + "), ?"), ""); t.focus();
  }
  // Vesta's picks on Lodging (boards 36, 38; his picks 30 Dec 19:35): her research cards from the chat, each in one of
  // three states: being checked (greyed: the guides searched, no live price yet), checked (a live, dated price and a Book
  // link) and your pick. Hotels she only names in the chat never show here (D-425 stands, his answer the same evening).
  function paintStayCards() {
    const host = $("#panel-stays"); if (!host) return;
    const seen = new Set(), picks = [];
    for (const m of [...(lastThread || [])].reverse()) {
      const p = m.payload || {};
      if (m.kind !== "proposal" || p.type !== "book" || p.from !== "team" || (p.by !== "stay" && m.agent !== "stay")) continue;
      const k = String(p.leg || "").toLowerCase(); if (!k || seen.has(k)) continue; seen.add(k); picks.push(m);
    }
    let box = $("#stay-picks");
    if (!picks.length) { if (box) box.remove(); return; }
    if (!box || !host.contains(box)) { if (box) box.remove(); box = el("section", { id: "stay-picks", class: "stay-picks", "aria-label": "Vesta's picks" }); const ask = host.querySelector(".ask-corner"); if (ask) ask.before(box); else host.append(box); }
    const day = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
    box.replaceChildren(el("h3", {}, "Vesta's picks"), el("p", { class: "muted small" }, "From her searches of the hotel guides. Greyed means the price isn't confirmed yet."),
      ...picks.slice(0, 8).map((m) => {
        const p = m.payload, part = String(p.part || "").toLowerCase(), picked = !!part && (partChosen.get(part) || "").toLowerCase() === String(p.leg).toLowerCase();
        const priced = /^Book:/.test(String(p.label || "")), state = picked ? "picked" : priced ? "checked" : "checking";
        const kicker = { picked: "Your pick · tentative", checked: "Checked by Vesta · " + day(m.created_at), checking: "Guides searched · price not confirmed" }[state];
        const btns = [];
        if (state !== "checking" && p.url) btns.push(extLink(p.url, "Book", "stay-book"));
        if (state === "checked") { const b = el("button", { type: "button", class: "stay-alt" }, "Pick this"); b.addEventListener("click", () => askAbout("stay", "Vesta, let's go with " + p.leg + ".")); btns.push(b); }
        const a = el("button", { type: "button", class: "stay-alt" }, state === "checking" ? "Ask Vesta to price it" : "Ask Vesta");
        a.addEventListener("click", () => askAbout("stay", state === "checking" ? "Vesta, can you price " + p.leg + " for our dates?" : "Vesta, about " + p.leg + ": ")); btns.push(a);
        return el("article", { class: "stay-card st-" + state, "data-leg": p.leg },
          el("p", { class: "stay-k" }, kicker), el("strong", {}, p.leg),
          el("p", { class: "small stay-sub" }, String(m.body || "").split(/(?<=[.!?])\s/)[0].slice(0, 140)),
          el("p", { class: "small stay-price" }, priced ? String(p.label).replace(/^Book: /, "") : (p.price_why ? "No live price: " + String(p.price_why).slice(0, 120) : "No live price yet")),
          el("div", { class: "stay-row" }, ...btns));
      }));
  }
  let kindLegs = [];
  function paintKinds(legs) {
    kindLegs = legs || []; if (!tabsOn) return;
    const T = window.TravelTeam;
    for (const [k, def] of Object.entries(KIND_TABS)) {
      const P = $("#panel-" + k); if (!P) continue;
      const si = Math.min(kindSeg[k] || 0, def.segs.length - 1), seg = def.segs[si];
      const fits = (sg, g) => sg.bys.includes(String(g.by || "").toLowerCase()) && (!sg.keep || sg.keep(g));
      const parts = (legs || []).filter((g) => fits(seg, g));
      if (seg.whatsOn) parts.sort((a, b) => String(cleanEvent(a.event).start).localeCompare(String(cleanEvent(b.event).start)));
      const counts = def.segs.map((sg) => (legs || []).filter((g) => fits(sg, g)).length);
      const kids = [el("h3", {}, TAB_LABEL[k])];
      if (def.segs.length > 1) kids.push(el("div", { class: "kind-segs", role: "group", "aria-label": TAB_LABEL[k] }, ...def.segs.map((sg, j) =>
        el("button", { type: "button", class: "kind-seg" + (j === si ? " on" : ""), "aria-pressed": j === si ? "true" : "false", onclick: () => { kindSeg[k] = j; paintKinds(legs); } }, sg.label + (counts[j] ? " · " + counts[j] : "")))));
      // The trip's days on every section (1 Jan); What's on keeps its map of the day's events (his ask 29 Dec 06:21, mockup
      // 26; notice v17). A day shows the parts on it; what has no date (the places to ask about, his saved lists) stays below.
      const on = dayOn(), shownParts = on ? parts.filter((g) => partOn(g, on)) : parts, row = dayRow(k, parts);
      if (row) kids.push(row);
      if (seg.whatsOn && sightsMapOn() && shownParts.length) kids.push(eventsMap(shownParts));
      if (on && parts.length && !shownParts.length) kids.push(el("p", { class: "muted day-none" }, "Nothing on that day yet."));
      const undated = on ? parts.filter((g) => !partDates(g)).length : 0;
      if (undated) kids.push(el("p", { class: "muted small day-undated" }, undated + (undated === 1 ? " part has" : " parts have") + " no date yet: see All days."));
      if (!parts.length && seg.whatsOn) {
        const cities = tripCities(current).join(", "), when = current.date_from ? fmtDate(current.date_from) + (current.date_to ? "–" + fmtDate(current.date_to) : "") : "the trip";
        kids.push(el("p", { class: "muted kind-none" }, "Nothing on yet. Festivals, concerts, shows and games during your days land here, with when tickets go on sale."),
          el("button", { type: "button", class: "chip yes", onclick: () => { askMate("events"); const t = $("#talk-text"); if (t) t.value = t.value + "what's on in " + (cities || "the trip's cities") + " during " + when + "? Festivals, concerts, shows, games."; } }, "Ask what's on"));
      } else if (!parts.length && !seg.places) kids.push(el("p", { class: "muted kind-none" }, def.none));
      const ul = el("ol", { class: "legs itin kind-list" });
      for (const g of shownParts) {
        const li = legCard(g); li.classList.add("kind-card");
        const foot = li.querySelector(".leg-foot");
        if (foot) foot.append(el("button", { type: "button", class: "link small", onclick: () => { showTab("trip"); const it = [...document.querySelectorAll("#itinerary li")].find((x) => x.dataset.legTitle === g.title); if (it) { setFold(it, false); it.scrollIntoView({ behavior: "smooth", block: "center" }); } } }, "On the itinerary"));
        markLeg(li, bookedTitles);
        const body = li.querySelector(".leg-body"), vis = (q) => { const x = li.querySelector(q); return x && !x.hidden; };
        if (body) { body.classList.toggle("is-booked", vis(".booked-mark")); body.classList.toggle("is-started", vis(".started-mark")); }
        if (vis(".booked-mark")) li.querySelectorAll("a.book, a.book-direct").forEach((a) => a.remove());   // booked: no Book link
        ul.append(li);
      }
      if (shownParts.length) kids.push(ul);
      { const pc = placeCards(k, si), listed = (k === "food" || k === "culture" && si === 1) && tripPlaces().some((x) => !x.vague);   // the list below has a line per place
        if (pc || listed) { const i = kids.findIndex((n) => n.classList && n.classList.contains("kind-none")); if (i >= 0) kids.splice(i, 1); if (pc) kids.push(pc); } }
      const team = seg.team.map((t) => T && T.TEAM.find((x) => x.key === t)).filter(Boolean);
      if (team.length) kids.push(el("div", { class: "ask-corner" }, ...team.map((m) => {
        const f = el("span", { class: "face" }); f.innerHTML = T.svg(m.key);
        return el("button", { type: "button", class: "ask-bubble", "data-agent": m.key, onclick: () => askMate(m.key) }, f, "Ask " + m.name);
      })));
      P.replaceChildren(...kids, ...(placeSecs[k] && (k !== "culture" || seg.places) ? [placeSecs[k]] : []));
    }
    if (typeof paintAlts === "function" && lastThread) paintAlts();
    if (typeof paintStayCards === "function") paintStayCards();
    if (typeof tsAskPaint === "function") tsAskPaint();
    if (typeof paintExec === "function") paintExec();
    dayInView();
  }
  // The storybook map (D-591), over the plain map: drawn from the same parts' places; a city circle flies the map below
  // to that city. Re-drawn only when the places or the trip's name change.
  let storySig = "";
  function paintStory() {
    const host = $("#story-wrap"); if (!host || !window.StoryMap || !current) return;
    const legs = (mapLegs || []).map((g) => ({ by: g.by, title: g.title, places: (Array.isArray(g.places) ? g.places : []).filter(okPlace) }));
    const sig = JSON.stringify([current.id, current.title, current.date_from, current.date_to, legs]);
    if (sig === storySig) return; storySig = sig;
    if (!legs.some((g) => g.places.length)) { host.hidden = true; host.replaceChildren(); return; }
    const mids = [...new Set(legs.filter((g) => /^(rail|air|bus|coach|ferry|train)$/i.test(String(g.by))).flatMap((g) => g.places.map((p) => String(p.name).split(",")[0])))].slice(1, -1).slice(0, 3);
    const sub = current.date_from ? fmtDate(current.date_from) + (current.date_to ? " – " + fmtDate(current.date_to) : "") : "";
    window.StoryMap.render(host, { legs, title: current.title, sub, line: mids.join("  ·  "), onCity: (pts) => {
      const w = $("#trip-map-wrap"); if (!w || w.hidden) return;
      if (tripFrame) { w.scrollIntoView({ behavior: "smooth", block: "start" }); tripFit(pts); return; }
      if (!tripMap || !window.L) return;
      w.scrollIntoView({ behavior: "smooth", block: "start" });
      const b = window.L.latLngBounds(pts.map((p) => [p.lat, p.lng])); if (b.isValid()) tripMap.flyToBounds(b.pad(0.5), { maxZoom: 15, duration: 0.8 });
    } }).catch(() => { host.hidden = true; });
  }
  function paintMap() {
    paintStory();
    const wrap = $("#trip-map-wrap"); if (!wrap || !window.L) return;
    const pts = []; const lines = [];
    for (const g of mapLegs || []) {
      const ps = (Array.isArray(g.places) ? g.places : []).filter(okPlace); if (!ps.length) continue;
      const booked = bookedTitles.has(String(g.title || "").trim().toLowerCase()) || (!!g.hotelTitle && bookedTitles.has(String(g.hotelTitle).trim().toLowerCase()));
      // A stay whose hotel he added is picked: it shows by name on the map (his recording 30 Dec 22:30: decisions changed nothing there).
      const picked = !booked && !!g.hotel;
      for (const p of ps) pts.push({ p, g, booked, picked });
      if (ps.length >= 2) lines.push({ a: ps[0], b: ps[ps.length - 1], path: ps, booked, by: g.by });
    }
    // Before there's a plan, the brief's cities on the map (notice v19).
    if (!pts.length && appleTripOn() && noticeAtLeast(19) && current && (briefCities(current).length || homeCity)) { wrap.hidden = false; paintBriefTrip(); tripSheetSync(); return; }
    wrap.hidden = !pts.length; if (!pts.length) { tripSheetSync(); return; }
    if (appleTripOn()) { paintAppleTrip(pts, lines); tripSheetSync(); return; }
    if (!tripMap) {
      tripMap = window.L.map("trip-map", { scrollWheelZoom: false, attributionControl: true });
      window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, referrerPolicy: "strict-origin-when-cross-origin",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(tripMap);
    }
    if (mapLayer) mapLayer.remove();
    mapLayer = window.L.featureGroup().addTo(tripMap);
    for (const l of lines) window.L.polyline([[l.a.lat, l.a.lng], [l.b.lat, l.b.lng]], { color: l.by === "air" ? "#7a7a7a" : "#2f6f4e", weight: 3, dashArray: l.booked ? null : "6 6", opacity: 0.9 }).addTo(mapLayer);
    const seen = new Map();
    for (const x of pts) { const k = x.p.name + "|" + x.p.lat.toFixed(3) + "|" + x.p.lng.toFixed(3); if (!seen.has(k)) seen.set(k, []); seen.get(k).push(x); }
    for (const [, xs] of seen) {
      const p = xs[0].p, booked = xs.every((x) => x.booked);
      const pop = el("div", { class: "map-pop" }, el("strong", {}, p.name), ...xs.map((x) => el("div", { class: "small" }, x.g.title + " · " + (x.booked ? "Booked" : "Tentative"))),
        extLink("https://maps.apple.com/?ll=" + p.lat + "," + p.lng + "&q=" + encodeURIComponent(p.name), "Open in Apple Maps", "small"));
      window.L.circleMarker([p.lat, p.lng], { radius: 8, color: "#1d3b2c", weight: 2, fillColor: "#2f6f4e", fillOpacity: booked ? 0.95 : 0.1 }).bindPopup(pop).addTo(mapLayer);
    }
    $("#trip-map-note").textContent = "Filled pins are booked; hollow ones tentative. Map data from OpenStreetMap; tap a pin to open it in Apple Maps.";
    if (!$("#panel-trip") || !$("#panel-trip").hidden) fitMap();
  }
  // The trip's line on Apple's map (board 15, notice v13): the plan's own coordinates are posted to the framed map page,
  // so nothing is searched and no name goes to Apple. If Apple's map can't load, the OpenStreetMap map comes back.
  let tripFrame = null, appleTripFailed = false, appleStops = [];
  const appleTripOn = () => !!CFG.MAPKIT_TOKEN && noticeAtLeast(13) && !appleTripFailed;
  function paintAppleTrip(pts, lines) {
    const box = $("#trip-map"); if (!box) return;
    const seen = new Map();
    for (const x of pts) { const k = x.p.name + "|" + x.p.lat.toFixed(3) + "|" + x.p.lng.toFixed(3); if (!seen.has(k)) seen.set(k, []); seen.get(k).push(x); }
    appleStops = [...seen.values()].map((xs, i, all) => ({ id: "s" + i, p: xs[0].p, xs, booked: xs.every((x) => x.booked), picked: !xs.every((x) => x.booked) && xs.some((x) => x.picked || x.booked), hotel: (xs.find((x) => x.g.hotel) || {}).g ? xs.find((x) => x.g.hotel).g.hotel : "", ends: i === 0 || i === all.length - 1 }));
    const msg = { type: "trip", dark: darkNow(), bottom: tsPad(), explore: exploredOf(lastThread).map(({ id, name }) => ({ id, name })),
      stops: appleStops.map((s) => ({ id: s.id, name: String(s.p.name).split(",")[0] + (s.hotel ? " · " + String(s.hotel).slice(0, 40) : ""), at: [s.p.lat, s.p.lng], booked: s.booked, picked: s.picked, ends: s.ends })),
      lines: lines.map((l) => ({ path: l.path.slice(0, 30).map((q) => [q.lat, q.lng]), by: l.by, booked: l.booked })) };
    tripFrameOn(box);
    tripFrame._msg = msg;
    if (tripFrame._ready && tripFrame.contentWindow) tripFrame.contentWindow.postMessage(msg, location.origin);
    $("#trip-map-note").textContent = "Solid lines and filled stops are booked; dashed ones tentative; flights grey. Tap a stop for its parts.";
  }
  function tripFrameOn(box) {
    if (!tripFrame || !box.contains(tripFrame)) {
      if (tripMap) { try { tripMap.remove(); } catch (_) { /* gone */ } tripMap = null; mapLayer = null; }
      tripFrame = el("iframe", { class: "trip-map-frame", title: "Map of the trip", src: MAP_SRC, referrerpolicy: "no-referrer" });
      box.classList.add("is-apple"); box.replaceChildren(tripFrame, el("div", { id: "trip-map-pick", class: "trip-map-pick", hidden: "" }));
    }
  }
  function paintBriefTrip() {
    const box = $("#trip-map"); if (!box || !current) return;
    appleStops = [];
    tripFrameOn(box);
    // Each place with its region and country from the brief, so Apple's search finds the right one (30 Dec 19:28).
    const bp = (briefs[current.id] || {}).payload || {};
    const stops = (Array.isArray(bp.stops) && bp.stops.length || Array.isArray(bp.places) && bp.places.length) ? stopsOf(bp).filter((x) => x && x.name) : [];
    tripFrame._msg = { type: "trip-brief", home: homeCity || "", dark: darkNow(), bottom: tsPad(), places: stops.slice(0, 12).map((x) => ({ name: String(x.name), region: x.region || "", cc: x.cc || "" })), explore: exploredOf(lastThread).map(({ id, name }) => ({ id, name })) };
    if (tripFrame._ready && tripFrame.contentWindow) tripFrame.contentWindow.postMessage(tripFrame._msg, location.origin);
    $("#trip-map-note").textContent = "Your home and the places in the brief. The trip's line comes with the plan.";
  }
  // ---- The Trip tab as a map with a sheet (his pick 30 Dec 16:48, option B; on a phone) ----
  // The map fills the screen behind; the Trip tab is a sheet over it: the trip's name and dates, where it stands, then the
  // days, the team and the folds. Moving the map shrinks the sheet to its title; a tap or a drag on the handle opens it.
  // The sheet still swipes sideways to the trip's next section, as the tab did; the map stays.
  let tsOn = false, tsHead = null, tsSheet = null, tsTab = "", tsPeek = null, chatFrom = "trip", chatFilter = "all";
  function paintPeek(text) {
    const p = $("#ts-peek"); if (!p) return;
    if (!text) { p.hidden = true; p.replaceChildren(); return; }
    const x = el("button", { type: "button", class: "linkish", "aria-label": "Close" }, "×"); x.addEventListener("click", () => paintPeek(""));
    p.replaceChildren(el("span", { class: "ts-peek-t" }, text), x); p.hidden = false;
  }
  // Which teammate a section's box speaks to: the section's own Ask button names them.
  function tsAskPaint() {
    const f = $("#ts-ask"); if (!f) return;
    const det = $("#trip-detail"), tab = det ? det.dataset.tab : "";
    // Every section has the box (his ask 31 Dec 00:22): the Trip tab and Wallet speak to Mercury, the Suitcase to Atlas, the
    // rest to their section's teammate; Chat has its own. Above it, that teammate's latest word, cut to one short line.
    const b = tab && tab !== "chat" ? $("#panel-" + tab + " .ask-corner .ask-bubble") : null;
    const key = b ? b.dataset.agent : { trip: "steward", wallet: "steward", suitcase: "suitcase" }[tab] || "";
    const T = window.TravelTeam, m = key && T && T.TEAM.find((x) => x.key === key);
    f.hidden = !m; if (!m) return;
    if (f.dataset.agent && f.dataset.agent !== m.key && !tsPeek) $("#ts-ask-text").value = "";   // a draft to one teammate doesn't follow him to the next section
    f.dataset.agent = m.key; $("#ts-ask-text").placeholder = tab === "trip" ? "Ask the team…" : "Ask " + m.name + "…";
    if (tsPeek) return;   // a question just sent: its "on it" line stays until the reply
    const team = tab === "trip" ? null : [m.key, ...[...((b && b.closest(".ask-corner")) || { querySelectorAll: () => [] }).querySelectorAll(".ask-bubble")].map((x) => x.dataset.agent)];
    const said = (lastThread || []).filter((x) => x.agent && x.body && ["agent", "suggestion", "proposal"].includes(x.kind) && (!team || team.includes(x.agent))).pop();
    paintPeek(said ? mateName(said.agent) + ": " + sayOf(said) : "");
  }
  // Fill the box with a question about one card (his pick C): nothing is sent until he taps Send.
  function askAbout(agent, text) {
    const f = $("#ts-ask");
    if (f && !f.hidden && tsOn) { const i = $("#ts-ask-text"); i.value = text; i.focus(); return; }
    askMate(agent); const t = $("#talk-text"); if (t) t.value = text;
  }
  const tsMarks = {};
  const tsOk = () => matchMedia("(max-width:720px)").matches && appleTripOn() && tabsOn;
  const TS_SIZES = ["small", "open", "tall"];
  function tsPx(s) {
    const avail = innerHeight - cssPx("--ex-top", 118) - cssPx("--ex-bar", 100);
    // Chat's middle height holds its digest whole (30 Dec 22:30); the other sections keep theirs.
    return s === "small" ? 112 : s === "tall" ? Math.max(320, avail - 40) : Math.round(Math.max(280, avail * (tsTab === "chat" || tsTab === "trip" ? .66 : .58)));
  }
  const tsSize = () => (tsHead && tsHead.dataset.size) || "open";
  function tsPad() { return tsOn ? Math.min(560, cssPx("--ex-bar", 100) + tsPx(tsSize() === "small" ? "small" : "open") + 16) : 0; }
  function tsSet(s) {
    const pt = tsSheet; if (!pt || !tsHead) return;
    tsHead.dataset.size = s; pt.dataset.size = s; pt.style.setProperty("--tsh", tsPx(s) + "px");
    if (s === "open") { tsMarkLong(); paintDigest(); }
    // On Chat, a change of height lands on the newest message, clear of the box (his recording 30 Dec 21:47).
    // Again once the height has finished changing (0.28 s), since a scroll during it is capped at the old height.
    if (s !== "small" && tsTab === "chat") { const go = () => { pt.scrollTop = pt.scrollHeight; }; requestAnimationFrame(() => requestAnimationFrame(go)); setTimeout(go, 340); }
    const g = tsHead.querySelector(".ex-grab"); if (g) { g.setAttribute("aria-expanded", String(s !== "small")); g.setAttribute("aria-label", s === "small" ? "Open the trip" : s === "tall" ? "Show less" : "Show more"); }
    if (s !== "small") pt.scrollTop = Math.min(pt.scrollTop, pt.scrollTop);
  }
  function tsBuild() {
    if (tsHead) return tsHead;
    const grab = el("button", { type: "button", class: "ex-grab", "aria-expanded": "true", "aria-controls": "panel-trip" }, el("span", { "aria-hidden": "true" }));
    const title = el("h2", { class: "ts-title" }), meta = el("p", { class: "ts-meta" });
    const edit = el("button", { type: "button", class: "ts-edit" }, "Edit trip");
    edit.addEventListener("click", () => { showTab("trip"); tsSet("tall"); const b = $("#trip-edit-btn"); if (b) b.click(); const m = $("#trip-more"); if (m) m.open = true; });
    const top = el("div", { class: "ts-top" }, el("div", { class: "ts-t" }, title, meta), edit);
    tsHead = el("div", { id: "ts-head", class: "ts-head", "data-size": "open" }, grab, top, el("p", { class: "ts-peekline", hidden: "" }), el("div", { class: "ts-chips" }));
    // The chips follow the to-do card, the station and who's working.
    { const mo = new MutationObserver(() => { if (tsOn) tsPaintHead(); });
      for (const id of ["trip-todo", "trip-stage", "rail-working"]) { const n = $("#" + id); if (n) mo.observe(n, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] }); } }
    // The chat box on every section (his pick A, 30 Dec 19:35): addressed to the section's teammate; the reply goes in the
    // one chat and shows here as a line with Open in Chat.
    const askIn = el("input", { type: "text", id: "ts-ask-text", maxlength: "1000", autocomplete: "off", enterkeyhint: "send", "aria-label": "Ask the team" });
    // One way to the whole conversation, always in the same place (his asks 1 Jan 17:48 and 17:51: "Aren't these duplicative?";
    // "Give the option to review full conversation history as a button but default to the smaller chat box").
    const whole = el("button", { type: "button", class: "ts-whole", id: "ts-whole", "aria-label": "Full conversation", title: "Full conversation" });
    whole.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.4"/><path d="M3.5 3.8v4.6h4.6"/><path d="M12 7.5V12l3.2 1.9"/></svg>';
    whole.addEventListener("click", () => showTab("chat"));
    const askF = el("form", { class: "ts-ask", id: "ts-ask", hidden: "" }, el("div", { class: "ts-peek", id: "ts-peek", hidden: "" }), el("div", { class: "ts-ask-row" }, whole, askIn, el("button", { type: "submit" }, "Send")));
    askF.addEventListener("submit", (e) => { e.preventDefault(); const t = askIn.value.trim(); if (!t) return;
      const T = window.TravelTeam, m = T && T.TEAM.find((x) => x.key === askF.dataset.agent), names = LIVE_TEAM.map((k) => (T && T.TEAM.find((x) => x.key === k) || {}).name).filter(Boolean);
      const said = m && !new RegExp("^(" + names.join("|") + ")\\b", "i").test(t) ? m.name + ", " + t : t;
      askIn.value = ""; tsPeek = { after: Date.now() - 2000, agent: askF.dataset.agent || "" }; paintPeek("Sent. " + (m ? m.name : "The team") + " is on it…"); sendTalk(said); });
    tsSheet = el("section", { id: "trip-sheet", class: "trip-sheet", "aria-label": "The trip" }, tsHead, el("div", { class: "ts-body" }), askF);
    tsSheet.addEventListener("click", (e) => { if (tsSize() !== "open") return; const li = e.target.closest("#thread > li.msg.ts-long"); if (!li || e.target.closest("a, button, input, select, textarea")) return; li.classList.toggle("ts-x"); });
    grab.addEventListener("click", () => { if (grab._dragged) { grab._dragged = false; return; } const s = tsSize(); tsSet(s === "small" ? "open" : s === "open" ? "tall" : "open"); });
    top.addEventListener("click", (e) => { if (!e.target.closest(".ts-edit") && tsSize() === "small") tsSet("open"); });
    // Up and down on the handle or the title resizes the sheet; it snaps to the nearest size.
    let g = null;
    for (const h of [grab, top]) {
      h.addEventListener("touchstart", (e) => { if (e.touches.length !== 1 || e.target.closest(".ts-edit")) { g = null; return; } g = { y0: e.touches[0].clientY, t0: performance.now(), h0: tsPx(tsSize()), dy: 0, on: false }; }, { passive: true });
      h.addEventListener("touchmove", (e) => { if (!g) return; g.dy = e.touches[0].clientY - g.y0; if (!g.on && Math.abs(g.dy) < 8) return; g.on = true;
        const pt = tsSheet; pt.classList.add("dragging"); pt.style.setProperty("--tsh", Math.max(60, Math.min(tsPx("tall"), g.h0 - g.dy)) + "px"); }, { passive: true });
      h.addEventListener("touchend", () => { if (!g) return; const s = g; g = null; if (!s.on) return; const pt = tsSheet; pt.classList.remove("dragging"); grab._dragged = true; setTimeout(() => { grab._dragged = false; }, 400);
        const hgt = s.h0 - s.dy, v = s.dy / Math.max(1, performance.now() - s.t0);
        let pick = TS_SIZES.map((k) => [k, tsPx(k)]).reduce((a, b) => Math.abs(b[1] - hgt) < Math.abs(a[1] - hgt) ? b : a)[0];
        if (Math.abs(v) > .6 && pick === tsSize()) { const i = TS_SIZES.indexOf(pick); pick = TS_SIZES[Math.max(0, Math.min(2, i + (v < 0 ? 1 : -1)))]; }
        tsSet(pick); }, { passive: true });
    }
    return tsHead;
  }
  // Move a node into the sheet, leaving a mark where it goes back.
  // The whole chat at full height (the mockup, 1 Jan): its name, Done back to the section it was opened from, and filters:
  // everything, that section's teammates, decisions, and the people on the trip.
  function paintChatTop() {
    const panel = $("#panel-chat"); if (!panel) return;
    let top = $("#chat-top"); if (!top) { top = el("div", { id: "chat-top", class: "chat-top" }); panel.prepend(top); }
    const from = chatFrom && chatFrom !== "chat" ? chatFrom : "trip";
    const b = $("#panel-" + from + " .ask-corner"), mates = b ? [...b.querySelectorAll(".ask-bubble")].map((x) => x.dataset.agent) : [];
    const fs = [["all", "Everything"], ...(mates.length ? [["sec", TAB_LABEL[from] || "This section"]] : []), ["dec", "Decisions"], ["people", "Just us"]];
    if (!fs.some(([k]) => k === chatFilter)) chatFilter = "all";
    const done = el("button", { type: "button", class: "chat-done" }, "Done");
    done.addEventListener("click", () => { chatFilter = "all"; applyChatFilter(); showTab(from); });
    top.replaceChildren(el("div", { class: "chat-top-row" }, el("h3", {}, "Chat"), done),
      el("div", { class: "chat-filters", role: "group", "aria-label": "Show" }, ...fs.map(([k, label]) => { const c = el("button", { type: "button", class: "chat-f" + (k === chatFilter ? " on" : ""), "aria-pressed": String(k === chatFilter) }, label);
        c.addEventListener("click", () => { chatFilter = k; paintChatTop(); }); return c; })));
    top._mates = mates; applyChatFilter();
  }
  function applyChatFilter() {
    const top = $("#chat-top"), mates = (top && top._mates) || [], f = tsOn ? chatFilter : "all";
    for (const li of $$("#thread > li")) {
      const by = [...li.classList].find((c) => c.startsWith("by-")), ag = by ? by.slice(3) : "";
      const keep = f === "all" || (f === "sec" && mates.includes(ag)) || (f === "dec" && (li.classList.contains("proposal") || li.classList.contains("journey"))) || (f === "people" && li.classList.contains("me"));
      li.classList.toggle("f-hide", !keep);
    }
  }
  function tsTake(id, into) { const n = $("#" + id); if (!n || tsMarks[id]) return; const mk = document.createComment("ts:" + id); n.before(mk); tsMarks[id] = mk; into.append(n); }
  function tsGive() { for (const [id, mk] of Object.entries(tsMarks)) { const n = $("#" + id); if (n && mk.parentNode) mk.replaceWith(n); delete tsMarks[id]; } }
  function tripSheetSync() {
    const det = $("#trip-detail"), pt = $("#panel-trip"), wrap = $("#trip-map-wrap");
    // Every section of the trip (his recording 30 Dec 18:09): the map stays behind as he moves between them.
    const want = !!(current && det && !det.hidden && tsOk() && wrap && !wrap.hidden && tripFrame);
    if (want && typeof exFit === "function") exFit();
    // Chat opens taller, so the conversation has room; the other sections open at the usual height.
    const tab = det ? det.dataset.tab : "";
    if (want && tsOn && tab !== tsTab) { if (tab === "chat" && tsTab && tsTab !== "chat") chatFrom = tsTab; tsTab = tab; if (tsSize() !== "small") tsSet(tab === "chat" ? "tall" : "open"); if (tab === "chat") paintChatTop(); }
    if (want === tsOn) { if (want) { tsPaintHead(); tsSet(tsSize()); tsAskPaint(); } return; }
    tsTab = tab;
    tsOn = want;
    if (want) {
      // The map goes behind the page, out of the Trip section, so it stays on every section (it reloads once, here); the
      // sections themselves go into the sheet, under one slim header. Only the handle, the title and the chips stay put.
      const h = tsBuild(), body = tsSheet.querySelector(".ts-body"), main = det.querySelector(".trip-main");
      if (main && !main.id) main.id = "trip-main";
      tsTake("trip-map-wrap", det); tsTake("trip-edit", body); tsTake("trip-main", body);
      det.append(tsSheet); det.classList.add("trip-sheet-on"); tsPaintHead(); tsSet(tab === "chat" ? "tall" : "open"); tsAskPaint();
      void pt;
    } else {
      tsGive(); if (tsSheet) tsSheet.remove(); det.classList.remove("trip-sheet-on");
    }
    paintExec();   // the days row depends on which layout shows
    // the map's pins clear of the sheet
    if (tripFrame && tripFrame._msg) { tripFrame._msg.bottom = tsPad(); if (tripFrame._ready && tripFrame.contentWindow) tripFrame.contentWindow.postMessage(tripFrame._msg, location.origin); }
  }
  // Each height says less (his recording 30 Dec 21:47): the lowest shows the title and one line from the latest team
  // message; the middle shows the last few messages cut to two lines; only full height shows everything.
  // A message's summary is its first sentence, up to 140 characters (*Claude's choice*).
  const tsSummary = (t) => { const x = String(t || "").replace(/\s+/g, " ").trim(); const m = /^(.{20,140}?[.!?])(\s|$)/.exec(x); const f = m ? m[1] : x; return f.length > 140 ? f.slice(0, 139).trimEnd() + "…" : f; };
  function tsPeekLine() {
    const p = tsHead && tsHead.querySelector(".ts-peekline"); if (!p) return;
    const ms = (lastThread || []).filter((m) => m && m.body && (m.kind === "agent" || m.kind === "suggestion" || m.kind === "proposal" || m.kind === "user"));
    const m = ms[ms.length - 1];
    if (!m) { p.textContent = ""; p.hidden = true; return; }
    const tm = window.TravelTeam && window.TravelTeam.TEAM && window.TravelTeam.TEAM.find((x) => x.key === m.agent);
    const who = m.kind === "user" ? "You" : (tm && tm.name) || "The team";
    p.replaceChildren(el("strong", {}, who + ": "), tsSummary(m.body)); p.hidden = false;
  }
  // Chat's middle height is a digest of what matters (his recording 30 Dec 22:30: "When condensed, the chat disappears and
  // the most pertinent information isn't included"): what he's picked and booked, the cards still waiting on him, the
  // team's last word and his own, each one line, and a way to the full chat.
  function paintDigest() {
    const panel = $("#panel-chat"); if (!panel) return;
    let d = $("#ts-digest"); if (!d) { d = el("section", { id: "ts-digest", class: "ts-digest", "aria-label": "Where the chat stands" }); panel.prepend(d); }
    const rows = [];
    const legs = binderLegs && binderLegs.trip === current ? binderLegs : [];
    const done = legs.filter((g) => g.hotel || bookedTitles.has(String(g.title || "").toLowerCase()) || (g.hotelTitle && bookedTitles.has(String(g.hotelTitle).toLowerCase())));
    for (const g of done.slice(0, 3)) {
      const bk = bookedTitles.has(String(g.title || "").toLowerCase()) || (g.hotelTitle && bookedTitles.has(String(g.hotelTitle).toLowerCase()));
      rows.push(el("li", { class: "dg-pick" + (bk ? " dg-booked" : "") }, el("strong", {}, bk ? "Booked: " : "Picked: "), (g.hotel ? g.hotel + " · " : "") + String(g.title || "") + (bk ? "" : " · to book")));
    }
    const open = (lastThread || []).filter((m) => m.kind === "proposal" && m.payload && m.payload.type === "book" && !(m.payload.part && partChosen.has(String(m.payload.part).toLowerCase())));
    if (open.length) rows.push(el("li", { class: "dg-open" }, el("strong", {}, open.length + (open.length === 1 ? " card waits on you: " : " cards wait on you: ")), open.slice(-3).map((m) => String(m.payload.leg || "").replace(/, [^,]+$/, "")).filter(Boolean).join(", ")));
    const said = (lastThread || []).filter((m) => m.body && (m.kind === "agent" || m.kind === "suggestion"));
    const last = said[said.length - 1];
    if (last) { const tm = window.TravelTeam && window.TravelTeam.TEAM && window.TravelTeam.TEAM.find((x) => x.key === last.agent); rows.push(el("li", { class: "dg-said" }, el("strong", {}, ((tm && tm.name) || "The team") + ": "), tsSummary(last.body))); }
    const mine = (lastThread || []).filter((m) => m.kind === "user" && m.body).pop();
    if (mine) rows.push(el("li", { class: "dg-mine" }, el("strong", {}, "You: "), tsSummary(mine.body)));
    const full = el("button", { type: "button", class: "linkish dg-full" }, "Show the full chat ›");
    full.addEventListener("click", () => tsSet("tall"));
    d.replaceChildren(el("ul", { class: "dg-list" }, ...(rows.length ? rows : [el("li", { class: "muted" }, "Nothing in the chat yet.")])), full);
    if (tsSheet && tsSize() === "open" && tsTab === "chat") { const go = () => { tsSheet.scrollTop = tsSheet.scrollHeight; }; requestAnimationFrame(go); setTimeout(go, 340); }
  }
  // ---- The trip at a glance, and a card for every place (his asks 31 Dec 00:22-00:27) ----
  // The brief's places, each marked vague when it names a kind of place rather than one ("Ski areas in Japan", "Big cities
  // in Japan"): Mercury suggests specific places for those first (his pick), and no other card waits on them.
  const VAGUE = /\b(areas|cities|towns|villages|regions|spots|places|resorts|islands|beaches|somewhere|anywhere)\b/i;
  function tripPlaces() {
    if (!current) return [];
    return tripCities(current).slice(0, 10).map((name) => ({ name: String(name), vague: VAGUE.test(String(name)) }));
  }
  const fz = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const pkey = (name) => fz(String(name).split(",")[0]).trim();
  // What the team has posted about a place: its cards and replies by these teammates that name it.
  function coverOf(agents, name) {
    const k = pkey(name); if (!k) return [];
    return (lastThread || []).filter((m) => {
      const p = m.payload || {}, by = p.by || m.agent;
      if (!agents.includes(by) && !(m.kind === "proposal" && agents.includes(m.agent))) return false;
      if (m.kind !== "proposal" || p.type !== "book") return false;
      return fz([p.leg, p.part, String(m.body || "").split("\n")[0]].join(" ")).includes(k);
    });
  }
  function legsAbout(bys, name) { const k = pkey(name); return (kindLegs || []).filter((g) => bys.includes(String(g.by || "").toLowerCase()) && fz([g.title, g.part].join(" ")).includes(k)); }
  // A teammate's word in one short line: a card reads as its pick, anything else as its first sentence.
  const sayOf = (m) => m.kind === "proposal" && m.payload && m.payload.leg ? "Pick: " + String(m.payload.leg).slice(0, 90) : tsSummary(m.body);
  const mateName = (key) => { const T = window.TravelTeam, m = T && T.TEAM.find((x) => x.key === key); return m ? m.name : "the team"; };
  // A teammate's line for a place (his pick 31 Dec 10:38): looking, picks in the chat, looked with nothing, or not yet.
  // Picks open the chat; otherwise a tap fills the box below. The box is the one way to ask.
  function teamLine(agent, name, hk) {
    const who = mateName(agent), n = coverOf([agent], name).length, fs = fpState(agent, name);
    const when = current && current.date_from ? fmtDate(current.date_from) + (current.date_to ? "–" + fmtDate(current.date_to) : "") : "our dates";
    const ask = agent === "events" ? "Apollo, what's on and what to see in " + name.split(",")[0] + " during " + when + "?" : "Ceres, what should we try in " + name.split(",")[0] + "? Local guides first.";
    const [cls, text, act] = fs === "busy" ? ["busy", who + " is looking…", null]
      : n ? ["done", who + ": " + n + (n === 1 ? " pick" : " picks") + " in the chat ›", () => showTab("chat")]
      : fs === "tried" ? ["tried", who + " looked: nothing to show yet. Ask again ›", () => askAbout(agent, ask)]
      : ["open", "Not looked at yet. Ask " + who + " ›", () => askAbout(agent, ask)];
    return act ? el("button", { type: "button", class: "linkish pg-team pg-" + cls, onclick: act }, text) : el("p", { class: "pg-team pg-" + cls }, text);
  }
  // The brief's vague phrases, once, as one line to Mercury (his pick 31 Dec 10:38; they had been a card on every section).
  function vagueLine(ps) {
    const v = (ps || tripPlaces()).filter((x) => x.vague); if (!v.length) return null;
    const busy = v.some((x) => fpState("steward", x.name) === "busy");
    const b = el("button", { type: "button", class: "linkish" }, busy ? "Mercury is looking…" : "Ask Mercury ›");
    b.addEventListener("click", () => askAbout("steward", "Mercury, for " + v.map((x) => "\"" + x.name + "\"").join(" and ") + ", suggest two or three specific places each to choose from. I'll confirm before the team starts on them."));
    return el("p", { class: "vague-line muted small" }, v.length + (v.length === 1 ? " place" : " places") + " to name first (" + v.map((x) => x.name).join(", ") + ") · ", b);
  }
  // One card: the place and where it stands. A tap on it fills the box below; nothing is sent until he taps Send.
  function placeCard(title, state, line, agent, ask, label) {
    const fs = state === "open" || state === "vague" ? fpState(agent, title) || (agent === "rail" ? fpState("air", title) : "") : "";
    if (fs === "busy") { state = "busy"; line = mateName(agent) + " is looking…"; }
    else if (fs === "tried") line = mateName(agent) + " looked: nothing to show yet. Ask again with more to go on.";
    const card = el("button", { type: "button", class: "place-card pc-" + state, "data-place": title, "aria-label": title + ": " + line + " Ask " + mateName(agent) }, el("span", { class: "pc-k" }, title),
      el("span", { class: "pc-s" }, line + (state === "busy" ? "" : " Ask " + mateName(agent) + " ›")));
    card.addEventListener("click", () => askAbout(agent, ask));
    return card;
  }
  // The cards a section shows for its places (his pick: one per place until the team has looked; lodging and transport
  // first, the other sections the same way). A vague place gets Mercury's card instead.
  function placeCards(k, si) {
    const ps = tripPlaces(); if (!ps.length || !current) return null;
    const when = current.date_from ? fmtDate(current.date_from) + (current.date_to ? "–" + fmtDate(current.date_to) : "") : "our dates";
    const cards = [], specific = ps.filter((x) => !x.vague);
    const vagueCard = (x) => placeCard(x.name, "vague", "A kind of place, not one yet. Mercury can suggest two or three to choose from.", "steward",
      "Mercury, for \"" + x.name + "\", which two or three specific places would you suggest? I'll confirm before the team starts.", "Ask Mercury for places");
    const each = (agents, bys, ask, line) => { for (const x of ps) {
      if (x.vague) continue;
      const got = coverOf(agents, x.name).length + legsAbout(bys, x.name).length;
      if (!got) cards.push(placeCard(x.name, "open", line, agents[0], ask(x.name)));
    } };
    if (k === "stays") each(["stay"], ["stay"], (n) => "Vesta, can you search the hotel guides for stays in " + n + " for " + when + "?", "Not looked at yet.");
    else if (k === "food" || k === "culture") return null;   // their lists carry a heading per place (31 Dec 10:38)
    else if (k === "transport" && si === 1) {
      for (const x of ps) {
        if (x.vague) continue;
        const got = coverOf(["around"], x.name).length + legsAbout(["around"], x.name).length;
        cards.push(got ? el("article", { class: "place-card pc-done", "data-place": x.name }, el("p", { class: "pc-k" }, x.name), el("p", { class: "pc-s" }, "Settled · " + got + (got === 1 ? " card" : " cards") + " from Abeona below."))
          : placeCard(x.name, "open", "Not looked at yet: local transit, passes and bike share.", "around", "Abeona, how do we get around " + x.name + "? Local transit, passes, the airport or station link, and bike share, from the operators' own pages."));
      }
    } else if (k === "transport") {
      const bp = (briefs[current.id] || {}).payload || {}, home = (homeCity || "").split(",")[0];
      const stops = [home, ...specific.map((x) => x.name.split(",")[0]), ...(bp.one_way ? [] : [home])].filter(Boolean);
      for (let i = 0; i + 1 < stops.length; i++) {
        const a = stops[i], b = stops[i + 1]; if (pkey(a) === pkey(b)) continue;
        const done = (kindLegs || []).some((g) => ["rail", "air", "coach", "ferry", "bus", "train"].includes(String(g.by || "").toLowerCase()) && fz(g.title).includes(pkey(a)) && fz(g.title).includes(pkey(b)));
        if (!done) cards.push(placeCard(a + " → " + b, "open", "Not looked at yet. Rail first; a flight only where rail can't do it.", "rail", "Janus, how do we get from " + a + " to " + b + "? Rail first; Iris if it has to fly."));
      }
    } else return null;
    const vl = vagueLine(ps);
    if (!cards.length && !vl) return null;
    return el("section", { class: "place-cards", "aria-label": "Each place" }, ...cards, ...(vl ? [vl] : []));
  }
  // After the chat loads, only the place cards and the summary are redrawn, so open cards and their state stay put.
  function paintPlaceCards() {
    for (const k of Object.keys(KIND_TABS)) {
      const P = $("#panel-" + k); if (!P) continue;
      const si = Math.min(kindSeg[k] || 0, KIND_TABS[k].segs.length - 1), old = P.querySelector(":scope > .place-cards"), pc = placeCards(k, si);
      if (old && pc) old.replaceWith(pc); else if (old) old.remove();
      else if (pc) { const none = P.querySelector(":scope > .kind-none"); if (none) none.replaceWith(pc); else { const at = P.querySelector(":scope > .ask-corner") || P.querySelector(":scope > .places-sec"); if (at) at.before(pc); else P.append(pc); } }
    }
    paintExec(); tsAskPaint();
  }
  // ---- The team's first pass (his asks 31 Dec 00:26-00:27; his picks: when a place is added, 20 runs a trip a day,
  // Mercury's places first for a vague phrase; notice v21) ----
  // While the owner has the trip open, the page asks each teammate once per place, one at a time: Mercury for a phrase
  // that names a kind of place, then Vesta, Abeona, Ceres and Apollo for each named place, then Janus or Iris for each leg.
  // The server keeps 5 of the day's runs for his own questions, never runs the same look-up twice, and shows each in the
  // chat as asked for him.
  let fpBusy = null; const fpTried = new Set(), fpStopped = new Set();
  const fpOn = () => noticeAtLeast(21) && CFG.STEWARD_LIVE === true && !!current && !!user && current.owner === user.id && !/^Exploring ideas$/.test(current.title || "");
  function fpJobs() {
    if (!fpOn()) return [];
    const ps = tripPlaces(), bp = (briefs[current.id] || {}).payload || {}, st = stopsOf(bp);
    const when = current.date_from ? fmtDate(current.date_from) + (current.date_to ? "–" + fmtDate(current.date_to) : "") : "our dates";
    const jobs = [];
    for (const x of ps.filter((y) => y.vague)) jobs.push({ kind: "mercury", key: "steward|" + pkey(x.name), place: x.name, agent: "steward",
      text: "Mercury, for \"" + x.name + "\", suggest two or three specific places to choose from, as a choice card. I'll confirm before the team starts on them." });
    const named = ps.filter((y) => !y.vague);
    const Q = {
      stay: (n) => "Vesta, first pass for " + n + ": two or three stays across price bands for " + when + ", from the hotel guides.",
      around: (n) => "Abeona, first pass for " + n + ": local transit, passes, the airport or station link, and bike share, from the operators' own pages.",
      dining: (n) => "Ceres, first pass for " + n + ": three places to eat and drink, local guides first.",
      events: (n) => "Apollo, first pass for " + n + ": what's on during " + when + ", and two or three sights." };
    for (const x of named) for (const a of ["stay", "around", "dining", "events"]) {
      if (coverOf([a], x.name).length || legsAbout([a], x.name).length) continue;
      jobs.push({ kind: "research", agent: a, place: x.name, key: a + "|" + pkey(x.name), question: Q[a](x.name.split(",")[0]) });
    }
    const home = (homeCity || "").split(","), homeCC = parseStop(homeCity || "").cc || "US";
    const ccOfName = (n) => { const h = st.find((y) => pkey(y.name) === pkey(n)); return (h && h.cc) || bp.country || ""; };
    const stops = [{ n: home[0], cc: homeCC }, ...named.map((x) => ({ n: x.name.split(",")[0], cc: ccOfName(x.name) })), ...(bp.one_way ? [] : [{ n: home[0], cc: homeCC }])].filter((x) => x.n);
    for (let i = 0; i + 1 < stops.length; i++) {
      const a = stops[i], b = stops[i + 1]; if (pkey(a.n) === pkey(b.n)) continue;
      if ((kindLegs || []).some((g) => ["rail", "air", "coach", "ferry", "bus", "train"].includes(String(g.by || "").toLowerCase()) && fz(g.title).includes(pkey(a.n)) && fz(g.title).includes(pkey(b.n)))) continue;
      const air = a.cc && b.cc && a.cc !== b.cc && (a.cc === homeCC || b.cc === homeCC);
      jobs.push({ kind: "research", agent: air ? "air" : "rail", place: a.n + " → " + b.n, key: (air ? "air" : "rail") + "|" + pkey(a.n) + ">" + pkey(b.n),
        question: air ? "Iris, first pass: flights from " + a.n + " to " + b.n + " for " + when + ", nonstop first; rail if it can be done by train." : "Janus, first pass: how do we get from " + a.n + " to " + b.n + " for " + when + "? Rail first; Iris if it has to fly." });
    }
    return jobs.filter((j) => !fpTried.has(current.id + "|" + j.key));
  }
  // A card's state while the first pass runs: looking now, or looked and nothing to show yet.
  function fpState(agent, place) { if (!current) return ""; const ends = String(place).split(" → "), k = agent + "|" + (ends.length === 2 ? pkey(ends[0]) + ">" + pkey(ends[1]) : pkey(place));
    if (fpBusy && fpBusy.trip === current.id && fpBusy.key === k) return "busy"; return fpTried.has(current.id + "|" + k) ? "tried" : ""; }
  async function firstPass() {
    if (fpBusy || !current || fpStopped.has(current.id) || researching) return;
    const job = fpJobs()[0]; if (!job) return;
    const tripId = current.id; fpBusy = Object.assign({ trip: tripId }, job); fpTried.add(tripId + "|" + job.key);
    if (tabsOn) paintPlaceCards();
    let st = 0;
    try {
      const body = job.kind === "mercury" ? { trip_id: tripId, text: job.text, first_pass: true } : { trip_id: tripId, research: { agent: job.agent, question: job.question, first_pass: true, place: job.place } };
      const { error } = await sb.functions.invoke("steward-chat", { body }); st = error ? (error.context && error.context.status) || 1 : 0;
    } catch (e) { st = 1; }
    fpBusy = null;
    if (st === 429 || st === 403) fpStopped.add(tripId);
    if (current && current.id === tripId) { try { await loadThread(); } catch (e) { /* the next load tries again */ } }
    if (!fpStopped.has(tripId) && st !== 1) setTimeout(firstPass, 1500);
  }
  // The Itinerary tab (his asks 1 Jan 13:56, "should the trip subtab just be itinerary as a summary tab for the other
  // tabs?"; the mockup he approved 14:40): two chips, Waiting on you and Cost so far, each opening its list; then each
  // stop in order on the line, the leg in and the place with its stay, getting around, eat & drink and sights, one line
  // each that opens its section. A brief phrase that names a kind of place is one line to Mercury, with the places the
  // team has suggested for it (those on the map).
  let itinOpen = "", placesMine = [];
  function paintExec() {
    const P = $("#panel-trip"); if (!P || !current) return;
    let box = $("#trip-sum"); if (!box) { box = el("section", { id: "trip-sum", class: "itin", "aria-label": "Itinerary" }); P.prepend(box); }
    // Brief, notes and sharing show with Edit trip on a phone (the mockup, 1 Jan): the trip's page is marked while the edit
    // form is open, and the fold shows only then. On a wide screen it stays in the tab as before.
    { const form = $("#trip-edit"), det = $("#trip-detail");
      if (form && det && !form._watch) { form._watch = new MutationObserver(() => det.classList.toggle("editing", !form.hidden)); form._watch.observe(form, { attributes: true, attributeFilter: ["hidden"] }); det.classList.toggle("editing", !form.hidden); } }
    const ps = tripPlaces(), named = ps.filter((x) => !x.vague), home = (homeCity || "").split(",")[0];
    const bp = (briefs[current.id] || {}).payload || {};
    const go = (tab, seg) => () => { if (seg != null && KIND_TABS[tab]) kindSeg[tab] = seg; showTab(tab); if (seg != null && tabsOn) paintKinds(kindLegs); };
    // The two chips: what waits on him, and the cost so far. Each opens its list under the chips.
    const wait = [];
    if ($("#work-send")) { const b = el("button", { type: "button", class: "linkish" }, "Send the trip to the planner ›"); b.addEventListener("click", () => { const w = $("#work-send"); if (w) w.click(); }); wait.push(b); }
    for (const x of ps.filter((y) => y.vague)) wait.push(el("span", {}, "Choose places for \"" + x.name + "\""));
    const open = (lastThread || []).filter((m) => m.kind === "proposal" && m.payload && m.payload.type === "book" && m.payload.part && !partChosen.has(String(m.payload.part).toLowerCase()));
    const byPart = new Map(); for (const m of open) byPart.set(String(m.payload.part).toLowerCase(), m);
    for (const m of [...byPart.values()].slice(0, 5)) { const b = el("button", { type: "button", class: "linkish" }, "Choose for " + String(m.payload.part) + " ›"); b.addEventListener("click", go(m.payload.by === "stay" || m.agent === "stay" ? "stays" : "chat")); wait.push(b); }
    const cnt = $("#trip-todo .todo-count"), todo = $("#trip-todo");
    if (todo && !todo.classList.contains("all-clear") && cnt) wait.push(el("span", {}, "To-do list: " + cnt.textContent));
    const stayOf = (x) => {
      const legs = legsAbout(["stay"], x.name), bk = legs.find((g) => bookedTitles.has(String(g.title || "").toLowerCase()) || (g.hotelTitle && bookedTitles.has(String(g.hotelTitle).toLowerCase())));
      if (bk) return ["booked", "booked" + (bk.hotel ? ": " + bk.hotel : "")];
      const pk = legs.find((g) => g.hotel) || [...partChosen.values()].find((v) => fz(v).includes(pkey(x.name)));
      if (pk) return ["picked", "picked: " + (pk.hotel || pk) + ", to book"];
      if (fpState("stay", x.name) === "busy") return ["busy", "Vesta is looking…"];
      const n = coverOf(["stay"], x.name).length; if (n) return ["checked", "Vesta: " + n + (n === 1 ? " pick" : " picks") + " to choose"];
      return [fpState("stay", x.name) === "tried" ? "tried" : "open", fpState("stay", x.name) === "tried" ? "Vesta looked: nothing yet" : "not looked at yet"];
    };
    const tot = { picked: {}, booked: {} }; let unpriced = 0;
    const chosen = new Set([...partChosen.values()].map((v) => String(v).toLowerCase()));
    for (const m of (lastThread || [])) { const p = m.payload || {}; if (m.kind !== "proposal" || p.type !== "book" || !chosen.has(String(p.leg || "").toLowerCase())) continue;
      const r = p.rate, bk = bookedTitles.has(String(p.leg || "").toLowerCase());
      if (r && Number.isFinite(r.stay)) { const t = bk ? tot.booked : tot.picked; t[r.cur || ""] = (t[r.cur || ""] || 0) + r.stay; } else unpriced++; }
    unpriced += named.filter((x) => ["open", "checked", "busy", "tried"].includes(stayOf(x)[0])).length;
    const money = (o) => Object.entries(o).map(([c, n]) => roundMoney(n, c)).join(" + ");
    const costLine = [money(tot.picked) && money(tot.picked) + " picked", money(tot.booked) && money(tot.booked) + " booked"].filter(Boolean).join(" · ") || "nothing priced";
    const chip = (id, k, v, items) => { const b = el("button", { type: "button", class: "itin-chip" + (itinOpen === id ? " on" : ""), id, "aria-expanded": itinOpen === id ? "true" : "false" }, el("span", { class: "ic-k" }, k), el("span", { class: "ic-v" }, v));
      b.addEventListener("click", () => { itinOpen = itinOpen === id ? "" : id; paintExec(); }); return b; };
    const chips = el("div", { class: "itin-chips" }, chip("itin-wait", "Waiting on you", wait.length ? wait.length + (wait.length === 1 ? " thing ›" : " things ›") : "nothing ›"),
      chip("itin-cost", "Cost so far", costLine + (unpriced ? " · " + unpriced + " open" : "") + " ›"));
    const drop = itinOpen === "itin-wait" ? el("ul", { class: "itin-drop", id: "itin-wait-list" }, ...(wait.length ? wait.map((w) => el("li", {}, w)) : [el("li", { class: "muted" }, "Nothing waits on you.")]))
      : itinOpen === "itin-cost" ? el("ul", { class: "itin-drop", id: "itin-cost-list" }, el("li", {}, "Picked: " + (money(tot.picked) || "none yet")), el("li", {}, "Booked: " + (money(tot.booked) || "none yet")),
        el("li", { class: "muted" }, (unpriced ? unpriced + " not priced yet: stays still open, or picks without a live price. " : "") + "Figures are the sellers' all-in totals as read; nothing here is a quote.")) : null;
    // The stops: home, then each named place with the leg in, then home again (unless one way).
    const rowB = (k, v, tone, act) => { const b = el("button", { type: "button", class: "itin-row it-" + tone }, el("span", {}, el("strong", {}, k), " · ", el("span", { class: "it-v" }, v)), el("span", { class: "it-go", "aria-hidden": "true" }, "›")); b.addEventListener("click", act); return b; };
    const legRow = (a, b) => {
      const g = (kindLegs || []).find((x) => ["rail", "air", "coach", "ferry", "bus", "train"].includes(String(x.by || "").toLowerCase()) && fz(x.title).includes(pkey(a)) && fz(x.title).includes(pkey(b)));
      const bk = g && bookedTitles.has(String(g.title || "").toLowerCase());
      const busy = fpState("rail", a + " → " + b) === "busy" || fpState("air", a + " → " + b) === "busy";
      const n = (lastThread || []).filter((m) => m.kind === "proposal" && m.payload && m.payload.type === "book" && ["rail", "air"].includes(m.payload.by || m.agent) && fz([m.payload.leg, m.payload.part].join(" ")).includes(pkey(a)) && fz([m.payload.leg, m.payload.part].join(" ")).includes(pkey(b))).length;
      const [tone, v] = bk ? ["booked", "booked: " + g.title] : g ? ["picked", g.title] : busy ? ["busy", "the team is looking…"] : n ? ["checked", n + (n === 1 ? " option" : " options") + " to compare"] : ["open", "not looked at yet"];
      return el("div", { class: "itin-stop itin-leg", "data-leg": a + " → " + b }, el("p", { class: "is-t" }, a + " → " + b), rowB("Getting there", v, tone, go("transport", 0)));
    };
    const saved = (name, kinds) => (placesMine || []).filter((p) => pkey(p.city) === pkey(name) && kinds.includes(p.kind) && p.status !== "skip").length;
    const stops = [];
    const seq = [home, ...named.map((x) => x.name.split(",")[0]), ...(bp.one_way ? [] : [home])].filter(Boolean);
    const nightsOf = (x) => { const g = legsAbout(["stay"], x.name)[0]; const m = g && /(\d+)\s+nights?/.exec(String(g.part || g.title || "")); return m ? m[1] + (m[1] === "1" ? " night" : " nights") : "nights not set"; };
    named.forEach((x, i) => {
      if (seq[i] && pkey(seq[i]) !== pkey(x.name)) stops.push(legRow(seq[i], x.name.split(",")[0]));
      const [st, sv] = stayOf(x);
      const ar = coverOf(["around"], x.name).length + legsAbout(["around"], x.name).length, arb = fpState("around", x.name) === "busy";
      const ce = coverOf(["dining"], x.name).length, ap = coverOf(["events"], x.name).length;
      const eat = saved(x.name, ["eat", "drink"]), see = saved(x.name, ["see"]);
      const mateV = (agent, n, busy) => busy ? mateName(agent) + " looking…" : n ? mateName(agent) + ": " + n + (n === 1 ? " pick" : " picks") : "";
      const eatV = [eat ? eat + " saved" : "", mateV("dining", ce, fpState("dining", x.name) === "busy")].filter(Boolean).join(" · ") || "not looked at yet";
      const seeV = [see ? see + " saved" : "", mateV("events", ap, fpState("events", x.name) === "busy")].filter(Boolean).join(" · ") || "not looked at yet";
      stops.push(el("div", { class: "itin-stop itin-place", "data-place": x.name }, el("p", { class: "is-t" }, x.name.split(",")[0]), el("p", { class: "is-s" }, nightsOf(x)),
        rowB("Stay", sv, st, go("stays")),
        rowB("Getting around", arb ? "Abeona looking…" : ar ? "settled" : "not looked at yet", arb ? "busy" : ar ? "booked" : "open", go("transport", 1)),
        rowB("Eat & drink", eatV, /looking/.test(eatV) ? "busy" : eat || ce ? "checked" : "open", go("food")),
        rowB("See", seeV, /looking/.test(seeV) ? "busy" : see || ap ? "checked" : "open", go("culture", 1))));
    });
    if (named.length && seq.length > named.length + 1) stops.push(legRow(named[named.length - 1].name.split(",")[0], seq[seq.length - 1]));
    // A vague phrase: one line to Mercury, with what the team has suggested (the places on the map being explored).
    const vague = ps.filter((x) => x.vague);
    if (vague.length) {
      const sug = (tripExplored || []).map((x) => x.name).slice(0, 6);
      const b = el("button", { type: "button", class: "itin-row it-open itin-vague" }, el("span", {}, el("strong", {}, vague.map((x) => x.name).join(", ")), " · ",
        el("span", { class: "it-v" }, sug.length ? "the team suggested " + sug.join(", ") + ": choose in the chat" : "name the places; Mercury can suggest some")), el("span", { class: "it-go", "aria-hidden": "true" }, "›"));
      b.addEventListener("click", () => sug.length ? showTab("chat") : askAbout("steward", "Mercury, for " + vague.map((x) => "\"" + x.name + "\"").join(" and ") + ", suggest two or three specific places each to choose from. I'll confirm before the team starts on them."));
      stops.push(el("div", { class: "itin-stop itin-vaguewrap" }, b));
    }
    if (!stops.length) stops.push(el("p", { class: "muted small" }, "No places yet. Tell the team where you'd like to go, or use Edit trip."));
    // A day chosen: what's on it, in place of the stops, each line opening its section. Where the day-by-day list shows (a
    // wide screen, once an option is picked), its own strip of days does this, so there's no second row.
    const it = $("#itinerary"), strip = !tsOn && it && !it.hidden && it.querySelector(".day-strip"), day = strip ? "" : dayOn();
    const row = strip ? null : dayRow("trip", kindLegs || []);
    const secOf = (g) => { const by = String(g.by || "").toLowerCase(); for (const [t, def] of Object.entries(KIND_TABS)) { const i = def.segs.findIndex((sg) => sg.bys.includes(by) && (!sg.keep || sg.keep(g))); if (i >= 0) return [t, i]; } return null; };
    const dayRows = () => {
      const on = (kindLegs || []).filter((g) => partOn(g, day)), none = (kindLegs || []).filter((g) => !partDates(g)).length;
      const isBooked = (g) => bookedTitles.has(String(g.title || "").trim().toLowerCase()) || (!!g.hotelTitle && bookedTitles.has(String(g.hotelTitle).trim().toLowerCase()));
      return el("div", { class: "itin-day", id: "itin-day" }, ...(on.length ? on.map((g) => { const sec = secOf(g), bk = isBooked(g), e = cleanEvent(g.event), t = e && String(e.start).slice(0, 10) === day && String(e.start).length > 10 ? String(e.start).slice(11, 16) + " " : "";
        return rowB(LEG_TAG[g.by] || TAB_LABEL[(sec || [])[0]] || "Other", t + (g.hotel || g.title) + (bk ? " · booked" : " · tentative"), bk ? "booked" : "picked", sec ? go(sec[0], sec[1]) : () => showTab("trip")); })
        : [el("p", { class: "muted day-none" }, "Nothing planned on this day yet.")]),
        ...(none ? [el("p", { class: "muted small day-undated" }, none + (none === 1 ? " part has" : " parts have") + " no date yet.")] : []));
    };
    box.replaceChildren(chips, ...(drop ? [drop] : []), ...(row ? [row] : []), day ? dayRows() : el("div", { class: "itin-line" }, ...stops));
    dayInView();
  }

  // At the middle height, a message cut short says so; a tap opens it in full, and another closes it.
  function tsMarkLong() {
    if (!tsSheet) return;
    requestAnimationFrame(() => { const all = [...tsSheet.querySelectorAll("#thread > li.msg")]; all.forEach((li, i) => li.classList.toggle("ts-recent", i >= all.length - 3));
      for (const li of all) {
      const b = li.querySelector(".msg-body"); li.classList.toggle("ts-long", !!(b && b.scrollHeight > b.clientHeight + 2) || (li.classList.contains("proposal") && li.children.length > 3)); } });
  }
  function tsPaintHead() {
    if (!tsHead || !current) return;
    const bp = (briefs[current.id] || {}).payload || {};
    tsHead.querySelector(".ts-title").textContent = current.title;
    tsPeekLine();
    tsHead.querySelector(".ts-meta").textContent = [tripDates(current), tripSubMeta(current, bp)].filter(Boolean).join(" · ");
    // The chips: where it stands, what's to do (it opens the to-do card), and only the agents working now.
    const stName = $("#trip-stage .st-name"), cnt = $("#trip-todo .todo-count"), todo = $("#trip-todo");
    const todoOn = !!(todo && !todo.classList.contains("all-clear") && todo.querySelector(":scope > section:not([hidden])"));
    const chips = tsHead.querySelector(".ts-chips");
    const stFull = stName ? stName.textContent : "", st = el("span", { class: "ts-chip ts-st", title: stFull }, stFull.split(" · ")[0]);
    const td = todoOn ? el("button", { type: "button", class: "ts-chip ts-todo", "aria-expanded": String(!!todo.open) }, (cnt ? cnt.textContent : "To do") + " ›") : "";
    if (td) td.addEventListener("click", () => { todo.open = !todo.open; todo.classList.toggle("ts-shown", todo.open); if (todo.open) { if (tsSize() === "small") tsSet("open"); todo.scrollIntoView({ block: "nearest", behavior: "smooth" }); } tsPaintHead(); });
    const faces = el("button", { type: "button", class: "ts-faces", "aria-label": "Your team: who's working now" });
    for (const m of $$("#rail-working .mate").slice(0, 4)) { const f = el("span", { class: "ts-face" }); const sv = m.querySelector("svg"); if (sv) f.append(sv.cloneNode(true)); faces.append(f); }
    faces.append(el("span", { class: "ts-faces-t" }, "working"));
    faces.addEventListener("click", () => { const b = $(".tabs [data-tab=team]"); if (b) b.click(); });
    chips.replaceChildren(...[st, td, faces].filter(Boolean));
  }
  { const det = $("#trip-detail"); if (det) new MutationObserver(() => tripSheetSync()).observe(det, { attributes: true, attributeFilter: ["hidden", "data-tab"] }); }
  addEventListener("resize", () => tripSheetSync());
  window.addEventListener("message", (e) => {
    if (!tripFrame || e.origin !== location.origin || e.source !== tripFrame.contentWindow) return;
    const d = e.data || {};
    if (d.type === "map-hello") { tripFrame._ready = true; if (tripFrame._msg) tripFrame.contentWindow.postMessage(tripFrame._msg, location.origin); }
    if (d.type === "map-failed") { appleTripFailed = true; const box = $("#trip-map"); tripFrame = null; if (box) { box.classList.remove("is-apple"); box.replaceChildren(); } paintMap(); }
    if (d.type === "pick") tripPick(d.id);
    if (d.type === "map-move" && tsOn && tsSize() !== "small") tsSet("small");
  });
  // ---- Places being explored (his pick A, 30 Dec 18:17; notice v20) ----
  // The team marks the places it suggests (kept with its message); those not yet in the plan or the brief, and not dropped
  // on this device, show on the trip's map hollow, as being explored. Dropping one only hides it here; the chat keeps it.
  let tripExplored = [];
  const dropKey = () => "sd-drop-" + (current ? current.id : "");
  function droppedSet() { try { return new Set(JSON.parse(localStorage.getItem(dropKey()) || "[]")); } catch (_) { return new Set(); } }
  const placeKey = (n) => foldName(String(n || "").split(",")[0]);
  function exploredOf(rows) {
    if (!noticeAtLeast(20) || !current) return [];
    // A place already in the plan or the brief isn't "being explored": "Stockholm" matches the plan's "Stockholm Central".
    const known = [...appleStops.map((x) => placeKey(x.p.name)), ...briefCities(current).map(placeKey)].filter(Boolean);
    const skip = new Set(droppedSet());
    const inPlan = (k) => known.some((n) => n === k || n.startsWith(k + " ") || k.startsWith(n + " "));
    const out = [], seen = new Set();
    for (const m of [...(rows || [])].reverse()) {
      const ps = m && m.payload && m.kind !== "proposal" && m.kind !== "user" && Array.isArray(m.payload.places) ? m.payload.places : [];
      for (const n of ps) { const k = placeKey(n); if (!k || seen.has(k) || skip.has(k) || inPlan(k)) continue; seen.add(k);
        out.push({ id: "x" + out.length, name: String(n).slice(0, 80), key: k, msg: m.id, agent: m.agent, at: m.created_at }); }
      if (out.length >= 8) break;
    }
    return out.slice(0, 8);
  }
  function sendExplored(rows) {
    const next = exploredOf(rows), was = tripExplored.map((x) => x.key).join("|");
    tripExplored = next;
    if (!tripFrame || !tripFrame._msg || next.map((x) => x.key).join("|") === was) return;
    tripFrame._msg.explore = next.map(({ id, name }) => ({ id, name }));
    if (tripFrame._ready && tripFrame.contentWindow) tripFrame.contentWindow.postMessage(tripFrame._msg, location.origin);
  }
  function explorePick(x) {
    const T = window.TravelTeam, tm = T && T.TEAM.find((m) => m.key === x.agent);
    const day = x.at ? new Date(x.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
    const toChat = () => { const b = $("#tab-chat"); if (b) b.click(); };
    const show = el("button", { type: "button", class: "ts-pick-go" }, "Show in chat");
    show.addEventListener("click", () => { toChat(); journeyOpen.add(current.id); loadThread().then(() => {
      const li = $('#thread li[data-id="' + CSS.escape(x.msg) + '"]'); if (li) { li.scrollIntoView({ block: "center", behavior: "smooth" }); li.classList.add("flash"); setTimeout(() => li.classList.remove("flash"), 1600); } }); });
    const plan = el("button", { type: "button", class: "ts-pick-alt" }, "Make it the plan");
    plan.addEventListener("click", () => { toChat(); const t = $("#talk-text"); if (t) { t.value = "Let's make " + x.name + " part of the plan."; t.focus(); } });
    const drop = el("button", { type: "button", class: "ts-pick-alt" }, "Drop it");
    drop.addEventListener("click", () => { const d = droppedSet(); d.add(x.key); try { localStorage.setItem(dropKey(), JSON.stringify([...d])); } catch (_) { /* storage off */ } card.remove(); sendExplored(lastThread); });
    const card = el("section", { class: "ts-pick", id: "ts-pick", "aria-label": "A place being explored" },
      el("p", { class: "ts-pick-k" }, "Being explored"), el("strong", {}, x.name),
      el("p", { class: "small" }, (tm ? tm.name : "The team") + " suggested it in the chat" + (day ? ", " + day : "") + ". Not decided."), el("div", { class: "ts-pick-row" }, show, plan, drop));
    const old = $("#ts-pick"); if (old) old.remove();
    const body = tsSheet && tsSheet.querySelector(".ts-body"); if (body) { body.prepend(card); tsSheet.scrollTop = 0; if (tsSize() === "small") tsSet("open"); }
    else { const box = $("#trip-map-pick"); if (box) { box.replaceChildren(...card.childNodes); box.hidden = false; } }
  }
  function tripPick(id) {
    if (/^x\d+$/.test(id)) { const x = tripExplored.find((e) => e.id === id); if (x) explorePick(x); return; }
    const s = appleStops.find((x) => x.id === id), box = $("#trip-map-pick"); if (!s || !box) return;
    const p = s.p;
    box.replaceChildren(el("strong", {}, p.name), ...s.xs.map((x) => el("div", { class: "small" }, x.g.title + " · " + (x.booked ? "Booked" : "Tentative"))),
      extLink("https://maps.apple.com/?ll=" + p.lat + "," + p.lng + "&q=" + encodeURIComponent(p.name), "Open in Apple Maps", "small"));
    box.hidden = false;
  }
  function tripFit(pts) {
    if (!tripFrame || !tripFrame.contentWindow) return false;
    const ids = appleStops.filter((s) => pts.some((p) => Math.abs(p.lat - s.p.lat) < 1e-6 && Math.abs(p.lng - s.p.lng) < 1e-6)).map((s) => s.id);
    if (ids.length) tripFrame.contentWindow.postMessage({ type: "fit", ids }, location.origin); return true;
  }
  // The trip at a glance (his choice 16 Nov 23:30 ET): dates, who's going, where the bookings stand, the planning team.
  function paintSummary() {
    const box = $("#glance-body"); if (!box || !current) return;
    const bp = (briefs[current.id] || {}).payload || {};
    const titles = [...itineraryTitles];
    const nBooked = titles.filter((t) => bookedTitles.has(t)).length, nStarted = titles.filter((t) => !bookedTitles.has(t) && startedLegs.has(t)).length;
    const nTent = titles.length - nBooked - nStarted;
    const party = partyNow();
    const dates = current.date_from ? fmtDate(current.date_from) + (current.date_to ? " to " + fmtDate(current.date_to) : ", return open") : "Dates not set";
    const ask = el("button", { type: "button", class: "secondary small" }, "Ask the team to change something");
    ask.addEventListener("click", () => { showTab("chat"); const t = $("#talk-text"); if (!t.disabled) { t.value = t.value || "Mercury, "; t.focus(); } });
    // Each fact a figure over its label (his screenshot 15 Dec 21:14: primary and secondary): four tiles, two by two.
    // Each tile with its own icon (his screenshot 15 Dec 22:01).
    const G_ICON = {
      Bookings: '<path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3z" transform="translate(0 2)"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
      Travellers: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.5c2.8-.6 5.5 1.5 5.5 5"/>',
      Route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5"/>',
      "Planning team": '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>'
    };
    const gIcon = (label) => { const i = el("span", { class: "g-icon g-" + label.split(" ")[0].toLowerCase(), "aria-hidden": "true" }); i.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + G_ICON[label] + "</svg>"; return i; };
    const tile = (label, value, sub) => el("div", { class: "g-tile" }, el("span", { class: "g-label" }, gIcon(label), label), el("span", { class: "g-value" }, value), sub ? el("span", { class: "g-sub" }, sub) : "");
    const where = Array.isArray(bp.places) && bp.places.length ? bp.places.join(" → ") : "Not set yet";
    const n = nights(current.date_from, current.date_to);
    const team = shareLive ? "Has the trip" : currentPlan && Array.isArray(currentPlan.options) && currentPlan.options.length ? "Plan written" : "Not sent yet";   // his test 11 Dec 14:11: a plan on the trip read "Not sent yet"
    box.replaceChildren(
      el("div", { class: "g-grid" },
        tile("Bookings", titles.length ? nBooked + " of " + titles.length : "None yet", titles.length ? [nStarted ? nStarted + " started" : "", nTent ? nTent + " tentative" : ""].filter(Boolean).join(" · ") || "All booked" : "Nothing picked yet"),
        tile("Travellers", String(party), party === 1 ? "Just you" : "You and " + (party - 1) + " more"),
        tile("Route", where, [n ? n + (n === 1 ? " night" : " nights") : dates, [...new Set(stopsOf(bp).map((x) => x.cc).filter(Boolean))].map(countryName).join(", ")].filter(Boolean).join(" · ")),
        tile("Planning team", team, "")),
      ask);
    const peek = $("#glance-peek");
    if (peek) peek.textContent = titles.length ? nBooked + " of " + titles.length + " booked" : "";
    glanceLine = [titles.length ? nBooked + " of " + titles.length + " booked" : "Nothing picked yet", party === 1 ? "just you" : party + " travellers", team.toLowerCase()].join(" · ");
    todoRefresh();
  }
  const LEG_TAG = { rail: "Train", air: "Flight", stay: "Stay", dining: "Table", events: "Event", around: "Around" };
  // The binder's colour stripe per kind (his pick 26 Dec, board 19: "I like the cards in the binder"): trains green,
  // stays yellow, flights grey, tables orange, events purple, getting around blue.
  const KIND_OF = { rail: "train", train: "train", bus: "train", coach: "train", ferry: "train", air: "air", stay: "stay", dining: "table", events: "event", sight: "event", around: "around" };
  // One part's card: the itinerary's, and the same card on the tabs by kind (his screenshot 16 Dec 13:24: "These should
  // mirror the cards for hotels on other tabs").
  // A dated event's when and tickets (his pick 16 Dec), as the team or the plan wrote them; anything else isn't one.
  function cleanEvent(e) {
    const T = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
    if (!e || typeof e !== "object" || !T.test(String(e.start || ""))) return null;
    const tickets = ["on_sale", "not_yet", "sold_out", "free", "unknown"].includes(e.tickets) ? e.tickets : "unknown";
    return { start: e.start, ...(T.test(String(e.end || "")) && String(e.end) >= String(e.start) ? { end: e.end } : {}), tickets,
      ...(tickets === "not_yet" && /^\d{4}-\d{2}-\d{2}$/.test(String(e.on_sale_from || "")) ? { on_sale_from: e.on_sale_from } : {}) };
  }
  function eventRow(g) {
    const ev = cleanEvent(g.event); if (!ev) return "";
    const when = fmtDate(ev.start.slice(0, 10)) + (ev.start.length > 10 ? " · " + ev.start.slice(11, 16) : "") + (ev.end ? " – " + (ev.end.slice(0, 10) !== ev.start.slice(0, 10) ? fmtDate(ev.end.slice(0, 10)) + (ev.end.length > 10 ? " " : "") : "") + (ev.end.length > 10 ? ev.end.slice(11, 16) : "") : "");
    const tk = { on_sale: ["ok", "Tickets on sale"], not_yet: ["wait", ev.on_sale_from ? "On sale from " + fmtDate(ev.on_sale_from) : "Not on sale yet"], sold_out: ["out", "Sold out"], free: ["ok", "Free"], unknown: ["none", "Tickets: check the listing"] }[ev.tickets];
    const url = g.book && safeLink(g.book.url) ? safeLink(g.book.url) : "";
    return el("div", { class: "small event-row" }, el("span", { class: "event-when" }, when + " (local)"), el("span", { class: "fold-pill ev-" + tk[0] }, tk[1]),
      ev.tickets === "not_yet" ? remindButton({ kind: "wait", text: tk[1], on: ev.on_sale_from || "" }, g.title, url, true) : "");
  }
  function legCard(g) {
    const d = legDate(g);
    return Object.assign(el("li", { "data-leg-title": g.title, "data-by": KIND_OF[g.by] || "other", class: "card binder" }, face(SPECIALIST[g.by] || "steward", "leg-face"), el("div", { class: "leg-body" },   // the plan's grid: face, then the part (phone check 16 Nov)
        photoSlot(photoQuery(g), false, { tile: g.by === "stay" ? String(g.title || "").replace(/, \d+ nights?$/, "") : (g.by === "rail" || g.by === "train") ? String(g.title || "").replace(/^Train · /, "") : "" }),
        el("div", { class: "leg-top" }, el("span", { class: "tag" }, LEG_TAG[g.by] || "Other"), g.day ? el("span", { class: "day" }, "Day " + g.day + (d ? " · " + fmtDate(d) : "")) : "", el("span", { class: "leg-title" }, g.title), g.hotel ? el("span", { class: "leg-hotel" }, g.hotel) : "", g.unchecked ? el("span", { class: "muted small" }, " · not yet checked") : "", el("span", { class: "state-chip" }, "Tentative")),
        eventRow(g),
        el("div", { class: "leg-foot" }, el("span", { class: "planned-mark" }, "Tentative"), el("span", { class: "started-mark", hidden: "" }, "Booking started"), el("span", { class: "booked-mark", hidden: "" }, "Booked"),
          g.book && g.book.url ? extLink(fitted(g.book.url, g), g.book.label || "Book on the seller's site", "book") : "",
          g.hotel ? siteLink(siteOfLeg(g)) : "", socialLinks(g.social),
          g.book && g.book.url && tripCanWrite ? el("button", { type: "button", class: "link booked-btn", onclick: () => prefillBooking(g) }, "I've booked this") : "",
          // Take a hotel back off (his test 11 Dec 16:42: he asked Mercury to wipe the hotel choices and nothing changed).
          tripCanWrite && ((g.hotelIds && g.hotelIds.length) || (g.unchecked && g._id)) ? el("button", { type: "button", class: "link remove-btn", onclick: (e) => removeItems(g.hotelIds && g.hotelIds.length ? g.hotelIds : [g._id], e.target) }, g.hotel ? "Remove " + g.hotel : "Remove") : ""),
        ...(g.price || g.status || (g.alts && g.alts.length) ? statusLine(stateOfLeg(g), g, g.alts || [], (g.hotel || g.title) + (g.hotel ? " (" + g.title + ")" : ""), g.book && g.book.url ? fitted(g.book.url, g) : "") : [sjState(g.book && g.book.url ? { ...g, book: { ...g.book, url: fitted(g.book.url, g) } } : g)]),
        g.book && g.book.url && handNote(fitted(g.book.url, g), g) ? el("p", { class: "muted small hand-note" }, handNote(fitted(g.book.url, g), g)) : "")), { _leg: g });
  }
  function paintItinerary(pick, items) {
    const box = $("#itinerary"); if (!box) return; box.replaceChildren();
    // A hotel added for one of the plan's stays fills that stay (the latest one wins); it isn't listed again on its own.
    const latest = new Map(), partIds = new Map();
    for (const g of items || []) if (g.part) { const k = String(g.part).toLowerCase(); latest.set(k, g); partIds.set(k, [...(partIds.get(k) || []), g._id].filter(Boolean)); }
    partBook = new Map([...latest].map(([k, g]) => [k, (g.book && g.book.url ? g.book.url : "") + "|" + (g.price || "")]));
    partChosen = new Map([...latest].map(([k, g]) => [k, String(g.title)]));
    pickStays = (pick && Array.isArray(pick.legs) ? pick.legs : []).filter((b) => b.by === "stay").slice().sort((a, b) => (a.day || 0) - (b.day || 0));
    foldParts();
    // A pick saved without places (his London trip, picked 17 Nov) borrows them from the plan's part of the same title, so
    // the map draws the trip's line (his recording 30 Dec 22:30: "the map is missing the route").
    const planParts = new Map(); for (const o of (currentPlan && Array.isArray(currentPlan.options) ? currentPlan.options : []).slice().sort((a, b) => (pick && b.name === pick.chosen) - (pick && a.name === pick.chosen))) for (const l of (Array.isArray(o.legs) ? o.legs : [])) { const k = String(l.title || "").toLowerCase(); if (k && Array.isArray(l.places) && l.places.some(okPlace) && !planParts.has(k)) planParts.set(k, l.places); }
    const withPlaces = (b) => (Array.isArray(b.places) && b.places.some(okPlace)) || !planParts.has(String(b.title || "").toLowerCase()) ? b : { ...b, places: planParts.get(String(b.title || "").toLowerCase()) };
    const base = (pick && Array.isArray(pick.legs) ? pick.legs : []).map(withPlaces).map((b) => { const h = latest.get(String(b.title).toLowerCase()); return h ? { ...b, hotel: String(h.title).replace(/, [^,]+$/, ""), hotelTitle: String(h.title), book: h.book || b.book, alts: h.alts || null, price: h.price || "", status: h.status || null, site: h.site || "", social: h.social || null, rooms: h.rooms || null, hotelIds: partIds.get(String(b.title).toLowerCase()) || [] } : b; });
    const extra = (items || []).filter((g) => !(g.part && base.some((b) => String(b.title).toLowerCase() === String(g.part).toLowerCase())) && !base.some((b) => String(b.title).toLowerCase() === String(g.title).toLowerCase()))
      .filter((g, i, all) => !g.part || latest.get(String(g.part).toLowerCase()) === g)
      // The hotel already on a stay, added again from a card with no stay (his test 12 Dec 00:47: Villa Copenhagen twice).
      .filter((g) => !base.some((b) => b.hotel && String(b.hotel).toLowerCase() === String(g.title).replace(/, [^,]+$/, "").toLowerCase()));
    const legs = [...base, ...extra.map((g) => ({ ...g, unchecked: true }))].map((g, i) => [g, i])
      .sort((a, b) => ((a[0].day == null ? 0 : a[0].day) - (b[0].day == null ? 0 : b[0].day)) || (a[1] - b[1])).map((x) => x[0]);
    itineraryTitles = new Set(legs.map((g) => String(g.title).toLowerCase()));
    binderLegs = Object.assign(legs.slice(), { trip: current }); refreshBinder(); saveOffline();   // tagged with its trip, so another trip's parts never show (review 26 Dec)
    mapLegs = legs.length ? legs : planMapLegs();
    box.hidden = !pick && !extra.length;
    paintMap(); paintSummary(); paintKinds(legs);
    if (tsOn && tsSize() === "open") paintDigest();
    if (box.hidden) return;
    box.append(el("h3", {}, "Itinerary"), el("p", { class: "muted small" }, (pick ? pick.chosen + (pick.decided_at ? ", picked " + fmtDate(String(pick.decided_at).slice(0, 10)) : "") + ". " : "") + "Each part is Tentative until its booking is on the trip; nothing is booked for you."));
    if (!legs.length) { box.append(el("p", { class: "muted small" }, "This option has no parts listed yet.")); return; }
    // Both flights on one ticket (his ask 16 Nov 22:56 ET): one multi-city search when the option has two or more flights.
    const airs = base.filter((g) => g.by === "air" && g.air);
    const mc = airs.length >= 2 ? multiCityLink(airs.map((g) => g.air), partyNow()) : null;
    if (mc) { const a = extLink(mc, "Compare both flights on one ticket (Google Flights)", "book"); if (a.dataset) a.dataset.leg = airs.map((g) => g.title).join(" + "); box.append(el("p", { class: "small" }, a)); }
    const ul = el("ol", { class: "legs itin" });
    const allBtn = el("button", { type: "button", class: "link small fold-all" }, "Open all");
    allBtn.addEventListener("click", () => { const open = allBtn.textContent === "Open all"; for (const li of ul.children) setFold(li, !open); });
    box.append(filterBar(), el("p", { class: "trip-sum", "aria-live": "polite" }), dayStrip(legs), el("div", { class: "fold-bar" }, allBtn));
    for (const g of legs) ul.append(legCard(g));
    box.append(ul, pagerBar(ul)); closeSheet(); paintAlts();
    for (const li of ul.children) foldCard(li);
    paintFolds();
  }
  // Cards that fold (his redesign, 14 Dec 00:25, "Go ahead and build"; stage 1 of the Trip tab mockup): folded, a part shows
  // its day, name and one status pill; tapping its head opens the links, why, other picks and the Google steps. Which cards
  // are open is kept for this trip in this browser only.
  const foldKey = () => "ts-open-" + (current && current.id);
  function openSet() { try { return new Set(JSON.parse(localStorage.getItem(foldKey()) || "[]")); } catch { return new Set(); } }
  function keepOpen(set) { try { localStorage.setItem(foldKey(), JSON.stringify([...set].slice(-40))); } catch {} }
  // On a phone (his choice 14 Dec 13:04: "One card per part", details in a "Slide-up panel"): the parts sit side by side,
  // one card each, swiped with dots below; a card shows its day, name, status and Book, and Details slides the rest up in a
  // panel. Wider screens keep the list with cards that open in place.
  const isPhone = () => window.matchMedia("(max-width:720px)").matches;
  function setFold(li, folded, keep = true) {
    li.classList.toggle("folded", folded);
    const b = li.querySelector(".fold-btn"); if (b) { b.setAttribute("aria-expanded", String(!folded)); b.textContent = folded ? "+" : "\u2212"; }
    if (keep) { const set = openSet(), k = li.dataset.legTitle.toLowerCase(); folded ? set.delete(k) : set.add(k); keepOpen(set); }
    const all = document.querySelector("#itinerary .fold-all"), lis = [...document.querySelectorAll("#itinerary .itin > li")];
    if (all) all.textContent = lis.length && lis.every((x) => !x.classList.contains("folded")) ? "Fold all" : "Open all";
  }
  function foldCard(li) {
    const top = li.querySelector(".leg-top"); if (!top || top.querySelector(".fold-btn")) return;
    const b = el("button", { type: "button", class: "fold-btn", "aria-label": "Details for " + li.dataset.legTitle, "aria-expanded": "false" }, "+");
    const toggle = (e) => { if (e) e.stopPropagation(); if (isPhone()) return openSheet(li, e && e.currentTarget); setFold(li, !li.classList.contains("folded")); };
    b.addEventListener("click", toggle);
    const det = el("button", { type: "button", class: "details-btn", "aria-haspopup": "dialog" }, "Details");
    det.addEventListener("click", toggle);
    top.append(b, det);
    top.addEventListener("click", (e) => { if (e.target.closest("a, button")) return; toggle(); });
    if (isPhone()) setFold(li, true, false); else setFold(li, !openSet().has(li.dataset.legTitle.toLowerCase()), false);
  }
  // The panel that slides up with a part's details. The part's own body moves into it (its buttons keep working) and a copy
  // holds its place on the card until it closes: Close, a tap outside, Escape, or a swipe down.
  let sheetOpen = null;
  function closeSheet() {
    if (!sheetOpen) return;
    const { back, sheet, body, ghost, from } = sheetOpen; sheetOpen = null;
    body.classList.remove("in-sheet"); unsectionBody(body); if (ghost.parentNode) ghost.replaceWith(body);
    sheet.classList.remove("up"); back.classList.remove("up");
    setTimeout(() => { back.remove(); sheet.remove(); }, 220);
    document.body.classList.remove("sheet-lock");
    if (from && from.isConnected) from.focus(); else { const d = body.querySelector(".details-btn"); if (d) d.focus(); }
  }
  function openSheet(li, from) {
    closeSheet();
    const body = li.querySelector(".leg-body"); if (!body) return;
    const ghost = body.cloneNode(true); ghost.setAttribute("aria-hidden", "true"); ghost.inert = true;
    const g = li._leg || {};
    const close = el("button", { type: "button", class: "sheet-close" }, "Close");
    const sheet = el("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": g.hotel ? g.hotel + " · " + g.title : String(g.title || "Details") },
      el("div", { class: "sheet-grab", "aria-hidden": "true" }), el("div", { class: "sheet-head" }, close), el("div", { class: "sheet-body" }));
    const back = el("div", { class: "sheet-back" });
    body.replaceWith(ghost); body.classList.add("in-sheet");
    const pq = photoQuery(g);
    sheet.querySelector(".sheet-body").append(...(pq ? [photoSlot(pq, true)] : []), body);
    document.body.append(back, sheet); document.body.classList.add("sheet-lock"); sectionBody(body);   // after it is on the page, so hidden parts are seen as hidden
    sheetOpen = { back, sheet, body, ghost, from };
    requestAnimationFrame(() => { sheet.classList.add("up"); back.classList.add("up"); });
    close.addEventListener("click", closeSheet); back.addEventListener("click", closeSheet);
    let y0 = null;
    sheet.addEventListener("touchstart", (e) => { y0 = sheet.querySelector(".sheet-body").scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    sheet.addEventListener("touchend", (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 80) closeSheet(); y0 = null; });
    close.focus();
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sheetOpen) closeSheet(); });
  // The panel in three short sections (redesign step 1, 14 Dec 20:50): Book (the state, Book, the hotel's site, I've booked
  // this), Availability (status, Vesta's watch, the reminder, why), Compare prices (Google steps and other links), then the
  // other picks; Remove goes last. Headings are added and the parts ordered by style only, so nothing moves for good.
  function sectionBody(body) {
    const has = (sel) => [...body.querySelectorAll(sel)].some((x) => getComputedStyle(x).display !== "none" && !x.hidden);
    const head = (text, order) => el("h4", { class: "sec-h sec-" + order }, text);   // order by class: the page's policy blocks inline styles
    const parts = [head("Book", 1)];
    if (has(".price-status, .price-why")) parts.push(head("Availability", 3));
    if (has(".leg-link, .hand-note")) parts.push(head("Compare prices", 5));
    body.append(...parts); body.classList.add("sectioned");
  }
  function unsectionBody(body) { body.querySelectorAll(":scope > .sec-h").forEach((h) => h.remove()); body.classList.remove("sectioned"); }
  // The dots under the cards: which part is showing, out of the ones the filter shows; arrows for a mouse.
  function paintPager() {
    const ul = document.querySelector("#itinerary .itin"), pager = document.querySelector("#itinerary .pager"); if (!ul || !pager) return;
    const lis = [...ul.children].filter((li) => !li.hidden);
    const at = lis.reduce((best, li, i) => Math.abs(li.offsetLeft - ul.offsetLeft - ul.scrollLeft) < Math.abs(lis[best].offsetLeft - ul.offsetLeft - ul.scrollLeft) ? i : best, 0);
    pager.querySelector(".pg-dots").replaceChildren(...lis.map((li, i) => el("span", { class: "pg-dot" + (i === at ? " on" : "") })));
    pager.querySelector(".pg-n").textContent = lis.length ? "Part " + (at + 1) + " of " + lis.length : "";
    pager.querySelector(".pg-prev").disabled = at <= 0; pager.querySelector(".pg-next").disabled = at >= lis.length - 1;
    pager._lis = lis; pager._at = at;
    const g = lis[at] && lis[at]._leg, day = g && Number(g.day);
    document.querySelectorAll("#itinerary .day-chip").forEach((c, i) => { if (day && i + 1 === day) c.setAttribute("aria-current", "date"); else if (isPhone()) c.removeAttribute("aria-current"); });
  }
  function pagerBar(ul) {
    const go = (d) => { const pg = ul.parentNode.querySelector(".pager"), li = pg._lis && pg._lis[(pg._at || 0) + d]; if (li) ul.scrollTo({ left: li.offsetLeft - ul.offsetLeft, behavior: "smooth" }); };
    const prev = el("button", { type: "button", class: "pg-prev", "aria-label": "Previous part" }, "\u2039"), next = el("button", { type: "button", class: "pg-next", "aria-label": "Next part" }, "\u203a");
    prev.addEventListener("click", () => go(-1)); next.addEventListener("click", () => go(1));
    let t = 0; ul.addEventListener("scroll", () => { cancelAnimationFrame(t); t = requestAnimationFrame(paintPager); }, { passive: true });
    return el("div", { class: "pager" }, prev, el("span", { class: "pg-dots", "aria-hidden": "true" }), el("span", { class: "pg-n", "aria-live": "polite" }), next);
  }
  // Stage 3 of his redesign (14 Dec 09:38): a filter at the top (Plan / To book / Booked, with counts) and a strip of the
  // trip's days to swipe; tapping a day scrolls to the part that starts it or the stay that covers it. The filter is kept
  // for the trip in this browser only.
  const filtKey = () => "ts-filter-" + (current && current.id);
  function filterNow() { try { const f = localStorage.getItem(filtKey()); return f === "book" || f === "done" ? f : "all"; } catch { return "all"; } }
  function filterBar() {
    const bar = el("div", { class: "seg-bar", role: "tablist", "aria-label": "Show parts" });
    for (const [id, label] of [["all", "Plan"], ["book", "To book"], ["done", "Booked"]]) {
      const b = el("button", { type: "button", role: "tab", class: "seg", "data-filter": id, "aria-selected": String(filterNow() === id) }, label);
      b.addEventListener("click", () => { try { localStorage.setItem(filtKey(), id); } catch {} applyFilter(); });
      bar.append(b);
    }
    return bar;
  }
  function applyFilter() {
    const f = filterNow(), lis = [...document.querySelectorAll("#itinerary .itin > li")];
    const booked = (li) => { const m = li.querySelector(".booked-mark"); return !!(m && !m.hidden); };
    const n = { all: lis.length, book: lis.filter((li) => !booked(li)).length, done: lis.filter(booked).length };
    for (const b of document.querySelectorAll("#itinerary .seg")) {
      const id = b.dataset.filter; b.setAttribute("aria-selected", String(id === f));
      b.textContent = { all: "Plan", book: "To book", done: "Booked" }[id] + (id === "all" ? "" : " · " + n[id]);
    }
    for (const li of lis) li.hidden = f === "book" ? booked(li) : f === "done" ? !booked(li) : false;
    // The one-line count under the filter (his ask 14 Dec 13:01, from the mockup): booked, waiting to go on sale, watched.
    const sum = document.querySelector("#itinerary .trip-sum");
    if (sum) {
      const open = lis.filter((li) => !booked(li));
      const wait = open.filter((li) => li.querySelector(".price-status.s-wait") && !li.querySelector(".leg-body.is-started")).length;
      const watch = open.filter((li) => [...li.querySelectorAll(".watch-on strong")].some((x) => /^Vesta is watching/.test(x.textContent))).length;
      sum.replaceChildren(el("span", { class: "ts-n" }, n.done + "/" + n.all), el("span", {}, [n.all === 1 ? "part booked" : "booked", wait ? wait + " not on sale yet" : "", watch ? "Vesta is watching " + (watch === 1 ? "1 of them" : watch + " of them") : ""].filter(Boolean).join(" · ")));
    }
    const box = $("#itinerary"), empty = box && box.querySelector(".filter-empty");
    if (empty) empty.remove();
    if (box && box.querySelector(".itin") && f !== "all" && !n[f]) box.querySelector(".itin").before(el("p", { class: "muted small filter-empty" }, f === "done" ? "Nothing on this trip is booked yet." : "Everything on this trip is booked."));
    paintPager();
  }
  const nightsOf = (g) => Number(g.nights) || Number((String(g.title).match(/(\d+) nights?/) || [])[1]) || 0;
  function dayStrip(legs) {
    if (!current || !current.date_from || !current.date_to) return "";
    const from = Date.parse(current.date_from + "T12:00:00Z"), to = Date.parse(current.date_to + "T12:00:00Z");
    const count = Math.round((to - from) / 864e5) + 1; if (!(count > 1 && count <= 31)) return "";
    const row = el("div", { class: "day-strip", role: "list", "aria-label": "Days of the trip" });
    for (let i = 0; i < count; i++) {
      const day = i + 1, d = new Date(from + i * 864e5);
      const starts = legs.filter((g) => Number(g.day) === day);
      const covers = legs.filter((g) => g.by === "stay" && Number(g.day) < day && Number(g.day) + nightsOf(g) > day);
      const g = starts[0] || covers[0];
      const short = (x) => x.by === "stay" ? String(x.hotel || x.title).replace(/, \d+ nights?$/, "").replace(/, [^,]+$/, "") : (LEG_TAG[x.by] || "Other");
      const tag = !g ? "Free" : starts.length > 1 ? [...new Set(starts.map((x) => LEG_TAG[x.by] || "Other"))].join(" + ") : short(g);
      const b = el("button", { type: "button", class: "day-chip", role: "listitem", "aria-label": d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) + (g ? ": " + tag : ": nothing planned") },
        el("span", { class: "dc-wd" }, d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })),
        el("span", { class: "dc-n" }, String(d.getUTCDate())),
        el("span", { class: "dc-tag" }, tag));
      if (!g) b.disabled = true;
      b.addEventListener("click", () => {
        const li = [...document.querySelectorAll("#itinerary .itin > li")].find((x) => x._leg === g); if (!li) return;
        if (li.hidden) { try { localStorage.setItem(filtKey(), "all"); } catch {} applyFilter(); }
        row.querySelectorAll(".day-chip").forEach((x) => x.removeAttribute("aria-current")); b.setAttribute("aria-current", "date");
        if (isPhone()) { const ul = li.parentNode; ul.scrollTo({ left: li.offsetLeft - ul.offsetLeft, behavior: "smooth" }); ul.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
        else li.scrollIntoView({ behavior: "smooth", block: "start" });
        li.classList.add("flash"); setTimeout(() => li.classList.remove("flash"), 1200);
      });
      row.append(b);
    }
    return row;
  }
  // The folded card's one pill: Booked or Booking started once known, else the price status and its estimate, else Tentative.
  function paintFolds() {
    for (const li of document.querySelectorAll("#itinerary .itin > li")) {
      const top = li.querySelector(".leg-top"), btn = top && top.querySelector(".fold-btn"); if (!btn) continue;
      top.querySelectorAll(".fold-pill-row").forEach((x) => x.remove());
      const vis = (sel) => { const x = li.querySelector(sel); return x && !x.hidden; };
      const ps = li.querySelector(".price-status"), badge = ps && ps.querySelector(".status-badge"), est = ps && ps.querySelector(".est");
      // One state per part (his yes, 14 Dec 17:51): Booked, then Booking started, then the price status. Once booked, the price
      // status, its why and the watch step aside; once started, only the not-on-sale label does, and the watch stays (14 Dec 20:30).
      const body = li.querySelector(".leg-body"), moved = sheetOpen && sheetOpen.ghost === body ? sheetOpen.body : null;
      const gone = vis(".booked-mark") ? "booked" : vis(".started-mark") ? "started" : "";
      for (const b of [body, moved]) if (b) { b.classList.toggle("is-booked", gone === "booked"); b.classList.toggle("is-started", gone === "started"); }
      const kind = vis(".booked-mark") ? "ok" : vis(".started-mark") ? "started" : badge ? ((ps.className.match(/\bs-(ok|wait|out|none)\b/) || [])[1] || "none") : "tent";
      const text = kind === "ok" && vis(".booked-mark") ? "Booked" : kind === "started" ? "Booking started" : badge ? badge.textContent + (est && kind === "wait" ? " · " + est.textContent.replace(/^Est\. on sale: /, "est. ") : "") : "Tentative";
      // A watch shows on the card too, so he can see Vesta is checking for him (his ask 14 Dec 20:30).
      const watching = kind !== "ok" && [...li.querySelectorAll(".watch-on strong")].some((x) => /^Vesta is watching/.test(x.textContent));
      btn.before(el("div", { class: "fold-pill-row" }, el("span", { class: "fold-pill p-" + kind }, text), watching ? el("span", { class: "fold-pill p-watch" }, "Vesta is watching") : ""));
    }
    applyFilter();
  }
  // Click-through (his ask 16 Nov 22:21 ET): tapping a Book link records "Booking started" on that part, once, as a trip
  // note; the itinerary shows it and Mercury asks whether the booking went through. Nothing about the purchase is recorded.
  let startedLegs = new Set(), watches = new Map();
  document.addEventListener("click", async (e) => {
    const a = e.target && e.target.closest ? e.target.closest("a.book, a.book-link") : null; if (!a || !current || !tripCanWrite) return;
    const host = a.closest("[data-leg-title]"), leg = String(a.dataset.leg || (host && host.dataset.legTitle) || "").trim().slice(0, 120);
    if (!leg || startedLegs.has(leg.toLowerCase())) return;
    startedLegs.add(leg.toLowerCase());
    const { error } = await sb.from("trip_items").insert({ trip_id: current.id, kind: "note", payload: { v: 1, type: "started", leg, at: new Date().toISOString() } });
    if (error) startedLegs.delete(leg.toLowerCase()); else { markBookedLegs(bookedTitles); paintBookings(); }   // shown at once, even before the bookings load
  });
  async function loadItems() {
    const { data, error } = await sb.from("trip_items").select("id, kind, payload, created_by, created_at, updated_at").eq("trip_id", current.id).order("created_at");
    if (error) return flash(explain(error), "bad");
    const ul = $("#item-list"); ul.replaceChildren();
    const notes = (data || []).filter((i) => i.kind !== "brief" && i.kind !== "plan" && i.kind !== "packing");
    // A decision reads as its topic and what was chosen, and who asked; a later one on the same topic replaces it.
    const lastDec = new Map(); for (const i of notes) if (i.kind === "decision" && i.payload && i.payload.topic) lastDec.set(i.payload.topic, i.id);
    paintPacking((data || []).filter((i) => i.kind === "packing").pop() || null);
    const planItem = (data || []).filter((i) => i.kind === "plan").pop();
    currentPlan = planItem ? planItem.payload || {} : null;
    currentPlanAt = planItem ? planItem.created_at : null;
    renderPlan(currentPlan); paintWork(); paintStale();
    // The plan's options open until one is picked, then fold; only when that changes, so a fold he opened stays open.
    const pf = $("#plan-fold"), hasPick = notes.some((i) => i.kind === "decision" && i.payload && i.payload.type === "pick");
    if (pf) { pf.hidden = !currentPlan; if (pf.dataset.picked !== String(hasPick)) { pf.dataset.picked = String(hasPick); pf.open = !!currentPlan && !hasPick; } }
    const pickRow = notes.filter((i) => i.kind === "decision" && i.payload && i.payload.type === "pick").pop();
    planKept = notes.filter((i) => i.kind === "note" && i.payload && i.payload.type === "plan_ack").map((i) => i.payload).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
    paintStale();
    watches = new Map(notes.filter((i) => i.kind === "note" && i.payload && i.payload.type === "watch").map((i) => [String(i.payload.part || i.payload.leg || "").toLowerCase(), { id: i.id, p: i.payload }]));
    startedLegs = new Set(notes.filter((i) => i.kind === "note" && i.payload && i.payload.type === "started").flatMap((i) => String(i.payload.leg || "").split(" + ").map((t) => t.trim().toLowerCase())));
    const itemRows = notes.filter((i) => i.kind === "decision" && i.payload && i.payload.type === "item" && i.payload.leg);
    paintItinerary(pickRow ? pickRow.payload : null, itemRows.map((i) => ({ ...i.payload.leg, _id: i.id })));
    stageFlags = { brief: !!briefs[current.id], plan: !!currentPlan, picked: !!pickRow || itemRows.length > 0 }; paintStage();
    if (currentPlan || pickRow || itemRows.length) paintBookings();
    // With a plan on the trip, the brief folds under its heading; without one, it stays open.
    $("#brief-wrap").open = !planItem;
    for (const i of notes) {
      if (i.kind === "note" && i.payload && (i.payload.type === "started" || i.payload.type === "watch" || i.payload.type === "plan_ack")) continue;   // shown on the itinerary, not as a note
      if (i.kind === "decision" && i.payload && i.payload.topic && lastDec.get(i.payload.topic) !== i.id) continue;
      const tmd = i.kind === "decision" && window.TravelTeam && window.TravelTeam.TEAM.find((x) => x.key === i.payload.by);
      const chk = i.kind === "note" && i.payload && i.payload.type === "check";
      const tmc = chk && window.TravelTeam && window.TravelTeam.TEAM.find((x) => x.key === i.payload.by);
      const text = chk ? (tmc ? tmc.name : "The team") + (i.payload.status === "answered" ? " checked: " : " is checking: ") + i.payload.question
          + (i.payload.status === "answered" ? " (answer in the chat)" : "")
        : i.kind === "decision" && i.payload && i.payload.topic ? i.payload.topic + ": " + i.payload.chosen + (tmd ? " (asked by " + tmd.name + ")" : "")
        : (i.payload && (i.payload.text || i.payload.t)) || JSON.stringify(i.payload);
      const tag = chk ? (i.payload.status === "answered" ? "checked" : "checking") : i.kind === "decision" ? (i.payload && i.payload.type === "pick" ? "picked" : i.payload && i.payload.type === "item" ? "tentative" : "direction") : i.kind;
      const li = el("li", {}, el("span", { class: "tag" }, tag), el("span", { class: "grow" }, text));
      if (i.created_by === user.id || current.owner === user.id) li.append(" ", el("button", { type: "button", class: "link", onclick: async () => {
        if (!(await confirmBox("Delete this item?"))) return;
        const r = await sb.from("trip_items").delete().eq("id", i.id);
        r.error ? flash(explain(r.error), "bad") : loadItems();
      } }, "Delete"));
      ul.append(li);
    }
    if (!notes.length) ul.append(el("li", { class: "empty" }, "No notes yet. Anything the brief doesn't cover goes here."));
  }
  // ---------- Atlas's packing list (store v0.1.9) ----------
  // One list per trip. Atlas adds generic items through the steward; the owner and editors tick, add and remove them
  // here with their own sign-in. Each change re-reads the list first and writes it whole, so a tick isn't lost to an
  // older copy (two people ticking at the same moment can still overwrite each other: last write wins).
  let tripCanWrite = false;
  const PACK_ORDER = ["clothing", "footwear", "toiletries", "tech", "gear", "other"];
  const PACK_LABEL = { clothing: "Clothing", footwear: "Footwear", toiletries: "Toiletries", tech: "Tech", gear: "Gear", other: "Other" };
  function paintPacking(item) {
    const sec = $("#packing"); if (!sec) return;
    const items = item && item.payload && Array.isArray(item.payload.items) ? item.payload.items : [];
    sec.hidden = !tabsOn && !item && !tripCanWrite;
    $("#pack-add").hidden = !tripCanWrite;
    const ul = $("#pack-list"); ul.replaceChildren();
    // How far along, at the top (his ask 14 Dec 19:32): a count and a bar, like a progress ring in Apple's apps.
    let prog = $("#pack-progress");
    if (!prog) { prog = el("div", { id: "pack-progress", class: "pack-progress" }); ul.before(prog); }
    const got = items.filter((i) => i.got).length;
    // The suitcase by dimension (his observations 15 Dec, D-586): critical first, then nice to have; how many; what it's for.
    const needOf = (i) => (i.need === "critical" ? "critical" : "nice");
    const crit = items.filter((i) => needOf(i) === "critical"), critGot = crit.filter((i) => i.got).length;
    prog.hidden = !items.length;
    prog.replaceChildren(el("span", { class: "pp-n" }, got + "/" + items.length), el("span", { class: "pp-right" }, el("span", { class: "pp-word" }, (got === items.length && items.length ? "All packed" : "packed") + (crit.length ? " · critical " + critGot + "/" + crit.length : "")),
      el("span", { class: "pp-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(items.length), "aria-valuenow": String(got), "aria-label": "Packed" }, el("span", { class: "pp-fill pf-" + Math.round((items.length ? got / items.length : 0) * 20) }))));
    if (!items.length) { ul.append(el("li", { class: "empty" }, "Nothing yet. Ask Atlas what to pack, or add your own.")); return; }
    for (const need of ["critical", "nice"]) {
      const group = items.filter((i) => needOf(i) === need);
      if (!group.length) continue;
      ul.append(el("li", { class: "pack-need pn-" + need }, el("span", { class: "pn-title" }, need === "critical" ? "Critical" : "Nice to have"),
        el("span", { class: "pn-count" }, group.filter((i) => i.got).length + "/" + group.length + " packed")));
      for (const cat of PACK_ORDER) {
        const rows = group.filter((i) => (PACK_ORDER.includes(i.cat) ? i.cat : "other") === cat);
        if (!rows.length) continue;
        ul.append(el("li", { class: "pack-cat" }, PACK_LABEL[cat]));
        for (const i of rows) {
          const box = el("input", { type: "checkbox", "aria-label": "Packed: " + i.name });
          box.checked = !!i.got; box.disabled = !tripCanWrite;
          box.addEventListener("change", () => changePacking((list) => list.map((x) => (x.id === i.id ? Object.assign({}, x, { got: box.checked }) : x))));
          const qty = Number.isInteger(i.qty) && i.qty > 1 ? i.qty : 0;
          const li = el("li", { class: "pack-item pk-" + need + (i.got ? " got" : "") }, el("label", {}, box, el("span", { class: "grow" }, i.name, qty ? el("span", { class: "pack-qty" }, " \u00d7" + qty) : "")));
          if (tripCanWrite) li.append(el("button", { type: "button", class: "link small", "aria-label": "Remove " + i.name,
            onclick: () => changePacking((list) => list.filter((x) => x.id !== i.id)) }, "Remove"));
          const meta = [i.for ? "For " + i.for : "", i.why || ""].filter(Boolean).join(" \u00b7 ");
          const flip = tripCanWrite ? el("button", { type: "button", class: "pack-flip", "aria-label": (need === "critical" ? "Critical" : "Nice to have") + ": " + i.name + ", tap to change",
            onclick: () => changePacking((list) => list.map((x) => (x.id === i.id ? Object.assign({}, x, { need: need === "critical" ? "nice" : "critical" }) : x))) }, need === "critical" ? "Critical" : "Nice to have") : "";
          if (meta || flip) li.append(el("div", { class: "muted small pack-why" }, meta, flip));
          ul.append(li);
        }
      }
    }
  }
  // Changes go one at a time (review M2: two quick ticks read the same list and the second undid the first), and each
  // lands only if the list hasn't changed since it was read; otherwise it's read again and re-applied, up to 3 times.
  let packQueue = Promise.resolve();
  function changePacking(fn) {
    const job = packQueue.then(() => applyPacking(fn));
    packQueue = job.catch(() => false);
    return job;
  }
  async function applyPacking(fn) {
    const trip = current; let ok = false, err = null;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const r = await sb.from("trip_items").select("id, payload, updated_at").eq("trip_id", trip.id).eq("kind", "packing").maybeSingle();
      if (r.error) { err = r.error; break; }
      const items = fn(r.data && r.data.payload && Array.isArray(r.data.payload.items) ? r.data.payload.items : []);
      const payload = { v: 1, items, updated_at: new Date().toISOString() };
      if (!r.data) {
        const w = await sb.from("trip_items").insert({ trip_id: trip.id, kind: "packing", payload });
        if (!w.error) ok = true; else if (w.error.code !== "23505") { err = w.error; break; }   // made meanwhile: read it again
      } else {
        const w = await sb.from("trip_items").update({ payload }).eq("id", r.data.id).eq("updated_at", r.data.updated_at).select("id");
        if (w.error) { err = w.error; break; }
        ok = (w.data || []).length > 0;
      }
    }
    if (!ok) flash(err ? explain(err) : "The list changed while saving. Try again.", "bad");
    if (current === trip) loadItems();
    return ok;
  }
  $("#pack-add").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target, name = f.item.value.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) return;
    const need = f.need && f.need.value === "critical" ? "critical" : "nice";
    const q = f.qty ? parseInt(f.qty.value, 10) : NaN, forWhat = f.for ? f.for.value.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    const nk = neverKept(name + " " + forWhat);
    if (nk) return flash("Not added: this looks like " + nk + ", which the pilot never keeps.", "bad");
    const fold = (v) => String(v || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    changePacking((list) => (fold(name) && list.some((x) => fold(x.name) === fold(name))) || list.length >= 60 ? list
      : list.concat([{ id: "u" + Date.now().toString(36), name, cat: "other", why: "", need, ...(q > 1 && q <= 20 ? { qty: q } : {}), ...(forWhat ? { for: forWhat } : {}), by: "you", got: false }]))
      .then((ok) => { if (ok) f.reset(); });   // the text stays if the save fails (review L6)
  });
  $("#item-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.from("trip_items").insert({ trip_id: current.id, kind: "note", payload: { text: f.text.value.trim() } });
    if (error) return flash(explain(error), "bad");
    f.reset(); loadItems();
  });

  // ---------- the team at work (docs/plan-format.md, v1.1 progress) ----------
  // Shown only from what the planner wrote. Nothing moves unless an update says someone is working,
  // and an update older than 30 minutes stops the motion and says so.
  let currentPlan = null, currentPlanAt = null, shareLive = false;
  // Fix 4 (D-550): a brief or trip changed after the plan was written makes the plan out of date; say so.
  // He can keep a plan after a change that doesn't touch it (his test 13 Dec 23:55: "Still says the trip plan is out of
  // date"): a trip note records which plan he kept and when; only a change after that counts.
  let planKept = null;
  function isStale(trip, plan, planAt) {
    const opts = plan && Array.isArray(plan.options) ? plan.options : [];
    const at = Date.parse(planAt || ""), br = briefs[trip.id];
    const kept = planKept && planKept.plan_at === planAt ? Date.parse(planKept.at || "") : NaN, since = Math.max(at, isNaN(kept) ? -Infinity : kept);
    const changed = [["brief", br && Date.parse(br.at || "")], ["trip", Date.parse(trip.updated_at || "")]].filter(([, t]) => !isNaN(t) && t > since + 1000);
    return (opts.length || planState(plan) === "refused") && !isNaN(at) && changed.length ? changed : null;
  }
  function paintStale() {
    const box = $("#plan-stale"); if (!box || !current) return; box.replaceChildren();
    const stale = isStale(current, currentPlan, currentPlanAt);
    box.hidden = !stale;
    if (!stale) return;
    const what = stale.map(([k, t]) => (k === "brief" ? "the brief changed " : "the trip's details changed ") + when(new Date(t).toISOString())).join(", and ");
    const keep = tripCanWrite ? el("button", { type: "button", class: "chip" }, "Keep this plan") : "";
    if (keep) keep.addEventListener("click", async () => {
      keep.disabled = true;
      const payload = { v: 1, type: "plan_ack", plan_at: currentPlanAt, at: new Date().toISOString() };
      const { error } = await sb.from("trip_items").insert({ trip_id: current.id, kind: "note", payload });
      if (error) { keep.disabled = false; keep.textContent = "Couldn't save: try again"; return; }
      planKept = payload; paintStale();
    });
    box.append(el("h4", {}, "This plan may be out of date"),
      el("p", {}, "Since the plan was written (" + when(currentPlanAt) + "), " + what + ". If that doesn't change the plan, keep it; otherwise send the trip to the planner again."), keep);
  }
  const STALE_MS = 30 * 60e3;
  const STATES = { queued: "Queued", working: "Working", waiting: "Waiting on you", done: "Done" };
  function when(iso) {
    const t = new Date(iso); if (isNaN(t)) return "";
    return t.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function paintWork() {
    const box = $("#work"); if (!box) return; box.replaceChildren(); box.classList.remove("stale");
    const T = window.TravelTeam; if (!T || !current) return;
    const pr = currentPlan && currentPlan.progress;
    const teams = pr && Array.isArray(pr.teams) ? pr.teams.filter((x) => x && T.TEAM.some((m) => m.key === x.key) && STATES[x.state]) : [];
    const finished = currentPlan && (currentPlan.status === "checked" || currentPlan.status === "refused");
    if (!teams.length || finished) {
      // No update from the planner: say plainly where the trip stands, and show the team without motion.
      const faces = el("span", { class: "crew-faces" });
      for (const m of T.TEAM) { const f = el("span", { class: "face", title: m.name + ", " + m.role }); f.innerHTML = T.svg(m.key); faces.append(f); }
      const line = finished ? (currentPlan.status === "refused" ? "The team has answered: it can't be done as asked. See what could work instead." : "The team has finished this plan.") :
        currentPlan && Array.isArray(currentPlan.options) && currentPlan.options.length ? "The team's plan is on this trip; Minerva hasn't checked it yet." :
        shareLive ? "Sent to Mercury. The team starts when the planner picks it up, and you'll see who's working here." :
        "Send this trip to the planner (below) to start. You'll see who's working on it here.";
      // Before it's sent there's no one working yet, so the card is the way to start, not eleven faces (30 Dec 16:31).
      const unsent = !finished && !(currentPlan && Array.isArray(currentPlan.options) && currentPlan.options.length) && !shareLive;
      if (unsent) {
        const go = el("button", { type: "button", class: "work-send", id: "work-send" }, "Send to the planner");
        go.addEventListener("click", () => { const f = $("#trip-more"); if (f) f.open = true; const b = $("#share-on"); if (b && !b.hidden) b.click(); const st = $("#share-state"); if (st) st.scrollIntoView({ behavior: "smooth", block: "center" }); });
        box.append(el("div", { class: "idle idle-send" }, el("p", { class: "small" }, el("strong", {}, "Ready for the team? "), "Send the trip to the planner and the team starts on it. You'll see who's working here."), go));
        return;
      }
      box.append(el("div", { class: "idle" }, ...(shareLive && !currentPlan ? [] : [el("div", { class: "crew" }, el("span", { class: "crew-label" }, "Your team"), faces)]), el("p", { class: "muted small" }, line)));
      return;
    }
    const at = Date.parse(pr.updated_at || "");
    const stale = !isNaN(at) && Date.now() - at > STALE_MS;
    if (stale) box.classList.add("stale");
    const working = teams.filter((x) => x.state === "working").length;
    box.append(el("div", { class: "work-head" }, el("h3", {}, working ? "The team at work" : "The team"),
      el("span", { class: "muted small", role: "status" }, stale ? "No update since " + when(pr.updated_at) + "." :
        (working ? working + " working · " : "") + (isNaN(at) ? "" : "updated " + when(pr.updated_at)))));
    const line = el("div", { class: "work-line", "aria-hidden": "true" });
    for (const x of teams) { const m = T.TEAM.find((y) => y.key === x.key); line.append(el("span", { class: "stop " + x.state }, el("span", { class: "dot" }), m.name)); }
    const rows = el("ul", { class: "work-rows" });
    for (const x of teams) {
      const m = T.TEAM.find((y) => y.key === x.key);
      const f = el("span", { class: "face" }); f.innerHTML = T.svg(m.key);
      const art = el("span", { class: "art" }); art.innerHTML = T.work(m.key, x.state !== "working" || stale);
      const body = el("div", {}, el("div", {}, el("span", { class: "who" }, m.name), " ", el("span", { class: "muted small" }, m.role), el("span", { class: "state" }, STATES[x.state])),
        el("p", { class: "doing" }, String(x.activity || (x.state === "working" ? T.DOING[m.key] : "")).slice(0, 300)));
      if (Number.isInteger(x.done) && Number.isInteger(x.of) && x.of > 0 && x.done >= 0) {
        const meter = el("span", { class: "meter" }, el("span", { class: "fill" }));
        meter.firstChild.style.width = Math.min(100, Math.round(100 * x.done / x.of)) + "%";
        body.append(el("div", { class: "count" }, meter, el("span", { class: "muted small" }, Math.min(x.done, x.of) + " of " + x.of + (x.unit ? " " + String(x.unit).slice(0, 40) : ""))));
      }
      if (x.at && !isNaN(Date.parse(x.at))) body.append(el("span", { class: "muted small" }, "Last: " + when(x.at)));
      rows.append(el("li", { class: x.state }, f, art, body));
    }
    box.append(line, rows);
  }
  setInterval(() => { if (current && !$("#trip-detail").hidden) paintWork(); }, 60e3);

  // ---------- the plan, as the planner wrote it (docs/plan-format.md) ----------
  const SPECIALIST = { rail: "rail", air: "air", stay: "stay", dining: "dining", events: "events", around: "around", impact: "impact", booking: "booking" };
  function face(key, cls) {
    const f = el("span", { class: "face " + (cls || "") }); const T = window.TravelTeam;
    if (T) f.innerHTML = T.svg(key); return f;
  }
  function safeLink(u) { try { const x = new URL(String(u)); return x.protocol === "https:" ? x.href : null; } catch (e) { return null; } }
  function extLink(u, text, cls) {
    const h = safeLink(u); if (!h) return el("span", { class: "muted" }, text);
    return el("a", { href: h, target: "_blank", rel: "noopener noreferrer", class: cls || "" }, text);
  }
  const num = (x, d) => (typeof x === "number" && isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: d || 0 }) : null);
  function renderPlan(p) {
    const box = $("#plan"); box.replaceChildren();
    const state = planState(p);
    if (state === "refused" && p.refusal) {
      // A refusal: what can't be done and by how much, then what could work instead (the counter-proposal).
      box.hidden = false;
      const r = p.refusal;
      box.append(el("div", { class: "plan-head" }, el("h3", {}, "Can't be done as asked"), el("span", { class: "plan-status bad" }, face("critic", "tiny"), "Checked by Minerva")),
        el("div", { class: "refusal" }, el("span", { class: "mark" }, "Breaks"), el("div", {},
          el("strong", {}, String(r.rule || "")), r.figure ? el("p", { class: "figure" }, String(r.figure)) : "", r.why ? el("p", {}, String(r.why)) : "")));
      if (p.summary) box.append(el("p", { class: "plan-summary" }, p.summary));
      if (!Array.isArray(p.options) || !p.options.length) { box.append(el("p", { class: "muted" }, "No version of this trip passes the hard rules yet.")); return; }
      box.append(el("h4", {}, "What could work instead"));
    } else if (!p || !Array.isArray(p.options) || !p.options.length) { box.hidden = true; return; }
    box.hidden = false;
    if (state === "breaks") box.append(el("div", { class: "refusal" }, el("span", { class: "mark" }, "Not finished"),
      el("p", {}, "Every option here breaks a hard rule, so this plan doesn't count as finished. The planner owes you a version that passes, or a refusal with what would.")));
    const checked = p.status === "checked" || state === "refused";
    if (state !== "refused") box.append(el("div", { class: "plan-head" },
      el("h3", {}, "Your plan"),
      el("span", { class: "plan-status" + (state === "breaks" ? " bad" : checked ? " checked" : "") }, face(checked || state === "breaks" ? "critic" : "steward", "tiny"),
        state === "breaks" ? "Minerva: every option breaks a hard rule" :
        checked ? "Checked by Minerva" + (p.inspector && /^\d+ of \d+$/.test(String(p.inspector.score || "")) ? ", " + p.inspector.score : "") : "Draft: Minerva hasn't checked it yet")));
    if (p.summary) box.append(el("p", { class: "plan-summary" }, p.summary));
    if (p.written_at) box.append(el("p", { class: "muted small" }, "Written " + fmtDate(String(p.written_at).slice(0, 10)) + " by Mercury and the team."));
    const opts = p.options.slice(0, 4);
    const bar = el("div", { class: "options", role: "tablist", "aria-label": "Ways to do this trip" });
    const body = el("div", { class: "option-body" });
    const show = (i) => {
      for (const [j, b] of Array.from(bar.children).entries()) b.setAttribute("aria-selected", String(i === j));
      body.replaceChildren(optionView(opts[i]));
    };
    opts.forEach((o, i) => bar.append(el("button", { type: "button", role: "tab", onclick: () => show(i) },
      el("span", { class: "platform" }, String(o.id || String.fromCharCode(65 + i)).slice(0, 2)), el("span", {}, o.name || "Option " + (i + 1)))));
    box.append(bar, body); show(0);
    const gaps = (Array.isArray(p.gaps) ? p.gaps : []).filter(Boolean);
    if (gaps.length) box.append(el("h4", {}, "Still open"), el("ul", { class: "gaps small" }, ...gaps.map((g) => el("li", {}, String(g)))));
    // v1.2: how the inspector checked it sits behind a tap; the verdict stays in the header.
    if (p.inspector && p.inspector.note) box.append(el("details", { class: "how inspector-how" }, el("summary", {}, "How Minerva checked it"),
      el("p", { class: "inspector-note" }, face("critic", "tiny"), String(p.inspector.note))));
  }
  // The trip line (D-557, S2): the option's tentpoles drawn as a rail line. Stations are where the trip stops
  // (with the stay there), track is each train or flight between them, in day order. Built only from the plan's
  // own parts; a part whose title doesn't name its ends is shown by its title. Flights read dashed.
  // Stop names come from a part's title: "… · A → B", or "A to B" when both ends read as place names (not
  // "Return to Rome"). Anything else is shown by its title, never guessed.
  const NOT_PLACE = /^(return|back|day|go|going|trip|travel|head|on|then)\b/i;
  function legEnds(title) {
    const t = String(title || ""), seg = t.includes(" · ") ? t.slice(t.lastIndexOf(" · ") + 3) : t;
    let m = seg.split(/\s*→\s*/);
    if (m.length !== 2) { m = seg.split(/\s+to\s+/); if (m.length !== 2 || NOT_PLACE.test(m[0]) || !/^\p{Lu}/u.test(m[0]) || !/^\p{Lu}/u.test(m[1])) return null; }
    return m[0].trim() && m[1].trim() ? [m[0].trim(), m[1].trim()] : null;
  }
  // A stop's name with its city layer (S3): the city's colours and a drawing, when the city is one we've drawn.
  function stopName(name) {
    const span = el("span", { class: "stop-name" }, name), C = window.CityLayers, key = C && C.cityOf(name);
    if (key) { const lm = C.landmark(key), sp = C.stripe(key); if (lm) span.append(lm); if (sp) span.append(sp); span.title = C.CITIES[key].label; }
    return span;
  }
  // A stay's label: its name, skipping a leading date part ("Fri 4 Dec · …").
  const DATEISH = /^(day \d|mon|tue|wed|thu|fri|sat|sun)\b/i;
  function stayLabel(title) { const parts = String(title || "").split(" · "); return parts.find((p) => !DATEISH.test(p.trim())) || parts[0]; }
  // The trip line (S2), after the review of 10 Nov: stays sit at a stop only when the parts carry days (stays
  // before the first move at the start); nights shown only as the stay's own words; a broken hard rule named once
  // on the line, never guessed onto a segment; a change of station between two moves drawn as "across town".
  function tripLine(o, cls) {
    const legs = (Array.isArray(o.legs) ? o.legs : []).map((g, i) => ({ g, i, day: Number(g.day) || 0 }));
    const moves = legs.filter((x) => x.g.by === "rail" || x.g.by === "air").sort((a, b) => a.day - b.day || a.i - b.i);
    if (!moves.length) return null;
    const dated = legs.every((x) => x.day > 0);
    const stays = legs.filter((x) => x.g.by === "stay");
    const ol = el("ol", { class: "trip-line " + cls, "aria-label": "The trip as a line: stops and the trains or flights between them" });
    const broken = (Array.isArray(o.tier_a) ? o.tier_a : []).filter((r) => r && r.ok === false);
    if (broken.length) ol.append(el("li", { class: "line-warn small" }, el("strong", {}, "Breaks a hard rule: "), broken.map((r) => String(r.rule || "") + (r.figure ? " (" + String(r.figure) + ")" : "")).join("; ")));
    const stayAt = (from, to) => dated ? stays.filter((s) => s.day >= from && (to == null || s.day < to)) : [];
    const stopLi = (name, here, extra) => {
      const li = el("li", { class: "stop" + (extra ? " " + extra : "") }, el("span", { class: "dot", "aria-hidden": "true" }), stopName(name));
      if (here.length) li.append(el("span", { class: "stop-stay small" }, here.map((s) => stayLabel(s.g.title)).join("; ")));
      return li;
    };
    const first = legEnds(moves[0].g.title);
    ol.append(stopLi(first ? first[0] : "Start", stayAt(-Infinity, moves[0].day), "start"));
    let prev = first ? first[0] : null;
    moves.forEach((x, k) => {
      const ends = legEnds(x.g.title), pts = strs(x.g.points, 1), next = moves[k + 1];
      if (k > 0 && ends && prev && ends[0] !== prev) {
        ol.append(el("li", { class: "seg local" }, el("span", { class: "seg-mode" }, "Across town"), el("span", { class: "seg-what small" }, "from " + prev + " to " + ends[0])));
        ol.append(stopLi(ends[0], [], ""));
      }
      ol.append(el("li", { class: "seg " + (x.g.by === "air" ? "air" : "rail") },
        el("span", { class: "seg-mode" }, x.g.by === "air" ? "Flight" : "Train"),
        el("span", { class: "seg-what small" }, [x.day ? "Day " + x.day : "", pts[0] || (ends ? "" : String(x.g.title || ""))].filter(Boolean).join(" · "))));
      const name = ends ? ends[1] : "Stop " + (k + 1);
      ol.append(stopLi(name, stayAt(x.day, next ? next.day : null), k === moves.length - 1 ? "end" : ""));
      prev = ends ? ends[1] : null;
    });
    return ol;
  }
  function optionView(o) {
    const v = el("div", { class: "option" });
    if (o.tagline) v.append(el("p", { class: "tagline" }, o.tagline));
    const bp = current ? (briefs[current.id] || {}).payload || {} : {};
    const line = tripLine(o, current ? livery(current.id, bp.country) : "lv-base");
    if (line) v.append(el("h4", {}, "The line"), line);
    const m = el("div", { class: "metrics" });
    if (num(o.nights) !== null) m.append(el("div", { class: "metric" }, el("span", { class: "big" }, num(o.nights)), el("span", { class: "small muted" }, o.nights === 1 ? "night" : "nights")));
    if (num(o.carbon_kg_pppd, 1) !== null) {
      const lim = typeof o.carbon_limit === "number" && o.carbon_limit > 0 ? o.carbon_limit : null;
      const meter = el("span", { class: "meter" + (lim && o.carbon_kg_pppd > lim ? " over" : "") }, el("span", { class: "fill" }));
      // CSSOM, not a style attribute: the page's CSP allows the first and refuses the second.
      if (lim) meter.firstChild.style.width = Math.min(100, Math.round(100 * o.carbon_kg_pppd / lim)) + "%";
      m.append(el("div", { class: "metric" }, el("span", { class: "big" }, num(o.carbon_kg_pppd, 1) + " kg"),
        el("span", { class: "small muted" }, "carbon per person per day" + (lim ? ", limit " + num(lim) : "")), lim ? meter : ""));
    }
    if (o.cost && num(o.cost.amount) !== null) m.append(el("div", { class: "metric" }, el("span", { class: "big" }, (o.cost.currency || "") + " " + num(o.cost.amount)), el("span", { class: "small muted" }, o.cost.basis || "")));
    v.append(m);
    const ta = (Array.isArray(o.tier_a) ? o.tier_a : []);
    if (ta.length) v.append(el("h4", {}, "The hard rules"), el("ul", { class: "tier-a small" }, ...ta.map((r) =>
      el("li", { class: r.ok ? "ok" : "bad" }, el("span", { class: "mark" }, r.ok ? "Passes" : "Breaks"), el("span", { class: "grow" }, String(r.rule || "")), r.figure ? el("span", { class: "muted fig" }, String(r.figure)) : ""))));
    const tr = (Array.isArray(o.tradeoffs) ? o.tradeoffs : []).filter(Boolean);
    if (tr.length) v.append(el("h4", {}, "What you trade"), el("ul", { class: "tradeoffs small" }, ...tr.map((t) => el("li", {}, String(t)))));
    const legs = (Array.isArray(o.legs) ? o.legs : []);
    if (legs.length) {
      const ul = el("ol", { class: "legs" });
      for (const g of legs) {
        const key = SPECIALIST[g.by] || "steward";
        const T = window.TravelTeam, who = T ? (T.TEAM.find((x) => x.key === key) || {}).name : "";
        const li = el("li", { "data-leg-title": String(g.title || "").slice(0, 120) }, face(key, "leg-face"), el("div", { class: "leg-body" },
          el("div", { class: "leg-top" }, g.day ? el("span", { class: "day" }, "Day " + g.day) : "", el("span", { class: "leg-title" }, String(g.title || "")), g.price ? el("span", { class: "price" }, String(g.price)) : ""),
          ...legBody(g),
          el("div", { class: "leg-foot" }, who ? el("span", { class: "muted small" }, "From " + who) : "",
            g.book && g.book.url ? extLink(fitted(g.book.url, g), String(g.book.label || "Book on the seller's site"), "book") : "",
            // Steps 4-5 of the chat model in the pilot (his “to booking”, 15 Nov 13:01 ET): he books on the seller's page, then
            // says so here; the Wallet's booking form opens filled from the leg, for him to check against the seller's email.
            g.book && /^https:\/\//.test(String(g.book.url)) && tripCanWrite ? el("button", { type: "button", class: "link booked-btn", onclick: () => prefillBooking(g) }, "I've booked this") : "",
            el("span", { class: "booked-mark", hidden: "" }, "Booked")),
          legHow(g)));
        ul.append(li);
      }
      v.append(el("h4", {}, "Day by day"), ul);
    }
    if (tripCanWrite && o.name) {
      const go = el("button", { type: "button" }, "Go with this one");
      go.addEventListener("click", async () => {
        go.disabled = true; const r = await pickOption(o.name);
        if (r.error) { go.disabled = false; flash(explain(r.error), "bad"); return; }
        flash("On the itinerary as Tentative. Nothing is booked.", "ok"); loadThread();
      });
      v.append(el("div", { class: "pick-row" }, go, el("span", { class: "muted small" }, " Puts its parts on the itinerary as Tentative; you book each one on the seller's page.")));
    }
    return v;
  }

  // v1.2 (D-555): a part reads as a few short points; the long detail, the method and the sources sit behind
  // "How we know". A v1.1 plan (no points) keeps its detail on the card, in smaller text.
  const strs = (x, n) => (Array.isArray(x) ? x : x ? [x] : []).filter((s) => typeof s === "string" && s.trim()).slice(0, n);
  function legBody(g) {
    const pts = strs(g.points, 4);
    if (pts.length) return [el("ul", { class: "leg-points" }, ...pts.map((t) => el("li", {}, t)))];
    return g.detail ? [el("p", { class: "leg-detail small" }, String(g.detail))] : [];
  }
  function legHow(g) {
    const pts = strs(g.points, 4), how = strs(g.how, 6), src = (Array.isArray(g.sources) ? g.sources : []).slice(0, 4);
    const paras = [...(pts.length && g.detail ? [String(g.detail)] : []), ...how];
    if (!paras.length && !src.length) return "";
    return el("details", { class: "how" }, el("summary", {}, "How we know"),
      ...paras.map((t) => el("p", {}, t)),
      src.length ? el("ul", { class: "how-sources" }, ...src.map((s) => el("li", {}, extLink(s.url, String(s.title || "Source"), "source"),
        s.tier ? el("span", { class: "muted" }, " · " + String(s.tier)) : ""))) : "");
  }

  // Fix 5 (D-550): removing a traveler takes that one id off the owner's briefs. Each brief is re-read just
  // before the write and only its `who` changes, so a co-editor's other edits are kept (review H1). Ids the
  // owner can't see (an editor's travelers) are never touched (review M1).
  async function dropFromBriefs(travelerId) {
    for (const t of trips.filter((x) => x.owner === user.id && briefs[x.id])) {
      const cur = await sb.from("trip_items").select("id, payload").eq("id", briefs[t.id].id).maybeSingle();
      if (cur.error || !cur.data) continue;
      const p = cur.data.payload || {};
      const inParts = p.parts && typeof p.parts === "object" && travelerId in p.parts;
      if (!(Array.isArray(p.who) && p.who.includes(travelerId)) && !inParts) continue;
      const parts = inParts ? Object.fromEntries(Object.entries(p.parts).filter(([k]) => k !== travelerId)) : p.parts;
      const payload = Object.assign({}, p, { who: (p.who || []).filter((w) => w !== travelerId), parts: parts && Object.keys(parts).length ? parts : null });
      const w = await sb.from("trip_items").update({ payload }).eq("id", cur.data.id);
      if (w.error) { flash("Couldn't update the brief of “" + t.title + "”: " + explain(w.error), "bad"); continue; }
      briefs[t.id].payload = payload;
    }
    if (current && briefs[current.id]) { fillBrief(briefs[current.id].payload, !$("#brief button[type=submit]").disabled); paintDocs(briefs[current.id].payload); }
  }

  // ---------- documents for a trip abroad: a reminder, never a blocker ----------
  // Abroad means the brief's main country differs from a ticked traveler's nationality. A traveler with no
  // nationality, or no passport expiry date when abroad, gets a line saying what to add.
  const andList = (xs) => xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1];
  // The brief's countries, plus the country of each place on the built-in city list (his test 11 Dec 12:15: London, Paris
  // and Amsterdam, but only the United Kingdom was checked, because the brief named no other countries). A name on the
  // list under two countries is left out rather than guessed.
  function countriesOf(p) {
    const fromPlaces = [];
    for (const pl of (p && Array.isArray(p.places)) ? p.places : []) {
      const name = String(pl || "").split(",")[0].trim().toLowerCase(); if (!name) continue;
      const ccs = [...new Set((window.PILOT_CITIES || []).filter((c) => c.city.toLowerCase() === name).map((c) => c.cc))];
      if (ccs.length === 1) fromPlaces.push(ccs[0]);
    }
    const fromStops = p && Array.isArray(p.stops) ? p.stops.map((x) => x && x.cc).filter(Boolean) : [];
    return [...new Set([p && p.country, ...((p && Array.isArray(p.also)) ? p.also : []), ...fromStops, ...fromPlaces].filter(Boolean))];
  }
  // Places not yet pinned down, as a to-do (his ask 15 Dec 23:29): each with a button to the brief's places.
  function paintWhere(p) {
    const box = $("#trip-where"); if (!box) return; box.replaceChildren();
    const loose = stopsOf(p || {}).filter((x) => !pinnedDown(x));
    box.hidden = !loose.length; if (!loose.length) return;
    const go = () => { showTab("trip"); const m = $("#trip-more"); if (m) m.open = true; const w = $("#brief-wrap"); if (w) w.open = true; const ta = $("#brief textarea[name=places]"); if (ta) { ta.scrollIntoView({ block: "center" }); ta.focus({ preventScroll: true }); } };
    box.append(el("h4", {}, "Where exactly?"),
      el("ul", {}, ...loose.map((x) => el("li", {}, el("span", {}, x.name + ": add its " + (!x.cc ? "state or province and country" : "state, province or region") + "."),
        el("span", { class: "docs-fix" }, el("button", { type: "button", class: "chip fix-chip", onclick: go }, "Pin down " + x.name + " ›"))))),
      el("p", { class: "muted small" }, "One per line in the brief: city, state or province, country (Greenport, New York, US). Photos, entry rules and the plan then use the right place."));
  }
  function paintDocs(p) {
    paintWhere(p);
    const box = $("#trip-docs"); if (!box) return; box.replaceChildren();
    const cs = countriesOf(p), going = new Set(Array.isArray(p && p.who) ? p.who : []);
    // Travelers who need the same thing are named together, one line per need (D-550).
    const need = {};
    if (cs.length) for (const t of travelerRows.filter((x) => going.has(x.id))) {
      let key = null;
      if (!t.nationality) key = "nat|" + cs.join(",");
      else { const abroad = cs.filter((c) => c !== t.nationality); if (abroad.length && !t.passport_expires) key = "pp|" + abroad.join(","); }
      if (key) (need[key] = need[key] || []).push(t);
    }
    // Each line links straight to the fix (his screenshot 15 Dec 22:01): a button per traveler that opens their card on
    // the Travelers tab at the field that's missing.
    const fix = (t, kind) => {
      const travTab = $("[data-tab=travellers]"); if (travTab) travTab.click();
      setTimeout(() => {
        const f = $("#traveller-new");
        if (companionsOn()) editCompanion(t); else { const d = $("#traveller-add"); if (d) { d.open = true; d.scrollIntoView({ block: "start" }); } }
        const field = f && f[kind === "nat" ? "nationality" : "passport_expires"]; if (field) field.focus({ preventScroll: true });
      }, 60);
    };
    const lines = Object.entries(need).map(([k, rows]) => {
      const [kind, list] = k.split("|"), names = andList(list.split(",").map(countryInText)), who = rows.map((t) => t.first_name);
      const what = kind === "nat" ? "nationality" : "passport expiry";
      return [el("span", {}, kind === "nat" ? andList(who) + ": add " + (who.length > 1 ? "nationalities" : "a nationality") + ", so the planner can check the entry rules for " + names + "."
        : andList(who) + ": add " + (who.length > 1 ? "passport expiry dates" : "a passport expiry date") + ". " + names.charAt(0).toUpperCase() + names.slice(1) + " " + (list.includes(",") ? "check" : "checks") + " how long a passport must stay valid."),
        el("span", { class: "docs-fix" }, ...rows.map((t) => el("button", { type: "button", class: "chip fix-chip", "aria-label": "Add " + t.first_name + "'s " + what, onclick: () => fix(t, kind) }, "Add " + t.first_name + "'s " + what + " ›")))];
    });
    box.hidden = !lines.length;
    if (lines.length) box.append(el("h4", {}, "Before you go abroad"), el("ul", {}, ...lines.map((x) => el("li", {}, ...x))), el("p", { class: "muted small" }, "Add these under Travelers, on You. The planner checks the entry rules for each traveler once the dates are set."));
  }

  // ---------- the trip brief ----------
  (function fillCountries() {
    const sel = $("#brief select[name=country]");
    const opts = COUNTRY_CODES.map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
    for (const [c, n] of opts) sel.append(el("option", { value: c }, n));
  })();
  function showDateParts() {
    const m = ($("#brief input[name=date_mode]:checked") || {}).value;
    // An event can have flexible days around it too (D-551; found in the test-trip runs, N5).
    $("#brief-flex").hidden = m !== "flexible" && m !== "event"; $("#brief-event").hidden = m !== "event";
    $("#flex-label").textContent = m === "event" ? "Days either side of the event, if flexible" : "Days either way";
  }
  for (const r of $$("#brief input[name=date_mode]")) r.addEventListener("change", showDateParts);
  function alsoRow(code) {
    const sel = el("select", { name: "also", "aria-label": "Also visiting" }, el("option", { value: "" }, "Choose a country"));
    for (const o of $("#brief select[name=country]").options) if (o.value) sel.append(el("option", { value: o.value }, o.textContent));
    sel.value = code || "";
    const row = el("div", { class: "also-row" }, sel, el("button", { type: "button", class: "link", "aria-label": "Remove this country", onclick: () => { row.remove(); $("#brief-also-add").hidden = false; $("#brief-also-add").focus(); } }, "Remove"));
    $("#brief-also-list").append(row);
    $("#brief-also-add").hidden = $$("#brief-also-list select").length >= 4;
  }
  $("#brief-also-add").addEventListener("click", () => alsoRow(""));
  // Kind of trip (his request, 10 Nov 00:45 ET): round trip, multi-city, one way or open-ended. Guessed from
  // the places until he picks one; one way is never guessed (a single place reads as a round trip).
  let shapeBy = "auto";
  const SHAPE_WORD = { round: "a round trip", multi: "multi-city", oneway: "one way", open: "open-ended" };
  function shapeNow() { const r = $("#brief input[name=shape]:checked"); return r ? r.value : null; }
  function guessShape() {
    const f = $("#brief"), n = f.places.value.split("\n").map((s) => s.trim()).filter(Boolean).length;
    return n >= 2 ? "multi" : n === 1 ? "round" : (f.country.value || f.from.value.trim()) ? null : "open";
  }
  function setShape(v, by) {
    shapeBy = by;
    for (const r of $$("#brief input[name=shape]")) r.checked = r.value === v;
    $("#shape-note").textContent = !v ? "" : by === "auto" ? "Guessed " + SHAPE_WORD[v] + " from your places. Pick another if that's wrong." : "";
  }
  function autoShape() { if (shapeBy === "auto") setShape(guessShape(), "auto"); }
  for (const r of $$("#brief input[name=shape]")) r.addEventListener("change", () => setShape(r.value, "you"));
  for (const s of ["textarea[name=places]", "input[name=from]", "select[name=country]"]) $("#brief " + s).addEventListener("input", autoShape);
  // City suggestions (his phone test, D-554): a built-in list (cities.js), no third-party data. US cities read
  // "Boston, MA"; others "Paris, France". Adding a listed city fills the main country, or adds it under
  // "Also visiting" (up to four) when the trip already has another main country.
  const CITY_CC = new Map();
  (function fillCities() {
    const dl = $("#city-list"); if (!dl) return;
    for (const c of (window.PILOT_CITIES || [])) {
      const label = c.cc === "US" ? c.city + ", " + c.region : c.city + ", " + countryName(c.cc);
      CITY_CC.set(label.toLowerCase(), c.cc);
      dl.append(el("option", { value: label }));
    }
  })();
  function addPlace() {
    const inp = $("#place-add"), v = inp.value.trim(), note = $("#place-add-note");
    if (!v) return;
    const f = $("#brief"), lines = f.places.value.split("\n").map((s) => s.trim()).filter(Boolean);
    if (lines.length >= 12) { note.textContent = "Twelve places is the most a brief holds."; return; }
    if (!lines.some((x) => x.toLowerCase() === v.toLowerCase())) lines.push(v);
    f.places.value = lines.join("\n"); autoShape(); inp.value = ""; note.textContent = "Added " + v + ".";
    const cc = CITY_CC.get(v.toLowerCase());
    if (cc && [...f.country.options].some((o) => o.value === cc)) {
      const also = $$("#brief-also-list select").map((x) => x.value);
      if (!f.country.value) { f.country.value = cc; note.textContent += " Main country set to " + countryName(cc) + "."; }
      else if (f.country.value !== cc && !also.includes(cc)) {
        if (also.length < 4) { alsoRow(cc); note.textContent += " " + countryName(cc) + " added under Also visiting."; }
        else note.textContent += " Four other countries is the most a brief holds, so " + countryName(cc) + " wasn't added.";
      }
    }
    inp.focus();
  }
  $("#place-add-btn").addEventListener("click", addPlace);
  $("#place-add").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addPlace(); } });
  // A plan near home (D-588): the Suitcase becomes the day's tote bag; the rest of the trip page stays as it is.
  function paintKind(p) {
    const local = p && p.kind === "local";
    const tab = $("#tab-suitcase"); if (tab && tab.firstChild && tab.firstChild.nodeType === 3) tab.firstChild.textContent = local ? "Tote bag" : TAB_LABEL.suitcase;
    const t = $("#pack-title"); if (t) t.textContent = local ? "Tote bag" : "Packing";
    const det = $("#trip-detail"); if (det) det.classList.toggle("kind-local", !!local);
  }
  function fillBrief(p, canWrite) {
    const f = $("#brief");
    $("#brief-also-list").replaceChildren(); $("#brief-also-add").hidden = false;
    for (const c of (Array.isArray(p.also) ? p.also : [])) alsoRow(c);
    f.from.value = p.from || ""; f.country.value = p.country || ""; f.places.value = stopsOf(p).map(stopLabel).join("\n");
    for (const r of $$("#brief input[name=date_mode]")) r.checked = r.value === (p.date_mode || "");
    for (const r of $$("#brief input[name=kind]")) r.checked = r.value === (p.kind || "");
    paintKind(p);
    f.flex_days.value = p.flex_days || ""; setShape(p.shape || (p.one_way ? "oneway" : ""), p.shape_by || (p.one_way ? "you" : "auto")); f.event_name.value = (p.event && p.event.name) || ""; f.event_date.value = (p.event && p.event.date) || "";
    for (const r of $$("#brief input[name=purpose]")) r.checked = r.value === (p.purpose || "");
    f.must.value = p.must || ""; f.avoid.value = p.avoid || "";
    const who = $("#brief-who"); who.replaceChildren(el("legend", {}, "Who's going"));
    const going = new Set(Array.isArray(p.who) ? p.who : []);   // a removed traveler's id simply finds no box (fix 5)
    const parts = (p.parts && typeof p.parts === "object") ? p.parts : {};
    for (const t of travelerRows) {
      // Joining for part of the trip (D-551; test-trip run N3): a tick and two dates, shown once the person is going.
      const pt = parts[t.id] || null;
      const box = Object.assign(el("input", { type: "checkbox", name: "who", value: t.id }), { checked: going.has(t.id) });
      const full = [t.first_name, t.last_name].filter(Boolean).join(" ");
      const partBox = Object.assign(el("input", { type: "checkbox", name: "part", value: t.id, "aria-label": full + ": part of the trip only" }), { checked: !!pt });
      const from = Object.assign(el("input", { type: "date", name: "part_from", "aria-label": full + " joins on" }), { value: (pt && pt.from) || "" });
      const to = Object.assign(el("input", { type: "date", name: "part_to", "aria-label": full + " leaves on" }), { value: (pt && pt.to) || "" });
      for (const d of [from, to]) { if (current.date_from) d.min = current.date_from; if (current.date_to) d.max = current.date_to; }
      const dates = el("span", { class: "part-dates" }, "from ", from, " to ", to);
      const partLab = el("label", { class: "part" }, partBox, " part of the trip");
      const row = el("div", { class: "who-row", "data-id": t.id, "data-name": full }, el("label", {}, box, " " + [t.first_name, t.last_name].filter(Boolean).join(" ")), partLab, dates);
      const sync = () => { partLab.hidden = !box.checked; dates.hidden = !box.checked || !partBox.checked; };
      box.addEventListener("change", sync); partBox.addEventListener("change", sync); sync();
      who.append(row);
    }
    if (!travelerRows.length) who.append(el("span", { class: "muted small" }, "Add the people going under Travelers, on You, then tick them here."));
    for (const x of f.elements) x.disabled = !canWrite;
    showDateParts();
  }
  // Part-of-trip dates, checked before saving (review L5): both dates, in order, inside the trip's dates.
  function partsOf() {
    const out = {}, lo = current.date_from || "", hi = current.date_to || "";
    for (const row of $$("#brief-who .who-row")) {
      const id = row.dataset.id, q = (n) => row.querySelector("input[name=" + n + "]"), name = row.dataset.name;
      if (!q("who").checked || !q("part").checked) continue;
      const from = q("part_from").value || null, to = q("part_to").value || null;
      if (!from || !to) throw new Error("Add both dates for " + name + ", or untick 'part of the trip'.");
      if (from > to) throw new Error(name + "'s dates are in the wrong order.");
      if ((lo && from < lo) || (hi && to > hi)) throw new Error(name + "'s dates fall outside the trip's dates.");
      out[id] = { from, to };
    }
    return out;
  }
  $("#brief").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, mode = ($("#brief input[name=date_mode]:checked") || {}).value || null;
    let parts;
    try { parts = partsOf(); } catch (err) { return flash("Not saved: " + err.message, "bad"); }
    // A co-editor sees only their own travelers: keep the owner's entries they can't see (review M3).
    const prev = (briefs[current.id] || {}).payload || {}, shown = new Set(travelerRows.map((x) => x.id));
    const keepUnseen = current.owner !== user.id;
    const who = [...$$("#brief input[name=who]:checked").map((x) => x.value), ...(keepUnseen && Array.isArray(prev.who) ? prev.who.filter((w) => !shown.has(w)) : [])];
    if (keepUnseen && prev.parts && typeof prev.parts === "object") for (const [k, v] of Object.entries(prev.parts)) if (!shown.has(k)) parts[k] = v;
    const payload = {
      v: 1, from: f.from.value.trim() || null, country: f.country.value || null,
      also: [...new Set($$("#brief-also-list select").map((x) => x.value).filter((c) => c && c !== f.country.value))].slice(0, 4),
      stops: f.places.value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 12).map((x) => parseStop(x, f.country.value && !$$("#brief-also-list select").some((y) => y.value) ? f.country.value : null)),
      places: f.places.value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 12).map((x) => parseStop(x).name),
      date_mode: mode,
      flex_days: (mode === "flexible" || mode === "event") && f.flex_days.value ? Math.max(1, Math.min(30, Number(f.flex_days.value))) : null,
      shape: shapeNow(), shape_by: shapeBy,
      kind: ($("#brief input[name=kind]:checked") || {}).value || null,
      one_way: shapeNow() === "oneway" || null,
      parts: Object.keys(parts).length ? parts : null,
      event: mode === "event" && (f.event_name.value.trim() || f.event_date.value) ? { name: f.event_name.value.trim() || null, date: f.event_date.value || null } : null,
      who,
      purpose: ($("#brief input[name=purpose]:checked") || {}).value || null,
      must: f.must.value.trim() || null, avoid: f.avoid.value.trim() || null
    };
    const have = briefs[current.id];
    const r = have
      ? await sb.from("trip_items").update({ payload, updated_at: new Date().toISOString() }).eq("id", have.id)
      : await sb.from("trip_items").insert({ trip_id: current.id, kind: "brief", payload });
    if (r.error) return flash(explain(r.error), "bad");
    flash("Brief saved.", "ok"); paintDocs(payload); paintKind(payload);
    // Each place read back in full, so he sees the state and country it was taken as (15 Dec 23:29).
    f.places.value = payload.stops.map(stopLabel).join("\n");
    await loadTrips();
    paintTicket(); paintStale(); paintSummary();
  });

  // ---------- share with the planner (link (a)) ----------
  async function loadShare() {
    const s = await sb.from("planner_shares").select("id, shared_at, revoked_at").eq("trip_id", current.id).is("revoked_at", null);
    const live = !s.error && (s.data || []).length > 0;
    shareLive = live; paintWork();
    $("#share-state").textContent = live ? "Sent to the planner on " + fmtDate(s.data[0].shared_at.slice(0, 10)) + ". The planner reads it here: nothing to download or email." : "Not sent yet.";
    $("#share-on").hidden = live; $("#share-off").hidden = !live;
    const r = await sb.from("planner_reads").select("how, read_at").eq("trip_id", current.id).order("read_at", { ascending: false });
    const ul = $("#read-log"); ul.replaceChildren();
    for (const x of (r.data || [])) ul.append(el("li", {}, x.read_at.replace("T", " ").slice(0, 16) + " UTC: " + (READ_HOW[x.how] || x.how)));
    if (!(r.data || []).length) ul.append(el("li", { class: "empty" }, live ? "Not read yet." : "Nothing read yet."));
  }
  // The planner reads a shared trip in the store (D-553): sending is the share, with no file to download or email.
  const READ_HOW = { store: "read by the planner", export: "file made for the planner", checks: "questions read by the planner" };
  // Before sending, say what's missing (his phone test, D-554): no brief, no one ticked, no preferences.
  function sendGaps() {
    const bp = (briefs[current.id] || {}).payload;
    const gaps = [];
    if (!bp) gaps.push("the trip brief isn't saved");
    else {
      if (!Array.isArray(bp.who) || !bp.who.length) gaps.push("no one is ticked as going");
      if (!(bp.places || []).length && !bp.country) gaps.push("the brief names no place or country");
    }
    if (!ready.prefSections.size) gaps.push("you have no preferences saved");
    return gaps;
  }
  $("#share-on").addEventListener("click", async () => {
    const gaps = shareLive ? [] : sendGaps();
    if (gaps.length && !(await confirmBox("Before you send: " + gaps.join("; ") + ". The planner can still start, but the plan will be more general. Send anyway?", false, "Send anyway"))) return;
    if (!shareLive) {   // never record a second live share (review L7)
      const { error } = await sb.from("planner_shares").insert({ trip_id: current.id });
      if (error) return flash(explain(error), "bad");
    }
    flash("Sent. The planner reads it here, and you'll see the team at work above.", "ok");
    loadShare();
  });
  $("#share-off").addEventListener("click", async () => {
    const { error } = await sb.from("planner_shares").update({ revoked_at: new Date().toISOString() }).eq("trip_id", current.id).is("revoked_at", null);
    error ? flash(explain(error), "bad") : loadShare();
  });
  $("#trip-delete").addEventListener("click", async () => {
    if (!(await confirmBox("Delete “" + current.title + "” and everything on it? This can't be undone.", true))) return;
    const gone = current.id, { error } = await sb.from("trips").delete().eq("id", gone);
    if (error) return flash(explain(error), "bad");
    dropOffline([gone]);   // its copy on this device goes too (review 26 Dec)
    $("#trip-back").click(); flash("Trip deleted.", "ok");
  });

  // ---------- your data ----------
  async function exportMine() {
    const { data, error } = await sb.rpc("pilot_export_my_data");
    if (error) return flash(explain(error), "bad");
    // The sign-in record lives in Supabase's sign-in service, not the pilot's tables: add it from the session.
    const s = user ? { email: user.email || null, user_metadata: user.user_metadata || {},
      identities: (user.identities || []).map((i) => ({ provider: i.provider, identity_data: i.identity_data || {}, created_at: i.created_at || null })) } : null;
    download("my-pilot-data.json", Object.assign({}, data, { sign_in: s }));
  }
  async function deleteMine() {
    if (!(await confirmBox("Delete all your data from the pilot? This can't be undone.", true))) return;
    // Companions' photos first (store v0.2.5): the files sit in the private bucket, outside the tables the delete clears.
    if (sb.storage && user) {
      const ls = await sb.storage.from("companions").list(user.id);
      const paths = ((ls && ls.data) || []).map((o) => user.id + "/" + o.name);
      if (paths.length) { const rm = await sb.storage.from("companions").remove(paths); if (rm.error) return flash("Your photos couldn't be removed, so nothing was deleted: " + explain(rm.error), "bad"); }
    }
    const { error } = await sb.rpc("pilot_delete_my_data");
    if (error) return flash(explain(error), "bad");
    store(PENDING); clearOffline();
    await sb.auth.signOut();
    flash("Your data is deleted. To close your sign-in account too, ask " + (CFG.OPERATOR_NAME || "the operator") + ".", "ok");
  }
  $("#export-btn").addEventListener("click", exportMine);
  $("#delete-btn").addEventListener("click", deleteMine);
  $("#nc-export").addEventListener("click", exportMine);
  $("#nc-delete").addEventListener("click", deleteMine);
  $("#signout-btn").addEventListener("click", () => { signOutHere(); });
  // Sign out from the header (his phone, 10 Nov): then reload, which also picks up a new release without a hard reload.
  $("#head-signout").addEventListener("click", async () => { await signOutHere(); location.reload(); });
  $("#nc-signout").addEventListener("click", () => { signOutHere(); });

  // ---------- start ----------
  // A Google sign-in that failed comes back with an error; an account not on the list comes back as signup_disabled.
  const q = new URLSearchParams(location.search + "&" + location.hash.replace(/^#/, ""));
  const linkError = q.get("error_description") || q.get("error");
  let sawSession = false;
  if (linkError) {
    store(PENDING);
    const notListed = q.get("error_code") === "signup_disabled" || /signups? not allowed/i.test(linkError);
    flash(notListed
      ? "That Google account's email isn't on the pilot's list. Sign in with the Google account for the email you gave " + (CFG.OPERATOR_NAME || "the operator") + ", or ask to be added."
      : "Sign-in with Google didn't finish (" + linkError.replace(/\+/g, " ") + "). Please try again.", "bad");
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
  }
  // Every event goes through onSession, which renders once per user. Token refreshes are skipped.
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === "TOKEN_REFRESHED") return;
    if (session) sawSession = true;
    setTimeout(() => onSession(session), 0);
  });
  setTimeout(() => {
    if (!sawSession && q.get("code") && !linkError) flash("Sign-in with Google couldn't finish here. Please start again from this page, in this browser.", "bad");
  }, 3000);
})();
