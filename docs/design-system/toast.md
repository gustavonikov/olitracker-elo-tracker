# Nikov Tracker — Toast Notification System

Componente de feedback não-bloqueante. Gerenciado por `toast.js` e estilizado por `toast.css`.

## Tokens locais (`toast.css` `:root`)

| Token | Valor | Semântica |
| --- | --- | --- |
| `--toast-success` | `#10b981` | Emerald-500 — **intencional**: distinto de `--gain` (#22c55e) |
| `--toast-error` | `var(--red-500)` | Erro crítico — mesmo tom que perda de ELO |
| `--toast-warning` | `var(--amber-400)` | Alerta de política — mesma cor que `--warning` |
| `--toast-info` | `var(--accent2)` | Informativo — vinculado ao brand purple secundário |
| `--toast-bg` | `rgba(15,15,20,0.85)` | Fundo glassmorphism |
| `--toast-border` | `rgba(124,58,237,0.25)` | Borda translúcida brand |
| `--toast-text` | `#f8fafc` | Texto principal |
| `--toast-width` | `320px` | Largura fixa (collapsa em mobile) |
| `--toast-radius` | `14px` | Border-radius |

> **Por que `--toast-success` é hardcoded?**
> O verde `#10b981` (emerald-500) foi escolhido por ter uma temperatura diferente do verde de ELO (`#22c55e`). Usar o mesmo verde para "ganho de ELO" e "operação concluída" confundiria a semântica visual.

## Variantes

| Classe | Token de cor | Uso |
| --- | --- | --- |
| `.toast-success` | `--toast-success` | Operação concluída, save bem-sucedido |
| `.toast-error` | `--toast-error` | Falha de operação, request error |
| `.toast-warning` | `--toast-warning` | Aviso de política, rate limit próximo |
| `.toast-info` | `--toast-info` | Mensagem informativa, estado neutro |

## Estrutura HTML

```html
<div class="toast-item toast-{type} visible">
  <div class="toast-icon"><!-- SVG --></div>
  <div class="toast-content">
    <p class="toast-message">Mensagem do toast</p>
  </div>
  <button class="toast-close">×</button>
  <div class="toast-progress">
    <div class="toast-progress-bar"></div>
  </div>
</div>
```

## Animação de entrada/saída

- **Entrada:** `opacity: 0 + translateX(40px) → visible` via CSS transition `0.5s cubic-bezier(0.19, 1, 0.22, 1)`
- **Saída:** classe `.hiding` aplica `opacity: 0 + translateY(-10px) scale(0.9)`
- **Progress bar:** `@keyframes toastProgress` — `scaleX(1 → 0)` na duração do toast
- **Mobile:** container muda de `top-right` para `bottom-center`

## Regras de uso

- Nunca instanciar `.toast-item` diretamente — use a API de `toast.js`
- Toasts não devem bloquear interação do usuário (`pointer-events: none` no container, `auto` nos itens)
- `z-index: 999999` — sempre acima de modais e overlays
