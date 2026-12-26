import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, ClipboardCheck } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { platformT } from "@/lib/specifications/platform";
import { certificationsAreEmpty, newCampaign, openInCampaign, settingOf, standardCertifications } from "@/lib/specifications/reviews";
import { point, type SpecAccessRow, type SpecCampaign, type SpecCertifications, type Specification } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { CommitField, StatusChip } from "./fields";
import { RowPanel, RowsCard } from "./RowsTable";

const REMOVALS = "removals";

/** Une campagne du début à la fin, avec ses propres valeurs. */
function CampaignSteps({ campaign }: { campaign: SpecCampaign }) {
  const { t } = useTranslation();
  const w = (key: string, params?: Record<string, string>) => t(`specifications.certifications.steps.${key}`, params);
  const value = (key: Parameters<typeof settingOf>[1]) => settingOf(campaign, key)?.cells[0] || "?";
  const isRole = Boolean(settingOf(campaign, "fix"));
  const steps = [[w("prepared"), value("when")], [w("started"), value("start")], [w("decided"), value("who")], [w("closed"), w("after", { time: value("time") })], [w(isRole ? "corrected" : "removed"), isRole ? value("fix") : w("removedHow")]];
  return (
    <ol aria-label={w("title")} className="flex flex-wrap items-stretch gap-1.5 px-4 pb-4">
      {steps.map(([title, detail], i) => (
        <Fragment key={title}>
          {i > 0 && (
            <li aria-hidden className="self-center text-muted-foreground">
              <ArrowRight className="size-4" />
            </li>
          )}
          <li className="min-w-24 flex-1 rounded-md border bg-muted/40 p-2.5">
            <span className="block text-sm font-medium">{i + 1}. {title}</span>
            <span className="block text-sm whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">{detail}</span>
          </li>
        </Fragment>
      ))}
    </ol>
  );
}

