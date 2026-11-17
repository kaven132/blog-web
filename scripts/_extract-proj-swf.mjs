// 一次性工具：从 Flash 投影器 EXE 中抽取内嵌主 SWF（扫描 FWS/CWS/ZWS 头，按 header 长度截取）
// 用法: node scripts/_extract-proj-swf.mjs <exe路径> <输出swf路径>
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const [, , exePath, outPath] = process.argv;
const buf = readFileSync(exePath);

// 扫所有 SWF 签名位置
const sigs = ["FWS", "CWS", "ZWS"];
const cands = [];
for (let i = 0; i < buf.length - 8; i++) {
  const sig = buf.subarray(i, i + 3).toString("latin1");
  if (sigs.includes(sig)) {
    // SWF 头: 3 sig + 1 version + 4 filelength(LE)
    const declared = buf.readUInt32LE(i + 4);
    if (declared > 1000 && i + declared <= buf.length) {
      cands.push({ off: i, declared });
    }
  }
}
console.log("候选 SWF:", JSON.stringify(cands));

// 取能通过解压校验的最后一个（投影器把主影片追加在 stub 之后）
let chosen = null;
for (const c of [...cands].reverse()) {
  try {
    const swf = buf.subarray(c.off, c.off + c.declared);
    const sig = swf.subarray(0, 3).toString("latin1");
    if (sig === "CWS" || sig === "ZWS") inflateSync(swf.subarray(8)); // 解压成功 = 头长度可信
    chosen = { ...c, sig };
    break;
  } catch {
    // 长度不可信，试上一个候选
  }
}
if (!chosen) {
  console.error("未找到可信内嵌 SWF");
  process.exit(1);
}
const swf = buf.subarray(chosen.off, chosen.off + chosen.declared);
writeFileSync(outPath, swf);
console.log(`抽出: 签名 ${chosen.sig} @0x${chosen.off.toString(16)} 共 ${(chosen.declared / 1024 / 1024).toFixed(1)}MB -> ${outPath}`);
