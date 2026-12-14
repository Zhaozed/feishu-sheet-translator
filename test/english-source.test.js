import test from "node:test";
import assert from "node:assert/strict";
import { planRows, translateJobs } from "../src/lib/english-source.js";

const group = {
  sourceColumn: 0,
  columns: ["en", "fr", "cs"].map((tag, i) => ({ index: i + 1, tag })),
};
const translate = async (job, tag, text) => tag + ":" + text;

test("按英文更新只写小语种，同中文不同英文不能串行复用", async () => {
  const rows = [["打开", "Open", "旧"], ["打开", "Turn on", "旧"], ["", "Enable"]];
  const jobs = planRows([group], rows, 13, true);
  const results = await translateJobs(jobs, translate);
  assert.deepEqual(results.map(r => [r.rowNumber, r.index, r.translation]), [
    [13, 2, "fr:Open"], [13, 3, "cs:Open"],
    [14, 2, "fr:Turn on"], [14, 3, "cs:Turn on"],
    [15, 2, "fr:Enable"], [15, 3, "cs:Enable"],
  ]);
});

test("英文为空时仅生成一次，补空不动旧译文，更新则重译全部小语种", async () => {
  for (const update of [false, true]) {
    let count = 0;
    const jobs = planRows([group], [["工作管理", "", "Ancien"]], 2, update);
    const results = await translateJobs(jobs, async (job, tag, input) => {
      if (tag === "en") { count++; return "Workspace"; }
      return translate(job, tag, input);
    });
    assert.equal(count, 1);
    assert.deepEqual(results.map(r => r.translation), update
      ? ["Workspace", "fr:Workspace", "cs:Workspace"] : ["Workspace", "cs:Workspace"]);
  }
});

test("英文生成失败不允许把中文直接发给小语种", async () => {
  const calls = [];
  const results = await translateJobs(planRows([group], [["文案"]], 2, true), async (_, tag) => {
    calls.push(tag);
    throw new Error("failed");
  });
  assert.deepEqual(calls, ["en"]);
  assert.ok(results.every(r => r.error && !r.translation));
});

test("字段组互相独立，保护地区英文，写回前拦截英文和表头改动", async () => {
  const body = { sourceColumn: 4, columns: [{ index: 5, tag: "en-GB" }, { index: 6, tag: "cs" }] };
  const row = ["标题", "Title", "old", "old", "内容", "Body", "old"];
  const results = await translateJobs(planRows([group, body], [row], 2, true), translate);
  assert.deepEqual(results.map(r => r.translation), ["fr:Title", "cs:Title", "cs:Body"]);
  const { checkRows } = await import("../src/lib/english-source.js");
  const headers = ["zh", "en", "fr", "cs", "body_zh", "body_en", "body_cs"];
  assert.throws(() => checkRows(headers, [row], headers, [[...row.slice(0, 5), "Edited"]], 2), /第2行/);
  assert.throws(() => checkRows(headers, [row], headers.slice(1), [row], 2), /表头/);
});
