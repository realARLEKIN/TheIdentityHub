import type { ModelInput } from "../model";

/**
 * Tenant ISC fictif, au format des capabilities du starter pack (lignes + objet `raw`).
 * Couvre : 1:1, transforms nommés et en ligne, références imbriquées, transform générique
 * réutilisé avec des entrées implicites différentes, règle, tous les usages de politique,
 * générateur à modèle, valeur statique secrète, synchronisation (dont désactivée), aller-retour,
 * dérive de schéma, transform introuvable, attribut non alimenté.
 */

const acc = (sourceName: string, attributeName: string) => ({ type: "accountAttribute", attributes: { sourceName, attributeName } });
const ia = (name: string) => ({ type: "identityAttribute", attributes: { name } });
const ref = (id: string, extra: Record<string, unknown> = {}) => ({ type: "reference", attributes: { id, ...extra } });
const row = (raw: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ ...extra, raw });

const sources = [
  { id: "wd", name: "Workday", type: "Workday", authoritative: true },
  { id: "ctr", name: "Contractors", type: "DelimitedFile", authoritative: true },
  { id: "ad", name: "Active Directory", type: "Active Directory - Direct", authoritative: false },
  { id: "entra", name: "Microsoft Entra ID", type: "Azure Active Directory", authoritative: false },
  { id: "snow", name: "ServiceNow", type: "ServiceNow", authoritative: false },
];

const schema = (...names: string[]) => [row({ id: "s", name: "account", nativeObjectType: "User", attributes: names.map((name) => ({ name, type: "STRING" })) })];

const transforms = [
  { id: "t-uid", name: "UID - From AD", type: "firstValid", attributes: { values: [acc("Active Directory", "sAMAccountName"), acc("Workday", "EMPLOYEE_ID")] } },
  { id: "t-disp", name: "Display Name", type: "concat", attributes: { values: [acc("Workday", "FIRST_NAME"), " ", acc("Workday", "LAST_NAME")] } },
  {
    id: "t-mail",
    name: "Email - Primary",
    type: "lower",
    attributes: { input: { type: "firstValid", attributes: { values: [acc("Active Directory", "mail"), acc("Workday", "EMAIL_ADDRESS_WORK"), { type: "static", attributes: { value: "none" } }] } } },
  },
  { id: "t-dept", name: "Department - Normalize", type: "lookup", attributes: { input: acc("Workday", "DEPARTMENT"), table: { "FIN-01": "Finance", "IT-07": "IT Operations", default: "Unassigned" } } },
  { id: "t-start", name: "Start Date - ISO8601", type: "dateFormat", attributes: { input: acc("Workday", "HIRE_DATE"), inputFormat: "MM/dd/yyyy", outputFormat: "ISO8601" } },
  { id: "t-lower", name: "Lower Case", type: "lower", attributes: {} },
  {
    id: "t-mailb",
    name: "Email - Build",
    type: "lower",
    attributes: { input: { type: "decomposeDiacriticalMarks", attributes: { input: { type: "concat", attributes: { values: [ia("firstname"), ".", ia("lastname"), "@acme.com"] } } } } },
  },
  { id: "t-ou", name: "Department OU", type: "lookup", attributes: { input: ia("department"), table: { Finance: "OU=Finance", default: "OU=Users" } } },
  { id: "t-dn", name: "AD - DN by Department", type: "concat", attributes: { values: ["CN=", ia("displayName"), ",", ref("Department OU"), ",DC=acme,DC=com"] } },
  { id: "t-upn", name: "UPN from email", type: "lower", attributes: { input: ia("email") } },
];

