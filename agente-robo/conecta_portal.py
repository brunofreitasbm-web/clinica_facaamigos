"""
Preenchimento do portal Conecta Saúde (Benner / IASEP) — "Solicitar Eletiva" SP/SADT.

Mesmos passos validados no robô local (autorizacao-conecta/robo.py), separados
aqui para o agente que conversa com o CRM. Cada método recebe a página do
Playwright; o agente decide a ordem, o andamento e a confirmação.
"""
import re
from pathlib import Path
import time

class ErroPortal(RuntimeError):
    """O portal recusou avançar de passo; .alerta guarda a mensagem da caixa vermelha."""
    def __init__(self, msg, alerta=""):
        super().__init__(msg)
        self.alerta = alerta or ""


def msg_curta(e, atual=None):
    """Mensagem resumida para a tela; o texto técnico completo fica no log."""
    if isinstance(e, RuntimeError):
        return str(e)
    etapa = f" (etapa: {atual.get('passo_texto')})" if atual else ""
    primeira = (str(e).strip().splitlines() or ["erro desconhecido"])[0]
    if "Timeout" in type(e).__name__ or "timeout" in primeira.lower() or "to_be_visible" in str(e) \
            or "expected to" in primeira:
        return f"o portal não mostrou o que o robô esperava{etapa}; veja o print e o registro"
    return primeira[:200] + etapa


