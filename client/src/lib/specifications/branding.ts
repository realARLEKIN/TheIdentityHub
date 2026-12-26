import type { TFunction } from "i18next";
import { contrastRatio } from "../branding";
import { xml } from "./flowSvg";
import { point, type BrandElement, type SpecBrand, type SpecBrandElement, type TenantFacts } from "./types";

/** Identité visuelle : une marque par défaut, et celles que la plateforme montre selon l'attribut « Brand » de l'identité. */
export const LOOKS: BrandElement[] = ["logo", "navigation", "button", "link"];
export const WORDS: BrandElement[] = ["product", "message", "sender", "badge"];
/** Limites de SailPoint pour un logo. */
export const LOGO_MAX_BYTES = 150 * 1024;
const LOGO_MAX_RATIO = 8;
const DARK_PAGE = "#151A24";

export const isDefaultBrand = (b: SpecBrand) => /^(isc:|standard-)default$/.test(b.id);
export const elementOf = (b: SpecBrand, key: BrandElement) => b.elements.find((e) => e.key === key);

/** « 0074d9 » et « #0074D9 » sont la même couleur ; vide pour tout le reste. */
export function hexOf(value: string): string {
  const hex = /^#?([0-9a-f]{6})$/i.exec(value.trim())?.[1];
  return hex ? `#${hex.toUpperCase()}` : "";
}
/** La plateforme écrit en blanc sur la barre et les boutons : en dessous de 4,5:1, le texte se lit mal. */
export const isHardToRead = (key: BrandElement, value: string) => (key === "navigation" || key === "button") && Boolean(hexOf(value)) && contrastRatio(hexOf(value), "#FFFFFF") < 4.5;

/** Largeur et hauteur d'un PNG, lues dans son en-tête ; `null` si ce n'en est pas un. */
export function pngSize(image: string): { width: number; height: number } | null {
  if (!image.startsWith("data:image/png;base64,")) return null;
  try {
    const head = atob(image.slice(22, 54));
    if (!head.startsWith("\x89PNG") || head.length < 24) return null;
    const at = (i: number) => [0, 1, 2, 3].reduce((n, k) => n * 256 + head.charCodeAt(i + k), 0);
    return at(16) && at(20) ? { width: at(16), height: at(20) } : null;
  } catch {
    return null;
  }
}
/** Ce que SailPoint refuserait dans ce fichier. */
export function logoProblem(image: string, bytes: number): "notPng" | "tooBig" | "tooWide" | null {
  const size = pngSize(image);
  return !size ? "notPng" : bytes >= LOGO_MAX_BYTES ? "tooBig" : size.width / size.height > LOGO_MAX_RATIO ? "tooWide" : null;
}

const element = (key: BrandElement, question: string): SpecBrandElement => ({ key, light: "", dark: "", platform: "", ...point("toConfirm", question) });

/** Une marque à remplir. Le badge d'environnement n'existe que sur celle par défaut. */
export function newBrand(id: string, name: string, t: TFunction): SpecBrand {
  const isDefault = id === "standard-default";
  return {
    id,
    name,
    who: isDefault ? t("specifications.draft.branding.others") : "",
    address: "",
    platform: "",
    logos: { light: "", dark: "" },
    elements: [...LOOKS, ...WORDS].filter((k) => isDefault || k !== "badge").map((k) => element(k, t(`specifications.standard.branding.${k}`))),
    ...point("toConfirm", t("specifications.standard.branding.who")),
  };
}
export const standardBranding = (t: TFunction): SpecBrand[] => [newBrand("standard-default", t("specifications.standard.branding.name"), t)];

export function brandingFromTenant(facts: TenantFacts, t: TFunction): SpecBrand[] {
  if (!facts.branding?.length) return standardBranding(t);
  const d = (key: string, params?: Record<string, string>) => t(`specifications.draft.branding.${key}`, params);
  const attribute = facts.attributes.find((a) => a.key.toLowerCase() === "brand");
  const filledBy = attribute ? facts.profiles.filter((p) => attribute.rules[p.id]).map((p) => p.name) : [];
  return facts.branding.map((b): SpecBrand => {
    const isDefault = b.name.toLowerCase() === "default";
    const noDark = !b.darkLogo && !Object.values(b.dark).some(Boolean);
    const row = (key: BrandElement, light: string, dark: string, platform: string, questions: (string | false | null)[]): SpecBrandElement => {
      const question = questions.filter(Boolean).join(" ");
      return { key, light, dark, platform, ...(question ? point("toConfirm", question) : point("read")) };
    };
    const colour = (key: "navigation" | "button" | "link", platform: string) => {
      const [light, dark] = [b.light[key], b.dark[key]];
      return row(key, light, dark, platform, [!light && d("askColour"), (isHardToRead(key, light) || isHardToRead(key, dark)) && d("askContrast"), !dark && !noDark && d("askDarkColour")]);
    };
    return {
      id: `isc:${isDefault ? "default" : b.name}`,
      name: isDefault ? t("specifications.standard.branding.name") : b.name,
      who: isDefault ? d("others") : d("who", { value: b.name }),
      address: isDefault && facts.host ? `https://${facts.host}` : "",
      platform: [`name: ${b.name}`, !isDefault && filledBy.length > 0 && `brand: ${filledBy.join(", ")}`].filter(Boolean).join("\n"),
      logos: { light: b.logo?.image ?? "", dark: b.darkLogo?.image ?? "" },
      elements: [
        row("logo", b.logo?.file ?? "", b.darkLogo?.file ?? "", "standardLogoURL, darkStandardLogoURL", [
          !b.logo && d("askLogo"),
          ((b.logo && !b.logo.image) || (b.darkLogo && !b.darkLogo.image)) && d("askFile"),
          noDark ? d("askDark") : !b.darkLogo && d("askDarkLogo"),
        ]),
        colour("navigation", "navigationColor, darkNavigationColor"),
        colour("button", "actionButtonColor, darkActionButtonColor"),
        colour("link", "activeLinkColor, darkActiveLinkColor"),
        row("product", b.productName, "", "productName", [!b.productName && d("askProduct")]),
        row("message", b.message, "", "loginInformationalMessage", [!b.message && d("askMessage")]),
        row("sender", b.sender, "", "emailFromAddress", [!b.sender && d("askSender")]),
        ...(isDefault ? [element("badge", t("specifications.standard.branding.badge"))] : []),
      ],
      ...(isDefault ? point("read") : point("toConfirm", [!filledBy.length && d("askAttribute"), d("askAddress")].filter(Boolean).join(" "))),
    };
  });
}

