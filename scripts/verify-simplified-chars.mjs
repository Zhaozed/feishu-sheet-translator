#!/usr/bin/env node
// Regenerates the SIMPLIFIED_ONLY character table in
// src/lib/chinese-variant-check.js and verifies every entry really is a
// Simplified-only character.
//
// Why: a hand-written list silently drifts — characters such as 型/底/店/打
// are identical in Simplified and Traditional, and flagging them makes the
// locale check reject perfectly good zh-TW output and waste a model retry.
// OpenCC's Simplified→Traditional converter is the authority: a character is
// Simplified-only iff converting it changes it.
//
// Usage (OpenCC is a verification-only tool, deliberately NOT a runtime dep):
//   npm i --no-save opencc-js && node scripts/verify-simplified-chars.mjs
// Add extra candidates with --add "<chars>"; they go through the same filter.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = resolve(root, "src/lib/chinese-variant-check.js");

// Characters that OpenCC converts but that are ALSO valid Traditional with a
// different reading or usage (后=皇后, 面=面孔, 里=千里, 台=台灣, 只=隻 vs 只,
// 几=茶几, 吁=長吁 …). Flagging them would reject correct zh-TW copy.
const POLYSEMOUS_KEEP =
  "后干面里只台系云斗准别于丰卜冲沈姜涂愿丑松咸采苹范藉折卷表征吁夸杰着几辟蒙升污岳才借";
// 复/决/并/挂/扑/担/据/筑 stay in the table on purpose: each is a classical
// variant that never appears in modern Taiwanese product copy, while its
// Simplified slip-through is common.
const KEEP_ANYWAY = "复决并挂扑担据筑";

const POLYSEMOUS = new Set(
  Array.from(POLYSEMOUS_KEEP).filter((c) => !KEEP_ANYWAY.includes(c)),
);

let OpenCC;
try {
  OpenCC = createRequire(import.meta.url)("opencc-js");
} catch {
  console.error("opencc-js is required: npm i --no-save opencc-js");
  process.exit(1);
}
const s2t = OpenCC.Converter({ from: "cn", to: "tw" });

const source = readFileSync(target, "utf8");
const start = source.indexOf("const SIMPLIFIED_ONLY = [");
const end = source.indexOf('].join("");', start);
if (start < 0 || end < 0) throw new Error("SIMPLIFIED_ONLY block not found");

const current = Array.from(
  source
    .slice(start, end)
    .match(/"[\s\S]*?"/g)
    .map((chunk) => chunk.slice(1, -1))
    .join(""),
);
const addIndex = process.argv.indexOf("--add");
const extra = addIndex >= 0 ? Array.from(process.argv[addIndex + 1] ?? "") : [];

const seen = new Set();
const kept = [];
const droppedShared = [];
const droppedPolysemous = [];
for (const char of [...current, ...extra]) {
  if (seen.has(char)) continue;
  seen.add(char);
  if (s2t(char) === char) droppedShared.push(char);
  else if (POLYSEMOUS.has(char)) droppedPolysemous.push(char);
  else kept.push(char);
}

const PER_LINE = 13;
const lines = [];
for (let i = 0; i < kept.length; i += PER_LINE) {
  lines.push(`  ${kept.slice(i, i + PER_LINE).map((c) => `"${c}"`).join(", ")},`);
}
const block = `const SIMPLIFIED_ONLY = [\n${lines.join("\n")}\n].join("");`;
writeFileSync(target, source.slice(0, start) + block + source.slice(end + '].join("");'.length));

console.log(`verified ${kept.length} Simplified-only characters -> ${target}`);
console.log(`dropped ${droppedShared.length} also-valid-Traditional: ${droppedShared.join("") || "(none)"}`);
console.log(`dropped ${droppedPolysemous.length} polysemous: ${droppedPolysemous.join("") || "(none)"}`);
