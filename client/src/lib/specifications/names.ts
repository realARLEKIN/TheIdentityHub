/** Un nombre et ses premiers noms, pour la revue d'une lecture. */
export const names = (list: string[]) => (list.length ? `${list.length}: ${list.slice(0, 6).join(", ")}${list.length > 6 ? "…" : ""}` : "0");
