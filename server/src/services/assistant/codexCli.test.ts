import { test } from "node:test";
import assert from "node:assert/strict";
import { argumentsCodex, classerErreurCodex, lireEvenementCodex, lireStatutLogin } from "./codexCli.service";

const run = (events: Record<string, unknown>[]) => {
  const etat = { texte: "", parItem: new Map<string, string>() };
  const deltas: string[] = [];
  const tools: string[] = [];
  const erreurs: string[] = [];
  for (const e of events) {
    const r = lireEvenementCodex(e, etat, { onDelta: (d) => deltas.push(d), onTool: (t) => tools.push(t.detail) });
    if (r.erreur) erreurs.push(r.erreur);
  }
  return { texte: etat.texte, deltas, tools, erreurs };
};

test("Codex is locked down to a language model: no shell, no tools, no user config, own instructions", () => {
  const a = argumentsCodex({ fichierSysteme: "/app/assistant/sys.md", dossierTravail: "/app/assistant/codex-workdir", modele: "", web: false });
  const joined = a.join(" ");
  for (const f of ["exec", "--json", "--ephemeral", "--ignore-user-config", "--skip-git-repo-check"]) assert.ok(a.includes(f), f);
  assert.equal(a[a.indexOf("--sandbox") + 1], "read-only");
  assert.equal(a[a.indexOf("-C") + 1], "/app/assistant/codex-workdir");
  for (const kv of ["features.shell_tool=false", "features.unified_exec=false", "features.view_image=false", "features.image_generation=false", "features.multi_agent=false", "features.memories=false", "tools.update_plan.enabled=false", "project_doc_max_bytes=0", 'web_search="disabled"', 'model_instructions_file="/app/assistant/sys.md"']) assert.ok(joined.includes(kv), kv);
  assert.equal(a.at(-1), "-");
  assert.ok(!a.includes("-m"));
  const w = argumentsCodex({ fichierSysteme: "s", dossierTravail: "d", modele: "gpt-x", web: true });
  assert.ok(w.join(" ").includes('web_search="live"'));
  assert.equal(w[w.indexOf("-m") + 1], "gpt-x");
  assert.ok(!joined.includes("danger"));
});

test("current JSONL: agent message items, cumulative updates, web search, separate messages", () => {
  const r = run([
    { type: "thread.started", thread_id: "t1" },
    { type: "turn.started" },
    { type: "item.started", item: { id: "w1", type: "web_search", query: "ISC transforms API" } },
    { type: "item.completed", item: { id: "w1", type: "web_search", query: "ISC transforms API" } },
    { type: "item.updated", item: { id: "m1", type: "agent_message", text: "Bon" } },
    { type: "item.updated", item: { id: "m1", type: "agent_message", text: "Bonjour" } },
    { type: "item.completed", item: { id: "m1", type: "agent_message", text: "Bonjour é." } },
    { type: "item.completed", item: { id: "m2", type: "agent_message", text: "Suite." } },
    { type: "turn.completed", usage: { input_tokens: 10 } },
  ]);
  assert.equal(r.texte, "Bonjour é.\n\nSuite.");
  assert.deepEqual(r.deltas, ["Bon", "jour", " é.", "\n\n", "Suite."]);
  assert.deepEqual(r.tools, ["ISC transforms API"]);
  assert.deepEqual(r.erreurs, []);
});

test("legacy JSONL (msg): deltas then the full message are not duplicated", () => {
  const r = run([
    { id: "0", msg: { type: "task_started" } },
    { id: "0", msg: { type: "web_search_begin", query: "Saviynt API" } },
    { id: "0", msg: { type: "agent_message_delta", delta: "Hel" } },
    { id: "0", msg: { type: "agent_message_delta", delta: "lo" } },
    { id: "0", msg: { type: "agent_message", message: "Hello!" } },
  ]);
  assert.equal(r.texte, "Hello!");
  assert.deepEqual(r.tools, ["Saviynt API"]);
  assert.equal(run([{ id: "0", msg: { type: "agent_message", message: "Whole answer" } }]).texte, "Whole answer");
});

test("errors are reported and classified", () => {
  assert.deepEqual(run([{ type: "turn.failed", error: { message: "You've hit your usage limit." } }]).erreurs, ["You've hit your usage limit."]);
  assert.deepEqual(run([{ type: "error", message: "stream disconnected" }]).erreurs, ["stream disconnected"]);
  assert.deepEqual(run([{ id: "0", msg: { type: "error", message: "boom" } }]).erreurs, ["boom"]);
  assert.equal(classerErreurCodex("You've hit your usage limit. Upgrade to Pro"), "rate_limited");
  assert.equal(classerErreurCodex("Not logged in. Run codex login"), "not_logged_in");
  assert.equal(classerErreurCodex("unexpected status 401 Unauthorized"), "not_logged_in");
  assert.equal(classerErreurCodex("model not supported"), "failed");
});

test("codex login status", () => {
  assert.deepEqual(lireStatutLogin("Logged in using ChatGPT\n"), { connecte: true, methode: "chatgpt" });
  assert.deepEqual(lireStatutLogin("Logged in using an API key - sk-proj-***\n"), { connecte: true, methode: "api_key" });
  assert.deepEqual(lireStatutLogin("Not logged in\n"), { connecte: false, methode: null });
});
