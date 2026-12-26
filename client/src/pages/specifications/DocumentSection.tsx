import { useMemo } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { platformT } from "@/lib/specifications/platform";
import { flowDiagramSvg, svgUrl } from "@/lib/specifications/diagram";
import { flowSvg } from "@/lib/specifications/flowSvg";
import { buildDocument, type SpecMatrix } from "@/lib/specifications/document";
import type { Specification } from "@/lib/specifications/types";
import { specificationDocx } from "@/lib/specifications/word";
import { Button } from "@/components/ui/button";
import { FlowDiagram } from "./ArchitectureSection";

export function DocumentSection({ spec, matrix }: { spec: Specification; matrix: SpecMatrix }) {
  const { t, i18n } = useTranslation();
  const documentT = useMemo(() => platformT(i18n.getFixedT(spec.language), spec.platform), [i18n, spec.language, spec.platform]);
  const doc = useMemo(() => buildDocument(spec, matrix, documentT, new Date().toLocaleDateString(spec.language, { dateStyle: "long" })), [spec, matrix, documentT]);
  const word = useMutation({
    mutationFn: async () => specificationDocx(doc, matrix.systems.length ? await flowDiagramSvg(matrix, spec.content.architecture.clusters) : null, documentT),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${doc.title} - ${spec.client.name}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    },
    onError: () => toast.error(t("specifications.preview.wordFailed")),
  });
  return (
    <div className="space-y-4">
      <Button onClick={() => word.mutate()} disabled={word.isPending}>
        <Download /> {t("specifications.preview.word")}
      </Button>
      {/* Page blanche dans les deux thèmes, comme le fichier envoyé. */}
      <article lang={spec.language} className="mx-auto max-w-[850px] space-y-4 rounded-lg border bg-white p-6 text-sm text-slate-900 shadow-sm sm:p-14">
        <header className="border-b-2 border-slate-900 pb-4">
          <h2 className="text-3xl font-semibold">{doc.title}</h2>
          <p className="mt-2 text-slate-600">{doc.subtitle}</p>
        </header>
        {doc.blocks.map((b, i) => {
          if (b.kind === "heading" && b.level === 3) return <h5 key={i} className="pt-1 text-sm font-semibold">{b.text}</h5>;
          if (b.kind === "heading") return b.level === 1 ? <h3 key={i} className="pt-4 text-xl font-semibold">{b.text}</h3> : <h4 key={i} className="pt-2 text-base font-semibold">{b.text}</h4>;
          if (b.kind === "text" && !b.text) return null;
          if (b.kind === "text") return <p key={i} className="leading-relaxed">{b.text}</p>;
          if (b.kind === "diagram") return <FlowDiagram key={i} matrix={matrix} clusters={spec.content.architecture.clusters} className="mx-auto h-auto max-w-full" />;
          if (b.kind === "flow") {
            const { svg, width, height } = flowSvg(b.flow, documentT);
            return <img key={i} src={svgUrl(svg)} width={width} height={height} alt={b.label} className="mx-auto h-auto max-w-full" />;
          }
          if (b.kind === "image") return <img key={i} src={svgUrl(b.svg)} width={b.width} height={b.height} alt={b.label} className="mx-auto h-auto max-w-full" />;
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-xs">
                <colgroup>
                  {b.columns.map((c, j) => (
                    <col key={j} style={{ width: `${c.width}%` }} />
                  ))}
                </colgroup>
                <thead>
                  <tr className="bg-slate-100 text-left">
                    {b.columns.map((c, j) => (
                      <th key={j} className="border border-slate-300 px-2 py-1.5 font-semibold [overflow-wrap:anywhere]">{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((row, j) => (
                    <tr key={j}>
                      {row.map((c, k) => (
                        <td key={k} className="border border-slate-300 px-2 py-1.5 align-top [overflow-wrap:anywhere] whitespace-pre-wrap">
                          {typeof c === "string" ? (
                            c
                          ) : c.color ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span aria-hidden className="size-3.5 shrink-0 rounded-sm border border-slate-400" style={{ backgroundColor: c.color }} />
                              {c.text}
                            </span>
                          ) : (
                            <strong className="text-[#9a3f07]">{c.text}</strong>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </article>
    </div>
  );
}
