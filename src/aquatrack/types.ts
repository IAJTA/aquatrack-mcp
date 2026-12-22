export type Role = "super_admin" | "admin" | "owner" | "tenant";

export interface Profile {
  id: string;
  email: string;
  role: Role;
}

export interface Building {
  id: string;
  name: string;
  address: string;
  addressNumber?: string | null;
  addressReference?: string | null;
  department: string;
  municipality: string;
  totalApartments: number;
  floors?: number | null;
  adminId: string;
}

export interface Apartment {
  id: string;
  apartmentNumber: string;
  floor: number;
  roomsNumber: number | null;
  tenantsNumber: number | null;
  buildingId: string;
  ownerId: string | null;
  tenantId: string | null;
}

export interface Party {
  name: string;
  email: string;
}

export interface ApartmentWithRelations {
  apartment: Apartment;
  owner: Party | null;
  tenant: Party | null;
}

export interface ApartmentTotalInfo {
  apartment: Apartment;
  /** The last thing its meter sent. A negative value is an error code, not a reading. */
  lastReading: { readingValue: number; timestamp: string } | null;
  /** Null when nothing was saved, as without a meter; 0 also when the meter sent nothing. */
  yesterdayConsumption: number | null;
}

export interface WaterReading {
  latestReading: string;
  /** Water used today. Without a reading today it means nothing ("0.00" or "-"). */
  dailyConsumption: string;
  hasReadingToday: boolean;
}

export interface DailyConsumptionPoint {
  date: string;
  consumption: number;
}

export interface BuildingDailyConsumption {
  date: string;
  consumption: number;
}

export interface BuildingDailyChange {
  changePercentage: number;
}

export interface BuildingDailyRun {
  message: string;
  processedBuildings: number;
  successCount: number;
  /** Buildings that already had the day. Older API versions don't send it and count them in failedCount. */
  skippedCount?: number;
  failedCount: number;
}

export interface BuildingMonthlyConsumption {
  id: string;
  buildingId: string;
  month: string;
  payment: number;
  consumption: number;
  avgDailyUsage: number;
  peakDayUsage: number;
  createdAt: string;
  updatedAt: string;
}

export interface TopConsumer {
  apartmentId: string;
  apartmentNumber: string;
  username: string;
  totalConsumption: number;
}

export interface Central {
  id: number;
  installationDate?: string | null;
  /** A mark set by hand. The real connection is in CentralConnection. */
  isActive: boolean;
  wifiSsid?: string | null;
  macAddress?: string | null;
  buildingId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CentralConnection {
  centralId: number;
  /** "unknown": the API can't tell right now, for example just after it restarts. */
  connectionStatus: "online" | "stale" | "offline" | "never_seen" | "unknown";
  lastHeartbeatAt: string | null;
  /** Seconds since the last heartbeat. */
  ageSeconds: number | null;
}

export interface WaterMeter {
  id: string;
  installationDate?: string | null;
  isActive: boolean;
  battery: string | number;
  macAddress?: string | null;
  apartmentId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ApartmentMonthlyByBuilding {
  apartmentId: string;
  apartmentNumber: string;
  apartmentFloor: number;
  month: string;
  consumption: number;
  payment: number;
  percentage: number;
  avgDailyUsage: number;
  peakDayUsage: number;
}