import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const jsonPath = path.resolve(args[0]);
const stillAt = args.includes("--still") ? parseFloat(args[args.indexOf("--still") + 1]) : null;
const baseDir = path.dirname(jsonPath);
const E = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
const W = 1080, H = 1920, FPS = E.fps || 30;
const NAVY = "#1B365D", PAPER = "#FAF9F6", MUTED = "#4A5568", BAD = "#C83E3E";
const CAP = { left: 190, width: 700, y: E.caption_y ?? 1360, size: 58, maxWords: 3 };
const TITLE = { x: 72, baseline: 330 };
const CHIP_ANCHOR = { x: 72, y: 386 };
const WORD_S = (E.word_ms ?? 380) / 1000;
const buildDir = path.join(baseDir, "build", path.basename(jsonPath, ".json"));
fs.mkdirSync(buildDir, { recursive: true });

const FONT_DIR = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "fonts");
for (const w of [400, 500, 600, 700]) for (const sub of ["latin", "latin-ext"])
  if (!GlobalFonts.registerFromPath(path.join(FONT_DIR, `inter-tight-${sub}-${w}.ttf`), sub === "latin" ? `T${w}` : `T${w}X`))
    throw new Error("Font yok: node fonts.mjs çalıştır");
const F = (w, s) => `${s}px T${w}, T${w}X`;

function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return (x) => { let t = x; for (let i = 0; i < 8; i++) { const e = ((ax * t + bx) * t + cx) * t - x, d = (3 * ax * t + 2 * bx) * t + cx; if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break; t -= e / d; } t = Math.min(1, Math.max(0, t)); return ((ay * t + by) * t + cy) * t; };
}
const CHIP_IN = bezier(0.16, 1, 0.3, 1), OUT = bezier(0.22, 1, 0.36, 1), EASE_OUT = bezier(0, 0, 0.58, 1);
const c01 = (x) => Math.min(1, Math.max(0, x));

function tokenize(text) {
  const raw = (text || "").split(/\s+/).filter(Boolean), out = [];
  for (const w of raw) {
    if (w === "|") { if (out.length) out[out.length - 1] += "⁣"; continue; }
    if (out.length && /^(m\/s|sn|ms|px|%)[.,;:!?]?$/i.test(w) && /\d$/.test(out.at(-1))) out[out.length - 1] += " " + w;
    else out.push(w);
  }
  return out;
}

let cur = 0;
const scenes = E.scenes.map((s) => {
  const speed = s.speed || 1;
  const freeze = s.freeze ? s.freeze.dur : 0;
  const toks = tokenize(s.caption);
  const lead = 0, tail = s.tail ?? 0.04;
  const norm = (t) => t.replace(/[^\p{L}\p{N},]/gu, "").toLocaleLowerCase("tr");
  const keys = [...(s.chips || []).map((c) => c.at_word).filter(Boolean), ...(s.accent_word ? [s.accent_word] : []), ...(s.hold_words || [])].map(norm);
  const red = [...(s.chips || []).filter((c) => c.tone === "bad").map((c) => c.at_word), ...(s.accent_word ? [s.accent_word] : [])].map(norm);
  let tw = lead;
  const words = toks.map((w) => { const d = keys.some((k) => norm(w).startsWith(k)) ? 0.55 : WORD_S; const o = { text: w, start: tw, end: tw + d, red: red.some((k) => norm(w).startsWith(k)) }; tw += d; return o; });
  let dur = s.caption ? Math.max(s.min_dur ?? 1.2, tw + tail) : (s.out - s.in) / speed + freeze;
  const wt = (word, key) => { const w = words.find((w) => norm(w.text).startsWith(norm(word))); return w ? w[key] : null; };
  const chips = (s.chips || []).map((c) => ({ ...c, _at: c.at ?? (wt(c.at_word, "start") ?? 0) })).sort((a, b) => a._at - b._at);
  chips.forEach((c, k) => {
    let end = c.until_word ? (wt(c.until_word, "end") ?? dur) : c.dur ? c._at + c.dur : dur;
    end = Math.max(end, c._at + 1.4);
    if (chips[k + 1]) end = Math.min(end, chips[k + 1]._at - 0.05);
    c._end = end;
  });
  if (chips.length) dur = Math.max(dur, chips.at(-1)._end + 0.15);
  dur = Math.round(dur * FPS) / FPS;
  let ramp = null;
  if (s.ramp) { const r = s.ramp; ramp = { at: r.at ?? Math.max(0, (wt(r.at_word, "start") ?? 0) - 0.05), dur: r.dur ?? 0.8, speed: r.speed ?? 0.5 }; }
  const out = s.in + (dur - freeze - (ramp ? ramp.dur : 0)) * speed + (ramp ? ramp.dur * ramp.speed : 0) + 0.12;
  const nf = Math.round(dur * FPS);
  const item = { ...s, speed, out, start: cur, dur, words, chips, _ramp: ramp, f0: Math.round(cur * FPS), nf };
  cur += dur;
  return item;
});
const TOTAL = cur;
{ const L = scenes.at(-1); if (L.chips.length) L.chips.at(-1)._end = L.dur + 1; }

