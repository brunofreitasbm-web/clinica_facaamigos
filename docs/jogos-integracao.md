# Integração com a plataforma de jogos (Clínica v1)

Especificação: `interativa/docs/integracao-contrato.md`. Aqui ficam só as particularidades desta Clínica.

## Rotas (servidor a servidor, sem sessão; prefixo `/api/jogos` público no middleware)
- `POST /api/jogos/lookup`: `{ cpfResponsavel, nascimento }` -> `{ candidatos: [{ id, iniciais, idade }] }`. 200 sempre que válido e autenticado (lista vazia se não achar); 400 corpo inválido; 401 assinatura; 429 acima de 30/min.
- `POST /api/jogos/registro`: corpo do contrato -> `{ ok, duplicado }`. 404 participante inexistente (ou de outra clínica); 400 fora de faixa; 429 acima de 300/min. Só acrescenta.

## Autenticação (difere da ponte do Playground)
- Cabeçalhos `x-fa-timestamp` (**milissegundos**) e `x-fa-signature` = hex de `HMAC-SHA256(segredo, "<timestamp>.<corpoBruto>")`, janela de 300 s.
- A ponte do Playground usa `x-fa-bridge-*` em **segundos**; por isso `lib/jogos/auth.ts` verifica o formato do contrato e reaproveita só `signBridgeBody`. `lib/playground/bridge-auth.ts` não foi alterado.
- Segredo: variável `JOGOS_BRIDGE_SECRET` na Clínica (na plataforma: `CLINICA_V1_SEGREDO`), separada de `PLAYGROUND_BRIDGE_SECRET`.

## Busca do participante
- Filtra `patients` da clínica pela data de nascimento e compara o CPF informado, sem máscara dos dois lados, com `guardians.cpf` (qualquer responsável do paciente) e com `patients.cpf` (adultos).
- Devolve só `id`, iniciais e idade. O CPF não é gravado nem logado.

## Dados
- Migration `20261203120000_game_activity_records.sql` (aplicar à mão, primeiro em teste). Tabela só de acréscimo, RLS espelhando `playground_series_read`, responsável não lê, auditoria por `fn_audit_log`.
- Tela: card "Jogos" na ficha (aparece quando há participações) e `/terapeuta/paciente/[id]/jogos`.
