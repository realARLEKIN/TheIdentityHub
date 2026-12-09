import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { detectFormat, type ToolboxFormat } from "@/lib/toolbox/format";

// Réexportés pour ne rien casser des imports existants (`ToolboxFormatPage.tsx`,
// `ToolboxCsvConvertPage.tsx`) — la détection elle-même vit maintenant dans `lib/toolbox/format.ts`
// (module pur, sans dépendance React) pour que `compareSource.ts` (Lot G) puisse la réutiliser
// sans importer un composant de page depuis `lib/`.
export { detectFormat, type ToolboxFormat };

/** 20 Mo : plafond volontairement bas en v1 (pas de streaming disque), voir docs/archive/PLAN-toolbox.md. */
const MAX_FILE_SIZE = 20 * 1024 * 1024;

/** Retire un BOM UTF-8 éventuel : sinon il finit dans le premier caractère du contenu parsé. */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Entrée uniforme des outils Toolbox : coller du texte ou importer un fichier, avec une
 * détection de format légère en suggestion (jamais imposée). Rien ici n'est envoyé au serveur —
 * tout le traitement de la Toolbox reste dans le navigateur (voir docs/archive/PLAN-toolbox.md §0.1).
 */
export function DataInputPanel({
  accept,
  onChange,
  placeholder,
  value,
}: {
  /** Extensions acceptées par le sélecteur de fichier, ex. [".json", ".xml"]. */
  accept: string[];
  onChange: (content: string, sourceName?: string) => void;
  placeholder?: string;
  /**
   * Optionnel — permet à un parent de réécrire le contenu collé depuis l'extérieur (ex. le
   * bouton « Correction auto » du Formatter qui remplace le texte par sa version corrigée). Sans
   * cette prop, le panneau reste non contrôlé comme avant (état interne `pasted` uniquement).
   */
  value?: string;
}) {
  const { t } = useTranslation();
  const [pasted, setPasted] = useState(value ?? "");
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"paste" | "file">("paste");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (value !== undefined && value !== pasted) setPasted(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  function handlePaste(value: string) {
    setPasted(value);
    setFileName(null);
    setError(null);
    onChange(value);
  }

  function readFile(file: File) {
    setError(null);
    if (file.size > MAX_FILE_SIZE) {
      setError(t("toolbox.input.tooLarge", { max: "20 Mo" }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = stripBom(String(reader.result ?? ""));
      setFileName(file.name);
      setPasted(content);
      onChange(content, file.name);
      // Bascule sur l'onglet « Coller » pour donner une visibilité immédiate du contenu importé —
      // sans ça, un fichier chargé restait « invisible » derrière l'onglet Upload actif.
      setActiveTab("paste");
    };
    reader.onerror = () => setError(t("toolbox.input.readFailed"));
    reader.readAsText(file);
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) readFile(file);
  }

  return (
    <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "paste" | "file")}>
      <TabsList>
        <TabsTrigger value="paste">{t("toolbox.input.pasteTab")}</TabsTrigger>
        <TabsTrigger value="file">{t("toolbox.input.fileTab")}</TabsTrigger>
      </TabsList>

      <TabsContent value="paste" className="pt-2">
        <Textarea
          value={pasted}
          onChange={(e) => handlePaste(e.target.value)}
          placeholder={placeholder ?? t("toolbox.input.pastePlaceholder")}
          className="h-48 font-mono text-xs"
        />
      </TabsContent>

      <TabsContent value="file" className="pt-2">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            "flex h-48 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed text-center text-sm text-muted-foreground hover:bg-muted/40"
          )}
        >
          <Upload className="size-6" />
          {fileName ? (
            <p className="font-medium text-foreground">{fileName}</p>
          ) : (
            <p>{t("toolbox.input.dropHint", { extensions: accept.join(", ") })}</p>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept={accept.join(",")}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) readFile(file);
              e.target.value = "";
            }}
          />
        </div>
      </TabsContent>

      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
    </Tabs>
  );
}
