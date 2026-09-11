// Post-translation quality gate for Chinese regional variants.
//
// The model is asked to write regional Traditional Chinese (zh-TW / zh-HK /
// zh-MO), but it sometimes slips back into (a) Simplified characters,
// (b) Cantonese colloquialisms, or (c) Mainland/HK terminology that is wrong
// for the requested region. This module turns those slips into a
// machine-readable list so the caller can retry once with a concrete
// correction instruction instead of shipping a bad string.
//
// Two deliberate constraints:
//   1. This is a *guard*, not a Simplified/Traditional converter. The
//      Simplified list below is a high-frequency subset of UI copy, not the
//      full GB set; it is tuned for precision (every entry is Simplified-only,
//      never a character that is also valid Traditional) over recall.
//   2. Callers MUST accept the text after one retry even if issues remain. A
//      false positive may cost an extra model call; it must never block or
//      corrupt a translation.

// Simplified-only characters, high frequency in product UI copy. Characters
// that are also valid Traditional (面/里/干/台/后/只/系/云/斗/准/别 …) are
// intentionally excluded to keep false positives near zero.
const SIMPLIFIED_ONLY = [
  "请", "设", "试", "网", "络", "讯", "视", "频", "软", "户", "数", "据", "认",
  "为", "关", "时", "会", "员", "账", "号", "码", "图", "标", "单", "击", "确",
  "删", "载", "输", "连", "线", "应", "内", "盘", "统", "务", "维", "缓", "馈",
  "录", "错", "误", "败", "无", "电", "话", "邮", "机", "脑", "语", "夹", "复",
  "贴", "扫", "对", "蓝", "记", "忆", "体", "说", "书", "页", "显", "隐", "开",
  "启", "动", "级", "厂", "传", "历", "经", "进", "样", "间", "们", "买", "卖",
  "让", "给", "从", "众", "优", "仅", "价", "亲", "义", "习", "乱", "亚", "产",
  "儿", "党", "兰", "兴", "养", "写", "军", "决", "况", "净", "刘", "则", "刚",
  "创", "剑", "剧", "劝", "办", "励", "劲", "劳", "势", "医", "华", "协", "卫",
  "却", "厅", "压", "厌", "县", "参", "双", "发", "变", "叶", "听", "响", "哑",
  "园", "围", "圆", "场", "坏", "块", "坚", "坛", "坝", "坟", "坠", "垒", "垦",
  "壮", "声", "壳", "处", "备", "头", "夺", "奖", "奥", "妇", "妈", "婴", "宁",
  "宝", "实", "宠", "审", "宪", "宫", "宽", "宾", "寻", "导", "寿", "将", "专",
  "尽", "层", "属", "岁", "岗", "岛", "岭", "峡", "币", "师", "帅", "帐", "带",
  "帮", "并", "庄", "庆", "库", "庙", "废", "异", "弃", "张", "弥", "弯", "弹",
  "归", "当", "彻", "径", "忧", "怀", "态", "怜", "总", "恋", "恳", "恼", "悦",
  "惊", "惧", "惨", "惩", "惫", "惭", "惯", "战", "扑", "执", "扩", "扬", "扰",
  "抚", "抢", "护", "报", "担", "拟", "拢", "拣", "拥", "拦", "拧", "拨", "择",
  "挂", "挚", "挤", "挥", "掷", "揽", "搀", "搁", "搂", "搅", "携", "摄", "摆",
  "摇", "撑", "敌", "敛", "斩", "断", "旧", "术", "朴", "杀", "杂", "权", "条",
  "来", "杨", "极", "构", "枢", "枣", "枪", "枫", "柜", "栈", "栋", "栏", "树",
  "桥", "桩", "梦", "检", "楼", "欢", "欧", "歼", "残", "毁", "毕", "毙", "汇",
  "汉", "汤", "沟", "没", "沥", "沦", "沧", "泪", "沪", "泞", "洁", "浅", "浆",
  "浇", "浊", "测", "济", "浏", "浑", "浓", "涛", "涟", "涡", "涣", "涤", "润",
  "涨", "涩", "渊", "渍", "渐", "渔", "渗", "温", "湾", "湿", "溃", "满", "滤",
  "滨", "滩", "潇", "潜", "澜", "灭", "灯", "灵", "灾", "灿", "炉", "炖", "点",
  "炼", "炽", "烁", "烂", "烛", "烟", "烦", "烧", "烨", "烫", "烬", "热", "焕",
  "爱", "爷", "牵", "牺", "状", "犹", "独", "狭", "狮", "狱", "猎", "猪", "猫",
  "献", "玛", "环", "现", "玺", "珑", "琼", "画", "畅", "疗", "疮", "疯", "痒",
  "瘫", "盏", "盐", "监", "盖", "盗", "睁", "瞒", "矫", "矿", "砖", "砚", "碍",
  "礼", "祷", "祸", "离", "种", "积", "称", "稳", "穷", "窃", "窍", "窑", "窜",
  "窝", "窥", "竖", "竞", "笔", "笼", "筑", "筛", "签", "简", "篮", "类", "粮",
  "紧", "纠", "纪", "纬", "纯", "纱", "纲", "纳", "纵", "纷", "纸", "纹", "纺",
  "纽", "练", "组", "细", "织", "终", "绍", "结", "绕", "绘", "绚", "绝", "绞",
  "绢", "绣", "绥", "继", "绩", "绪", "续", "综", "绽", "绿", "缀", "缅", "缆",
  "缎", "缔", "缕", "编", "缘", "缚", "缝", "缠", "罗", "罚", "联", "聪", "肃",
  "肠", "肤", "肿", "胀", "胁", "胆", "胜", "脏", "脐", "脓", "脚", "脱", "脸",
  "肾", "补", "装", "裤", "见", "观", "规", "觅", "览", "觉", "计", "订", "讨",
  "训", "议", "讲", "许", "讹", "论", "讼", "讽", "访", "诀", "证", "评", "诅",
  "识", "诈", "诉", "诊", "词", "诏", "译", "诗", "诚", "诛", "诞", "诠", "诡",
  "询", "诣", "该", "详", "诧", "诫", "诬", "诱", "诲", "诵", "诸", "诺", "读",
  "课", "谁", "调", "谅", "谈", "谊", "谋", "谎", "谏", "谐", "谓", "谕", "谢",
  "谣", "谦", "谨", "谬", "谱", "谴", "贝", "贞", "负", "贡", "财", "责", "贤",
  "货", "质", "贩", "贪", "贫", "贬", "购", "贮", "贯", "贱", "贵", "贷", "贸",
  "费", "贺", "贼", "贾", "贿", "赁", "赂", "赃", "资", "赈", "赊", "赋", "赌",
  "赎", "赏", "赐", "赔", "赖", "赚", "赛", "赞", "赠", "赡", "赢", "赵", "赶",
  "趋", "跃", "践", "跷", "跻", "踊", "踌", "踪", "躯", "车", "轧", "轨", "轩",
  "转", "轮", "轰", "轴", "轻", "轿", "较", "辅", "辆", "辈", "辉", "辊", "辍",
  "辐", "辑", "辕", "辖", "辗", "辙", "辞", "辩", "辫", "边", "辽", "达", "迁",
  "过", "迈", "运", "还", "这", "远", "违", "迟", "迹", "适", "选", "逊", "递",
  "遗", "邻", "郁", "郑", "酝", "酱", "释", "鉴", "针", "钉", "钙", "钢", "钥",
  "钦", "钧", "钩", "钱", "钳", "钵", "钻", "铁", "铃", "铅", "铜", "铝", "铠",
  "铢", "铣", "铤", "铬", "铭", "铮", "铲", "银", "铸", "铺", "链", "销", "锁",
  "锂", "锄", "锅", "锈", "锋", "锌", "锐", "锚", "锡", "锣", "锤", "锥", "锦",
  "锭", "键", "锯", "锰", "锹", "锻", "镀", "镁", "镇", "镊", "镐", "镑", "镖",
  "镜", "镣", "镰", "长", "门", "闪", "闭", "问", "闯", "闰", "闲", "闵", "闷",
  "闸", "闹", "闺", "闻", "阀", "阁", "阂", "阅", "阎", "阐", "阑", "阔", "阖",
  "阙", "队", "阳", "阴", "阵", "阶", "际", "陆", "陈", "陕", "陨", "险", "随",
  "隶", "难", "雏", "雾", "霁", "霉", "静", "顶", "顷", "项", "顺", "须", "顽",
  "顾", "顿", "颁", "颂", "预", "颅", "领", "颇", "颈", "颊", "颌", "颐", "颓",
  "颖", "颗", "题", "颜", "额", "颠", "颤", "风", "飒", "飓", "飘", "飙", "飞",
  "饥", "饨", "饪", "饭", "饮", "饯", "饰", "饱", "饲", "饶", "饺", "饼", "饿",
  "馄", "馅", "馆", "馋", "馏", "馒", "马", "驭", "驮", "驯", "驰", "驱", "驳",
  "驴", "驶", "驸", "驹", "驻", "驼", "驾", "驿", "骁", "骂", "骄", "骅", "骆",
  "骇", "骊", "骋", "验", "骏", "骑", "骗", "骚", "骜", "骝", "骞", "骡", "骤",
  "髅", "鬓", "魇", "鱼", "鱿", "鲁", "鲈", "鲍", "鲜", "鲟", "鲤", "鲨", "鲫",
  "鲲", "鲸", "鳄", "鳅", "鳖", "鳗", "鳞", "鸟", "鸠", "鸡", "鸢", "鸣", "鸥",
  "鸦", "鸨", "鸩", "鸭", "鸯", "鸳", "鸵", "鸽", "鸾", "鸿", "鹂", "鹃", "鹄",
  "鹅", "鹉", "鹊", "鹌", "鹏", "鹑", "鹕", "鹘", "鹞", "鹤", "鹦", "鹧", "鹭",
  "鹰", "黉", "黡", "黩", "齐", "齿", "龄", "龅", "龈", "龊", "龋", "龙", "龚",
  "龛", "龟", "与", "个", "么", "乐", "东", "伤", "余", "倾", "储", "冈", "册",
  "农", "冯", "冻", "凉", "减", "凑", "凤", "凭", "凯", "凿", "刹", "剂", "剥",
  "勋", "匀", "区", "卢", "卤", "卧", "厢", "厦", "厨", "叙", "叠", "叹", "呕",
  "呜", "咏", "咙", "哗", "哟", "唤", "喷", "喽", "嘱", "嚣", "圣", "奋", "妆",
  "孙", "学", "寝", "尔", "尘", "尝", "尧", "尴", "屡", "屿", "岖", "岚", "帧",
  "帼", "广", "庐", "庞", "彦", "忏", "愤", "懒", "斋", "斓", "旷", "晓", "晕",
  "暂", "恶",
].join("");

