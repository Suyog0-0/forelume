const DHM_AVIATION_SOCKET_URL = "wss://hydrology.gov.np/gss/socket.io/?EIO=4&transport=websocket";
const DHM_SOCKET_TIMEOUT_MS = 5_000;
const MAX_DHM_MESSAGE_CHARS = 512 * 1024;
const MAX_DHM_PING_CHARS = 64;

export interface DhmTemperatureObservation {
  station: string;
  value_c: number;
  report_time: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseMetarTemperature(report: string): number | null {
  if (!/^(?:METAR|SPECI)\s+VNKT\s/.test(report.trim())) return null;
  const group = /(?:^|\s)(M?\d{2})\/(?:M?\d{2})(?=\s|$)/.exec(report);
  if (!group) return null;
  const encoded = group[1];
  const temperature = Number(encoded.startsWith("M") ? `-${encoded.slice(1)}` : encoded);
  return Number.isFinite(temperature) && temperature >= -90 && temperature <= 60 ? temperature : null;
}

function readAirportObservation(station: Record<string, unknown>): DhmTemperatureObservation | null {
  const isKathmanduAirport = typeof station.name === "string" && station.name.trim().toLowerCase() === "kathmandu airport";
  if (!isKathmanduAirport || !Array.isArray(station.observations)) return null;

  const candidates: DhmTemperatureObservation[] = [];
  for (const series of station.observations) {
    if (!isRecord(series) || series.parameter_code !== "METAR_CODED" || !Array.isArray(series.data)) continue;
    for (const point of series.data) {
      if (!isRecord(point) || typeof point.datetime !== "string" || typeof point.value !== "string") continue;
      const time = new Date(point.datetime);
      const value = parseMetarTemperature(point.value);
      if (Number.isNaN(time.getTime()) || value === null) continue;
      candidates.push({ station: "Kathmandu Airport (DHM aviation METAR)", value_c: value, report_time: time.toISOString() });
    }
  }
  return candidates.sort((left, right) => right.report_time.localeCompare(left.report_time))[0] ?? null;
}

function readAviationEvent(value: unknown): DhmTemperatureObservation | null {
  if (!Array.isArray(value)) return null;
  for (const stationValue of value) {
    if (!isRecord(stationValue)) continue;
    const observation = readAirportObservation(stationValue);
    if (observation) return observation;
  }
  return null;
}

export async function fetchDhmAirportTemperature(): Promise<DhmTemperatureObservation | null> {
  if (typeof WebSocket === "undefined") throw new Error("This runtime does not support the DHM live aviation feed");

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(DHM_AVIATION_SOCKET_URL);
    let settled = false;
    let connected = false;
    const timeout = setTimeout(() => finish(new Error("DHM live aviation feed timed out")), DHM_SOCKET_TIMEOUT_MS);

    const finish = (error: Error | null, observation: DhmTemperatureObservation | null = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try {
        socket.close();
      } catch {
        // The socket may already be closed by the remote server.
      }
      if (error) reject(error);
      else resolve(observation);
    };

    socket.addEventListener("message", (event: MessageEvent<string>) => {
      if (typeof event.data !== "string") return;
      const packet = event.data;
      if (packet.length > MAX_DHM_MESSAGE_CHARS) {
        finish(new Error("DHM live aviation feed message exceeded size limit"));
        return;
      }

      if (packet.startsWith("0")) {
        try {
          const handshake: unknown = JSON.parse(packet.slice(1));
          if (!isRecord(handshake) || typeof handshake.sid !== "string") throw new Error("Invalid DHM socket handshake");
          socket.send("40");
        } catch (error) {
          finish(error instanceof Error ? error : new Error("Invalid DHM socket handshake"));
        }
        return;
      }

      if (packet.startsWith("2")) {
        const pongPayload = packet.slice(1, 1 + MAX_DHM_PING_CHARS);
        socket.send(`3${pongPayload}`);
        return;
      }

      if (packet.startsWith("40")) {
        if (!connected) {
          connected = true;
          socket.send('42["client_request","mfd_aviation"]');
        }
        return;
      }

      if (!packet.startsWith("42")) return;
      try {
        const message: unknown = JSON.parse(packet.slice(2));
        if (!Array.isArray(message) || message[0] !== "mfd_aviation") return;
        finish(null, readAviationEvent(message[1]));
      } catch {
        finish(new Error("DHM live aviation feed returned an invalid message"));
      }
    });

    socket.addEventListener("error", () => finish(new Error("DHM live aviation feed could not be reached")));
    socket.addEventListener("close", () => {
      if (!settled) finish(new Error("DHM live aviation feed closed before sending airport observations"));
    });
  });
}
