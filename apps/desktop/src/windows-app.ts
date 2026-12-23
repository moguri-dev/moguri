/** Names Windows knows the installed app by. The installer (scripts/windows-package-files.mjs) writes the same ones into the Start menu entry. */
export const APP_USER_MODEL_ID = "dev.moguri.app";
/** Lets a click on a notification in the notification center reach the app. It must match the Start menu entry and never change. */
export const TOAST_ACTIVATOR_CLSID = "{21F05928-F47C-4112-ADB9-C069A2F698F1}";
/** `Moguri.exe --quit` closes the running app and its service. The installer and uninstaller run it before they touch the files. */
export const QUIT_ARGUMENT = "--quit";
