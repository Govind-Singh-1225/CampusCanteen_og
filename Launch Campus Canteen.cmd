@echo off
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0launch-canteen.ps1"
if errorlevel 1 pause
