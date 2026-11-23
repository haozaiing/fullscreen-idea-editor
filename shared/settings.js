/**
 * Shared settings defaults + helpers (options / popup / content).
 * 支持组合快捷键：修饰键（ctrl/alt/shift/meta）+ 主键。
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "ideaFsSettings";

  /** 默认与 Nacos 一致：F1 打开（无修饰键） */
  const DEFAULT_HOTKEY = {
    key: "F1",
    code: "F1",
    ctrl: false,
    alt: false,
    shift: false,
    meta: false,
  };

  /** 临时便贴独立窗口：默认 Ctrl+Shift+1 */
  const DEFAULT_SCRATCH_HOTKEY = {
    key: "1",
    code: "Digit1",
    ctrl: true,
    alt: false,
    shift: true,
    meta: false,
  };

  const DEFAULT_SETTINGS = {
    /** @deprecated 旧版单键；normalize 时会迁入 openHotkey，保存时仍镜像主键便于回退 */
    openKey: "F1",
    /** 页面快捷键（组合键对象）——聚焦输入框时打开全屏编辑 */
    openHotkey: { ...DEFAULT_HOTKEY },
    /** 临时便贴窗口快捷键（可配置） */
    scratchHotkey: { ...DEFAULT_SCRATCH_HOTKEY },
    enableChromeCommand: true,
    enableLegacyCtrlShiftE: true,
    enableLegacyAltShiftE: false,
  };

  const SCRATCHPAD_STORAGE_KEY = "ideaFsScratchpad";

  const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph"]);

  function isMacPlatform() {
    try {
      const p = navigator.platform || "";
      const ua = navigator.userAgent || "";
      return /Mac|iPhone|iPad|iPod/i.test(p) || /Mac OS X/i.test(ua);
    } catch (_) {
      return false;
    }
  }

  function normalizeKeyName(key) {
    if (key == null || key === "") return "";
    if (key === " ") return " ";
    if (/^F\d{1,2}$/i.test(key)) return key.toUpperCase();
    if (key.length === 1) return key; // 保留大小写信息，匹配时再忽略大小写
    return key;
  }

  /**
   * 将任意来源规范为热键对象；无效则返回 null。
   * @param {*} raw
   * @returns {{key:string,code:string,ctrl:boolean,alt:boolean,shift:boolean,meta:boolean}|null}
   */
  function normalizeHotkey(raw) {
    if (!raw || typeof raw !== "object") return null;
    const key = typeof raw.key === "string" ? normalizeKeyName(raw.key) : "";
    if (!key) {
      // 显式清空：允许 key 为空表示禁用页面快捷键
      if (raw && raw.key === "") {
        return { key: "", code: "", ctrl: false, alt: false, shift: false, meta: false };
      }
      return null;
    }
    return {
      key,
      code: typeof raw.code === "string" ? raw.code : "",
      ctrl: !!raw.ctrl,
      alt: !!raw.alt,
      shift: !!raw.shift,
      meta: !!raw.meta,
    };
  }

  /**
   * 旧 openKey 字符串 → 热键对象；无则默认 F1。
   * @param {*} src
   */
  function resolveOpenHotkey(src) {
    const fromObj = normalizeHotkey(src && src.openHotkey);
    if (fromObj) return fromObj;
    if (src && typeof src.openKey === "string" && src.openKey) {
      return {
        key: normalizeKeyName(src.openKey),
        code: "",
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      };
    }
    return { ...DEFAULT_HOTKEY };
  }

  function resolveScratchHotkey(src) {
    const fromObj = normalizeHotkey(src && src.scratchHotkey);
    if (fromObj) return fromObj;
    return { ...DEFAULT_SCRATCH_HOTKEY };
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const openHotkey = resolveOpenHotkey(src);
    const scratchHotkey = resolveScratchHotkey(src);
    return {
      openHotkey,
      scratchHotkey,
      // 镜像主键（可为 "" 表示已清除）；组合修饰键只在 openHotkey 上完整表达
      openKey: openHotkey.key,
      enableChromeCommand:
        typeof src.enableChromeCommand === "boolean"
          ? src.enableChromeCommand
          : DEFAULT_SETTINGS.enableChromeCommand,
      enableLegacyCtrlShiftE:
        typeof src.enableLegacyCtrlShiftE === "boolean"
          ? src.enableLegacyCtrlShiftE
          : DEFAULT_SETTINGS.enableLegacyCtrlShiftE,
      enableLegacyAltShiftE:
        typeof src.enableLegacyAltShiftE === "boolean"
          ? src.enableLegacyAltShiftE
          : DEFAULT_SETTINGS.enableLegacyAltShiftE,
    };
  }

  function loadSettings() {
    return new Promise((resolve) => {
      try {
        chrome.storage.sync.get([STORAGE_KEY], (result) => {
          if (chrome.runtime.lastError) {
            resolve(normalizeSettings(null));
            return;
          }
          resolve(normalizeSettings(result[STORAGE_KEY]));
        });
      } catch (_) {
        resolve(normalizeSettings(null));
      }
    });
  }

  function saveSettings(settings) {
    const value = normalizeSettings(settings);
    return new Promise((resolve) => {
      try {
        chrome.storage.sync.set({ [STORAGE_KEY]: value }, () => {
          resolve(!chrome.runtime.lastError);
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  function formatPrimaryKey(key) {
    if (!key) return "";
    if (/^F\d{1,2}$/i.test(key)) return key.toUpperCase();
    if (key === " ") return "Space";
    if (key === "Escape") return "Esc";
    if (key === "ArrowUp") return "↑";
    if (key === "ArrowDown") return "↓";
    if (key === "ArrowLeft") return "←";
    if (key === "ArrowRight") return "→";
    if (key.length === 1) return key.toUpperCase();
    return key;
  }

  /**
   * 展示标签，如 Ctrl+Shift+E / ⌘+Alt+F1 / F1。
   * @param {string|{key:string,ctrl?:boolean,alt?:boolean,shift?:boolean,meta?:boolean}|null} hotkey
   * @param {{mac?:boolean}} [opts]
   */
  function formatHotkeyLabel(hotkey, opts) {
    if (hotkey == null || hotkey === "") return "未设置";
    // 兼容旧调用：传入纯字符串主键
    if (typeof hotkey === "string") {
      return formatPrimaryKey(hotkey) || "未设置";
    }
    const key = hotkey.key;
    if (!key) return "未设置";
    const mac = opts && typeof opts.mac === "boolean" ? opts.mac : isMacPlatform();
    const parts = [];
    if (hotkey.ctrl) parts.push(mac ? "Control" : "Ctrl");
    if (hotkey.alt) parts.push(mac ? "Option" : "Alt");
    if (hotkey.shift) parts.push("Shift");
    if (hotkey.meta) parts.push(mac ? "⌘" : "Meta");
    parts.push(formatPrimaryKey(key));
    return parts.join("+");
  }

  /**
   * Shift+数字时 e.key 会变成 !@#…，用 DigitN / NumpadN 还原物理键。
   * @param {KeyboardEvent} e
   */
  function physicalKeyFromEvent(e) {
    const code = typeof e.code === "string" ? e.code : "";
    if (/^Digit\d$/.test(code)) return code.slice(-1);
    if (/^Numpad\d$/.test(code)) return code.slice(-1);
    if (e.key === " ") return " ";
    return e.key;
  }

  /**
   * 从 KeyboardEvent 录制组合键（忽略纯修饰键）。
   * @param {KeyboardEvent} e
   * @returns {{key:string,code:string,ctrl:boolean,alt:boolean,shift:boolean,meta:boolean}|null}
   */
  function hotkeyFromEvent(e) {
    if (!e || MODIFIER_KEYS.has(e.key)) return null;
    // Esc 留给关闭编辑器，不允许绑为打开键
    if (e.key === "Escape") return null;
    return {
      key: normalizeKeyName(physicalKeyFromEvent(e)),
      code: typeof e.code === "string" ? e.code : "",
      ctrl: !!e.ctrlKey,
      alt: !!e.altKey,
      shift: !!e.shiftKey,
      meta: !!e.metaKey,
    };
  }

  /**
   * 判断按键事件是否命中已配置的组合快捷键（修饰键须精确匹配）。
   * 优先用 code 匹配，避免 Ctrl+Shift+1 时 e.key==="!" 导致失败。
   * @param {KeyboardEvent} e
   * @param {{key:string,code?:string,ctrl?:boolean,alt?:boolean,shift?:boolean,meta?:boolean}|null} hotkey
   */
  function matchHotkey(e, hotkey) {
    if (!e || !hotkey || !hotkey.key) return false;
    if (e.repeat) return false;
    if (!!e.ctrlKey !== !!hotkey.ctrl) return false;
    if (!!e.altKey !== !!hotkey.alt) return false;
    if (!!e.shiftKey !== !!hotkey.shift) return false;
    if (!!e.metaKey !== !!hotkey.meta) return false;

    if (hotkey.code && e.code && hotkey.code === e.code) return true;

    const eventKey = physicalKeyFromEvent(e);
    if (hotkey.key.length === 1 && eventKey.length === 1) {
      return eventKey.toLowerCase() === hotkey.key.toLowerCase();
    }
    if (eventKey === hotkey.key) return true;
    if (/^F\d{1,2}$/i.test(hotkey.key) && /^F\d{1,2}$/i.test(eventKey)) {
      return eventKey.toUpperCase() === hotkey.key.toUpperCase();
    }
    return false;
  }

  function emptyHotkey() {
    return { key: "", code: "", ctrl: false, alt: false, shift: false, meta: false };
  }

  global.IdeaFsSettings = {
    STORAGE_KEY,
    SCRATCHPAD_STORAGE_KEY,
    DEFAULT_SETTINGS,
    DEFAULT_HOTKEY,
    DEFAULT_SCRATCH_HOTKEY,
    normalizeSettings,
    normalizeHotkey,
    resolveOpenHotkey,
    resolveScratchHotkey,
    loadSettings,
    saveSettings,
    formatHotkeyLabel,
    hotkeyFromEvent,
    matchHotkey,
    emptyHotkey,
    isMacPlatform,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
