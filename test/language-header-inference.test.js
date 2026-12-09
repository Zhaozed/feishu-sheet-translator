import assert from "node:assert/strict";
import test from "node:test";
import {
  getPlainLanguageTag,
  resolveUnknownLanguageHeaders,
} from "../src/lib/language-header-inference.js";

test("内置别名直接识别捷克语和台湾繁体中文", async () => {
  assert.equal(getPlainLanguageTag("捷克语"), "cs");
  assert.equal(getPlainLanguageTag("捷克語"), "cs");
  assert.equal(getPlainLanguageTag("繁体中文-台湾"), "zh-TW");
  assert.equal(getPlainLanguageTag("繁體中文-台灣"), "zh-TW");

  await resolveUnknownLanguageHeaders(["捷克语", "繁体中文-台湾"], {
    getKnownTag: getPlainLanguageTag,
    classify: async () => assert.fail("内置别名不应调用模型"),
  });
});

test("模型补位可将其他未内置的语种名称映射到规范标签", async () => {
  const result = await resolveUnknownLanguageHeaders(
    ["Čeština", "台灣正體中文", "Čeština"],
    {
      getKnownTag: getPlainLanguageTag,
      classify: async (headers) => {
        assert.deepEqual(headers, ["Čeština", "台灣正體中文"]);
        return [
          { header: "Čeština", is_language: true, language_tag: "cs", confidence: 0.99 },
          { header: "台灣正體中文", is_language: true, language_tag: "zh-TW", confidence: 0.98 },
        ];
      },
    },
  );

  assert.equal(result.get("čeština"), "cs");
  assert.equal(result.get("台灣正體中文"), "zh-TW");
});

test("已知语种不请求模型，普通列、低置信度和无效语言标签不会被接受", async () => {
  let requested = [];
  const result = await resolveUnknownLanguageHeaders(
    ["英语", "版本号", "来源", "不确定语言"],
    {
      getKnownTag: (header) => header === "英语" ? "en" : undefined,
      classify: async (headers) => {
        requested = headers;
        return [
          { header: "版本号", is_language: true, language_tag: "en", confidence: 0.99 },
          { header: "来源", is_language: false, language_tag: null, confidence: 0.99 },
          { header: "不确定语言", is_language: true, language_tag: "cs", confidence: 0.55 },
          { header: "不确定语言", is_language: true, language_tag: "cs", confidence: 0.99 },
          { header: "不确定语言", is_language: true, language_tag: "el", confidence: 0.99 },
          { header: "其他", is_language: true, language_tag: "de", confidence: 1 },
          { header: "", is_language: true, language_tag: "a", confidence: 1 },
        ];
      },
    },
  );

  assert.deepEqual(requested, ["不确定语言"]);
  assert.equal(result.size, 3);
  assert.equal(result.get("版本号"), null);
  assert.equal(result.get("来源"), null);
  assert.equal(result.get("不确定语言"), null);
});

test("所有表头均已知时不调用模型", async () => {
  const result = await resolveUnknownLanguageHeaders(["English", "Français"], {
    getKnownTag: (header) => header === "English" ? "en" : "fr",
    classify: async () => assert.fail("已知表头不应调用模型"),
  });

  assert.equal(result.size, 0);
});
