export type SongStatus = "Draft" | "Scanning" | "Scrubbed" | "Studio Ready";

export type ScrubIntensity = "light" | "balanced" | "deep";

export type ViewId = "workbench" | "diff" | "vault" | "settings";

export type IssueCategory =
  | "cliche"
  | "rhyme_crutch"
  | "watermark"
  | "artifact"
  | "cadence"
  | "originality"
  | "profanity";

export type IssueSeverity = "critical" | "warning" | "info";

export interface SongRecord {
  id: string;
  title: string;
  artist: string;
  genre: string;
  status: SongStatus;
  originalLyrics: string;
  currentLyrics: string;
  lockedLines: number[];
  notes: string;
  tags: string[];
  aiRiskScore: number;
  createdAt: string;
  updatedAt: string;
}

export interface RevisionRecord {
  id: string;
  songId: string;
  label: string;
  lyrics: string;
  aiRiskScore: number;
  modelUsed: string;
  createdAt: string;
}

export interface AppSettings {
  theme: "dark" | "light";
  editorFont: "serif" | "sans" | "mono";
  defaultIntensity: ScrubIntensity;
  defaultGenre: string;
  activeModelId: string | null;
  customBannedWords: string[];
  customVoiceNotes: string;
  gpuLayers: number;
  contextSize: number;
  temperature: number;
  autoScrubWatermarks: boolean;
  radioCleanDefault: boolean;
  useExternalServer: boolean;
  externalServerUrl: string;
  externalServerModel: string;
}

export interface SystemCapabilities {
  os: string;
  arch: string;
  isAppleSilicon: boolean;
  metalSupported: boolean;
  totalMemoryGb: number;
  availableMemoryGb: number;
  cpuCores: number;
  cpuBrand: string;
  recommendedTier: "light" | "balanced" | "studio";
  recommendedModelId: string;
  appDataDir: string;
  modelsDir: string;
  runtimeDir: string;
}

export interface ModelCatalogEntry {
  id: string;
  name: string;
  family: string;
  parameters: string;
  quantization: string;
  repoId: string;
  filename: string;
  downloadUrl: string;
  license: string;
  licenseApproved: boolean;
  licenseNote: string;
  sizeBytes: number;
  sha256: string;
  minRamGb: number;
  tier: "light" | "balanced" | "studio";
  recommended: boolean;
  description: string;
  strengths: string[];
  source: "huggingface-curated" | "huggingface-custom" | "local-import";
  installed: boolean;
  localPath: string | null;
  sha256Verified: boolean;
  fitsHardware: boolean;
}

export interface DownloadProgressEvent {
  modelId: string;
  downloadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number;
  status: "downloading" | "verifying" | "completed" | "cancelled" | "error";
  message?: string | null;
}

export interface HfGgufFile {
  filename: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
  quantization: string;
}

export interface HfRepoInspection {
  repoId: string;
  license: string;
  licenseApproved: boolean;
  licenseVerdict: string;
  downloads: number;
  likes: number;
  files: HfGgufFile[];
}

export interface RuntimeStatus {
  binaryInstalled: boolean;
  binaryPath: string | null;
  binarySource: "managed" | "system-path" | "not-installed";
  serverRunning: boolean;
  port: number | null;
  activeModelId: string | null;
  activeModelName: string | null;
  metalAccelerated: boolean;
  lastError: string | null;
}

export interface RuntimeInstallProgress {
  stage: "resolving" | "downloading" | "extracting" | "completed" | "error";
  progressPct: number;
  releaseTag?: string | null;
  message: string;
}

export interface ScrubIssue {
  id: string;
  lineIndex: number; // 0-based
  startCol: number;
  endCol: number;
  matchedText: string;
  category: IssueCategory;
  severity: IssueSeverity;
  title: string;
  explanation: string;
  suggestion?: string;
}

export interface AnalyzedLine {
  lineIndex: number;
  text: string;
  isBlank: boolean;
  isSectionHeader: boolean;
  sectionName: string | null;
  syllables: number;
  wordCount: number;
  rhymeKey: string | null;
  rhymeLabel: string | null; // A, B, C, etc.
  issues: ScrubIssue[];
}

export interface StanzaSummary {
  index: number;
  label: string;
  startLine: number;
  endLine: number;
  rhymeScheme: string;
  avgSyllables: number;
  syllableSpread: number;
  lineCount: number;
}

export interface CategoryScore {
  category: IssueCategory;
  label: string;
  count: number;
  riskPoints: number;
}

export interface ForensicScanResult {
  aiRiskScore: number; // 0 (pure human) to 100 (heavily synthetic AI)
  humanNaturalnessScore: number; // 100 - aiRiskScore
  verdict: "Studio Clean" | "Minor AI Tells" | "Needs Scrubbing" | "High AI Fingerprint";
  lines: AnalyzedLine[];
  stanzas: StanzaSummary[];
  issues: ScrubIssue[];
  categoryBreakdown: CategoryScore[];
  metrics: {
    totalLines: number;
    lyricLines: number;
    wordCount: number;
    uniqueWords: number;
    lexicalDiversity: number; // 0..100
    concreteImageryRatio: number; // 0..100
    watermarkCount: number;
    homoglyphCount: number;
    artifactCount: number;
    clicheCount: number;
    rhymeCrutchCount: number;
    profanityCount: number;
    cadenceIssueCount: number;
    duplicateLineCount: number;
  };
}

export interface ScrubConfig {
  intensity: ScrubIntensity;
  genre: string;
  preserveStructure: boolean;
  matchSyllables: boolean;
  keepRhymeScheme: boolean;
  radioClean: boolean;
  stripStyleTags: boolean;
  normalizePunctuation: boolean;
  voiceNotes: string;
  bannedWords: string[];
  lockedLines: number[];
}

export interface LineAlternative {
  style: string;
  text: string;
  syllables: number;
  rationale: string;
}

export interface AiRewriteResponse {
  requestId: string;
  content: string;
  tokensGenerated: number;
  elapsedMs: number;
  modelLabel: string;
}

export interface SanitizeReport {
  cleanedText: string;
  totalRemoved: number;
  watermarksRemoved: number;
  homoglyphsFixed: number;
  aiHeadersNormalized: number;
  smartPunctuationNormalized: number;
}

export interface ToastMessage {
  id: string;
  tone: "info" | "success" | "warning" | "error";
  title: string;
  detail?: string;
}
