/**
 * Locate focused editable hosts: textarea, input, contenteditable,
 * and common CodeMirror / Ace / Monaco wrappers.
 */
(function (global) {
  "use strict";

  const TEXT_INPUT_TYPES = new Set([
    "text",
    "search",
    "url",
    "tel",
    "email",
    "password",
    "number",
    "",
  ]);

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (style.opacity === "0") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return "";
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      let part = node.nodeName.toLowerCase();
      if (node.id) {
        part += `#${CSS.escape(node.id)}`;
        parts.unshift(part);
        break;
      }
      const parent = node.parentElement;
      if (parent) {
        const siblings = [...parent.children].filter(
          (c) => c.nodeName === node.nodeName
        );
        if (siblings.length > 1) {
          part += `:nth-of-type(${siblings.indexOf(node) + 1})`;
        }
      }
      parts.unshift(part);
      node = parent;
      if (parts.length > 8) break;
    }
    return parts.join(" > ");
  }

  function findCodeMirror(from) {
    let node = from;
    for (let i = 0; i < 12 && node; i++) {
      if (node.CodeMirror) return { kind: "codemirror", host: node, api: node.CodeMirror };
      if (node.classList?.contains("CodeMirror") && node.CodeMirror) {
        return { kind: "codemirror", host: node, api: node.CodeMirror };
      }
      node = node.parentElement;
    }
    const cm = from?.closest?.(".CodeMirror");
    if (cm?.CodeMirror) return { kind: "codemirror", host: cm, api: cm.CodeMirror };
    return null;
  }

  function findAce(from) {
    let node = from;
    for (let i = 0; i < 12 && node; i++) {
      if (node.classList?.contains("ace_editor") && global.ace?.edit) {
        try {
          const editor = global.ace.edit(node);
          if (editor) return { kind: "ace", host: node, api: editor };
        } catch (_) {
          /* ignore */
        }
      }
      node = node.parentElement;
    }
    const host = from?.closest?.(".ace_editor");
    if (host && global.ace?.edit) {
      try {
        const editor = global.ace.edit(host);
        if (editor) return { kind: "ace", host, api: editor };
      } catch (_) {
        /* ignore */
      }
    }
    return null;
  }

  function findMonaco(from) {
    const host = from?.closest?.(".monaco-editor");
    if (!host) return null;
    const models = global.monaco?.editor?.getModels?.();
    if (models?.length === 1) {
      return { kind: "monaco", host, api: models[0] };
    }
    // Best-effort: textarea/input inside monaco or data attributes
    const textarea = host.querySelector("textarea.inputarea");
    if (textarea) {
      return {
        kind: "monaco-textarea",
        host,
        api: textarea,
      };
    }
    return { kind: "monaco-host", host, api: null };
  }

  function classifyNative(el) {
    if (!el || el.nodeType !== 1) return null;
    const tag = el.tagName;
    if (tag === "TEXTAREA") {
      return { kind: "textarea", host: el, api: el };
    }
    if (tag === "INPUT") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (TEXT_INPUT_TYPES.has(type) && !el.readOnly) {
        return { kind: "input", host: el, api: el };
      }
    }
    if (el.isContentEditable || el.getAttribute("contenteditable") === "true") {
      return { kind: "contenteditable", host: el, api: el };
    }
    return null;
  }

  function resolveTarget(start) {
    if (!start) return null;
    const cm = findCodeMirror(start);
    if (cm) return cm;
    const ace = findAce(start);
    if (ace) return ace;
    const monaco = findMonaco(start);
    if (monaco && (monaco.kind === "monaco" || monaco.kind === "monaco-textarea")) {
      return monaco;
    }
    const native = classifyNative(start);
    if (native) return native;
    // Climb for contenteditable / textarea
    let node = start.parentElement;
    for (let i = 0; i < 10 && node; i++) {
      const hit = classifyNative(node);
      if (hit) return hit;
      node = node.parentElement;
    }
    if (monaco) return monaco;
    return null;
  }

  function activeEditable() {
    const active = document.activeElement;
    let target = resolveTarget(active);
    if (target && isVisible(target.host)) return target;

    // Selection anchor inside editable
    const sel = document.getSelection?.();
    if (sel?.anchorNode) {
      const el =
        sel.anchorNode.nodeType === 1
          ? sel.anchorNode
          : sel.anchorNode.parentElement;
      target = resolveTarget(el);
      if (target && isVisible(target.host)) return target;
    }
    return null;
  }

  function readValue(target) {
    if (!target) return "";
    switch (target.kind) {
      case "textarea":
      case "input":
        return target.api.value ?? "";
      case "contenteditable":
        return target.api.innerText ?? target.api.textContent ?? "";
      case "codemirror":
        return target.api.getValue?.() ?? "";
      case "ace":
        return target.api.getValue?.() ?? "";
      case "monaco":
        return target.api.getValue?.() ?? "";
      case "monaco-textarea":
        return target.api.value ?? "";
      case "monaco-host":
        return target.host.innerText ?? "";
      default:
        return "";
    }
  }

  function writeValue(target, value) {
    if (!target) return false;
    const text = value ?? "";
    try {
      switch (target.kind) {
        case "textarea":
        case "input": {
          const el = target.api;
          const proto =
            target.kind === "textarea"
              ? window.HTMLTextAreaElement.prototype
              : window.HTMLInputElement.prototype;
          const desc = Object.getOwnPropertyDescriptor(proto, "value");
          if (desc?.set) desc.set.call(el, text);
          else el.value = text;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        }
        case "contenteditable": {
          const el = target.api;
          el.focus();
          // Prefer execCommand for better framework hooks; fallback to textContent
          try {
            document.execCommand("selectAll", false, null);
            document.execCommand("insertText", false, text);
          } catch (_) {
            el.textContent = text;
          }
          el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        }
        case "codemirror": {
          target.api.setValue(text);
          target.api.focus?.();
          return true;
        }
        case "ace": {
          target.api.setValue(text, -1);
          target.api.focus?.();
          return true;
        }
        case "monaco": {
          target.api.setValue(text);
          return true;
        }
        case "monaco-textarea": {
          const el = target.api;
          const desc = Object.getOwnPropertyDescriptor(
            window.HTMLTextAreaElement.prototype,
            "value"
          );
          if (desc?.set) desc.set.call(el, text);
          else el.value = text;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        }
        case "monaco-host": {
          // Limited: cannot reliably mutate Monaco without API
          return false;
        }
        default:
          return false;
      }
    } catch (err) {
      console.warn("[全屏IDEA编辑器] 写回失败:", err);
      return false;
    }
  }

  function describe(target) {
    if (!target) return { label: "未知字段", keyPart: "unknown" };
    const host = target.host;
    const name =
      host.getAttribute("name") ||
      host.getAttribute("id") ||
      host.getAttribute("aria-label") ||
      host.getAttribute("data-testid") ||
      host.getAttribute("placeholder") ||
      "";
    const path = cssPath(host);
    const label = name || `${target.kind} @ ${path.slice(0, 80)}`;
    const keyPart = [target.kind, name, path].filter(Boolean).join("|");
    return { label, keyPart, path, name, kind: target.kind };
  }

  global.IdeaEditorFields = {
    activeEditable,
    resolveTarget,
    readValue,
    writeValue,
    describe,
    isVisible,
  };
})(window);
