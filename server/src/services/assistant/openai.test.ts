import { test } from "node:test";
import assert from "node:assert/strict";
import { authHeaders, baseUrl, OpenAIError, requestBody, statutOpenAI, streamOpenAI } from "./openai.service";

const sse = (events: (Record<string, unknown> | string)[], chunk = 7) => {
  const text = events.map((e) => (typeof e === "string" ? `data: ${e}\n\n` : `event: ${e.type ?? "x"}\ndata: ${JSON.stringify(e)}\n\n`)).join("");
  const bytes = new TextEncoder().encode(text);
  // Découpé en petits morceaux : les événements doivent se recoller d'un morceau à l'autre.
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += chunk) c.enqueue(bytes.slice(i, i + chunk));
      c.close();
    },
  });
};
const fakeFetch = (status: number, body: ReadableStream<Uint8Array> | string, seen?: { url?: string; init?: RequestInit }) =>
  (async (url: string | URL, init?: RequestInit) => {
    if (seen) Object.assign(seen, { url: String(url), init });
    return new Response(body, { status, headers: { "Content-Type": typeof body === "string" ? "application/json" : "text/event-stream" } });
  }) as typeof fetch;
const base = { url: "", cle: "sk-test", modele: "gpt-test", systemPrompt: "SYS", tours: [{ role: "user" as const, contenu: "Hello" }] };

test("Responses API: streams text deltas and reports web searches once", async () => {
  const seen: { url?: string; init?: RequestInit } = {};
  const deltas: string[] = [];
  const tools: string[] = [];
  const out = await streamOpenAI({
    ...base,
    api: "responses",
    web: { domains: ["developer.sailpoint.com"] },
    onDelta: (d) => deltas.push(d),
    onTool: (t) => tools.push(`${t.name}:${t.detail}`),
    fetchImpl: fakeFetch(
      200,
      sse([
        { type: "response.created" },
        { type: "response.output_item.added", item: { id: "ws1", type: "web_search_call", action: { type: "search", query: "ISC transforms" } } },
        { type: "response.output_item.done", item: { id: "ws1", type: "web_search_call", action: { type: "search", query: "ISC transforms" } } },
        { type: "response.output_text.delta", delta: "Bon" },
        { type: "response.output_text.delta", delta: "jour é" },
        { type: "response.completed" },
      ]),
      seen
    ),
  });
  assert.equal(out, "Bonjour é");
  assert.deepEqual(deltas, ["Bon", "jour é"]);
  assert.deepEqual(tools, ["WebSearch:ISC transforms"]);
  assert.equal(seen.url, "https://api.openai.com/v1/responses");
  const body = JSON.parse(String(seen.init?.body));
  assert.equal(body.instructions, "SYS");
  assert.equal(body.store, false);
  assert.deepEqual(body.tools, [{ type: "web_search", filters: { allowed_domains: ["developer.sailpoint.com"] } }]);
  assert.equal((seen.init?.headers as Record<string, string>).Authorization, "Bearer sk-test");
});

test("Chat Completions: system message, deltas until [DONE]", async () => {
  const seen: { url?: string; init?: RequestInit } = {};
  const out = await streamOpenAI({
    ...base,
    url: "https://gateway.example.com/v1/",
    api: "chat",
    onDelta: () => {},
    fetchImpl: fakeFetch(200, sse([{ choices: [{ delta: { role: "assistant" } }] }, { choices: [{ delta: { content: "Hi" } }] }, { choices: [{ delta: { content: " there" } }] }, "[DONE]"]), seen),
  });
  assert.equal(out, "Hi there");
  assert.equal(seen.url, "https://gateway.example.com/v1/chat/completions");
  const body = JSON.parse(String(seen.init?.body));
  assert.deepEqual(body.messages[0], { role: "system", content: "SYS" });
  assert.equal(body.tools, undefined);
});

test("errors map to the assistant's codes, with the API's message", async () => {
  const run = (status: number, body: string) => streamOpenAI({ ...base, api: "responses", onDelta: () => {}, fetchImpl: fakeFetch(status, body) });
  await assert.rejects(run(401, JSON.stringify({ error: { message: "Incorrect API key provided", code: "invalid_api_key" } })), (e: unknown) => e instanceof OpenAIError && e.code === "not_logged_in" && /Incorrect API key/.test(e.message));
  await assert.rejects(run(429, JSON.stringify({ error: { message: "You exceeded your current quota", code: "insufficient_quota" } })), (e: unknown) => e instanceof OpenAIError && e.code === "rate_limited");
  await assert.rejects(run(404, JSON.stringify({ error: { message: "The model `gpt-x` does not exist" } })), (e: unknown) => e instanceof OpenAIError && e.code === "failed" && /does not exist/.test(e.message));
  await assert.rejects(
    streamOpenAI({ ...base, api: "responses", onDelta: () => {}, fetchImpl: fakeFetch(200, sse([{ type: "response.failed", response: { error: { message: "Server overloaded" } } }])) }),
    (e: unknown) => e instanceof OpenAIError && /overloaded/.test(e.message)
  );
  await assert.rejects(streamOpenAI({ ...base, cle: "", api: "responses", onDelta: () => {} }), (e: unknown) => e instanceof OpenAIError && e.code === "not_logged_in");
});

test("stop button aborts the request", async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  const hanging = (async (_u: string | URL, init?: RequestInit) => {
    if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
    return new Response("");
  }) as typeof fetch;
  await assert.rejects(streamOpenAI({ ...base, api: "responses", onDelta: () => {}, signal: ctrl.signal, fetchImpl: hanging }), (e: unknown) => e instanceof OpenAIError && e.code === "aborted");
});

test("helpers: base URL, Azure header, request body without web, status", async () => {
  assert.equal(baseUrl(""), "https://api.openai.com/v1");
  assert.equal(baseUrl(" https://x.example/v1/ "), "https://x.example/v1");
  assert.equal(authHeaders("https://myres.openai.azure.com/openai/v1", "k")["api-key"], "k");
  assert.equal(authHeaders("", "k")["api-key"], undefined);
  assert.equal(requestBody({ api: "responses", modele: "m", systemPrompt: "s", tours: [], web: null }).tools, undefined);
  const ok = await statutOpenAI("", "sk", fakeFetch(200, JSON.stringify({ data: [{ id: "gpt-b" }, { id: "gpt-a" }] })));
  assert.deepEqual([ok.connecte, ok.modeles], [true, ["gpt-a", "gpt-b"]]);
  const bad = await statutOpenAI("", "sk", fakeFetch(401, JSON.stringify({ error: { message: "Incorrect API key" } })));
  assert.deepEqual([bad.connecte, bad.code, bad.erreur], [false, "not_logged_in", "Incorrect API key"]);
  assert.equal((await statutOpenAI("", "")).code, "not_logged_in");
});