{
  const ts = (t) => { const m = Math.floor(t / 60), s2 = (t % 60).toFixed(2).padStart(5, "0"); return `${m}:${s2}`; };
  const L = ["# Kurgu karar listesi (EDL) — tüm zamanlar video başından", ""];
  for (const s of scenes) {
    const A = (t) => ts(s.start + t);
    L.push(`## ${s.id} ${A(0)}–${A(s.dur)} | başlık: "${s.title}" | yeni klip kesmesi: ${A(0)}`);
    for (const p of s.punch ? [].concat(s.punch) : []) { const at = p.at ?? s.words.find((w) => w.text.toLocaleLowerCase("tr").startsWith(p.at_word.toLocaleLowerCase("tr")))?.start ?? 0; L.push(`- zoom: ${A(at)} %100→%${Math.round((p.zoom ?? 1.05) * 100)} (${Math.round((p.dur ?? 0.25) * 1000)} ms)`); }
    if (s.freeze) L.push(`- freeze-frame: ${A(s.freeze.at)}–${A(s.freeze.at + s.freeze.dur)} (yavaş %${Math.round((s.freeze.zoom ?? 1.04) * 100)} zoom + hafif karartma)`);
    if (s._ramp) L.push(`- slow-motion %${Math.round(s._ramp.speed * 100)}: ${A(s._ramp.at)}–${A(s._ramp.at + s._ramp.dur)}`);
    for (const c of s.chips) L.push(`- bilgi kartı "${c.sub} / ${c.text}": giriş ${A(c._at)} (180 ms), çıkış ${A(c._end)} (150 ms)`);
  }
  fs.writeFileSync(path.join(baseDir, "..", "reviews", "edl.md"), L.join("\n"), "utf8");
}
console.log("Toplam:", TOTAL.toFixed(2), "sn |", scenes.map((s) => `${s.id}:${s.dur.toFixed(1)}`).join(" "));

