"use client"

import { useEffect, useState } from "react"
import { Loader2, AlertTriangle } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/lib/AuthContext"
import { getStorage } from "@/lib/storage"
import type { Organization } from "@/services/organization"
import { accountOrganizations, deleteAccount, verifyPassword } from "@/services/settings"

interface DeleteAccountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  userEmail: string
}

export function DeleteAccountDialog({ open, onOpenChange, userEmail }: DeleteAccountDialogProps) {
  const [step, setStep] = useState<"warning" | "verify" | "confirm">("warning")
  const [password, setPassword] = useState("")
  const [confirmText, setConfirmText] = useState("")
  const [isProcessing, setIsProcessing] = useState(false)
  const { toast } = useToast()
  const { logout, user } = useAuth()
  const [orgs, setOrgs] = useState<Organization[]>([])
  const isDesktop = !getStorage().capabilities.has("auth")

  // Say so up front rather than after the password. The server checks again, so a
  // failed lookup here just moves the message to the last step.
  useEffect(() => {
    if (!open) return
    let stale = false
    accountOrganizations().then((list) => !stale && setOrgs(list), () => {})
    return () => { stale = true }
  }, [open])

  const owned = orgs.find((o) => o.owner_id === user?.id)
  const blockedBy = owned ?? orgs[0]

  const resetDialog = () => {
    setStep("warning")
    setPassword("")
    setConfirmText("")
    setIsProcessing(false)
  }

  const handleClose = () => {
    if (!isProcessing) {
      resetDialog()
      onOpenChange(false)
    }
  }

  const handleProceedToVerify = () => {
    setStep("verify")
  }

  const handleVerifyPassword = async () => {
    if (!password) {
      toast({
        title: "Password required",
        description: "Please enter your password to continue.",
        variant: "destructive",
      })
      return
    }

    setIsProcessing(true)
    try {
      await verifyPassword(password)
      setStep("confirm")
    } catch (error) {
      toast({
        title: "Verification failed",
        description: error instanceof Error ? error.message : "Incorrect password",
        variant: "destructive",
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (confirmText !== "DELETE") {
      toast({
        title: "Confirmation required",
        description: 'Please type "DELETE" to confirm.',
        variant: "destructive",
      })
      return
    }

    setIsProcessing(true)
    try {
      await deleteAccount()
      
      toast({
        title: "Account deleted",
        description: "Your plan has ended and you are signed out. What we hold is erased in 30 days.",
      })
      onOpenChange(false)
      await logout()
    } catch (error) {
      toast({
        title: "Failed to delete account",
        description: error instanceof Error ? error.message : "An error occurred",
        variant: "destructive",
      })
      setIsProcessing(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        {step === "warning" && blockedBy && (
          <>
            <DialogHeader>
              <DialogTitle>
                {owned ? `You own ${blockedBy.name}` : `${blockedBy.name} manages your account`}
              </DialogTitle>
              <DialogDescription className="pt-2">
                {owned
                  ? "Hand it over first, so its members keep their work. In the organization's settings, open Members and choose Make owner for someone else. An admin can then remove you. You can also delete the organization."
                  : blockedBy.member_role === "admin"
                    ? "You are one of its admins, so you can remove yourself under Members in its settings. You can delete your account after that, and the organization keeps its projects."
                    : "Ask one of its admins to remove you from the organization. You can delete your account after that, and the organization keeps its projects."}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={handleClose}>Close</Button>
            </DialogFooter>
          </>
        )}

        {step === "warning" && !blockedBy && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <AlertTriangle className="h-5 w-5" />
                Delete your account?
              </DialogTitle>
              <DialogDescription asChild>
                <div className="pt-4 space-y-3">
                  <ul className="list-disc list-outside pl-5 space-y-1 text-sm">
                    <li>You are signed out everywhere and can&apos;t sign in again.</li>
                    <li>A paid plan ends now, not at the end of the period.</li>
                    <li>Your hosted projects, comments and settings are erased after 30 days.</li>
                    <li>
                      {isDesktop
                        ? "Your projects are removed from this computer now. Vault folders stay on disk."
                        : "Projects saved by the desktop app stay on your computer."}
                    </li>
                  </ul>
                  <p className="text-red-600 dark:text-red-400 font-medium">
                    This can&apos;t be undone. Export anything you want to keep first.
                  </p>
                </div>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="flex-col sm:flex-row gap-2">
              <Button variant="outline" onClick={handleClose}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={handleProceedToVerify}>
                Continue
              </Button>
            </DialogFooter>
          </>
        )}

        {step === "verify" && (
          <>
            <DialogHeader>
              <DialogTitle>Verify Your Identity</DialogTitle>
              <DialogDescription className="pt-2">
                Please enter your password to confirm your identity.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isProcessing) {
                      handleVerifyPassword()
                    }
                  }}
                  disabled={isProcessing}
                  autoFocus
                />
              </div>
            </div>
            <DialogFooter className="flex-col sm:flex-row gap-2">
              <Button variant="outline" onClick={handleClose} disabled={isProcessing}>
                Cancel
              </Button>
              <Button onClick={handleVerifyPassword} disabled={isProcessing}>
                {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Verify
              </Button>
            </DialogFooter>
          </>
        )}

        {step === "confirm" && (
          <>
            <DialogHeader>
              <DialogTitle className="text-red-600 dark:text-red-400">
                Final Confirmation
              </DialogTitle>
              <DialogDescription asChild>
                <div className="pt-2 space-y-3">
                <p className="font-medium text-gray-900 dark:text-gray-100">
                  Are you absolutely sure you want to delete your account?
                </p>
                <p className="text-sm">
                  Account: <span className="font-mono font-medium">{userEmail}</span>
                </p>
                <p className="text-sm">
                  Type <span className="font-mono font-bold">DELETE</span> below to confirm:
                </p>
                </div>
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Input
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="Type DELETE"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isProcessing) {
                      handleDeleteAccount()
                    }
                  }}
                  disabled={isProcessing}
                  autoFocus
                  className="font-mono"
                />
              </div>
            </div>
            <DialogFooter className="flex-col sm:flex-row gap-2">
              <Button variant="outline" onClick={handleClose} disabled={isProcessing}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleDeleteAccount}
                disabled={isProcessing || confirmText !== "DELETE"}
              >
                {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Delete Account Permanently
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