class ConectaPortal:
    def __init__(self, cfg, timeout_ms, log, url_portal, usuario, senha):
        self.cfg = cfg
        self.timeout = timeout_ms
        self.log = log
        self.usuario = usuario
        self.senha = senha
        self.url_nova_guia = url_portal.rstrip("/") + "/Guias/SpSadt/NovaGuiaEletiva"
        self.url_pesquisa = url_portal.rstrip("/") + "/Guias/PesquisaGuia/PesquisaGuias"

    def _esperar_passo(self, page, n):
        from playwright.sync_api import expect
        padrao = re.compile(rf"Passo\s+{n}\s+de\s+5")
        titulo = page.locator("#descricao-etapa-wizard")   # título da etapa no portal
        if titulo.count():
            expect(titulo.first).to_have_text(padrao, timeout=self.timeout)
        else:
            expect(page.get_by_text(padrao).first).to_be_visible(timeout=self.timeout)

    @staticmethod
    def _alerta(page):
        """Texto das mensagens de erro de validação mostradas pelo portal (caixa vermelha)."""
        try:
            textos = page.locator(".alert-danger:visible, .validation-summary-errors:visible").all_inner_texts()
        except Exception:
            return ""
        return " ".join(" ".join(t.split()) for t in textos if t.strip())

    def _no_passo(self, page, n):
        padrao = re.compile(rf"Passo\s+{n}\s+de\s+5")
        titulo = page.locator("#descricao-etapa-wizard")
        try:
            if titulo.count():
                return bool(padrao.search(titulo.first.inner_text()))
            return page.get_by_text(padrao).first.is_visible()
        except Exception:
            return False

    def _proximo(self, page, passo_seguinte=None):
        """Clica em Próximo. Se o portal recusar, levanta ErroPortal com a mensagem da caixa vermelha."""
        page.locator("a:visible, button:visible").filter(has_text=re.compile(r"^\s*Próximo")).first.click()
        if not passo_seguinte:
            return
        inicio = time.time()
        while time.time() - inicio < self.timeout / 1000:
            if self._no_passo(page, passo_seguinte):
                return
            if time.time() - inicio > 2.5:          # dá tempo do portal validar
                alerta = self._alerta(page)
                if alerta:
                    raise ErroPortal(f"o portal não avançou para o passo {passo_seguinte}: {alerta}", alerta)
            time.sleep(0.3)
        raise ErroPortal(f"o portal não avançou para o passo {passo_seguinte} "
                         "(algum campo obrigatório deve ter ficado com erro)", self._alerta(page))

    @staticmethod
    def _grupo(page, rotulo):
        """Devolve (label, bloco do campo) a partir do texto do rótulo (texto parcial ou regex)."""
        padrao = rotulo if isinstance(rotulo, re.Pattern) else re.compile(re.escape(rotulo), re.I)
        label = page.locator("label:visible").filter(has_text=padrao).first
        if not label.count():
            raise RuntimeError(f"não encontrei o campo '{getattr(rotulo, 'pattern', rotulo)}' na tela")
        grupo = label.locator("xpath=ancestor::*[contains(@class,'form-group') or contains(@class,'col-')][1]")
        if not grupo.count():
            grupo = label.locator("xpath=..")
        return label, grupo

    @staticmethod
    def _texto_campo(grupo, label):
        """Texto que está escolhido/preenchido no campo (sem o rótulo)."""
        try:
            txt = grupo.inner_text()
            for inp in grupo.locator("input:visible").all():
                txt += " " + (inp.input_value() or "")
            return txt.replace(label.inner_text(), "", 1).strip()
        except Exception:
            return ""

    def _escolher_lista(self, page, rotulo, valor, modo="exato", texto_livre=False):
        """
        Escolhe uma opção numa lista suspensa com busca (select2 / ui-select), achando o campo pelo rótulo.
        modo "exato": opção igual ao valor ou começando por "VALOR -" (ex.: CRM -> "CRM - Conselho Regional...")
        modo "contem": opção que contém o valor (ex.: nome do profissional)
        texto_livre: se nenhuma opção bater, confirma o texto digitado (Enter)
        """
        label, grupo = self._grupo(page, rotulo)
        nome_campo = getattr(rotulo, "pattern", rotulo)
        nativo = grupo.locator("select:visible")
        if nativo.count():
            nativo.first.select_option(label=valor)
            return
        abridor = grupo.locator(".select2-choice:visible, .select2-selection:visible, .ui-select-toggle:visible, "
                                ".ui-select-match:visible, .select2-container:visible, "
                                ".ui-select-container:visible").first
        if abridor.count():
            abridor.click()
        else:
            label.locator("xpath=following::*[self::a or self::span or self::div][1]").click()
        page.wait_for_timeout(400)
        busca = self._busca_visivel(page)
        if busca.count():
            busca.fill("")
            busca.press_sequentially(valor, delay=40)
            page.wait_for_timeout(1000)
        v = " ".join(valor.split()).lower()
        alvo = self._opcao(page, valor, modo)
        if alvo is not None:
            alvo.click()
        elif texto_livre and busca.count():
            busca.press("Enter")
        else:
            try:
                page.keyboard.press("Escape")
            except Exception:
                pass
            raise RuntimeError(f"a opção '{valor}' não existe na lista '{nome_campo}' do portal")
        page.wait_for_timeout(500)
        if v not in self._texto_campo(grupo, label).lower():
            raise RuntimeError(f"não consegui marcar '{valor}' em '{nome_campo}'")

    def _nome_profissional(self, page, nome):
        """Cadeado (um clique) -> digita o nome na busca -> clica no nome que aparece embaixo."""
        label, grupo = self._grupo(page, "Nome do Profissional")
        alvo = " ".join(nome.split()).lower()
        if alvo in " ".join(self._texto_campo(grupo, label).split()).lower():
            return                                   # já está preenchido
        cadeado = grupo.locator("button:has(.fa-lock), button:has(.fa-unlock), button:has(.fa-unlock-alt), "
                                "a:has(.fa-lock), a:has(.fa-unlock), button:has(.glyphicon-lock)").first
        if not cadeado.count():
            cadeado = grupo.locator("button:visible, .input-group-btn a:visible").last
        if not cadeado.count():
            raise RuntimeError("não encontrei o cadeado do nome do profissional")
        cadeado.click()                              # só uma vez
        page.wait_for_timeout(800)

        busca = self._busca_visivel(page)
        if not busca.count():                        # lista não abriu sozinha: abre clicando no campo
            grupo.locator(".select2-choice:visible, .select2-selection:visible, .ui-select-toggle:visible, "
                          ".ui-select-match:visible, .select2-container:visible").first.click()
            page.wait_for_timeout(500)
            busca = self._busca_visivel(page)
        if not busca.count():
            raise RuntimeError("o campo do profissional não abriu depois do cadeado")
        busca.fill("")
        busca.press_sequentially(nome, delay=40)
        page.wait_for_timeout(1200)

        opcao = self._opcao(page, nome, "contem")
        if opcao is None:
            raise RuntimeError(f"o nome '{nome}' não apareceu na lista do profissional")
        opcao.click()                                # clica no nome que aparece embaixo
        page.wait_for_timeout(800)
        if alvo not in " ".join(self._texto_campo(grupo, label).split()).lower():
            raise RuntimeError(f"cliquei no nome '{nome}' mas ele não ficou no campo")

    @staticmethod
    def _busca_visivel(page):
        return page.locator(".select2-drop-active .select2-search input:visible, .select2-search input:visible, "
                            ".select2-search__field:visible, input.ui-select-search:visible").first

    @staticmethod
    def _opcao(page, valor, modo):
        opcoes = page.locator(".select2-drop-active .select2-results li:visible, .select2-results li:visible, "
                              ".select2-results__option:visible, .ui-select-choices-row:visible")
        v = " ".join(valor.split()).lower()
        for op in opcoes.all():
            t = " ".join((op.inner_text() or "").split()).lower()
            if not t or "nenhum" in t or "no matches" in t or "digite" in t:
                continue
            if modo == "exato" and (t == v or t.startswith(v + " -") or t.startswith(v + " |")):
                return op
            if modo == "contem" and v in t:
                return op
        return None

    def _campo_livre(self, page, rotulo, valor, so_digitos=False):
        """Lista com busca que aceita valor digitado (telefone / e-mail do atendente): digita e clica na opção."""
        norm = (lambda t: re.sub(r"\D", "", t)) if so_digitos else (lambda t: " ".join(t.split()).lower())
        if so_digitos:
            # O portal aplica a máscara sozinho; espaço/hífen digitados atrapalham.
            valor = re.sub(r"\D", "", valor)
        alvo = norm(valor)
        label, grupo = self._grupo(page, rotulo)
        if alvo and alvo in norm(self._texto_campo(grupo, label)):
            return                                   # já está preenchido
        abridor = grupo.locator(".select2-choice:visible, .select2-selection:visible, .ui-select-toggle:visible, "
                                ".ui-select-match:visible, .select2-container:visible").first
        if abridor.count():
            abridor.click()
        else:
            grupo.locator("input:visible").first.click()
        page.wait_for_timeout(500)
        busca = self._busca_visivel(page)
        if not busca.count():
            # campo de texto simples
            campo = grupo.locator("input[type=text]:visible, input[type=email]:visible, input[type=tel]:visible").first
            campo.fill(valor)
            campo.press("Tab")
        else:
            busca.fill("")
            busca.press_sequentially(valor, delay=40)
            page.wait_for_timeout(1000)
            escolhida = None
            opcoes = page.locator(".select2-drop-active .select2-results li:visible, .select2-results li:visible, "
                                  ".select2-results__option:visible, .ui-select-choices-row:visible")
            for op in opcoes.all():
                t = op.inner_text() or ""
                if alvo and alvo in norm(t):
                    escolhida = op
                    break
            if escolhida is not None:
                escolhida.click()
            else:
                busca.press("Enter")
            page.wait_for_timeout(600)
        if alvo not in norm(self._texto_campo(grupo, label)):
            raise RuntimeError(f"não consegui preencher '{rotulo}' com '{valor}'")

    @staticmethod
    def _lupa(campo):
        grupo = campo.locator("xpath=ancestor::*[contains(@class,'input-group')][1]")
        lupa = grupo.locator("button:has(.fa-search), a:has(.fa-search), button:has(.glyphicon-search)")
        if lupa.count():
            lupa.first.click()
            return
        botoes = grupo.locator("button")
        if botoes.count() >= 2:
            botoes.nth(1).click()
            return
        raise RuntimeError("não encontrei o botão da lupa ao lado do campo")

    def _login(self, page):
        usuario, senha = self.usuario, self.senha
        for tentativa in range(1, 4):
            try:
                page.goto(self.url_nova_guia, wait_until="domcontentloaded")
                email = page.get_by_role("textbox", name="E-mail*")
                benef = page.get_by_role("textbox", name="Beneficiário*")
                email.or_(benef).first.wait_for(timeout=self.timeout)
                if email.is_visible():
                    self.log("Fazendo login no portal...")
                    email.fill(usuario)
                    page.get_by_role("textbox", name="Senha*").fill(senha)
                    try:
                        page.get_by_role("checkbox", name="Mantenha-me conectado").check()
                    except Exception:
                        pass
                    page.get_by_role("button", name="Acessar").click()
                    page.wait_for_load_state("networkidle", timeout=self.timeout)
                    if page.get_by_role("textbox", name="Senha*").is_visible():
                        raise PermissionError("o portal recusou o login: confira PORTAL_USUARIO e PORTAL_SENHA no .env do agente")
                return
            except PermissionError:
                raise
            except Exception as e:
                self.log(f"Falha ao abrir o portal (tentativa {tentativa}/3): {e}", "aviso")
                time.sleep(5)
        raise RuntimeError("não consegui abrir o portal depois de 3 tentativas")

    def _abrir_nova_guia(self, page):
        page.goto(self.url_nova_guia, wait_until="domcontentloaded")
        benef = page.get_by_role("textbox", name="Beneficiário*")
        try:
            benef.wait_for(timeout=15000)
        except Exception:
            page.get_by_role("link", name=re.compile(r"Pedir Autoriza")).click()
            page.get_by_role("link", name=re.compile(r"SP/SADT\s*$")).click()
            page.get_by_role("link", name=re.compile(r"Solicitar Eletiva")).click()
            benef.wait_for(timeout=self.timeout)
        self._esperar_passo(page, 1)

    # ------------------------------------------------------------ os 5 passos
    def _passo1(self, page, carteirinha):
        from playwright.sync_api import expect
        campo = page.get_by_role("textbox", name="Beneficiário*")
        campo.fill(carteirinha)
        self._lupa(campo)
        try:
            expect(campo).to_have_value(re.compile(r"\|"), timeout=20000)
        except AssertionError:
            raise RuntimeError("beneficiário não encontrado pela carteirinha")
        benef = campo.input_value().split("|", 1)[-1].strip()
        guia = ""
        try:
            guia = page.locator("label:has-text('Guia Prestador')").first \
                       .locator("xpath=following::input[1]").input_value()
        except Exception:
            pass
        try:
            self._proximo(page, 2)
        except ErroPortal as e:
            # alguns pacientes exigem a "Justificativa Ausência Biometria Facial"
            if "biometria" not in e.alerta.lower():
                raise
            just = (self.cfg.get("JUSTIFICATIVA_BIOMETRIA") or "").strip()
            if not just:
                raise RuntimeError("o portal exigiu a Justificativa Ausência Biometria Facial; "
                                   "defina qual usar em Configurações")
            self.log(f"   portal pediu justificativa de biometria: usando '{just}'", "aviso")
            self._escolher_lista(page, "Justificativa Ausência Biometria", just)
            self._proximo(page, 2)
        return benef, guia

    def _passo2(self, page, prof):
        # nome do profissional: um clique no cadeado, digita e clica no nome da lista
        self._nome_profissional(page, prof["nome"])
        page.wait_for_timeout(800)   # o portal pode preencher o resto sozinho se o profissional já existir

        # conselho (lista com busca)
        label, grupo = self._grupo(page, "Conselho Profissional")
        atual = self._texto_campo(grupo, label).upper()
        if not (atual == prof["conselho"].upper() or atual.startswith(prof["conselho"].upper() + " -")):
            self._escolher_lista(page, "Conselho Profissional", prof["conselho"])

        reg = page.get_by_role("textbox", name=re.compile(r"Número Registro"))
        if reg.input_value().strip() != prof["registro"]:
            reg.fill(prof["registro"])
            reg.press("Tab")
            page.wait_for_timeout(400)

        if prof.get("uf"):
            rot_uf = re.compile(r"^\s*Uf\*?\s*$", re.I)
            label, grupo = self._grupo(page, rot_uf)
            if self._texto_campo(grupo, label).upper() != prof["uf"].upper():
                self._escolher_lista(page, rot_uf, prof["uf"])

        cbo = page.locator("#CboExecutante")
        try:
            cbo.select_option(f"number:{prof['cbo']}")
        except Exception:
            valor = None
            for opt in cbo.locator("option").all():
                if (opt.inner_text() or "").strip().startswith(prof["cbo"]):
                    valor = opt.get_attribute("value")
                    break
            if not valor:
                raise RuntimeError(f"CBO {prof['cbo']} não existe na lista do portal")
            cbo.select_option(valor)

        # dados do atendente (obrigatórios no portal)
        self._campo_livre(page, "Telefone (com DDD)", self.cfg["TELEFONE_ATENDENTE"], so_digitos=True)
        self._campo_livre(page, "E-Mail do Atendente", self.cfg["EMAIL_ATENDENTE"])
        nome_at = page.get_by_role("textbox", name=re.compile(r"Nome do Atendente"))
        if nome_at.input_value().strip() != self.cfg["NOME_ATENDENTE"]:
            nome_at.fill(self.cfg["NOME_ATENDENTE"])
        self._proximo(page, 3)

    @staticmethod
    def _lixeiras(page):
        return page.locator(".fa-trash:visible, .fa-trash-o:visible, .glyphicon-trash:visible")

    def _passo3(self, page, cid, itens, observacao):
        from playwright.sync_api import expect
        # condição de atendimento (obrigatória em alguns pacientes)
        cond = (self.cfg.get("CONDICAO_ATENDIMENTO") or "Paciente no local").strip()
        label, grupo = self._grupo(page, "Condição Atendimento")
        atual = " ".join(self._texto_campo(grupo, label).replace("×", " ").split()).lower()
        if atual != cond.lower():
            self._escolher_lista(page, "Condição Atendimento", cond)
        page.get_by_role("textbox", name="Indicação Clínica").fill(cid)
        for codigo, qtd in itens:
            antes = self._lixeiras(page).count()
            campo = page.get_by_role("textbox", name="Procedimento ou Item")
            campo.fill(codigo)
            self._lupa(campo)
            try:
                expect(self._lixeiras(page)).to_have_count(antes + 1, timeout=20000)
            except AssertionError:
                raise RuntimeError(f"terapia {codigo} não foi adicionada (código não encontrado?)")
            linha = self._lixeiras(page).nth(antes).locator("xpath=ancestor::*[.//input][1]")
            conteudo = linha.inner_text() + " ".join(i.input_value() for i in linha.locator("input").all())
            if codigo not in conteudo:
                self.log(f"   aviso: não confirmei o código {codigo} na linha adicionada, confira no resumo", "aviso")
            q = linha.locator("input:not([readonly]):not([disabled])").last
            q.fill(str(qtd))
            q.press("Tab")
        if observacao:
            page.get_by_role("textbox", name=re.compile(r"Observação")).fill(observacao)
        self._proximo(page, 4)

    def _passo5(self, page, arquivos):
        """Anexa cada arquivo (o laudo primeiro, depois os outros do pedido) e avança para o resumo."""
        from playwright.sync_api import expect
        if not isinstance(arquivos, (list, tuple)):
            arquivos = [arquivos]
        for n, arquivo in enumerate(arquivos, 1):
            if len(arquivos) > 1:
                self.log(f"   anexo {n} de {len(arquivos)}: {arquivo.name}")
            self._anexar(page, arquivo)

        self._proximo(page)
        try:
            expect(page.get_by_role("button", name=re.compile(r"Autorizar"))).to_be_visible(timeout=self.timeout)
        except AssertionError:
            alerta = self._alerta(page)
            raise RuntimeError("o portal não abriu o resumo depois do anexo" + (f": {alerta}" if alerta else ""))

    def _anexar(self, page, arquivo):
        from playwright.sync_api import expect
        if not arquivo.exists():
            raise RuntimeError(f"arquivo do anexo não encontrado: {arquivo.name}")

        # 1) abre a janela de anexo pelo "+ Incluir" da linha "Documento" (não o menu "Documentos" da lateral)
        abriu = False
        candidatos = [
            page.locator("a:visible, button:visible").filter(has_text=re.compile(r"^\s*Documento\W*Incluir\s*$", re.I)),
            page.locator(":is(.panel-heading, .panel-title, .card-header, h4, h5, div):visible")
                .filter(has_text=re.compile(r"^\s*Documento\W*Incluir\s*$", re.I))
                .locator("a:visible, button:visible, span:visible").filter(has_text=re.compile(r"Incluir", re.I)),
            page.get_by_text(re.compile(r"^\s*Documento\s*$")).locator(
                "xpath=following::*[self::a or self::button or self::span][contains(., 'Incluir')][1]"),
        ]
        for c in candidatos:
            try:
                if c.count():
                    c.last.click(timeout=5000)
                    page.locator(".modal:visible").filter(has_text=re.compile(r"Anexo", re.I)).first \
                        .wait_for(state="visible", timeout=8000)
                    abriu = True
                    break
            except Exception:
                continue
        if not abriu:
            raise RuntimeError("não consegui abrir o 'Documento + Incluir' do passo 5")
        modal = page.locator(".modal:visible").filter(has_text=re.compile(r"Anexo", re.I)).first
        page.wait_for_timeout(600)

        # 2) clica na área "Clique aqui ou arraste um arquivo" e entrega o laudo direto
        #    (o robô intercepta a janela de escolher arquivo, ela não chega a abrir)
        area = modal.locator(".anexo-dropzone, .dropzone, .dz-clickable").first
        if not area.count():
            area = modal.get_by_text(re.compile(r"Clique aqui ou arraste", re.I)).first
        try:
            with page.expect_file_chooser(timeout=10000) as fc:
                area.click()
            fc.value.set_files(str(arquivo))
        except Exception:
            # plano B: manda o arquivo no campo escondido que a área usa
            page.locator('input[type="file"]').last.set_input_files(str(arquivo))
        page.wait_for_timeout(1000)

        # 3) tipo do documento (a lista aparece depois que o arquivo entra)
        tipo = self.cfg["TIPO_DOCUMENTO_ANEXO"]
        sel = modal.locator("select:visible")
        try:
            sel.first.wait_for(state="visible", timeout=15000)
        except Exception:
            raise RuntimeError("o arquivo foi enviado mas a lista de tipo de documento não apareceu")
        try:
            sel.first.select_option(tipo)
        except Exception:
            try:
                sel.first.select_option(label=tipo)
            except Exception:
                raise RuntimeError(f"não encontrei o tipo de documento '{tipo}' na janela de anexo")
        page.wait_for_timeout(500)
        escopo = modal

        # 4) Incluir e conferir que a janela fechou
        incluir = escopo.get_by_role("button", name=re.compile(r"^\s*Incluir\s*$"))
        incluir.first.click()
        try:
            expect(incluir.first).to_be_hidden(timeout=self.timeout)
        except AssertionError:
            alerta = self._alerta(page)
            raise RuntimeError(f"o portal não aceitou o anexo {arquivo.name}" + (f": {alerta}" if alerta else ""))
        page.wait_for_timeout(800)

    def _autorizar(self, page):
        page.get_by_role("button", name=re.compile(r"Autorizar")).click()
        st = page.get_by_text(re.compile(r"em an[áa]lise|autorizad|negad|pendente|cancelad", re.I)).first
        st.wait_for(timeout=self.timeout)
        return st.inner_text().strip()


