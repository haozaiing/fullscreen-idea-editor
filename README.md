# 全屏 IDEA 编辑器

Chrome / Edge **Manifest V3** 扩展：在网页输入框里用 **JetBrains Darcula + Monaco** 全屏编辑（对齐 Nacos 配置页 F1 体验），并提供可全局召唤、可记住位置的**临时便贴**窗口。

当前版本：`1.4.4`

## 效果预览

临时便贴（Monaco + Darcula，可切换 TEXT / JSON / MD / YAML / XML）：

![临时便贴效果图](docs/screenshots/scratchpad.png)

## 功能

### 输入框全屏编辑

- 光标在 `textarea` / `input` / `contenteditable`（及可探测的 CodeMirror / Ace / Monaco）中按快捷键打开全屏编辑器
- Monaco 语法高亮、折叠、Minimap；支持 TEXT / JSON / Markdown / YAML / XML
- `Esc` 或「应用并关闭」写回原字段（不撑大原控件），并触发 `input` / `change`
- F1 在**页面主世界**拦截（`inject/nacos-hotkeys.js`），避免被 Chrome 帮助页抢走

### 临时便贴（独立窗口）

- Chrome **全局快捷键**召唤（对齐「梦想划词翻译」Ctrl+Shift+数字）
- 单例窗口：再按同一快捷键 → 置顶已有窗口；可最小化到任务栏
- **记住上次位置与大小**（含最大化）；关闭后再开仍在原处
- 内容保存在本机 `chrome.storage.local`；Esc 关闭并自动保存

## 安装

1. 克隆本仓库，或下载源码并解压
2. 打开 `chrome://extensions/`（Edge：`edge://extensions/`）
3. 打开 **开发者模式**
4. **加载已解压的扩展程序** → 选择本仓库根目录（含 `manifest.json` 的那一层）
5. 若用本地 `file://` 测试页：扩展详情里勾选 **允许访问文件网址**
6. **刷新**目标网页后再试快捷键

改代码后：扩展页点 **重新加载**，再刷新网页。

本地冒烟页：`demo/test-page.html`

## 快捷键

| 操作 | 默认快捷键 | 说明 |
|------|------------|------|
| 打开全屏编辑器 | **F1** | 需焦点在输入框；可在扩展「快捷键设置」中改绑 |
| 备用打开编辑器 | **Ctrl+Shift+E**（macOS：⌘⇧E） | 页面内兼容键，可在设置中关闭 |
| 编辑器内保存草稿 | **Ctrl/Cmd+S** | 全屏编辑器内 |
| 退出并写回 | **Esc** | 全屏编辑器 |
| 打开 / 置顶临时便贴 | **Ctrl+Shift+1**（macOS：⌘⇧1） | **仅** Chrome 全局命令；须在系统快捷键页确认已绑定且为「全局」 |

也可：

- 右键菜单 → **在全屏编辑器中打开** / **打开临时便贴**
- 扩展图标弹层 → **打开当前页编辑器** / **打开临时便贴**

### 关于两套快捷键

| 类型 | 配置入口 | 作用范围 |
|------|----------|----------|
| 输入框编辑（F1 等） | 扩展「快捷键设置」 | 普通网页内，扩展自己监听 |
| 临时便贴 | `chrome://extensions/shortcuts` | 系统级 **全局**（扩展改不了这张表） |

若便贴无反应：打开设置页中的「打开 Chrome 全局快捷键页」，确认「打开或置顶临时便贴」已绑定，并选 **全局**。

## 使用流程（预期）

1. 聚焦网页输入框 → 按 F1 → 全屏 IDEA Monaco → Esc 写回  
2. 任意处按全局 Ctrl+Shift+1 → 打开便贴；拖到习惯位置 / 最大化后关闭 → 下次呼出仍在该位置与尺寸  
3. 便贴 Esc 关闭并自动保存；可最小化到任务栏，再按快捷键置顶还原  

## 项目结构

```
fullscreen-idea-editor/
├── manifest.json          # MV3 清单
├── background.js          # Service Worker：命令、右键、便贴单例与窗口几何记忆
├── content/               # 内容脚本：找字段、全屏 overlay、草稿
├── inject/nacos-hotkeys.js# 主世界 F1 拦截（对齐 Nacos）
├── editor/                # 全屏编辑器页（iframe）
├── scratch/               # 临时便贴独立窗口页
├── shared/settings.js     # 设置读写
├── options/               # 选项页
├── popup/                 # 扩展弹层
├── vendor/monaco/         # 已 vendored 的 Monaco
├── vendor/js-yaml/        # YAML 格式化
└── demo/test-page.html    # 本地测试页
```

## 开发

依赖仅用于更新 vendor（日常加载扩展**不需要**再跑 npm）：

```bash
npm install
npm run vendor:monaco
```

- 设置：`chrome.storage.sync` → `ideaFsSettings`
- 便贴正文与窗口几何：`chrome.storage.local`
- 当前便贴窗口 id：`chrome.storage.session`

## 权限说明

| 权限 | 用途 |
|------|------|
| `storage` | 设置、草稿、便贴内容与窗口位置 |
| `contextMenus` | 右键菜单 |
| `scripting` / `activeTab` / `webNavigation` | 注入与刷新后的内容脚本 |
| `<all_urls>` / `file:///*` | 在网页（及可选本地文件）上启用 |

## 许可

MIT（见 `package.json`）

## 致谢

- 全屏交互参考 [Nacos](https://nacos.io/) 控制台配置编辑体验  
- 全局召唤窗交互对齐「梦想划词翻译」类扩展（`commands` + `global: true`、窗口几何记忆）  
- 编辑器：[Monaco Editor](https://microsoft.github.io/monaco-editor/)
