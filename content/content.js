/**
 * Content script entry.
 * 页面快捷键在 PAGE MAIN WORLD 按 Nacos 方式监听（body keydown + preventDefault），
 * 支持组合键；命中后经 postMessage 通知本脚本打开编辑器。
 *
 * 便贴快捷键另在隔离世界 capture 监听（参考划词翻译 select-translate）。
 * 扩展重载后 background 会重新注入：先 destroy 旧实例，避免 context invalidated。
 */
(function () {
  "use strict";

  const INSTANCE_KEY = "__ideaFsEditorInstance";
  const prev = window[INSTANCE_KEY];
  if (prev && typeof prev.destroy === "function") {
    try {
      prev.destroy();
    } catch (_) {
      /* ignore */
    }
  }

  const MSG_FROM_MAIN = "idea-fs-nacos-hotkeys";
  const MSG_TO_MAIN = "idea-fs-nacos-settings";
  const S = window.IdeaFsSettings;
  const teardownFns = [];
  let alive = true;

  function on(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    teardownFns.push(() => {
      try {
        target.removeEventListener(type, handler, options);
      } catch (_) {
        /* ignore */
      }
    });
  }

  function destroy() {
    alive = false;
    while (teardownFns.length) {
      try {
        teardownFns.pop()();
      } catch (_) {
        /* ignore */
      }
    }
    if (window[INSTANCE_KEY] === instance) {
      try {
        delete window[INSTANCE_KEY];
      } catch (_) {
        window[INSTANCE_KEY] = undefined;
      }
    }
  }

  const instance = { destroy };
  window[INSTANCE_KEY] = instance;
  window.__ideaFsEditorBound = true;

  let openSession = null;
  let opening = false;
  let settings = S
    ? S.normalizeSettings(null)
    : {
        openKey: "F1",
        openHotkey: {
          key: "F1",
          code: "F1",
          ctrl: false,
          alt: false,
          shift: false,
          meta: false,
        },
        scratchHotkey: {
          key: "1",
          code: "Digit1",
          ctrl: true,
          alt: false,
          shift: true,
          meta: false,
        },
        enableChromeCommand: true,
        enableLegacyCtrlShiftE: true,
        enableLegacyAltShiftE: false,
      };

  function isEditorOpen() {
    return !!document.getElementById(window.IdeaEditorUI.ROOT_ID);
  }

  function injectNacosHotkeysMainWorld() {
    // 每次 content 实例启动都注入一次；脚本入口会 destroy 旧主世界监听再重绑
    const script = document.createElement("script");
    script.src =
      chrome.runtime.getURL("inject/nacos-hotkeys.js") + "?v=" + Date.now();
    script.onload = () => {
      document.documentElement.dataset.ideaNacosHotkeys = "1";
      script.remove();
      pushSettingsToMainWorld();
    };
    script.onerror = () => {
      console.warn("[全屏IDEA编辑器] 注入 Nacos 快捷键脚本失败");
      pushSettingsToMainWorld();
    };
    (document.head || document.documentElement).appendChild(script);
  }

  function pushSettingsToMainWorld() {
    const openHotkey = settings.openHotkey || {
      key: settings.openKey || "F1",
      code: "",
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    };
    const scratchHotkey = settings.scratchHotkey || {
      key: "1",
      code: "Digit1",
      ctrl: true,
      alt: false,
      shift: true,
      meta: false,
    };
    window.postMessage(
      {
        source: MSG_TO_MAIN,
        openHotkey,
        scratchHotkey,
        // 兼容旧注入：仅主键；无主键时不传以免误回退成 F1
        openKey: openHotkey.key || undefined,
      },
      "*"
    );
  }

  const SCRATCH_PING_KEY = "ideaFsScratchHandledAt";

  function markScratchHandled() {
    try {
      chrome.storage.local.set({ [SCRATCH_PING_KEY]: Date.now() });
    } catch (_) {
      /* ignore */
    }
  }

  function openScratchpad() {
    markScratchHandled();
    try {
      chrome.runtime.sendMessage({ type: "OPEN_SCRATCHPAD" }, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {
      /* ignore */
    }
  }

  /**
   * 划词翻译做法：在 content script 隔离世界用 capture 监听组合键，
   * 不依赖页面 body 是否冒泡、也不依赖 chrome://extensions/shortcuts 是否可改。
   */
  function isScratchShortcut(e) {
    if (!e || e.defaultPrevented || e.isComposing) return false;
    const hotkey = settings.scratchHotkey;
    if (!hotkey || !hotkey.key) return false;
    if (S && S.matchHotkey) return S.matchHotkey(e, hotkey);
    // 无 settings 模块时的兜底：Ctrl+Shift+1 / Digit1
    if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey || e.repeat) return false;
    if (e.code === "Digit1" || e.code === "Numpad1") return true;
    const k = e.key === "!" ? "1" : e.key;
    return k === "1";
  }

  function detectLanguage(text, hint) {
    const h = String(hint || "").toLowerCase();
    const t = String(text || "");
    const trimmed = t.trim();
    if (/\bmarkdown\b|\.md\b/.test(h)) return "markdown";
    if (/\byaml\b|\.ya?ml\b/.test(h)) return "yaml";
    if (/\bjson\b|\.json\b/.test(h)) return "json";
    if (/\bxml\b|\.xml\b|\bhtml\b|\.html?\b/.test(h)) return "xml";
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        JSON.parse(trimmed);
        return "json";
      } catch (_) {
        /* fallthrough */
      }
    }
    if (/^<\?xml\b/i.test(trimmed) || /^<[a-zA-Z!][\s\S]*>/.test(trimmed)) return "xml";
    if (
      /^#{1,6}\s+\S/m.test(t) ||
      /^\s*[-*+]\s+\S/m.test(t) ||
      /\[.+\]\(.+\)/.test(t)
    ) {
      return "markdown";
    }
    if (/^---\s*$/m.test(t) || /^[\w./-]+\s*:\s*(?:\S|$)/m.test(t)) return "yaml";
    return "plaintext";
  }

  function isLegacyOpenShortcut(e) {
    if (e.repeat) return false;
    const key = e.key;
    const code = e.code;
    const isE = key === "e" || key === "E" || code === "KeyE";
    if (!isE) return false;
    if (
      settings.enableLegacyCtrlShiftE &&
      e.ctrlKey &&
      e.shiftKey &&
      !e.altKey &&
      !e.metaKey
    ) {
      return true;
    }
    if (
      settings.enableLegacyCtrlShiftE &&
      e.metaKey &&
      e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey
    ) {
      return true;
    }
    if (
      settings.enableLegacyAltShiftE &&
      e.altKey &&
      e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      return true;
    }
    return false;
  }

  async function openEditor() {
    if (opening) return;
    if (isEditorOpen() && openSession) {
      openSession.textarea?.focus();
      return;
    }

    const Fields = window.IdeaEditorFields;
    const Drafts = window.IdeaEditorDrafts;
    const UI = window.IdeaEditorUI;
    if (!Fields || !Drafts || !UI) return;

    opening = true;
    try {
      const target = Fields.activeEditable();
      // 无输入框聚焦时：不弹提示、不开便贴（便贴走独立快捷键）
      if (!target) return;

      const meta = Fields.describe(target);
      let pageText = "";
      try {
        pageText = Fields.readValue(target);
      } catch (err) {
        UI.showEmptyState("读取字段内容失败", String(err?.message || err));
        return;
      }

      // 始终使用页面当前内容（不再弹草稿确认）
      const initialText = pageText;
      const subtitle = `${meta.kind} · ${meta.label}`;
      const language = detectLanguage(initialText, subtitle);
      const sessionTarget = target;

      openSession = UI.createEditorUI({
        initialText,
        title: "配置内容",
        subtitle,
        language,
        onApply: async (text) => {
          const ok = Fields.writeValue(sessionTarget, text);
          if (!ok) {
            return {
              ok: false,
              message:
                "无法写回该编辑器（例如 Monaco 未暴露 API）。请复制内容后手动粘贴。",
            };
          }
          // 静默更新本地草稿，不打断用户
          try {
            await Drafts.saveDraft(meta, text, { pushHistory: false });
          } catch (_) {
            /* ignore */
          }
          return { ok: true };
        },
        onClose: () => {
          openSession = null;
          try {
            sessionTarget.host?.focus?.();
          } catch (_) {
            /* ignore */
          }
        },
      });
    } finally {
      opening = false;
    }
  }

  // Nacos MAIN-WORLD hotkey → content script (postMessage bridge)
  function onMainWorldMessage(event) {
    if (!alive) return;
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== MSG_FROM_MAIN) return;
    if (data.type === "ready") {
      pushSettingsToMainWorld();
      return;
    }
    if (data.type === "scratch") {
      openScratchpad();
      return;
    }
    if (data.type === "open") {
      if (isEditorOpen()) return;
      openEditor();
    }
  }
  on(window, "message", onMainWorldMessage);

  // 便贴：capture 阶段（参考 select-translate content.js）
  function onScratchKeyDown(e) {
    if (!alive) return;
    if (!isScratchShortcut(e)) return;
    e.preventDefault();
    e.stopPropagation();
    openScratchpad();
  }
  on(document, "keydown", onScratchKeyDown, true);

  // Optional legacy combos still in content script (not Nacos F1 path)
  function onLegacyKeyDown(e) {
    if (!alive) return;
    if (isScratchShortcut(e)) return;
    if (!isLegacyOpenShortcut(e)) return;
    if (isEditorOpen()) return;
    e.preventDefault();
    e.stopPropagation();
    openEditor();
  }
  on(document, "keydown", onLegacyKeyDown, true);

  function onRuntimeMessage(message, _sender, sendResponse) {
    if (!alive) return;
    if (message?.type === "OPEN_FULLSCREEN_EDITOR") {
      openEditor().then(
        () => sendResponse({ ok: true }),
        (err) => sendResponse({ ok: false, error: String(err?.message || err) })
      );
      return true;
    }
    if (message?.type === "SETTINGS_UPDATED") {
      settings = S
        ? S.normalizeSettings({ ...settings, ...(message.settings || {}) })
        : { ...settings, ...(message.settings || {}) };
      pushSettingsToMainWorld();
      sendResponse({ ok: true });
      return false;
    }
    return false;
  }
  chrome.runtime.onMessage.addListener(onRuntimeMessage);
  teardownFns.push(() => {
    try {
      chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    } catch (_) {
      /* ignore */
    }
  });

  function applyRawSettings(raw) {
    if (S && S.normalizeSettings) {
      settings = S.normalizeSettings(raw);
    } else if (raw && typeof raw === "object") {
      settings = {
        openKey: raw.openKey || "F1",
        openHotkey: raw.openHotkey || {
          key: raw.openKey || "F1",
          code: "",
          ctrl: false,
          alt: false,
          shift: false,
          meta: false,
        },
        scratchHotkey: raw.scratchHotkey || {
          key: "1",
          code: "Digit1",
          ctrl: true,
          alt: false,
          shift: true,
          meta: false,
        },
        enableChromeCommand:
          typeof raw.enableChromeCommand === "boolean"
            ? raw.enableChromeCommand
            : true,
        enableLegacyCtrlShiftE:
          typeof raw.enableLegacyCtrlShiftE === "boolean"
            ? raw.enableLegacyCtrlShiftE
            : true,
        enableLegacyAltShiftE:
          typeof raw.enableLegacyAltShiftE === "boolean"
            ? raw.enableLegacyAltShiftE
            : false,
      };
    }
  }

  function loadSettings() {
    return new Promise((resolve) => {
      try {
        chrome.storage.sync.get(["ideaFsSettings"], (result) => {
          applyRawSettings(result?.ideaFsSettings);
          resolve(settings);
        });
      } catch (_) {
        resolve(settings);
      }
    });
  }

  function onStorageChanged(changes, area) {
    if (!alive) return;
    if (area !== "sync" || !changes.ideaFsSettings) return;
    applyRawSettings(changes.ideaFsSettings.newValue || {});
    pushSettingsToMainWorld();
  }
  chrome.storage.onChanged.addListener(onStorageChanged);
  teardownFns.push(() => {
    try {
      chrome.storage.onChanged.removeListener(onStorageChanged);
    } catch (_) {
      /* ignore */
    }
  });

  loadSettings().then(() => {
    if (!alive) return;
    injectNacosHotkeysMainWorld();
  });
})();
