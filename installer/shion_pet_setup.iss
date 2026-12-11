; 诗音 Shion Live2D 独立桌宠 v3.0 · Inno Setup 6 标准中文安装包脚本
#define MyAppName "诗音 Shion Live2D 桌宠"
#define MyAppVersion "3.0.0"
#define MyAppPublisher "Shion Live2D Pet"
#define MyAppExeName "AsteriskPet.exe"
#define StagingDir "..\release-staging\ShionLive2DPet"
#define SrcDir "."
#define OutDir "..\release"

[Setup]
AppId={{8C9F2A14-4B7E-4D19-A3E1-7A2F51B6E309}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\ShionLive2DPet
DefaultGroupName={#MyAppName}
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
AllowNoIcons=yes
InfoBeforeFile={#SrcDir}\info_before.txt
OutputDir={#OutDir}
OutputBaseFilename=诗音Shion桌宠_v3.0_Setup
SetupIconFile={#StagingDir}\shion-pet.ico
UninstallDisplayIcon={app}\shion-pet.ico
UninstallDisplayName={#MyAppName} v{#MyAppVersion}
WizardStyle=modern
WizardImageFile={#SrcDir}\wizard_sidebar.bmp
WizardSmallImageFile={#SrcDir}\wizard_small.bmp
Compression=lzma2/max
SolidCompression=yes
LZMAUseSeparateProcess=yes
CloseApplications=yes
CloseApplicationsFilter=AsteriskPet.exe
RestartApplications=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "chinesesimplified"; MessagesFile: "{#SrcDir}\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "autostart"; Description: "{cm:AutoStartTask}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#StagingDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\shion-pet.ico"; Comment: "诗音 Shion · 42层 2K Live2D 独立透明桌宠"
Name: "{group}\使用说明"; Filename: "{app}\使用说明.txt"
Name: "{group}\卸载 {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\诗音 Shion 桌宠"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\shion-pet.ico"; Comment: "诗音 Shion · 42层 2K Live2D 独立透明桌宠"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "ShionLive2DPet"; ValueData: """{app}\{#MyAppExeName}"""; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "taskkill"; Parameters: "/F /IM AsteriskPet.exe"; Flags: runhidden; RunOnceId: "KillShionPetBeforeUninstall"

