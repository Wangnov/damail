---
title: REST API
description: REST endpoints, the inbox rule format and webhooks
---

The public `/api/v1` endpoints use `Authorization: Bearer <API key>` or a web session, subject to the endpoint's requirements. Permissions match [MCP](/docs/mcp/#permissions) and appear in parentheses.

Message details, attachments and raw `.eml` downloads fetch and cache the complete original if background sync stored a truncated preview. The first read may take longer; later reads use the local cache. Failed downloads return an error and can be retried.

## Mail

`GET /api/v1/me` returns `{kind, role?, scopes, accountIds, allAccounts, keyId?}`. The credential's `kind` is `apiKey` or `session`. API keys include their audit ID as `keyId`. The optional `role` is `admin` or `member`. Both roles can access only their own mailboxes.

`scopes` lists the permitted operations. `accountIds` lists the mailbox IDs the credential can access, with `[]` meaning none. `allAccounts: true` grants access to all mailboxes of the current DaMail account. A key restricted to selected mailboxes has `allAccounts: false`, even if it selects every current mailbox.

| Method | Path | Description |
|---|---|---|
| GET | `/api/v1/me` | Current credential, role, permissions and mailbox access |
| GET | `/api/v1/accounts` | Mailboxes, status, unread counts and the history window `syncSinceDays` (0 means all history) |
| GET | `/api/v1/folders?account=` | Folders with remote `totalCount`, local `localCount`, `specialUse` and `syncEnabled` |
| GET | `/api/v1/threads?view=&account=&folder=&q=&cursor=&limit=` | Thread views include `inbox` `important` `unread` `starred` `sent` `junk` `all` `risky` and `waiting`. Cursor pages normally hold up to 100 threads. Message search supports the same views except `waiting`. |
| GET | `/api/v1/threads/:threadId` | Thread detail with `messages`, `copyThreadIds` and `copiesFlagged` |
| GET | `/api/v1/messages?q=&account=&folder=&view=&cursor=&limit=&dedupe=&include=` | Flat message search |
| GET | `/api/v1/messages/:id?format=text` | Includes `labels`, `security`, `insight`, `translation`, `followUp` and `unsubscribe`. Use `format=text` to omit HTML. |
| GET | `/api/v1/messages/:id/attachments/:index` | Download by zero-based index. Use `inline=1` for supported preview types. |
| GET | `/api/v1/messages/:id/raw` | Raw .eml |
| POST | `/api/v1/search/semantic` | `{q, limit?}` natural-language search (needs AI) |
| POST | `/api/v1/threads/batch` | `{threadIds, action}`, up to 500 threads. Actions include `read` `unread` `star` `unstar` `archive` `inbox` `trash` `delete` `dismiss_needs_reply` `restore_needs_reply` (organize) |
| POST | `/api/v1/threads/mark-read` | `{view?, account?, folder?, q?}` mark everything matching as read (organize) |
| POST | `/api/v1/messages/batch` | `{ids, action, folderId?}`, up to 1000 messages. All thread batch actions plus `junk` and `move`. Supply `folderId` for `move` (organize). |
| GET | `/api/v1/labels` | Labels with localized names and descriptions, color, source, pinned state, total and unread counts |
| GET | `/api/v1/categories` | Built-in categories with search key, localized names, descriptions and colors |
| PUT | `/api/v1/messages/:id/labels` | `{add?, remove?}` arrays of label ids, up to 50 each (organize) |
| POST | `/api/v1/threads/labels` | `{threadIds, add?, remove?}` applies label changes to up to 500 threads (organize) |
| POST | `/api/v1/messages/:id/translate` | Translate into the configured language. Send `{force:true}` to refresh a cached translation (read, needs AI). |
| POST | `/api/v1/messages/:id/reanalyze` | Queue a new AI analysis, returning HTTP 202 and `{queued:true}` (organize) |
| PUT / DELETE | `/api/v1/messages/:id/follow-up` | Set `{dueAt}`, mark complete with `{done:true}`, or DELETE to clear (organize) |
| POST | `/api/v1/messages/:id/unsubscribe` | Unsubscribe by one-click request or queued mail, or return a link for the user to open (send) |
| GET | `/api/v1/stats` | Overview |
| GET | `/api/v1/analytics?days=7\|30\|90\|365` | Analytics for the current account (requires `allAccounts: true`) |
| GET | `/api/v1/reports?kind=daily\|weekly` | Daily or weekly reports for the current account (requires `allAccounts: true`, optional `limit`) |
| GET | `/api/v1/reports/:id` | Report detail (requires `allAccounts: true`) |
| GET | `/api/v1/contacts?q=&page=&pageSize=&sort=&ignored=&people=` | Address autocomplete, or a contact directory when `page` is supplied |
| GET | `/api/v1/subscriptions?days=&filter=&page=&pageSize=&sort=&order=` | An array without `page`, or `{items,total,counts}` with it. Filter by `all`, `ignored`, `unsubscribed`. Sort by `count`, `openRate`, `lastDate` in `asc` or `desc` order. |
| GET | `/api/v1/events` | SSE: `messages.new` `messages.updated` `account.status` `drafts.updated` `followups.updated` |

