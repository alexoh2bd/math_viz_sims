import katex from "katex";
import "katex/dist/katex.min.css";

/** Set `el` to `text`, rendering each $...$ span as maths. Plain text is never parsed as HTML. */
export function setTex(el: HTMLElement, text: string) {
  el.replaceChildren();
  text.split(/(\$[^$]+\$)/).forEach((part) => {
    if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
      const span = document.createElement("span");
      katex.render(part.slice(1, -1), span, { throwOnError: false });
      el.append(span);
    } else if (part) {
      el.append(document.createTextNode(part));
    }
  });
}
