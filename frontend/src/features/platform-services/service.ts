import type { components } from "@/generated/api";
import { platformRequest } from "@/lib/api/platform-request";

type Schemas = components["schemas"];
export type Service = Schemas["Service"];
export type Vehicle = Schemas["Vehicle"];

/** Body of PATCH /v1/platform/services/{uuid} (2026-12-11 full edit). */
export type FullEditBody = {
  reason: string;
  service_no?: string;
  vehicle_uuid?: string;
  plate?: string;
  km?: number;
  clear_km?: boolean;
  package?: string;
  notes?: string;
  vin?: string;
  started_at?: string;
  completed_at?: string;
  warranty_start_at?: string;
  warranty_end_at?: string;
};

type Page<T> = { items: T[]; total: number; limit: number; offset: number };

const enc = encodeURIComponent;

/** Platform super admin services screen (2026-12-11). */
export const platformServicesService = {
  list(query: Record<string, string | number | undefined>) {
    return platformRequest<Page<Service>>("GET", "/v1/services", { query });
  },
  get(uuid: string) {
    return platformRequest<Service>("GET", `/v1/services/${enc(uuid)}`);
  },
  fullEdit(uuid: string, body: FullEditBody) {
    return platformRequest<Service>(
      "PATCH",
      `/v1/platform/services/${enc(uuid)}`,
      { body },
    );
  },
  vehiclesByPlate(plate: string) {
    return platformRequest<Page<Vehicle>>("GET", "/v1/vehicles", {
      query: { plate, limit: 10 },
    });
  },
  correctItem(
    uuid: string,
    item: string,
    body: { reason: string; replacement_barcode?: string },
  ) {
    return platformRequest<Service>(
      "POST",
      `/v1/services/${enc(uuid)}/items/${enc(item)}/consumption-correction`,
      { body },
    );
  },
  /** Delete = cancel: a completed service is reversed (warranty void, stock back). */
  cancel(service: Service, reason: string) {
    if (service.status === "completed") {
      return platformRequest<Service>(
        "POST",
        `/v1/services/${enc(service.uuid)}/cancel-completed`,
        { body: { reason } },
      );
    }
    return platformRequest<Service>(
      "POST",
      `/v1/services/${enc(service.uuid)}/transitions`,
      { body: { status: "cancelled", note: reason } },
    );
  },
};
