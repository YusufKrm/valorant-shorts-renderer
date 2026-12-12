import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import fs from "node:fs";

const pair = (base, w, fam) => {
  for (const sub of ["latin", "latin-ext"])
    if (!GlobalFonts.registerFromPath(`fonts/${base}-${sub}-${w}.ttf`, sub === "latin" ? fam : fam + "X")) throw new Error(base);
};
pair("inter-tight", 400, "T4"); pair("inter-tight", 600, "T6"); pair("inter-tight", 700, "T7");
const F = (fam, s) => `${s}px ${fam}, ${fam}X`;

const W = 1080, H = 1920, NAVY = "#1B365D", PAPER = "#FAF9F6", INK = "#141417", MUTED = "#76767E";
const SRC = "assets/placeholder_gameplay.png";
const shot = fs.existsSync(SRC) ? await loadImage(fs.readFileSync(SRC)) : null;

function rr(x, X, Y, w, h, r) {
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r);
  x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}
function cover(x, X, Y, w, h, fx = 0.5, zoom = 1) {
  x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip();
  if (!shot) { x.fillStyle = "#4A5260"; x.fillRect(X, Y, w, h); x.restore(); return; }
  const s = Math.max(w / shot.width, h / shot.height) * zoom;
  const dw = shot.width * s, dh = shot.height * s;
  x.drawImage(shot, X + (w - dw) * fx, Y + (h - dh) / 2, dw, dh);
  x.restore();
}
function scrim(x, y0, y1, a0, a1) {
  const g = x.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, `rgba(10,10,12,${a0})`); g.addColorStop(1, `rgba(10,10,12,${a1})`);
  x.fillStyle = g; x.fillRect(0, y0, W, y1 - y0);
}
function chip(x, text, X, Y, size = 44, sub = null) {
  x.font = F("T7", size); const tw = x.measureText(text).width;
  let sw = 0; if (sub) { x.font = F("T6", 20); x.letterSpacing = "3px"; sw = x.measureText(sub).width; x.letterSpacing = "0px"; }
  const w = Math.max(tw, sw) + 52, h = sub ? size + 66 : size + 40;
  rr(x, X, Y, w, h, 18); x.fillStyle = "rgba(250,249,246,0.95)"; x.fill();
  if (sub) { x.font = F("T6", 20); x.letterSpacing = "3px"; x.fillStyle = MUTED; x.fillText(sub, X + 26, Y + 36); x.letterSpacing = "0px"; }
  x.font = F("T7", size); x.fillStyle = NAVY; x.fillText(text, X + 26, Y + h - 24);
}
function caption(x, words, active, y) {
  x.font = F("T7", 50); const sp = x.measureText(" ").width + 22;
  const ws = words.map((w) => x.measureText(w).width);
  let cx = (W - 160 + 72 - (ws.reduce((a, b) => a + b, 0) + sp * (words.length - 1))) / 2 + 44;
  words.forEach((w, i) => {
    if (i === active) { rr(x, cx - 12, y - 48, ws[i] + 24, 66, 12); x.fillStyle = PAPER; x.fill(); x.fillStyle = NAVY; }
    else { x.fillStyle = i < active ? "#FFFFFF" : "rgba(255,255,255,0.6)"; }
    x.shadowColor = i === active ? "transparent" : "rgba(0,0,0,0.55)"; x.shadowBlur = 12;
    x.fillText(w, cx, y); x.shadowBlur = 0; cx += ws[i] + sp;
  });
}
function stats(x, cols, y, light) {
  let bx = 72;
  for (const [l, v] of cols) {
    x.font = F("T6", 22); x.letterSpacing = "3.5px"; x.fillStyle = light ? "rgba(255,255,255,0.7)" : MUTED; x.fillText(l, bx, y);
    const lw = x.measureText(l).width; x.letterSpacing = "0px";
    x.font = F("T7", 54); x.fillStyle = light ? "#FFFFFF" : INK; x.fillText(v, bx, y + 64);
    bx += Math.max(lw, x.measureText(v).width) + 60;
  }
}
function crossWall(x, X, Y0, Y1, label) {
  x.save(); x.setLineDash([18, 14]); x.strokeStyle = PAPER; x.lineWidth = 5;
  x.beginPath(); x.moveTo(X, Y0); x.lineTo(X, Y1); x.stroke(); x.restore();
  x.font = F("T6", 22); x.letterSpacing = "3px"; const w = x.measureText(label).width;
  rr(x, X - w / 2 - 18, Y0 - 52, w + 36, 44, 10); x.fillStyle = PAPER; x.fill();
  x.fillStyle = INK; x.fillText(label, X - w / 2, Y0 - 22); x.letterSpacing = "0px";
}
function tag(x, label) { x.font = F("T6", 30); x.fillStyle = "#FFFFFF"; x.fillText(label, 72, H - 60); }

