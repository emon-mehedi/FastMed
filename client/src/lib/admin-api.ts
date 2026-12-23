import { authClient } from "@/lib/auth-client";

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export type ApiErrorBody = {
  error?: {
    message?: string;
  };
};

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function getAuthToken(): Promise<string> {
  const tokenResult = await authClient.token();
  if (tokenResult.error || !tokenResult.data?.token) {
    throw new ApiError(401, "Your session expired. Please sign in again.");
  }
  return tokenResult.data.token;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getAuthToken();
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const payload = (await response.json().catch(() => null)) as T | ApiErrorBody | null;

  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload && typeof payload.error?.message === "string"
        ? payload.error.message
        : "The request failed. Please try again.";
    throw new ApiError(response.status, message);
  }

  return payload as T;
}

export type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type ClinicAddress = {
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
  countryCode: string;
};

export type ClinicHoliday = {
  date: string;
  name: string;
  isActive: boolean;
};

export type Clinic = {
  id: string;
  name: string;
  address: ClinicAddress;
  timezone: string;
  phone: string | null;
  email: string | null;
  holidays: ClinicHoliday[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ClinicInput = {
  name: string;
  address: ClinicAddress;
  timezone: string;
  phone?: string;
  email?: string;
  holidays: ClinicHoliday[];
  isActive?: boolean;
};

export type ClinicPatch = Partial<{
  name: string;
  address: ClinicAddress;
  timezone: string;
  phone: string | null;
  email: string | null;
  holidays: ClinicHoliday[];
  isActive: boolean;
}>;

export type Department = {
  id: string;
  clinicId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DepartmentInput = {
  name: string;
  description?: string;
  isActive?: boolean;
};

export type DepartmentPatch = Partial<{
  name: string;
  description: string | null;
  isActive: boolean;
}>;

function listQuery(page: number, limit: number, includeInactive: boolean): string {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("limit", String(limit));
  if (includeInactive) params.set("includeInactive", "true");
  return params.toString();
}

export async function listClinics(params: { page: number; limit: number; includeInactive: boolean }) {
  return apiRequest<{ clinics: Clinic[]; pagination: Pagination }>(
    `/api/clinics?${listQuery(params.page, params.limit, params.includeInactive)}`,
  );
}

export async function getClinic(clinicId: string, includeInactive: boolean) {
  const query = includeInactive ? "?includeInactive=true" : "";
  return apiRequest<{ clinic: Clinic }>(`/api/clinics/${clinicId}${query}`);
}

export async function createClinic(input: ClinicInput) {
  return apiRequest<{ clinic: Clinic }>("/api/clinics", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchClinic(clinicId: string, patch: ClinicPatch) {
  return apiRequest<{ clinic: Clinic }>(`/api/clinics/${clinicId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export async function listDepartments(clinicId: string, params: { page: number; limit: number; includeInactive: boolean }) {
  return apiRequest<{ departments: Department[]; pagination: Pagination }>(
    `/api/clinics/${clinicId}/departments?${listQuery(params.page, params.limit, params.includeInactive)}`,
  );
}

export async function createDepartment(clinicId: string, input: DepartmentInput) {
  return apiRequest<{ department: Department }>(`/api/clinics/${clinicId}/departments`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchDepartment(clinicId: string, departmentId: string, patch: DepartmentPatch) {
  return apiRequest<{ department: Department }>(`/api/clinics/${clinicId}/departments/${departmentId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}
