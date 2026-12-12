import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const jsonPath = path.resolve(args[0]);
const stillArg = args.includes("--still") ? args[args.indexOf("--still") + 1] : null;
const baseDir = path.dirname(jsonPath);
const spec = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
const vo = JSON.parse(fs.readFileSync(path.join(baseDir, "build", "vo", "vo.json"), "utf8"));
const W = spec.canvas.width, H = spec.canvas.height, FPS = spec.canvas.fps;
const SAFE = spec.canvas.safe_area;
const C = spec.design_system.colors;

const FONT_DIR = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "fonts");
const reg = (f, fam) => { if (!GlobalFonts.registerFromPath(path.join(FONT_DIR, f), fam)) throw new Error("Font yüklenemedi: " + f + " (önce: node fonts.mjs)"); };
for (const w of [400, 700]) {
  reg(`playfair-display-latin-${w}.ttf`, "PF");
  reg(`playfair-display-latin-ext-${w}.ttf`, "PFX");
}
for (const w of [400, 600, 700]) {
  reg(`inter-latin-${w}.ttf`, "IN");
  reg(`inter-latin-ext-${w}.ttf`, "INX");
}
const SERIF = (w, s) => `${w} ${s}px PF, PFX`;
const SANS = (w, s) => `${w} ${s}px IN, INX`;

function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t, sy = (t) => ((ay * t + by) * t + cy) * t;
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    let t = x;
    for (let i = 0; i < 8; i++) { const e = sx(t) - x; const d = dx(t); if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break; t -= e / d; }
    return sy(Math.min(1, Math.max(0, t)));
  };
}
const EASE = { linear: (x) => x, "ease-out": bezier(0, 0, 0.58, 1), "ease-in": bezier(0.42, 0, 1, 1), "ease-in-out": bezier(0.42, 0, 0.58, 1) };
function easing(name = "linear") {
  if (EASE[name]) return EASE[name];
  const m = name.match(/cubic-bezier\(([^)]+)\)/);
  if (m) return (EASE[name] = bezier(...m[1].split(",").map(Number)));
  return EASE.linear;
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, p) => a + (b - a) * p;

const VO_LEAD = 0.25, TAIL = 0.45, OUT_MS = 180;
let cursor = 0;
const timeline = spec.scenes.map((s) => {
  const v = vo[s.id];
  const lastWord = v.words.length ? v.words[v.words.length - 1].end : v.duration;
  const dur = Math.max(2.5, VO_LEAD + lastWord + TAIL);
  const item = { scene: s, start: cursor, dur, vo: v };
  cursor += dur;
  return item;
});
const TOTAL = cursor;
console.log("Toplam süre:", TOTAL.toFixed(2), "sn");

const imgCache = new Map();
async function getImage(id, fade = 0) {
  const key = id + "|" + fade;
  if (imgCache.has(key)) return imgCache.get(key);
  const file = path.resolve(baseDir, spec.assets[id]);
  const img = await loadImage(fs.readFileSync(file));
  const cv = createCanvas(img.width, img.height);
  const x = cv.getContext("2d");
  x.drawImage(img, 0, 0);
  if (fade > 0) {
    const g = x.createLinearGradient(0, img.height * (1 - fade), 0, img.height);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(1, "rgba(255,255,255,1)");
    x.fillStyle = g;
    x.fillRect(0, img.height * (1 - fade), img.width, img.height * fade);
  }
  imgCache.set(key, cv);
  return cv;
}
for (const s of spec.scenes) for (const l of s.layers)
  if (l.type === "object_image" || l.type === "icon") await getImage(l.content, l.style?.bottom_fade || 0);

const bg = createCanvas(W, H);
{
  const x = bg.getContext("2d");
  const g = x.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.hypot(W / 2, H * 0.58));
  g.addColorStop(0, C.bg_center); g.addColorStop(1, C.bg_edge);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const id = x.getImageData(0, 0, W, H), d = id.data;
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() + rnd() - 1) * 2.2; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  x.putImageData(id, 0, 0);
}

