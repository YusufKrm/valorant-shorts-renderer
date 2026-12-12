import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

function woffToSfnt(buf) {
  if (buf.toString("ascii", 0, 4) !== "wOFF") throw new Error("WOFF değil");
  const flavor = buf.readUInt32BE(4), n = buf.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20;
    const tag = buf.readUInt32BE(o), off = buf.readUInt32BE(o + 4), comp = buf.readUInt32BE(o + 8),
      orig = buf.readUInt32BE(o + 12), sum = buf.readUInt32BE(o + 16);
    const raw = buf.subarray(off, off + comp);
    tables.push({ tag, sum, data: comp < orig ? zlib.inflateSync(raw) : raw });
  }
  let pow = 1, log = 0;
  while (pow * 2 <= n) { pow *= 2; log++; }
  const head = Buffer.alloc(12 + 16 * n);
  head.writeUInt32BE(flavor, 0); head.writeUInt16BE(n, 4);
  head.writeUInt16BE(pow * 16, 6); head.writeUInt16BE(log, 8); head.writeUInt16BE(n * 16 - pow * 16, 10);
  let off = head.length;
  const parts = [head];
  tables.forEach((t, i) => {
    const e = 12 + i * 16;
    head.writeUInt32BE(t.tag, e); head.writeUInt32BE(t.sum, e + 4); head.writeUInt32BE(off, e + 8); head.writeUInt32BE(t.data.length, e + 12);
    const pad = (4 - (t.data.length % 4)) % 4;
    parts.push(t.data, Buffer.alloc(pad));
    off += t.data.length + pad;
  });
  return Buffer.concat(parts);
}

const out = path.join(process.cwd(), "fonts");
fs.mkdirSync(out, { recursive: true });
const want = [
  ["playfair-display", "latin", [400, 700]], ["playfair-display", "latin-ext", [400, 700]],
  ["inter", "latin", [400, 600, 700]], ["inter", "latin-ext", [400, 600, 700]],
  ["newsreader", "latin", [400, 700]], ["newsreader", "latin-ext", [400, 700]],
  ["instrument-serif", "latin", [400]], ["instrument-serif", "latin-ext", [400]],
  ["barlow-condensed", "latin", [600, 800]], ["barlow-condensed", "latin-ext", [600, 800]],
  ["inter-tight", "latin", [400, 500, 600, 700]], ["inter-tight", "latin-ext", [400, 500, 600, 700]],
];
for (const [pkg, sub, weights] of want)
  for (const w of weights) {
    const src = path.join("node_modules", "@fontsource", pkg, "files", `${pkg}-${sub}-${w}-normal.woff`);
    fs.writeFileSync(path.join(out, `${pkg}-${sub}-${w}.ttf`), woffToSfnt(fs.readFileSync(src)));
  }
console.log("fontlar:", fs.readdirSync(out).join(", "));
