import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import fs from "node:fs";

const reg = (f, fam) => { if (!GlobalFonts.registerFromPath("fonts/" + f, fam)) throw new Error(f); };
const pair = (base, w, fam) => { reg(`${base}-latin-${w}.ttf`, fam); reg(`${base}-latin-ext-${w}.ttf`, fam + "X"); };
pair("newsreader", 400, "NR4"); pair("newsreader", 700, "NR7");
pair("instrument-serif", 400, "IS");
pair("barlow-condensed", 600, "BC6"); pair("barlow-condensed", 800, "BC8");
pair("inter-tight", 400, "IT4"); pair("inter-tight", 600, "IT6"); pair("inter-tight", 700, "IT7");
pair("inter", 600, "IN6"); pair("inter", 700, "IN7");
const F = (fam, size) => `${size}px ${fam}, ${fam}X`;

const W = 1080, H = 1920, NAVY = "#1B365D", BRONZE = "#9A723A", INK = "#141417", MUTED = "#76767E";
const OPTIONS = [
  { name: "A · Editoryal serif", note: "Newsreader + Inter", title: [["HIZLI", F("NR7", 104), NAVY], [" peek", F("NR4", 104), INK]],
    label: F("IN6", 22), value: F("IN7", 50), cap: F("IN7", 46), capUpper: false },
  { name: "B · Kalın dar sans", note: "Barlow Condensed", title: [["HIZLI", F("BC8", 128), NAVY], [" PEEK", F("BC8", 128), INK]],
    label: F("BC6", 26), value: F("BC8", 64), cap: F("BC8", 58), capUpper: true },
  { name: "C · Teknik sans", note: "Inter Tight", title: [["Hızlı", F("IT7", 100), NAVY], [" peek", F("IT4", 100), INK]],
    label: F("IT6", 22), value: F("IT7", 52), cap: F("IT6", 46), capUpper: false },
  { name: "D · Modern ince serif", note: "Instrument Serif + Inter Tight", title: [["Hızlı", F("IS", 124), NAVY], [" peek", F("IS", 124), INK]],
    label: F("IT6", 22), value: F("IT6", 52), cap: F("IT6", 46), capUpper: false },
];

function rounded(x, X, y, w, h, r) {
  x.beginPath(); x.moveTo(X + r, y); x.arcTo(X + w, y, X + w, y + h, r); x.arcTo(X + w, y + h, X, y + h, r);
  x.arcTo(X, y + h, X, y, r); x.arcTo(X, y, X + w, y, r); x.closePath();
}

function card(o) {
  const cv = createCanvas(W, H), x = cv.getContext("2d");
  const g = x.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, 1250);
  g.addColorStop(0, "#FAF9F6"); g.addColorStop(1, "#EAE7E0");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  let tx = 72;
  for (const [t, f, c] of o.title) { x.font = f; x.fillStyle = c; x.fillText(t, tx, 330); tx += x.measureText(t).width; }
  const gx = 72, gy = 400, gw = 936, gh = 700;
  x.save(); rounded(x, gx, gy, gw, gh, 28); x.clip();
  const gg = x.createLinearGradient(0, gy, 0, gy + gh);
  gg.addColorStop(0, "#3A4350"); gg.addColorStop(0.55, "#59606A"); gg.addColorStop(1, "#2A2E35");
  x.fillStyle = gg; x.fillRect(gx, gy, gw, gh);
  x.fillStyle = "rgba(0,0,0,0.25)"; x.fillRect(gx, gy, 330, gh);
  x.strokeStyle = "rgba(255,255,255,0.9)"; x.lineWidth = 4;
  const cx = gx + gw / 2, cy = gy + gh / 2;
  x.beginPath(); x.moveTo(cx - 18, cy); x.lineTo(cx - 6, cy); x.moveTo(cx + 6, cy); x.lineTo(cx + 18, cy);
  x.moveTo(cx, cy - 18); x.lineTo(cx, cy - 6); x.moveTo(cx, cy + 6); x.lineTo(cx, cy + 18); x.stroke();
  x.font = F("IN6", 26); x.fillStyle = "rgba(255,255,255,0.55)"; x.textAlign = "center";
  x.fillText("OYUN KAYDI", cx, gy + gh - 40); x.textAlign = "left";
  x.font = o.value; const v = "5,4 m/s", vw = x.measureText(v).width;
  rounded(x, gx + 28, gy + 28, vw + 48, 92, 18); x.fillStyle = "rgba(250,249,246,0.94)"; x.fill();
  x.fillStyle = NAVY; x.fillText(v, gx + 52, gy + 94);
  x.restore();
  const cols = [["KENARDAN", "3,1 m/s"], ["2 ADIM GERİ", "5,4 m/s"], ["FARK", "+%70"]];
  let bx = 72;
  for (const [l, val] of cols) {
    x.font = o.label; x.letterSpacing = "3px"; x.fillStyle = MUTED; x.fillText(l, bx, 1185);
    const lw = x.measureText(l).width; x.letterSpacing = "0px";
    x.font = o.value; x.fillStyle = INK; x.fillText(val, bx, 1250);
    bx += Math.max(lw, x.measureText(val).width) + 56;
  }
  const words = ["Rakip", "seni", "son", "hızda", "görür."].map((w) => (o.capUpper ? w.toLocaleUpperCase("tr") : w));
  x.font = o.cap; const sp = x.measureText(" ").width;
  const tot = words.reduce((a, w) => a + x.measureText(w).width, 0) + sp * (words.length - 1);
  let wx = (W - tot) / 2;
  words.forEach((w, i) => { x.fillStyle = i === 3 ? NAVY : i < 3 ? "#52525B" : "rgba(82,82,91,0.45)"; x.fillText(w, wx, 1390); wx += x.measureText(w).width + sp; });
  x.fillStyle = INK; x.fillRect(0, H - 190, W, 190);
  x.font = F("IN7", 52); x.fillStyle = "#FAF9F6"; x.fillText(o.name, 72, H - 105);
  x.font = F("IN6", 30); x.fillStyle = "#A1A1AA"; x.fillText(o.note, 72, H - 52);
  return cv;
}

const S = 0.5, gap = 24;
const sheet = createCanvas((W * S) * 4 + gap * 5, H * S + gap * 2);
const sx = sheet.getContext("2d");
sx.fillStyle = "#D4D2CC"; sx.fillRect(0, 0, sheet.width, sheet.height);
OPTIONS.forEach((o, i) => sx.drawImage(card(o), gap + i * (W * S + gap), gap, W * S, H * S));
fs.mkdirSync("design", { recursive: true });
fs.writeFileSync("design/font_secenekleri.png", await sheet.encode("png"));
console.log("design/font_secenekleri.png");
