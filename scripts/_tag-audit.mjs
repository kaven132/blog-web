// 一次性诊断：解析 SWF 顶层标签，统计字体/文本标签与设备字体名（支持 Shift-JIS 解码）
// 用法: node scripts/_tag-audit.mjs <swf路径> [...更多]
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const sjis = new TextDecoder("shift-jis");

function load(path) {
  const buf = readFileSync(path);
  const sig = buf.subarray(0, 3).toString("latin1");
  let body;
  if (sig === "CWS") body = inflateSync(buf.subarray(8));
  else if (sig === "ZWS") body = inflateSync(buf.subarray(12));
  else body = buf.subarray(8);
  return body;
}

function walk(body) {
  const stats = {
    DefineText: 0, DefineEditText: 0, DefineFont: 0, DefineFont2: 0,
    DefineFont3: 0, DefineFont4: 0, DefineFontInfo: 0, DefineFontName: 0,
    fontNames: new Set(), editTextSamples: [], htmlText: [],
  };
  // SWF 头: RECT(变长) + 15bit 帧率/帧数，需按 bit 解析跳过
  let bitPos = 0;
  const readBits = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const byte = body[bitPos >> 3];
      const bit = (byte >> (7 - (bitPos & 7))) & 1;
      v = (v << 1) | bit;
      bitPos++;
    }
    return v;
  };
  const nBits = readBits(5);
  readBits(nBits * 4); // RECT 四个坐标
  bitPos = (bitPos + 7) & ~7; // 字节对齐
  bitPos += 32; // 帧率(8.8) + 帧数(16)
  let pos = bitPos >> 3;
  // 顺 tags
  while (pos + 2 <= body.length) {
    const codeAndLen = (body[pos] << 8) | body[pos + 1];
    let code = codeAndLen >> 6;
    let len = codeAndLen & 0x3f;
    pos += 2;
    if (len === 0x3f) {
      len = body.readUInt32LE(pos);
      pos += 4;
    }
    const payload = body.subarray(pos, pos + len);
    pos += len;
    switch (code) {
      case 11: case 33: stats.DefineText++; break;
      case 37: {
        stats.DefineEditText++;
        if (stats.editTextSamples.length < 3) {
          // 解析 flags（跳过 CharacterID 前的 RECT + 变长对齐）：粗解首两字节 flags
          // EditText 结构: CharacterID(2) RECT(bounds,变长bit) 对齐后 flags(2)
          let p = 2;
          const nRectBits = (payload[p] >> 3) & 0x1f;
          p += Math.ceil((5 + nRectBits * 4) / 8);
          p = payload[p] !== undefined ? p + ((p & 1) ? 1 : 0) : p; // 对齐近似
          const f1 = payload[p], f2 = payload[p + 1];
          const hasFont = (f1 & 0x80) !== 0, hasText = (f1 & 0x01) !== 0;
          const html = (f2 & 0x04) !== 0, useOutlines = (f2 & 0x02) !== 0;
          stats.editTextSamples.push(`hasFont=${hasFont} hasText=${hasText} html=${html} useOutlines=${useOutlines}`);
        }
        break;
      }
      case 10: stats.DefineFont++; break;
      case 62: stats.DefineFont2++; break;
      case 75: stats.DefineFont3++; break;
      case 91: stats.DefineFont4++; break;
      case 13: {
        stats.DefineFontInfo++;
        // FontID(2) + 字体名：先跳 2 字节，读 len8/len16 取决于 code 62? FontInfo: FontID+1byte len(ShiftJIS 名)
        const nameLen = payload[2];
        try { stats.fontNames.add(sjis.decode(payload.subarray(3, 3 + nameLen))); } catch {}
        break;
      }
      case 88: {
        stats.DefineFontName++;
        const nameLen = (payload[2] << 8) | payload[3];
        try { stats.fontNames.add(new TextDecoder().decode(payload.subarray(4, 4 + nameLen))); } catch {}
        break;
      }
    }
  }
  return stats;
}

for (const p of process.argv.slice(2)) {
  const body = load(p);
  const s = walk(body);
  console.log(`\n=== ${p.split(/[\\/]/).pop()} ===`);
  console.log(`文本: DefineText=${s.DefineText} DefineEditText=${s.DefineEditText}`);
  console.log(`字体: DefineFont=${s.DefineFont} DF2=${s.DefineFont2} DF3=${s.DefineFont3} DF4=${s.DefineFont4} | FontInfo=${s.DefineFontInfo} FontName=${s.DefineFontName}`);
  console.log(`设备字体名: ${[...s.fontNames].join(", ") || "无"}`);
  if (s.editTextSamples.length) console.log(`EditText 采样: ${s.editTextSamples.join(" | ")}`);
}
