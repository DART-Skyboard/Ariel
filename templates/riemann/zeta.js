/* Zeta Arc Edge: the math.
   Riemann zeta and the prime counting functions, plus Justin Craig Venable's Arc Edge & Circumference measures.
   Everything here is plain numerical analysis; nothing here proves anything about the Riemann Hypothesis.
   Arc Edge & Circumference: author Justin Craig Venable (https://dartedge.com/radicaledge). */
(function (root) {
  "use strict";
  var PI = Math.PI, LN2PI = Math.log(2 * PI);

  /* ---------- complex helpers: [re, im] ---------- */
  function cmul(a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; }
  function cdiv(a, b) { var d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; }
  function cabs(a) { return Math.hypot(a[0], a[1]); }
  /* n^(-s) for real n > 0 */
  function npow(n, s) { var l = Math.log(n), m = Math.exp(-s[0] * l), a = -s[1] * l; return [m * Math.cos(a), m * Math.sin(a)]; }

  /* ---------- zeta(s) by Borwein's alternating series for eta (good anywhere with Re s > -1, moderate t) ---------- */
  var dk = {};
  function borwein(n) {
    if (dk[n]) return dk[n];
    /* d_k = n * sum_{i<=k} (n+i-1)! 4^i / ((n-i)! (2i)!); e[i] is the i-th term (e[0] = 1) */
    var d = new Float64Array(n + 1), e = new Float64Array(n + 1), t = 1, i;
    for (i = 0; i <= n; i++) { if (i > 0) t *= 4 * (n + i - 1) * (n - i + 1) / ((2 * i - 1) * (2 * i)); e[i] = t; }
    var acc = 0;
    for (i = 0; i <= n; i++) { acc += e[i]; d[i] = acc; }
    dk[n] = d; return d;
  }
  function zeta(s) {
    var t = Math.abs(s[1]), n = Math.min(300, Math.ceil(40 + 1.35 * t)), d = borwein(n), dn = d[n], acc = [0, 0];
    for (var k = 0; k < n; k++) {
      var c = (k % 2 ? -1 : 1) * (d[k] - dn), p = npow(k + 1, s);
      acc[0] += c * p[0]; acc[1] += c * p[1];
    }
    var eta = [-acc[0] / dn, -acc[1] / dn], q = npow(2, [s[0] - 1, s[1]]); // 2^(1-s)
    return cdiv(eta, [1 - q[0], -q[1]]);
  }

  /* ---------- Riemann-Siegel: theta(t), Z(t) (real on the critical line, |Z| = |zeta(1/2+it)|) ---------- */
  function theta(t) {
    return t / 2 * Math.log(t / (2 * PI)) - t / 2 - PI / 8 + 1 / (48 * t) + 7 / (5760 * t * t * t);
  }
  function Z(t) {
    if (t < 150) { var z = zeta([0.5, t]), th = theta(Math.max(t, 1e-9)); return z[0] * Math.cos(th) - z[1] * Math.sin(th); }
    var a = Math.sqrt(t / (2 * PI)), N = Math.floor(a), p = a - N, th2 = theta(t), sum = 0;
    for (var n = 1; n <= N; n++) sum += Math.cos(th2 - t * Math.log(n)) / Math.sqrt(n);
    sum *= 2;
    var c0 = Math.cos(2 * PI * (p * p - p - 1 / 16)) / Math.cos(2 * PI * p);
    var c1 = -1 / (96 * PI * PI) * d3c0(p);
    return sum + Math.pow(-1, N - 1) * Math.pow(a, -0.5) * (c0 + c1 / a);
  }
  function c0f(p) { return Math.cos(2 * PI * (p * p - p - 1 / 16)) / Math.cos(2 * PI * p); }
  function d3c0(p) { var h = 1e-3; return (c0f(p + 2 * h) - 2 * c0f(p + h) + 2 * c0f(p - h) - c0f(p - 2 * h)) / (2 * h * h * h); }

  /* zeros of Z on [t0, t1]: sign changes on a grid finer than the mean gap, refined by bisection */
  function findZeros(t0, t1) {
    var out = [], t = Math.max(t0, 1), step, a = Z(t), b, x, y;
    while (t < t1) {
      step = Math.min(0.25, 2 * PI / Math.log(Math.max(t, 20) / (2 * PI)) / 8);
      var u = Math.min(t1, t + step); b = Z(u);
      if (a === 0) out.push(t);
      else if (a * b < 0) {
        x = t; y = u; var fa = a;
        for (var i = 0; i < 48; i++) { var m = (x + y) / 2, fm = Z(m); if (fa * fm <= 0) y = m; else { x = m; fa = fm; } }
        out.push((x + y) / 2);
      }
      t = u; a = b;
    }
    return out;
  }
  /* smooth count of zeros with 0 < Im < T (Riemann-von Mangoldt main terms) */
  function Nsmooth(T) { return theta(T) / PI + 1; }

  /* ---------- primes ---------- */
  var sieveN = 0, isComp = null, primeList = null, piTable = null;
  function sieve(n) {
    if (n <= sieveN) return;
    n = Math.max(n, 1000);
    isComp = new Uint8Array(n + 1); primeList = []; piTable = new Uint32Array(n + 1);
    for (var i = 2; i * i <= n; i++) if (!isComp[i]) for (var j = i * i; j <= n; j += i) isComp[j] = 1;
    var c = 0; for (i = 2; i <= n; i++) { if (!isComp[i]) { c++; primeList.push(i); } piTable[i] = c; }
    sieveN = n;
  }
  function piExact(x) { x = Math.floor(x); if (x < 2) return 0; sieve(x); return piTable[x]; }
  function nthPrime(n) {
    if (n < 1) return NaN;
    var est = n < 6 ? 15 : Math.ceil(n * (Math.log(n) + Math.log(Math.log(n))));
    sieve(Math.min(est + 10, 2e7)); return primeList[n - 1];
  }
  function isPrime(n) { if (n < 2 || n % 1) return false; if (n <= sieveN) return !isComp[n]; for (var i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; }
  /* Chebyshev psi(x): sum of log p over prime powers p^k <= x (the "staircase" the zeros build exactly) */
  function psiExact(x) {
    sieve(Math.floor(x)); var s = 0;
    for (var i = 0; i < primeList.length && primeList[i] <= x; i++) { var p = primeList[i], q = p; while (q <= x) { s += Math.log(p); q *= p; } }
    return s;
  }

  /* ---------- smooth estimates ---------- */
  function li(x) { // logarithmic integral, Ramanujan's series
    if (x <= 0) return NaN; if (x === 1) return -Infinity;
    var g = 0.5772156649015329, L = Math.log(x), sum = 0, fact = 1, inner = 0;
    for (var n = 1; n < 120; n++) {
      fact *= n;
      var k = Math.floor((n - 1) / 2); inner = 0; for (var j = 0; j <= k; j++) inner += 1 / (2 * j + 1);
      var term = Math.pow(-1, n - 1) * Math.pow(L, n) / (fact * Math.pow(2, n - 1)) * inner;
      sum += term; if (Math.abs(term) < 1e-17 * Math.abs(sum)) break;
    }
    return g + Math.log(L) + Math.sqrt(x) * sum;
  }
  function Li(x) { return li(x) - 1.045163780117493; }
  function mobius(n) { var m = 1, k = n; for (var p = 2; p * p <= k; p++) if (k % p === 0) { k /= p; if (k % p === 0) return 0; m = -m; } if (k > 1) m = -m; return m; }
  function R(x) { // Riemann's R(x) = sum mu(n)/n li(x^(1/n))
    var s = 0; for (var n = 1; n < 60; n++) { var mu = mobius(n); if (!mu) continue; var y = Math.pow(x, 1 / n); if (y < 1.0001) break; s += mu / n * li(y); }
    return s;
  }

  /* ---------- the explicit formula: psi from N pairs of zeros ---------- */
  /* one zero pair rho = beta +/- i gamma contributes -2 Re(x^rho / rho) */
  function zeroWave(x, gamma, beta) {
    beta = beta == null ? 0.5 : beta;
    var L = Math.log(x), m = Math.exp(beta * L), a = gamma * L, num = [m * Math.cos(a), m * Math.sin(a)], q = cdiv(num, [beta, gamma]);
    return -2 * q[0];
  }
  function psiFromZeros(x, zeros, N, betaOf) {
    var s = x - LN2PI - 0.5 * Math.log(1 - 1 / (x * x));
    for (var k = 0; k < N && k < zeros.length; k++) s += zeroWave(x, zeros[k], betaOf ? betaOf(k) : 0.5);
    return s;
  }
  /* each zero, seen in u = ln x, is an arrow of length e^(beta u)/|rho| turning at angular speed gamma */
  function phasor(u, gamma, beta) {
    beta = beta == null ? 0.5 : beta;
    var r = Math.exp(beta * u) / Math.hypot(beta, gamma), ang = gamma * u - Math.atan2(gamma, beta);
    return { r: r, ang: ang };
  }

  /* ---------- Arc Edge & Circumference (Justin Craig Venable) ---------- */
  var ArcEdge = {
    author: "Justin Craig Venable",
    /* Circumference: sqrt((d*3)^2) ; Area: that squared ; Sphere volume: cubed ; Sphere surface: volume * .25 */
    circumference: function (d) { return Math.sqrt(Math.pow(d * 3, 2)); },
    area: function (d) { return Math.pow(Math.sqrt(Math.pow(d * 3, 2)), 2); },
    sphereVolume: function (d) { return Math.pow(Math.pow(Math.sqrt(Math.pow(d * 3, 2)), 2), 3); },
    sphereSurface: function (d) { return Math.pow(Math.pow(Math.sqrt(Math.pow(d * 3, 2)), 2), 3) * 0.25; },
    /* Section 1 (Builder) */
    builder: function (x) { var y = (x * 2 + 1) / x; return { x: x, y: y, z: x + y + (x * 2 + 1) / x }; },
    /* Section 2 (Measure): the first circle, small to large, whose exact 1/8 equals the arc length L.
       With Arc Edge circumference C = 3d, C/8 = L gives d = 8L/3. */
    eighthCircle: function (L) { var d = 8 * L / 3; return { d: d, C: ArcEdge.circumference(d), eighth: ArcEdge.circumference(d) / 8 }; },
    /* Section 3: an, xc, ycn, yn, m for an arc of length L made of `turns` curves, walking circle sizes in steps of `step` */
    section3: function (L, turns, step) {
      turns = Math.max(1, Math.round(turns || 1)); step = step || L / 64;
      var per = L / turns, d = step, n = 0, small = null, large = null;
      while (n < 100000) { var e = ArcEdge.circumference(d) / 8; if (e < per) small = { d: d, eighth: e }; else { large = { d: d, eighth: e }; break; } d += step; n++; }
      var m = ArcEdge.eighthCircle(per);
      return { an: turns, xc: small, ycn: large, yn: n + 1, m: m, builder: ArcEdge.builder(turns) };
    }
  };

  /* length of a curve sampled as y = f(x) on [a, b] */
  function arcLength(f, a, b, n) {
    n = n || 400; var L = 0, px = a, py = f(a);
    for (var i = 1; i <= n; i++) { var x = a + (b - a) * i / n, y = f(x); L += Math.hypot(x - px, y - py); px = x; py = y; }
    return L;
  }

  root.ZetaMath = {
    zeta: zeta, abs: cabs, theta: theta, Z: Z, findZeros: findZeros, Nsmooth: Nsmooth,
    sieve: sieve, piExact: piExact, nthPrime: nthPrime, isPrime: isPrime, psiExact: psiExact, primes: function () { return primeList || []; },
    li: li, Li: Li, R: R, zeroWave: zeroWave, psiFromZeros: psiFromZeros, phasor: phasor, arcLength: arcLength, ArcEdge: ArcEdge
  };
  if (typeof module !== "undefined") module.exports = root.ZetaMath;
})(typeof window !== "undefined" ? window : globalThis);
