import { getHealthStatus, type HealthStatus } from "./health.model";

export function getHealth(): HealthStatus {
  return getHealthStatus();
}
