# Lambo — Canvas Lightning (Thunder Surge)

## Status

`[x]` Implementado — layouts `lambo-h` e `lambo-v` funcionais com canvas procedural de raios (Thunder Surge), rank Unreal eletrizado, divider elétrico e Smart Pause no OBS.

## Conceito

Tempestade de raios verde-neon, sem nuvens. O topo do overlay já é o céu.
Lambo é o **para-raios** da família: os chifres atraem descargas (Elettrico Cornata, Thunder Set).
No overlay, o **rank (UNREAL) faz o papel dos chifres** e atrai os raios principais.

Princípio: **os dados são o conteúdo principal.** Intensidade média — não pode prejudicar a leitura nem ficar sem graça.

## Paleta

| Uso | Hex |
| --- | --- |
| Glow (traço largo, translúcido) | `#4ade80` |
| Núcleo (traço fino, brilhante) | `#86efac` |
| Acento ocasional | `#d9f99d` |
| Base do fundo | `rgb(2 12 5)` (sólido, sem transparência) |

## Camadas de canvas

| Camada | Efeito | Detalhe |
| --- | --- | --- |
| **Raios ambientais** | Zigue-zague com ramificações bifurcadas | Subdivisão de ponto médio + deslocamento perpendicular. Traço de 0.9px (glow 2.2x). 55–80 frames de vida (~1–1.3s), flicker suave por oscilação senoidal, spawn a cada 550–1150ms. |
| **Raio principal** | Descarga grande com ramificações | Intervalo 4,5–8,5s, duração 16 frames, espessura 1.7px (glow 2.2x). Converge para o rank (badge UNREAL). |
| **Faíscas** | Partículas no ponto de impacto | Física de partículas radiais, decaem em 9–16 frames. |
| **Divider elétrico** | Arco elétrico procedural contínuo em canvas | Zigue-zague orgânico vertical/horizontal confinado à caixa delimitadora do divider (`roughness: 1.6`, glow 2px, núcleo 0.7px, regeneração a cada 180–300ms). |

## Origem dos raios

### Raios finos

- Nascem das **4 bordas com peso igual** (topo, esquerda, direita, baixo).
- Trajetória diagonal cruzando até 70% da largura ou 100% da altura, com ramificações (forks) em 65% dos raios.

### Raio principal

| Aspecto | Regra |
| --- | --- |
| **Origem** | Aleatória entre as 4 bordas. |
| **Sem repetição** | Nunca a mesma borda duas vezes seguidas. |
| **Destino** | Fixo: o rank (UNREAL). Justificativa: o rank é o "chifre" que atrai. |
| **Trajeto** | Zigue-zague com ramificações, passando por trás de ELO e nome. |
| **Impacto** | Faíscas no rank + flash curto + micro-vibração no container. |

## Regras de legibilidade

- Canvas em `z-index` abaixo do conteúdo; textos sempre por cima.
- Opacidade dos raios reduzida sobre ELO, nome e rank (exceto no impacto).
- Flash de fundo: 12% de opacidade, decaimento rápido (`#86efac`).
- Micro-vibração: apenas no container e no rank; nunca no ELO nem no nome.
- Limite simultâneo: 6 raios ambientais + 1 principal.
- Arco do divider fica restrito à faixa do divisor.
- `prefers-reduced-motion`: desliga flash, vibração e jitter; mantém apenas traços estáticos sem animação.

## UNREAL eletrizado

1. Jitter CRT sutil de 0.3px horizontal e 0.4–0.6px vertical em ciclo de 2.0s com 70% de repouso estático absoluto (`steps(2, start)`).
2. Mini-arcos de centelha saindo do badge Unreal (canvas pequeno sobre o rank).
3. Gradiente neon verde sólido (`#15803d` -> `#22c55e` -> `#4ade80` -> `#d9f99d`) com `background-clip: text`.

## Arquitetura proposta

### Elementos

```html
<!-- Inserido pelo renderLamboH / renderLamboV -->
<canvas class="lightning-canvas" aria-hidden="true"></canvas>
```

```css
.lambo-h .lightning-canvas,
.lambo-v .lightning-canvas {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
}
```

### Bolt object

```js
{
  points: Array<{ x: number, y: number }>, // caminho gerado por ponto médio
  branches: Array<Bolt>,                   // ramificações (só no principal)
  life: number,                            // frames restantes
  maxLife: number,
  width: number,                           // 1–2px (fino) / 2–3px (principal)
  main: boolean
}
```

### Geração do caminho

```text
buildBolt(from, to, roughness):
  points = [from, to]
  repetir 4-5 vezes:
    para cada segmento:
      inserir ponto médio deslocado perpendicularmente (± roughness)
    roughness *= 0.55
  retornar points

draw(bolt):
  passada 1: traço largo, #4ade80, shadowBlur 8, alpha * 0.35
  passada 2: traço fino, #86efac, alpha * flicker
```

## Integração

- `renderLamboH` e `renderLamboV` recebem `startLightningCanvas(container)`, análogo ao `startStormEmitter` do Gokudera e ao `startRainCanvas` planejado do Yamamoto.
- `stopLightningCanvas()` cancela o `requestAnimationFrame`.
- Respeitar o Smart Pause de ambiente do overlay (pausar loop quando oculto).
- Evitar `shadowBlur` quando houver carga alta (fallback para traço simples).

## Esforço estimado

- JS: ~200 linhas (bolts, spawn, impacto, faíscas, divider, start/stop).
- CSS: ~60 linhas (tema base lambo-h/v, jitter e pulso do rank, `.lightning-canvas`).
- HTML (JS render): +1 `<canvas>` por render function, +1 canvas pequeno no rank.

**Total: médio-alto — ~3–4h de trabalho focado.**

## Lore

Lightning Flame = **Solidificação / condução**. O rank atrai e absorve a descarga como os chifres do Lambo.
O caos fica no timing e na origem dos raios; o destino é sempre o mesmo, o que mantém a leitura estável.
