export function parseBody(ab) {
  const l = new DataView(ab).getUint32(0, true), base = 4 + l;
  return JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, l))).map((m) => ({
    name: m.name, n: m.n,
    pos: new Int16Array(ab, base + m.p, m.n * 3), nor: new Int8Array(ab, base + m.nn, m.n * 4), uv: new Uint16Array(ab, base + m.uv, m.n * 2),
    si: new Uint8Array(ab, base + m.si, m.n * 4), sw: new Uint8Array(ab, base + m.sw, m.n * 4), idx: new Uint16Array(ab, base + m.i, m.ni),
  }));
}
export const SCALE = 1 / 16000;
