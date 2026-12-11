#define ShortcutIcon "techcode-" + Copy(GetSHA256OfFile("..\assets\techcode.ico"), 1, 16) + ".ico"
[Setup]
AppId={code:InstallId}
AppName=TechCode
AppPublisher=TechABJ
AppPublisherURL=https://github.com/Zeruik/TechCode
AppSupportURL=https://github.com/Zeruik/TechCode/issues
AppUpdatesURL=https://github.com/Zeruik/TechCode/releases/latest
VersionInfoCopyright=Copyright (C) 2026 TechABJ (@Zeruik)
AppVersion=2.4.3
AppVerName=TechCode 2.4.3
DefaultDirName={code:DefaultTechCodeDir}
DefaultGroupName=TechCode
LicenseFile=..\assets\agreement.txt
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableWelcomePage=no
UsePreviousAppDir=yes
UsePreviousTasks=yes
UsePreviousLanguage=no
UsePreviousPrivileges=no
OutputDir=..\out
OutputBaseFilename=TechCode-2.4.3-x64-Setup
SetupIconFile=..\assets\techcode.ico
WizardImageFile=..\assets\setup.png
WizardSmallImageFile=..\assets\installer.png
UninstallDisplayIcon={app}\{#ShortcutIcon}
#ifdef TechCodeSign
SignTool=TechCodeSign
SignedUninstaller=yes
#endif
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern light
WizardBackColor=#fff9f8
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: desktopicon; Description: "创建桌面快捷方式"; GroupDescription: "快捷方式"
Name: startmenu; Description: "创建开始菜单快捷方式"; GroupDescription: "快捷方式"

[Files]
Source: "..\assets\techcode.ico"; DestDir: "{app}"; DestName: "{#ShortcutIcon}"; Flags: ignoreversion
#include "..\build\files.iss"
Source: "..\assets\agreement.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\TechCode"; Filename: "{app}\TechCode.exe"; IconFilename: "{app}\{#ShortcutIcon}"; WorkingDir: "{app}"; AppUserModelID: "local.techcode.desktop"; Tasks: startmenu
Name: "{userdesktop}\TechCode"; Filename: "{app}\TechCode.exe"; IconFilename: "{app}\{#ShortcutIcon}"; WorkingDir: "{app}"; AppUserModelID: "local.techcode.desktop"; Tasks: desktopicon

[Run]
Filename: "{app}\TechCode.exe"; Description: "打开 TechCode"; Flags: nowait postinstall skipifsilent

Filename: "{app}\TechCode.exe"; WorkingDir: "{app}"; Flags: nowait; Check: AppUpgrade

[Code]
const
  LocationKey = 'Software\TechABJ\TechCode';
var
  ForgetProfile, Failed: Boolean;

procedure InitializeWizard;
begin
  WizardForm.WelcomeLabel1.Font.Color := $3614BB;
  if FileExists(AddBackslash(WizardDirValue) + 'TechCode.exe') then
  begin
    WizardForm.WelcomeLabel1.Caption := '升级 TechCode';
    WizardForm.WelcomeLabel2.Caption := '已找到现有安装，将在原位置升级。' + #13#10#13#10 +
      WizardDirValue + #13#10#13#10 + '请先保存草稿与文件并结束任务。若程序正在运行，安装向导会列出需要关闭的应用；你也可以先返回保存。升级保留项目、技能和个人数据。';
  end;
  WizardForm.FinishedHeadingLabel.Font.Color := $3614BB;
  WizardForm.PageNameLabel.Font.Color := $3614BB;
end;

function Attributes(Name: String): Cardinal;
  external 'GetFileAttributesW@kernel32.dll stdcall';

function PlainPath(Name: String): Boolean;
var
  Parent: String;
  Attr: Cardinal;
begin
  Result := False;
  if (Length(Name) < 4) or (Copy(Name,2,2) <> ':\') or
      (Pos('\..',Name) <> 0) or (Pos(':',Copy(Name,3,Length(Name))) <> 0) then Exit;
  while Length(Name) > 3 do
  begin
    Attr := Attributes(Name);
    if (Attr = $FFFFFFFF) or ((Attr and $400) <> 0) then Exit;
    Parent := ExtractFileDir(Name);
    if Length(Parent) >= Length(Name) then Exit;
    Name := Parent;
  end;
  Result := True;
end;

function IsProfile(Folder: String): Boolean;
var
  Marker: String;
  Content: AnsiString;
  Bytes: Int64;
begin
  Marker := Folder + '\.techcode-data';
  Result := False;
  if not PlainPath(Marker) then Exit;
  if not FileSize64(Marker, Bytes) then Exit;
  if (Bytes < 8) or (Bytes > 12) then Exit;
  if LoadStringFromFile(Marker, Content) then Result := Trim(String(Content)) = 'TechCode';
end;

procedure RemoveRecord(Name: String);
begin
  if not FileExists(Name) then Exit;
  if not PlainPath(Name) then Failed := True
  else if not DeleteFile(Name) then Failed := True;
end;

function HexId(S: String; N: Integer): Boolean;
var
  I: Integer;
begin
  Result := False;
  if Length(S) <> N then Exit;
  for I := 1 to N do
    if (N = 36) and ((I = 9) or (I = 14) or (I = 19) or (I = 24)) then
    begin
      if S[I] <> '-' then Exit;
    end
    else if Pos(Copy(S,I,1),'0123456789abcdef') = 0 then Exit;
  Result := True;
end;

procedure RemoveRecords(Folder, Kind: String);
var
  F: TFindRec;
  Name: String;
begin
  if not DirExists(Folder) then Exit;
  if not PlainPath(Folder) then
  begin
    Failed := True;
    Exit;
  end;
  if FindFirst(Folder + '\*',F) then
    try
      repeat
        if (F.Name <> '.') and (F.Name <> '..') then
        begin
          Name := Folder + '\' + F.Name;
          if (F.Attributes and $400) <> 0 then Failed := True
          else if (F.Attributes and $10) <> 0 then
          begin
            if (Kind = 'chats') and HexId(F.Name,36) then RemoveRecords(Name,'chat');
            if (Kind = 'chats') and (F.Name = '.recycle') then RemoveRecords(Name,'recycle');
            if (Kind = 'recycle') and HexId(F.Name,36) then RemoveRecords(Name,'ticket');
            if (Kind = 'ticket') and (F.Name = 'records') then RemoveRecords(Name,'chat');
            if (Kind = 'timeline') and HexId(F.Name,64) then RemoveRecords(Name,'version');
            if Kind = 'chromium' then RemoveRecords(Name,Kind);
          end
          else if (Kind = 'chromium') or ((Kind = 'recycle') and ((F.Name = 'auth') or
            ((ExtractFileExt(Name) = '.proof') and HexId(ChangeFileExt(F.Name,''),64)))) or
            ((Kind = 'ticket') and (F.Name = 'entry.json')) or ((Kind = 'chat') and ((F.Name = 'chat.json') or
            (((ExtractFileExt(Name) = '.jpeg') or (ExtractFileExt(Name) = '.txt')) and
              HexId(ChangeFileExt(F.Name,''),36)))) or
            ((Kind = 'version') and ((F.Name = 'index.json') or
              ((ExtractFileExt(Name) = '.gz') and HexId(ChangeFileExt(F.Name,''),36)))) then RemoveRecord(Name);
        end;
      until not FindNext(F);
    finally
      FindClose(F);
    end;
  if PlainPath(Folder) then RemoveDir(Folder);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Profile: String;
begin
  if UninstallSilent then Exit;
  Profile := ExpandConstant('{app}\Data');
  if not IsProfile(Profile) then Exit;
  if FileExists(Profile + '\publisher-ed25519.dpapi') then
  begin
    if (CurUninstallStep = usUninstall) and not UninstallSilent then
      MsgBox('此安装包含签发材料。为保护解密能力，卸载将保留整个 Data 目录。',mbInformation,MB_OK);
    Exit;
  end;
  if CurUninstallStep = usUninstall then
    ForgetProfile := TaskDialogMsgBox('卸载后怎样处理个人记录？', Profile + #13#10#13#10 +
      '项目、工作文件和个人技能将保留。', mbConfirmation, MB_YESNOCANCEL, ['保留个人记录（推荐）'#13#10'以后重新安装时可以继续使用。',
       '永久删除个人记录'#13#10'移除聊天、附件副本、密钥、浏览器记录、定时任务及设置。', '保留记录'], 0) = IDNO;
  if (CurUninstallStep <> usPostUninstall) or not ForgetProfile then Exit;
  RemoveRecord(Profile + '\preferences.json');
  RemoveRecord(Profile + '\logic-repairs.json');
  RemoveRecord(Profile + '\vault.json');
  RemoveRecord(Profile + '\account-github.json');
  RemoveRecord(Profile + '\account-google.json');
  RemoveRecord(Profile + '\update-state.json');
  RemoveRecord(Profile + '\web-logins.json');
  RemoveRecord(Profile + '\web-library.json');
  RemoveRecord(Profile + '\catalog.json');
  RemoveRecord(Profile + '\schedules.json');
  RemoveRecord(Profile + '\usage.json');
  RemoveRecord(Profile + '\pet.json');
  RemoveRecords(Profile + '\chats','chats');
  RemoveRecords(Profile + '\timeline','timeline');
  RemoveRecords(Profile + '\Partitions\techcode-personal','chromium');
  if Failed then MsgBox('部分记录被占用或路径无法安全验证。请检查 ' + Profile,mbInformation,MB_OK);
end;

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
var
  Last: String;
begin
  if RegQueryStringValue(HKCU,LocationKey,'LastInstallDir',Last) and PlainPath(Last) and IsProfile(Last + '\Data') then
  begin
    Result := Last;
    Exit;
  end;
  if DirExists('E:\') then
    Result := 'E:\TechCode'
  else
    Result := ExpandConstant('{localappdata}\Programs\TechCode');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
var
  Existing: String;
begin
  Existing := RemoveBackslashUnlessRoot(WizardDirValue);
  Result := ((PageID = wpSelectDir) or (PageID = wpSelectTasks)) and
    PlainPath(Existing + '\TechCode.exe') and IsProfile(Existing + '\Data');
end;

procedure InitializeUninstallProgressForm;
begin
  UninstallProgressForm.PageNameLabel.Font.Color := $3614BB;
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

procedure RefreshShellItem(Event: Longint; Flags: Cardinal; Item: String; Reserved: Cardinal);
  external 'SHChangeNotify@shell32.dll stdcall';

procedure CurStepChanged(CurStep: TSetupStep);
var
  Old, NewExe: String;
begin
  if CurStep <> ssPostInstall then Exit;
  RegWriteStringValue(HKCU,LocationKey,'LastInstallDir',ExpandConstant('{app}'));
  NewExe := ExpandConstant('{app}\TechCode.exe');
  if not WizardIsTaskSelected('desktopicon') then
    RemoveOwnedLink(ExpandConstant('{userdesktop}\TechCode.lnk'), NewExe);
  if not WizardIsTaskSelected('startmenu') then
    RemoveOwnedLink(ExpandConstant('{userprograms}\TechCode.lnk'), NewExe);
  if WizardIsTaskSelected('desktopicon') then
    RefreshShellItem($00002000, $0005, ExpandConstant('{userdesktop}\TechCode.lnk'), 0);
  if WizardIsTaskSelected('startmenu') then
    RefreshShellItem($00002000, $0005, ExpandConstant('{userprograms}\TechCode.lnk'), 0);
  Old := ExpandConstant('{app}\ClaudeCodeCodex.exe');
  if FileExists(Old) and FileExists(NewExe) then
    if CompareText(GetSHA256OfFile(Old),'25fc80b49a7d77c32fe9ba33da369770aed77733a65df32f774655b944e64400') = 0 then
    begin
      RemoveOwnedLink(ExpandConstant('{userdesktop}\ClaudeCodeCodex.lnk'), Old);
      RemoveOwnedLink(ExpandConstant('{userprograms}\ClaudeCodeCodex.lnk'), Old);
      DeleteFile(Old);
    end;
end;
