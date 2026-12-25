/**
 * Lit le transform de l'état de cycle de vie : quelles valeurs il rend, et à quelles conditions.
 *
 * Chaque branche est suivie jusqu'à sa valeur, avec ce qui y mène. Une forme non reprise (règle, script
 * Velocity inhabituel) rend le tout illisible : mieux vaut une question qu'une lecture à moitié juste.
 */
type Row = Record<string, unknown>;
/** `date` : aujourd'hui est avant / à partir de `base` décalée de `n` unités. `value` : `base` vaut, ou non, `value` (vide : non renseigné). */
export type Condition = { kind: "date"; op: "before" | "from"; base: string; n: number; unit: string } | { kind: "value"; op: "is" | "isNot"; base: string; value: string };
type DateCondition = Extract<Condition, { kind: "date" }>;
type Moment = { attr: string | null; n: number; unit: string };
/** Un texte connu, un attribut, ou maintenant (`attr` nul) ; les deux derniers peuvent être décalés. */
type Val = string | Moment;
type Path = { value: Val; when: Condition[] };
type Test = { outcome: boolean; when: Condition[] };
type Ctx = { transforms: Map<string, Row>; sourceNames: Map<string, string>; labels: Map<string, string>; budget: { left: number } };

class Unreadable extends Error {}
const unreadable = (why: string): never => {
  throw new Unreadable(why);
};
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/* ─── Conditions ─── */

const DAYS: Record<string, number> = { h: 1 / 24, d: 1, w: 7 };
/** Compare deux décalages ; `null` : des mois face à des jours ne se comparent pas à coup sûr. */
function compareOffsets(a: Pick<Moment, "n" | "unit">, b: Pick<Moment, "n" | "unit">): number | null {
  const size = (x: typeof a) => (x.unit in DAYS ? { days: true, n: x.n * DAYS[x.unit] } : { days: false, n: x.unit === "y" ? x.n * 12 : x.n });
  const [x, y] = [size(a), size(b)];
  return x.days === y.days || Math.sign(x.n) !== Math.sign(y.n) || !x.n ? x.n - y.n : null;
}
/** Ajoute une condition à un chemin ; `null` si elle contredit ce qui y mène déjà. */
function add(when: Condition[], c: Condition): Condition[] | null {
  const mine = when.filter((x) => x.base === c.base);
  const values = mine.filter((x) => x.kind === "value");
  if (c.kind === "value") {
    const is = values.find((x) => x.op === "is");
    if (c.op === "is") {
      if (is ? is.value !== c.value : values.some((x) => x.value === c.value) || (!c.value && mine.some((x) => x.kind === "date"))) return null;
      return is ? when : [...when.filter((x) => !values.includes(x as never)), c];
    }
    if (is) return is.value === c.value ? null : when;
    return values.some((x) => x.value === c.value) ? when : [...when, c];
  }
  if (values.some((x) => x.op === "is" && !x.value)) return null;
  let out = when;
  for (const x of mine) {
    if (x.kind !== "date") continue;
    const d = compareOffsets(x, c);
    if (d === null) continue;
    if (x.op !== c.op) {
      if (c.op === "before" ? d >= 0 : d <= 0) return null;
    } else if (c.op === "before" ? d <= 0 : d >= 0) return when;
    else out = out.filter((y) => y !== x);
  }
  return [...out, c];
}
const opposite = (c: Condition): Condition => (c.kind === "date" ? { ...c, op: c.op === "before" ? "from" : "before" } : { ...c, op: c.op === "is" ? "isNot" : "is" });
/** Les deux issues d'une condition, sans celles que le chemin exclut. */
const both = (when: Condition[], c: Condition): Test[] =>
  [true, false].flatMap((outcome) => {
    const next = add(when, outcome ? c : opposite(c));
    return next ? [{ outcome, when: next }] : [];
  });

function equals(a: Val, b: Val, when: Condition[], ignoreCase = false): Test[] {
  if (typeof a === "string" && typeof b === "string") return [{ outcome: ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b, when }];
  const [moment, text] = typeof a === "string" ? [b as Moment, a] : [a, b];
  if (typeof text !== "string" || !moment.attr || moment.n) return unreadable("comparison");
  return both(when, { kind: "value", op: "is", base: moment.attr, value: text });
}

