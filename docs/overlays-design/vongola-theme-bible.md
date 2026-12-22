# Vongola Theme Bible — Overlay Design System

Mapeamento canônico de personagens de **Katekyo Hitman Reborn** para temas de overlay.
Cada personagem define uma paleta de cores, personalidade visual e estilo de layout.

> **Convenção de nomenclatura:** `<personagem>-h` (horizontal) / `<personagem>-v` (vertical)
> **Implementado:** hibari-h ✅ | hibari-v ✅ | yamamoto-h ✅ | yamamoto-v ✅ | gokudera-h ✅ | gokudera-v ✅ | tsuna-h ✅ | tsuna-v ✅ | lambo-h ✅ | lambo-v ✅ | ryohei-h ✅ | ryohei-v ✅ | mukuro-h ✅ | mukuro-v ✅

---

## 1. Vongola Guardians (Prioridade Máxima)

Cada guardião tem sua chama exclusiva e personalidade distinta — são a espinha dorsal do sistema.

---

### Hibari ☁️ — Cloud Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Cloud (Nuvem) |
| **Atributo** | Propagação (Multiplicação/Expansão) |
| **Cor primária** | Magenta-Roxo (Cloud Flame canônico) |
| **Hex atual (impl.)** | `#b942ca` (base) · `#d897e2` (glow) |
| **Hex canônico** | `#b942ca` (Cloud Flame oficial — magenta-roxo) · `#d897e2` (glow) |
| **Personalidade** | Solitário, agressivo, disciplinado, não tolera fraqueza. Chairman do Disciplinary Committee de Namimori. "Irei mordê-lo até a morte." Lone wolf ISTP. |
| **Vibe do overlay** | Dark, minimal, cantos quase retos (`2px`), sem bordas externas, nuvens etéreas em propagação e autoridade silenciosa. |
| **CSS core** | `background: linear-gradient(rgb(10,10,16) → rgb(19,14,27))` · `border: none` · `border-radius: 2px` · glow-pulse magenta `6s` · divider `1px` afiado (`hibari-scan-v`/`hibari-scan-h` `2.5s`) · ecos no UNREAL (`aria-hidden`) |
| **Diferencial** | Sem suavidade excessiva. Divisor reto e afiado servindo de poleiro para o Hibird. |
| **Elemento de chama** | Nuvens vetoriais Bezier em HiDPI (`12.2s` ciclo de propagação com `5.0s` de pico) + canário **Hibird** pousado no divisor (padrão) com nota musical periódica `♪`. |
| **Gap atual** | Resolvido — alias legado `hibari → classic` removido; tema nativo com propagação visual e paleta canônica implementados. |
| **Layouts** | hibari-h ✅ · hibari-v ✅ |
| **Status** | ✅ Implementado (fidelidade total) |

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
| **Hex** | `#ca8a04` (base) · `#facc15` (glow) · `#fef9c3` (core) |
| **Personalidade** | EXTREMAMENTE entusiasmado. "ATÉ O EXTREMO!". Boxeador, energia pura, zero filtro. |
| **Vibe do overlay** | Sol nascente amarelo-limão (zero laranja/dourado), raios suaves, vitalidade e energia pulsante. |
| **CSS core** | `background: linear-gradient(rgb(10,9,2) → rgb(24,21,5))` · `border: none` · glow-pulse `3s` · divisor raio de sol `1px` branco→amarelo com shimmer `1.8s` · heartbeat unificado `1.8s` + onda *Maximum Cannon* a cada 3 batimentos |
| **Diferencial** | Batimento vital contínuo (`.sun-beat`/`.sun-pulse`) sincronizado ao flash e anel solar *Maximum Cannon* sem conflitar com o laranja do Tsuna ou o dourado do Reborn. |
| **Layouts** | ryohei-h ✅ · ryohei-v ✅ |
| **Status** | ✅ Implementado |

---

