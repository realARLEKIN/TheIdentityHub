import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, Waypoints } from "lucide-react";
import { useDeleteConnexion, useFlowMatrices } from "@/hooks/useFlowMatrix";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { flowDiagramSvg, svgUrl } from "@/lib/specifications/diagram";
import { addressOf, flowPoint, portOf, type SpecMatrix } from "@/lib/specifications/document";
import { point, type Point, type SpecCluster, type Specification } from "@/lib/specifications/types";
import type { System } from "@/lib/types";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { NumberStepper } from "@/components/NumberStepper";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EditConnexionDialog } from "@/pages/clients/flow-matrix/ConnexionsPanel";
import { EditSystemeDialog } from "@/pages/clients/flow-matrix/SystemesPanel";
import { CommitField, PointEditor, StatusChip } from "./fields";

/** Le schéma tel qu'il sera dans le document : ce qu'on corrige ici est ce qui part au client. */
export function FlowDiagram({ matrix, className }: { matrix: SpecMatrix; className?: string }) {
  const { t } = useTranslation();
  const { data, error } = useQuery({ queryKey: ["specification-diagram", matrix], queryFn: () => flowDiagramSvg(matrix), enabled: matrix.systems.length > 0, staleTime: Infinity, gcTime: 60_000 });
  if (!matrix.systems.length) return <p className="py-12 text-center text-sm text-muted-foreground">{t("specifications.architecture.diagramEmpty")}</p>;
  if (error) return <p className="text-sm text-destructive">{t("specifications.architecture.diagramFailed")}</p>;
  if (!data) return <Skeleton className="h-72 w-full" />;
  return <img src={svgUrl(data.svg)} width={data.width} height={data.height} alt={t("specifications.architecture.diagram")} className={className} />;
}

function SystemCell({ system }: { system: System | undefined }) {
  if (!system) return "?";
  return <EditSystemeDialog matrixId={system.matrixId} system={system} trigger={<Button type="button" variant="link" size="inline" className="text-left whitespace-normal">{system.name}</Button>} />;
}

