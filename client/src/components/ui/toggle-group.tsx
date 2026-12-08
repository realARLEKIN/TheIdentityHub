import { createContext, useContext } from "react"
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group"

import { cn } from "@/lib/utils"

/*
 * Commutateur segmenté à choix unique (même rendu que la liste d'onglets).
 * Base UI raisonne en tableau de valeurs et autorise de tout désélectionner :
 * ici la valeur est une chaîne, et recliquer l'élément actif ne vide pas le choix,
 * sauf avec `allowEmpty` (valeur `null` = rien de choisi).
 */
type Size = "sm" | "default"
const SizeContext = createContext<Size>("default")

type Choice<Value> =
  | { allowEmpty?: false; value: Value; onValueChange: (value: Value) => void }
  | { allowEmpty: true; value: Value | null; onValueChange: (value: Value | null) => void }

function ToggleGroup<Value extends string>({
  value,
  onValueChange,
  allowEmpty,
  size = "default",
  className,
  ...props
}: Omit<ToggleGroupPrimitive.Props<Value>, "value" | "defaultValue" | "onValueChange" | "multiple"> &
  Choice<Value> & { size?: Size }) {
  return (
    <SizeContext.Provider value={size}>
      <ToggleGroupPrimitive<Value>
        data-slot="toggle-group"
        value={value === null ? [] : [value]}
        onValueChange={(v) => {
          const next = v[0] ?? null
          if (next !== null || allowEmpty) (onValueChange as (value: Value | null) => void)(next)
        }}
        className={cn(
          "inline-flex w-fit items-center rounded-lg bg-muted p-[3px] text-muted-foreground",
          size === "sm" ? "h-7" : "h-8",
          className
        )}
        {...props}
      />
    </SizeContext.Provider>
  )
}

function ToggleGroupItem({ className, ...props }: TogglePrimitive.Props) {
  const size = useContext(SizeContext)
  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      className={cn(
        "inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent font-medium whitespace-nowrap text-foreground/60 transition-all outline-none hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-pressed:bg-background data-pressed:text-foreground data-pressed:shadow-sm dark:text-muted-foreground dark:data-pressed:border-input dark:data-pressed:bg-input/30 dark:data-pressed:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        size === "sm" ? "px-2 text-xs" : "px-3 text-sm",
        className
      )}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem }
