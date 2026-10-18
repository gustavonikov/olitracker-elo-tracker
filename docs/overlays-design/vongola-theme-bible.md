# Vongola Theme Bible — Overlay Design System

Mapeamento canônico de personagens de **Katekyo Hitman Reborn** para temas de overlay.
Cada personagem define uma paleta de cores, personalidade visual e estilo de layout.

> **Convenção de nomenclatura:** `<personagem>-h` (horizontal) / `<personagem>-v` (vertical)
> **Implementado:** hibari-h ✅ | hibari-v ✅ | yamamoto-h ✅ | yamamoto-v ✅ | gokudera-h ✅ | gokudera-v ✅ | tsuna-h ✅ | tsuna-v ✅ | lambo-h ✅ | lambo-v ✅

---

## 1. Vongola Guardians (Prioridade Máxima)

Cada guardião tem sua chama exclusiva e personalidade distinta — são a espinha dorsal do sistema.

---

### Hibari ☁️ — Cloud Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Cloud (Nuvem) |
| **Atributo** | Propagação (Multiplicação/Expansão) |
| **Cor primária** | Roxo / Violeta |
| **Hex atual (impl.)** | `#7c3aed` (base) · `#b87fff` (glow) |
| **Hex canônico** | `#b942ca` (Cloud Flame oficial — magenta-roxo) · `#d897e2` (glow) |
| **Personalidade** | Solitário, agressivo, disciplinado, não tolera fraqueza. Chairman do Disciplinary Committee de Namimori. "Irei mordê-lo até a morte." Lone wolf ISTP. |
| **Vibe do overlay** | Dark, minimal, bordas duras, zero ornamentação desnecessária. Autoridade imposta por força. |
| **CSS core** | `background: rgba(10,12,18,0.96)` · bordas roxas com baixa opacidade · noise texture · glow-pulse roxo |
| **Diferencial** | Sem suavidade. Tudo é preciso, cortante, frio. |
| **Elemento de chama** | Cloud Flame = "small rounds" (bolhas arredondadas que se propagam/multiplicam). Atributo: Propagação. Visual ideal: partículas nebulosas expandindo do centro — AUSENTE na implementação atual. |
| **Gap atual** | Implementação atual é "dark purple default" — acerta personalidade mas ignora o elemento visual da chama. Hex levemente azulado demais vs. canônico magenta. Sem representação de propagação/cloud. |
| **Layouts** | hibari-h ✅ · hibari-v ✅ |
| **Status** | ✅ Implementado (fidelidade parcial — refatoração futura necessária para Cloud Flame visual) |

---

### Yamamoto 🌧️ — Rain Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Rain (Chuva) |
| **Atributo** | Tranquilidade (Pacificar/Lavar) |
| **Cor primária** | Cyan Elétrico (Rain Flame canônico) |
| **Hex canônico** | `#0ea5e9` (sky-500 base) · `#22d3ee` (cyan-400 glow) · `#38bdf8` (sky-400 flame) · `#00ccff` (peak — cor da espada) |
| **Hex anterior (errado)** | ~~`#2563eb` (base) · `#60a5fa` (glow)~~ — era azul cobalto genérico, não o cyan da Rain Flame |
| **Personalidade** | Descontraído, gentil, leal. Estrela de baseball que virou espadachim sem perceber. |
| **Vibe do overlay** | Clean, fluido, elegante. Cyan elétrico luminoso. Linhas suaves, sem agressividade. |
| **CSS core** | `background: rgba(2,10,40,1)` · bordas cyan suaves · divider com shimmer cyan (0.55 h / 0.45 v) · rain drops `#22d3ee` · sem noise pesada |
| **Diferencial** | O mais "legível" e amigável visualmente. Contraste alto sem agressão. Cyan da espada Shigure Kintoki. |
| **Layouts** | yamamoto-h ✅ · yamamoto-v ✅ |
| **Status** | ✅ Overlay implementado — paleta atualizada para canon cyan |

---

