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
  content,
  onChange,
}: {
  content: TemplateContenu;
  onChange: (content: TemplateContenu) => void;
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

  const nomsZones = content.zones.map((z) => z.name);
  const nomsSystemes = content.systems.map((s) => s.name);

  function ajouterZone() {
    const name = zoneNom.trim();
    if (!name || nomsZones.includes(name)) return;
    onChange({ ...content, zones: [...content.zones, { name, color: zoneCouleur, parent: null }] });
    setZoneNom("");
  }

  function renommerZone(ancien: string, nouveau: string) {
    const name = nouveau.trim();
    if (!name || (name !== ancien && nomsZones.includes(name))) return;
    onChange({
      ...content,
      zones: content.zones.map((z) => ({
        ...z,
        name: z.name === ancien ? name : z.name,
        parent: z.parent === ancien ? name : z.parent,
      })),
      systems: content.systems.map((s) => (s.zone === ancien ? { ...s, zone: name } : s)),
    });
  }

  function supprimerZone(name: string) {
    // Les systèmes de la zone ne sont pas supprimés : ils repassent simplement « hors zone ».
    onChange({
      ...content,
      zones: content.zones
        .filter((z) => z.name !== name)
        .map((z) => (z.parent === name ? { ...z, parent: null } : z)),
      systems: content.systems.map((s) => (s.zone === name ? { ...s, zone: null } : s)),
    });
  }

  function ajouterSysteme() {
    const name = sysNom.trim();
    if (!name || nomsSystemes.includes(name)) return;
    onChange({
      ...content,
      systems: [
        ...content.systems,
        {
          name,
          description: null,
          ip: sysIp.trim() || null,
          domain: sysDomaine.trim() || null,
          zone: sysZone || null,
        },
      ],
    });
    setSysNom("");
    setSysIp("");
    setSysDomaine("");
  }

  function renommerSysteme(ancien: string, nouveau: string) {
    const name = nouveau.trim();
    if (!name || (name !== ancien && nomsSystemes.includes(name))) return;
    onChange({
      ...content,
      systems: content.systems.map((s) => (s.name === ancien ? { ...s, name } : s)),
      connections: content.connections.map((c) => ({
        ...c,
        source: c.source === ancien ? name : c.source,
        destination: c.destination === ancien ? name : c.destination,
      })),
    });
  }

  function supprimerSysteme(name: string) {
    // Ses connexions partent avec lui : une connexion sans extrémité n'a pas de sens.
    onChange({
      ...content,
      systems: content.systems.filter((s) => s.name !== name),
      connections: content.connections.filter((c) => c.source !== name && c.destination !== name),
    });
  }

  function ajouterConnexion() {
    if (!cnxSource || !cnxDest || cnxSource === cnxDest || !cnxProtocole.trim() || !cnxPort.trim()) return;
    onChange({
      ...content,
      connections: [
        ...content.connections,
        { source: cnxSource, destination: cnxDest, protocol: cnxProtocole.trim(), port: cnxPort.trim() },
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
        count={content.zones.length}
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
        {content.zones.length === 0 && <PanelEmpty>{t("flowMatrix.zones.empty")}</PanelEmpty>}
        {content.zones.map((zone) => (
          <PanelRow
            key={zone.name}
            actions={
              <>
                <Button aria-label={t("common.edit")} title={t("common.edit")} type="button" variant="ghost" size="icon-xs" onClick={() => setZoneEditee(zone.name)}>
                  <Pencil />
                </Button>
                <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")} type="button" variant="ghost" size="icon-xs" onClick={() => supprimerZone(zone.name)}>
                  <Trash2 />
                </Button>
              </>
            }
          >
            <span
              className="size-3 shrink-0 rounded-sm"
              style={{ backgroundColor: zone.color, marginLeft: zone.parent ? 14 : 0 }}
              title={zone.parent ?? undefined}
            />
            <Input
              className="h-7 border-transparent bg-transparent px-1 shadow-none hover:border-input focus:border-input"
              defaultValue={zone.name}
              onBlur={(e) => renommerZone(zone.name, e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </PanelRow>
        ))}
      </PanelShell>

      <PanelShell
        icon={Boxes}
        title={t("flowMatrix.tabs.systemes")}
        count={content.systems.length}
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
        {content.systems.length === 0 && <PanelEmpty>{t("flowMatrix.systemes.empty")}</PanelEmpty>}
        {content.systems.map((system) => (
          <PanelRow
            key={system.name}
            actions={
              <>
                <Button aria-label={t("common.edit")} title={t("common.edit")} type="button" variant="ghost" size="icon-xs" onClick={() => setSystemeEdite(system.name)}>
                  <Pencil />
                </Button>
                <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")} type="button" variant="ghost" size="icon-xs" onClick={() => supprimerSysteme(system.name)}>
                  <Trash2 />
                </Button>
              </>
            }
          >
            <div className="min-w-0 flex-1">
              <Input
                className="h-7 border-transparent bg-transparent px-1 shadow-none hover:border-input focus:border-input"
                defaultValue={system.name}
                onBlur={(e) => renommerSysteme(system.name, e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              {(system.zone || system.ip || system.domain) && (
                <p className="truncate px-1 text-[11px] text-muted-foreground">
                  {[system.zone, system.ip, system.domain].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          </PanelRow>
        ))}
      </PanelShell>

      <PanelShell
        icon={Share2}
        title={t("flowMatrix.tabs.connexions")}
        count={content.connections.length}
        addLabel={t("flowMatrix.connexions.new")}
        canAdd={content.systems.length >= 2}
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
        {content.connections.length === 0 && <PanelEmpty>{t("flowMatrix.connexions.empty")}</PanelEmpty>}
        {content.connections.map((connection, index) => (
          <PanelRow
            key={`${connection.source}->${connection.destination}-${index}`}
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
                    onChange({ ...content, connections: content.connections.filter((_, i) => i !== index) })
                  }
                >
                  <Trash2 />
                </Button>
              </>
            }
          >
            <span className="min-w-0 flex-1 truncate text-xs">
              {connection.source} → {connection.destination}
              <span className="ml-1.5 text-muted-foreground">
                {connection.protocol}/{connection.port}
              </span>
            </span>
          </PanelRow>
        ))}
      </PanelShell>

      <EditTemplateZoneDialog
        content={content}
        zone={content.zones.find((z) => z.name === zoneEditee) ?? null}
        open={zoneEditee !== null}
        onOpenChange={(v) => !v && setZoneEditee(null)}
        onChange={onChange}
      />
      <EditTemplateSystemeDialog
        content={content}
        system={content.systems.find((s) => s.name === systemeEdite) ?? null}
        open={systemeEdite !== null}
        onOpenChange={(v) => !v && setSystemeEdite(null)}
        onChange={onChange}
      />
      <EditTemplateConnexionDialog
        content={content}
        index={connexionEditee}
        open={connexionEditee !== null}
        onOpenChange={(v) => !v && setConnexionEditee(null)}
        onChange={onChange}
      />
    </div>
  );
}
