export type Id = string;
export type Transition = 'cut' | 'fade' | 'black';
export type EndBehaviour = 'hold' | 'black' | 'loop' | 'next';
/** all: every track, again and again. list: every track once. one: this track, again and again. single: this track once. */
export type MusicMode = 'all' | 'list' | 'one' | 'single';
export type Shape = 'normal' | 'squeezed';
export type LogoFit = 'cover' | 'contain' | 'small';
export type PanicMode = 'black-silent' | 'black-music' | 'logo-silent' | 'logo-music';

/** One file stored inside a project folder. `path` is relative, uses "/", and is always safe on both systems. */
export interface Asset {
  id: Id;
  name: string; // what the user called it, may be Arabic
  path: string;
  size: number;
  sha256: string;
  kind: 'video' | 'image' | 'audio' | 'pdf';
  duration?: number;
  hasAudio?: boolean;
  /** dB to add at playback so every file sounds equally loud. */
  gainDb?: number;
  /** Set when the file plays badly or not at all: a message key from the language file. */
  problem?: 'needsConvert' | 'unreadable';
  thumb?: string;
  /** Path of the untouched original when this file was converted. */
  original?: string;
}

export interface Slide { asset: Id; title: string; notes: string }

interface Base {
  id: Id;
  title: string;
  notes: string;
  transition: Transition;
  volume: number; // 0-100
  end: EndBehaviour;
  duck: boolean;
  /** The operator accepted that this item needs internet. */
  accepted?: boolean;
}
export interface VideoItem extends Base { type: 'video'; asset: Id; fit: 'contain' | 'cover' }
export interface DeckItem extends Base {
  type: 'deck';
  source: 'photos' | 'pdf' | 'images' | 'ppt';
  slides: Slide[];
  interval: number | null; // seconds, null = manual
  fit: 'contain' | 'cover';
  pdf?: Id;
}
export interface DeckReport {
  testedAt: number;
  presenter: boolean;
  exactResume: boolean;
  checks: { id: string; ok: boolean; expected?: string; actual?: string; slide?: number }[];
  errors: string[];
  external: string[];
}
export interface HtmlItem extends Base {
  type: 'html';
  dir: string; // relative folder holding this item's files and nothing else
  entry: string;
  backup?: { dir: string; entry: string; notes: { title: string; notes: string }[]; report?: DeckReport; thumbs: string[]; sharp?: boolean };
  slides: { title: string; notes: string }[];
  thumbs: string[];
  /** Full HD pictures exist beside the small ones, under the same names with .big. */
  sharp?: boolean;
  report?: DeckReport;
  /** The last converted file that failed. It never replaced the working one. */
  attempt?: DeckReport;
  /** Hash of every file in the folder, to notice damage. */
  digest?: string;
  external: string[];
}
export type Offline = { kind: 'video'; asset: Id } | { kind: 'deck'; slides: Slide[]; pdf?: Id };
export interface CanvaItem extends Base { type: 'canva'; url: string; offline?: Offline; stale: boolean; online: boolean; fit: 'contain' | 'cover' }
export interface WebItem extends Base { type: 'web'; url: string; fallback?: Offline; fit: 'contain' | 'cover' }
export type Item = VideoItem | DeckItem | HtmlItem | CanvaItem | WebItem;

export interface Settings {
  /** Only the second half still counts: whether music goes on while the screen is hidden. */
  panic: PanicMode;
  /** How the logo sits on the big screen. */
  logoFit?: LogoFit;
  logo?: Id;
  duckAmount: number; // 0-100, how far music drops
  /** `mode` came with version 1.1. Older shows only have `loop`. */
  music: { loop: boolean; fade: number; mode?: MusicMode };
  display?: { id: number; label: string; width: number; height: number };
}
export interface Project {
  v: 1;
  id: Id;
  name: string;
  createdAt: number;
  openedAt: number;
  items: Item[];
  music: Id[];
  assets: Record<Id, Asset>;
  settings: Settings;
}
export interface ProjectSummary { id: Id; name: string; items: number; openedAt: number; thumb?: string; check?: 'ready' | 'issues' | 'unchecked'; crashed?: boolean }

export interface Place { itemId: Id; slide: number }
export interface ShowState {
  v: 1;
  projectId: Id;
  /** True from Start until the operator ends the show. Still true at launch means the app died. */
  active: boolean;
  live: Place | null;
  pos: number;
  playing: boolean;
  /** The live item finished and its end behaviour is black. */
  endedBlack: boolean;
  history: (Place & { pos: number })[];
  panic: boolean;
  /** What hides the big screen while `panic` is on. */
  look?: 'black' | 'logo' | 'test';
  music: { index: number; pos: number; playing: boolean };
  vol: { music: number; item: number; master: number; muted: boolean };
  fallback: Record<Id, boolean>;
  html: Record<Id, unknown>;
  showElapsed: number; // seconds
  itemElapsed: number;
  savedAt: number;
  outputMode?: 'screen' | 'window';
}
export interface Volatile {
  preview: Place | null;
  digits: string;
  interact: boolean;
  unlocked: boolean;
  hint: string | null;
}
export interface Engine { show: ShowState; ui: Volatile }

export type Tag = 'ok' | 'net' | 'old' | 'bad';
export type OutputStatus = 'off' | 'connected' | 'disconnected' | 'window';

export interface CheckResult { id: string; level: 'ok' | 'warn' | 'net' | 'bad'; title: string; detail: string; itemId?: Id; fix?: 'convert' | 'accept' | 'addCopy' | 'display' | 'retest' | 'copyLocal' }
export interface CheckReport { at: number; fingerprint: string; results: CheckResult[] }
/** `row` is set while a new file is on its way, so it can be listed at once. */
export interface Job { id: string; label: string; progress: number; note?: string; cancellable: boolean; itemId?: Id; row?: { title: string; kind: string } }
export interface DisplayInfo { id: number; label: string; width: number; height: number; primary: boolean; current: boolean }

/** Everything the operator window needs to draw itself. */
/** page: a newer version exists, but this copy has to be replaced by hand. */
export type UpdateState = { kind: 'idle' | 'looking' | 'latest' | 'failed' } | { kind: 'loading'; version: string; percent: number } | { kind: 'ready' | 'page'; version: string };
export interface Snapshot {
  version: string;
  update: UpdateState;
  screen: 'home' | 'prepare' | 'show' | 'recover';
  projects: ProjectSummary[];
  project: Project | null;
  engine: Engine | null;
  tags: Record<Id, Tag>;
  output: { status: OutputStatus; display: DisplayInfo | null; loading: boolean; error: string | null; /** The item guests really see, which can lag behind while the next one opens or fails. */ itemId: Id | null };
  displays: DisplayInfo[];
  check: CheckReport | null;
  checkStale: boolean;
  checking: boolean;
  jobs: Job[];
  canUndo: boolean;
  canRedo: boolean;
  duration: number;
  musicDuration: number;
  ducked: boolean;
  online: boolean;
  /** The live page stopped answering. */
  stuck: boolean;
  /** Websites opened ahead of time. */
  sites: Record<Id, 'loading' | 'ready' | 'failed'>;
  canva: { open: boolean; windows: number } | null;
  shortcuts: Record<string, string>;
  zoom: number;
  /** squeezed: a 4:3 screen fed by something that takes 16:9 and presses it together. Belongs to this computer, not to a show. */
  shape: Shape;
  theme: 'light' | 'dark' | 'auto';
  toast: { text: string; kind: 'info' | 'error'; at: number } | null;
}
