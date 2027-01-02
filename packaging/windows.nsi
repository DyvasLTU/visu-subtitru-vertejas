; Windows setup. Installs for the current user, so no administrator rights are needed.
; Silent use by the program's own updates:  Setup.exe /S /D=C:\folder
Unicode true
!include MUI2.nsh
!include FileFunc.nsh
!define ID "VisuSubtitruVertejas"
!define EXE "Visu-subtitru-vertejas.exe"
!define TITLE "Visų subtitrų vertėjas"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ID}"

Name "${TITLE}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Visu subtitru vertejas"
InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ManifestDPIAware true
BrandingText "Dovilis Malinauskas"
VIProductVersion "${VERSION}.0.0"
VIAddVersionKey /LANG=0 "ProductName" "${TITLE}"
VIAddVersionKey /LANG=0 "FileDescription" "${TITLE}"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "LegalCopyright" "Dovilis Malinauskas"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Lithuanian"
!insertmacro MUI_LANGUAGE "German"
!insertmacro MUI_LANGUAGE "Polish"
!insertmacro MUI_LANGUAGE "Russian"
LangString BUSY ${LANG_ENGLISH} "The program is running. Close it and try again."
LangString BUSY ${LANG_LITHUANIAN} "Programa paleista. Uždarykite ją ir bandykite dar kartą."
LangString BUSY ${LANG_GERMAN} "Das Programm läuft noch. Schließen Sie es und versuchen Sie es erneut."
LangString BUSY ${LANG_POLISH} "Program jest uruchomiony. Zamknij go i spróbuj ponownie."
LangString BUSY ${LANG_RUSSIAN} "Программа запущена. Закройте её и повторите попытку."

Section
  SetOutPath "$INSTDIR"
  ; A running program cannot be overwritten, but it can be renamed. The new one deletes the .old file at its start.
  Delete "$INSTDIR\${EXE}.old"
  ClearErrors
  IfFileExists "$INSTDIR\${EXE}" 0 fresh
  Rename "$INSTDIR\${EXE}" "$INSTDIR\${EXE}.old"
  IfErrors 0 fresh
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(BUSY)" /SD IDOK
    SetErrorLevel 3
    Quit
  fresh:
  ClearErrors
  SetOverwrite try
  File "${SRC}\${EXE}"
  IfErrors 0 written
    Delete "$INSTDIR\${EXE}"
    Rename "$INSTDIR\${EXE}.old" "$INSTDIR\${EXE}"
    SetErrorLevel 4
    Abort
  written:
  File "${SRC}\SKAITYK.txt"
  SetOutPath "$INSTDIR\licencijos"
  File "${SRC}\licencijos\*.txt"
  SetOutPath "$INSTDIR"
  Delete "$INSTDIR\${EXE}.old"
  WriteUninstaller "$INSTDIR\uninstall.exe"

  ; An update does not bring back shortcuts that the user has removed.
  ReadRegStr $0 HKCU "${UNKEY}" "DisplayVersion"
  StrCmp $0 "" +2
  IfSilent shortcuts_done
  CreateShortcut "$SMPROGRAMS\${TITLE}.lnk" "$INSTDIR\${EXE}"
  CreateShortcut "$DESKTOP\${TITLE}.lnk" "$INSTDIR\${EXE}"
  shortcuts_done:

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${TITLE}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Dovilis Malinauskas"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "URLInfoAbout" "https://github.com/DyvasLTU/visu-subtitru-vertejas"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" "$0"
SectionEnd

; Removes only what was installed. The settings in %AppData%\SRT-Vertejas stay.
Section "Uninstall"
  again:
  ClearErrors
  Delete "$INSTDIR\${EXE}"
  IfErrors 0 free
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(BUSY)" /SD IDCANCEL IDRETRY again
    SetErrorLevel 3
    Quit
  free:
  Delete "$INSTDIR\${EXE}.old"
  Delete "$INSTDIR\SKAITYK.txt"
  Delete "$INSTDIR\licencijos\Commissioner.txt"
  Delete "$INSTDIR\licencijos\Tesseract.txt"
  RMDir "$INSTDIR\licencijos"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${TITLE}.lnk"
  Delete "$DESKTOP\${TITLE}.lnk"
  DeleteRegKey HKCU "${UNKEY}"
SectionEnd
