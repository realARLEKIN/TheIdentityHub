import { test } from "node:test";
import assert from "node:assert/strict";
import { dateMath, dateMathOutput, formatPattern, parsePattern, readDate, sameInstant, writeDate } from "./transformDates";
import { evaluateTransform, type EvalContext } from "./identityData";

const NOW = Date.UTC(2026, 11, 11, 14, 37, 12, 500); // 11/12/2026 14:37:12.500 UTC

test("dateFormat : exemples de la documentation SailPoint", () => {
  // EPOCH_TIME_JAVA → ISO8601 (doc : 1974-08-02T02:30:32.190-00)
  const iso = writeDate(readDate("144642632190", "EPOCH_TIME_JAVA")!, "ISO8601")!;
  assert.equal(iso, "1974-08-02T02:30:32.190Z");
  assert.ok(sameInstant(iso, "1974-08-02T02:30:32.190-00"));
  assert.ok(sameInstant(iso, "1974-08-02T02:30:32.190+0000"));
  // M/d/yyyy → yyyy-MM-dd (doc : 4/1/1975 → 1975-04-01)
  assert.equal(writeDate(readDate("4/1/1975", "M/d/yyyy")!, "yyyy-MM-dd"), "1975-04-01");
});

test("dateFormat : formats nommés et motifs", () => {
  const ms = Date.UTC(2020, 0, 1, 12, 0, 0);
  assert.equal(readDate("20200101120000.0Z", "LDAP"), ms);
  assert.equal(readDate("20200101140000.0+0200", "LDAP"), ms);
  assert.equal(writeDate(ms, "PEOPLE_SOFT"), "01/01/2020");
  assert.equal(readDate(writeDate(ms, "EPOCH_TIME_WIN32")!, "EPOCH_TIME_WIN32"), ms);
  assert.equal(readDate("2020-01-01", "ISO8601"), Date.UTC(2020, 0, 1));
  assert.equal(formatPattern(ms, "dd MMM yyyy hh:mm a, EEEE"), "01 Jan 2020 12:00 PM, Wednesday");
  assert.equal(parsePattern("15-March-99", "dd-MMMM-yy", NOW), Date.UTC(1999, 2, 15));
  assert.equal(parsePattern("15/03/26", "dd/MM/yy", NOW), Date.UTC(2026, 2, 15));
  assert.equal(parsePattern("20200101", "yyyyMMdd"), Date.UTC(2020, 0, 1), "champs collés : largeur du motif");
  assert.equal(parsePattern("2020-01-01 extra", "yyyy-MM-dd"), Date.UTC(2020, 0, 1), "texte après la date ignoré, comme Java");
  assert.equal(parsePattern("01/2020", "yyyy-MM-dd"), null);
  assert.equal(formatPattern(ms, "ww"), null, "lettre non reprise : non recalculable");
});

test("dateMath : opérations, arrondis et fin de mois", () => {
  assert.equal(dateMathOutput(dateMath("now-5d/d", null, false, NOW)!), "2026-12-06T00:00");
  assert.equal(dateMathOutput(dateMath("now/h", null, true, NOW)!), "2026-12-11T15:00");
  assert.equal(dateMathOutput(dateMath("+1M", Date.UTC(2026, 0, 31, 9, 5), false)!), "2026-02-28T09:05");
  assert.equal(dateMathOutput(dateMath("+12h/s", Date.UTC(2026, 0, 1, 0, 0, 0, 400), true)!), "2026-01-01T12:00");
  assert.equal(dateMath("now/w", null, false, NOW), null, "arrondi à la semaine refusé par ISC");
  assert.equal(dateMath("now+1x", null, false, NOW), null);
});

const ctx = (over: Partial<EvalContext> = {}): EvalContext => ({
  accounts: new Map([["hr", { HIRE: "03/15/2019", TERM: "2027-01-31T00:00:00Z", TERM_PAST: "2026-01-31" }]]),
  sourceIdByName: new Map([["HR", "hr"]]),
  identity: {},
  transforms: new Map(),
  now: NOW,
  ...over,
});
const acct = (n: string) => ({ type: "accountAttribute", attributes: { sourceName: "HR", attributeName: n } });

test("evaluateTransform : chaîne de dates (dateFormat → dateMath → dateCompare)", () => {
  const hireIso = { type: "dateFormat", attributes: { input: acct("HIRE"), inputFormat: "MM/dd/yyyy", outputFormat: "ISO8601" } };
  assert.deepEqual(evaluateTransform(hireIso, ctx()), { ok: true, value: "2019-03-15T00:00:00.000Z" });
  assert.deepEqual(evaluateTransform({ type: "dateMath", attributes: { input: hireIso, expression: "+90d" } }, ctx()), { ok: true, value: "2019-06-13T00:00" });
  const lcs = (term: string) => ({ type: "dateCompare", attributes: { firstDate: acct(term), secondDate: "now", operator: "gt", positiveCondition: "active", negativeCondition: "terminated" } });
  assert.deepEqual(evaluateTransform(lcs("TERM"), ctx()), { ok: true, value: "active" });
  assert.deepEqual(evaluateTransform(lcs("TERM_PAST"), ctx()), { ok: true, value: "terminated" });
  // Date illisible : non recalculée, avec la valeur et le format en cause.
  const bad = evaluateTransform({ type: "dateFormat", attributes: { input: "15.03.2019", inputFormat: "MM/dd/yyyy" } }, ctx());
  assert.deepEqual(bad, { ok: false, reason: { code: "dateParse", params: { value: "15.03.2019", format: "MM/dd/yyyy" } } });
});

test("evaluateTransform : base64 et valeurs aléatoires", () => {
  assert.deepEqual(evaluateTransform({ type: "base64Encode", attributes: { input: "Élodie" } }, ctx()), { ok: true, value: "w4lsb2RpZQ==" });
  assert.deepEqual(evaluateTransform({ type: "base64Decode", attributes: { input: "w4lsb2RpZQ==" } }, ctx()), { ok: true, value: "Élodie" });
  assert.equal((evaluateTransform({ type: "uuid", attributes: {} }, ctx()) as { reason: { code: string } }).reason.code, "random");
});
