"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"

import { DESKTOP_DOWNLOAD_URL, IS_DEMO } from "@/lib/demo"

/** Routes that only make sense with a server account. The demo has none, so
 *  they send the visitor back to their projects. */
const ACCOUNT_ROUTES = ["/login", "/register", "/forgot-password", "/checkout", "/invites", "/shared"]

/**
 * A one-line strip across the top of the browser demo: where the work lives,
 * and where to get the full app. Renders nothing in every other build.
 */
export function DemoBanner() {
  const pathname = usePathname()
  const router = useRouter()
  const onAccountRoute = IS_DEMO && ACCOUNT_ROUTES.some((r) => pathname === r || pathname?.startsWith(`${r}/`))

  useEffect(() => {
    if (onAccountRoute) router.replace("/dashboard")
  }, [onAccountRoute, router])

  if (!IS_DEMO) return null

  return (
    <div
      role="note"
      className="flex shrink-0 items-center justify-center gap-2 border-b border-border bg-muted px-4 py-1.5 text-center text-xs text-muted-foreground"
    >
      <span>Demo — your drafts stay in this browser, nowhere else.</span>
      <a
        href={DESKTOP_DOWNLOAD_URL}
        target="_blank"
        rel="noreferrer"
        className="font-medium text-foreground underline-offset-4 hover:underline"
      >
        Get the desktop app
      </a>
    </div>
  )
}
