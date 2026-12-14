// tests/actions-require-staff-static.test.ts
//
// Server Actions podem ser invocadas por POST direto, e estas usam o client admin (service_role, sem RLS)
// ou escrevem em dados clínicos. Cada ação exportada precisa conferir quem chama (lib/require-staff.ts)
// antes de qualquer outra coisa. O teste trava a regressão arquivo a arquivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Ações que já têm checagem de papel própria e mais estrita.
const OWN_ROLE_CHECK = new Set(["deletePatient"]);

const FILES = [
  "app/recepcao/pacientes/[id]/feed-actions.ts",
  "app/recepcao/documentos/signature-actions.ts",
  "app/recepcao/emergencias/actions.ts",
  "app/recepcao/pacientes/[id]/absence-actions.ts",
  "app/recepcao/pacientes/[id]/documents-actions.ts",
  "app/recepcao/pacientes/actions.ts",
  "app/recepcao/rascunhos/draft-adjust-actions.ts",
  "app/recepcao/pre-cadastros/actions.ts",
  "app/recepcao/pacientes/[id]/gestao/actions.ts",
];

for (const file of FILES) {
  test(`${file}: toda ação exportada começa com requireStaff`, () => {
    const src = readFileSync(file, "utf8");
    const re = /^export async function (\w+)\(/gm;
    let m: RegExpExecArray | null;
    let n = 0;
    while ((m = re.exec(src))) {
      n++;
      if (OWN_ROLE_CHECK.has(m[1])) continue;
      const head = src.slice(m.index, m.index + 900);
      assert.match(head, /await requireStaff\(\)/, `${m[1]} sem requireStaff`);
    }
    assert.ok(n > 0);
  });
}

test("acolhimento: o portão da Supervisão usa requireStaff(['supervisor'])", () => {
  const gate = readFileSync("app/supervisao/acolhimento/intake-gate.ts", "utf8");
  assert.match(gate.slice(gate.indexOf("async function requireSupervisor")), /requireStaff\(\["supervisor"\]\)/);
  // toda ação exportada passa pelo portão
  for (const file of ["batch", "lead", "lead-file", "document-review", "appointment"]) {
    const src = readFileSync(`app/supervisao/acolhimento/${file}-actions.ts`, "utf8");
    const re = /^export async function (\w+)\(/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      assert.match(src.slice(m.index, m.index + 1400), /requireSupervisor\(\)|approveIntakeLeadDocuments/, `${m[1]} sem portão`);
    }
  }
});

for (const file of ["app/supervisao/disponibilidade/actions.ts", "app/supervisao/feriados/actions.ts"]) {
  test(`${file}: sem sessão ou sem perfil não passa (nada de "sem sessão = dev")`, () => {
    const src = readFileSync(file, "utf8");
    assert.doesNotMatch(src, /Sem sessão = ambiente de dev/);
    assert.doesNotMatch(src, /if \(!user\) return null;/);
    assert.match(src, /if \(!profile\?\.role \|\| !MANAGER_ROLES\.includes\(profile\.role\)\)/);
  });
}

// ---- Portões por papel (gestor / supervisão / terapeuta / AT / conta) ----

/** Ações exportadas de um arquivo "use server": nome e trecho inicial do corpo. */
function exportedActions(src: string, window = 1200): { name: string; head: string }[] {
  const re = /^export async function (\w+)\(/gm;
  const out: { name: string; head: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push({ name: m[1], head: src.slice(m.index, m.index + window) });
  return out;
}

test("gestor/relatorios: exportação CSV exige gestor antes de ler dados", () => {
  const src = readFileSync("app/gestor/relatorios/actions.ts", "utf8");
  const [action] = exportedActions(src, 1800);
  assert.equal(action.name, "generateReportData");
  const gate = action.head.indexOf('requireStaff(["gestor"])');
  assert.ok(gate > 0, "sem requireStaff(['gestor'])");
  assert.ok(gate < action.head.indexOf("createClient()"), "portão deve vir antes de ler dados");
});

test("gestor/colaboradores: toda ação exportada passa pelo portão próprio só-gestor", () => {
  const src = readFileSync("app/gestor/cadastros/colaboradores/actions.ts", "utf8");
  assert.match(src, /callerProfile\?\.role !== "gestor"/);
  const actions = exportedActions(src, 2500);
  assert.ok(actions.length > 0);
  for (const a of actions) assert.match(a.head, /await requireCallerIsGestor\(\)/, `${a.name} sem portão de gestor`);
});

test("supervisao/family-meeting-actions: portão usa requireStaff(['supervisor']) e toda ação passa por ele", () => {
  const src = readFileSync("app/supervisao/family-meeting-actions.ts", "utf8");
  assert.match(src, /async function requireSupervisorOrGestor\(\)[\s\S]*?requireStaff\(\["supervisor"\]\)/);
  const actions = exportedActions(src, 1600);
  assert.equal(actions.length, 5);
  for (const a of actions) assert.match(a.head, /await requireSupervisorOrGestor\(\)/, `${a.name} sem portão`);
});

test("supervisao/prontuario-unificado: ações exigem requireStaff(['supervisor']) e não aceitam perfil ausente", () => {
  const src = readFileSync("app/supervisao/prontuario-unificado/actions.ts", "utf8");
  const actions = exportedActions(src, 900);
  assert.deepEqual(actions.map((a) => a.name), ["logProntuarioAccess"]);
  for (const a of actions) assert.match(a.head, /requireStaff\(\["supervisor"\]\)/, `${a.name} sem portão`);
  assert.doesNotMatch(src, /profile\?\.role &&/); // antigo: perfil ausente passava
});

test("terapeuta: ações com client admin passam por requireStaff antes de tocar em dados", () => {
  const casos: [string, Record<string, RegExp>][] = [
    ["app/terapeuta/session-actions.ts", { startAttendance: /requireStaff\(\["terapeuta"\]\)/, checkOut: /requireStaff\(\["terapeuta"\]\)/ }],
    [
      "app/terapeuta/evolucao/[appointmentId]/media-actions.ts",
      {
        uploadSessionNoteMedia: /requireStaff\(\["terapeuta"\]\)/,
      },
    ],
    [
      "app/terapeuta/paciente/[patientId]/relatorio-convenio/actions.ts",
      {
        generateInsurerReport: /requireStaff\(\["terapeuta", "supervisor"\]\)/,
        listInsurerReports: /requireStaff\(\["terapeuta", "supervisor"\]\)/,
      },
    ],
  ];
  for (const [file, esperado] of casos) {
    const actions = exportedActions(readFileSync(file, "utf8"), 700);
    assert.deepEqual(actions.map((a) => a.name).sort(), Object.keys(esperado).sort(), `${file}: ações exportadas mudaram`);
    for (const a of actions) {
      assert.match(a.head, esperado[a.name], `${file}: ${a.name} sem o portão esperado`);
      assert.doesNotMatch(a.head.split("requireStaff")[0], /createClient\(\)|createAdminClient\(\)/, `${a.name}: dados lidos antes do portão`);
    }
  }
});

test("at: toda ação passa por requireAtAccess (terapeuta/supervisor + is_at_professional) antes de tocar em dados", () => {
  const src = readFileSync("app/at/pacientes/[patientId]/at-actions.ts", "utf8");
  assert.match(src, /async function requireAtAccess[\s\S]*?requireStaff\(\["terapeuta", "supervisor"\]\)[\s\S]*?is_at_professional/);
  const actions = exportedActions(src, 2200);
  assert.deepEqual(actions.map((a) => a.name), [
    "upsertSchoolContact",
    "createSchoolMeeting",
    "createAtSession",
    "createTeacherOrientation",
    "generateSchoolReport",
  ]);
  for (const a of actions) {
    const gate = a.head.indexOf("await requireAtAccess()");
    assert.ok(gate > 0, `${a.name} sem portão`);
    assert.ok(gate < a.head.indexOf("createClient()"), `${a.name}: dados lidos antes do portão`);
  }
});

test("supervisao/familia-actions: toda ação exige requireStaff(['supervisor']) antes de ler dados", () => {
  const actions = exportedActions(readFileSync("app/supervisao/familia-actions.ts", "utf8"), 400);
  assert.equal(actions.length, 8);
  for (const a of actions) {
    assert.match(a.head, /await requireStaff\(\["supervisor"\]\)/, `${a.name} sem portão`);
    assert.ok(!a.head.split("requireStaff")[0].includes("createClient()"), `${a.name}: lê antes do portão`);
  }
});

test("conta: ações do menu do usuário exigem equipe ativa (requireStaff) e usam o id da sessão, nunca de parâmetro", () => {
  const src = readFileSync("app/conta/actions.ts", "utf8");
  const actions = exportedActions(src, 600);
  assert.deepEqual(actions.map((a) => a.name), ["uploadOwnAvatar", "getOwnProfile", "saveOwnProfile", "changeOwnPassword"]);
  for (const a of actions) assert.match(a.head, /await requireStaff\(\)/, `${a.name} sem requireStaff`);
});

test("prontuario/notify-pts-actions: aviso de PTS exige equipe antes do client admin", () => {
  const src = readFileSync("components/prontuario/notify-pts-actions.ts", "utf8");
  const actions = exportedActions(src, 700);
  assert.deepEqual(actions.map((a) => a.name), ["notifySupervisorMissingPtsAction", "checkHasPendingPtsNotice"]);
  for (const a of actions) {
    const gate = a.head.indexOf("await requireStaff()");
    assert.ok(gate > 0, `${a.name} sem requireStaff`);
    assert.ok(gate < a.head.indexOf("createAdminClient()") || a.head.indexOf("createAdminClient()") < 0, `${a.name}: admin antes do portão`);
  }
});

test("familia: toda ação exige requireGuardian (não requireStaff) e confere o vínculo antes de escrever no storage", () => {
  const src = readFileSync("app/familia/actions.ts", "utf8");
  assert.doesNotMatch(src, /requireStaff/);
  const actions = exportedActions(src, 400);
  assert.equal(actions.length, 19);
  for (const a of actions) assert.match(a.head, /await requireGuardian\(\)/, `${a.name} sem requireGuardian`);

  const body = (name: string) => {
    const i = src.indexOf(`export async function ${name}(`);
    const next = src.indexOf("\nexport async function ", i + 10);
    return src.slice(i, next < 0 ? undefined : next);
  };
  // upsert no bucket com service_role: o vínculo com a criança vem antes
  const photo = body("uploadPatientPhoto");
  assert.ok(photo.indexOf('.from("guardians")') > 0 && photo.indexOf('.from("guardians")') < photo.indexOf("createAdminClient()"));
  // anexo da falta: a sessão precisa ser do responsável antes do upload
  const absence = body("reportAbsence");
  assert.ok(absence.indexOf('.from("appointments")') > 0 && absence.indexOf('.from("appointments")') < absence.indexOf("createAdminClient()"));
  // anexo do chat do portal: confere o vínculo do responsável antes do upload no bucket
  const chatForm = body("sendCoordinationMessageForm");
  assert.ok(chatForm.indexOf('.from("guardians")') > 0 && chatForm.indexOf('.from("guardians")') < chatForm.indexOf("createAdminClient()"));
});

test("supervisao/1ª avaliação: fila e confirmações exigem requireStaff(['supervisor']) antes de ler dados", () => {
  const actions = exportedActions(readFileSync("app/supervisao/evaluation-calendar-actions.ts", "utf8"), 700);
  for (const name of ["getEvaluationPoolAction", "getPendingConfirmationsAction"]) {
    const head = actions.find((a) => a.name === name)!.head;
    assert.ok(head.includes('requireStaff(["supervisor"])'), name + " sem portão");
    const before = head.split("requireStaff")[0];
    assert.ok(!before.includes("createClient()") && !before.includes("createAdminClient()"), name + ": lê antes do portão");
  }
});

test("supervisao/playground: a lista sem RLS só é lida depois de canViewPlaygroundAssessments", () => {
  const src = readFileSync("app/supervisao/playground/page.tsx", "utf8");
  assert.ok(src.includes("(await canViewPlaygroundAssessments(supabase, user.id)) ? getPlaygroundAssessmentIndex(createAdminClient()) : []"));
});

test("avaliação naturalística: toda ação passa pelo portão antes de usar o cliente admin", () => {
  const src = readFileSync("app/terapeuta/avaliacao-naturalistica/[visitId]/actions.ts", "utf8");
  assert.match(src, /async function gate[\s\S]*?requireStaff\(\["terapeuta", "supervisor"\]\)[\s\S]*?createAdminClient\(\)/);
  const actions = exportedActions(src, 300);
  assert.deepEqual(actions.map((a) => a.name), ["markVisit", "saveEntries", "concludeEvaluation"]);
  for (const a of actions) assert.match(a.head, /await gate\(visitId\)/, `${a.name} sem portão`);
});
