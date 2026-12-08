import { test } from "node:test";
import assert from "node:assert/strict";
import { parseValues, resolveTokens, tokenize, translate, validateValues } from "./envValues";
import { diffObjects } from "./engine";

const dev = { apiHost: "api-dev.domain.com", suffix: "-DEV" };
const prod = { apiHost: "api.domain.com", suffix: "-PRD" };

test("env values: the same configuration on DEV and PROD compares equal once tokenized", () => {
  const a = { name: "HR app-DEV", connection: { url: "https://api-dev.domain.com/v1/users", timeout: 30 }, hosts: ["api-dev.domain.com"] };
  const b = { name: "HR app-PRD", connection: { url: "https://api.domain.com/v1/users", timeout: 30 }, hosts: ["api.domain.com"] };
  const opts = { ignoreFormatting: true, ignoreListOrder: false };
  assert.equal(diffObjects(a, b, opts, "name").length, 3);
  const ta = tokenize(a, dev);
  assert.deepEqual(ta, { name: "HR app{{suffix}}", connection: { url: "https://{{apiHost}}/v1/users", timeout: 30 }, hosts: ["{{apiHost}}"] });
  assert.deepEqual(diffObjects(ta, tokenize(b, prod), opts, "name"), []);
  // Rien à remplacer : la même référence revient (aucune copie inutile).
  const untouched = { x: "nothing here" };
  assert.equal(tokenize(untouched, dev), untouched);
});

test("env values: copied values are translated to the target's, longest first, in one pass", () => {
  assert.deepEqual(translate({ url: "https://api-dev.domain.com/x", n: 1 }, dev, prod), { url: "https://api.domain.com/x", n: 1 });
  // Une valeur contenue dans une autre ne la coupe pas, et une valeur traduite n'est pas retraduite.
  const from = { host: "dev.domain.com", domain: "domain.com" };
  const to = { host: "domain.com", domain: "dev.domain.com" };
  assert.equal(translate("a.dev.domain.com b.domain.com", from, to), "a.domain.com b.dev.domain.com");
  // Un nom sans valeur sur la cible : la valeur de la source reste.
  assert.equal(translate("api-dev.domain.com", dev, {}), "api-dev.domain.com");
});

test("env values: tokens in write extras take the target's value, missing ones are reported", () => {
  assert.deepEqual(resolveTokens({ username: "{{saviyntUser}}", n: 2 }, { saviyntUser: "svc_admin" }), { value: { username: "svc_admin", n: 2 }, missing: [] });
  assert.deepEqual(resolveTokens({ username: "{{saviyntUser}}" }, {}).missing, ["saviyntUser"]);
});

test("env values: validation and tolerant parsing", () => {
  assert.equal(validateValues(dev), null);
  assert.match(validateValues({ x: "ab" }) ?? "", /at least 3/);
  assert.match(validateValues({ "1bad": "value" }) ?? "", /Invalid name/);
  assert.match(validateValues({ a: "same", b: "same" }) ?? "", /same value/);
  assert.deepEqual(parseValues('{"ok":"value","bad name":"x","n":3}'), { ok: "value" });
  assert.deepEqual(parseValues("not json"), {});
});
