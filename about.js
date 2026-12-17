// The About page swipes like the app's pages (his ask 16 Dec 21:33: "swipe in and out of the about page"). It slides in
// from the right when it opens; a swipe to the right follows the finger and, past a quarter of the width or with a quick
// flick, slides the page away and goes back to the app (to You when it came from there). Reduced motion: no slide.
(function () {
  const page = document.querySelector(".ab"); if (!page) return;
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const set = (x, ms) => { page.style.transition = ms ? "transform " + ms + "ms cubic-bezier(.2,.8,.2,1)" : "none"; page.style.transform = x ? "translate3d(" + x + "px,0,0)" : ""; };
  if (!reduce) { set(window.innerWidth * 0.35, 0); requestAnimationFrame(() => requestAnimationFrame(() => set(0, 260))); }
  const leave = () => {
    try { if (!sessionStorage.getItem("ts.returnTab")) sessionStorage.setItem("ts.returnTab", "profile"); } catch (e) { /* no storage */ }
    let same = false; try { same = document.referrer && new URL(document.referrer).origin === location.origin; } catch (e) { /* none */ }
    if (same && history.length > 1) history.back(); else location.href = "index.html";
  };
  let g = null;
  page.addEventListener("touchstart", (e) => { g = e.touches.length === 1 ? { x0: e.touches[0].clientX, y0: e.touches[0].clientY, lock: null, dx: 0, v: 0, tl: performance.now(), xl: e.touches[0].clientX } : null; }, { passive: true });
  page.addEventListener("touchmove", (e) => {
    if (!g) return; const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    if (!g.lock) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; g.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y"; }
    if (g.lock !== "x") return;
    const now = performance.now(); g.v = (t.clientX - g.xl) / Math.max(1, now - g.tl); g.tl = now; g.xl = t.clientX;
    g.dx = dx > 0 ? dx : dx * 0.25; if (!reduce) set(g.dx, 0);
  }, { passive: true });
  const end = () => {
    if (!g) return; const s = g; g = null; if (s.lock !== "x") return;
    const W = page.clientWidth || 360, go = s.dx > 0 && (s.dx > W * 0.25 || (s.v > 0.45 && s.dx > 30));
    if (!go) { set(0, reduce ? 0 : 220); return; }
    if (reduce) { leave(); return; }
    set(W, 180); setTimeout(leave, 170);
  };
  page.addEventListener("touchend", end, { passive: true });
  page.addEventListener("touchcancel", () => { if (g) { set(0, 220); g = null; } }, { passive: true });
  window.addEventListener("pageshow", (e) => { if (e.persisted) set(0, 0); });
})();