const baseFile = path.join(buildDir, "base.mp4");
function buildBase() {
  const inputs = [], filters = [], labels = [];
  const clipIdx = {};
  for (const [id, file] of Object.entries(E.clips)) { clipIdx[id] = inputs.length / 2; inputs.push("-i", path.resolve(baseDir, file)); }
  const vert = (s) => {
    const z = s.zoom ?? E.zoom ?? 1, fy = s.focus_y ?? E.focus_y ?? 0.5;
    return `scale=-2:${Math.round(H * z / 2) * 2}:flags=lanczos,crop=${W}:${H}:(in_w-${W})*${s.focus_x ?? 0.5}:(in_h-${H})*${fy},setsar=1,fps=${FPS}`;
  };
  scenes.forEach((s, i) => {
    const ci = clipIdx[s.clip], sp = s.speed, parts = [];
    const punches = [...(s.punch ? [].concat(s.punch) : []), ...(s._ramp ? [{ at: s._ramp.at, zoom: 1.05, dur: 0.15 }, { at: s._ramp.at, zoom: 1.055, dur: s._ramp.dur }] : [])];
    const punch = (t0) => {
      if (!punches.length) return "";
      const Z = punches.map((p) => {
        const at = p.at ?? wordTime(s, p.at_word), z = p.zoom ?? 1.05, d = p.dur ?? 0.25;
        return `(1+${(z - 1).toFixed(3)}*clip((t+${t0.toFixed(3)}-${at.toFixed(3)})/${d}\\,0\\,1))`;
      }).join("*");
      return `,scale=w='trunc(${W}*${Z}/2)*2':h='trunc(${H}*${Z}/2)*2':eval=frame,crop=${W}:${H},setsar=1`;
    };
    let tag = 0;
    const seg = (a, b, spd, t0) => {
      const k = `${i}_${tag++}`;
      filters.push(`[${ci}:v]trim=${a.toFixed(3)}:${b.toFixed(3)},setpts=(PTS-STARTPTS)/${spd},${vert(s)}${punch(t0)}[v${k}]`);
      filters.push(`[${ci}:a]atrim=${a.toFixed(3)}:${b.toFixed(3)},asetpts=PTS-STARTPTS,atempo=${Math.max(0.5, spd)},${spd < 1 ? "volume=0.35," : ""}aresample=48000,aformat=channel_layouts=stereo[a${k}]`);
      parts.push(`[v${k}][a${k}]`);
    };
    if (s.freeze) {
      const ft = s.in + s.freeze.at * sp, fd = s.freeze.dur, z = s.freeze.zoom ?? 1.04, k = `${i}_f`;
      seg(s.in, ft, sp, 0);
      filters.push(`[${ci}:v]trim=start=${ft.toFixed(3)}:duration=0.05,setpts=PTS-STARTPTS,${vert(s)},trim=end_frame=1,loop=loop=${Math.round(fd * FPS) - 1}:size=1:start=0,setpts=N/${FPS}/TB${punch(s.freeze.at)},` +
        `scale=w='trunc(${W}*(1+${(z - 1).toFixed(3)}*t/${fd})/2)*2':h='trunc(${H}*(1+${(z - 1).toFixed(3)}*t/${fd})/2)*2':eval=frame,crop=${W}:${H},setsar=1[v${k}]`);
      filters.push(`anullsrc=r=48000:cl=stereo,atrim=0:${fd}[a${k}]`);
      parts.push(`[v${k}][a${k}]`);
      seg(ft, s.out, sp, s.freeze.at + fd);
    } else if (s._ramp) {
      const R = s._ramp, b = s.in + R.at * sp, c = b + R.dur * R.speed;
      seg(s.in, b, sp, 0); seg(b, c, R.speed, R.at); seg(c, s.out, sp, R.at + R.dur);
    } else seg(s.in, s.out, sp, 0);
    const N = Math.round(s.dur * FPS);
    filters.push(`${parts.join("")}concat=n=${parts.length}:v=1:a=1[v${i}c][a${i}c]`);
    filters.push(`[v${i}c]tpad=stop_mode=clone:stop_duration=1,trim=end_frame=${N},setpts=PTS-STARTPTS[v${i}]`);
    filters.push(`[a${i}c]apad,atrim=end=${(N / FPS).toFixed(4)},asetpts=PTS-STARTPTS[a${i}]`);
    labels.push(`[v${i}][a${i}]`);
  });
  filters.push(`${labels.join("")}concat=n=${scenes.length}:v=1:a=1[vout][aout0]`);
  filters.push(`[aout0]volume=${E.game_audio_db ?? -10}dB[aout]`);
  execFileSync("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", filters.join(";"), "-map", "[vout]", "-map", "[aout]",
    "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-pix_fmt", "yuv420p", "-r", String(FPS), "-c:a", "aac", "-b:a", "192k", baseFile]);
}

