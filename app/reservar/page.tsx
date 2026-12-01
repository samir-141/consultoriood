import type { Metadata } from "next";
import Link from "next/link";
import { ClinicBrand } from "@/app/components/clinic-brand";
import { clinic, professionals } from "@/lib/catalog";
import { getPublicServices } from "@/lib/catalog-store";
import { limaDate } from "@/lib/clinic-time";
import { monthlyReservasAvailability } from "@/lib/scheduling";
import BookingFlow from "./booking-flow";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reserva tu cita",
  description: "Elige un servicio y un horario para tu cita dental.",
};

export default async function BookingPage({
  searchParams,
}: {
  searchParams: Promise<{ servicio?: string | string[] }>;
}) {
  const { servicio } = await searchParams;
  const requestedService = Array.isArray(servicio) ? servicio[0] : servicio;

  // Solo servicios activos (y precios) desde la BD; el catálogo que viaja al cliente
  // conserva únicamente los campos de app/reservar/reserva.ts, sin intent/visit/icon.
  const services = (await getPublicServices()).map(({ id, name, description, duration, priceCents }) => ({
    id,
    name,
    description,
    duration,
    priceCents,
  }));

  if (!services.length) {
    return (
      <main className="shell">
        <ClinicBrand />
        <article className="panel">
          <h1>Reserva tu cita</h1>
          <p>No hay tratamientos disponibles para reservar en este momento. Escríbenos para coordinar tu cita.</p>
          <Link href="/" className="button">Volver al inicio</Link>
        </article>
      </main>
    );
  }

  const initialServiceId = services.find(({ id }) => id === requestedService)?.id ?? "";
  const effectiveService = initialServiceId || services[0].id;
  const effectiveProf = professionals.length === 1 ? professionals[0].id : "any";
  const initialMonthData = await monthlyReservasAvailability(
    new URLSearchParams({
      mes: limaDate().slice(0, 7),
      servicio: effectiveService,
      profesional: effectiveProf,
    }),
  ).catch(() => null);

  return (
    <BookingFlow
      key={initialServiceId}
      catalog={{ services, professionals }}
      initialServiceId={initialServiceId}
      location={clinic.location}
      initialMonthData={initialMonthData}
    />
  );
}
