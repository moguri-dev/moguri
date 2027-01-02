import { useEffect } from "react";
import { Icon } from "./Icon.tsx";
import { WorkspaceContextMenu, type WorkspaceMenuPoint } from "./WorkspaceContextMenu.tsx";

/** Adds a project from a folder on this computer or a repository. Opened by the folder button and by a right-click on the list's free space. */
export function AddProjectMenu({ point, localAllowed, modal, choose, close }: {
  point: WorkspaceMenuPoint; localAllowed: boolean; modal: (open: boolean) => void; choose: (mode: "import" | "clone") => void; close: (restore?: boolean) => void;
}) {
  useEffect(() => { modal(true); return () => modal(false); }, [modal]);
  return <WorkspaceContextMenu label="Add a project" point={point} close={close}>
    <button role="menuitem" onClick={() => { close(false); choose("import"); }}><Icon name="Files" />Import local folder</button>
    <button role="menuitem" disabled={!localAllowed} title={localAllowed ? undefined : "Local cloning is blocked by execution policy"} onClick={() => { close(false); choose("clone"); }}><Icon name="Candidates" />Clone repository</button>
  </WorkspaceContextMenu>;
}
