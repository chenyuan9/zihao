# Notion 自动同步与 Cloudflare R2 图床使用指南

本仓库通过 `.github/workflows/sync-notion.yml` 和 `scripts/sync_notion.py`，自动将 Notion 数据库 **「紫皞博客 · Blog CMS」** 中状态为 **`Published`** 的文章同步为 Hugo Markdown，并将文章内所有图片与封面自动转换为 **WebP**（最大宽 1920px，质量 82）上传至 Cloudflare R2（`https://img.magiskxzy.org`）。

## 一次性配置（只需填 3 个 GitHub Secret）

非敏感参数（`NOTION_DATABASE_ID`、`R2_ACCOUNT_ID`、`R2_BUCKET_NAME=imgbed`、`R2_PUBLIC_BASE_URL=https://img.magiskxzy.org`）已预填在工作流中，你只需要完成以下两步授权：

### 1. 创建 Notion Integration 并授权给数据库
1. 打开 [Notion My Integrations](https://www.notion.so/profile/integrations) → **New integration**，名称可填 `zihao-blog-sync`，复制生成的 **Internal Integration Secret**（`ntn_...` 或 `secret_...`）。
2. 打开 Notion 数据库 [紫皞博客 · Blog CMS](https://app.notion.com/p/442f68da893481e7a33cc183794d5385)，点击右上角 **`...` → Connections → Connect to**，选择刚创建的 `zihao-blog-sync`。

### 2. 创建 Cloudflare R2 API Token
1. 打开 Cloudflare 控制台 → **R2 Object Storage → Manage R2 API Tokens → Create API Token**。
2. 权限选 **Object Read & Write**，范围可限定仅对存储桶 **`imgbed`** 生效。
3. 复制生成的 **Access Key ID** 和 **Secret Access Key**。

### 3. 填入 GitHub Repository Secrets
打开仓库 [Settings → Secrets and variables → Actions](https://github.com/chenyuan9/zihao/settings/secrets/actions)，新增 3 个 Secret：

| Secret 名称 | 说明 |
| :--- | :--- |
| `NOTION_TOKEN` | 第 1 步获取的 Notion Integration Secret |
| `R2_ACCESS_KEY_ID` | 第 2 步获取的 R2 Access Key ID |
| `R2_SECRET_ACCESS_KEY` | 第 2 步获取的 R2 Secret Access Key |

---

## 日常写作与发布流程

1. 在 Notion 数据库 **「紫皞博客 · Blog CMS」** 新建页面写作：
   - **Title**：文章标题
   - **Section**：选择栏目 `blog`（博客）/ `diary`（日志）/ `gallery`（相册）；为兼容旧配置，`hackers` → `blog`、`painters` → `diary`、`iris` → `gallery` 会自动映射
   - **Slug**：英文 URL 文件名（如 `my-first-post`，留空会自动生成短码）
   - **Status**：平时写草稿保持 `Idea` / `Draft`，准备上线时改为 **`Published`**
   - **Thumbnail / Page Cover**：可选，图片会自动转 WebP 存到 R2
2. **触发发布**：
   - 自动：每天北京时间 `00:00` 自动同步；
   - 手动：在 GitHub 仓库 **Actions → Sync Notion Blog Posts → Run workflow** 一键触发（支持勾选 `dry_run` 先演练）。
3. 同步完成后会自动推送至 `master` 并触发 Cloudflare Pages 构建上线，同时把线上链接回写到 Notion 的 **`Blog URL`** 列。

## 安全机制
- 脚本只在它创建的文章 Front Matter 中写入 `notion_id`，**绝不会修改或删除你原有的手写 `.md` 文章**。
- 将已发布的 Notion 文章状态改回 `Draft` 后，下次同步会自动下线对应的 `.md` 文件。
- 图片按原图 SHA-256 哈希去重，重复同步不会重复上传，且在 R2 上设置 `Cache-Control: public, max-age=31536000, immutable` 长期缓存。
