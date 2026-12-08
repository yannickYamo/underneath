/* The isometric projection shared by the engine and the acts. World axes: x to the lower right,
   y to the lower left, z up. One world unit = U svg units. */
export const U = 40;
export const C30 = Math.cos(Math.PI / 6);
export type P3 = [number, number, number];

export function proj(x: number, y: number, z = 0): [number, number] {
  return [(x - y) * C30 * U, (x + y) * 0.5 * U - z * U];
}

/** Pointer → world point on the plane z (default 0). */
export function toWorld(svg: SVGSVGElement, clientX: number, clientY: number, z = 0): [number, number] {
  const m = svg.getScreenCTM();
  if (!m) return [0, 0];
  const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
  const X = p.x / (C30 * U), Y = (p.y + z * U) / (0.5 * U); // X = x - y, Y = x + y
  return [(X + Y) / 2, (Y - X) / 2];
}
