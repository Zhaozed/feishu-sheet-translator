import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeLanguageGroups,
  buildLanguageHeader,
  buildLanguageSuffixForSheet,
  extractLanguageHeaderParts,
  extractLanguageTagFromHeader,
  getLanguageCellValue,
  getLanguageSelfName,
  countColumnShift,
  inferLanguageHeaderFormatter,
  isLanguageMetadataRow,
  isSourceLanguageTag,
} from "../src/lib/language-metadata.js";

test("识别语言代码行", () => {
  assert.equal(isLanguageMetadataRow("zh-Hans", ["en", "fr", "de"]), true);
  assert.equal(isLanguageMetadataRow("zh", ["en", "fr", "de"]), true);
  assert.equal(
    isLanguageMetadataRow("登录成功", ["Login successful", "Connexion réussie"]),
    false,
  );
});

test("优先使用表格代码特殊值", () => {
  assert.equal(getLanguageCellValue("th", [{ tag: "th", sheetValue: "Th" }]), "Th");
  assert.equal(getLanguageCellValue("fr", []), "fr");
});

test("从带语言代码后缀的表头提取语言标签", () => {
  const cases = {
    title_zh: "zh",
    title_en: "en",
    title_tr: "tr",
    title_ja: "ja",
    title_ft: "zh-Hant",
    title_ru: "ru",
    title_ko: "ko",
    title_ar: "ar",
    title_de: "de",
    title_pl: "pl",
    title_pt: "pt",
    title_es: "es",
    title_pt_br: "pt-BR",
    title_hr: "hr",
    title_sl: "sl",
    title_el: "el",
    title_sv: "sv",
    title_he: "he",
    title_it: "it",
    title_fr: "fr",
    title_th: "th",
    title_zh_cn: "zh-CN",
    title_en_us: "en-US",
    title_zh_tw: "zh-TW",
    title_cn: "zh-Hans",
    "pt-BR": "pt-BR",
    zh: "zh",
    "zh-Hans": "zh-Hans",
  };
  for (const [header, expected] of Object.entries(cases)) {
    assert.equal(
      extractLanguageTagFromHeader(header),
      expected,
      `${header} 应解析为 ${expected}`,
    );
  }
});

test("非语言列不应被误识别", () => {
  const nonLanguage = [
    "timbre_id",
    "type",
    "timbre_type",
    "user_id",
    "seq_no",
    "locale",
    "key",
    "name",
    "description",
    "title",
    "english",
    "简体中文",
    "繁体中文",
    "is_new",
    "is_card",
    "is_recommend_card",
    "opt_count",
    "recommend_opt",
    "loona_control_order",
    "cover_rive",
    "card_sort",
    "",
  ];
  for (const header of nonLanguage) {
    assert.equal(extractLanguageTagFromHeader(header), null, `${header} 不应被识别为语言列`);
  }
});

test("简体中文源语言标签识别", () => {
  assert.equal(isSourceLanguageTag("zh"), true);
  assert.equal(isSourceLanguageTag("zh-Hans"), true);
  assert.equal(isSourceLanguageTag("zh-CN"), true);
  assert.equal(isSourceLanguageTag("zh-tw"), false);
  assert.equal(isSourceLanguageTag("zh-Hant"), false);
  assert.equal(isSourceLanguageTag("ft"), false);
  assert.equal(isSourceLanguageTag("en"), false);
});

test("裸语言代码表头能被识别", () => {
  for (const code of ["sv", "tr", "th", "en", "ja"]) {
    assert.equal(extractLanguageTagFromHeader(code), code, `${code} 应识别为语言列`);
  }
});

test("推断现有语言列表头风格", () => {
  assert.deepEqual(
    inferLanguageHeaderFormatter(["简体中文-(zh-Hans)", "English-(en)", "French-(fr)"]),
    { separator: "-", labeled: false },
  );
  assert.deepEqual(
    inferLanguageHeaderFormatter(["简体中文(语言标签zh-Hans)", "English(语言标签en)"]),
    { separator: "", labeled: true },
  );
  assert.deepEqual(
    inferLanguageHeaderFormatter(["English (en)", "French (fr)"]),
    { separator: " ", labeled: false },
  );
  assert.equal(
    inferLanguageHeaderFormatter(["简体中文", "English", "title_en"]),
    null,
  );
  assert.equal(inferLanguageHeaderFormatter([]), null);
});

