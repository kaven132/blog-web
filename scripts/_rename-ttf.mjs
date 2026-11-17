// 一次性工具：改 TTF 内部家族名为 "_ゴシック"（重写 name 表，Windows UTF-16 记录）
// 用法: node scripts/_rename-ttf.mjs <in.ttf> <out.ttf>
import { readFileSync, writeFileSync } from "node:fs";

const [, , src, dst] = process.argv;
const buf = readFileSync(src);
const numTables = buf.readUInt16BE(4);

// 找 name 表目录项
let nameOff = -1, nameLen = -1, nameIdx = -1;
const tables = [];
for (let i = 0; i < numTables; i++) {
  const o = 12 + i * 16;
  const tag = buf.subarray(o, o + 4).toString("latin1");
  const off = buf.readUInt32BE(o + 8);
  const len = buf.readUInt32BE(o + 12);
  tables.push({ tag, off, len });
  if (tag === "name") { nameOff = off; nameLen = len; nameIdx = o; }
}
if (nameOff < 0) { console.error("无 name 表"); process.exit(1); }

// 构造新 name 表：仅 Windows UTF-16BE 记录（platform 3, encoding 1, lang 0x409 + 0x411 各一份）
const FAMILY = "_ゴシック";
const utf16 = (s) => Buffer.from(s, "UTF-16LE").swap16(); // UTF-16BE
const records = [
  { id: 1, s: FAMILY },        // 家族名
  { id: 2, s: "Regular" },     // 子家族
  { id: 3, s: FAMILY },        // 唯一名
  { id: 4, s: FAMILY },        // 全名
  { id: 6, s: "_Gothic-JP" },  // PostScript 名（ASCII）
  { id: 16, s: FAMILY },       // 首选家族
];
for (const lang of [0x409, 0x411]) records.push(...records.filter((r) => true).map((r) => ({ ...r, lang })));
// 去重（上面 push 了一遍 409+411 各份）
const recs = [];
for (const id of [1, 2, 3, 4, 6, 16]) {
  for (const lang of [0x409, 0x411]) {
    const r = records.find((x) => x.id === id);
    recs.push({ nameID: id, lang, str: r.s });
  }
}
const strPool = [];
let strOff = 0;
const built = recs.map((r) => {
  const b = utf16(r.str);
  const rec = { ...r, len: b.length, off: strOff, buf: b };
  strOff += b.length;
  strPool.push(b);
  return rec;
});
const headerLen = 6 + built.length * 12;
const tableLen = headerLen + strOff;
const nameTable = Buffer.alloc(tableLen);
nameTable.writeUInt16BE(0, 0);
nameTable.writeUInt16BE(built.length, 2);
nameTable.writeUInt16BE(headerLen, 4);
built.forEach((r, i) => {
  const o = 6 + i * 12;
  nameTable.writeUInt16BE(3, o);           // platformID: Windows
  nameTable.writeUInt16BE(1, o + 2);       // encodingID: UTF-16
  nameTable.writeUInt16BE(r.lang, o + 4);  // languageID
  nameTable.writeUInt16BE(r.nameID, o + 6);
  nameTable.writeUInt16BE(r.len, o + 8);
  nameTable.writeUInt16BE(r.off, o + 10);
});
let p = headerLen;
for (const b of strPool) { b.copy(nameTable, p); p += b.length; }

// 落位：新表小于等于原表 → 原位写 + 补零 + 改目录长度；否则追加到文件尾
const out = Buffer.from(buf);
if (tableLen <= nameLen) {
  nameTable.copy(out, nameOff);
  for (let i = tableLen; i < nameLen; i++) out[nameOff + i] = 0;
  out.writeUInt32BE(tableLen, nameIdx + 12);
} else {
  const newOff = out.length;
  const padded = Buffer.alloc(newOff + tableLen);
  out.copy(padded, 0);
  nameTable.copy(padded, newOff);
  padded.writeUInt32BE(newOff, nameIdx + 8);
  padded.writeUInt32BE(tableLen, nameIdx + 12);
  writeFileSync(dst, padded);
  console.log(`旧表 ${nameLen}B -> 新表 ${tableLen}B（尾部追加）`);
  console.log("完成:", dst);
  process.exit(0);
}
writeFileSync(dst, out);
console.log(`旧表 ${nameLen}B -> 新表 ${tableLen}B（原位替换）`);
console.log("完成:", dst);
