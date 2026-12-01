type PracticeLocation = {
  id: string;
  name: string;
  address: string | null;
  addressPlaceholder?: string;
  mapUrl: string | null;
};

type DentalService = {
  id: string;
  name: string;
  description: string;
  duration: number;
  priceCents: number;
  icon: "evaluacion" | "limpieza" | "control" | "ortodoncia" | "endodoncia" | "implantes" | "estetica";
  intent: string;
  visit: string;
};

export const schedule = {
  workingDays: [1, 2, 3, 4, 5, 6], // Lunes a sábado (domingos no laborables)
  openingHour: 9,
  closingHour: 17,
  slotMinutes: 15,
  displayStepMinutes: 30,
  bufferMinutes: 0,
  minAdvanceMinutes: 15, // Reserva en línea requiere mínimo 15 min de anticipación
  horizonDays: 90,
};

export const clinic = {
  name: "Gómez Delgado",
  fullName: "Gómez Delgado Clínica Dental",
  descriptor: "Clínica Dental",
  city: "Huamanga",
  region: "Ayacucho",
  country: "Perú",
  location: "Huamanga, Ayacucho, Perú",
  timeZone: "America/Lima",
  address: "Av. Mariscal Cáceres #601 - segundo piso" as string | null,
  addressPlaceholder: "Av. Mariscal Cáceres #601 - segundo piso, Huamanga, Ayacucho",
  mapUrl: "https://share.google/ng9fSICIkwkMdIeTL" as string | null,
  mapEmbedUrl: "https://maps.google.com/maps?q=Av.+Mariscal+Caceres+601,+Ayacucho,+Peru&t=&z=17&ie=UTF8&iwloc=&output=embed",
  mapPlaceholder: "Mapa de ubicación en Huamanga",
  phone: "+51 902 647 773",
  whatsappDigits: "51902647773",
  email: "edugd14@gmail.com",
  valueProposition: "Atención odontológica personalizada con tecnología moderna en un ambiente cálido y seguro.",
  heroHeadline: "Tu sonrisa en manos expertas",
  heroSubheadline: "Odontología Integral y Especializada en Huamanga, Ayacucho.",
  walkInNotice:
    "Si ya pasaste los 15 min previos al turno o necesitas atención inmediata, se aceptan consultas presenciales directamente en el consultorio (con posible espera).",
  demo: true,
};

export const clinics: PracticeLocation[] = [
  {
    id: "huamanga",
    name: clinic.fullName,
    address: clinic.address,
    addressPlaceholder: clinic.addressPlaceholder,
    mapUrl: clinic.mapUrl,
  },
];

export const professionals = [
  {
    id: "odonto-a",
    name: "Edu Gómez Delgado",
    title: "Lic. en Odontología",
    specialty: "Odontología Integral y Especializada",
    bio: "En Gómez Delgado Clínica Dental creemos que ir al dentista debe ser una experiencia tranquila y transparente. Combinamos trato cercano, puntualidad y diagnóstico honesto para cuidar la salud bucal de toda tu familia.",
    serviceIds: ["consulta", "limpieza", "ortodoncia", "endodoncia", "restauraciones", "protesis", "blanqueamiento"],
  },
];

export const services: DentalService[] = [
  {
    id: "consulta",
    name: "Consulta",
    duration: 30,
    priceCents: 8000,
    icon: "evaluacion",
    description: "Diagnóstico completo, conversación sobre tu salud bucal y planificación de siguientes pasos.",
    intent: "Para una primera visita o si tienes dudas sobre qué tratamiento requieres.",
    visit: "Cuéntale al profesional qué te preocupa y qué quieres resolver. Podrás preguntar por las alternativas, los tiempos y el costo antes de decidir.",
  },
  {
    id: "limpieza",
    name: "Limpieza",
    duration: 45,
    priceCents: 12000,
    icon: "limpieza",
    description: "Profilaxis y atención preventiva con orientación para el cuidado diario.",
    intent: "Para agendar una visita preventiva y remover placa bacteriana.",
    visit: "Comenta tus dudas sobre el cuidado diario. El profesional podrá explicar el alcance de la visita y orientarte acerca de los cuidados posteriores.",
  },
  {
    id: "ortodoncia",
    name: "Ortodoncia",
    duration: 30,
    priceCents: 15000,
    icon: "ortodoncia",
    description: "Evaluación y atención de tratamientos de ortodoncia.",
    intent: "Para consultas sobre alineación dental y ortodoncia.",
    visit: "Comenta tus objetivos y antecedentes de tratamiento para revisar las alternativas.",
  },
  {
    id: "endodoncia",
    name: "Endodoncia",
    duration: 60,
    priceCents: 25000,
    icon: "endodoncia",
    description: "Atención especializada para tratamientos de conducto.",
    intent: "Para evaluar dolor dental y tratamientos de conducto.",
    visit: "Describe tus síntomas y trae estudios previos si los tienes.",
  },
  {
    id: "restauraciones",
    name: "Restauraciones",
    duration: 45,
    priceCents: 14000,
    icon: "control",
    description: "Restauración de piezas dentales y control de su estado.",
    intent: "Para reparar piezas dentales y recuperar su función.",
    visit: "Comenta molestias o tratamientos previos de la pieza a revisar.",
  },
  {
    id: "protesis",
    name: "Prótesis",
    duration: 45,
    priceCents: 30000,
    icon: "implantes",
    description: "Evaluación de alternativas protésicas para reemplazar piezas dentales.",
    intent: "Para conversar sobre prótesis dentales.",
    visit: "Comenta tus necesidades y trae prótesis anteriores si corresponde.",
  },
  {
    id: "blanqueamiento",
    name: "Blanqueamiento",
    duration: 45,
    priceCents: 22000,
    icon: "estetica",
    description: "Evaluación y tratamiento estético de blanqueamiento dental.",
    intent: "Para consultar opciones de blanqueamiento dental.",
    visit: "Comenta tus expectativas y tratamientos dentales recientes.",
  },
];

const weekdayNames = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const scheduleDays = [...schedule.workingDays].sort((first, second) => first - second);
const consecutive = scheduleDays.length > 1 && scheduleDays.every((day, index) => day === scheduleDays[0] + index);
const days = consecutive
  ? `${weekdayNames[scheduleDays[0]]} a ${weekdayNames[scheduleDays[scheduleDays.length - 1]]}`
  : new Intl.ListFormat("es-PE").format(scheduleDays.map((day) => weekdayNames[day]));
const hours = [schedule.openingHour, schedule.closingHour].map((hour) => `${String(hour).padStart(2, "0")}:00`).join("–");

export const openingHours = days ? `${days[0].toLocaleUpperCase("es-PE")}${days.slice(1)} · ${hours}` : "Horario por confirmar";
