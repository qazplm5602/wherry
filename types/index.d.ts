export type StepStopKind = "abort" | "fail" | "unknown";

export interface StepStopOptions {
    kind: StepStopKind;
    summary: string;
    details?: string[];
    next?: string;
    commands?: string[];
    logResult?: string;
}

export class StepStop extends Error {
    constructor(options: StepStopOptions);
    kind: StepStopKind;
    summary: string;
    details: string[];
    next?: string;
    commands: string[];
    logResult?: string;
}

export type ArtifactKind = "dir" | "file";
export type ConfigType = "auto" | "dir" | "file";

export interface GitConfig {
    branch: string;
}

export interface HealthConfig {
    command: string;
    timeout?: number;
    interval?: number;
    autoRollback?: boolean;
}

export interface BackupConfig {
    keep?: number;
}

export interface SshConfig {
    host: string;
    port: number | null;
    key: string | null;
}

export interface RawConfig {
    root?: string;
    source: string;
    type?: ConfigType;
    git?: {branch: string};
    build?: string;
    after?: string;
    health?: HealthConfig;
    backup?: BackupConfig;
    ignore?: string | string[];
    log?: {dir?: string; keep?: number};
}

export interface ConfigContext {
    profile: string;
    /** Values from `.env.<profile>` only, without shell variables */
    env: Record<string, string | undefined>;
}

export type ConfigFunction = (context: ConfigContext) => RawConfig | Promise<RawConfig>;

export interface NormalizedConfig {
    root: string;
    source: string;
    type: ConfigType;
    target: string;
    git: GitConfig | null;
    build: string | null;
    after: string | null;
    health: Required<HealthConfig> | null;
    backup: {dir: string; keep: number};
    ignore: string | string[] | null;
    log: {dir: string | null; keep: number | null; remotePath: string | null};
    ssh: SshConfig;
}

export interface ReportPart {
    text: string;
    [key: string]: unknown;
}

export interface Report {
    summary(parts: ReportPart[] | string[]): void;
    detail(line: string): void;
    details(lines: string[]): void;
    warn(line: string, level?: string): void;
}

export interface StepOutcome {
    ok: boolean;
    stop: StepStop | null;
    elapsedMs: number;
}

export interface StepFinishResult {
    commands?: string[];
    warnings?: string[];
}

export interface Step {
    id: string;
    title: string;
    critical: boolean;
    skip?: boolean | ((ctx: FlowContext) => boolean);
    notice?: string;
    run(ctx: FlowContext, report: Report): Promise<{status?: "warn"} | void> | {status?: "warn"} | void;
    onFinish?(ctx: FlowContext, outcome: StepOutcome): Promise<StepFinishResult | void> | StepFinishResult | void;
}

export type Locale = "en" | "ko";
export type Translator = (key: string, vars?: Record<string, string | number>) => string;

export interface FlowContext {
    locale?: Locale;
    t: Translator;
    profile?: string;
    command?: string;
    dryRun?: boolean;
    config?: NormalizedConfig;
    secrets?: string[];
    logFile?: string;
    abortController?: AbortController;
    [key: string]: unknown;
}

export interface StepState {
    title: string;
    status: "pending" | "running" | "done" | "warn" | "failed" | "skipped";
    summary: unknown[];
    detailLines: string[];
    warnings: {line: string; level: string}[];
    startedAt: number | null;
    endedAt: number | null;
}

export interface FlowState {
    header: {profile: string | null; command: string; dryRun: boolean; remote?: boolean; target?: string};
    steps: StepState[];
    result: ResultView | null;
    mode?: "confirm" | "steps";
    confirm?: PreflightView | null;
}

export interface FlowCounts {
    passed: number;
    warned: number;
    failed: number;
    skipped: number;
}

export interface FlowFailure {
    title: string;
    stop: StepStop;
}

export interface FlowResult {
    ok: boolean;
    stop: StepStop | null;
    counts: FlowCounts;
    failures: FlowFailure[];
    elapsedMs: number;
    finishCommands: string[];
    finishWarnings: string[];
}

export interface ConfirmRow {
    label: string;
    parts: (string | {text: string; tone: string})[];
    extra?: (string | {text: string; tone: string})[][];
}

export interface PreflightView {
    rows: ConfirmRow[];
    prompt: (string | {text: string; tone: string})[];
}

export interface Renderer {
    start(state: FlowState): void;
    update(state: FlowState): void;
    renderPromptLine(): string;
    countInputLine(): void;
    stop(): void;
}

export interface ConfirmationAnswer {
    answer: string | null;
    reason: "non-tty" | "interrupt" | null;
}

export interface RunOptions {
    command?: "deploy" | "rollback" | "doctor";
    profile?: string | null;
    targetBackup?: string | null;
    dryRun?: boolean;
    remote?: boolean;
    cwd?: string;
    configPath?: string;
    locale?: string;
    confirm?: boolean;
    renderer?: Partial<Renderer>;
    askConfirm?: (promptText: string) => Promise<ConfirmationAnswer> | ConfirmationAnswer;
}

export interface DoctorOptions {
    profile?: string | null;
    remote?: boolean;
    cwd?: string;
    configPath?: string;
    locale?: string;
    renderer?: Partial<Renderer>;
}

export interface ResultView {
    badge: string;
    tone: "green" | "yellow" | "red" | "gray";
    message: string;
    elapsedMs: number | null;
    lines: {label: string; text: string; tone?: string}[];
}

export interface RunResult {
    ok: boolean;
    cancelled: boolean;
    result: ResultView | null;
    stop: StepStop | null;
}

export function run(options?: RunOptions): Promise<RunResult>;
export function deploy(options?: Omit<RunOptions, "command" | "dryRun">): Promise<RunResult>;
export function dryRun(options?: Omit<RunOptions, "command" | "dryRun">): Promise<RunResult>;
export function rollback(options?: Omit<RunOptions, "command" | "dryRun">): Promise<RunResult>;
export function doctor(options?: DoctorOptions): Promise<RunResult>;
export function createDoctorFlow(options?: {profile?: string | null; remote?: boolean}, t?: Translator): Step[];
