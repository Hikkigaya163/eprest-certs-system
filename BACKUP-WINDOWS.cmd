@echo off
setlocal
cd /d "%~dp0"
title EPREST - Backup
if exist "runtime\node.exe" (
  "runtime\node.exe" tools\backup.js
) else (
  node.exe tools\backup.js
)
if errorlevel 1 echo Nao foi possivel concluir a copia. Inicie o painel antes do primeiro backup.
pause