### Gokudera 🌪️ — Storm Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Storm (Tempestade) |
| **Atributo** | Degeneração (Desintegração/Corrosão) |
| **Cor primária** | Vermelho / Crimson |
| **Hex** | `#dc2626` (base) · `#f87171` (glow) |
| **Personalidade** | Intenso, explosivo, leal ao extremo, arrogante com os outros. Dinossauro de naipe. |
| **Vibe do overlay** | High contrast, angular, urgente. Vermelho que não descansa. |
| **CSS core** | `background: linear-gradient(to right, rgb(8 0 0/97%) → rgb(20 2 2/97%))` · sem borda (isolamento de cor) · divider rachadura (clip-path 13 pontos, ponta no topo) · storm explosions (8 spans, soft-starburst 12 pontas, `filter: blur(1px)`, `mix-blend-mode: screen`) · `storm-flame-sweep` no rank Unreal |
| **Diferencial** | Sem glow periférico — fundo escuríssimo faz os elementos vermelhos (explosões, rachadura, rank) dominarem por contraste puro. |
| **Layouts** | gokudera-h ✅ · gokudera-v ✅ |
| **Status** | ✅ Implementado |

---

### Tsuna 🌅 — Sky Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Sky (Céu) |
| **Atributo** | Harmonia (Equilíbrio/Assimilação) |
| **Cor primária** | Laranja / Dourado |
| **Hex** | `#ea580c` (base) · `#fb923c` (glow) · `#fbbf24` (accent) |
| **Personalidade** | Hesitante que cresce em herói. Protege a todos. Emocional, determinado, magnético. |
| **Vibe do overlay** | Quente, heroico, glow central irradiante. Sentimento de "modo ativado". |
| **CSS core** | `background: rgba(12,8,2,0.96)` · bordas laranja · glow radial central · shine-sweep laranja/dourado |
| **Diferencial** | O mais "épico" emocionalmente. Para streamers que gostam de presença. Cortina de luz aurora boreal viva e chama de rank Unreal. |
| **Layouts** | tsuna-h ✅ · tsuna-v ✅ |
| **Status** | ✅ Implementado |

---

### Ryohei ☀️ — Sun Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Sun (Sol) |
| **Atributo** | Ativação (Estímulo/Cura) |
| **Cor primária** | Amarelo / Lima-Amarelo |
| **Hex** | `#ca8a04` (base) · `#facc15` (glow) |
| **Personalidade** | EXTREMAMENTE entusiasmado. "ATÉ O EXTREMO!". Boxeador, energia pura, zero filtro. |
| **Vibe do overlay** | Bold, vibrante, alto contraste com amarelo. Nada discreto. |
| **CSS core** | `background: rgba(10,10,2,0.96)` · bordas amarelas neon · glow-pulse amarelo forte · tipografia mais grossa |
| **Diferencial** | O mais difícil de fazer elegante — o desafio é não deixar "brega". Agressivo e bonito. |
| **Layouts** | ryohei-h · ryohei-v |
| **Status** | 🎯 Futuro |

---

### Mukuro 🌫️ — Mist Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Mist (Névoa) |
| **Atributo** | Construção (Ilusões Reais) |
| **Cor primária** | Índigo / Dark Indigo |
| **Hex** | `#4338ca` (base) · `#818cf8` (glow) |
| **Personalidade** | Misterioso, manipulador, illusionista. "Kufufufu". Nunca é o que parece. |
| **Vibe do overlay** | Glassmorphism, névoa, profundidade irreal. O mais etéreo e ilusório. |
| **CSS core** | `background: rgba(10,8,20,0.88)` · `backdrop-filter: blur(20px)` pesado · bordas index-azul · camadas de opacidade |
| **Diferencial** | O único que usaria glassmorphism real como conceito central. Alta profundidade visual. |
| **Layouts** | mukuro-h · mukuro-v |
| **Status** | 🎯 Futuro |

---

