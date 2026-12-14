#!/usr/bin/env python3
"""
Agente do robô de autorização — roda num computador da clínica.

Fica perguntando ao CRM (rotas /api/portal-robot/*) se há pedido. Pedido de
autorização: abre o portal Conecta Saúde (IASEP), preenche os 5 passos, anexa o
laudo e clica em Autorizar. Pedido de cobrança (1.6.0+): gera a Guia de
Faturamento de SP/SADT da guia (6 passos) e salva. Devolve ao CRM o resultado e
o print da tela. "Só simular" para no resumo, sem enviar nem salvar.

A senha do portal fica só no .env deste computador; o CRM nunca a recebe.
Ver docs/portal-robot.md no projeto do CRM.
"""
import json
import os
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

from conecta_portal import ConectaPortal, consultar_guia, msg_curta, preparar_cobranca, salvar_cobranca

VERSAO = "1.7.1"
PASTA = Path(__file__).resolve().parent
load_dotenv(PASTA / ".env")


def env(nome, padrao=""):
    return (os.getenv(nome) or padrao).strip()


CRM_URL = env("CRM_URL").rstrip("/")
AGENT_TOKEN = env("AGENT_TOKEN")
INTERVALO = float(env("INTERVALO_SEGUNDOS", "10"))
CONFIRMACAO_MAX = float(env("CONFIRMACAO_MAX_MINUTOS", "20")) * 60
TIMEOUT_MS = int(env("TIMEOUT_PADRAO_SEGUNDOS", "60")) * 1000
HEADLESS = env("HEADLESS", "0") == "1"
# Só o robô com FAZ_COBRANCA=1 no .env pega os pedidos de cobrança do faturamento (um computador só).
FAZ_COBRANCA = env("FAZ_COBRANCA", "0") == "1"
# Conferência da resposta do plano: de quanto em quanto tempo, parado, olha o portal (0 desliga).
CONSULTA_MINUTOS = float(env("CONSULTA_MINUTOS", "30"))
CONSULTA_POR_RODADA = int(env("CONSULTA_POR_RODADA", "5"))
PASTA_SESSAO = PASTA / "sessao_navegador"
LOG_ARQUIVO = PASTA / "agente.log"

CFG = {
    "TELEFONE_ATENDENTE": env("TELEFONE_ATENDENTE"),
    "EMAIL_ATENDENTE": env("EMAIL_ATENDENTE"),
    "NOME_ATENDENTE": env("NOME_ATENDENTE"),
    "TIPO_DOCUMENTO_ANEXO": env("TIPO_DOCUMENTO_ANEXO", "2661"),
    "JUSTIFICATIVA_BIOMETRIA": env("JUSTIFICATIVA_BIOMETRIA", "Validação Pelo Call Center"),
    "CONDICAO_ATENDIMENTO": env("CONDICAO_ATENDIMENTO", "Paciente no local"),
    # Cobrança, passo 3: usados só quando o portal deixa o campo em branco.
    "TIPO_ATENDIMENTO_COBRANCA": env("TIPO_ATENDIMENTO_COBRANCA", "Terapias"),
    "INDICACAO_ACIDENTE_COBRANCA": env("INDICACAO_ACIDENTE_COBRANCA", "Outros Acidentes"),
    "REGIME_ATENDIMENTO_COBRANCA": env("REGIME_ATENDIMENTO_COBRANCA", "Ambulatorial"),
}


class Cancelado(Exception):
    pass


def log(msg, nivel="info"):
    linha = f"[{datetime.now():%d/%m/%Y %H:%M:%S}] {msg}"
    print(linha, flush=True)
    with open(LOG_ARQUIVO, "a", encoding="utf-8") as f:
        f.write(linha + "\n")


