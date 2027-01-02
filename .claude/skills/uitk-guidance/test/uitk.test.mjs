import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { RULES, scanCSharp, scanUss, scanUxml } from "../lib/rules.mjs";
import { atLeast, buildTable, describe, loadSupport, parseProperties } from "../lib/support.mjs";
import { parseDeclarations, parseUss } from "../lib/uss.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = join(HERE, "..");
const support = loadSupport(join(SKILL, "data"));
const readText = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const fixture = (name) => readText(join(HERE, "fixtures", name));
const readAsset = (path) => existsSync(join(HERE, "fixtures", path)) ? fixture(path) : null;
const context = (version) => ({ support, version, readAsset });
const uss = (source, version = "6000.7") => scanUss(source, "test.uss", context(version));
const only = (findings, rule) => findings.filter((f) => f.rule === rule);

test("versions compare by number, not by text", () => {
  assert.equal(atLeast("6000.10", "6000.7"), true);
  assert.equal(atLeast("6000.3.21f1", "6000.7"), false);
  assert.equal(atLeast("7000.0", "6000.7"), true);
});

test("the table builder keeps properties that share a name with a data type", () => {
  const list = '{"color", StylePropertyId.Color}, {"display", StylePropertyId.Display}';
  const older = parseProperties(list, '{"color", "<color>"}, {"display", "flex | none"}');
  const newer = parseProperties(`${list}, {"gap", StylePropertyId.Gap}`, '{"color", "<color>"}, {"display", "flex | none | grid"}, {"gap", "<length>"}');
  const table = buildTable(new Map([["6000.6", older], ["6000.7", newer]]));
  assert.deepEqual(table.properties, { color: "6000.6", display: "6000.6", gap: "6000.7" });
  assert.deepEqual(table.values, { display: { flex: "6000.6", grid: "6000.7", none: "6000.6" } });
  assert.deepEqual(table.keywordOnly, ["display"]);
});

test("the shipped table matches what Unity documents", () => {
  assert.equal(support.properties["box-shadow"], "6000.7");
  assert.equal(support.properties["z-index"], "6000.7");
  assert.equal(support.properties["backdrop-filter"], "6000.6");
  assert.equal(support.properties["aspect-ratio"], "6000.3");
  assert.equal(support.properties.color, "6000.0");
  assert.equal(support.values["background-image"]["linear-gradient"], "6000.7");
});

test("curated data stays in step with the table", () => {
  for (const name of Object.keys(support.instead)) {
    if (/^[:@]/.test(name)) assert.ok(!support.pseudoClasses.includes(name.slice(1)), `${name} is supported now, so drop it from "instead"`);
    else assert.ok(!(name in support.properties), `Unity supports ${name} now, so drop it from "instead"`);
  }
  const named = [...support.experimental.flatMap((e) => e.properties ?? []), ...Object.keys(support.deprecated)];
  for (const name of named) assert.ok(name in support.properties, `${name} isn't a USS property`);
});

test("support answers for properties, values, pseudo-classes and at-rules", () => {
  assert.equal(describe(support, "gap", "6000.3").available, false);
  assert.equal(describe(support, "gap", "6000.7").available, true);
  assert.equal(describe(support, "display: flex", "6000.3").available, true);
  assert.match(describe(support, "display: grid", "6000.7").experimental, /Enable Grid Layout/);
  assert.equal(describe(support, ":hover", "6000.0").available, true);
  assert.match(describe(support, ":nth-child(2)", "6000.7").instead, /class/);
  assert.equal(describe(support, "@keyframes", "6000.7").available, false);
});

test("a value USS doesn't have is never reported as available", () => {
  assert.equal(describe(support, "display: inline-block", "6000.7").available, false);
  assert.match(describe(support, "position: fixed", "6000.7").instead, /absolute/);
  assert.equal(describe(support, "color: red", "6000.7").available, null);
  assert.equal(describe(support, "display: initial", "6000.7").available, true);
});

test("the USS parser survives comments, quoted semicolons and imports", () => {
  const { rules, atRules } = parseUss(fixture("battle.uss"));
  assert.deepEqual(atRules, [{ name: "@import", line: 1 }]);
  assert.deepEqual(rules.map((r) => [r.selectors, r.line]), [[[":root"], 4], [[".card"], 8], [[".card:hover", ".card:focus"], 13]]);
  assert.deepEqual(rules[1].declarations.map((d) => [d.property, d.line]), [["background-image", 9], ["color", 10]]);
  assert.deepEqual(uss(fixture("battle.uss"), "6000.0"), []);
});

test("inline declarations keep urls whole", () => {
  assert.deepEqual(parseDeclarations("background-image: url('a;b'); width: 4px").map((d) => d.value), ["url('a;b')", "4px"]);
});

test("styles the version lacks are errors, and the same styles pass later", () => {
  const source = ".a { gap: 4px; background-image: linear-gradient(red, blue); }";
  assert.equal(only(uss(source, "6000.3"), "unsupported-style").length, 2);
  assert.deepEqual(uss(source, "6000.7"), []);
});

test("web-only CSS is an error in every version", () => {
  const found = only(uss(".a { outline: 1px; }\n.a:first-child { color: red; }\n@keyframes spin { from { rotate: 0deg; } }\n.b { color: red; }"), "unsupported-style");
  assert.deepEqual(found.map((f) => f.line), [3, 1, 2]);
});

