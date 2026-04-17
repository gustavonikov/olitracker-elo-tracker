# Overlay Multi-Theme System — Vongola (KHR) Edition

Sistema de temas nomeados por personagens de Katekyo Hitman Reborn, com layouts horizontal e vertical. Um único `overlay.html`, seleção via `?theme=` query param, zero mudança de backend.

**Referência:** [vongola-theme-bible.md](./vongola-theme-bible.md) — paletas, personalidades e prioridade de implementação de cada personagem/tema.

---

## Divisão em Fases

> **Fase 1:** Estrutura completa (limpeza + arquitetura + layouts + dashboard).
> **Fase 2:** Animações de mudança de valor (ELO/rank) — planejada separadamente para avaliar com calma quais animações mudar, quais preservar e evitar sobreposição de efeitos.

---

## Backward Compatibility de Links

> Usuários existentes **NÃO precisam gerar novo link.**
> O `?theme=` é opcional: se ausente, o sistema faz fallback para `hibari-h` (= comportamento atual do industrial). Somente quem quiser usar `hibari-v` precisará copiar o novo link do dashboard.

---

## FASE 1 — Estrutura

### 1.1 Remoção do Floating (Dead Code)

**[overlay.html]**

- Remover o bloco comentado da versão floating (linhas 28–33).
- Adicionar container `overlay-hibari-v` ao lado do `overlay-hibari-h`.

```html
<!-- Theme: hibari-h -->
<div class="overlay-version-wrapper" id="wrapper-hibari-h">
  <div id="overlay-hibari-h" class="overlay-container hibari-h hidden"></div>
</div>

<!-- Theme: hibari-v -->
<div class="overlay-version-wrapper" id="wrapper-hibari-v">
  <div id="overlay-hibari-v" class="overlay-container hibari-v hidden"></div>
</div>
```

> Os wrappers recebem IDs (`wrapper-hibari-h`, `wrapper-hibari-v`) para que o JS possa fazer `display:none` no wrapper inteiro do tema inativo — evitando o `margin-bottom: 100px` fantasma no OBS.

**[overlay.css]**

- Remover bloco `.overlay-container.floating` (linhas 316–325).

**[overlay.js]**

- Remover referências a `overlay-floating` e `containerFloat` (linhas 274, 377–385).

---

### 1.2 Arquitetura de Tema (`?theme=` param)

**[overlay.js]** — `ACTIVE_THEME` resolver (topo do arquivo, respeita NavigationService):

```js
const ACTIVE_THEME = (() => {
  const search = window.NavigationService
    ? window.NavigationService.getSearch()
    : window.location.search;
  const t = new URLSearchParams(search).get('theme') || 'hibari-h';
  const VALID_THEMES = ['hibari-h', 'hibari-v'];
  return VALID_THEMES.includes(t) ? t : 'hibari-h';
})();
```

**`getActiveContainer()` helper:**

```js
function getActiveContainer() {
  return document.getElementById(`overlay-${ACTIVE_THEME}`);
}
```

**No `DOMContentLoaded`, antes de `restoreLastValidState()`:**

```js
// Hide inactive theme wrappers: prevents phantom spacing in OBS
document.querySelectorAll('.overlay-version-wrapper').forEach(wrapper => {
  const container = wrapper.querySelector('.overlay-container');
  if (container && container.id !== `overlay-${ACTIVE_THEME}`) {
    wrapper.style.display = 'none';
  }
});
```

**Substituições hardcoded (3 ocorrências em overlay.js):**

- Linha 126: `document.getElementById('overlay-industrial')` → `getActiveContainer()`
- Linha 186: idem
- Linha 273: `const containerInd = document.getElementById('overlay-industrial')` → `const container = getActiveContainer()`

**Renderers por tema (extraídos de `updateOverlay`):**

