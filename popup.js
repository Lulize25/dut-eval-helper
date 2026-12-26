/* DUT评教助手 - 配置弹窗 */
let currentConfig = null;
let fetchedQuestions = [];

const $ = (id) => document.getElementById(id);
const statusEl = $("status");

const UNIT_FACTOR = { s: 1000, ms: 1 };
const PARAM_FIELDS = [
  { key: "countdownMs", unitKey: "countdown", num: "countdown", sel: "countdown-unit" },
  { key: "clickDelayMs", unitKey: "clickDelay", num: "delay", sel: "delay-unit" },
  { key: "byTaskStayMs", unitKey: "byTaskStay", num: "stay", sel: "stay-unit" }
];
let prevUnits = {};

const toMs = (value, unit) => Math.max(0, Math.round((Number(value) || 0) * (UNIT_FACTOR[unit] || 1)));
const toDisplay = (ms, unit) => (unit === "s" ? Number((ms / 1000).toFixed(3)) : Math.round(ms));

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.className = "status" + (isError ? " err" : "");
}

function renderAnswers(config) {
  const box = $("answer-list");
  box.innerHTML = "";
  const count = Math.max(12, fetchedQuestions.length, ...Object.keys(config.answers || {}).map(Number));
  for (let n = 1; n <= count; n++) {
    const q = fetchedQuestions.find((x) => x.index === n);
    const row = document.createElement("div");
    row.className = "answer-item";

    const num = document.createElement("span");
    num.className = "num";
    num.textContent = n + ".";

    const title = document.createElement("span");
    title.className = "q";
    title.textContent = q ? q.title : (n === 13 ? "教学建议（文本）" : "第 " + n + " 题");
    title.title = q ? q.title : "";

    const input = document.createElement(q && q.options.length ? "select" : "input");
    input.dataset.qnum = String(n);
    if (input.tagName === "SELECT") {
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "未设置";
      input.appendChild(empty);
      q.options.forEach((opt, i) => {
        const o = document.createElement("option");
        o.value = String(i + 1);
        o.textContent = (i + 1) + ". " + opt;
        input.appendChild(o);
      });
      input.value = String(config.answers[n] || "");
    } else {
      input.type = "number";
      input.min = "1";
      input.value = config.answers[n] ? String(config.answers[n]) : "";
      input.disabled = n === 13;
      if (n === 13) input.placeholder = "文本";
    }

    row.append(num, title, input);
    box.appendChild(row);
  }
}

function collectConfig() {
  const answers = {};
  document.querySelectorAll(".answer-item [data-qnum]").forEach((el) => {
    const n = Number(el.dataset.qnum);
    if (el.value) answers[n] = Number(el.value);
  });
  const cfg = {
    ...currentConfig,
    answers,
    suggestion: $("suggestion").value,
    units: { ...currentConfig.units },
    panelOpen: $("panel-switch").checked,
    questionBank: fetchedQuestions
  };
  PARAM_FIELDS.forEach((f) => {
    const unit = $(f.sel).value;
    cfg.units[f.unitKey] = unit;
    cfg[f.key] = toMs($(f.num).value, unit);
  });
  cfg.countdownMs = Math.max(100, cfg.countdownMs);
  return cfg;
}

function applyConfig(config) {
  currentConfig = config;
  fetchedQuestions = config.questionBank || [];
  $("suggestion").value = config.suggestion || "";
  PARAM_FIELDS.forEach((f) => {
    const unit = config.units?.[f.unitKey] || "ms";
    $(f.sel).value = unit;
    $(f.num).value = toDisplay(config[f.key] ?? 0, unit);
  });
  prevUnits = { ...config.units };
  $("panel-switch").checked = config.panelOpen !== false;
  renderAnswers(config);
}

async function sendToCurrentTab(message) {
  // 从悬浮框点「配置」会在新标签页打开本页，此时需定位真正的评教页标签
  const tabs = await chrome.tabs.query({ url: "http://jxgl.dlut.edu.cn/evaluation-student-frontend/*" });
  const tab = tabs.find((t) => t.url && t.url.includes("#/byTask")) || tabs[0];
  if (!tab) throw new Error("请先打开评教系统页面");
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "PING" });
  } catch (_) {
    // 旧标签页在扩展加载前已打开：补注入内容脚本，无需手动刷新
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["config.js", "content.js"]
    });
    await new Promise((r) => setTimeout(r, 300));
  }
  return chrome.tabs.sendMessage(tab.id, message);
}

