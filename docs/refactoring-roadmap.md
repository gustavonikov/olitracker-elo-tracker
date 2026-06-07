# Refactoring Roadmap

Mapeamento de módulos que não atendem os padrões de projeto (SRP, DRY, Clean Code, Clean Architecture).
Cada item documenta a violação identificada, o padrão esperado e o plano de refactoring.

> **Prioridade:** Alto = bloqueia novas features ou gera bugs/manutenção cara. Médio = acumulação de débito. Baixo = legibilidade/testabilidade.

---

## Backend

### `controllers/playerController.js` — **Alto**

- **Tamanho:** ~18KB — fat controller
- **Violações:**
  - `stickyCache` (objeto em memória) declarado no módulo — cache pertence a um `CacheService` ou camada de infraestrutura, não ao controller
  - `getOverlayStats` combina: UUID guard, ownership guard, platform sync, throttle, hibernation, sticky cache read/write — 5+ responsabilidades em um método
  - Importa 7 serviços diferentes — indica que a orquestração de negócio está no controller em vez de nos serviços
- **Padrão esperado:** Controller delega. Nenhuma lógica de negócio aqui — apenas: (1) parse de request, (2) call a serviço, (3) format de response.
- **Plano:**
  - Extrair `StickyIntervalCache` para `utils/stickyCache.js` ou `services/intervalCacheService.js`
  - Extrair a lógica de ownership/UUID guard para um middleware dedicado (`middlewares/overlayGuard.js`)
  - `getOverlayStats` deve ter no máximo: validate → call `playerService.resolveForOverlay()` → respond

---

### `routes/adminRoutes.js` — **Alto**

- **Tamanho:** ~10.6KB — rotas com lógica de negócio inline
- **Violações:**
  - Handlers de rota contêm `try/catch` com lógica de redirect/response baseada em `source` (ex: `source === 'admin'`) — presentation logic em route
  - Calls diretas a múltiplos serviços (`leaderboardService`, `adminService`, `statsService`, `playerStatsService`, `apiResolver`) sem passar por controller
  - Imports de 8 módulos em um arquivo de rota — sinal de fat route
- **Padrão esperado:** Route define o endpoint e delega para `AdminController`. Nenhuma lógica de negócio ou redirect condicional em route handler.
- **Plano:**
  - Criar `controllers/adminController.js` e mover toda a lógica inline para lá
  - `adminRoutes.js` vira: `router.post('/track-player', requireAdminKey, adminController.trackPlayer)`

---

### `services/userService.js` — **Médio**

- **Tamanho:** ~15.8KB — serviço acumulando múltiplas responsabilidades
- **Suspeita:** Único serviço gerenciando registro, login, perfil, stats, player name change — responsabilidades de domínios distintos
- **Plano:** Análise detalhada antes de refatorar. Candidato a divisão em `authService.js` + `profileService.js` se confirmado.

---

### `services/statsService.js` — **Médio**

- **Tamanho:** ~15.1KB
- **Suspeita:** Mistura de lógicas de estatísticas globais, por player, e tracking de sessão
- **Plano:** Análise detalhada. Verificar se `playerStatsService.js` já é um split parcial e se a divisão está incompleta.

---

### `services/leaderboardService.js` — **Médio**

- **Tamanho:** ~11.6KB
- **Suspeita:** Leaderboard pode estar fazendo cache management + ranking calculation + data fetching — 3 responsabilidades
- **Plano:** Análise detalhada. Extrair cache policy para `utils/kvStore.js` se confirmado.

---

### `services/dataResolver/scraperParser.js` — **Baixo**

- **Tamanho:** ~11.9KB — parser pode ser legitimamente grande dependendo da complexidade do HTML
- **Suspeita:** Parsing + transformação + fallback logic misturados
- **Plano:** Verificar se já há separação com `scraperTransformer.js`. Se parsing e transformação estão no mesmo arquivo, extrair.

---

## Frontend (`public/js`)

### `overlay.js` — **Alto**

- **Tamanho:** ~27KB — arquivo monolítico com praticamente toda a lógica do overlay
- **Violações:**
  - Estado global mutável no escopo do módulo: `CURRENT_MIN_POLL`, `CURRENT_MAX_POLL`, `eloMemory`
  - Auto-execução no load do módulo (sem `init()` explícito) — impede controle de ciclo de vida e dificulta testes
  - Mistura de responsabilidades em um arquivo: polling, rendering, auth, layout resolution, visibility guard, error state, rate limiting
  - Listeners registrados no escopo global sem cleanup → acumula em ambientes de test (ver `tech-debt.md`)
- **Padrão esperado:** Seguir a estrutura modular já existente em `public/js/` (components/, controllers/, renderers/, services/)
- **Plano:**
  - Extrair `overlayPoller.js` → lógica de `runRefreshLoop`, polling intervals, min/max
  - Extrair `overlayRenderer.js` → lógica de render de layout (hibari-h, hibari-v), error state
  - Extrair `visibilityGuard.js` → listener de `visibilitychange`, env detection
  - `overlay.js` vira: entry point com `init()` explícito que inicializa os módulos acima
  - `eloMemory` → state local em `overlayPoller.js`
  - Resolve o gap de fidelidade do teste (ver `tech-debt.md`)

---

### `renderers/cardRenderer.js` — **Médio**

- **Tamanho:** ~17.5KB — renderer grande demais
- **Suspeita:** Renderiza múltiplos tipos de card/estado (loading, error, result, grouped) + lógica de chips de rank + tooltips — muitas responsabilidades
- **Plano:** Análise detalhada. Candidato a extração de `chipRenderer.js` e `tooltipRenderer.js` se confirmado.

---

### `controllers/uiController.js` — **Médio**

- **Tamanho:** ~17.5KB
- **Suspeita:** Controller de UI gerenciando estado global do dashboard, eventos de search, routing de tabs, e update de DOM — responsabilidades de camadas distintas
- **Plano:** Análise detalhada. Verificar o que pode ser delegado para os services e components já existentes.

---

## Ordem de Execução Sugerida

1. `overlay.js` → decomposição modular (alto impacto + resolve tech-debt de teste)
2. `playerController.js` → extração de `stickyCache` + `overlayGuard` middleware
3. `adminRoutes.js` → criação de `adminController.js`
4. Análise e split de `userService.js` / `statsService.js`
5. `cardRenderer.js` / `uiController.js` (dependem das análises detalhadas)

> Cada item acima é uma branch separada. Não fazer mais de um split por branch.

---

## Tests

### `tests/services/scraperTransformer.test.js` — **Baixo**

- **Violação:** Comentários inline dentro de blocos `test()` (linhas 282-284, 300, 320-321, 341-342, 380, 394-396, etc.) — violam a regra TEST SELF-DOCUMENTATION (comentário inline = test name muito vago).
- **Padrão esperado:** O nome do teste é a única documentação permitida. Extrair o contexto relevante para o nome do teste ou para uma função helper nomeada.
- **Plano:** Renomear os testes afetados para que o valor divergente (ex: `999` vs `477`) e a razão estejam no nome. Remover todos os comentários inline dos bodies.