```js
function renderHibariH(container, payload) {
  const { rankDisplay, rankClass, lastRankHtml, currentElo, gainHtml } = payload;
  container.innerHTML = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider"></div>
    <div class="overlay-section right">
      <div class="o-elo-main">${currentElo} ELO</div>
      ${gainHtml}
    </div>
  `;
}

function renderHibariV(container, payload) {
  const { rankDisplay, rankClass, lastRankHtml, currentElo, gainHtml } = payload;
  container.innerHTML = `
    <div class="overlay-section top">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider-h"></div>
    <div class="overlay-section bottom">
      <div class="o-elo-main">${currentElo} ELO</div>
      ${gainHtml}
    </div>
  `;
}
```

`updateOverlay` monta o `payload` e despacha:

```js
const container = getActiveContainer();
if (ACTIVE_THEME === 'hibari-v') {
  renderHibariV(container, payload);
} else {
  renderHibariH(container, payload);
}
```

---

### 1.3 Layout Vertical `hibari-v`

**[overlay.css]**

```css
/* hibari-v: empilhado verticalmente */
.overlay-container.hibari-v {
  flex-direction: column;
  min-width: 160px;
  max-width: 210px;
  min-height: fit-content;
}

.hibari-v .overlay-section {
  width: 100%;
  align-items: flex-start;
  padding: 10px 16px;
}

/* Divider horizontal (hibari-v) */
.o-divider-h {
  width: calc(100% - 32px);
  height: 1px;
  margin: 0 16px;
  background: linear-gradient(to right, transparent, rgba(255,255,255,0.25), transparent);
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
}

.o-divider-h::after {
  content: '';
  position: absolute;
  left: -40%;
  top: 0;
  width: 40%;
  height: 100%;
  background: linear-gradient(to right, transparent, rgba(255,255,255,0.85), transparent);
  animation: divider-scan-h 2.5s infinite ease-in-out;
}

@keyframes divider-scan-h {
  0%   { left: -40%; }
  100% { left: 140%; }
}
```

> `divider-scan-h` é um keyframe novo, sem conflito com `divider-scan` existente (que anima `top`).

---

### 1.4 Dashboard: Dropdown de Tema + Dimensões Dinâmicas

**[index.html]** — adicionar seletor de tema na `overlay-view` (acima dos links, ~linha 267):

```html
<div class="overlay-theme-row">
  <label for="theme-select" class="url-label">Overlay Theme</label>
  <select id="theme-select" onchange="updateOverlayView()">
    <option value="hibari-h">☁️ Hibari — Horizontal</option>
    <option value="hibari-v">☁️ Hibari — Vertical</option>
  </select>
</div>
```

**`updateOverlayView()` (linha 1066) — injetar `&theme=`:**

```js
const selectedTheme = document.getElementById('theme-select')?.value || 'hibari-h';
const baseUrl = `${window.location.origin}/overlay.html?id=${encodeURIComponent(overlayIdentifier)}&theme=${selectedTheme}`;
```

**Dimensões dinâmicas (linha 328 — texto "Setup:"):**

```js
const THEME_DIMENSIONS = { 'hibari-h': '250x70px', 'hibari-v': '180x120px' };
const tip = document.getElementById('overlay-status-tip');
if (tip) {
  const dims = THEME_DIMENSIONS[selectedTheme] || '250x70px';
  tip.innerHTML = `<strong class="tip-label">Setup:</strong> Add this URL as a Browser Source in OBS. Recommended: ${dims}.`;
}
```

---

### 1.5 Atualização dos Testes

**[overlay.test.js]** — `document.body.innerHTML` no `beforeEach` (linha 31–34):

```js
// ANTES
document.body.innerHTML = `
  <div id="overlay-industrial" class="hidden"></div>
  <div id="overlay-floating" class="hidden"></div>
`;

