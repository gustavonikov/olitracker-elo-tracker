# Feature: Favorites & Search History

The Favorites and History features provide a personalized, localized Experience on the main **Site** to quickly access player data.

## 1. Favorites (★ Player Pinning)
- **Action:** Click the star icon on any player card or dropdown item to toggle a "Favorite" status.
- **Persistence:** Players are saved permanently in the browser's `localStorage` via the **`StorageService.js`**. 
- **Site Logic:** No player data (stars/pins) is stored on the server, ensuring 100% privacy and zero database costs.
- **Search Dropdown Integration:** The main site's search bar features a dedicated **"FAVORITES"** section highlighting pinned players with a gold star.

---

## 2. Search History (Recent Lookups)
- **Auto-History:** Successfully looked up player names are automatically added to the search history.
- **Expiration Rule:** Items are automatically removed from the history after **7 days** of inactivity.
- **Quota:** To maintain a clean UI, the history is limited to the **10 most recent** lookups.
- **One-Click Clearance:** A dedicated "Clear History" button in the search dropdown handles the bulk removal of all recent entries.

---

## 3. UI Controls
- **Toggle Icon:** A high-visibility star badge on the top right of player cards.
- **Drop-down Rows:** Quick-select items in the search field for instant re-lookup.
- **Deletion:** Individual players can be removed from history or favorites via the "X" button in the dropdown.

---
*Self-Audit: UI-First Documentation Standards (V6.1)*
