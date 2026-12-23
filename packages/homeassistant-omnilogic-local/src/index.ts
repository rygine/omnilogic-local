#!/usr/bin/env node
import { OmniLogic } from "@rygine/omnilogic-local-sdk";
import type { MqttClient } from "mqtt";

import { Bridge } from "@/bridge";
import { connectBroker } from "@/broker";
import { loadSettings } from "@/settings";
import { logger, messageOf } from "@/utils";

const exit: (error: unknown) => never = (error) => {
  console.error(messageOf(error));
  process.exit(1);
};

const settings = await loadSettings().catch(exit);

if (settings.logLevel !== undefined) {
  process.env.LOG_LEVEL = settings.logLevel;
}

const omni = new OmniLogic({ host: settings.host, cacheTTL: 0 });

let client: MqttClient;
try {
  client = connectBroker(settings.mqttUrl, logger);
} catch (error) {
  exit(error);
}
const bridge = new Bridge(omni, client, settings);
bridge.start();
logger.info(`bridging the controller at ${settings.host}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    bridge.stop();
    client.end(false, {}, () => process.exit(0));
  });
}
