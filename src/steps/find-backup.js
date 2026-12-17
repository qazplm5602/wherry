import {basename} from "node:path/posix";
import {pickRollbackTarget} from "../lib/backups.js";
import {buildVars, requireFinished, runServerScript} from "../lib/ssh.js";
import {StepStop} from "../lib/stop.js";

const COPY_SCRIPT = `set -u
rm -rf -- "$TARGET.tmp"
cp -a -- "$BACKUP_DIR/$TARGET_NAME" "$TARGET.tmp"
rc=$?
if [ $rc -ne 0 ] || [ ! -e "$TARGET.tmp" ]; then
    echo "ERR=copy"
    exit 0
fi
echo "OK=1"
`;

export const findBackupStep = {
    id: "find-backup",
    title: "Find backup",
    critical: false,
    async run(ctx, report) {
        const selectedBackup = await pickRollbackTarget(ctx, ctx.targetBackup);
        const confirmedName = ctx.rollbackTarget?.name ?? ctx.targetBackup;
        if (confirmedName && selectedBackup.name !== confirmedName) {
            throw new StepStop({kind: "abort", summary: ctx.t("findBackup.changed"), details: [selectedBackup.name]});
        }

        const vars = buildVars({BACKUP_DIR: ctx.config.backup.dir, TARGET_NAME: selectedBackup.name, TARGET: ctx.config.target});
        const script = `${vars}\n${COPY_SCRIPT}`;
        const result = await runServerScript(ctx, script);
        requireFinished(ctx, result);
        if (!result.stdout.includes("OK=1")) {
            throw new StepStop({kind: "fail", summary: ctx.t("findBackup.copyFailed", {name: basename(selectedBackup.name)})});
        }

        ctx.rollbackFrom = selectedBackup.name;
        report.summary([selectedBackup.name, selectedBackup.ageText].filter(Boolean));
    },
};
