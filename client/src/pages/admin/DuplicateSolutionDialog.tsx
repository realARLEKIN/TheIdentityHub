import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CopyPlus } from "lucide-react";
import { useDuplicateSolution } from "@/hooks/useSolutions";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { cn } from "@/lib/utils";
import type { Solution } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Choix = "reuse" | "duplicate";

/**
 * Duplication d'une Solution : un bouton d'icône qui ouvre un dialogue, parce qu'il y a une
 * décision à prendre — la copie PARTAGE-t-elle la méthode d'authentification de l'original, ou
 * en emporte-t-elle sa propre copie ? Partager est le cas courant (et le défaut) ; dupliquer sert
 * à faire évoluer l'authentification de la copie sans toucher à l'original.
 *
 * Le dialogue rappelle aussi ce qui n'est PAS copié : les environnements (tenants des clients,
 * avec leurs credentials).
 */
export function DuplicateSolutionDialog({ solution }: { solution: Solution }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const getErrorMessage = useApiErrorMessage();
  const dupliquer = useDuplicateSolution();
  const [ouvert, setOuvert] = useState(false);
  const [choix, setChoix] = useState<Choix>("reuse");

  const lancer = async () => {
    try {
      const issue = await dupliquer.mutateAsync({ id: solution.id, suffixe: t("common.copySuffix"), authMethod: choix });
      toast.success(
        issue.authMethodDupliquee
          ? t("admin.solutions.duplicate.successWithMethod", {
              name: issue.solution.nom,
              method: issue.solution.authMethod?.nom ?? "",
            })
          : t("admin.solutions.duplicate.success", { name: issue.solution.nom })
      );
      setOuvert(false);
      navigate(`/admin/solutions/${issue.solution.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err, "common.duplicateFailed"));
    }
  };

  const options: { valeur: Choix; titre: string; detail: string }[] = [
    {
      valeur: "reuse",
      titre: t("admin.solutions.duplicate.reuse", { method: solution.authMethod?.nom ?? "" }),
      detail: t("admin.solutions.duplicate.reuseHint"),
    },
    {
      valeur: "duplicate",
      titre: t("admin.solutions.duplicate.duplicateMethod"),
      detail: t("admin.solutions.duplicate.duplicateMethodHint"),
    },
  ];

  return (
    <>
      <span title={t("common.duplicate")} className="inline-flex">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t("common.duplicate")}
          onClick={() => {
            setChoix("reuse");
            setOuvert(true);
          }}
        >
          <CopyPlus />
        </Button>
      </span>

      <Dialog open={ouvert} onOpenChange={(o) => !dupliquer.isPending && setOuvert(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("admin.solutions.duplicate.title", { name: solution.nom })}</DialogTitle>
            <DialogDescription>{t("admin.solutions.duplicate.description")}</DialogDescription>
          </DialogHeader>

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">{t("admin.solutions.duplicate.authLegend")}</legend>
            {options.map((o) => (
              <label
                key={o.valeur}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50",
                  choix === o.valeur && "border-primary bg-primary/5"
                )}
              >
                <input
                  type="radio"
                  name="duplicate-auth"
                  value={o.valeur}
                  checked={choix === o.valeur}
                  onChange={() => setChoix(o.valeur)}
                  className="mt-0.5 accent-primary"
                />
                <span className="grid min-w-0 gap-0.5">
                  <span className="font-medium break-words">{o.titre}</span>
                  <span className="text-xs text-muted-foreground">{o.detail}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <p className="text-xs text-muted-foreground">{t("admin.solutions.duplicate.notCopied")}</p>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOuvert(false)} disabled={dupliquer.isPending}>
              {t("common.cancel")}
            </Button>
            <Button onClick={lancer} disabled={dupliquer.isPending}>
              <CopyPlus /> {t("admin.solutions.duplicate.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
