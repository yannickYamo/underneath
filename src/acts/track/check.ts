/** Plain assertions for the maths tests (run with npx tsx), no dependencies. */
export const assert: { ok: (v: unknown, msg?: string) => void } = {
  ok(v, msg = 'assertion failed') { if (!v) throw new Error(msg); },
};
