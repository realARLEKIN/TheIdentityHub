import { test } from "node:test";
import assert from "node:assert/strict";
import { specificationContentSchema } from "../../schemas/specification.schema";
import { sharedFlows } from "./appliances";

const c = (id: string, sourceId: string, destinationId: string, port = "443") => ({ id, sourceId, destinationId, protocol: "HTTPS", port });

test("a new appliance gets the flows every appliance of the cluster has, and only those", () => {
  const connections = [c("1", "va1", "isc"), c("2", "va2", "isc"), c("3", "va1", "ad", "636"), c("4", "va2", "ad", "389"), c("5", "admin", "va1", "22"), c("6", "admin", "va2", "22"), c("7", "va1", "va2"), c("8", "va2", "va1")];
  assert.deepEqual(sharedFlows(connections, ["va1", "va2"]).map((f) => f.from), ["1", "5"]);
  assert.deepEqual(sharedFlows(connections, ["va2"]).map((f) => [f.from, f.outbound]), [["2", true], ["4", true], ["6", false], ["7", false], ["8", true]]);
  assert.deepEqual(sharedFlows(connections, []), []);
});

test("a stored simple copy reads as its source and attribute, anything reworded is kept", () => {
  const read = (value: string, source: string) =>
    specificationContentSchema.parse({ identityModel: { attributes: [{ id: "a", name: "A", values: { p: value }, sources: { p: source } }] } }).identityModel.attributes[0].values.p;
  assert.equal(read("Copied from Active Directory", "Active Directory: sAMAccountName"), "Active Directory: sAMAccountName");
  assert.equal(read("Copié depuis HR", "HR: FIRST"), "HR: FIRST");
  assert.equal(read("Copied from HR", "AD: mail"), "Copied from HR");
  assert.equal(read("Copied from HR", ""), "Copied from HR");
  assert.equal(read("Copied from HR, in capitals", "HR: FIRST"), "Copied from HR, in capitals");
});
