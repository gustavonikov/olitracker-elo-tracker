# Vongola Theme Bible — Overlay Design System

Mapeamento canônico de personagens de **Katekyo Hitman Reborn** para temas de overlay.
Cada personagem define uma paleta de cores, personalidade visual e estilo de layout.

> **Convenção de nomenclatura:** `<personagem>-h` (horizontal) / `<personagem>-v` (vertical)
> **Implementado:** hibari-h ✅ | hibari-v (Fase 1 pendente) 🔄

---

## 1. Vongola Guardians (Prioridade Máxima)

Cada guardião tem sua chama exclusiva e personalidade distinta — são a espinha dorsal do sistema.

---

### Hibari ☁️ — Cloud Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Cloud (Nuvem) |
| **Cor primária** | Roxo / Violeta |
| **Hex** | `#7c3aed` (base) · `#b87fff` (glow) |
| **Personalidade** | Solitário, agressivo, disciplinado, não tolera fraqueza. "Irei mordê-lo até a morte." |
| **Vibe do overlay** | Dark, minimal, bordas duras, zero ornamentação desnecessária |
| **CSS core** | `background: rgba(10,12,18,0.96)` · bordas roxas com baixa opacidade · noise texture · glow-pulse roxo |
| **Diferencial** | Sem suavidade. Tudo é preciso, cortante, frio. |
| **Layouts** | hibari-h ✅ (implementado) · hibari-v 🔄 (Fase 1) |
| **Status** | ✅ Overlay atual |

---

### Yamamoto 🌧️ — Rain Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Rain (Chuva) |
| **Cor primária** | Azul / Cobalto |
| **Hex** | `#2563eb` (base) · `#60a5fa` (glow) |
| **Personalidade** | Descontraído, gentil, leal. Estrela de baseball que virou espadachim sem perceber. |
| **Vibe do overlay** | Clean, fluido, elegante. Linhas suaves, sem agressividade. |
| **CSS core** | `background: rgba(8,15,30,0.95)` · bordas azuis suaves · divider com shimmer azul · sem noise pesada |
| **Diferencial** | O mais "legível" e amigável visualmente. Contraste alto sem agressão. |
| **Layouts** | yamamoto-h · yamamoto-v |
| **Status** | 🎯 Futuro — você! |

---

### Gokudera 🌪️ — Storm Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Storm (Tempestade) |
| **Cor primária** | Vermelho / Crimson |
| **Hex** | `#dc2626` (base) · `#f87171` (glow) |
| **Personalidade** | Intenso, explosivo, leal ao extremo, arrogante com os outros. Dinossauro de naipe. |
| **Vibe do overlay** | High contrast, angular, urgente. Vermelho que não descansa. |
| **CSS core** | `background: rgba(12,5,5,0.97)` · bordas crimson · glow-pulse vermelho · tipografia mais apertada |
| **Diferencial** | O mais "alarmante" visualmente — ideal para jogadores agressivos e playstyles de pressão. |
| **Layouts** | gokudera-h · gokudera-v |
| **Status** | 🎯 Futuro |

---

### Tsuna 🌅 — Sky Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Sky (Céu) |
| **Cor primária** | Laranja / Dourado |
| **Hex** | `#ea580c` (base) · `#fb923c` (glow) · `#fbbf24` (accent) |
| **Personalidade** | Hesitante que cresce em herói. Protege a todos. Emocional, determinado, magnético. |
| **Vibe do overlay** | Quente, heroico, glow central irradiante. Sentimento de "modo ativado". |
| **CSS core** | `background: rgba(12,8,2,0.96)` · bordas laranja · glow radial central · shine-sweep laranja/dourado |
| **Diferencial** | O mais "épico" emocionalmente. Para streamers que gostam de presença. |
| **Layouts** | tsuna-h · tsuna-v |
| **Status** | 🎯 Futuro |

---

### Ryohei ☀️ — Sun Flame

| Campo | Valor |
| --- | --- |
| **Chama** | Sun (Sol) |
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
| **Cor primária** | Verde / Lima Elétrico |
| **Hex** | `#16a34a` (base) · `#4ade80` (glow) · `#86efac` (bright) |
| **Personalidade** | Criança chorona que vira adulto badass. Caótico, imprevisível, engraçado. |
| **Vibe do overlay** | Elétrico, neon, dinâmico. Parece que vai picar. |
| **CSS core** | `background: rgba(2,12,5,0.96)` · bordas verde-neon · glow-pulse com pulsação mais rápida (3s) · scan mais ágil |
| **Diferencial** | O mais "arcade/neon" da família. Para streamers com energia caótica. |
| **Layouts** | lambo-h · lambo-v |
| **Status** | 🎯 Futuro |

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
| **CSS diferencial** | Azul mais frio e saturado (`#1d4ed8`) vs Yamamoto suave (`#2563eb`). Bordas mais duras. |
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
| `yamamoto` | Takeshi Yamamoto | Guardião (Rain) | P1 | 🎯 Futuro |
| `gokudera` | Hayato Gokudera | Guardião (Storm) | P1 | 🎯 Futuro |
| `tsuna` | Tsunayoshi Sawada | Guardião (Sky) | P1 | 🎯 Futuro |
| `ryohei` | Ryohei Sasagawa | Guardião (Sun) | P2 | 🎯 Futuro |
| `mukuro` | Mukuro Rokudo | Guardião (Mist) | P1 | 🎯 Futuro |
| `lambo` | Lambo | Guardião (Lightning) | P2 | 🎯 Futuro |
| `reborn` | Reborn | Arcobaleno (Sun/Gold) | P1 | 🎯 Futuro |
| `giotto` | Vongola Primo | Boss (Sky/Prestige) | P2 | 🎯 Futuro |
| `colonnello` | Colonnello | Arcobaleno (Rain) | P3 | ⚠️ Variante |
| `fon` | Fon | Arcobaleno (Storm) | P3 | 🎯 Futuro |
| `verde` | Verde | Arcobaleno (Lightning) | P3 | 🎯 Futuro |
| `skull` | Skull | Arcobaleno (Cloud) | P3 | 🎯 Futuro |
| `mammon` | Viper/Mammon | Arcobaleno (Mist) | ❌ | Redundante (Mukuro) |

---

*Referência: `docs/overlays/implementation-plan.md` para a arquitetura técnica.*