test("按现有风格构造新语言表头", () => {
  assert.equal(
    buildLanguageHeader("瑞典语", "sv", { separator: "-", labeled: false }),
    "瑞典语-(sv)",
  );
  assert.equal(
    buildLanguageHeader("土耳其语", "tr", { separator: " ", labeled: false }),
    "土耳其语 (tr)",
  );
  assert.equal(
    buildLanguageHeader("泰语", "th", { separator: "", labeled: true }),
    "泰语(语言标签th)",
  );
  assert.equal(buildLanguageHeader("越南语", "vi", null), "越南语");
});

test("语言选择器键直接使用自名，不做模型翻译", () => {
  const cases = {
    rb_set_lan_en: "English",
    rb_set_lan_zh: "简体中文",
    rb_set_lan_fr: "Français",
    rb_set_lan_de: "Deutsch",
    rb_set_lan_es: "Español",
    rb_set_lan_it: "Italiano",
    rb_set_lan_ja: "Japanese",
    rb_set_lan_nl: "Dutch",
    rb_set_lan_ar: "العربية",
    rb_set_lan_ko: "한국어",
    rb_set_lan_zh_hant: null,
    "rb_set_lan_zh-hant": "粵語",
    rb_set_lan_ru: "Русский",
    rb_set_lan_pt: "Português",
    rb_set_lan_pl: "Polski",
  };
  for (const [key, expected] of Object.entries(cases)) {
    assert.equal(getLanguageSelfName(key), expected, `${key} 应返回 ${expected}`);
  }
  assert.equal(getLanguageSelfName("RB_SET_LAN_FR"), "Français");
  assert.equal(getLanguageSelfName("  rb_set_lan_ja  "), "Japanese");
  assert.equal(getLanguageSelfName("name_i18n"), null);
  assert.equal(getLanguageSelfName("desc_i18n"), null);
  assert.equal(getLanguageSelfName(""), null);
  assert.equal(getLanguageSelfName(null), null);
});

test("zh 家族别名解析为台湾/香港/澳门区域标签", () => {
  const cases = {
    tw: "zh-TW",
    tw_TW: "zh-TW",
    hk: "zh-HK",
    hk_HK: "zh-HK",
    mo: "zh-MO",
    mo_MO: "zh-MO",
    title_ft_tw: "zh-TW",
    "title_ft-TW": "zh-TW",
    ft_TW: "zh-TW",
    hant_HK: "zh-HK",
    zh_tw: "zh-TW",
    nan_tw: "nan-TW",
  };
  for (const [header, expected] of Object.entries(cases)) {
    assert.equal(
      extractLanguageTagFromHeader(header),
      expected,
      `${header} 应解析为 ${expected}`,
    );
  }
  // 香港列不应被当作 ISO 639-1 的 Twi(tw)，澳门同理
  assert.equal(isSourceLanguageTag("zh-TW"), false);
  assert.equal(isSourceLanguageTag("zh-HK"), false);
});

test("analyzeLanguageGroups 按字段组拆分真实表头", () => {
  const headersFrom = (csv) =>
    csv.split(",").map((header) => header.trim().replace(/^"|"$/g, ""));
  const resolver = {
    getLanguageTag: (header) => extractLanguageTagFromHeader(header),
    isSourceLanguageTag,
  };
  const groupSummary = (groups) =>
    groups.map((group) => ({
      field: group.field,
      sourceColumn: group.sourceColumn,
      lastLanguageColumn: group.lastLanguageColumn,
      tags: group.columns.map((column) => column.tag),
    }));

  // title_* + content_* 两组；各组的 title_ft_TW / content_ft_TW 是 zh-TW
  const article = groupSummary(
    analyzeLanguageGroups(
      headersFrom(
        "pro_id,title_zh,title_en,title_ft,title_ft_TW,content_zh,content_en,content_ft,content_ft_TW,category",
      ),
      1,
      resolver,
    ).groups,
  );
  assert.deepEqual(article, [
    {
      field: "title",
      sourceColumn: 1,
      lastLanguageColumn: 4,
      tags: ["en", "zh-Hant", "zh-TW"],
    },
    {
      field: "content",
      sourceColumn: 5,
      lastLanguageColumn: 8,
      tags: ["en", "zh-Hant", "zh-TW"],
    },
  ]);

  // pair 裸码单组：hk_HK / tw_TW 解析为 zh-HK / zh-TW
  const answerrole = groupSummary(
    analyzeLanguageGroups(
      headersFrom("role,zh_CN,en_US,hk_HK,nl_NL,tw_TW"),
      1,
      resolver,
    ).groups,
  );
  assert.deepEqual(answerrole, [
    {
      field: "",
      sourceColumn: 1,
      lastLanguageColumn: 5,
      tags: ["en-US", "zh-HK", "nl-NL", "zh-TW"],
    },
  ]);

  // name + condition 两组；末尾孤立裸列 ft-TW 没有同组源列，应被丢弃
  const novice = groupSummary(
    analyzeLanguageGroups(
      headersFrom(
        "id,status,name_zh,name_en,name_ft,medal_id,condition_zh,condition_en,condition_ft,ft-TW",
      ),
      2,
      resolver,
    ).groups,
  );
  assert.deepEqual(novice, [
    {
      field: "name",
      sourceColumn: 2,
      lastLanguageColumn: 4,
      tags: ["en", "zh-Hant"],
    },
    {
      field: "condition",
      sourceColumn: 6,
      lastLanguageColumn: 8,
      tags: ["en", "zh-Hant"],
    },
  ]);

  // title 组已有 zh-TW（复用），link 组没有 → 新建 link_*_TW
  const protocol = groupSummary(
    analyzeLanguageGroups(
      headersFrom(
        "pro_id,title_zh,title_en,title_ft,title_ft-TW,link_zh,link_en,link_ft,",
      ),
      1,
      resolver,
    ).groups,
  );
  assert.deepEqual(protocol, [
    {
      field: "title",
      sourceColumn: 1,
      lastLanguageColumn: 4,
      tags: ["en", "zh-Hant", "zh-TW"],
    },
    {
      field: "link",
      sourceColumn: 5,
      lastLanguageColumn: 7,
      tags: ["en", "zh-Hant"],
    },
  ]);
});

