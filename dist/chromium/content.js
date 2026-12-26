/* DUT评教助手 - 页面内悬浮面板与批量执行核心 */
(() => {
  if (window.__DLUT_EVAL_LOADED__) return;
  window.__DLUT_EVAL_LOADED__ = true;

  let config = null;
  const state = {
    running: false,
    paused: false,
    abort: false,
    tasks: [],
    selectedKeys: new Set(),
    log: [],
    lastStats: null,
    current: null,
    countdownLeft: 0,
    panelVisible: true,
    collapsed: false,
    refreshing: false,
    view: "tasks", // tasks | run
    autoReloadTag: "dlutEvalAutoReloaded",
    selectedTag: "dlutEvalSelectedKeys"
  };

  try {
    JSON.parse(sessionStorage.getItem(state.selectedTag) || "[]").forEach((k) => state.selectedKeys.add(k));
  } catch (_) {}

  function saveSelectedKeys() {
    try { sessionStorage.setItem(state.selectedTag, JSON.stringify([...state.selectedKeys])); } catch (_) {}
  }

  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const fmtSec = (ms) => (Math.max(0, Number(ms) || 0) / 1000).toFixed(1).replace(/\.0$/, "");
  const isByTask = () => location.hash.includes("/byTask");
  const isSurvey = () => location.hash.includes("/tSurvey/");

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function stayOnByTask(ms) {
    const end = Date.now() + Math.max(0, Number(ms) || 0);
    while (Date.now() < end) {
      if (state.abort) return;
      await sleep(Math.min(100, end - Date.now()));
    }
    await waitWhilePaused();
  }

  async function waitFor(fn, timeout = 8000, interval = 150) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const val = fn();
      if (val) return val;
      await sleep(interval);
    }
    return false;
  }

  async function waitWhilePaused() {
    while (state.paused && !state.abort) await sleep(200);
  }

  function log(msg, kind = "info") {
    const time = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    state.log.push({ time, msg, kind });
    if (state.log.length > 80) state.log.shift();
    renderLog();
  }

  /* ---------- 页面数据读取 ---------- */

  function readQuestions() {
    return [...document.querySelectorAll(".item")].map((item, i) => {
      const idx = parseInt(norm(item.querySelector(".index")?.textContent), 10) || i + 1;
      const title = norm(item.querySelector(".title_str")?.textContent) || ("第 " + idx + " 题");
      const options = [...item.querySelectorAll(".el-radio__label")].map((o) => norm(o.textContent));
      return { index: idx, title, options, textarea: !!item.querySelector("textarea") };
    });
  }

  function readTasks() {
    const rows = [...document.querySelectorAll("tr.el-table__row")];
    const tasks = [];
    for (const tr of rows) {
      const status = norm(tr.querySelector(".el-tag")?.textContent);
      if (status !== "未完成") continue;
      const course = norm(tr.querySelector("h3.name")?.textContent);
      const code = norm(tr.querySelector("p.code")?.textContent);
      const links = [...tr.querySelectorAll('a[title="点击开始评教"]')];
      links.forEach((a, teacherIndex) => {
        const teacher = norm(a.textContent);
        if (!course || !teacher) return;
        const key = [course, code, teacher].join("|");
        tasks.push({ key, course, code, teacher, teacherIndex });
      });
    }
    return tasks;
  }

  function clickTeacherLink(task) {
    const rows = [...document.querySelectorAll("tr.el-table__row")];
    const tr = rows.find((r) => {
      const c = norm(r.querySelector("h3.name")?.textContent);
      const code = norm(r.querySelector("p.code")?.textContent);
      return c === task.course && code === task.code;
    });
    if (!tr) return false;
    const links = [...tr.querySelectorAll('a[title="点击开始评教"]')];
    const a = links.find((x) => norm(x.textContent) === task.teacher) || links[task.teacherIndex];
    if (!a) return false;
    a.click();
    return true;
  }

  /* ---------- 问卷填写 ---------- */

  function setTextareaValue(el, text) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function findScrollParent(el) {
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 20) return p;
      p = p.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  // 逐题把当前题滚动到可视区域中央，保证「填到哪翻到哪」
  async function scrollToItem(item) {
    const box = findScrollParent(item);
    if (!box) return;
    const cRect = box.getBoundingClientRect();
    const iRect = item.getBoundingClientRect();
    const max = Math.max(0, box.scrollHeight - box.clientHeight);
    const target = Math.max(0, Math.min(max,
      box.scrollTop + (iRect.top - cRect.top) - (cRect.height - iRect.height) / 2
    ));
    const from = box.scrollTop;
    const diff = target - from;
    if (Math.abs(diff) < 2) return;
    const duration = 220;
    const start = performance.now();
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      const step = (now) => {
        if (done || state.abort) return finish();
        const t = Math.min(1, (now - start) / duration);
        box.scrollTop = from + diff * (1 - Math.pow(1 - t, 3));
        if (t < 1) requestAnimationFrame(step);
        else finish();
      };
      requestAnimationFrame(step);
      setTimeout(() => { box.scrollTop = target; finish(); }, 350);
    });
  }

  async function fillCurrentSurvey() {
    const items = [...document.querySelectorAll(".item")];
    if (!items.length) return { ok: false, reason: "未找到题目" };
    const suggestion = config.suggestion;

    for (let i = 0; i < items.length; i++) {
      if (state.abort) return { ok: false, reason: "已中止" };
      await waitWhilePaused();
      const item = items[i];
      await scrollToItem(item);
      if (state.abort) return { ok: false, reason: "已中止" };
      const idx = parseInt(norm(item.querySelector(".index")?.textContent), 10) || i + 1;
      const radios = [...item.querySelectorAll(".el-radio")];
      if (radios.length) {
        const optNo = Number(config.answers[idx]) || 1;
        const target = radios[Math.min(optNo, radios.length) - 1];
        target.click();
        if (config.clickDelayMs > 0) await sleep(config.clickDelayMs);
      }
      const ta = item.querySelector("textarea");
      if (ta) {
        setTextareaValue(ta, suggestion);
        if (config.clickDelayMs > 0) await sleep(config.clickDelayMs);
      }
    }

    const choiceItems = items.filter((x) => x.querySelectorAll(".el-radio").length);
    const checked = choiceItems.filter((x) => x.querySelector(".el-radio__input.is-checked")).length;
    const textOk = items.every((x) => {
      const ta = x.querySelector("textarea");
      return !ta || ta.value.trim().length > 0;
    });
    return {
      ok: checked === choiceItems.length && textOk,
      reason: checked === choiceItems.length ? (textOk ? "" : "建议文本为空") : "选择题未填完整 (" + checked + "/" + choiceItems.length + ")"
    };
  }

  async function countdown(ms) {
    let left = Math.max(0, Number(ms) || 0);
    state.countdownLeft = left;
    renderControls();
    while (left > 0) {
      if (state.abort) return false;
      const step = Math.min(100, left);
      await sleep(step);
      await waitWhilePaused();
      left -= step;
      state.countdownLeft = left;
      renderControls();
    }
    return !state.abort;
  }

  function findSubmitButton() {
    return [...document.querySelectorAll("button")].find((b) => norm(b.textContent) === "提交");
  }

  /* ---------- 批量执行 ---------- */

  async function submitCurrent() {
    const btn = findSubmitButton();
    if (!btn) return { ok: false, reason: "未找到提交按钮" };
    const beforeUrl = location.href;
    btn.click();
    const result = await waitFor(() => {
      const err = document.querySelector(".el-message--error");
      if (err) return { ok: false, reason: norm(err.textContent) };
      const ok = document.querySelector(".el-message--success");
      if (ok) return { ok: true, reason: norm(ok.textContent) };
      if (location.href !== beforeUrl) return { ok: true, reason: "页面已跳转" };
      const dlg = document.querySelector(".el-dialog__body");
      if (dlg && /成功|保存/.test(dlg.textContent)) return { ok: true, reason: norm(dlg.textContent) };
      return false;
    }, 6000, 200);
    if (!result) return { ok: false, reason: "提交结果未确认，请人工检查，批量已停止" };
    return result;
  }

  let autoReloadAttempted = false;

  async function ensureByTaskLoaded() {
    if (!isByTask()) {
      location.hash = "#/byTask";
      await waitFor(() => isByTask(), 5000);
    }
    const ready = await waitFor(() => document.querySelectorAll("tr.el-table__row").length > 0, 4000, 200);
    if (!ready) {
      // 站点偶发首次进入显示「暂无数据」+ 空提示弹窗，关闭并自动刷新一次
      const dlg = document.querySelector(".el-dialog");
      const hasBody = dlg && dlg.querySelector(".el-dialog__body") && norm(dlg.querySelector(".el-dialog__body").textContent);
      if (dlg && !hasBody && !autoReloadAttempted) {
        autoReloadAttempted = true;
        log("检测到列表为空，自动刷新一次");
        const closeBtn = dlg.querySelector(".el-dialog__footer button");
        if (closeBtn) closeBtn.click();
        location.reload();
        return false;
      }
      return false;
    }
    return true;
  }

  async function runBatch() {
    if (state.running) return;
    const todo = state.tasks.filter((t) => state.selectedKeys.has(t.key));
    if (!todo.length) {
      log("请先勾选要评教的课程/教师", "err");
      return;
    }
    state.view = "run";
    renderView();
    state.running = true;
    state.paused = false;
    state.abort = false;
    state.lastStats = null;
    state.log = [];
    renderLog();
    renderControls();
    log("开始批量执行，共 " + todo.length + " 份问卷");

    let okCount = 0;
    let failCount = 0;

    for (const task of todo) {
      if (state.abort) break;
      await waitWhilePaused();
      if (state.abort) break;
      state.current = task;
      renderControls();

      try {
        if (!(await ensureByTaskLoaded())) {
          log("任务列表未就绪，停止：" + task.course + " / " + task.teacher, "err");
          failCount++;
          break;
        }
        await stayOnByTask(config.byTaskStayMs);
        if (state.abort) break;
        if (!clickTeacherLink(task)) {
          log("入口已失效（可能已评教）：" + task.course + " / " + task.teacher, "err");
          failCount++;
          continue;
        }
        const surveyReady = await waitFor(() => isSurvey() && document.querySelectorAll(".item").length >= 5, 8000, 200);
        if (!surveyReady) {
          log("问卷加载超时：" + task.course + " / " + task.teacher, "err");
          failCount++;
          continue;
        }
        await sleep(300);
        log("开始填写：" + task.course + " / " + task.teacher);
        const filled = await fillCurrentSurvey();
        if (!filled.ok) {
          log("填写校验失败（" + filled.reason + "）：" + task.course + " / " + task.teacher, "err");
          failCount++;
          continue;
        }
        log("已填写：" + task.course + " / " + task.teacher + "，" + fmtSec(config.countdownMs) + " 秒后提交");
        if (!(await countdown(config.countdownMs))) break;
        await waitWhilePaused();
        const submitted = await submitCurrent();
        if (submitted.ok) {
          okCount++;
          log("提交成功：" + task.course + " / " + task.teacher, "ok");
          state.selectedKeys.delete(task.key);
          saveSelectedKeys();
          syncTasksFromPage([task.key]);
          await sleep(200);
        } else {
          failCount++;
          log("提交失败：" + submitted.reason, "err");
          break;
        }
      } catch (e) {
        failCount++;
        log("执行异常：" + (e && e.message ? e.message : String(e)), "err");
        break;
      }
    }

    state.running = false;
    state.paused = false;
    state.current = null;
    state.countdownLeft = 0;
    state.lastStats = { ok: okCount, fail: failCount };
    syncTasksFromPage();
    renderControls();
    log("批量结束：成功 " + okCount + " 份，失败 " + failCount + " 份", okCount ? "ok" : "err");
  }

  /* ---------- 悬浮面板 UI ---------- */

  const STYLE_ID = "dlut-eval-panel-style";
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #dlut-eval-panel{position:fixed;right:16px;bottom:16px;width:420px;height:78vh;min-height:420px;display:flex;flex-direction:column;
        background:#fff;border:1px solid #d1d5db;border-radius:10px;box-shadow:0 8px 30px rgba(15,23,42,.22);
        z-index:2147483000;font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;color:#1f2937;overflow:hidden}
      #dlut-eval-panel *{box-sizing:border-box}
      #dlut-eval-panel [hidden]{display:none !important}
      #dlut-eval-panel .dep-head{display:flex;align-items:center;justify-content:space-between;padding:9px 12px;background:#1e40af;color:#fff;font-weight:600;font-size:13px;cursor:move;user-select:none}
      #dlut-eval-panel .dep-top-tip{background:#fef3c7;color:#92400e;font-weight:700;font-size:12px;padding:6px 12px;text-align:center;border-bottom:1px solid #fde68a;user-select:none}
      #dlut-eval-panel .dep-head-btns{display:flex;align-items:center;gap:6px}
      #dlut-eval-panel .dep-head button{background:rgba(255,255,255,.2);border:0;color:#fff;border-radius:4px;padding:2px 7px;cursor:pointer}
      #dlut-eval-panel .dep-body{padding:10px 12px;overflow-y:auto;flex:1;display:flex;flex-direction:column;min-height:0}
      #dlut-eval-panel h4{margin:8px 0 6px;font-size:12px}
      #dlut-eval-panel .dep-hint{color:#6b7280;font-size:11px;margin:0 0 8px}
      #dlut-eval-panel .dep-row{display:flex;align-items:center;gap:6px;margin:6px 0}
      #dlut-eval-panel .dep-row .dep-btn{flex:1}
      #dlut-eval-panel .dep-run-row{display:flex;align-items:center;gap:6px;margin:6px 0}
      #dlut-eval-panel .dep-run-row .dep-btn{flex:1}
      #dlut-eval-panel .dep-run-row #dep-run{flex:2}
      #dlut-eval-panel .dep-tasks-view{flex:1;display:flex;flex-direction:column;min-height:0;overflow-y:auto}
      #dlut-eval-panel .dep-run-view{flex:1;display:flex;flex-direction:column;min-height:0}
      #dlut-eval-panel .dep-course-card{border:1.5px solid #cbd5e1;border-radius:9px;padding:10px 12px;margin-bottom:10px;background:#fff}
      #dlut-eval-panel .dep-course-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
      #dlut-eval-panel .dep-cname{font-size:14px;font-weight:700;color:#111827;min-width:0;word-break:break-word}
      #dlut-eval-panel .dep-code{color:#6b7280;font-size:10px;margin:2px 0 6px;word-break:break-all}
      #dlut-eval-panel .dep-teachers{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px 4px;margin-top:6px}
      #dlut-eval-panel .dep-teacher{display:flex;align-items:center;gap:3px;min-width:0;white-space:nowrap;font-size:12px;cursor:pointer}
      #dlut-eval-panel .dep-teacher input[type=checkbox]{flex:0 0 auto;width:13px;height:13px;margin:0;cursor:pointer}
      #dlut-eval-panel .dep-teacher span{overflow:hidden;text-overflow:ellipsis}
      #dlut-eval-panel button.dep-btn{border:0;border-radius:5px;padding:6px 9px;cursor:pointer;background:#e5e7eb;color:#374151;font:inherit;white-space:nowrap}
      #dlut-eval-panel button.dep-btn.primary{background:#1e40af;color:#fff}
      #dlut-eval-panel button.dep-btn.warn{background:#dc2626;color:#fff}
      #dlut-eval-panel button.dep-btn:disabled{opacity:.5;cursor:not-allowed}
      #dlut-eval-panel .dep-log{background:#f3f4f6;border-radius:6px;padding:6px 8px;overflow-y:auto;flex:1;min-height:0;font-size:11px}
      #dlut-eval-panel .dep-log div{padding:2px 0;border-bottom:1px dashed #e5e7eb;word-break:break-all}
      #dlut-eval-panel .dep-log .err{color:#b91c1c}
      #dlut-eval-panel .dep-log .ok{color:#047857}
      #dlut-eval-panel .dep-count{background:#fef3c7;color:#92400e;padding:4px 8px;border-radius:5px;font-weight:600;margin-bottom:8px}
      #dlut-eval-panel.collapsed .dep-body,
      #dlut-eval-panel.collapsed .dep-top-tip{display:none}
      #dep-confirm-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:2147483001;
        font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;color:#1f2937}
      #dep-confirm-mask .dep-modal{background:#fff;border-radius:10px;padding:18px 20px;width:380px;max-width:90vw;box-shadow:0 12px 40px rgba(0,0,0,.25)}
      #dep-confirm-mask h3{margin:0 0 10px;font-size:16px}
      #dep-confirm-mask p{margin:6px 0;color:#374151}
      #dep-confirm-mask .dep-modal-tip{background:#fef3c7;color:#92400e;padding:8px 10px;border-radius:6px;font-size:12px;margin:10px 0 0}
      #dep-confirm-mask .dep-config-tip{color:#6b7280;font-size:12px;font-weight:600;margin:6px 0 0}
      #dep-confirm-mask .dep-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
      #dep-confirm-mask button{border:0;border-radius:5px;padding:7px 16px;cursor:pointer;font:inherit;background:#e5e7eb;color:#374151}
      #dep-confirm-mask button.primary{background:#1e40af;color:#fff}
    `;
    document.head.appendChild(style);
  }

  function ensurePanel() {
    injectStyle();
    let panel = document.getElementById("dlut-eval-panel");
    if (panel) return panel;
    panel = document.createElement("div");
    panel.id = "dlut-eval-panel";
    panel.innerHTML = `
      <div class="dep-head">
        <span>DUT评教助手</span>
        <div class="dep-head-btns">
          <button id="dep-collapse" title="折叠/展开">折叠</button>
        </div>
      </div>
      <div class="dep-top-tip">配置请点工具栏「评」图标</div>
      <div class="dep-body">
        <div id="dep-page" class="dep-hint"></div>
        <div id="dep-tasks-view" class="dep-tasks-view">
          <div id="dep-count" class="dep-count"></div>
          <div class="dep-run-row">
            <button id="dep-run" class="dep-btn primary">开始批量执行</button>
            <button id="dep-pause" class="dep-btn" disabled>暂停</button>
            <button id="dep-abort" class="dep-btn warn" disabled>中止</button>
          </div>
          <div id="dep-control" class="dep-hint"></div>
          <div class="dep-row">
            <button id="dep-refresh" class="dep-btn">刷新待办</button>
            <button id="dep-selectall" class="dep-btn">全选未完成</button>
            <button id="dep-clear" class="dep-btn">清空选择</button>
          </div>
          <div id="dep-tasks"></div>
        </div>
        <div id="dep-run-view" class="dep-run-view" hidden>
          <div id="dep-run-status" class="dep-hint"></div>
          <div class="dep-run-row">
            <button id="dep-pause-run" class="dep-btn" disabled>暂停</button>
            <button id="dep-abort-run" class="dep-btn warn" disabled>中止</button>
            <button id="dep-continue" class="dep-btn primary" hidden>继续执行</button>
            <button id="dep-back-tasks" class="dep-btn" hidden>返回课程列表</button>
          </div>
          <h4>执行日志</h4>
          <div id="dep-log" class="dep-log"></div>
        </div>
      </div>
    `;
    document.body.appendChild(panel);

    panel.querySelector("#dep-collapse").addEventListener("click", () => {
      state.collapsed = !state.collapsed;
      panel.classList.toggle("collapsed", state.collapsed);
      panel.querySelector("#dep-collapse").textContent = state.collapsed ? "展开" : "折叠";
    });
    panel.querySelector("#dep-refresh").addEventListener("click", refreshTasks);
    panel.querySelector("#dep-selectall").addEventListener("click", () => {
      state.tasks.forEach((t) => state.selectedKeys.add(t.key));
      renderTasks();
    });
    panel.querySelector("#dep-clear").addEventListener("click", () => {
      state.selectedKeys.clear();
      renderTasks();
    });
    panel.querySelector("#dep-run").addEventListener("click", () => showStartConfirm(runBatch));
    panel.querySelector("#dep-continue").addEventListener("click", () => {
      const left = state.tasks.filter((t) => state.selectedKeys.has(t.key)).length;
      if (!left) {
        log("没有剩余已勾选任务，请返回课程列表重新选择", "err");
        return;
      }
      showStartConfirm(runBatch);
    });
    panel.querySelector("#dep-back-tasks").addEventListener("click", () => {
      state.view = "tasks";
      renderView();
      refreshTasks(true);
    });
    [panel.querySelector("#dep-pause"), panel.querySelector("#dep-pause-run")].forEach((btn) => {
      btn.addEventListener("click", () => {
        state.paused = !state.paused;
        renderControls();
      });
    });
    [panel.querySelector("#dep-abort"), panel.querySelector("#dep-abort-run")].forEach((btn) => {
      btn.addEventListener("click", () => {
        state.abort = true;
        state.paused = false;
        renderControls();
        log("已请求中止，将在当前步骤结束后停止");
      });
    });
    makePanelDraggable(panel);
    return panel;
  }

  function makePanelDraggable(panel) {
    const head = panel.querySelector(".dep-head");
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const fixPosition = () => {
      const rect = panel.getBoundingClientRect();
      panel.style.left = clamp(rect.left, 0, Math.max(0, window.innerWidth - rect.width)) + "px";
      panel.style.top = clamp(rect.top, 0, Math.max(0, window.innerHeight - 40)) + "px";
      panel.style.right = "auto";
      panel.style.bottom = "auto";
    };

    function onMove(e) {
      if (!dragging) return;
      const rect = panel.getBoundingClientRect();
      panel.style.left = clamp(originLeft + e.clientX - startX, 0, Math.max(0, window.innerWidth - rect.width)) + "px";
      panel.style.top = clamp(originTop + e.clientY - startY, 0, Math.max(0, window.innerHeight - 40)) + "px";
    }

    function onUp() {
      if (!dragging) return;
      dragging = false;
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    }

    head.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      dragging = true;
      const rect = panel.getBoundingClientRect();
      originLeft = rect.left;
      originTop = rect.top;
      startX = e.clientX;
      startY = e.clientY;
      fixPosition();
      e.preventDefault();
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });

    window.addEventListener("resize", () => {
      const rect = panel.getBoundingClientRect();
      if (rect.right > window.innerWidth || rect.bottom > window.innerHeight || rect.left < 0 || rect.top < 0) {
        fixPosition();
      }
    });
  }

  function renderView() {
    const tasksView = document.getElementById("dep-tasks-view");
    const runView = document.getElementById("dep-run-view");
    if (tasksView) tasksView.hidden = state.view !== "tasks";
    if (runView) runView.hidden = state.view !== "run";
    renderControls();
  }

  function renderPageInfo() {
    const el = document.getElementById("dep-page");
    if (!el) return;
    if (isByTask()) el.textContent = "当前：按任务评教列表";
    else if (isSurvey()) el.textContent = "当前：问卷填写页 " + location.hash.split("/").pop();
    else el.textContent = "当前：请打开「按任务评教」页面";
  }

  function renderTasks() {
    const box = document.getElementById("dep-tasks");
    const cnt = document.getElementById("dep-count");
    if (!box || !cnt) return;
    saveSelectedKeys();
    const groups = new Map();
    state.tasks.forEach((t) => {
      const gk = t.course + "|" + t.code;
      if (!groups.has(gk)) groups.set(gk, { course: t.course, code: t.code, items: [] });
      groups.get(gk).items.push(t);
    });
    cnt.textContent = state.tasks.length
      ? "待评教教师 " + state.tasks.length + " 份 · 已勾选 " + state.selectedKeys.size + " 份"
      : "未读取到待评教任务（请打开按任务评教页并点刷新）";

    if (!groups.size) {
      box.innerHTML = '<p class="dep-hint">暂无未完成条目</p>';
      return;
    }
    box.innerHTML = "";
    groups.forEach((g) => {
      const card = document.createElement("div");
      card.className = "dep-course-card";

      const head = document.createElement("div");
      head.className = "dep-course-head";
      const name = document.createElement("div");
      name.className = "dep-cname";
      name.textContent = g.course;
      const toggle = document.createElement("button");
      toggle.className = "dep-btn";
      toggle.textContent = "整课选择";
      toggle.addEventListener("click", () => {
        const allSelected = g.items.every((t) => state.selectedKeys.has(t.key));
        g.items.forEach((t) => (allSelected ? state.selectedKeys.delete(t.key) : state.selectedKeys.add(t.key)));
        updateSelectionUI();
      });
      head.append(name, toggle);

      const code = document.createElement("div");
      code.className = "dep-code";
      code.textContent = g.code;

      const grid = document.createElement("div");
      grid.className = "dep-teachers";
      g.items.forEach((t) => {
        const label = document.createElement("label");
        label.className = "dep-teacher";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.dataset.key = t.key;
        cb.checked = state.selectedKeys.has(t.key);
        cb.addEventListener("change", () => {
          cb.checked ? state.selectedKeys.add(t.key) : state.selectedKeys.delete(t.key);
          updateSelectionUI();
        });
        const span = document.createElement("span");
        span.textContent = t.teacher;
        span.title = t.teacher;
        label.append(cb, span);
        grid.appendChild(label);
      });

      card.append(head, code, grid);
      box.appendChild(card);
    });
  }

  // 局部更新勾选状态与统计，不重建列表 DOM
  function updateSelectionUI() {
    saveSelectedKeys();
    const cnt = document.getElementById("dep-count");
    if (cnt) {
      cnt.textContent = state.tasks.length
        ? "待评教教师 " + state.tasks.length + " 份 · 已勾选 " + state.selectedKeys.size + " 份"
        : "未读取到待评教任务（请打开按任务评教页并点刷新）";
    }
    document.querySelectorAll("#dep-tasks .dep-teacher input[data-key]").forEach((cb) => {
      cb.checked = state.selectedKeys.has(cb.dataset.key);
    });
  }

  function syncTasksFromPage(justSubmittedKeys = []) {
    if (!isByTask()) return;
    const fresh = readTasks();
    if (!fresh.length && state.tasks.length) return;
    const doneSet = new Set(justSubmittedKeys);
    const merged = fresh.filter((t) => !doneSet.has(t.key));
    const oldKeys = new Set(state.tasks.map((t) => t.key));
    const newKeys = new Set(merged.map((t) => t.key));
    const changed = merged.length !== state.tasks.length
      || merged.some((t) => !oldKeys.has(t.key))
      || state.tasks.some((t) => !newKeys.has(t.key));
    if (changed) {
      state.tasks = merged;
      const valid = new Set(merged.map((t) => t.key));
      [...state.selectedKeys].forEach((k) => { if (!valid.has(k)) state.selectedKeys.delete(k); });
      renderTasks();
    } else {
      updateSelectionUI();
    }
  }

  function showStartConfirm(onConfirm) {
    if (state.running) return;
    const count = state.tasks.filter((t) => state.selectedKeys.has(t.key)).length;
    if (!count) {
      log("请先勾选要评教的课程/教师", "err");
      return;
    }
    const old = document.getElementById("dep-confirm-mask");
    if (old) old.remove();
    const mask = document.createElement("div");
    mask.id = "dep-confirm-mask";
    mask.innerHTML = `
      <div class="dep-modal">
        <h3>确认开始批量执行</h3>
        <p id="dep-confirm-summary"></p>
        <div class="dep-modal-tip">提交后不可撤销，执行过程中可随时暂停或中止。请确认答案表与建议内容符合你的真实评价。</div>
        <div class="dep-config-tip">修改配置请点工具栏「评」图标</div>
        <div class="dep-modal-actions">
          <button id="dep-confirm-cancel">取消</button>
          <button id="dep-confirm-ok" class="primary">确认开始</button>
        </div>
      </div>
    `;
    mask.querySelector("#dep-confirm-summary").textContent =
      "已勾选 " + count + " 份评教问卷，每份填写完成后将等待 " + fmtSec(config.countdownMs) + " 秒自动提交。";
    document.body.appendChild(mask);
    mask.querySelector("#dep-confirm-cancel").addEventListener("click", () => mask.remove());
    mask.querySelector("#dep-confirm-ok").addEventListener("click", () => { mask.remove(); onConfirm(); });
    mask.addEventListener("click", (e) => { if (e.target === mask) mask.remove(); });
  }

  function renderControls() {
    const runBtn = document.getElementById("dep-run");
    const pauseBtns = [document.getElementById("dep-pause"), document.getElementById("dep-pause-run")];
    const abortBtns = [document.getElementById("dep-abort"), document.getElementById("dep-abort-run")];
    const info = document.getElementById("dep-control");
    const runStatus = document.getElementById("dep-run-status");
    const continueBtn = document.getElementById("dep-continue");
    const backBtn = document.getElementById("dep-back-tasks");

    if (runBtn) runBtn.disabled = state.running;
    pauseBtns.forEach((b) => {
      if (!b) return;
      b.disabled = !state.running;
      b.textContent = state.paused ? "继续" : "暂停";
    });
    abortBtns.forEach((b) => { if (b) b.disabled = !state.running; });
    if (continueBtn) continueBtn.hidden = state.running;
    if (backBtn) backBtn.hidden = state.running;

    if (info) {
      info.textContent = "提交前倒计时 " + fmtSec(config.countdownMs)
        + " 秒，老师间隔 " + fmtSec(config.byTaskStayMs) + " 秒，可随时暂停或中止";
    }
    if (runStatus) {
      if (state.running) {
        const t = state.current ? (state.current.course + " / " + state.current.teacher) : "准备中";
        runStatus.textContent = "执行中：" + t
          + (state.countdownLeft > 0 ? "（" + fmtSec(state.countdownLeft) + " 秒后提交）" : "");
      } else {
        const s = state.lastStats;
        runStatus.textContent = s
          ? "执行结束：成功 " + s.ok + " 份，失败 " + s.fail + " 份。可继续执行剩余勾选，或返回课程列表。"
          : "执行日志";
      }
    }
  }

  function renderLog() {
    const box = document.getElementById("dep-log");
    if (!box) return;
    box.innerHTML = "";
    state.log.forEach((entry) => {
      const d = document.createElement("div");
      d.className = entry.kind;
      d.textContent = "[" + entry.time + "] " + entry.msg;
      box.appendChild(d);
    });
    box.scrollTop = box.scrollHeight;
  }

  async function refreshTasks(quiet = false) {
    if (state.refreshing) return;
    if (!isByTask()) {
      if (!quiet) log("请先切换到「按任务评教」页面", "err");
      return;
    }
    state.refreshing = true;
    try {
      if (!(await ensureByTaskLoaded())) return;
      const fresh = readTasks();
      state.tasks = fresh;
      const valid = new Set(fresh.map((t) => t.key));
      [...state.selectedKeys].forEach((k) => { if (!valid.has(k)) state.selectedKeys.delete(k); });
      renderTasks();
      if (!quiet) log("已刷新待办：共 " + fresh.length + " 份");
    } finally {
      state.refreshing = false;
    }
  }

  function resetPanelPosition(panel) {
    panel.style.left = "auto";
    panel.style.top = "auto";
    panel.style.right = "16px";
    panel.style.bottom = "16px";
  }

  function showPanel(visible) {
    state.panelVisible = visible;
    const panel = ensurePanel();
    if (!visible) resetPanelPosition(panel);
    panel.style.display = visible ? "flex" : "none";
    return visible;
  }

  /* ---------- 消息与初始化 ---------- */

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === "PING") {
      sendResponse({ ok: true, panelVisible: state.panelVisible });
    } else if (msg.type === "FETCH_QUESTIONS") {
      sendResponse({ questions: readQuestions() });
    } else if (msg.type === "CONFIG_UPDATED") {
      loadEvalConfig().then((cfg) => {
        config = cfg;
        renderControls();
        sendResponse({ ok: true });
      });
      return true;
    } else if (msg.type === "TOGGLE_PANEL") {
      sendResponse({ open: showPanel(!state.panelVisible) });
    } else if (msg.type === "SET_PANEL_VISIBLE") {
      sendResponse({ open: showPanel(!!msg.open) });
    }
  });

  window.addEventListener("hashchange", () => {
    renderPageInfo();
    if (isByTask() && !state.running && !state.refreshing) refreshTasks(true);
  });

  (async () => {
    config = await loadEvalConfig();
    ensurePanel();
    showPanel(config.panelOpen !== false);
    renderPageInfo();
    renderView();
    renderTasks();
    renderLog();
    if (isByTask()) refreshTasks(true);
  })();
})();
