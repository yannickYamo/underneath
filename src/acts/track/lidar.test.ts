/* Checks for the lidar model, against values worked by hand. Run: npx tsx src/acts/track/lidar.test.ts */
import assert from 'node:assert/strict';
import { K95, AZ, AZC, BUDGET, BUS, C_LIGHT, D_MAX, DEG, EL_BOT, EL_TOP, LidarTrack, MIN_ROWS, blocked, matchedRows, pointsPerSecond, roiOf, rowsOn, shotsFor, spanAt, uniformRes } from './lidar';

let n = 0;
const near = (a: number, b: number, tol: number, msg: string) => { assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`); n++; };

// 1. Uniform resolution: f·(Φ/Δθ)·(Θ/Δθ) = N with Φ = 60°, Θ = 30°. At 10 Hz: √(π/3·π/6 / 60000) rad = 0.1731°.
near(uniformRes(10) / DEG, Math.sqrt(((Math.PI / 3) * (Math.PI / 6)) / 60000) / DEG, 1e-12, 'uniform resolution at 10 Hz');
near(uniformRes(10) / DEG, 0.1731, 5e-4, 'uniform resolution at 10 Hz, by hand');
near(uniformRes(100) / DEG, 0.5474, 5e-4, 'uniform resolution at 100 Hz, by hand');
// and the budget it implies is exactly N
for (const f of [10, 25, 50, 100]) near(pointsPerSecond(f, uniformRes(f), null, 0.1 * DEG), BUDGET, 1e-6 * BUDGET, `budget met at ${f} Hz`);

// 2. Rows on a person: count the lattice EL_TOP + kΔθ inside [atan((h−H)/d), atan(h/d)] directly.
const count = (d: number, h: number, res: number) => { let c = 0; for (let k = 0; EL_TOP + k * res <= EL_BOT; k++) { const e = EL_TOP + k * res; if (e >= Math.atan2(h - 1.7, d) - 1e-12 && e <= Math.atan2(h, d) + 1e-12) c++; } return c; };
for (const d of [20, 40, 54, 60, 80]) for (const res of [0.1 * DEG, 0.387 * DEG, 0.5474 * DEG]) {
  const p: [number, number] = [d * Math.cos(AZC), d * Math.sin(AZC)];
  assert.equal(rowsOn(p, 6, () => res).length, count(d, 6, res), `rows at ${d} m, ${res / DEG}°`); n++;
}
// the far edge: at 0.5474° rows land about every 1.7/(dΔθ); three rows need d ≲ 1.7/(3·0.00955) ≈ 59 m
const at = (d: number) => rowsOn([d * Math.cos(AZC), d * Math.sin(AZC)], 6, () => uniformRes(100)).length;
assert.ok(at(45) >= MIN_ROWS && at(75) < MIN_ROWS, `100 Hz sees at 45 m (${at(45)}) and loses at 75 m (${at(75)})`); n++;
// outside the field of view nothing lands
assert.equal(rowsOn([30 * Math.cos(AZC + AZ + 0.05), 30 * Math.sin(AZC + AZ + 0.05)], 6, () => 0.1 * DEG).length, 0); n++;

// 3. The bus: a ray to a point behind it, low, is blocked; the same ray from a 30 m pole clears the roof.
const behind: [number, number] = [60, 60 * ((BUS.y0 + BUS.y1) / 2) / ((BUS.x0 + BUS.x1) / 2)];
assert.equal(blocked(behind[0], behind[1], 0.5, 6), true, 'low ray behind the bus is blocked'); n++;
assert.equal(blocked(behind[0], behind[1], 1.7, 30), false, 'a 30 m pole looks over the bus'); n++;
// by hand: the ray clears the roof iff h − (h − z)·d_b/d > h_bus, d_b the distance to the bus's far edge along the ray
{ const h = 9, z = 1.7, d = Math.hypot(...behind); const db = d * (BUS.x1 / behind[0]); const clear = h - (h - z) * (db / d) > BUS.h;
  assert.equal(!blocked(behind[0], behind[1], z, h), clear, 'clearance formula at the far edge'); n++; }
// a point in front of the bus is never blocked
assert.equal(blocked(20, 15, 0.2, 6), false); n++;

// 4. The window and the budget: aiming takes points from the rest, never more than N in total.
const T = new LidarTrack(); T.f = 100; T.steer = true; T.bus = false;
for (let i = 0; i < 400; i++) T.step();
const roi = T.roi();
assert.ok(roi, 'a window exists once the filter runs'); n++;
const rb = T.baseRes(roi);
near(pointsPerSecond(T.f, rb, roi, 0.1 * DEG), BUDGET, 1e-6 * BUDGET, 'window + rest spend exactly the budget');
assert.ok(roi!.el1 - roi!.el0 <= 4 * DEG + 1e-12 && roi!.az1 - roi!.az0 <= 4 * DEG + 1e-12, 'window capped at 4°'); n++;
// the window contains the estimate's direction
const az = Math.atan2(T.est![1], T.est![0]); assert.ok(az >= roi!.az0 && az <= roi!.az1); n++;
void roiOf;

// 5. The filter: aimed at 100 Hz the far walker stays seen and tracked to well under a metre
const A = new LidarTrack(); A.f = 100; A.bus = false; A.steer = true;
let seenFar = 0, far = 0;
for (let i = 0; i < 6000; i++) { A.step(); const d = Math.hypot(...A.truth); if (d > 70) { far++; if (A.seen >= MIN_ROWS) seenFar++; } }
assert.ok(far > 100 && seenFar / far > 0.9, `aimed: seen ${seenFar}/${far} beyond 70 m`); n++;
assert.ok(A.rms() < 0.5, `aimed: rms ${A.rms()}`); n++;
// uniform at 100 Hz loses the walker beyond 70 m
const U = new LidarTrack(); U.f = 100; U.bus = false; U.steer = false;
let su = 0, fu = 0;
for (let i = 0; i < 6000; i++) { U.step(); const d = Math.hypot(...U.truth); if (d > 70) { fu++; if (U.seen >= MIN_ROWS) su++; } }
// between 59 m and 89 m a person spans 2–3 row gaps, so uniform sees them only when the lattice falls well
assert.ok(fu > 100 && su / fu < 0.3 && seenFar / far - su / fu > 0.6, `uniform: seen ${su}/${fu} beyond 70 m`); n++;
// guaranteed: L/Δθ ≥ 3 always holds three rows; L/Δθ < 2 never does (L the angle the person spans)
for (let d = 10; d <= 92; d += 0.5) {
  const L = Math.atan2(6, d) - Math.atan2(6 - 1.7, d), r = uniformRes(100), k = at(d);
  if (L / r >= 3) { assert.ok(k >= 3, `sure at ${d} m`); n++; }
  if (L / r < 2) { assert.ok(k < 3, `never at ${d} m`); n++; }
}

// 6. Depth and the budget: waiting for an echo from 250 m allows c/(2·250) = 599,585 shots a second, the 600k budget to 0.1%.
near(shotsFor(D_MAX), C_LIGHT / 500, 1e-6, 'shots a second for 250 m');
near(shotsFor(D_MAX) / BUDGET, 1, 1e-3, 'the budget is the echo wait');
// an echo from 150 m takes 2·150/c = 1.0007 µs
near((2 * 150) / C_LIGHT, 1.0007e-6, 1e-10, 'time of flight at 150 m');

// 7. The distance-matched pattern: no more rows than the even scan, and the same count on a person everywhere.
for (const f of [10, 25, 50, 100]) for (const h of [3.5, 6, 12]) {
  const { rows, k, n: nFar } = matchedRows(f, h), R = (EL_BOT - EL_TOP) / uniformRes(f);
  assert.ok(rows.length <= R + 1, `matched uses ${rows.length} rows of ${R} at ${f} Hz, ${h} m`); n++;
  assert.ok(rows.every((e, i) => i === 0 || e > rows[i - 1]) && rows[0] === EL_TOP && rows[rows.length - 1] <= EL_BOT); n++;
  // by hand, small angles: L(θ) ≈ θ·H/h, so ∫dθ/L ≈ (h/H)·ln(32/2) and k ≈ R·H/(h·ln 16), within 15%
  near(k / ((R * 1.7) / (h * Math.log(16))), 1, 0.15, `k at ${f} Hz, ${h} m`);
  // a person's feet anywhere in view: the rows on them number k, to within one
  for (let d = h / Math.tan(EL_BOT) + 0.5; d <= 92; d += 1.5) {
    const c = rowsOn([d * Math.cos(AZC), d * Math.sin(AZC)], h, () => 1, rows).length;
    // far from the pole the count is the same at every distance: nFar, to within one row
    if (Math.atan2(h - 1.7, d) < EL_TOP) { assert.ok(c <= nFar + 1.01 + 0.04 * nFar); n++; } // the head is above the top row: fewer land
    else if (d >= 5 * h) { assert.ok(Math.abs(c - nFar) <= 1.01 + 0.04 * nFar, `${c} rows vs n=${nFar.toFixed(2)} at ${d} m, ${f} Hz, ${h} m`); n++; }
    else { assert.ok(c >= k - 1.01, `near: ${c} rows vs k=${k.toFixed(2)} at ${d} m`); n++; }
  }
}
// at 100 Hz on a 6 m pole the even scan loses a walker at 75 m; the matched one still holds five rows there
{ const { rows, k } = matchedRows(100, 6); const c = rowsOn([75 * Math.cos(AZC), 75 * Math.sin(AZC)], 6, () => 1, rows).length;
  assert.ok(at(75) < MIN_ROWS && c >= 4 && k > 4.5 && k < 6, `matched holds ${c} rows at 75 m (k=${k})`); n++; }
near(spanAt(Math.atan2(6, 50), 6), Math.atan2(6, 50) - Math.atan2(4.3, 50), 1e-12, 'span of a person at 50 m');
// the tracker with the matched pattern keeps the far walker seen without aiming
{ const Mt = new LidarTrack(); Mt.f = 100; Mt.bus = false; Mt.matched = true; let s = 0, m = 0;
  for (let i = 0; i < 6000; i++) { Mt.step(); if (Math.hypot(...Mt.truth) > 70) { m++; if (Mt.seen >= MIN_ROWS) s++; } }
  assert.ok(m > 100 && s / m > 0.98, `matched: seen ${s}/${m} beyond 70 m`); n++; }

// 7. The ID. The gate's tail: a χ² variable with 2 degrees of freedom exceeds g with chance e^(−g/2), so K95² = −2 ln 0.05.
near(K95 * K95, -2 * Math.log(0.05), 1e-12, 'gate g = −2 ln 0.05'); near(Math.exp(-(K95 * K95) / 2), 0.05, 1e-12, 'gate tail is 5%');
{ // a walker on the usual path with rows matched to distance keeps ID 1 through every pass behind the bus
  const s = new LidarTrack(); s.bus = true; s.matched = true;
  for (let i = 0; i < 300; i++) s.step(); s.renumber();
  let backs = 0, prev = s.back; for (let i = 0; i < 9000; i++) { s.step(); if (s.back !== prev) { backs++; prev = s.back; } }
  assert.ok(backs >= 2 && s.id === 1, `matched rows: ${backs} returns, ID ${s.id}`); n++;
}
{ // with even rows at 100 Hz the far walker slips between the rows, the ring outgrows the street, and the ID is lost
  const s = new LidarTrack(); s.bus = true;
  for (let i = 0; i < 300; i++) s.step(); s.renumber();
  for (let i = 0; i < 9000; i++) s.step();
  assert.ok(s.id > 1, `even rows lose the far walker: ID ${s.id}`); n++;
}
// a walker who walks through, or turns back, behind the bus is matched by the guess that fits, and keeps the ID;
// with only the carried-on guess, the same return would land far outside the gate
for (const [back, want] of [[36, 2], [-1, 0]] as const) {
  const s = new LidarTrack(); s.bus = true; s.matched = true; s.truth = [36, 40.6]; s.dragging = true; s.target = [80, 40.6];
  for (let i = 0; i < 300; i++) s.step(); s.renumber();
  let k = 0; while (s.seen >= MIN_ROWS && k < 2000) { s.step(); k++; }
  for (let i = 0; i < 40; i++) s.step();
  if (back > 0) s.target = [back, 40.6];
  for (let i = 0; i < 1500 && !(s.back && s.back.gap > 0); i++) s.step();
  for (let i = 0; i < 300; i++) s.step();
  assert.ok(s.back && s.back.kept && (want === 0 ? s.back.guess === 0 : s.back.guess !== 0) && s.id === 1, `${back > 0 ? 'turned back' : 'walked through'}: ${JSON.stringify(s.back)}, ID ${s.id}`); n++;
}
console.log(`${n} checks passed`);
