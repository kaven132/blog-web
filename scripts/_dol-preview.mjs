// 一次性工具：为 dol 生成预览卡图（复用 /api/og 的标题卡版式，resvg 栅格化）
// 用法: node scripts/_dol-preview.mjs <输出png路径>
import { existsSync } from "node:fs";
import { writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const outPath = process.argv[2];
if (!outPath) { console.error("用法: node scripts/_dol-preview.mjs <输出png路径>"); process.exit(1); }

const FONT_PATH = process.env.OG_FONT || "data/fonts/og-cjk.ttf";
const hasFont = existsSync(FONT_PATH);

const W = 1200, H = 630, PAD = 88, TITLE_FONT = 60;
const titleLines = hasFont ? ["欲都孤儿"] : [];
const titleText = titleLines
  .map((line, i) => `<text x="${PAD}" y="${320 + i * (TITLE_FONT + 18)}" font-family="SimHei" font-size="${TITLE_FONT}" font-weight="bold" fill="#f5f1ea">${line}</text>`)
  .join("\n  ");
const origEn = hasFont ? `<text x="${PAD}" y="392" font-family="SimHei" font-size="26" fill="#a89f96">Degrees of Lewdity · Twine/SugarCube · Lyra mod</text>` : "";
const tagChip = hasFont
  ? `<rect x="${PAD}" y="196" rx="8" width="${"网页游戏".length * 26 + 36}" height="44" fill="none" stroke="#e2543e" stroke-width="2" />
  <text x="${PAD + 18}" y="226" font-family="SimHei" font-size="24" fill="#e2543e">网页游戏</text>`
  : "";
const siteText = hasFont ? `<text x="${PAD + 22}" y="${H - 62}" font-family="SimHei" font-size="26" fill="#a89f96">kaven的个人网页</text>` : "";

const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#211e1c" />
      <stop offset="1" stop-color="#302019" />
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)" />
  <circle cx="1096" cy="72" r="230" fill="#e2543e" opacity="0.13" />
  <circle cx="64" cy="${H + 30}" r="180" fill="#e2543e" opacity="0.09" />
  <rect x="${PAD}" y="150" width="64" height="6" rx="3" fill="#e2543e" />
  ${tagChip}
  ${titleText}
  ${origEn}
  <rect x="${PAD}" y="${H - 86}" width="8" height="34" rx="3" fill="#e2543e" />
  ${siteText}
</svg>`;

const resvg = new Resvg(svg, {
  fitTo: { mode: "original" },
  font: hasFont ? { fontFiles: [FONT_PATH], loadSystemFonts: false, defaultFontFamily: "SimHei" } : { loadSystemFonts: false },
});
writeFileSync(outPath, Buffer.from(resvg.render().asPng()));
console.log("预览图已生成:", outPath, hasFont ? "(含文字)" : "(无字体，纯底图)");