### Lambo ⚡ — Lightning Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Lightning (Raio) |
| **Atributo** | Solidificação (Endurecimento/Escudo) |
| **Cor primária** | Verde / Lima Elétrico |
| **Hex** | `#16a34a` (base) · `#4ade80` (glow) · `#86efac` (bright) |
| **Personalidade** | Criança chorona que vira adulto badass. Caótico, imprevisível, engraçado. |
| **Vibe do overlay** | Elétrico, neon, dinâmico. Parece que vai picar. |
| **CSS core** | `background: rgba(2,12,5,0.96)` · bordas verde-neon · glow-pulse com pulsação mais rápida (3s) · scan mais ágil |
| **Diferencial** | O mais "arcade/neon" da família. Para streamers com energia caótica. |
| **Layouts** | lambo-h ✅ · lambo-v ✅ |
| **Status** | ✅ Implementado (detalhes no canvas doc: [lambo-canvas-lightning.md](lambo-canvas-lightning.md)) |

---

## 2. Reborn — O Tutor

| Campo | Valor |
| --- | --- |
| **Grupo** | Arcobaleno (pacifier amarelo / Sun Flame) |
| **Cor primária** | Preto / Dourado |
| **Hex** | `#0a0a0a` (base) · `#d4a017` (gold accent) · `#fbbf24` (glow) |
| **Personalidade** | O hitman mais forte do mundo em corpo de bebê. Frio, sofisticado, impecável. Fedora + Leon. |
| **Vibe do overlay** | Dark elegance — o mais premium de todos. Preto profundo com detalhes dourados precisos. |
| **CSS core** | `background: rgba(5,5,5,0.98)` · bordas douradas ultra-finas · sem noise · tipografia mais fina e espaçada |
| **Diferencial vs Ryohei** | Ryohei = Sun flame amarelo/energia. Reborn = Sun flame gold/precisão. Completamente distintos. |
| **Layouts** | reborn-h · reborn-v |
| **Status** | 🎯 Futuro — candidato a tema "premium padrão" |

---

## 3. Vongola Primo — Giotto

| Campo | Valor |
| --- | --- |
| **Grupo** | Primeiro Boss da Vongola |
| **Chama** | Sky (mesma que Tsuna) |
| **Cor primária** | Preto + Dourado + Laranja âmbar |
| **Hex** | `#0a0805` (base) · `#b45309` (amber) · `#d97706` (gold) · `#f97316` (orange accent) |
| **Personalidade** | Fundador, calmo, carisma absoluto, senso de justiça. Mais maduro e regale que Tsuna. |
| **Vibe do overlay** | Prestige. Ornamentado, histórico, royal. Bordas douradas mais elaboradas. Sensação de legado. |
| **CSS core** | `background: rgba(10,8,3,0.97)` · bordas dourado-âmbar · pinstripe sutil · sem neon, tudo gold |
| **Diferencial vs Tsuna** | Tsuna = laranja dinâmico, heroico, energético. Giotto = âmbar/dourado, solene, majestoso. São distintos o suficiente. |
| **Layouts** | giotto-h · giotto-v |
| **Status** | 🎯 Futuro |

---

## 4. Arcobaleno — Seleção

Os Arcobaleno compartilham as mesmas chamas dos Guardiões, mas têm personalidades distintas.
Mapeamento indica se valem um tema próprio ou se são redundantes.

---

### Colonnello 🌊 — Rain (Arcobaleno)

| Campo | Valor |
| --- | --- |
| **Chama** | Rain (Chuva) — mesma chama que Yamamoto |
| **Personalidade** | Militar, competitivo, barulhento. Fuzil + falcão. COMSUBIN. |
| **Vibe vs Yamamoto** | Yamamoto = fluido/espadachim. Colonnello = tático/soldado. |
| **CSS diferencial** | Azul mais frio e saturado (`#1d4ed8`) vs Yamamoto (canon cyan `#0ea5e9`). Bordas mais duras. |
| **Veredito** | ⚠️ Estilo próximo do Yamamoto mas com personalidade suficientemente diferente. Implementar como variante: `colonnello-h` com bordas mais rígidas e azul mais intenso. |