test("web-only values are errors, while variables and resets pass", () => {
  const found = only(uss(".a { position: fixed; display: block; }"), "unsupported-style");
  assert.deepEqual(found.map((f) => f.text), ["position: fixed", "display: block"]);
  assert.deepEqual(uss(".a { display: var(--mode); position: initial; overflow: hidden; }"), []);
});

test("an animation must point at a clip, not at a @keyframes name", () => {
  const found = only(uss(".a { animation: pulse 1s infinite; }\n.b { animation-name: fade-in; }"), "unsupported-style");
  assert.deepEqual(found.map((f) => f.line), [1, 2]);
  assert.deepEqual(uss('.a { animation: url("Pulse.asset") 500ms 0.2s 2 alternate, none; animation-name: url("A.asset"), var(--clip); }'), []);
});

test("a property that Unity removes stops being available", () => {
  const list = (names) => names.map((n) => `{"${n}", StylePropertyId.X}`).join();
  const table = buildTable(new Map([["6000.6", parseProperties(list(["gap", "color"]), "")], ["6000.7", parseProperties(list(["color"]), "")]]));
  const shrunk = { ...support, ...table };
  assert.equal(describe(shrunk, "gap", "6000.6").available, true);
  assert.match(describe(shrunk, "gap", "6000.7").reason, /removed it in 6000.7/);
});

test("grid asks for its setting and old clip names ask for the new one", () => {
  const found = uss(".a { display: grid; -unity-animation-clip: none; }");
  assert.deepEqual(found.map((f) => f.rule), ["experimental-style", "deprecated-style"]);
});

test("a transition only on the pseudo-class is flagged, one on the base isn't", () => {
  assert.equal(only(uss(".a:hover { scale: 1.1 1.1; transition-duration: 0.1s; }"), "transition-only-in-state").length, 1);
  assert.deepEqual(uss(".a { transition-duration: 0.1s; }\n.a:hover { scale: 1.1 1.1; transition-duration: 0.2s; }"), []);
  assert.deepEqual(uss(".a { transition: scale 0.1s; }\n.a:hover { scale: 1.1 1.1; }"), []);
});

test("layout properties are flagged only when the transition covers a real change", () => {
  const rule = "animates-layout";
  assert.equal(only(uss(".a { transition-duration: 1s; font-size: 30px; }\n.a:hover { font-size: 24px; }"), rule).length, 1);
  assert.deepEqual(only(uss(".a { transition-duration: 1s; font-size: 30px; }\n.a:hover { font-size: 30px; }"), rule), []);
  assert.deepEqual(only(uss(".a { transition-property: scale; transition-duration: 1s; }\n.a:hover { width: 4px; }"), rule), []);
  assert.deepEqual(only(uss(".a { transition-duration: 0s; }\n.a:hover { width: 4px; }"), rule), []);
});

test("sibling margins are found through templates and only along the container's direction", () => {
  const found = only(scanUxml(fixture("Moves.uxml"), "Moves.uxml", context("6000.7")), "sibling-margins");
  assert.deepEqual(found.map((f) => [f.text, f.line]), [["Column", 4]]);
});

test("UXML styles are checked per version, and gap advice waits for a version with gap", () => {
  const found = scanUxml(fixture("Moves.uxml"), "Moves.uxml", context("6000.3"));
  assert.deepEqual(found.map((f) => [f.rule, f.line]), [["unsupported-style", 20]]);
});

test("only loops that step a UI value are tweens", () => {
  const found = scanCSharp(fixture("hp-bar.cs.txt"), "HpBar.cs");
  assert.deepEqual(found.map((f) => [f.rule, f.line]), [["scripted-tween", 11]]);
  assert.deepEqual(scanCSharp("while (x) { a.value -= 1; yield return null; }", "NotUi.cs"), []);
});

test("every rule points at a guide that exists, and every guide is in the index", () => {
  const index = readText(join(SKILL, "SKILL.md"));
  const guides = readdirSync(join(SKILL, "guides"));
  for (const [id, { guide }] of Object.entries(RULES)) assert.ok(guide === null || guides.includes(`${guide}.md`), `${id} points at a missing guide`);
  for (const guide of guides) assert.ok(index.includes(`guides/${guide}`), `${guide} isn't in SKILL.md`);
});

test("the USS and UXML in every guide pass their own scan", () => {
  for (const guide of readdirSync(join(SKILL, "guides"))) {
    const text = readText(join(SKILL, "guides", guide));
    const snippets = [...text.matchAll(/```(css|xml)\n([\s\S]*?)```/g)];
    assert.ok(snippets.length, `${guide} has no snippet to check`);
    const version = text.match(/^checked: (.+)$/m)[1];
    for (const [, language, code] of snippets) {
      const found = language === "css" ? scanUss(code, guide, context(version)) : scanUxml(code, guide, context(version));
      assert.deepEqual(found, [], `${guide} has a snippet that fails the scan`);
    }
  }
});

test("the command explains a mistake and exits with 2", () => {
  const run = (...args) => {
    try { return { code: 0, body: JSON.parse(execFileSync(process.execPath, [join(SKILL, "uitk.mjs"), ...args], { encoding: "utf8" })) }; }
    catch (e) { return { code: e.status, body: JSON.parse(e.stdout) }; }
  };
  assert.equal(run("support", "gap", "--target", "6000.7").body.results[0].available, true);
  assert.match(run("support", "gap", "--target", "6000.9").body.warning, /stops at/);
  const wrong = run("lint");
  assert.equal(wrong.code, 2);
  assert.match(wrong.body.hint, /help/);
});
