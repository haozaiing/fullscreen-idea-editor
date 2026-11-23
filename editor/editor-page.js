/**
 * Nacos-like fullscreen Monaco + flat format toolbar.
 * Format buttons only switch Monaco language (tokenizer); Format button rewrites text.
 */
(function () {
  "use strict";

  const CHANNEL = "idea-fs-editor";

  const statusEl = document.getElementById("status");
  const loadingEl = document.getElementById("loading");
  const formatGroup = document.getElementById("formatGroup");
  const btnFormat = document.getElementById("btnFormat");
  const btnMinify = document.getElementById("btnMinify");

  let editor = null;
  let monacoApi = null;
  let currentLanguage = "plaintext";
  let readyPosted = false;
  let applying = false;
  const formatButtons = new Map();

  function post(type, payload) {
    parent.postMessage({ channel: CHANNEL, type, payload: payload || {} }, "*");
  }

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
    btnFormat.disabled = false;
    btnFormat.title =
      currentLanguage === "plaintext"
        ? "整理行尾空白"
        : "格式化当前内容（Shift+Alt+F）";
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
    setStatus("");
    editor.focus();
  }

  function applyFormatted(result) {
    if (!result?.ok) {
      setStatus(result?.message || "格式化失败", "err");
      return;
    }
    if (!editor) return;
    const next = result.text ?? "";
    const prev = editor.getValue();
    if (next === prev) {
      setStatus("已是规范格式", "ok");
      return;
    }
    const selections = editor.getSelections();
    editor.pushUndoStop();
    editor.executeEdits("idea-format", [
      {
        range: editor.getModel().getFullModelRange(),
        text: next,
      },
    ]);
    editor.pushUndoStop();
    if (selections) editor.setSelections(selections);
    setStatus("已格式化", "ok");
    editor.focus();
  }

  function handleFormat(minify) {
    if (!editor) return;
    const text = editor.getValue();
    const result = window.IdeaFormatter?.format(currentLanguage, text, {
      minify: !!minify,
    });
    if (!result) {
      setStatus("格式化模块未加载", "err");
      return;
    }
    applyFormatted(result);
  }

  function configureMonacoEnvironment() {
    // MV3 extension pages: blob: workers are blocked by CSP.
    // Monaco's default getWorkerUrl also appends #label, which Chrome rejects
    // as script-src violation. Use getWorker + same-origin workerMain.js instead.
    const workerMain = new URL(
      "../vendor/monaco/vs/base/worker/workerMain.js",
      location.href
    ).href;
    self.MonacoEnvironment = {
      getWorker(_workerId, label) {
        return new Worker(workerMain, {
          name: String(label || "monaco-editor"),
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
      codeLens: true,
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
      wordWrap: "off",
      fontSize: 14,
      tabSize: 2,
      renderLineHighlight: "line",
      guides: { indentation: true },
      fixedOverflowWidgets: true,
    });

    editor.addCommand(monacoApi.KeyCode.Escape, () => handleExit());
    // Shift+Alt+F — common format shortcut
    editor.addCommand(
      monacoApi.KeyMod.Shift | monacoApi.KeyMod.Alt | monacoApi.KeyCode.KeyF,
      () => handleFormat(false)
    );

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

  function handleExit() {
    if (!editor || applying) return;
    applying = true;
    setStatus("正在写回…");
    post("APPLY", { text: editor.getValue() });
  }

  function applyInit(payload) {
    const text = payload?.text ?? "";
    const hint = `${payload?.subtitle || ""} ${payload?.title || ""}`;
    let language =
      payload?.language ||
      window.IdeaLanguageDetect?.detectLanguage(text, hint) ||
      "plaintext";
    language =
      window.IdeaLanguageDetect?.normalizeLanguage?.(language) || language;

    buildFormatButtons();
    setStatus("");

    if (!editor) {
      createEditor(text, language);
    } else {
      editor.setValue(text);
      setLanguage(language);
      applying = false;
    }

    loadingEl.classList.add("is-hidden");
    if (!readyPosted) {
      readyPosted = true;
      post("READY");
    }
  }

  function onParentMessage(event) {
    const data = event.data;
    if (!data || data.channel !== CHANNEL) return;

    switch (data.type) {
      case "INIT":
        applyInit(data.payload || {});
        break;
      case "APPLY_RESULT": {
        const result = data.payload || {};
        if (result.ok === false) {
          setStatus(result.message || "写回失败", "err");
          applying = false;
        }
        break;
      }
      case "SET_STATUS":
        setStatus(data.payload?.text || "", data.payload?.kind);
        break;
      case "FOCUS":
        editor?.focus();
        break;
      default:
        break;
    }
  }

  btnFormat.addEventListener("click", () => handleFormat(false));
  btnMinify.addEventListener("click", () => handleFormat(true));
  window.addEventListener("message", onParentMessage);

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleExit();
      }
    },
    true
  );

  buildFormatButtons();

  loadMonaco()
    .then(() => {
      post("MONACO_READY");
    })
    .catch((err) => {
      loadingEl.textContent = `编辑器加载失败：${err?.message || err}`;
      post("ERROR", { message: String(err?.message || err) });
    });
})();
