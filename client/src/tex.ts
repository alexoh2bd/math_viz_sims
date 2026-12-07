import katex from "katex";
import "katex/dist/katex.min.css";
import { texParts } from "../../shared/inline-tex.ts";
import mathItalic from "katex/dist/fonts/KaTeX_Math-Italic.woff2?url";
import mainRegular from "katex/dist/fonts/KaTeX_Main-Regular.woff2?url";

// The two fonts nearly every formula uses: fetched now, not once the first formula is laid out.
for (const href of [mainRegular, mathItalic]) {
  const link = Object.assign(document.createElement("link"), { rel: "preload", as: "font", type: "font/woff2", href, crossOrigin: "anonymous" });
  document.head.append(link);
}

/** Rendered formulas by source: the same TeX is laid out once. */
const cache = new Map<string, string>();
const MAX_CACHED = 500;

function render(tex: string): string {
  let html = cache.get(tex);
  if (html === undefined) {
    // KaTeX's own output, escaped by KaTeX: safe to set as HTML.
    html = katex.renderToString(tex, { throwOnError: false });
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
    cache.set(tex, html);
  }
  return html;
}

/**
 * Set `el` to `text`, rendering each $...$ span as maths. Plain text is never
 * parsed as HTML. `streaming`: the text is still arriving, so an unclosed
 * formula at its end waits for its closing `$` (see texParts).
 */
export function setTex(el: HTMLElement, text: string, opts: { streaming?: boolean } = {}) {
  el.replaceChildren();
  for (const part of texParts(text, opts)) {
    if (part.kind === "tex") {
      const span = document.createElement("span");
      span.innerHTML = render(part.value);
      el.append(span);
    } else {
      el.append(document.createTextNode(part.value));
    }
  }
}
