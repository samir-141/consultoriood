import { mkdir } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { baseSchema } from "./schema";
import { clinicalSchema } from "./clinical-schema";
import { paymentSchema } from "./payment-schema";
import { catalogSchema, seedCatalog } from "./catalog-schema";
import { financeSchema, seedFinance } from "./finance-schema";
import { collectionSchema, seedCollectionFinance, seedLegacyConfirmedMovements } from "./collection-schema";
import { expenseSchema, seedExpenseFinance } from "./expense-schema";
import { atLima, demoDay } from "./clinic-time";
import { hashPassword } from "./password";
import { isDemoEnabled } from "./demo-mode";

export type Sql = Pick<PGlite, "query" | "exec">;
const state = globalThis as typeof globalThis & { dentalDatabase101?: Promise<PGlite> };

export const demoAccounts = [
  { id: "demo-admin", name: "Administración Clínica", email: "admin@clinicagd.pe", role: "ADMIN", professional: null },
  { id: "demo-frontdesk", name: "Lucía Mendoza", email: "recepcion@clinicagd.pe", role: "RECEPCION", professional: null },
  { id: "demo-dentist", name: "Edu Gómez Delgado", email: "odontologia@clinicagd.pe", role: "ODONTOLOGO", professional: "odonto-a" },
] as const;

async function seedDemoAccounts(sql: Sql) {
  for (const user of demoAccounts) {
    const existing = await sql.query(
      "SELECT 1 FROM users WHERE id = $1 OR lower(email) = lower($2) LIMIT 1",
      [user.id, user.email],
    );
    if (existing.rows.length) continue;
    await sql.query(
      "INSERT INTO users (id, name, email, role, professional_id, password_hash) VALUES ($1,$2,$3,$4,$5,$6)",
      [user.id, user.name, user.email, user.role, user.professional, hashPassword("DemoDental!101")],
    );
  }
}

async function seed(sql: Sql) {
  const existing = await sql.query("SELECT 1 FROM users LIMIT 1");
  if (existing.rows.length) {
    // Sincronizar nombres reales si la BD local tenía nombres genéricos de semilla previa
    await sql.query("UPDATE users SET name = 'Edu Gómez Delgado', email = 'odontologia@clinicagd.pe' WHERE id = 'demo-dentist' AND (name = 'Odontóloga A' OR email = 'odontologia@demo.test')");
    await sql.query("UPDATE users SET name = 'Lucía Mendoza', email = 'recepcion@clinicagd.pe' WHERE id = 'demo-frontdesk' AND (name IN ('Recepción Demo', 'Asistente de Recepción') OR email = 'recepcion@demo.test')");
    await sql.query("UPDATE users SET name = 'Administración Clínica', email = 'admin@clinicagd.pe' WHERE id = 'demo-admin' AND (name = 'Administración Demo' OR email = 'admin@demo.test')");
    await sql.query("UPDATE appointments SET professional_name = 'Edu Gómez Delgado' WHERE professional_id = 'odonto-a' AND professional_name = 'Odontóloga A'");
    await seedDemoAccounts(sql);
    return;
  }
  await seedDemoAccounts(sql);
  if (process.env.NODE_ENV === "test" || process.env.DENTAL_DEMO_MODE === "true") {
    await sql.exec(`
      INSERT INTO patients (id, name, phone, email, birth_date) VALUES
        ('paciente-demo-1','Paciente Ejemplo','900000001','paciente@example.test','1990-06-12'),
        ('paciente-demo-2','Paciente de Prueba','900000002','otro@example.test','1988-02-21');
      INSERT INTO patient_assignments VALUES ('paciente-demo-1','odonto-a'), ('paciente-demo-2','odonto-b');
    `);
    const day = demoDay();
    const sessionSeeds = [
      ["cita-demo-1", "paciente-demo-1", "odonto-a", "Edu Gómez Delgado", "09:00", "09:30", "09:40"],
      ["cita-demo-2", "paciente-demo-2", "odonto-b", "Odontólogo B", "10:30", "11:00", "11:10"],
    ];
    for (const [id, patient, professional, name, start, end, occupied] of sessionSeeds) {
      await sql.query(`
        INSERT INTO appointments (id,patient_id,service_id,service_name,professional_id,professional_name,
          starts_at,ends_at,occupied_until,price_cents,status)
        VALUES ($1,$2,'consulta','Consulta',$3,$4,$5,$6,$7,8000,'CONFIRMED')
      `, [id, patient, professional, name, atLima(day, start), atLima(day, end), atLima(day, occupied)]);
    }
  }
}

async function initialize() {
  const directory = process.env.DENTAL_DATA_DIR ?? path.join(process.cwd(), ".dental-local", "postgres");
  if (directory !== "memory://") await mkdir(path.dirname(path.resolve(/* turbopackIgnore: true */ directory)), { recursive: true });
  const db = new PGlite(directory, { extensions: { btree_gist } });
  try {
    await db.transaction(async (tx) => {
      await tx.exec(baseSchema);
      await tx.exec(clinicalSchema);
      await tx.exec(paymentSchema);
      await tx.exec(catalogSchema);
      await tx.exec(financeSchema);
      await tx.exec(collectionSchema);
      await tx.exec(expenseSchema);
      await seedCatalog(tx);
      if (isDemoEnabled()) await seed(tx);
      await seedFinance(tx);
      await seedCollectionFinance(tx);
      await seedExpenseFinance(tx);
      await seedLegacyConfirmedMovements(tx);
    });
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

export function getDb() {
  state.dentalDatabase101 ??= initialize().catch((error) => {
    delete state.dentalDatabase101;
    throw error;
  });
  return state.dentalDatabase101;
}
