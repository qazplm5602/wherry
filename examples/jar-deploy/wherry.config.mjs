const serviceName = process.env.SERVICE_NAME ?? "my-app";
const healthPort = process.env.HEALTH_PORT ?? "8080";

export default {
    source: "./build/libs/app-*.jar",
    type: "file",
    git: {
        branch: "main",
    },
    build: "./gradlew bootJar",
    after: `sudo systemctl restart ${serviceName}`,
    backup: {
        keep: 5,
    },
    health: {
        command: `curl -fsS http://127.0.0.1:${healthPort}/actuator/health`,
        timeout: 60,
        interval: 3,
        autoRollback: true,
    },
};
