@echo off
setlocal
cd /d "%~dp0"
title EPREST - Certificados v0.2.1
echo.
echo   EPREST - Certificados
echo   Abra http://127.0.0.1:3510 se o navegador nao abrir.
echo.
if exist "runtime\node.exe" (
  "runtime\node.exe" eprest.cjs --abrir
) else (
  where node.exe >nul 2>&1
  if errorlevel 1 goto faltou
  node.exe eprest.cjs --abrir
)
if errorlevel 1 goto falha
exit /b 0
:faltou
echo Extraia a pasta inteira do ZIP. Se necessario, instale o Node.js 24.24.
:falha
echo Confira a mensagem acima e o arquivo LEIA-PRIMEIRO.txt.
pause
exit /b 1
