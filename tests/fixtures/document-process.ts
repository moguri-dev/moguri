import { test as base } from "@playwright/test";
import { localRuntime } from "./desktop-host.ts";

/** Spec files with different `ownProcess` values never share a Playwright worker process. */
export const test = base.extend<object, { ownProcess: string }>({ ownProcess: ["", { scope: "worker", option: true }] });

/**
 * The released SDK checks a document parser's memory with ru_maxrss, which on Linux also counts what the spawning process
 * held at that moment. Fixtures run the service inside the Playwright worker, so after enough earlier specs a parser that
 * used 100 MiB reports more than its 384 MiB ceiling and the document is refused. Until the pinned SDK has the Linux
 * runtime, specs that attach documents start in a new process; after that they share one again, which checks the SDK's fix.
 */
export const documentProcess = (name: string) => ({ ownProcess: localRuntime ? "" : name });
