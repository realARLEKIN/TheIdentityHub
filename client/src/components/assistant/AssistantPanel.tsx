import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { BookmarkPlus, Copy, Globe, History, MessageSquarePlus, Search, SendHorizontal, Settings2, Sparkles, Square, Trash2, Zap } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MarkdownView } from "@/components/MarkdownView";
import { useBreadcrumbItems } from "@/contexts/breadcrumb-context";
import { useAssistantSettings, useConversation, useConversations, useDeleteConversation } from "@/hooks/useAssistant";
import { sendAssistantMessage, splitActions, type AssistantErrorCode, type AssistantMessage } from "@/lib/assistant";
import { ApiError } from "@/lib/api";
import { KnowledgeDialog } from "./KnowledgeDialog";
import { ActionCard } from "./ActionCard";

type Affiche = Pick<AssistantMessage, "role" | "contenu"> & { id: string };

const SEEN_KEY = "identityhub.assistant.seen";
const lireVu = () => {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true; // stockage indisponible : pas de halo insistant à chaque ouverture
  }
};

/**
 * Lanceur flottant en bas à droite (façon messagerie de site web) + panneau latéral de chat.
 *
 * Il brille (halo pulsé + bulle « Nouveau ») tant que l'assistant n'a jamais été ouvert sur ce
 * poste, puis reste visible sans insister. Masqué pendant que le panneau est ouvert. Raccourci :
 * Ctrl/⌘ + J. L'écran ouvert est transmis avec chaque message.
 */
