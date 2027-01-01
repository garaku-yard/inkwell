import { apiClient, getApiBaseUrl } from "@/lib/api"

import type {
  SettingsStorage,
  UpdateProfileResponse,
} from "@/lib/storage"
import type { Organization } from "@/services/organization"

// ─── Settings ─────────────────────────────────────────────────────────────

export const settings: SettingsStorage = {
  updateProfile: (data) =>
    apiClient<UpdateProfileResponse>("users/me", { method: "PATCH", body: data }),
  // Multipart, so it bypasses the JSON apiClient and posts FormData directly.
  uploadAvatar: async (file: File): Promise<string> => {
    const form = new FormData()
    form.append("image", file)
    const res = await fetch(`${getApiBaseUrl()}/api/v1/users/me/avatar`, {
      method: "POST",
      credentials: "include",
      body: form,
    })
    if (!res.ok) {
      if (res.status === 401 && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("session-expired"))
      }
      throw new Error("Avatar upload failed")
    }
    const data = (await res.json()) as { user?: { avatarUrl?: string } }
    return data.user?.avatarUrl ?? ""
  },
  changePassword: async (currentPassword, newPassword) => {
    await apiClient<void>("users/me/password", {
      method: "POST",
      body: { currentPassword, newPassword },
    })
  },
  verifyPassword: (password) =>
    apiClient<boolean>("users/verify-password", {
      method: "POST",
      body: { password },
    }),
  deleteAccount: async () => {
    await apiClient<void>("users/delete-account", { method: "DELETE" })
  },
  accountOrganizations: async () => (await apiClient<Organization[] | null>("organizations")) ?? [],
  clearCache: async () => {
    if (typeof window !== "undefined") {
      localStorage.clear()
      sessionStorage.clear()
    }
  },
}
