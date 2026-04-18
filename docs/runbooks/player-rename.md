# Runbook: Player Name Change

Procedimento operacional para quando um player muda de nick no Fortnite.
Executar **todos** os passos na ordem indicada para evitar inconsistências.

---

## Contexto Técnico

O `playerName` é a âncora de identidade do player em múltiplas camadas:

| Camada | Chave / Local | O que armazena |
| --- | --- | --- |
| Auth store | `auth:users` → field `username` | Objeto JSON com `playerName` |
| Stats history | `player:stats:<playerName.toLowerCase()>` | Histórico sazonal de ELO |
| Sync list | `stats:v2:tracked_players` (ZSET) | Member = `playerName.toLowerCase()` |
| Overlay allowlist | `config:overlay` → field `allowedPlayers` | Lista separada por vírgula |
| JWT em cache | Cookie `token` / OBS query `?token=` | `{ playerName, epicId, ... }` |

---

## Checklist de Renomeação

### Passo 1 — Atualizar o playerName no User (Admin > Users)

**Seção:** Admin Dashboard → aba **Users** → botão **Edit** na linha do player.

- Preencher o novo nome no campo `playerName`.
- Salvar.

**O que acontece automaticamente após salvar:**

- O campo `playerName` dentro do objeto `auth:users` é atualizado (`UserService.updateUserPlayerName`).
- O `stats:v2:tracked_players` (ZSET) remove o antigo nick e adiciona o novo automaticamente.

> [!IMPORTANT]
> Este passo **não** migra o histórico de stats. Sem o Passo 2, o sistema criará um objeto novo e vazio para o novo nick.

---

### Passo 2 — Migrar os Stats (Admin > Stats)

**Seção:** Admin Dashboard → aba **Stats/Data** → ação **Migrate Player Data**.

- Informar: `oldName` = nick antigo, `newName` = nick novo.
- Executar.

**O que acontece automaticamente:**

- `player:stats:<oldName>` é copiado para `player:stats:<newName>`.
- O registro antigo é deletado via `DEL`.
- A entrada no `stats:v2:tracked_players` já foi tratada no Passo 1, mas `migratePlayerData` também atualiza o ZSET como redundância.

---

### Passo 3 — Atualizar a Overlay Allowlist (se aplicável)

**Apenas se o player tiver acesso ao overlay.**

**Seção:** Admin Dashboard → aba **Overlay Config** → campo **Allowed Players**.

- Remover o nick antigo da lista.
- Adicionar o nick novo.
- Salvar.

**Por que é necessário:**

- A allowlist é verificada em runtime no `authController` e no `playerController`.
- O check é: `allowedPlayers.includes(playerName.toLowerCase())`.
- Se o `playerName` no JWT bater com o nome antigo que foi removido da lista, o player perde acesso ao overlay na próxima verificação de sessão.

> [!WARNING]
> O `authController.getStatus` faz um **fresh read** do `auth:users` para pegar o `playerName` atualizado (evita stale JWT), então o Passo 1 já garante que o nome correto é enviado para o check — mas a **allowlist em si precisa ser atualizada manualmente**.

---

### Passo 4 — Renegerar o OBS Token (se aplicável)

**Apenas se o player usa o overlay em OBS/Streamlabs.**

O JWT armazenado na URL do OBS contém o `playerName` **em cache**. Após o rename:

- O `authController.getStatus` faz fresh read do Redis, então a sessão web se atualiza automaticamente no próximo carregamento.
- O token OBS (`?token=<jwt>`) **não é invalidado automaticamente**. Ele continua funcionando enquanto o `epicId` bater (a validação primária do Overlay Guard V6.2 é por `epicId`, não por `playerName`).

**Portanto: o OBS token NÃO precisa ser regerado por causa do rename**, desde que o `epicId` não tenha mudado e a allowlist esteja correta (Passo 3).

> [!NOTE]
> Se o epicId também mudou (ex: o player criou uma conta nova no Fortnite), aí sim é necessário fazer login novamente no dashboard e pegar um novo OBS link com o token atualizado.

---

## Resumo Visual

```text
Rename: "PlayerAntigo" → "PlayerNovo"
│
├── [1] Admin > Users > Edit             → playerName em auth:users
│        └── Auto: tracked_players ZSET atualizado
│
├── [2] Admin > Stats > Migrate          → player:stats:<old> → player:stats:<new>
│
├── [3] Admin > Overlay Config           → allowedPlayers lista atualizada
│        (apenas se tem acesso ao overlay)
│
└── [4] OBS Token                        → não precisa regerar (epicId é a chave)
         (exceto se epicId também mudou)
```

---

## Verificação Pós-Rename

Após executar todos os passos:

1. **Web:** Acesse o dashboard como o player (ou simule via admin) e confirme que os stats históricos aparecem corretamente.
2. **Overlay:** Se aplicável, verifique que o overlay carrega sem erro de `Access denied` ou `Session outdated`.
3. **Admin > Users:** Confirme que o campo `playerName` mostra o novo nick.
4. **Admin > Stats:** Confirme que `player:stats:<novoNick>` existe e `player:stats:<nickAntigo>` foi removido.

---

*Runbook criado em 2026-04-18. Reflete a arquitetura V6.2 (Ownership Guard + JWT epicId validation).*
