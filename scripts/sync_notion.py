#!/usr/bin/env python3
"""Sync Published posts from a Notion Database to Hugo Markdown + Cloudflare R2 WebP images.

Safe by design:
- Only creates/updates/removes Markdown files that carry a `notion_id:` front matter field.
- Hand-written Markdown posts without `notion_id` are never modified or deleted.
- Downloads Notion temporary image URLs, auto-orients/resizes/converts them to WebP,
  and uploads them to Cloudflare R2 with content-hash deduplication and immutable caching.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import boto3
import requests
from botocore.config import Config as BotoConfig
from botocore.exceptions import ClientError
from PIL import Image, ImageOps

NOTION_API_BASE = "https://api.notion.com/v1"
NOTION_VERSION = "2022-06-28"

VALID_SECTIONS = {"blog", "diary", "gallery"}
LEGACY_SECTION_MAP = {
    "hackers": "blog",
    "painters": "diary",
    "iris": "gallery",
}
SCAN_SECTIONS = VALID_SECTIONS | set(LEGACY_SECTION_MAP)
DEFAULT_SECTION = "blog"
MAX_IMAGE_BYTES = 25 * 1024 * 1024  # 25 MB safety cap
MAX_BLOCK_DEPTH = 12
NOTION_MAX_RETRIES = 4
NOTION_ID_RE = re.compile(r'^notion_id:\s*["\']?([0-9a-fA-F-]{32,36})["\']?\s*$', re.MULTILINE)
UNSAFE_SVG_RE = re.compile(r"(?:<\s*script\b|\bon[a-z]+\s*=|javascript\s*:)", re.IGNORECASE)

LANG_MAP = {
    "plain text": "text",
    "c++": "cpp",
    "c#": "csharp",
    "objective-c": "objc",
    "shell": "bash",
    "docker": "dockerfile",
    "assembly": "asm",
    "visual basic": "vb",
}


def env(name: str, default: str = "", required: bool = False) -> str:
    val = os.getenv(name, default).strip()
    if required and not val:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return val


class R2Uploader:
    """Convert images to WebP and upload to Cloudflare R2 with SHA-256 deduplication."""

    def __init__(
        self,
        account_id: str,
        access_key_id: str,
        secret_access_key: str,
        bucket: str,
        public_base_url: str,
        max_width: int = 1920,
        quality: int = 82,
        dry_run: bool = False,
    ) -> None:
        self.bucket = bucket
        self.public_base_url = public_base_url.rstrip("/")
        self.max_width = max_width
        self.quality = quality
        self.dry_run = dry_run
        self._seen_keys: set[str] = set()
        self._client = None

        if not dry_run:
            if not (account_id and access_key_id and secret_access_key and bucket):
                raise RuntimeError(
                    "R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME) "
                    "are required to upload images."
                )
            self._client = boto3.client(
                "s3",
                endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
                aws_access_key_id=access_key_id,
                aws_secret_access_key=secret_access_key,
                region_name="auto",
                config=BotoConfig(signature_version="s3v4"),
            )

    def _object_exists(self, key: str) -> bool:
        if key in self._seen_keys:
            return True
        if self._client is None:
            return False
        try:
            self._client.head_object(Bucket=self.bucket, Key=key)
            self._seen_keys.add(key)
            return True
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code in ("404", "NoSuchKey", "NotFound"):
                return False
            raise

    def _download_bounded(self, image_url: str) -> tuple[bytes, str]:
        parsed = urlparse(image_url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError(f"Rejected non-HTTP(S) image URL: {image_url}")

        with requests.get(image_url, timeout=60, stream=True) as resp:
            resp.raise_for_status()
            content_type_hdr = resp.headers.get("Content-Type", "").lower()
            content_len = resp.headers.get("Content-Length")
            if content_len and content_len.isdigit() and int(content_len) > MAX_IMAGE_BYTES:
                raise ValueError(f"Image exceeds {MAX_IMAGE_BYTES} byte limit: {image_url}")

            chunks: list[bytes] = []
            total = 0
            for chunk in resp.iter_content(chunk_size=65536):
                if not chunk:
                    continue
                total += len(chunk)
                if total > MAX_IMAGE_BYTES:
                    raise ValueError(f"Image download exceeded {MAX_IMAGE_BYTES} byte limit: {image_url}")
                chunks.append(chunk)
            return b"".join(chunks), content_type_hdr

    def upload_from_url(self, image_url: str, slug: str) -> str:
        # Already hosted on our own R2 domain: keep as-is.
        if image_url.startswith(self.public_base_url + "/"):
            return image_url

        raw_bytes, content_type_hdr = self._download_bounded(image_url)
        digest = hashlib.sha256(raw_bytes).hexdigest()[:16]

        # SVG passthrough without rasterization (reject active script/event handlers)
        parsed_path = urlparse(image_url).path.lower()
        if "image/svg" in content_type_hdr or parsed_path.endswith(".svg"):
            svg_text = raw_bytes.decode("utf-8", errors="ignore")
            if UNSAFE_SVG_RE.search(svg_text):
                print(f"  [WARN] Rejected SVG containing active script/event handlers: {image_url}")
                return ""
            key = f"blog/{slug}/{digest}.svg"
            return self._put_if_absent(key, raw_bytes, "image/svg+xml")

        key = f"blog/{slug}/{digest}.webp"
        if not self.dry_run and self._object_exists(key):
            print(f"  [R2] Reuse existing {key}")
            return f"{self.public_base_url}/{key}"

        webp_bytes = self._convert_to_webp(raw_bytes)
        ratio = (len(webp_bytes) / max(len(raw_bytes), 1)) * 100
        print(
            f"  [R2] Converted {len(raw_bytes) / 1024:.1f} KB -> "
            f"{len(webp_bytes) / 1024:.1f} KB WebP ({ratio:.0f}%): {key}"
        )
        return self._put_if_absent(key, webp_bytes, "image/webp")

    def _convert_to_webp(self, raw_bytes: bytes) -> bytes:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            is_animated = getattr(img, "is_animated", False) and getattr(img, "n_frames", 1) > 1
            buf = io.BytesIO()

            if is_animated:
                frames = []
                durations = []
                for idx in range(img.n_frames):
                    img.seek(idx)
                    frame = img.convert("RGBA")
                    if frame.width > self.max_width:
                        new_h = int(frame.height * (self.max_width / frame.width))
                        frame = frame.resize((self.max_width, new_h), Image.Resampling.LANCZOS)
                    frames.append(frame)
                    durations.append(img.info.get("duration", 100))
                frames[0].save(
                    buf,
                    format="WEBP",
                    save_all=True,
                    append_images=frames[1:],
                    duration=durations,
                    loop=img.info.get("loop", 0),
                    quality=self.quality,
                    method=4,
                )
                return buf.getvalue()

            img = ImageOps.exif_transpose(img)
            if img.width > self.max_width:
                new_h = int(img.height * (self.max_width / img.width))
                img = img.resize((self.max_width, new_h), Image.Resampling.LANCZOS)

            if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
                img = img.convert("RGBA")
            elif img.mode != "RGB":
                img = img.convert("RGB")

            img.save(buf, format="WEBP", quality=self.quality, method=6)
            return buf.getvalue()

    def _put_if_absent(self, key: str, data: bytes, content_type: str) -> str:
        url = f"{self.public_base_url}/{key}"
        if self.dry_run:
            print(f"  [DRY-RUN] Would upload {key} ({len(data) / 1024:.1f} KB) -> {url}")
            return url
        if self._object_exists(key):
            return url
        assert self._client is not None
        self._client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
            CacheControl="public, max-age=31536000, immutable",
        )
        self._seen_keys.add(key)
        return url


class NotionClient:
    def __init__(self, token: str) -> None:
        self.session = requests.Session()
        self.session.headers.update(
            {
                "Authorization": f"Bearer {token}",
                "Notion-Version": NOTION_VERSION,
                "Content-Type": "application/json",
            }
        )

    def _request(self, method: str, url: str, **kwargs: Any) -> requests.Response:
        for attempt in range(NOTION_MAX_RETRIES + 1):
            resp = self.session.request(method, url, **kwargs)
            if resp.status_code not in (429, 500, 502, 503, 504) or attempt == NOTION_MAX_RETRIES:
                return resp
            retry_after = resp.headers.get("Retry-After")
            if retry_after and retry_after.replace(".", "", 1).isdigit():
                delay = min(float(retry_after), 30.0)
            else:
                delay = min(2.0**attempt, 16.0)
            print(f"  [RETRY] Notion API {resp.status_code} on {method} {url}; sleeping {delay:.1f}s")
            time.sleep(delay)
        return resp  # pragma: no cover

    def query_published(self, database_id: str) -> list[dict[str, Any]]:
        url = f"{NOTION_API_BASE}/databases/{database_id}/query"
        payload: dict[str, Any] = {
            "filter": {
                "property": "Status",
                "status": {"equals": "Published"},
            },
            "sorts": [
                {"property": "Date", "direction": "descending"},
            ],
            "page_size": 100,
        }
        pages: list[dict[str, Any]] = []
        while True:
            resp = self._request("POST", url, json=payload, timeout=30)
            if resp.status_code == 400 and "status" in resp.text.lower():
                # Fallback if Status was changed to Select type by user
                payload["filter"] = {
                    "property": "Status",
                    "select": {"equals": "Published"},
                }
                resp = self._request("POST", url, json=payload, timeout=30)
            resp.raise_for_status()
            data = resp.json()
            pages.extend(data.get("results", []))
            if not data.get("has_more"):
                break
            payload["start_cursor"] = data["next_cursor"]
        return pages

    def list_block_children(self, block_id: str) -> list[dict[str, Any]]:
        url = f"{NOTION_API_BASE}/blocks/{block_id}/children"
        blocks: list[dict[str, Any]] = []
        params: dict[str, Any] = {"page_size": 100}
        while True:
            resp = self._request("GET", url, params=params, timeout=30)
            resp.raise_for_status()
            data = resp.json()
            blocks.extend(data.get("results", []))
            if not data.get("has_more"):
                break
            params["start_cursor"] = data["next_cursor"]
        return blocks

    def update_sync_metadata(self, page_id: str, blog_url: str, synced_iso: str) -> None:
        url = f"{NOTION_API_BASE}/pages/{page_id}"
        payload = {
            "properties": {
                "Blog URL": {"url": blog_url},
                "Synced At": {"date": {"start": synced_iso}},
            }
        }
        try:
            resp = self._request("PATCH", url, json=payload, timeout=20)
            if resp.status_code >= 400:
                print(f"  [WARN] Could not write back Notion metadata ({resp.status_code}): {resp.text[:160]}")
        except Exception as exc:  # noqa: BLE001
            print(f"  [WARN] Notion write-back skipped: {exc}")


def plain_text(rich_items: list[dict[str, Any]]) -> str:
    return "".join(item.get("plain_text", "") for item in (rich_items or []))


def wrap_inline_code(text: str) -> str:
    runs = re.findall(r"`+", text)
    ticks = "`" * (max((len(r) for r in runs), default=0) + 1)
    if text.startswith("`") or text.endswith("`"):
        return f"{ticks} {text} {ticks}"
    return f"{ticks}{text}{ticks}"


def code_fence_for(code_txt: str) -> str:
    runs = re.findall(r"`+", code_txt)
    return "`" * max(3, max((len(r) for r in runs), default=0) + 1)


def escape_md_label(text: str) -> str:
    return text.replace("\\", "\\\\").replace("[", "\\[").replace("]", "\\]")


def format_md_url(url: str) -> str:
    if any(ch in url for ch in (" ", "\t", "(", ")", "<", ">")):
        return f"<{url}>"
    return url


def render_rich_text(rich_items: list[dict[str, Any]], math_flag: list[bool]) -> str:
    parts: list[str] = []
    for item in rich_items or []:
        item_type = item.get("type")
        if item_type == "equation":
            expr = item.get("equation", {}).get("expression", "").strip()
            if expr:
                math_flag[0] = True
                parts.append(f"${expr}$")
            continue

        text = item.get("plain_text", "")
        if not text:
            continue

        ann = item.get("annotations", {})
        href = item.get("href")

        # Keep leading/trailing whitespace outside emphasis markers
        lead = len(text) - len(text.lstrip(" \t"))
        trail = len(text) - len(text.rstrip(" \t"))
        core = text.strip(" \t")
        prefix = text[:lead]
        suffix = text[len(text) - trail :] if trail else ""

        if core:
            if ann.get("code"):
                core = wrap_inline_code(core)
            else:
                if ann.get("bold"):
                    core = f"**{core}**"
                if ann.get("italic"):
                    core = f"*{core}*"
                if ann.get("strikethrough"):
                    core = f"~~{core}~~"
                if ann.get("underline"):
                    core = f"<u>{core}</u>"
            if href:
                core = f"[{core}]({format_md_url(href)})"

        parts.append(f"{prefix}{core}{suffix}")
    return "".join(parts)


def extract_file_url(file_obj: dict[str, Any] | None) -> str:
    if not file_obj:
        return ""
    ftype = file_obj.get("type")
    if ftype == "file":
        return file_obj.get("file", {}).get("url", "")
    if ftype == "external":
        return file_obj.get("external", {}).get("url", "")
    return ""


def sanitize_slug(raw: str, page_id: str) -> str:
    slug = raw.strip().strip("/")
    if not slug:
        return f"post-{page_id.replace('-', '')[:8]}"
    slug = re.sub(r"\s+", "-", slug)
    slug = re.sub(r"[^\w\u4e00-\u9fff-]", "-", slug)
    slug = re.sub(r"-{2,}", "-", slug).strip("-")
    return slug or f"post-{page_id.replace('-', '')[:8]}"


def read_file_notion_id(md_file: Path) -> str | None:
    if not md_file.exists():
        return None
    head = md_file.read_text(encoding="utf-8", errors="ignore")[:1500]
    if not head.startswith("---"):
        return None
    m = NOTION_ID_RE.search(head)
    return m.group(1) if m else None


def resolve_safe_slug_and_path(
    content_root: Path,
    section: str,
    slug: str,
    page_id: str,
    claimed_paths: set[Path],
) -> tuple[str, Path]:
    """Guarantee a Notion sync never overwrites hand-written posts or another Notion page."""
    candidate_slug = slug
    candidate_path = content_root / section / f"{candidate_slug}.md"
    resolved = candidate_path.resolve()

    def is_conflict(path: Path, res: Path) -> bool:
        if res in claimed_paths:
            return True
        if path.exists():
            owner_id = read_file_notion_id(path)
            if owner_id != page_id:
                return True
        return False

    if is_conflict(candidate_path, resolved):
        short_id = page_id.replace("-", "")[:8]
        candidate_slug = f"{slug}-{short_id}"
        candidate_path = content_root / section / f"{candidate_slug}.md"
        resolved = candidate_path.resolve()
        print(
            f"  [WARN] Slug collision at {section}/{slug}.md (hand-written or duplicate slug); "
            f"using {section}/{candidate_slug}.md instead."
        )

    claimed_paths.add(resolved)
    return candidate_slug, candidate_path


def render_blocks(
    notion: NotionClient,
    uploader: R2Uploader,
    blocks: list[dict[str, Any]],
    slug: str,
    math_flag: list[bool],
    indent: int = 0,
    depth: int = 0,
) -> str:
    if depth > MAX_BLOCK_DEPTH:
        print(f"  [WARN] Max block nesting depth ({MAX_BLOCK_DEPTH}) reached in '{slug}'; skipping deeper children.")
        return ""

    out: list[str] = []
    pad = "  " * indent
    numbered_idx = 0

    for i, block in enumerate(blocks):
        btype = block.get("type", "")
        bdata = block.get(btype, {}) if isinstance(block.get(btype), dict) else {}
        has_children = bool(block.get("has_children"))

        if btype != "numbered_list_item":
            numbered_idx = 0

        if btype == "paragraph":
            text = render_rich_text(bdata.get("rich_text", []), math_flag)
            if text.strip():
                out.append(f"{pad}{text}\n")
            if has_children:
                children = notion.list_block_children(block["id"])
                out.append(render_blocks(notion, uploader, children, slug, math_flag, indent + 1, depth + 1))

        elif btype in ("heading_1", "heading_2", "heading_3"):
            level = int(btype[-1])
            text = render_rich_text(bdata.get("rich_text", []), math_flag)
            if bdata.get("is_toggleable") and has_children:
                children = notion.list_block_children(block["id"])
                inner = render_blocks(notion, uploader, children, slug, math_flag, 0, depth + 1).strip()
                out.append(f"<details>\n<summary>{text}</summary>\n\n{inner}\n\n</details>\n")
            else:
                out.append(f"{'#' * level} {text}\n")

        elif btype == "bulleted_list_item":
            text = render_rich_text(bdata.get("rich_text", []), math_flag)
            line = f"{pad}- {text}"
            if has_children:
                children = notion.list_block_children(block["id"])
                child_md = render_blocks(notion, uploader, children, slug, math_flag, indent + 1, depth + 1).rstrip()
                line += "\n" + child_md
            next_is_list = i + 1 < len(blocks) and blocks[i + 1].get("type") == "bulleted_list_item"
            out.append(line + ("" if next_is_list else "\n"))

        elif btype == "numbered_list_item":
            numbered_idx += 1
            text = render_rich_text(bdata.get("rich_text", []), math_flag)
            line = f"{pad}{numbered_idx}. {text}"
            if has_children:
                children = notion.list_block_children(block["id"])
                child_md = render_blocks(notion, uploader, children, slug, math_flag, indent + 1, depth + 1).rstrip()
                line += "\n" + child_md
            next_is_list = i + 1 < len(blocks) and blocks[i + 1].get("type") == "numbered_list_item"
            out.append(line + ("" if next_is_list else "\n"))

        elif btype == "to_do":
            checked = "x" if bdata.get("checked") else " "
            text = render_rich_text(bdata.get("rich_text", []), math_flag)
            line = f"{pad}- [{checked}] {text}"
            if has_children:
                children = notion.list_block_children(block["id"])
                child_md = render_blocks(notion, uploader, children, slug, math_flag, indent + 1, depth + 1).rstrip()
                line += "\n" + child_md
            next_is_todo = i + 1 < len(blocks) and blocks[i + 1].get("type") == "to_do"
            out.append(line + ("" if next_is_todo else "\n"))

        elif btype == "quote":
            text = render_rich_text(bdata.get("rich_text", []), math_flag)
            quoted_lines = [f"{pad}> {ln}" for ln in text.splitlines()] or [f"{pad}>"]
            if has_children:
                children = notion.list_block_children(block["id"])
                child_md = render_blocks(notion, uploader, children, slug, math_flag, 0, depth + 1).strip()
                if child_md:
                    quoted_lines.append(f"{pad}>")
                    quoted_lines.extend(f"{pad}> {ln}" for ln in child_md.splitlines())
            out.append("\n".join(quoted_lines) + "\n")

        elif btype == "callout":
            icon_obj = bdata.get("icon") or {}
            emoji = icon_obj.get("emoji", "") if icon_obj.get("type") == "emoji" else ""
            text = render_rich_text(bdata.get("rich_text", []), math_flag)
            lead = f"{emoji} " if emoji else ""
            lines = [f"{pad}> {lead}{text}"]
            if has_children:
                children = notion.list_block_children(block["id"])
                child_md = render_blocks(notion, uploader, children, slug, math_flag, 0, depth + 1).strip()
                if child_md:
                    lines.append(f"{pad}>")
                    lines.extend(f"{pad}> {ln}" for ln in child_md.splitlines())
            out.append("\n".join(lines) + "\n")

        elif btype == "code":
            lang_raw = (bdata.get("language") or "").lower()
            lang = LANG_MAP.get(lang_raw, lang_raw)
            code_txt = plain_text(bdata.get("rich_text", []))
            fence = code_fence_for(code_txt)
            out.append(f"{fence}{lang}\n{code_txt}\n{fence}\n")

        elif btype == "equation":
            expr = bdata.get("expression", "").strip()
            if expr:
                math_flag[0] = True
                out.append(f"$$\n{expr}\n$$\n")

        elif btype == "divider":
            out.append("---\n")

        elif btype == "image":
            img_url = extract_file_url(bdata)
            caption = escape_md_label(plain_text(bdata.get("caption", [])).replace("\n", " ").strip())
            if img_url:
                hosted_url = uploader.upload_from_url(img_url, slug)
                if hosted_url:
                    out.append(f"![{caption}]({format_md_url(hosted_url)})\n")

        elif btype == "bookmark":
            url = bdata.get("url", "")
            caption = escape_md_label(plain_text(bdata.get("caption", [])).strip() or url)
            if url:
                out.append(f"[{caption}]({format_md_url(url)})\n")

        elif btype in ("embed", "video", "audio", "pdf", "file"):
            url = bdata.get("url") or extract_file_url(bdata)
            caption = escape_md_label(plain_text(bdata.get("caption", [])).strip() or url)
            if url:
                out.append(f"[{caption}]({format_md_url(url)})\n")

        elif btype == "toggle":
            summary = render_rich_text(bdata.get("rich_text", []), math_flag)
            inner = ""
            if has_children:
                children = notion.list_block_children(block["id"])
                inner = render_blocks(notion, uploader, children, slug, math_flag, 0, depth + 1).strip()
            out.append(f"<details>\n<summary>{summary}</summary>\n\n{inner}\n\n</details>\n")

        elif btype == "table":
            if has_children:
                rows = notion.list_block_children(block["id"])
                md_rows: list[str] = []
                for r_idx, row in enumerate(rows):
                    cells = row.get("table_row", {}).get("cells", [])
                    rendered = [
                        render_rich_text(cell, math_flag).replace("|", "\\|").replace("\n", "<br>")
                        for cell in cells
                    ]
                    md_rows.append("| " + " | ".join(rendered) + " |")
                    if r_idx == 0:
                        md_rows.append("| " + " | ".join("---" for _ in rendered) + " |")
                if md_rows:
                    out.append("\n".join(md_rows) + "\n")

        elif btype in ("column_list", "column", "synced_block"):
            if has_children:
                try:
                    children = notion.list_block_children(block["id"])
                except requests.HTTPError as exc:
                    if btype == "synced_block" and exc.response is not None and exc.response.status_code in (403, 404):
                        print(f"  [WARN] Inaccessible synced_block {block['id']}; skipping.")
                        continue
                    raise
                out.append(render_blocks(notion, uploader, children, slug, math_flag, indent, depth + 1))

    return "\n".join(out)


def find_existing_notion_files(content_root: Path) -> dict[str, Path]:
    """Map notion_id -> existing markdown file path (only files managed by this script)."""
    mapping: dict[str, Path] = {}
    for section in SCAN_SECTIONS:
        sec_dir = content_root / section
        if not sec_dir.exists():
            continue
        for md_file in sec_dir.glob("*.md"):
            if md_file.name == "_index.md":
                continue
            notion_id = read_file_notion_id(md_file)
            if notion_id:
                mapping[notion_id] = md_file
    return mapping


def build_front_matter(
    title: str,
    date_str: str,
    slug: str,
    tags: list[str],
    math_enabled: bool,
    thumbnail_url: str,
    notion_id: str,
    description: str = "",
) -> str:
    lines = [
        "---",
        f"title: {json.dumps(title, ensure_ascii=False)}",
        'author: "magisk"',
        f"date: {json.dumps(date_str, ensure_ascii=False)}",
        f"slug: {json.dumps(slug, ensure_ascii=False)}",
    ]
    if description:
        lines.append(f"description: {json.dumps(description, ensure_ascii=False)}")
    if tags:
        lines.append("tags:")
        for tag in tags:
            lines.append(f"  - {json.dumps(tag, ensure_ascii=False)}")
    if math_enabled:
        lines.append("math: true")
    if thumbnail_url:
        lines.append(f"thumbnail: {json.dumps(thumbnail_url, ensure_ascii=False)}")
    lines.append(f"notion_id: {json.dumps(notion_id, ensure_ascii=False)}")
    lines.append("---")
    return "\n".join(lines)


def main() -> int:
    notion_token = env("NOTION_TOKEN", required=True)
    database_id = env("NOTION_DATABASE_ID", required=True)
    site_base_url = env("SITE_BASE_URL", "https://magiskxzy.org").rstrip("/")
    content_root = Path(env("CONTENT_ROOT", "content/english"))
    dry_run = env("DRY_RUN", "false").lower() in ("1", "true", "yes")

    notion = NotionClient(notion_token)
    uploader = R2Uploader(
        account_id=env("R2_ACCOUNT_ID"),
        access_key_id=env("R2_ACCESS_KEY_ID"),
        secret_access_key=env("R2_SECRET_ACCESS_KEY"),
        bucket=env("R2_BUCKET_NAME", "imgbed"),
        public_base_url=env("R2_PUBLIC_BASE_URL", "https://img.magiskxzy.org"),
        max_width=int(env("WEBP_MAX_WIDTH", "1920")),
        quality=int(env("WEBP_QUALITY", "82")),
        dry_run=dry_run,
    )

    existing_map = find_existing_notion_files(content_root)
    pages = notion.query_published(database_id)
    print(f"Found {len(pages)} Published page(s) in Notion database {database_id}.")

    active_ids: set[str] = set()
    claimed_paths: set[Path] = set()
    synced_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    for page in pages:
        page_id = page["id"]
        props = page.get("properties", {})

        title = plain_text(props.get("Title", {}).get("title", [])).strip()
        if not title:
            print(f"[SKIP] Page {page_id} has empty Title.")
            continue

        sec_prop = props.get("Section", {}).get("select") or {}
        raw_section = (sec_prop.get("name") or DEFAULT_SECTION).strip().lower()
        section = LEGACY_SECTION_MAP.get(raw_section, raw_section)
        if raw_section in LEGACY_SECTION_MAP:
            print(f"[INFO] Mapped legacy section '{raw_section}' -> '{section}' on '{title}'.")
        if section not in VALID_SECTIONS:
            print(f"[WARN] Unknown section '{section}' on '{title}', defaulting to '{DEFAULT_SECTION}'.")
            section = DEFAULT_SECTION

        raw_slug = plain_text(props.get("Slug", {}).get("rich_text", [])).strip()
        base_slug = sanitize_slug(raw_slug, page_id)
        slug, target_path = resolve_safe_slug_and_path(
            content_root, section, base_slug, page_id, claimed_paths
        )

        date_obj = props.get("Date", {}).get("date") or {}
        date_str = (date_obj.get("start") or page.get("created_time", ""))[:10] or synced_iso

        tags = [
            opt.get("name", "").strip()
            for opt in (props.get("Tags", {}).get("multi_select") or [])
            if opt.get("name", "").strip()
        ]

        summary = plain_text(props.get("Summary", {}).get("rich_text", [])).strip()
        math_checked = bool(props.get("Math", {}).get("checkbox", False))
        existing_blog_url = (props.get("Blog URL", {}).get("url") or "").strip()

        # Thumbnail priority: Thumbnail property -> Notion page Cover
        thumb_source = ""
        thumb_files = props.get("Thumbnail", {}).get("files") or []
        if thumb_files:
            thumb_source = extract_file_url(thumb_files[0])
        elif page.get("cover"):
            thumb_source = extract_file_url(page.get("cover"))

        print(f"Syncing [{section}/{slug}] {title}")
        thumbnail_url = uploader.upload_from_url(thumb_source, slug) if thumb_source else ""

        math_flag = [math_checked]
        blocks = notion.list_block_children(page_id)
        body = render_blocks(notion, uploader, blocks, slug, math_flag).strip()

        if summary and "<!--more-->" not in body:
            body = f"{summary}\n\n<!--more-->\n\n{body}" if body else f"{summary}\n\n<!--more-->"

        fm = build_front_matter(
            title=title,
            date_str=date_str,
            slug=slug,
            tags=tags,
            math_enabled=math_flag[0],
            thumbnail_url=thumbnail_url,
            notion_id=page_id,
            description=summary,
        )
        full_md = f"{fm}\n\n{body}\n"

        active_ids.add(page_id)

        old_path = existing_map.get(page_id)
        moved = bool(old_path and old_path.resolve() != target_path.resolve())
        if moved and old_path is not None:
            print(f"  [MOVE] Removing old path {old_path}")
            if not dry_run:
                old_path.unlink(missing_ok=True)

        if dry_run:
            print(f"  [DRY-RUN] Would write {target_path} ({len(full_md.encode('utf-8'))} bytes)")
        else:
            target_path.parent.mkdir(parents=True, exist_ok=True)
            changed = moved or (not target_path.exists()) or (target_path.read_text(encoding="utf-8") != full_md)
            if changed:
                target_path.write_text(full_md, encoding="utf-8")
                print(f"  [WRITE] {target_path}")
            else:
                print(f"  [UNCHANGED] {target_path}")

            blog_url = f"{site_base_url}/{section}/{slug}/"
            if changed or existing_blog_url != blog_url:
                notion.update_sync_metadata(page_id, blog_url, synced_iso)

    # Remove previously Notion-synced files whose Status is no longer Published
    for old_id, old_path in existing_map.items():
        if old_id not in active_ids:
            print(f"Unpublishing removed/drafted Notion post: {old_path}")
            if not dry_run:
                old_path.unlink(missing_ok=True)

    print("Notion sync completed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