const keyOf = (b: SpecBrand) => b.id.replace(/^(isc:|standard-)/, "");
export const isReplaceableBrand = (b: SpecBrand) => /^(isc:|standard-)/.test(b.id);

/** Relecture : ce qui n'a pas changé garde son état, ce que l'API ne donne pas (badge, adresse d'une marque) garde sa réponse. */
export function mergeBranding(current: SpecBrand[], read: SpecBrand[]): SpecBrand[] {
  // Une marque du modèle dans une lecture : rien n'a été lu.
  if (read.some((b) => b.id.startsWith("standard-"))) return current.length ? current : read;
  const fresh = read.map((b) => {
    const mine = current.find((c) => isReplaceableBrand(c) && keyOf(c) === keyOf(b));
    if (!mine) return b;
    const logos = { ...b.logos };
    const elements = b.elements.map((e) => {
      const old = elementOf(mine, e.key);
      if (!old) return e;
      if (e.key === "badge") return old;
      if (e.key === "logo") {
        const kept = (["light", "dark"] as const).filter((m) => e[m] && !b.logos[m] && mine.logos[m]);
        // Téléchargement refusé : le fichier ajouté à la main reste, avec sa réponse.
        if (kept.length) {
          for (const m of kept) logos[m] = mine.logos[m];
          const other = kept.length === 2 ? undefined : kept[0] === "light" ? "dark" : "light";
          return !other || (old[other] === e[other] && mine.logos[other] === b.logos[other]) ? old : { ...e, [kept[0]]: old[kept[0]] };
        }
        if (mine.logos.light !== b.logos.light || mine.logos.dark !== b.logos.dark) return e;
      }
      return mine.id === b.id && old.light === e.light && old.dark === e.dark ? { ...old, platform: e.platform } : e;
    });
    const address = b.address || mine.address;
    const same = mine.id === b.id && mine.who === b.who && mine.address === address;
    return { ...b, logos, elements, address, ...(same ? { status: mine.status, question: mine.question, owner: mine.owner } : {}) };
  });
  return [...fresh, ...current.filter((c) => !isReplaceableBrand(c))];
}

/** Ce qui a été trouvé, pour la revue d'une lecture. */
export function brandingFinding(facts: TenantFacts): [string, string] {
  const brands = facts.branding ?? [];
  return ["branding", brands.length ? `${brands.length}: ${brands.map((b) => b.productName || b.name).join(", ")}` : "0"];
}

/** Les logos d'une marque sur le fond où ils se voient. Couleurs fixes : une page se lit sur fond blanc. */
export function logosSvg(brand: SpecBrand): { svg: string; width: number; height: number } | null {
  const dark = hexOf(elementOf(brand, "navigation")?.dark ?? "") || DARK_PAGE;
  const shown = ([[brand.logos.light, "#FFFFFF"], [brand.logos.dark, dark]] as const).filter(([image]) => pngSize(image));
  if (!shown.length) return null;
  const [box, height] = [310, 84];
  const width = box * shown.length + 20 * (shown.length - 1);
  const boxes = shown.map(([image, fill], i) => {
    const x = i * (box + 20);
    return `<rect x="${x + 0.5}" y="0.5" width="${box - 1}" height="${height - 1}" rx="8" fill="${fill}" stroke="#cbd5e1"/><image x="${x + 20}" y="16" width="${box - 40}" height="${height - 32}" preserveAspectRatio="xMidYMid meet" href="${xml(image)}"/>`;
  });
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${boxes.join("")}</svg>`, width, height };
}

/** Couleurs de l'aperçu ; `""` : la plateforme garde la sienne, que l'on ne connaît pas. */
export function previewColours(brand: SpecBrand, mode: "light" | "dark") {
  const of = (key: BrandElement) => hexOf(elementOf(brand, key)?.[mode] ?? "");
  // Sans logo sombre, SailPoint montre le clair sur un fond blanc.
  const darkLogo = mode === "dark" && Boolean(brand.logos.dark);
  return { page: mode === "dark" ? DARK_PAGE : "#FFFFFF", ink: mode === "dark" ? "#E8EBF2" : "#0B1020", navigation: of("navigation"), button: of("button"), link: of("link"), logo: darkLogo ? brand.logos.dark : brand.logos.light, plate: darkLogo ? "transparent" : "#FFFFFF" };
}
