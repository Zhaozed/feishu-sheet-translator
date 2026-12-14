import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTranslationReferenceContext,
  chooseReferenceSheets,
  combineTranslationReferenceContexts,
  findExactReferenceTranslation,
  parseReferenceSheetDecision,
  findReferenceSheet,
  getReferenceRowKey,
  resolveReferenceSheetSelection,
} from "../src/lib/translation-reference-context.js";

const getLanguageTag = (header) => String(header).match(/\((?:语言标签)?([^)]*)\)/)?.[1] ?? "";

test("matches an update sheet to its same-product-area source sheet", () => {
  const reference = { sheet_id: "desktop", title: "电脑端" };
  assert.equal(
    findReferenceSheet({ sheet_id: "updates", title: "电脑端更新" }, [reference]),
    reference,
  );
  assert.equal(findReferenceSheet({ sheet_id: "other", title: "活动更新" }, [reference]), null);
  assert.equal(
    findReferenceSheet({ sheet_id: "updates", title: "电脑端更新" }, [
      reference,
      { sheet_id: "duplicate", title: "电脑端" },
    ]),
    null,
  );
});

test("uses only model-selected related sheets from the same workbook", () => {
  const current = { sheet_id: "updates", title: "更新公告" };
  const selected = chooseReferenceSheets(current, [
    { sheet_id: "updates", title: "更新公告" },
    { sheet_id: "desktop", title: "电脑端" },
    { sheet_id: "mobile", title: "手机端" },
  ], ["desktop", "missing", "desktop"]);
  assert.deepEqual(selected.map((sheet) => sheet.title), ["电脑端"]);
});

test("validates the model's search decision and rejects unknown sheets", () => {
  const candidates = [{ sheet_id: "desktop" }, { sheet_id: "mobile" }];
  assert.deepEqual(parseReferenceSheetDecision(
    '{"should_search":true,"sheet_ids":["desktop","unknown","desktop"]}',
    candidates,
  ), { shouldSearch: true, sheetIds: ["desktop"] });
  assert.deepEqual(parseReferenceSheetDecision(
    '{"should_search":false,"sheet_ids":[]}', candidates,
  ), { shouldSearch: false, sheetIds: [] });
  assert.equal(parseReferenceSheetDecision("not json", candidates), null);
});

test("falls back to a unique matching product sheet when AI requests search without valid IDs", () => {
  const current = { sheet_id: "update", title: "电脑端更新" };
  const desktop = { sheet_id: "desktop", title: "电脑端" };
  assert.deepEqual(resolveReferenceSheetSelection({
    currentSheet: current,
    candidateSheets: [desktop],
    decision: { shouldSearch: true, sheetIds: [] },
  }), [desktop]);
  assert.deepEqual(resolveReferenceSheetSelection({
    currentSheet: current,
    candidateSheets: [desktop],
    decision: { shouldSearch: false, sheetIds: ["desktop"] },
  }), []);
});

test("combines relevant table references within a bounded prompt size", () => {
  assert.equal(combineTranslationReferenceContexts(["desktop refs", "mobile refs"]), "desktop refs\n\nmobile refs");
  assert.equal(combineTranslationReferenceContexts(["x".repeat(10)], 4), "xxxx");
});

test("reuses a unique exact source translation and refuses conflicting canonical values", () => {
  const reference = {
    headers: ["简体中文(语言标签zh-Hans)", "English(语言标签en)", "Czech(语言标签cs)"],
    rows: [
      ["简体中文(语言标签zh-Hans)", "English(语言标签en)", "Czech(语言标签cs)"],
      ["工作管理", "Workspace", "Pracovní prostor"],
    ],
    headerRowNumber: 1,
  };
  const args = { references: [reference], sourceText: "工作管理", languageTag: "en", getLanguageTag };
  assert.equal(findExactReferenceTranslation(args), "Workspace");
  assert.equal(findExactReferenceTranslation({ ...args, languageTag: "cs" }), "Pracovní prostor");
  assert.equal(findExactReferenceTranslation({
    ...args,
    references: [reference, { ...reference, rows: [...reference.rows, ["工作管理", "Work management", "Pracovní prostor"]] }],
  }), "");
});

test("recognizes Win-key and selects exact canonical terminology reference", () => {
  const headers = ["Win-key", "简体中文(语言标签zh-Hans)", "English(语言标签en)", "Czech(语言标签cs)"];
  const masterRow = ["kDailyWork", "工作管理", "Workspace", "Pracovní prostor"];
  const sourceText = "本次更新：新增工作管理，统一查看相关文档。";
  assert.equal(getReferenceRowKey(headers, masterRow), "kDailyWork");
  const context = buildTranslationReferenceContext({
    referenceTitle: "电脑端",
    headers,
    rows: [headers, masterRow],
    headerRowNumber: 1,
    sourceText,
    rowKey: "kDailyWork",
    languageTag: "cs",
    getLanguageTag,
  });
  assert.match(context, /Chinese: 工作管理/);
  assert.match(context, /English: Workspace/);
  assert.match(context, /Existing cs wording: Pracovní prostor/);
});

test("omits matches without usable English and locale references", () => {
  const context = buildTranslationReferenceContext({
    referenceTitle: "电脑端",
    headers: ["zh-Hans", "cs"],
    rows: [["zh-Hans", "cs"], ["工作管理", "Pracovní prostor"]],
    headerRowNumber: 1,
    sourceText: "工作管理",
    languageTag: "cs",
    getLanguageTag: (header) => header,
  });
  assert.equal(context, "");
});

test("小语种只按英文匹配术语，不携带旧中文或同 key 的旧含义", () => {
  const headers = ["Win-key", "zh-Hans", "en", "cs"];
  const context = buildTranslationReferenceContext({
    referenceTitle: "Desktop", headers, rows: [headers,
      ["key", "旧文案", "Work management", "Old translation"],
      ["other", "工作管理", "Workspace", "Pracovní prostor"]],
    headerRowNumber: 1, sourceText: "Open Workspace", rowKey: "key",
    englishInput: true, languageTag: "cs", getLanguageTag: h => h,
  });
  assert.match(context, /Pracovní prostor/);
  assert.doesNotMatch(context, /工作管理|旧文案|Work management|Old translation/);
});
