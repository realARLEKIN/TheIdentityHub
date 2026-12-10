import { SectionTabs } from "@/components/SectionTabs";
import { SETTINGS_TABS } from "@/lib/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Download, Upload, X } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useQueryClient } from "@tanstack/react-query";
import { useClients } from "@/hooks/useClients";
import { useSolutions } from "@/hooks/useSolutions";
import { useAuthMethods } from "@/hooks/useAuthMethods";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useAllDashboards } from "@/hooks/useDashboards";
import { useBulkScenarios } from "@/hooks/useBulkOperations";
import { useFlowMatrixTemplates } from "@/hooks/useFlowMatrixTemplates";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SortableTableHead, useTableSort } from "@/components/SortableTableHead";
import { ApiError, applyImport, exportPackage, previewImport } from "@/lib/api";
import type { ExportPackage, ImportDecision, ImportDecisions, ImportPreviewItem, Pack, PackManifest } from "@/lib/types";

/**
 * Barre d'action collée en bas de la zone de contenu, juste au-dessus de la console.
 *
 * Les marges négatives annulent le `p-6` du `<main>` : la barre va d'un bord à l'autre et se
 * lit comme une SECTION dédiée, et non comme un bandeau flottant au milieu du contenu.
 *
 * `-bottom-6` (et non `bottom-0`) est mesuré, pas décoratif : le point d'ancrage d'un élément
 * collant est le cadre de défilement RÉDUIT du rembourrage du conteneur. Avec `bottom-0`, la
 * barre se figeait 24 px trop haut et les cartes continuaient de défiler dans cette bande,
 * sous elle. Le décalage négatif compense exactement le `pb-6` du `<main>`.
 *
 * Fond opaque, et non translucide : derrière une barre semi-transparente, le texte des cartes
 * qui défile reste lisible par transparence et brouille le bouton.
 */
const BARRE_ACTIONS =
  "sticky -bottom-6 z-10 -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-3 border-t bg-background px-6 pt-3 pb-6";

/** Les natures d'objet qu'un package peut transporter, dans l'ordre d'affichage du panier. */
const TYPES_EXPORT = ["client", "solution", "authMethod", "dashboard", "flowMatrixTemplate", "bulkScenario"] as const;
type TypeExport = (typeof TYPES_EXPORT)[number];

/** Un objet proposé à l'ajout, ou déjà posé dans le panier. */
type ItemExport = {
  id: string;
  label: string;
  /** Description propre de l'objet, quand il en porte une. */
  description?: string | null;
  /** Ce qui LÈVE L'AMBIGUÏTÉ : solution de rattachement, décomptes, URL… */
  meta?: string;
};

/**
 * Repli du texte pour la recherche : minuscules et SANS accents.
 *
 * Les noms d'objets sont saisis en français (« Vue conformité ») mais se cherchent volontiers
 * au clavier sans accent. Sans ce repli, « conformite » ne trouvait rien et la table semblait
 * vide à tort.
 */
