---
title: REST API
description: REST API、收信规则格式和 Webhook
---

开放的 `/api/v1` 接口使用 `Authorization: Bearer <API Key>` 或网页登录态，具体要求以各接口为准。权限要求和 [MCP](/zh/docs/mcp/#权限) 一致，括号里标注了需要的权限。

邮件详情、附件和原始 `.eml` 接口会按需补齐被后台截断的邮件，再返回完整内容；首次读取大邮件可能较慢，后续读取使用本地缓存。失败时返回错误，客户端可以重试。

## 邮件

`GET /api/v1/me` 返回 `{kind, role?, scopes, accountIds, allAccounts, keyId?}`。`kind` 为 `apiKey` 或 `session`，API Key 另带审计用的 `keyId`。可选的 `role` 为 `admin` 或 `member`，管理员和成员都只能访问自己的邮箱。

`scopes` 列出允许的操作，`accountIds` 列出当前凭证可访问的邮箱 ID，`[]` 表示没有可访问的邮箱。`allAccounts: true` 表示拥有当前 DaMail 账户的全部邮箱权限。限定到指定邮箱的 Key 即使选中了现有的每个邮箱，`allAccounts` 仍为 `false`。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/me` | 当前凭证、角色、操作权限和邮箱范围 |
| GET | `/api/v1/accounts` | 邮箱列表、状态、未读数和历史同步窗口 `syncSinceDays`（0 表示全部历史） |
| GET | `/api/v1/folders?account=` | 文件夹、远端 `totalCount`、本地 `localCount`、用途 `specialUse` 和同步开关 `syncEnabled` |
| GET | `/api/v1/threads?view=&account=&folder=&q=&cursor=&limit=` | 会话视图支持 `inbox` `important` `unread` `starred` `sent` `junk` `all` `risky` 和 `waiting`，常规游标分页每页最多 100 个会话。邮件搜索支持其中除 `waiting` 外的视图。 |
| GET | `/api/v1/threads/:threadId` | 会话详情含 `messages`、`copyThreadIds` 和 `copiesFlagged` |
| GET | `/api/v1/messages?q=&account=&folder=&view=&cursor=&limit=&dedupe=&include=` | 扁平邮件搜索 |
| GET | `/api/v1/messages/:id?format=text` | 详情含 `labels`、`security`、`insight`、`translation`、`followUp` 和 `unsubscribe`。用 `format=text` 省略 HTML。 |
| GET | `/api/v1/messages/:id/attachments/:index` | 按从 0 开始的索引下载。可预览的类型支持 `inline=1`。 |
| GET | `/api/v1/messages/:id/raw` | 原始 .eml |
| POST | `/api/v1/search/semantic` | `{q, limit?}` 自然语言搜索（需启用 AI） |
| POST | `/api/v1/threads/batch` | `{threadIds, action}`，最多 500 个会话，支持 `read` `unread` `star` `unstar` `archive` `inbox` `trash` `delete` `dismiss_needs_reply` `restore_needs_reply`（organize） |
| POST | `/api/v1/threads/mark-read` | `{view?, account?, folder?, q?}` 把筛选结果全部标为已读（organize） |
| POST | `/api/v1/messages/batch` | `{ids, action, folderId?}`，最多 1000 封。支持所有会话批量操作及 `junk`、`move`。移动时需提供 `folderId`（organize）。 |
| GET | `/api/v1/labels` | 标签的多语言名称和描述、颜色、来源、置顶状态、总数和未读数 |
| GET | `/api/v1/categories` | 内置分类的搜索键、多语言名称、描述和颜色 |
| PUT | `/api/v1/messages/:id/labels` | `{add?, remove?}` 为标签 id 数组，各最多 50 项（organize） |
| POST | `/api/v1/threads/labels` | `{threadIds, add?, remove?}` 批量修改最多 500 个会话的标签（organize） |
| POST | `/api/v1/messages/:id/translate` | 译为设置中的目标语言。传 `{force:true}` 可刷新缓存译文（read，需启用 AI）。 |
| POST | `/api/v1/messages/:id/reanalyze` | 重新排队做 AI 分析，返回 HTTP 202 和 `{queued:true}`（organize） |
| PUT / DELETE | `/api/v1/messages/:id/follow-up` | 传 `{dueAt}` 设置提醒、`{done:true}` 标为完成，或用 DELETE 清除（organize） |
| POST | `/api/v1/messages/:id/unsubscribe` | 一键退订、排队发送退订邮件，或返回由用户打开的退订链接（send） |
| GET | `/api/v1/stats` | 概况 |
| GET | `/api/v1/analytics?days=7\|30\|90\|365` | 当前账户的分析看板数据（需 `allAccounts: true`） |
| GET | `/api/v1/reports?kind=daily\|weekly` | 当前账户的日报 / 周报列表（需 `allAccounts: true`，可传 `limit`） |
| GET | `/api/v1/reports/:id` | 报告详情（需 `allAccounts: true`） |
| GET | `/api/v1/contacts?q=&page=&pageSize=&sort=&ignored=&people=` | 写信时的地址联想，带 `page` 时分页返回通讯录 |
| GET | `/api/v1/subscriptions?days=&filter=&page=&pageSize=&sort=&order=` | 不传 `page` 返回数组，传入后返回 `{items,total,counts}`。按 `all`、`ignored`、`unsubscribed` 筛选，按 `count`、`openRate`、`lastDate` 升降序（`asc` / `desc`）排列。 |
| GET | `/api/v1/events` | SSE：`messages.new` `messages.updated` `account.status` `drafts.updated` `followups.updated` |

### 邮件搜索

`GET /api/v1/messages` 返回 `{items, nextCursor}`。保持筛选条件相同，把 `nextCursor` 作为下一页的 `cursor`，到 `null` 为止。`limit` 默认 30，上限 200（请求 `text` 时上限为 50）。风险邮件带 `risk`（`suspicious` 或 `dangerous`），危险邮件的高优先级会降为普通。

- `dedupe=1` 合并 Message-ID、发件地址和主题相同的邮件。只有当前凭证可访问且符合筛选条件的副本参与合并。显示日期最新的一封，同日期取 id 最大的一封。`copies` 数组列出其他副本，每项含 `id`、`accountId` 和 `folder`，没有副本时为 `[]`。只要其中一封未读，整组就算未读。星标取任一封，风险取最高等级。
- `include=attachments,text` 可任选一项或两项。`attachments` 含 `index`、`filename`、`contentType`、`size`、`cid`、`inline`，`text` 为本地纯文本正文，带正文时每页最多 50 封。
- 指定有效的 `include` 时返回 `truncated`。若为 `true`，本地仅有预览，附件列表也可能不全。读取 `GET /api/v1/messages/:id` 可补齐整封邮件。

### 通讯录

仅传 `q` 时返回地址数组，空查询返回 `[]`。传 `page=1` 起按页返回 `{total, items}`，每项含 `address`、`name`、`alias`、`received`、`sent`、`lastDate`、`ignored`。`pageSize` 默认 50，上限 200。`sort` 可用 `count`（默认）、`recent` 或 `sent`。`ignored=1` 只看已忽略地址，`people=1` 筛掉忽略及自动通知地址。

地址联想和分页通讯录都只显示授权邮箱内的联系人。备注名和忽略名单属于当前 DaMail 账户。

## 草稿与发信

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/drafts?status=&thread=&limit=` | 草稿与发件记录。多个状态用逗号分隔，默认 100 条，最多 200 条。 |
| GET | `/api/v1/drafts/:id` | 草稿详情，`preview` 为最终发出的纯文本 |
| POST | `/api/v1/drafts` | `{mode, sourceMessageId?, accountId?, fromAddress?, to?, cc?, bcc?, subject?, body?, followUpDays?, includeQuote?}`，`mode` 为 `new` `reply` `replyAll` `forward`（draft） |
| PATCH / DELETE | `/api/v1/drafts/:id` | 修改 / 删除草稿（draft） |
| POST | `/api/v1/drafts/:id/attachments` | 上传附件（multipart，字段 `file`，draft） |
| DELETE | `/api/v1/drafts/:id/attachments/:index` | 按索引移除附件（draft） |
| POST | `/api/v1/drafts/:id/submit` | 提交审批，可附 `{note}`（draft） |
| POST | `/api/v1/drafts/:id/send` | 放入发送队列 `{delaySec?, sendAt?, revision?}`（send） |
| POST | `/api/v1/drafts/:id/cancel` | 撤销发送（draft） |
| POST | `/api/v1/drafts/:id/reject` | 拒绝待审批邮件，可附 `{reason}`（仅网页登录态） |

`fromAddress` 可选发件账户的主地址或已配置的别名。`followUpDays` 为 1–60 天，传 `null` 清除提醒。草稿还支持 `bodyHtml`、`bodyFormat`（`rich` 或 `html`）、`includeSignature` 和 `note`。回复或转发时需传 `sourceMessageId`。网页批准待审批草稿时，将已审阅的 `revision` 随发送请求提交。

## 收信规则

| 方法 | 路径 | 说明 |
|---|---|---|
| GET / POST | `/api/v1/rules` | 规则列表 / 创建（automation） |
| GET / PATCH / DELETE | `/api/v1/rules/:id` | 规则详情 / 修改 / 删除（automation） |
| POST | `/api/v1/rules/test` | 试运行，返回会命中的邮件，不执行动作（automation） |
| POST | `/api/v1/rules/reorder` | `{ids}` 调整执行顺序（automation） |
| GET | `/api/v1/channels` | 通知渠道列表，不含配置（automation） |

忽略名单接口需要 `automation` 权限和当前 DaMail 账户的「全部邮箱」范围：

- `GET /api/v1/ignored-senders`：列出忽略名单
- `POST /api/v1/ignored-senders`：添加 `{pattern}`，如 `{"pattern":"@example.com"}`
- `DELETE /api/v1/ignored-senders/:pattern`：删除忽略项，路径参数需 URL 编码

忽略名单属于当前 DaMail 账户。限定到指定邮箱的 Key 不能读取或修改。添加时会清除本账户内匹配发件人的已有 AI 分析，与 MCP 工具一致。请在网页管理邮箱接入、凭据等设置。

规则格式：

```json
{
  "name": "验证码推送到手机",
  "accountIds": null,
  "match": "all",
  "conditions": [{ "field": "has_code", "op": "is", "value": true }],
  "actions": [{ "type": "notify", "channelId": 1 }, { "type": "mark_read" }],
  "stopProcessing": false
}
```

- `field`：`from` `to` `subject` `body` `any`（`op`：`contains` `not_contains` `equals` `regex`）；`category` `priority` `has_attachment` `unread` `needs_reply` `has_code`（`op`：`is` `is_not`）
- `type`：`notify`（`channelId`）`mark_read` `star` `archive` `move`（`folderId`）`junk` `trash` `ai_reply`（`instruction`）

## 成员与身份管理接口

以下接口需要管理员网页登录态的 `dm_session` Cookie。仅通过 Bearer API Key、OAuth 访问令牌或 SCIM 令牌访问时，会收到 `401 {"error":"unauthorized"}`。程序化开户请使用 [SCIM](/zh/docs/sso-scim/#scim-curl-示例)。写请求须带 `x-damail: 1`，发送 JSON 时也须带 `Content-Type: application/json`。

通用错误包括 `403 admin_required`（成员会话）、`403 password_change_required`（须先修改临时密码）和 `403 missing x-damail header`（写请求缺少该请求头）。错误体为 `{"error":"..."}`。字段校验失败返回 HTTP 400，内容可能是可读提示。`/api/admin/sso` 路由遇到意外错误时返回 `500 identity_management_failed`。

`Member` 包含 `id`、`username`、`role`、`locale`、`disabled`、`breakGlass`、`createdAt`、`accountCount`。`role` 为 `member` 或 `admin`。创建和重设的本地密码为 8–200 个字符，下次登录后须先修改。`:id` 和 `:identityId` 为正整数。

| 方法 | 路径 | 鉴权 | JSON 请求体 | 成功响应 | 接口错误 |
|---|---|---|---|---|---|
| GET | `/api/admin/users` | 管理员会话 | — | `200 {items: Member[]}`，每项带 `canResetPassword` | — |
| POST | `/api/admin/users` | 管理员会话 | `{username, password, role?}`，用户名去除首尾空白后为 1–64 字符，默认角色为 `member` | `201 Member` | `409 username_taken` |
| PATCH | `/api/admin/users/:id` | 管理员会话 | `{role?, disabled?}`，至少传一项 | `200 Member` | `404 not found`，`409 last_admin`、`cannot_modify_self`、`break_glass_protected` |
| POST | `/api/admin/users/:id/reset-password` | 管理员会话 | `{password}` | `200 {ok:true}` | `404 not found`，`409 cannot_modify_self`、`break_glass_protected`、`password_login_disabled` |
| POST | `/api/admin/users/:id/break-glass` | 管理员会话 | `{enabled, currentPassword}` | `200 Member`，首次启用保护时换发当前会话 Cookie | `403 break_glass_self_required`，`404 user_not_found`，`409 break_glass_password_required`，`400` 密码错误，`429` 限流 |
| DELETE | `/api/admin/users/:id` | 管理员会话 | — | `200 {ok:true}` | `404 not found`，`409 last_admin`、`cannot_modify_self`、`break_glass_protected` |
| GET | `/api/admin/sso/providers` | 管理员会话 | — | `200 {items: Provider[]}` | — |
| GET | `/api/admin/sso/providers/:id` | 管理员会话 | — | `200 Provider` | `404 provider_not_found` |
| POST | `/api/admin/sso/providers` | 管理员会话 | `ProviderInput` | `201 Provider` | `409 already_exists` |
| PUT | `/api/admin/sso/providers/:id` | 管理员会话 | `ProviderInput`，省略 `clientSecret` 会保留密钥，传 `""` 会清除 | `200 Provider` | `404 provider_not_found`，`409 provider_identity_immutable`、`last_login_method`、`already_exists` |
| POST | `/api/admin/sso/providers/:id/test` | 管理员会话 | — | `200 {ok:true, issuer, signingKeys, callbackUrl, backchannelLogoutUrl, rpLogout}` | `404 provider_not_found`，`400 issuer_mismatch`、`invalid_discovery`、`invalid_jwks`，`502 idp_request_failed`、`invalid_idp_response` |
| DELETE | `/api/admin/sso/providers/:id` | 管理员会话 | — | `200 {ok:true}` | `404 provider_not_found`，`409 last_login_method`、`break_glass_protected` |
| GET | `/api/admin/sso/policy` | 管理员会话 | — | `200 {disableMemberPassword, scimHardDelete}` | — |
| PUT | `/api/admin/sso/policy` | 管理员会话 | `{disableMemberPassword?, scimHardDelete?}`，省略的布尔字段默认为 `false` | `200 {disableMemberPassword, scimHardDelete}` | — |
| GET | `/api/admin/sso/identities` | 管理员会话 | — | `200 {items: Identity[]}`，每项带身份源 `name` 和 `slug` | — |
| GET | `/api/admin/sso/users/:id/identities` | 管理员会话 | — | `200 {items: Identity[]}` | — |
| POST | `/api/admin/sso/users/:id/identities` | 管理员会话 | `{providerId, subject, email?}` | `201 Identity` | `404 user_not_found`、`provider_not_found`，`409 identity_already_bound`、`break_glass_protected` |
| DELETE | `/api/admin/sso/users/:id/identities/:identityId` | 管理员会话 | — | `200 {ok:true}` | `404 identity_not_found`、`user_not_found`，`409 last_login_method`、`break_glass_protected` |
| GET | `/api/admin/sso/tokens` | 管理员会话 | — | `200 {baseUrl, items: ScimToken[]}` | — |
| POST | `/api/admin/sso/tokens` | 管理员会话 | `{name, providerId}` | `201 ScimToken`，附带仅显示一次的 `token` | `404 provider_not_found` |
| DELETE | `/api/admin/sso/tokens/:id` | 管理员会话 | — | `200 {ok:true}` | `404 token_not_found` |

`ProviderInput` 必填 `slug`、`name`、`issuer`、`clientId`。可选字段为 `type`（`oidc`）、`clientSecret`、`scopes`、`claims`（`username`、`email`、`name`、`groups`）、`allowedEmailDomains`、`jitProvisioning`、`defaultRole`、`adminGroups`、`requireEmailVerified`、`enabled`。PUT 时如需保留原有设置，提交其现有值。行为与默认值见 [OIDC 配置](/zh/docs/sso-scim/)。

`Provider` 包含保存后的配置（密钥除外），以及 `id`、`hasClientSecret`、`callbackUrl`、`backchannelLogoutUrl`、`createdAt` 和 `updatedAt`。`Identity` 包含 `id`、`userId`、`providerId`、`subject`、`email` 和 `lastLoginAt`。按用户查看或绑定身份时，每项还包含 `createdAt`。`ScimToken` 包含 `id`、`name`、`prefix`、`providerId`、`createdAt`、`lastUsedAt` 和 `revokedAt`。

## Webhook

自定义 Webhook 渠道以 `POST` 发送 JSON：

```json
{ "event": "message.verification", "title": "...", "body": "...", "url": "...", "copy": "382916", "data": {}, "timestamp": "2026-11-12T08:00:00.000Z" }
```

请求头带 `x-damail-event`。填写了密钥时还会带 `x-damail-signature: sha256=<hex>`，接收方用同一密钥对**原始请求体**做 HMAC-SHA256 校验：

```js
const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(rawBody).digest('hex');
if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(req.headers['x-damail-signature']))) reject();
```

事件列表见[通知渠道](/zh/docs/automation/notifications/#可订阅的事件)。
