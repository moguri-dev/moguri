import { linuxLocalRuntime } from "../../scripts/linux-support.mjs";

/** Hidden desktop windows run on macOS and, with a display server such as Xvfb, on Linux. */
export const desktopHost = process.platform === "darwin" || process.platform === "linux";
export const DESKTOP_HOST_REASON = "Hidden desktop windows run on macOS and Linux.";

/** Local sessions run on macOS, and on Linux once the pinned SDK has the Linux Local runtime (scripts/linux-support.mjs). */
export const localRuntime = process.platform === "darwin" || process.platform === "linux" && linuxLocalRuntime();
export const LOCAL_RUNTIME_REASON = "Local sessions run on macOS, and on Linux from the SDK release named by LINUX_LOCAL_SDK in scripts/linux-support.mjs.";
