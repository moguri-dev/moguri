; The Windows installer, compiled by Inno Setup 6 (https://jrsoftware.org/isinfo.php). scripts/package-windows.mjs defines the values in {# }.
[Setup]
AppId={#AppUserModelID}
AppName=Moguri
AppVersion={#AppVersion}
AppVerName=Moguri {#AppVersion}
AppPublisher=Moguri maintainers
AppPublisherURL=https://github.com/moguri-dev/moguri
AppSupportURL=https://github.com/moguri-dev/moguri/issues
AppUpdatesURL=https://github.com/moguri-dev/moguri/releases
VersionInfoVersion={#FileVersion}
VersionInfoDescription=Moguri installer
; One fixed folder without administrator rights. The moguri command's TUI looks for Moguri.exe here.
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\Moguri
DisableDirPage=yes
UsePreviousAppDir=no
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64os
ArchitecturesInstallIn64BitMode=x64os
; Windows 11 and Windows Server 2025.
MinVersion=10.0.22000
; [Code] closes Moguri itself, so that drafts are saved and the service stops cleanly.
CloseApplications=no
OutputDir={#OutputFolder}
OutputBaseFilename={#OutputName}
SetupIconFile={#IconFile}
UninstallDisplayIcon={app}\Moguri.exe
UninstallDisplayName=Moguri
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
LZMAUseSeparateProcess=yes

[Messages]
ConfirmUninstall=Remove Moguri from this PC?%n%nYour chats, settings and credentials stay. They are in AppData\Local\Moguri, in the .moguri folder of your user folder and in Credential Manager.
UninstalledAll=Moguri was removed. Your data is still in AppData\Local\Moguri, in the .moguri folder of your user folder and in Credential Manager. Delete it yourself if you no longer need it.
FinishedLabel=Moguri is installed. Local sessions run their commands in Bash from Git for Windows. If you don't have it, get it from https://gitforwindows.org.

[InstallDelete]
; Files of an older version that this one no longer has.
Type: filesandordirs; Name: "{app}\resources"
Type: filesandordirs; Name: "{app}\locales"

[Files]
Source: "{#SourceFolder}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
; Windows shows notifications only for an app whose Start menu entry carries these two, which apps/desktop/src/windows-app.ts names.
Name: "{userprograms}\Moguri"; Filename: "{app}\Moguri.exe"; WorkingDir: "{app}"; AppUserModelID: "{#AppUserModelID}"; AppUserModelToastActivatorCLSID: "{#ToastActivatorCLSID}"

[Run]
Filename: "{app}\Moguri.exe"; Description: "Start Moguri"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; Takes the command's folder off the user's PATH, with the code Settings put it there with.
Filename: "{app}\resources\app\node_modules\node\bin\node.exe"; Parameters: """{app}\resources\app\dist\remove-from-path.mjs"" ""{app}\bin"""; Flags: runhidden; RunOnceId: "path"

[Code]
{ A program that runs cannot be opened for writing. }
function IsRunning(Path: String): Boolean;
var
  Stream: TFileStream;
begin
  Result := False;
  if not FileExists(Path) then Exit;
  try
    Stream := TFileStream.Create(Path, 2);
    Stream.Free;
  except
    Result := True;
  end;
end;

{ Asks a running Moguri to quit, which saves drafts and stops its service. True when none of its programs is left running. }
function QuitMoguri(): Boolean;
var
  App, Node: String;
  ExitCode, Attempt: Integer;
begin
  App := ExpandConstant('{app}\Moguri.exe');
  Node := ExpandConstant('{app}\resources\app\node_modules\node\bin\node.exe');
  if FileExists(App) then begin
    if not Exec(App, '--quit', '', SW_HIDE, ewWaitUntilTerminated, ExitCode) then
      Log('Moguri.exe --quit did not start: ' + SysErrorMessage(ExitCode))
    else
      Log('Moguri.exe --quit ended with ' + IntToStr(ExitCode));
  end;
  { Programs take a moment to end, and a virus scanner can hold a file briefly. }
  for Attempt := 1 to 20 do begin
    Result := not IsRunning(App) and not IsRunning(Node);
    if Result then Exit;
    Sleep(500);
  end;
end;

const
  StillRunning = 'Moguri is still running. Close it and every terminal that runs the moguri command, then try again.';

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not QuitMoguri() then Result := StillRunning;
end;

function InitializeUninstall(): Boolean;
begin
  Result := QuitMoguri();
  while not Result do begin
    Log(StillRunning);
    if UninstallSilent() then Exit;
    if MsgBox(StillRunning, mbError, MB_RETRYCANCEL) <> IDRETRY then Exit;
    Result := QuitMoguri();
  end;
end;
