import express from "express";
import compression from "compression";
import dotenv from "dotenv";
import env from "env-var";

const EnvironmentVariableNames = Object.freeze({
    PORT: "PORT",
});

const getConfig = () => {
    const environmentVariables = dotenv.config();

    return environmentVariables.parsed;
};

const handleApp = async (app) => {
    app.use(compression());
    app.use(express.json());
};

export const main = async () => {
    const app = express();

    await handleApp(app);

    getConfig();

    const port = env.get(EnvironmentVariableNames.PORT).asInt();

    app.listen(port, () => {
        console.log(`Server running at http://localhost:${port}`);
    });
};

main();
