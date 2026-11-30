"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ClinicBrand } from "@/app/components/clinic-brand";
import { PublicIcon } from "@/app/components/public-icon";
import { lookupDniReniec } from "@/app/components/reniec-lookup";
import {
  BookingError,
  bookingMessage,
  calendarHref,
  isBookingDay,
  postBooking,
  price,
  readableDate,
  reservationPath,
  todayInLima,
  useHoldClock,
  useMonthAvailability,
  useSlots,
  type Appointment,
  type AppointmentStatus,
  type Catalog,
  type Hold,
  type MonthlyAvailability,
  type Slot,
} from "./reserva";
import { CalendarPicker } from "./calendar-picker";
import styles from "./booking.module.css";

const bookingStatusLabels: Record<AppointmentStatus, string> = {
  PENDING: "Pendiente de confirmación (retenido 10 min)",
  CONFIRMED: "Confirmada",
  CANCELLED: "Cancelada",
  EXPIRED: "Vencida",
  RESCHEDULED: "Reprogramada",
  CHECKED_IN: "Paciente en sede",
  IN_PROGRESS: "En atención",
  COMPLETED: "Atendida",
  NO_SHOW: "Inasistencia",
};

function generateAttemptKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// 3 pasos fluidos del nuevo flujo:
// 1. Elegir día en calendario -> se despliega selector animado de horarios (30 min / 45 min)
// 2. Completar datos del paciente
// 3. Pantalla de confirmación con el resumen
type BookingStep = 1 | 2 | 3;

function addMinutesToTime(time: string, deltaMinutes: number) {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + deltaMinutes;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

type PatientForm = {
  name: string;
  phone: string;
  dni: string;
  reason: string;
  whatsappOptIn: boolean;
};

const emptyForm: PatientForm = {
  name: "",
  phone: "",
  dni: "",
  reason: "",
  whatsappOptIn: true,
};

const LOCAL_PATIENT_STORAGE_KEY = "dental.reservar.patients.v1";

type StoredDevicePatient = {
  dni: string;
  name: string;
  phone: string;
  updatedAt: number;
};

function readStoredPatientByDni(dni: string): StoredDevicePatient | null {
  if (typeof window === "undefined" || !/^\d{8}$/.test(dni)) return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_PATIENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, StoredDevicePatient> | null;
    const entry = parsed?.[dni];
    if (!entry || typeof entry.name !== "string" || typeof entry.phone !== "string") return null;
    return entry;
  } catch {
    return null;
  }
}

