import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/SearchableSelect";
import { ColorField } from "@/components/ColorPicker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TemplateConnexion, TemplateContenu, TemplateSysteme, TemplateZone } from "@/lib/types";

/**
 * Boîtes d'édition du contenu d'un modèle.
 *
 * L'éditeur ne permettait que de RENOMMER en ligne : la couleur d'une zone, l'adresse d'un
 * système ou le port d'une connexion, une fois saisis, ne se reprenaient plus — il fallait
 * supprimer la ligne et la refaire, en perdant au passage les connexions du système supprimé.
 *
 * Tout se passe en mémoire (le modèle est un document enregistré d'un bloc), donc chaque boîte
 * rend un contenu MODIFIÉ à l'appelant plutôt que d'appeler le serveur. Les renommages restent
 * propagés ici comme ailleurs : une zone renommée l'est dans les systèmes qui la citent, un
 * système renommé dans ses connexions et dans la parenté des zones.
 */

const RACINE = "__racine__";
const SANS_ZONE = "__sans_zone__";

/** Renomme une zone partout où elle est citée : systèmes rattachés et zones filles. */
function renommerZonePartout(content: TemplateContenu, ancien: string, nouveau: string): TemplateContenu {
  if (ancien === nouveau) return content;
  return {
    ...content,
    zones: content.zones.map((z) => ({
      ...z,
      name: z.name === ancien ? nouveau : z.name,
      parent: z.parent === ancien ? nouveau : z.parent,
    })),
    systems: content.systems.map((s) => (s.zone === ancien ? { ...s, zone: nouveau } : s)),
  };
}

/** Zones qu'une zone ne peut pas prendre pour parente : elle-même et sa descendance. */
function descendanceEtSoi(content: TemplateContenu, name: string): Set<string> {
  const exclues = new Set([name]);
  let ajout = true;
  for (let pas = 0; ajout && pas <= content.zones.length; pas += 1) {
    ajout = false;
    for (const zone of content.zones) {
      if (zone.parent && exclues.has(zone.parent) && !exclues.has(zone.name)) {
        exclues.add(zone.name);
        ajout = true;
      }
    }
  }
  return exclues;
}

