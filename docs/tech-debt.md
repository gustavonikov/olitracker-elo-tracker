# Technical Debt

Registro de gaps identificados durante audits que estavam fora do escopo seguro da branch descobridora.
Cada item deve ser resolvido em sua própria branch ou agrupado com trabalho relacionado futuro.

> **Regra de entrada:** Um item entra aqui apenas se for pré-existente E fora do escopo da branch atual.
> Gaps introduzidos pela branch corrente são corrigidos antes do commit (Boy Scout — Via 1).
> Trabalho planejado com rastreamento ativo (roadmap, feature doc) não precisa de entrada aqui.

---

## Formato de Entrada

```md
### [AREA] Título curto do problema

- **Arquivo:** `caminho/para/arquivo.js` (linha aproximada)
- **Descrição:** O que está errado ou incompleto.
- **Impacto:** Alto / Médio / Baixo — e por quê.
- **Descoberto em:** branch `nome-da-branch` — data
```

---

## Itens

### [TEST] Cobertura do cenário positivo do visibilitychange listener

- **Arquivo:** `tests/frontend/overlay.test.js`
- **Descrição:** O teste atual do cenário positivo (streaming env → polls on wake) usa `console.log` spy como proxy de que `runRefreshLoop` foi chamado. Não valida diretamente que `fetch` foi disparado, porque listeners acumulados via `jest.resetModules()` + `require()` corrompem a contagem. A fix correta exige refatorar `overlay.js` para um `init()` explícito (não auto-executado no import), dando ao test setup controle do ciclo de vida do listener.
- **Impacto:** Baixo — o comportamento está correto e os dois casos negativos (web env, preview) estão assertados com precisão. O gap é de fidelidade do positive test, não de regressão.
- **Resolução:** Parte do refactor geral de `overlay.js` / `index.js` — funções grandes com regra de negócio misturada serão decompostas nos padrões de projeto. O `init()` explícito sai naturalmente dessa refatoração.
- **Descoberto em:** branch `feat/multi-theme-overlay` — 2026-04-18

### [TEST] Inline comments in pre-existing test suites (playerStatsService.test.js)

- **Arquivo:** `tests/services/playerStatsService.test.js` (linhas 1–328)
- **Descrição:** Suite dividers (`// SUITE N: ...`) e inline mock comments (`// GET active stats`) existiam antes da branch `feat/season-archive`. Os testes novos da feature foram entregues sem comentários (Boy Scout — Via 1). Os pré-existentes ficaram fora do escopo seguro de remoção pois exigiria revisar e renomear todos os test cases afetados.
- **Impacto:** Baixo — não afeta comportamento nem cobertura. Viola `automated-quality § TEST SELF-DOCUMENTATION`.
- **Resolução:** Remover todos os inline comments e garantir que test names sejam auto-descritivos. Fazer como cleanup autônomo ou na próxima refatoração do arquivo.
- **Descoberto em:** branch `feat/season-archive` — 2026-06-06

### [INFRA] archiveSeason timeout risk for large player pools

- **Arquivo:** `services/playerStatsService.js` — `archiveSeason()`
- **Descrição:** A função faz `N_dupCheck + N_scan + N_rename + 1_zrange + P_set` chamadas ao Upstash REST API sequencialmente (não usa pipeline). Para ~50 jogadores: ~103 chamadas × 50ms ≈ 5s — dentro do limite de 10s do Vercel Hobby. Para 100+ jogadores (~210 chamadas × 50ms ≈ 10.5s), há risco de timeout. A função hoje usa `for...of` sem pipeline/MULTI-EXEC.
- **Impacto:** Baixo no perfil atual (~15–30 jogadores rastreados). Médio se o pool escalar acima de 80 jogadores.
- **Resolução:** Refatorar para usar `/pipeline` do Upstash para batchear os RENAMEs e SETs em uma única requisição HTTP. Consultar `kvStore.js` para a API de pipeline existente.
- **Descoberto em:** branch `feat/season-archive` — 2026-06-06
