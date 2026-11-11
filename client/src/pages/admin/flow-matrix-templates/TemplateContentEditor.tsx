import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Boxes, Layers, Pencil, Share2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/SearchableSelect";
import { ColorSwatchInput } from "@/components/ColorPicker";
import { PanelEmpty, PanelRow, PanelShell } from "@/pages/clients/flow-matrix/PanelShell";
import type { TemplateContenu } from "@/lib/types";
import {
  EditTemplateConnexionDialog,
  EditTemplateSystemeDialog,
  EditTemplateZoneDialog,
} from "./TemplateEditDialogs";

/**
 * Édition du contenu d'un modèle — zones, systèmes, connexions.
 *
 * À la différence des panneaux d'une vraie matrice, tout se passe EN MÉMOIRE : il n'y a ni
 * appel par ligne ni identifiant de base, le contenu est un document que l'écran parent
 * enregistre d'un bloc. Le cadre visuel (`PanelShell`/`PanelRow`) est en revanche le même,
 * pour que l'écran d'administration ne dépayse pas qui connaît déjà l'éditeur de matrice.
 *
 * Les renommages sont PROPAGÉS : renommer une zone réécrit la zone de chaque système qui la
 * cite, renommer un système réécrit les extrémités de ses connexions. Sans cela le document
 * deviendrait incohérent et l'enregistrement serait rejeté par le serveur — en désignant une
 * ligne que l'utilisateur n'a pas touchée.
 */

const COULEURS = ["#64748b", "#2563eb", "#059669", "#d97706", "#dc2626", "#7c3aed", "#0891b2"];

