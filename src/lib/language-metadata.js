const LANGUAGE_CODE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

// Tags accepted for the Simplified-Chinese source column. "zh" alone is
// treated as the source so that headers such as `title_zh` are recognised.
const SOURCE_LANGUAGE_TAGS = new Set([
  "zh",
  "zh-hans",
  "zh-cn",
  "zh-simplified",
  "hans",
]);

// Non-standard suffixes that should resolve to a specific tag, e.g.
// `title_ft` (繁体) -> zh-Hant, `title_cn` (简体) -> zh-Hans.
const LANGUAGE_SUFFIX_ALIASES = new Map([
  ["ft", "zh-Hant"],
  ["cn", "zh-Hans"],
  ["tw", "zh-TW"],
  ["hk", "zh-HK"],
  ["mo", "zh-MO"],
  ["hans", "zh-Hans"],
  ["hant", "zh-Hant"],
]);

// Two-letter-compatible aliases that stand for a zh variant. When followed by
// a region subtag they combine into a region-specific tag, e.g. `ft_TW`
// (繁体+台湾) -> zh-TW and `hant_HK` -> zh-HK.
const ZH_FAMILY_ALIASES = new Set(["ft", "hant", "tw", "hk", "mo"]);

// ISO 639-3 codes that are not part of ISO 639-1 but appear as column
// suffixes in practice (e.g. `title_nan_tw` for Taiwanese Hokkien). They are
// recognised as language bases so that region-pair and bare forms resolve.
const KNOWN_EXTENDED_BASE_CODES = new Set([
  "nan", "yue", "hak", "cmn", "wuu", "min", "zho",
  "gan", "hsn", "cdo", "mnp", "cjy", "czh", "mzl",
]);

// Base ISO 639-1 codes used for relaxed suffix detection. A couple of
// ambiguous 2-letter codes that commonly appear as column suffixes
// (id -> Indonesian, no -> Norwegian) are intentionally omitted so that
// columns such as `timbre_id` / `seq_no` are not mistaken for language
// columns. They remain recognisable via plain names or the
// `(语言标签 xx)` form.
const KNOWN_LANGUAGE_BASE_CODES = new Set([
  "aa", "ab", "af", "ak", "am", "ar", "as", "ay", "az",
  "ba", "be", "bg", "bh", "bi", "bm", "bn", "bo", "br", "bs",
  "ca", "ce", "ch", "co", "cr", "cs", "cu", "cv", "cy",
  "da", "de", "dv", "dz",
  "ee", "el", "en", "eo", "es", "et", "eu",
  "fa", "ff", "fi", "fj", "fo", "fr", "fy",
  "ga", "gd", "gl", "gn", "gu", "gv",
  "ha", "he", "hi", "ho", "hr", "ht", "hu", "hy", "hz",
  "ia", "ie", "ig", "ii", "ik", "io", "is", "it", "iu",
  "ja", "jv",
  "ka", "kg", "ki", "kj", "kk", "kl", "km", "kn", "ko", "kr", "ks", "ku", "kv", "kw", "ky",
  "la", "lb", "lg", "ln", "lo", "lt", "lu", "lv",
  "mg", "mh", "mi", "mk", "ml", "mn", "mr", "ms", "mt", "my",
  "na", "nb", "nd", "ne", "ng", "nl", "nn", "nr", "nv", "ny",
  "oc", "oj", "om", "or", "os",
  "pa", "pi", "pl", "ps", "pt",
  "qu",
  "rm", "rn", "ro", "ru", "rw",
  "sa", "sc", "sd", "se", "sg", "si", "sk", "sl", "sm", "sn", "so", "sq", "sr", "ss", "st", "su", "sv", "sw",
  "ta", "te", "tg", "th", "ti", "tk", "tl", "tn", "to", "tr", "ts", "tt", "tw", "ty",
  "ug", "uk", "ur", "uz",
  "ve", "vi", "vo",
  "wa", "wo",
  "xh",
  "yi", "yo",
  "za", "zh", "zu",
]);