---

### Fon 🥋 — Storm (Arcobaleno)

| Campo | Valor |
| --- | --- |
| **Chama** | Storm (Tempestade) — mesma chama que Gokudera |
| **Personalidade** | Mestre de artes marciais, calmo, disciplinado, preciso. Oposto de Gokudera. |
| **CSS diferencial** | Crimson mais escuro e frio (`#991b1b`) vs Gokudera explosivo (`#dc2626`). Layout mais "zen". |
| **Veredito** | ✅ Vale tema próprio. Gokudera = Storm caótico-explosivo. Fon = Storm disciplinado-silencioso. |

---

### Verde 🔬 — Lightning (Arcobaleno)

| Campo | Valor |
| --- | --- |
| **Chama** | Lightning (Raio) — mesma chama que Lambo |
| **Personalidade** | Cientista frio, calculista, analítico. Obsessão com invisibilidade/tecnologia. |
| **CSS diferencial** | Verde teal/menta fria (`#0d9488`) vs Lambo neon elétrico (`#4ade80`). |
| **Veredito** | ✅ Vale tema próprio — Verde = Lightning científico/frio vs Lambo = Lightning caótico/neon. |

---

### Skull 💀 — Cloud (Arcobaleno)

| Campo | Valor |
| --- | --- |
| **Chama** | Cloud (Nuvem) — mesma chama que Hibari |
| **Personalidade** | "Dead Moamoa". Biker dramático, tratado como saco de pancadas pelos outros. Roupa de couro. |
| **CSS diferencial** | Roxo mais saturado/punk (`#9333ea`) com toques de branco. Hibari = roxo frio/elegante. |
| **Veredito** | ✅ Vale tema próprio. Hibari = Cloud premium-minimalista. Skull = Cloud punk-dramático. |

---

### Viper / Mammon 💰 — Mist (Arcobaleno)

| Campo | Valor |
| --- | --- |
| **Chama** | Mist (Névoa) — mesma chama que Mukuro |
| **Personalidade** | Ganancioso, deceptivo, econômico. Usa ilusões pro dinheiro, não pro poder. |
| **Veredito** | ❌ Redundante com Mukuro visualmente. Mist ilusório versus Mist ganancioso é distinção de lore, não de CSS. Ignorar por ora. |

---

## Resumo Geral

| Tema | Personagem | Grupo | Prioridade | Status |
| --- | --- | --- | --- | --- |
| `hibari` | Hibari Kyoya | Guardião (Cloud) | P0 | ✅ Fase 1 |
| `yamamoto` | Takeshi Yamamoto | Guardião (Rain) | P1 | ✅ Implementado |
| `gokudera` | Hayato Gokudera | Guardião (Storm) | P1 | ✅ Implementado |
| `tsuna` | Tsunayoshi Sawada | Guardião (Sky) | P1 | ✅ Implementado |
| `ryohei` | Ryohei Sasagawa | Guardião (Sun) | P2 | 🎯 Futuro |
| `mukuro` | Mukuro Rokudo | Guardião (Mist) | P1 | 🎯 Futuro |
| `lambo` | Lambo | Guardião (Lightning) | P2 | ✅ Implementado |
| `reborn` | Reborn | Arcobaleno (Sun/Gold) | P1 | 🎯 Futuro |
| `giotto` | Vongola Primo | Boss (Sky/Prestige) | P2 | 🎯 Futuro |
| `colonnello` | Colonnello | Arcobaleno (Rain) | P3 | ⚠️ Variante |
| `fon` | Fon | Arcobaleno (Storm) | P3 | 🎯 Futuro |
| `verde` | Verde | Arcobaleno (Lightning) | P3 | 🎯 Futuro |
| `skull` | Skull | Arcobaleno (Cloud) | P3 | 🎯 Futuro |
| `mammon` | Viper/Mammon | Arcobaleno (Mist) | ❌ | Redundante (Mukuro) |

---

## 5. Ambient Animation System

