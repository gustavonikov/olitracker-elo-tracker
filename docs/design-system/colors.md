# Nikov Tracker — Color Palette

Tokens centralizados em `base.css` (`:root`). Toda cor nova deve ser adicionada aqui antes de ser usada em componentes.

## Primitive Tokens

Camada base da paleta. Os tokens semânticos referenciam esses primitivos via `var()`. Nunca use primitivos diretamente em componentes — use sempre o token semântico correspondente.

| Token | Hex | HSL |
| --- | --- | --- |
| `--green-400` | `#4ade80` | `hsl(142, 96%, 59%)` |
| `--green-500` | `#22c55e` | `hsl(142, 71%, 45%)` |
| `--red-400` | `#f87171` | `hsl(0, 93%, 68%)` |
| `--red-500` | `#ef4444` | `hsl(0, 83%, 60%)` |
| `--blue-400` | `#60a5fa` | `hsl(213, 93%, 67%)` |
| `--purple-400` | `#a855f7` | `hsl(271, 91%, 65%)` |
| `--purple-500` | `#7c3aed` | `hsl(263, 70%, 46%)` |
| `--amber-400` | `#f59e0b` | `hsl(38, 92%, 50%)` |
| `--gold-400` | `#fbbf24` | `hsl(43, 96%, 56%)` |
| `--teal-400` | `#2dd4bf` | `hsl(174, 62%, 50%)` |
| `--cyan-400` | `#22d3ee` | `hsl(189, 84%, 53%)` |
| `--sky-400` | `#38bdf8` | `hsl(199, 92%, 59%)` |
| `--orange-400` | `#f97316` | `hsl(24, 94%, 53%)` |
| `--slate-500` | `#64748b` | `hsl(215, 16%, 47%)` |

## Tokens Oficiais (Semânticos)

| Token | Hex | HSL | WCAG vs `--bg` | Semantic / Usage |
| --- | --- | --- | --- | --- |
| `--bg` | `#0b0c10` | — | — structural | Page background |
| `--surface` | `rgba(13,15,20,0.82)` | — | — structural | Card / container surface |
| `--surface2` | `rgba(26,29,40,0.9)` | — | — structural | Elevated surface (modals, dropdowns) |
| `--border` | `rgba(124,58,237,0.2)` | — | — structural | Default border, subtle dividers |
| `--accent` | `var(--purple-500)` | `hsl(263°, 70%, 46%)` | 3.43:1 ⚠️ AA large¹ | Primary brand — buttons, focus rings |
| `--accent2` | `var(--purple-400)` | `hsl(271°, 91%, 65%)` | 4.94:1 ✅ AA | Secondary brand — info alerts, highlights |
| `--gain` | `var(--green-500)` | `hsl(142, 71%, 45%)` | 8.58:1 ✅ AAA | Positive ELO, gains, tips |
| `--gain-bright` | `var(--green-400)` | `hsl(142, 96%, 59%)` | 11.22:1 ✅ AAA | Brighter gain variant — season chips/badges on dark surfaces |
| `--loss` | `var(--red-500)` | `hsl(0, 83%, 60%)` | 5.20:1 ✅ AA | Negative ELO, losses, errors |
| `--loss-soft` | `var(--red-400)` | `hsl(0, 93%, 68%)` | 7.07:1 ✅ AA | Softer loss variant — season view trend labels |
| `--warning` | `var(--amber-400)` | `hsl(38, 92%, 50%)` | 9.10:1 ✅ AAA | Policy warnings, cautionary badges |
| `--cyan` | `var(--cyan-400)` | `hsl(189, 84%, 53%)` | 10.82:1 ✅ AAA | Electric Cyan — complementary accent, open semantic |
| `--teal` | `var(--teal-400)` | `hsl(174, 62%, 50%)` | 10.50:1 ✅ AAA | Teal — chip-rank badge background; dark text required (WCAG AA) |
| `--blue` | `var(--blue-400)` | `hsl(213, 93%, 67%)` | 7.69:1 ✅ AA | Electric Blue — win rate badge, champion stats |
| `--star` | `var(--gold-400)` | `hsl(43, 96%, 56%)` | 11.71:1 ✅ AAA | Fav-btn active state, dropdown RANK 1 badge |
| `--text` | `#e2e8f0` | — | 15.86:1 ✅ AAA | Primary body text |
| `--muted` | `#94a3b8` | — | 7.62:1 ✅ AA | Secondary / label text |

> ¹ `--accent` como texto direto não atinge AA small (3.43:1 < 4.5:1). Padrão correto: texto branco sobre `--accent` como fundo de botão = **5.70:1 ✅ AA**.

## Third-party Brand Tokens

| Token | Hex | WCAG vs `--bg` | Semantic |
| --- | --- | --- | --- |
| `--brand-discord` | `#5865f2` | 4.25:1 ⚠️ AA large | Discord brand color — `.discord-link` in footer/login. Isolated from palette to prevent hue pollution. |

## Metal Palette (Leaderboard Ranks)

Primitivos específicos para o sistema de medalhas do leaderboard (`uiController.js`). Não usar em outros contextos.

| Token | Hex | Metal |
| --- | --- | --- |
| `--metal-gold-1` | `#fde68a` | Gold — highlight stop |
| `--metal-gold-2` | `#d4af37` | Gold — mid stop / bar color |
| `--metal-gold-3` | `#b45309` | Gold — shadow stop |
| `--metal-silver-1` | `#f8fafc` | Silver — highlight stop |
| `--metal-silver-2` | `#cbd5e1` | Silver — mid stop / bar color |
| `--metal-silver-3` | `#64748b` | Silver — shadow stop |
| `--metal-bronze-1` | `#fed7aa` | Bronze — highlight stop |
| `--metal-bronze-2` | `#a8763e` | Bronze — mid stop / bar color |
| `--metal-bronze-3` | `#7c2d12` | Bronze — shadow stop |

