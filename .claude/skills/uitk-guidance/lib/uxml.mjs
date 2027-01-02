import { parseDeclarations } from "./uss.mjs";

const TAG = /<!--[\s\S]*?-->|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => ENTITIES[n]);

export function parseUxml(source) {
  const root = { tag: "#document", attributes: {}, style: [], children: [], line: 1 };
  const stack = [root];
  let line = 1, cursor = 0;
  for (const m of source.matchAll(TAG)) {
    line += source.slice(cursor, m.index).split("\n").length - 1;
    cursor = m.index;
    if (!m[2]) continue;
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    const attributes = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attributes[a[1]] = decode(a[2] ?? a[3]);
    const element = {
      tag: m[2].split(":").pop().split(".").pop(),
      attributes,
      style: attributes.style ? parseDeclarations(attributes.style, 1).map((d) => ({ ...d, line })) : [],
      children: [],
      line,
    };
    stack.at(-1).children.push(element);
    if (!m[4]) stack.push(element);
  }
  return root;
}

export function* walk(element) {
  yield element;
  for (const child of element.children) yield* walk(child);
}

const NOT_ELEMENTS = new Set(["Style", "Template", "AttributeOverrides"]);

export const visualChildren = (element) => element.children.filter((c) => !NOT_ELEMENTS.has(c.tag));

export function assetPath(reference) {
  const clean = decodeURI(reference.replace(/[?#].*$/, ""));
  return clean.replace(/^project:\/\/database\//, "").replace(/^\//, "");
}
