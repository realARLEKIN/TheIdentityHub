import { useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Download, Upload } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useConnexions, useFlowMatrix, useImportFlowMatrix, useSystemes, useZones } from "@/hooks/useFlowMatrix";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { ApiError, exportFlowMatrix } from "@/lib/api";
import { ZonesPanel } from "./ZonesPanel";
import { SystemesPanel } from "./SystemesPanel";
import { ConnexionsPanel } from "./ConnexionsPanel";
import { FlowMatrixDiagram } from "./FlowMatrixDiagram";
import { TemplateMenu } from "./TemplateActions";

export function FlowMatrixPage() {
  const { t } = useTranslation();
  const { clientId, matrixId } = useParams<{ clientId: string; matrixId: string }>();
  const { data: matrix } = useFlowMatrix(matrixId);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isExporting, setIsExporting] = useState(false);

  const { data: zones } = useZones(matrixId!);
  const { data: systems } = useSystemes(matrixId!);
  const { data: connections } = useConnexions(matrixId!);
  const importFlowMatrix = useImportFlowMatrix(matrixId!);

  useSetBreadcrumb([
    { label: t("nav.clients"), href: "/clients" },
    { label: matrix?.client?.name ?? "…", href: `/clients/${clientId}` },
    { label: matrix ? `${t("flowMatrix.title")} — ${matrix.classification}` : t("flowMatrix.title") },
  ]);

  async function onExport() {
    setIsExporting(true);
    try {
      const blob = await exportFlowMatrix(matrixId!);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `flow-matrix-${matrix?.client?.name ?? "client"}-${matrix?.classification ?? matrixId}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.exportFailed"));
    } finally {
      setIsExporting(false);
    }
  }

  async function onFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const result = await importFlowMatrix.mutateAsync(file);
      toast.success(
        t("flowMatrix.importSuccess", { zones: result.zones, systems: result.systems, connections: result.connections })
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.importFailed"));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={matrix ? `${t("flowMatrix.title")} — ${matrix.classification}` : t("flowMatrix.title")}
        description={t("flowMatrix.description")}
        actions={
          <div className="flex flex-wrap gap-2">
            <TemplateMenu
              matrixId={matrixId!}
              classification={matrix?.classification ?? ""}
              estVide={(zones?.length ?? 0) === 0 && (systems?.length ?? 0) === 0}
            />
            <Button variant="outline" onClick={onExport} disabled={isExporting}>
              <Download /> {t("flowMatrix.exportButton")}
            </Button>
            <Button variant="outline" onClick={() => fileInputRef.current?.click()} disabled={importFlowMatrix.isPending}>
              <Upload /> {t("flowMatrix.importButton")}
            </Button>
            <input ref={fileInputRef} type="file" accept=".xlsx" className="hidden" onChange={onFileSelected} />
          </div>
        }
      />

      <div className="flex flex-1 min-h-0 flex-col gap-4 xl:flex-row">
        <FlowMatrixDiagram matrixId={matrixId!} zones={zones ?? []} systems={systems ?? []} connections={connections ?? []} />

        {/* Les panneaux portent désormais leur propre en-tête (icône, compteur, bouton d'ajout
            repliable) : ils sont autonomes, la page ne fait plus que les empiler. */}
        <div className="flex flex-col gap-3 overflow-y-auto pr-1 xl:h-full xl:min-h-0 xl:w-[380px] xl:shrink-0 xl:overflow-hidden">
          <ZonesPanel matrixId={matrixId!} />
          <SystemesPanel matrixId={matrixId!} />
          <ConnexionsPanel matrixId={matrixId!} />
        </div>
      </div>
    </div>
  );
}
