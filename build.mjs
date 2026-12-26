#!/usr/bin/env node
/**
 * DUT评教助手 - 多浏览器构建脚本
 *
 * 生成两份可直接加载的扩展目录与 zip 包：
 *   dist/chromium/ + dist/dut-eval-helper-chromium.zip   Chrome / Edge / Brave 等 Chromium 系
 *   dist/firefox/  + dist/dut-eval-helper-firefox.zip    Firefox (Manifest V3)
 *
 * 用法：node build.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, "dist");

const FILES = [
  "manifest.json",
  "compat.js",
  "config.js",
  "content.js",
  "background.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "icon16.png",
  "icon32.png",
  "icon48.png",
  "icon128.png"
];

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyFiles(targetDir, overrides = {}) {
  for (const name of FILES) {
    const src = path.join(ROOT, name);
    if (!fs.existsSync(src)) throw new Error("缺少源文件: " + name);
    const content = overrides[name] ?? fs.readFileSync(src);
    fs.writeFileSync(path.join(targetDir, name), content);
  }
}

function zipDir(dir, outFile) {
  try {
    execFileSync("zip", ["-q", "-r", "-X", outFile, "."], { cwd: dir, stdio: "pipe" });
    return;
  } catch (_) {
    // Windows 无 zip 命令时回退到 PowerShell
  }
  const ps = `Compress-Archive -Path '${dir}\\*' -DestinationPath '${outFile}' -Force`;
  execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { stdio: "pipe" });
}

function main() {
  fs.mkdirSync(DIST, { recursive: true });

  const chromiumDir = path.join(DIST, "chromium");
  resetDir(chromiumDir);
  copyFiles(chromiumDir);

  const firefoxDir = path.join(DIST, "firefox");
  resetDir(firefoxDir);
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  const firefoxManifest = {
    ...base,
    // Firefox MV3 不支持 service_worker，使用 scripts（event page）
    background: { scripts: ["compat.js", "background.js"] },
    browser_specific_settings: {
      gecko: {
        id: "dut-eval-helper@dlut.edu.cn",
        strict_min_version: "109.0"
      }
    }
  };
  copyFiles(firefoxDir, {
    "manifest.json": Buffer.from(JSON.stringify(firefoxManifest, null, 2) + "\n", "utf8")
  });

  const chromiumZip = path.join(DIST, "dut-eval-helper-chromium.zip");
  const firefoxZip = path.join(DIST, "dut-eval-helper-firefox.zip");
  for (const [f] of [[chromiumZip], [firefoxZip]]) {
    if (fs.existsSync(f)) fs.rmSync(f);
  }
  zipDir(chromiumDir, chromiumZip);
  zipDir(firefoxDir, firefoxZip);

  console.log("构建完成：");
  console.log("  Chromium 目录:", path.relative(ROOT, chromiumDir));
  console.log("  Chromium 压缩包:", path.relative(ROOT, chromiumZip));
  console.log("  Firefox 目录:", path.relative(ROOT, firefoxDir));
  console.log("  Firefox 压缩包:", path.relative(ROOT, firefoxZip));
}

main();