function sansAccent(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Une dépendance entraînée par le panier : non retirable, mais toujours justifiée. */
type Entrainee = { type: TypeExport; label: string; raison: string };

/**
 * Panneau d'export — « panier ».
 *
 * L'écran affichait auparavant CINQ listes cochables, tout le contenu de la base d'un coup. Deux
 * défauts : il fallait parcourir des listes entières pour cocher deux objets, et les catégories
 * se déformaient les unes les autres — cocher « tout sélectionner » sur les Solutions faisait
 * disparaître le pied de page des Méthodes d'authentification, puisqu'elles devenaient toutes
 * entraînées et qu'il n'y restait donc plus rien à choisir.
 *
 * On inverse : plus rien n'est affiché par défaut, on AJOUTE au panier ce qu'on veut emporter,
 * via un type puis une recherche. Les dépendances restent automatiques et sont listées à part —
 * ce sont des conséquences du panier, pas des cases grisées perdues au milieu des choix.
 */
function ExportPanel() {
  const { t } = useTranslation();
  const { data: authMethods } = useAuthMethods();
  const { data: solutions } = useSolutions();
  const { data: clients } = useClients();
  const { data: environments } = useEnvironnements();
  const { data: dashboards } = useAllDashboards();
  const { data: flowMatrixTemplates } = useFlowMatrixTemplates();
  const { data: bulkScenarios } = useBulkScenarios();

  // Une liste ORDONNÉE d'ajouts, et non cinq ensembles séparés : le panier se relit dans
  // l'ordre où il a été constitué, et le regroupement par type n'est qu'un affichage.
  const [panier, setPanier] = useState<{ type: TypeExport; id: string }[]>([]);
  const [typeActif, setTypeActif] = useState<TypeExport>("client");
  const [filtre, setFiltre] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  const libelleType: Record<TypeExport, string> = {
    client: t("admin.importExport.export.clientsTitle"),
    solution: t("admin.importExport.export.solutionsTitle"),
    authMethod: t("admin.importExport.export.authMethodsTitle"),
    dashboard: t("admin.importExport.export.dashboardsTitle"),
    flowMatrixTemplate: t("admin.importExport.export.flowMatrixTemplatesTitle"),
    bulkScenario: t("admin.importExport.export.bulkScenariosTitle"),
  };

  const environnementsByClient = useMemo(() => {
    const map = new Map<string, number>();
    for (const env of environments ?? []) {
      map.set(env.clientId, (map.get(env.clientId) ?? 0) + 1);
    }
    return map;
  }, [environments]);

  const catalogue: Record<TypeExport, ItemExport[]> = useMemo(
    () => ({
      client: (clients ?? []).map((c) => {
        const envCount = environnementsByClient.get(c.id) ?? 0;
        return {
          id: c.id,
          label: c.name,
          description: c.description,
          meta: envCount > 0 ? t("clients.environmentCount", { count: envCount }) : undefined,
        };
      }),
      solution: (solutions ?? []).map((s) => ({ id: s.id, label: s.name, meta: s.formatUrlApi })),
      authMethod: (authMethods ?? []).map((am) => ({ id: am.id, label: am.name })),
      // La solution D'ABORD : deux tableaux de bord peuvent porter le même nom sur deux
      // solutions différentes, le nom seul ne suffit donc pas à savoir lequel on emporte.
      dashboard: (dashboards ?? []).map((d) => ({
        id: d.id,
        label: d.name,
        description: d.description,
        meta: [solutions?.find((s) => s.id === d.solutionId)?.name, t("dashboards.widgetCount", { count: d.widgetIds.length })]
          .filter(Boolean)
          .join(" · "),
      })),
      flowMatrixTemplate: (flowMatrixTemplates ?? []).map((tpl) => ({
        id: tpl.id,
        label: tpl.name,
        description: tpl.description,
        meta: t("flowMatrixTemplates.counts", {
          zones: tpl.counts.zones,
          systems: tpl.counts.systems,
          connections: tpl.counts.connections,
        }),
      })),
      // Un scénario n'appartient à aucune solution : il emporte celles de ses étapes.
      bulkScenario: (bulkScenarios ?? []).map((sc) => ({
        id: sc.id,
        label: sc.name,
        description: sc.description,
        meta: t("bulk.stepCount", { count: sc.steps.length }),
      })),
    }),
    [authMethods, bulkScenarios, clients, dashboards, environnementsByClient, flowMatrixTemplates, solutions, t]
  );

  const idsParType = useMemo(() => {
    const map: Record<TypeExport, Set<string>> = {
      client: new Set(),
      solution: new Set(),
      bulkScenario: new Set(),
      authMethod: new Set(),
      dashboard: new Set(),
      flowMatrixTemplate: new Set(),
    };
    for (const entree of panier) map[entree.type].add(entree.id);
    return map;
  }, [panier]);

  // Un Client au panier entraîne ses Environnements (sans credentials), qui entraînent leurs
  // Solutions, qui entraînent enfin leurs AuthMethods. Un tableau de bord entraîne lui aussi sa
  // Solution : sans elle, il n'aurait rien à quoi se rattacher à l'import. En revanche il
  // n'entraîne PAS le catalogue d'appels de cette solution, pour qu'un lot de tableaux de bord
  // puisse se diffuser seul. Les deux origines sont tracées séparément : une dépendance dont on
  // ne sait pas d'où elle vient est une surprise dans le package.
  const solutionsRequiredByClient = useMemo(() => {
    const ids = new Set<string>();
    for (const env of environments ?? []) {
      if (idsParType.client.has(env.clientId)) ids.add(env.solutionId);
    }
    return ids;
  }, [environments, idsParType]);

  const solutionsRequiredByDashboard = useMemo(() => {
    const ids = new Set<string>();
    for (const d of dashboards ?? []) {
      if (idsParType.dashboard.has(d.id)) ids.add(d.solutionId);
    }
    return ids;
  }, [dashboards, idsParType]);

  const requiredSolutionIds = useMemo(
    () => new Set([...solutionsRequiredByClient, ...solutionsRequiredByDashboard]),
    [solutionsRequiredByClient, solutionsRequiredByDashboard]
  );

  const effectiveSolutionIds = useMemo(
    () => new Set([...idsParType.solution, ...requiredSolutionIds]),
    [idsParType, requiredSolutionIds]
  );

  const requiredAuthMethodIds = useMemo(() => {
    const ids = new Set<string>();
    for (const sol of solutions ?? []) {
      if (effectiveSolutionIds.has(sol.id)) ids.add(sol.authMethodId);
    }
    return ids;
  }, [solutions, effectiveSolutionIds]);

  const includedEnvironnementsCount = useMemo(
    () => (environments ?? []).filter((env) => idsParType.client.has(env.clientId)).length,
    [environments, idsParType]
  );

  /** Ce que le panier emporte SANS qu'on l'ait demandé — listé nommément, avec sa raison. */
  const entrainees: Entrainee[] = useMemo(() => {
    const out: Entrainee[] = [];
    for (const sol of solutions ?? []) {
      if (!requiredSolutionIds.has(sol.id) || idsParType.solution.has(sol.id)) continue;
      out.push({
        type: "solution",
        label: sol.name,
        raison: solutionsRequiredByClient.has(sol.id)
          ? t("admin.importExport.export.requiredByClient")
          : t("admin.importExport.export.requiredByDashboard"),
      });
    }
    for (const am of authMethods ?? []) {
      if (!requiredAuthMethodIds.has(am.id) || idsParType.authMethod.has(am.id)) continue;
      out.push({ type: "authMethod", label: am.name, raison: t("admin.importExport.export.requiredBySolution") });
    }
    return out;
  }, [
    authMethods,
    idsParType,
    requiredAuthMethodIds,
    requiredSolutionIds,
    solutions,
    solutionsRequiredByClient,
    t,
  ]);

  /**
   * Les objets du type courant, filtrés par le champ de recherche.
   *
   * Le filtre porte sur le nom, la description ET la précision (solution de rattachement,
   * URL…) : on cherche aussi bien « le tableau de bord de telle solution » que par son nom.
   */
  const visibles = useMemo(() => {
    const requete = sansAccent(filtre.trim());
    const items = catalogue[typeActif];
    if (!requete) return items;
    return items.filter((item) =>
      [item.label, item.description, item.meta].some((field) => field && sansAccent(field).includes(requete))
    );
  }, [catalogue, filtre, typeActif]);

  // Même tri que les tables de Supervision : le composant est partagé, le geste est donc
  // le même partout (premier clic croissant, clic suivant inversé, valeurs vides en bas).
  const { lignes: lignesTriees, sort, trier } = useTableSort(visibles, {
    name: (item: ItemExport) => item.label,
    description: (item: ItemExport) => item.description ?? "",
  });

  const ajoutables = visibles.filter((item) => !idsParType[typeActif].has(item.id));
  const toutAjoute = visibles.length > 0 && ajoutables.length === 0;
  const partiellementAjoute = ajoutables.length > 0 && ajoutables.length < visibles.length;

  function ajouter(type: TypeExport, id: string) {
    setPanier((prev) => (prev.some((e) => e.type === type && e.id === id) ? prev : [...prev, { type, id }]));
  }

  function retirer(type: TypeExport, id: string) {
    setPanier((prev) => prev.filter((e) => !(e.type === type && e.id === id)));
  }

  /**
   * Case d'en-tête : commute TOUT ce que la table montre, filtre compris.
   *
   * Elle porte le « tout ajouter » sans bouton dédié — c'est le geste habituel d'une table
   * cochable, et il ne trahit pas : la case est en tête d'une liste filtrée, emporter en
   * plus ce que le filtre masque serait une surprise. Rien de ce qui est hors filtre n'est
   * retiré non plus, pour la même raison.
   */
  function commuterVisibles(type: TypeExport) {
    if (toutAjoute) {
      const aRetirer = new Set(visibles.map((item) => item.id));
      setPanier((prev) => prev.filter((e) => !(e.type === type && aRetirer.has(e.id))));
      return;
    }
    setPanier((prev) => [...prev, ...ajoutables.map((item) => ({ type, id: item.id }))]);
  }

  const totalSelected =
    idsParType.client.size +
    idsParType.dashboard.size +
    idsParType.flowMatrixTemplate.size +
    idsParType.bulkScenario.size +
    effectiveSolutionIds.size +
    new Set([...idsParType.authMethod, ...requiredAuthMethodIds]).size;

  // Export en pack du marché : manifeste autour du package ; jamais de client (données d'un client).
  const [enPack, setEnPack] = useState(false);
  const [manifeste, setManifeste] = useState({ key: "", name: "", version: "1.0.0", publisher: "", description: "" });
  const manifesteValide =
    /^[a-z0-9][a-z0-9-]{1,62}$/.test(manifeste.key) && /^\d+\.\d+\.\d+$/.test(manifeste.version) && manifeste.name.trim() !== "" && manifeste.publisher.trim() !== "";
  const packImpossible = enPack && (idsParType.client.size > 0 || !manifesteValide);

  async function onExport() {
    setIsExporting(true);
    try {
      const pkg = await exportPackage({
        authMethodIds: Array.from(new Set([...idsParType.authMethod, ...requiredAuthMethodIds])),
        solutionIds: Array.from(effectiveSolutionIds),
        clientIds: Array.from(idsParType.client),
        dashboardIds: Array.from(idsParType.dashboard),
        flowMatrixTemplateIds: Array.from(idsParType.flowMatrixTemplate),
        bulkScenarioIds: Array.from(idsParType.bulkScenario),
      });
      const content = enPack ? { format: "identityhub-pack", manifest: { ...manifeste, tags: [] }, package: pkg } : pkg;
      const blob = new Blob([JSON.stringify(content, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = enPack ? `${manifeste.key}-${manifeste.version}.json` : `identityhub-package-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(t("admin.importExport.export.downloadSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.importExport.export.downloadFailed"));
    } finally {
      setIsExporting(false);
    }
  }

  const typesAuPanier = TYPES_EXPORT.filter((type) => idsParType[type].size > 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("admin.importExport.export.addTitle")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("admin.importExport.export.addHint")}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            {/* `flex flex-col gap-1` et non `space-y-*` : le Select de Base UI pose un champ
                caché en fin de liste, sur lequel la marge d'espacement irait se poser — le
                contrôle visible se retrouvait alors désaligné de quelques pixels. */}
            <div className="flex flex-col gap-1">
              <Label>{t("admin.importExport.export.typeLabel")}</Label>
              <SearchableSelect aria-label={t("admin.importExport.export.typeLabel")}
                className="w-56"
                value={typeActif}
                onValueChange={(v) => {
                  if (!v) return;
                  setTypeActif(v as TypeExport);
                  // Le filtre appartient à la liste affichée : le garder d'un type à l'autre
                  // ferait apparaître une table vide sans qu'on comprenne pourquoi.
                  setFiltre("");
                }}
                options={TYPES_EXPORT.map((type) => ({ value: type, label: libelleType[type] }))}
              />
            </div>
            <div className="flex min-w-64 flex-1 flex-col gap-1">
              <Label htmlFor="export-filtre">{t("admin.importExport.export.filterLabel")}</Label>
              <Input
                id="export-filtre"
                value={filtre}
                onChange={(e) => setFiltre(e.target.value)}
                placeholder={t("admin.importExport.export.filterPlaceholder")}
              />
            </div>
          </div>

          {/* La table défile au-delà d'une certaine hauteur : un type chargé (des dizaines de
              clients) repousserait sinon le panier et le bouton d'export hors de l'écran. */}
          <div className="max-h-80 overflow-y-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    {visibles.length > 0 && (
                      <Checkbox
                        checked={toutAjoute}
                        indeterminate={partiellementAjoute}
                        onCheckedChange={() => commuterVisibles(typeActif)}
                        aria-label={t("admin.importExport.export.addAll")}
                      />
                    )}
                  </TableHead>
                  <SortableTableHead sortKey="name" sort={sort} onSort={trier}>
                    {t("admin.importExport.export.tableName")}
                  </SortableTableHead>
                  <SortableTableHead sortKey="description" sort={sort} onSort={trier}>
                    {t("admin.importExport.export.tableDescription")}
                  </SortableTableHead>
                  <TableHead>{t("admin.importExport.export.tableDetails")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-sm text-muted-foreground">
                      {catalogue[typeActif].length === 0
                        ? t("admin.importExport.export.typeEmpty")
                        : t("admin.importExport.export.noMatch")}
                    </TableCell>
                  </TableRow>
                )}
                {lignesTriees.map((item) => {
                  const auPanier = idsParType[typeActif].has(item.id);
                  return (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer"
                      onClick={() => (auPanier ? retirer(typeActif, item.id) : ajouter(typeActif, item.id))}
                    >
                      <TableCell>
                        {/* La case reste un vrai contrôle (focus clavier, espace), mais son
                            clic est retenu ici : sans cela il remonterait à la ligne, qui
                            commuterait une seconde fois et annulerait le geste. */}
                        <div onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={auPanier}
                            onCheckedChange={() =>
                              auPanier ? retirer(typeActif, item.id) : ajouter(typeActif, item.id)
                            }
                            aria-label={item.label}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="font-medium">{item.label}</TableCell>
                      <TableCell className="text-muted-foreground">{item.description || "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{item.meta || "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-base">
            {t("admin.importExport.export.cartTitle")}
            {panier.length > 0 && <span className="ml-2 text-sm text-muted-foreground tabular-nums">{panier.length}</span>}
          </CardTitle>
          {panier.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setPanier([])}>
              {t("admin.importExport.export.clearCart")}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {panier.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("admin.importExport.export.cartEmpty")}</p>
          ) : (
            <div className="grid items-start gap-4 @3xl:grid-cols-2 @6xl:grid-cols-3">
              {typesAuPanier.map((type) => (
                <div key={type} className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    {libelleType[type]}
                    <span className="ml-1.5 tabular-nums">{idsParType[type].size}</span>
                  </p>
                  {panier
                    .filter((e) => e.type === type)
                    .map((entree) => {
                      const item = catalogue[type].find((i) => i.id === entree.id);
                      if (!item) return null;
                      return (
                        <div
                          key={entree.id}
                          className="flex items-center gap-2 rounded-md border py-1 pr-1 pl-2.5 text-sm"
                        >
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {item.meta && <span className="shrink-0 text-xs text-muted-foreground">{item.meta}</span>}
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => retirer(type, entree.id)}
                            aria-label={t("admin.importExport.export.remove")}
                          >
                            <X />
                          </Button>
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {(entrainees.length > 0 || includedEnvironnementsCount > 0) && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t("admin.importExport.export.autoTitle")}</CardTitle>
            <p className="text-xs text-muted-foreground">{t("admin.importExport.export.autoHint")}</p>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {includedEnvironnementsCount > 0 && (
              <Badge variant="secondary" className="font-normal">
                {t("admin.importExport.export.includedEnvironments", { count: includedEnvironnementsCount })}
              </Badge>
            )}
            {entrainees.map((dep) => (
              <Badge key={`${dep.type}:${dep.label}`} variant="secondary" className="font-normal">
                {dep.label}
                <span className="ml-1.5 text-muted-foreground">{dep.raison}</span>
              </Badge>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Barre d'action collée au bas de la zone défilante : le panier peut être long, le
          bouton d'export ne doit jamais sortir de l'écran. */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
          <div>
            <CardTitle className="text-base">{t("admin.importExport.export.packTitle")}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t("admin.importExport.export.packHint")}</p>
          </div>
          <Switch checked={enPack} onCheckedChange={setEnPack} aria-label={t("admin.importExport.export.packTitle")} />
        </CardHeader>
        {enPack && (
          <CardContent className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
            {(["name", "key", "version", "publisher"] as const).map((field) => (
              <div key={field} className="space-y-1">
                <Label htmlFor={`pack-${field}`}>{t(`admin.importExport.export.packFields.${field}`)}</Label>
                <Input id={`pack-${field}`} value={manifeste[field]} onChange={(e) => setManifeste((m) => ({ ...m, [field]: e.target.value }))} />
              </div>
            ))}
            <div className="space-y-1 @2xl:col-span-2">
              <Label htmlFor="pack-description">{t("admin.importExport.export.packFields.description")}</Label>
              <Textarea id="pack-description" value={manifeste.description} onChange={(e) => setManifeste((m) => ({ ...m, description: e.target.value }))} />
            </div>
            {idsParType.client.size > 0 && (
              <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm @2xl:col-span-2">{t("admin.importExport.export.packNoClients")}</p>
            )}
          </CardContent>
        )}
      </Card>

      <div className={BARRE_ACTIONS}>
        <Button onClick={onExport} disabled={totalSelected === 0 || isExporting || packImpossible}>
          <Download /> {t("admin.importExport.export.downloadButton", { count: totalSelected })}
        </Button>
      </div>
    </div>
  );
}

function ImportPanel({ initialPack }: { initialPack?: Pack }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const DECISION_LABELS: Record<ImportDecision, string> = {
    skip: t("admin.importExport.import.decisions.skip"),
    overwrite: t("admin.importExport.import.decisions.overwrite"),
    duplicate: t("admin.importExport.import.decisions.duplicate"),
  };

  const TYPE_LABELS = {
    authMethod: t("search.types.authMethod"),
    solution: t("search.types.solution"),
    client: t("search.types.client"),
    environment: t("search.types.environnement"),
    apiCapability: t("admin.importExport.types.apiCapability"),
    apiRequest: t("admin.importExport.types.apiRequest"),
    apiSequence: t("admin.importExport.types.apiSequence"),
    dashboard: t("admin.importExport.types.dashboard"),
    procedure: t("admin.importExport.types.procedure"),
    flowMatrixTemplate: t("admin.importExport.types.flowMatrixTemplate"),
    bulkScenario: t("admin.importExport.types.bulkScenario"),
  } as const;

  const [pkg, setPkg] = useState<ExportPackage | null>(null);
  const [preview, setPreview] = useState<ImportPreviewItem[] | null>(null);
  const [decisions, setDecisions] = useState<ImportDecisions>({});
  const [isApplying, setIsApplying] = useState(false);
  // Pack du marché en cours d'installation : sa version est notée à l'application.
  const [packManifest, setPackManifest] = useState<PackManifest | null>(null);

  // Trier par type regroupe les objets d'une même nature ; par statut, isole les conflits
  // à arbitrer — c'est l'usage réel de cette table.
  const { lignes, sort, trier } = useTableSort(preview ?? [], {
    type: (i) => TYPE_LABELS[i.type],
    name: (i) => i.name,
    status: (i) => i.status,
  });

  async function onFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      await charger(JSON.parse(await file.text()));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.importExport.import.invalidFile"));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  /** Package d'export, ou pack du marché (manifeste + package) : l'aperçu est le même. */
  async function charger(parsed: ExportPackage | Pack) {
    const pack = "manifest" in parsed && parsed.format === "identityhub-pack" ? parsed : null;
    const content = pack ? pack.package : (parsed as ExportPackage);
    const items = await previewImport(content);
    setPkg(content);
    setPackManifest(pack?.manifest ?? null);
    setPreview(items);
    const defaults: ImportDecisions = {};
    for (const item of items) {
      if (item.status === "conflict") defaults[`${item.type}:${item.ref}`] = "skip";
    }
    setDecisions(defaults);
  }

  // Arrivée depuis le marché (Solutions › Packs) : le pack choisi est déjà chargé.
  const packInitialCharge = useRef(false);
  useEffect(() => {
    if (!initialPack || packInitialCharge.current) return;
    packInitialCharge.current = true;
    charger(initialPack).catch((err) => toast.error(err instanceof ApiError ? err.message : t("admin.importExport.import.invalidFile")));
  }, [initialPack]); // eslint-disable-line react-hooks/exhaustive-deps

  function setDecision(key: string, decision: ImportDecision) {
    setDecisions((prev) => ({ ...prev, [key]: decision }));
  }

  async function onApply() {
    if (!pkg) return;
    setIsApplying(true);
    try {
      const result = await applyImport(pkg, decisions, packManifest ?? undefined);
      toast.success(
        t("admin.importExport.import.importSuccess", {
          created: result.created,
          updated: result.updated,
          skipped: result.skipped,
          duplicated: result.duplicated,
        })
      );
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      queryClient.invalidateQueries({ queryKey: ["solutions"] });
      queryClient.invalidateQueries({ queryKey: ["auth-methods"] });
      queryClient.invalidateQueries({ queryKey: ["environments"] });
      queryClient.invalidateQueries({ queryKey: ["dashboards"] });
      queryClient.invalidateQueries({ queryKey: ["procedures"] });
      queryClient.invalidateQueries({ queryKey: ["procedure-tags"] });
      queryClient.invalidateQueries({ queryKey: ["bulk-scenarios"] });
      queryClient.invalidateQueries({ queryKey: ["pack-registry"] });
      queryClient.invalidateQueries({ queryKey: ["platform-kits"] });
      setPkg(null);
      setPackManifest(null);
      setPreview(null);
      setDecisions({});
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.importExport.import.importFailed"));
    } finally {
      setIsApplying(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-6">
          <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
            <Upload /> {t("admin.importExport.import.chooseFile")}
          </Button>
          <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={onFileSelected} />
          {packManifest && (
            <span className="rounded-md border border-primary/30 bg-primary/5 px-2 py-1 text-sm">
              {t("admin.importExport.import.packBanner", { name: packManifest.name, version: packManifest.version, publisher: packManifest.publisher })}
            </span>
          )}
          {pkg ? (
            <span className="text-sm text-muted-foreground">
              {t("admin.importExport.import.summary", {
                authMethods: pkg.authMethods.length,
                solutions: pkg.solutions.length,
                clients: pkg.clients.length,
                environments: pkg.environments.length,
              })}
            </span>
          ) : (
            // Sans fichier chargé, la carte n'affichait qu'un bouton isolé : on rappelle ce
            // qu'on attend plutôt que de laisser l'espace muet.
            <span className="text-sm text-muted-foreground">{t("admin.importExport.import.chooseFileHint")}</span>
          )}
        </CardContent>
      </Card>

      {preview && preview.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("admin.importExport.import.previewTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableTableHead sortKey="type" sort={sort} onSort={trier}>
                    {t("admin.importExport.import.table.type")}
                  </SortableTableHead>
                  <SortableTableHead sortKey="name" sort={sort} onSort={trier}>
                    {t("admin.importExport.import.table.name")}
                  </SortableTableHead>
                  <SortableTableHead sortKey="status" sort={sort} onSort={trier}>
                    {t("admin.importExport.import.table.status")}
                  </SortableTableHead>
                  <TableHead>{t("admin.importExport.import.table.action")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lignes.map((item) => {
                  const key = `${item.type}:${item.ref}`;
                  return (
                    <TableRow key={key}>
                      <TableCell>{TYPE_LABELS[item.type]}</TableCell>
                      <TableCell className="font-medium">{item.name}</TableCell>
                      <TableCell>
                        {item.status === "new" ? (
                          <Badge variant="secondary">{t("admin.importExport.import.statusNew")}</Badge>
                        ) : (
                          <Badge className="bg-warning/10 text-warning">
                            {t("admin.importExport.import.statusConflict")}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {item.status === "conflict" ? (
                          <SearchableSelect aria-label={t("a11y.conflictDecision", { name: item.name ?? "" })}
                            value={decisions[key] ?? "skip"}
                            onValueChange={(v) => setDecision(key, (v || "skip") as ImportDecision)}
                            className="w-56"
                            options={(Object.keys(DECISION_LABELS) as ImportDecision[]).map((d) => ({
                              value: d,
                              label: DECISION_LABELS[d],
                            }))}
                          />
                        ) : (
                          <span className="text-sm text-muted-foreground">{t("admin.importExport.import.willBeCreated")}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {preview && (
        // Même barre collée que côté export : la table d'aperçu peut être longue.
        <div className={BARRE_ACTIONS}>
          <span className="text-sm text-muted-foreground">
            {t("admin.importExport.import.previewCount", {
              total: preview.length,
              conflicts: preview.filter((i) => i.status === "conflict").length,
            })}
          </span>
          <Button onClick={onApply} disabled={isApplying}>
            {t("admin.importExport.import.importButton")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function AdminImportExportPage() {
  const { t } = useTranslation();
  // Pack choisi sur le marché : la page s'ouvre sur l'import, pack chargé.
  const state = useLocation().state as { pack?: Pack; tab?: "import" } | null;
  const initialPack = state?.pack;
  useSetBreadcrumb([{ label: t("nav.settings"), href: "/admin/settings" }, { label: t("nav.importExport") }]);

  return (
    // Pleine largeur : la page était bridée à `max-w-3xl`, ce qui laissait la moitié de
    // l'écran vide et forçait cinq catégories dans une colonne unique. `@container` permet
    // aux cartes de se répartir selon la largeur RÉELLE de la zone de contenu (la barre
    // latérale peut être repliée), et non selon celle de la fenêtre.
    <div className="@container">
      <SectionTabs entries={SETTINGS_TABS} label={t("nav.settings")} />
      <PageHeader title={t("admin.importExport.title")} description={t("admin.importExport.description")} />

      <Tabs defaultValue={initialPack || state?.tab === "import" ? "import" : "export"}>
        <TabsList>
          <TabsTrigger value="export">{t("admin.importExport.tabExport")}</TabsTrigger>
          <TabsTrigger value="import">{t("admin.importExport.tabImport")}</TabsTrigger>
        </TabsList>
        <TabsContent value="export">
          <ExportPanel />
        </TabsContent>
        <TabsContent value="import">
          <ImportPanel initialPack={initialPack} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
