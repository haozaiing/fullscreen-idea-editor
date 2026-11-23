(function () {
  "use strict";

  const S = window.IdeaFsSettings;
  const hotkeyEl = document.getElementById("hotkey");
  const scratchHotkeyEl = document.getElementById("scratchHotkey");

  document.getElementById("btnOpen").addEventListener("click", async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    chrome.runtime.sendMessage({ type: "OPEN_FULLSCREEN_EDITOR_TAB", tabId: tab.id });
    window.close();
  });

  document.getElementById("btnScratch").addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "OPEN_SCRATCHPAD" });
    window.close();
  });

  document.getElementById("btnOptions").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });

  S.loadSettings().then((s) => {
    hotkeyEl.textContent = S.formatHotkeyLabel(s.openHotkey || s.openKey);
  });

  chrome.commands.getAll().then((cmds) => {
    const scratch = cmds.find((c) => c.name === "open-scratchpad");
    scratchHotkeyEl.textContent = scratch?.shortcut || "未绑定";
  });
})();