### Message search

`GET /api/v1/messages` returns `{items, nextCursor}`. Keep the filters and pass `nextCursor` as the next request's `cursor` until it is `null`. The default `limit` is 30 and the maximum is 200 (or 50 when `text` is included). Risky messages carry `risk` (`suspicious` or `dangerous`). A dangerous message with high priority is reported as normal.

- Use `dedupe=1` to group messages with the same Message-ID, sender address and subject. Only copies that match the filters within the credential's mailbox scope contribute to each group. The newest message represents the group, with the highest id breaking a date tie. The `copies` array lists each other matching copy's `id`, `accountId` and `folder`, or is empty. Any unread or starred copy makes the group unread or starred. The highest risk in the group wins.
- Request either or both fields with `include=attachments,text`. Attachment metadata contains `index`, `filename`, `contentType`, `size`, `cid` and `inline`. The `text` field contains the locally stored plain text and lowers the page limit to 50.
- A recognized `include` also returns `truncated`. When true, the cached body and attachment list may be incomplete. Read `GET /api/v1/messages/:id` to fetch the full message.

### Contacts

With only `q`, autocomplete returns an address array. An empty query returns `[]`. Supply `page` (starting at 1) for `{total, items}`. Each contact has `address`, `name`, `alias`, `received`, `sent`, `lastDate` and `ignored`. The default `pageSize` is 50, up to 200. Sort by `count` (default), `recent` or `sent`. Use `ignored=1` for ignored addresses or `people=1` to exclude ignored and automated senders.

Both modes show contacts from accessible mailboxes only. Aliases and ignore settings belong to the current DaMail account.

## Drafts and sending

| Method | Path | Description |
|---|---|---|
| GET | `/api/v1/drafts?status=&thread=&limit=` | Drafts and outbox. Comma-separated statuses, default limit 100, maximum 200. |
| GET | `/api/v1/drafts/:id` | Draft detail with the final plain text in `preview` |
| POST | `/api/v1/drafts` | `{mode, sourceMessageId?, accountId?, fromAddress?, to?, cc?, bcc?, subject?, body?, followUpDays?, includeQuote?}`. Set `mode` to `new`, `reply`, `replyAll` or `forward` (draft) |
| PATCH / DELETE | `/api/v1/drafts/:id` | Update / delete a draft (draft) |
| POST | `/api/v1/drafts/:id/attachments` | Upload an attachment (multipart field `file`, draft) |
| DELETE | `/api/v1/drafts/:id/attachments/:index` | Remove an attachment by index (draft) |
| POST | `/api/v1/drafts/:id/submit` | Submit for approval with an optional `{note}` (draft) |
| POST | `/api/v1/drafts/:id/send` | Queue for sending `{delaySec?, sendAt?, revision?}` (send) |
| POST | `/api/v1/drafts/:id/cancel` | Cancel sending (draft) |
| POST | `/api/v1/drafts/:id/reject` | Reject pending mail with an optional `{reason}` (web session only) |

`fromAddress` selects the sending account’s primary address or a configured alias. Set `followUpDays` to 1–60 days, or clear it with `null`. Drafts also accept `bodyHtml`, `bodyFormat` (`rich` or `html`), `includeSignature` and `note`. Replies and forwards require `sourceMessageId`. A web session approving a pending draft sends its reviewed `revision`.