// DEPOIS
document.body.innerHTML = `
  <div id="wrapper-hibari-h" class="overlay-version-wrapper">
    <div id="overlay-hibari-h" class="overlay-container hibari-h hidden"></div>
  </div>
  <div id="wrapper-hibari-v" class="overlay-version-wrapper">
    <div id="overlay-hibari-v" class="overlay-container hibari-v hidden"></div>
  </div>
`;
```

> Sem essa atualização, todos os testes de `fetchOverlayData` (503, erros de lockdown) e `updateOverlay` falharão silenciosamente porque `getActiveContainer()` retornará `null`.

---

## FASE 2 — Animações de Mudança de Valor (Planejamento)

> A Fase 2 será planejada **após** a Fase 1 estar em produção, observando o comportamento real antes de decidir o que animar.

### Inventário de Animações Existentes (não tocar na Fase 1)

| Animação | Elemento | Duração | Natureza |
| --- | --- | --- | --- |
| `glow-pulse` | `.overlay-container` | 6s loop | Ambient |
| `divider-scan` | `.o-divider::after` | 2.5s loop | Ambient |
| `divider-scan-h` | `.o-divider-h::after` | 2.5s loop | Novo (hibari-v) |
| `rank-soft-pulse` | `.rank-unreal` | 3s loop | Ambient (só Unreal) |
| `shine-sweep` | `.o-elo-main` | 8s loop | Ambient |
| `fadeUp` | `.o-security-view` | 0.6s one-shot | Entrance |

### Perguntas a Avaliar na Fase 2

1. Quando ELO muda, quais elementos devem reagir? Só `.o-elo-main`? Também `.o-elo-daily`?
2. O container inteiro deve pulsar na atualização, ou conflita com `glow-pulse` existente?
3. Rank novo (ex: Platinum → Diamond) — animação diferente do ELO?
4. Conflito com `shine-sweep`: flash de cor precisa de `-webkit-text-fill-color: unset` temporariamente.
5. `rank-soft-pulse` já é contínuo no Unreal — adicionar outra animação pode tornar o elemento "inquieto".
6. Duração ideal do flash em streaming: testar 300ms–600ms.

---

## Mapa de Impactos

| Área | Impacto | Risco | Fase |
| --- | --- | --- | --- |
| Links existentes (sem `?theme=`) | Nenhum — fallback para `hibari-h` | Zero | 1 |
| `overlay-industrial` ID em overlay.js (3x) | Substituído por `getActiveContainer()` | Médio | 1 |
| Dead code `containerFloat` | Removido | Baixo | 1 |
| Wrappers no DOM (espaço fantasma OBS) | Fix com `display:none` no wrapper inativo | **Crítico** | 1 |
| `NavigationService` no IIFE | Usado corretamente | Zero | 1 |
| `glow-pulse` em container inativo | Pausado pelo browser com `display:none` | Zero | 1 |
| `shine-sweep` + flash de cor | Conflito `-webkit-text-fill-color` | Médio | 2 |
| `rank-soft-pulse` + nova animação | Sobreposição visual possível | Médio | 2 |
| Testes (`overlay.test.js`) | DOM do `beforeEach` desatualizado | **Crítico** | 1 |
| Dashboard — texto "250x70px" | Dinâmico por tema | Médio | 1 |
| Preview iframe dimensions | Precisar acomodar hibari-v (mais alto) | Médio | 1 |

---

## Verification Plan — Fase 1

### Automated Tests

```bash
npm test -- --testPathPattern=overlay
```

### Visual (Browser Local)

1. `overlay.html?id=...&token=...` sem `?theme=` → renderiza `hibari-h`
2. `?theme=hibari-h` → layout horizontal OK
3. `?theme=hibari-v` → layout vertical OK, divider-h com shimmer
4. `?theme=yamamoto` (inválido) → fallback para `hibari-h` sem erro no console
5. Dashboard dropdown → troca tema → link e iframe atualizam
6. Dashboard dropdown → troca tema → "Recommended: Xpx" atualiza
7. Simular 503 → mensagem aparece no container correto
8. DevTools → wrapper do tema inativo tem `display:none`

### Self-Audit

```text
/self-audit-delivery
```