export const ACME: ModelInput = {
  sources: sources.map((s) => row(s, { id: s.id, name: s.name, type: s.type, authoritative: s.authoritative })),
  schemasBySource: {
    wd: schema("FIRST_NAME", "LAST_NAME", "EMAIL_ADDRESS_WORK", "EMPLOYEE_ID", "DEPARTMENT", "JOB_TITLE", "HIRE_DATE", "TERMINATION_DATE", "LOCATION", "PREFERRED_NAME"),
    ctr: schema("givenName", "surname", "email", "endDate"), // « company » manque : dérive de schéma
    ad: schema("sAMAccountName", "mail", "givenName", "sn", "displayName", "distinguishedName", "department", "title", "employeeID", "description", "password"),
    entra: schema("userPrincipalName", "mail", "department"),
    snow: schema("user_name", "email"),
  },
  identityAttributes: [
    "uid", "firstname", "lastname", "displayName", "email", "employeeNumber", "department", "title", "location", "startDate", "company", "cloudLifecycleState", "costCenter",
  ]
    .map((name) => row({ name, displayName: name, type: "string", system: false }, { name, type: "string", system: false }))
    .concat([row({ name: "created", type: "date", system: true }, { name: "created", type: "date", system: true })]),
  transforms: transforms.map((t) => row(t, { id: t.id, name: t.name, type: t.type })),
  identityProfiles: [
    row({
      id: "ip-emp",
      name: "Employees",
      priority: 10,
      authoritativeSource: { id: "wd", name: "Workday" },
      identityAttributeConfig: {
        attributeTransforms: [
          { identityAttributeName: "uid", transformDefinition: ref("UID - From AD") },
          { identityAttributeName: "firstname", transformDefinition: acc("Workday", "FIRST_NAME") },
          { identityAttributeName: "lastname", transformDefinition: acc("Workday", "LAST_NAME") },
          { identityAttributeName: "displayName", transformDefinition: ref("Display Name") },
          { identityAttributeName: "email", transformDefinition: ref("Email - Primary") },
          { identityAttributeName: "employeeNumber", transformDefinition: acc("Workday", "EMPLOYEE_ID") },
          { identityAttributeName: "department", transformDefinition: ref("Department - Normalize") },
          { identityAttributeName: "title", transformDefinition: ref("Lower Case", { sourceName: "Workday", attributeName: "JOB_TITLE" }) },
          { identityAttributeName: "location", transformDefinition: ref("Lower Case", { sourceName: "Workday", attributeName: "LOCATION" }) },
          { identityAttributeName: "startDate", transformDefinition: ref("Start Date - ISO8601") },
          { identityAttributeName: "cloudLifecycleState", transformDefinition: { type: "rule", attributes: { name: "LCS Calculation" } } },
          { identityAttributeName: "employeeType", transformDefinition: ref("Does Not Exist") },
        ],
      },
    }),
    row({
      id: "ip-ctr",
      name: "Contractors",
      priority: 5,
      authoritativeSource: { id: "ctr", name: "Contractors" },
      identityAttributeConfig: {
        attributeTransforms: [
          { identityAttributeName: "firstname", transformDefinition: acc("Contractors", "givenName") },
          { identityAttributeName: "lastname", transformDefinition: acc("Contractors", "surname") },
          { identityAttributeName: "email", transformDefinition: acc("Contractors", "email") },
          { identityAttributeName: "company", transformDefinition: acc("Contractors", "company") },
          { identityAttributeName: "displayName", transformDefinition: { type: "concat", attributes: { values: [acc("Contractors", "givenName"), " ", acc("Contractors", "surname"), " (Ext)"] } } },
          {
            identityAttributeName: "cloudLifecycleState",
            transformDefinition: {
              type: "dateCompare",
              attributes: { firstDate: "now", secondDate: { type: "dateFormat", attributes: { input: acc("Contractors", "endDate") } }, operator: "LT", positiveCondition: "active", negativeCondition: "inactive" },
            },
          },
        ],
      },
    }),
  ],
  provisioningPoliciesBySource: {
    ad: [
      row(
        {
          name: "Create Account",
          usageType: "CREATE",
          fields: [
            {
              name: "sAMAccountName",
              transform: { type: "rule", attributes: { name: "Create Unique LDAP Attribute" } },
              attributes: { template: "$(firstname).$(lastname)$(uniqueCounter)", cloudMaxUniqueChecks: "5" },
            },
            { name: "distinguishedName", transform: ref("AD - DN by Department") },
            { name: "mail", transform: ref("Email - Build") },
            { name: "givenName", transform: ia("firstname") },
            { name: "sn", transform: ia("lastname") },
            { name: "displayName", transform: ia("displayName") },
            { name: "employeeID", transform: ia("employeeNumber") },
            { name: "password", type: "secret", transform: { type: "static", attributes: { value: "Welcome1!" } } },
            { name: "extensionAttribute1", transform: { type: "rule", attributes: { name: "AD - Office Code" } } },
          ],
        },
        { name: "Create Account", usageType: "CREATE" }
      ),
      row({ name: "Enable", usageType: "ENABLE", fields: [{ name: "distinguishedName", transform: ref("AD - DN by Department") }] }, { usageType: "ENABLE" }),
      row(
        {
          name: "Disable",
          usageType: "DISABLE",
          fields: [
            { name: "distinguishedName", transform: { type: "concat", attributes: { values: ["CN=", ia("displayName"), ",OU=Disabled,DC=acme,DC=com"] } } },
            { name: "description", transform: { type: "static", attributes: { value: "Disabled by ISC" } } },
          ],
        },
        { usageType: "DISABLE" }
      ),
      row({ name: "Update", usageType: "UPDATE", fields: [{ name: "department", transform: ia("department") }] }, { usageType: "UPDATE" }),
    ],
    entra: [
      row({ name: "Create", usageType: "CREATE", fields: [{ name: "userPrincipalName", transform: ref("UPN from email") }, { name: "mail", transform: ia("email") }] }, { usageType: "CREATE" }),
    ],
    snow: [row({ name: "Create", usageType: "CREATE", fields: [{ name: "user_name", transform: ia("uid") }, { name: "email", transform: ia("email") }] }, { usageType: "CREATE" })],
    wd: [],
    ctr: [],
  },
  cloudRulesExported: true,
  rules: [
    {
      name: "LCS Calculation",
      type: "IdentityAttribute",
      origin: "cloud",
      script: [
        "// Lifecycle state from the HR dates",
        'String hire = link.getAttribute("HIRE_DATE");',
        'String term = link.getAttribute("TERMINATION_DATE");',
        'if (term != null) return "inactive";',
        'if (hire != null) return "prehire";',
        'return "active";',
      ].join("\n"),
    },
    {
      name: "AD - Office Code",
      type: "AttributeGenerator",
      origin: "cloud",
      script: [
        'String loc = idn.getAccountAttribute("Workday", identity.getName(), "LOCATION");',
        'String dept = identity.getAttribute("department");',
        "String extra = identity.getAttribute(application.getAttributeValue(\"extraAttr\"));",
        'return loc + "-" + dept;',
      ].join("\n"),
    },
    // « Create Unique LDAP Attribute » est une règle fournie par SailPoint : absente de l'export.
  ],
  attributeSyncBySource: {
    ad: {
      sourceId: "ad",
      attributes: [
        { name: "firstname", target: "givenName", enabled: true },
        { name: "lastname", target: "sn", enabled: true },
        { name: "displayName", target: "displayName", enabled: true },
        { name: "department", target: "department", enabled: true },
        { name: "title", target: "title", enabled: true },
        { name: "location", target: "physicalDeliveryOfficeName", enabled: false },
      ],
      raw: {},
    },
    entra: { attributes: [{ name: "department", target: "department", enabled: true }], raw: {} },
    snow: { attributes: [{ name: "email", target: "email", enabled: true }], raw: {} },
    wd: null,
    ctr: null,
  },
};
