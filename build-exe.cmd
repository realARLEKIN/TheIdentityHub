@echo off
rem Fabrique l'exécutable portable, avec contrôle de démarrage — double-cliquable.
rem La logique vit dans scripts/build-exe.js ; ce fichier n'est qu'un raccourci Windows.
cd /d "%~dp0"
call npm run build:exe -- --smoke
echo.
pause
