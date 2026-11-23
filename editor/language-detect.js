/**
 * Toolbar formats + heuristic language detection.
 * Flat buttons: TEXT / JSON / MD / YAML / XML
 * Each maps to a Monaco language (own tokenizer) + shared theme colors.
 */
(function (global) {
  "use strict";

  /** Flat toolbar formats (order = display order) */
  const TOOLBAR_FORMATS = [
    { value: "plaintext", label: "TEXT" },
    { value: "json", label: "JSON" },
    { value: "markdown", label: "MD" },
    { value: "yaml", label: "YAML" },
    { value: "xml", label: "XML" },
  ];

  const LANGUAGE_OPTIONS = TOOLBAR_FORMATS;

  const ALLOWED = new Set(TOOLBAR_FORMATS.map((f) => f.value));

  function looksLikeJson(text) {
    const t = text.trim();
    if (!(t.startsWith("{") || t.startsWith("["))) return false;
    try {
      JSON.parse(t);
      return true;
    } catch (_) {
      return false;
    }
  }

  function normalizeLanguage(lang) {
    if (lang === "html") return "xml";
    if (lang === "ini") return "plaintext";
    if (ALLOWED.has(lang)) return lang;
    return "plaintext";
  }

  function detectLanguage(text, hint) {
    const h = String(hint || "").toLowerCase();
    const t = String(text || "");
    const trimmed = t.trim();

    if (/\bmarkdown\b|\.md\b/.test(h)) return "markdown";
    if (/\byaml\b|\.ya?ml\b/.test(h)) return "yaml";
    if (/\bjson\b|\.json\b/.test(h)) return "json";
    if (/\bxml\b|\.xml\b|\bhtml\b|\.html?\b/.test(h)) return "xml";

    if (looksLikeJson(trimmed)) return "json";
    if (/^<\?xml\b/i.test(trimmed) || /^<[a-zA-Z!][\s\S]*>/.test(trimmed)) {
      return "xml";
    }
    // markdown heuristics
    if (
      /^#{1,6}\s+\S/m.test(t) ||
      /^\s*[-*+]\s+\S/m.test(t) ||
      /\[.+\]\(.+\)/.test(t)
    ) {
      return "markdown";
    }
    if (/^---\s*$/m.test(t) || /^[\w./-]+\s*:\s*(?:\S|$)/m.test(t)) return "yaml";
    return "plaintext";
  }

  global.IdeaLanguageDetect = {
    TOOLBAR_FORMATS,
    LANGUAGE_OPTIONS,
    detectLanguage,
    normalizeLanguage,
  };
})(window);
