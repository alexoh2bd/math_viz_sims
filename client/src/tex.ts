import katex from "katex";
import "katex/dist/katex.min.css";
import { texParts } from "../../shared/inline-tex.ts";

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
      katex.render(part.value, span, { throwOnError: false });
      el.append(span);
    } else {
      el.append(document.createTextNode(part.value));
    }
  }
}
