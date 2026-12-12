# Rewrite — Local AI Lyric Scrubber Studio for macOS

**Rewrite** is a native macOS desktop studio (built with **Tauri v2**, **Rust**, **React + TypeScript**, and **Apple Metal–accelerated `llama.cpp`**) designed to forensically scan AI-generated lyrics and rewrite them into authentic, grounded, human-sounding songs — **100% locally and privately on your Mac**.

---

## Key Capabilities

### 1. 6-Layer Forensic Lyric Scanner
Real-time deterministic analysis running on every edit:
- **AI Cliché & Trope Detection**: Flags 180+ high-frequency Suno, Udio, ChatGPT, and Claude lyric tells (*"neon lights"*, *"shadows dance"*, *"whispers in the wind"*, *"tapestry"*, *"symphony"*, *"shattered glass"*, etc.) plus your personal **Banned Words** list.
- **Hidden Watermark & Unicode Scrubber**: Detects and strips zero-width characters (`U+200B`, `U+FEFF`, `U+2060`, Unicode Tags `U+E0000–U+E007F`), Cyrillic/Greek homoglyphs disguised inside Latin lyrics, em-dash punctuation tells, ChatGPT preambles, and verbose Suno/Udio production prompt brackets (`[Chorus: Explosive Synth Pop]`).
- **Syllable Counter & Rhyme Scheme Analyzer**: Live margin gutter displays per-line syllable counts and detected stanza rhyme schemes (`AABB`, `ABAB`, `ABCB`), flagging robotic cadence uniformity and singability spikes.
- **Rhyme Crutch Detector**: Identifies overused AI end-rhyme couplings (`fire/desire`, `night/light`, `pain/rain`, `scars/stars`, `heart/apart`).
- **Originality & Imagery Grounding**: Measures lexical diversity, recycled non-chorus verse lines, and Concrete vs. Abstract imagery balance.
- **Radio-Clean / Explicit Mode**: Optional broadcast-safe flagging and rhyme-preserving clean lyric rewrites.

### 2. Approved Commercial-Safe Local AI (GitHub + Hugging Face)
Every built-in model is released under the permissive **Apache 2.0** license (commercially cleared for creative writing & distribution) and verified against official **Hugging Face LFS SHA-256 checksums**:
- **Qwen3 8B Lyricist** (`Qwen/Qwen3-8B-GGUF` · Apache 2.0 · 4.68 GB) — *Recommended for 16 GB Macs*
- **Mistral NeMo 12B** (`bartowski/Mistral-Nemo-Instruct-2407-GGUF` · Apache 2.0 · 6.96 GB) — *Warm, organic creative voice*
- **Qwen3 4B Fast** (`Qwen/Qwen3-4B-GGUF` · Apache 2.0 · 2.33 GB) — *8 GB MacBook Air & rapid line alternatives*
- **Qwen3 14B Studio Master** (`Qwen/Qwen3-14B-GGUF` · Apache 2.0 · 8.38 GB) — *24 GB+ Apple Silicon Pro/Max*
- **Qwen2.5 7B Instruct** (`bartowski/Qwen2.5-7B-Instruct-GGUF` · Apache 2.0 · 4.36 GB) — *Strict format compliance*
- **Qwen3 1.7B Ultra-Light** (`Qwen/Qwen3-1.7B-GGUF` · Apache 2.0 · 1.71 GB) — *High-precision Q8 battery mode*

Includes:
- **One-click Metal Runtime Installer**: Pulls the official MIT-licensed `llama-server` release directly from [`ggml-org/llama.cpp`](https://github.com/ggml-org/llama.cpp/releases) for Apple Silicon (`arm64`) or Intel (`x64`) — no Homebrew or terminal required.
- **Custom Hugging Face Repo Explorer with Commercial License Gate**: Paste any Hugging Face GGUF repository ID to inspect its license before downloading.
- **Local `.gguf` Import** & optional **Ollama / LM Studio** local endpoint bridge.

### 3. Songwriting Studio Workflow
- **Surgical 3-Alternative Line Rewriter**: Click any line or flagged cliché to generate 3 meter-matched alternatives (*Concrete & Grounded*, *Subtle & Poetic*, *Conversational Hook*).
- **Line Locking**: Pin favorite lines verbatim so full-song AI scrubs never alter them.
- **Side-by-Side Diff Studio**: Word-level diffing with Before/After AI Risk delta scorecard and individual line accept/reject controls.
- **Bundled SQLite Song Library & Revision History**: Searchable project library, drag-and-drop `.txt`/`.md`/`.lrc`/`.chordpro` import, automatic pre-scrub snapshots, and 1-click restore.
- **Studio Export Suite**: Export clean `.txt`, `.md`, synced `.lrc`, `.json` Scrub Certificate, or printable HTML/PDF **Scrub Audit Report**.

---

## Building on macOS

### Prerequisites
- macOS 13+ (Apple Silicon recommended for Metal GPU acceleration)
- [Node.js 22+](https://nodejs.org/)
- [Rust toolchain](https://rustup.rs/) + Xcode Command Line Tools (`xcode-select --install`)

### Development
```bash
npm install
npm run tauri:dev
```

### Build `.app` and `.dmg` Installer
```bash
npm run tauri:build:macos
```
Outputs are written to `src-tauri/target/release/bundle/macos/Rewrite.app` and `src-tauri/target/release/bundle/dmg/Rewrite_1.0.0_*.dmg`.

Automated macOS `arm64` + `x64` builds are also configured in `.github/workflows/build-macos.yml`.

### Running Tests
```bash
npm run typecheck
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```