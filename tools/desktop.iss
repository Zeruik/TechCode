#define ShortcutIcon "techcode-" + Copy(GetSHA256OfFile("..\assets\techcode.ico"), 1, 16) + ".ico"
[Setup]
AppId={code:InstallId}
AppName=TechCode
AppPublisher=TechABJ
AppPublisherURL=https://github.com/Zeruik/TechCode
AppSupportURL=https://github.com/Zeruik/TechCode/issues
AppUpdatesURL=https://github.com/Zeruik/TechCode/releases/latest
VersionInfoCopyright=Copyright (C) 2026 TechABJ (@Zeruik)
AppVersion=3.2.4
AppVerName=TechCode 3.2.4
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
OutputBaseFilename=TechCode-3.2.4-x64-Setup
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
Name: "{userprograms}\TechCode - 离线历史审阅"; Filename: "{app}\TechCode.exe"; Parameters: "--offline-history"; IconFilename: "{app}\{#ShortcutIcon}"; WorkingDir: "{app}"; Tasks: startmenu
Name: "{userprograms}\TechCode"; Filename: "{app}\TechCode.exe"; IconFilename: "{app}\{#ShortcutIcon}"; WorkingDir: "{app}"; AppUserModelID: "local.techcode.desktop"; Tasks: startmenu
Name: "{userdesktop}\TechCode"; Filename: "{app}\TechCode.exe"; IconFilename: "{app}\{#ShortcutIcon}"; WorkingDir: "{app}"; AppUserModelID: "local.techcode.desktop"; Tasks: desktopicon

[Run]
Filename: "{app}\TechCode.exe"; Description: "打开 TechCode"; Flags: nowait postinstall skipifsilent

Filename: "{app}\TechCode.exe"; WorkingDir: "{app}"; Flags: nowait; Check: AppUpgrade

[Code]
const
  LocationKey = 'Software\TechABJ\TechCode';
  MediaHelp = 'https://support.microsoft.com/zh-cn/windows/experience/platform-variants/media-feature-pack-for-windows-n';
  RepairHelp = 'https://support.microsoft.com/zh-cn/windows/experience/backup-recovery/using-system-file-checker-in-windows';
  FrameworkHelp = 'https://learn.microsoft.com/zh-cn/dotnet/framework/install/on-windows-and-server';
var
  ForgetProfile, Failed: Boolean;
  RestoreOnFailure: Boolean;
  Targets, Originals, Replacements: TStringList;
  RuntimePage: TWizardPage;
  RuntimePageNeeded: Boolean;
  RuntimeSummary: TNewStaticText;
  RuntimeDetails: TNewMemo;
  RuntimeButtons: array[0..5] of TNewButton;

// Only optional feature dependencies, never an install prerequisite. The x64
// package imports Media Foundation lazily and has no external MSVC runtime
// import in either Electron or the shipped ConPTY modules.
procedure CheckRuntime;
var
  OS: TWindowsVersion;
  Edition, ProductName, Details: String;
  FxRelease: Cardinal;
  MissingMedia, IsN, MissingShell, MissingFx, MissingAutomation, OldTerminal: Boolean;
  I, Slot, W: Integer;
