# Nikov Tracker — Spacing & Border-Radius

## Tokens de raio (em `base.css`)

| Token | Valor | Uso |
| --- | --- | --- |
| `--radius-card` | `24px` | Cards principais: `.result-card`, `.battle-card`, `.no-data-card` |
| `--radius-ui` | `12px` | Inputs, dropdowns, toasts, elementos de UI intermediários |

## Radii hardcoded intencionais

| Valor | Contexto | Justificativa |
| --- | --- | --- |
| `99px` / `100px` | Pills, badges arredondados | Pill shape — valor alto garante círculo perfeito independente do tamanho |
| `8px` | Chips de ELO (`.chip`, `.chip-pos`, `.chip-neg`) | Cantos suaves mas retangulares — diferencia chips de pills |
| `6px` | `.toast-close`, elementos micro | Sub-UI — menor que `--radius-ui` por ser decorativo |
| `4px` | `.o-security-card` | **Industrial sharpness** — intencional para transmitir severidade |
| `0` | `.overlay-container` | OBS overlay sem raio — encaixa perfeitamente em crop retangular |

> Os valores hardcoded acima são **intencionais por semântica visual**, não debt. Não tokenize sem analisar o impacto de identidade do componente.

## Padrões de espaçamento (gap / padding)

Sem tokens de spacing — os valores seguem uma grade informal de 4pt:

| Escala | Valores comuns | Uso |
| --- | --- | --- |
| Micro (4pt) | `4px`, `6px` | Gaps internos de badge, icon spacing |
| Small (8pt) | `8px`, `10px`, `12px` | Gaps de chips, padding de pills |
| Base (16pt) | `14px`, `16px`, `20px` | Padding de seções, gap de layout |
| Medium (24pt) | `24px`, `28px`, `32px` | Padding de cards, margin entre blocos |
| Large (40pt+) | `36px`, `40px` | Padding de modais, login box |

> **Não existe token de spacing** — isso é um gap do DS atual (Phase 2, baixa prioridade). Os valores seguem convenção visual mas não são auditáveis automaticamente.

## Regras

- Cards: sempre `var(--radius-card)` — nunca hardcode `24px` em novos cards
- Inputs e UI elements: sempre `var(--radius-ui)` — nunca hardcode `12px`
- Elementos OBS: `border-radius: 0` é intencional — não "corrigir"
- Pills sempre `99px+` — não usar `50%` (causa elipse em elementos wide)
