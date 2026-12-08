@echo off
rem Liga o agente do robô (Windows). Deixe esta janela aberta enquanto a clínica usa o robô.
rem Fica em laço: se o robô se atualizar sozinho (saída 3) ou cair, ele liga de novo.
cd /d "%~dp0"
if not exist .venv (
  echo Primeira execucao: instalando...
  python -m venv .venv || (echo Instale o Python 3 em python.org & pause & exit /b 1)
  call .venv\Scripts\activate.bat
  pip install -r requirements.txt && playwright install chromium
) else (
  call .venv\Scripts\activate.bat
)
if not exist .env (echo Falta o arquivo .env - copie env.exemplo para .env e preencha. & pause & exit /b 1)
:laco
python agente.py
if %errorlevel%==3 (
  echo Atualizacao instalada. Ligando de novo...
  pip install -q -r requirements.txt
  goto laco
)
if %errorlevel%==0 goto fim
echo O robo parou com erro. Ligando de novo em 30 segundos...
timeout /t 30
goto laco
:fim
pause
