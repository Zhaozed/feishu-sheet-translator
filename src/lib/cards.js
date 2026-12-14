const plain = content => ({ tag: "plain_text", content });

export function buildMessageCard(title, content, { template = "blue", buttons = [] } = {}) {
  const elements = [{ tag: "markdown", content }];
  if (buttons.length) {
    elements.push({
      tag: "action",
      actions: buttons.map(({ name, text, type = "default", url, value }) => ({
        tag: "button", type, text: plain(text),
        ...(url ? { url } : { name, value: { action: name, ...value } }),
      })),
    });
  }
  return {
    config: { wide_screen_mode: true, update_multi: false },
    header: { template, title: plain(title) },
    elements,
  };
}

export function buildModeSelectionCard(sheetUrl = "") {
  const value = { sheet_url: sheetUrl };
  return buildMessageCard("表格翻译", [
    "**补齐空白**　只填缺失的译文。",
    "**按英文更新**　英文订正后，重译指定行的其他语种。",
    "**新增语种**　为整份表格添加或更新一种语言。",
    "",
    "已有英文始终保留。英文为空时，先从中文生成英文。",
  ].join("\n"), {
    template: "turquoise",
    buttons: [
      { name: "open_existing_translation", text: "补齐空白", type: "primary", value },
      { name: "open_update", text: "按英文更新", value },
      { name: "open_new_locale_translation", text: "新增语种", value },
    ],
  });
}

function field(name, label, placeholder, value, required = true) {
  return {
    tag: "input", name, width: "fill", required,
    label: plain(label), placeholder: plain(placeholder), default_value: String(value ?? ""),
  };
}

function form(title, hint, prefill, fields, action, submit) {
  const card = buildMessageCard(title, hint, {
    buttons: [{ name: "open_mode_selection", text: "返回首页", value: { sheet_url: prefill.sheetUrl } }],
  });
  card.elements.splice(1, 0, {
    tag: "form", name: action + "_form",
    elements: [
      field("sheet_url", "表格链接", "粘贴飞书表格或知识库链接", prefill.sheetUrl),
      ...fields,
      { tag: "button", name: action, type: "primary", action_type: "form_submit",
        text: plain(submit), value: { action } },
    ],
  });
  return card;
}

export function buildTranslationFormCard(prefill = {}) {
  const update = prefill.update;
  return form(update ? "按英文更新" : "补齐空白",
    update ? "保留英文，重译所选行的其他语种。确认后写入。"
      : "只填空白单元格，保留所有已有译文。",
    prefill, [
      field("start_row", "起始行", "例如 13", prefill.startRow),
      field("end_row", "结束行（选填）", "留空只处理一行，最多 100 行", prefill.endRow, false),
    ], update ? "submit_update" : "submit_translation", update ? "预览更新" : "开始补齐");
}

export function buildNewLocaleTranslationFormCard(prefill = {}) {
  return form("新增语种", "扫描整份表格。确认后重译所选语种，已有英文始终保留。", prefill, [
    field("language_name", "语种名称", "例如 捷克语", prefill.languageName),
    field("language_tag", "语言代码", "例如 cs、el、zh-TW", prefill.languageTag),
  ], "submit_new_locale_translation", "预览范围");
}
