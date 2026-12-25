import { test } from "node:test";
import assert from "node:assert/strict";
import { processFacts, type ProcessReads } from "./processFacts";

const NONE: ProcessReads = { launchers: null, forms: null, config: null, settings: null, accessProfiles: null, groups: null };
const PERSON = "0123456789abcdef0123456789abcdef";
const field = (key: string, elementType: string, config: object, validations: object[] = []) => ({ key, elementType, config: { label: key, ...config }, validations });
const forms = [
  {
    id: "f1",
    name: "Change my name",
    formConditions: [{}],
    formElements: [
      { elementType: "SECTION", config: { label: "Who", formElements: [field("lastName", "TEXT", { label: "New last name", required: true }), field("logo", "IMAGE", {}), { elementType: "COLUMN_SET", config: { columns: [[field("reason", "SELECT", { dataSource: { dataSourceType: "STATIC", config: { options: [{ label: "Marriage", value: "m" }] } } }, [{ validationType: "REQUIRED" }])], [field("person", "SELECT", { dataSource: { dataSourceType: "INTERNAL", config: { objectType: "IDENTITY" } } }), field("secret", "HIDDEN", {})]] } }] } },
    ],
  },
];
const workflow = {
  id: "w1",
  name: "Name change",
  enabled: true,
  trigger: { type: "EVENT", attributes: { id: "idn:interactive-process-launched" } },
  definition: {
    start: "Interactive Form",
    steps: {
      "Interactive Form": { actionId: "sp:interactive-form", attributes: { formDefinitionId: "f1", "ownerId.$": "$.trigger.launchedBy.id" }, nextStep: "Get Identity" },
      "Get Identity": { actionId: "sp:get-identity", attributes: { "id.$": "$.trigger.launchedBy.id" }, nextStep: "Check" },
      Check: { type: "choice", choiceList: [{ comparator: "StringEquals", "variableA.$": "$.interactiveForm.formData.reason", variableB: "m", nextStep: "Loop" }], defaultStep: "Refused" },
      Loop: { actionId: "sp:loop:iterator", attributes: { start: "Call", steps: { Call: { actionId: "sp:http", attributes: { url: "https://hr.acme.com/v1?token=abc123", requestHeaders: { Authorization: "Bearer abc123" } }, nextStep: "End" }, End: { type: "success" } } }, nextStep: "Mail" },
      Mail: { actionId: "sp:send-email", attributes: { "recipientEmailList.$": "$.getIdentity.attributes.email", subject: "Done" }, nextStep: "End" },
      Refused: { actionId: "sp:interactive-message", attributes: { "ownerId.$": "$.trigger.launchedBy.id", title: "Not possible" }, nextStep: "End" },
      End: { type: "success" },
    },
  },
};

test("a launched workflow is a process: its visible steps, its conditions in the words of its form, no setting", () => {
  const read = processFacts([workflow], [], { ...NONE, forms, launchers: [{ name: "Change my name", disabled: true, reference: { type: "WORKFLOW", id: "w1" } }, { name: "Other", config: "not json" }] });
  const [p] = read.workflows;
  assert.deepEqual([p.id, p.start, p.launchers], ["isc:process:w1", "launcher", [{ name: "Change my name", enabled: false }]]);
  const reason = (not: boolean) => ({ path: "$.interactiveForm.formData.reason", label: "reason", op: "StringEquals", value: "m", not });
  assert.deepEqual(p.steps.map((s) => [s.id, s.kind, s.text, s.who.map((x) => x.kind).join(), s.each, s.after]), [
    ["Interactive Form", "form", "Change my name", "starter", false, [{ step: "", when: [] }]],
    ["Loop/Call", "http", "hr.acme.com", "", true, [{ step: "Interactive Form", when: [reason(false)] }]],
    ["Mail", "email", "Done", "starter", false, [{ step: "Loop/Call", when: [] }]],
    ["Refused", "message", "Not possible", "starter", false, [{ step: "Interactive Form", when: [reason(true)] }]],
  ]);
  assert.deepEqual(p.forms, [{ id: "f1", name: "Change my name", conditions: true, fields: [{ label: "New last name", type: "TEXT", options: [], required: true }, { label: "reason", type: "SELECT", options: ["Marriage"], required: true }, { label: "person", type: "SEARCH_IDENTITY", options: [], required: false }] }]);
  assert.ok(!JSON.stringify(read).includes("abc123"));
});