export function ArchitectureSection({ spec, matrix, update, onMatrix }: { spec: Specification; matrix: SpecMatrix; update: SpecificationUpdate; onMatrix: (id: string) => void }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const { data: matrices } = useFlowMatrices(spec.clientId);
  const deleteFlow = useDeleteConnexion(spec.matrixId ?? "");
  const { clusters } = spec.content.architecture;
  const system = new Map(matrix.systems.map((s) => [s.id, s]));
  const zoneName = (s: System | undefined) => matrix.zones.find((z) => z.id === s?.zoneId)?.name ?? "–";

  const setClusters = (change: (c: SpecCluster[]) => SpecCluster[]) => update((c) => ({ ...c, architecture: { ...c.architecture, clusters: change(c.architecture.clusters) } }));
  const patchCluster = (id: string, patch: Partial<SpecCluster>) => setClusters((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const patchFlow = (id: string, patch: Partial<Point>) =>
    update((c) => ({ ...c, architecture: { ...c.architecture, flows: { ...c.architecture.flows, [id]: { ...(c.architecture.flows[id] ?? point("toConfirm")), ...patch } } } }));

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 xl:grid-cols-[1fr_20rem]">
        {/* Fond blanc dans les deux thèmes : le schéma est une page du document. */}
        <div className="flex justify-center overflow-auto rounded-lg border bg-white p-4">
          <FlowDiagram matrix={matrix} className="h-auto max-w-full" />
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("specifications.architecture.clusters")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {clusters.map((c) => (
              <div key={c.id} className="space-y-3 border-b pb-4">
                <CommitField required label={t("specifications.architecture.clusterName")} hint={t("specifications.architecture.clusterNameHint")} value={c.name} onCommit={(name) => patchCluster(c.id, { name })} />
                <div className="space-y-1.5">
                  <Label htmlFor={`count-${c.id}`}>{t("specifications.architecture.count")}</Label>
                  <NumberStepper id={`count-${c.id}`} label={t("specifications.architecture.count")} min={0} max={100} value={c.count} onChange={(count) => patchCluster(c.id, { count })} />
                  <p className="text-xs text-muted-foreground">{t("specifications.architecture.countHint")}</p>
                </div>
                <CommitField multiline label={t("specifications.architecture.addresses")} value={c.addresses} onCommit={(addresses) => patchCluster(c.id, { addresses })} />
                <PointEditor value={c} onChange={(patch) => patchCluster(c.id, patch)} />
                <Button type="button" variant="ghost" size="sm" onClick={() => setClusters((list) => list.filter((x) => x.id !== c.id))}>
                  <Trash2 /> {t("specifications.architecture.removeCluster")}
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setClusters((list) => [...list, { id: crypto.randomUUID(), name: t("specifications.architecture.newCluster"), count: 2, addresses: "", ...point("toConfirm") }])}>
              <Plus /> {t("specifications.architecture.addCluster")}
            </Button>
          </CardContent>
        </Card>
      </div>

      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-base font-medium">{t("specifications.architecture.flows")}</h2>
            <p className="text-sm text-muted-foreground">{t("specifications.architecture.flowsHint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(matrices?.length ?? 0) > (spec.matrixId ? 1 : 0) && (
              <SearchableSelect aria-label={t("specifications.architecture.matrix")} placeholder={t("specifications.architecture.matrix")} value={spec.matrixId ?? ""} onValueChange={(v) => v && onMatrix(v)} options={matrices!.map((m) => ({ value: m.id, label: m.classification }))} />
            )}
            {spec.matrixId && (
              <>
                <Button variant="outline" render={<Link to={`/clients/${spec.clientId}/flow-matrices/${spec.matrixId}`} />}>
                  {t("specifications.architecture.editMatrix")}
                </Button>
                {matrix.systems.length > 1 && (
                  <EditConnexionDialog matrixId={spec.matrixId} trigger={<Button type="button"><Plus /> {t("specifications.architecture.addFlow")}</Button>} />
                )}
              </>
            )}
          </div>
        </div>
        {!spec.matrixId && (
          <div className="p-4 pt-0">
            <EmptyState icon={Waypoints} title={t("specifications.architecture.noMatrix")} description={t("specifications.architecture.noMatrixHint")}>
              <Button variant="outline" render={<Link to={`/clients/${spec.clientId}`} />}>
                {spec.client.name}
              </Button>
            </EmptyState>
          </div>
        )}
        {spec.matrixId && !matrix.connections.length && <p className="p-4 pt-0 text-sm text-muted-foreground">{t("specifications.architecture.flowsEmpty")}</p>}
        {matrix.connections.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                {(["source", "address", "zone", "destination", "address", "zone", "port", "status"] as const).map((c, i) => (
                  <TableHead key={i}>{t(`specifications.architecture.${c}`)}</TableHead>
                ))}
                <TableHead>
                  <span className="sr-only">{t("specifications.architecture.actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {matrix.connections.map((c) => {
                const [from, to] = [system.get(c.sourceId), system.get(c.destinationId)];
                const p = flowPoint(spec, c.id);
                const name = `${from?.name} → ${to?.name}`;
                return (
                  <TableRow key={c.id} className="align-top [&>td]:whitespace-normal">
                    {[from, to].map((s, i) => [
                      <TableCell key={`s${i}`} className="font-medium">
                        <SystemCell system={s} />
                      </TableCell>,
                      <TableCell key={`a${i}`} className="text-xs [overflow-wrap:anywhere] whitespace-pre-line!">
                        {addressOf(s) || "–"}
                      </TableCell>,
                      <TableCell key={`z${i}`}>{zoneName(s)}</TableCell>,
                    ])}
                    <TableCell className="whitespace-nowrap!">{portOf(c)}</TableCell>
                    <TableCell>
                      <Popover>
                        <PopoverTrigger render={<button type="button" className="cursor-pointer rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={t("specifications.editor.statusOf", { name, status: t(`specifications.status.${p.status}`) })} />}>
                          <StatusChip status={p.status} />
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-80">
                          <PointEditor value={p} onChange={(patch) => patchFlow(c.id, patch)} />
                        </PopoverContent>
                      </Popover>
                    </TableCell>
                    <TableCell className="whitespace-nowrap!">
                      <EditConnexionDialog
                        matrixId={spec.matrixId!}
                        connection={c}
                        trigger={
                          <Button type="button" variant="ghost" size="icon-xs" aria-label={`${t("common.edit")} ${name}`} title={t("common.edit")}>
                            <Pencil />
                          </Button>
                        }
                      />
                      <ConfirmDeleteButton
                        size="icon-xs"
                        title={t("flowMatrix.connexions.deleteTitle")}
                        description={t("flowMatrix.connexions.deleteDescription")}
                        onConfirm={() => deleteFlow.mutate(c.id, { onError: (err) => toast.error(apiError(err, "flowMatrix.connexions.deleteFailed")) })}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
