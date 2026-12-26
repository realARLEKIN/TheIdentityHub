import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_REVIEWS, reviewFacts } from "./reviewFacts";

const facts = (reads: Partial<typeof NO_REVIEWS>) => reviewFacts({ ...NO_REVIEWS, ...reads }, new Map([["s1", "Active Directory"]]), new Map([["r1", "Buyer"]]));

test("campaigns: names replace identifiers, and what is not set stays unknown", () => {
  const owner = { id: "i", name: "Claire", email: "claire@acme.example" };
  const [sources, roles, search, bare] = facts({
    campaigns: [
      { id: "1", raw: { id: "1", name: "Orphans", ownerRef: owner, scheduled: false, campaign: { type: "SOURCE_OWNER", correlatedStatus: "UNCORRELATED", sourceOwnerCampaignInfo: { sourceIds: ["s1", "gone"] } } } },
      { id: "2", raw: { id: "2", name: "Roles", ownerRef: owner, scheduled: true, deadlineDuration: "P2W", campaign: { type: "ROLE_COMPOSITION", autoRevokeAllowed: false, roleCompositionCampaignInfo: { roleIds: ["r1"], remediatorRef: { name: "Sam" }, reviewerId: "old" } } } },
      { id: "3", raw: { id: "3", name: "Admins", campaign: { type: "SEARCH", searchCampaignInfo: { type: "ACCESS", query: "privileged:true", description: "Privileged access", reviewer: { type: "GOVERNANCE_GROUP", id: "g", name: "Security" }, accessConstraints: [{}] } } } },
      { id: "4", raw: { id: "4", name: "New", campaign: null } },
    ],
  }).campaigns!;
  assert.deepEqual([sources.sources, sources.orphans, sources.owner], [["Active Directory", "gone"], true, "Claire"]);
  assert.deepEqual([roles.roles, roles.remediator, roles.reviewer, roles.autoRevoke, roles.emails], [["Buyer"], "Sam", { name: "", group: false }, false, null]);
  assert.deepEqual([search.description, search.reviewer, search.search], ["Privileged access", { name: "Security", group: true }, { people: false, query: "privileged:true", selected: 0, limited: true }]);
  assert.deepEqual([bare.type, bare.reviewer, bare.comments], ["", null, ""]);
  assert.ok(!JSON.stringify(sources).includes("claire@"));
});

test("reports: columns, recipients without a name, and a schedule that cannot be read", () => {
  const { searches, subscriptions, policies, campaigns } = facts({
    searches: [{ id: "a", name: "Leavers", indices: ["identities"], query: "x", columns: { identity: [{ field: "displayName", header: "Name" }, { field: "end" }], account: [{ field: "n", header: "Name" }] } }],
    subscriptions: [{ id: "b", raw: { id: "b", savedSearchId: "a", enabled: false, recipients: [{ name: "Sam" }, { name: null }], displayQueryDetails: true } }],
    policies: [
      { id: "p", name: "Pay", state: "ENFORCED", scheduled: true, plan: { schedule: { type: "WEEKLY", days: { type: "LIST", values: ["FRI"] }, hours: { type: "LIST", values: ["18"] } }, recipients: [{ name: null }] } },
      { id: "q", name: "Old", state: "NOT_ENFORCED", scheduled: true, plan: null },
    ],
  });
  assert.deepEqual(searches![0].columns, ["Name", "end"]);
  assert.deepEqual([subscriptions![0].recipients, subscriptions![0].unnamed, subscriptions![0].enabled, subscriptions![0].showsResults], [["Sam"], 1, false, true]);
  assert.deepEqual([policies![0].summary?.days, policies![0].unnamed], [{ kind: "weekdays", values: [5] }, 1]);
  assert.deepEqual([policies![1].summary, policies![1].enforced], [null, false]);
  assert.equal(campaigns, null);
});