test("only what someone starts is a process, and a cycle of steps ends", () => {
  const steps = { A: { type: "choice", choiceList: [{ nextStep: "B" }], defaultStep: "A" }, B: { actionId: "sp:forms", attributes: { formDefinitionId: "gone", recipient: PERSON }, nextStep: "A" } };
  const of = (id: string, trigger: object) => ({ id, trigger, definition: { start: "A", steps } });
  const read = processFacts([of("1", { type: "SCHEDULED" }), of("2", { type: "EXTERNAL", attributes: { clientId: "x", url: "https://y" } }), of("3", { type: "EVENT", attributes: { id: "idn:identity-created" } }), of("4", { type: "EVENT", attributes: { id: "sp:form-submitted", formDefinitionId: "f1" } }), { id: "5", trigger: { type: "EXTERNAL" }, definition: {} }], [], { ...NONE, forms });
  assert.deepEqual(read.workflows.map((p) => [p.workflow, p.start, p.startForm]), [[1, "external", ""], [3, "form", "Change my name"]]);
  assert.deepEqual(read.workflows[0].steps[0].who, [{ kind: "identity", value: PERSON }]);
});

test("access requests: approvals grouped by who decides, settings as they are", () => {
  const profile = (name: string, approvalSchemes: object[] | null, extra = {}, own = {}) => ({ id: name, raw: { name, requestable: true, enabled: true, accessRequestConfig: { approvalSchemes, ...extra }, ...own } });
  const manager = { approverType: "MANAGER", approverId: null };
  const group = { approverType: "GOVERNANCE_GROUP", approverId: "g1" };
  const { request } = processFacts([{ id: "w", trigger: { attributes: { id: "idn:access-request-post-approval" } } }], [{ name: "Role", requestable: true, accessRequestConfig: { approvalSchemes: [manager] } }], {
    ...NONE,
    groups: [{ id: "g1", raw: { id: "g1", name: "Security" } }],
    accessProfiles: [profile("B", [manager, group], { commentsRequired: true, requireEndDate: true }), profile("A", [manager]), profile("Open", null), profile("Off", [manager], {}, { enabled: false }), profile("Hidden", [manager], {}, { requestable: false })],
    config: { requestOnBehalfOfConfig: { allowRequestOnBehalfOfEmployeeByManager: true }, entitlementRequestConfig: { allowEntitlementRequest: true, grantRequestApprovalSchemes: "manager, workgroup:g1" }, sodConfig: { blockRequestOnISCViolations: true } },
    settings: { reminderConfig: { enabled: true, daysUntilFirstReminder: 3, maxReminders: 2 }, escalationConfig: { enabled: false, daysUntilFirstEscalation: 5 }, timeoutConfig: { enabled: true, daysUntilTimeout: 30, timeoutResult: "EXPIRED" }, fallbackApprover: null },
  });
  assert.deepEqual(request.approvals, [
    { approvers: [{ type: "MANAGER", name: "" }], access: ["A", "Role"] },
    { approvers: [{ type: "MANAGER", name: "" }, { type: "GOVERNANCE_GROUP", name: "Security" }], access: ["B"] },
    { approvers: [], access: ["Open"] },
  ]);
  assert.deepEqual([request.config, request.entitlements?.map((x) => x.name || x.type), request.requestable, request.comments, request.endDates, request.workflows], [{ others: "manager", blocksConflicts: true }, ["MANAGER", "Security"], 4, 1, 1, [{ workflow: 0, after: true }]]);
  assert.deepEqual(request.settings, { reminder: { after: "3", max: "2" }, escalation: null, timeout: { after: "30", approves: false }, fallback: null });
  assert.deepEqual([processFacts([], [], NONE).request.config, processFacts([], [], NONE).request.settings], [null, null]);
});
