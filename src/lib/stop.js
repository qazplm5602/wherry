export class StepStop extends Error {
    constructor({kind, summary, details = [], next, commands = [], logResult}) {
        super(summary);
        this.kind = kind;
        this.summary = summary;
        this.details = details;
        this.next = next;
        this.commands = commands;
        this.logResult = logResult;
    }
}

export function toStepStop(error) {
    if (error instanceof StepStop) {
        return error;
    }

    const message = (error instanceof Error) ? error.message : String(error);
    return new StepStop({kind: "fail", summary: message});
}