function animState(layer, tl, sceneDur, staggerIndex = 0) {
  const a = layer.animation_in || { type: "none" };
  const from = a.from || {};
  const delay = (a.delay_ms || 0) / 1000 + staggerIndex * 0.08;
  const dur = Math.max(1e-3, (a.duration_ms || 0) / 1000);
  const p = a.type === "none" ? 1 : easing(a.easing)(clamp01((tl - delay) / dur));
  const pl = clamp01((tl - delay) / dur);
  const st = { alpha: 1, dx: 0, dy: 0, scale: 1, progress: p };
  const t = a.type;
  if (t !== "none") st.alpha = t === "draw_stroke" || t === "count_up_slide" && false ? 1 : Math.min(1, pl * 1.6);
  if (t === "draw_stroke") st.alpha = 1;
  if (t === "slide_fade" || t === "slide_scale") { st.dx = lerp(from.x_offset_px || 0, 0, p); st.dy = lerp(from.y_offset_px || 0, 0, p); }
  if (t === "stagger_slide_up" || t === "count_up_slide") st.dy = lerp(from.y_offset_px ?? 16, 0, p);
  if (t === "scale_fade" || t === "slide_scale") st.scale = lerp(from.scale ?? 1, 1, p);
  const loop = layer.animation_loop;
  if (loop?.type === "float_y") st.dy += -(loop.amplitude_px || 8) * (0.5 - 0.5 * Math.cos((2 * Math.PI * tl * 1000) / (loop.duration_ms || 4000)));
  return st;
}

function drawTitle(ctx, layer, st) {
  const words = layer.content.split(" ");
  const accent = [], rest = [];
  for (const w of words) (rest.length === 0 && w === w.toLocaleUpperCase("tr") && /\p{L}/u.test(w) ? accent : rest).push(w);
  const size = layer.style?.font_size_px || 84;
  const x0 = SAFE.left, y0 = 230 + size * 0.85;
  ctx.save();
  ctx.globalAlpha = st.alpha;
  ctx.translate(st.dx, st.dy);
  ctx.textBaseline = "alphabetic";
  ctx.font = SERIF(700, size);
  ctx.fillStyle = layer.style?.accent_color || C.accent_1;
  const aText = accent.join(" ");
  ctx.fillText(aText, x0, y0);
  const aw = ctx.measureText(aText + " ").width;
  ctx.font = SERIF(400, size);
  ctx.fillStyle = C.text_primary;
  ctx.fillText(rest.join(" "), x0 + aw, y0);
  ctx.restore();
}

