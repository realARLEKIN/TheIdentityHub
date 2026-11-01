import type { ModelInput } from "../model";

/**
 * Tenant ISC synthétique de grande taille, pour mesurer le visualiseur (tests de performance,
 * `FAKE_ISC_TENANT=big npm run dev:fake-isc`). Déterministe : mêmes paramètres, même tenant.
 *
 * Défaut : 80 sources (dont 3 autoritaires), 400 transforms, 3 profils, 150 attributs d'identité,
 * des politiques Create / Update / Enable / Disable et une synchronisation sur les sources cibles.
 */
export function bigTenant({ sources = 80, transforms = 400, profiles = 3, attributes = 150 } = {}): ModelInput {
  const row = (raw: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ ...extra, raw });
  const src = Array.from({ length: sources }, (_, i) => ({
    id: `s${i}`,
    name: i < profiles ? `HR ${i}` : `Target ${i}`,
    type: i < profiles ? "Workday" : "Active Directory - Direct",
    authoritative: i < profiles,
  }));
  const hrAttrs = Array.from({ length: 60 }, (_, i) => `HR_ATTR_${i}`);
  const idAttrs = Array.from({ length: attributes }, (_, i) => `attr${i}`);
  const acc = (s: number, a: string) => ({ type: "accountAttribute", attributes: { sourceName: `HR ${s}`, attributeName: a } });

  const tr = Array.from({ length: transforms }, (_, i) => {
    const s = i % profiles;
    const kind = i % 4;
    const def =
      kind === 0
        ? { type: "lower", attributes: { input: acc(s, hrAttrs[i % 60]) } }
        : kind === 1
          ? { type: "firstValid", attributes: { values: [acc(s, hrAttrs[i % 60]), acc(s, hrAttrs[(i + 7) % 60]), "none"] } }
          : kind === 2
            ? { type: "concat", attributes: { values: [acc(s, hrAttrs[i % 60]), " ", acc(s, hrAttrs[(i + 3) % 60])] } }
            : { type: "lookup", attributes: { input: i > 4 ? { type: "reference", attributes: { id: `T${i - 4}` } } : acc(s, hrAttrs[0]), table: { a: "1", default: "0" } } };
    return { id: `t${i}`, name: `T${i}`, ...def };
  });

  const profilesRaw = Array.from({ length: profiles }, (_, p) =>
    row({
      id: `p${p}`,
      name: `Profile ${p}`,
      priority: profiles - p,
      authoritativeSource: { id: `s${p}`, name: `HR ${p}` },
      identityAttributeConfig: {
        attributeTransforms: idAttrs.map((a, i) => ({
          identityAttributeName: a,
          transformDefinition: i % 3 === 0 ? acc(p, hrAttrs[i % 60]) : { type: "reference", attributes: { id: `T${(i * 7 + p) % transforms}` } },
        })),
      },
    })
  );

  const policies: ModelInput["provisioningPoliciesBySource"] = {};
  const sync: ModelInput["attributeSyncBySource"] = {};
  const schemas: ModelInput["schemasBySource"] = {};
  for (const [i, s] of src.entries()) {
    schemas[s.id] = [row({ name: "account", attributes: (s.authoritative ? hrAttrs : idAttrs.slice(0, 30).map((a) => `acc_${a}`)).map((name) => ({ name })) })];
    if (s.authoritative) {
      policies[s.id] = [];
      sync[s.id] = null;
      continue;
    }
    const field = (j: number) => ({ name: `acc_attr${j}`, transform: j % 5 === 0 ? { type: "reference", attributes: { id: `T${(i + j) % transforms}` } } : { type: "identityAttribute", attributes: { name: `attr${(i + j) % attributes}` } } });
    policies[s.id] = [
      row({ name: "Create", usageType: "CREATE", fields: Array.from({ length: 20 }, (_, j) => field(j)) }),
      row({ name: "Update", usageType: "UPDATE", fields: Array.from({ length: 5 }, (_, j) => field(j + 20)) }),
      row({ name: "Enable", usageType: "ENABLE", fields: [field(1)] }),
      row({ name: "Disable", usageType: "DISABLE", fields: [{ name: "description", transform: { type: "static", attributes: { value: "Disabled" } } }] }),
    ];
    sync[s.id] = { attributes: Array.from({ length: 6 }, (_, j) => ({ name: `attr${(i * 3 + j) % attributes}`, target: `acc_attr${j}`, enabled: j !== 5 })), raw: {} };
  }

  return {
    sources: src.map((s) => row(s, s)),
    schemasBySource: schemas,
    identityAttributes: idAttrs.map((name) => row({ name, type: "string", system: false }, { name, type: "string", system: false })),
    transforms: tr.map((t) => row(t, { id: t.id, name: t.name, type: t.type })),
    identityProfiles: profilesRaw,
    provisioningPoliciesBySource: policies,
    attributeSyncBySource: sync,
    rules: [],
    cloudRulesExported: false,
  };
}
