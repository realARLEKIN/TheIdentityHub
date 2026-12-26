import type { TFunction } from "i18next";
import { wrap, xml } from "./flowSvg";
import { ACCESS_LISTS, point, type AccessList, type SpecAccess, type SpecAccessRow, type TenantFacts } from "./types";

/** Accès à la plateforme : comment on se connecte, ce que les deux équipes s'échangent, les règles et les rôles. */
const ISC = "SailPoint ISC";
export const accessIsEmpty = (a: SpecAccess) => !a.provider && !a.unusedRoles.length && ACCESS_LISTS.every((l) => !a[l].length);

const EXCHANGE = ["address", "platformId", "reply", "providerId", "signIn", "certificate", "identifier", "unknown"] as const;
const RULES = ["idle", "longest", "lockout", "network", "countries"] as const;
/** Rôles standard dont le nom et les droits s'écrivent dans la langue du document ; les autres gardent les mots du tenant. */
const KNOWN_ROLES = ["ORG_ADMIN", "HELPDESK", "CERT_ADMIN", "REPORT_ADMIN", "ROLE_ADMIN", "ROLE_SUBADMIN", "SOURCE_ADMIN", "SOURCE_SUBADMIN"];
const PEOPLE = 1;
const GIVEN_TO = 2;

/** Modèle d'une nouvelle intégration ; ses lignes tiennent aussi la place de ce qui n'a pas pu être lu. */
export function standardAccess(t: TFunction): SpecAccess {
  const s = (key: string) => t(`specifications.standard.access.${key}`);
  const row = (key: string, name: string, cells: string[], question: string): SpecAccessRow => ({ id: `standard-${key}`, name, cells, custom: false, platform: "", ...point("toConfirm", question) });
  const provider = s("provider");
  return {
    provider,
    signIns: (["sso", "bypass", "other"] as const).map((k) => row(k, s(`signIns.${k}.name`), [s(`signIns.${k}.method`), ""], s(`signIns.${k}.question`))),
    exchange: EXCHANGE.map((k) => row(k, s(`exchange.${k}.name`), ["", ["providerId", "signIn", "certificate"].includes(k) ? provider : ISC], s(`exchange.${k}.question`))),
    rules: RULES.map((k) => row(k, s(`rules.${k}.name`), [""], s(`rules.${k}.question`))),
    roles: ["ORG_ADMIN", "HELPDESK", "CERT_ADMIN", "SOURCE_SUBADMIN"].map((k) => row(k, s(`roles.${k}.name`), [s(`roles.${k}.allows`), "", ""], t("specifications.draft.access.whoRole"))),
    unusedRoles: [],
  };
}

const PROVIDERS: [RegExp, string][] = [
  [/(^|\.)(sts\.windows\.net|login\.(microsoftonline\.com|windows\.net))$/, "Microsoft Entra ID"],
  [/(^|\.)okta(preview)?\.com$/, "Okta"],
  [/(^|\.)pingone\.[a-z.]+$/, "PingOne"],
  [/(^|\.)onelogin\.com$/, "OneLogin"],
  [/^accounts\.google\.com$/, "Google"],
];
/** Reconnu à son adresse ; sinon l'adresse elle-même, plutôt qu'un nom deviné. */
export function providerName(...urls: string[]): string {
  const hosts = urls.flatMap((u) => {
    try {
      return [new URL(u).hostname].filter(Boolean);
    } catch {
      return [];
    }
  });
  for (const h of hosts) for (const [pattern, name] of PROVIDERS) if (pattern.test(h)) return name;
  return hosts[0] ?? urls.find(Boolean) ?? "";
}

