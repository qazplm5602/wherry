import {basename} from "node:path/posix";
import {buildVars, parseServerOutput, requireFinished, runServerScript} from "../lib/ssh.js";
import {StepStop} from "../lib/stop.js";

const STAMP_GLOB = "[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]";

const BACKUP_SCRIPT = `set -u
if [ ! -e "$TARGET" ]; then
    echo "SKIPPED=1"
    exit 0
fi

NAME="$PREFIX"_"$(date +%Y%m%d%H%M%S)"
cp -a -- "$TARGET" "$BACKUP_DIR/$NAME"
rc=$?
if [ $rc -ne 0 ] || [ ! -e "$BACKUP_DIR/$NAME" ]; then
    echo "ERR=copy"
    exit 0
fi
echo "NAME=$NAME"

total=0
for path in "$BACKUP_DIR"/*; do
    [ -e "$path" ] || [ -L "$path" ] || continue
    entry=\${path##*/}
    case "$entry" in
        "$PREFIX"_${STAMP_GLOB}) total=$((total + 1));;
    esac
done

excess=$((total - KEEP))
i=0
for path in "$BACKUP_DIR"/*; do
    [ "$i" -lt "$excess" ] || break
    [ -e "$path" ] || [ -L "$path" ] || continue
    entry=\${path##*/}
    case "$entry" in
        "$PREFIX"_${STAMP_GLOB})
            i=$((i + 1))
            rm -rf -- "$path"
            [ $? -ne 0 ] && echo "PRUNE_FAIL=$entry"
            ;;
    esac
done
exit 0
`;

// Prune uses the same rule as computePruneList: exact prefix match, keep newest (glob order is ascending, fixed-width timestamps)
function createBackupRunner(mode) {
    return async function run(ctx, report) {
        const targetBaseName = basename(ctx.config.target);
        const prefix = mode === "rollback" ? `rollback_${targetBaseName}` : targetBaseName;
        const vars = buildVars({
            TARGET: ctx.config.target,
            BACKUP_DIR: ctx.config.backup.dir,
            PREFIX: prefix,
            KEEP: ctx.config.backup.keep,
        });
        const script = `${vars}\n${BACKUP_SCRIPT}`;

        const result = await runServerScript(ctx, script, {detached: true});
        requireFinished(ctx, result, {critical: true});
        const output = parseServerOutput(result.stdout);

        if (output.get("ERR") === "copy" || result.code !== 0) {
            throw new StepStop({kind: "fail", summary: ctx.t("backup.failed")});
        }
        const name = output.get("NAME");
        if (name) {
            ctx.backupName = name;
            report.summary([name]);
        } else {
            report.summary([ctx.t("backup.skipped")]);
        }
        for (const failed of output.all("PRUNE_FAIL")) {
            report.warn(ctx.t("backup.pruneFailed", {name: failed}));
        }
    };
}

export const backupDeployStep = {
    id: "backup",
    title: "Backup",
    critical: true,
    run: createBackupRunner("deploy"),
};

export const backupRollbackStep = {
    id: "backup",
    title: "Backup",
    critical: true,
    run: createBackupRunner("rollback"),
};