const FAR = 50 * 365 * 86_400_000;
/** « a est avant b », ramené à aujourd'hui face à une date. */
function isBefore(a: Val, b: Val, when: Condition[]): Test[] {
  const now = (v: Val) => typeof v !== "string" && !v.attr;
  if (now(a) === now(b)) return unreadable("comparison");
  const [today, other] = (now(a) ? [a, b] : [b, a]) as [Moment, Val];
  let date: Moment;
  if (typeof other === "string") {
    const ms = Date.parse(other);
    if (Number.isNaN(ms)) return unreadable("date");
    // « 2999-12-31 » veut dire « jamais » : la comparaison est jouée d'avance.
    if (Math.abs(ms - Date.now()) > FAR) return [{ outcome: ms > Date.now() === now(a), when }];
    date = { attr: other.slice(0, 10), n: 0, unit: "d" };
  } else date = other;
  if (today.n && date.n && today.unit !== date.unit) return unreadable("date");
  const n = date.n - today.n;
  return both(when, { kind: "date", op: now(a) ? "before" : "from", base: date.attr!, n: n || 0, unit: date.n ? date.unit : today.unit });
}

/* ─── Velocity : #if / #elseif / #else / #end, #set, variables simples ─── */

type Expr = { op: "and" | "or"; a: Expr; b: Expr } | { op: "not"; a: Expr } | { op: "eq"; a: Operand; b: Operand; ignoreCase?: boolean };
type Operand = { text: string } | { name: string };
type Node = { text: string } | { set: string; to: Operand } | { branches: { test: Expr | null; body: Node[] }[] };

const TOKEN = /\s*(?:(\$!?\{?[A-Za-z_]\w*\}?)|"([^"]*)"|'([^']*)'|(&&|\|\||==|!=|[!().,=])|(-?\d+)|([A-Za-z]+))/y;
function parseExpression(source: string): Expr {
  const tokens: { kind: "var" | "text" | "op"; value: string }[] = [];
  TOKEN.lastIndex = 0;
  while (source.slice(TOKEN.lastIndex).trim()) {
    const m = TOKEN.exec(source);
    if (!m) return unreadable("velocity");
    const WORDS: Record<string, string> = { and: "&&", or: "||", not: "!", eq: "==", ne: "!=" };
    if (m[1]) tokens.push({ kind: "var", value: m[1].replace(/[^\w]/g, "") });
    else if (m[2] !== undefined || m[3] !== undefined) tokens.push(m[2]?.includes("$") ? unreadable("velocity") : { kind: "text", value: m[2] ?? m[3] });
    else if (m[4]) tokens.push({ kind: "op", value: m[4] });
    else if (m[5]) tokens.push({ kind: "text", value: m[5] });
    else tokens.push({ kind: "op", value: WORDS[m[6]] ?? m[6] });
  }
  let i = 0;
  const is = (value: string) => tokens[i]?.kind === "op" && tokens[i].value === value;
  const take = (value: string) => (is(value) ? Boolean(++i) : false);
  const expect = (value: string) => take(value) || unreadable("velocity");
  const operand = (): Operand => {
    const x = tokens[i++];
    return x?.kind === "var" ? { name: x.value } : x?.kind === "text" ? { text: x.value } : unreadable("velocity");
  };
  const unary = (): Expr => {
    if (take("!")) return { op: "not", a: unary() };
    if (take("(")) {
      const inner = or();
      expect(")");
      return inner;
    }
    const a = operand();
    if (take(".")) {
      const method = tokens[i++]?.value;
      expect("(");
      const b = method === "isEmpty" ? { text: "" } : method === "equals" || method === "equalsIgnoreCase" ? operand() : unreadable("velocity");
      expect(")");
      return { op: "eq", a, b, ignoreCase: method === "equalsIgnoreCase" };
    }
    if (take("==")) return { op: "eq", a, b: operand() };
    expect("!=");
    return { op: "not", a: { op: "eq", a, b: operand() } };
  };
  const and = (): Expr => {
    let a = unary();
    while (take("&&")) a = { op: "and", a, b: unary() };
    return a;
  };
  const or = (): Expr => {
    let a = and();
    while (take("||")) a = { op: "or", a, b: and() };
    return a;
  };
  const out = or();
  return i === tokens.length ? out : unreadable("velocity");
}

