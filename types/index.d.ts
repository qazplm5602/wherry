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
    dir?: string;
    keep?: number;
}

export interface SshConfig {
    host: string;
    port: number | null;
    key: string | null;
}

export interface RawConfig {
    source: string;
    type?: ConfigType;
    target?: string;
    git?: {branch: string};
    build?: string;
    after?: string;
    health?: HealthConfig;
    backup?: BackupConfig;
    ignore?: string | string[];
}

export interface NormalizedConfig {
    source: string;
    type: ConfigType;
    target: string;
    git: GitConfig | null;
    build: string | null;
    after: string | null;
    health: Required<HealthConfig> | null;
    backup: {dir: string; keep: number};
    ignore: string | string[] | null;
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
    run(ctx: FlowContext, report: Report): Promise<void> | void;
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
    status: "pending" | "running" | "done" | "failed" | "skipped";
    summary: unknown[];
    subLines: string[];
    warnings: {line: string; level: string}[];
    startedAt: number | null;
    endedAt: number | null;
}

export interface FlowState {
    header: {profile: string; command: string; dryRun: boolean};
    steps: StepState[];
    result: FlowResult | null;
}

export interface FlowResult {
    ok: boolean;
    stop: StepStop | null;
    elapsedMs: number;
    finishCommands: string[];
    finishWarnings: string[];
}
