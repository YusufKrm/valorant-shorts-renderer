import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const jsonPath = process.argv[2];
const voice = process.argv[3] || "tr-TR-AhmetNeural";
const spec = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
const outDir = path.join(path.dirname(jsonPath), "build", "vo");
fs.mkdirSync(outDir, { recursive: true });

const PHONETIC = { "peek": "pik", "aim": "eym", "Vandal": "Vandıl", "strafe": "streyf" };
const toSpoken = (t) => t.replace(/[A-Za-z]+/g, (w) => PHONETIC[w] ?? w);
const unSpoken = Object.fromEntries(Object.entries(PHONETIC).map(([k, v]) => [v, k]));
const toDisplay = (w) => w.replace(/[A-Za-z]+/g, (x) => unSpoken[x] ?? x);

const ffprobeDur = (f) =>
  parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());

const result = {};
for (const scene of spec.scenes) {
  const dir = path.join(outDir, scene.id);
  fs.mkdirSync(dir, { recursive: true });
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
  const { audioFilePath, metadataFilePath } = await tts.toFile(dir, toSpoken(scene.voiceover), { rate: "+4%" });
  const meta = JSON.parse(fs.readFileSync(metadataFilePath, "utf8")).Metadata;
  const words = meta
    .filter((m) => m.Type === "WordBoundary")
    .map((m) => ({
      text: toDisplay(m.Data.text.Text),
      start: m.Data.Offset / 1e7,
      end: (m.Data.Offset + m.Data.Duration) / 1e7,
    }));
  const original = scene.voiceover.split(/\s+/);
  let oi = 0;
  for (const w of words) {
    const norm = (s) => s.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]/gu, "");
    for (let k = oi; k < Math.min(oi + 3, original.length); k++) {
      if (norm(original[k]).startsWith(norm(w.text)) || norm(toSpoken(original[k])).startsWith(norm(toSpoken(w.text)))) {
        w.text = original[k];
        oi = k + 1;
        break;
      }
    }
  }
  result[scene.id] = { audio: path.relative(path.dirname(jsonPath), audioFilePath), duration: ffprobeDur(audioFilePath), words };
  console.log(scene.id, result[scene.id].duration.toFixed(2) + "s", words.length, "kelime");
  tts.close?.();
}
fs.writeFileSync(path.join(outDir, "vo.json"), JSON.stringify(result, null, 2));
