import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "https://github.com/Unity-Technologies/UnityCsReference";
const RAW = "https://raw.githubusercontent.com/Unity-Technologies/UnityCsReference";
const GENERATED = "Modules/UIElements/Core/Style/Generated";
const SUFFIXES = [".gen.cs", ".cs"];
const ANY_PROPERTY = new Set(["initial", "inherit", "unset"]);
const KEYWORD_VALUE = /^(?:[a-z][a-z-]*|<[a-z]+-gradient>)$/;

export function parseVersion(text) {
  const m = String(text).match(/^(\d+)\.(\d+)/);
  if (!m) throw new Error(`"${text}" isn't a Unity version like 6000.7`);
  return { major: Number(m[1]), minor: Number(m[2]), name: `${m[1]}.${m[2]}` };
}

export function atLeast(version, since) {
  const a = parseVersion(version), b = parseVersion(since);
  return a.major !== b.major ? a.major > b.major : a.minor >= b.minor;
}

export function parseProperties(listSource, syntaxSource) {
  const names = new Set([...listSource.matchAll(/\{\s*"([a-z-]+)"\s*,\s*StylePropertyId\./g)].map((m) => m[1]));
  const syntax = new Map([...syntaxSource.matchAll(/\{\s*"([a-z-]+)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*\}/g)].map((m) => [m[1], m[2]]));
  const expand = (s, depth = 0) => depth > 4 ? s : s.replace(/<([a-z-]+)>/g, (all, name) => syntax.has(name) && !names.has(name) ? expand(syntax.get(name), depth + 1) : all);
  return new Map([...names].map((name) => [name, expand(syntax.get(name) ?? "")]));
}

export function keywordsOf(syntax) {
  return new Set(syntax.split(/[\s|[\]{}()?*+#&,/]+/).filter((t) => KEYWORD_VALUE.test(t)).map((t) => t.replace(/[<>]/g, "")));
}

const isKeywordOnly = (syntax) => syntax !== "" && !syntax.includes("<");

export function buildTable(syntaxByVersion) {
  const versions = [...syntaxByVersion.keys()];
  const properties = {}, values = {}, removed = {};
  let previous = new Map();
  for (const version of versions) {
    const current = syntaxByVersion.get(version);
    for (const [name, syntax] of current) {
      properties[name] ??= version;
      for (const word of keywordsOf(syntax)) values[name] = { [word]: version, ...values[name] };
    }
    for (const name of previous.keys()) if (!current.has(name)) removed[name] = version;
    previous = current;
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return {
    source: REPO,
    versions,
    properties: sorted(properties),
    values: sorted(Object.fromEntries(Object.entries(values).map(([name, v]) => [name, sorted(v)]))),
    keywordOnly: [...previous].filter(([, syntax]) => isKeywordOnly(syntax)).map(([name]) => name).sort(),
    removed: sorted(removed),
  };
}

async function fetchGenerated(version, name) {
  for (const suffix of SUFFIXES) {
    const res = await fetch(`${RAW}/${version}/${GENERATED}/${name}${suffix}`);
    if (res.ok) return res.text();
    if (res.status !== 404) throw new Error(`GitHub answered ${res.status} for ${name}${suffix} in Unity ${version}`);
  }
  throw new Error(`${name} not found for Unity ${version}; Unity may have moved it, so look for it in ${REPO}/tree/${version}`);
}

async function fetchSyntax(version) {
  const [list, syntax] = await Promise.all([fetchGenerated(version, "StylePropertyUtil"), fetchGenerated(version, "StylePropertyCache")]);
  const properties = parseProperties(list, syntax);
  if (properties.size < 50) throw new Error(`only ${properties.size} properties parsed for Unity ${version}; the source format has probably changed, so fix parseProperties in lib/support.mjs`);
  return properties;
}

export async function refreshTable(dataDir, versions) {
  const syntax = new Map();
  for (const version of versions) syntax.set(version, await fetchSyntax(version));
  const table = buildTable(syntax);
  const file = join(dataDir, "uss-support.json");
  writeFileSync(file, JSON.stringify(table, null, 2) + "\n");
  return { file, versions, properties: Object.keys(table.properties).length };
}

export function loadSupport(dataDir) {
  const read = (name) => JSON.parse(readFileSync(join(dataDir, name), "utf8"));
  return { ...read("uss-support.json"), ...read("curated.json") };
}

const experimentalFor = (support, property, value) =>
  support.experimental.find((e) => e.properties?.includes(property) || (value && e.values?.[property]?.includes(value)));

export function describe(support, query, version) {
  const text = query.trim();
  if (text.startsWith(":") || text.startsWith("@")) {
    const name = text.replace(/^:+/, "").replace(/\(.*$/, "");
    const available = !text.startsWith("@") && !text.startsWith("::") && support.pseudoClasses.includes(name);
    return { query: text, kind: text.startsWith("@") ? "at-rule" : "pseudo-class", available, ...(available ? {} : { instead: support.instead[text.replace(/\(.*$/, "")] }) };
  }
  const [property, rawValue] = text.split(":").map((s) => s.trim());
  const value = rawValue?.replace(/\(.*$/, "");
  const since = support.properties[property];
  if (!since) return { query: text, kind: "property", available: false, reason: "not a USS property in any version this table covers", instead: support.instead[property] };
  const removed = support.removed[property];
  if (removed && atLeast(version, removed)) return { query: text, kind: "property", since, available: false, reason: `Unity removed it in ${removed}` };
  const valueSince = value ? support.values[property]?.[value] : undefined;
  if (value && !valueSince && !ANY_PROPERTY.has(value) && value !== "var") {
    const accepts = Object.keys(support.values[property] ?? {});
    if (support.keywordOnly.includes(property)) return { query: text, kind: "value", available: false, reason: `not a value of ${property} in USS`, instead: `use one of: ${accepts.join(", ")}` };
    if (!atLeast(version, since)) return { query: text, kind: "value", since, available: false };
    return { query: text, kind: "value", available: null, reason: `${property} is available, but this table can't judge this value`, accepts: accepts.length ? accepts : undefined };
  }
  const needed = valueSince ?? since;
  const experimental = experimentalFor(support, property, value);
  const deprecated = support.deprecated[property];
  return {
    query: text,
    kind: value ? "value" : "property",
    since: needed === support.versions[0] ? `${needed} or earlier` : needed,
    available: atLeast(version, needed),
    ...(experimental ? { experimental: experimental.setting, url: experimental.url } : {}),
    ...(deprecated && atLeast(version, deprecated.since) ? { deprecated: deprecated.instead } : {}),
  };
}