/** Qui revoit quels accès, quand, et ce qui suit. */
export function CertificationsSection({ spec, update, onRead }: { spec: Specification; update: SpecificationUpdate; onRead: () => void }) {
  const { t: base, i18n } = useTranslation();
  const t = platformT(base, spec.platform);
  const w = (key: string) => t(`specifications.certifications.${key}`);
  const documentT = platformT(i18n.getFixedT(spec.language), spec.platform);
  const { certifications } = spec.content;
  const { campaigns, removals } = certifications;
  /** `group` : l'id d'une campagne, ou les suites d'un refus. */
  const [picked, setPicked] = useState<{ group: string; id?: string }>();
  const change = (fn: (c: SpecCertifications) => SpecCertifications) => update((c) => ({ ...c, certifications: fn(c.certifications) }));
  // La campagne affichée reste ouverte quand on choisit une application.
  const [shown, setShown] = useState<string>();

  if (certificationsAreEmpty(certifications)) {
    return (
      <EmptyState icon={ClipboardCheck} title={w("empty")} description={t("specifications.access.emptyHint")}>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={onRead}>
            {t("specifications.lifecycle.read")}
          </Button>
          <Button type="button" variant="outline" onClick={() => change(() => standardCertifications(documentT))}>
            {t("specifications.access.useStandard")}
          </Button>
        </div>
      </EmptyState>
    );
  }

  const campaign = campaigns.find((c) => c.id === shown) ?? campaigns.find(openInCampaign) ?? campaigns[0];
  const inRemovals = picked?.group === REMOVALS || !campaign;
  const rows = inRemovals ? removals : campaign.rows;
  const selected = rows.find((r) => r.id === picked?.id) ?? rows.find((r) => r.status === "toConfirm") ?? rows[0];
  const withRows = (group: string, fn: (rows: SpecAccessRow[]) => SpecAccessRow[]) => change((c) => (group === REMOVALS ? { ...c, removals: fn(c.removals) } : { ...c, campaigns: c.campaigns.map((x) => (x.id === group ? { ...x, rows: fn(x.rows) } : x)) }));
  const group = inRemovals ? REMOVALS : campaign.id;
  const addRow = (to: string, name: string) => {
    const id = crypto.randomUUID();
    withRows(to, (list) => [...list, { id, name: documentT(name), cells: [""], custom: false, platform: "", ...point("toConfirm") }]);
    setPicked({ group: to, id });
  };
  const show = (id: string) => {
    setShown(id);
    setPicked({ group: id });
  };
  const addCampaign = () => {
    const id = crypto.randomUUID();
    change((c) => ({ ...c, campaigns: [...c.campaigns, newCampaign(id, documentT("specifications.certifications.newCampaign"), documentT)] }));
    show(id);
  };
  const cell = [{ label: w("value"), value: (r: SpecAccessRow) => r.cells[0] }];

  return (
    <div className="grid items-start gap-4 @min-[60rem]:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        <RowsCard
          id="campaigns"
          title={w("campaigns")}
          hint={w("campaignsHint")}
          add={{ label: w("addCampaign"), onClick: addCampaign }}
          name={w("campaign")}
          columns={(["what", "who", "when"] as const).map((k) => ({ label: w(k), value: (c: SpecCampaign) => settingOf(c, k)?.cells[0] }))}
          rows={campaigns}
          selected={campaign}
          onPick={(c) => show(c.id)}
          status={(c) => {
            const open = openInCampaign(c);
            return <span className={cn("text-xs", open ? "text-warning" : "text-muted-foreground")}>{open ? t("specifications.openPoints", { count: open }) : t("specifications.noOpenPoint")}</span>;
          }}
        />
        {campaign && (
          <RowsCard
            key={campaign.id}
            id="campaign"
            title={campaign.name}
            hint={w("campaignHint")}
            add={{ label: w("addSetting"), onClick: () => addRow(campaign.id, "specifications.certifications.newSetting") }}
            name={w("setting")}
            columns={cell}
            rows={campaign.rows}
            selected={inRemovals ? undefined : selected}
            onPick={(r) => setPicked({ group: campaign.id, id: r.id })}
            status={(r) => <StatusChip status={r.status} />}
          >
            <div className="flex items-end gap-2 px-4 pb-4">
              <div className="w-full max-w-sm">
                <CommitField required label={w("campaignName")} value={campaign.name} onCommit={(name) => change((c) => ({ ...c, campaigns: c.campaigns.map((x) => (x.id === campaign.id ? { ...x, name } : x)) }))} />
              </div>
              <ConfirmDeleteButton title={w("removeCampaign")} description={t("specifications.identity.removeAttributeDescription", { name: campaign.name })} onConfirm={() => change((c) => ({ ...c, campaigns: c.campaigns.filter((x) => x.id !== campaign.id) }))} />
            </div>
            {settingOf(campaign, "start") && <CampaignSteps campaign={campaign} />}
          </RowsCard>
        )}
        <RowsCard
          id="removals"
          title={w("removals.title")}
          hint={w("removals.hint")}
          add={{ label: w("removals.add"), onClick: () => addRow(REMOVALS, "specifications.certifications.removals.new") }}
          name={w("removals.name")}
          columns={[{ ...cell[0], label: w("removals.value") }]}
          rows={removals}
          selected={inRemovals ? selected : undefined}
          onPick={(r) => setPicked({ group: REMOVALS, id: r.id })}
          status={(r) => <StatusChip status={r.status} />}
        />
      </div>
      {selected && (
        <RowPanel
          key={group + selected.id}
          spec={spec}
          row={selected}
          name={w(inRemovals ? "removals.name" : "setting")}
          columns={[w(inRemovals ? "removals.value" : "value")]}
          onChange={(fn) => withRows(group, (list) => list.map((r) => (r.id === selected.id ? { ...r, ...fn(r) } : r)))}
          onRemove={() => withRows(group, (list) => list.filter((r) => r.id !== selected.id))}
        />
      )}
    </div>
  );
}
