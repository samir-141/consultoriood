import { clinic } from "@/lib/catalog";

// Los servicios (nombre, descripción, duración, precio) ya NO viven aquí: se leen de la BD
// con getPublicServices(). icon/intent/visit y los textos largos siguen en config/site.ts y
// los combina lib/catalog-store.ts por id (ver docs/decisions/catalogo-contrato.md).

const money = new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" });

export function servicePrice(priceCents: number) {
  return money.format(priceCents / 100);
}

export const heroPhoto = "/fotografia/consulta-ilustrativa.webp";
export const heroSpecialistPhoto = "/fotografia/especialista-hero.webp";

export const publicDescription = `${clinic.fullName} en Huamanga, Ayacucho. Odontología integral y especializada. Agenda tu cita por WhatsApp.`;

export const defaultWhatsAppMessage = "Hola, quisiera agendar una cita en Gómez Delgado Clínica Dental";

export function whatsappUrl(message = defaultWhatsAppMessage) {
  return `https://wa.me/${clinic.whatsappDigits}?text=${encodeURIComponent(message)}`;
}

export const trustIndicators = [
  "Atención personalizada",
  "Equipos modernos y bioseguridad",
  "Especialistas certificados",
  "Ubicación céntrica — Av. Mariscal Cáceres #601",
] as const;

export type TreatmentCard = {
  id: string;
  title: string;
  description: string;
  icon: string;
  duration: number;
  priceCents: number;
  whatsappMessage: string;
};

/** Tarjeta de la portada a partir de un servicio público (solo campos editables en BD). */
export function treatmentCard({
  id,
  name,
  description,
  icon,
  duration,
  priceCents,
}: {
  id: string;
  name: string;
  description: string;
  icon: string | null;
  duration: number;
  priceCents: number;
}): TreatmentCard {
  return {
    id,
    title: name,
    description,
    duration,
    priceCents,
    // `icon` (evaluacion|limpieza|control) viene de config por id; un servicio nuevo sin
    // contenido de presentación usa el diente genérico.
    icon: icon ?? "tooth",
    whatsappMessage: `Hola, quisiera consultar sobre ${name} en ${clinic.fullName}.`,
  };
}

export const clinicDifferentiators = [
  "Evaluación clara antes de cada procedimiento",
  "Materiales de alta calidad y bioseguridad rigurosa",
  "Seguimiento cercano post-tratamiento",
] as const;

export const patientTestimonials = [
  {
    id: "maria-r",
    quote:
      "Tenía mucho miedo de ir al dentista, pero desde la primera consulta me explicaron cada paso con mucha paciencia. Hoy termino mi tratamiento feliz.",
    author: "María R.",
    treatment: "Ortodoncia",
  },
  {
    id: "carlos-m",
    quote:
      "Excelente atención y puntualidad. El consultorio es súper limpio, moderno y te atienden justo a la hora acordada sin esperas incómodas.",
    author: "Carlos M.",
    treatment: "Profilaxis y Limpieza Dental",
  },
  {
    id: "lucia-v",
    quote:
      "Me realicé un blanqueamiento antes de un evento familiar y los resultados fueron muy naturales. Se nota el profesionalismo y trato humano.",
    author: "Lucía V.",
    treatment: "Estética y Blanqueamiento Dental",
  },
] as const;
