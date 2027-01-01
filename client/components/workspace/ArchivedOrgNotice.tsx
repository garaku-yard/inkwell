"use client"

import Link from "next/link"
import { isTauri } from "@tauri-apps/api/core"
import { Archive } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { Organization } from "@/services/organization"

function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
}

/** Says why an organization is archived and, for its owner, how to bring it
 *  back. On the desktop org projects live on the device, so they stay editable
 *  and only syncing pauses. */
export function ArchivedOrgNotice({ org, className }: { org: Organization; className?: string }) {
  const effect = isTauri()
    ? "You can keep writing on this device, but changes won't sync."
    : "You can still open and export its projects, but not change them."
  return (
    <div role="status" className={className}>
      <div className="flex items-center justify-between gap-4 rounded-lg border bg-card px-4 py-3">
        <div className="flex items-start gap-3">
          <Archive className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="text-sm">
            <p className="font-medium">{org.name} is archived</p>
            <p className="text-muted-foreground">
              Its Business plan isn&apos;t active. {effect}
            </p>
            {org.deletes_at && (
              <p className="mt-1 text-muted-foreground">
                {isTauri()
                  ? `The copy on Inkwell's servers will be deleted on ${longDate(org.deletes_at)}. Projects on this device stay.`
                  : `It will be deleted with its projects on ${longDate(org.deletes_at)}.`}
              </p>
            )}
          </div>
        </div>
        {org.member_role === "owner" && (
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <Link href="/settings?section=billing">Renew Business</Link>
          </Button>
        )}
      </div>
    </div>
  )
}
