import type {
  UpdateProfileData,
  UpdateProfileResponse,
} from "@/services/settings"
import type { Organization } from "@/services/organization"

// ─── Settings ─────────────────────────────────────────────────────────────

export interface SettingsStorage {
  updateProfile(data: UpdateProfileData): Promise<UpdateProfileResponse>
  /** Upload a new avatar image; resolves to the stored URL. Hosted-only —
   *  the local (desktop) impl rejects with NotSupportedError. */
  uploadAvatar(file: File): Promise<string>
  changePassword(currentPassword: string, newPassword: string): Promise<void>
  verifyPassword(password: string): Promise<boolean>
  /** Ends the plan and deletes the account. Refused while the account belongs to
   *  an organization. On the desktop this also removes this computer's projects. */
  deleteAccount(): Promise<void>
  /** The account's organizations on the server. Unlike `organizations.list`, this
   *  leaves out the ones that only live on this device. */
  accountOrganizations(): Promise<Organization[]>
  /** Pure client-side cache wipe. Implementations that don't keep a cache can
   *  no-op. */
  clearCache(): Promise<void>
}
