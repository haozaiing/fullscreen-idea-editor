/**
 * Nacos-like fullscreen overlay: iframe hosts Monaco with editor-full-screen shell.
 */
(function (global) {
  "use strict";

  const ROOT_ID = "idea-fs-editor-root";
  const CHANNEL = "idea-fs-editor";

  function createEditorUI(options) {
    const {
      initialText = "",
      title = "配置内容",
      subtitle = "",
      language = null,
      onApply,
      onClose,
    } = options;

    const existing = document.getElementById(ROOT_ID);
    if (existing) existing.remove();

    const root = document.createElement("div");
    root.id = ROOT_ID;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "全屏编辑器");

    const iframe = document.createElement("iframe");
    iframe.className = "ife-frame";
    iframe.title = "全屏编辑器";
    iframe.allow = "clipboard-read; clipboard-write";
    iframe.src = chrome.runtime.getURL("editor/editor.html");

    root.appendChild(iframe);
    document.documentElement.appendChild(root);

    let closed = false;
    let monacoReady = false;
    let initSent = false;

    function postToFrame(type, payload) {
      iframe.contentWindow?.postMessage(
        { channel: CHANNEL, type, payload: payload || {} },
        "*"
      );
    }

    function sendInit() {
      if (!monacoReady || initSent) return;
      initSent = true;
      postToFrame("INIT", {
        text: initialText,
        title,
        subtitle,
        language,
      });
    }

    async function onMessage(event) {
      if (event.source !== iframe.contentWindow) return;
      const data = event.data;
      if (!data || data.channel !== CHANNEL) return;

      switch (data.type) {
        case "MONACO_READY":
          monacoReady = true;
          sendInit();
          break;
        case "READY":
          postToFrame("FOCUS");
          break;
        case "APPLY": {
          try {
            const result = await onApply?.(data.payload?.text ?? "");
            if (result?.ok === false) {
              postToFrame("APPLY_RESULT", result);
              return;
            }
            postToFrame("APPLY_RESULT", { ok: true });
            close(false);
          } catch (err) {
            postToFrame("APPLY_RESULT", {
              ok: false,
              message: `写回失败：${err?.message || err}`,
            });
          }
          break;
        }
        case "ERROR":
          console.warn("[全屏编辑器]", data.payload?.message);
          break;
        default:
          break;
      }
    }

    function close(discarded) {
      if (closed) return;
      closed = true;
      window.removeEventListener("message", onMessage);
      root.remove();
      onClose?.(discarded);
    }

    window.addEventListener("message", onMessage);

    return {
      root,
      iframe,
      close,
      textarea: {
        focus() {
          postToFrame("FOCUS");
        },
      },
      getValue: () => initialText,
      setStatus(text, kind) {
        postToFrame("SET_STATUS", { text, kind });
      },
    };
  }

  function showEmptyState(message, hint) {
    const existing = document.getElementById(ROOT_ID);
    if (existing) existing.remove();

    const root = document.createElement("div");
    root.id = ROOT_ID;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.className = "ife-empty-root";

    const panel = document.createElement("div");
    panel.className = "ife-empty";
    const msg = document.createElement("div");
    msg.textContent = message;
    const hintEl = document.createElement("div");
    hintEl.className = "ife-hint";
    hintEl.textContent = hint || "";
    const btnClose = document.createElement("button");
    btnClose.type = "button";
    btnClose.className = "ife-btn";
    btnClose.textContent = "关闭";
    panel.append(msg, hintEl, btnClose);
    root.appendChild(panel);
    document.documentElement.appendChild(root);

    const close = () => root.remove();
    btnClose.addEventListener("click", close);
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        document.removeEventListener("keydown", onKey, true);
        close();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return { root, close };
  }

  global.IdeaEditorUI = {
    createEditorUI,
    showEmptyState,
    ROOT_ID,
  };
})(window);