# ------------------------------------------------------------------ conversa com o CRM
def _requisicao(caminho, corpo=None, content_type="application/json", timeout=60):
    req = urllib.request.Request(
        f"{CRM_URL}/api/portal-robot/{caminho}",
        data=corpo if corpo is not None else b"{}",
        method="POST",
        headers={
            "Authorization": f"Bearer {AGENT_TOKEN}",
            "Content-Type": content_type,
            "X-Agent-Version": VERSAO + ("+cobranca" if FAZ_COBRANCA else ""),
            "User-Agent": f"agente-robo-portal/{VERSAO}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        corpo_erro = e.read().decode("utf-8", "replace")[:300]
        if e.code == 401:
            raise SystemExit("O CRM recusou o token do agente (AGENT_TOKEN). Confira o .env.")
        raise RuntimeError(f"CRM respondeu {e.code} em {caminho}: {corpo_erro}")
    except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError) as e:
        # Internet caiu, CRM fora do ar ou resposta estranha: o laço principal espera e tenta de novo.
        raise RuntimeError(f"sem resposta do CRM em {caminho}: {e}")


# A recepção pediu "Conferir agora" (vem na resposta do claim quando não há pedido).
CONFERIR_AGORA = {"sim": False}
# Versão publicada no CRM (vem no claim quando não há pedido): mais nova = se atualiza.
VERSAO_PUBLICADA = {"v": None}
# Código de saída que o iniciar.sh/iniciar.bat entende como "atualizei, me ligue de novo".
SAIDA_ATUALIZADO = 3


def reservar():
    resp = _requisicao("claim")
    CONFERIR_AGORA["sim"] = bool(resp.get("check_now"))
    VERSAO_PUBLICADA["v"] = resp.get("latest_version") or VERSAO_PUBLICADA["v"]
    return resp.get("job")


def _versao(v):
    try:
        return tuple(int(x) for x in str(v).split("."))
    except ValueError:
        return (0,)


def _liberar_sessao_navegador():
    """
    Um Chrome antigo (do robô antes de reiniciar, ou de uma gravação/teste) ainda segura a
    pasta da sessão: o novo abre "em uma sessão de navegador existente" e fecha na hora.
    Fecha esse Chrome que usa a pasta da sessão e tira as travas que ele deixou.
    """
    if os.name == "posix":
        import subprocess
        subprocess.run(["pkill", "-f", f"user-data-dir={PASTA_SESSAO}"], check=False)
        time.sleep(2)
    for trava in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        try:
            (PASTA_SESSAO / trava).unlink()
        except OSError:
            pass


def abrir_navegador(pw):
    """Abre o Chrome do robô com o login guardado; se a pasta estiver presa por outro Chrome, libera e tenta de novo."""
    opcoes = {"headless": HEADLESS, "viewport": {"width": 1400, "height": 900}}
    try:
        return pw.chromium.launch_persistent_context(str(PASTA_SESSAO), **opcoes)
    except Exception as e:
        log(f"O navegador não abriu ({msg_curta(e)}). Fechando um navegador antigo do robô e tentando de novo...", "aviso")
        _liberar_sessao_navegador()
        return pw.chromium.launch_persistent_context(str(PASTA_SESSAO), **opcoes)


def atualizar_se_preciso():
    """
    Parado sem pedido e com versão nova no CRM: baixa os arquivos do agente, grava na
    pasta (o .env e a sessão do navegador não mudam) e devolve True para reiniciar.
    """
    nova = VERSAO_PUBLICADA["v"]
    if not nova or _versao(nova) <= _versao(VERSAO):
        return False
    log(f"Versão nova do robô no CRM ({nova}). Atualizando...")
    try:
        resp = _requisicao("agent-update", timeout=120)
    except RuntimeError as e:
        log(f"Não consegui baixar a atualização: {e}. Tento de novo mais tarde.", "aviso")
        VERSAO_PUBLICADA["v"] = None
        return False
    arquivos = resp.get("files") or {}
    if "agente.py" not in arquivos:
        VERSAO_PUBLICADA["v"] = None
        return False
    # Grava tudo em arquivos temporários e só então troca, para não ficar meio atualizado.
    temporarios = []
    for nome, conteudo in arquivos.items():
        if "/" in nome or "\\" in nome or nome.startswith(".") or nome == ".env":
            continue
        tmp = PASTA / f".{nome}.novo"
        tmp.write_text(conteudo, encoding="utf-8", newline="\r\n" if nome.endswith(".bat") else "\n")
        temporarios.append((tmp, PASTA / nome))
    for tmp, destino in temporarios:
        os.replace(tmp, destino)
        if destino.suffix == ".sh":
            destino.chmod(0o755)
    log(f"Robô atualizado para {resp.get('version')}. Reiniciando...")
    return True


def andamento(job_id, step=None, label=None, status=None, resumo=None):
    corpo = {"job_id": job_id}
    if step is not None:
        corpo["step"] = step
    if label:
        corpo["step_label"] = label
    if status:
        corpo["status"] = status
    if resumo:
        corpo["portal_summary"] = resumo
    st = _requisicao("progress", json.dumps(corpo).encode("utf-8")).get("status")
    return st


def resultado(job_id, outcome, portal_status=None, guide_number=None, message=None, print_png=None,
              billing_guide_number=None, billing_id=None, billing_patient=None):
    limite = uuid.uuid4().hex
    partes = []
    for nome, valor in (("job_id", job_id), ("outcome", outcome), ("portal_status", portal_status),
                        ("guide_number", guide_number), ("message", message),
                        ("billing_guide_number", billing_guide_number), ("billing_id", billing_id),
                        ("billing_patient", billing_patient)):
        if valor:
            partes.append(f'--{limite}\r\nContent-Disposition: form-data; name="{nome}"\r\n\r\n{valor}\r\n'.encode("utf-8"))
    if print_png:
        partes.append(
            f'--{limite}\r\nContent-Disposition: form-data; name="screenshot"; filename="print.png"\r\n'
            f"Content-Type: image/png\r\n\r\n".encode("utf-8") + print_png + b"\r\n"
        )
    partes.append(f"--{limite}--\r\n".encode("utf-8"))
    for tentativa in range(3):  # o resultado é o que mais importa não perder
        try:
            return _requisicao("result", b"".join(partes), f"multipart/form-data; boundary={limite}")
        except RuntimeError as e:
            log(f"   falha ao enviar resultado ({tentativa + 1}/3): {e}", "aviso")
            time.sleep(5)
    log("   ATENÇÃO: não consegui avisar o CRM do resultado. Confira o pedido na tela.", "erro")
    return None


def guias_para_conferir():
    return _requisicao("plan-checks").get("checks") or []


def enviar_conferencia(job_id, dados):
    corpo = dict(dados, job_id=job_id)
    return _requisicao("plan-check", json.dumps(corpo).encode("utf-8"))


def enviar_guia_tiss(job_id, arquivo):
    corpo = Path(arquivo).read_bytes()
    return _requisicao(f"plan-check-file?job_id={job_id}", corpo, content_type="application/pdf", timeout=120)


def _pular(job_id):
    """Sem leitura desta vez: só avisa o CRM para não repetir o "Conferir agora" sem parar."""
    try:
        _requisicao("plan-check", json.dumps({"job_id": job_id, "skipped": True}).encode("utf-8"))
    except RuntimeError:
        pass


def conferir_respostas(abrir_navegador, portal):
    """
    Parado sem pedido: lê no portal a resposta das guias enviadas (só leitura).
    Só abre o navegador se houver guia para conferir; quem chama fecha a janela no fim.
    Devolve True se abriu o navegador.
    """
    try:
        guias = guias_para_conferir()
    except RuntimeError as e:
        log(f"Sem conexão com o CRM para a conferência: {e}", "aviso")
        return False
    guias = [g for g in guias[:CONSULTA_POR_RODADA] if g.get("guide_number")]
    if not guias:
        return False
    page = abrir_navegador()
    for g in guias:
        numero = g.get("guide_number")
        if not numero:
            continue
        nome = g.get("patient_name") or g.get("card_number") or ""
        pedido = (g.get("requested_at") or "")[:10]
        desde = None
        if pedido:
            d = datetime.strptime(pedido, "%Y-%m-%d") - timedelta(days=3)
            desde = d.strftime("%d/%m/%Y")
        pasta = tempfile.mkdtemp(prefix="tiss_")
        try:
            dados = consultar_guia(portal, page, numero, desde, datetime.now().strftime("%d/%m/%Y"), pasta_tiss=pasta)
        except Exception as e:
            log(f"   conferência da guia {numero} ({nome}) falhou: {msg_curta(e)}", "aviso")
            _pular(g["job_id"])
            continue
        # Não achou e não deu para ampliar o período: guia antiga pode só estar fora do padrão do portal.
        if not dados.get("found") and not dados.get("date_filter") and pedido:
            if datetime.now() - datetime.strptime(pedido, "%Y-%m-%d") > timedelta(days=9):
                log(f"   conferência: guia {numero} · {nome} · fora do período da pesquisa; confira no portal", "aviso")
                _pular(g["job_id"])
                continue
        tiss = dados.pop("tiss_file", None)
        situacao = dados.get("situation") or ("não encontrada" if not dados.get("found") else "?")
        log(f"   conferência: guia {numero} · {nome} · {situacao}" + (" · guia TISS baixada" if tiss else ""))
        try:
            enviar_conferencia(g["job_id"], dados)
            if tiss:
                enviar_guia_tiss(g["job_id"], tiss)
        except RuntimeError as e:
            log(f"   não consegui avisar o CRM da conferência: {e}", "aviso")
    return True


def baixar_laudo(job):
    laudo = job["payload"]["laudo"]
    if not job.get("laudo_url"):
        raise RuntimeError("o CRM não entregou o link do laudo")
    sufixo = Path(laudo.get("name") or "laudo.pdf").suffix.lower() or ".pdf"
    if sufixo not in (".pdf", ".jpg", ".jpeg", ".png"):
        sufixo = ".pdf"
    destino = Path(tempfile.mkdtemp(prefix="laudo_")) / f"laudo{sufixo}"
    with urllib.request.urlopen(job["laudo_url"], timeout=120) as r, open(destino, "wb") as f:
        f.write(r.read())
    return destino


def baixar_anexos(job):
    """Laudo + outros anexos do pedido (CRM manda extra_urls a partir de 12/2026)."""
    arquivos = [baixar_laudo(job)]
    pasta = arquivos[0].parent
    for n, anexo in enumerate(job.get("extra_urls") or [], 2):
        sufixo = Path(anexo.get("name") or "anexo.pdf").suffix.lower()
        if sufixo not in (".pdf", ".jpg", ".jpeg", ".png"):
            sufixo = ".pdf"
        destino = pasta / f"anexo{n}{sufixo}"
        with urllib.request.urlopen(anexo["url"], timeout=120) as r, open(destino, "wb") as f:
            f.write(r.read())
        arquivos.append(destino)
    return arquivos


# ------------------------------------------------------------------ um pedido
def processar(page, portal, job):
    jid = job["id"]
    p = job["payload"]
    nome = p.get("patient_name") or p["card_number"]
    log(f"Pedido {jid[:8]} · {nome} · {job['mode']} · " + ", ".join(f"{t['code']} x{t['quantity']}" for t in p["procedures"]))

    def passo(n, texto):
        st = andamento(jid, n, texto)
        if st == "cancelado":
            raise Cancelado()

    print_png = None
    try:
        arquivos = baixar_anexos(job)
        portal._login(page)
        portal._abrir_nova_guia(page)
        passo(1, "Beneficiário")
        benef, guia = portal._passo1(page, p["card_number"])
        log(f"   beneficiário: {benef} | guia prestador: {guia or '?'}")
        passo(2, "Solicitante")
        prof = p["professional"]
        portal._passo2(page, {"nome": prof["name"], "conselho": prof["council"], "registro": prof["register"],
                              "uf": prof.get("uf") or "", "cbo": prof["cbo"]})
        passo(3, "Solicitação (CID e terapias)")
        portal._passo3(page, p["cid"], [(t["code"], int(t["quantity"])) for t in p["procedures"]], p.get("observation"))
        passo(4, "Executante")
        portal._proximo(page, 5)
        passo(5, "Anexando o laudo" if len(arquivos) == 1 else f"Anexando {len(arquivos)} arquivos")
        portal._passo5(page, arquivos)
        print_png = page.screenshot(full_page=True)
    except Cancelado:
        log("   cancelado pela recepção antes do envio.", "aviso")
        resultado(jid, "erro", message="Cancelado pela recepção.", print_png=_print(page))
        return
    except Exception as e:  # nada foi enviado ao plano
        log(f"   ERRO (nada foi enviado): {e}", "erro")
        traceback.print_exc()
        resultado(jid, "erro", message=msg_curta(e), print_png=_print(page))
        return

    resumo = {"beneficiary": benef, "provider_guide": guia}
    if job["mode"] == "simular":
        log("   simulação: parou no resumo, nada enviado.")
        resultado(jid, "simulado", guide_number=guia, message="Simulação: preencheu tudo e parou no resumo.", print_png=print_png)
        return

    st = andamento(jid, 6, "Resumo — aguardando confirmação", status="aguardando_confirmacao", resumo=resumo)
    log("   no resumo: enviando ao plano..." if st == "confirmado" else "   no resumo: aguardando confirmação da recepção no CRM...")
    inicio = time.time()
    while st == "aguardando_confirmacao" and time.time() - inicio < CONFIRMACAO_MAX:
        time.sleep(3)
        st = andamento(jid)
    if st != "confirmado":
        motivo = "Cancelado pela recepção." if st == "cancelado" else "Ninguém confirmou a tempo. Nada foi enviado."
        log(f"   {motivo}", "aviso")
        resultado(jid, "erro", message=motivo, print_png=print_png)
        return

    # A partir daqui a solicitação pode ser criada no portal: nunca repetir sozinho.
    andamento(jid, 6, "Clicando em Autorizar")
    try:
        status_portal = portal._autorizar(page)
    except Exception as e:
        log(f"   ATENÇÃO: cliquei em Autorizar mas não li o resultado: {e}", "erro")
        resultado(jid, "verificar", guide_number=guia,
                  message="Cliquei em Autorizar mas não consegui ler a resposta do portal. Confira no portal.",
                  print_png=_print(page))
        return
    log(f"   OK: {status_portal}")
    resultado(jid, "enviado", portal_status=status_portal, guide_number=guia, print_png=_print(page))


# ------------------------------------------------------------------ uma cobrança
PORTAL_COBRANCA = "conecta_iasep_cobranca"


def _navegador_caiu(e):
    return "has been closed" in str(e) or "Target closed" in str(e)


def processar_cobranca(page, portal, job, navegador=None):
    jid = job["id"]
    p = job["payload"]
    nome = p.get("patient_name") or p.get("card_number") or f"guia {p.get('typed_number') or '?'}"
    log(f"Cobrança {jid[:8]} · {nome} · {job['mode']} · {len(p.get('sessions') or [])} sessões")

    def passo(n, texto):
        st = andamento(jid, n, texto)
        if st == "cancelado":
            raise Cancelado()

    for tentativa in (1, 2):
        try:
            portal._login(page)
            info = preparar_cobranca(portal, page, p, passo)
            print_png = page.screenshot(full_page=True)
            break
        except Cancelado:
            log("   cancelado pelo faturamento antes de salvar.", "aviso")
            resultado(jid, "erro", message="Cancelado pelo faturamento.", print_png=_print(page))
            return
        except Exception as e:  # nada foi salvo no portal
            if tentativa == 1 and navegador is not None and _navegador_caiu(e):
                # A janela fechou no meio (antes de Salvar): abre outra e refaz esta cobrança do começo.
                log("   o navegador fechou no meio; abrindo de novo e refazendo esta cobrança (nada foi salvo).", "aviso")
                page = navegador(novo=True)
                continue
            log(f"   ERRO (nada foi salvo): {e}", "erro")
            traceback.print_exc()
            mensagem = ("a janela do navegador do robô fechou no meio; nada foi salvo, mande esta guia de novo"
                        if _navegador_caiu(e) else msg_curta(e))
            resultado(jid, "erro", message=mensagem, print_png=_print(page))
            return

    guia_cob = info.get("guia_cobranca")
    if job["mode"] == "simular":
        log("   simulação: parou no Resumo, nada salvo.")
        resultado(jid, "simulado", print_png=print_png, billing_guide_number=guia_cob, billing_patient=info.get("beneficiario"),
                  message=f"preencheu as {info['sessoes']} sessões e parou no Resumo, sem salvar.")
        return

    st = andamento(jid, 6, "Resumo", status="aguardando_confirmacao", resumo={"provider_guide": info.get("guia")})
    inicio = time.time()
    while st == "aguardando_confirmacao" and time.time() - inicio < CONFIRMACAO_MAX:
        time.sleep(3)
        st = andamento(jid)
    if st != "confirmado":
        motivo = "Cancelado pelo faturamento." if st == "cancelado" else "Ninguém confirmou a tempo. Nada foi salvo."
        resultado(jid, "erro", message=motivo, print_png=print_png)
        return

    # Daqui em diante a cobrança pode ter sido salva no portal: nunca repetir sozinho.
    andamento(jid, 6, "Salvando a cobrança")
    try:
        portal_id, guia = salvar_cobranca(portal, page)
    except Exception as e:
        log(f"   ATENÇÃO: cliquei em Salvar mas não li o resultado: {e}", "erro")
        resultado(jid, "verificar", billing_guide_number=guia_cob, billing_patient=info.get("beneficiario"), print_png=_print(page),
                  message="Cliquei em Salvar mas não consegui ler a resposta do portal. Confira a cobrança no portal.")
        return
    log(f"   OK: cobrança salva (guia {guia or guia_cob or '?'}, id {portal_id or '?'})")
    resultado(jid, "enviado", portal_status="Cobrança salva", print_png=_print(page),
              billing_guide_number=guia or guia_cob, billing_id=portal_id, billing_patient=info.get("beneficiario"),
              message=f"Cobrança salva no portal com {info['sessoes']} sessões.")


def _pagina_viva(ctx):
    """Uma aba que responde, ou None se o navegador foi fechado."""
    try:
        abertas = [pg for pg in ctx.pages if not pg.is_closed()]
        page = abertas[0] if abertas else ctx.new_page()
        page.evaluate("1")
        return page
    except Exception:
        return None


def _print(page):
    try:
        return page.screenshot(full_page=True)
    except Exception:
        return None


# ------------------------------------------------------------------ laço principal
def conferir_config():
    faltando = [n for n in ("CRM_URL", "AGENT_TOKEN", "PORTAL_USUARIO", "PORTAL_SENHA",
                            "TELEFONE_ATENDENTE", "EMAIL_ATENDENTE", "NOME_ATENDENTE") if not env(n)]
    if faltando:
        raise SystemExit("Preencha no .env do agente: " + ", ".join(faltando))
    if not CRM_URL.startswith("https://") and "localhost" not in CRM_URL and "127.0.0.1" not in CRM_URL:
        raise SystemExit("CRM_URL precisa começar com https:// (o token e os laudos não podem trafegar sem criptografia).")


def main():
    conferir_config()
    from playwright.sync_api import sync_playwright

    portal = ConectaPortal(CFG, TIMEOUT_MS, log, env("PORTAL_URL", "https://portalconectasaude.com.br/"),
                           env("PORTAL_USUARIO"), env("PORTAL_SENHA"))
    log(f"Agente {VERSAO} ligado. CRM: {CRM_URL}. Esperando pedidos (Ctrl+C para parar).")
    log("Este robô faz as cobranças do faturamento." if FAZ_COBRANCA else
        "Este robô não faz cobranças (só autorizações). Para fazer, FAZ_COBRANCA=1 no .env.")
    if CONSULTA_MINUTOS > 0:
        log(f"Conferência da resposta do plano a cada {CONSULTA_MINUTOS:g} min, quando não houver pedido.")
    with sync_playwright() as pw:
        portal.pw = pw  # para gerar o PDF da guia TISS num navegador invisível
        ctx = None
        fechado = {"sim": False}  # vira True quando a janela do navegador é fechada
        ultima_conferencia = 0.0

        def navegador(novo=False):
            # Se alguém fechou a janela do navegador, abre de novo em vez de
            # falhar em todos os pedidos seguintes. O aviso de "fechado" só
            # chega quando o Playwright é usado, então testamos o navegador
            # de verdade antes de cada uso. novo=True: fecha e abre outro.
            nonlocal ctx
            page = _pagina_viva(ctx) if ctx is not None and not novo else None
            if ctx is not None and (novo or page is None or fechado["sim"]):
                log("Abrindo o navegador de novo." if novo else "A janela do navegador foi fechada: abrindo de novo.", "aviso")
                try:
                    ctx.close()
                except Exception:
                    pass
                ctx, page = None, None
                # Um Chrome antigo ainda segurando a pasta da sessão derruba o novo logo depois de abrir.
                _liberar_sessao_navegador()
            if ctx is None:
                fechado["sim"] = False
                ctx = abrir_navegador(pw)
                atual = ctx
                # Só o navegador de agora avisa que fechou (o aviso do antigo pode chegar atrasado).
                ctx.on("close", lambda *_: fechado.update(sim=True) if ctx is atual else None)
                page = _pagina_viva(ctx) or ctx.new_page()
            page.set_default_timeout(TIMEOUT_MS)
            return page

        try:
            while True:
                try:
                    job = reservar()
                except RuntimeError as e:
                    log(f"Sem conexão com o CRM: {e}", "aviso")
                    time.sleep(max(INTERVALO, 30))
                    continue
                if not job:
                    if atualizar_se_preciso():
                        if ctx is not None:
                            try:
                                ctx.close()
                            except Exception:
                                pass
                        return SAIDA_ATUALIZADO
                    agora = time.time() - ultima_conferencia
                    pedido_recepcao = CONFERIR_AGORA["sim"] and agora >= 60
                    if pedido_recepcao:
                        log("A recepção pediu para conferir agora.")
                    if pedido_recepcao or (CONSULTA_MINUTOS > 0 and agora >= CONSULTA_MINUTOS * 60):
                        ultima_conferencia = time.time()
                        abriu = False
                        try:
                            abriu = conferir_respostas(navegador, portal)
                        except Exception as e:
                            abriu = True
                            log(f"Falha na conferência: {e}", "aviso")
                        # Terminou a conferência (guia lida, em análise ou TISS baixada): fecha a janela.
                        # O login fica guardado na pasta da sessão e o próximo uso abre de novo.
                        if abriu and ctx is not None:
                            try:
                                ctx.close()
                            except Exception:
                                pass
                            ctx = None
                            log("Conferência terminada: janela do navegador fechada.")
                    time.sleep(INTERVALO)
                    continue
                page = navegador()
                try:
                    if job.get("portal") == PORTAL_COBRANCA or (job.get("payload") or {}).get("kind") == "cobranca":
                        processar_cobranca(page, portal, job, navegador)
                    else:
                        processar(page, portal, job)
                except Exception as e:
                    log(f"Falha inesperada: {e}", "erro")
                    traceback.print_exc()
                    try:
                        ctx.close()
                    except Exception:
                        pass
                    ctx = None
                time.sleep(float(env("PAUSA_ENTRE_PEDIDOS_SEGUNDOS", "3")))
        except KeyboardInterrupt:
            log("Agente desligado.")
        finally:
            if ctx is not None and not fechado["sim"]:
                try:
                    ctx.close()
                except Exception:
                    pass


def testar_consulta(numero, desde=None):
    """
    Teste manual, sem o CRM: python agente.py --consultar 52414305 [--desde 01/12/2026]
    Lê a guia no portal como a conferência automática faz, mostra o resultado e, se
    estiver autorizada, salva a guia TISS na pasta guias_tiss/ ao lado do robô.
    """
    import re
    from playwright.sync_api import sync_playwright

    portal = ConectaPortal(CFG, TIMEOUT_MS, log, env("PORTAL_URL", "https://portalconectasaude.com.br/"),
                           env("PORTAL_USUARIO"), env("PORTAL_SENHA"))
    pasta = PASTA / "guias_tiss"
    pasta.mkdir(exist_ok=True)
    hoje = datetime.now().strftime("%d/%m/%Y")
    desde = desde or (datetime.now() - timedelta(days=60)).strftime("%d/%m/%Y")
    log(f"Teste: conferindo a guia {numero} no portal (período {desde} a {hoje})...")
    with sync_playwright() as pw:
        portal.pw = pw
        ctx = abrir_navegador(pw)
        try:
            page = _pagina_viva(ctx) or ctx.new_page()
            page.set_default_timeout(TIMEOUT_MS)
            dados = consultar_guia(portal, page, numero, desde, hoje, pasta_tiss=str(pasta))
        finally:
            ctx.close()
    print(json.dumps(dados, ensure_ascii=False, indent=2))
    if dados.get("tiss_file"):
        log(f"Guia TISS salva em: {dados['tiss_file']}")
    elif re.search(r"autorizad", dados.get("situation") or "", re.I):
        log("A guia está autorizada, mas não consegui baixar a guia TISS.", "aviso")
    return 0


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "--consultar":
        desde = sys.argv[sys.argv.index("--desde") + 1] if "--desde" in sys.argv else None
        sys.exit(testar_consulta(sys.argv[2], desde))
    sys.exit(main())
