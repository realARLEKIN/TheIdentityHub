import { test } from "node:test";
import assert from "node:assert/strict";
import { notificationFacts, plainText, workflowEmails } from "./notificationFacts";

test("a message loses its markup, never its words or its variables", () => {
  assert.equal(plainText("<style>p{}</style><!-- old -->#set($a = $b.get('(x)'))<p>Bonjour&nbsp;$name,</p>\n<p>D&eacute;part le <b>${endDate}</b>.<br>Voir <a href=\"${url}\">la fiche</a></p><ul><li>un</li><li>a &lt; b</li></ul>"), "Bonjour $name,\nDépart le ${endDate}.\nVoir la fiche (${url})\n\n- un\n- a < b");
  assert.equal(plainText("Hello $name,\n\n## a note\nBye < now"), "Hello $name,\n\n\nBye < now".replace("\n\n\n", "\n\n"));
  assert.equal(plainText('<a href="https://acme.com">https://acme.com</a>'), "https://acme.com");
});

test("a secret typed in a message is hidden, the sentence around it stays", () => {
  assert.equal(plainText("<p>Your password: <b>Hunter2</b> to change</p>"), "Your password: @hidden to change");
  assert.equal(plainText("Le mot de passe provisoire est Bienvenue2026! merci"), "Le mot de passe provisoire est @hidden merci");
  assert.equal(plainText("Open https://x.io/a?user=1&token=abc12 now"), "Open https://x.io/a?user=1&token=@hidden now");
  for (const kept of ["Password: ${password}", "Password: {{$.x.password}}", "The first password is given by the service desk.", "basic information about access", "https://x.io?token=${token}"]) assert.equal(plainText(kept), kept);
});

const email = (attributes: Record<string, unknown>, extra = {}) => ({ actionId: "sp:send-email", attributes, ...extra });
test("emails of a workflow: who receives them is followed back to the person, never guessed", () => {
  const steps = {
    "Get Identity": { actionId: "sp:get-identity", attributes: { "id.$": "$.trigger.identity.id" }, nextStep: "Get Identity 1" },
    "Get Identity 1": { actionId: "sp:get-identity", attributes: { "id.$": "$.getIdentity.managerRef.id" }, nextStep: "Mail" },
    Mail: email({ "recipientEmailList.$": "$.getIdentity1.attributes.email", subject: "Hi", body: "${who} {{$.getIdentity.attributes.displayName}}", context: { "who.$": "$.getIdentity1.attributes.displayName", x: "typed" }, "replyTo.$": "", from: null, extra: "x" }, { nextStep: "Check" }),
    Check: { actionId: "sp:compare-strings", choiceList: [{ nextStep: "Mail 2" }], defaultStep: "Mail 3" },
    "Mail 2": email({ recipientEmailList: ["it@acme.com", "hr@acme.com"], "body.$": "$.form.text" }),
    "Mail 3": email({ "recipientEmailList.$": "$.form.formData.to" }),
  };
  const [a, b, c] = workflowEmails({ id: "w1", definition: { start: "Get Identity", steps } }, 3);
  assert.deepEqual([a.id, a.workflow, a.gated, a.to, a.unread], ["isc:workflow:w1:Mail", 3, false, [{ kind: "manager", value: "$.trigger.identity.managerRef" }], ["extra"]]);
  assert.deepEqual(a.variables, [
    { name: "who", path: "$.getIdentity1.attributes.displayName", means: "$.trigger.identity.managerRef.displayName" },
    { name: "$.getIdentity.attributes.displayName", path: "$.getIdentity.attributes.displayName", means: "$.trigger.identity.displayName" },
  ]);
  assert.deepEqual([b.gated, b.to.map((r) => r.value), b.message.body], [true, ["it@acme.com", "hr@acme.com"], "{{$.form.text}}"]);
  assert.deepEqual(c.to, [{ kind: "path", value: "$.form.formData.to" }]);
});

const row = (key: string, over = {}) => ({ key, name: key.toUpperCase(), medium: "EMAIL", locale: "en", subject: "S", body: "B", description: `About ${key}`, ...over });
test("templates: only what differs from SailPoint's is described, the rest is named", () => {
  const reads = {
    defaults: [row("a"), row("b"), row("c"), row("d"), row("d", { locale: "fr", name: "" })],
    templates: [row("a", { body: "Mine" }), row("b"), row("d", { medium: "TEAMS", teamsTemplate: { title: "T", text: "Hey", messageJson: "{}" } })],
    preferences: [{ key: "a", mediums: ["EMAIL"] }, { key: "c", mediums: [], bccList: [{ type: "MANAGER_OF" }] }],
    brandings: [{ name: "other", emailFromAddress: "x@y" }, { name: "default", emailFromAddress: "id@acme.com" }],
  };
  const facts = notificationFacts([], reads);
  assert.deepEqual(facts.templates.map((t) => [t.key, t.mediums, t.messages.length]), [["a", ["EMAIL"], 1], ["c", [], 0], ["d", null, 1]]);
  assert.deepEqual(facts.templates[2].messages[0], { medium: "TEAMS", locale: "en", subject: "T", body: "Hey", cards: true });
  assert.deepEqual([facts.standard, facts.sender, facts.templates[1].bcc], [[{ key: "b", name: "B" }], "id@acme.com", [{ kind: "managerOf", value: "" }]]);
  // Sans les modèles de SailPoint, rien ne prouve qu'un texte est resté le sien.
  assert.equal(notificationFacts([], { ...reads, defaults: null }).standard, null);
});
