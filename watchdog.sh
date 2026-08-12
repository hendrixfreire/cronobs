#!/bin/bash
# Watchdog do Cronobs — verifica se o servidor está vivo e reinicia se necessário
# Criado em 2026-05-25
# Usado pelo cron no perfil default (no_agent mode)
# Silencioso quando tudo ok — só gera saída se algo foi reiniciado

CRONOBS_PORT=8700
HEALTH_URL="http://127.0.0.1:$CRONOBS_PORT/"
LOG="/tmp/cronobs-watchdog.log"
CRONOBS_DIR="$HOME/.hermes/plugins/cronobs"

RESTARTED=0

# 1. Verificar saúde do servidor
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$HEALTH_URL" 2>/dev/null)

if [ "$HTTP_CODE" != "200" ]; then
    echo "[$(date '+%H:%M:%S')] Servidor offline (HTTP $HTTP_CODE). Reiniciando cronobs..." >> "$LOG"

    # Mata processo antigo na porta
    OLD_PID=$(lsof -ti :$CRONOBS_PORT 2>/dev/null)
    if [ -n "$OLD_PID" ]; then
        kill -9 "$OLD_PID" 2>/dev/null
        sleep 1
        echo "   PID $OLD_PID morto" >> "$LOG"
    fi

    # Sobe servidor de novo
    nohup python3 "$CRONOBS_DIR/server.py" > /tmp/cronobs-server.log 2>&1 &
    NEW_PID=$!
    echo "$NEW_PID" > "$CRONOBS_DIR/cronobs.pid"

    # Aguarda ficar vivo
    sleep 3
    CHECK=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "$HEALTH_URL" 2>/dev/null)
    if [ "$CHECK" = "200" ]; then
        echo "   Cronobs reiniciado (PID $NEW_PID) — HTTP $CHECK" >> "$LOG"
        RESTARTED=1
    else
        echo "   FALHA ao reiniciar cronobs (HTTP $CHECK)" >> "$LOG"
    fi
fi

# Só printa stdout se reiniciou (pro cron no_agent reportar)
if [ "$RESTARTED" = "1" ]; then
    echo "[cronobs-watchdog] Servidor reiniciado com sucesso (PID $(cat "$CRONOBS_DIR/cronobs.pid" 2>/dev/null))"
fi