export function EditTemplateZoneDialog({
  content,
  zone,
  open,
  onOpenChange,
  onChange,
}: {
  content: TemplateContenu;
  zone: TemplateZone | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (content: TemplateContenu) => void;
}) {
  const { t } = useTranslation();
  const [name, setNom] = useState("");
  const [color, setCouleur] = useState("#64748b");
  const [parent, setParent] = useState(RACINE);

  useEffect(() => {
    if (!zone) return;
    setNom(zone.name);
    setCouleur(zone.color);
    setParent(zone.parent ?? RACINE);
  }, [zone, open]);

  if (!zone) return null;

  const exclues = descendanceEtSoi(content, zone.name);
  const nomLibre = name.trim() && (name.trim() === zone.name || !content.zones.some((z) => z.name === name.trim()));

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!zone || !nomLibre) return;
    const renomme = renommerZonePartout(content, zone.name, name.trim());
    onChange({
      ...renomme,
      zones: renomme.zones.map((z) =>
        z.name === name.trim() ? { ...z, color, parent: parent === RACINE ? null : parent } : z
      ),
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrix.zones.editTitle")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="tpl-zone-nom">{t("flowMatrix.zones.nameLabel")}</Label>
            <Input id="tpl-zone-nom" value={name} onChange={(e) => setNom(e.target.value)} required />
            {!nomLibre && name.trim() && (
              <p className="text-xs text-destructive">{t("flowMatrix.templates.nameTaken")}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="tpl-zone-couleur">{t("flowMatrix.zones.colorLabel")}</Label>
            <ColorField
              swatchId="tpl-zone-couleur"
              hexId="tpl-zone-couleur-hex"
              value={color}
              onChange={setCouleur}
              ariaLabel={t("flowMatrix.zones.colorLabel")}
              hexLabel={t("flowMatrix.zones.colorHexLabel")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tpl-zone-parent">{t("flowMatrix.zones.parentLabel")}</Label>
            <SearchableSelect
              id="tpl-zone-parent"
              value={parent}
              onValueChange={(v) => setParent(v || RACINE)}
              className="w-full"
              options={[
                { value: RACINE, label: t("flowMatrix.zones.noParent") },
                ...content.zones
                  .filter((z) => !exclues.has(z.name))
                  .map((z) => ({ value: z.name, label: z.name })),
              ]}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!nomLibre}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditTemplateSystemeDialog({
  content,
  system,
  open,
  onOpenChange,
  onChange,
}: {
  content: TemplateContenu;
  system: TemplateSysteme | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (content: TemplateContenu) => void;
}) {
  const { t } = useTranslation();
  const [name, setNom] = useState("");
  const [description, setDescription] = useState("");
  const [ip, setIp] = useState("");
  const [domain, setDomaine] = useState("");
  const [zone, setZone] = useState(SANS_ZONE);

  useEffect(() => {
    if (!system) return;
    setNom(system.name);
    setDescription(system.description ?? "");
    setIp(system.ip ?? "");
    setDomaine(system.domain ?? "");
    setZone(system.zone ?? SANS_ZONE);
  }, [system, open]);

  if (!system) return null;

  const nomLibre =
    name.trim() && (name.trim() === system.name || !content.systems.some((s) => s.name === name.trim()));

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!system || !nomLibre) return;
    const nouveauNom = name.trim();
    onChange({
      ...content,
      systems: content.systems.map((s) =>
        s.name === system.name
          ? {
              name: nouveauNom,
              description: description.trim() || null,
              ip: ip.trim() || null,
              domain: domain.trim() || null,
              zone: zone === SANS_ZONE ? null : zone,
            }
          : s
      ),
      // Un système renommé emporte ses connexions : sans cela le document citerait une extrémité
      // qui n'existe plus, et l'enregistrement serait refusé sur une ligne non touchée.
      connections: content.connections.map((c) => ({
        ...c,
        source: c.source === system.name ? nouveauNom : c.source,
        destination: c.destination === system.name ? nouveauNom : c.destination,
      })),
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrix.systemes.editTitle")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="tpl-sys-nom">{t("flowMatrix.systemes.nameLabel")}</Label>
            <Input id="tpl-sys-nom" value={name} onChange={(e) => setNom(e.target.value)} required />
            {!nomLibre && name.trim() && (
              <p className="text-xs text-destructive">{t("flowMatrix.templates.nameTaken")}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="tpl-sys-description">{t("flowMatrix.systemes.descriptionLabel")}</Label>
            <Textarea
              id="tpl-sys-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="tpl-sys-ip">{t("flowMatrix.systemes.ipLabel")}</Label>
              <Input id="tpl-sys-ip" value={ip} onChange={(e) => setIp(e.target.value)} placeholder="10.0.0.1" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tpl-sys-domaine">{t("flowMatrix.systemes.domainLabel")}</Label>
              <Input
                id="tpl-sys-domaine"
                value={domain}
                onChange={(e) => setDomaine(e.target.value)}
                placeholder="app.exemple.com"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="tpl-sys-zone">{t("flowMatrix.systemes.zoneLabel")}</Label>
            <SearchableSelect
              id="tpl-sys-zone"
              value={zone}
              onValueChange={(v) => setZone(v || SANS_ZONE)}
              className="w-full"
              options={[
                { value: SANS_ZONE, label: t("flowMatrix.systemes.noZone") },
                ...content.zones.map((z) => ({
                  value: z.name,
                  label: z.name,
                  render: (
                    <span className="flex items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: z.color }} />
                      {z.name}
                    </span>
                  ),
                })),
              ]}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!nomLibre}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Création d'une connexion tracée à la souris dans le schéma du modèle.
 *
 * Pendant du dialogue des matrices : le geste ne porte que les deux extrémités, or une connexion
 * n'a pas de sens sans son couple protocole/port. Rien n'est ajouté au relâchement, la ligne
 * n'existe qu'une fois ces deux champs renseignés.
 */
export function NewTemplateConnexionDialog({
  content,
  paire,
  onClose,
  onChange,
}: {
  content: TemplateContenu;
  paire: { source: string; destination: string } | null;
  onClose: () => void;
  onChange: (content: TemplateContenu) => void;
}) {
  const { t } = useTranslation();
  const [protocol, setProtocole] = useState("");
  const [port, setPort] = useState("");

  useEffect(() => {
    if (paire) {
      setProtocole("");
      setPort("");
    }
  }, [paire]);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!paire || !protocol.trim() || !port.trim()) return;
    onChange({
      ...content,
      connections: [
        ...content.connections,
        { source: paire.source, destination: paire.destination, protocol: protocol.trim(), port: port.trim() },
      ],
    });
    onClose();
  }

  return (
    <Dialog open={!!paire} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrix.connexions.newTitle")}</DialogTitle>
          <DialogDescription>
            {t("flowMatrix.connexions.newDescription", {
              source: paire?.source ?? "?",
              destination: paire?.destination ?? "?",
            })}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="tpl-new-cnx-protocole">{t("flowMatrix.connexions.protocolLabel")}</Label>
              <Input
                id="tpl-new-cnx-protocole"
                value={protocol}
                onChange={(e) => setProtocole(e.target.value)}
                placeholder="HTTPS"
                autoFocus
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tpl-new-cnx-port">{t("flowMatrix.connexions.portLabel")}</Label>
              <Input
                id="tpl-new-cnx-port"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="443"
                required
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!protocol.trim() || !port.trim()}>
              {t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditTemplateConnexionDialog({
  content,
  index,
  open,
  onOpenChange,
  onChange,
}: {
  content: TemplateContenu;
  /** Position dans la liste : deux connexions peuvent relier les mêmes extrémités. */
  index: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (content: TemplateContenu) => void;
}) {
  const { t } = useTranslation();
  const connection: TemplateConnexion | null = index === null ? null : (content.connections[index] ?? null);
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [protocol, setProtocole] = useState("");
  const [port, setPort] = useState("");

  useEffect(() => {
    if (!connection) return;
    setSource(connection.source);
    setDestination(connection.destination);
    setProtocole(connection.protocol);
    setPort(connection.port);
  }, [connection, open]);

  if (!connection || index === null) return null;

  const valide = source && destination && source !== destination && protocol.trim() && port.trim();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!valide || index === null) return;
    onChange({
      ...content,
      connections: content.connections.map((c, i) =>
        i === index ? { source, destination, protocol: protocol.trim(), port: port.trim() } : c
      ),
    });
    onOpenChange(false);
  }

  const names = content.systems.map((s) => s.name);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrix.connexions.editTitle")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="tpl-cnx-source">{t("flowMatrix.connexions.sourceLabel")}</Label>
            <SearchableSelect
              id="tpl-cnx-source"
              value={source}
              onValueChange={setSource}
              className="w-full"
              options={names.map((n) => ({ value: n, label: n }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tpl-cnx-destination">{t("flowMatrix.connexions.destinationLabel")}</Label>
            <SearchableSelect
              id="tpl-cnx-destination"
              value={destination}
              onValueChange={setDestination}
              className="w-full"
              options={names.filter((n) => n !== source).map((n) => ({ value: n, label: n }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="tpl-cnx-protocole">{t("flowMatrix.connexions.protocolLabel")}</Label>
              <Input
                id="tpl-cnx-protocole"
                value={protocol}
                onChange={(e) => setProtocole(e.target.value)}
                placeholder="HTTPS"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tpl-cnx-port">{t("flowMatrix.connexions.portLabel")}</Label>
              <Input
                id="tpl-cnx-port"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="443"
                required
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!valide}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
