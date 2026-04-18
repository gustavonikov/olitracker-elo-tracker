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
