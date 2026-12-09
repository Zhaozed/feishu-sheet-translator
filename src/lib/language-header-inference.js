const LANGUAGE_TAG_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/i;
const NON_LANGUAGE_HEADER_PATTERN = /^(?:id|key|name|text|content|value|version|versionno|版本|版本号|序号|排序|来源|分类|类别|模块|说明|备注|描述|键|标识)$/i;

export function normalizeLanguageHeaderForLookup(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[（]/g, "(")
    .replace(/[）]/g, ")")
    .replace(/\s+/g, "");
}

const PLAIN_LANGUAGE_HEADERS = new Map(
  Object.entries({
    "zh-Hans": ["简体中文", "簡體中文", "简体", "簡體", "中文(简体)", "中文(簡體)", "Simplified Chinese"],
    zh: ["中文", "中", "Chinese"],
    en: ["English", "英语", "英語", "英文", "英"],
    fr: ["French", "法语", "法語", "法"],
    de: ["German", "德语", "德語", "德"],
    es: ["Spanish", "西班牙语", "西班牙語", "西班牙"],
    it: ["Italian", "意大利语", "意大利語", "意"],
    ja: ["Japanese", "日语", "日語", "日本语", "日本語", "日"],
    nl: ["Dutch", "荷兰语", "荷蘭語", "荷兰"],
    ar: ["Arabic", "阿拉伯语", "阿拉伯語", "阿拉伯"],
    ko: ["Korean", "韩语", "韓語", "朝鲜语", "朝鮮語", "韩"],
    "zh-Hant": ["繁体中文", "繁體中文", "繁体", "繁體", "繁体字", "繁體字", "中文(繁体)", "中文(繁體)", "Traditional Chinese"],
    "zh-TW": ["繁体中文-台湾", "繁體中文-台灣", "繁体中文(台湾)", "繁體中文(台灣)", "繁体中文（台湾）", "繁體中文（台灣）", "Traditional Chinese (Taiwan)", "Taiwan Traditional Chinese"],
    ru: ["Russian", "俄语", "俄語", "俄"],
    pt: ["Portuguese", "葡萄牙语", "葡萄牙語", "葡萄牙", "葡"],
    pl: ["Polish", "波兰语", "波蘭語", "波兰", "波"],
    sv: ["Swedish", "瑞典语", "瑞典語", "瑞典", "Svenska"],
    tr: ["Turkish", "土耳其语", "土耳其語", "土耳其", "Türkçe"],
    th: ["Thai", "泰语", "泰語", "泰国"],
    vi: ["Vietnamese", "越南语", "越南語", "越南", "越"],
    "pt-BR": ["巴西葡萄牙语", "巴西葡萄牙語", "葡萄牙语(巴西)", "葡萄牙語(巴西)", "葡(巴西)"],
    hr: ["Croatian", "克罗地亚语", "克羅地亞語", "克罗地亚", "克羅地亞"],
    sl: ["Slovenian", "斯洛文尼亚语", "斯洛文尼亞語", "斯洛文尼亚", "斯洛文尼亞"],
    el: ["Greek", "希腊语", "希臘語", "希腊", "希臘"],
    cs: ["Czech", "捷克语", "捷克語", "捷克文"],
    he: ["Hebrew", "希伯来语", "希伯來語", "希伯来", "希伯來"],
    yue: ["粤语", "粵語", "粤语声", "粵語聲", "Cantonese"],
  }).flatMap(([tag, aliases]) =>
    aliases.map((alias) => [normalizeLanguageHeaderForLookup(alias), tag]),
  ),
);

export function getPlainLanguageTag(header) {
  return PLAIN_LANGUAGE_HEADERS.get(normalizeLanguageHeaderForLookup(header));
}

export async function resolveUnknownLanguageHeaders(
  headers,
  { getKnownTag, classify, minimumConfidence = 0.9 },
) {
  const candidates = new Map();
  const results = new Map();
  for (const header of headers) {
    const normalized = normalizeLanguageHeaderForLookup(header);
    if (!normalized || getKnownTag(header)) continue;
    if (NON_LANGUAGE_HEADER_PATTERN.test(normalized)) {
      results.set(normalized, null);
    } else if (!candidates.has(normalized)) {
      candidates.set(normalized, String(header).trim());
    }
  }

  if (candidates.size === 0) return results;
  for (const normalized of candidates.keys()) results.set(normalized, null);

  const requestedHeaders = [...candidates.values()];
  const proposals = await classify(requestedHeaders);
  if (!Array.isArray(proposals)) return results;

  const requestedByKey = new Map(candidates);
  const accepted = new Map();
  const conflicts = new Set();
  for (const proposal of proposals) {
    if (!proposal || proposal.is_language !== true) continue;
    const normalized = normalizeLanguageHeaderForLookup(proposal.header);
    if (!requestedByKey.has(normalized)) continue;
    const tag = String(proposal.language_tag ?? "").trim();
    const confidence = Number(proposal.confidence);
    if (!LANGUAGE_TAG_PATTERN.test(tag) || !Number.isFinite(confidence) || confidence < minimumConfidence) {
      continue;
    }
    let canonicalTag;
    try {
      canonicalTag = Intl.getCanonicalLocales(tag)[0];
    } catch {
      continue;
    }
    if (accepted.has(normalized) && accepted.get(normalized) !== canonicalTag) {
      conflicts.add(normalized);
    } else {
      accepted.set(normalized, canonicalTag);
    }
  }
  for (const [normalized, tag] of accepted) {
    if (!conflicts.has(normalized)) results.set(normalized, tag);
  }
  return results;
}