test("analyzeLanguageGroups 远端孤立同名列不拖动插入位置到表尾", () => {
  const headersFrom = (csv) =>
    csv.split(",").map((header) => header.trim().replace(/^"|"$/g, ""));
  const resolver = {
    getLanguageTag: (header) => extractLanguageTagFromHeader(header),
    isSourceLanguageTag,
  };
  // title 主体在 7..10，末尾 13 处有一个遗留的 title_th 孤列；新列应插到
  // title 主体之后（lastLanguageColumn=10，插入第 11 列），而不是被拖到表尾。
  const result = analyzeLanguageGroups(
    headersFrom(
      "intent,opt_count,zh,en,ja,th,intent_id,title_zh,title_en,title_ft,title_th,category,hebing,title_th",
    ),
    2,
    resolver,
  );
  const byField = Object.fromEntries(
    result.groups.map((group) => [group.field, group.lastLanguageColumn]),
  );
  assert.equal(result.style, "suffix");
  assert.equal(byField[""], 5);
  assert.equal(byField.title, 10);

  // 交错布局（title/content 互相穿插）时不能把 title 组插进 content 组，
  // 回退到组内最远列。
  const interleaved = analyzeLanguageGroups(
    headersFrom(
      "title_zh,title_en,content_zh,content_en,title_ft,content_ft",
    ),
    0,
    resolver,
  );
  const iv = Object.fromEntries(
    interleaved.groups.map((group) => [group.field, group.lastLanguageColumn]),
  );
  assert.equal(iv.title, 4);
  assert.equal(iv.content, 5);
});

test("buildLanguageSuffixForSheet 沿用组内家族前缀", () => {
  const familyGroup = {
    columns: [
      { parts: extractLanguageHeaderParts("title_ft") },
      { parts: extractLanguageHeaderParts("title_en") },
    ],
  };
  const plainGroup = {
    columns: [{ parts: extractLanguageHeaderParts("name_en") }],
  };
  assert.equal(buildLanguageSuffixForSheet(familyGroup, "zh-TW"), "ft_TW");
  assert.equal(buildLanguageSuffixForSheet(familyGroup, "zh-HK"), "ft_HK");
  assert.equal(buildLanguageSuffixForSheet(familyGroup, "zh-Hant"), "ft");
  assert.equal(buildLanguageSuffixForSheet(plainGroup, "zh-TW"), "zh_tw");
  assert.equal(buildLanguageSuffixForSheet(plainGroup, "fr"), "fr");
  assert.equal(buildLanguageSuffixForSheet(plainGroup, "pt-BR"), "pt_br");
});

test("countColumnShift 计算已有列被新增列右移的位数", () => {
  // 在源列同位置插入（title 块紧贴上一块末尾）会把源列右移一位
  assert.equal(countColumnShift([26, 49], 26), 1);
  assert.equal(countColumnShift([26, 49], 3), 0);
  assert.equal(countColumnShift([25, 49], 26), 1);
  assert.equal(countColumnShift([25, 49], 25), 1);
  assert.equal(countColumnShift([], 5), 0);
});