export function accessFromTenant(facts: TenantFacts, t: TFunction, lang: string): SpecAccess {
  const d = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.access.${key}`, params);
  const s = (key: string) => t(`specifications.standard.access.${key}`);
  const standard = standardAccess(t);
  const { sso, session, lockout, network, profiles, roles } = facts.access;
  const row = (key: string, name: string, cells: string[], question = "", platform = ""): SpecAccessRow => ({ id: `isc:${key}`, name, cells, custom: false, platform, ...(question ? point("toConfirm", question) : point("read")) });
  /** La ligne du modèle, remplie ; elle reste une question quand la valeur manque. */
  const fill = (list: "exchange" | "rules", key: string, value: string, question = "", platform = ""): SpecAccessRow => {
    const base = standard[list].find((r) => r.id === `standard-${key}`)!;
    return value ? row(key, base.name, [value, ...base.cells.slice(1)], question, platform) : base;
  };
  const missing = (key: string) => standard.signIns.find((r) => r.id === `standard-${key}`)!;
  const duration = (n: number) => (n >= 60 && n % 60 === 0 ? d("hours", { count: n / 60 }) : d("minutes", { count: n }));

  const provider = sso?.enabled ? providerName(sso.provider?.entityId ?? "", sso.provider?.loginUrl ?? "") || standard.provider : "";
  const signIns = [
    ...(!sso
      ? [missing("sso")]
      : sso.enabled
        ? [
            row("sso", d("withProvider", { provider }), [s("signIns.sso.method"), ""], !sso.valid ? d("ssoInvalid") : !sso.provider ? s("signIns.sso.question") : ""),
            row("bypass", d(sso.bypass ? "anyoneBypass" : "adminBypass", { provider }), [d(sso.bypass ? "password" : "passwordStrong", { system: ISC }), ""], sso.bypass ? d("askBypass") : s("signIns.bypass.question"), `bypassIdp: ${sso.bypass}`),
          ]
        : []),
    ...(!profiles
      ? [missing("other")]
      : profiles.map((p) => {
          const known = ["PTA", "NON_PTA", "MFA", "BLOCK"].includes(p.type);
          const system = p.type === "PTA" ? p.application : ISC;
          const method = p.type === "BLOCK" ? d("blocked") : known && system ? d(p.strong || p.type === "MFA" ? "passwordStrong" : "password", { system }) : "";
          const outside = p.type === "BLOCK" || !known ? "" : [p.blocksOutside && d("outsideBlocked"), p.blocksCountries && d("countriesBlocked")].filter(Boolean).join(", ") || d("outsideAllowed");
          return row(p.id, p.name, [method, outside], !method ? d("askMethod") : p.type !== "BLOCK" && sso?.enabled ? d("askStill") : "", `${p.type}${p.strong ? ", strongAuthLogin" : ""}${p.blocksOutside ? ", offNetwork" : ""}${p.blocksCountries ? ", untrustedGeography" : ""}`);
        })),
  ];

  const address = fill("exchange", "address", facts.host && `https://${facts.host}`);
  const idp = sso?.provider;
  const isDay = /^\d{4}-\d\d-\d\d$/.test(idp?.expires ?? "");
  const expires = idp && isDay ? new Date(`${idp.expires}T00:00:00Z`).toLocaleDateString(lang, { dateStyle: "long", timeZone: "UTC" }) : (idp?.expires ?? "");
  const expired = isDay && idp!.expires < new Date().toISOString().slice(0, 10);
  const exchange = !sso
    ? [address, ...standard.exchange.slice(1)]
    : !sso.enabled
      ? [address, row("sso", s("signIns.sso.method"), [d("ssoOff"), ISC], d("askSso"))]
      : [
          address,
          fill("exchange", "platformId", sso.platform?.entityId ?? ""),
          fill("exchange", "reply", sso.platform?.replyUrl ?? ""),
          fill("exchange", "providerId", idp?.entityId ?? ""),
          fill("exchange", "signIn", idp?.loginUrl ?? ""),
          fill("exchange", "certificate", expires && d(expired ? "expired" : "validUntil", { date: expires }), d("askCertificate")),
          fill("exchange", "identifier", idp?.attribute === "email" ? d("email") : (idp?.attribute ?? ""), "", [idp?.attribute, idp?.nameId].filter(Boolean).join("\n")),
          fill("exchange", "unknown", typeof idp?.createsUnknown === "boolean" ? d(idp.createsUnknown ? "created" : "notCreated") : ""),
        ].map((r) => (["providerId", "signIn", "certificate"].some((k) => r.id.endsWith(`-${k}`) || r.id.endsWith(`:${k}`)) ? { ...r, cells: [r.cells[0], provider] } : r));

  const countryName = (code: string) => {
    try {
      return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
    } catch {
      return code;
    }
  };
  const blocksOutside = profiles?.some((p) => p.blocksOutside) ?? false;
  const blocksCountries = profiles?.some((p) => p.blocksCountries) ?? false;
  const rules = [
    fill("rules", "idle", session?.idle ? d("closedAfter", { duration: duration(session.idle) }) : ""),
    fill("rules", "longest", session?.max ? duration(session.max) : ""),
    fill("rules", "lockout", lockout?.attempts && lockout.duration && lockout.window ? d("lockedAfter", { count: lockout.attempts, duration: duration(lockout.duration), window: duration(lockout.window) }) : ""),
    fill("rules", "network", network ? network.ranges.join("\n") || d("noRange") : "", blocksOutside ? d(network?.ranges.length ? "askRanges" : "askNoRange") : ""),
    fill("rules", "countries", network ? (network.countries.length ? d(network.allowed ? "onlyCountries" : "exceptCountries", { names: network.countries.map(countryName).join(", ") }) : d("anyCountry")) : "", blocksCountries && !network?.countries.length ? d("askCountries") : ""),
  ];

  const nameOf = (r: NonNullable<typeof roles>[number]) => (KNOWN_ROLES.includes(r.key) ? s(`roles.${r.key}.name`) : r.name);
  const unused = (r: NonNullable<typeof roles>[number]) => !r.custom && r.people === 0;
  return {
    provider,
    signIns,
    exchange,
    rules,
    roles: roles
      ? roles
          .filter((r) => !unused(r))
          .map((r) => ({
            ...row(
              r.key,
              nameOf(r),
              [KNOWN_ROLES.includes(r.key) ? s(`roles.${r.key}.allows`) : r.description || r.rights.join(", "), r.people === null ? "" : String(r.people), ""],
              r.draft ? d("roleDraft") : r.people === 0 ? d("roleUnused") : r.key === "ORG_ADMIN" && r.people ? d("askAdmins", { count: r.people }) : d("whoRole"),
              [r.key, ...r.rights].join("\n")
            ),
            custom: r.custom,
          }))
      : standard.roles,
    unusedRoles: (roles ?? []).filter(unused).map(nameOf),
  };
}