### Mukuro 🌫️ — Mist Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Mist (Névoa) |
| **Atributo** | Construção (Ilusões Reais) |
| **Cor primária** | Índigo / Dark Indigo |
| **Hex** | `#4338ca` (base) · `#818cf8` (glow) · `#dc2626` (acento Six Paths) |
| **Personalidade** | Misterioso, manipulador, illusionista. "Kufufufu". Nunca é o que parece. |
| **Vibe do overlay** | Névoa orgânica procedural (ruído fBm), profundidade etérea, sheen interno sem `backdrop-filter`. |
| **CSS core** | `background: linear-gradient(rgb(8,6,20) → rgb(17,13,38))` · `border: none` · `backdrop-filter: none` · sheen `::before` · glow-pulse `7.5s` · divider em 7 segmentos `.mist-seg` (`mist-dissolve 4s`) · glitch `.illusion` apenas em rank/próximo rank |
| **Diferencial** | Ciclo de construção `6.8s`: Olho dos Seis Caminhos (`六`) sutil no divisor seguido das silhuetas de névoa de Mukuro & Chrome se dividindo `1 → 2` + pétalas de lótus `#c4b5fd` + coroa com gema `#dc2626`. |
| **Layouts** | mukuro-h ✅ · mukuro-v ✅ |
| **Status** | ✅ Implementado |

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
| `hibari` | Hibari Kyoya | Guardião (Cloud) | P0 | ✅ Implementado |
| `yamamoto` | Takeshi Yamamoto | Guardião (Rain) | P1 | ✅ Implementado |
| `gokudera` | Hayato Gokudera | Guardião (Storm) | P1 | ✅ Implementado |
| `tsuna` | Tsunayoshi Sawada | Guardião (Sky) | P1 | ✅ Implementado |
| `ryohei` | Ryohei Sasagawa | Guardião (Sun) | P2 | ✅ Implementado |
| `mukuro` | Mukuro Rokudo | Guardião (Mist) | P1 | ✅ Implementado |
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
| `hibari-glow-pulse-h` / `hibari-glow-pulse-v` | `.overlay-container.hibari-h` / `.hibari-v` | 6s loop | Inset magenta glow nas bordas | Sempre |
| `hibari-scan-v` | `.hibari-h .o-divider::after` | 2.5s loop | Scan vertical afiado da linha | Sempre |
| `hibari-scan-h` | `.hibari-v .o-divider-h::after` | 2.5s loop | Scan horizontal afiado da linha | Sempre |
| `hibari-echo` | `.o-rank-echo-1` / `.o-rank-echo-2` (`aria-hidden`) | 6s loop (delay `0s` / `0.22s`) | Ecos centralizados de propagação no UNREAL | Rank Unreal |
| Canvas `hibariCanvasController` | `.hibari-canvas` | 12.2s ciclo | Nuvens vetoriais Bezier em HiDPI (`5.0s` de pico) + Hibird pousado no divisor | Sempre |

> **Nota sobre Classic (`classic-h`/`classic-v`):** `glow-pulse`, `divider-scan`, `divider-scan-h`, `rank-soft-pulse`, `shine-sweep` e `is-elite-500` permanecem exclusivos dos layouts Classic após a remoção do alias legado de Hibari.

### Implementadas (Ryohei — Sun Flame)

| Animação | Elemento | Duração | Natureza | Trigger |
| --- | --- | --- | --- | --- |
| `ryohei-glow-pulse-h` / `ryohei-glow-pulse-v` | `.overlay-container.ryohei-h` / `.ryohei-v` | 3s loop | Inset amarelo-limão agitado | Sempre |
| `ryohei-scan-v` / `ryohei-scan-h` | `.ryohei-h .o-divider::after` / `.ryohei-v .o-divider-h::after` | 1.8s loop | Shimmer brilhante no raio de sol divisor | Sempre |
| `ryohei-heartbeat` | `.o-rank-badge.sun-beat` | 0.56s | Pulso cardíaco suave (batimentos 1 e 2) | Relógio `1.8s` |
| `ryohei-sun-pulse` | `.o-rank-badge.sun-pulse` | 0.56s | Pulso solar mais forte sincronizado ao *Maximum Cannon* | A cada 3º batimento (`5.4s`) |
| Canvas `ryoheiCanvasController` | `.ryohei-canvas` | contínuo | Sol nascente inferior + raios difusos + partículas + onda *Maximum Cannon* | Sempre |

### Implementadas (Mukuro — Mist Flame)

| Animação | Elemento | Duração | Natureza | Trigger |
| --- | --- | --- | --- | --- |
| `mukuro-glow-pulse-h` / `mukuro-glow-pulse-v` | `.overlay-container.mukuro-h` / `.mukuro-v` | 7.5s loop | Inset índigo calmo | Sempre |
| `mukuro-red-glint` | `.mukuro-h/.mukuro-v .o-rank-text` | 6s loop | Reflexo carmesim diagonal no rank | Sempre |
| `mist-dissolve` | `.mist-seg` (7 segmentos) | 3.6–4.5s loop | Segmentos da divisória dissolvendo na névoa | Sempre |
| `.illusion` (JS toggle) | `.o-rank-text` e `.o-next-rank` | 0.4s burst (`0.55–0.95s`) | Glitch cromático sutil (nunca no ELO) | Ciclo `6.8s` |
| Canvas `mukuroCanvasController` | `.mukuro-canvas` | 6.8s ciclo | Névoa procedural fBm + pétalas de lótus + Olho (`六`) + silhuetas Mukuro & Chrome (`1 → 2`) | Sempre |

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