async function drawImageLayer(ctx, layer, st, tint) {
  const img = await getImage(layer.content, layer.style?.bottom_fade || 0);
  const { w, h } = layer.size, { x, y } = layer.position;
  const s = Math.min(w / img.width, h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha = st.alpha * (layer.style?.opacity ?? 1);
  ctx.translate(x + st.dx, y + st.dy);
  if (layer.style?.rotation_deg) ctx.rotate((layer.style.rotation_deg * Math.PI) / 180);
  ctx.scale(st.scale, st.scale);
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

function parseBar(content) {
  return content.split("|").map((c) => { const i = c.indexOf(":"); return { label: c.slice(0, i).trim(), value: c.slice(i + 1).trim() }; });
}
function countUp(value, p) {
  return value.replace(/\d+(?:,\d+)?/, (num) => {
    const dec = num.includes(",") ? num.split(",")[1].length : 0;
    const v = parseFloat(num.replace(",", ".")) * p;
    return v.toFixed(dec).replace(".", ",");
  });
}
function drawLabelBar(ctx, layer, tl) {
  const cols = parseBar(layer.content);
  const st0 = layer.style || {};
  const gap = st0.column_gap_px ?? 64, vSize = st0.value_size_px || 48;
  let x = SAFE.left;
  const y = 1225;
  cols.forEach((c, i) => {
    const st = animState(layer, tl, 0, i);
    ctx.save();
    ctx.globalAlpha = st.alpha;
    ctx.translate(0, st.dy);
    ctx.font = SANS(600, 20);
    ctx.letterSpacing = "3.2px";
    ctx.fillStyle = C.text_muted;
    ctx.fillText(c.label.toLocaleUpperCase("tr"), x, y + 20);
    const lw = ctx.measureText(c.label.toLocaleUpperCase("tr")).width;
    ctx.letterSpacing = "-1px";
    ctx.font = SANS(700, vSize - 4);
    ctx.fillStyle = st0.value_color || C.text_primary;
    const val = layer.animation_in?.type === "count_up_slide" ? countUp(c.value, st.progress) : c.value;
    ctx.fillText(val, x, y + 20 + 18 + vSize * 0.9);
    const vw = ctx.measureText(c.value).width;
    ctx.restore();
    x += Math.max(lw, vw) + gap;
  });
}

function wrapLines(ctx, text, maxW) {
  const words = text.split(" "), lines = [];
  let cur = "";
  for (const w of words) { const t = cur ? cur + " " + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}
function drawText(ctx, layer, st) {
  const s = layer.style || {};
  const size = s.font_size_px || 48;
  ctx.save();
  ctx.globalAlpha = st.alpha;
  ctx.translate(st.dx, st.dy);
  ctx.textAlign = "center";
  if (s.variant === "label") { ctx.font = SANS(600, size); ctx.letterSpacing = `${size * 0.14}px`; ctx.fillStyle = C.text_muted; }
  else { ctx.font = SERIF(400, size); ctx.fillStyle = C.text_primary; }
  const text = s.variant === "label" ? layer.content.toLocaleUpperCase("tr") : layer.content;
  const lines = wrapLines(ctx, text, layer.size.w);
  const lh = size * 1.28;
  const top = layer.position.y - ((lines.length - 1) * lh) / 2;
  lines.forEach((ln, i) => ctx.fillText(ln, layer.position.x, top + i * lh + size * 0.35));
  ctx.restore();
}
function drawArrow(ctx, layer, st) {
  const s = layer.style || {};
  const { x, y } = layer.position, w = layer.size.w;
  const dir = layer.content === "arrow_left" ? -1 : 1;
  const x0 = x - (dir * w) / 2, x1 = x + (dir * w) / 2;
  const p = st.progress;
  ctx.save();
  ctx.strokeStyle = s.stroke_color || C.accent_1;
  ctx.lineWidth = s.stroke_width_px || 4;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  const xe = lerp(x0, x1, p);
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(xe, y); ctx.stroke();
  if (p > 0.6) {
    const h = 22 * clamp01((p - 0.6) / 0.4);
    ctx.beginPath(); ctx.moveTo(xe - dir * h, y - h); ctx.lineTo(xe, y); ctx.lineTo(xe - dir * h, y + h); ctx.stroke();
  }
  ctx.restore();
}

function drawCaptions(ctx, item, tl) {
  const cap = spec.captions;
  if (!cap?.enabled) return;
  const t = tl - VO_LEAD;
  const words = item.vo.words;
  if (!words.length || t < words[0].start - 0.05) return;
  let ai = words.findIndex((w, i) => t >= w.start && (i === words.length - 1 || t < words[i + 1].start));
  if (ai < 0) ai = words.length - 1;
  if (t > words[words.length - 1].end + 0.35) return;
  const n = cap.max_words_on_screen || 4;
  const groups = [];
  let phrase = [];
  const flush = () => {
    if (!phrase.length) return;
    const k = Math.ceil(phrase.length / n), size = Math.ceil(phrase.length / k);
    for (let i = 0; i < phrase.length; i += size) groups.push(phrase.slice(i, i + size));
    phrase = [];
  };
  words.forEach((w, i) => { phrase.push(i); if (/[.,;:!?]$/.test(w.text)) flush(); });
  flush();
  const grp = groups.find((gg) => gg.includes(ai));
  ctx.save();
  ctx.font = SANS(700, cap.size_px);
  const sp = ctx.measureText(" ").width;
  const widths = grp.map((i) => ctx.measureText(words[i].text).width);
  const total = widths.reduce((a, b) => a + b, 0) + sp * (grp.length - 1);
  const maxW = W - SAFE.left - SAFE.right;
  const sc = Math.min(1, maxW / total);
  let x = SAFE.left + (maxW - total * sc) / 2;
  ctx.translate(0, cap.position_y_px);
  grp.forEach((i, k) => {
    const active = i === ai;
    const pop = active ? 1 + 0.06 * (1 - clamp01((t - words[i].start) / 0.12)) : 1;
    ctx.save();
    ctx.translate(x + (widths[k] * sc) / 2, 0);
    ctx.scale(sc * pop, sc * pop);
    ctx.textAlign = "center";
    ctx.fillStyle = active ? cap.active_word_color : i < ai ? cap.inactive_word_color : "rgba(82,82,91,0.45)";
    ctx.fillText(words[i].text, 0, 0);
    ctx.restore();
    x += (widths[k] + sp) * sc;
  });
  ctx.restore();
}

const canvas = createCanvas(W, H);
const ctx = canvas.getContext("2d");
async function drawFrame(t) {
  const item = timeline.find((it) => t < it.start + it.dur) || timeline[timeline.length - 1];
  const tl = t - item.start;
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.drawImage(bg, 0, 0);
  const outP = item.scene.no_exit_fade ? 1 : clamp01((item.dur - tl) / (OUT_MS / 1000));
  for (const layer of item.scene.layers) {
    const st = animState(layer, tl, item.dur);
    st.alpha *= outP;
    if (st.alpha <= 0.001) continue;
    if (layer.type === "title") drawTitle(ctx, layer, st);
    else if (layer.type === "object_image" || layer.type === "icon") await drawImageLayer(ctx, layer, st);
    else if (layer.type === "label_bar") { ctx.save(); ctx.globalAlpha = outP; drawLabelBar(ctx, layer, tl); ctx.restore(); }
    else if (layer.type === "text") drawText(ctx, layer, st);
    else if (layer.type === "arrow") { ctx.save(); ctx.globalAlpha = outP; drawArrow(ctx, layer, st); ctx.restore(); }
  }
  drawCaptions(ctx, item, tl);
}

const outDir = path.join(baseDir, "build");
if (stillArg) {
  const [sid, sec] = stillArg.split("@");
  const it = timeline.find((x) => x.scene.id === sid);
  await drawFrame(it.start + parseFloat(sec));
  const f = path.join(outDir, `still_${sid}.png`);
  fs.writeFileSync(f, await canvas.encode("png"));
  console.log(f);
  process.exit(0);
}

const SFX = {
  soft_whoosh: ["-f", "lavfi", "-t", "0.32", "-i", "anoisesrc=c=pink:a=0.5:d=0.32,highpass=f=300,lowpass=f=2400,afade=t=in:d=0.16,afade=t=out:st=0.16:d=0.16,volume=0.22"],
  subtle_tick: ["-f", "lavfi", "-t", "0.05", "-i", "sine=f=2200:d=0.05,afade=t=out:st=0.005:d=0.045,volume=0.25"],
  warm_chime: ["-f", "lavfi", "-t", "1.2", "-i", "sine=f=659.25:d=1.2,afade=t=in:d=0.005,afade=t=out:st=0.02:d=1.18,volume=0.28"],
};
const aIn = [], aFilt = [];
let idx = 0;
for (const it of timeline) {
  aIn.push("-i", path.resolve(baseDir, it.vo.audio));
  const ms = Math.round((it.start + VO_LEAD) * 1000);
  aFilt.push(`[${idx}]adelay=${ms}|${ms}[a${idx}]`); idx++;
  for (const s of it.scene.sfx || []) {
    if (!SFX[s.id]) continue;
    aIn.push(...SFX[s.id]);
    const d = Math.round((it.start + s.at_ms / 1000) * 1000);
    aFilt.push(`[${idx}]aresample=24000,adelay=${d}|${d}[a${idx}]`); idx++;
  }
}
const nVoice = idx;
if (spec.audio?.music_file) {
  aIn.push("-stream_loop", "-1", "-i", path.resolve(baseDir, spec.audio.music_file));
  aFilt.push(`[${idx}]volume=${spec.audio.music_volume_db ?? -20}dB,afade=t=out:st=${(TOTAL - 1).toFixed(2)}:d=1[a${idx}]`); idx++;
}
const mixList = Array.from({ length: idx }, (_, i) => `[a${i}]`).join("");
aFilt.push(`${mixList}amix=inputs=${idx}:normalize=0:duration=longest,atrim=0:${TOTAL.toFixed(3)},loudnorm=I=-14:TP=-1.5:LRA=11[aout]`);
const audioFile = path.join(outDir, "audio.m4a");
execFileSync("ffmpeg", ["-y", "-v", "error", ...aIn, "-filter_complex", aFilt.join(";"), "-map", "[aout]", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", audioFile]);
console.log("Ses hazır:", nVoice, "parça");

const outFile = path.join(baseDir, path.basename(jsonPath, ".json") + ".mp4");
const ff = spawn("ffmpeg", ["-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-",
  "-i", audioFile, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
  "-c:a", "copy", "-shortest", "-movflags", "+faststart", outFile], { stdio: ["pipe", "inherit", "inherit"] });
const frames = Math.ceil(TOTAL * FPS);
for (let f = 0; f < frames; f++) {
  await drawFrame(f / FPS);
  const buf = ctx.getImageData(0, 0, W, H).data;
  if (!ff.stdin.write(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength))) await new Promise((r) => ff.stdin.once("drain", r));
  if (f % 150 === 0) console.log(`kare ${f}/${frames}`);
}
ff.stdin.end();
await new Promise((r) => ff.on("close", r));
console.log("Bitti:", outFile);
