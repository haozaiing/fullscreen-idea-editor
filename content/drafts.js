/**
 * Local draft persistence via chrome.storage.local.
 * Key: origin + pathname + field identity.
 */
(function (global) {
  "use strict";

  const PREFIX = "idea-editor-draft::";
  const MAX_HISTORY = 30;

  function draftKey(meta) {
    const origin = location.origin || "null";
    const path = location.pathname || "/";
    return `${PREFIX}${origin}::${path}::${meta.keyPart || "unknown"}`;
  }

  function storageGet(key) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([key], (result) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(result[key] || null);
        });
      } catch (_) {
        resolve(null);
      }
    });
  }

  function storageSet(key, value) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [key]: value }, () => {
          resolve(!chrome.runtime.lastError);
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  function storageRemove(key) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.remove([key], () => resolve(true));
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function loadDraft(meta) {
    const key = draftKey(meta);
    const data = await storageGet(key);
    if (!data || typeof data !== "object") {
      return { key, text: null, history: [], savedAt: null };
    }
    return {
      key,
      text: typeof data.text === "string" ? data.text : null,
      history: Array.isArray(data.history) ? data.history.slice(-MAX_HISTORY) : [],
      savedAt: data.savedAt || null,
      label: data.label || meta.label,
    };
  }

  async function saveDraft(meta, text, { pushHistory = true, previousText } = {}) {
    const key = draftKey(meta);
    const existing = await loadDraft(meta);
    let history = existing.history || [];
    if (pushHistory) {
      const snap = previousText ?? existing.text;
      if (typeof snap === "string" && snap !== text) {
        history = [...history, snap].slice(-MAX_HISTORY);
      }
    }
    const payload = {
      text,
      history,
      savedAt: Date.now(),
      label: meta.label,
      kind: meta.kind,
      url: location.href,
    };
    const ok = await storageSet(key, payload);
    return { ok, key, ...payload };
  }

  async function undoDraft(meta) {
    const key = draftKey(meta);
    const existing = await loadDraft(meta);
    if (!existing.history?.length) {
      return { ok: false, text: existing.text, history: existing.history };
    }
    const history = [...existing.history];
    const text = history.pop();
    const payload = {
      text,
      history,
      savedAt: Date.now(),
      label: meta.label || existing.label,
      kind: meta.kind,
      url: location.href,
    };
    const ok = await storageSet(key, payload);
    return { ok, key, ...payload };
  }

  async function clearDraft(meta) {
    const key = draftKey(meta);
    await storageRemove(key);
    return { ok: true, key };
  }

  global.IdeaEditorDrafts = {
    draftKey,
    loadDraft,
    saveDraft,
    undoDraft,
    clearDraft,
  };
})(window);