Documenta as animações ambiente implementadas e o inventário de planejamento para novos temas.

### Implementadas (Hibari — Cloud Flame)

| Animação | Elemento | Duração | Natureza | Trigger |
| --- | --- | --- | --- | --- |
| `glow-pulse` | `.overlay-container` | 6s loop | Ambient — respiro do container | Sempre |
| `divider-scan` | `.o-divider::after` (hibari-h) | 2.5s loop | Scan horizontal da linha | Sempre |
| `divider-scan-h` | `.o-divider-h::after` (hibari-v) | 2.5s loop | Scan vertical da linha | Sempre |
| `rank-soft-pulse` | `.rank-unreal` | 6s loop | Pulse roxo suave — rank Unreal de Hibari | Sempre |
| `shine-sweep` | `.o-elo-main` | 12s loop | Metal shimmer no número de ELO | Sempre |
| `fadeUp` | `.o-security-view` | 0.6s one-shot | Entrance da tela de erro/bloqueio | On render |

> **Ritmo de camadas (2.5s → 6s → 12s):** divider (rápido, pequeno) → glow + Unreal pulse (médio) → ELO shimmer (lento, ambiente). Separação deliberada para evitar competição visual.
> **Especificidade elite (Hibari-only):** A classe `is-elite-500` no container ativa bordas gradient e o texto iridescente (`rank-elite-500`) **apenas em layouts Hibari**. Demais temas (Yamamoto, Simplified, futuros) usam a cor canônica do tema para todos os ranks. Tokens: `--elite-teal`, `--elite-violet`, `--elite-pink`, `--elite-amber` em `:root`.

### Implementadas (Yamamoto — Rain Flame)

| Animação | Elemento | Duração | Natureza | Trigger |
| --- | --- | --- | --- | --- |
| `rain-drops` | `.yamamoto-h .overlay-container`, `.yamamoto-v .overlay-container` | 0.50s loop | Chuva caindo contínua (background linear-gradient repeat) | Sempre |
| `divider-scan-rain` | `.o-divider::after` (yamamoto-h) | 3s loop | Scan horizontal da linha em azul/cyan | Sempre |
| `divider-scan-rain-h` | `.o-divider-h::after` (yamamoto-v) | 3s loop | Scan vertical da linha em azul/cyan | Sempre |
| `rank-badge-glow` | `.yamamoto-h .o-rank-badge`, `.yamamoto-v .o-rank-badge` | 4s loop | Pulse cyan no drop-shadow do rank | Sempre |
| `rain-wet-fall` | `.rank-unreal` | 3s loop | Gradiente vertical fluindo para baixo (efeito água) | Sempre |
| `rain-splash-ripple` | `.rain-splash span` | 0.50s loop | Ondulação/respingo de água na borda inferior | Sempre (delays mapeados) |

> **Coerência visual (Rain-Sync):** A animação `rain-drops` e `rain-splash-ripple` compartilham a mesma velocidade de ciclo de `0.50s` (~20% mais rápido que o original 0.62s). Os delays individuais de cada ripple (`animation-delay`) são calculados proporcionalmente com base na distância de queda vertical e na velocidade das colunas de chuva correspondentes.

### Implementadas (Gokudera — Storm Flame)

| Animação | Elemento | Duração | Natureza | Trigger |
| --- | --- | --- | --- | --- |
| `storm-ember-a` | `.storm-particles span:nth-child(odd)` | 6s loop | Flash instantâneo (0→3%) + dissipação lenta com expansão (3→22%) | Sempre (delays staggerados) |
| `storm-ember-b` | `.storm-particles span:nth-child(even)` | 6s loop | Idem, opacity/scale menores — explosão satélite | Sempre (delays staggerados) |
| `storm-flame-sweep` | `.rank-unreal` | 10s loop | Gradient sweep horizontal vermelho no texto do rank Unreal | Sempre |
| `divider-crack-shimmer` | `.gokudera-h .o-divider::after` | 2.2s loop | Faixa de luz percorrendo a rachadura vertical de cima a baixo | Sempre |
| `divider-crack-shimmer-v` | `.gokudera-v .o-divider-h::after` | 2.2s loop | Faixa de luz percorrendo a rachadura horizontal da esquerda à direita | Sempre |

