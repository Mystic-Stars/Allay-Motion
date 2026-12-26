@echo off
setlocal
cd /d "%~dp0..\.." || exit /b 1
title Supporter Console
call corepack pnpm exec tsx scripts/supporter-console/server.ts production
if errorlevel 1 pause