function parseVelocity(template: string): Node[] {
  const s = template.replace(/#\*[\s\S]*?\*#/g, "").replace(/##.*$/gm, "");
  let i = 0;
  const DIRECTIVE = /#\{?(if|elseif|else|end|set)\b\}?/g;
  const argument = () => {
    while (/\s/.test(s[i] ?? "")) i++;
    if (s[i] !== "(") return unreadable("velocity");
    const start = ++i;
    let quote = "";
    for (let depth = 1; i < s.length; i++) {
      if (quote) quote = s[i] === quote ? "" : quote;
      else if (s[i] === '"' || s[i] === "'") quote = s[i];
      else if (s[i] === "(") depth++;
      else if (s[i] === ")" && !--depth) return s.slice(start, i++);
    }
    return unreadable("velocity");
  };
  /** Lit jusqu'à une directive qui ferme le bloc, et la rend. */
  const block = (): { nodes: Node[]; closedBy: string } => {
    const nodes: Node[] = [];
    for (;;) {
      DIRECTIVE.lastIndex = i;
      const m = DIRECTIVE.exec(s);
      nodes.push({ text: s.slice(i, m ? m.index : s.length) });
      i = m ? DIRECTIVE.lastIndex : s.length;
      if (!m) return { nodes, closedBy: "" };
      if (m[1] === "set") {
        const set = /^\s*\$!?\{?([A-Za-z_]\w*)\}?\s*=\s*(?:\$!?\{?([A-Za-z_]\w*)\}?|"([^"$]*)"|'([^']*)')\s*$/.exec(argument());
        nodes.push(set ? { set: set[1], to: set[2] ? { name: set[2] } : { text: set[3] ?? set[4] ?? "" } } : unreadable("velocity"));
      } else if (m[1] === "if") {
        const branches: { test: Expr | null; body: Node[] }[] = [];
        let test: Expr | null = parseExpression(argument());
        for (;;) {
          const { nodes: body, closedBy } = block();
          branches.push({ test, body });
          if (closedBy === "end") break;
          if (!test || !closedBy) return unreadable("velocity");
          test = closedBy === "elseif" ? parseExpression(argument()) : null;
        }
        nodes.push({ branches });
      } else return { nodes, closedBy: m[1] };
    }
  };
  const { nodes, closedBy } = block();
  return closedBy ? unreadable("velocity") : nodes;
}

/** Des morceaux mis bout à bout : un texte, ou un attribut seul. */
function joined(parts: Val[]): Val {
  if (parts.every((p) => typeof p === "string")) return parts.join("").trim();
  const kept = parts.filter((p) => typeof p !== "string" || p.trim());
  return kept.length === 1 ? kept[0] : unreadable("concat");
}

