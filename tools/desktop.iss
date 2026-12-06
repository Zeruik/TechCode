[Setup]
AppId={code:InstallId}
AppName=TechCode
AppPublisher=TechABJ
AppPublisherURL=https://github.com/Zeruik
VersionInfoCopyright=Copyright (C) 2026 TechABJ (@Zeruik)
AppVersion=1.6.0
AppVerName=TechCode 1.6.0
DefaultDirName={code:DefaultTechCodeDir}
DefaultGroupName=TechCode
LicenseFile=..\assets\agreement.txt
DisableProgramGroupPage=yes
DisableDirPage=no
DisableWelcomePage=no
UsePreviousAppDir=yes
UsePreviousTasks=yes
UsePreviousLanguage=no
UsePreviousPrivileges=no
OutputDir=..\out
OutputBaseFilename=TechCode-1.6.0-x64-Setup
SetupIconFile=..\assets\techcode.ico
WizardSmallImageFile=..\assets\installer.png
UninstallDisplayIcon={app}\techcode.ico
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
WizardResizable=yes
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: desktopicon; Description: "创建桌面快捷方式"; GroupDescription: "快捷方式"
Name: startmenu; Description: "创建开始菜单快捷方式"; GroupDescription: "快捷方式"

[Files]
#include "..\build\files.iss"
Source: "..\assets\agreement.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\TechCode"; Filename: "{app}\TechCode.exe"; IconFilename: "{app}\techcode.ico"; WorkingDir: "{app}"; AppUserModelID: "local.techcode.desktop"; Tasks: startmenu
Name: "{userdesktop}\TechCode"; Filename: "{app}\TechCode.exe"; IconFilename: "{app}\techcode.ico"; WorkingDir: "{app}"; AppUserModelID: "local.techcode.desktop"; Tasks: desktopicon

[Run]
Filename: "{app}\TechCode.exe"; Description: "打开 TechCode"; Flags: nowait postinstall skipifsilent

Filename: "{app}\TechCode.exe"; WorkingDir: "{app}"; Flags: nowait; Check: AppUpgrade

[Code]
function AppUpgrade: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:TECHCODEUPDATE|0}') = '1');
end;
function InstallId(Param: String): String;
var
  Key: String;
begin
  Key := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\';
  Result := 'local.techcode.desktop';
  if (not RegKeyExists(HKCU, Key + Result + '_is1')) and
     RegKeyExists(HKCU, Key + 'local.claudecodecodex.desktop_is1') then
    Result := 'local.claudecodecodex.desktop';
end;

function DefaultTechCodeDir(Param: String): String;
begin
  if DirExists('E:\') then
    Result := 'E:\TechCode'
  else
    Result := ExpandConstant('{localappdata}\Programs\TechCode');
end;

procedure RemoveOwnedLink(Location, Executable: String);
var
  Wsh, Link: Variant;
begin
  if not FileExists(Location) then Exit;
  try
    Wsh := CreateOleObject('WScript.Shell');
    Link := Wsh.CreateShortcut(Location);
    if (CompareText(Link.TargetPath, Executable) = 0) and (Link.Arguments = '') then
      DeleteFile(Location);
  except
    Log('Existing shortcut preserved');
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Old, NewExe: String;
begin
  if CurStep <> ssPostInstall then Exit;
  NewExe := ExpandConstant('{app}\TechCode.exe');
  if not WizardIsTaskSelected('desktopicon') then
    RemoveOwnedLink(ExpandConstant('{userdesktop}\TechCode.lnk'), NewExe);
  if not WizardIsTaskSelected('startmenu') then
    RemoveOwnedLink(ExpandConstant('{userprograms}\TechCode.lnk'), NewExe);
  Old := ExpandConstant('{app}\ClaudeCodeCodex.exe');
  if FileExists(Old) and FileExists(NewExe) then
    if CompareText(GetSHA256OfFile(Old),'25fc80b49a7d77c32fe9ba33da369770aed77733a65df32f774655b944e64400') = 0 then
    begin
      RemoveOwnedLink(ExpandConstant('{userdesktop}\ClaudeCodeCodex.lnk'), Old);
      RemoveOwnedLink(ExpandConstant('{userprograms}\ClaudeCodeCodex.lnk'), Old);
      DeleteFile(Old);
    end;
end;