## Extended Palette (hardcoded — intentional)

Valores hardcoded que **devem permanecer assim** — são variantes de opacidade de tokens existentes usadas em `rgba()`. CSS variables não funcionam dentro de `rgba()` sem o padrão de channel variables (`--color-r`, `--color-g`, `--color-b`), que adicionaria complexidade desnecessária.

| rgba() | Equivalente | Context |
| --- | --- | --- |
| `rgba(74, 222, 128, 0.08)` | `--gain-bright` com opacity | `.month-avg` background |
| `rgba(74, 222, 128, 0.12)` | `--gain-bright` com opacity | `.month-perf.perf-up` background |
| `rgba(248, 113, 113, 0.1)` | `--loss-soft` com opacity | `.month-perf.perf-down` background |
| `rgba(96, 165, 250, 0.1)` | `--blue` com opacity | `.month-winrate` background |
| `rgba(139, 92, 246, 0.15)` | `--accent2` com opacity | `.month-total` background |

## Regras de Extensão de Paleta

1. Antes de usar uma cor nova, verifique se algum token existente serve com ajuste de opacidade.
2. Se nenhum token serve, discuta e documente aqui antes de adicionar ao CSS.
3. Variantes de brilho/saturação de um token existente: use hardcoded com comentário explicando a intenção. Não crie token para cada variante.
4. Toda cor nova deve passar pelo teste HSL: *"A distância angular desta cor (hue) cria harmonia ou conflito com os tokens existentes?"*

## DS State & Roadmap (Apr 2026)

### O que está certo

- Cobertura funcional completa: Brand, Gain, Loss, Warning, Info, Neutral
- Harmonia angular validada: todos os tokens têm espaço HSL suficiente (mínimo 35° de distância)
- Dark-mode first: correto para o contexto de gaming 2024+
- Temperatura balanceada: Quente (Red/Amber) e Frio (Green→Purple)
- Semântica não-sobreposta: cada cor tem papel único

### Gaps conhecidos

| Gap | Impacto | Prioridade |
| --- | --- | --- |
| ~~Sem camada de primitivos (`green-400`, `blue-400`) — tokens semânticos referenciam hex diretamente~~ | ~~Dificulta refactor de paleta global~~ | ✅ **DONE** (Phase 1) |
| ~~Inline styles no renderer (`style="color: #4ade80"`) — quebra disciplina de token~~ | ~~Manutenibilidade~~ | ✅ **DONE** (Phase 1) |
| ~~Conflitos de Acessibilidade em Badges (`season.css`, fundo Teal vs texto Branco)~~ | ~~Legibilidade visual e aderência WCAG AA~~ | ✅ **DONE** (Phase 1) |
| ~~Hex residual de paleta em CSS/JS (`#4ade80`, `#f87171`, `#ef4444`, `#5865f2`, `#fbbf24` etc.)~~ | ~~Portabilidade da paleta~~ | ✅ **DONE** (Phase 2) |
| ~~Sem token `--star`, `--brand-discord` — cores de fav e Discord hardcoded~~ | ~~Manutenibilidade~~ | ✅ **DONE** (Phase 2) |
| ~~`--card-bg` alias órfão sem consumers~~ | ~~Dead token no `:root`~~ | ✅ **DONE** (Phase 2) |
| ~~Sem documentação de Toast, Typography, Spacing, Motion~~ | ~~Developer Experience~~ | ✅ **DONE** (Phase 2) |
| ~~Paleta de rank (sky-400, orange-400, metal) sem primitivos no DS~~ | ~~Cores de leaderboard/badges na camada primitiva~~ | ✅ **DONE** (Phase 2) |
| ~~Sem contraste WCAG documentado por token~~ | ~~Acessibilidade não garantida~~ | ✅ **DONE** (Phase 3) |
| `rgba()` hardcoded para fundos | Consistência | 🚫 **Won't Fix** — By Design (ver Extended Palette) |

> Phase 2 tokenizou 100% dos hex de paleta expostos em CSS e JS, adicionou documentação completa do sistema (Toast, Typography, Spacing, Motion) e amarrou todas as cores de leaderboard/rank na camada primitiva. Phase 3 adicionou WCAG contrast ratios calculados por token semântico.

### Phase 3 Backlog

Itens identificados sem caso de uso concreto — retornar quando houver demanda real.

| Item | Impacto | Gatilho recomendado |
| --- | --- | --- |
| Variantes de estado (`--gain-disabled`, `--gain-hover`) | UX de interação incompleta | Ao criar o primeiro componente interativo com estado visual explícito |
| Camada de tokens de componente (component-level tokens) | Escalabilidade | Ao ter 3+ componentes com overrides repetitivos do mesmo token semântico |

## Semantic Color Utility Classes

Classes utilitárias definidas em `season.css`. Usam `!important` para sobrescrever especificidade de outros seletores de componente. Usar apenas quando o token semântico não pode ser aplicado via classe de componente existente.

| Class | Token | Context |
| --- | --- | --- |
| `.gain-bright` | `var(--gain-bright)` | ELO gains, season header stats (Daily Avg, Peak ELO) |
| `.text-blue` | `var(--blue)` | Win rate metrics — season header (Avg Win %, Peak Win %) |
