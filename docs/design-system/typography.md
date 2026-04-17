# Nikov Tracker — Typography

## Font Family

| Papel | Fonte | Fallback |
| --- | --- | --- |
| **Global** | `'Outfit'` | `sans-serif` |

Carregada via Google Fonts em `base.css`:

```css
@import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800;900;950&display=swap');
```

> Outfit foi escolhida por combinar design geométrico moderno com legibilidade em tamanhos pequenos (ideal para labels de 0.6–0.8rem) e impacto visual em pesos 800–950 (headlines de ELO).

## Pesos em uso

| Weight | Valor | Uso canônico |
| --- | --- | --- |
| Regular | `400` | Textos longos, parágrafos |
| Medium | `500` | Labels de formulário, descrições |
| SemiBold | `600` | Subtítulos, `.no-data-title` |
| Bold | `700` | Labels de breakdown, badges de rank |
| ExtraBold | `800` | Nomes de jogadores, stat values, headings |
| Black | `900` | `.o-rank-badge`, branding forte |
| Ultra | `950` | ELO principal (`.elo-change`), impacto máximo |

> **950 não é padrão da spec CSS** — Outfit suporta via font-face. Não use em elementos sem teste de fallback.

## Escala de tamanhos (referência)

| Uso | Tamanho | Classe/contexto |
| --- | --- | --- |
| Micro label | `0.58rem` | `.chip-rank` |
| Caption | `0.62rem` | `.battle-date-pill` |
| Label | `0.68–0.75rem` | `.refresh-badge`, `.breakdown-label` |
| Body small | `0.8rem` | `.result-rank`, `.search-tip` |
| Body | `0.85–0.95rem` | Textos gerais, `.toast-message` |
| Subheading | `1rem` | `.no-data-title` |
| Heading | `1.25–1.75rem` | `.battle-player-name`, `.result-player-name` |
| Hero | `2rem+` | `.elo-change` (principal stat), `clamp(2rem, 8vw, 2.5rem)` |
| Overlay rank | `23px` | `.o-rank-badge` (fixo para OBS) |
| Overlay ELO | `24px` | `.o-elo-main` (fixo para OBS) |

> **Overlay usa px fixo** (não rem) para evitar herança do `font-size` do browser no contexto do OBS WebBrowser Source.

## Regras

- Use `font-family: inherit` em inputs para herdar Outfit automaticamente
- Letras maiúsculas sempre via `text-transform: uppercase` + `letter-spacing: 0.08–0.12em` (nunca digitar em caps)
- `line-height: 1` em stats numéricos (evita espaço extra que quebra alinhamento de ELO)
- `-webkit-text-fill-color` + `background-clip: text` para gradiente em texto — só em Chrome/Safari; fallback de `color` deve ser mantido
