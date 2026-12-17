import {buildVars, formatSshCommand, parseServerOutput, requireFinished, runServerScript} from "../lib/ssh.js";
import {StepStop} from "../lib/stop.js";

const SWAP_SCRIPT = `set -u
if [ ! -e "$TMP" ]; then
    echo "ERR=notmp"
    exit 0
fi

if [ -e "$TARGET" ]; then
    mv -- "$TARGET" "$OLD"
    if [ $? -ne 0 ]; then
        echo "ERR=moveold"
        exit 0
    fi
fi

mv -- "$TMP" "$TARGET"
if [ $? -ne 0 ]; then
    if [ -e "$OLD" ]; then
        mv -- "$OLD" "$TARGET"
        if [ $? -eq 0 ]; then
            echo "ERR=swap-restored"
        else
            echo "ERR=swap-broken"
        fi
    else
        echo "ERR=swap"
    fi
    exit 0
fi

rm -rf -- "$OLD"
[ $? -ne 0 ] && echo "WARN=cleanup"
echo "OK=1"
exit 0
`;

export const swapStep = {
    id: "swap",
    title: "Swap",
    critical: true,
    async run(ctx, report) {
        const vars = buildVars({
            TARGET: ctx.config.target,
            TMP: `${ctx.config.target}.tmp`,
            OLD: `${ctx.config.target}.old`,
        });
        const script = `${vars}\n${SWAP_SCRIPT}`;

        const result = await runServerScript(ctx, script, {detached: true});
        requireFinished(ctx, result, {critical: true});
        const output = parseServerOutput(result.stdout);
        const error = output.get("ERR");

        if (error === "notmp") {
            throw new StepStop({kind: "fail", summary: ctx.t("swap.noTmp")});
        }
        if (error === "swap-broken") {
            throw new StepStop({
                kind: "unknown",
                summary: ctx.t("swap.broken"),
                next: ctx.t("swap.manualRecover"),
                commands: [formatSshCommand(ctx.config.ssh, ["mv", "--", `${ctx.config.target}.old`, ctx.config.target])],
            });
        }
        if (error) {
            throw new StepStop({kind: "fail", summary: ctx.t(error === "swap-restored" ? "swap.restored" : "swap.failed")});
        }
        if (output.get("OK") !== "1") {
            throw new StepStop({kind: "fail", summary: ctx.t("swap.failed")});
        }
        if (output.get("WARN") === "cleanup") {
            report.warn(ctx.t("swap.cleanupFailed"));
        }
    },
};