**Emitters dinâmicos (JS — `overlay.js`):**

| Emitter | Target | Intervalo | Partículas/burst | Cor | Direção |
| --- | --- | --- | --- | --- | --- |
| `startStormEmitter` | `.rank-unreal` | 480ms | ~8 (10 zonas, skip 25%/5%) | branco (`rgba(255,255,255,0.82)`) | →direita ±35° |
| `startEloEmitter` | `.o-elo-main` | 650ms | ~5 (6 zonas, skip 20%) | branco (`rgba(255,255,255,0.65)`) | →direita ±35° |
| `soot particles` | background canvas | contínuo | 30 (ambient pool) | vermelho (`rgba(180,20,20, 0.0 - 0.18)`) | subida vertical + caos (ar/fumaça) |

> **Semântica de cor:** Partículas dinâmicas (emitters) = fragmentos de matéria desintegrada pela Storm Flame = branco brilhante. Spans estáticos (`.storm-particles`) = aura passiva da Storm Flame = branco (rgba(255,255,255,0.82–0.90)). A Storm Flame em si é expressa pelo crimson do texto UNREAL e pelo divider.
>
> **Decisão de isolamento de cor:** Container sem `box-shadow: inset` vermelho. Fundo escuríssimo sem glow periférico faz os elementos vermelhos (rank, rachadura) dominarem por contraste — qualquer glow de borda dilui o vermelho intencional.
>
> **Shape das explosões:** `clip-path: polygon()` 12 pontas com `inner_r = 76% × outer_r` — soft starburst (bumps curtos). `filter: blur(1px)` suaviza bordas. `mix-blend-mode: screen` para composição aditiva.
>
> **Hierarquia de tamanho:** Spans 33–36 (direita). Spans 3, 6, 8 reposicionados para base-esquerda para não competir com a área do emitter do UNREAL.
>
> **Divider rachadura:** Polígono orgânico de 26 pontos (H) / 22 pontos (V) com largura variável (4%–16%). Gradiente vertical: `rgb(28 2 3)` escuro nas bordas → branco no centro — estrutura idêntica à Storm Flame (exterior escuro, núcleo brilhante). Rachadura horizontal tem gradiente invertido: vermelho nas pontas, branco no centro (crack se abrindo, perdendo cor).

### Regras para Novos Temas

- Cada tema deve definir sua **duração de `glow-pulse`** e **cor do `scan`** baseados na personalidade do personagem.
- Personagens agitados (Gokudera, Lambo, Ryohei): pulsos mais rápidos (3–4s) e scans mais curtos (1.5–2s).
- Personagens calmos (Yamamoto, Fon, Mukuro): pulsos mais lentos (6–8s) e scans com duração padrão (3–4s).
- O `shine-sweep` do ELO e o `glow-pulse` do container **sempre devem ser pelo menos 2× mais lentos** que o divider scan — preservar a hierarquia de ritmo.

### Perguntas Abertas para Fase 2 (Animações Reativas)

1. Quando ELO muda, quais elementos devem reagir? Apenas `.o-elo-main`? Também `.o-elo-daily`?
2. O container inteiro deve pulsar na atualização, ou conflita com `glow-pulse` existente?
3. Rank novo (ex: Platinum → Diamond) — animação distinta do flash de ELO?
4. Conflito `shine-sweep` + flash de cor: flash precisa de `-webkit-text-fill-color: unset` temporário.
5. `rank-soft-pulse` já é contínuo no Unreal — nova animação pode tornar o elemento "inquieto".
6. Duração ideal do flash em streaming: testar 300ms–600ms.

---

*Referência de design: `overlay.css`, `overlay.js`. Para arquitetura técnica e polling, ver [`docs/features/overlay.md`](../features/overlay.md).*
