import { type AddressInfo, createServer } from "node:net";

import type { MqttClient } from "mqtt";

import { connectBroker } from "@/broker";

import { silent } from "./omni";

// CONNACK return codes
const ACCEPTED = 0;
const UNAVAILABLE = 3;

let cleanup: (() => void)[] = [];

afterEach(() => {
  for (const fn of cleanup) {
    fn();
  }
  cleanup = [];
});

// a broker that answers each connection with the next code, the last one repeating
const broker = async (...codes: number[]) => {
  const received: string[] = [];
  const server = createServer((socket) => {
    const code = codes.length > 1 ? codes.shift()! : codes[0]!;
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.from([0x20, 2, 0, code]));
      socket.on("data", (data) => received.push(data.toString()));
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  cleanup.push(() => server.close());
  const { port } = server.address() as AddressInfo;
  return { url: `mqtt://127.0.0.1:${port}`, received, server };
};

const open = (url: string, warn = vi.fn()) => {
  const client: MqttClient = connectBroker(url, { ...silent, warn });
  cleanup.push(() => client.end(true));
  return { client, warn };
};

describe("connectBroker", () => {
  it("connects again after the broker refuses a connection", async () => {
    const { url } = await broker(UNAVAILABLE, ACCEPTED);
    const { client, warn } = open(url);

    await vi.waitFor(() => expect(client.connected).toBe(true), 4000);
    expect(warn.mock.calls).toEqual([
      ["MQTT: Connection refused: Server unavailable"],
    ]);
  });

  it("drops what is published while the broker is away", async () => {
    const { url, received } = await broker(ACCEPTED);
    const { client } = open(url);

    client.publish("state", "old");
    client.on("connect", () => client.publish("state", "new"));

    await vi.waitFor(() => expect(received.join("")).toContain("new"));
    expect(received.join("")).not.toContain("old");
  });

  it("refuses a broker URL it cannot read without repeating its password", () => {
    expect(() =>
      connectBroker("mqtt://pool:s3/cret@broker:1883", silent),
    ).toThrow(/^The MQTT broker URL is not valid(?!.*cret)/);
  });

  it("warns once with the reason while the broker cannot be reached", async () => {
    const { url, server } = await broker(ACCEPTED);
    await new Promise((resolve) => server.close(resolve));
    // a name with two addresses, whose error carries no message of its own
    const { client, warn } = open(url.replace("127.0.0.1", "localhost"));
    let closes = 0;
    client.on("close", () => closes++);

    await vi.waitFor(() => expect(closes).toBeGreaterThan(1), 4000);
    expect(warn.mock.calls).toEqual([
      [expect.stringContaining("connect ECONNREFUSED")],
    ]);
  });
});
