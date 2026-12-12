#!/bin/bash
# Liga o agente do robô (Linux). Deixe esta janela aberta enquanto a clínica usa o robô.
# Fica em laço: se o robô se atualizar sozinho (saída 3) ou cair, ele liga de novo.
# Para desligar de vez: Ctrl+C.
cd "$(dirname "$(readlink -f "$0")")"
if [ ! -d ".venv" ]; then
    echo "Primeira execução: instalando..."
    python3 -m venv .venv || { echo "Instale o venv: sudo apt install python3-venv"; read -p "Enter"; exit 1; }
    source .venv/bin/activate
    pip install -r requirements.txt && playwright install chromium
else
    source .venv/bin/activate
fi
[ -f .env ] || { echo "Falta o arquivo .env (copie env.exemplo para .env e preencha)."; read -p "Enter"; exit 1; }

while true; do
    python agente.py
    codigo=$?
    if [ $codigo -eq 3 ]; then
        echo "Atualização instalada. Conferindo dependências e ligando de novo..."
        pip install -q -r requirements.txt
        continue
    fi
    # 0 = desligado normalmente; 130 = Ctrl+C.
    if [ $codigo -eq 0 ] || [ $codigo -eq 130 ]; then
        break
    fi
    echo "O robô parou com erro (código $codigo). Ligando de novo em 30 segundos (Ctrl+C para cancelar)..."
    sleep 30 || break
done
read -p "Agente parado. Enter para fechar."