function isKnownBaseCode(token) {
  return KNOWN_LANGUAGE_BASE_CODES.has(token);
}

// Region subtags must be exactly two letters (ISO 3166-1 alpha-2, e.g. br in
// `pt_br`, TW in `ft_TW`). Requiring exactly two letters prevents common
// non-language field names such as `is_new` / `is_card` from being mistaken
// for a `base_region` language pair (`is` + `new`).
function isRegionSubtag(token) {
  return /^[a-z]{2}$/.test(token);
}

function composeTag(base, region) {
  return `${base}-${region.toUpperCase()}`;
}

export function isSourceLanguageTag(tag) {
  return SOURCE_LANGUAGE_TAGS.has(String(tag ?? "").trim().toLowerCase());
}

function isLanguageBaseCode(token) {
  return isKnownBaseCode(token) || KNOWN_EXTENDED_BASE_CODES.has(token);
}

// Parse a header that embeds a language code as a suffix or as a
// `lang_region` pair, e.g. `title_zh`, `value_en`, `subtitle_pt_br`,
// `name_ft`, `title_ft_TW` (繁体+台湾 -> zh-TW), `title_nan_tw`, `zh`.
//
// Returns `{ field, tag, kind, tokens }` or null when the header does not
// look like a language column:
// - field: the part before the language code, e.g. "title" for `title_zh`,
//   "" for a bare code like `zh` or `zh_CN`.
// - tag:   the resolved BCP 47 tag.
// - kind:  "pair" (lang_region), "alias_region" (ft_TW), "alias" (ft), or
//   "base" (en).
export function extractLanguageHeaderParts(header) {
  const text = String(header ?? "")
    .trim()
    .toLowerCase();
  if (!text) return null;
  const tokens = text
    .split(/[_\-\s/:：]+/)
    .map((token) => token.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter(Boolean);
  if (tokens.length === 0) return null;

  const last = tokens[tokens.length - 1];
  const secondLast = tokens.length >= 2 ? tokens[tokens.length - 2] : null;

  let tag = null;
  let kind = null;
  let codeTokenCount = 0;

  // `zh-family alias + region`, e.g. ft_TW -> zh-TW, hant_HK -> zh-HK,
  // tw_TW -> zh-TW. Checked before the generic base+region pair so that the
  // common `tw` / `hk` / `mo` Taiwan/Hong-Kong/Macau suffixes are recognised
  // as Chinese variants instead of the ISO 639-1 codes (Twi etc.).
  if (
    secondLast &&
    ZH_FAMILY_ALIASES.has(secondLast) &&
    isRegionSubtag(last)
  ) {
    tag = composeTag("zh", last);
    kind = "alias_region";
    codeTokenCount = 2;
  } else if (
    secondLast &&
    isLanguageBaseCode(secondLast) &&
    isRegionSubtag(last)
  ) {
    // `lang_region` form, e.g. pt_br -> pt-BR, en_us -> en-US, nan_tw -> nan-TW.
    tag = composeTag(secondLast, last);
    kind = "pair";
    codeTokenCount = 2;
  } else if (LANGUAGE_SUFFIX_ALIASES.has(last)) {
    // Bare alias suffix, e.g. ft -> zh-Hant, tw -> zh-TW, hk -> zh-HK.
    tag = LANGUAGE_SUFFIX_ALIASES.get(last);
    kind = "alias";
    codeTokenCount = 1;
  } else if (isLanguageBaseCode(last)) {
    // Known base code suffix, e.g. en, tr, ja, nan.
    tag = last;
    kind = "base";
    codeTokenCount = 1;
  } else {
    return null;
  }

  // `zh` written out before a family alias, e.g. `Language:zh-Hant-TW` or
  // `zh_hant`: the base `zh` is part of the language code, so it must not leak
  // into the field prefix (otherwise `Language:zh-Hans` and `Language:en`
  // would land in different field groups).
  const beforeCode = tokens.length - codeTokenCount - 1;
  if (beforeCode >= 0 && tokens[beforeCode] === "zh" && /^zh-/i.test(tag)) {
    codeTokenCount += 1;
  }

  return {
    field: tokens.slice(0, tokens.length - codeTokenCount).join("_"),
    tag,
    kind,
    tokens,
  };
}

// Extract a language tag from a header that embeds a language code as a
// suffix or `lang_region` pair, e.g. `title_zh`, `value_en`, `subtitle_pt_br`,
// `name_ft`, `title_ft_TW`. Returns the tag, or null when the header does not
// look like a language column.
export function extractLanguageTagFromHeader(header) {
  const tag = extractLanguageHeaderParts(header)?.tag ?? null;
  return tag ? canonicalizeLanguageTag(tag) : null;
}

const ZH_SCRIPT_TOKENS = new Set(["hant", "hans"]);
// Regions that already imply Traditional Chinese, so `zh-Hant-TW` and `zh-TW`
// are the same language column.
const ZH_TRADITIONAL_REGIONS = new Set(["tw", "hk", "mo"]);

// Canonical form of a BCP 47 tag, used both to match an existing column and to
// pick the model prompt. Chinese tags that spell out the script collapse onto
// the region form already used across this codebase, so a user typing what the
// header literally says (`zh-Hant-TW`) still hits the same column as `zh-TW`:
//   zh-Hant-TW / zh-hant_tw -> zh-TW     zh-Hant-HK -> zh-HK
//   zh-Hant-MO -> zh-MO                  zh-Hant    -> zh-Hant
//   zh-Hans-CN / zh-Hans    -> zh-Hans   zh-tw      -> zh-TW
// Non-Chinese tags are returned unchanged (all matching is case-insensitive).
export function canonicalizeLanguageTag(tag) {
  const raw = String(tag ?? "").trim();
  if (!raw) return raw;
  const parts = raw.toLowerCase().split(/[-_]/).filter(Boolean);
  if (parts[0] !== "zh") return raw;
  const script = parts.find((part) => ZH_SCRIPT_TOKENS.has(part));
  const region = parts.find(
    (part) => /^[a-z]{2}$/.test(part) && part !== "zh" && !ZH_SCRIPT_TOKENS.has(part),
  );
  const regionText = region ? region.toUpperCase() : "";
  if (script === "hans") {
    return !regionText || regionText === "CN" ? "zh-Hans" : `zh-Hans-${regionText}`;
  }
  if (script === "hant") {
    if (!regionText) return "zh-Hant";
    if (ZH_TRADITIONAL_REGIONS.has(region)) return `zh-${regionText}`;
    return `zh-Hant-${regionText}`;
  }
  return regionText ? `zh-${regionText}` : raw;
}

// Region variant of a Chinese tag after canonicalization: "TW" / "HK" / "MO",
// or null for non-Chinese tags and for script-only tags such as `zh-Hant`.
export function getChineseRegionVariant(tag) {
  const canonical = canonicalizeLanguageTag(tag).toLowerCase();
  const match = canonical.match(/^zh-(tw|hk|mo)$/);
  return match ? match[1].toUpperCase() : null;
}

// Infer the dominant language-column naming style of a sheet:
// - "paren":  tagged headers like `English-(en)` / `泰语(语言标签th)`.
// - "pair":   `lang_region` pair like `zh_CN` / `en_US` (no field prefix).
// - "suffix": field-prefixed or bare codes like `title_zh` / `name_en` / `zh`.
// - "plain":  plain language names like `简体中文` / `English`.
export function inferLanguageColumnStyle(headers, sourceIndex) {
  if (inferLanguageHeaderFormatter(headers)) return "paren";
  const parts =
    sourceIndex >= 0 ? extractLanguageHeaderParts(headers[sourceIndex]) : null;
  if (!parts) return "plain";
  if (parts.kind === "pair") return "pair";
  if (parts.kind === "alias" || parts.kind === "alias_region" || parts.kind === "base") {
    return "suffix";
  }
  return "plain";
}

function defaultLanguageSuffix(languageTag) {
  return String(languageTag ?? "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
}

// Build the header for a brand-new language column following a sheet's own
// naming convention:
// - "paren" keeps the existing `名称-(tag)` / `名称(语言标签tag)` style.
// - "pair"   produces `lang_REGION` (e.g. `nan_TW`), or the bare base.
// - "suffix" produces `<field>_<suffix>`. `existingSuffix` mirrors an
//   existing column of the same language in the sheet (e.g. `ft_TW` from
//   `title_ft_TW`); otherwise the tag lowercased is used (`zh_tw`, `pt_br`).
// - "plain"  falls back to the user-entered language name.
export function buildLanguageHeaderForSheet(options) {
  const {
    field = "",
    style,
    languageTag,
    languageName,
    formatter,
    existingSuffix,
  } = options;
  const tag = String(languageTag ?? "").trim();
  if (!tag) return "";
  if (style === "paren") return buildLanguageHeader(languageName, tag, formatter);
  if (style === "pair") {
    const [base, region] = tag.split("-");
    return region ? `${base}_${region.toUpperCase()}` : base;
  }
  if (style === "suffix") {
    const suffix = existingSuffix || defaultLanguageSuffix(tag);
    return field ? `${field}_${suffix}` : suffix;
  }
  return languageName;
}

export function isLanguageMetadataRow(sourceText, targetValues = []) {
  if (!isSourceLanguageTag(sourceText)) return false;
  return targetValues.filter((value) =>
    LANGUAGE_CODE_PATTERN.test(String(value ?? "").trim()),
  ).length >= 2;
}

export function getLanguageCellValue(languageTag, registry = []) {
  const normalizedTag = String(languageTag ?? "").toLowerCase();
  const configured = registry.find(
    (item) => String(item.tag ?? "").toLowerCase() === normalizedTag,
  );
  return configured?.sheetValue || languageTag;
}

// Headers that embed a BCP 47 tag inside parentheses, e.g.
// `English-(en)`, `English (en)`, `English(语言标签en)`, `简体中文-(zh-Hans)`.
const TAGGED_HEADER_PATTERN = /\((?:语言标签\s*)?[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*\)/i;

// Infer the dominant style among existing tagged language headers so that a
// newly added column can follow the same convention:
// - separator: what sits between the language name and "(", e.g. `-` in
//   `English-(en)`, ` ` in `English (en)`, or `""` in `English(en)`.
// - labeled: whether the paren content uses the `语言标签` prefix.
// Returns null when no tagged header exists (plain-name or suffix style).
export function inferLanguageHeaderFormatter(headers) {
  const separatorCounts = new Map();
  const labeledCounts = new Map();
  let matched = 0;

  for (const header of headers) {
    const text = String(header ?? "").trim();
    if (!TAGGED_HEADER_PATTERN.test(text)) continue;
    const open = text.indexOf("(");
    if (open < 0) continue;
    const before = text.slice(0, open);
    const separatorMatch = before.match(/([-–—]|\s+)$/);
    const separator = separatorMatch ? separatorMatch[1] : "";
    const labeled = /\(语言标签/i.test(text);
    separatorCounts.set(separator, (separatorCounts.get(separator) ?? 0) + 1);
    labeledCounts.set(labeled, (labeledCounts.get(labeled) ?? 0) + 1);
    matched += 1;
  }

  if (matched === 0) return null;
  const pickMostCommon = (counts) =>
    [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return {
    separator: pickMostCommon(separatorCounts),
    labeled: pickMostCommon(labeledCounts),
  };
}

// Build a new language header following the inferred style, e.g.
// `瑞典语-(sv)` for `{ separator: "-", labeled: false }`,
// `泰语(语言标签th)` for `{ separator: "", labeled: true }`, or just the
// plain name when no tagged style exists.
export function buildLanguageHeader(languageName, languageTag, formatter) {
  const name = String(languageName ?? "").trim();
  if (!name) return "";
  if (!formatter) return name;
  const tag = String(languageTag ?? "").trim();
  return `${name}${formatter.separator}(${formatter.labeled ? "语言标签" : ""}${tag})`;
}

// ---- Sheet language-column group analysis ----

function isZhFamilyTag(tag) {
  return /^zh-(hant|tw|hk|mo)$/i.test(String(tag ?? ""));
}

// Find the traditional-Chinese family token used by a group's headers
// (e.g. "ft" in `title_ft` / `title_ft_TW`, "hant" in `name_hant_HK`).
// Returns the token or null when the group has no zh-family column.
export function findZhFamilyToken(group) {
  for (const column of group?.columns ?? []) {
    const parts = column.parts;
    if (!parts) continue;
    if (parts.kind === "alias" && isZhFamilyTag(parts.tag)) {
      return parts.tokens[parts.tokens.length - 1];
    }
    if (parts.kind === "alias_region" && isZhFamilyTag(parts.tag)) {
      return parts.tokens[parts.tokens.length - 2];
    }
  }
  return null;
}

function defaultSuffixForTag(tag) {
  return String(tag ?? "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
}

// Derive the suffix part for a brand-new column of `languageTag` inside a
// sheet group, following the group's own header convention:
// - traditional-Chinese variants reuse the family token the sheet already
//   uses (`ft` / `hant`) and append the region: `ft_TW`, `ft_HK`, `ft_MO`;
// - everything else falls back to the lowercased tag (`fr`, `pt_br`, ...).
export function buildLanguageSuffixForSheet(group, languageTag) {
  const tag = String(languageTag ?? "").trim();
  const normalized = tag.toLowerCase();
  if (isZhFamilyTag(normalized)) {
    const family = findZhFamilyToken(group);
    const region = normalized.split("-")[1]?.toUpperCase();
    if (family && region) {
      return normalized === "zh-hant" ? family : `${family}_${region}`;
    }
    return defaultSuffixForTag(tag);
  }
  return defaultSuffixForTag(tag);
}

// Group every language column of a sheet under the field prefix shared with
// its source-language column (e.g. `title_zh` spawns a "title" group that
// also holds `title_en` / `title_ft` / `title_ft_TW`). Sheets without field
// prefixes (bare codes like `zh` / `en_US`, or parenthesised / plain names)
// form a single group with an empty field.
//
// `resolvers` must provide:
// - getLanguageTag(header): resolve a header to its BCP 47 tag.
// - isSourceLanguageTag(tag): true for Simplified-Chinese source tags.
//
// Returns `{ style, groups }` where each group is
// `{ field, sourceColumn, columns: [{index, header, tag, parts}], lastLanguageColumn }`.
export function analyzeLanguageGroups(headers, sourceIndex, resolvers = {}) {
  const { getLanguageTag, isSourceLanguageTag } = resolvers;
  const style = inferLanguageColumnStyle(headers, sourceIndex);

  const singleGroupStyle = style === "paren" || style === "plain";
  const items = headers.map((header, index) => {
    const parts = extractLanguageHeaderParts(header);
    return {
      index,
      header: String(header ?? "").trim(),
      parts,
      field: singleGroupStyle ? "" : parts?.field ?? "",
      tag: getLanguageTag ? getLanguageTag(header) ?? null : parts?.tag ?? null,
    };
  });

  const groups = [];
  if (singleGroupStyle) {
    const source = items[sourceIndex];
    const languages = items.filter(
      (item) => item.index !== sourceIndex && item.tag,
    );
    if (source && languages.length > 0) {
      groups.push({
        field: "",
        sourceColumn: sourceIndex,
        columns: languages.map((item) => ({
          index: item.index,
          header: item.header,
          tag: item.tag,
          parts: item.parts,
        })),
        lastLanguageColumn: Math.max(...languages.map((item) => item.index)),
      });
    }
    return { style, groups };
  }

  const byField = new Map();
  for (const item of items) {
    if (!item.tag) continue;
    if (!byField.has(item.field)) byField.set(item.field, []);
    byField.get(item.field).push(item);
  }
  for (const [field, members] of byField) {
    const source = members.find(
      (item) => isSourceLanguageTag && isSourceLanguageTag(item.tag),
    );
    if (!source) continue; // stray language column not tied to a source group
    const languages = members.filter(
      (item) => !(isSourceLanguageTag && isSourceLanguageTag(item.tag)),
    );
    if (languages.length === 0) continue;
    groups.push({
      field,
      sourceColumn: source.index,
      columns: languages.map((item) => ({
        index: item.index,
        header: item.header,
        tag: item.tag,
        parts: item.parts,
      })),
      lastLanguageColumn: Math.max(...languages.map((item) => item.index)),
    });
  }

  // A group can contain a stray duplicate column far away from its main block
  // (e.g. a leftover `title_th` after unrelated meta columns). Using the
  // furthest member as `lastLanguageColumn` would drag a brand-new column to
  // the sheet end; instead prefer the end of the contiguous run that contains
  // the source column. Fall back to the furthest member when the run end would
  // land inside another group's columns (interleaved layouts like
  // title_zh,title_en,content_zh,content_en,title_ft,content_ft).
  if (!singleGroupStyle) {
    const occupied = new Map();
    for (const group of groups) {
      occupied.set(group.sourceColumn, group.field);
      for (const column of group.columns) occupied.set(column.index, group.field);
    }
    for (const group of groups) {
      const members = new Set([
        group.sourceColumn,
        ...group.columns.map((column) => column.index),
      ]);
      let runEnd = group.sourceColumn;
      while (members.has(runEnd + 1)) runEnd += 1;
      const candidate = runEnd + 1;
      const blockedByOtherGroup =
        occupied.has(candidate) && occupied.get(candidate) !== group.field;
      if (!blockedByOtherGroup) {
        group.lastLanguageColumn = runEnd;
      }
    }
  }

  groups.sort((a, b) => a.sourceColumn - b.sourceColumn);
  return { style, groups };
}

// Hard-coded self names for the language-picker keys (`rb_set_lan_*`). The
// app ships these keys with the same autonym in every locale file, so the
// target column must NOT be model-translated: `rb_set_lan_fr` is
// `Français` in the English column too, `rb_set_lan_zh-hant` is `粵語`,
// etc. Keys are lowercase; matching is case-insensitive.
const RB_SET_LAN_SELF_NAMES = {
  "rb_set_lan_ar": "العربية",
  "rb_set_lan_de": "Deutsch",
  "rb_set_lan_en": "English",
  "rb_set_lan_es": "Español",
  "rb_set_lan_fr": "Français",
  "rb_set_lan_it": "Italiano",
  "rb_set_lan_ja": "Japanese",
  "rb_set_lan_ko": "한국어",
  "rb_set_lan_nl": "Dutch",
  "rb_set_lan_pl": "Polski",
  "rb_set_lan_pt": "Português",
  "rb_set_lan_ru": "Русский",
  "rb_set_lan_zh": "简体中文",
  "rb_set_lan_zh-hant": "粵語",
};

const RB_SET_LAN_KEY_PATTERN = /^rb_set_lan_[a-z0-9-]+$/i;

// Return the fixed self-name for a `rb_set_lan_*` key (e.g.
// `rb_set_lan_fr` -> `Français`), or null when the cell is not such a key.
// The returned value is independent of the target language column.
export function getLanguageSelfName(sourceKey) {
  const key = String(sourceKey ?? "").trim();
  if (!RB_SET_LAN_KEY_PATTERN.test(key)) return null;
  return RB_SET_LAN_SELF_NAMES[key.toLowerCase()] ?? null;
}

// Number of newly inserted columns that land at-or-before `columnIndex`.
// Inserting a column at position p moves every existing column at index >= p
// right by one, so an existing column that originally sat at `columnIndex`
// ends up at `columnIndex + countColumnShift(insertPositions, columnIndex)`.
// Note this differs from where a *new* column inserted at `columnIndex` ends
// up: its own insert does not shift itself, so only strictly-smaller insert
// positions count for that case.
export function countColumnShift(insertPositions, columnIndex) {
  return insertPositions.filter((position) => position <= columnIndex).length;
}
