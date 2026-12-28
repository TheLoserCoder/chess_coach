; Installer for Windows, Inno Setup 6. `Version` and `Stage` come from the command line, see .github/workflows/installer.yml.
; It installs for one user and asks for no administrator. The player's data lies in {app}\data and is never overwritten.
#define Name "Шахматный тренажёр"

[Setup]
AppId={{7C0E3B52-4C0B-4C39-9E0B-5B1D6A0F6E71}
AppName={#Name}
AppVersion={#Version}
AppPublisher=TheLoserCoder
AppPublisherURL=https://github.com/TheLoserCoder/chess_coach
DefaultDirName={localappdata}\Programs\ChessCoach
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputBaseFilename=ChessCoach-Setup-{#Version}
SetupIconFile=..\public\icon.ico
UninstallDisplayIcon={app}\public\icon.ico
UninstallDisplayName={#Name}
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=no

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[InstallDelete]
; Files of the previous version. Nothing here belongs to the player.
Type: filesandordirs; Name: "{app}\dist"
Type: filesandordirs; Name: "{app}\server"
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\data\electron"
Type: filesandordirs; Name: "{app}\data\stockfish-19"

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\start.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\public\icon.ico"; AppUserModelID: "ChessCoach.Trainer"
Name: "{autodesktop}\{#Name}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\start.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\public\icon.ico"; AppUserModelID: "ChessCoach.Trainer"; Tasks: desktopicon

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\start.vbs"""; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,{#Name}}"; Flags: postinstall nowait skipifsilent

[Code]
procedure StopTrainer;
var
  Code: Integer;
begin
  if FileExists(ExpandConstant('{app}\stop.ps1')) then
    Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\stop.ps1') + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopTrainer;
  Result := '';
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
begin
  if Step = usUninstall then
    StopTrainer;
  { A silent removal keeps the data: only the player may decide otherwise. }
  if (Step = usPostUninstall) and DirExists(ExpandConstant('{app}\data')) then
    if SuppressibleMsgBox('Удалить и ваши партии, прогресс уроков и статистику?' + #13#10#13#10 + 'Если оставить, они вернутся после новой установки.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
      DelTree(ExpandConstant('{app}'), True, True, True);
end;
