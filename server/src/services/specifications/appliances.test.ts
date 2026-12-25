import { test } from "node:test";
import assert from "node:assert/strict";
import { sharedFlows } from "./appliances";

const c = (id: string, sourceId: string, destinationId: string, port = "443") => ({ id, sourceId, destinationId, protocol: "HTTPS", port });

test("a new appliance gets the flows every appliance of the cluster has, and only those", () => {
  const connections = [c("1", "va1", "isc"), c("2", "va2", "isc"), c("3", "va1", "ad", "636"), c("4", "va2", "ad", "389"), c("5", "admin", "va1", "22"), c("6", "admin", "va2", "22"), c("7", "va1", "va2"), c("8", "va2", "va1")];
  assert.deepEqual(sharedFlows(connections, ["va1", "va2"]).map((f) => f.from), ["1", "5"]);
  assert.deepEqual(sharedFlows(connections, ["va2"]).map((f) => [f.from, f.outbound]), [["2", true], ["4", true], ["6", false], ["7", false], ["8", true]]);
  assert.deepEqual(sharedFlows(connections, []), []);
});
