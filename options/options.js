(function () {
  "use strict";

  const S = window.IdeaFsSettings;
  const hotkeyInput = document.getElementById("hotkeyInput");
  const scratchHotkeyInput = document.getElementById("scratchHotkeyInput");
  const legacyCtrlShiftE = document.getElementById("legacyCtrlShiftE");
  const legacyAltShiftE = document.getElementById("legacyAltShiftE");
  const enableChromeCommand = document.getElementById("enableChromeCommand");
  const btnResetHotkey = document.getElementById("btnResetHotkey");
  const btnClearHotkey = document.getElementById("btnClearHotkey");
  const btnResetScratchHotkey = document.getElementById("btnResetScratchHotkey");
  const btnClearScratchHotkey = document.getElementById("btnClearScratchHotkey");
  const btnSave = document.getElementById("btnSave");
  const btnOpenShortcuts = document.getElementById("btnOpenShortcuts");
  const chromeCommand = document.getElementById("chromeCommand");
  const chromeScratchCommand = document.getElementById("chromeScratchCommand");
  const saveMsg = document.getElementById("saveMsg");

  let draft = S.normalizeSettings(S.DEFAULT_SETTINGS);

  function showMsg(text, isErr) {
    saveMsg.hidden = false;
    saveMsg.textContent = text;
    saveMsg.className = isErr ? "msg err" : "msg";
  }

  function paint() {
    hotkeyInput.value = S.formatHotkeyLabel(draft.openHotkey);
    scratchHotkeyInput.value = S.formatHotkeyLabel(draft.scratchHotkey);
    legacyCtrlShiftE.checked = !!draft.enableLegacyCtrlShiftE;
    legacyAltShiftE.checked = !!draft.enableLegacyAltShiftE;
    enableChromeCommand.checked = !!draft.enableChromeCommand;
  }

  async function loadChromeCommandLabel() {
    try {
      const cmds = await chrome.commands.getAll();
      const hit = cmds.find((c) => c.name === "open-fullscreen-editor");
      const scratch = cmds.find((c) => c.name === "open-scratchpad");
      chromeCommand.textContent = hit?.shortcut || "未绑定（请到 shortcuts 页设置）";
      chromeScratchCommand.textContent =
        scratch?.shortcut || "未绑定（请到 shortcuts 页设置）";
    } catch (_) {
      chromeCommand.textContent = "无法读取";
      chromeScratchCommand.textContent = "无法读取";
    }
  }

  function bindHotkeyCapture(input, field) {
    input.addEventListener("keydown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Backspace" || e.key === "Delete") {
        draft[field] = S.emptyHotkey();
        input.value = S.formatHotkeyLabel(draft[field]);
        return;
      }
      const chord = S.hotkeyFromEvent(e);
      if (!chord) return;
      draft[field] = chord;
      input.value = S.formatHotkeyLabel(draft[field]);
    });
  }

  bindHotkeyCapture(hotkeyInput, "openHotkey");
  bindHotkeyCapture(scratchHotkeyInput, "scratchHotkey");

  btnResetHotkey.addEventListener("click", () => {
    draft.openHotkey = { ...S.DEFAULT_HOTKEY };
    paint();
  });

  btnClearHotkey.addEventListener("click", () => {
    draft.openHotkey = S.emptyHotkey();
    paint();
  });

  btnResetScratchHotkey.addEventListener("click", () => {
    draft.scratchHotkey = { ...S.DEFAULT_SCRATCH_HOTKEY };
    paint();
  });

  btnClearScratchHotkey.addEventListener("click", () => {
    draft.scratchHotkey = S.emptyHotkey();
    paint();
  });

  legacyCtrlShiftE.addEventListener("change", () => {
    draft.enableLegacyCtrlShiftE = legacyCtrlShiftE.checked;
  });
  legacyAltShiftE.addEventListener("change", () => {
    draft.enableLegacyAltShiftE = legacyAltShiftE.checked;
  });
  enableChromeCommand.addEventListener("change", () => {
    draft.enableChromeCommand = enableChromeCommand.checked;
  });

  btnSave.addEventListener("click", async () => {
    draft.enableLegacyCtrlShiftE = legacyCtrlShiftE.checked;
    draft.enableLegacyAltShiftE = legacyAltShiftE.checked;
    draft.enableChromeCommand = enableChromeCommand.checked;
    const ok = await S.saveSettings(draft);
    if (ok) showMsg("已保存。请刷新已打开的网页后生效。");
    else showMsg("保存失败", true);
  });

  btnOpenShortcuts.addEventListener("click", () => {
    chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  });

  S.loadSettings().then((settings) => {
    draft = settings;
    paint();
  });
  loadChromeCommandLabel();
})();