function frameFull() {
  const cv = createCanvas(W, H), x = cv.getContext("2d");
  cover(x, 0, 0, W, H, 0.5);
  scrim(x, 0, 560, 0.62, 0); scrim(x, 1050, H, 0, 0.78);
  x.font = F("T7", 104); x.fillStyle = PAPER; x.fillText("Hızlı", 72, 330);
  const w = x.measureText("Hızlı ").width; x.font = F("T4", 104); x.fillStyle = "rgba(250,249,246,0.82)"; x.fillText("peek", 72 + w, 330);
  crossWall(x, 470, 720, 1150, "DUVAR");
  chip(x, "3,1 m/s", 520, 760, 46, "KÖŞEDE HIZIN");
  stats(x, [["SİLAH", "Vandal"], ["MAKS. HIZ", "5,4 m/s"]], 1235, true);
  caption(x, ["Rakip", "önce", "omzunu", "görür."], 2, 1430);
  return cv;
}
function frameBand() {
  const cv = createCanvas(W, H), x = cv.getContext("2d");
  x.fillStyle = PAPER; x.fillRect(0, 0, W, 400);
  x.font = F("T7", 100); x.fillStyle = NAVY; x.fillText("İki adım", 72, 330);
  const w = x.measureText("İki adım ").width; x.font = F("T4", 100); x.fillStyle = INK; x.fillText("geri", 72 + w, 330);
  cover(x, 0, 400, W, H - 400, 0.42);
  scrim(x, 1100, H, 0, 0.78);
  chip(x, "5,4 m/s", 72, 450, 50, "ÇIKIŞ HIZI");
  stats(x, [["KENARDAN", "3,1 m/s"], ["2 ADIM GERİ", "5,4 m/s"], ["FARK", "+%70"]], 1235, true);
  caption(x, ["Aynı", "tuş,", "son", "hızdasın."], 3, 1430);
  return cv;
}
function frameSplit() {
  const cv = createCanvas(W, H), x = cv.getContext("2d");
  const half = (H - 10) / 2;
  cover(x, 0, 0, W, half, 0.62, 1.0);
  cover(x, 0, half + 10, W, half, 0.38, 1.0);
  x.fillStyle = PAPER; x.fillRect(0, half, W, 10);
  scrim(x, 0, 480, 0.55, 0);
  chip(x, "3,1 m/s", 72, 220, 46, "KENARDAN");
  chip(x, "5,4 m/s", 72, half + 40, 46, "2 ADIM GERİ");
  scrim(x, 1250, H, 0, 0.75);
  caption(x, ["Hangisini", "vurmak", "daha", "zor?"], 1, 1430);
  return cv;
}

const frames = [[frameFull(), "1 · Tam ekran oyun"], [frameBand(), "2 · İnce bant + oyun"], [frameSplit(), "3 · Üst-alt karşılaştırma"]];
const S = 0.5, gap = 24, labelH = 70;
const sheet = createCanvas(W * S * 3 + gap * 4, H * S + gap * 2 + labelH);
const sx = sheet.getContext("2d");
sx.fillStyle = "#1C1C20"; sx.fillRect(0, 0, sheet.width, sheet.height);
frames.forEach(([cv, name], i) => {
  const X = gap + i * (W * S + gap);
  sx.drawImage(cv, X, gap, W * S, H * S);
  sx.font = F("T6", 28); sx.fillStyle = "#E4E4E7"; sx.fillText(name, X, gap + H * S + 48);
});
fs.mkdirSync("design", { recursive: true });
fs.writeFileSync("design/yerlesim_oyun.png", await sheet.encode("png"));
console.log("design/yerlesim_oyun.png", shot ? "(temsili kare ile)" : "(yer tutucu ile)");