// Cantonese colloquial words/characters. Bare 呢 is excluded because it is a
// legitimate written-Chinese particle; only Cantonese compounds are listed.
const CANTONESE_MARKERS = [
  "呢個", "呢个", "呢度", "呢排", "呢樣", "嘅", "冇", "咗", "喺", "嘢", "啲",
  "咁", "嗰", "唔", "乜", "而家", "點解", "点解", "係咪", "咯", "囉", "喎",
  "睇", "攰", "唔該", "唔该", "一於", "冇得", "點樣", "点样", "邊度", "边度",
  "幾時", "几时", "嚟", "畀", "俾", "揾", "搵", "瞓", "唓", "嘞", "咩", "嗌",
  "冚", "唔好", "咪",
];

// Terms that exist in Chinese but are wrong for the requested region. Each
// entry maps the offending term to the expected regional word so the retry
// instruction is actionable. Kept conservative: ambiguous items (文件 can be a
// legitimate "document" in TW, 帳戶 is legitimate for bank accounts) are not
// listed, because a wrong correction is worse than a missed one.
const REGION_TERM_FIXES = {
  TW: [
    ["軟件", "軟體"], ["網絡", "網路"], ["視頻", "影片"], ["音頻", "音訊"],
    ["默認", "預設"], ["文件夾", "資料夾"], ["打印機", "印表機"], ["打印", "列印"],
    ["鼠標", "滑鼠"], ["屏幕", "螢幕"], ["內存", "記憶體"], ["硬盤", "硬碟"],
    ["分辨率", "解析度"], ["操作系統", "作業系統"], ["界面", "介面"],
    ["用戶", "使用者"], ["數據", "資料"], ["反饋", "回饋"], ["登錄", "登入"],
    ["服務器", "伺服器"], ["在線", "線上"], ["智能", "智慧"], ["二維碼", "QR Code"],
    ["充值", "儲值"], ["緩存", "快取"], ["電郵", "電子郵件"], ["手提電話", "手機"],
    ["雪櫃", "冰箱"], ["賬號", "帳號"], ["程序", "程式（指軟體程式時）"],
    ["信息", "資訊或訊息"], ["設置", "設定（指 settings 時）"],
  ],
  HK: [
    ["軟體", "軟件"], ["網路", "網絡"], ["印表機", "打印機"], ["記憶體", "內存"],
    ["使用者", "用戶"], ["行動裝置", "流動裝置"], ["滑鼠", "鼠標"], ["螢幕", "屏幕"],
  ],
  MO: [
    ["軟體", "軟件"], ["網路", "網絡"], ["印表機", "打印機"], ["記憶體", "內存"],
    ["使用者", "用戶"], ["行動裝置", "流動裝置"], ["滑鼠", "鼠標"], ["螢幕", "屏幕"],
  ],
};

