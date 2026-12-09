export function u16le(n: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n & 0xffff, true);
  return b;
}

export function f32le(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setFloat32(0, n, true);
  return b;
}

export function readF32(buf: ArrayBuffer | Uint8Array, offset = 0): number {
  const view =
    buf instanceof Uint8Array
      ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
      : new DataView(buf);
  return view.getFloat32(offset, true);
}

export function readU16(buf: Uint8Array, offset = 0): number {
  return new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint16(offset, true);
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function encodeEqPacket(p: {
  channel: number;
  band: number;
  type: number;
  bypass: number;
  freq: number;
  Q: number;
  gainDb: number;
}): Uint8Array {
  const out = new Uint8Array(16);
  const dv = new DataView(out.buffer);
  out[0] = p.channel & 0xff;
  out[1] = p.band & 0xff;
  out[2] = p.type & 0xff;
  out[3] = p.bypass ? 1 : 0;
  dv.setFloat32(4, p.freq, true);
  dv.setFloat32(8, p.Q, true);
  dv.setFloat32(12, p.gainDb, true);
  return out;
}

export function encodeMatrixRoute(p: {
  input: number;
  output: number;
  enabled: number;
  phaseInvert: number;
  gainDb: number;
}): Uint8Array {
  const out = new Uint8Array(8);
  const dv = new DataView(out.buffer);
  out[0] = p.input & 0xff;
  out[1] = p.output & 0xff;
  out[2] = p.enabled ? 1 : 0;
  out[3] = p.phaseInvert ? 1 : 0;
  dv.setFloat32(4, p.gainDb, true);
  return out;
}
