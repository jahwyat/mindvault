import { describe, expect, it } from "vitest";
import { isLocal } from "./net.ts";

describe("who may talk to the game port directly", () => {
  it("lets in the home network, Tailscale and the proxy, not the internet", () => {
    for (const ip of ["127.0.0.1", "192.168.1.151", "10.0.0.4", "172.18.0.2", "100.67.201.69", "::1", "::ffff:192.168.1.5", "fd7a:115c:a1e0::1"]) expect(isLocal(ip), ip).toBe(true);
    for (const ip of ["203.0.113.5", "8.8.8.8", "172.32.0.1", "100.128.0.1", "::ffff:8.8.8.8", "2600:1700::1", ""]) expect(isLocal(ip), ip).toBe(false);
  });
});
