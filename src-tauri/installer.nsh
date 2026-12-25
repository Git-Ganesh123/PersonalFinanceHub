; Removes what src/notify/pc.rs writes to the registry. An update runs the
; uninstaller too, and the app writes the entries again when it next opens.
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\io.github.git-ganesh123.personalfinancehub.reminders"
  DeleteRegKey HKCU "Software\Classes\CLSID\{6F0D6C5E-3B0A-4B57-9D0E-5A1C7F24B8D3}"
!macroend
