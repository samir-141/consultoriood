import type { FinancePermission } from "@/lib/finance-schema";

export type RoleName = "ADMIN" | "RECEPCION" | "ODONTOLOGO";
export type AccountType = "efectivo" | "yape" | "plin" | "banco" | "pos" | "otro";
export type CategoryType = "INGRESO" | "EGRESO";
export type FinanzasTab = "resumen" | "egresos" | "recurrentes" | "caja" | "sedes" | "cuentas" | "categorias" | "permisos" | "usuarios";

export type LocationItem = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  active: boolean;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
};

export type AccountItem = {
  id: string;
  locationId: string;
  name: string;
  type: AccountType;
  titular: string | null;
  detail: string | null;
  currency: string;
  active: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
};

export type CategoryItem = {
  id: string;
  type: CategoryType;
  name: string;
  active: boolean;
  isSystem: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
};

export type AuditEntryItem = {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  actorId: string;
  actorName: string | null;
  changedAt: string;
  changes: Record<string, unknown>;
};

export type RolePermissionRow = {
  role: RoleName;
  permission: FinancePermission;
  enabled: boolean;
};

export type StaffUserItem = {
  id: string;
  name: string;
  role: RoleName;
  locationIds: string[];
};

export const ROLE_ORDER: readonly RoleName[] = ["ADMIN", "RECEPCION", "ODONTOLOGO"];

export const ROLE_LABELS: Record<RoleName, string> = {
  ADMIN: "Administración",
  RECEPCION: "Recepción",
  ODONTOLOGO: "Odontología",
};

export const ACCOUNT_TYPE_OPTIONS: readonly { value: AccountType; label: string }[] = [
  { value: "efectivo", label: "Efectivo / Caja" },
  { value: "yape", label: "Yape" },
  { value: "plin", label: "Plin" },
  { value: "banco", label: "Cuenta bancaria" },
  { value: "pos", label: "POS / Tarjeta" },
  { value: "otro", label: "Otro" },
];

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  efectivo: "Efectivo / Caja",
  yape: "Yape",
  plin: "Plin",
  banco: "Cuenta bancaria",
  pos: "POS / Tarjeta",
  otro: "Otro",
};

export const CATEGORY_TYPE_LABELS: Record<CategoryType, string> = {
  INGRESO: "Ingreso",
  EGRESO: "Egreso",
};

export const SENSITIVE_PERMISSIONS: readonly FinancePermission[] = [
  "payroll.read",
  "commission.read",
];

export const PERMISSION_META: Record<
  FinancePermission,
  { label: string; description: string; sensitive?: boolean }
> = {
  "finance.read": {
    label: "Consultar finanzas básicas",
    description: "Ver sedes asignadas, cuentas, categorías y permisos propios.",
  },
  "finance.dashboard": {
    label: "Consultar resumen financiero",
    description: "Ver ingresos, egresos, saldos y series del tablero financiero.",
  },
  "finance.manage": {
    label: "Gestionar categorías",
    description: "Crear, renombrar y activar o desactivar categorías de ingreso y egreso.",
  },
  "expense.manage": {
    label: "Gestionar egresos",
    description: "Registrar y administrar egresos operativos cuando el módulo esté activo.",
  },
  "expense.approve": {
    label: "Aprobar egresos",
    description: "Aprobar egresos sujetos a maker-checker.",
  },
  "cash.close": {
    label: "Gestionar caja",
    description: "Abrir, cerrar y reabrir cajas de efectivo.",
  },
  "payroll.read": {
    label: "Ver sueldos y planilla",
    description: "Acceso a información salarial y pagos de planilla del personal.",
    sensitive: true,
  },
  "commission.read": {
    label: "Ver comisiones",
    description: "Acceso al detalle de comisiones y liquidaciones por atención.",
    sensitive: true,
  },
  "locations.manage": {
    label: "Gestionar sedes",
    description: "Crear, editar y activar o desactivar sedes de la clínica.",
  },
  "accounts.manage": {
    label: "Gestionar cuentas y cajas",
    description: "Crear, editar y activar o desactivar cuentas receptoras por sede.",
  },
  "payments.collect": {
    label: "Registrar cobros",
    description: "Registrar cobros para las sedes asignadas.",
  },
  "payments.review": {
    label: "Revisar cobros",
    description: "Confirmar o rechazar cobros de las sedes asignadas.",
  },
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  created: "Creación",
  updated: "Actualización",
  deactivated: "Desactivación",
};
