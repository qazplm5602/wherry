import {en} from "../locales/en.js";
import {ko} from "../locales/ko.js";

const DICTIONARIES = {en, ko};

function normalize(value) {
    return String(value).toLowerCase().startsWith("ko") ? "ko" : "en";
}

export function detectLocale(explicitLocale, env = process.env) {
    if (explicitLocale) {
        return normalize(explicitLocale);
    }
    const value = env.WHERRY_LANG || env.LC_ALL || env.LANG;
    return value ? normalize(value) : "en";
}

export function createTranslator(locale = "en") {
    const dictionary = DICTIONARIES[locale] ?? en;

    function t(key, vars = {}) {
        let template = dictionary[key] ?? en[key] ?? key;
        for (const [name, value] of Object.entries(vars)) {
            template = template.replaceAll(`{${name}}`, String(value));
        }
        return template;
    }

    return t;
}

export const defaultTranslator = createTranslator("en");
