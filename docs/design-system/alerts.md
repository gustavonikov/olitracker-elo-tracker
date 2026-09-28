# Nikov Tracker - UI System: Alerts

## Architecture

- **Location:** CSS → `/public/css/components.css` (`.alert` block)
- **Purpose:** Communicate contextual notices, policy rules and hints to the user inline with content, without the ephemeral urgency of toast notifications.
- **Pattern:** Mirrors the toast left-border pattern for visual consistency. Base + Modifier (same principle as the Button system).

## Token Dependencies

| Token | Value | Semantic |
| :--- | :--- | :--- |
| `--accent2` | `#a855f7` | Info / contextual notices |
| `--warning` | `#f59e0b` | Policy rules / warnings |
| `--gain` | `#22c55e` | Positive tips |

## Variants

| Class | Usage | Border Color |
| :--- | :--- | :--- |
| `.alert--info` | Contextual notes, activation instructions | `--accent2` (purple) |
| `.alert--policy` | System rules, usage requirements | `--warning` (amber) |
| `.alert--tip` | Positive suggestions, best practices | `--gain` (green) |

## Layout Modifiers

| Class | Usage | Margin |
| :--- | :--- | :--- |
| `.alert--card-inline` | Contextual notice inside `.result-card` (aligned with chips) | `8px 0 0` (`width: 100%`) |

## Structure (Mandatory)

```html
<div class="alert alert--info">
  <span class="alert-label">Note</span>
  <span>Body text with optional <strong>emphasis</strong> inline.</span>
</div>
```

> [!IMPORTANT]
> The body text **must** be wrapped in a `<span>`. The `.alert` container uses `display: flex; flex-direction: column`, and without the wrapper, inline elements like `<strong>` become separate flex rows, breaking the layout.

## Current Usage

- `seasonRenderer.js` — Note + Policy at the bottom of the season history view
- `seasonRenderer.js` — Activation + Policy inside the no-data empty state card
- `cardRenderer.js` — ELO tracking unavailable notice inside `.result-card` (`.alert--info.alert--card-inline`)
