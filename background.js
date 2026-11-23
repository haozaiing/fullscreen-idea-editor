/**
 * MV3 service worker: 输入框全屏编辑 + 临时便贴独立窗口单例。
 *
 * 便贴快捷键对齐「梦想划词翻译」召唤窗：
 * - manifest commands + global:true（Ctrl+Shift+0..9 可全局）
 * - 页面内 content script capture 再兜一层（划词翻译 select-translate 做法）
 */

const MENU_ID = "open-fullscreen-editor";
const MENU_SCRATCH_ID = "open-scratchpad";
const SCRATCH_WIN_KEY = "scratchWindowId";
const SCRATCH_PING_KEY = "ideaFsScratchHandledAt";
const SCRATCH_DEDUPE_MS = 2500;
const SCRATCH_DEDUPE_DELAY = 180;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "在全屏编辑器中打开",
      contexts: ["editable", "selection", "page"],
    });
    chrome.contextMenus.create({
      id: MENU_SCRATCH_ID,
      title: "打开临时便贴",
      contexts: ["page", "action", "editable", "selection"],
    });
  });
  // 扩展重载后给已打开标签重新注入，避免旧脚本没有便贴热键
  refreshOpenTabs();
});

chrome.runtime.onStartup.addListener(() => {
  refreshOpenTabs();
});

function isInjectableUrl(url) {
  if (!url) return false;
  return !/^(chrome|edge|devtools|chrome-extension|edge-extension|about|view-source|chrome-error|edge-error|chrome-search):/i.test(
    url
  );
}

async function refreshOpenTabs() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch (_) {
    return;
  }
  const targets = (tabs || []).filter(
    (tab) => tab?.id != null && !tab.discarded && isInjectableUrl(tab.url)
  );
  const batchSize = 6;
  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (tab) => {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id, allFrames: true },
            files: [
              "shared/settings.js",
              "content/field-finder.js",
              "content/drafts.js",
              "content/editor-ui.js",
              "content/content.js",
            ],
          });
        } catch (_) {
          /* 受限页跳过 */
        }
      })
    );
  }
}

async function pageHandledScratchRecently() {
  try {
    const data = await chrome.storage.local.get([SCRATCH_PING_KEY]);
    const at = Number(data?.[SCRATCH_PING_KEY] || 0);
    return Date.now() - at < SCRATCH_DEDUPE_MS;
  } catch (_) {
    return false;
  }
}

async function pingFrame(tabId, frameId) {
  try {
    const res = await chrome.tabs.sendMessage(
      tabId,
      { type: "OPEN_FULLSCREEN_EDITOR" },
      { frameId }
    );
    return !!res;
  } catch (_) {
    return false;
  }
}

async function injectAndOpen(tabId, frameIds) {
  const target = frameIds?.length
    ? { tabId, frameIds }
    : { tabId, allFrames: true };
  try {
    await chrome.scripting.insertCSS({
      target,
      files: ["content/editor.css"],
    });
  } catch (_) {
    /* may already be present */
  }
  try {
    await chrome.scripting.executeScript({
      target,
      files: [
        "shared/settings.js",
        "content/field-finder.js",
        "content/drafts.js",
        "content/editor-ui.js",
        "content/content.js",
      ],
    });
  } catch (err) {
    console.warn("[全屏IDEA编辑器] 注入脚本失败:", err?.message || err);
    return false;
  }
  if (frameIds?.length) {
    let any = false;
    for (const frameId of frameIds) {
      any = (await pingFrame(tabId, frameId)) || any;
    }
    return any;
  }
  return pingFrame(tabId, 0);
}

