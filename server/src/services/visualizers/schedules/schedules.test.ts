import { test } from "node:test";
import assert from "node:assert/strict";
import { fromIscSchedule, fromWorkflow, matchesDay, parseCron, RuleError, summarize } from "./rule";
import { instantToWall, normalizeZone, wallToInstant } from "./zone";
import { mondayOf, planWeek, starts, type ScheduleItem } from "./plan";

const item = (over: Partial<ScheduleItem> & Pick<ScheduleItem, "id" | "source">): ScheduleItem => ({
  name: over.id,
  category: "cat",
  target: "t",
  targetKey: null,
  status: "active",
  timeZone: "UTC",
  timeZoneSource: "utc",
  durationMin: 10,
  durationSource: "estimate",
  origin: "test",
  raw: {},
  ...over,
});

test("Quartz cron: hours list, '?' and days of week 1 = Sunday", () => {
  const r = parseCron("0 0 5,13,21 * * ?");
  assert.deepEqual(r.hours, [5, 13, 21]);
  assert.deepEqual(r.minutes, [0]);
  const sat = parseCron("0 01 02 ? * SAT *");
  assert.ok(matchesDay(sat, 2026, 12, 12)); // samedi
  assert.ok(!matchesDay(sat, 2026, 12, 11));
  const quartzSun = parseCron("0 0 1 ? * 1");
  assert.ok(matchesDay(quartzSun, 2026, 12, 13)); // dimanche
});

test("Unix cron: 5 fields, 0 and 7 = Sunday, macros, steps", () => {
  const r = parseCron("*/15 7-19 * * 1-5");
  assert.equal(r.minutes.length, 4);
  assert.deepEqual(r.hours[0], 7);
  assert.ok(matchesDay(r, 2026, 12, 7) && !matchesDay(r, 2026, 12, 13));
  assert.ok(matchesDay(parseCron("0 0 * * 7"), 2026, 12, 13));
  assert.deepEqual(parseCron("@daily").hours, [0]);
});

test("cron: last day of month and unsupported tokens", () => {
  const last = parseCron("0 0 3 L * ?");
  assert.ok(matchesDay(last, 2026, 2, 28) && !matchesDay(last, 2026, 2, 27));
  assert.throws(() => parseCron("0 0 3 ? * 6#3"), RuleError);
  assert.throws(() => parseCron("0 0 3 15W * ?"), RuleError);
  assert.throws(() => parseCron("bad"), RuleError);
});

test("cron: both day fields restricted means either (Unix rule)", () => {
  const r = parseCron("0 9 1 * MON");
  assert.ok(matchesDay(r, 2026, 12, 1)); // 1er (mardi)
  assert.ok(matchesDay(r, 2026, 12, 7)); // lundi
  assert.ok(!matchesDay(r, 2026, 12, 8));
});

test("ISC schedule: WEEKLY with numbers (1 = Sunday) and names, hours interval", () => {
  const r = fromIscSchedule({ type: "WEEKLY", days: { type: "LIST", values: ["1"] }, hours: { type: "LIST", values: ["8"], interval: 3 } });
  assert.deepEqual(r.hours, [8, 11, 14, 17, 20, 23]);
  assert.ok(matchesDay(r, 2026, 12, 13) && !matchesDay(r, 2026, 12, 14));
  const names = fromIscSchedule({ type: "WEEKLY", days: { type: "LIST", values: ["MON", "WED"] }, hours: { type: "LIST", values: ["7"] } });
  assert.ok(matchesDay(names, 2026, 12, 7) && matchesDay(names, 2026, 12, 9) && !matchesDay(names, 2026, 12, 8));
});

