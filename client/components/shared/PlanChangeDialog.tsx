"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import type { PlanChange, PlanChangePreview } from "@/lib/storage"
import { changePlan, previewPlanChange } from "@/services/billing"

/** Formats minor units in the currency the payment provider quoted. */
function formatAmount(cents: number, currency: string): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100)
}

function chargeSummary({ dueNowCents, recurringCents, currency, billingCycle, ending }: PlanChangePreview): string {
  const due = formatAmount(Math.abs(dueNowCents), currency)
  const now =
    dueNowCents > 0
      ? `You'll be charged ${due} now.`
      : dueNowCents < 0
        ? `You'll get ${due} in credit towards future bills.`
        : "Nothing is due now."
  if (ending) return `${now} Your plan is still set to end when the current period does.`
  const period = billingCycle === "yearly" ? "year" : "month"
  return `${now} After that, it's ${formatAmount(recurringCents, currency)} per ${period}, tax included.`
}

interface PlanChangeDialogProps {
  /** The requested change. Mount the dialog only while one is pending. */
  change: PlanChange
  title: string
  confirmLabel: string
  onClose: () => void
  /** Called once the plan has changed, before the dialog closes. */
  onChanged: () => void | Promise<void>
}

/**
 * Confirms a change to an existing paid plan. It asks the payment provider for
 * the exact cost first, so nobody is charged an amount they haven't seen.
 */
export function PlanChangeDialog({ change, title, confirmLabel, onClose, onChanged }: PlanChangeDialogProps) {
  const [preview, setPreview] = useState<PlanChangePreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const { tierId, seats, billingCycle } = change

  useEffect(() => {
    let active = true
    previewPlanChange({ tierId, seats, billingCycle })
      .then((p) => active && setPreview(p))
      .catch((err) => active && setError(err instanceof Error ? err.message : "Couldn't work out the cost. Try again."))
    return () => {
      active = false
    }
  }, [tierId, seats, billingCycle])

  const confirm = async () => {
    setSaving(true)
    setError(null)
    try {
      await changePlan({ tierId, seats, billingCycle })
      await onChanged()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change your plan. Try again.")
      setSaving(false)
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {preview ? chargeSummary(preview) : error ? "Your plan hasn't changed." : "Working out the cost…"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose} disabled={saving}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction onClick={confirm} disabled={!preview || saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Changing plan" /> : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