async function sendOpenEditor(tabId, frameId) {
  if (typeof frameId === "number") {
    const ok = await pingFrame(tabId, frameId);
    if (!ok) await injectAndOpen(tabId, [frameId]);
    return;
  }

  let frames = null;
  try {
    frames = await chrome.webNavigation.getAllFrames({ tabId });
  } catch (_) {
    frames = null;
  }

  if (!frames?.length) {
    const ok = await pingFrame(tabId, 0);
    if (!ok) await injectAndOpen(tabId);
    return;
  }

  const results = await Promise.all(
    frames.map(async (frame) => ({
      frameId: frame.frameId,
      ok: await pingFrame(tabId, frame.frameId),
    }))
  );

  const failed = results.filter((r) => !r.ok).map((r) => r.frameId);
  if (failed.length && results.every((r) => !r.ok)) {
    await injectAndOpen(tabId);
  } else if (failed.length) {
    await injectAndOpen(tabId, failed);
  }
}

/** 防止页面热键与 chrome.commands 同时触发时双开 */
let scratchOpenInflight = null;

/**
 * 临时便贴：单例 popup 窗口。已存在则还原并置顶，不新建。
 */
async function openOrFocusScratchpad() {
  if (scratchOpenInflight) return scratchOpenInflight;

  scratchOpenInflight = (async () => {
    let windowId = null;
    try {
      const stored = await chrome.storage.session.get([SCRATCH_WIN_KEY]);
      windowId = stored?.[SCRATCH_WIN_KEY] ?? null;
    } catch (_) {
      windowId = null;
    }

    if (typeof windowId === "number") {
      try {
        await chrome.windows.get(windowId);
        await chrome.windows.update(windowId, {
          focused: true,
          state: "normal",
        });
        return { ok: true, reused: true, windowId };
      } catch (_) {
        try {
          await chrome.storage.session.remove(SCRATCH_WIN_KEY);
        } catch (_) {
          /* ignore */
        }
      }
    }

    const win = await chrome.windows.create({
      url: chrome.runtime.getURL("scratch/scratch.html"),
      type: "popup",
      width: 960,
      height: 720,
      focused: true,
    });

    if (win?.id != null) {
      try {
        await chrome.storage.session.set({ [SCRATCH_WIN_KEY]: win.id });
      } catch (_) {
        /* ignore */
      }
    }
    return { ok: true, reused: false, windowId: win?.id };
  })();

  try {
    return await scratchOpenInflight;
  } finally {
    scratchOpenInflight = null;
  }
}

chrome.windows.onRemoved.addListener(async (removedId) => {
  try {
    const stored = await chrome.storage.session.get([SCRATCH_WIN_KEY]);
    if (stored?.[SCRATCH_WIN_KEY] === removedId) {
      await chrome.storage.session.remove(SCRATCH_WIN_KEY);
    }
  } catch (_) {
    /* ignore */
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "open-scratchpad") {
    // 页面 capture 监听可能已处理；稍等去重，避免双开竞态
    await new Promise((r) => setTimeout(r, SCRATCH_DEDUPE_DELAY));
    if (await pageHandledScratchRecently()) return;
    await openOrFocusScratchpad();
    return;
  }
  if (command !== "open-fullscreen-editor") return;
  try {
    const stored = await chrome.storage.sync.get(["ideaFsSettings"]);
    const enable = stored?.ideaFsSettings?.enableChromeCommand !== false;
    if (!enable) return;
  } catch (_) {
    /* ignore */
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  if (
    tab.url?.startsWith("chrome://") ||
    tab.url?.startsWith("edge://") ||
    tab.url?.startsWith("chrome-extension://")
  ) {
    console.warn("[全屏IDEA编辑器] 系统页面无法注入，请在普通网页使用");
    return;
  }
  await sendOpenEditor(tab.id);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU_SCRATCH_ID) {
    await openOrFocusScratchpad();
    return;
  }
  if (info.menuItemId !== MENU_ID || !tab?.id) return;
  await sendOpenEditor(tab.id, info.frameId);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "OPEN_FULLSCREEN_EDITOR_TAB" && message.tabId) {
    sendOpenEditor(message.tabId).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: String(err?.message || err) })
    );
    return true;
  }
  if (message?.type === "OPEN_SCRATCHPAD") {
    openOrFocusScratchpad().then(
      (res) => sendResponse(res),
      (err) => sendResponse({ ok: false, error: String(err?.message || err) })
    );
    return true;
  }
  return false;
});
