const blank = (s) => s.replace(/[^\n]/g, " ");

export const stripBlockComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, blank);

function splitTop(text, separator) {
  const parts = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === separator && depth === 0) { parts.push({ text: text.slice(start, i), offset: start }); start = i + 1; }
  }
  parts.push({ text: text.slice(start), offset: start });
  return parts;
}

const lineAt = (text, index) => text.slice(0, index).split("\n").length;

export function parseDeclarations(text, firstLine = 1) {
  const declarations = [];
  for (const part of splitTop(text, ";")) {
    const colon = part.text.indexOf(":");
    if (colon < 0) continue;
    const property = part.text.slice(0, colon).trim().toLowerCase();
    if (!property) continue;
    const lead = part.text.length - part.text.trimStart().length;
    declarations.push({ property, value: part.text.slice(colon + 1).trim(), line: firstLine + lineAt(text, part.offset + lead) - 1 });
  }
  return declarations;
}

export function parseUss(source) {
  const text = stripBlockComments(source);
  const rules = [], atRules = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    const semi = text.indexOf(";", i);
    const at = text.slice(i).match(/^\s*@([a-z-]+)/i);
    if (at) {
      const line = lineAt(text, i + at[0].indexOf("@"));
      atRules.push({ name: `@${at[1].toLowerCase()}`, line });
      if (semi >= 0 && (open < 0 || semi < open)) { i = semi + 1; continue; }
      if (open < 0) break;
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === "{") depth++; else if (text[j] === "}") depth--; j++; }
      i = j;
      continue;
    }
    if (open < 0) break;
    const close = text.indexOf("}", open);
    const end = close < 0 ? text.length : close;
    const head = text.slice(i, open);
    const lead = head.length - head.trimStart().length;
    rules.push({
      selectors: splitTop(head, ",").map((s) => s.text.trim().replace(/\s+/g, " ")).filter(Boolean),
      line: lineAt(text, i + lead),
      declarations: parseDeclarations(text.slice(open + 1, end), lineAt(text, open + 1)),
    });
    i = end + 1;
  }
  return { rules, atRules };
}
