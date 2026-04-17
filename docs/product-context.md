# Nikov Tracker — Product Context

> Este documento é a referência canônica de **quem é o usuário** e **como isso deve se traduzir em decisões de UX/UI, copy e design**. Consulte-o antes de tomar decisões visuais ou de interação.

---

## 🎯 Público-Alvo

| Atributo | Definição |
| :--- | :--- |
| **Faixa etária** | 15 – 30 anos |
| **Perfil** | Gamers competitivos de Fortnite — jogadores que monitoram ELO, rank, e progressão |
| **Plataformas de referência** | Discord, Twitch, Steam, op.gg, tracker.gg |
| **Nível técnico** | Alto — digital natives, tolerância zero a interfaces lentas ou condescendentes |
| **Contexto de uso** | Pré-game (checar rank), pós-game (ver progresso do dia), durante stream (OBS overlay) |

---

## 🎨 Implicações de UX/UI

### ✅ O que funciona para esse público

| Princípio | Aplicação prática |
| :--- | :--- |
| **Dark mode obrigatório** | Nunca oferecer light mode por padrão — gamers esperam dark como base |
| **Densidade de informação** | Podem lidar com UIs densas — não sobre-simplificar; ELO, win rate, kills em uma linha é normal |
| **Velocidade > elegância** | Feedback rápido é prioridade; loading states devem ser curtos e energéticos |
| **Micro-animations sharp** | Transições rápidas (150–200ms), energéticas; evitar animações suaves/lentas que parecem "app de meditação" |
| **Competitive patterns nativos** | Badges de rank, leaderboards, barras de progresso, histórico de variação — são elementos familiares |
| **Terminologia gaming** | ELO, rank, ladder, net, kills, matches — usar sem explicação; não infantilizar o copy |
| **Cores vibrantes aceitáveis** | Violeta, roxo, neon highlights, gradientes elétricos — estão em-brand com o ecossistema gaming (Discord, Twitch) |
| **Sem hand-holding** | Interfaces complexas são OK; esse usuário lê tooltips, entende ícones sem label |

### ❌ Anti-padrões a evitar

| Anti-padrão | Por quê falha |
| :--- | :--- |
| **Cores pastéis / bubbly UI** | Associado a apps infantis; quebra a credibilidade competitiva |
| **Animações lentas (>300ms)** | Gamers percebem latência; animações pesadas parecem bug |
| **Empty states verbosos** | "Nenhum dado encontrado. Tente novamente mais tarde." — corte ao mínimo |
| **Copy condescendente** | Explicar o que é ELO para quem joga Overwatch é insultante |
| **Muita whitespace** | Esse público prefere densidade — whitespace excessivo parece "vazio" |
| **Light mode default** | Imediatamente estranha para quem usa discord/twitch o dia inteiro |

---

## 🖼️ Identidade Visual — Aesthetic Tone

**Minimalista + CLEAN com interações premium.**

A vibe do site é **limpeza e clareza primeiro** — espaço bem usado, sem elementos visuais desnecessários, paleta contida. As interações e animações entram como a camada que diferencia e impressiona, não como decoração base.

| Dimensão | Diretriz |
| :--- | :--- |
| **Layout** | Minimalista — cada elemento justifica sua presença; sem "efeito Christmas tree" |
| **Cores** | Paleta contida (ver CSS tokens); destaques pontuais e intencionais, não decorativos |
| **Tipografia** | Clean, legível, sem fontes ruidosas — a hierarquia comunica sem precisar de cor |
| **Interações** | Aqui entra a personalidade: micro-animations, shimmer, slide-ins, transitions precisas |
| **Densidade** | Informação densa onde faz sentido (card de stats), respiro onde o usuário precisa focar |

### Badge Hierarchy — Nikov Tracker Mapping

Seguindo o princípio global da skill `premium-ux-ui` (Identity → Status → Action):

| Tier | Badge(s) | Quando aparece |
| :--- | :--- | :--- |
| **Identity** | `GRINDER` | Sempre no item ME — identidade padrão do usuário autenticado |
| **Status** | `RANK 1`, `RANK 2`, `RANK 3`, `TOP 5`, `TOP 10`, `TOP 25` | Quando o usuário está no top 100 do leaderboard |

> *Exemplo: usuário autenticado no top 100 → `[GRINDER] [RANK 1]`. Se não estiver no top 100 → apenas `[GRINDER]`.*

> **Resumo:** *"Clean na base, vivo nas interações."* — O usuário não vê floreios visuais em repouso. Ele os descobre ao interagir.

> 🔍 **Pesquisa de inspiração (para o agente):** Quando precisar de referência visual ou validar uma tendência de UX/UI para este projeto, pesquisar:
>
> - **Behance** — "gamer website UI", "gaming dashboard design"
> - **Dribbble** — "gaming UX", "esports UI", "game tracker interface"
> - **Termos de pesquisa úteis:** "gaming UX/UI trends", "esports dashboard best practices", "gamer website design patterns"
> - ⚠️ **Filtro de recência obrigatório:** usar apenas referências do **ano atual ou ano anterior**. Design de gaming evolui rápido — referências antigas são anti-padrão.

---

> ⚠️ **O projeto já supera o mercado.** As referências abaixo representam o contexto do gênero — não o bar de qualidade. O padrão interno do Nikov Tracker (shimmer no login, animações de overlay, micro-animations nos cards, backgrounds animados, toasts, transições de close) é **propositalmente mais avançado** que os concorrentes. Ao tomar decisões visuais, mantenha ou supere esse padrão — nunca reduza a ele.

### 🏆 Referência primária — o próprio projeto

Ao avaliar qualquer decisão visual, a referência principal é o design já implementado no Nikov Tracker:

- **Login:** shimmer no título e no "Powered by", background com partículas animadas
- **Overlay:** animações de entrada/saída dos cards, live indicators, transições de estado
- **Cards:** micro-animations em badges, variações de ELO, estados de loading
- **Componentes:** toasts com slide + fade, X de fechar com micro-animation, dropdowns com transitions suaves

### 📌 Referências secundárias — contexto do gênero Fortnite tracker

Usadas para entender **o que o usuário já conhece**, não como modelo a copiar:

- **fortnitetracker.com / tracker.gg** — layout denso, rank colors, stat grids
- **Discord** — dark mode, roxo, badge system, densidade
- **Twitch** — gradientes, live indicators, purple branding
- **Steam** — dark panels, achievement UI, leaderboard layouts

---

## 📝 Notas de Copy

- **Tom:** direto, confiante, sem rodeios — como um companheiro de equipe, não um customer support
- **Labels curtos:** "Track" não "Search for player and view stats"
- **Erros:** informativos mas sem desculpas — "Player not found" não "Oops! We couldn't find that player 😢"
- **Números:** sempre visíveis — nunca esconder ELO ou rank atrás de um "ver mais"
