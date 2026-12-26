/* Zeta Arc Edge -> LEATR live session.
   Every solve and every view change sends one small event to the same Apps Script feed the Shell 64 calculator uses
   (action `shell64event`, op `riemann`), so it lands in the live session data with the calculator's events.
   Numbers and view names only. Nothing typed as text, no identity: a random id that lasts for this tab only.
   Throttled to one post every 2 s per tab; also echoed on BroadcastChannel('leatr-shell64') for an open Autumn tab. */
(function () {
  "use strict";
  var GAS = "https://script.google.com/macros/s/AKfycbyzkQxLR5miUXP6oDw-1AR1GIjgpzlw9iLw0gO_ZTeLfL849LWbNX7WVz_kf7yLWBKA_w/exec";
  var VIEWS = { strip: 1, stairs: 2, arc: 3, off: 4, count: 5, nth: 6, zeros: 7, arcedge: 8 };
  var KEYS = ["x", "n", "t0", "t1", "found", "zeros", "beta", "d", "L", "turns", "ms"];
  var sid, queue = [], timer = 0, last = 0, total = 0, bc = null;
  try { sid = sessionStorage.getItem("s64_sid"); } catch (e) {}
  if (!sid) { sid = "s64_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); try { sessionStorage.setItem("s64_sid", sid); } catch (e) {} }
  try { bc = typeof BroadcastChannel === "function" ? new BroadcastChannel("leatr-shell64") : null; } catch (e) {}

  function flush(beacon) {
    timer = 0; if (!queue.length) return; last = Date.now();
    var batch = queue.splice(0, queue.length);
    var body = JSON.stringify({ action: "shell64event", sid: sid, n: batch.length, total: total, events: batch.slice(-20) });
    if (beacon && navigator.sendBeacon) { try { if (navigator.sendBeacon(GAS, new Blob([body], { type: "text/plain" }))) return; } catch (e) {} }
    try { fetch(GAS, { method: "POST", headers: { "Content-Type": "text/plain" }, body: body, keepalive: true, mode: "no-cors" }).catch(function () {}); } catch (e) {}
  }
  function track(view, stats) {
    var st = { view: VIEWS[view] || 0 };
    KEYS.forEach(function (k) { var v = stats && stats[k]; if (typeof v === "number" && isFinite(v)) st[k] = v; });
    var ev = { op: "riemann", mode: "weight", ts: Date.now(), stats: st };
    total++; queue.push(ev); if (queue.length > 100) queue.splice(0, queue.length - 100);
    if (bc) { try { bc.postMessage({ type: "shell64calc", sid: sid, total: total, ev: ev }); } catch (e) {} }
    if (!timer) timer = setTimeout(function () { flush(false); }, Math.max(0, 2000 - (Date.now() - last)));
  }
  addEventListener("pagehide", function () { if (timer) { clearTimeout(timer); flush(true); } });
  window.ZetaBeacon = { track: track, sid: sid };
})();
