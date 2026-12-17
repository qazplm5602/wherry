import {defaultT} from "./i18n.js";
import {buildVars, parseServerOutput, requireFinished, runServerScript} from "./ssh.js";
import {StepStop} from "./stop.js";

const ROLLBACK_PREFIX = "rollback_";

const LIST_SCRIPT = `set -u
NOW=$(date +%Y%m%d%H%M%S)
echo "NOW=$NOW"
for entry in "$BACKUP_DIR"/*; do
    if [ -e "$entry" ]; then
        echo "ENTRY=$(basename -- "$entry")"
    fi
done
exit 0
`;

export function parseBackupName(entryName) {
    const index = entryName.lastIndexOf("_");
    if (index <= 0) {
        return null;
    }
    const head = entryName.slice(0, index);
    const timestamp = entryName.slice(index + 1);
    if (!/^[0-9]{14}$/.test(timestamp)) {
        return null;
    }
    if (head.startsWith(ROLLBACK_PREFIX)) {
        const baseName = head.slice(ROLLBACK_PREFIX.length);
        if (baseName === "") {
            return null;
        }
        return {name: entryName, prefix: head, baseName, timestamp, isRollback: true};
    }
    return {name: entryName, prefix: head, baseName: head, timestamp, isRollback: false};
}

function stampToSeconds(stamp) {
    const year = stamp.slice(0, 4);
    const rest = stamp.slice(4);
    return Date.UTC(Number(year), Number(rest.slice(0, 2)) - 1, Number(rest.slice(2, 4)),
        Number(rest.slice(4, 6)), Number(rest.slice(6, 8)), Number(rest.slice(8, 10))) / 1000;
}

export function formatAgo(seconds, t = defaultT) {
    const value = Math.max(0, Math.floor(seconds));
    if (value < 60) {
        return t("backups.agoSeconds", {n: value});
    }
    if (value < 3600) {
        return t("backups.agoMinutes", {n: Math.floor(value / 60)});
    }
    if (value < 86400) {
        return t("backups.agoHours", {n: Math.floor(value / 3600)});
    }
    return t("backups.agoDays", {n: Math.floor(value / 86400)});
}

export function computePruneList(entryNames, {prefix, keep}) {
    return entryNames
        .map(parseBackupName)
        .filter(parsed => parsed !== null && parsed.prefix === prefix)
        .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
        .slice(keep)
        .map(parsed => parsed.name);
}

export function selectRollbackBackup(entryNames, {targetBasename, explicitName = null, nowStamp = null, t = defaultT}) {
    let chosen;
    if (explicitName) {
        const parsed = parseBackupName(explicitName);
        if (parsed === null) {
            throw new StepStop({kind: "abort", summary: t("backups.invalidName"), details: [explicitName]});
        }
        if (parsed.baseName !== targetBasename) {
            throw new StepStop({
                kind: "abort",
                summary: t("backups.targetMismatch", {name: explicitName, target: targetBasename}),
            });
        }
        if (!entryNames.includes(explicitName)) {
            throw new StepStop({kind: "abort", summary: t("backups.notFound"), details: [explicitName]});
        }
        chosen = parsed;
    } else {
        chosen = entryNames
            .map(parseBackupName)
            .filter(parsed => parsed !== null && parsed.baseName === targetBasename && !parsed.isRollback)
            .sort((left, right) => right.timestamp.localeCompare(left.timestamp))[0];
        if (!chosen) {
            throw new StepStop({kind: "abort", summary: t("backups.none", {target: targetBasename})});
        }
    }

    const ageText = nowStamp
        ? formatAgo(stampToSeconds(nowStamp) - stampToSeconds(chosen.timestamp), t)
        : "";
    return {name: chosen.name, ageText, explicit: Boolean(explicitName)};
}

export async function listRemoteBackups(ctx) {
    const script = `${buildVars({BACKUP_DIR: ctx.config.backup.dir})}\n${LIST_SCRIPT}`;
    const result = await runServerScript(ctx, script);
    requireFinished(ctx, result);
    const output = parseServerOutput(result.stdout);
    return {entries: output.all("ENTRY"), nowStamp: output.get("NOW") ?? null};
}

export async function pickRollbackTarget(ctx, explicitName) {
    const {entries, nowStamp} = await listRemoteBackups(ctx);
    const targetBasename = ctx.config.target.split("/").filter(Boolean).at(-1);
    return selectRollbackBackup(entries, {targetBasename, explicitName, nowStamp, t: ctx.t});
}