# ---------------------------------------------------------------- conferência da resposta do plano
# Caminho gravado pela equipe (12/2026): Autorização > Pesquisar Guias > Pesquisa de Guias,
# filtra pelo Nº Guia Prestador, Pesquisar, marca a guia e abre "Detalhes".

_JS_TABELAS = """
() => Array.from(document.querySelectorAll('table')).filter(t => t.offsetParent !== null).map(t => {
  const headers = Array.from(t.querySelectorAll('thead th, tr:first-child th')).map(h => h.innerText.trim());
  const rows = Array.from(t.querySelectorAll('tbody tr')).map(r => Array.from(r.querySelectorAll('td')).map(c => c.innerText.trim()));
  return { headers, rows };
})
"""


_SITUACOES = re.compile(
    r"autorizad[ao]\s+parcialmente|n[ãa]o\s+autorizad[ao]|autorizad[ao]|negad[ao]|indeferid[ao]|cancelad[ao]"
    r"|em\s+an[áa]lise|em\s+auditoria|aguardando[^\n|]{0,30}|pendente|em\s+estudo",
    re.I,
)


def _situacao_no_texto(texto):
    """Situação da guia escrita em qualquer texto (linha da lista ou tela de Detalhes)."""
    m = re.search(r"SITUA[ÇC][ÃA]O:\s*([^\n]+)", texto or "")
    if m:
        return m.group(1).strip()
    m = _SITUACOES.search(texto or "")
    return m.group(0).strip() if m else None


