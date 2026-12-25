!include "${PROJECT_DIR}\dist\engine\pack\runtime.nsh"
!include "FileFunc.nsh"

; 쓰던 판을 지우기 전에 빈 공간부터 본다. 설치한 뒤 1.1GB이고, 푸는 동안 더 든다.
!macro customInit
  ${GetRoot} "$INSTDIR" $R0
  ${DriveSpace} "$R0\" "/D=F /S=M" $R1
  ${if} $R1 < 3000
    MessageBox MB_OK|MB_ICONEXCLAMATION "$R0 드라이브에 빈 공간이 3GB 있어야 아테나를 설치할 수 있습니다. 지금은 $R1MB 남았습니다. 공간을 비우고 다시 열어 주세요." /SD IDOK
    SetErrorLevel 2
    Quit
  ${endIf}
  ; 트레이에 켜져 있으면 엔진까지 꺼지기를 기다린다. 켜진 채로 깔면 잡고 있는 파일을 바꾸지 못한다.
  ; 앱이 꺼져 있어도 오래 쉬던 앱을 처음 부르면 1분을 넘기기도 해서(0.1.3에서 겪음) 넉넉히 기다린다.
  ${if} ${FileExists} "$INSTDIR\아테나.exe"
    nsExec::Exec /TIMEOUT=180000 '"$INSTDIR\아테나.exe" --quit'
    Pop $R0
    ${if} $R0 != 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "켜져 있는 아테나를 끄지 못해 설치하지 않았습니다. 화면 오른쪽 아래 아테나 아이콘에서 끝내기를 누른 뒤 다시 열어 주세요." /SD IDOK
      SetErrorLevel 2
      Quit
    ${endIf}
  ${endIf}
!macroend

; 파이썬 묶음은 파일이 1만 개가 넘는다. electron-builder는 임시 폴더에 풀고 다시 옮기는데, 옮길 때 백신이 파일마다 살펴 10분 가까이 걸린다.
; 묶을 때 만든 목록으로 파일 수와 필수 실행 파일, 고지, PDF와 브라우저 부품을 확인한다.
!macro customFiles_x64
  File /oname=$PLUGINSDIR\runtime.7z "${PROJECT_DIR}\dist\engine\pack\runtime.7z"
  SetOutPath "$INSTDIR\resources"
  Nsis7z::Extract "$PLUGINSDIR\runtime.7z"
  Delete "$PLUGINSDIR\runtime.7z"
  SetOutPath "$INSTDIR"
  ${GetSize} "$INSTDIR\resources\runtime" "/S=0K" $R0 $R1 $R2
  ${GetSize} "$INSTDIR\resources\app\app\pdf\node_modules" "/S=0K" $R3 $R4 $R5
  ${GetSize} "$INSTDIR\resources\app\app\browser\node_modules" "/S=0K" $R6 $R7 $R8
  ${if} $R1 == ${RUNTIME_FILES}
  ${andIf} $R4 == ${PDF_FILES}
  ${andIf} $R7 == ${BROWSER_FILES}
    !insertmacro CheckRuntimeFiles athenaIncomplete
    Goto athenaExtracted
  ${endIf}
  athenaIncomplete:
    RMDir /r "$INSTDIR\resources\runtime"
    RMDir /r "$INSTDIR\resources\app\app\pdf\node_modules"
    RMDir /r "$INSTDIR\resources\app\app\browser\node_modules"
    MessageBox MB_OK|MB_ICONEXCLAMATION "아테나를 다 설치하지 못했습니다. PC를 다시 켜고 설치 파일을 한 번 더 열어 주세요. 만들어 둔 문서와 대화는 그대로 있습니다." /SD IDOK
    SetErrorLevel 2
    Quit
  athenaExtracted:
!macroend

; 탐색기에서 파일을 오른쪽 단추로 누르면 "보내기"에 아테나가 나온다. 고른 파일을 넣어 큰 창을 연다.
!macro customInstall
  CreateShortCut "$SENDTO\아테나에 맡기기.lnk" "$INSTDIR\아테나.exe"
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "아테나"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "아테나"
    Delete "$SENDTO\아테나에 맡기기.lnk"
    ; 아테나에 둔 것을 남길지 묻는다. 한 번에 설치하는 판은 제거가 조용히 돌아 /SD를 쓰면 묻지 못하므로, 명령줄에 /S를 준 때만 묻지 않고 남긴다.
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/S" $R1
    ${if} ${Errors}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "아테나에 둔 것도 이 PC에서 지울까요?$\r$\n$\r$\n맡긴 일, 받은 자료, 만든 문서와 이전 버전, 배운 것, 학교 양식, 학생 명단, AI 연결이 지워지고 되돌릴 수 없습니다. 다른 곳에 저장한 문서는 남습니다.$\r$\n$\r$\n'아니요'를 누르면 남겨 두며, 다시 설치하면 이어서 쓸 수 있습니다." IDNO athenaKeep
        ; 일과 자료, 엔진 쪽 폴더(기억, ChatGPT 연결)는 앱이 "모두 지우기"와 같은 길로 지운다. 설정과 화면 기억이 남는 폴더는 앱이 꺼진 뒤 여기서 지운다.
        nsExec::Exec /TIMEOUT=180000 '"$INSTDIR\아테나.exe" --wipe'
        Pop $R0
        RMDir /r "$APPDATA\${APP_FILENAME}"
        ${if} ${FileExists} "$APPDATA\${APP_FILENAME}\*.*"
          StrCpy $R0 1
        ${endIf}
        StrCpy $R1 "$APPDATA\${APP_FILENAME}"
        !ifdef APP_PRODUCT_FILENAME
          RMDir /r "$APPDATA\${APP_PRODUCT_FILENAME}"
          ${if} ${FileExists} "$APPDATA\${APP_PRODUCT_FILENAME}\*.*"
            StrCpy $R0 1
          ${endIf}
          StrCpy $R1 "$R1$\r$\n$APPDATA\${APP_PRODUCT_FILENAME}"
        !endif
        !ifdef APP_PACKAGE_NAME
          StrCpy $R1 "$R1$\r$\n$APPDATA\${APP_PACKAGE_NAME}"
          RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
          ${if} ${FileExists} "$APPDATA\${APP_PACKAGE_NAME}\*.*"
            StrCpy $R0 1
          ${endIf}
        !endif
        ${if} $R0 != 0
          MessageBox MB_OK|MB_ICONEXCLAMATION "다 지우지 못한 것이 있습니다. 열려 있는 문서를 닫고 아래 경로에서 본인의 아테나 자료와 엔진 폴더만 확인해 지워 주세요.$\r$\n$\r$\n$R1$\r$\n%ProgramData%\school-agent-*"
        ${endIf}
      athenaKeep:
    ${endIf}
  ${endIf}
!macroend
