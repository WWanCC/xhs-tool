
import pino from "pino";
import { appConfig } from "./config.js";

export const logger = pino({
    level: appConfig.log.level,
});
