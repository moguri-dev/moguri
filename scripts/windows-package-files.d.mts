export const WINDOWS_ARCH: "x64";
export function windowsPackageNames(version: string): { installer: string; sums: string; attestation: string };
export function windowsAssetNames(version: string): string[];
export function windowsFileVersion(version: string): string;
export const LONGEST_INSTALLED_PATH: number;
export function installerDefinitions(input: { version: string; source: string; output: string; icon: string }): string[];
