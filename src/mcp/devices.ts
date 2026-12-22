import type { AquaTrackClient } from "../aquatrack/client.js";
import type {
  ApartmentTotalInfo,
  Central,
  CentralConnection,
} from "../aquatrack/types.js";
import { duration } from "./format.js";

const DAY_SECONDS = 24 * 60 * 60;
const MAX_LISTED = 10;

export type Gateway = Pick<
  Central,
  "id" | "isActive" | "installationDate" | "wifiSsid" | "macAddress"
> &
  Pick<
    CentralConnection,
    "connectionStatus" | "lastHeartbeatAt" | "ageSeconds"
  > & {
    /** As in the AquaTrack web app: "Central", or "Central 2" if the building has several. */
    name: string;
  };

interface SilentApartment {
  apartmentId: string;
  apartmentNumber: string;
  problem: string;
  lastSignalAt: string | null;
}

export interface DeviceReport {
  gateways: Gateway[];
  /** For example "1/2 gateway(s) connected". */
  gatewaySummary: string;
  /** Apartments whose meter isn't sending readings, longest first. */
  silentApartments: SilentApartment[];
  /** The best status the building can have with its devices like this. */
  level: "ok" | "attention" | "critical";
  gatewayAlerts: string[];
  meterAlerts: string[];
  /** Things that may be normal. */
  notes: string[];
}

const secondsSince = (date: string) => (Date.now() - Date.parse(date)) / 1000;

export function describeConnection(g: Gateway): [emoji: string, text: string] {
  switch (g.connectionStatus) {
    case "online":
      return ["🟢", "connected"];
    case "stale":
      return ["🟡", "connected, signal delayed"];
    case "offline":
      return ["🔴", `no signal for ${duration(g.ageSeconds ?? 0)}`];
    case "never_seen":
      return ["🔴", "no signal on record"];
    default:
      return ["⚪", "connection can't be checked right now"];
  }
}

/** Why a meter counts as not sending readings, or null if it is sending them. */
function meterProblem(info: ApartmentTotalInfo): string | null {
  const { lastReading, yesterdayConsumption } = info;
  if (lastReading) {
    const age = secondsSince(lastReading.timestamp);
    if (age > DAY_SECONDS) return `nothing for ${duration(age)}`;
    if (lastReading.readingValue >= 0) return null;
  }
  // The API doesn't tell since when, so it only counts if there was no consumption yesterday
  if (yesterdayConsumption !== 0) return null;
  return lastReading ? "sends an error code" : "no readings on record";
}

/**
 * Checks which gateways and meters of a building are really sending data.
 *
 * A central's `isActive` is only a mark set by hand, and the API stores 0 m³ for a meter that
 * sends nothing. Without this check, a building that stopped reporting looks healthy.
 */
