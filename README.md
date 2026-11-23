# 全屏 IDEA 编辑器

Chrome Manifest V3 扩展：把页面上的文本框在 **全屏 JetBrains Darcula / Monaco 编辑器** 中打开（对齐 Nacos 配置页 F1 全屏体验），写回原字段（不撑大原控件）。

## 与 Nacos 的对应关系

| Nacos 控制台 | 本扩展 |
|-------------|--------|
| Monaco Editor + 深色主题 | Monaco + IDEA Darcula 主题 |
| `initFullScreenEvent`：`document.body` 上 `keydown`，`e.key==='F1'` 时 `e.preventDefault()` 再全屏 | **页面主世界**注入同样逻辑（`inject/nacos-hotkeys.js`） |
| `Esc` 退出全屏 | `Esc` 写回原输入框并关闭 |
| YAML/JSON/XML 语法高亮、折叠、Minimap | 同等能力（可手动切换格式） |

> 关键点：F1 的 `preventDefault` 必须跑在**页面 JS 主世界**（与 Nacos 一致）。只在 content script 隔离世界里拦截，Chrome 帮助页仍可能抢走 F1。

## 安装（本机目录）

推荐目录：`D:\Project\demo\fullscreen-idea-editor`（目录内直接有 `manifest.json`）。

1. Chrome 打开 `chrome://extensions/`
2. 打开 **开发者模式**
3. **加载已解压的扩展程序** → 选上述目录
4. 若用本地 `file://` 测试页：扩展详情里勾选 **允许访问文件网址**
5. **刷新**目标网页后再试快捷键
6. 点击扩展图标 → **快捷键设置**，可改绑打开键（默认 F1）

改代码后：扩展页点 **重新加载**，再刷新网页。

本地冒烟可用：`demo/test-page.html`。

## 快捷键

| 操作 | 快捷键 |
|------|--------|
| 打开全屏编辑器 | **F1**（默认，Nacos 同款主世界拦截）可在设置里改绑 |
| 备用 | **Ctrl + Shift + E**（macOS：⌘⇧E，可在设置里关） |
| 编辑器内保存草稿 | **Ctrl/Cmd + S** |
| 退出并写回当前输入框 | **Esc**（或「应用并关闭」） |

也可：右键 → **在全屏编辑器中打开**，或点扩展图标 → **打开当前页编辑器**。

## 管理界面

- 扩展图标弹层：查看当前快捷键、打开编辑器、进入设置
- 选项页「快捷键设置」：改绑页面热键、开关兼容组合键、跳转 `chrome://extensions/shortcuts`

## 预期行为

1. 光标在 textarea / input / contenteditable（等）里  
2. 按 `F1` → **不应再弹出 Chrome 帮助**，而是全屏 IDEA Monaco 编辑器  
3. 按 `Esc` → 关闭全屏，内容写回，并触发 `input`/`change`

## 支持字段

textarea、常见 input、contenteditable、可探测的 CodeMirror / Ace / Monaco。

## 开发说明

- Monaco vendor：`vendor/monaco/vs`
- Nacos 快捷键复刻：`inject/nacos-hotkeys.js`（web_accessible，由 content script 注入主世界）
- 设置存储：`chrome.storage.sync` → key `ideaFsSettings`
