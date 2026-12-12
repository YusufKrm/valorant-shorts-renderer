import { GlobalFonts } from "@napi-rs/canvas";
const p = "node_modules/@fontsource/playfair-display/files/";
console.log("woff", GlobalFonts.registerFromPath(p + "playfair-display-latin-700-normal.woff", "T1"));
console.log("woff2", GlobalFonts.registerFromPath(p + "playfair-display-latin-700-normal.woff2", "T2"));
console.log(GlobalFonts.families.filter(f => f.family.startsWith("T")).map(f => f.family));
