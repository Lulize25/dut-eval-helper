/**
 * DUT评教助手 - 默认配置
 *
 * answers: 按题号(从 1 开始)指定选项序号(从 1 开始)。
 *          注意反向题(第 9、10 题)按用户审核结果选「否」。
 * suggestion: 第 13 题教学建议的默认文本，可在配置页修改。
 * countdownMs: 每份问卷填写完成后，自动提交前的等待时长（毫秒）。
 * clickDelayMs: 相邻两题之间的点击间隔（毫秒）。
 * byTaskStayMs: 相邻两位老师之间，在「按任务评教」列表页的停留时间（毫秒）。
 * units: 配置面板中各参数的显示单位（s / ms），不影响内部毫秒计算。
 */
const DLUT_EVAL_DEFAULTS = {
  answers: {
    "1": 1,
    "2": 1,
    "3": 1,
    "4": 1,
    "5": 1,
    "6": 1,
    "7": 1,
    "8": 1,
    "9": 2,
    "10": 3,
    "11": 1,
    "12": 1
  },
  suggestion: "老师备课认真、讲解清晰，课堂内容充实，对同学的问题耐心解答。",
  countdownMs: 5000,
  clickDelayMs: 300,
  byTaskStayMs: 2000,
  units: { countdown: "s", clickDelay: "ms", byTaskStay: "ms" },
  panelOpen: false
};

/**
 * 读取合并后的配置（EXT.storage.sync 覆盖默认值）
 */
async function loadEvalConfig() {
  let stored = {};
  try {
    if (typeof EXT !== "undefined" && EXT.storage && EXT.storage.sync) {
      const res = await EXT.storage.sync.get("dlutEvalConfig");
      stored = res.dlutEvalConfig || {};
    }
  } catch (_) {}
  const cfg = {
    ...DLUT_EVAL_DEFAULTS,
    ...stored,
    answers: { ...DLUT_EVAL_DEFAULTS.answers, ...(stored.answers || {}) },
    units: { ...DLUT_EVAL_DEFAULTS.units, ...(stored.units || {}) }
  };
  // 旧版配置没有 units 字段：升级到新默认值，保留答案表与建议语
  if (!stored.units) {
    cfg.countdownMs = DLUT_EVAL_DEFAULTS.countdownMs;
    cfg.clickDelayMs = DLUT_EVAL_DEFAULTS.clickDelayMs;
    cfg.byTaskStayMs = DLUT_EVAL_DEFAULTS.byTaskStayMs;
    cfg.units = { ...DLUT_EVAL_DEFAULTS.units };
    cfg.panelOpen = DLUT_EVAL_DEFAULTS.panelOpen;
  } else if (stored.byTaskStayMs === 1000) {
    // 旧默认停留 1 秒升级为 2 秒
    cfg.byTaskStayMs = DLUT_EVAL_DEFAULTS.byTaskStayMs;
  }
  delete cfg.autoRefreshEnabled;
  delete cfg.autoRefreshEvery;
  return cfg;
}

async function saveEvalConfig(config) {
  if (typeof EXT !== "undefined" && EXT.storage && EXT.storage.sync) {
    await EXT.storage.sync.set({ dlutEvalConfig: config });
  }
}