## Inbox rules

| Method | Path | Description |
|---|---|---|
| GET / POST | `/api/v1/rules` | List / create (automation) |
| GET / PATCH / DELETE | `/api/v1/rules/:id` | Get / update / delete (automation) |
| POST | `/api/v1/rules/test` | Dry-run: returns matching mail without running actions (automation) |
| POST | `/api/v1/rules/reorder` | `{ids}` set the order (automation) |
| GET | `/api/v1/channels` | Notification channels without config (automation) |

Ignore-list endpoints require `automation` permission and the **all mailboxes** scope for the credential’s DaMail account:

- `GET /api/v1/ignored-senders`: list ignored senders
- `POST /api/v1/ignored-senders`: add `{pattern}`, e.g. `{"pattern":"@example.com"}`
- `DELETE /api/v1/ignored-senders/:pattern`: remove a pattern; URL-encode the address or domain

The ignore list is personal to the DaMail account. Keys limited to specific mailboxes cannot read or change it. Adding a pattern removes matching senders' existing AI analysis in that account, matching MCP. Manage mailbox onboarding, credentials and other administrative settings in the web app.

Rule format:

```json
{
  "name": "Push verification codes to my phone",
  "accountIds": null,
  "match": "all",
  "conditions": [{ "field": "has_code", "op": "is", "value": true }],
  "actions": [{ "type": "notify", "channelId": 1 }, { "type": "mark_read" }],
  "stopProcessing": false
}
```

- `field`: `from` `to` `subject` `body` `any` (`op`: `contains` `not_contains` `equals` `regex`); `category` `priority` `has_attachment` `unread` `needs_reply` `has_code` (`op`: `is` `is_not`)
- `type`: `notify` (`channelId`) `mark_read` `star` `archive` `move` (`folderId`) `junk` `trash` `ai_reply` (`instruction`)

## Member and identity management

These endpoints require an administrator's `dm_session` web cookie. A request authenticated only with a Bearer API key, OAuth access token or SCIM token gets `401 {"error":"unauthorized"}`. Use [SCIM](/docs/sso-scim/#scim-curl-examples) for programmatic provisioning. Send `x-damail: 1` on all writes and `Content-Type: application/json` when sending JSON.

Common errors are `403 admin_required` for member sessions, `403 password_change_required` when the session must change its temporary password, and `403 missing x-damail header` for writes without the required header. Errors use `{"error":"..."}`. Field validation errors use HTTP 400 and may contain a human-readable message. The `/api/admin/sso` routes use `500 identity_management_failed` for unexpected failures.

`Member` contains `id`, `username`, `role`, `locale`, `disabled`, `breakGlass`, `createdAt` and `accountCount`. `role` is `member` or `admin`. Local passwords for creation and reset are 8–200 characters and require a change on the next sign-in. `:id` and `:identityId` are positive integers.