const cv = createCanvas(W, H), x = cv.getContext("2d");
function rr(X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
function grad(stops, y0, y1) { const g = x.createLinearGradient(0, y0, 0, y1); for (const [p, a] of stops) g.addColorStop(p, `rgba(8,8,10,${a})`); x.fillStyle = g; x.fillRect(0, y0, W, y1 - y0); }

function drawTitle(s, tl) {
  if (!s.title) return;
  const hook = s.id === E.scenes[0].id;
  const size = 104;
  const last = s === scenes.at(-1);
  const p = OUT(c01(tl / 0.15)), out = 1;
  const [a, ...rest] = s.title.split(" ");
  x.save();
  if (hook) {
    const q = OUT(c01(tl / 0.12)), k = 1.03 - 0.03 * q;
    x.globalAlpha = (0.9 + 0.1 * q) * out; x.translate(0, (1 - q) * 8); x.translate(TITLE.x, TITLE.baseline - 45); x.scale(k, k); x.translate(-TITLE.x, -(TITLE.baseline - 45));
  } else { const q = OUT(c01(tl / 0.12)); x.globalAlpha = (0.8 + 0.2 * q) * out; x.translate(0, (1 - q) * 10); }
  x.shadowColor = "rgba(0,0,0,0.5)"; x.shadowBlur = 14; x.shadowOffsetY = 2;
  x.font = F(700, size); x.fillStyle = PAPER; x.fillText(a, TITLE.x, TITLE.baseline);
  const aw = x.measureText(a + " ").width;
  x.font = F(600, size); x.fillStyle = "rgba(250,249,246,0.94)"; x.fillText(rest.join(" "), TITLE.x + aw, TITLE.baseline);
  x.restore();
}
function wordTime(s, word) {
  const norm = (t) => t.replace(/[^\p{L}\p{N},]/gu, "").toLocaleLowerCase("tr");
  const w = s.words.find((w) => norm(w.text).startsWith(norm(word)));
  return w ? w.start : 0;
}
function wordEnd(s, word) {
  const norm = (t) => t.replace(/[^\p{L}\p{N},]/gu, "").toLocaleLowerCase("tr");
  const w = s.words.find((w) => norm(w.text).startsWith(norm(word)));
  return w ? w.end : s.dur;
}
function drawChip(s, c, tl) {
  const at = c._at, dur = c._end - at;
  const lt = tl - at; if (lt < 0 || lt > dur) return;
  const instant = s === scenes[0] && at === 0;
  const pin = CHIP_IN(c01(lt / 0.18)), outp = 1 - c01((dur - lt) / 0.15);
  const a = (instant ? 1 : c01(lt / 0.18)) * (1 - outp);
  const size = 52, bad = c.tone === "bad";
  x.save(); x.globalAlpha = a; x.translate(0, (1 - pin) * 4 - outp * 8);
  x.font = F(700, size); const ARW = 46, segs = c.text.split("→").map((t) => t.trim());
  const tw = segs.reduce((a, t) => a + x.measureText(t).width, 0) + (segs.length - 1) * (ARW + 24);
  x.font = F(600, 24); x.letterSpacing = "1.5px"; const sw = c.sub ? x.measureText(c.sub).width : 0; x.letterSpacing = "0px";
  const w = Math.max(tw, sw) + 60, h = c.sub ? size + 74 : size + 42;
  x.translate(CHIP_ANCHOR.x, CHIP_ANCHOR.y + (1 - pin) * 10);
  x.translate(0, h / 2); x.scale(0.92 + 0.08 * pin, 0.92 + 0.08 * pin); x.translate(0, -h / 2);
  rr(0, 0, w, h, 18); x.fillStyle = "rgba(250,249,246,0.97)"; x.shadowColor = "rgba(0,0,0,0.32)"; x.shadowBlur = 24; x.shadowOffsetY = 8; x.fill(); x.shadowBlur = 0; x.shadowOffsetY = 0;
  x.strokeStyle = "rgba(27,54,93,0.14)"; x.lineWidth = 1.5; x.stroke();
  rr(12, 14, 5, h - 28, 2.5); x.fillStyle = bad ? BAD : NAVY; x.fill();
  if (c.sub) { x.font = F(600, 24); x.letterSpacing = "1.5px"; x.fillStyle = MUTED; x.fillText(c.sub, 30, 42); x.letterSpacing = "0px"; }
  x.font = F(700, size); x.fillStyle = bad ? BAD : NAVY; x.strokeStyle = x.fillStyle;
  let tx = 30; const ty = h - 26;
  segs.forEach((t, k) => {
    x.fillText(t, tx, ty); tx += x.measureText(t).width;
    if (k < segs.length - 1) { const ay = ty - size * 0.36, ax = tx + 12; x.lineWidth = 5; x.lineCap = "round"; x.lineJoin = "round";
      x.beginPath(); x.moveTo(ax, ay); x.lineTo(ax + ARW, ay); x.moveTo(ax + ARW - 14, ay - 13); x.lineTo(ax + ARW, ay); x.lineTo(ax + ARW - 14, ay + 13); x.stroke(); tx += ARW + 24; }
  });
  x.restore();
}
function drawWall(s, m, tl) {
  const lt = tl - m.at, dur = m.dur ?? 1.4; if (lt < 0 || lt > dur) return;
  const p = OUT(c01(lt / 0.25)), a = c01(lt / 0.1) * c01((dur - lt) / 0.18);
  const y0 = m.y0 ?? 700, y1 = m.y1 ?? 1180, ye = y0 + (y1 - y0) * p;
  x.save(); x.globalAlpha = a; x.shadowColor = "rgba(0,0,0,0.55)"; x.shadowBlur = 10;
  x.setLineDash([22, 14]); x.strokeStyle = PAPER; x.lineWidth = 6; x.beginPath(); x.moveTo(m.x, y0); x.lineTo(m.x, ye); x.stroke(); x.setLineDash([]);
  x.fillStyle = PAPER; x.beginPath(); x.arc(m.x, ye, 10, 0, Math.PI * 2); x.fill(); x.shadowBlur = 0;
  x.font = F(700, 28); x.letterSpacing = "3px"; const lab = m.label || "DUVAR", lw = x.measureText(lab).width;
  const bw = lw + 32, bh = 52; rr(m.x - bw / 2, y0 - bh - 14, bw, bh, 10); x.fillStyle = PAPER; x.fill();
  x.fillStyle = NAVY; x.fillText(lab, m.x - lw / 2 + 1.5, y0 - 14 - 15); x.letterSpacing = "0px";
  x.restore();
}
function groupsOf(s, ws) {
  const groups = []; let ph = [];
  const flush = () => { if (!ph.length) return; const k = Math.ceil(ph.length / (s.max_words ?? CAP.maxWords)), sz = Math.ceil(ph.length / k); for (let i = 0; i < ph.length; i += sz) groups.push(ph.slice(i, i + sz)); ph = []; };
  ws.forEach((w, i) => { ph.push(i); if (/[.,;:!?⁣]$/.test(w.text)) flush(); }); flush();
  return groups;
}
function drawCaption(s, tl) {
  const ws = s.words; if (!ws.length) return;
  let ai = ws.findIndex((w) => tl >= w.start && tl < w.end);
  if (ai < 0) ai = tl < ws[0].start ? 0 : ws.length - 1;
  const g = (s._groups ??= groupsOf(s, ws)).find((gg) => gg.includes(ai));
  x.save(); x.font = F(700, CAP.size);
  const gap = 20, padX = 10;
  const parts = g.map((i) => { const m = ws[i].text.replace("⁣", "").match(/^(.*?)([.,;:!?]*)$/); return { core: m[1], punct: m[2] }; });
  const wd = parts.map((p) => ({ c: x.measureText(p.core).width, t: x.measureText(p.core + p.punct).width }));
  const tot = wd.reduce((a, b) => a + b.t, 0) + gap * (g.length - 1), sc = Math.min(1, CAP.width / tot);
  let cx = CAP.left + (CAP.width - tot * sc) / 2;
  const passive = () => { x.fillStyle = "rgba(245,247,250,0.96)"; x.shadowColor = "rgba(0,0,0,0.75)"; x.shadowBlur = 12; x.shadowOffsetY = 2; };
  g.forEach((i, k) => {
    const act = i === ai, w = wd[k].c, pr = parts[k];
    x.save(); x.translate(cx, CAP.y); x.scale(sc, sc);
    if (act) {
      x.save();
      const pop = 1 + (ws[i].red ? 0.06 : 0.03) * (1 - c01((tl - ws[i].start) / 0.12));
      x.translate(w / 2, -20); x.scale(pop, pop); x.translate(-w / 2, 20);
      const wp = wd[k].t;
      rr(-padX, -CAP.size * 0.86 - 10, wp + padX * 2, CAP.size * 1.2 + 16, 10); x.fillStyle = PAPER; x.fill(); x.fillStyle = ws[i].red ? BAD : NAVY;
      x.fillText(pr.core + pr.punct, 0, 0); x.restore();
    } else { passive(); x.fillText(pr.core + pr.punct, 0, 0); }
    x.restore();
    cx += (wd[k].t + 0 + gap) * sc;
  });
  x.restore();
}
function drawOverlay(t) {
  x.clearRect(0, 0, W, H);
  const fr = Math.round(t * FPS);
  const s = scenes.find((it) => fr < it.f0 + it.nf) || scenes.at(-1);
  const tl = (fr - s.f0) / FPS;
  grad([[0, 0.85], [0.5, 0.6], [1, 0]], 0, 640);
  grad([[0, 0], [0.33, 0.6], [1, 0.85]], 880, H);
  if (s.freeze) {
    const fa = s.freeze.at, fd = s.freeze.dur;
    const p = c01((tl - fa) / 0.2) * c01((fa + fd - tl) / 0.15);
    if (p > 0) { x.fillStyle = `rgba(8,8,10,${0.16 * p})`; x.fillRect(0, 0, W, H); }
  }
  if (s._ramp) { const R = s._ramp, p = c01((tl - R.at) / 0.15) * c01((R.at + R.dur - tl) / 0.15); if (p > 0) { x.fillStyle = `rgba(8,8,10,${0.1 * p})`; x.fillRect(0, 0, W, H); } }
  drawTitle(s, tl);
  for (const m of s.markers || []) drawWall(s, m, tl);
  for (const c of s.chips || []) drawChip(s, c, tl);
  drawCaption(s, tl);
}

if (stillAt != null) {
  if (!fs.existsSync(baseFile)) buildBase();
  const frame = path.join(buildDir, "base_still.png");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-ss", String(stillAt), "-i", baseFile, "-frames:v", "1", frame]);
  drawOverlay(stillAt);
  fs.writeFileSync(path.join(buildDir, "overlay_still.png"), await cv.encode("png"));
  const out = path.join(buildDir, `still_${stillAt}.png`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", frame, "-i", path.join(buildDir, "overlay_still.png"), "-filter_complex", "overlay", out]);
  console.log(out); process.exit(0);
}

buildBase();
const outFile = path.join(baseDir, path.basename(jsonPath, ".json") + ".mp4");
const ff = spawn("ffmpeg", ["-y", "-v", "error", "-i", baseFile, "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-",
  "-filter_complex", "[0:v][1:v]overlay=format=auto,format=yuv420p[v]", "-map", "[v]", "-map", "0:a",
  "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "copy", "-movflags", "+faststart", "-shortest", outFile], { stdio: ["pipe", "inherit", "inherit"] });
const frames = Math.round(TOTAL * FPS);
for (let f = 0; f < frames; f++) {
  drawOverlay(f / FPS);
  const d = x.getImageData(0, 0, W, H).data;
  if (!ff.stdin.write(Buffer.from(d.buffer, d.byteOffset, d.byteLength))) await new Promise((r) => ff.stdin.once("drain", r));
}
ff.stdin.end();
await new Promise((r) => ff.on("close", r));
console.log("Bitti:", outFile);
