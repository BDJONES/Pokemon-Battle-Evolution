import { posix } from "node:path";
import { atLeast, describe } from "./support.mjs";
import { parseUss } from "./uss.mjs";
import { assetPath, parseUxml, visualChildren, walk } from "./uxml.mjs";

export const RULES = {
  "unsupported-style": {
    level: "error",
    guide: null,
    summary: "This Unity version ignores the style, with only an import warning.",
    keepWhen: "The property, value, selector or at-rule is in a stylesheet this project ships.",
    dropWhen: "The file is only used with a newer Unity version than the one being checked.",
  },
  "experimental-style": {
    level: "warning",
    guide: null,
    summary: "The style does nothing until an experimental project setting is on.",
    keepWhen: "Nobody has confirmed that the setting is on for this project.",
    dropWhen: "The setting is on, and the project accepts that the feature can change.",
  },
  "deprecated-style": {
    level: "warning",
    guide: "animation",
    summary: "The property still works but has a new name.",
    keepWhen: "The project is on a Unity version that has the new name.",
    dropWhen: "The same stylesheet must also work in an older Unity version.",
  },
  "transition-only-in-state": {
    level: "suggestion",
    guide: "animation",
    summary: "The transition is set only on the pseudo-class, so the element snaps back when the state ends.",
    keepWhen: "The element should also animate on the way back.",
    dropWhen: "The snap back is wanted, or another stylesheet on the same element sets the transition on the base selector.",
  },
  "animates-layout": {
    level: "suggestion",
    guide: "animation",
    summary: "The transition changes a layout property, which can recalculate the layout on every frame.",
    keepWhen: "translate, scale or opacity could give the same look.",
    dropWhen: "Neighbors must move with the element, and the panel is small.",
  },
  "scripted-tween": {
    level: "suggestion",
    guide: "animation",
    summary: "A loop changes UI a step at a time, so its speed depends on the distance and the frame rate.",
    keepWhen: "The loop only moves a value or style toward a target.",
    dropWhen: "Each step does other work, such as typing out dialogue or waiting for the network.",
  },
  "sibling-margins": {
    level: "suggestion",
    guide: "spacing",
    since: "6000.7",
    summary: "Siblings use their own margins for the space between them.",
    keepWhen: "The margins exist to separate the siblings evenly.",
    dropWhen: "One sibling needs its own offset, or the template is also used alone and needs its margin there.",
  },
};

const LAYOUT = /^(?:width|height|(?:min|max)-(?:width|height)|margin(?:-\w+)?|padding(?:-\w+)?|left|top|right|bottom|flex(?:-basis|-grow|-shrink)?|font-size|border(?:-\w+)?-width|gap|row-gap|column-gap|letter-spacing|word-spacing)$/;
const STATE = /:(hover|active|focus|checked|disabled|inactive|enabled)\b/;
const ZERO = /^0(?:\.0+)?(?:px|%|s|ms)?$/;

const ANIMATION_WORDS = new Set(["none", "initial", "inherit", "unset", "infinite", "normal", "reverse", "alternate", "alternate-reverse", "running", "paused"]);

function webAnimationName(property, value) {
  if (property !== "animation" && property !== "animation-name") return undefined;
  const bare = value.replace(/\b(?:url|resource|var)\([^)]*\)/g, " ").replace(/-?\b\d*\.?\d+(?:ms|s)?\b/g, " ");
  return bare.match(/[\w-]+/g)?.find((word) => !ANIMATION_WORDS.has(word.toLowerCase()));
}

const finding = (rule, file, line, text, message) => ({ rule, file, line, text, message });

