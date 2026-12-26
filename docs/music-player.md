# 博客音乐播放器使用指南

本博客已集成极简风格的原生音乐播放器（浅色/深色模式自动适配）：

1. **左侧栏全局迷你播放器**：位于左侧边栏中部（社交图标下方），左侧为圆形歌曲海报、右侧为播放与音量按键，底部边栏即为进度条，内置轻量无刷新切页（切文章时**音乐不中断**，默认按随机洗牌顺序循环播放）。
2. **单篇文章内嵌播放卡**：在任意 Markdown 文章里用一行短代码即可插入同款风格的配乐卡片；播放文章配乐时会自动暂停左侧全局播放器（互斥不串音）。

---

## 一、上传音乐与海报到 Cloudflare R2

使用现有的 Cloudflare R2 存储桶 **`imgbed`**（公开域名 `https://img.magiskxzy.org`）：

1. 打开 Cloudflare 控制台 → **R2 Object Storage** → 存储桶 **`imgbed`**；
2. 建议放入 `audio/` 目录，上传音频（`.mp3` / `.m4a` / `.ogg`）与歌曲海报图（`.webp` / `.jpg`）；
3. 公开地址为：
   - 音频：`https://img.magiskxzy.org/audio/你的歌曲.mp3`
   - 海报：`https://img.magiskxzy.org/audio/你的海报.webp`

---

## 二、修改左侧全局歌单（`data/playlist.yml`）

```yaml
enabled: true

tracks:
  - title: "Exile"
    artist: "Taylor Swift"
    url: "https://img.magiskxzy.org/audio/exile.mp3"
    cover: "https://img.magiskxzy.org/audio/exile-cover.webp"
```

- `cover` 填海报图片链接即显示为左侧圆形旋转海报（留空显示黑胶图标）；
- 鼠标悬停海报可查看曲名，不需要显示时把 `enabled` 改为 `false`。

---

## 三、在单篇文章中嵌入音乐卡片

完整卡片（带歌名）：
```markdown
{{< music title="曲目名称" artist="歌手" url="https://img.magiskxzy.org/audio/example.mp3" cover="https://img.magiskxzy.org/audio/cover.webp" >}}
```

极简无字卡片（同左侧栏风格，只留海报 + 播放/音量 + 底部进度条）：
```markdown
{{< music url="https://img.magiskxzy.org/audio/example.mp3" cover="https://img.magiskxzy.org/audio/cover.webp" >}}
```
