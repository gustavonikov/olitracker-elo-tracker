# Nikov Tracker - UI System: Buttons

## Architecture
- **Location:** `/public/css/components/buttons.css`
- **Purpose:** Centralize all action buttons across Admin and Public-facing pages to maintain visual identity and consistent tag behavior.
- **Normalizers:** All button heights (`.btn-h-md: 42px`) are enforced via tokens.

## Variants
| Class | Usage | Visual Feedback |
| :--- | :--- | :--- |
| `.btn-primary` | Standard page actions (e.g. Apply Rules) | Violet signature gradient with glow |
| `.btn-success` | Positive, Sync, Success actions (e.g. Sync Progress) | Emerald gradient with glow |
| `.btn-danger` | Irreversible, destructive actions (e.g. Wipe Data) | Lava-red gradient with glow |
| `.btn-secondary`| Ghost/Auxiliary actions (e.g. Return to previous) | Dark background with subtle border |

## Modifiers
- `.btn-sm`: Small utility button (34px height)
- `.btn-lg`: Hero/Large (50px height)
- `.btn-fill`: Sets `width: 100%`. Use for sidebar forms.
- `.btn-list`: Sets `min-width: 175px`. **Crucial for visual alignment** in action lists with variable text.

### Example in Action Lists
When placing distinct actions in separate cards (e.g. Global Sync and VIP Sync), using `.btn-list` ensures they maintain the same "weight" regardless of text length.

```html
<a class="btn btn-primary btn-list">Short Action</a>
<button class="btn btn-success btn-list">Very Long Action Here</button>
```
*Both will have the same height and a balanced width.*