function saveStoredPatientByDni(entry: { dni: string; name: string; phone: string }) {
  if (typeof window === "undefined" || !/^\d{8}$/.test(entry.dni)) return;
  try {
    const raw = window.localStorage.getItem(LOCAL_PATIENT_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, StoredDevicePatient>) : {};
    const record: Record<string, StoredDevicePatient> =
      parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { ...parsed } : {};
    record[entry.dni] = {
      dni: entry.dni,
      name: entry.name.trim(),
      phone: entry.phone.trim(),
      updatedAt: Date.now(),
    };
    const keys = Object.keys(record).sort((a, b) => (record[b]?.updatedAt ?? 0) - (record[a]?.updatedAt ?? 0));
    const trimmed = Object.fromEntries(keys.slice(0, 10).map((key) => [key, record[key]]));
    window.localStorage.setItem(LOCAL_PATIENT_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignorar errores de cuota o modo privado en localStorage.
  }
}

export default function BookingFlow({
  catalog,
  initialServiceId,
  location,
  initialMonthData = null,
}: {
  catalog: Catalog;
  initialServiceId: string;
  location: string;
  initialMonthData?: MonthlyAvailability | null;
}) {
  const [step, setStep] = useState<BookingStep>(1);

  // Auto-asignación condicional de Servicio
  const defaultServiceId =
    initialServiceId || (catalog.services.length > 0 ? catalog.services[0].id : "");
  const [serviceId, setServiceId] = useState(defaultServiceId);

  // Auto-asignación condicional de Doctor:
  // Si hay un solo doctor, no muestres selector de doctor (asígnalo automáticamente)
  const singleDoctor = catalog.professionals.length === 1;
  const defaultProfessionalId = singleDoctor ? catalog.professionals[0].id : "any";
  const [professionalId, setProfessionalId] = useState(defaultProfessionalId);

  // Fecha seleccionada y mes visible en calendario
  const todayStr = todayInLima();
  const [visibleMonth, setVisibleMonth] = useState(() => todayStr.slice(0, 7));
  const [manualDate, setManualDate] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);

  // Disponibilidad mensual en tiempo real (detecta días llenos, regla de 15 min y consultas presenciales)
  const monthHook = useMonthAvailability(visibleMonth, serviceId, professionalId, initialMonthData);
  const monthDays = monthHook.data?.days;

  // Resolver la fecha activa: al inicio (sin selección manual), saltar al próximo día con cupo;
  // si el usuario ingresa manualmente una fecha, respetarla para mostrar su estado real (bloqueada, domingo o disponible).
  const date = manualDate ?? monthHook.data?.nextAvailableDate ?? todayStr;

  const selectedDayState = monthDays?.[date];
  const isSelectedDateBlocked = Boolean(
    (date && !isBookingDay(date, todayStr)) || (selectedDayState && !selectedDayState.reservable),
  );

  // Slots del backend mediante hook reactivo useSlots (se abre automáticamente al seleccionar día válido)
  const canQuerySlots = step === 1 && Boolean(date) && !isSelectedDateBlocked;
  const slotsHook = useSlots(date, serviceId, professionalId, canQuerySlots);
  const availableSlots = slotsHook.slots;
  const intervals = slotsHook.daily?.intervalos ?? [];
  const slotsLoading = slotsHook.loading;
  const slotsError = slotsHook.error;

  // Formulario del paciente
  const [patient, setPatient] = useState<PatientForm>(emptyForm);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [reniecBusy, setReniecBusy] = useState(false);
  const [reniecNote, setReniecNote] = useState("");

  // Cita creada
  const [hold, setHold] = useState<Hold | null>(null);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");

  const headingRef = useRef<HTMLHeadingElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const reservationAttempt = useRef<{ payload: string; key: string } | null>(null);
  const reniecSeqRef = useRef(0);
  const reniecAbortRef = useRef<AbortController | null>(null);
  // Candado sincrono para evitar doble POST en el mismo frame (FE-05).
  const submitLockRef = useRef(false);

  // Cualquier edición manual de DNI o nombre invalida y aborta la consulta RENIEC en vuelo (FE-02).
  function invalidateReniecLookup() {
    reniecSeqRef.current += 1;
    if (reniecAbortRef.current) {
      reniecAbortRef.current.abort();
      reniecAbortRef.current = null;
    }
    setReniecBusy(false);
  }

  const currentService = catalog.services.find((s) => s.id === serviceId) ?? catalog.services[0];
  const assignedDoctor = catalog.professionals.find((p) => p.id === professionalId) ?? catalog.professionals[0];

  const remaining = useHoldClock(step === 3 && hold?.appointment?.status === "PENDING" ? (hold?.expiresAt ?? undefined) : undefined);

  // Focus accesible al cambiar de paso principal
  useEffect(() => {
    headingRef.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  function goToStep(next: BookingStep) {
    setServerError("");
    setStep(next);
  }

  async function consultReniec(rawDni: string, overwriteName: boolean) {
    const clean = rawDni.replace(/\D/g, "").slice(0, 8);
    if (clean.length !== 8) {
      setReniecNote("Ingresa un DNI de 8 dígitos para autocompletar el nombre.");
      return;
    }
    const localStored = readStoredPatientByDni(clean);
    if (localStored) {
      setPatient((prev) => ({
        ...prev,
        dni: clean,
        name: overwriteName || !prev.name.trim() ? localStored.name : prev.name,
        phone: overwriteName || !prev.phone.trim() ? localStored.phone : prev.phone,
      }));
      setFormErrors((prev) => {
        if (!prev.name && !prev.phone) return prev;
        const next = { ...prev };
        delete next.name;
        delete next.phone;
        return next;
      });
      setReniecNote("✓ Nombre y teléfono completados automáticamente.");
      return;
    }
    // Anula cualquier consulta en vuelo antes de iniciar una nueva.
    if (reniecAbortRef.current) reniecAbortRef.current.abort();
    const controller = new AbortController();
    reniecAbortRef.current = controller;
    const seq = ++reniecSeqRef.current;
    setReniecBusy(true);
    setReniecNote("");
    try {
      const res = await lookupDniReniec(clean, controller.signal);
      if (controller.signal.aborted || seq !== reniecSeqRef.current) return;
      if (res.ok && res.fullName) {
        setPatient((prev) => ({
          ...prev,
          dni: clean,
          name: overwriteName || !prev.name.trim() ? res.fullName! : prev.name,
          phone: res.phone && (overwriteName || !prev.phone.trim()) ? res.phone : prev.phone,
        }));
        if (res.phone) {
          setFormErrors((prev) => {
            if (!prev.name && !prev.phone) return prev;
            const next = { ...prev };
            delete next.name;
            delete next.phone;
            return next;
          });
        }
        setReniecNote(
          res.phone ? "✓ Nombre y teléfono completados automáticamente." : "✓ Nombre completado automáticamente.",
        );
      } else {
        setReniecNote(res.message ?? res.error ?? "No se encontró ese DNI; escribe tu nombre manualmente.");
      }
    } catch {
      if (!controller.signal.aborted && seq === reniecSeqRef.current) {
        setReniecNote("No pudimos verificar el DNI ahora; escribe tu nombre manualmente.");
      }
    } finally {
      // Solo la petición dueña del ref actual puede liberar el estado de ocupado.
      if (reniecAbortRef.current === controller) {
        reniecAbortRef.current = null;
        setReniecBusy(false);
      }
    }
  }

  // Validación en cliente del Paso 2
  function validatePatientClient(): boolean {
    const errors: Record<string, string> = {};
    const cleanPhone = patient.phone.trim().replace(/[\s()-]/g, "");
    if (!/^\+?\d{7,15}$/.test(cleanPhone)) {
      errors.phone = "Ingresa un teléfono válido de 7 a 15 dígitos.";
    }
    if (!patient.name.trim() || patient.name.trim().length < 2) {
      errors.name = "Por favor ingresa tu nombre y apellido (mínimo 2 caracteres).";
    }
    setFormErrors(errors);
    if (errors.phone) {
      phoneInputRef.current?.focus();
    } else if (errors.name) {
      nameInputRef.current?.focus();
    }
    return Object.keys(errors).length === 0;
  }

  // Enviar reserva (Paso 2 -> Paso 3)
  async function handleSubmitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSlot || !currentService || submitting || submitLockRef.current) return;

    if (!validatePatientClient()) return;

    // El candado se toma solo después de validar para que un error de validación
    // no deje el envío bloqueado permanentemente (FE-05).
    submitLockRef.current = true;
    setSubmitting(true);
    setServerError("");

    try {
      const normalizedPhone = patient.phone.trim().replace(/[\s()-]/g, "");
      const data = {
        serviceId: currentService.id,
        date: selectedSlot.date,
        time: selectedSlot.time,
        professionalId: selectedSlot.professionalId,
        name: patient.name.trim(),
        phone: patient.phone.trim(),
        dni: patient.dni.trim() || (/^\d{8}$/.test(normalizedPhone) ? normalizedPhone : undefined),
        reason: patient.reason.trim() || undefined,
        whatsappOptIn: patient.whatsappOptIn,
        confirmNow: true,
      };

      const payload = JSON.stringify(data);
      if (reservationAttempt.current?.payload !== payload) {
        reservationAttempt.current = { payload, key: generateAttemptKey() };
      }

      const result = await postBooking<Hold>("/api/reservas", data, reservationAttempt.current.key);
      if (data.dni && /^\d{8}$/.test(data.dni)) {
        saveStoredPatientByDni({ dni: data.dni, name: data.name, phone: data.phone });
      }
      setHold(result);
      setAppointment(result.appointment);
      goToStep(3);
    } catch (err) {
      if (err instanceof BookingError && (err.status === 409 || err.status === 410)) {
        setServerError(bookingMessage(err));
        setSelectedSlot(null);
        monthHook.refresh();
        slotsHook.refresh();
        goToStep(1);
      } else {
        setServerError(bookingMessage(err));
      }
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  }

  // Confirmar cita desde pantalla de confirmación
  async function handleConfirmBooking() {
    if (!hold || submitting || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setServerError("");
    const url = reservationPath(hold.token);
    try {
      const res = await postBooking<{ appointment: Appointment }>(url, { action: "confirm" });
      setAppointment(res.appointment);
    } catch (err) {
      setServerError(bookingMessage(err));
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  }

  const scheduleRef = useRef<HTMLDivElement>(null);

  // Agrupamiento de intervalos (30 min) para el selector desplegable
  const morningIntervals = intervals.filter((item) => item.time < "12:00");
  const afternoonIntervals = intervals.filter((item) => item.time >= "12:00");
  const secondBlockTime =
    selectedSlot && currentService && currentService.duration > 30
      ? addMinutesToTime(selectedSlot.time, 30)
      : null;

  function renderIntervalButton(item: NonNullable<typeof slotsHook.daily>["intervalos"] extends (infer T)[] | undefined ? T : never) {
    const isChosen = Boolean(
      selectedSlot && selectedSlot.time === item.time && selectedSlot.date === date,
    );
    const isSecondCoveredBlock = Boolean(secondBlockTime && item.time === secondBlockTime);
    const isDisabled = !item.available;

    let statusLabel = "Disponible";
    if (isChosen) {
      statusLabel = currentService.duration > 30 ? "✓ 2 bloques" : "✓ Elegido";
    } else if (isSecondCoveredBlock) {
      statusLabel = "Incluido (45m)";
    } else if (!item.available) {
      if (item.status === "blocked") {
        statusLabel = item.reason?.toLowerCase().includes("cirug") ? "Cirugía" : "Bloqueado";
      } else if (item.status === "occupied") {
        statusLabel = "Ocupado";
      } else if (item.status === "cutoff") {
        statusLabel = "< 15m / Cierre";
      } else {
        statusLabel = "No disp.";
      }
    }

    return (
      <button
        key={item.time}
        type="button"
        disabled={isDisabled}
        title={!item.available && item.reason ? item.reason : undefined}
        className={`${styles.slotBtn} ${
          isChosen || isSecondCoveredBlock ? styles.slotBtnChosen : ""
        } ${isDisabled && !isSecondCoveredBlock ? styles.slotBtnLocked : ""}`}
        onClick={() => {
          if (!item.available) return;
          setSelectedSlot({
            date,
            time: item.time,
            professionalId: item.professionalId ?? assignedDoctor.id,
            professionalName: item.professionalName ?? assignedDoctor.name,
          });
        }}
        aria-pressed={isChosen}
      >
        <span className={styles.slotTime}>{item.time}</span>
        <span className={styles.slotMeta}>{statusLabel}</span>
      </button>
    );
  }

  return (
    <main className={styles.page}>
      <header className={styles.flowHeader}>
        <ClinicBrand />
        <Link href="/" className={styles.backHomeLink}>
          Volver a la portada
        </Link>
      </header>

      {/* Indicador de 3 pasos */}
      <nav aria-label="Progreso de reserva" className={styles.stepProgressContainer}>
        <ol className={styles.stepProgressList}>
          {[
            { num: 1, label: "Día y horario" },
            { num: 2, label: "Tus datos" },
            { num: 3, label: "Confirmación" },
          ].map(({ num, label }) => (
            <li
              key={num}
              className={`${styles.stepProgressItem} ${
                step === num ? styles.stepActive : step > num ? styles.stepDone : ""
              }`}
            >
              <span className={styles.stepBadge}>
                {step > num ? "✓" : num}
              </span>
              <span className={styles.stepLabel}>{label}</span>
            </li>
          ))}
        </ol>
      </nav>

      <div className={styles.flowContainer}>
        {/* PASO 1: CALENDARIO + SELECTOR DESPLEGABLE DE HORARIOS */}
        {step === 1 && (
          <section className={styles.stepCard} aria-labelledby="step-1-heading">
            <h1 id="step-1-heading" tabIndex={-1} ref={headingRef} className={styles.stepTitle}>
              Paso 1: Elige el día y horario
            </h1>
            <p className={styles.stepSubtitle}>
              Selecciona una fecha en el calendario para desplegar los horarios disponibles. Los días sin cupos o sin doctores disponibles están deshabilitados.
            </p>

            {serverError && <div className={styles.errorAlert}>{serverError}</div>}

            <div className={styles.selectorsBar}>
              {/* Regla condicional: Selector de servicio solo si hay más de uno */}
              {catalog.services.length > 1 ? (
                <div className={styles.selectorBlock}>
                  <label htmlFor="service-select" className={styles.selectorLabel}>
                    Tratamiento o servicio:
                  </label>
                  <select
                    id="service-select"
                    value={serviceId}
                    onChange={(e) => {
                      setServiceId(e.target.value);
                      setSelectedSlot(null);
                    }}
                    className={styles.selectInput}
                  >
                    {catalog.services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.duration} min · {price(s.priceCents)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className={styles.autoAssignedNotice}>
                  Servicio: <strong>{currentService.name}</strong> ({currentService.duration} min)
                </div>
              )}

              {/* Regla condicional: Selector de doctor solo si hay más de uno */}
              {catalog.professionals.length > 1 ? (
                <div className={styles.selectorBlock}>
                  <label htmlFor="doctor-select" className={styles.selectorLabel}>
                    Odontólogo de preferencia:
                  </label>
                  <select
                    id="doctor-select"
                    value={professionalId}
                    onChange={(e) => {
                      setProfessionalId(e.target.value);
                      setSelectedSlot(null);
                    }}
                    className={styles.selectInput}
                  >
                    <option value="any">Primer profesional disponible</option>
                    {catalog.professionals.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.title})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className={styles.autoAssignedNotice}>
                  <PublicIcon name="professional" />
                  <span>
                    Profesional: <strong>{assignedDoctor.name}</strong> ({assignedDoctor.title})
                  </span>
                </div>
              )}
            </div>

            {/* Cuadrantes adaptables: Calendario a la izquierda + Horarios al costado */}
            <div className={styles.bookingSplit}>
              <div className={styles.calendarColumn}>
                <div className={styles.calendarWrapper}>
                  <CalendarPicker
                    selectedDate={date}
                    dayStates={monthDays}
                    loadingMonth={monthHook.loading}
                    onMonthChange={(m) => setVisibleMonth(m)}
                    onSelectDate={(newDate) => {
                      setManualDate(newDate || null);
                      setSelectedSlot(null);
                      if (newDate && newDate.length >= 7) {
                        setVisibleMonth(newDate.slice(0, 7));
                      }
                    }}
                  />
                </div>

                {isSelectedDateBlocked ? (
                  <div className={styles.errorAlert}>
                    {selectedDayState?.status === "NO_DOCTORS"
                      ? "No hay doctores disponibles en esta fecha (agenda bloqueada). Por favor selecciona otro día."
                      : "El día seleccionado ya no tiene horarios web disponibles y no es reservable. Elige otra fecha en el calendario."}
                  </div>
                ) : (
                  <div className={styles.selectedDateBanner}>
                    Fecha seleccionada: <strong>{readableDate(date)}</strong>
                    {selectedDayState && selectedDayState.availableCount > 0 && (
                      <span> · {selectedDayState.availableCount} horarios disponibles</span>
                    )}
                  </div>
                )}

                <div className={styles.walkInBanner}>
                  <PublicIcon name="clock" />
                  <div>
                    <strong>
                      {monthHook.data?.todayStatus === "CUTOFF_WALKIN"
                        ? "Hoy: se aceptan consultas presenciales (con posible espera)"
                        : "Reservas web con 15 min de anticipación"}
                    </strong>
                    <span>
                      {monthHook.data?.walkInMessage ||
                        "Toda reserva en línea debe realizarse al menos 15 minutos antes del horario previsto. Si pasas ese margen dentro del horario de atención, se aceptan consultas presenciales en el consultorio (con posible espera)."}
                    </span>
                  </div>
                </div>
              </div>

              {/* Cuadrante derecho: Selector de horarios al costado del calendario */}
              <div className={styles.scheduleColumn}>
                {!isSelectedDateBlocked && date ? (
                  <div
                    key={`${date}-${serviceId}`}
                    ref={scheduleRef}
                    className={styles.scheduleDrawer}
                    aria-live="polite"
                  >
                    <div className={styles.scheduleDrawerHeader}>
                      <h2 className={styles.scheduleDrawerTitle}>
                        Horarios para el {readableDate(date)}
                      </h2>
                      <button
                        type="button"
                        onClick={() => slotsHook.refresh()}
                        className={styles.refreshBtn}
                      >
                        Actualizar cupos
                      </button>
                    </div>

                    <div className={styles.intervalPolicyNote}>
                      {currentService.duration > 30 ? (
                        <>
                          Los intervalos son de <strong>30 min</strong> y <strong>{currentService.name}</strong> dura{" "}
                          <strong>{currentService.duration} min</strong>: al confirmar la reserva se reservarán{" "}
                          <strong>2 bloques consecutivos</strong> para evitar cruces de atención.
                        </>
                      ) : (
                        <>
                          Intervalos de <strong>30 min</strong> ({currentService.duration} min por consulta). Los horarios en gris ya están reservados, en cirugía o bloqueados.
                        </>
                      )}
                    </div>

                    {slotsLoading && (
                      <div className={styles.loadingBox}>
                        <span className={styles.spinner} />
                        <p>Consultando horarios disponibles en tiempo real con el consultorio...</p>
                      </div>
                    )}

                    {!slotsLoading && slotsError && (
                      <div className={styles.errorAlert}>
                        <p>{slotsError}</p>
                        <button
                          type="button"
                          onClick={() => slotsHook.refresh()}
                          className={styles.retryBtn}
                        >
                          Reintentar consulta
                        </button>
                      </div>
                    )}

                    {!slotsLoading && !slotsError && availableSlots.length === 0 && (
                      <div className={styles.emptyBox}>
                        <PublicIcon name="calendar" />
                        <h3>Este día ya no es reservable en línea</h3>
                        <p>
                          {slotsHook.daily?.mensajeWalkIn ||
                            "Todos los turnos de esta fecha están ocupados, bloqueados o superaron el límite de 15 minutos previos."}
                        </p>
                      </div>
                    )}

                    {!slotsLoading && !slotsError && availableSlots.length > 0 && (
                      <div className={styles.slotsContainer}>
                        {morningIntervals.length > 0 && (
                          <div className={styles.slotGroup}>
                            <h3 className={styles.slotGroupTitle}>Mañana (09:00 a 12:00)</h3>
                            <div className={styles.slotGrid}>
                              {morningIntervals.map((item) => renderIntervalButton(item))}
                            </div>
                          </div>
                        )}

                        {afternoonIntervals.length > 0 && (
                          <div className={styles.slotGroup}>
                            <h3 className={styles.slotGroupTitle}>Tarde (12:00 a 17:00)</h3>
                            <div className={styles.slotGrid}>
                              {afternoonIntervals.map((item) => renderIntervalButton(item))}
                            </div>
                          </div>
                        )}

                        {selectedSlot && (
                          <div className={styles.chosenSlotBanner}>
                            Horario seleccionado (se reservará al confirmar en el siguiente paso):{" "}
                            <strong>
                              {selectedSlot.time}
                              {secondBlockTime ? ` – ${addMinutesToTime(selectedSlot.time, currentService.duration)} (2 bloques de 30 min)` : ""}
                            </strong>{" "}
                            del {readableDate(selectedSlot.date)}
                          </div>
                        )}

                        <div className={styles.actionRow}>
                          <button
                            type="button"
                            className="button"
                            disabled={!selectedSlot}
                            onClick={() => goToStep(2)}
                          >
                            Completar mis datos <PublicIcon name="arrow" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className={styles.emptyBox}>
                    <PublicIcon name="calendar" />
                    <h3>Elige una fecha disponible</h3>
                    <p>Selecciona un día habilitado en el calendario para ver sus horarios disponibles al instante.</p>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* PASO 2: COMPLETAR DATOS DEL PACIENTE */}
        {step === 2 && selectedSlot && (
          <section className={styles.stepCard} aria-labelledby="step-2-heading">
            <h1 id="step-2-heading" tabIndex={-1} ref={headingRef} className={styles.stepTitle}>
              Paso 2: Completa tus datos de paciente
            </h1>
            <p className={styles.stepSubtitle}>
              Cita para el <strong>{readableDate(selectedSlot.date)} a las {selectedSlot.time}</strong> · {currentService.name}.
            </p>

            {serverError && <div className={styles.errorAlert}>{serverError}</div>}

            <form onSubmit={handleSubmitBooking} className={styles.patientForm} noValidate aria-labelledby="step-2-heading">
              <div className={styles.formRow}>
                <div className={styles.formField}>
                  <label htmlFor="patient-dni" className={styles.formLabel}>
                    DNI (opcional)
                  </label>
                  <div className={styles.reniecInputRow}>
                    <input
                      id="patient-dni"
                      name="dni"
                      type="text"
                      inputMode="numeric"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      enterKeyHint="next"
                      maxLength={8}
                      aria-describedby={reniecNote ? "patient-dni-status" : undefined}
                      placeholder="Ej. 45678901"
                      value={patient.dni}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, "").slice(0, 8);
                        invalidateReniecLookup();
                        setPatient((prev) => ({ ...prev, dni: val }));
                        if (val.length === 8 && (!patient.name.trim() || !patient.phone.trim())) {
                          void consultReniec(val, false);
                        }
                      }}
                      className={styles.textInput}
                    />
                    <button
                      type="button"
                      className="button-secondary"
                      aria-label="Autocompletar nombre con DNI"
                      disabled={reniecBusy || patient.dni.replace(/\D/g, "").length !== 8}
                      onClick={() => void consultReniec(patient.dni, true)}
                    >
                      {reniecBusy ? "Buscando…" : "Autocompletar"}
                    </button>
                  </div>
                  {reniecNote && (
                    <span
                      id="patient-dni-status"
                      role="status"
                      aria-live="polite"
                      className={reniecNote.startsWith("✓") ? styles.reniecSuccessMsg : styles.reniecMutedMsg}
                    >
                      {reniecNote}
                    </span>
                  )}
                </div>

                <div className={styles.formField}>
                  <label htmlFor="patient-phone" className={styles.formLabel}>
                    Teléfono / Celular <span className={styles.req}>*</span>
                  </label>
                  <input
                    ref={phoneInputRef}
                    id="patient-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    enterKeyHint="next"
                    maxLength={30}
                    required
                    aria-invalid={Boolean(formErrors.phone)}
                    aria-describedby={formErrors.phone ? "patient-phone-error" : undefined}
                    placeholder="Ej. 966000000"
                    value={patient.phone}
                    onChange={(e) => {
                      const nextPhone = e.target.value;
                      setPatient({ ...patient, phone: nextPhone });
                      if (formErrors.phone && /^\+?\d{7,15}$/.test(nextPhone.trim().replace(/[\s()-]/g, ""))) {
                        setFormErrors((prev) => {
                          const rest = { ...prev };
                          delete rest.phone;
                          return rest;
                        });
                      }
                    }}
                    className={`${styles.textInput} ${formErrors.phone ? styles.inputError : ""}`}
                  />
                  {formErrors.phone && (
                    <span id="patient-phone-error" className={styles.fieldErrorMsg}>
                      {formErrors.phone}
                    </span>
                  )}
                </div>
              </div>

              <div className={styles.formField}>
                <label htmlFor="patient-name" className={styles.formLabel}>
                  Nombre completo <span className={styles.req}>*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="patient-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
                  minLength={2}
                  maxLength={120}
                  required
                  aria-invalid={Boolean(formErrors.name)}
                  aria-describedby={formErrors.name ? "patient-name-error" : undefined}
                  placeholder="Ingresa tu nombre y apellido"
                  value={patient.name}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    invalidateReniecLookup();
                    setPatient({ ...patient, name: nextName });
                    if (formErrors.name && nextName.trim().length >= 2) {
                      setFormErrors((prev) => {
                        const rest = { ...prev };
                        delete rest.name;
                        return rest;
                      });
                    }
                  }}
                  className={`${styles.textInput} ${formErrors.name ? styles.inputError : ""}`}
                />
                {formErrors.name && (
                  <span id="patient-name-error" className={styles.fieldErrorMsg}>
                    {formErrors.name}
                  </span>
                )}
              </div>

              <div className={styles.formField}>
                <label htmlFor="patient-reason" className={styles.formLabel}>
                  Síntomas o qué debe saber el dentista (opcional)
                </label>
                <textarea
                  id="patient-reason"
                  name="reason"
                  rows={3}
                  maxLength={500}
                  placeholder="Ej. dolor, sensibilidad al frío, inflamación o cualquier detalle útil para tu atención..."
                  value={patient.reason}
                  onChange={(e) => setPatient({ ...patient, reason: e.target.value })}
                  className={styles.textInput}
                />
              </div>

              <div className={styles.checkboxField}>
                <label className={styles.checkboxLabel}>
                  <input
                    name="whatsappOptIn"
                    type="checkbox"
                    checked={patient.whatsappOptIn}
                    onChange={(e) => setPatient({ ...patient, whatsappOptIn: e.target.checked })}
                    className={styles.checkboxInput}
                  />
                  <span>Autorizo que recepción me envíe recordatorios y confirmación por WhatsApp</span>
                </label>
              </div>

              <div className={styles.actionRow}>
                <button
                  type="submit"
                  disabled={submitting}
                  className="button"
                >
                  {submitting ? "Procesando cita..." : "Confirmar reserva"} <PublicIcon name="arrow" />
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => goToStep(1)}
                  disabled={submitting}
                >
                  Cambiar horario
                </button>
              </div>
            </form>
          </section>
        )}

        {/* PASO 3: PANTALLA DE CONFIRMACIÓN */}
        {step === 3 && (appointment || hold?.appointment) && (
          <section className={styles.stepCard} aria-labelledby="step-3-heading">
            {(() => {
              const appt = appointment ?? hold!.appointment;
              const isConfirmed = appt.status === "CONFIRMED";

              return (
                <>
                  <div className={styles.successHeader}>
                    <div className={styles.successIcon}>✓</div>
                    <h1 id="step-3-heading" tabIndex={-1} ref={headingRef} className={styles.stepTitle}>
                      {isConfirmed ? "¡Tu cita ha sido confirmada!" : "¡Tu turno ha sido reservado!"}
                    </h1>
                    <p className={styles.stepSubtitle}>
                      {isConfirmed
                        ? "Te esperamos en el consultorio. Recepción te enviará un recordatorio de confirmación 30 minutos antes."
                        : "Tu horario se encuentra retenido. Confirma tu cita para asegurar tu atención."}
                    </p>
                  </div>

                  {remaining !== null && remaining > 0 && !isConfirmed && (
                    <div className={styles.holdTimerNotice}>
                      Tiempo restante para confirmar la retención: <strong>{remaining} segundos</strong>
                    </div>
                  )}

                  {serverError && <div className={styles.errorAlert}>{serverError}</div>}

                  <div className={styles.summaryCard}>
                    <h2 className={styles.summaryTitle}>Resumen de la Cita Odontológica</h2>
                    <dl className={styles.summaryList}>
                      <div className={styles.summaryItem}>
                        <dt>Paciente</dt>
                        <dd>{appt.patientName || patient.name}</dd>
                      </div>
                      <div className={styles.summaryItem}>
                        <dt>Tratamiento / Servicio</dt>
                        <dd>{appt.serviceName} ({currentService.duration} min)</dd>
                      </div>
                      <div className={styles.summaryItem}>
                        <dt>Odontólogo asignado</dt>
                        <dd>
                          {appt.professionalName} ({catalog.professionals.find((p) => p.id === appt.professionalId)?.title ?? assignedDoctor.title})
                        </dd>
                      </div>
                      <div className={styles.summaryItem}>
                        <dt>Fecha y Hora</dt>
                        <dd>{readableDate(appt.date)} a las {appt.time}</dd>
                      </div>
                      <div className={styles.summaryItem}>
                        <dt>Ubicación</dt>
                        <dd>{location}</dd>
                      </div>
                      <div className={styles.summaryItem}>
                        <dt>Precio referencial</dt>
                        <dd>{price(appt.priceCents)}</dd>
                      </div>
                      {patient.reason && (
                        <div className={styles.summaryItemFull}>
                          <dt>Síntomas o qué debe saber el dentista</dt>
                          <dd>{patient.reason}</dd>
                        </div>
                      )}
                      <div className={styles.summaryItemFull}>
                        <dt>Estado de la cita</dt>
                        <dd className={styles.statusBadge}>{bookingStatusLabels[appt.status] ?? appt.status}</dd>
                      </div>
                    </dl>
                  </div>

                  <div className={styles.confirmationActions}>
                    {!isConfirmed && (
                      <button
                        type="button"
                        onClick={handleConfirmBooking}
                        disabled={submitting}
                        className="button"
                      >
                        {submitting ? "Confirmando..." : "Confirmar cita ahora"}
                      </button>
                    )}

                    <a
                      href={calendarHref(appt)}
                      download={`cita-${appt.date}.ics`}
                      className="button-secondary"
                    >
                      Añadir a mi calendario (.ics)
                    </a>

                    {hold?.token && (
                      <>
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={async () => {
                            const fullUrl = `${window.location.origin}/mi-cita/${hold.token}`;
                            if (!navigator.clipboard?.writeText) {
                              setServerError("Este navegador no permite copiar el enlace. Usa «Gestionar mi cita» para abrirlo.");
                              return;
                            }
                            try {
                              await navigator.clipboard.writeText(fullUrl);
                              setServerError("");
                              setCopiedLink(true);
                            } catch {
                              setServerError("No se pudo copiar el enlace. Usa «Gestionar mi cita» para abrirlo.");
                            }
                          }}
                        >
                          {copiedLink ? "✓ Enlace copiado" : "Copiar enlace de mi cita"}
                        </button>
                        <Link
                          href={`/mi-cita/${hold.token}`}
                          className={styles.manageAppointmentLink}
                        >
                          Gestionar o reprogramar mi cita
                        </Link>
                      </>
                    )}

                    <Link href="/" className={styles.returnHomeLink}>
                      Volver a la página principal
                    </Link>
                  </div>
                </>
              );
            })()}
          </section>
        )}
      </div>
    </main>
  );
}
