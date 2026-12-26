/**
 * 跨浏览器扩展 API 兼容层
 * Firefox MV3 提供 browser.*（Promise 风格）；Chromium 系（Chrome/Edge/Brave）提供 chrome.*（MV3 同样支持 Promise）。
 * 所有业务脚本统一通过 EXT 调用扩展 API，避免浏览器差异。
 */
globalThis.EXT = globalThis.EXT || ((typeof browser !== "undefined" && browser && browser.runtime) ? browser : chrome);
