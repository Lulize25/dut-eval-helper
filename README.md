# DUT评教助手

面向大连理工大学学生端评教系统的浏览器扩展：按自定义答案表批量填写问卷，提交前倒计时确认，支持逐题自动滚动、暂停/中止与完整执行日志。

> 评教结果代表你本人的真实评价。请自行在配置页确定每道题的选项与教学建议，本扩展不会替你生成或臆造评价内容。

**快速下载**：[最新版安装包（Releases）](https://github.com/Lulize25/dut-eval-helper/releases/latest) · [Chrome/Edge 版](https://github.com/Lulize25/dut-eval-helper/releases/download/v1.0.2/dut-eval-helper-chromium.zip) · [Firefox 版](https://github.com/Lulize25/dut-eval-helper/releases/download/v1.0.2/dut-eval-helper-firefox.zip)

## 功能特性

- **课程/教师粒度勾选**：在「按任务评教」页自动读取当前选中学期内未完成课程与可评教教师，按课程卡片展示，支持整课选择或单选教师
- **自定义答案表**：按题号配置选项序号，提供默认选项（全部为最佳答案）和通用教学建议
- **逐题自动滚动**：填写时自动把当前题滚到可视区域中央，填到哪翻到哪
- **安全风险较低**：设置选择间隔，操作速度接近人快速点击速度，被误封概率较小
- **执行日志视图**：执行中与刚结束隐藏课程列表，只显示按时间正序写入并自动滚到底部的日志；结束后可选择「继续执行」或「返回课程列表」

## 支持的浏览器

| 浏览器 | 支持情况 | 安装方式 |
|---|---|---|
| Chrome / Edge / Brave / Opera 等 Chromium 系 | 支持（Manifest V3） | 加载 `dist/chromium` 目录或 `dut-eval-helper-chromium.zip` |
| Firefox 109+（建议 121+） | 支持（Manifest V3，已适配后台脚本与 API 兼容层） | 加载 `dist/firefox` 目录，或通过 `about:debugging` 载入临时附加组件 |
| Safari | 不支持 | 扩展 API 不兼容，暂不适配 |

## 安装教程

### Chrome / Edge

1. 从 Releases 下载 `dut-eval-helper-chromium.zip` 并解压；或直接下载本仓库的 `dist/chromium` 目录
2. 打开 `chrome://extensions/`（Edge 为 `edge://extensions/`），开启右上角 **开发者模式**（Edge在左下角）
<table>
  <tr>
    <td align="center">
      <img width="460" alt="Google浏览器" src="https://github.com/user-attachments/assets/63088050-fb22-455f-ba20-3c0bde7f260c" /><br>
      Google浏览器
    </td>
    <td align="center">
      <img width="460" alt="Edge浏览器" src="https://github.com/user-attachments/assets/859f88c6-4495-4710-b564-8003d775d0fb" /><br>
      Edge浏览器
    </td>
  </tr>
</table>
4. 点击 **加载已解压的扩展程序**，选择解压后的目录（如`D:\dut-eval-helper-chromium`）
5. 浏览器工具栏「插件」中出现蓝底白字「评」图标即安装成功；可将其固定到工具栏
<table>
  <tr>
    <td align="center">
      <img width="512" height="882" alt="image" src="https://github.com/user-attachments/assets/bb1765fb-2bb7-40c5-b431-e62232ef5291" />
      Google浏览器
    </td>
    <td align="center">
      <img width="614" height="903" alt="image" src="https://github.com/user-attachments/assets/91548cae-0048-464b-8d9d-696e0dc330d4" />
      Edge浏览器
    </td>
  </tr>
</table>


### Firefox

1. 下载 `dut-eval-helper-firefox.zip` 并解压至 `dist/firefox` 目录
2. 地址栏输入 `about:debugging#/runtime/this-firefox`
3. 点击 **载入临时附加组件**，选择 `dist/firefox/manifest.json`
4. 点击工具栏「评」图标打开配置页

> 说明：未签名的 Firefox 扩展无法通过附加组件商店正式安装，使用「载入临时附加组件」时，每次重启 Firefox 后需重新载入一次。

### 从源码构建

需要 Node.js 16+：

```bash
node build.mjs
```

会在 `dist/` 下生成 `chromium/`、`firefox/` 两个目录及对应的两个 zip 压缩包。

## 使用教程

### 第 1 步：进入评教系统

1. 打开**综合教育管理系统**并进入**学生总结性评教**页面
2. 也可点击浏览器工具栏「评」图标，在配置页顶部点击 **打开综合教育管理系统 ↗**并打开『学生总结性评教』


### 第 2 步：确认配置

点击工具栏「评」图标，打开配置页：

- **选择题答案表**：按题号填写选项序号（第 1 项 = 1）。默认配置已按「每题选最好一档」整理，其中第 9、10 题为反向题，已选「否」
- **默认教学建议（第 13 题）**：填写你希望使用的建议语，支持随时修改（已设置默认语句）
- **执行参数**：
  - 提交前倒计时：默认 `5 秒`
  - 选项点击间隔：默认 `300 毫秒`
  - 评教页停留时间（相邻两位老师之间在按任务评教页的等待）：默认 `2 秒`
- **打开悬浮面板**：顶部开关，默认关闭；
- **配置修改**：更改以上选项修改配置，修改后立即保存，若已打开悬浮面板，需刷新重置
- **恢复默认**：底部按钮，点击后需二次确认

### 第 3 步：勾选并执行

1. 打开配置页顶部的 **打开悬浮面板** 开关，评教页右下角出现的悬浮框
2. 悬浮框内按课程卡片列出未完成课程与教师，可点「整课选择」或单独勾选教师
3. 点击 **开始批量执行**，在确认窗口核对份数、倒计时与教学建议后点 **确认开始**
4. 执行中悬浮框中逐条记录执行日志并短暂，可供检查运行状态
5. 执行结束后停留在日志视图，可点 **继续执行** 处理剩余已勾选教师，或点 **返回课程列表** 重新勾选

### 文件路径速查

- 根目录即 Chromium 版扩展源码，可直接用于「加载已解压的扩展程序」
- `dist/chromium/` 与 `dist/dut-eval-helper-chromium.zip`：Chrome / Edge 发行包
- `dist/firefox/` 与 `dist/dut-eval-helper-firefox.zip`：Firefox 发行包
- `config.js`：默认答案表与配置读写
- `content.js`：悬浮面板、课程读取、问卷填写与批量执行
- `popup.html/css/js`：工具栏配置页
- `background.js`：给已打开标签页补注入内容脚本
- `compat.js`：跨浏览器 API 兼容层（`browser.*` / `chrome.*`）
- `build.mjs`：多浏览器打包脚本



## 免责声明

本工具仅供学习、交流使用，请遵守学校相关规定，并确认提交内容符合真实意愿。作者不对因使用本工具产生的账号或学业后果承担责任。
