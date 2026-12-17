import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { notFound } from "../lib/httpError";
import { nomDeCopie } from "../lib/copyName";
import { dupliquerAuthMethod } from "./authMethodDuplicate.service";

/**
 * Duplication d'une Solution.
 *
 * RÈGLE : tout ce qui DÉCRIT la plateforme est copié ; rien de ce qui appartient à un client ne
 * l'est. La copie emporte donc le catalogue d'API (arbre de dossiers, requêtes, séquences), les
 * tableaux de bord et leurs widgets, et les procédures. Elle n'emporte JAMAIS les environnements :
 * ce sont des tenants de clients, avec leurs credentials chiffrés — dupliquer une Solution n'a
 * pas à faire apparaître un client sur une plateforme qu'il n'a pas.
 *
 * Méthode d'authentification, au choix de l'utilisateur :
 *  - `reuse`     : la copie PARTAGE la méthode de l'original (cas courant : même plateforme,
 *                  autre jeu de requêtes ou d'URL) ;
 *  - `duplicate` : la méthode est copiée aussi, et la copie de Solution s'y rattache — pour la
 *                  faire évoluer sans toucher à l'original (passer d'OAuth à un jeton personnel…).
 *
 * Les références internes sont REMAPPÉES vers les nouvelles lignes : le parent de chaque dossier,
 * le dossier de chaque requête, la requête de chaque étape de séquence, la sélection de widgets de
 * chaque tableau de bord. Une copie qui pointerait vers les objets de l'original paraîtrait
 * complète, puis exécuterait silencieusement les requêtes de l'autre Solution.
 *
 * Les rattachements aux CAPABILITIES sont conservés : la copie est une autre Solution, elle doit
 * implémenter les mêmes capabilities que l'original (ce n'est pas la duplication d'une requête au
 * sein de sa Solution, où deux implémenteurs de la même capability seraient un doublon).
 *
 * Tout ou rien, dans une transaction : une copie à moitié faite laisserait une Solution amputée
 * que personne n'a demandée.
 */

export type ChoixMethodeAuth = "reuse" | "duplicate";

/** Champs propres à une ligne, que la copie ne doit pas reprendre tels quels. */
function sansIdentite<T extends { id: string; createdAt: Date; updatedAt: Date }>(ligne: T) {
  const { id: _id, createdAt: _c, updatedAt: _u, ...reste } = ligne;
  return reste;
}

export async function dupliquerSolution(input: {
  sourceId: string;
  suffix: string;
  methodeAuth: ChoixMethodeAuth;
}): Promise<{
  solutionId: string;
  authMethodId: string;
  authMethodDuplicated: boolean;
  copied: { folders: number; requests: number; sequences: number; widgets: number; dashboards: number; procedures: number };
}> {
  return prisma.$transaction(
    async (tx) => {
      const source = await tx.solution.findUnique({ where: { id: input.sourceId } });
      if (!source) throw notFound("Solution");

      const authMethodId =
        input.methodeAuth === "duplicate"
          ? (await dupliquerAuthMethod(tx, source.authMethodId, input.suffix)).id
          : source.authMethodId;

      const name = await nomDeCopie(source.name, input.suffix, async (candidat) =>
        Boolean(await tx.solution.findFirst({ where: { name: candidat } }))
      );
      const solution = await tx.solution.create({
        data: {
          name,
          // Le logo est un fichier jamais supprimé par l'application : le partager est sûr.
          logo: source.logo,
          formatUrlTenant: source.formatUrlTenant,
          formatUrlApi: source.formatUrlApi,
          visualizer: source.visualizer,
          authMethodId,
        },
      });
      const solutionId = solution.id;

      // --- Dossiers : créés PARENTS D'ABORD. Les créer tous à la racine puis les rattacher
      // violerait l'index unique partiel des racines dès que deux sous-dossiers portent le même
      // nom sous des parents différents (`v1/Users`, `v2/Users`).
      const dossiers = await tx.apiRequestFolder.findMany({ where: { solutionId: source.id } });
      const dossierMap = new Map<string, string>();
      let aTraiter = dossiers;
      for (let passe = 0; aTraiter.length > 0 && passe <= dossiers.length; passe++) {
        const prets = aTraiter.filter((d) => !d.parentId || dossierMap.has(d.parentId));
        for (const d of prets) {
          const cree = await tx.apiRequestFolder.create({
            data: {
              ...sansIdentite(d),
              solutionId,
              parentId: d.parentId ? dossierMap.get(d.parentId)! : null,
            },
          });
          dossierMap.set(d.id, cree.id);
        }
        aTraiter = aTraiter.filter((d) => !dossierMap.has(d.id));
      }
      // Un dossier dont le parent est introuvable (base abîmée, boucle) : rangé à la racine plutôt
      // que perdu — la copie ne doit jamais avoir MOINS de contenu que l'original.
      for (const d of aTraiter) {
        const cree = await tx.apiRequestFolder.create({ data: { ...sansIdentite(d), solutionId, parentId: null } });
        dossierMap.set(d.id, cree.id);
      }

      // --- Requêtes : dossier remappé, capability conservée.
      const requetes = await tx.apiRequest.findMany({ where: { solutionId: source.id } });
      const requeteMap = new Map<string, string>();
      for (const r of requetes) {
        const cree = await tx.apiRequest.create({
          data: { ...sansIdentite(r), solutionId, folderId: r.folderId ? (dossierMap.get(r.folderId) ?? null) : null },
        });
        requeteMap.set(r.id, cree.id);
      }

      // --- Séquences : chaque étape pointe vers la COPIE de sa requête.
      const sequences = await tx.apiSequence.findMany({ where: { solutionId: source.id } });
      for (const s of sequences) {
        const etapes = (JSON.parse(s.steps) as { requestId: string }[]).map((etape) => ({
          ...etape,
          requestId: requeteMap.get(etape.requestId) ?? etape.requestId,
        }));
        await tx.apiSequence.create({ data: { ...sansIdentite(s), solutionId, steps: JSON.stringify(etapes) } });
      }

      // --- Widgets puis tableaux de bord, dont la sélection est remappée.
      const widgets = await tx.dashboardWidget.findMany({ where: { solutionId: source.id } });
      const widgetMap = new Map<string, string>();
      for (const w of widgets) {
        const cree = await tx.dashboardWidget.create({ data: { ...sansIdentite(w), solutionId } });
        widgetMap.set(w.id, cree.id);
      }
      const dashboards = await tx.dashboard.findMany({ where: { solutionId: source.id } });
      for (const d of dashboards) {
        const ids = (JSON.parse(d.widgetIds) as string[]).map((id) => widgetMap.get(id)).filter((id): id is string => !!id);
        await tx.dashboard.create({ data: { ...sansIdentite(d), solutionId, widgetIds: JSON.stringify(ids) } });
      }

      // --- Procédures.
      const procedures = await tx.procedure.findMany({ where: { solutionId: source.id } });
      for (const p of procedures) {
        await tx.procedure.create({ data: { ...sansIdentite(p), solutionId } });
      }

      return {
        solutionId,
        authMethodId,
        authMethodDuplicated: input.methodeAuth === "duplicate",
        copied: {
          folders: dossiers.length,
          requests: requetes.length,
          sequences: sequences.length,
          widgets: widgets.length,
          dashboards: dashboards.length,
          procedures: procedures.length,
        },
      };
    },
    // Un catalogue de plusieurs centaines de requêtes dépasse sans peine le délai par défaut
    // d'une transaction interactive (5 s), qui l'annulerait à mi-chemin.
    { timeout: 120_000, maxWait: 10_000 }
  );
}