const keyOf = (r: SpecAccessRow) => r.id.replace(/^(isc:|standard-)/, "");
/** Lue sur un tenant ou posée par le modèle : une relecture la remplace. Une ligne ajoutée à la main reste. */
export const isReplaceableAccess = (r: SpecAccessRow) => /^(isc:|standard-)/.test(r.id);

function mergeRows(list: AccessList, current: SpecAccessRow[], read: SpecAccessRow[]): SpecAccessRow[] {
  // Une ligne du modèle dans une lecture : cette partie n'a pas pu être lue, rien n'y prouve une absence.
  const partial = read.some((r) => r.id.startsWith("standard-"));
  const fresh = read.flatMap((r) => {
    const mine = current.find((c) => keyOf(c) === keyOf(r));
    if (r.id.startsWith("standard-")) return mine ? [mine] : current.length ? [] : [r];
    if (!mine) return [r];
    // À qui revient un rôle vient du client, et le nombre de personnes change sans rien remettre en cause.
    const cells = r.cells.map((c, i) => (list === "roles" && i === GIVEN_TO ? (mine.cells[i] ?? "") : c));
    const same = mine.name === r.name && cells.every((c, i) => c === (mine.cells[i] ?? "") || (list === "roles" && i === PEOPLE));
    return [same && mine.id === r.id ? { ...mine, cells, platform: r.platform } : { ...r, cells }];
  });
  return [...fresh, ...current.filter((c) => !read.some((r) => keyOf(r) === keyOf(c)) && (!isReplaceableAccess(c) || (partial && c.id.startsWith("isc:"))))];
}

