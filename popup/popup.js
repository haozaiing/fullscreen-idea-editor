(function () {
  "use strict";

  const S = window.IdeaFsSettings;
  const hotkeyEl = document.getElementById("hotkey");
  const scratchHotkeyEl = document.getElementById("scratchHotkey");
  const chromeCmdEl = document.getElementById("chromeCmd");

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

  document.getElementById("btnShortcuts").addEventListener("click", () => {
    chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  });

  S.loadSettings().then((s) => {
    hotkeyEl.textContent = S.formatHotkeyLabel(s.openHotkey || s.openKey);
    scratchHotkeyEl.textContent = S.formatHotkeyLabel(s.scratchHotkey);
  });

  chrome.commands.getAll().then((cmds) => {
    const edit = cmds.find((c) => c.name === "open-fullscreen-editor");
    const scratch = cmds.find((c) => c.name === "open-scratchpad");
    const parts = [];
    if (edit?.shortcut) parts.push(`编辑 ${edit.shortcut}`);
    if (scratch?.shortcut) parts.push(`便贴 ${scratch.shortcut}`);
    chromeCmdEl.textContent = parts.length ? parts.join(" · ") : "未绑定";
  });
})();
