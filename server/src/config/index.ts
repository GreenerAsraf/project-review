import dotenv from "dotenv";
import { validateEnv, AppConfig } from "./env";

// Load .env only outside test runner unless already provided, or allow dotenv defaults without overriding existing env
dotenv.config({ quiet: true });

export { validateEnv, type AppConfig };

export const config: AppConfig = validateEnv(process.env);
