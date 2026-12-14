import assert from "node:assert/strict";
import test from "node:test";
import {
  buildInsertColumnRequest,
  buildStyledAppendPlan,
  groupTranslationJobs,
  planLanguageSheetAddition,
} from "../src/lib/language-sheet-layout.js";
import {
  extractLanguageTagFromHeader,
  isSourceLanguageTag,
} from "../src/lib/language-metadata.js";

const getLanguageTag = (value) => extractLanguageTagFromHeader(value) ?? undefined;

function fixture() {
  const headers = ["分类", "序号", "FAQ问题", "关键词（rag）", "相似问法（rag）", "FAQ回答", "阈值", "注意"];
  const sourceRows = [
    headers,
    ["账户登录", 1, "如何登录？", "账号登录", "怎样登录？", "请使用邮箱登录。", 0.85, "内部备注不翻译"],
    ["账户登录", 2, "忘记密码怎么办？", "忘记密码", "无法登录怎么办？", "请在登录页点击重置密码。", 0.85, ""],
  ];
  const thaiRows = [
    headers,
    ["การเข้าสู่ระบบบัญชี", 1, "เข้าสู่ระบบอย่างไร?", "เข้าสู่ระบบบัญชี", "ฉันจะเข้าสู่ระบบได้อย่างไร?", "โปรดเข้าสู่ระบบด้วยอีเมล", 0.85, "内部备注不翻译"],
    ["การเข้าสู่ระบบบัญชี", 2, "ลืมรหัสผ่านต้องทำอย่างไร?", "ลืมรหัสผ่าน", "ไม่สามารถเข้าสู่ระบบได้ต้องทำอย่างไร?", "โปรดคลิกรีเซ็ตรหัสผ่านในหน้าเข้าสู่ระบบ", 0.85, ""],
  ];
  return {
    sheets: [
      { sheet_id: "source-id", title: "zh-Hans", grid_properties: { row_count: 3, column_count: 8 } },
      { sheet_id: "thai-id", title: "th", grid_properties: { row_count: 3, column_count: 8 } },
    ],
    rowsBySheetId: new Map([["source-id", sourceRows], ["thai-id", thaiRows]]),
  };
}

test("按语种分 Sheet 的文档会从中文源 Sheet 规划新语种 Sheet 和译文单元格", () => {
  const data = fixture();
  const plan = planLanguageSheetAddition({
    sheets: data.sheets,
    rowsBySheetId: data.rowsBySheetId,
    languageTag: "el",
    getLanguageTag,
    isSourceLanguageTag,
  });

  assert.equal(plan.sourceSheet.sheet_id, "source-id");
  assert.equal(plan.targetSheet, null);
  assert.equal(plan.targetSheetTitle, "el");
  assert.deepEqual(plan.translatedColumns.map((column) => column.index), [0, 2, 3, 4, 5]);
  assert.equal(plan.jobs.length, 10);
  assert.ok(plan.jobs.every((job) => job.sourceText && job.columnIndex !== 7));
});

test("目标语种 Sheet 已存在时复用它，不再规划重复 Sheet", () => {
  const data = fixture();
  data.sheets.push({ sheet_id: "greek-id", title: "el", grid_properties: { row_count: 3, column_count: 8 } });
  data.rowsBySheetId.set("greek-id", data.rowsBySheetId.get("source-id"));

  const plan = planLanguageSheetAddition({
    sheets: data.sheets,
    rowsBySheetId: data.rowsBySheetId,
    languageTag: "el",
    getLanguageTag,
    isSourceLanguageTag,
  });

  assert.equal(plan.targetSheet.sheet_id, "greek-id");
  assert.equal(plan.targetSheetTitle, "el");
});

test("没有同结构的已翻译语言 Sheet 时不误判为按语种分 Sheet 布局", () => {
  const data = fixture();
  data.sheets = [data.sheets[0]];
  data.rowsBySheetId = new Map([["source-id", data.rowsBySheetId.get("source-id")]]);

  const plan = planLanguageSheetAddition({
    sheets: data.sheets,
    rowsBySheetId: data.rowsBySheetId,
    languageTag: "el",
    getLanguageTag,
    isSourceLanguageTag,
  });

  assert.equal(plan, null);
});

test("语言 Sheet 尾部额外的空列不影响结构识别", () => {
  const data = fixture();
  const peerRows = data.rowsBySheetId.get("thai-id").map((row) => [...row, "", ""]);
  data.rowsBySheetId.set("thai-id", peerRows);
  const plan = planLanguageSheetAddition({
    sheets: data.sheets,
    rowsBySheetId: data.rowsBySheetId,
    languageTag: "el",
    getLanguageTag,
    isSourceLanguageTag,
  });
  assert.ok(plan);
  assert.deepEqual(plan.translatedColumns.map((column) => column.index), [0, 2, 3, 4, 5]);
});

test("新建 Sheet 保留 BCP 47 标签的大小写", () => {
  const data = fixture();
  const plan = planLanguageSheetAddition({
    sheets: data.sheets,
    rowsBySheetId: data.rowsBySheetId,
    languageTag: "fr-CA",
    getLanguageTag,
    isSourceLanguageTag,
  });
  assert.equal(plan.targetSheetTitle, "fr-CA");
});

test("新列显式继承左侧既有语言列格式", () => {
  assert.deepEqual(buildInsertColumnRequest("sheet-1", 7), {
    dimension: {
      sheetId: "sheet-1",
      majorDimension: "COLUMNS",
      startIndex: 7,
      endIndex: 8,
    },
    inheritStyle: "BEFORE",
  });
});

test("表格边缘没有空列时，先留出位置继承格式，再移除临时尾列", () => {
  assert.deepEqual(buildStyledAppendPlan(28, 28), {
    appendCount: 2,
    insertAt: 28,
    removeStartIndex: 29,
    removeEndIndex: 31,
  });
});

test("重复分类文案只生成一次译文，回填时仍保留每个原始行", () => {
  const jobs = groupTranslationJobs([
    { rowNumber: 2, columnIndex: 0, sourceText: "账户登录", deterministicValue: "" },
    { rowNumber: 3, columnIndex: 0, sourceText: "账户登录", deterministicValue: "" },
    { rowNumber: 4, columnIndex: 2, sourceText: "账户登录", deterministicValue: "" },
  ]);

  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs[0].jobs.map((job) => job.rowNumber), [2, 3]);
  assert.equal(jobs[1].representative.columnIndex, 2);
});

test("按语种分表时同中文不同英文不能共享译文", () => {
  const jobs = ["Open", "Turn on"].map(englishSource => ({sourceText: "打开", englishSource, columnIndex: 2}));
  assert.equal(groupTranslationJobs(jobs).length, 2);
});
