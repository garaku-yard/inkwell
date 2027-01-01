"use client"

import { Database, Trash2 } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { ClearCacheDialog } from "@/components/settings/clear-cache-dialog"
import { DeleteAccountDialog } from "@/components/settings/delete-account-dialog"
import { getStorage } from "@/lib/storage"
import { getAuthToken } from "@/lib/api"
import { useState } from "react"

interface DataControlSectionProps {
  userEmail: string
}

export function DataControlSection({ userEmail }: DataControlSectionProps) {
  const [showClearCache, setShowClearCache] = useState(false)
  const [showDeleteAccount, setShowDeleteAccount] = useState(false)

  // Account deletion only applies to a cloud account — hidden until one is linked
  // (Clear Cache stays for everyone).
  const hasAccount = getStorage().capabilities.has("auth") || getAuthToken() !== null

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-start gap-3">
            <div className="rounded-full bg-blue-100 dark:bg-blue-900/30 p-2">
              <Database className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <CardTitle>Cache Management</CardTitle>
              <CardDescription>
                Clear local data to free up space or resolve issues
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-start justify-between">
            <div>
              <h4 className="font-medium mb-1">Clear Local Cache</h4>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Remove temporary files and cached data from your browser. This won&apos;t delete your projects.
              </p>
            </div>
            <Button variant="outline" onClick={() => setShowClearCache(true)}>
              Clear Cache
            </Button>
          </div>
        </CardContent>
      </Card>

      {hasAccount && (
        <Card className="border-red-200 dark:border-red-900">
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-red-100 dark:bg-red-900/30 p-2">
                <Trash2 className="h-5 w-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <CardTitle className="text-red-600 dark:text-red-400">Danger Zone</CardTitle>
                <CardDescription>
                  Irreversible actions that will permanently affect your account
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-start justify-between">
              <div>
                <h4 className="font-medium mb-1 text-red-600 dark:text-red-400">Delete Account</h4>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Cancel your plan and delete your account. Everything it holds on our servers is erased after 30 days.
                </p>
              </div>
              <Button variant="destructive" onClick={() => setShowDeleteAccount(true)}>
                Delete Account
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <ClearCacheDialog open={showClearCache} onOpenChange={setShowClearCache} />
      <DeleteAccountDialog open={showDeleteAccount} onOpenChange={setShowDeleteAccount} userEmail={userEmail} />
    </div>
  )
}