test("ISC schedule: MONTHLY L / L-1 and ranges, ANNUALLY, CALENDAR, business-hours range", () => {
  const m = fromIscSchedule({ type: "MONTHLY", days: { type: "LIST", values: ["L-1"] }, hours: { type: "LIST", values: ["2"] } });
  assert.ok(matchesDay(m, 2026, 12, 30) && !matchesDay(m, 2026, 12, 31));
  const rng = fromIscSchedule({ type: "MONTHLY", days: { type: "RANGE", values: ["20", "L"] }, hours: { type: "LIST", values: ["2"] } });
  assert.ok(matchesDay(rng, 2026, 2, 28) && matchesDay(rng, 2026, 2, 20) && !matchesDay(rng, 2026, 2, 19));
  const q = fromIscSchedule({ type: "ANNUALLY", months: { type: "LIST", values: ["1"], interval: 3 }, days: { type: "LIST", values: ["1"] }, hours: { type: "LIST", values: ["6"] } });
  assert.deepEqual([...q.months], [1, 4, 7, 10]);
  const y = fromIscSchedule({ type: "ANNUALLY", days: { type: "LIST", values: ["--03-02"] }, hours: { type: "LIST", values: ["6"] } });
  assert.ok(matchesDay(y, 2027, 3, 2) && !matchesDay(y, 2027, 3, 3));
  const cal = fromIscSchedule({ type: "CALENDAR", days: { type: "LIST", values: ["2026-12-10"] }, hours: { type: "LIST", values: ["9"] } });
  assert.ok(matchesDay(cal, 2026, 12, 10) && !matchesDay(cal, 2027, 12, 10));
  const biz = fromIscSchedule({ type: "DAILY", hours: { type: "RANGE", values: ["9", "5"] } });
  assert.deepEqual(biz.hours, [9, 10, 11, 12, 13, 14, 15, 16, 17]);
  assert.throws(() => fromIscSchedule({ type: "HOURLY" }), RuleError);
});

test("workflow trigger: cronString first, otherwise weekly days and times", () => {
  assert.deepEqual(fromWorkflow({ frequency: "cronSchedule", cronString: "45 1 * * *" }).hours, [1]);
  const w = fromWorkflow({ frequency: "weekly", weeklyDays: ["Monday", "Friday"], weeklyTimes: ["1969-12-31T09:30:00.000Z"] });
  assert.deepEqual([w.hours, w.minutes], [[9], [30]]);
  assert.ok(matchesDay(w, 2026, 12, 11) && !matchesDay(w, 2026, 12, 10));
  assert.throws(() => fromWorkflow({ frequency: "monthly" }), RuleError);
});

test("summary for the client", () => {
  assert.deepEqual(summarize(parseCron("0 0/10 * * * ? *")).time, { kind: "everyMinutes", step: 10, fromHour: 0, toHour: 23 });
  assert.deepEqual(summarize(parseCron("0 30 */4 * * ?")).time, { kind: "everyHours", step: 4, minute: 30 });
  assert.deepEqual(summarize(parseCron("0 15 1,7,13,19 * * ?")).time, { kind: "times", times: ["01:15", "07:15", "13:15", "19:15"] });
  assert.deepEqual(summarize(parseCron("0 6 * * 1-5")).days, { kind: "weekdays", values: [1, 2, 3, 4, 5] });
});

test("zones: wall time round trip, DST, aliases", () => {
  const t = wallToInstant(2026, 7, 1, 5, 0, "Europe/Paris");
  assert.equal(new Date(t).toISOString(), "2026-07-01T03:00:00.000Z");
  assert.deepEqual(instantToWall(t, "America/Chicago"), { y: 2026, m: 6, d: 30, h: 22, mi: 0 });
  const w = wallToInstant(2026, 12, 7, 5, 0, "Europe/Paris");
  assert.equal(new Date(w).toISOString(), "2026-12-07T04:00:00.000Z");
  assert.equal(normalizeZone("CST"), "America/Chicago");
  assert.equal(normalizeZone("Nowhere/Land"), null);
});

test("starts are generated in the schedule's zone across a DST change", () => {
  // Nuit du 29 mars 2026 : Paris passe à l'heure d'été ; 02:30 n'existe pas et glisse d'une heure.
  const from = Date.UTC(2026, 2, 28);
  const s = starts(parseCron("0 30 2 * * ?"), "Europe/Paris", from, from + 3 * 86_400_000);
  assert.equal(s.length, 3);
  assert.deepEqual(s.map((t) => new Date(t).toISOString()), ["2026-03-28T01:30:00.000Z", "2026-03-29T01:30:00.000Z", "2026-03-30T00:30:00.000Z"]);
});

