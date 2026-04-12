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

## 4. Data Resolution (Day Label Contract)
The compare function fetches each player independently via `/api/search/:username` and then identifies today's data bucket from the response.

**Smart Label Matching (V6.1):** The backend (`apiAdapter.js`) emits a "Smart Label" for date buckets:
- **Today's bucket** → always labeled `"Today"` (relative label).
- **Older buckets** → labeled with the full date (e.g., `"April 10"`), using the `long` month format.

The frontend resolves today's data with a dual-condition check:
```js
// Handles both Smart Labels and explicit long-date fallback
res.data.days.find(d => d.label === targetDay || d.label === 'Today')
```
This dual-check is the **critical resilience guard** that prevents the ranking from going to zero when the backend uses a Smart Label instead of the explicit date string.

---
*Self-Audit: UI-First Documentation Standards (V6.1)*
