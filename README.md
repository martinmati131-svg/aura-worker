# AURA D1 Schema Reconciliation (`Aura_db`)

Schema migrations and reconciliation scripts for the **AURA** Cloudflare Worker chat API backed by Cloudflare D1 (`Aura_db`).

## Overview

This repository manages the relational schema powering:
- Conversation and message persistence (`DELETE /chat/:id` and teed SSE stream persistence)
- User identity and runtime settings (including default Workers AI model `@cf/zai-org/glm-4.7-flash` and opt-in Mistral LoRA)
- Token usage accounting with fallback estimation (`estimateTokens`)
- Attachment metadata linked to chats and users

## Migration `0002` Tables

| Table | Purpose | Key Constraints & Relations |
| --- | --- | --- |
| `users` | Core account / identity records | `id` (PK), `handle` (UNIQUE) |
| `user_settings` | Per-user defaults & preferences | `user_id` (PK, FK → `users.id` `ON DELETE CASCADE`) |
| `usage_events` | Token & request accounting | `user_id` (FK → `users.id` `ON DELETE CASCADE`), `chat_id` (nullable FK → `chats.id` `ON DELETE SET NULL`) |
| `attachments` | File/artifact metadata | `user_id` (FK → `users.id` `ON DELETE CASCADE`), `chat_id` (FK → `chats.id` `ON DELETE CASCADE`) |

**Indexes created:**
- `idx_usage_events_user_created` on `usage_events (user_id, created_at DESC)`
- `idx_usage_events_chat` on `usage_events (chat_id)`
- `idx_attachments_chat_created` on `attachments (chat_id, created_at DESC)`
- `idx_attachments_user` on `attachments (user_id)`

> **Note:** Ensure `PRAGMA foreign_keys = ON;` is enabled in your Worker DB connection/session so cascading deletes and `SET NULL` rules fire in D1/SQLite.

## Applying Migrations

Because Termux on Android ARM64 does not natively support `wrangler` / `workerd`, apply remote migrations from an **x86_64** environment (such as **GitHub Actions**, **Google Colab**, or the **Cloudflare Dashboard**):

```bash
# Example: apply migrations remotely to Aura_db
npx wrangler d1 migrations apply Aura_db --remote

