; Built by scripts/package.ts: iscc /DVersion=0.2.0 /DSource=<package folder> primos.iss
; A different Name installs beside the real one, for tests: its own service, program folder and data folder.
#ifndef Name
  #define Name "Primos"
#endif
#ifndef Pack
  #define Pack "lzma2/normal"
#endif

[Setup]
AppId={#Name}-restaurante
AppName={#Name}
AppVersion={#Version}
AppVerName={#Name} {#Version}
VersionInfoVersion={#Version}
DefaultDirName={autopf}\{#Name}
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
Compression={#Pack}
SolidCompression=yes
CloseApplications=no
; Two setups at once, or one opened by hand during an update from Gestão, would change the same files.
SetupMutex={#Name}Setup,Global\{#Name}Setup
OutputBaseFilename={#Name}-Setup-{#Version}
UninstallDisplayName={#Name}
WizardStyle=modern
SetupIconFile=primos.ico
UninstallDisplayIcon={app}\primos.ico

[Languages]
Name: "ptbr"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Files]
Source: "{#Source}\PrimosService.exe"; Flags: dontcopy
Source: "{#Source}\*"; DestDir: "{app}\versions\{#Version}"; Excludes: "\Primos.cmd"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "primos.ico"; DestDir: "{app}"; Flags: ignoreversion
; What the shortcuts open: starts Primos when it is stopped. The install step replaces it later, so an open one never fails the setup.
Source: "{#Source}\PrimosTray.exe"; DestDir: "{app}"; DestName: "Primos.exe"; Flags: onlyifdoesntexist

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\Primos.exe"; IconFilename: "{app}\primos.ico"
Name: "{autodesktop}\{#Name}"; Filename: "{app}\Primos.exe"; IconFilename: "{app}\primos.ico"

; The icon beside the clock, for every Windows user who signs in.
[Registry]
Root: HKLM; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "{#Name}"; ValueData: """{app}\versions\{#Version}\PrimosTray.exe"" {#Name}"; Flags: uninsdeletevalue

[Run]
; Not in a silent update, which runs as the system account: a running icon moves to the new version by itself.
Filename: "{app}\versions\{#Version}\PrimosTray.exe"; Parameters: "{#Name}"; Flags: nowait skipifsilent runasoriginaluser
Filename: "{app}\Primos.url"; Description: "Abrir o Primos"; Flags: postinstall shellexec nowait skipifsilent runasoriginaluser; Check: Ready

; The versions installed by an update from inside Primos are not in the setup's own list.
[UninstallDelete]
Type: filesandordirs; Name: "{app}\versions"
Type: files; Name: "{app}\Primos.url"
Type: files; Name: "{app}\Primos.exe"
Type: files; Name: "{app}\update-result.json"
Type: files; Name: "{app}\update-result.json.new"
Type: files; Name: "{app}\update-steps.txt"
Type: files; Name: "{app}\update-progress.txt"
Type: files; Name: "{app}\update.lock"
Type: filesandordirs; Name: "{app}\update"
Type: filesandordirs; Name: "{app}\before-update"

[Code]
var
  Failed, Halted: Boolean;

function Ready: Boolean;
begin
  Result := not Failed;
end;

function InitializeSetup: Boolean;
var
  Installed: String;
  Current, Offered: Int64;
begin
  Result := True;
  if RegQueryStringValue(HKLM, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#Name}-restaurante_is1', 'DisplayVersion', Installed)
    and StrToVersion(Installed, Current) and StrToVersion('{#Version}', Offered) and (ComparePackedVersion(Offered, Current) < 0) then
  begin
    SuppressibleMsgBox('A versão ' + Installed + ' já está instalada e é mais nova que a {#Version}.', mbError, MB_OK, IDOK);
    Result := False;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  ExtractTemporaryFile('PrimosService.exe');
  // A new version goes to a folder of its own, so Primos stays open while the files are copied. The install step closes it.
  if not DirExists(ExpandConstant('{app}\versions\{#Version}')) then Exit;
  if not Exec(ExpandConstant('{tmp}\PrimosService.exe'), 'setup-stop {#Name}', '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
    Result := 'Não foi possível parar o Primos. Reinicie o computador e tente de novo.'
  else begin
    Halted := True;
    // Installing the same version again replaces the icon's own program.
    Exec(ExpandConstant('{tmp}\PrimosService.exe'), 'close-tray "' + ExpandConstant('{app}\versions\{#Version}') + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if CurStep <> ssPostInstall then Exit;
  Halted := False;
  WizardForm.StatusLabel.Caption := 'Iniciando o Primos…';
  Failed := not Exec(ExpandConstant('{app}\versions\{#Version}\PrimosService.exe'), 'install {#Name}', '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0);
  if Failed then
    SuppressibleMsgBox('O Primos {#Version} não foi instalado. Se havia uma versão anterior, ela continua com os dados de antes. Falta de espaço no disco também causa isto.' + #13#10 + 'Veja ' + ExpandConstant('{commonappdata}\{#Name}\logs\primos.log'), mbError, MB_OK, IDOK);
end;

// Cancelled, or the files could not be copied: the installed version goes on.
procedure DeinitializeSetup;
var
  Code: Integer;
begin
  if Halted then
    Exec(ExpandConstant('{tmp}\PrimosService.exe'), 'setup-start {#Name}', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function GetCustomSetupExitCode: Integer;
begin
  if Failed then Result := 10 else Result := 0;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Command: String;
  Code: Integer;
begin
  // By the version in use, which may be newer than the one this setup installed.
  if (CurUninstallStep = usUninstall) and RegQueryStringValue(HKLM, 'SYSTEM\CurrentControlSet\Services\{#Name}', 'ImagePath', Command) then
  begin
    Delete(Command, 1, 1);
    Exec(Copy(Command, 1, Pos('"', Command) - 1), 'uninstall {#Name}', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
  if CurUninstallStep = usPostUninstall then
    SuppressibleMsgBox('Pedidos, cópias e configurações continuam em ' + ExpandConstant('{commonappdata}\{#Name}') + '.', mbInformation, MB_OK, IDOK);
end;
