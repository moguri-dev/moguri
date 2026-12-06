import semver from "semver";
import { MoguriSdk, type Connection } from "@moguri-dev/sdk";

/** The app version the running service started with. It does not change when the app on disk is replaced. */
export async function runningServiceVersion(connection: Connection): Promise<string> {
  const sdk = new MoguriSdk(connection);
  try { return (await sdk.application.updates.status()).update.currentVersion; }
  finally { sdk.disconnect(); }
}

/**
 * Restarts a service left running by an older app build. The same or a newer build is kept, so reopening the window never
 * interrupts background agents. An unreadable version keeps the connected service; a failed restart is the caller's error.
 */
export async function restartOutdatedService(connection: Connection, appVersion: string, restart: (expected: Connection) => Promise<Connection>,
  version: (connection: Connection) => Promise<string> = runningServiceVersion): Promise<Connection> {
  let running: string;
  try { running = await version(connection); }
  catch (error) {
    console.error("The running service's version could not be read, so it was not restarted:", error instanceof Error ? error.message : "unknown status failure");
    return connection;
  }
  if (!semver.valid(running) || !semver.valid(appVersion) || !semver.lt(running, appVersion)) return connection;
  console.log(`Restarting the Moguri ${running} service for Moguri ${appVersion}. User terminals are kept.`);
  return restart(connection);
}