function styleFindings(declarations, file, support, version) {
  const found = [];
  for (const { property, value, line } of declarations) {
    if (property.startsWith("--")) continue;
    const text = `${property}: ${value}`.slice(0, 120);
    const property_ = describe(support, property, version);
    if (!property_.available) {
      const why = property_.since ? `needs Unity ${property_.since}; this check is for ${version}` : property_.instead ?? property_.reason;
      found.push(finding("unsupported-style", file, line, text, `${property}: ${why}`));
      continue;
    }
    const webName = webAnimationName(property, value);
    if (webName) found.push(finding("unsupported-style", file, line, text, `"${webName}" looks like a @keyframes name; point ${property} at a UI Animation Clip with url()`));
    if (property_.deprecated) found.push(finding("deprecated-style", file, line, text, property_.deprecated));
    const words = value.toLowerCase().replace(/"[^"]*"|'[^']*'/g, "").match(/[a-z][a-z-]*/g) ?? [];
    const judged = support.keywordOnly.includes(property) ? words.slice(0, 1) : words.filter((w) => support.values[property]?.[w]);
    const checks = [property_, ...judged.map((w) => describe(support, `${property}: ${w}`, version))];
    const missing = checks.find((c) => c.available === false);
    if (missing) found.push(finding("unsupported-style", file, line, text, missing.since ? `${missing.query} needs Unity ${missing.since}; this check is for ${version}` : `${missing.query}: ${missing.instead}`));
    const experimental = checks.find((c) => c.available && c.experimental);
    if (experimental) found.push(finding("experimental-style", file, line, text, `turn on ${experimental.experimental} first: ${experimental.url}`));
  }
  return found;
}

const last = (declarations, property) => declarations.findLast((d) => d.property === property)?.value;

function transitionOf(declarations) {
  const shorthand = last(declarations, "transition");
  const duration = last(declarations, "transition-duration") ?? shorthand?.match(/\b\d*\.?\d+m?s\b/)?.[0];
  if (!duration || duration.split(",").every((d) => ZERO.test(d.trim()) || d.trim() === "initial")) return null;
  const listed = last(declarations, "transition-property") ?? shorthand?.split(",").map((s) => s.trim().split(/\s+/)[0]).join(",") ?? "all";
  const names = listed.split(",").map((s) => s.trim());
  return { covers: (p) => names.some((n) => n === "all" || n === "initial" || n === p) };
}

export function scanUss(source, file, { support, version }) {
  const { rules, atRules } = parseUss(source);
  const found = [];
  for (const { name, line } of atRules) {
    if (name === "@import") continue;
    found.push(finding("unsupported-style", file, line, name, describe(support, name, version).instead ?? "USS only has @import"));
  }
  const bySelector = new Map();
  for (const rule of rules) for (const s of rule.selectors) bySelector.set(s, [...(bySelector.get(s) ?? []), ...rule.declarations]);
  for (const rule of rules) {
    found.push(...styleFindings(rule.declarations, file, support, version));
    for (const selector of rule.selectors) {
      for (const m of selector.matchAll(/::?[a-z-]+/g)) {
        const pseudo = describe(support, m[0], version);
        if (!pseudo.available) found.push(finding("unsupported-style", file, rule.line, selector, `${m[0]}: ${pseudo.instead ?? "USS doesn't have this pseudo-class"}`));
      }
      if (!STATE.test(selector)) continue;
      const base = bySelector.get(selector.replace(new RegExp(STATE, "g"), "")) ?? [];
      const own = transitionOf(rule.declarations);
      const inherited = transitionOf(base);
      if (own && !inherited) found.push(finding("transition-only-in-state", file, rule.line, selector, `move the transition to ${selector.replace(new RegExp(STATE, "g"), "")}`));
      const active = own ?? inherited;
      if (!active) continue;
      for (const d of rule.declarations) {
        if (!LAYOUT.test(d.property) || !active.covers(d.property) || last(base, d.property) === d.value) continue;
        found.push(finding("animates-layout", file, d.line, `${selector} { ${d.property}: ${d.value} }`, `${d.property} changes layout on every frame of the transition`));
      }
    }
  }
  return found;
}

