/* DUT评教助手 - 后台服务：给加载/重载扩展前已打开的评教页补注入内容脚本 */
globalThis.EXT = globalThis.EXT || ((typeof browser !== "undefined" && browser && browser.runtime) ? browser : chrome);
const MATCH_PATTERN = "http://jxgl.dlut.edu.cn/evaluation-student-frontend/*";

async function injectIntoExistingTabs(force = false) {
  let tabs = [];
  try {
    tabs = await EXT.tabs.query({ url: MATCH_PATTERN });
  } catch (_) {
    return;
  }
  for (const tab of tabs) {
    if (tab.id == null || tab.status !== "complete") continue;
    try {
      if (force) {
        // 扩展重载时清理旧版面板与守卫，让已打开标签页直接更新到新版
        await EXT.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            delete window.__DLUT_EVAL_LOADED__;
            ["dlut-eval-panel", "dlut-eval-panel-style", "dep-confirm-mask"].forEach((id) => {
              const el = document.getElementById(id);
              if (el) el.remove();
            });
          }
        });
      } else {
        const [{ result }] = await EXT.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => !!window.__DLUT_EVAL_LOADED__
        });
        if (result) continue;
      }
      await EXT.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["compat.js", "config.js", "content.js"]
      });
    } catch (_) {
      // 忽略无法注入的标签页
    }
  }
}

if (EXT.runtime.onInstalled) EXT.runtime.onInstalled.addListener(() => injectIntoExistingTabs(true));
if (EXT.runtime.onStartup) EXT.runtime.onStartup.addListener(() => injectIntoExistingTabs(false));
injectIntoExistingTabs(false);