begin
  if WizardSilent then Exit;
  GetWindowsVersionEx(OS);
  OldTerminal := (OS.Major = 10) and (OS.Build < 17763);
  MissingMedia := not FileExists(ExpandConstant('{sys}\mf.dll')) or
    not FileExists(ExpandConstant('{sys}\mfplat.dll')) or
    not FileExists(ExpandConstant('{sys}\mfreadwrite.dll'));
  IsN := False;
  if MissingMedia then
  begin
    RegQueryStringValue(HKLM64, 'SOFTWARE\Microsoft\Windows NT\CurrentVersion', 'EditionID', Edition);
    RegQueryStringValue(HKLM64, 'SOFTWARE\Microsoft\Windows NT\CurrentVersion', 'ProductName', ProductName);
    IsN := (Copy(Edition,Length(Edition),1) = 'N') or (Pos(' N ', ' ' + ProductName + ' ') > 0);
  end;
  MissingShell := not FileExists(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'));
  MissingAutomation := not FileExists(ExpandConstant('{sys}\UIAutomationCore.dll'));
  MissingFx := not FileExists(ExpandConstant('{win}\Microsoft.NET\Framework64\v4.0.30319\clr.dll')) or
    not FileExists(ExpandConstant('{win}\Microsoft.NET\Framework64\v4.0.30319\csc.exe'));
  // A refused registry read by itself is not evidence of a missing framework.
  if RegQueryDWordValue(HKLM64, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full', 'Release', FxRelease) then
    MissingFx := MissingFx or (FxRelease < 378389);

  Details := '';
  if MissingMedia then
  begin
    if IsN then
      Details := '媒体播放可能受限。请在 Windows 可选功能中添加“媒体功能包”（Media Feature Pack），按系统提示重启。' + #13#10#13#10
    else
      Details := '未找到完整的 Windows 媒体组件，部分音视频可能无法播放。请查看系统修复指南。' + #13#10#13#10;
  end;
  if MissingShell then
    Details := Details + '未找到系统自带的 Windows PowerShell，默认终端和窗口操作可能不可用。' + #13#10#13#10;
  if MissingAutomation then
    Details := Details + '未找到 Windows UI 自动化组件，可能无法识别窗口控件。' + #13#10#13#10;
  if MissingFx then
    Details := Details + '未检测到完整的 .NET Framework 4.x 运行或编译组件，可能无法连接桌面窗口。' + #13#10#13#10;
  if OldTerminal then
    Details := Details + '内置终端需要 Windows 10 1809 或更高版本的伪控制台支持。请通过 Windows 更新检查可用版本。';
  RuntimePageNeeded := Details <> '';
  if not RuntimePageNeeded then
  begin
    RuntimeSummary.Caption := '未发现上述组件缺失';
    Details := '点击“下一步”继续安装。';
  end
  else RuntimeSummary.Caption := '部分功能可能受限，仍可继续安装';
  RuntimeDetails.Text := Trim(Details);
  RuntimeButtons[0].Visible := MissingMedia and IsN;
  RuntimeButtons[1].Visible := MissingMedia and IsN;
  RuntimeButtons[2].Visible := MissingShell or MissingAutomation or (MissingMedia and not IsN) or MissingFx;
  RuntimeButtons[3].Visible := MissingFx;
  RuntimeButtons[4].Visible := OldTerminal;
  Slot := 0;
  W := (RuntimePage.SurfaceWidth - ScaleX(16)) div 3;
  for I := 0 to 5 do
    if RuntimeButtons[I].Visible then
    begin
      RuntimeButtons[I].SetBounds((Slot mod 3)*(W+ScaleX(8)),
        RuntimePage.SurfaceHeight - ScaleY(60) + (Slot div 3)*ScaleY(32), W, ScaleY(26));
      Slot := Slot + 1;
    end;
end;

procedure RuntimeClick(Sender: TObject);
var
  Destination: String;
  ErrorCode: Integer;
begin
  if WizardSilent then Exit;
  if Sender = RuntimeButtons[5] then
  begin
    CheckRuntime;
    Exit;
  end;
  // Only static Microsoft support pages and built-in Settings pages. No
  // downloaded executables, automatic installs, elevation or registry writes.
  if Sender = RuntimeButtons[0] then Destination := 'ms-settings:optionalfeatures'
  else if Sender = RuntimeButtons[1] then Destination := MediaHelp
  else if Sender = RuntimeButtons[2] then Destination := RepairHelp
  else if Sender = RuntimeButtons[3] then Destination := FrameworkHelp
  else if Sender = RuntimeButtons[4] then Destination := 'ms-settings:windowsupdate'
  else Exit;
  if not ShellExec('open', Destination, '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode) then
    MsgBox('无法打开下列页面。可以继续安装，稍后手动检查。' + #13#10 + Destination, mbInformation, MB_OK);
end;

procedure AddRuntimePage;
var
  I: Integer;
begin
  if WizardSilent then Exit;
  RuntimePage := CreateCustomPage(wpLicense, '检查 Windows 组件',
    '下方入口仅打开系统设置或微软指南。安装向导不会自动更改系统。');
  RuntimeSummary := TNewStaticText.Create(RuntimePage);
  RuntimeSummary.Parent := RuntimePage.Surface;
  RuntimeSummary.Font.Style := [fsBold];
  RuntimeSummary.Font.Color := $3614BB;
  RuntimeDetails := TNewMemo.Create(RuntimePage);
  RuntimeDetails.Parent := RuntimePage.Surface;
  RuntimeDetails.SetBounds(0, ScaleY(25), RuntimePage.SurfaceWidth, RuntimePage.SurfaceHeight-ScaleY(95));
  RuntimeDetails.ReadOnly := True;
  RuntimeDetails.WordWrap := True;
  RuntimeDetails.ScrollBars := ssVertical;
  RuntimeDetails.BorderStyle := bsNone;
  RuntimeDetails.Color := RuntimePage.Surface.Color;
  for I := 0 to 5 do
  begin
    RuntimeButtons[I] := TNewButton.Create(RuntimePage);
    RuntimeButtons[I].Parent := RuntimePage.Surface;
    RuntimeButtons[I].OnClick := @RuntimeClick;
  end;
  RuntimeButtons[0].Caption := '打开可选功能';
  RuntimeButtons[1].Caption := '媒体安装指南';
  RuntimeButtons[2].Caption := '系统修复指南';
  RuntimeButtons[3].Caption := '.NET 安装指南';
  RuntimeButtons[4].Caption := 'Windows 更新';
  RuntimeButtons[5].Caption := '重新检测';
  CheckRuntime;
end;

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
  AddRuntimePage;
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

// Inno removes new files on cancellation but may leave replaced ones in
// place. Only stage known program files, never the profile or project tree.
function BackupPath(Index: Integer): String;
begin
  Result := ExpandConstant('{tmp}\tc-previous-') + IntToStr(Index);
end;

function SaveProgramFile(Rel, Expected: String): Boolean;
var
  Target, Original, Backup: String;
begin
  Result := False;
  Target := AddBackslash(WizardDirValue) + Rel;
  if not FileExists(Target) then
  begin
    Result := True;
    Exit;
  end;
  if not PlainPath(Target) then Exit;
  Original := GetSHA256OfFile(Target);
  if CompareText(Original,Expected) <> 0 then
  begin
    Backup := BackupPath(Targets.Count);
    if not CopyFile(Target,Backup,False) then Exit;
    if GetSHA256OfFile(Backup) <> Original then Exit;
    Targets.Add(Target);
    Originals.Add(Original);
    Replacements.Add(Expected);
  end;
  Result := True;
end;

procedure ClearBackupList;
begin
  if Targets <> nil then Targets.Free;
  if Originals <> nil then Originals.Free;
  if Replacements <> nil then Replacements.Free;
  Targets := nil;
  Originals := nil;
  Replacements := nil;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '无法备份旧版程序文件。请关闭 TechCode 并检查磁盘空间，再重新升级。';
  RestoreOnFailure := False;
  ClearBackupList;
  Targets := TStringList.Create;
  Originals := TStringList.Create;
  Replacements := TStringList.Create;
  try
#include "..\build\rollback.iss"
    RestoreOnFailure := True;
    Result := '';
  except
    Log('Unable to prepare program rollback');
  end;
end;

function RestoreProgramFile(Index: Integer): Boolean;
var
  Target, Current, Backup: String;
begin
  Result := False;
  Target := Targets[Index];
  Backup := BackupPath(Index);
  if not PlainPath(ExtractFileDir(Target)) then Exit;
  if FileExists(Target) then
  begin
    if not PlainPath(Target) then Exit;
    Current := GetSHA256OfFile(Target);
    if Current = Originals[Index] then
    begin
      Result := True;
      Exit;
    end;
    if CompareText(Current,Replacements[Index]) <> 0 then Exit;
  end
  else if Attributes(Target) <> $FFFFFFFF then Exit;
  if GetSHA256OfFile(Backup) <> Originals[Index] then Exit;
  if not CopyFile(Backup,Target,False) then Exit;
  Result := GetSHA256OfFile(Target) = Originals[Index];
end;

procedure DeinitializeSetup;
var
  I: Integer;
  Incomplete: Boolean;
begin
  Incomplete := False;
  if RestoreOnFailure then
    for I := 0 to Targets.Count - 1 do
      try
        if not RestoreProgramFile(I) then Incomplete := True;
      except
        Incomplete := True;
      end;
  ClearBackupList;
  if Incomplete then
  begin
    Log('Previous version could not be fully restored');
    SuppressibleMsgBox('升级失败，旧版程序文件未完全恢复。请先用原版安装包修复，再打开 TechCode。',mbError,MB_OK,IDOK);
  end;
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

function IsTaskDatabase(Name, Base: String): Boolean;
begin
  Result := (Name = Base) or (Name = Base + '-wal') or
    (Name = Base + '-shm') or (Name = Base + '-journal');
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
              IsTaskDatabase(F.Name,'plugin-tasks.sqlite') or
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
  RemoveRecord(Profile + '\task-index.sqlite');
  RemoveRecord(Profile + '\task-index.sqlite-wal');
  RemoveRecord(Profile + '\task-index.sqlite-shm');
  RemoveRecord(Profile + '\task-index.sqlite-journal');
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
  if not WizardSilent then
    if PageID = RuntimePage.ID then
    begin
      Result := not RuntimePageNeeded;
      Exit;
    end;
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
  RestoreOnFailure := False;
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
