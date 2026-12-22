# Nikov Tracker — Motion & Animations

Inventário completo de `@keyframes` e padrões de transição do projeto.

## Easing padrão

| Nome | Valor | Uso |
| --- | --- | --- |
| **Spring** | `cubic-bezier(0.16, 1, 0.3, 1)` | Entradas de card, modais, toasts — overshooting suave |
| **Bounce** | `cubic-bezier(0.175, 0.885, 0.32, 1.275)` | Discord link hover, fav-btn — micro-interação com bounce |
| **Smooth** | `cubic-bezier(0.4, 0, 0.2, 1)` | Hover states, dropdowns — transição sem overshoot |
| **Snap** | `cubic-bezier(0.19, 1, 0.22, 1)` | Toast entrada — rápida e fluida |
| **Linear** | `linear` | Shine sweeps, animações de loop contínuo |

## Inventário de @keyframes

### `base.css`

| Nome | Duração padrão | Efeito | Uso |
| --- | --- | --- | --- |
| `fadeUp` | `0.4s` | `opacity: 0 + translateY(20px) → visible` | Cards e resultados ao carregar |
| `title-shine-sweep` | `12s infinite` | Gradiente branco-roxo em movimento horizontal | Título do login |

### `components.css`

| Nome | Duração padrão | Efeito | Uso |
| --- | --- | --- | --- |
| `spin` | — | Rotação 360° | Loading spinner |
| `text-pulse` | — | Opacidade pulsante | Texto de loading |
| `footer-shine-sweep` | — | Shine sweep horizontal | Footer brand text |
| `dropdownFade` | — | Fade + translateY | Dropdown open animation |
| `shimmer` | — | Shimmer horizontal (skeleton) | Skeleton loading state |

### `login.css`

| Nome | Duração padrão | Efeito | Uso |
| --- | --- | --- | --- |
| `fadeIn` | `0.6s` | `opacity: 0 + translateY(20px) → visible` | Container de login |
| `shake` | `0.4s` | Translate horizontal shake | Form error feedback |

### `modal.css`

| Nome | Duração padrão | Efeito | Uso |
| --- | --- | --- | --- |
| `modalFadeIn` | `0.3s` | `opacity: 0 → 1` | Overlay do modal |
| `modalScaleUp` | `0.4s` | `opacity + scale(0.95 → 1)` | Modal content entry |

### `overlay.css` (OBS context)

| Nome | Duração padrão | Efeito | Uso |
| --- | --- | --- | --- |
| `glow-pulse` | `6s infinite` | Box-shadow inner glow pulsing | Overlay container idle |
| `glow-pulse-web` | `6s infinite` | Variante com outer shadow | Web browser preview |
| `divider-scan` | `2.5s infinite` | Bright point scanning vertical | Divisor shimmer |
| `shine-sweep` | `8s infinite linear` | Background-position sweep | ELO principal metal shimmer |
| `rank-soft-pulse` | `3s infinite` | Text-shadow + brightness | Rank UNREAL badge |
| `fairy-pulse` | `2.6s infinite ease-in-out` | Opacity + subtle bulb scale | Winterfest divider fairy lights |
| `icicle-scan-v` | `2.8s infinite ease-in-out` | Vertical crystalline light sweep | Frostbite horizontal divider glint |
| `icicle-scan-h` | `2.8s infinite ease-in-out` | Horizontal crystalline light sweep | Frostbite vertical divider glint |
| `noel-scan-h` | `3.4s infinite ease-in-out` | Horizontal starlight shimmer sweep | Xmas Night vertical divider glint |
| `nativity-scan-v` | `4s infinite ease-in-out` | Vertical warm starlight shimmer sweep | Silent Night horizontal divider glint |
| `nativity-scan-h` | `4s infinite ease-in-out` | Horizontal warm starlight shimmer sweep | Silent Night vertical divider glint |
| `ryohei-glow-pulse-h` / `ryohei-glow-pulse-v` | `3s infinite ease-in-out` | Inset lemon-yellow edge glow | Ryohei container idle |
| `ryohei-heartbeat` | `0.56s ease-out` | Subtle double-scale pulse | Ryohei rank badge (beats 1 & 2) |
| `ryohei-sun-pulse` | `0.56s cubic-bezier(0.22, 1, 0.36, 1)` | Stronger scale + cream drop-shadow pulse | Ryohei rank badge + Maximum Cannon (every 3rd beat) |
| `ryohei-scan-v` / `ryohei-scan-h` | `1.8s infinite` | Bright white-yellow sunbeam sweep | Ryohei vertical / horizontal divider shimmer |
| `mukuro-glow-pulse-h` / `mukuro-glow-pulse-v` | `7.5s infinite ease-in-out` | Inset indigo calm edge glow | Mukuro container idle |
| `mukuro-red-glint` | `6s infinite ease-in-out` | Diagonal crimson glint sweep | Mukuro rank text |
| `mist-dissolve` | `3.6–4.5s infinite ease-in-out` | Staggered opacity fade (`0.95 → 0.04`) | Mukuro 7-segment divider |
| `hibari-glow-pulse-h` / `hibari-glow-pulse-v` | `6s infinite ease-in-out` | Inset magenta-purple edge glow | Hibari container idle |
| `hibari-echo` | `6s infinite ease-out` | Centered scale (`1 → 1.15`) + fade | Hibari `aria-hidden` UNREAL propagation echoes |
| `hibari-scan-v` / `hibari-scan-h` | `2.5s infinite ease-in-out` | Sharp magenta-white light sweep | Hibari vertical / horizontal divider scan |

### `results.css`

| Nome | Duração padrão | Efeito | Uso |
| --- | --- | --- | --- |
| `pulse-dot` | `2s ease-in-out` | Scale + opacity pulse | Refresh dot indicator |
| `cycler-fade-elo` | `8s infinite` | Fade out cycles | Info cycler — ELO slot |
| `cycler-fade-count` | `8s infinite` | Fade in cycles | Info cycler — count slot |

### `toast.css`

| Nome | Duração padrão | Efeito | Uso |
| --- | --- | --- | --- |
| `toastProgress` | Controlado por JS | `scaleX(1 → 0)` | Toast progress bar |

## Regras de Motion

- **Entradas de conteúdo**: sempre `fadeUp` — estabelece hierarquia visual e ritmo de carregamento
- **Micro-interações** (hover, click): `0.2–0.3s` com `cubic-bezier(0.4, 0, 0.2, 1)` — rápido, sem overshoot
- **Modais e overlays**: `spring` easing — `0.3–0.4s` — sente "peso" do conteúdo
- **Loops de idle** (glow, shimmer): sempre `infinite` com duração longa (`6–12s`) — imperceptível mas vivo
- **OBS overlay**: animações `infinite` são permitidas — o overlay fica ativo continuamente; evitar animações de entrada que dependem de `animation-fill-mode: forwards` sem teste no OBS WebBrowser Source
- **`animation: none !important`** no modo `.floating` do overlay — garante transparência sem glitch de frame initial