def _tabelas(page):
    """
    Tabelas visíveis com cabeçalho e linhas. Junta o cabeçalho que alguns grids desenham
    numa tabela separada das linhas; sem <th>, usa a primeira linha como cabeçalho.
    """
    brutas = page.evaluate(_JS_TABELAS)
    saida, pendente = [], None
    for t in brutas:
        headers, rows = t["headers"], [r for r in t["rows"] if any(c for c in r)]
        if not headers and rows and pendente is None and len(rows) > 1:
            headers, rows = rows[0], rows[1:]
        if headers and not rows:
            pendente = headers
            continue
        if not headers and pendente:
            headers, pendente = pendente, None
        saida.append({"headers": headers, "rows": rows})
    return saida


def _esperar_detalhes(page, timeout_ms):
    """Tela de Detalhes carregada: o texto "SITUAÇÃO:" aparece na página (sem depender de qual elemento)."""
    fim = time.time() + timeout_ms / 1000
    while time.time() < fim:
        try:
            if re.search(r"SITUA[ÇC][ÃA]O:", page.locator("body").inner_text(timeout=5000)):
                return True
        except Exception:
            pass
        page.wait_for_timeout(700)
    raise RuntimeError("a tela de Detalhes da guia não carregou")


def _coluna(headers, padrao):
    for i, h in enumerate(headers):
        if re.search(padrao, h, re.I):
            return i
    return -1


def _so_digitos(txt):
    return re.sub(r"\D", "", txt or "")


def _busca(texto, padrao):
    m = re.search(padrao, texto, re.I)
    return m.group(1).strip() if m else None


def _abrir_pesquisa(portal, page):
    """Pesquisa de Guias. Pelo endereço; se o portal não abrir assim, pelo menu (caminho gravado)."""
    campo = page.get_by_role("textbox", name=re.compile(r"Guia\s*Prestador", re.I))
    page.goto(portal.url_pesquisa, wait_until="domcontentloaded")
    try:
        campo.first.wait_for(state="visible", timeout=15000)
        return campo.first
    except Exception:
        pass
    page.get_by_role("link", name=re.compile(r"Pesquisar Guias")).first.click()
    page.get_by_role("link", name=re.compile(r"Pesquisa de Guias")).first.click()
    campo.first.wait_for(state="visible", timeout=portal.timeout)
    return campo.first


def _ajustar_periodo(page, desde, ate):
    """
    Campos de data da solicitação, se der para achar habilitados (o de atendimento fica
    bloqueado). Devolve True se ajustou; sem isso a pesquisa usa o período padrão do portal.
    """
    for de_sel, ate_sel in (
        ('input[name="DataSolicitacao.De"]', 'input[name="DataSolicitacao.Ate"]'),
        ('input[id*="Solicitacao"][id$=".De"]:enabled', 'input[id*="Solicitacao"][id$=".Ate"]:enabled'),
        ('input[name*="Solicitacao"][name$="De"]:enabled', 'input[name*="Solicitacao"][name$="Ate"]:enabled'),
    ):
        de, fim = page.locator(de_sel).first, page.locator(ate_sel).first
        try:
            if de.count() and fim.count() and de.is_enabled() and fim.is_enabled():
                for campo, valor in ((de, desde), (fim, ate)):
                    campo.fill(valor, timeout=3000)
                    campo.press("Tab")
                return True
        except Exception:
            continue
    return False


def _atualizar_situacao(portal, page, texto_antes):
    """Clica em "Atualizar Situação" nos Detalhes e devolve o texto da página depois. Só consulta a operadora."""
    botao = page.get_by_role("button", name=re.compile(r"Atualizar Situa", re.I))
    if not botao.count():
        botao = page.get_by_role("link", name=re.compile(r"Atualizar Situa", re.I))
    if not botao.count():
        return texto_antes
    try:
        sem_dialogo = lambda d: d.accept()  # noqa: E731 — "Deseja atualizar?" do navegador, se houver
        page.once("dialog", sem_dialogo)
        botao.first.click()
        portal.log("   cliquei em 'Atualizar Situação' no portal.")
        try:
            page.wait_for_load_state("networkidle", timeout=30000)
        except Exception:
            pass
        # Espera a situação mudar na tela (até ~20 s) ou a página recarregar.
        antes = _situacao_no_texto(texto_antes)
        for _ in range(20):
            page.wait_for_timeout(1000)
            try:
                texto = page.locator("body").inner_text(timeout=5000)
            except Exception:
                continue
            if re.search(r"SITUA[ÇC][ÃA]O:", texto) and _situacao_no_texto(texto) != antes:
                return texto
        _esperar_detalhes(page, portal.timeout)
        return page.locator("body").inner_text()
    except Exception as e:
        portal.log(f"   não consegui atualizar a situação ({msg_curta(e)}); sigo com a que está na tela.", "aviso")
        return texto_antes


def _baixar_guia_tiss(portal, page, pasta, numero):
    """
    "Gerar Guia TISS" nos Detalhes. O portal abre a guia para imprimir: o robô desliga a
    janela de impressão e guarda o PDF, venha ele como download, como resposta PDF, numa
    aba nova (PDF ou blob) ou como página para imprimir (vira PDF num navegador invisível).
    Devolve o caminho do PDF ou None.
    """
    destino = Path(pasta) / f"guia_tiss_{numero}.pdf"
    botao = page.get_by_role("button", name=re.compile(r"Gerar Guia TISS", re.I))
    if not botao.count():
        botao = page.get_by_role("link", name=re.compile(r"Gerar Guia TISS", re.I))
    if not botao.count():
        botao = page.locator("a:visible, button:visible").filter(has_text=re.compile(r"Guia TISS", re.I))
    if not botao.count():
        portal.log("   não achei o botão 'Gerar Guia TISS'.", "aviso")
        return None

    ctx = page.context
    sem_imprimir = "window.print = () => {};"
    try:
        ctx.add_init_script(sem_imprimir)
        page.evaluate(sem_imprimir)
    except Exception:
        pass
    downloads, respostas, abas = [], [], []
    on_download = lambda d: downloads.append(d)  # noqa: E731
    on_response = lambda r: respostas.append(r) if "pdf" in (r.headers.get("content-type") or "").lower() else None  # noqa: E731
    on_page = lambda p: abas.append(p)  # noqa: E731
    page.on("download", on_download)
    ctx.on("response", on_response)
    ctx.on("page", on_page)
    try:
        botao.first.click()
        for _ in range(40):  # até ~20 s
            page.wait_for_timeout(500)
            for aba in abas:
                try:
                    aba.on("download", on_download)
                except Exception:
                    pass
            if downloads or respostas or (abas and abas[-1].url not in ("", "about:blank")):
                page.wait_for_timeout(1500)
                break

        if downloads:
            downloads[0].save_as(str(destino))
            return destino
        for r in respostas:
            try:
                corpo = r.body()
                if corpo[:4] == b"%PDF":
                    destino.write_bytes(corpo)
                    return destino
            except Exception:
                continue
        if abas:
            aba = abas[-1]
            try:
                aba.wait_for_load_state("load", timeout=20000)
            except Exception:
                pass
            url = aba.url
            if url.startswith("blob:"):
                b64 = aba.evaluate(
                    """async (u) => { const b = await (await fetch(u)).arrayBuffer();
                         let s = ''; const v = new Uint8Array(b); for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i]);
                         return btoa(s); }""",
                    url,
                )
                import base64
                corpo = base64.b64decode(b64)
                if corpo[:4] == b"%PDF":
                    destino.write_bytes(corpo)
                    return destino
            elif url.startswith(("http", "file:")):
                try:
                    r = ctx.request.get(url)
                    if r.ok and r.body()[:4] == b"%PDF":
                        destino.write_bytes(r.body())
                        return destino
                except Exception:
                    pass
                # Página de impressão (HTML): vira PDF num navegador invisível com o mesmo login.
                pw = getattr(portal, "pw", None)
                if pw is not None:
                    invisivel = pw.chromium.launch(headless=True)
                    try:
                        c2 = invisivel.new_context(storage_state=ctx.storage_state())
                        p2 = c2.new_page()
                        p2.goto(url, wait_until="networkidle", timeout=portal.timeout)
                        p2.pdf(path=str(destino), format="A4", landscape=True, print_background=True)
                        return destino
                    finally:
                        invisivel.close()
        portal.log("   cliquei em 'Gerar Guia TISS', mas o portal não entregou o arquivo.", "aviso")
    except Exception as e:
        portal.log(f"   não consegui baixar a guia TISS ({msg_curta(e)}).", "aviso")
    finally:
        for aba in abas:
            try:
                aba.close()
            except Exception:
                pass
        try:
            page.remove_listener("download", on_download)
            ctx.remove_listener("response", on_response)
            ctx.remove_listener("page", on_page)
        except Exception:
            pass
    return None