export function mergeAccess(current: SpecAccess, read: SpecAccess): SpecAccess {
  const unread = (list: AccessList, key?: string) => read[list].some((r) => r.id.startsWith("standard-") && (!key || keyOf(r) === key));
  return {
    ...(Object.fromEntries(ACCESS_LISTS.map((l) => [l, mergeRows(l, current[l], read[l])])) as Pick<SpecAccess, AccessList>),
    provider: unread("signIns", "sso") ? current.provider : read.provider,
    unusedRoles: unread("roles") ? current.unusedRoles : read.unusedRoles,
  };
}

/** Ce qui a été trouvé, pour la revue d'une lecture. */
export function accessFinding(facts: TenantFacts, t: TFunction): [string, string] {
  const { sso, profiles, roles } = facts.access;
  const d = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.access.${key}`, params);
  const found = [
    sso && (sso.enabled ? d("foundSso", { provider: providerName(sso.provider?.entityId ?? "", sso.provider?.loginUrl ?? "") || "?" }) : d("foundNoSso")),
    profiles && d("foundProfiles", { count: profiles.length }),
    roles && d("foundRoles", { count: roles.filter((r) => r.custom || r.people !== 0).length }),
  ];
  return ["access", found.filter(Boolean).join(", ") || "0"];
}

/** La connexion unique, dans l'ordre où elle se passe. Couleurs fixes : une page se lit sur fond blanc. */
export function signInSvg(provider: string, t: TFunction): { svg: string; width: number; height: number } {
  const [width, height] = [640, 268];
  const x = [110, 320, 530];
  const step = (key: string, from: number, to: number, i: number) => {
    const y = 74 + i * 40;
    const label = xml(`${i + 1}. ${t(`specifications.access.drawing.${key}`)}`);
    // La troisième flèche passe devant la plateforme : son texte se place après elle.
    const middle = Math.abs(from - to) > 1 ? (x[1] + x[2]) / 2 : (x[from] + x[to]) / 2;
    return `<path d="M${x[from]} ${y}H${x[to] + (to > from ? -2 : 2)}" stroke="#334155" stroke-width="1.75" marker-end="url(#signin)"/><text x="${middle}" y="${y - 7}" text-anchor="middle" font-size="12">${label}</text>`;
  };
  const actors = [t("specifications.access.drawing.person"), ISC, provider].map((name, i) => {
    const lines = wrap(name, 22, 2);
    return (
      `<path d="M${x[i]} 40V${height - 4}" stroke="#94a3b8" stroke-dasharray="4 4"/><rect x="${x[i] - 80}" y="1" width="160" height="38" rx="8" fill="#eaf1ff" stroke="#8e9bb3"/>` +
      lines.map((l, n) => `<text x="${x[i]}" y="${24.5 - (lines.length - 1) * 7.5 + n * 15}" text-anchor="middle" font-size="13" font-weight="600">${xml(l)}</text>`).join("")
    );
  });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Arial, sans-serif" fill="#0f172a">` +
    `<defs><marker id="signin" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#334155"/></marker></defs>` +
    `${actors.join("")}${step("opens", 0, 1, 0)}${step("asks", 1, 2, 1)}${step("signsIn", 0, 2, 2)}${step("returns", 2, 1, 3)}${step("session", 1, 0, 4)}</svg>`;
  return { svg, width, height };
}
