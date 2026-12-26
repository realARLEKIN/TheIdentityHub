import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { brandFacts, downloadLogo, LOGO_MAX_BYTES, logoUrl } from "./brandFacts";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);

test("branding: default first, colours in one form, a logo address never leaves", () => {
  const signed = "https://x.s3.amazonaws.com/t/logo.png?X-Amz-Signature=abc";
  const row = { productName: null, navigationColor: "011e69", actionButtonColor: null, activeLinkColor: "#0074D9", darkNavigationColor: null, darkActionButtonColor: null, darkActiveLinkColor: null, emailFromAddress: "a@b.c", standardLogoURL: signed, darkStandardLogoURL: null, loginInformationalMessage: "<p>Need <b>help</b>?</p>" };
  const facts = brandFacts([{ ...row, name: "alpha" }, { ...row, name: "default" }], { [signed]: "data:image/png;base64,AA==" })!;
  assert.deepEqual(facts.map((b) => b.name), ["default", "alpha"]);
  assert.deepEqual(facts[0], { name: "default", productName: "", message: "Need help?", sender: "a@b.c", light: { navigation: "#011E69", button: "", link: "#0074D9" }, dark: { navigation: "", button: "", link: "" }, logo: { file: "logo.png", image: "data:image/png;base64,AA==" }, darkLogo: null });
  assert.ok(!JSON.stringify(facts).includes("Signature"));
});

test("branding: a kit from before this section says nothing about what is set", () => {
  assert.equal(brandFacts([{ name: "default", emailFromAddress: "a@b.c" }]), null);
  assert.equal(brandFacts(null), null);
  assert.deepEqual(brandFacts([]), []);
});

test("branding: a logo is only asked from the tenant or from SailPoint", () => {
  const tenant = "https://acme.identitynow.com";
  assert.equal(logoUrl("/logos/a.png", tenant)?.href, "https://acme.identitynow.com/logos/a.png");
  assert.ok(logoUrl("https://b.s3.amazonaws.com/a.png", tenant));
  for (const bad of ["http://169.254.169.254/a.png", "http://b.sailpoint.com/a.png", "https://evilsailpoint.com/a.png", "https://10.0.0.1/a.png", "file:///etc/passwd", "https://b.sailpoint.com:8443/a.png", "::"]) assert.equal(logoUrl(bad, bad === "::" ? "" : tenant), null, bad);
});

test("branding: only a PNG under SailPoint's limit is kept", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/moved.png") return void res.writeHead(302, { location: "/ok.png" }).end();
    if (req.url === "/none.png") return void res.writeHead(403).end();
    res.end(req.url === "/ok.png" ? PNG : req.url === "/big.png" ? Buffer.concat([PNG, Buffer.alloc(LOGO_MAX_BYTES)]) : "<html>");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const tenant = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal(await downloadLogo("/ok.png", tenant), `data:image/png;base64,${PNG.toString("base64")}`);
    for (const f of ["/big.png", "/page.png", "/moved.png", "/none.png"]) assert.equal(await downloadLogo(f, tenant), "", f);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
