import type { MoguriSdk, UpdateStatus } from "@moguri-dev/sdk";

/** What to do when the user installs a waiting download: install it, or let the newer version that came out since replace it first. */
export type NewestUpdate = { status: UpdateStatus } & ({ kind: "install"; id: string } | { kind: "newer"; version: string });

/**
 * Looks for a newer release right before an install, so one restart always reaches the latest version. Returns once the check has settled
 * or a newer version started downloading. Without a connection the verified download is still installed.
 */
export async function newestUpdate(sdk: Pick<MoguriSdk, "application">, version: string, wait = 250): Promise<NewestUpdate> {
  const updates = sdk.application.updates;
  try { await updates.check(); }
  catch (error) { console.warn("Moguri couldn't look for a newer version before installing the downloaded one:", error instanceof Error ? error.message : error); }
  for (;;) {
    const { update: status } = await updates.status(), operation = status.operation, found = operation?.release?.manifest.version;
    if (operation && found && found !== version && ["downloading", "ready"].includes(operation.status)) return { status, kind: "newer", version: found };
    if (!status.progress && operation?.status !== "checking" && operation?.status !== "downloading") {
      if (operation?.status !== "ready") throw new Error(operation?.diagnostic ?? "The downloaded update is no longer available. Check for updates in Settings > General.");
      return { status, kind: "install", id: operation.id };
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}
