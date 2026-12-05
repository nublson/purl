// Input rules for the idea editor that don't need Tiptap: what a paste from
// Word or Google Docs becomes, and what ⌘K's link field accepts.

/** Space kept between the caret and the header (top) or the phone's format bar (bottom) when typing scrolls. */
export const IDEA_SCROLL_MARGIN = { top: 96, bottom: 88, left: 0, right: 0 };

/**
 * Cleans pasted HTML from Word and Google Docs before ProseMirror parses it:
 * Docs' whole-paste `<b id="docs-internal-guid-…">` wrapper (which made every
 * paste bold) is unwrapped, Docs' bold and italic spans become `<strong>` /
 * `<em>`, Word's `MsoListParagraph` paragraphs become a real list, and every
 * `style`, `class`, `<font>` and `<o:p>` goes. Headings and lists stay.
 * Browser only: without a `DOMParser` the HTML is returned as it is.
 */
export function cleanPastedHtml(html: string): string {
  if (typeof DOMParser === "undefined") return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;

  body.querySelectorAll('b[id^="docs-internal-guid"]').forEach(unwrap);

  body.querySelectorAll<HTMLElement>("span[style]").forEach((span) => {
    const style = span.getAttribute("style") ?? "";
    let inner: HTMLElement = span;
    if (/font-weight:\s*(bold|[6-9]00)/.test(style)) inner = wrapIn(inner, "strong");
    if (/font-style:\s*italic/.test(style)) wrapIn(inner, "em");
  });

  // Word: consecutive list paragraphs (`mso-list`) become one list.
  const msoItems = [...body.querySelectorAll<HTMLElement>("p")].filter(
    (p) =>
      /MsoListParagraph/.test(p.className) ||
      /mso-list:/.test(p.getAttribute("style") ?? ""),
  );
  let list: HTMLElement | null = null;
  for (const p of msoItems) {
    // Numbered when its marker is a number; read before Word's own marker
    // (kept in an `mso-list:Ignore` span) is dropped.
    const ordered = /^\s*\d+[.)]/.test(p.textContent ?? "");
    p.querySelectorAll('span[style*="mso-list"]').forEach((s) => s.remove());
    if (!list || list.nextElementSibling !== p) {
      list = doc.createElement(ordered ? "ol" : "ul");
      p.before(list);
    }
    const li = doc.createElement("li");
    // A marker left as text: only with space after it, so "only" keeps its "o".
    li.innerHTML = p.innerHTML.replace(/^\s*(\d+[.)]|[·•o§▪])(\s|&nbsp;)+/, "");
    list.append(li);
    p.remove();
  }

  body.querySelectorAll("o\\:p, font, meta, style, title").forEach((el) => {
    if (el.tagName === "FONT") unwrap(el);
    else el.remove();
  });
  body.querySelectorAll("[style], [class], [color], [face]").forEach((el) => {
    for (const name of ["style", "class", "color", "face"]) el.removeAttribute(name);
  });
  return body.innerHTML;
}

function unwrap(el: Element): void {
  el.replaceWith(...el.childNodes);
}

function wrapIn(el: HTMLElement, tag: string): HTMLElement {
  const wrapper = el.ownerDocument.createElement(tag);
  wrapper.append(...el.childNodes);
  el.append(wrapper);
  return wrapper;
}

/**
 * An http(s) URL from what was typed in the link field, else null. A bare
 * domain gets `https://` and must have a dot ("example.net", not "notes").
 * Whitespace is refused: some browsers' URL parser accepts it in a host.
 */
export function linkFromInput(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  const bare = !/^[a-z][a-z0-9+.-]*:/i.test(text);
  try {
    const url = new URL(bare ? `https://${text}` : text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (bare && !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}