const SIDES = ["top", "right", "bottom", "left"];

function marginOf(element) {
  const sides = {};
  for (const { property, value } of element.style) {
    if (property === "margin") {
      const v = value.split(/\s+/);
      SIDES.forEach((side, i) => { sides[side] = v[i] ?? v[i - 2] ?? v[0]; });
    } else if (property.startsWith("margin-")) sides[property.slice(7)] = value;
  }
  return Object.fromEntries(Object.entries(sides).filter(([, v]) => v !== "auto" && !ZERO.test(v)));
}

const isAbsolute = (element) => last(element.style, "position") === "absolute";

export function scanUxml(source, file, context) {
  const { support, version, readAsset } = context;
  const root = parseUxml(source);
  const found = [];
  const templates = new Map();
  for (const e of walk(root)) {
    if (e.tag === "Template" && e.attributes.src) templates.set(e.attributes.name, e.attributes.src);
    found.push(...styleFindings(e.style, file, support, version));
  }
  if (!atLeast(version, RULES["sibling-margins"].since)) return found;

  const templateMargin = (instance) => {
    const src = templates.get(instance.attributes.template);
    if (!src) return {};
    const direct = assetPath(src);
    const text = readAsset(direct) ?? readAsset(posix.join(posix.dirname(file), direct));
    if (!text) return {};
    const [document] = parseUxml(text).children;
    const roots = document ? visualChildren(document) : [];
    return roots.length === 1 ? marginOf(roots[0]) : {};
  };
  for (const parent of walk(root)) {
    if (parent.tag === "#document" || parent.tag === "UXML") continue;
    const siblings = visualChildren(parent).filter((c) => !isAbsolute(c));
    const axis = last(parent.style, "flex-direction")?.startsWith("row") ? ["left", "right"] : ["top", "bottom"];
    const spaced = siblings.filter((c) => {
      const margin = { ...(c.tag === "Instance" ? templateMargin(c) : {}), ...marginOf(c) };
      return axis.some((side) => margin[side]);
    });
    if (spaced.length < 2) continue;
    const names = spaced.map((c) => c.attributes.name ?? c.attributes.template ?? c.tag);
    found.push(finding("sibling-margins", file, parent.line, parent.attributes.name ?? parent.tag, `${names.join(", ")} each have a ${axis.join("/")} margin`));
  }
  return found;
}

const blankOut = (s) => s.replace(/[^\n]/g, " ");
const CSHARP_NOISE = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\$?@"(?:[^"]|"")*"|@?\$?"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)+'/g;
const UI_STEP = /\.value\s*[+-]=|\.style\.\w+\s*[+-]?=(?!=)|\.value\s*=\s*Mathf\.(?:Lerp|MoveTowards|SmoothDamp)/;
const WAITS = /\byield\s+return\b|\bawait\b/;

function closing(text, open) {
  const pair = { "(": ")", "{": "}" }[text[open]];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === text[open]) depth++;
    else if (text[i] === pair && --depth === 0) return i;
  }
  return -1;
}

export function scanCSharp(source, file) {
  if (!/\bUIElements\b/.test(source)) return [];
  const text = source.replace(CSHARP_NOISE, blankOut);
  const found = [];
  for (const m of text.matchAll(/\b(?:while|for)\s*\(/g)) {
    const head = closing(text, m.index + m[0].length - 1);
    if (head < 0) continue;
    const open = head + 1 + text.slice(head + 1).search(/\S/);
    if (text[open] !== "{") continue;
    const end = closing(text, open);
    const body = text.slice(open, end < 0 ? undefined : end);
    const step = body.match(UI_STEP);
    if (!step || !WAITS.test(body)) continue;
    const line = text.slice(0, m.index).split("\n").length;
    found.push(finding("scripted-tween", file, line, source.split("\n")[line - 1].trim().slice(0, 120), "animate to the final value with a transition instead of stepping to it"));
  }
  return found;
}
