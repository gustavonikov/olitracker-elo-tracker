# Yamamoto — Canvas Rain Upgrade Plan

## Status

`[ ]` Não iniciado — CSS rain atual é funcional, canvas é melhoria de qualidade.

## Motivação

A chuva CSS atual tem 9 colunas independentes com stagger, splash e gotas de tamanho variado.
O gap crítico: **todas as colunas compartilham a mesma velocidade** (`animation: rain-drops 0.5s`),
o que elimina a percepção de profundidade — gotas "próximas" e "distantes" caem no mesmo ritmo.

## O que Canvas acrescenta

| Melhoria | CSS atual | Canvas |
| --- | --- | --- |
| **Profundidade** | ❌ velocidade única | ✅ gotas menores = mais lentas = mais distantes |
| **Aceleração** | ❌ linear | ✅ `vy += gravity` por frame |
| **Ângulo variável** | ❌ vertical fixo | ✅ deriva lateral suave (wind) |
| **Splash orgânico** | ✅ ripple CSS | ✅ partículas físicas no impacto |
| **Densidade dinâmica** | ❌ fixo | ✅ variável (ex: rafaga de chuva) |

## Arquitetura proposta

### Elemento

```html
<!-- Inserido pelo renderYamamotoH / renderYamamotoV -->
<canvas class="rain-canvas" aria-hidden="true"></canvas>
```

```css
.yamamoto-h .rain-canvas,
.yamamoto-v .rain-canvas {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
}
```

### Drop object

```js
{
  x: number,      // posição X atual
  y: number,      // posição Y atual
  vy: number,     // velocidade vertical (px/frame)
  vx: number,     // velocidade horizontal (leve deriva de vento)
  length: number, // comprimento da gota (px)
  opacity: number,// 0.2–0.5 (gotas distantes = menor opacidade)
  layer: number   // 0=fundo (lento/menor), 1=meio, 2=frente (rápido/maior)
}
```

### Loop

```text
initDrops(canvas):
  Cria 40-60 drops com distribuição por layer:
    layer 0: vy 1.5-2.5, length 4-7px,  opacity 0.15-0.25
    layer 1: vy 3.0-4.5, length 7-11px, opacity 0.28-0.38
    layer 2: vy 5.0-7.0, length 10-14px, opacity 0.38-0.50

frame(ctx, drops, canvas):
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  para cada drop:
    drop.y += drop.vy
    drop.x += drop.vx
    se drop.y > canvas.height:
      spawnSplash(ctx, drop.x, canvas.height)
      reset drop para y negativo (topo)
    desenha linha (drop.x, drop.y) → (drop.x - vx*ratio, drop.y - drop.length)
    cor: rgba(34, 211, 238, drop.opacity)

spawnSplash(ctx, x, y):
  3-4 partículas em arco (ângulo 120°-60° graus)
  cada partícula: velocidade 1-3px, decai em 8-12 frames
  cor: rgba(34, 211, 238, 0.35) decaindo pra 0
```

### Wind

```js
// Global wind state — varia suavemente com Math.sin
let windPhase = 0;
const BASE_WIND = 0.3; // px/frame de deriva horizontal base

frame():
  windPhase += 0.005;
  const wind = BASE_WIND + Math.sin(windPhase) * 0.2;
  drops.forEach(d => d.vx = wind * (d.layer + 1) * 0.15);
```

## Integração

- `renderYamamotoH` e `renderYamamotoV` recebem um `startRainCanvas(container)` análogo ao `startStormEmitter` do Gokudera
- `stopRainCanvas()` cancela o `requestAnimationFrame` loop
- CSS `::after` (rain atual) é **removido** — canvas substitui completamente
- CSS `rain-splash` spans também são **removidos** — splash passa a ser canvas

## Impacto em CSS

Remover de `overlay.css`:

```text
.overlay-container.yamamoto-h::after  (L653–728)
.overlay-container.yamamoto-v::after  (idêntico)
@keyframes rain-drops                 (L730–743)
.yamamoto-h .rain-splash              (L845–891)
.yamamoto-v .rain-splash              (idêntico)
@keyframes rain-splash-ripple         (L892+)
```

Manter: `glow-pulse-rain-*`, divider scan, rank/elo styles.

## Esforço estimado

- JS: ~130 linhas (drops, loop, wind, splash, start/stop)
- CSS: remoção de ~90 linhas, adição de ~8 linhas (`.rain-canvas`)
- HTML (JS render): +1 `<canvas>` por render function

**Total: médio — ~2h de trabalho focado.**

## Lore

Rain Flame = **Tranquilidade**. O canvas deve manter a chuva **steady e uniforme** —
sem rafagas bruscas. O wind deve ser suave (`Math.sin` de período longo: ~20-30s de ciclo).
A profundidade reforça serenidade, não caos.
