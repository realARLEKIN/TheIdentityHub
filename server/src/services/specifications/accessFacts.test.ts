import { test } from "node:test";
import assert from "node:assert/strict";
import { accessFacts, type AccessReads } from "./accessFacts";

const NONE: AccessReads = { sso: null, session: null, lockout: null, network: null, profiles: null, levels: null };

test("access: both sides of the SSO are read, never the certificate", () => {
  const sso = {
    enabled: true,
    bypassIdp: false,
    samlConfigurationValid: true,
    federationProtocolDetails: [
      { role: "SAML_IDP", entityId: "https://sts.windows.net/t/", cert: "MIIDpDCC", certificateName: "CN=acme", certificateExpirationDate: "Thu May 26 21:31:59 GMT 2033", loginUrlPost: "https://idp/post", loginUrlRedirect: "https://idp/redirect", binding: "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect", nameId: "urn:x:emailAddress", mappingAttribute: "email", jitConfiguration: { enabled: false } },
      { role: "SAML_SP", entityId: "https://acme.identitynow.com/sp", callbackUrl: "https://acme.login.sailpoint.com/saml" },
    ],
  };
  const facts = accessFacts({ ...NONE, sso });
  assert.deepEqual(facts.sso, {
    enabled: true, valid: true, bypass: false,
    platform: { entityId: "https://acme.identitynow.com/sp", replyUrl: "https://acme.login.sailpoint.com/saml" },
    provider: { entityId: "https://sts.windows.net/t/", loginUrl: "https://idp/redirect", expires: "2033-05-26", attribute: "email", nameId: "urn:x:emailAddress", createsUnknown: false },
  });
  assert.ok(!JSON.stringify(facts).includes("MIID"));
});

test("access: what was not read stays unknown, what is not set stays empty", () => {
  assert.deepEqual(accessFacts(NONE), { sso: null, session: null, lockout: null, network: null, profiles: null, roles: null });
  const facts = accessFacts({ ...NONE, sso: { enabled: false }, network: { range: null, geolocation: ["FR"], whitelisted: true }, session: { maxIdleTime: 15 } });
  assert.deepEqual([facts.sso?.enabled, facts.sso?.provider, facts.network, facts.session], [false, null, { ranges: [], countries: ["FR"], allowed: true }, { idle: 15, max: null }]);
});

test("access: roles are counted, their people and owner never leave", () => {
  const { roles } = accessFacts({
    ...NONE,
    levels: [
      { id: "x", legacyGroup: "ORG_ADMIN", name: "Admin", custom: false, status: "ACTIVE", associatedIdentitiesCount: 7, owner: { name: "John Doe" } },
      { id: "c1", name: "Auditor", description: null, custom: true, status: "DRAFT", rightSets: [{ id: "a", name: "Identities", parentId: null }, { id: "b", name: "Details", parentId: "a" }, { id: "d", name: "Reports", parentId: "z" }] },
    ],
  });
  assert.deepEqual(roles, [
    { key: "ORG_ADMIN", name: "Admin", description: "", rights: [], custom: false, draft: false, people: 7 },
    { key: "c1", name: "Auditor", description: "", rights: ["Identities", "Reports"], custom: true, draft: true, people: null },
  ]);
});