function runVelocity(template: string, attributes: Row, ctx: Ctx, implicit: Val | undefined, start: Condition[], depth: number): Path[] {
  type State = { when: Condition[]; vars: Record<string, Val>; out: Val[] };
  const read = (o: Operand, s: State): Path[] =>
    "text" in o ? [{ value: o.text, when: s.when }] : o.name in s.vars ? [{ value: s.vars[o.name], when: s.when }] : o.name in attributes ? paths(attributes[o.name], ctx, implicit, s.when, depth + 1) : unreadable("velocity");
  const test = (e: Expr, s: State): Test[] => {
    if (e.op === "not") return test(e.a, s).map((r) => ({ ...r, outcome: !r.outcome }));
    if (e.op === "eq") return read(e.a, s).flatMap((a) => read(e.b, { ...s, when: a.when }).flatMap((b) => equals(a.value, b.value, b.when, e.ignoreCase)));
    return test(e.a, s).flatMap((r) => (r.outcome === (e.op === "or") ? [r] : test(e.b, { ...s, when: r.when })));
  };
  const text = (source: string, s: State): State[] => {
    let states = [s];
    let at = 0;
    for (const m of source.matchAll(/\$!?(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g)) {
      const before = source.slice(at, m.index);
      at = m.index + m[0].length;
      if (/^[.[(]\w/.test(source.slice(at))) return unreadable("velocity");
      states = states.flatMap((x) => read({ name: m[1] ?? m[2] }, x).map((p) => ({ ...x, when: p.when, out: [...x.out, before, p.value] })));
    }
    return states.map((x) => ({ ...x, out: [...x.out, source.slice(at)] }));
  };
  const run = (nodes: Node[], s: State): State[] =>
    nodes.reduce<State[]>(
      (states, node) =>
        states.flatMap((x) => {
          if ("text" in node) return text(node.text, x);
          if ("set" in node) return read(node.to, x).map((p) => ({ ...x, when: p.when, vars: { ...x.vars, [node.set]: p.value } }));
          let open = [x];
          const done: State[] = [];
          for (const b of node.branches) {
            const results: Test[][] = open.map((o) => (b.test ? test(b.test, o) : [{ outcome: true, when: o.when }]));
            const next = results.flatMap((list, i) => list.map((r) => ({ taken: r.outcome, state: { ...open[i], when: r.when } })));
            done.push(...next.filter((r) => r.taken).flatMap((r) => run(b.body, r.state)));
            open = next.filter((r) => !r.taken).map((r) => r.state);
          }
          return [...done, ...open];
        }),
      [s]
    );
  return run(parseVelocity(template), { when: start, vars: {}, out: [] }).map((s) => ({ value: joined(s.out), when: s.when }));
}

/* ─── Transforms ─── */

const OFFSET = /^(now)?([+-]\d+)?([yMwdh])?(?:\/[yMwdhms])?$/;

function paths(def: unknown, ctx: Ctx, implicit: Val | undefined, when: Condition[], depth: number): Path[] {
  if (depth > 25 || --ctx.budget.left < 0) return unreadable("tooDeep");
  if (typeof def === "string" || typeof def === "number" || typeof def === "boolean") return [{ value: String(def), when }];
  const o = obj(def);
  const a = obj(o.attributes);
  const sub = (d: unknown, w = when) => paths(d, ctx, implicit, w, depth + 1);
  const input = () => (a.input !== undefined ? sub(a.input) : implicit !== undefined ? [{ value: implicit, when }] : unreadable("noInput"));
  /** Branche d'une condition : une variable du transform, un autre transform, ou un texte. */
  const operand = (d: unknown, w: Condition[]): Path[] => {
    const name = typeof d === "string" ? /^\s*\$\{?([A-Za-z_]\w*)\}?\s*$/.exec(d)?.[1] : undefined;
    return name ? (name in a ? sub(a[name], w) : unreadable("velocity")) : sub(d, w);
  };
  const branch = (tests: Test[]) => tests.flatMap((r) => operand(r.outcome ? a.positiveCondition : a.negativeCondition, r.when));

  switch (str(o.type)) {
    case "accountAttribute": {
      const source = str(a.sourceName) || str(a.applicationName) || ctx.sourceNames.get(str(a.sourceId)) || "?";
      return str(a.attributeName) ? [{ value: { attr: `${source}: ${str(a.attributeName)}`, n: 0, unit: "d" }, when }] : unreadable("accountAttribute");
    }
    case "identityAttribute":
      return str(a.name) ? [{ value: { attr: ctx.labels.get(str(a.name)) ?? str(a.name), n: 0, unit: "d" }, when }] : unreadable("identityAttribute");
    case "static": {
      const value = String(a.value ?? "");
      return /[#$]/.test(value) ? runVelocity(value, a, ctx, implicit, when, depth) : [{ value: value.trim(), when }];
    }
    case "reference": {
      const target = ctx.transforms.get(str(a.id));
      if (!target) return unreadable("reference");
      return a.input !== undefined ? sub(a.input).flatMap((p) => paths(target, ctx, p.value, p.when, depth + 1)) : sub(target);
    }
    case "lower":
    case "upper":
    case "trim": {
      const apply = (s: string) => (o.type === "lower" ? s.toLowerCase() : o.type === "upper" ? s.toUpperCase() : s.trim());
      return input().map((p) => ({ ...p, value: typeof p.value === "string" ? apply(p.value) : p.value }));
    }
    case "dateFormat":
      return input();
    case "dateMath": {
      const m = OFFSET.exec(str(a.expression).replace(/\s/g, ""));
      if (!m || Boolean(m[2]) !== Boolean(m[3])) return unreadable("dateMath");
      const shift = { n: Number(m[2] ?? 0), unit: m[3] ?? "d" };
      if (m[1]) return [{ value: { attr: null, ...shift }, when }];
      return input().map((p) => {
        if (!shift.n) return p;
        if (typeof p.value === "string") return Math.abs(Date.parse(p.value) - Date.now()) > FAR ? p : unreadable("dateMath");
        if (p.value.n && p.value.unit !== shift.unit) return unreadable("dateMath");
        return { ...p, value: { ...p.value, n: p.value.n + shift.n, unit: shift.unit } };
      });
    }
    case "dateCompare": {
      const date = (d: unknown, w: Condition[]): Path[] => (str(d).toLowerCase() === "now" ? [{ value: { attr: null, n: 0, unit: "d" }, when: w }] : operand(d, w));
      const op = str(a.operator).toLowerCase();
      if (!/^[lg]te?$/.test(op)) return unreadable("dateCompare");
      return branch(date(a.firstDate, when).flatMap((x) => date(a.secondDate, x.when).flatMap((y) => (op[0] === "l" ? isBefore(x.value, y.value, y.when) : isBefore(y.value, x.value, y.when)))));
    }
    case "conditional": {
      const m = /^\s*(.+?)\s+eq\s+(.+?)\s*$/.exec(str(a.expression));
      if (!m) return unreadable("conditional");
      return branch(operand(m[1], when).flatMap((x) => operand(m[2], x.when).flatMap((y) => equals(x.value, y.value, y.when))));
    }
    case "firstValid": {
      let open = [when];
      const done: Path[] = [];
      for (const v of Array.isArray(a.values) ? a.values : []) {
        const next: Condition[][] = [];
        for (const p of open.flatMap((w) => sub(v, w))) {
          if (typeof p.value === "string") p.value ? done.push(p) : next.push(p.when);
          else if (!p.value.attr) done.push(p);
          else for (const r of both(p.when, { kind: "value", op: "is", base: p.value.attr, value: "" })) r.outcome ? next.push(r.when) : done.push({ value: p.value, when: r.when });
        }
        open = next;
      }
      return [...done, ...open.map((w) => ({ value: "", when: w }))];
    }
    case "lookup": {
      const table = obj(a.table);
      const { default: fallback, ...entries } = table;
      return input().flatMap((p) => {
        let open = [p.when];
        const done: Path[] = [];
        for (const [key, value] of Object.entries(entries)) {
          const tests = open.flatMap((w) => equals(p.value, key, w));
          done.push(...tests.filter((r) => r.outcome).map((r) => ({ value: String(value), when: r.when })));
          open = tests.filter((r) => !r.outcome).map((r) => r.when);
        }
        return [...done, ...open.map((w) => ({ value: fallback === undefined ? "" : String(fallback), when: w }))];
      });
    }
    case "concat": {
      let open: { parts: Val[]; when: Condition[] }[] = [{ parts: [], when }];
      for (const v of Array.isArray(a.values) ? a.values : []) open = open.flatMap((x) => sub(v, x.when).map((p) => ({ parts: [...x.parts, p.value], when: p.when })));
      return open.map((x) => ({ value: joined(x.parts), when: x.when }));
    }
    default:
      return unreadable(str(o.type) || "?");
  }
}

const keyOf = (c: Condition) => JSON.stringify(c.kind === "date" ? [c.op, c.base, c.n, c.n ? c.unit : ""] : [c.op, c.base, c.value]);
/** Réunit les chemins d'un même état : « si x » et « si non x » n'ont plus besoin de parler de x. */
function simplify(list: Condition[][]): Condition[][] {
  const out = [...list];
  for (let again = true; again; ) {
    again = false;
    search: for (let i = 0; i < out.length; i++) {
      for (let j = 0; j < out.length; j++) {
        if (i === j) continue;
        const theirs = new Set(out[j].map(keyOf));
        const extra = out[i].filter((c) => !theirs.has(keyOf(c)));
        const absorbed = out[j].every((c) => out[i].some((x) => keyOf(x) === keyOf(c)));
        const merged = !absorbed && extra.length === 1 && out[i].length === out[j].length && theirs.has(keyOf(opposite(extra[0])));
        if (!absorbed && !merged) continue;
        if (merged) out[j] = out[j].filter((c) => keyOf(c) !== keyOf(opposite(extra[0])));
        out.splice(i, 1);
        again = true;
        break search;
      }
    }
  }
  return out;
}

export type LifecycleReading = {
  /** Façons d'arriver à chaque état ; un état absent n'est jamais rendu par le calcul. */
  when: Map<string, Condition[][]>;
  /** Valeurs rendues qui ne sont pas des états du profil. */
  unknown: string[];
};

/** `null` : pas de calcul, ou un calcul qui ne se lit pas avec certitude. */
export function readLifecycleTransform(def: unknown, stateNames: string[], refs: Omit<Ctx, "budget">): LifecycleReading | null {
  try {
    const a = obj(obj(def).attributes);
    const ctx = { ...refs, budget: { left: 5_000 } };
    // Une correspondance de profil porte l'attribut de compte à côté du transform : c'est son entrée.
    const implicit = str(a.attributeName) && obj(def).type !== "accountAttribute" ? paths({ type: "accountAttribute", attributes: a }, ctx, undefined, [], 0)[0].value : undefined;
    const when = new Map<string, Condition[][]>();
    const unknown = new Set<string>();
    const put = (state: string, w: Condition[] | null) => w && when.set(state, [...(when.get(state) ?? []), w]);
    for (const p of paths(def, ctx, implicit, [], 0)) {
      if (typeof p.value !== "string") {
        // L'attribut porte lui-même le nom technique de l'état.
        if (!p.value.attr || p.value.n) return null;
        for (const s of stateNames) put(s, add(p.when, { kind: "value", op: "is", base: p.value.attr, value: s }));
        continue;
      }
      const value = p.value;
      const state = stateNames.find((s) => s.toLowerCase() === value.toLowerCase());
      if (state) put(state, p.when);
      else if (value) unknown.add(value);
    }
    return { when: new Map([...when].map(([s, list]) => [s, simplify(list)])), unknown: [...unknown] };
  } catch (e) {
    if (e instanceof Unreadable) return null;
    throw e;
  }
}

/* ─── Ordre et événement ─── */

/** Ce qui place un état : son calcul, et ce qu'ISC en dit. Jamais son nom. */
export type Placeable = { technicalName: string; when: Condition[][] | null; identityState: string; priority: number | null; actions: { action: string }[] };
export type Placement = { event: "joiner" | "leaver" | null; /** Établi par le tenant ; sinon l'ordre de ses états le laisse penser, et cela se demande. */ sure: boolean };

/** `a` finit à une date où `b` a déjà pu commencer, et jamais l'inverse. */
function precedes(a: Placeable, b: Placeable): boolean {
  const some = (x: Placeable, y: Placeable) => {
    const dates = (s: Placeable, op: DateCondition["op"]) => (s.when ?? []).flat().filter((c): c is DateCondition => c.kind === "date" && c.op === op);
    return dates(x, "before").some((end) => dates(y, "from").some((start) => start.base === end.base && (compareOffsets(start, end) ?? -1) >= 0));
  };
  return some(a, b) && !some(b, a);
}

/** États dans l'ordre de leurs dates ; à défaut, dans l'ordre que le tenant leur donne. */
export function placeStates<S extends Placeable>(states: S[]): (S & Placement)[] {
  const left = [...states].sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity) || 0);
  const ordered: S[] = [];
  while (left.length) {
    const next = left.findIndex((s) => !left.some((x) => x !== s && precedes(x, s)));
    ordered.push(...left.splice(Math.max(0, next), 1));
  }
  const does = (s: S, ...actions: string[]) => s.actions.some((a) => actions.includes(a.action));
  const said = states.filter((s) => s.identityState === "ACTIVE");
  const enabling = states.filter((s) => !s.identityState && does(s, "ENABLE") && !does(s, "DISABLE", "DELETE"));
  // Dernier recours : « active » est le nom technique de l'état livré par ISC avec chaque profil.
  const active = said.length ? said : enabling.length ? enabling : states.filter((s) => s.technicalName === "active");
  const priorities = active.map((s) => s.priority);
  const place = (s: S): Placement => {
    if (active.includes(s)) return { event: "joiner", sure: Boolean(said.length || enabling.length) };
    const before = active.some((a) => precedes(s, a));
    const after = active.some((a) => precedes(a, s));
    // Une inactivité courte (congé, suspension) suit l'état actif sans être un départ pour autant.
    if (before !== after) return { event: before ? "joiner" : "leaver", sure: before || s.identityState !== "INACTIVE_SHORT_TERM" };
    if (!active.length || s.priority === null || priorities.some((p) => p === null)) return { event: null, sure: false };
    const all = priorities as number[];
    return { event: s.priority < Math.min(...all) ? "joiner" : s.priority > Math.max(...all) ? "leaver" : null, sure: false };
  };
  return ordered.map((s) => ({ ...s, ...place(s) }));
}
