# 博客音乐播放器使用指南

本博客已集成两套原生音乐播放器（浅色/深色模式自动适配，不依赖外部不稳定接口）：

1. **左侧栏全局迷你播放器**：位于左侧边栏中部（社交图标下方），支持播放/暂停、切歌、进度拖动、顺序/单曲/随机循环、歌单展开，并内置轻量无刷新切页（切文章时**音乐不中断**）。
2. **单篇文章内嵌播放卡**：在任意 Markdown 文章里用一行短代码即可插入专属配乐卡片；播放文章配乐时会自动暂停左侧全局播放器（互斥不串音）。

---

## 一、如何上传自己的音乐到 Cloudflare R2

你已经有现成的 Cloudflare R2 存储桶 **`imgbed`**（公开域名 `https://img.magiskxzy.org`）：

1. 登录 Cloudflare 控制台 → **R2 Object Storage** → 打开存储桶 **`imgbed`**；
2. 建议新建一个文件夹 `audio/`，把你的 `.mp3` / `.m4a` / `.ogg` 音频（以及可选的封面图 `.webp` / `.jpg`）上传进去；
3. 上传完成后，公开访问地址即为：
   `https://img.magiskxzy.org/audio/你的文件名.mp3`

> **小建议**：博客背景音乐推荐用 `128kbps`–`192kbps` 的 MP3 或 OGG，单首体积约 3–5MB，网页加载非常快。

---

## 二、修改左侧全局歌单（`data/playlist.yml`）

打开仓库里的 `data/playlist.yml`，按格式增删曲目即可：

```yaml
enabled: true

tracks:
  - title: "Exile"
    artist: "Taylor Swift"
    url: "https://img.magiskxzy.org/audio/exile.mp3"
    cover: "https://img.magiskxzy.org/audio/exile-cover.webp"

  - title: "Merry Christmas Mr. Lawrence"
    artist: "坂本龙一"
    url: "https://img.magiskxzy.org/audio/mcml.mp3"
    cover: ""
```

- `cover` 可以留空（`""`），留空时会显示旋转的黑胶唱片图标；
- 如需暂时隐藏左侧全局播放器，把 `enabled: true` 改为 `enabled: false` 即可。

---

## 三、在单篇文章中嵌入音乐卡片

在任意 Markdown 文章（或在 Notion 同步的文章正文）中插入一行 Hugo Shortcode：

```markdown
{{< music title="曲目名称" artist="歌手 / 作曲" url="https://img.magiskxzy.org/audio/example.mp3" cover="https://img.magiskxzy.org/audio/cover.webp" note="搭配本文阅读" >}}
```

参数说明：
- `title`：曲目名（必填）
- `url`：音频地址（必填，推荐 R2 链接）
- `artist`：歌手或作曲家（可选）
- `cover`：封面图片地址（可选，留空显示黑胶图标）
- `note`：附加小注记，如 `电影原声` / `搭配本文阅读`（可选）
