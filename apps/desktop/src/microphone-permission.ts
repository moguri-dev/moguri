import type { SystemPreferences } from "electron";

type Permissions = Pick<SystemPreferences, "getMediaAccessStatus" | "askForMediaAccess">;

/**
 * Whether the operating system already lets Moguri use the microphone without asking. Linux has no per-app microphone
 * permission to read, so Moguri's own voice settings are the only gate there. Other systems are not qualified yet.
 */
export function microphoneGranted(platform: NodeJS.Platform, permissions: Pick<SystemPreferences, "getMediaAccessStatus">): boolean {
  if (platform === "darwin") return permissions.getMediaAccessStatus("microphone") === "granted";
  return platform === "linux";
}

export async function microphonePermission(purpose: "capture" | "devices" | "standby", platform: NodeJS.Platform,
  permissions: Permissions): Promise<{ allowed: boolean; prompted: boolean }> {
  if (platform !== "darwin") return { allowed: platform === "linux" || purpose !== "standby", prompted: false };
  if (microphoneGranted(platform, permissions)) return { allowed: true, prompted: false };
  if (purpose === "standby") return { allowed: false, prompted: false };
  return { allowed: await permissions.askForMediaAccess("microphone"), prompted: true };
}
