import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataInputPanel } from "@/pages/toolbox/components/DataInputPanel";
import { ApiCompareSource, type ApiCompareTarget } from "@/pages/toolbox/components/ApiCompareSource";
import { buildPasteCompareSide, type CompareSideState } from "@/lib/toolbox/compareSource";

type PanelMode = "data" | "api";

/**
 * Un côté (gauche ou droite) du comparateur générique de la Toolbox (Lot G du plan) : soit
 * coller/importer un fichier (`DataInputPanel`, déjà partagé par le Formatter et le
 * convertisseur CSV), soit récupérer le contenu en direct via le catalogue d'API
 * (`ApiCompareSource`, Lot G.2).
 */
export function CompareSourcePanel({
  title,
  sideLabel,
  target,
  onChange,
}: {
  title: string;
  sideLabel: string;
  /** Mode « même objet » : cible commune imposée, seule la source API est proposée. */
  target?: ApiCompareTarget | null;
  onChange: (side: CompareSideState) => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<PanelMode>("data");

  function handleDataChange(content: string, sourceName?: string) {
    onChange(buildPasteCompareSide(content, sourceName ? "upload" : "paste", sourceName ?? t("toolbox.compare.tabs.paste")));
  }

  return (
    <Card className="flex min-h-0 flex-1 flex-col">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="min-h-0 flex-1 overflow-y-auto">
        {target !== undefined ? (
          <ApiCompareSource sideLabel={sideLabel} target={target} onLoaded={onChange} />
        ) : (
        <Tabs value={mode} onValueChange={(v) => setMode(v as PanelMode)}>
          <TabsList>
            <TabsTrigger value="data">{t("toolbox.compare.tabs.data")}</TabsTrigger>
            <TabsTrigger value="api">{t("toolbox.compare.tabs.api")}</TabsTrigger>
          </TabsList>
          <TabsContent value="data" className="pt-2">
            <DataInputPanel accept={[".json", ".xml", ".csv", ".txt"]} onChange={handleDataChange} />
          </TabsContent>
          <TabsContent value="api" className="pt-2">
            <ApiCompareSource sideLabel={sideLabel} onLoaded={onChange} />
          </TabsContent>
        </Tabs>
        )}
      </CardContent>
    </Card>
  );
}