export async function getDeviceReport(
  client: AquaTrackClient,
  buildingId: string,
): Promise<DeviceReport> {
  const [centrals, connections, apartments] = await Promise.all([
    client.getCentralsByBuilding(buildingId),
    client.getCentralConnections(buildingId),
    client.getApartmentsTotalInfo(buildingId),
  ]);

  // Gateways
  const gateways = [...centrals]
    .sort((a, b) => a.id - b.id)
    .map((central, i): Gateway => {
      const connection = connections.find((c) => c.centralId === central.id);
      return {
        id: central.id,
        name: centrals.length > 1 ? `Central ${i + 1}` : "Central",
        isActive: central.isActive,
        installationDate: central.installationDate,
        wifiSsid: central.wifiSsid,
        macAddress: central.macAddress,
        connectionStatus: connection?.connectionStatus ?? "unknown",
        lastHeartbeatAt: connection?.lastHeartbeatAt ?? null,
        ageSeconds: connection?.ageSeconds ?? null,
      };
    });
  const withStatus = (...statuses: Gateway["connectionStatus"][]) =>
    gateways.filter((g) => statuses.includes(g.connectionStatus));
  const connected = withStatus("online", "stale").length;
  const disconnected = withStatus("offline", "never_seen");
  const unknown = gateways.length - connected - disconnected.length;

  let gatewaySummary = `${connected}/${gateways.length} gateway(s) connected`;
  if (gateways.length === 0) {
    gatewaySummary = "no gateways registered";
  } else if (unknown === gateways.length) {
    // "0/1 connected" would sound like a failure when the API just can't tell
    gatewaySummary = `${unknown} gateway(s), connection can't be checked right now`;
  } else if (unknown > 0) {
    gatewaySummary += `, ${unknown} can't be checked right now`;
  }

  // A gateway without a signal on record counts from the end of the day it was installed (the date
  // has no time), or from the last reading of the building's meters if that is later
  const readingAges = apartments.flatMap((a) =>
    a.lastReading ? secondsSince(a.lastReading.timestamp) : [],
  );
  const signalAge = (g: Gateway) =>
    g.ageSeconds ??
    Math.min(
      g.installationDate
        ? secondsSince(g.installationDate) - DAY_SECONDS
        : Infinity,
      ...readingAges,
    );
  const allDisconnected =
    gateways.length > 0 && disconnected.length === gateways.length;
  const noSignalForADay =
    allDisconnected && disconnected.every((g) => signalAge(g) > DAY_SECONDS);

  // Meters. Without a meter there is no consumption saved, not even 0.
  const withMeter = apartments.filter(
    (a) => a.lastReading !== null || a.yesterdayConsumption !== null,
  );
  const lastSignal = (a: SilentApartment) =>
    a.lastSignalAt ? Date.parse(a.lastSignalAt) : Date.now();
  const silentApartments = withMeter
    .flatMap((a): SilentApartment | [] => {
      const problem = meterProblem(a);
      if (!problem) return [];
      return {
        apartmentId: a.apartment.id,
        apartmentNumber: a.apartment.apartmentNumber,
        problem,
        lastSignalAt: a.lastReading?.timestamp ?? null,
      };
    })
    .sort((a, b) => lastSignal(a) - lastSignal(b));
  const silent = silentApartments.length;

  const meterAlerts: string[] = [];
  if (silent > 0) {
    const listed = silentApartments
      .slice(0, MAX_LISTED)
      .map((a) => `#${a.apartmentNumber} (${a.problem})`);
    if (silent > MAX_LISTED) listed.push(`and ${silent - MAX_LISTED} more`);
    meterAlerts.push(
      `Meters not sending readings: ${silent} of ${withMeter.length}. Apartment(s) ${listed.join(", ")}. Their consumption is incomplete: days without readings count as 0 m³.`,
    );
  }

  const notes: string[] = [];
  if (
    allDisconnected &&
    disconnected.every((g) => (g.ageSeconds ?? Infinity) > DAY_SECONDS) &&
    readingAges.some((age) => age < DAY_SECONDS)
  ) {
    notes.push(
      "Meters of this building sent readings in the last day, although none of its gateways had a signal.",
    );
  }
  const withoutMeter = apartments.length - withMeter.length;
  if (withoutMeter > 0) {
    notes.push(
      `${withoutMeter} apartment(s) have no readings: they have no meter, or it hasn't sent any yet.`,
    );
  }

  let level: DeviceReport["level"] = "ok";
  if (noSignalForADay) {
    level = "critical";
  } else if (
    disconnected.length > 0 ||
    (silent > 0 && silent * 10 >= withMeter.length)
  ) {
    level = "attention";
  }

  return {
    gateways,
    gatewaySummary,
    silentApartments,
    level,
    gatewayAlerts: disconnected.map(
      (g) =>
        `${g.name}: ${describeConnection(g)[1]}${g.isActive ? "" : " (marked as inactive in AquaTrack)"}`,
    ),
    meterAlerts,
    notes,
  };
}
