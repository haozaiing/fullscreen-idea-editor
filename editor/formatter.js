/**
 * Lightweight formatters for toolbar actions.
 * JSON / YAML (js-yaml) / XML indent / Markdown normalize / TEXT no-op.
 */
(function (global) {
  "use strict";

  function ok(text) {
    return { ok: true, text };
  }

  function fail(message) {
    return { ok: false, message: String(message || "格式化失败") };
  }

  function formatJson(text, { minify = false } = {}) {
    try {
      const data = JSON.parse(text);
      return ok(minify ? JSON.stringify(data) : JSON.stringify(data, null, 2));
    } catch (err) {
      return fail(`JSON 无效：${err.message}`);
    }
  }

  function formatYaml(text) {
    const yaml = global.jsyaml;
    if (!yaml) return fail("YAML 引擎未加载");
    try {
      const data = yaml.load(text);
      if (data === undefined) return ok("");
      return ok(
        yaml.dump(data, {
          indent: 2,
          lineWidth: -1,
          noRefs: true,
          sortingKeys: false,
        })
      );
    } catch (err) {
      return fail(`YAML 无效：${err.message}`);
    }
  }

  function formatXml(text) {
    const raw = String(text || "").trim();
    if (!raw) return ok("");
    // Strip between-tag whitespace then re-indent (common pretty-print approach)
    let normalized = raw.replace(/>\s+</g, "><");
    const parts = normalized.replace(/(>)(<)(\/*)/g, "$1\n$2$3").split("\n");
    let indent = 0;
    const out = [];
    for (const line of parts) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^<\/.+/.test(trimmed)) indent = Math.max(indent - 1, 0);
      out.push(`${"  ".repeat(indent)}${trimmed}`);
      if (
        /^<[^!?/][^>]*[^/]>$/.test(trimmed) &&
        !/^<.+\/>$/.test(trimmed) &&
        !/^<(?:\?|!)/.test(trimmed)
      ) {
        // opening tag without immediate close on same conceptual line
        const open = trimmed.match(/^<([^\s/>]+)/);
        const close = trimmed.match(new RegExp(`</${open?.[1]}>$`));
        if (!close) indent += 1;
      }
    }
    return ok(out.join("\n") + "\n");
  }

  function formatMarkdown(text) {
    let t = String(text || "").replace(/\r\n/g, "\n");
    // trim trailing spaces per line (keep 2-space MD line breaks as intentional: keep exactly 2)
    t = t
      .split("\n")
      .map((line) => {
        if (/ {2}$/.test(line)) return line.replace(/ +$/g, "  ");
        return line.replace(/[ \t]+$/g, "");
      })
      .join("\n");
    t = t.replace(/\n{3,}/g, "\n\n");
    if (t && !t.endsWith("\n")) t += "\n";
    return ok(t);
  }

  function formatText(text) {
    let t = String(text || "").replace(/\r\n/g, "\n");
    t = t
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/g, ""))
      .join("\n");
    if (t && !t.endsWith("\n")) t += "\n";
    return ok(t);
  }

  /**
   * @param {string} language Monaco language id
   * @param {string} text
   * @param {{ minify?: boolean }} [opts]
   */
  function format(language, text, opts) {
    const lang = language || "plaintext";
    if (opts?.minify) {
      if (lang !== "json") return fail("仅 JSON 支持压缩");
      return formatJson(text, { minify: true });
    }
    switch (lang) {
      case "json":
        return formatJson(text);
      case "yaml":
        return formatYaml(text);
      case "xml":
      case "html":
        return formatXml(text);
      case "markdown":
        return formatMarkdown(text);
      case "plaintext":
        return formatText(text);
      default:
        return fail(`暂不支持格式化：${lang}`);
    }
  }

  global.IdeaFormatter = { format };
})(window);