def consultar_guia(portal, page, guia_prestador, desde=None, ate=None, pasta_tiss=None):
    """
    Lê no portal a resposta do plano para uma guia enviada. Só lê: não clica em
    nada que altere a guia. Devolve o dict que o CRM espera em /plan-check.
    Caminho gravado pela equipe (12/2026, playwright codegen).
    """
    portal._login(page)
    campo = _abrir_pesquisa(portal, page)
    campo.click()
    campo.fill(str(guia_prestador))

    ajustou = bool(desde and ate and _ajustar_periodo(page, desde, ate))

    page.get_by_role("button", name=re.compile(r"Pesquisar\s*$")).first.click()
    page.wait_for_load_state("networkidle", timeout=portal.timeout)
    alvo = _so_digitos(guia_prestador)
    linha_guia = page.get_by_role("row", name=re.compile(rf"\b{alvo}\b"))
    try:
        linha_guia.first.wait_for(state="visible", timeout=15000)
    except Exception:
        # Não apareceu: sem o período ajustado pode ser só que a guia é mais antiga que o padrão.
        return {"found": False, "date_filter": ajustou}

    linha_idx, linha, headers = -1, None, []
    for tabela in _tabelas(page):
        col = _coluna(tabela["headers"], r"Guia\s*Prestador")
        if col < 0 or _coluna(tabela["headers"], r"Situa") < 0:
            continue
        for i, cels in enumerate(tabela["rows"]):
            if col < len(cels) and _so_digitos(cels[col]) == alvo:
                linha_idx, linha, headers = i, cels, tabela["headers"]
                break
        if linha:
            break

    def cel(padrao):
        i = _coluna(headers, padrao)
        return linha[i] if linha and 0 <= i < len(linha) else None

    # Situação: coluna da lista; se o grid não deu para ler, o texto da própria linha.
    try:
        texto_linha = linha_guia.first.inner_text(timeout=5000)
    except Exception:
        texto_linha = ""
    resposta = {
        "found": True,
        "situation": cel(r"Situa") or _situacao_no_texto(texto_linha),
        "operator_guide": _so_digitos(cel(r"Guia\s*Operadora")) or None,
        "items": [],
    }

    # Detalhes: marca a guia na lista e abre (senha, validade e itens autorizados).
    try:
        linha_guia.first.get_by_role("checkbox").first.check()
        page.get_by_role("link", name=re.compile(r"Detalhes")).first.click()
        _esperar_detalhes(page, portal.timeout)
        try:
            page.wait_for_load_state("networkidle", timeout=15000)
        except Exception:
            pass
        texto = page.locator("body").inner_text()
        # O portal pode mostrar "EM ANÁLISE" até alguém clicar em "Atualizar Situação" (ele busca a
        # resposta na operadora; não altera a guia). Sem resposta final na tela, o robô clica e lê de novo.
        if not re.search(r"autorizad|negad|indeferid|cancelad", _situacao_no_texto(texto) or "", re.I):
            texto = _atualizar_situacao(portal, page, texto)
        resposta["situation"] = _situacao_no_texto(texto) or resposta["situation"]
        resposta["password"] = _busca(texto, r"Senha:\s*([0-9A-Za-z]+)")
        resposta["valid_until"] = _busca(texto, r"Validade:\s*(\d{2}/\d{2}/\d{4})")
        resposta["authorized_on"] = _busca(texto, r"Data da Autoriza[çc][ãa]o:\s*(\d{2}/\d{2}/\d{4})")
        resposta["operator_guide"] = _busca(texto, r"N[ºo°]\s*Guia Operadora:\s*(\d+)") or resposta["operator_guide"]
        for tabela in _tabelas(page):
            c_proc = _coluna(tabela["headers"], r"Procedimento")
            c_sol = _coluna(tabela["headers"], r"Qtd\.?\s*Solic")
            c_aut = _coluna(tabela["headers"], r"Qtd\.?\s*Aut")
            c_can = _coluna(tabela["headers"], r"Cancelad")
            if min(c_proc, c_sol, c_aut) < 0:
                continue
            for cels in tabela["rows"]:
                if len(cels) <= max(c_proc, c_sol, c_aut):
                    continue
                m = re.match(r"\s*(\d[\d.\-]*)\s*-?\s*(.*)", cels[c_proc])
                if not m:
                    continue
                resposta["items"].append({
                    "code": _so_digitos(m.group(1)),
                    "description": m.group(2).strip(),
                    "requested": cels[c_sol],
                    "authorized": cels[c_aut],
                    "canceled": cels[c_can] if 0 <= c_can < len(cels) else "",
                })
            break
        # Autorizada (toda ou em parte): baixa a guia TISS para guardar no CRM.
        if pasta_tiss and re.search(r"autorizad", resposta.get("situation") or "", re.I):
            arquivo = _baixar_guia_tiss(portal, page, pasta_tiss, alvo)
            if arquivo:
                resposta["tiss_file"] = str(arquivo)
    except Exception as e:
        # A lista já deu a situação; sem os Detalhes a recepção confere a quantidade na tela.
        portal.log(f"   não consegui abrir os Detalhes da guia ({msg_curta(e)}); envio só a situação da lista.", "aviso")
    return resposta


# ------------------------------------------------------------------ cobrança (Guia de Faturamento de SP/SADT)
# Caminho gravado pela equipe (12/2026, playwright codegen + prints): Pesquisa de Guias -> marca a
# guia -> "Gerar SADT Cobrança" -> passos 1 a 6 -> Resumo -> Salvar. Passos 1, 2, 3 e 6 já vêm
# preenchidos; o robô escolhe o CBO de cada sessão (passo 4) e inclui os profissionais (passo 5).

_JS_LINHAS_COBRANCA = r"""() => {
  // Cada sessão: o CBO (select), o nome do procedimento (campo com letras antes dele) e a data depois.
  const out = []; let cur = null; let desc = null;
  for (const el of document.querySelectorAll('select[name^="CodigoCbo_"], input')) {
    if (el.tagName === 'SELECT') {
      cur = { name: el.name, date: null, value: el.value, procedure: desc,
              options: [...el.options].map(o => [o.value, (o.textContent || '').trim()]) };
      out.push(cur);
      desc = null;
      continue;
    }
    const v = (el.value || '').trim();
    if (/[A-Za-zÀ-ú]{3}/.test(v)) desc = v;
    if (cur && !cur.date && /^\d{2}\/\d{2}\/\d{4}$/.test(v)) cur.date = v;
  }
  return out;
}"""


def _sem_acento(txt):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", txt or "") if unicodedata.category(c) != "Mn").lower()


def _titulo_cobranca(page):
    try:
        return page.locator("body").inner_text(timeout=5000)
    except Exception:
        return ""


def _na_etapa_cobranca(page, etapa):
    texto = _titulo_cobranca(page)
    if etapa == "Resumo":
        return bool(re.search(r"Faturamento de SP/SADT\s*-\s*Resumo", texto))
    return bool(re.search(rf"Faturamento de SP/SADT\s*-\s*Passo\s+{etapa}\s+de\s+6", texto))


def _etapa_cobranca(page):
    """Em que passo da Guia de Faturamento a tela está: 1 a 6, "Resumo" ou None."""
    texto = _titulo_cobranca(page)
    if re.search(r"Faturamento de SP/SADT\s*-\s*Resumo", texto):
        return "Resumo"
    m = re.search(r"Faturamento de SP/SADT\s*-\s*Passo\s+(\d)\s+de\s+6", texto)
    return int(m.group(1)) if m else None


