"use client"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"

export type SelectFieldOption = { value: string; label: string; disabled?: boolean }

/** Radix reserves "" for "no value"; this stands in for an option whose value is empty. */
const EMPTY = "__inkwell_empty__"
const toRadix = (value: string) => (value === "" ? EMPTY : value)
const fromRadix = (value: string) => (value === EMPTY ? "" : value)

type Props = {
  value: string
  onValueChange: (value: string) => void
  options: readonly SelectFieldOption[]
  onOpenChange?: (open: boolean) => void
  /** Shown when the value matches no option. */
  placeholder?: string
  id?: string
  "aria-label"?: string
  disabled?: boolean
  size?: "sm" | "default"
  className?: string
}

/**
 * A styled single-choice dropdown with the same shape as a native `<select>`.
 * Native selects open the platform's own menu, which on the Linux desktop
 * (WebKitGTK) is an unstyled GTK popup that ignores the app's theme.
 */
export function SelectField({ value, onValueChange, onOpenChange, options, placeholder, id, disabled, size, className, ...aria }: Props) {
  const seen = new Set<string>()
  const unique = options.filter((option) => !seen.has(option.value) && seen.add(option.value))
  const known = unique.some((option) => option.value === value)
  return (
    <Select value={known ? toRadix(value) : ""} onValueChange={(next) => onValueChange(fromRadix(next))} onOpenChange={onOpenChange} disabled={disabled}>
      <SelectTrigger id={id} aria-label={aria["aria-label"]} size={size} className={cn("w-full bg-background", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {unique.map((option) => (
          <SelectItem key={option.value} value={toRadix(option.value)} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
