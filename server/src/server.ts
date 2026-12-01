import { createApp } from "./app";
import { config, validateEnv } from "./config";

// Fail fast if environment configuration is invalid before accepting traffic
const validatedConfig = validateEnv(process.env);

const app = createApp();

app.listen(validatedConfig.port, () => {
  console.log(`🚀 Server running on http://localhost:${validatedConfig.port}`);
  console.log(`📡 Environment: ${validatedConfig.nodeEnv}`);
  console.log(`🌐 Allowed Client Origin: ${config.clientUrl}`);
});
