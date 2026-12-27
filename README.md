# LexiTrace（词迹）

**AI-Native Intensive English Reader & Contextual Personal Knowledge Base.**  
开源的本地优先（Local-First）AI 英文精读与个人知识库——让每一个生词、长难句与 AI 伴读思考，都能顺着语境痕迹一键跳回原文出处。

---

## Core Features

- **Editorial Dual-Tab Reader（「原文 | 讲解」）**
  - Clean white-paper serif reading view with golden vocabulary underlines and sky-blue long-sentence underlines.
  - One-click switch to **Bilingual Study Guide** (`讲解`): intro summary, guided reading questions, paragraph-by-paragraph bilingual translation, plus footer **Key Vocabulary**, **Long-Sentence Breakdowns**, and **Further Reading**.
  - Built-in TTS audio bar with play/pause, paragraph skip, and `0.8x–1.5x` speed control.
- **Built-in Cross-Platform Offline Dictionary + AI Context（内置全平台离线词典 + AI 语境）**
  - Ships with a compact **MIT-licensed ECDICT core dictionary** (`54,000+` core words / `86,000+` inflected forms in `dictionaries/ecdict-core.json.gz`, 3.6 MB) — works **0ms offline on Windows, macOS, and Linux** out of the box with phonetics, bilingual definitions, Oxford 3000 badge, Collins stars, and exam tags (`CET4/6, IELTS, TOEFL, GRE`).
  - Automatically enriches with native macOS Dictionary (Oxford bilingual examples) on macOS, plus online fallback for rare words.
- **Contextual Word Tracing（词卡跨文章原位回溯）**
  - Select any English word or difficult sentence to get instant contextual AI translation & grammar breakdown.
  - Every saved word card aggregates all sentences across every article where you encountered it—click **「跳回原文」** to jump right back to the exact paragraph with a highlight flash.
- **Automatic Lookup History & Reading Footprints（查词历史与断点续读）**
  - Every AI lookup (including phonetics, contextual translation, grammar note, and source sentence) is automatically persisted with lookup frequency badges.
  - Passive reading progress & duration tracking with one-click resume.
- **12 Built-in AI Reading Skills + Custom Skills（12 项经典阅读法技能）**
  - **速览框架**: 3 分钟检视阅读 · 金字塔逻辑树 · SQ3R 预习提问
  - **深度吃透**: 费曼类比讲解 · 第一性原理拆解 · 苏格拉底追问
  - **批判落地**: 魔鬼代言人挑刺 · RIA 拆书行动清单 · 讲给同事听（60秒口播）
  - **英语专项**: 地道表达与词伙 · 长难句解剖室 · 中译英逆向仿写
  - Plus **Custom Skills** (`+ 自定义`) saved to your local knowledge base.
- **Dual-Engine AI: Local Subscription CLIs + HTTP APIs**
  - Route quick word lookups to a fast HTTP API (Gemini / OpenAI / DeepSeek / OpenAI-compatible) while routing deep companion chat, bilingual guides, and summaries to your **local subscription CLIs**:
    - **Antigravity CLI (`agy`)**
    - **OpenAI Codex CLI (`codex`)**
    - **Google Gemini CLI (`gemini`)**
    - **Claude Code CLI (`claude`)**
- **Library, web pages and HTML（文库、网页和本地 HTML）**
  - In 文库, choose 导入网页 for a public page (up to 3 MiB) or HTML to drop a local `.html` or `.htm` file (up to 8 MiB). Preview the extracted article, edit its metadata, then choose 保存并阅读. Use the clipper for login-only or script-rendered content.
  - Local HTML is parsed in the browser. The reader stores article blocks and embedded raster images, skips scripts and external file resources, and uses the existing storage and sync settings on save.
  - Click a column header to sort, search by title, original URL or filename, and select rows to bookmark or delete the current results. Switch between list and grid with the view controls.
- **Markdown Folder Sync & Spaced Repetition**
  - Import via URL extraction, direct paste, `.md` upload, or one-click local Markdown folder sync.
  - Built-in Cornell Notes (with hide-answers self-test & AI Feynman feedback), AI Concept Bank, and 1/3/7/14/30-day SRS Review Center.

---

## Quick Start

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), click **「AI 设置与导出」** in the bottom-left sidebar to connect your preferred **Local CLI** or **HTTP API**.

---

## Privacy & Cloud Sync

- **Local-First by default**: Without signing in, all notes, vocabulary cards, lookup history, and settings are stored locally in `data/knowledge-db.json` (git-ignored).
- **Supabase Cloud Sync (Auth + RLS + Local Mirror)**:
  - Run `supabase/schema.sql` in your Supabase project to create the 9 knowledge tables with strict per-user Row Level Security (`auth.uid() = user_id`).
  - Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `.env.local` (or Vercel Environment Variables).
  - Sign in via the sidebar **「登录云同步」** button to sync across devices and Vercel; local `data/knowledge-db.json` stays automatically mirrored as an offline backup, while AI API keys and local CLI paths remain local-only in `data/local-settings.json`.
