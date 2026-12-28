; Lets a running island quit by itself first, so it gives its strip of the screen back.
!macro customUnInit
  ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --quit'
!macroend
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Dynamic Island"
  ${endIf}
!macroend