export function TemplateContentEditor({
  contenu,
  onChange,
}: {
  contenu: TemplateContenu;
  onChange: (contenu: TemplateContenu) => void;
}) {
  const { t } = useTranslation();

  const [zoneNom, setZoneNom] = useState("");
  const [zoneCouleur, setZoneCouleur] = useState(COULEURS[0]);
  const [sysNom, setSysNom] = useState("");
  const [sysZone, setSysZone] = useState("");
  const [sysIp, setSysIp] = useState("");
  const [sysDomaine, setSysDomaine] = useState("");
  const [cnxSource, setCnxSource] = useState("");
  const [cnxDest, setCnxDest] = useState("");
  const [cnxProtocole, setCnxProtocole] = useState("HTTPS");
  const [cnxPort, setCnxPort] = useState("443");

  // Ce qui est en cours d'édition — désigné par son NOM (ou son rang pour une connexion),
  // jamais par une copie : le contenu reste la seule source de vérité.
  const [zoneEditee, setZoneEditee] = useState<string | null>(null);
  const [systemeEdite, setSystemeEdite] = useState<string | null>(null);
  const [connexionEditee, setConnexionEditee] = useState<number | null>(null);

  const nomsZones = contenu.zones.map((z) => z.nom);
  const nomsSystemes = contenu.systemes.map((s) => s.nom);

  function ajouterZone() {
    const nom = zoneNom.trim();
    if (!nom || nomsZones.includes(nom)) return;
    onChange({ ...contenu, zones: [...contenu.zones, { nom, couleur: zoneCouleur, parent: null }] });
    setZoneNom("");
  }

  function renommerZone(ancien: string, nouveau: string) {
    const nom = nouveau.trim();
    if (!nom || (nom !== ancien && nomsZones.includes(nom))) return;
    onChange({
      ...contenu,
      zones: contenu.zones.map((z) => ({
        ...z,
        nom: z.nom === ancien ? nom : z.nom,
        parent: z.parent === ancien ? nom : z.parent,
      })),
      systemes: contenu.systemes.map((s) => (s.zone === ancien ? { ...s, zone: nom } : s)),
    });
  }

  function supprimerZone(nom: string) {
    // Les systèmes de la zone ne sont pas supprimés : ils repassent simplement « hors zone ».
    onChange({
      ...contenu,
      zones: contenu.zones
        .filter((z) => z.nom !== nom)
        .map((z) => (z.parent === nom ? { ...z, parent: null } : z)),
      systemes: contenu.systemes.map((s) => (s.zone === nom ? { ...s, zone: null } : s)),
    });
  }

  function ajouterSysteme() {
    const nom = sysNom.trim();
    if (!nom || nomsSystemes.includes(nom)) return;
    onChange({
      ...contenu,
      systemes: [
        ...contenu.systemes,
        {
          nom,
          description: null,
          ip: sysIp.trim() || null,
          domaine: sysDomaine.trim() || null,
          zone: sysZone || null,
        },
      ],
    });
    setSysNom("");
    setSysIp("");
    setSysDomaine("");
  }

  function renommerSysteme(ancien: string, nouveau: string) {
    const nom = nouveau.trim();
    if (!nom || (nom !== ancien && nomsSystemes.includes(nom))) return;
    onChange({
      ...contenu,
      systemes: contenu.systemes.map((s) => (s.nom === ancien ? { ...s, nom } : s)),
      connexions: contenu.connexions.map((c) => ({
        ...c,
        source: c.source === ancien ? nom : c.source,
        destination: c.destination === ancien ? nom : c.destination,
      })),
    });
  }

  function supprimerSysteme(nom: string) {
    // Ses connexions partent avec lui : une connexion sans extrémité n'a pas de sens.
    onChange({
      ...contenu,
      systemes: contenu.systemes.filter((s) => s.nom !== nom),
      connexions: contenu.connexions.filter((c) => c.source !== nom && c.destination !== nom),
    });
  }

  function ajouterConnexion() {
    if (!cnxSource || !cnxDest || cnxSource === cnxDest || !cnxProtocole.trim() || !cnxPort.trim()) return;
    onChange({
      ...contenu,
      connexions: [
        ...contenu.connexions,
        { source: cnxSource, destination: cnxDest, protocole: cnxProtocole.trim(), port: cnxPort.trim() },
      ],
    });
    setCnxSource("");
    setCnxDest("");
  }

  return (
    // `min-h-0` + `flex-1` : ce conteneur intermédiaire doit transmettre la hauteur de la colonne
    // aux panneaux, sinon ils retombent sur leur hauteur de contenu et ne défilent jamais.
    <div className="flex flex-col gap-3 xl:min-h-0 xl:flex-1">
      <PanelShell
        icon={Layers}
        title={t("flowMatrix.tabs.zones")}
        count={contenu.zones.length}
        addLabel={t("flowMatrix.zones.new")}
        form={
          /* Un vrai <form> : la validation par Entrée est alors NATIVE. Un `onKeyDown` posé
             sur le champ ne fonctionne pas ici — le composant Input de Base UI pose le sien
             et le nôtre ne survit pas à la fusion (vérifié dans le navigateur). */
          <form className="flex items-end gap-2" onSubmit={(e) => (e.preventDefault(), ajouterZone())}>
            <Input
              value={zoneNom}
              onChange={(e) => setZoneNom(e.target.value)}
              placeholder={t("flowMatrix.zones.namePlaceholder")}
            />
            <ColorSwatchInput
              ariaLabel={t("flowMatrix.zones.colorLabel")}
              value={zoneCouleur}
              onChange={setZoneCouleur}
              className="size-8 shrink-0"
            />
            <Button type="submit" size="sm" disabled={!zoneNom.trim()}>
              {t("common.create")}
            </Button>
          </form>
        }
      >
        {contenu.zones.length === 0 && <PanelEmpty>{t("flowMatrix.zones.empty")}</PanelEmpty>}
        {contenu.zones.map((zone) => (
          <PanelRow
            key={zone.nom}
            actions={
              <>
                <Button aria-label={t("common.edit")} title={t("common.edit")} type="button" variant="ghost" size="icon-xs" onClick={() => setZoneEditee(zone.nom)}>
                  <Pencil />
                </Button>
                <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")} type="button" variant="ghost" size="icon-xs" onClick={() => supprimerZone(zone.nom)}>
                  <Trash2 />
                </Button>
              </>
            }
          >
            <span
              className="size-3 shrink-0 rounded-sm"
              style={{ backgroundColor: zone.couleur, marginLeft: zone.parent ? 14 : 0 }}
              title={zone.parent ?? undefined}
            />
            <Input
              className="h-7 border-transparent bg-transparent px-1 shadow-none hover:border-input focus:border-input"
              defaultValue={zone.nom}
              onBlur={(e) => renommerZone(zone.nom, e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </PanelRow>
        ))}
      </PanelShell>

      <PanelShell
        icon={Boxes}
        title={t("flowMatrix.tabs.systemes")}
        count={contenu.systemes.length}
        addLabel={t("flowMatrix.systemes.new")}
        form={
          <form className="space-y-2" onSubmit={(e) => (e.preventDefault(), ajouterSysteme())}>
            <Input
              value={sysNom}
              onChange={(e) => setSysNom(e.target.value)}
              placeholder={t("flowMatrix.systemes.namePlaceholder")}
            />
            <div className="grid grid-cols-2 gap-2">
              <Input value={sysIp} onChange={(e) => setSysIp(e.target.value)} placeholder={t("flowMatrix.systemes.ipLabel")} />
              <Input
                value={sysDomaine}
                onChange={(e) => setSysDomaine(e.target.value)}
                placeholder={t("flowMatrix.systemes.domainLabel")}
              />
            </div>
            <SearchableSelect aria-label={t("a11y.zone")}
              className="w-full"
              value={sysZone}
              onValueChange={setSysZone}
              placeholder={t("flowMatrix.systemes.noZone")}
              options={nomsZones.map((n) => ({ value: n, label: n }))}
            />
            <Button type="submit" size="sm" disabled={!sysNom.trim()}>
              {t("common.create")}
            </Button>
          </form>
        }
      >
        {contenu.systemes.length === 0 && <PanelEmpty>{t("flowMatrix.systemes.empty")}</PanelEmpty>}
        {contenu.systemes.map((systeme) => (
          <PanelRow
            key={systeme.nom}
            actions={
              <>
                <Button aria-label={t("common.edit")} title={t("common.edit")} type="button" variant="ghost" size="icon-xs" onClick={() => setSystemeEdite(systeme.nom)}>
                  <Pencil />
                </Button>
                <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")} type="button" variant="ghost" size="icon-xs" onClick={() => supprimerSysteme(systeme.nom)}>
                  <Trash2 />
                </Button>
              </>
            }
          >
            <div className="min-w-0 flex-1">
              <Input
                className="h-7 border-transparent bg-transparent px-1 shadow-none hover:border-input focus:border-input"
                defaultValue={systeme.nom}
                onBlur={(e) => renommerSysteme(systeme.nom, e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              {(systeme.zone || systeme.ip || systeme.domaine) && (
                <p className="truncate px-1 text-[11px] text-muted-foreground">
                  {[systeme.zone, systeme.ip, systeme.domaine].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          </PanelRow>
        ))}
      </PanelShell>

      <PanelShell
        icon={Share2}
        title={t("flowMatrix.tabs.connexions")}
        count={contenu.connexions.length}
        addLabel={t("flowMatrix.connexions.new")}
        canAdd={contenu.systemes.length >= 2}
        form={
          <form className="space-y-2" onSubmit={(e) => (e.preventDefault(), ajouterConnexion())}>
            <SearchableSelect aria-label={t("flowMatrix.connexions.sourceLabel")}
              className="w-full"
              value={cnxSource}
              onValueChange={setCnxSource}
              placeholder={t("flowMatrix.connexions.sourceLabel")}
              options={nomsSystemes.map((n) => ({ value: n, label: n }))}
            />
            <SearchableSelect aria-label={t("flowMatrix.connexions.destinationLabel")}
              className="w-full"
              value={cnxDest}
              onValueChange={setCnxDest}
              placeholder={t("flowMatrix.connexions.destinationLabel")}
              options={nomsSystemes.filter((n) => n !== cnxSource).map((n) => ({ value: n, label: n }))}
            />
            <div className="grid grid-cols-2 gap-2">
              <Input value={cnxProtocole} onChange={(e) => setCnxProtocole(e.target.value)} placeholder="HTTPS" />
              <Input value={cnxPort} onChange={(e) => setCnxPort(e.target.value)} placeholder="443" />
            </div>
            <Button type="submit" size="sm" disabled={!cnxSource || !cnxDest}>
              {t("common.create")}
            </Button>
          </form>
        }
      >
        {contenu.connexions.length === 0 && <PanelEmpty>{t("flowMatrix.connexions.empty")}</PanelEmpty>}
        {contenu.connexions.map((connexion, index) => (
          <PanelRow
            key={`${connexion.source}->${connexion.destination}-${index}`}
            actions={
              <>
                <Button aria-label={t("common.edit")} title={t("common.edit")} type="button" variant="ghost" size="icon-xs" onClick={() => setConnexionEditee(index)}>
                  <Pencil />
                </Button>
                <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() =>
                    onChange({ ...contenu, connexions: contenu.connexions.filter((_, i) => i !== index) })
                  }
                >
                  <Trash2 />
                </Button>
              </>
            }
          >
            <span className="min-w-0 flex-1 truncate text-xs">
              {connexion.source} → {connexion.destination}
              <span className="ml-1.5 text-muted-foreground">
                {connexion.protocole}/{connexion.port}
              </span>
            </span>
          </PanelRow>
        ))}
      </PanelShell>

      <EditTemplateZoneDialog
        contenu={contenu}
        zone={contenu.zones.find((z) => z.nom === zoneEditee) ?? null}
        open={zoneEditee !== null}
        onOpenChange={(v) => !v && setZoneEditee(null)}
        onChange={onChange}
      />
      <EditTemplateSystemeDialog
        contenu={contenu}
        systeme={contenu.systemes.find((s) => s.nom === systemeEdite) ?? null}
        open={systemeEdite !== null}
        onOpenChange={(v) => !v && setSystemeEdite(null)}
        onChange={onChange}
      />
      <EditTemplateConnexionDialog
        contenu={contenu}
        index={connexionEditee}
        open={connexionEditee !== null}
        onOpenChange={(v) => !v && setConnexionEditee(null)}
        onChange={onChange}
      />
    </div>
  );
}
