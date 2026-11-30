import type { ClinicalHistoryData } from "@/lib/clinical-history";
import { statusLabels, type Status } from "../agenda/staff";

export type Patient = {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  dni?: string | null;
  birthDate?: string;
  version?: number;
  updatedAt?: string;
  hasActiveOrAttendedAppointment?: boolean;
};

export type Consent = {
  id: string;
  type: string;
  status: string;
  createdAt?: string;
};

type Appointment = {
  id: string;
  date: string;
  time: string;
  serviceName: string;
  status: Status;
  professionalName: string;
  professionalId: string;
};

type ClinicalNote = {
  id: string;
  appointmentId: string;
  reason: string;
  findings?: string;
  procedure?: string;
  instructions?: string;
  amendsId: string | null;
  createdAt?: string;
  authorName?: string;
};

type OdontogramEntry = {
  id: string;
  tooth: number;
  surface: string;
  status: string;
  observation?: string;
  createdAt?: string;
};

type PlanItem = {
  id?: string;
  tooth: number | null;
  procedure: string;
  priceCents: number;
  status?: string;
};

type TreatmentPlan = {
  id: string;
  title: string;
  status?: string;
  totalCents?: number;
  items: PlanItem[];
};

type Attachment = {
  id: string;
  name: string;
  mime?: string;
  size?: number;
  createdAt?: string;
};

type AuditEvent = {
  id: string;
  action: string;
  result: string;
  createdAt?: string;
  actorName?: string;
};

export type PatientRecord = {
  patient: Patient & { background?: string | null; consents?: Consent[] };
  history: ClinicalHistoryData;
  historyMeta: { updatedAt: string; updatedByName: string | null } | null;
  appointments: Appointment[];
  notes: ClinicalNote[];
  odontogram: OdontogramEntry[];
  plans: TreatmentPlan[];
  attachments: Attachment[];
  audit: AuditEvent[];
};

const moneyFormatter = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "PEN",
});

export function formatMoney(cents: number): string {
  return moneyFormatter.format(cents / 100);
}

export function formatDate(value?: string): string {
  if (!value) return "Sin fecha";
  const date = new Date(value.includes("T") ? value : value + "T12:00:00-05:00");
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("es-PE", {
    dateStyle: "medium",
    timeStyle: value.includes("T") ? "short" : undefined,
    timeZone: "America/Lima",
  }).format(date);
}

export function formatSize(bytes?: number): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function appointmentLabel(appointment: Appointment): string {
  return [formatDate(appointment.date), appointment.time, appointment.serviceName, statusLabels[appointment.status]].join(" · ");
}

export function patientOption(patient: Patient): string {
  return patient.phone ? `${patient.name} · ${patient.phone}` : patient.name;
}

export type PatientOption = {
  patient: Patient;
  value: string;
};

/**
 * Devuelve opciones únicas por `id` y por texto visible. Si dos pacientes
 * comparten nombre y teléfono, se diferencia con DNI o un sufijo del ID para
 * evitar colisiones en `<datalist>` y warnings de React.
 */
export function patientOptions(patients: Patient[]): PatientOption[] {
  const byId = new Map<string, Patient>();
  for (const patient of patients) {
    if (!byId.has(patient.id)) byId.set(patient.id, patient);
  }

  const unique = [...byId.values()];
  const base = (patient: Patient) =>
    patient.phone ? `${patient.name} · ${patient.phone}` : patient.name;
  const counts = new Map<string, number>();
  for (const patient of unique) {
    const label = base(patient);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  const used = new Set<string>();
  return unique.map((patient) => {
    const label = base(patient);
    let value = label;
    if ((counts.get(label) ?? 0) > 1) {
      const suffix = patient.dni ? `DNI ${patient.dni}` : `ID ${patient.id.slice(0, 6)}`;
      value = `${label} · ${suffix}`;
    }
    if (used.has(value)) {
      value = `${value} · ID ${patient.id.slice(0, 6)}`;
    }
    used.add(value);
    return { patient, value };
  });
}

export async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const isForm = init?.body instanceof FormData;
  const headers = new Headers(init?.headers);
  if (init?.body && !isForm && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, { ...init, headers, credentials: "same-origin" });
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const error =
      payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : `No se pudo completar la solicitud (${response.status}).`;
    throw new Error(error);
  }

  return payload as T;
}
