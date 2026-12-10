import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";
import { useUpdateClient } from "@/hooks/useClients";
import { EntityAvatar } from "@/components/EntityAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { UnsavedChangesDialog, useUnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import { ApiError, uploadLogo } from "@/lib/api";
import type { Client } from "@/lib/types";
import { useApiErrorMessage } from "@/lib/i18nMessage";

/**
 * Édition des informations du client, en fenêtre modale.
 *
 * Ces champs (nom, description, logo) se renseignent une fois puis ne bougent plus : les
 * garder dépliés en permanence sur la fiche poussait vers le bas ce qu'on vient réellement
 * y consulter — les environnements et les matrices de flux.
 *
 * Le logo fait exception à l'enregistrement groupé : il part dès qu'un fichier est choisi,
 * pour que l'aperçu affiché soit toujours ce qui est réellement stocké. Il est donc
 * conservé même si la modale est ensuite fermée sans « Enregistrer ».
 */
export function EditClientDialog({
  client,
  open,
  onOpenChange,
}: {
  client: Client;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const updateClient = useUpdateClient(client.id);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const editClientSchema = z.object({
    name: z.string().trim().min(1, t("clients.dialog.nameRequired")),
    description: z.string().trim().optional(),
  });
  type EditClientForm = z.infer<typeof editClientSchema>;

  const form = useForm<EditClientForm>({
    // `values` (et non `defaultValues`) : le formulaire se resynchronise sur le client
    // rechargé, y compris après un enregistrement ou une réouverture de la modale.
    values: { name: client.name, description: client.description ?? "" },
    resolver: zodResolver(editClientSchema),
  });

  async function onSubmit(values: EditClientForm) {
    try {
      await updateClient.mutateAsync(values);
      toast.success(t("clientDetail.info.updateSuccess"));
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("clientDetail.info.updateFailed"));
    }
  }

  async function onLogoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { path } = await uploadLogo(file);
      await updateClient.mutateAsync({ logo: path });
      toast.success(t("clientDetail.info.logoUpdateSuccess"));
    } catch (err) {
      toast.error(apiError(err, "clientDetail.info.uploadFailed"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // Un clic à côté ne doit pas emporter une modification en cours de frappe.
  // `isDirty` de react-hook-form compare aux valeurs d'ouverture : revenir soi-même au
  // texte d'origine repasse le formulaire pour propre, et la modale se referme sans rien
  // demander. Le logo n'y figure pas, et c'est voulu : il est déjà enregistré à ce stade.
  const { handleOpenChange, guardProps } = useUnsavedChangesGuard({
    isDirty: form.formState.isDirty,
    onOpenChange,
  });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <UnsavedChangesDialog {...guardProps} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("clientDetail.info.title")}</DialogTitle>
          <DialogDescription>{t("clientDetail.info.dialogDescription")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
          <div className="flex items-center gap-4">
            <EntityAvatar logo={client.logo} name={client.name} size="lg" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload /> {client.logo ? t("common.logoReplace") : t("common.logoImport")}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.svg,.webp"
              className="hidden"
              onChange={onLogoSelected}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="name">{t("clientDetail.info.nameLabel")}</Label>
            <Input id="name" {...form.register("name")} />
            {form.formState.errors.name && (
              <p className="text-sm text-destructive">{form.formState.errors.name.message}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">{t("clientDetail.info.descriptionLabel")}</Label>
            <Textarea id="description" {...form.register("description")} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
