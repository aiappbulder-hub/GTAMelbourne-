// Writes plain copies of meshopt-compressed GLBs (for tools/ara/retarget_m2m.py).
//   node tools/ara/unmeshopt.mjs <three>/examples/jsm/libs/meshopt_decoder.module.js <in dir> <out dir>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [dec, from, to] = process.argv.slice(2);
const { MeshoptDecoder } = await import(pathToFileURL(path.resolve(dec)));
await MeshoptDecoder.ready;
fs.mkdirSync(to, { recursive: true });
for (const f of fs.readdirSync(from).filter((n) => n.endsWith('.glb'))) {
  const d = fs.readFileSync(path.join(from, f)), n = d.readUInt32LE(12);
  const j = JSON.parse(d.subarray(20, 20 + n)), bin = d.subarray(28 + n);
  const out = []; let at = 0;
  for (const v of j.bufferViews) {
    const m = v.extensions?.EXT_meshopt_compression;
    let data;
    if (m) { data = new Uint8Array(m.count * m.byteStride); MeshoptDecoder.decodeGltfBuffer(data, m.count, m.byteStride, bin.subarray(m.byteOffset || 0, (m.byteOffset || 0) + m.byteLength), m.mode, m.filter); delete v.extensions; }
    else data = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    const pad = (4 - (data.length % 4)) % 4;
    Object.assign(v, { buffer: 0, byteOffset: at, byteLength: data.length });
    out.push(data, new Uint8Array(pad)); at += data.length + pad;
  }
  j.buffers = [{ byteLength: at }];
  delete j.extensionsUsed; delete j.extensionsRequired;
  let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - (s.length % 4)) % 4, 32)]);
  const head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + s.length + at, 8); head.writeUInt32LE(s.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(at, 0); bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(path.join(to, f), Buffer.concat([head, s, bh, ...out]));
}
