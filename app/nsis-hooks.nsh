; The app was called Sift before. To Windows the new name is another program, so without this the
; old one would stay installed next to it. Once the new version is in place, the old one is
; uninstalled with its own uninstaller. What the app remembers is not touched: both names use the
; same data folder (the identifier in tauri.conf.json), and a silent uninstall leaves it alone.

; The folder Sift is installed in, empty when it isn't.
Var OldSift

!macro NSIS_HOOK_PREINSTALL
  ; Only our own Sift: another program may carry that name.
  ReadRegStr $OldSift HKCU "${WINDOWSUNINSTKEY}\Sift" "Publisher"
  ${If} $OldSift == "${MANUFACTURER}"
    ReadRegStr $OldSift HKCU "${WINDOWSUNINSTKEY}\Sift" "UninstallString"
    StrCpy $OldSift $OldSift -1 1 ; without its quotes
    ${GetParent} $OldSift $OldSift
  ${Else}
    StrCpy $OldSift ""
  ${EndIf}
  ${If} $OldSift != ""
  ${AndIf} ${FileExists} "$OldSift\sift.exe"
    ; Asks before closing it. The silent uninstall below would close it without a word.
    !insertmacro CheckIfAppIsRunning "$OldSift\sift.exe" "Sift"
  ${Else}
    StrCpy $OldSift ""
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $OldSift != ""
  ${AndIf} $OldSift != $INSTDIR
    DetailPrint "Removing the old version, called Sift"
    ; "_?=" makes it wait, and also keeps the uninstaller from removing itself.
    ExecWait '"$OldSift\uninstall.exe" /S _?=$OldSift'
    ${IfNot} ${FileExists} "$OldSift\sift.exe"
      Delete "$OldSift\uninstall.exe"
      RMDir "$OldSift"
    ${EndIf}
  ${EndIf}
!macroend
