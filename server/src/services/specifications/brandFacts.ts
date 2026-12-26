import { plainText } from "./notificationFacts";

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** Un logo : son nom de fichier et l'image. Son adresse, qui peut porter une signature, ne sort pas d'ici. */
export type LogoFact = { file: string; image: string };
/** Couleurs « #RRVVBB », vides quand la plateforme garde les siennes. */
type Colours = { navigation: string; button: string; link: string };
export type BrandFact = { name: string; productName: string; message: string; sender: string; light: Colours; dark: Colours; logo: LogoFact | null; darkLogo: LogoFact | null };

/** Limite de SailPoint pour un logo. */
export const LOGO_MAX_BYTES = 150 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PLATFORM_HOSTS = /\.(sailpoint\.com|identitynow\.com|amazonaws\.com|cloudfront\.net)$/i;

/** Un kit installé avant cette section ne rend que le nom et l'expéditeur : rien n'y prouve qu'un champ est vide. */
export const brandsAreRead = (rows: Row[] | null) => Boolean(rows?.every((r) => "productName" in r));

/** L'adresse vient du tenant : seuls le tenant lui-même et les hébergements de SailPoint sont appelés. */
export function logoUrl(address: string, tenant: string): URL | null {
  try {
    const url = new URL(address, tenant || undefined);
    return (tenant && url.origin === new URL(tenant).origin) || (url.protocol === "https:" && !url.port && PLATFORM_HOSTS.test(url.hostname)) ? url : null;
  } catch {
    return null;
  }
}

/** Fichier public du tenant, demandé sans identifiants ni redirection. Tout échec rend une image vide : elle s'ajoute à la main. */
export async function downloadLogo(address: string, tenant: string): Promise<string> {
  const url = logoUrl(address, tenant);
  if (!url) return "";
  try {
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!res.ok || Number(res.headers.get("content-length")) > LOGO_MAX_BYTES) {
      await res.body?.cancel();
      return "";
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    return bytes.length <= LOGO_MAX_BYTES && bytes.subarray(0, 8).equals(PNG) ? `data:image/png;base64,${bytes.toString("base64")}` : "";
  } catch {
    return "";
  }
}

const colour = (v: unknown) => {
  const hex = /^#?([0-9a-f]{6})$/i.exec(str(v))?.[1];
  return hex ? `#${hex.toUpperCase()}` : str(v);
};

/** `images` : les logos téléchargés, par adresse. */
export function brandFacts(rows: Row[] | null, images: Record<string, string> = {}): BrandFact[] | null {
  if (!rows || !brandsAreRead(rows)) return null;
  const logo = (v: unknown): LogoFact | null => {
    const address = str(v);
    if (!address) return null;
    const file = address.split(/[?#]/)[0].split("/").pop() ?? "";
    return { file: file.slice(0, 200) || "logo.png", image: images[address] ?? "" };
  };
  const isDefault = (r: Row) => str(r.name).toLowerCase() === "default";
  return rows
    .filter((r) => str(r.name))
    .sort((a, b) => Number(isDefault(b)) - Number(isDefault(a)) || str(a.name).localeCompare(str(b.name)))
    .map((r) => ({
      name: str(r.name),
      productName: str(r.productName),
      message: plainText(str(r.loginInformationalMessage)),
      sender: str(r.emailFromAddress),
      light: { navigation: colour(r.navigationColor), button: colour(r.actionButtonColor), link: colour(r.activeLinkColor) },
      dark: { navigation: colour(r.darkNavigationColor), button: colour(r.darkActionButtonColor), link: colour(r.darkActiveLinkColor) },
      logo: logo(r.standardLogoURL),
      darkLogo: logo(r.darkStandardLogoURL),
    }));
}
