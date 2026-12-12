// proxy.ts + lib/supabase/middleware.ts + lib/public-paths.ts + lib/roles.ts: quais rotas passam sem sessao,
// quais exigem papel, e para onde cada caso redireciona. Roda o proxy de verdade; so o cliente Supabase e falso.
import { test, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { state, resetState, captureConsole, restoreConsole } from "../helpers/crons-webhooks-mocks.ts";

type Auth = {
  user: { id: string; last_sign_in_at?: string | null; app_metadata?: Record<string, unknown> } | null;
  profile: { role?: string; must_change_password?: boolean; active?: boolean | null } | null;
  getUserThrows?: unknown;
};
const auth: Auth = { user: null, profile: null };
const signOuts: number[] = [];
const profileQueries: { columns?: string; id?: unknown }[] = [];
const clientArgs: unknown[][] = [];
let setAllOnGetUser: { name: string; value: string; options?: Record<string, unknown> }[] | null = null;

mock.module("@supabase/ssr", {
  namedExports: {
    createServerClient: (url: string, key: string, opts: { cookies: { setAll(c: unknown[]): void } }) => {
      clientArgs.push([url, key]);
      return {
        auth: {
          getUser: async () => {
            if (auth.getUserThrows) throw auth.getUserThrows;
            if (setAllOnGetUser) opts.cookies.setAll(setAllOnGetUser);
            return { data: { user: auth.user } };
          },
          signOut: async () => void signOuts.push(1),
        },
        from: (table: string) => {
          assert.equal(table, "profiles");
          const q: { columns?: string; id?: unknown } = {};
          profileQueries.push(q);
          const b = {
            select: (c: string) => ((q.columns = c), b),
            eq: (_col: string, v: unknown) => ((q.id = v), b),
            maybeSingle: async () => ({ data: auth.profile }),
          };
          return b;
        },
      };
    },
  },
});

const NOW = new Date("2026-09-15T15:00:00.000Z");
const FRESH_LOGIN = "2026-09-15T12:00:00.000Z"; // depois do corte das 19h de 14/09

beforeEach(() => {
  resetState();
  captureConsole();
  auth.user = null;
  auth.profile = null;
  delete auth.getUserThrows;
  signOuts.length = 0;
  profileQueries.length = 0;
  clientArgs.length = 0;
  setAllOnGetUser = null;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  mock.timers.enable({ apis: ["Date"], now: NOW });
});
afterEach(() => {
  mock.timers.reset();
  restoreConsole();
});
after(() => mock.reset());

type Outcome = { kind: "pass" } | { kind: "redirect"; to: string; status: number };

async function run(path: string, opts: { host?: string; cookie?: string } = {}) {
  const { proxy } = await import("../../proxy.ts");
  const headers: Record<string, string> = {};
  if (opts.host) headers.host = opts.host;
  if (opts.cookie) headers.cookie = opts.cookie;
  const res = await proxy(new NextRequest(`http://sistema.test${path}`, { headers }));
  return res;
}

async function outcome(path: string, opts: { host?: string; cookie?: string } = {}): Promise<Outcome> {
  const res = await run(path, opts);
  const loc = res.headers.get("location");
  if (loc) {
    const u = new URL(loc);
    return { kind: "redirect", to: u.pathname + u.search, status: res.status };
  }
  return { kind: "pass" };
}

const PASS: Outcome = { kind: "pass" };
const to = (path: string, status = 307): Outcome => ({ kind: "redirect", to: path, status });

function loginAs(role: string | undefined, extra: Partial<NonNullable<Auth["profile"]>> = {}) {
  auth.user = { id: "u1", last_sign_in_at: FRESH_LOGIN, app_metadata: {} };
  auth.profile = role === undefined ? null : { role, must_change_password: false, active: true, ...extra };
}

// ---------------------------------------------------------------- sem sessao

test("sem sessao: rotas publicas passam (cada prefixo de PUBLIC_PREFIXES e /login)", async () => {
  const publicPaths = [
    "/login",
    "/checkin",
    "/checkin/abc123",
    "/api/checkin",
    "/api/checkin/status",
    "/ficha/token-xyz",
    "/robots.txt",
    "/api/webhooks/twilio",
    "/api/webhooks/twilio/status",
    "/api/twilio/inbound-retry",
    "/api/twilio/voice/twiml",
    "/api/extractions/process",
    "/api/intake/process",
    "/api/portal-robot/claim",
    "/api/playground/today",
    "/api/google-calendar/reconcile",
    "/auth/sso",
    "/esqueci-senha",
    "/primeiro-acesso",
  ];
  for (const p of publicPaths) assert.deepEqual(await outcome(p), PASS, p);
});

test("sem sessao: tudo o mais vai para /login (307), inclusive /api sem prefixo publico", async () => {
  const barred = [
    "/",
    "/gestor/inteligencia",
    "/recepcao",
    "/familia",
    "/terapeuta",
    "/api/arquivos/documento/1",
    "/api/ux-events",
    "/api/aba/session-note-voice",
    "/api/notifications/send",
    "/api/protocols/vb-mapp",
    "/trocar-senha",
    "/recadastro",
  ];
  for (const p of barred) assert.deepEqual(await outcome(p), to("/login"), p);
});

test("sem sessao: prefixo publico casa so por segmento (/api/checkins e /checkinx NAO sao publicos)", async () => {
  for (const p of ["/api/checkins", "/checkinx", "/api/twiliox/a", "/fichas", "/api/intakeX"]) {
    assert.deepEqual(await outcome(p), to("/login"), p);
  }
});

test("/api/google-calendar/reconcile e /api/aba/session-note-voice: reconcile passa sem sessao (cron); voz passa so COM sessao e qualquer papel", async () => {
  assert.deepEqual(await outcome("/api/google-calendar/reconcile"), PASS);
  assert.deepEqual(await outcome("/api/aba/session-note-voice"), to("/login"));
  for (const role of ["terapeuta", "recepcao", "supervisor", "faturamento", "responsavel", "gestor"]) {
    loginAs(role);
    assert.deepEqual(await outcome("/api/aba/session-note-voice"), PASS, role);
  }
});

test("sem sessao: o cliente Supabase e criado com a URL e a chave anonima do ambiente, e getUser e consultado", async () => {
  await outcome("/checkin");
  assert.deepEqual(clientArgs, [["https://proj.supabase.co", "anon-key"]]);
  assert.equal(profileQueries.length, 0);
});

// ---------------------------------------------------------------- com sessao, por papel

test("gestor passa em tudo (isento do guard de papel), inclusive rotas /api sem lista", async () => {
  loginAs("gestor");
  for (const p of ["/gestor/inteligencia", "/recepcao", "/terapeuta", "/api/notifications/send", "/api/protocols/vb-mapp", "/faturamento", "/familia", "/qualquer/coisa"]) {
    assert.deepEqual(await outcome(p), PASS, p);
  }
});

test("papel sem perfil carregado (profile null) tambem nao e barrado pelo guard", async () => {
  loginAs(undefined);
  assert.deepEqual(await outcome("/gestor/inteligencia"), PASS);
  assert.deepEqual(await outcome("/api/notifications/send"), PASS);
});

const ROLE_MATRIX: Record<string, { pass: string[]; redirect: string[]; home: string }> = {
  terapeuta: {
    home: "/terapeuta",
    pass: ["/terapeuta", "/terapeuta/agenda", "/at", "/at/sessao", "/", "/api/arquivos/x", "/api/ux-events", "/api/aba/session-note-voice"],
    redirect: ["/recepcao", "/gestor/inteligencia", "/faturamento", "/familia", "/supervisao", "/m/atendimento", "/api/notifications/send", "/api/protocols/vb-mapp"],
  },
  recepcao: {
    home: "/recepcao",
    pass: ["/recepcao", "/recepcao/fila", "/m/atendimento", "/m/atendimento/123", "/api/arquivos/x", "/api/ux-events", "/api/aba/x"],
    redirect: ["/terapeuta", "/gestor/cadastros/convenios", "/financeiro", "/faturamento", "/supervisao", "/at", "/api/notifications/send"],
  },
  faturamento: {
    home: "/faturamento",
    pass: ["/faturamento", "/faturamento/glosas", "/gestor/cadastros/convenios", "/recepcao/pacientes", "/recepcao/pacientes/pendencias", "/api/arquivos/x"],
    redirect: ["/recepcao", "/recepcao/fila", "/gestor/cadastros/salas", "/financeiro", "/terapeuta", "/api/notifications/send"],
  },
  supervisor: {
    home: "/supervisao",
    pass: ["/supervisao", "/recepcao", "/recepcao/fila", "/terapeuta/paciente/1", "/gestor/cadastros/salas", "/gestor/cadastros/comportamentos", "/at", "/m/atendimento"],
    // PINADO: o ramo "supervisor" de canChooseTherapist nas paginas e inalcancavel, /terapeuta e /terapeuta/agenda redirecionam
    redirect: ["/terapeuta", "/terapeuta/agenda", "/faturamento", "/gestor/inteligencia", "/familia", "/api/notifications/send"],
  },
  responsavel: {
    home: "/familia",
    pass: ["/familia", "/familia/pesquisa", "/api/arquivos/documento/1", "/api/ux-events"],
    redirect: ["/terapeuta", "/recepcao", "/gestor/inteligencia", "/api/notifications/send", "/api/protocols/vb-mapp"],
  },
};

for (const [role, m] of Object.entries(ROLE_MATRIX)) {
  test(`papel ${role}: passa em ${m.pass.length} rotas e as demais voltam para a home ${m.home}`, async () => {
    loginAs(role);
    for (const p of m.pass) assert.deepEqual(await outcome(p), PASS, `${role} ${p}`);
    for (const p of m.redirect) assert.deepEqual(await outcome(p), to(m.home), `${role} ${p}`);
  });
}

test("guard de papel: prefixo por startsWith sem fronteira de segmento (PINADO: /terapeutax passa para terapeuta)", async () => {
  loginAs("terapeuta");
  assert.deepEqual(await outcome("/terapeutax"), PASS);
  assert.deepEqual(await outcome("/atlas"), PASS);
  loginAs("recepcao");
  assert.deepEqual(await outcome("/recepcaoXYZ"), PASS);
});

test("rotas de sessao so (/api/arquivos, /api/ux-events, /api/aba) pulam o guard de papel, mas casam por segmento", async () => {
  loginAs("terapeuta");
  assert.deepEqual(await outcome("/api/arquivos/anamnese/1/a"), PASS);
  assert.deepEqual(await outcome("/api/abacaxi"), to("/terapeuta"));
  assert.deepEqual(await outcome("/api/ux-eventsX"), to("/terapeuta"));
});

test("a consulta do perfil e feita por id do usuario com role, must_change_password e active", async () => {
  loginAs("recepcao");
  await outcome("/recepcao");
  assert.deepEqual(profileQueries, [{ columns: "role, must_change_password, active", id: "u1" }]);
});

test("rota publica com usuario logado nao consulta o perfil nem aplica guard (check-in testado pela recepcao)", async () => {
  loginAs("terapeuta");
  assert.deepEqual(await outcome("/checkin"), PASS);
  assert.deepEqual(await outcome("/api/webhooks/twilio"), PASS);
  assert.equal(profileQueries.length, 0);
});

// ---------------------------------------------------------------- login, senha, bloqueio, corte

test("usuario logado em /login volta para / (so /login expulsa logado)", async () => {
  loginAs("gestor");
  assert.deepEqual(await outcome("/login"), to("/"));
  assert.deepEqual(await outcome("/esqueci-senha"), PASS);
});

test("troca de senha obrigatoria: qualquer rota privada vai para /trocar-senha; la fica; sem a flag /trocar-senha volta para /", async () => {
  loginAs("terapeuta", { must_change_password: true });
  assert.deepEqual(await outcome("/terapeuta"), to("/trocar-senha"));
  assert.deepEqual(await outcome("/api/aba/session-note-voice"), to("/trocar-senha"));
  assert.deepEqual(await outcome("/trocar-senha"), PASS);
  loginAs("terapeuta");
  assert.deepEqual(await outcome("/trocar-senha"), to("/"));
});

test("colaborador desativado: encerra a sessao e vai para /login?blocked=true; responsavel inativo nao e bloqueado", async () => {
  loginAs("recepcao", { active: false });
  assert.deepEqual(await outcome("/recepcao"), to("/login?blocked=true"));
  assert.equal(signOuts.length, 1);
  signOuts.length = 0;
  loginAs("responsavel", { active: false });
  assert.deepEqual(await outcome("/familia"), PASS);
  assert.equal(signOuts.length, 0);
  loginAs("recepcao", { active: null });
  assert.deepEqual(await outcome("/recepcao"), PASS);
});

test("bloqueio tem precedencia sobre troca de senha obrigatoria", async () => {
  loginAs("recepcao", { active: false, must_change_password: true });
  assert.deepEqual(await outcome("/recepcao"), to("/login?blocked=true"));
});

test("corte das 19h: sessao iniciada antes do ultimo corte cai (signOut + /login?expired=true), mesmo em rota publica", async () => {
  loginAs("gestor");
  auth.user!.last_sign_in_at = "2026-09-14T21:59:00.000Z"; // antes do corte de 14/09 22:00Z
  assert.deepEqual(await outcome("/gestor/inteligencia"), to("/login?expired=true"));
  assert.equal(signOuts.length, 1);
  assert.deepEqual(await outcome("/checkin"), to("/login?expired=true"));
  // em /login nao redireciona (evita laco), mas encerra a sessao
  signOuts.length = 0;
  assert.deepEqual(await outcome("/login"), PASS);
  assert.equal(signOuts.length, 1);
  // exatamente no corte ainda vale
  auth.user!.last_sign_in_at = "2026-09-14T22:00:00.000Z";
  assert.deepEqual(await outcome("/gestor/inteligencia"), PASS);
  // sem data de login nao derruba
  auth.user!.last_sign_in_at = null;
  assert.deepEqual(await outcome("/gestor/inteligencia"), PASS);
});

// ---------------------------------------------------------------- recadastro

test("recadastro: cookie fa_recad=bloquear leva rota privada a /recadastro; so o valor literal 'bloquear' conta", async () => {
  loginAs("terapeuta");
  assert.deepEqual(await outcome("/terapeuta", { cookie: "fa_recad=bloquear" }), to("/recadastro"));
  assert.deepEqual(await outcome("/terapeuta", { cookie: "fa_recad=pendente" }), PASS);
  assert.deepEqual(await outcome("/terapeuta", { cookie: "fa_recad=ok" }), PASS);
  assert.deepEqual(await outcome("/terapeuta", { cookie: "fa_recad=BLOQUEAR" }), PASS);
});

test("recadastro: rotas isentas nao redirecionam (/recadastro, /familia, /trocar-senha, publicas)", async () => {
  loginAs("gestor");
  for (const p of ["/recadastro", "/checkin"]) assert.deepEqual(await outcome(p, { cookie: "fa_recad=bloquear" }), PASS, p);
  loginAs("responsavel");
  assert.deepEqual(await outcome("/familia", { cookie: "fa_recad=bloquear" }), PASS);
  loginAs("terapeuta", { must_change_password: true });
  assert.deepEqual(await outcome("/trocar-senha", { cookie: "fa_recad=bloquear" }), PASS);
});

test("recadastro: responsavel e contas de quiosque/estagiario (app_metadata *_unit ou intern) ficam fora; gestor e redirecionado", async () => {
  loginAs("recepcao");
  auth.user!.app_metadata = { role: "kiosk_unit" };
  assert.deepEqual(await outcome("/recepcao", { cookie: "fa_recad=bloquear" }), PASS);
  auth.user!.app_metadata = { role: "intern" };
  assert.deepEqual(await outcome("/recepcao", { cookie: "fa_recad=bloquear" }), PASS);
  auth.user!.app_metadata = { role: "staff" };
  assert.deepEqual(await outcome("/recepcao", { cookie: "fa_recad=bloquear" }), to("/recadastro"));
  loginAs("gestor");
  assert.deepEqual(await outcome("/gestor/inteligencia", { cookie: "fa_recad=bloquear" }), to("/recadastro"));
});

test("recadastro vem depois da troca de senha obrigatoria", async () => {
  loginAs("terapeuta", { must_change_password: true });
  assert.deepEqual(await outcome("/terapeuta", { cookie: "fa_recad=bloquear" }), to("/trocar-senha"));
});

// ---------------------------------------------------------------- falha do Supabase

test("getUser lancando: loga e manda rota privada para /login; rota publica continua passando", async () => {
  auth.getUserThrows = new Error("rede");
  assert.deepEqual(await outcome("/recepcao"), to("/login"));
  assert.equal(state.logs.filter((l) => l[0] === "error").length, 1);
  assert.deepEqual(await outcome("/checkin"), PASS);
  assert.deepEqual(await outcome("/api/webhooks/twilio"), PASS);
});

test("erro interno de controle de fluxo do Next (digest NEXT_) nao e logado, mas o redirect para /login continua", async () => {
  auth.getUserThrows = Object.assign(new Error("redirect"), { digest: "NEXT_REDIRECT;x" });
  assert.deepEqual(await outcome("/recepcao"), to("/login"));
  assert.equal(state.logs.filter((l) => l[0] === "error").length, 0);
});

test("cookies renovados pelo Supabase vao para a resposta", async () => {
  loginAs("gestor");
  setAllOnGetUser = [{ name: "sb-token", value: "novo", options: { path: "/" } }];
  const res = await run("/gestor/inteligencia");
  assert.equal(res.cookies.get("sb-token")?.value, "novo");
});

// ---------------------------------------------------------------- proxy: hosts e noindex

test("toda resposta do sistema recebe X-Robots-Tag noindex, exceto /robots.txt", async () => {
  loginAs("gestor");
  const res = await run("/gestor/inteligencia");
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow, noarchive, nosnippet");
  const redirected = await run("/login-inexistente-sem-sessao");
  assert.equal(redirected.headers.get("x-robots-tag"), "noindex, nofollow, noarchive, nosnippet");
  auth.user = null;
  const robots = await run("/robots.txt");
  assert.equal(robots.headers.get("x-robots-tag"), null);
});

test("host da pagina publica antiga: / e /site redirecionam 301 para o hub; /robots.txt passa; o resto vai 308 para o sistema", async () => {
  const host = "clinica.institutofacaamigos.com.br";
  let res = await run("/?utm=a", { host });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "https://institutofacaamigos.com.br/clinica?utm=a");
  res = await run("/site", { host });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "https://institutofacaamigos.com.br/clinica");
  res = await run("/robots.txt", { host });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("location"), null);
  res = await run("/login?x=1", { host: "CLINICA.institutofacaamigos.com.br:443" });
  assert.equal(res.status, 308);
  assert.equal(res.headers.get("location"), "https://sistema.institutofacaamigos.com.br/login?x=1");
  // esse host nunca consulta a sessao
  assert.equal(clientArgs.length, 0);
});

test("outros hosts seguem o fluxo normal de sessao", async () => {
  assert.deepEqual(await outcome("/recepcao", { host: "sistema.institutofacaamigos.com.br" }), to("/login"));
  assert.deepEqual(await outcome("/", { host: "localhost:3000" }), to("/login"));
});

test("matcher do proxy exclui estaticos do Next, favicon, manifest e imagens, e cobre o resto (inclusive /api)", async () => {
  const { config } = await import("../../proxy.ts");
  const re = new RegExp(`^${config.matcher[0]}$`);
  for (const p of ["/_next/static/chunk.js", "/_next/image", "/favicon.ico", "/manifest.webmanifest", "/logo.png", "/a/b/foto.JPG".toLowerCase(), "/x.svg", "/x.webp"]) {
    assert.equal(re.test(p), false, p);
  }
  for (const p of ["/", "/login", "/api/webhooks/twilio", "/robots.txt", "/recepcao/fila", "/doc.pdf", "/_next/data/x.json"]) {
    assert.equal(re.test(p), true, p);
  }
});
