import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeRuleSource, stripComments } from "./ruleSource";

describe("stripComments", () => {
  it("removes line and block comments but keeps strings intact", () => {
    const src = 'String u = "http://acme.com"; // identity.getAttribute("x")\n/* link.getAttribute("y") */ return u;';
    const out = stripComments(src);
    assert.ok(out.includes('"http://acme.com"'));
    assert.ok(!out.includes('getAttribute("x")'));
    assert.ok(!out.includes('getAttribute("y")'));
    assert.equal(out.split("\n").length, 2, "line count preserved");
  });
});

describe("analyzeRuleSource", () => {
  it("IdentityAttribute rule: account attributes through link, return values", () => {
    const r = analyzeRuleSource(`
      import java.text.SimpleDateFormat;
      SimpleDateFormat fmt = new SimpleDateFormat("MM/dd/yyyy");
      String hire = link.getAttribute("HIRE_DATE");
      String term = link.getAttribute("TERMINATION_DATE");
      if (term != null && fmt.parse(term).before(new Date())) return "inactive";
      if (hire != null && fmt.parse(hire).after(new Date())) return "prehire";
      return "active";`);
    assert.deepEqual(r.inputs.map((i) => `${i.kind}:${i.attribute}`), ["account:HIRE_DATE", "account:TERMINATION_DATE"]);
    assert.deepEqual(r.returnedValues, ["inactive", "prehire", "active"]);
    assert.deepEqual(r.dynamicCalls, []);
  });

  it("AttributeGenerator rule: identity attributes, nested parentheses", () => {
    const r = analyzeRuleSource(`
      String first = identity.getStringAttribute("firstname");
      String last = identity.getAttribute(("lastname"));
      String base = (first.substring(0, 1) + last).toLowerCase();
      while (!idn.isUniqueLDAPValue(application.getId(), "sAMAccountName", base)) { base = base + "1"; }
      return base;`);
    assert.deepEqual(r.inputs.map((i) => `${i.kind}:${i.attribute}`), ["identity:firstname"]);
    assert.equal(r.dynamicCalls.length, 1, "getAttribute((\"lastname\")) is not a plain literal: reported, not guessed");
  });

  it("idn.getAccountAttribute reads another source", () => {
    const src = 'Object m = idn.getAccountAttribute("Active Directory", identity.getName(), "mail");';
    const r = analyzeRuleSource(src);
    assert.equal(r.inputs.length, 1);
    const i = r.inputs[0];
    assert.equal(i.kind, "account");
    assert.equal(i.attribute, "mail");
    assert.equal(i.kind === "account" && i.source, "Active Directory");
    assert.equal(src.slice(...i.span), 'idn.getAccountAttribute("Active Directory", identity.getName(), "mail")', "span points at the call in the original source");
  });

  it("resolves constants and flags computed attribute names", () => {
    const r = analyzeRuleSource(`
      final String ATTR = "department";
      String dyn = "x" + suffix;
      Object a = identity.getAttribute(ATTR);
      Object b = identity.getAttribute(dyn);
      Object c = identity.getAttribute(names.get(0));`);
    assert.deepEqual(r.inputs.map((i) => i.attribute), ["department"]);
    assert.equal(r.dynamicCalls.length, 2);
  });

  it("spans stay right after a comment", () => {
    const src = '// note: identity.getAttribute("old")\nString e = identity.getAttribute("email");';
    const r = analyzeRuleSource(src);
    assert.equal(src.slice(...r.inputs[0].span), 'identity.getAttribute("email")');
  });

  it("ignores commented-out reads and duplicates", () => {
    const r = analyzeRuleSource(`
      // String old = identity.getAttribute("legacyId");
      Object x = identity.getAttribute("email");
      Object y = identity.getAttribute("email");`);
    assert.deepEqual(r.inputs.map((i) => i.attribute), ["email"]);
  });

  it("handles empty or missing source", () => {
    assert.deepEqual(analyzeRuleSource(null), { inputs: [], dynamicCalls: [], returnedValues: [] });
  });
});
