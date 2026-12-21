import {existsSync} from "node:fs";

// Shell / CI flags only (values from .env.<profile> are not loaded into process.env)
const skipBuild = process.env.SKIP_BUILD === "1";
const isCi = process.env.CI === "true";

// Use the Gradle wrapper when present next to this config file
const gradleCommand = existsSync(new URL("./gradlew", import.meta.url)) ? "./gradlew" : "gradle";

export default {
    source: "./build/libs/app-*.jar",
    type: "file",
    git: {branch: "main"},
    build: skipBuild ? undefined : `${gradleCommand} bootJar`,
    after: "sudo systemctl restart my-app",
    backup: {keep: isCi ? 10 : 5},
    // No log block on purpose: local logging is opt-in (see dir-deploy for `log: {dir, keep}`)
    health: {
        command: "curl -fsS http://127.0.0.1:8080/actuator/health",
        timeout: 60,
        interval: 3,
        autoRollback: true,
    },
};
