export const LOCAL_PORTS_SDK: string | null;
export function installedSdkVersion(): string;
export function localPortsRuntime(options?: { required?: string | null; installed?: string; env?: NodeJS.ProcessEnv }): boolean;
