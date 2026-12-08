---
name: pixel-compare
description: 像素级视觉比对：用户给一张设计稿绝对路径（截图视口默认 1440x900@2x，用户显式给出尺寸才覆盖），Agent 用 chrome-devtools MCP 自行从浏览器截取同尺寸实拍图（先 emulate 视口再截图），与设计稿用 pixelmatch 逐像素比对，输出不匹配像素占比与红黄高亮差异图。当用户要求"比对两张图 / 视觉对比 / 像素比对 / 截图对比 / UI 还原度检查 / diff 两张图 / 视觉回归验证 / 设计稿还原度"时使用。
---

# pixel-compare 像素级视觉比对（设计稿 vs 浏览器实拍）

## 输入约定

用户给两个输入，实拍图由 Agent 自己产出：

- **设计稿绝对路径**：只读文件，绝不修改/缩放设计稿本身（脚本只在内存里处理，原图不动）
- **截图视口尺寸**：**默认 1440x900@2x（即物理 2880×1800），直接使用，不要向用户询问确认**；仅当用户显式给出尺寸时才用用户给的值。不要从设计稿图片反推尺寸
- 实拍截图：Agent 通过 chrome-devtools MCP 按上述尺寸从浏览器当前会话截取
- 例外：用户给了两张现成图片路径时，跳过截图环节直接比对（模式 B）

## 执行流程

### 第 1 步：浏览器截图（chrome-devtools MCP）

把尺寸（用户显式给的，或默认 1440x900@2x）换算成 emulate 参数 `"<CSS宽>x<CSS高>x<DPR>"`：如 1440x900@2x → `1440x900x2`（物理输出 2880×1800）。尺寸与设计稿物理尺寸一致时，截图与设计稿零缩放比对。

遵循 chrome-devtools-browser-ops 规则：**调用任何 chrome-devtools 工具前，先 Read 对应 `mcps/chrome-devtools/tools/<tool-name>.json` schema，不要猜参数**。

1. `list_pages`：列出当前打开的 tab，定位目标页面；找不到目标或多个候选时，向用户确认
2. `emulate`：设置视口模拟，`viewport` 用上一步换算的参数。这一步等价于 DevTools 手动开设备模拟模式
3. `take_screenshot`：`filePath` 落盘到 `.pixel-diff/<页面名>-截图-<YYYYMMDD>-<DPR>x.png`，`fullPage: false`（截视口）
4. 用 `sips -g pixelWidth -g pixelHeight` 验证截图物理尺寸 = CSS尺寸×DPR（如 2880×1800），同时用 Read 目检内容正确（页面完整、状态符合预期）

关键经验（必读）：

- **不要先截后补**：用户 DevTools 面板里开着的设备模拟状态对 Agent 的独立 CDP 连接不生效，直接 `take_screenshot` 会拿到浏览器真实视口（可能是错误尺寸/残缺画面）。**必须先 `emulate` 设置视口，再截图**
- **不要刷新页面**：不要 `navigate_page` / reload——用户页面可能有已填表单、登录态等会话状态，直接截当前会话
- 视口模拟默认**保留不清理**（用户可能继续调样式）；用户要求恢复时，`emulate` 只传 `pageId`、省略 `viewport` 即可清除
- `emulate` 每次调用会替换全部模拟设置，需要的参数一次性传全

### 第 2 步：比对

```bash
node <skill目录>/scripts/compare.mjs <实拍截图路径> <设计稿路径> --json
```

`<skill目录>` 指本 SKILL.md 所在目录，随安装位置变化（Qoder 项目内安装通常是 `.qoder/skills/pixel-compare`），调用前替换为实际绝对路径。

选项：

- `--threshold <0~1>`：颜色容差，默认 0.1（越大越宽容，抗锯齿噪点更少）
- `--out <路径>`：差异图输出路径；不传时默认输出到项目根目录 `.pixel-diff/diff-<A名>-vs-<B名>.png`（隐藏目录自动创建，已被 .gitignore 忽略）
- `--json`：以 JSON 输出全部结果字段（mismatchedPixels / totalPixels / mismatchPercent / diffPath 等），便于精确取数

### 模式 B：两张图都由用户提供

```bash
node <skill目录>/scripts/compare.mjs <图A路径> <图B路径> [选项]
```

先确认两个路径存在，直接比对，其余同上。

### 第 3 步：报告

按模板汇报（需注明截图来源与视口参数）：

```markdown
视觉比对结果（threshold 0.1）：
- 实拍截图：xxx.png（W×H，浏览器 <W>x<H>@<DPR>x 实拍）
- 设计稿：xxx.png（W×H）
- 不匹配像素：N / 总像素 T（P%）
- 结论：<一致 / 局部差异 / 明显差异>，差异集中在 <区域描述，依据差异图>
- 差异图：<路径>
```

需要查看差异位置时，用 Read 打开差异图展示给用户。

## 结果判读参考

- 0%：完全一致
- < 1%：抗锯齿/图片压缩噪声级别，视为基本一致
- 1% ~ 5%：存在局部差异，看差异图定位具体区域
- > 5%：明显布局或内容差异

## 注意

- 默认尺寸 1440x900@2x 与设计稿物理尺寸一致时，pixelmatch 零拉伸最准；若不一致脚本会按 fill 拉伸对齐（可能引入失真）——**不要因此回头询问用户**（用户已明确默认 1440x900@2x 不询问），直接比对，但必须在报告中注明"按 fill 拉伸对齐，可能引入失真"
- `threshold` 只调颜色容差，不能弥补布局错位；大面积错位会直接推高不匹配比例
- 深浅色主题、字体渲染差异会产生基线噪声，必要时提高 `--threshold` 重跑一次对照
- 浏览器操作一律走 chrome-devtools MCP；不可用时才降级 browser-use MCP，并说明原因
