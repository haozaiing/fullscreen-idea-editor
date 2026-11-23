/**
 * 临时便贴：独立扩展窗口内的 Monaco。
 * 内容持久化到 chrome.storage.local；Esc 关闭窗口（不写回网页）。
 */
(function () {
  "use strict";

  const S = window.IdeaFsSettings;
  const STORAGE_KEY =
    (S && S.SCRATCHPAD_STORAGE_KEY) || "ideaFsScratchpad";

  const statusEl = document.getElementById("status");
  const loadingEl = document.getElementById("loading");
  const formatGroup = document.getElementById("formatGroup");
  const btnFormat = document.getElementById("btnFormat");
  const btnMinify = document.getElementById("btnMinify");
  const btnCopy = document.getElementById("btnCopy");
  const btnClear = document.getElementById("btnClear");

  let editor = null;
  let monacoApi = null;
  let currentLanguage = "plaintext";
  let closing = false;
  let saveTimer = null;
  const formatButtons = new Map();

  function setStatus(text, kind) {
    if (!text) {
      statusEl.hidden = true;
      statusEl.textContent = "";
      return;
    }
    statusEl.hidden = false;
    statusEl.textContent = text;
    statusEl.className = `ife-status${kind ? ` ife-${kind}` : ""}`;
  }

  function syncFormatButtons() {
    for (const [lang, btn] of formatButtons) {
      btn.classList.toggle("is-active", lang === currentLanguage);
    }
    btnMinify.hidden = currentLanguage !== "json";
  }

  function buildFormatButtons() {
    const formats =
      window.IdeaLanguageDetect?.TOOLBAR_FORMATS ||
      window.IdeaLanguageDetect?.LANGUAGE_OPTIONS ||
      [];
    formatGroup.innerHTML = "";
    formatButtons.clear();
    for (const item of formats) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ife-format-btn";
      btn.textContent = item.label;
      btn.dataset.lang = item.value;
      btn.addEventListener("click", () => setLanguage(item.value));
      formatGroup.appendChild(btn);
      formatButtons.set(item.value, btn);
    }
  }

  function setLanguage(lang) {
    if (!editor || !monacoApi) return;
    const model = editor.getModel();
    if (!model) return;
    const normalized =
      window.IdeaLanguageDetect?.normalizeLanguage?.(lang) || lang || "plaintext";
    currentLanguage = normalized;
    monacoApi.editor.setModelLanguage(model, currentLanguage);
    syncFormatButtons();
    scheduleSave();
    editor.focus();
  }

  function loadScratch() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([STORAGE_KEY], (result) => {
          const raw = result?.[STORAGE_KEY];
          if (raw && typeof raw === "object") {
            resolve({
              text: typeof raw.text === "string" ? raw.text : "",
              language:
                typeof raw.language === "string" ? raw.language : "plaintext",
            });
            return;
          }
          if (typeof raw === "string") {
            resolve({ text: raw, language: "plaintext" });
            return;
          }
          resolve({ text: "", language: "plaintext" });
        });
      } catch (_) {
        resolve({ text: "", language: "plaintext" });
      }
    });
  }

  function saveScratch(immediate) {
    if (!editor) return Promise.resolve();
    const payload = {
      text: editor.getValue(),
      language: currentLanguage,
      updatedAt: Date.now(),
    };
    const doSave = () =>
      new Promise((resolve) => {
        try {
          chrome.storage.local.set({ [STORAGE_KEY]: payload }, () => {
            resolve(!chrome.runtime.lastError);
          });
        } catch (_) {
          resolve(false);
        }
      });

    if (immediate) {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      return doSave();
    }
    return new Promise((resolve) => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveTimer = null;
        doSave().then(resolve);
      }, 400);
    });
  }

  function scheduleSave() {
    saveScratch(false).then((ok) => {
      if (ok) setStatus("已自动保存", "ok");
    });
  }

  function applyFormatted(result) {
    if (!result?.ok) {
      setStatus(result?.message || "格式化失败", "err");
      return;
    }
    if (!editor) return;
    const next = result.text ?? "";
    if (next === editor.getValue()) {
      setStatus("已是规范格式", "ok");
      return;
    }
    const selections = editor.getSelections();
    editor.pushUndoStop();
    editor.executeEdits("idea-format", [
      { range: editor.getModel().getFullModelRange(), text: next },
    ]);
    editor.pushUndoStop();
    if (selections) editor.setSelections(selections);
    setStatus("已格式化", "ok");
    scheduleSave();
    editor.focus();
  }

  function handleFormat(minify) {
    if (!editor) return;
    const result = window.IdeaFormatter?.format(
      currentLanguage,
      editor.getValue(),
      { minify: !!minify }
    );
    if (!result) {
      setStatus("格式化模块未加载", "err");
      return;
    }
    applyFormatted(result);
  }

  async function handleCopy() {
    if (!editor) return;
    const text = editor.getValue();
    try {
      await navigator.clipboard.writeText(text);
      setStatus("已复制到剪贴板", "ok");
    } catch (_) {
      setStatus("复制失败", "err");
    }
    editor.focus();
  }

  function handleClear() {
    if (!editor) return;
    editor.setValue("");
    setStatus("已清空", "ok");
    scheduleSave();
    editor.focus();
  }

  async function handleClose() {
    if (closing) return;
    closing = true;
    setStatus("正在保存…");
    await saveScratch(true);
    window.close();
  }

  function configureMonacoEnvironment() {
    const workerMain = new URL(
      "../vendor/monaco/vs/base/worker/workerMain.js",
      location.href
    ).href;
    self.MonacoEnvironment = {
      getWorker(_workerId, label) {
        return new Worker(workerMain, {
          name: String(label || "monaco-scratch"),
        });
      },
    };
  }

  function createEditor(initialText, language) {
    try {
      monacoApi.editor.defineTheme("vs-dark-enhanced", {
        base: "vs-dark",
        inherit: true,
        rules: [],
        colors: {},
      });
    } catch (_) {
      /* already defined */
    }
    monacoApi.editor.setTheme("vs-dark-enhanced");

    editor = monacoApi.editor.create(document.getElementById("monaco"), {
      value: initialText || "",
      language: language || "plaintext",
      theme: "vs-dark-enhanced",
      selectOnLineNumbers: true,
      roundedSelection: false,
      readOnly: false,
      lineNumbersMinChars: 3,
      folding: true,
      showFoldingControls: "always",
      cursorStyle: "line",
      automaticLayout: true,
      minimap: { enabled: true },
      scrollBeyondLastLine: false,
      wordWrap: "on",
      fontSize: 14,
      tabSize: 2,
      renderLineHighlight: "line",
      guides: { indentation: true },
      fixedOverflowWidgets: true,
    });

    editor.addCommand(monacoApi.KeyCode.Escape, () => handleClose());
    editor.addCommand(
      monacoApi.KeyMod.Shift | monacoApi.KeyMod.Alt | monacoApi.KeyCode.KeyF,
      () => handleFormat(false)
    );
    editor.onDidChangeModelContent(() => scheduleSave());

    currentLanguage = language || "plaintext";
    syncFormatButtons();
    requestAnimationFrame(() => editor.focus());
  }

  function loadMonaco() {
    return new Promise((resolve, reject) => {
      configureMonacoEnvironment();
      // eslint-disable-next-line no-undef
      require.config({
        paths: {
          vs: new URL("../vendor/monaco/vs", location.href)
            .toString()
            .replace(/\/$/, ""),
        },
      });
      // eslint-disable-next-line no-undef
      require(
        ["vs/editor/editor.main"],
        () => {
          // eslint-disable-next-line no-undef
          monacoApi = monaco;
          resolve(monacoApi);
        },
        reject
      );
    });
  }

  btnFormat.addEventListener("click", () => handleFormat(false));
  btnMinify.addEventListener("click", () => handleFormat(true));
  btnCopy.addEventListener("click", () => handleCopy());
  btnClear.addEventListener("click", () => handleClear());

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      }
    },
    true
  );

  window.addEventListener("beforeunload", () => {
    if (editor) {
      try {
        chrome.storage.local.set({
          [STORAGE_KEY]: {
            text: editor.getValue(),
            language: currentLanguage,
            updatedAt: Date.now(),
          },
        });
      } catch (_) {
        /* ignore */
      }
    }
  });

  buildFormatButtons();

  Promise.all([loadMonaco(), loadScratch()])
    .then(([, scratch]) => {
      let language =
        scratch.language ||
        window.IdeaLanguageDetect?.detectLanguage(scratch.text, "") ||
        "plaintext";
      language =
        window.IdeaLanguageDetect?.normalizeLanguage?.(language) || language;
      createEditor(scratch.text || "", language);
      loadingEl.classList.add("is-hidden");
    })
    .catch((err) => {
      loadingEl.textContent = `便贴加载失败：${err?.message || err}`;
    });
})();
