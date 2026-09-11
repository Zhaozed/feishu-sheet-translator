import test from "node:test";
import assert from "node:assert/strict";
import {
  buildChineseVariantRetryInstruction,
  findCantoneseMarkers,
  findChineseVariantIssues,
  findRegionTermIssues,
  findSimplifiedCharacters,
} from "../src/lib/chinese-variant-check.js";

test("简体字被识别出来", () => {
  assert.deepEqual(findSimplifiedCharacters("密码错误，请重试"), ["码", "错", "误", "请", "试"]);
});

test("简繁同形字不误报", () => {
  // 型/底/店/打/挺/挪/挨/挫/剪/割 … 在繁体中同样合法，历史上曾被误列。
  for (const text of ["帳號類型不支援", "底部商店", "打挺挪挨挫剪割剩副唇愧坡惰"]) {
    assert.deepEqual(findSimplifiedCharacters(text), [], text);
  }
});

test("繁体常用字不误报", () => {
  // 后/面/里/台/只 等在繁体中合法，不能因为简体也用就报错。
  assert.deepEqual(findChineseVariantIssues("皇后之後，台面只有一個", "TW"), []);
});

test("粤语口语被识别出来", () => {
  assert.deepEqual(findCantoneseMarkers("呢個帳戶已被鎖定，請稍後再試。"), ["呢個"]);
  assert.deepEqual(findCantoneseMarkers("你嘅登入已過期"), ["嘅"]);
  assert.deepEqual(findCantoneseMarkers("而家無法完成呢項操作"), ["而家"]);
});

test("大陆/港式用词在台湾变体下被识别出来", () => {
  const issues = findRegionTermIssues("請在軟件中檢查網絡並查看視頻", "TW");
  assert.deepEqual(issues.map((item) => item.term), ["軟件", "網絡", "視頻"]);
  assert.equal(issues[0].expected, "軟體");
});

test("合格的台湾繁体译文零问题", () => {
  const good = [
    "密碼錯誤，請重試",
    "該信箱尚未註冊",
    "此帳號已存在",
    "登入已失效，請重新登入",
    "資料異常，請稍後重試",
    "請求逾時，請檢查網路後重試",
    "取得使用者資訊失敗，請稍後重試",
    "授權重新整理失敗，請重新授權",
    "請先上傳臉部照片",
    "請10分鐘後重試",
  ];
  for (const text of good) {
    assert.deepEqual(findChineseVariantIssues(text, "TW"), [], text);
  }
});

test("粤语旧译文会被拦下", () => {
  const issues = findChineseVariantIssues("而家無法完成呢項操作，請稍後再試。", "TW");
  assert.ok(issues.some((issue) => issue.includes("粤语")), issues.join("；"));
});

test("非中文变体不做检查", () => {
  assert.deepEqual(findChineseVariantIssues("Please try again", ""), []);
  assert.deepEqual(findChineseVariantIssues("Please try again", null), []);
  assert.deepEqual(findChineseVariantIssues("ソフトウェアを確認してください", ""), []);
});

test("zh-HK 不把粤语当问题，但会拦台式用词", () => {
  assert.deepEqual(findChineseVariantIssues("呢個帳戶已被鎖定", "HK"), []);
  const issues = findChineseVariantIssues("請檢查軟體與網路", "HK");
  assert.ok(issues[0].includes("地区用词不符") && issues[0].includes("軟體→軟件"), issues.join("；"));
});

test("重试指令包含具体问题且要求只输出译文", () => {
  const instruction = buildChineseVariantRetryInstruction(["混入简体字：请"]);
  assert.ok(instruction.includes("混入简体字：请"));
  assert.ok(instruction.includes("Return only the corrected final translation"));
});
