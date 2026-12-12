#!/bin/bash
# Faz o robô ligar sozinho quando você entra no computador (Pop!_OS e outros Linux com
# área de trabalho). Abre uma janela do terminal com o iniciar.sh, como você faz hoje.
# Para desfazer: rm ~/.config/autostart/agente-robo.desktop
set -e
PASTA="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
INICIAR="$PASTA/iniciar.sh"
chmod +x "$INICIAR"

# Terminal da área de trabalho: COSMIC (Pop!_OS novo), GNOME (Pop!_OS antigo) ou o padrão do sistema.
if command -v cosmic-term >/dev/null 2>&1; then
    EXEC="cosmic-term -e \"$INICIAR\""
elif command -v gnome-terminal >/dev/null 2>&1; then
    EXEC="gnome-terminal -- \"$INICIAR\""
elif command -v x-terminal-emulator >/dev/null 2>&1; then
    EXEC="x-terminal-emulator -e \"$INICIAR\""
else
    echo "Não achei um terminal conhecido. Abra o iniciar.sh manualmente."
    exit 1
fi

mkdir -p "$HOME/.config/autostart"
cat > "$HOME/.config/autostart/agente-robo.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Robô de autorização
Comment=Liga o robô do portal do plano ao entrar no computador
Exec=$EXEC
Terminal=false
X-GNOME-Autostart-enabled=true
DESKTOP

echo "Pronto: o robô vai ligar sozinho na próxima vez que você entrar no computador."
echo "Arquivo criado: $HOME/.config/autostart/agente-robo.desktop"