test("week plan: display zone, runs past midnight, frequent flag, next start", () => {
  const items = [
    item({ id: "paris", timeZone: "Europe/Paris", source: { kind: "cron", expression: "0 0 5 * * ?" } }),
    item({ id: "late", source: { kind: "cron", expression: "0 30 23 ? * SUN" }, durationMin: 90 }),
    item({ id: "freq", source: { kind: "cron", expression: "0 0/10 * * * ? *" }, durationMin: 2 }),
    item({ id: "bad", source: { kind: "cron", expression: "0 0 3 ? * 6#3" } }),
  ];
  const now = Date.UTC(2026, 11, 9, 12, 0); // mercredi 9 décembre, 12:00 UTC
  const p = planWeek(items, "UTC", "2026-12-09", now);
  assert.equal(p.weekStart, "2026-12-07");
  assert.deepEqual(p.now, { day: 2, minute: 720 });
  const paris = p.items.find((i) => i.id === "paris")!;
  assert.equal(paris.runsCount, 7);
  assert.equal(paris.runs[0].start, 4 * 60); // 05:00 Paris = 04:00 UTC en hiver
  assert.deepEqual(paris.next, { date: "2026-12-10", minute: 240 });
  const late = p.items.find((i) => i.id === "late")!;
  assert.deepEqual(late.runs, [{ day: 6, start: 1410, end: 1440 }]); // la suite tombe hors de la semaine
  assert.ok(p.items.find((i) => i.id === "freq")!.frequent);
  assert.match(p.items.find((i) => i.id === "bad")!.error ?? "", /Unsupported/);
  assert.equal(mondayOf("2026-12-13"), "2026-12-07");
});

test("conflicts: overrun, same target, same category, concurrent; frequent jobs only in high kinds", () => {
  const items = [
    item({ id: "accounts", category: "agg", targetKey: "src1", source: { kind: "cron", expression: "0 0 2 * * ?" }, durationMin: 30 }),
    item({ id: "groups", category: "agg2", targetKey: "src1", source: { kind: "cron", expression: "0 15 2 * * ?" }, durationMin: 10 }),
    item({ id: "other", category: "agg", targetKey: "src2", source: { kind: "cron", expression: "0 20 2 * * ?" }, durationMin: 5 }),
    item({ id: "wf", category: "workflow", source: { kind: "cron", expression: "0 2 * * *" }, durationMin: 5 }),
    item({ id: "slow", category: "x", source: { kind: "cron", expression: "0 0/30 * * * ?" }, durationMin: 45 }),
    item({ id: "paused", status: "paused", category: "agg", targetKey: "src1", source: { kind: "cron", expression: "0 0 2 * * ?" } }),
  ];
  const p = planWeek(items, "UTC", "2026-12-07", Date.UTC(2026, 11, 7));
  const kinds = (k: string) => p.conflicts.filter((c) => c.kind === k).map((c) => c.items.join("+"));
  assert.deepEqual(kinds("overrun"), ["slow"]);
  assert.deepEqual(kinds("sameTarget"), ["accounts+groups"]);
  assert.deepEqual(kinds("sameCategory"), ["accounts+other"]);
  assert.ok(kinds("concurrent").includes("accounts+wf"));
  // « slow » part toutes les 30 min : fréquent, il ne compte que pour overrun.
  assert.ok(!p.conflicts.some((c) => c.kind !== "overrun" && c.items.includes("slow")));
  assert.ok(!p.conflicts.some((c) => c.items.includes("paused")));
  const st = p.conflicts.find((c) => c.kind === "sameTarget")!;
  assert.equal(st.count, 7);
  assert.deepEqual(st.windows[0], { day: 0, start: 135, end: 145 });
  assert.equal(p.items.find((i) => i.id === "groups")!.conflict, "high");
});

