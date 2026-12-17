export function rateLimitKey(ip: string): string {
  const mappedIpv4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mappedIpv4) {
    return mappedIpv4[1];
  }

  if (!ip.includes(":")) {
    return ip;
  }

  const [head = "", tail] = ip.split("::");
  const headHextets = head ? head.split(":") : [];
  const tailHextets = tail ? tail.split(":") : [];
  const zeroFill = Array<string>(Math.max(0, 8 - headHextets.length - tailHextets.length)).fill(
    "0"
  );
  const network = [...headHextets, ...zeroFill, ...tailHextets]
    .slice(0, 4)
    .map((hextet) => parseInt(hextet, 16).toString(16));

  return `${network.join(":")}::/64`;
}

export function getClientIp(request: Request, mode: "production" | "development"): string | null {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) {
    return cfIp;
  }

  if (mode !== "development") {
    return null;
  }

  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedFor || null;
}