def _esperar_alguma_etapa(portal, page, depois_de=0):
    """
    Espera a tela mostrar um passo depois de `depois_de` (ou o Resumo). O portal pula sozinho os
    passos que já vieram completos (ex.: abre direto no 3), então não dá para esperar um número fixo.
    """
    inicio = time.time()
    while time.time() - inicio < portal.timeout / 1000:
        etapa = _etapa_cobranca(page)
        if etapa == "Resumo" or (isinstance(etapa, int) and etapa > depois_de):
            page.wait_for_timeout(500)
            return etapa
        if depois_de and time.time() - inicio > 2.5:
            alerta = portal._alerta(page)
            if alerta:
                raise ErroPortal(f"o portal não saiu do passo {depois_de}: {alerta}", alerta)
        time.sleep(0.4)
    raise ErroPortal("o portal não abriu a Guia de Faturamento" if not depois_de else f"o portal não saiu do passo {depois_de} da cobrança")


def _achar_guia_para_cobrar(portal, page, payload):
    """Pesquisa de Guias pelo nº da guia do prestador ou, sem ele, pela senha / nº da operadora; marca a guia."""
    from datetime import datetime, timedelta
    tentativas, vistos = [], set()
    # Número digitado (guia impressa) primeiro: pode ser o do prestador ou a senha.
    for tipo, numero in (("prestador", payload.get("typed_number")), ("prestador", payload.get("provider_guide")),
                         ("senha", payload.get("typed_number")), ("senha", payload.get("operator_guide")),
                         ("senha", payload.get("password"))):
        n = _so_digitos(numero)
        if n and (tipo, n) not in vistos:
            vistos.add((tipo, n))
            tentativas.append((tipo, n))
    if not tentativas:
        raise RuntimeError("a guia não tem número no CRM para procurar no portal")
    desde = (datetime.now() - timedelta(days=200)).strftime("%d/%m/%Y")
    ate = datetime.now().strftime("%d/%m/%Y")
    for tipo, numero in tentativas:
        campo = _abrir_pesquisa(portal, page)
        campo.fill("")
        if tipo == "prestador":
            campo.fill(numero)
        else:
            senha = page.locator('input[name="NumeroSolicitacaoSenha"]:visible')
            if not senha.count():
                senha = page.get_by_role("textbox", name=re.compile(r"Senha", re.I))
            if not senha.count():
                continue
            senha.first.fill(numero)
        _ajustar_periodo(page, desde, ate)
        page.get_by_role("button", name=re.compile(r"Pesquisar\s*$")).first.click()
        try:
            page.wait_for_load_state("networkidle", timeout=portal.timeout)
        except Exception:
            pass
        # Mesma forma da conferência (que funciona): a linha pelo nome acessível, com o número.
        linha = page.get_by_role("row", name=re.compile(rf"\b{numero}\b"))
        try:
            linha.first.wait_for(state="visible", timeout=15000)
        except Exception:
            portal.log(f"   cobrança: guia {numero} não apareceu procurando pelo nº {'do prestador' if tipo == 'prestador' else 'da senha'}.")
            continue
        _marcar_linha(page, linha.first)
        return numero
    raise RuntimeError("não achei a guia na Pesquisa de Guias do portal (procurei por " +
                       ", ".join(n for _, n in tentativas) + ")")


def _terapia_do_procedimento(texto):
    t = _sem_acento(texto or "").upper()
    # Psicomotricidade é da fisioterapia (CBO 223605), não da psicologia: vem antes do "PSICO".
    if "PSICOMOTRIC" in t:
        return "fisioterapia"
    if re.search(r"PSICO|ABA\b|COMPORTAMENT", t):
        return "psicologia"
    if "FONO" in t:
        return "fonoaudiologia"
    if re.search(r"OCUPACIONAL|\bT\.?O\.?\b", t):
        return "terapia_ocupacional"
    if "FISIO" in t:
        return "fisioterapia"
    if "NUTRI" in t:
        return "nutricao"
    return ""


def _marcar_caixa(caixa):
    """Caixinha que o portal desenha por cima do campo: do jeito normal e, se não der, forçando."""
    try:
        caixa.check(timeout=5000)
    except Exception:
        caixa.check(force=True, timeout=5000)


def _marcar_linha(page, linha):
    """Marca a caixinha da linha da guia. O portal desenha caixinhas por cima do campo: tenta do
    jeito normal, depois forçando e, se ainda não marcou, clica na célula da caixinha."""
    caixa = linha.get_by_role("checkbox").first
    if not caixa.count():
        caixa = linha.locator("input[type=checkbox]").first
    for tentativa in (lambda: caixa.check(timeout=5000), lambda: caixa.check(force=True, timeout=5000),
                      lambda: linha.locator("td").first.click(timeout=5000)):
        try:
            tentativa()
        except Exception:
            continue
        page.wait_for_timeout(400)
        try:
            if caixa.is_checked():
                return
        except Exception:
            return
    raise RuntimeError("achei a guia na pesquisa, mas não consegui marcar a caixinha da linha")


def _escolher_cbo(select, cbo, nome_campo):
    opcoes = select.evaluate("s => [...s.options].map(o => [o.value, (o.textContent || '').trim()])")
    for valor, texto in opcoes:
        if texto.startswith(cbo) or valor.endswith(cbo):
            select.select_option(value=valor)
            return
    raise RuntimeError(f"o CBO {cbo} não está na lista '{nome_campo}' do portal")


def _passo4_cobranca(portal, page, payload):
    """Confere as sessões executadas que o portal trouxe com as realizadas no CRM e escolhe o CBO de cada uma."""
    linhas = page.evaluate(_JS_LINHAS_COBRANCA)
    if not linhas:
        raise RuntimeError("o portal não trouxe nenhum atendimento executado nesta guia: execute as sessões no portal antes de cobrar")
    if payload.get("manual"):
        # Pelo número digitado: cobra o que o portal trouxe executado; quem assina cada sessão é o
        # supervisor da terapia dela (pelo nome do procedimento). Um supervisor só = ele em todas.
        profs_lista = payload["professionals"]
        por_terapia = {p.get("therapy"): p for p in profs_lista if p.get("therapy")}
        seqs, plano, faltam = {}, [], {}
        rotulos = {"psicologia": "Psicologia", "fonoaudiologia": "Fonoaudiologia", "terapia_ocupacional": "Terapia ocupacional",
                   "fisioterapia": "Fisioterapia", "nutricao": "Nutrição"}
        for i, linha in enumerate(linhas):
            terapia = _terapia_do_procedimento(linha.get("procedure"))
            prof = por_terapia.get(terapia) or (profs_lista[0] if len(profs_lista) == 1 else None)
            if prof is None:
                nome = (linha.get("procedure") or "procedimento sem nome").split(" - ")[0].strip()
                faltam.setdefault(rotulos.get(terapia, "terapia não reconhecida"), set()).add(nome)
                continue
            plano.append((i, linha, prof))
        if faltam:
            # Confere tudo antes de mexer no portal e diz de uma vez todos os supervisores que faltam.
            lista = "; ".join(f"{t} ({', '.join(sorted(p))})" for t, p in faltam.items())
            raise RuntimeError(f"falta quem assina: {lista}. Defina em 'Quem assina no portal' e mande a guia de novo. "
                               "Nada foi salvo")
        for i, linha, prof in plano:
            _escolher_cbo(page.locator(f'select[name="{linha["name"]}"]').first, prof["cbo"], f"CBO da sessão {i + 1}")
            seqs.setdefault(prof["key"], []).append(i + 1)
        portal.log("   sessões executadas no portal: " + ", ".join((l["date"] or "?")[:5] for l in linhas))
        return seqs, len(linhas)
    profs = {p["key"]: p for p in payload["professionals"]}
    restantes = list(payload["sessions"])
    sobra_portal, plano = [], []
    for i, linha in enumerate(linhas):
        achou = next((s for s in restantes if s["date"] == linha["date"]), None)
        if achou is None:
            sobra_portal.append((linha["date"] or "?")[:5])
            continue
        restantes.remove(achou)
        plano.append((i, linha, profs[achou["professional"]]))
    falta = [s["date"][:5] for s in restantes]
    if falta:
        raise RuntimeError("falta executar no portal: " + ", ".join(falta) +
                           " (o CRM tem como realizadas). Execute no portal e mande cobrar de novo; nada foi salvo")
    if sobra_portal:
        raise RuntimeError("o portal tem atendimento executado em " + ", ".join(sobra_portal) +
                           " que o CRM não tem como realizado nesta guia; confira a agenda. Nada foi salvo")
    for i, linha, prof in plano:
        _escolher_cbo(page.locator(f'select[name="{linha["name"]}"]').first, prof["cbo"], f"CBO da sessão {i + 1}")
    # Sequencial de cada sessão (1, 2, 3...) por profissional, para marcar no passo 5.
    seqs = {}
    for i, _linha, prof in plano:
        seqs.setdefault(prof["key"], []).append(i + 1)
    return seqs, len(linhas)


