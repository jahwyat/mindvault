// The router once forwarded the game's own port to the internet, around Caddy and its encryption.
// Only the proxy and home devices may connect to it directly.
import { BlockList, isIPv6 } from "node:net";

const local = new BlockList();
for (const [net, bits] of [["127.0.0.0", 8], ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["169.254.0.0", 16], ["100.64.0.0", 10]] as const) local.addSubnet(net, bits, "ipv4");
local.addAddress("::1", "ipv6");
local.addSubnet("fc00::", 7, "ipv6");
local.addSubnet("fe80::", 10, "ipv6");

export function isLocal(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/, "");
  return !!v4 && local.check(v4, isIPv6(v4) ? "ipv6" : "ipv4");
}
