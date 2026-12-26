/**
 * Accès à la plateforme, tel que le tenant le configure : connexion unique, règles de connexion et
 * rôles. `null` : la lecture n'a pas abouti. Le certificat et les personnes d'un rôle ne sortent pas d'ici.
 */
type Row = Record<string, unknown>;
export type AccessReads = { sso: Row | null; session: Row | null; lockout: Row | null; network: Row | null; profiles: Row[] | null; levels: Row[] | null };
export type AccessFacts = {
  sso: {
    enabled: boolean;
    valid: boolean;
    /** Tout le monde peut se passer du fournisseur d'identité ; sinon, seuls les administrateurs avec un second facteur. */
    bypass: boolean;
    platform: { entityId: string; replyUrl: string } | null;
    provider: { entityId: string; loginUrl: string; expires: string; attribute: string; nameId: string; /** `null` : le tenant ne le dit pas. */ createsUnknown: boolean | null } | null;
  } | null;
  session: { idle: number | null; max: number | null } | null;
  lockout: { attempts: number | null; duration: number | null; window: number | null } | null;
  network: { ranges: string[]; countries: string[]; allowed: boolean } | null;
  profiles: { id: string; name: string; type: string; application: string; strong: boolean; blocksOutside: boolean; blocksCountries: boolean }[] | null;
  roles: { key: string; name: string; description: string; rights: string[]; custom: boolean; draft: boolean; people: number | null }[] | null;
};

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown) => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" ? v : null);
const strings = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
/** « Thu May 26 21:31:59 GMT 2033 » → « 2033-05-26 » ; une date illisible reste telle quelle. */
const day = (v: string) => (Number.isNaN(Date.parse(v)) ? v : new Date(v).toISOString().slice(0, 10));

/** Identifiant sous lequel un rôle est connu partout : l'ancien nom de groupe quand il en a un. */
const roleKey = (r: Row) => str(r.legacyGroup) || str(r.id);
export const roleCount = (r: Row) => num(r.associatedIdentitiesCount) ?? num(r.identityCount);

export function accessFacts(reads: AccessReads): AccessFacts {
  const details = rows(reads.sso?.federationProtocolDetails);
  const sp = details.find((d) => d.role === "SAML_SP");
  const idp = details.find((d) => d.role === "SAML_IDP");
  const [post, redirect] = [str(idp?.loginUrlPost), str(idp?.loginUrlRedirect)];
  const jit = obj(idp?.jitConfiguration).enabled;
  return {
    sso: reads.sso && {
      enabled: reads.sso.enabled === true,
      valid: reads.sso.samlConfigurationValid !== false,
      bypass: reads.sso.bypassIdp === true,
      platform: sp ? { entityId: str(sp.entityId), replyUrl: str(sp.callbackUrl) } : null,
      provider: idp
        ? {
            entityId: str(idp.entityId),
            loginUrl: /redirect/i.test(str(idp.binding)) ? redirect || post : post || redirect,
            expires: day(str(idp.certificateExpirationDate)),
            attribute: str(idp.mappingAttribute),
            nameId: str(idp.nameId),
            createsUnknown: typeof jit === "boolean" ? jit : null,
          }
        : null,
    },
    session: reads.session && { idle: num(reads.session.maxIdleTime), max: num(reads.session.maxSessionTime) },
    lockout: reads.lockout && { attempts: num(reads.lockout.maximumAttempts), duration: num(reads.lockout.lockoutDuration), window: num(reads.lockout.lockoutWindow) },
    network: reads.network && { ranges: strings(reads.network.range), countries: strings(reads.network.geolocation), allowed: reads.network.whitelisted === true },
    profiles:
      reads.profiles &&
      reads.profiles.map((p) => ({ id: str(p.id), name: str(p.name) || str(p.id), type: str(p.type), application: str(p.applicationName), strong: p.strongAuthLogin === true, blocksOutside: p.offNetwork === true, blocksCountries: p.untrustedGeography === true })),
    roles:
      reads.levels &&
      reads.levels
        .filter((r) => roleKey(r))
        .map((r) => ({
          key: roleKey(r),
          name: str(r.translatedName) || str(r.name) || roleKey(r),
          description: str(r.description),
          // Un droit enfant est compris dans son parent quand celui-ci est donné aussi.
          rights: rows(r.rightSets).filter((x) => !rows(r.rightSets).some((y) => y.id === x.parentId)).map((x) => str(x.translatedName) || str(x.name)).filter(Boolean),
          custom: r.custom === true,
          draft: r.status === "DRAFT",
          people: roleCount(r),
        })),
  };
}
