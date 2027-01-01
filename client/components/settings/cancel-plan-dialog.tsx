"use client"

import { useState } from "react"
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

interface CancelPlanDialogProps {
  planName: string
  /** When the paid period ends, already formatted. */
  endsOn: string | null
  /** The plan carries organizations, which become read-only when it ends. */
  hasOrganizations: boolean
  /** A payment is outstanding. */
  pastDue: boolean
  /** Cancels the plan. A rejection's message is shown and the dialog stays open. */
  cancel: () => Promise<void>
  onClose: () => void
}

/** Confirms that a paid plan should stop renewing, and says what happens when it ends. */
export function CancelPlanDialog({ planName, endsOn, hasOrganizations, pastDue, cancel, onClose }: CancelPlanDialogProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setSaving(true)
    setError(null)
    try {
      await cancel()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't cancel your plan. Try again.")
      setSaving(false)
    }
  }

  const ends = endsOn ? `on ${endsOn}` : "when the current period does"
  return (
    <AlertDialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel {planName}?</AlertDialogTitle>
          <AlertDialogDescription>
            {pastDue
              ? `Your plan ends ${ends} and won't renew. The payment that failed may still be collected.`
              : `You keep ${planName} until it ends ${ends}. It won't renew, and you move to the free plan.`}
            {hasOrganizations && " Organizations you own become read-only then. Their projects can still be opened and exported."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Keep plan</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              // Stay open until the server answers, so a failure can be shown.
              e.preventDefault()
              void confirm()
            }}
            disabled={saving}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Cancelling plan" /> : "Cancel plan"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
