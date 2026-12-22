export const LINUX_LOCAL_SDK: string | null;
export function installedSdkVersion(): string;
export function linuxLocalRuntime(options?: { required?: string | null; installed?: string; env?: NodeJS.ProcessEnv }): boolean;