let saveTimer = null;
let saveChain = Promise.resolve();

async function persistConfig(message = "已自动保存") {
  const cfg = collectConfig();
  currentConfig = cfg;
  await saveEvalConfig(cfg);
  try {
    await sendToCurrentTab({ type: "CONFIG_UPDATED" });
  } catch (_) {}
  setStatus(message);
  return cfg;
}

function saveNow(message = "已自动保存") {
  clearTimeout(saveTimer);
  saveChain = saveChain.then(() => persistConfig(message)).catch(() => setStatus("自动保存失败", true));
  return saveChain;
}

function scheduleSave(delay = 250) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow(), delay);
}

document.addEventListener("DOMContentLoaded", async () => {
  applyConfig(await loadEvalConfig());

  const systemMask = $("system-mask");
  const closeSystemMask = () => { systemMask.hidden = true; };
  $("system-link").addEventListener("click", (e) => {
    e.preventDefault();
    systemMask.hidden = false;
  });
  $("system-cancel").addEventListener("click", closeSystemMask);
  systemMask.addEventListener("click", (e) => { if (e.target === systemMask) closeSystemMask(); });
  $("system-ok").addEventListener("click", () => {
    closeSystemMask();
    chrome.tabs.create({ url: "http://jxgl.dlut.edu.cn/student/home" });
  });

  PARAM_FIELDS.forEach((f) => {
    $(f.num).addEventListener("input", () => scheduleSave());
    $(f.num).addEventListener("change", () => saveNow());
    $(f.sel).addEventListener("change", () => {
      const oldUnit = prevUnits[f.unitKey] || "ms";
      const newUnit = $(f.sel).value;
      $(f.num).value = toDisplay(toMs($(f.num).value, oldUnit), newUnit);
      prevUnits[f.unitKey] = newUnit;
      saveNow();
    });
  });

  $("answer-list").addEventListener("input", () => scheduleSave());
  $("answer-list").addEventListener("change", () => saveNow());
  $("suggestion").addEventListener("input", () => scheduleSave());

  try {
    const ping = await sendToCurrentTab({ type: "PING" });
    if (ping && typeof ping.panelVisible === "boolean") {
      $("panel-switch").checked = ping.panelVisible;
    }
  } catch (_) {}

  $("btn-fetch").addEventListener("click", async () => {
    try {
      const res = await sendToCurrentTab({ type: "FETCH_QUESTIONS" });
      if (!res || !res.questions || !res.questions.length) {
        return setStatus("当前页不是问卷页，请先打开一份问卷", true);
      }
      fetchedQuestions = res.questions;
      const cfg = collectConfig();
      cfg.questionBank = fetchedQuestions;
      applyConfig(cfg);
      await saveNow("已抓取 " + fetchedQuestions.length + " 道题并保存");
    } catch (e) {
      setStatus(e.message || "抓取失败", true);
    }
  });

  const resetMask = $("reset-mask");
  const closeResetMask = () => { resetMask.hidden = true; };
  $("btn-reset").addEventListener("click", () => { resetMask.hidden = false; });
  $("reset-cancel").addEventListener("click", closeResetMask);
  resetMask.addEventListener("click", (e) => { if (e.target === resetMask) closeResetMask(); });
  $("reset-ok").addEventListener("click", () => {
    closeResetMask();
    clearTimeout(saveTimer);
    // 排在待执行的自动保存之后，避免旧配置回写覆盖恢复结果
    saveChain = saveChain.then(async () => {
      const cfg = { ...DLUT_EVAL_DEFAULTS, answers: { ...DLUT_EVAL_DEFAULTS.answers } };
      await saveEvalConfig(cfg);
      applyConfig(cfg);
      try {
        await sendToCurrentTab({ type: "CONFIG_UPDATED" });
        setStatus("已恢复默认配置");
      } catch (_) {
        setStatus("已恢复默认配置（打开评教页后自动生效）");
      }
    }).catch(() => setStatus("恢复默认失败", true));
  });

  $("panel-switch").addEventListener("change", async (e) => {
    const open = e.target.checked;
    await saveNow();
    try {
      await sendToCurrentTab({ type: "SET_PANEL_VISIBLE", open });
      setStatus(open ? "已打开悬浮面板" : "已关闭悬浮面板");
    } catch (err) {
      setStatus(err.message || "切换失败", true);
    }
  });
});
