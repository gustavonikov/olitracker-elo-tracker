# Feature: Comparison (Competitive Ranking)

The Comparison feature on the main **Site** allows users to rank and compare daily performance for up to 5 players simultaneously.

## 1. Visual Interface (Ranking & Charts)
- **Competitive Ranking (#1-#5):** Players are ordered based on their **Net ELO Change** for the day.
- **Top 3 Highlighting:** The Top 3 players receive specialized visual treatments:
    - **#1:** Gold Gradient & Shadow.
    - **#2:** Silver Gradient & Glow.
    - **#3:** Bronze Gradient.
- **Comparison Chart:** Renders a multi-dataset Chart.js line plot, showing each player's session-accurate rank progression throughout the day.

---

## 2. The Medal System (Awards)
Four unique medals are dynamically assigned to highlight specialized performance metrics:

- **🔥 Leader (ELO):** Awarded to the player with the highest total ELO gain of the day.
- **⚡ Grinder (Matches):** Awarded to the player with the most matches played today.
- **👑 Elite WR (Winrate):** Awarded to the player with the highest win rate (ratio of wins to total matches).
- **💀 Kills Lead (Avg Kills):** Awarded to the player with the highest average kills per match.

---

## 3. UI Interaction
- **Search Integration:** Players can be added to the comparison directly from the search dropdown.
- **Dynamic Inputs:** Users can add, clear, or remove up to 5 player names in the comparison view.
- **Direct Links:** Clicking a player card in the comparison ranking opens that player's full history in a new tab.

---
*Self-Audit: UI-First Documentation Standards (V6.1)*
