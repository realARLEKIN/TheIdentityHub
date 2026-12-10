import { test } from "node:test";
import assert from "node:assert/strict";
import { apiLevelError, bodyMessage, describeFailure, truncatedTotal, platformReason } from "./failure";

test("bodyMessage reads each platform's error shape", () => {
  assert.equal(bodyMessage({ msg: "Invalid connection name", errorCode: "1" }), "Invalid connection name");
  assert.equal(bodyMessage({ detailCode: "400.1", messages: [{ text: "Bad filter" }, { text: "see docs" }] }), "Bad filter · see docs");
  assert.equal(bodyMessage({ error: "invalid_grant", error_description: "Bad credentials" }), "Bad credentials");
  assert.equal(bodyMessage("  Method   Not Allowed "), "Method Not Allowed");
  assert.equal(bodyMessage({ ok: true }), null);
  assert.equal(bodyMessage(null), null);
  assert.ok((bodyMessage("x".repeat(500)) ?? "").length <= 240);
});

test("apiLevelError: Saviynt business errors returned with HTTP 200", () => {
  assert.equal(apiLevelError({ errorCode: "0", msg: "Success" }), null);
  assert.equal(apiLevelError({ errorcode: 0 }), null);
  assert.equal(apiLevelError({ errorCode: "1", msg: "Security system not found" }), "Security system not found");
  assert.equal(apiLevelError({ errorCode: "1" }), "errorCode 1");
  assert.equal(apiLevelError([{ errorCode: "1" }]), null);
  assert.equal(apiLevelError({ items: [] }), null);
});

test("describeFailure gives a status and the platform's reason", () => {
  assert.deepEqual(describeFailure({ status: "http_error", httpStatus: 405, rawBody: { message: "Request method 'POST' not supported" } }), { status: "HTTP 405", detail: "Request method 'POST' not supported" });
  assert.deepEqual(describeFailure({ status: "unreachable", rawBody: null }), { status: "no response", detail: "" });
  assert.deepEqual(describeFailure({ status: "ok", httpStatus: 200, rawBody: { errorCode: "1", msg: "Invalid" } }), { status: "HTTP 200", detail: "Invalid" });
  assert.deepEqual(describeFailure({ status: "error", rawBody: null, message: { key: "apiCatalog.message.authFailed", params: { message: "401 on /ECM/api/login" } } }), { status: "error", detail: "401 on /ECM/api/login" });
});

test("truncatedTotal flags a first page only", () => {
  assert.equal(truncatedTotal({ totalCount: 1200, displayCount: 1000 }, 1000), 1200);
  assert.equal(truncatedTotal({ totalCount: 3 }, 3), null);
  assert.equal(truncatedTotal({}, 3), null);
  // Règles Saviynt : { data, page: { limit, count, total } }
  assert.equal(truncatedTotal({ data: [], page: { limit: 100, count: 100, total: 204 } }, 100), 204);
  assert.equal(truncatedTotal({ data: [], page: { limit: 1000, count: 84, total: 84 } }, 84), null);
});

test("platformReason: ISC message with its trackingId, null without a readable body", () => {
  const body = { detailCode: "500.0 Internal Fault", trackingId: "abc123", messages: [{ locale: "en-US", text: "An internal fault occurred." }] };
  assert.equal(platformReason(body), "An internal fault occurred. (trackingId abc123)");
  assert.equal(platformReason({ msg: "Invalid source" }), "Invalid source");
  assert.equal(platformReason(null), null);
});