export function AssistantLauncher() {
  const { t } = useTranslation();
  const { data: settings } = useAssistantSettings();
  const [open, setOpen] = useState(false);
  const [vu, setVu] = useState(lireVu);

  const ouvrir = (o: boolean) => {
    setOpen(o);
    if (o && !vu) {
      setVu(true);
      try {
        localStorage.setItem(SEEN_KEY, "1");
      } catch {
        /* sans importance */
      }
    }
  };

  // Raccourci clavier : Ctrl/⌘ + J.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setOpen((o) => {
          if (!o) {
            setVu(true);
            try {
              localStorage.setItem(SEEN_KEY, "1");
            } catch {
              /* sans importance */
            }
          }
          return !o;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (settings && !settings.actif) return null;

  return (
    <>
      {!open && (
        <div className="pointer-events-none absolute right-5 bottom-5 z-40 flex items-center gap-3">
          {!vu && (
            <button
              type="button"
              onClick={() => ouvrir(true)}
              className="pointer-events-auto rounded-full border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-right-2"
            >
              <span className="mr-1.5 rounded bg-primary px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-primary-foreground uppercase">{t("assistant.launcher.new")}</span>
              {t("assistant.launcher.callout")}
            </button>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={() => ouvrir(true)}
                  aria-label={t("assistant.open")}
                  className={cn(
                    "pointer-events-auto relative grid size-13 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-primary/20 transition-transform hover:scale-105 focus-visible:ring-primary/50 focus-visible:outline-none",
                    !vu && "shadow-[0_0_24px_4px] shadow-primary/50"
                  )}
                />
              }
            >
              {!vu && <span aria-hidden="true" className="absolute inset-0 rounded-full bg-primary opacity-60 motion-safe:animate-ping" />}
              <Sparkles className="relative size-6" />
            </TooltipTrigger>
            <TooltipContent side="left">{t("assistant.openTooltip")}</TooltipContent>
          </Tooltip>
        </div>
      )}
      <Sheet open={open} onOpenChange={ouvrir}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-xl data-[side=right]:sm:max-w-xl">
          <AssistantChat onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function AssistantChat({ onNavigate }: { onNavigate: () => void }) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const breadcrumb = useBreadcrumbItems();
  const qc = useQueryClient();
  const { data: settings } = useAssistantSettings();
  const autoActif = Boolean(settings?.actionsActives && settings.actionsAuto);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historique, setHistorique] = useState(false);
  const [saisie, setSaisie] = useState("");
  const [enAttente, setEnAttente] = useState<Affiche[]>([]);
  const [flux, setFlux] = useState<string | null>(null);
  /** Recherches et lectures web de la réponse en cours (progression). */
  const [etapes, setEtapes] = useState<{ name: string; detail: string }[]>([]);
  const [erreur, setErreur] = useState<{ code: AssistantErrorCode; message: string } | null>(null);
  const [retenir, setRetenir] = useState<{ titre: string; contenu: string } | null>(null);
  const abandon = useRef<AbortController | null>(null);
  const basRef = useRef<HTMLDivElement>(null);

  const { data: conversations } = useConversations(historique);
  const { data: conversation } = useConversation(conversationId);
  const supprimer = useDeleteConversation();

  /*
   * Le message envoyé est affiché tout de suite (« en attente »). Pour une NOUVELLE conversation,
   * la conversation est chargée pendant la réponse — elle contient déjà ce message, enregistré
   * avant l'appel à Claude : on ne garde alors pas la copie locale (sinon il s'affiche deux fois).
   */
  const enregistres = conversation?.messages ?? [];
  const dernierUser = [...enregistres].reverse().find((m) => m.role === "user");
  const messages: Affiche[] = [
    ...enregistres,
    ...enAttente.filter((m) => !(m.role === "user" && dernierUser?.contenu === m.contenu && enregistres.length > 0 && enregistres[enregistres.length - 1].role === "user")),
  ];
  const envoiEnCours = flux !== null;

  useEffect(() => {
    basRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, flux]);

  useEffect(() => () => abandon.current?.abort(), []);

  function nouvelle() {
    abandon.current?.abort();
    setConversationId(null);
    setEnAttente([]);
    setFlux(null);
    setErreur(null);
    setHistorique(false);
  }

  async function envoyer() {
    const contenu = saisie.trim();
    if (!contenu || envoiEnCours) return;
    setSaisie("");
    setErreur(null);
    setEnAttente([{ id: "pending-user", role: "user", contenu }]);
    setFlux("");
    setEtapes([]);
    const ctrl = new AbortController();
    abandon.current = ctrl;
    let idCourant = conversationId;
    try {
      await sendAssistantMessage(
        conversationId,
        contenu,
        { path: location.pathname, titre: breadcrumb.map((b) => b.label).join(" › ") || undefined },
        (evt) => {
          if (evt.type === "conversation") {
            idCourant = evt.conversation.id;
            setConversationId(evt.conversation.id);
          } else if (evt.type === "delta") setFlux((f) => (f ?? "") + evt.text);
          else if (evt.type === "tool") setEtapes((e) => [...e, { name: evt.name, detail: evt.detail }]);
          else if (evt.type === "error") setErreur({ code: evt.code, message: evt.error });
        },
        ctrl.signal,
        i18n.language?.startsWith("en") ? "en" : "fr"
      );
    } catch (err) {
      if (!ctrl.signal.aborted) setErreur({ code: "failed", message: err instanceof ApiError || err instanceof Error ? err.message : String(err) });
    } finally {
      abandon.current = null;
      if (idCourant) await qc.invalidateQueries({ queryKey: ["assistant", "conversation", idCourant] });
      qc.invalidateQueries({ queryKey: ["assistant", "conversations"] });
      // Mode automatique : des objets ont pu être créés ou modifiés, les écrans doivent les refléter.
      if (autoActif) qc.invalidateQueries();
      setEnAttente([]);
      setFlux(null);
    }
  }

  function arreter() {
    abandon.current?.abort();
  }

  async function copier(texte: string) {
    try {
      await navigator.clipboard.writeText(texte);
      toast.success(t("assistant.copied"));
    } catch {
      toast.error(t("assistant.copyFailed"));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="border-b px-4 py-3 pr-12">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <SheetTitle className="flex items-center gap-2">
              <Sparkles className="size-4" />
              <span className="truncate">{historique ? t("assistant.history") : (conversation?.titre ?? t("assistant.title"))}</span>
            </SheetTitle>
            <SheetDescription className="sr-only">{t("assistant.description")}</SheetDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="icon-sm" onClick={nouvelle} aria-label={t("assistant.newConversation")} title={t("assistant.newConversation")}>
              <MessageSquarePlus />
            </Button>
            <Button
              variant={historique ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={() => setHistorique((h) => !h)}
              aria-label={t("assistant.history")}
              title={t("assistant.history")}
            >
              <History />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              render={<Link to="/admin/assistant" onClick={onNavigate} />}
              aria-label={t("assistant.settingsLink")}
              title={t("assistant.settingsLink")}
            >
              <Settings2 />
            </Button>
          </div>
        </div>
      </SheetHeader>

      {historique ? (
        <div className="min-h-0 flex-1 overflow-auto p-2">
          {!conversations?.length && <p className="p-4 text-sm text-muted-foreground">{t("assistant.noHistory")}</p>}
          {conversations?.map((c) => (
            <div key={c.id} className="group flex items-center gap-1 rounded-md hover:bg-muted">
              <button
                type="button"
                className="min-w-0 flex-1 px-3 py-2 text-left"
                onClick={() => {
                  setConversationId(c.id);
                  setEnAttente([]);
                  setErreur(null);
                  setHistorique(false);
                }}
              >
                <div className="truncate text-sm font-medium">{c.titre}</div>
                <div className="text-xs text-muted-foreground">
                  {new Date(c.updatedAt).toLocaleString()} · {t("assistant.messagesCount", { count: c.nbMessages ?? 0 })}
                </div>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                aria-label={t("common.delete")}
                onClick={async () => {
                  await supprimer.mutateAsync(c.id);
                  if (c.id === conversationId) nouvelle();
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 py-4">
          {messages.length === 0 && !envoiEnCours && (
            <div className="space-y-3 text-sm text-muted-foreground">
              <p>{t("assistant.empty")}</p>
              <div className="flex flex-col gap-2">
                {(t("assistant.suggestions", { returnObjects: true }) as string[]).map((s) => (
                  <button key={s} type="button" className="rounded-md border px-3 py-2 text-left hover:bg-muted" onClick={() => setSaisie(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="ml-auto max-w-[85%] rounded-lg bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground">
                {m.contenu}
              </div>
            ) : (
              <div key={m.id} className="group space-y-1">
                <AssistantReply contenu={m.contenu} messageId={m.id} onNavigate={onNavigate} onAskFix={setSaisie} />
                <div className="flex gap-1 opacity-60 group-hover:opacity-100">
                  <Button variant="ghost" size="xs" onClick={() => copier(m.contenu)}>
                    <Copy /> {t("assistant.copy")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setRetenir({ titre: conversation?.titre ?? "", contenu: m.contenu })}
                    title={t("assistant.rememberHint")}
                  >
                    <BookmarkPlus /> {t("assistant.remember")}
                  </Button>
                </div>
              </div>
            )
          )}
          {envoiEnCours && etapes.length > 0 && (
            <ul className="space-y-1 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
              {etapes.map((e, i) => (
                <li key={i} className="flex min-w-0 items-center gap-1.5">
                  {e.name === "WebSearch" ? (
                    <Search className="size-3.5 shrink-0" />
                  ) : e.name === "auto-apply" ? (
                    <Zap className="size-3.5 shrink-0 text-amber-600" />
                  ) : (
                    <Globe className="size-3.5 shrink-0" />
                  )}
                  <span className="shrink-0">
                    {t(e.name === "WebSearch" ? "assistant.web.searching" : e.name === "auto-apply" ? "assistant.actions.autoApplying" : "assistant.web.reading")}
                  </span>
                  <span className="truncate font-mono">{e.detail}</span>
                </li>
              ))}
            </ul>
          )}
          {envoiEnCours &&
            (flux ? (
              <AssistantReply contenu={flux} />
            ) : (
              <p className="animate-pulse text-sm text-muted-foreground">{t("assistant.thinking")}</p>
            ))}
          {erreur && <AssistantErrorBox code={erreur.code} message={erreur.message} onNavigate={onNavigate} />}
          <div ref={basRef} />
        </div>
      )}

      <div className="border-t p-3">
        <div className="flex items-end gap-2">
          <Textarea
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void envoyer();
              }
            }}
            placeholder={t("assistant.placeholder")}
            rows={3}
            className="max-h-48 min-h-16 resize-y"
          />
          {envoiEnCours ? (
            <Button variant="outline" size="icon" onClick={arreter} aria-label={t("assistant.stop")} title={t("assistant.stop")}>
              <Square />
            </Button>
          ) : (
            <Button size="icon" onClick={() => void envoyer()} disabled={!saisie.trim()} aria-label={t("assistant.send")} title={t("assistant.send")}>
              <SendHorizontal />
            </Button>
          )}
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">{t(autoActif ? "assistant.footerAuto" : "assistant.footer")}</p>
      </div>

      <KnowledgeDialog open={retenir !== null} onOpenChange={(o) => !o && setRetenir(null)} initial={retenir ?? undefined} />
    </div>
  );
}

/**
 * Réponse de l'assistant : Markdown, et cartes d'actions à la place des blocs `ih-actions`.
 * Sans `messageId` (réponse encore en flux, pas enregistrée), un bloc reste un espace réservé.
 */
function AssistantReply({
  contenu,
  messageId,
  onNavigate,
  onAskFix,
}: {
  contenu: string;
  messageId?: string;
  onNavigate?: () => void;
  onAskFix?: (texte: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      {splitActions(contenu).map((seg, i) =>
        seg.kind === "text" ? (
          <MarkdownView key={i} contenu={seg.text} className="min-w-0 [&_pre]:max-w-full [&_pre]:overflow-x-auto" />
        ) : seg.kind === "actions" && messageId && !messageId.startsWith("pending") ? (
          <ActionCard key={i} messageId={messageId} bloc={seg.index} onNavigate={onNavigate} onAskFix={onAskFix} />
        ) : (
          <p key={i} className="animate-pulse rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
            {t("assistant.actions.preparing")}
          </p>
        )
      )}
    </div>
  );
}

export function AssistantErrorBox({ code, message, onNavigate }: { code: AssistantErrorCode; message: string; onNavigate?: () => void }) {
  const { t } = useTranslation();
  // Messages propres au fournisseur (issue #1) : une clé OpenAI refusée n'est pas un CLI Claude déconnecté.
  const { data: settings } = useAssistantSettings();
  const prefix = settings?.fournisseur === "openai" ? "assistant.errors.openai" : settings?.fournisseur === "codex" ? "assistant.errors.codex" : "assistant.errors";
  if (code === "aborted") return null;
  return (
    <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <p className="font-medium text-destructive">{t(`${prefix}.${code}`, { defaultValue: t(`assistant.errors.${code}`, { defaultValue: t("assistant.errors.failed") }) })}</p>
      {(code === "cli_not_found" || code === "not_logged_in" || (settings?.fournisseur === "codex" && code === "rate_limited") || (settings?.fournisseur === "openai" && code === "failed")) && (
        <p className="text-muted-foreground">
          {t(`${prefix}.${code}Hint`, { defaultValue: t(`assistant.errors.${code}Hint`, { defaultValue: "" }) })}{" "}
          <Link to="/admin/assistant" className="text-primary underline-offset-4 hover:underline" onClick={onNavigate}>
            {t("assistant.settingsLink")}
          </Link>
        </p>
      )}
      <pre className="max-h-32 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">{message}</pre>
    </div>
  );
}