| Method | Path | Auth | JSON body | Success | Endpoint errors |
|---|---|---|---|---|---|
| GET | `/api/admin/users` | Admin session | — | `200 {items: Member[]}` with `canResetPassword` per item | — |
| POST | `/api/admin/users` | Admin session | `{username, password, role?}`. Username is trimmed, 1–64 characters. Default role is `member`. | `201 Member` | `409 username_taken` |
| PATCH | `/api/admin/users/:id` | Admin session | `{role?, disabled?}` with at least one field | `200 Member` | `404 not found`, `409 last_admin`, `cannot_modify_self`, `break_glass_protected` |
| POST | `/api/admin/users/:id/reset-password` | Admin session | `{password}` | `200 {ok:true}` | `404 not found`, `409 cannot_modify_self`, `break_glass_protected`, `password_login_disabled` |
| POST | `/api/admin/users/:id/break-glass` | Admin session | `{enabled, currentPassword}` | `200 Member`. Enabling protection on an unprotected account replaces the caller's session cookie. | `403 break_glass_self_required`, `404 user_not_found`, `409 break_glass_password_required`, `400` incorrect password, `429` rate limit |
| DELETE | `/api/admin/users/:id` | Admin session | — | `200 {ok:true}` | `404 not found`, `409 last_admin`, `cannot_modify_self`, `break_glass_protected` |
| GET | `/api/admin/sso/providers` | Admin session | — | `200 {items: Provider[]}` | — |
| GET | `/api/admin/sso/providers/:id` | Admin session | — | `200 Provider` | `404 provider_not_found` |
| POST | `/api/admin/sso/providers` | Admin session | `ProviderInput` | `201 Provider` | `409 already_exists` |
| PUT | `/api/admin/sso/providers/:id` | Admin session | `ProviderInput`. Omit `clientSecret` to keep it, or pass `""` to clear it. | `200 Provider` | `404 provider_not_found`, `409 provider_identity_immutable`, `last_login_method`, `already_exists` |
| POST | `/api/admin/sso/providers/:id/test` | Admin session | — | `200 {ok:true, issuer, signingKeys, callbackUrl, backchannelLogoutUrl, rpLogout}` | `404 provider_not_found`, `400 issuer_mismatch`, `invalid_discovery`, `invalid_jwks`, `502 idp_request_failed`, `invalid_idp_response` |
| DELETE | `/api/admin/sso/providers/:id` | Admin session | — | `200 {ok:true}` | `404 provider_not_found`, `409 last_login_method`, `break_glass_protected` |
| GET | `/api/admin/sso/policy` | Admin session | — | `200 {disableMemberPassword, scimHardDelete}` | — |
| PUT | `/api/admin/sso/policy` | Admin session | `{disableMemberPassword?, scimHardDelete?}`. Omitted booleans default to `false`. | `200 {disableMemberPassword, scimHardDelete}` | — |
| GET | `/api/admin/sso/identities` | Admin session | — | `200 {items: Identity[]}` with provider `name` and `slug` | — |
| GET | `/api/admin/sso/users/:id/identities` | Admin session | — | `200 {items: Identity[]}` | — |
| POST | `/api/admin/sso/users/:id/identities` | Admin session | `{providerId, subject, email?}` | `201 Identity` | `404 user_not_found`, `provider_not_found`, `409 identity_already_bound`, `break_glass_protected` |
| DELETE | `/api/admin/sso/users/:id/identities/:identityId` | Admin session | — | `200 {ok:true}` | `404 identity_not_found`, `user_not_found`, `409 last_login_method`, `break_glass_protected` |
| GET | `/api/admin/sso/tokens` | Admin session | — | `200 {baseUrl, items: ScimToken[]}` | — |
| POST | `/api/admin/sso/tokens` | Admin session | `{name, providerId}` | `201 ScimToken` with one-time `token` | `404 provider_not_found` |
| DELETE | `/api/admin/sso/tokens/:id` | Admin session | — | `200 {ok:true}` | `404 token_not_found` |

`ProviderInput` requires `slug`, `name`, `issuer` and `clientId`. Optional fields are `type` (`oidc`), `clientSecret`, `scopes`, `claims` (`username`, `email`, `name`, `groups`), `allowedEmailDomains`, `jitProvisioning`, `defaultRole`, `adminGroups`, `requireEmailVerified` and `enabled`. Preserve settings on PUT by including their existing values. See [OIDC configuration](/docs/sso-scim/#addresses-and-configuration) for behavior and defaults.

`Provider` includes the saved settings (excluding the secret), `id`, `hasClientSecret`, `callbackUrl`, `backchannelLogoutUrl`, `createdAt` and `updatedAt`. `Identity` contains `id`, `userId`, `providerId`, `subject`, `email` and `lastLoginAt`. The per-user listing and binding routes also include `createdAt` on each identity. `ScimToken` contains `id`, `name`, `prefix`, `providerId`, `createdAt`, `lastUsedAt` and `revokedAt`.

## Webhook

Custom webhook channels `POST` JSON:

```json
{ "event": "message.verification", "title": "...", "body": "...", "url": "...", "copy": "382916", "data": {}, "timestamp": "2026-11-12T08:00:00.000Z" }
```

Requests carry `x-damail-event`. With a secret set, they also carry `x-damail-signature: sha256=<hex>`; verify it with HMAC-SHA256 over the **raw request body**:

```js
const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(rawBody).digest('hex');
if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(req.headers['x-damail-signature']))) reject();
```

See [Notification channels](/docs/automation/notifications/#events) for the events.
