/**
 * PAGE MAIN WORLD hotkeys — 对齐 Nacos console-ui initFullScreenEvent：
 * 在 document.body 上监听 keydown，对触发键 preventDefault，
 * 避免 Chrome 帮助页抢走 F1。支持组合键（ctrl/alt/shift/meta + key）。
 *
 * 另支持「临时便贴」快捷键（默认 Ctrl+Shift+1）。
 *
 * 必须运行在页面主世界（非 content-script 隔离世界）。
 * 与 content script 通过 window.postMessage 桥接。
 */
(function () {
  "use strict";

  // 允许扩展重载后重新挂接：先卸掉旧监听
  if (window.__ideaNacosHotkeysDestroy) {
    try {
      window.__ideaNacosHotkeysDestroy();
    } catch (_) {}
  }
  window.__ideaNacosHotkeysBound = true;

  var MSG_SOURCE = "idea-fs-nacos-hotkeys";

  var openHotkey = {
    key: "F1",
    code: "F1",
    ctrl: false,
    alt: false,
    shift: false,
    meta: false,
  };

  var scratchHotkey = {
    key: "1",
    code: "Digit1",
    ctrl: true,
    alt: false,
    shift: true,
    meta: false,
  };

  function normalizeIncomingHotkey(raw) {
    if (!raw || typeof raw !== "object") return null;
    return {
      key: typeof raw.key === "string" ? raw.key : "",
      code: typeof raw.code === "string" ? raw.code : "",
      ctrl: !!raw.ctrl,
      alt: !!raw.alt,
      shift: !!raw.shift,
      meta: !!raw.meta,
    };
  }

  function physicalKey(e) {
    var code = typeof e.code === "string" ? e.code : "";
    if (/^Digit\d$/.test(code)) return code.slice(-1);
    if (/^Numpad\d$/.test(code)) return code.slice(-1);
    if (e.key === " ") return " ";
    return e.key;
  }

  function matchHotkey(e, hotkey) {
    if (!hotkey || !hotkey.key) return false;
    if (e.repeat) return false;
    if (!!e.ctrlKey !== !!hotkey.ctrl) return false;
    if (!!e.altKey !== !!hotkey.alt) return false;
    if (!!e.shiftKey !== !!hotkey.shift) return false;
    if (!!e.metaKey !== !!hotkey.meta) return false;

    if (hotkey.code && e.code && hotkey.code === e.code) return true;

    var eventKey = physicalKey(e);
    if (hotkey.key.length === 1 && eventKey.length === 1) {
      return eventKey.toLowerCase() === hotkey.key.toLowerCase();
    }
    if (eventKey === hotkey.key) return true;
    if (
      /^F\d{1,2}$/i.test(hotkey.key) &&
      /^F\d{1,2}$/i.test(eventKey) &&
      eventKey.toUpperCase() === hotkey.key.toUpperCase()
    ) {
      return true;
    }
    return false;
  }

  function post(type, e) {
    window.postMessage(
      {
        source: MSG_SOURCE,
        type: type,
        key: e.key,
        ctrl: !!e.ctrlKey,
        alt: !!e.altKey,
        shift: !!e.shiftKey,
        meta: !!e.metaKey,
      },
      "*"
    );
  }

  function onKeyDown(e) {
    // 便贴优先于输入框编辑，避免组合键重叠时误开编辑器
    if (matchHotkey(e, scratchHotkey)) {
      e.preventDefault();
      post("scratch", e);
      return;
    }
    if (matchHotkey(e, openHotkey)) {
      e.preventDefault();
      post("open", e);
      return;
    }
    if (e.key === "Escape") {
      post("escape", e);
    }
  }

  function onSettingsMessage(event) {
    if (event.source !== window) return;
    var data = event.data;
    if (!data || data.source !== "idea-fs-nacos-settings") return;

    if (data.openHotkey) {
      var nextOpen = normalizeIncomingHotkey(data.openHotkey);
      if (nextOpen) openHotkey = nextOpen;
    } else if (typeof data.openKey === "string" && data.openKey) {
      openHotkey = {
        key: data.openKey,
        code: "",
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      };
    }

    if (data.scratchHotkey) {
      var nextScratch = normalizeIncomingHotkey(data.scratchHotkey);
      if (nextScratch) scratchHotkey = nextScratch;
    }
  }

  function bind() {
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", bind, { once: true });
      return;
    }
    document.body.addEventListener("keydown", onKeyDown);
  }

  function destroy() {
    try {
      if (document.body) document.body.removeEventListener("keydown", onKeyDown);
    } catch (_) {}
    try {
      window.removeEventListener("message", onSettingsMessage);
    } catch (_) {}
    window.__ideaNacosHotkeysBound = false;
    window.__ideaNacosHotkeysDestroy = null;
  }

  window.__ideaNacosHotkeysDestroy = destroy;
  window.addEventListener("message", onSettingsMessage);

  bind();
  // 强制允许重新注入 script：清掉 dataset，由 content 侧再推设置
  try {
    delete document.documentElement.dataset.ideaNacosHotkeys;
  } catch (_) {}
  window.postMessage({ source: MSG_SOURCE, type: "ready" }, "*");
})();
