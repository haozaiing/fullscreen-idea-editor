/**
 * MV3 service worker: 输入框全屏编辑 + 临时便贴独立窗口单例。
 *
 * 便贴快捷键对齐「梦想划词翻译」召唤窗：
 * - 仅 manifest commands + global:true（Ctrl+Shift+0..9 可全局）
 */

const MENU_ID = "open-fullscreen-editor";
const MENU_SCRATCH_ID = "open-scratchpad";
const SCRATCH_WIN_KEY = "scratchWindowId";
/** 持久化上次位置/尺寸（对齐划词翻译：关窗后再开仍在原处） */
const SCRATCH_BOUNDS_KEY = "scratchWindowBounds";
const SCRATCH_DEFAULT_BOUNDS = {
  width: 960,
  height: 720,
  state: "normal",
};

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

/** 防止连按热键时双开 */
let scratchOpenInflight = null;

function clampInt(n, min, max) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function normalizeScratchBounds(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const state = src.state === "maximized" ? "maximized" : "normal";
  const bounds = {
    width: clampInt(src.width, 320, 10000) || SCRATCH_DEFAULT_BOUNDS.width,
    height: clampInt(src.height, 240, 10000) || SCRATCH_DEFAULT_BOUNDS.height,
    state,
  };
  if (typeof src.left === "number" && Number.isFinite(src.left)) {
    bounds.left = Math.round(src.left);
  }
  if (typeof src.top === "number" && Number.isFinite(src.top)) {
    bounds.top = Math.round(src.top);
  }
  return bounds;
}

async function loadScratchBounds() {
  try {
    const data = await chrome.storage.local.get([SCRATCH_BOUNDS_KEY]);
    return normalizeScratchBounds(data?.[SCRATCH_BOUNDS_KEY]);
  } catch (_) {
    return { ...SCRATCH_DEFAULT_BOUNDS };
  }
}

async function saveScratchBoundsFromWindow(win) {
  if (!win || win.id == null) return;
  // 最小化不覆盖；最大化只记 state，保留上次 normal 的 left/top/width/height
  if (win.state === "minimized") return;

  let prev = {};
  try {
    const data = await chrome.storage.local.get([SCRATCH_BOUNDS_KEY]);
    prev = data?.[SCRATCH_BOUNDS_KEY] || {};
  } catch (_) {
    /* ignore */
  }

  const next = normalizeScratchBounds(prev);
  if (win.state === "maximized") {
    next.state = "maximized";
  } else if (win.state === "normal") {
    next.state = "normal";
    if (typeof win.left === "number") next.left = Math.round(win.left);
    if (typeof win.top === "number") next.top = Math.round(win.top);
    if (typeof win.width === "number") next.width = clampInt(win.width, 320, 10000);
    if (typeof win.height === "number") next.height = clampInt(win.height, 240, 10000);
  } else {
    return;
  }

  try {
    await chrome.storage.local.set({ [SCRATCH_BOUNDS_KEY]: next });
  } catch (_) {
    /* ignore */
  }
}

async function getScratchWindowId() {
  try {
    const stored = await chrome.storage.session.get([SCRATCH_WIN_KEY]);
    const id = stored?.[SCRATCH_WIN_KEY];
    return typeof id === "number" ? id : null;
  } catch (_) {
    return null;
  }
}

/**
 * 临时便贴：单例 popup。记住上次位置/大小/最大化（对齐划词翻译）。
 * 已存在则置顶；若在任务栏最小化则按上次 state 还原。
 */
async function openOrFocusScratchpad() {
  if (scratchOpenInflight) return scratchOpenInflight;

  scratchOpenInflight = (async () => {
    const existingId = await getScratchWindowId();
    if (existingId != null) {
      try {
        const existing = await chrome.windows.get(existingId);
        const updateInfo = { focused: true };
        if (existing.state === "minimized") {
          const bounds = await loadScratchBounds();
          updateInfo.state = bounds.state === "maximized" ? "maximized" : "normal";
        }
        await chrome.windows.update(existingId, updateInfo);
        return { ok: true, reused: true, windowId: existingId };
      } catch (_) {
        try {
          await chrome.storage.session.remove(SCRATCH_WIN_KEY);
        } catch (_) {
          /* ignore */
        }
      }
    }

    const bounds = await loadScratchBounds();
    const createData = {
      url: chrome.runtime.getURL("scratch/scratch.html"),
      type: "popup",
      focused: true,
    };

    // maximized 不能与 left/top/width/height 同时传
    if (bounds.state === "maximized") {
      createData.state = "maximized";
    } else {
      createData.width = bounds.width;
      createData.height = bounds.height;
      if (typeof bounds.left === "number") createData.left = bounds.left;
      if (typeof bounds.top === "number") createData.top = bounds.top;
    }

    const win = await chrome.windows.create(createData);

    if (win?.id != null) {
      try {
        await chrome.storage.session.set({ [SCRATCH_WIN_KEY]: win.id });
      } catch (_) {
        /* ignore */
      }
      // 首次创建后立刻记一笔（含浏览器实际落地坐标）
      await saveScratchBoundsFromWindow(win);
    }
    return { ok: true, reused: false, windowId: win?.id };
  })();

  try {
    return await scratchOpenInflight;
  } finally {
    scratchOpenInflight = null;
  }
}

chrome.windows.onBoundsChanged.addListener(async (win) => {
  const scratchId = await getScratchWindowId();
  if (scratchId == null || win?.id !== scratchId) return;
  await saveScratchBoundsFromWindow(win);
});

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
