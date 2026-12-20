import {defaultTranslator} from "./lib/i18n.js";
import {afterStep} from "./steps/after.js";
import {backupDeployStep, backupRollbackStep} from "./steps/backup.js";
import {buildStep} from "./steps/build.js";
import {
    doctorConfigStep,
    doctorGitStep,
    doctorNodeStep,
    doctorRemotePathsStep,
    doctorRemoteRsyncStep,
    doctorRemoteSshStep,
    doctorRemoteStateStep,
    doctorRsyncStep,
    doctorSshStep,
} from "./steps/doctor.js";
import {findBackupStep} from "./steps/find-backup.js";
import {gitDryRunStep, gitStep} from "./steps/git.js";
import {healthStep} from "./steps/health.js";
import {inspectStep, prepareStep} from "./steps/prepare.js";
import {swapStep} from "./steps/swap.js";
import {uploadDryRunStep, uploadStep} from "./steps/upload.js";
import {verifyArtifactStep} from "./steps/verify-artifact.js";

function createSkippedStep(id, t) {
    return {id, title: t(`step.${id}`), critical: false, skip: true, async run() {}};
}

function localizeSteps(steps, t) {
    return steps.map(step => ({...step, title: t(`step.${step.id}`)}));
}

export function createDeployFlow(t = defaultTranslator) {
    return localizeSteps([
        gitStep, buildStep, verifyArtifactStep, prepareStep, uploadStep, backupDeployStep, swapStep, afterStep, healthStep,
    ], t);
}

export function createDryRunFlow(t = defaultTranslator) {
    return [
        ...localizeSteps([gitDryRunStep, buildStep, verifyArtifactStep, inspectStep, uploadDryRunStep], t),
        createSkippedStep("backup", t),
        createSkippedStep("swap", t),
        createSkippedStep("after", t),
        createSkippedStep("health", t),
    ];
}

export function createRollbackFlow(t = defaultTranslator) {
    return localizeSteps([prepareStep, findBackupStep, backupRollbackStep, swapStep, afterStep, healthStep], t);
}

export function createDoctorFlow({profile = null, remote = false} = {}, t = defaultTranslator) {
    const steps = [
        doctorNodeStep,
        ...(profile ? [doctorConfigStep] : []),
        doctorGitStep,
        doctorSshStep,
        doctorRsyncStep,
    ];
    if (remote) {
        steps.push(doctorRemoteSshStep, doctorRemoteRsyncStep, doctorRemotePathsStep, doctorRemoteStateStep);
    }
    return localizeSteps(steps, t);
}