test("schedule packs: valid calls, read-only, Saviynt reads the analytics control with body paging", async () => {
  const { SCHEDULE_PACKS, SAVIYNT_JOB_SCHEDULES_SQL, SAVIYNT_ANALYTICS_NAME } = await import("./pack");
  const { assertCapabilityCoverage, assertTemplatesAreSafe } = await import("../../apiCatalog/validation");
  for (const pack of Object.values(SCHEDULE_PACKS)) {
    const keys = pack.map((e) => e.capability.cle);
    assert.equal(new Set(keys).size, keys.length);
    for (const e of pack) {
      assertTemplatesAreSafe(e.request);
      assertCapabilityCoverage(JSON.stringify(e.capability.contract), e.request.extraction, e.capability.cle);
    }
  }
  assert.ok(SCHEDULE_PACKS.isc.every((e) => e.request.method === "GET"));
  const sav = SCHEDULE_PACKS.saviynt[0].request;
  assert.equal(sav.pathTemplate, "/ECM/api/v5/fetchRuntimeControlsDataV2");
  assert.equal(sav.requiresConfirmation, false);
  assert.deepEqual(JSON.parse(sav.bodyTemplate!), { analyticsname: SAVIYNT_ANALYTICS_NAME, attributes: {} });
  assert.equal(sav.extraction.rootPath, "results");
  // Quartz 1.x (Saviynt) : pas de SCHED_NAME.
  assert.doesNotMatch(SAVIYNT_JOB_SCHEDULES_SQL, /SCHED_NAME/);
  for (const alias of ["jobcategory", "jobgroup", "jobname", "triggername", "triggerstate", "cronexpression", "timezone", "avgseconds", "maxseconds"]) assert.match(SAVIYNT_JOB_SCHEDULES_SQL, new RegExp(`AS ${alias}\\b`));
});

test("Saviynt row → schedule item (any field case, state, history duration)", async () => {
  const { saviyntItem } = await import("./items");
  const it = saviyntItem({ raw: { JOBGROUP: "DATA", JOBNAME: "ApplicationDataImportJob", TRIGGERNAME: "AD_Import", TRIGGERGROUP: "GRAILS_JOBS", TRIGGERSTATE: "PAUSED", CRONEXPRESSION: "0 0 1 * * ? *", TIMEZONE: "UTC", AVGSECONDS: "1850", MAXSECONDS: 3000 } })!;
  assert.equal(it.name, "AD_Import");
  assert.equal(it.category, "DATA");
  // Catégorie à la casse près, groupe du job intact pour la clé (Quartz distingue la casse).
  const a = saviyntItem({ jobgroup: "ControlCenter", jobname: "J", triggername: "a", cronexpression: "0 0 1 * * ?" })!;
  const b = saviyntItem({ jobcategory: "CONTROLCENTER", jobgroup: "CONTROLCENTER", jobname: "J", triggername: "b", cronexpression: "0 0 1 * * ?" })!;
  assert.equal(a.category, b.category);
  assert.notEqual(a.targetKey, b.targetKey);
  assert.equal(it.targetKey, "job:DATA:ApplicationDataImportJob");
  assert.equal(it.status, "paused");
  assert.deepEqual([it.durationMin, it.durationSource, it.maxDurationMin], [31, "history", 50]);
  const est = saviyntItem({ jobgroup: "Utility", jobname: "WSRetryJob", triggername: "WS", cronexpression: "0 0/10 * * * ? *" })!;
  assert.deepEqual([est.status, est.durationSource, est.timeZone], ["active", "estimate", "UTC"]);
  assert.equal(saviyntItem({ triggername: "x" }), null);
});

test("ISC schedule: a months selector restricts any type; readable source text", async () => {
  const { fromIscSchedule, matchesDay } = await import("./rule");
  const { sourceText } = await import("./plan");
  const s = { type: "MONTHLY", months: { type: "LIST", values: ["1", "4", "7", "10"] }, days: { type: "LIST", values: ["7"] }, hours: { type: "LIST", values: ["2"] } };
  const r = fromIscSchedule(s);
  assert.equal(matchesDay(r, 2026, 12, 7), false);
  assert.equal(matchesDay(r, 2027, 1, 7), true);
  assert.equal(sourceText({ kind: "isc", schedule: s }), "MONTHLY · months 1,4,7,10 · days 7 · hours 2");
});