def _opcao_do_executante(opcoes, prof):
    """
    Na lista do portal ("NOME - CONSELHO NÚMERO/UF"), a opção da pessoa: pelo número do registro
    (o portal pode mostrar só o fim: CRP 10/04727 aparece como 04727) ou pelo primeiro e último nome.
    """
    registro = _so_digitos(prof.get("register"))
    palavras = _sem_acento(prof["name"]).upper().split()
    textos = [(op, " ".join((op.inner_text() or "").split())) for op in opcoes]
    textos = [(op, t) for op, t in textos if t and not re.search(r"nenhum|no matches|digite", t, re.I)]
    if registro:
        for op, t in textos:
            numeros = [g for g in re.findall(r"\d+", t) if len(g) >= 4]
            if any(registro.endswith(g) or g.endswith(registro) for g in numeros):
                return op
    if palavras:
        primeiro, ultimo = palavras[0], palavras[-1]
        for op, t in textos:
            nomes = _sem_acento(t).upper().split()
            if primeiro in nomes and ultimo in nomes:
                return op
        so_um = [op for op, t in textos if primeiro in _sem_acento(t).upper().split()]
        if len(so_um) == 1:
            return so_um[0]
    return None


def _registro_preenchido(portal, page):
    try:
        _label, grupo = portal._grupo(page, re.compile(r"N[úu]mero Registro", re.I))
        return bool(_so_digitos(grupo.locator("input").first.input_value()))
    except Exception:
        return False


def _destravar_busca(page, grupo):
    """
    Cadeado ao lado do nome: fechado = a busca só mostra "Selecionar outro...". Clica só se estiver
    fechado (clicar com ele aberto fecha de novo — foi o que travou o segundo profissional).
    """
    fechado = grupo.locator("button:has(.fa-lock), a:has(.fa-lock), button:has(.glyphicon-lock), a:has(.glyphicon-lock)")
    aberto = grupo.locator("button:has(.fa-unlock), a:has(.fa-unlock), button:has(.fa-unlock-alt), a:has(.fa-unlock-alt)")
    for _ in range(2):
        if aberto.count() and aberto.first.is_visible():
            return
        if fechado.count() and fechado.first.is_visible():
            fechado.first.click()
            page.wait_for_timeout(800)
            continue
        # Sem ícone conhecido: o botão do lado, uma vez só.
        botao = grupo.locator("button:visible, .input-group-btn a:visible").last
        if botao.count():
            botao.click()
            page.wait_for_timeout(800)
        return


def _escolher_executante(portal, page, prof):
    """
    Cadeado -> digita o nome na busca -> clica na pessoa que aparece embaixo. O portal preenche
    conselho, número e UF sozinho; o robô espera esses campos antes de seguir.
    """
    label, grupo = portal._grupo(page, re.compile(r"Nome do Profissional Executante", re.I))
    _destravar_busca(page, grupo)
    palavras = prof["name"].split()
    # Só o primeiro nome primeiro: a busca do portal pode não achar sem acento ("GONCALVES").
    termos = [t for t in dict.fromkeys([palavras[0] if palavras else "", " ".join(palavras[:2])]) if t]
    for termo in termos:
        busca = portal._busca_visivel(page)
        if not busca.count():
            grupo.locator(".select2-arrow:visible, .select2-choice:visible, .select2-selection:visible, "
                          ".ui-select-toggle:visible, .ui-select-match:visible, .select2-container:visible").first.click()
            page.wait_for_timeout(600)
            busca = portal._busca_visivel(page)
        if not busca.count():
            raise RuntimeError("a lista de profissionais do portal não abriu")
        busca.fill("")
        busca.press_sequentially(termo, delay=40)
        page.wait_for_timeout(1800)
        opcoes = page.locator(".select2-drop-active .select2-results li:visible, .select2-results li:visible, "
                              ".select2-results__option:visible, .ui-select-choices-row:visible").all()
        escolhida = _opcao_do_executante(opcoes, prof)
        if escolhida is None:
            # Só "Selecionar outro...": o cadeado está fechado. Fecha a lista, abre o cadeado e repete.
            if all(re.search(r"selecionar outro", " ".join((op.inner_text() or "").split()), re.I) for op in opcoes):
                try:
                    page.keyboard.press("Escape")
                except Exception:
                    pass
                _destravar_busca(page, grupo)
            continue
        portal.log(f"   passo 5: escolhendo '{' '.join((escolhida.inner_text() or '').split())}'")
        escolhida.click()
        for _ in range(20):  # até ~10 s para o portal preencher conselho, número e UF
            page.wait_for_timeout(500)
            if _registro_preenchido(portal, page):
                return
        raise RuntimeError(f"escolhi {prof['name']} na lista, mas o portal não preencheu o conselho e o número do registro")
    try:
        page.keyboard.press("Escape")
    except Exception:
        pass
    raise RuntimeError(f"não achei {prof['name']} ({prof.get('council', '')} {_so_digitos(prof.get('register'))}) na lista de "
                       "profissionais do portal; confira o nome e o registro em 'Quem assina no portal'")


def _incluir_executante(portal, page, prof, seqs, todas):
    """Passo 5: "+ Incluir novo" -> profissional, CPF, CBO -> marca as sessões dela -> Confirmar."""
    page.locator("a:visible, button:visible").filter(has_text=re.compile(r"Incluir novo", re.I)).first.click()
    page.get_by_text(re.compile(r"Nome do Profissional Executante", re.I)).first.wait_for(state="visible", timeout=portal.timeout)
    page.wait_for_timeout(500)
    _escolher_executante(portal, page, prof)

    # CPF: o portal não traz sozinho.
    label, grupo = portal._grupo(page, re.compile(r"^\s*CPF", re.I))
    cpf = grupo.locator("input:visible").first
    if cpf.count() and cpf.is_enabled() and _so_digitos(cpf.input_value()) != prof["cpf"]:
        cpf.fill("")
        cpf.press_sequentially(prof["cpf"], delay=30)
        cpf.press("Tab")
    # CBO da janela do profissional.
    label, grupo = portal._grupo(page, re.compile(r"^\s*CBO", re.I))
    sel = grupo.locator("select:visible").first
    if sel.count() and prof["cbo"] not in (sel.evaluate("s => s.options[s.selectedIndex]?.textContent || ''") or ""):
        _escolher_cbo(sel, prof["cbo"], "CBO do profissional")

    # Sessões dela na tabela "Procedimentos / Itens Assistenciais com Participação do Profissional".
    tabela = page.locator("table:visible").filter(has_text=re.compile(r"SequencialEvento", re.I)).first
    if todas:
        cabecalho = page.get_by_role("row", name=re.compile(r"SequencialEvento", re.I)).get_by_role("checkbox")
        if not cabecalho.count():
            cabecalho = tabela.locator("thead input[type=checkbox]")
        _marcar_caixa(cabecalho.first)
    else:
        marcadas = 0
        for linha in tabela.locator("tbody tr").all():
            cels = [c.strip() for c in linha.locator("td").all_inner_texts()]
            seq = next((c for c in cels if c.isdigit()), None)
            if seq and int(seq) in seqs:
                _marcar_caixa(linha.locator("input[type=checkbox]").first)
                marcadas += 1
        if marcadas != len(seqs):
            raise RuntimeError(f"não consegui marcar as sessões de {prof['name']} na tabela do passo 5")
    adicionar = page.locator("#AdicionarParticipacaoSemGrau")
    if adicionar.count() and adicionar.first.is_visible():
        adicionar.first.click()
        page.wait_for_timeout(600)
    if not _registro_preenchido(portal, page):
        raise RuntimeError(f"o conselho e o registro de {prof['name']} ficaram em branco no passo 5")
    salvar = page.locator("#btn-SalvarProfissional:visible")
    if not salvar.count():
        salvar = page.get_by_role("button", name=re.compile(r"Confirmar", re.I))
    salvar.first.click()
    try:
        page.get_by_text(re.compile(r"Nome do Profissional Executante", re.I)).first.wait_for(state="hidden", timeout=15000)
    except Exception:
        alerta = portal._alerta(page)
        raise ErroPortal(f"o portal não aceitou {prof['name']} no passo 5" + (f": {alerta}" if alerta else ""), alerta)
    page.wait_for_timeout(600)


