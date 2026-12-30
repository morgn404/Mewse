import pkg from "signale";
const { Signale } = pkg;
const options = {
    config: { displayTimestamp: true, displayDate: true },
    disabled: false,
    interactive: false,
    logLevel: "info",
    scope: "Mewse",
    types: {
        info: {
            badge: "•",
            color: "blueBright",
            label: "INFO",
        },
        warn: {
            badge: "•",
            color: "yellowBright",
            label: "WARN",
        },
        error: {
            badge: "•",
            color: "redBright",
            label: "ERROR",
        },
        debug: {
            badge: "•",
            color: "magentaBright",
            label: "DEBUG",
        },
        success: {
            badge: "•",
            color: "greenBright",
            label: "SUCCESS",
        },
        pause: {
            badge: "•",
            color: "gray",
            label: "PAUSE",
        },
        start: {
            badge: "•",
            color: "cyanBright",
            label: "START",
        },
    },
};
export default class Logger extends Signale {
    constructor() {
        super(options);
    }
}
