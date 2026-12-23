import { connect, type IClientOptions } from "mqtt";

import { BRIDGE_TOPIC } from "@/bridge";
import { type Log, messageOf } from "@/utils";

const open = (url: string, options: IClientOptions) => {
  try {
    return connect(url, options);
  } catch {
    // the library's error repeats the URL, password included
    throw new Error(
      "The MQTT broker URL is not valid: percent-encode special characters in its username and password",
    );
  }
};

export const connectBroker = (url: string, log: Log) => {
  const client = open(url, {
    reconnectOnConnackError: true,
    // the bridge republishes everything when it connects
    queueQoSZero: false,
    will: {
      topic: BRIDGE_TOPIC,
      payload: Buffer.from("offline"),
      retain: true,
      qos: 1,
    },
  });
  let lastWarning: string | undefined;
  client.on("error", (error) => {
    const warning = `MQTT: ${messageOf(error)}`;
    if (warning !== lastWarning) {
      lastWarning = warning;
      log.warn(warning);
    }
  });
  client.on("connect", () => {
    lastWarning = undefined;
  });
  return client;
};
