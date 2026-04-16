# Nikov Tracker — Color Palette

Tokens centralizados em `base.css` (`:root`). Toda cor nova deve ser adicionada aqui antes de ser usada em componentes.

## Tokens Oficiais

| Token | Hex | HSL | Semantic / Usage |
| --- | --- | --- | --- |
| `--bg` | `#0b0c10` | — | Page background |
| `--surface` | `rgba(13,15,20,0.82)` | — | Card / container surface |
| `--surface2` | `rgba(26,29,40,0.9)` | — | Elevated surface (modals, dropdowns) |
| `--border` | `rgba(124,58,237,0.2)` | — | Default border, subtle dividers |
| `--accent` | `#7c3aed` | `hsl(263°, 70%, 46%)` | Primary brand — buttons, focus rings |
| `--accent2` | `#a855f7` | `hsl(271°, 91%, 65%)` | Secondary brand — info alerts, highlights |
| `--gain` | `#22c55e` | `hsl(142°, 71%, 45%)` | Positive ELO, gains, tips |
| `--gain-bright` | `#4ade80` | `hsl(142°, 96%, 59%)` | Brighter gain variant — season chips/badges on dark surfaces |
| `--loss` | `#ef4444` | `hsl(0°, 83%, 60%)` | Negative ELO, losses, errors |
| `--loss-soft` | `#f87171` | `hsl(0°, 93%, 68%)` | Softer loss variant — season view trend labels |
| `--warning` | `#f59e0b` | `hsl(38°, 92%, 50%)` | Policy warnings, cautionary badges |
| `--cyan` | `#22d3ee` | `hsl(189°, 84%, 53%)` | Electric Cyan — complementary accent, open semantic, reserved for future use |
| `--teal` | `#2dd4bf` | `hsl(174°, 62%, 50%)` | Teal — reserved; too close to dominant greens for badge use, strong on dark |
| `--blue` | `#60a5fa` | `hsl(213°, 93%, 67%)` | Electric Blue — win rate badge, champion stats; 71° from green, analogous to brand purple |
| `--text` | `#e2e8f0` | — | Primary body text |
| `--muted` | `#94a3b8` | — | Secondary / label text |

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

### Gaps conhecidos (para a próxima fase do DS)

| Gap | Impacto | Prioridade |
| --- | --- | --- |
| Sem camada de primitivos (`green-400`, `blue-400`) — tokens semânticos referenciam hex diretamente | Dificulta refactor de paleta global | Alta |
| Inline styles no renderer (`style="color: #4ade80"`) — quebra disciplina de token | Manutenibilidade | Alta |
| Sem contraste WCAG documentado por token | Acessibilidade não garantida | Média |
| Conflitos de Acessibilidade em Badges (`season.css`, fundo Teal vs texto Branco) — faltam regras padronizadas de constraste (texto escuro para fundos claros vibrantes) | Legibilidade visual e aderência WCAG AA | Alta |
| `rgba()` hardcoded para fundos — deveria usar `color-mix()` ou channel vars | Consistência | Média |
| Sem variantes de estado (`--gain-disabled`, `--gain-hover`) | UX de interação incompleta | Média |
| Sem camada de tokens de componente — cada componente usa tokens semânticos diretamente | Escalabilidade | Baixa |

> A próxima fase do DS deve começar pelos dois gaps de Alta prioridade: primitivos e eliminação de inline styles.