const SIMPLIFIED_ONLY_SET = new Set(Array.from(SIMPLIFIED_ONLY));

// Simplified-only characters present in the text, de-duplicated, capped.
export function findSimplifiedCharacters(text, limit = 12) {
  const found = [];
  for (const character of Array.from(String(text ?? ""))) {
    if (SIMPLIFIED_ONLY_SET.has(character) && !found.includes(character)) {
      found.push(character);
      if (found.length >= limit) break;
    }
  }
  return found;
}

// Cantonese colloquial markers present in the text, de-duplicated, capped.
export function findCantoneseMarkers(text, limit = 12) {
  const value = String(text ?? "");
  return CANTONESE_MARKERS.filter((marker) => value.includes(marker)).slice(0, limit);
}

// Regional term mismatches: [{ term, expected }].
export function findRegionTermIssues(text, variant) {
  const value = String(text ?? "");
  const table = REGION_TERM_FIXES[String(variant ?? "").toUpperCase()] ?? [];
  return table
    .filter(([term]) => value.includes(term))
    .map(([term, expected]) => ({ term, expected }));
}

// All quality issues for a Chinese variant, as human-readable strings that can
// be pasted straight into a retry instruction. Empty array = looks fine.
export function findChineseVariantIssues(text, variant) {
  const region = String(variant ?? "").toUpperCase();
  if (!region || !REGION_TERM_FIXES[region]) return [];
  const value = String(text ?? "").trim();
  if (!value) return [];

  const issues = [];
  const simplified = findSimplifiedCharacters(value);
  if (simplified.length > 0) {
    issues.push(`混入简体字（应改为繁体）：${simplified.join("、")}`);
  }
  // Cantonese is only wrong for TW; HK/MO copy may legitimately be colloquial.
  if (region === "TW") {
    const cantonese = findCantoneseMarkers(value);
    if (cantonese.length > 0) {
      issues.push(`出现粤语口语（应改为台湾标准书面中文）：${cantonese.join("、")}`);
    }
  }
  const terms = findRegionTermIssues(value, region);
  if (terms.length > 0) {
    issues.push(
      `地区用词不符（若上下文确实需要可保留原词）：${terms
        .map((item) => `${item.term}→${item.expected}`)
        .join("、")}`,
    );
  }
  return issues;
}

// Correction instruction appended on the single allowed retry.
export function buildChineseVariantRetryInstruction(issues) {
  return [
    "Your previous draft was rejected by an automatic locale check. Fix exactly these problems and keep everything else (meaning, structure, line breaks, placeholders, HTML/XML tags, URLs, numbers, brand names) identical:",
    ...issues.map((issue) => `- ${issue}`),
    "Return only the corrected final translation, with no explanation.",
  ].join("\n");
}
