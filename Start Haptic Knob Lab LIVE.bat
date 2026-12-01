@echo off
title Haptic Knob Lab LIVE - close this window to stop (drive switches off)
cd /d "%~dp0live"
echo.
echo  Haptic Knob Lab - LIVE server
echo  -----------------------------
echo  The page opens in your browser at http://127.0.0.1:8794
echo  Nothing is sent to the drive until you press Connect on the page.
echo  Close any other EtherCAT program first. Keep the app's browser tab in front: if it is hidden
echo  or this window is closed, the drive stops within half a second.
echo.
python server.py
echo.
echo  Server stopped.
pause
