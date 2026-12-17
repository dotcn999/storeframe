[English](./README.md) | 中文

# storeframe

跨平台 App Store 创意素材生成流水线与 Agent Skill，专为搭配 **[goldie](https://github.com/software-mansion-labs/goldie)** 使用而设计。

- **goldie** 负责驱动 iOS 模拟器（`goldie capture`），自动固定状态栏（`9:41`）并抓取干净的原始应用截图（`goldie/out/raw/iphone-6.9/*.png`）。
- **storeframe** 接管这些原始 PNG，自动渲染全套可直接上传 App Store Connect 的素材——包括 **iPhone 6.3 英寸截屏**（`1206 × 2622`，对应 App Store Connect 当前的默认页签 **带灵动岛的 iPhone（中等显示屏）**；也可切换 `1179 × 2556` 6.1 英寸或 `1320 × 2868` 6.9 英寸，含破框浮层、深色景深、跨屏无缝全景与小组件）、以及 Goldie 原生未覆盖的 **标题横幅（Header）**（`5244 × 2950`、`3840 × 1646`）与 **搜索结果创意图（Search Results）**（`5244 × 2950`、`3840 × 2560`、`1920 × 1280`），并自动去除 Alpha 通道（`rgb24`）及校验像素规格。

---

## 环境要求

- **Node.js** 20+
- **ffmpeg**（已加入 `PATH`：macOS `brew install ffmpeg` / Linux `apt install ffmpeg` / Windows `winget install ffmpeg`）
- **Google Chrome** 或 Playwright Chromium（`npx playwright install chromium`，也可通过环境变量 `STOREFRAME_BROWSER=/path/to/chrome` 指定）

---

## 安装 CLI 与 Agent Skill

### 1. 安装 CLI
```bash
npm i -g github:dotcn999/storeframe
# 若已发布至 npm，也可使用：npm i -g storeframe 或 npx -y storeframe <command>
```

### 2. 安装 Skill（兼容 Claude Code / Codex / Cursor / Antigravity）
```bash
npx skills add dotcn999/storeframe
```

或者手动将仓库中的 [`skills/storeframe`](./skills/storeframe) 复制到对应工具的全局 Skills 目录：
- **Claude Code**：`~/.claude/skills/storeframe`
- **Codex**：`~/.codex/skills/storeframe`
- **Cursor / OpenClaw / Agents**：`~/.agents/skills/storeframe`
- **Antigravity**：`~/.gemini/config/skills/storeframe`

---

## 两种渲染模式

1. **内置编辑风模式**：仅需编辑一份 `storeframe.config.json`，即可使用 4 套主题预设（`editorial-warm`、`obsidian-gold`、`nordic-mint`、`cobalt-studio`）和 5 种截屏原型（`hero-popout`、`dark-depth`、`panorama-bridge`、`widgets`、`clean-tilt`）。
2. **自定义模板插槽（`--custom` / `"template": "./template.html"`）**：在各个 App 仓库中引入 `/src/sdk.js` 自由编写专属 HTML/CSS（如极简白盒风、插画风、Bento 数据网格等），彻底不受内置样式束缚，同时复用 `storeframe` 的原图挂载、全景切片、去透明通道与尺寸校验能力。

---

## 方式一：在 App 仓库里直接用自然语言指挥 AI Agent（推荐）

当你已经把 `goldie` 和 `storeframe` 安装到全局 Skills 目录后，在 **Claude Code、Codex、Cursor 或 Antigravity** 中打开你的移动 App 仓库，直接发一句话即可驱动整套流程：

- **量身定制一套原创风格（不套固定模板）**：
  > “先用 `goldie` 抓这个 App 的原始模拟器截图，再用 `storeframe` 的自定义模板模式，按我这个 App 的视觉风格设计一套专属的 App Store 截屏、标题横幅和搜索结果图（中英文双语）。”
- **快速使用内置主题出图**：
  > “用 `goldie` 抓原图，再用 `storeframe` 的 `nordic-mint` 主题出全套 App Store 截屏、标题和搜索结果图。”
- **手头已有现成截图（不跑 Goldie）**：
  > “我把原始截图放在 `screenshots/raw/` 里了，用 `storeframe --custom` 帮我做一套极简风格的 App Store 截屏、标题横幅和搜索结果图。”

Agent 会自动完成初始化配置、编写模板或文案、渲染输出、去透明通道校验，并查看生成的 `preview-board.png` 自检。后续想微调直接继续对话即可（例如“标题字号再大一点”、“第 3 张换成浅色背景”）。

---

## 方式二：命令行手动工作流

在你的移动 App 仓库根目录依次执行：

```bash
# 1. 检查运行环境
storeframe doctor

# 2. 用 Goldie 抓取原始模拟器截屏
GOLDIE_CONFIG=goldie/goldie.config.ts goldie capture

# 3. 初始化配置（加上 --custom 会额外生成独立的 template.html 和 template.css）
storeframe init --from-goldie goldie/out/raw/iphone-6.9 --custom

# 4. 渲染配置文件中的所有语言版本
storeframe render --config storeframe/storeframe.config.json --locale all

# 5. 启动本地交互预览台（切换语言、实时预览主题、开关安全区辅助线、可视化拖拽编辑）
storeframe preview --config storeframe/storeframe.config.json
```

常用参数：
- 仅重跑某一栏：`--only screenshots`、`--only header` 或 `--only search`
- 临时切换内置主题：`--theme cobalt-studio`
- 临时指定外部模板：`--template ./my-style.html`
- 临时指定截屏尺寸档：`--device iphone-6.3`（默认，`1206 × 2622`）、`--device iphone-6.1`（`1179 × 2556`）或 `--device iphone-6.9`（`1320 × 2868`）；也可在配置中写 `"screenshotDevice"`。

### 可视化编辑（Studio 侧边面板）

在 Studio 中点击 **可视化编辑** 即可开启拖拽层与右侧 Studio 面板：

**画布**
- **拖动**画板里的手机、标题、卡片、胶囊标签、小组件或角标即可调整位置（按画板原始像素记录，预览与导出结果一致）。
- 选中元素后显示与元素同角度的**变换框**：拖动**四角控制点**等比缩放（默认以对角为锚点，按住 `Alt` 从中心缩放，`Shift` 吸附 5%），拖动**顶部圆形手柄**直接旋转（默认 0.1° 精度，按住 `Shift` 吸附 15°），拖动时在指针旁实时显示角度 / 缩放读数；旋转/缩放过程中按 `Esc` 取消。
- **双击**任意文字可直接修改；`Enter` 确认，`Esc` 取消。文案覆盖按语言分别保存。
- 选中后用**方向键**微调 1px（按住 `Shift` 为 10px），`Esc` 取消选中；`⌘/Ctrl+Z` 撤销、`⇧⌘/Ctrl+Z` 重做。

**卡片 Pages**
- 拖拽手柄或 ↑/↓ **排序**卡片，支持**复制**与**删除**。
- 切换单张卡片的**版式**（内置模板切 `archetype`，自定义模板切 `variant`；双屏拼图保持固定）。
- 通过 `rawDir` 缩略图**更换截图**（主屏 / 左屏 / 右屏 / 桥接屏）。
- 在侧栏直接编辑当前卡片的**全部文案字段**，与画布内联编辑实时同步。

**选中元素 Element**
- 精确调整 **X / Y / 旋转 / 缩放**，以及**重置该元素**；按住 X / Y / 旋转 / 缩放 标签左右拖动即可**滑动微调**（`Shift` 10 倍速、`Alt` 0.1 倍速），输入框同步实时更新。

**外观 Design**
- **真机边框 Frame**：在 银色（`17-pro-silver`）/ 深蓝（`17-pro-blue`）/ 宇宙橙（`17-pro-orange`）/ 无边框（`none`）之间切换真实 iPhone 17 Pro 边框素材（`assets/frames/`，带透明屏幕切口与灵动岛，自动合成截图）；默认 `17-pro-silver`，也可在配置顶层用 `"frame": "17-pro-blue"` 指定。选中态存入 `edits.design.frame`。
- 内置模板：4 个**主题预设**色块、强调色 / 香槟色 / 鼠尾草绿 / 画布 / 正文等 token 取色器、字体预设。
- 自定义模板：通过 `storeframe.config.json` 的可选 `editor` 配置声明取色器与字体选项；设置 `"editor": { "frames": true }` 即可复用同一套真机边框。

**导出 Export**
- 选择当前语言或全部语言，点击 **导出截图** 即可在 Studio 内直接跑完整渲染，显示实时日志与输出目录。

**重置与历史**：底部 **重置全部** 可清除所有覆盖（可撤销）；旁边显示保存状态，保存失败可点击重试。

所有修改自动写回 `storeframe.config.json` 的 `edits` 字段（`elements` 变换、`text` 分语言文案、`slides` 排序/覆盖/新增/删除、`design` 预设 / 真机边框 / CSS 变量覆盖），之后执行 `storeframe render` 会自动应用相同结果。自定义模板只需引入 `/src/editor.js`、给可拖拽块加 `data-sf-move="<id>"`、给可编辑文字叶子加 `data-sf-text="<path>"`，并可传 `onRerender` 回调让结构性编辑免刷新重渲染；要用真机边框时再引入 `/src/frames.css` 并给手机容器加 `data-sf-device` / `data-sf-device-screen`（`storeframe init --custom` 生成的模板已内置示例，详见 `skills/storeframe/references/config-schema.md`）。

---

## 产物与 App Store Connect 上传对应表

渲染产物输出在 `storeframe/out/<locale>/` 下，均为无 Alpha 通道（`rgb24`）的 PNG：

| 输出路径 | 像素尺寸 | App Store Connect 上传位置 |
|---|---|---|
| `screenshots/*.png` | `1206 × 2622`（默认 6.3 英寸）· `1179 × 2556`（6.1 英寸）· `1320 × 2868`（6.9 英寸） | **App 预览和截屏** → 带灵动岛的 iPhone（中等显示屏） |
| `header/header-*.png` | `5244 × 2950`、`3840 × 1646` | **标题和搜索结果** → **标题** |
| `search/search-*.png` | `5244 × 2950`、`3840 × 2560`、`1920 × 1280` | **标题和搜索结果** → **搜索结果** |
| `preview-board.png` | 总览画板 | 本地视觉验收用（无需上传） |

---

## 仓库内置示例

- 内置编辑风示例：`npm run demo`（[`examples/cadence`](./examples/cadence)）
- 自定义 Apple 极简白盒示例：`npm run demo:minimal`（[`examples/minimal-custom`](./examples/minimal-custom)）