def _valor_lista(portal, grupo, label):
    """O que está escolhido numa lista do portal (a <select> escondida pelo select2 ou o texto da caixa)."""
    try:
        # Com a <select> no campo, vale só ela (a caixa desenhada pode ter ícones com texto).
        v = grupo.evaluate("""g => { const s = g.querySelector('select');
            if (!s) return null;
            if (s.selectedIndex < 0 || !s.value) return '';
            return (s.options[s.selectedIndex].text || '').trim(); }""")
    except Exception:
        v = None
    if v is not None:
        return v
    texto = " ".join(portal._texto_campo(grupo, label).replace("×", " ").split())
    return "" if re.fullmatch(r"(selecione|selecionar|escolha)\b.*", texto, re.I) else texto


def _escolher_na_lista(portal, page, rotulo, valor):
    """
    Lista do portal (select2): abre clicando na seta do lado da caixa, digita se houver busca e
    clica na opção. Se a lista não abrir, escolhe direto na <select> escondida e avisa o portal.
    """
    label, grupo = portal._grupo(page, rotulo)
    alvo = valor.lower()
    for abridor in (".select2-arrow:visible", ".select2-selection__arrow:visible", ".select2-choice:visible",
                    ".select2-selection:visible", ".select2-container:visible"):
        el = grupo.locator(abridor).first
        if not el.count():
            continue
        try:
            el.click(timeout=3000)
        except Exception:
            continue
        page.wait_for_timeout(600)
        busca = portal._busca_visivel(page)
        if busca.count():
            busca.fill("")
            busca.press_sequentially(valor, delay=30)
            page.wait_for_timeout(800)
        opcao = portal._opcao(page, valor, "contem")
        if opcao is not None:
            opcao.click()
            page.wait_for_timeout(500)
            if alvo in _valor_lista(portal, grupo, label).lower():
                return
        try:
            page.keyboard.press("Escape")
        except Exception:
            pass
    ok = grupo.evaluate("""(g, v) => {
        const s = g.querySelector('select'); if (!s) return false;
        const o = [...s.options].find(o => (o.text || '').toLowerCase().includes(v.toLowerCase()));
        if (!o) return false;
        s.value = o.value;
        if (window.jQuery) { window.jQuery(s).val(o.value).trigger('change'); }
        else { s.dispatchEvent(new Event('change', { bubbles: true })); }
        return true; }""", valor)
    page.wait_for_timeout(500)
    if not ok or alvo not in _valor_lista(portal, grupo, label).lower():
        raise RuntimeError(f"não consegui escolher '{valor}' em '{rotulo}' no passo 3 do portal")


def _passo3_cobranca(portal, page):
    """
    Passo 3 (Dados do Atendimento): em algumas guias o portal deixa em branco os campos
    obrigatórios. Tipo e Regime: o robô preenche só o que estiver vazio (valores do .env).
    Indicação Acidente é sempre "Não acidente" (regra da clínica), mesmo se o portal trouxer outra.
    """
    campos = (
        ("Tipo de Atendimento", portal.cfg.get("TIPO_ATENDIMENTO_COBRANCA") or "Terapias", False),
        ("Indicação Acidente", "Não acidente", True),
        ("Regime de Atendimento", portal.cfg.get("REGIME_ATENDIMENTO_COBRANCA") or "Ambulatorial", False),
    )
    for rotulo, valor, sempre in campos:
        try:
            label, grupo = portal._grupo(page, rotulo)
        except RuntimeError:
            continue
        atual = _valor_lista(portal, grupo, label)
        if atual and (not sempre or _sem_acento(atual).lower() == _sem_acento(valor).lower()):
            continue
        portal.log(f"   passo 3: '{rotulo}' {'estava em branco' if not atual else f'estava {atual}'}; escolhendo '{valor}'.")
        _escolher_na_lista(portal, page, rotulo, valor)


def preparar_cobranca(portal, page, payload, passo):
    """
    Faz a Guia de Faturamento de SP/SADT até o Resumo, sem salvar. O portal abre no primeiro passo
    que precisa de atenção (às vezes já no 3); o robô segue de onde a tela estiver.
    passo(n, texto) avisa o CRM do andamento. Devolve dict com o nº da guia de cobrança e as sessões.
    """
    passo(1, "Procurando a guia no portal")
    numero = _achar_guia_para_cobrar(portal, page, payload)
    botao = page.locator("#GerarSadtCobranca")
    if not botao.count():
        botao = page.locator("a:visible, button:visible").filter(has_text=re.compile(r"Cobran", re.I))
    botao.first.click()
    etapa = _esperar_alguma_etapa(portal, page)
    portal.log(f"   guia {numero} · a Guia de Faturamento abriu no {'Resumo' if etapa == 'Resumo' else f'passo {etapa}'}")

    textos = {1: "Numeração da guia", 2: "Dados do solicitante", 3: "Dados do atendimento",
              4: "Sessões executadas e CBO", 5: "Profissionais executantes", 6: "Anexos"}
    seqs, total, feito4 = {}, 0, False
    while etapa != "Resumo":
        passo(min(etapa, 6), textos.get(etapa, f"Passo {etapa}"))
        if etapa == 3:
            _passo3_cobranca(portal, page)
        elif etapa == 4:
            seqs, total = _passo4_cobranca(portal, page, payload)
            feito4 = True
        elif etapa == 5:
            if not feito4:
                raise RuntimeError("o portal pulou a lista de sessões (passo 4); confira a guia no portal")
            profs = {p["key"]: p for p in payload["professionals"]}
            for chave, lista in seqs.items():
                _incluir_executante(portal, page, profs[chave], set(lista), todas=len(seqs) == 1)
        page.locator("a:visible, button:visible").filter(has_text=re.compile(r"^\s*Próximo")).first.click()
        etapa = _esperar_alguma_etapa(portal, page, depois_de=etapa)
    if not feito4:
        raise RuntimeError("o portal foi direto ao Resumo sem a lista de sessões; confira a guia no portal")

    # No Resumo: nº da guia de cobrança e o beneficiário.
    texto = _titulo_cobranca(page)
    guia_cobranca = _busca(texto, r"N[ºo°]\s*Guia Prestador:\s*(\d+)")
    beneficiario = _busca(texto, r"Benefici[áa]rio:\s*\d+\s*-\s*([^\n\t]+)")
    if beneficiario:
        beneficiario = " ".join(beneficiario.split())
    portal.log(f"   Resumo: {beneficiario or '?'} · guia de cobrança {guia_cobranca or '?'} · {total} sessões")
    return {"guia": numero, "guia_cobranca": guia_cobranca, "sessoes": total, "beneficiario": beneficiario}


def salvar_cobranca(portal, page):
    """Resumo -> Salvar (aceita a pergunta do portal). Devolve (id da cobrança no portal, nº da guia de cobrança)."""
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name=re.compile(r"Salvar", re.I)).first.click()
    inicio = time.time()
    while time.time() - inicio < portal.timeout / 1000:
        if "SpSadtCobranca/Detalhes" in page.url:
            break
        if time.time() - inicio > 3:
            alerta = portal._alerta(page)
            if alerta:
                raise ErroPortal(f"o portal não salvou a cobrança: {alerta}", alerta)
        time.sleep(0.5)
    else:
        raise RuntimeError("cliquei em Salvar, mas o portal não abriu a cobrança salva")
    m = re.search(r"[?&]id=(\d+)", page.url)
    try:
        page.wait_for_load_state("networkidle", timeout=20000)
    except Exception:
        pass
    guia = _busca(_titulo_cobranca(page), r"N[ºo°]\s*Guia Prestador:\s*(\d+)")
    return (m.group(1) if m else None), guia
