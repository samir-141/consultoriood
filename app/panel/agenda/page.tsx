"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { atLima, validDate } from "@/lib/clinic-time";
import {
  dateLabel, errorMessage, nextDate, postJson, staffFetch, statusLabels, todayLima, useStaff,
  StaffRequestError,
  type Agenda, type Appointment, type Block, type Catalog, type Patient, type Slot, type Status,
} from "./staff";
import styles from "./staff.module.css";

type Entry = { kind: "appointment"; value: Appointment } | { kind: "block"; value: Block };
type Selection = Entry | { kind: "create"; defaultTime?: string } | { kind: "new-block"; defaultStart?: string };
type CalendarResult = { key: string; agenda?: Agenda; error?: string };
type StatusFilter = "ALL" | "BLOCKS" | Status;

const transitions: Partial<Record<Status, Status[]>> = {
  CONFIRMED: ["COMPLETED", "NO_SHOW", "IN_PROGRESS", "CHECKED_IN"],
  CHECKED_IN: ["COMPLETED", "NO_SHOW", "IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETED"],
};

const QUICK_HOURS = ["09:00", "09:30", "10:15", "11:00", "11:30", "14:30", "15:15", "16:00", "16:30"];
const OPEN_MINUTE = 9 * 60;
const CLOSE_MINUTE = 17 * 60;
const STEP_MINUTES = 15;

function toMinutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function fromMinutes(total: number) {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

const START_TIMES = Array.from(
  { length: (CLOSE_MINUTE - OPEN_MINUTE) / STEP_MINUTES },
  (_, idx) => fromMinutes(OPEN_MINUTE + idx * STEP_MINUTES),
);

const END_TIMES = Array.from(
  { length: (CLOSE_MINUTE - OPEN_MINUTE) / STEP_MINUTES },
  (_, idx) => fromMinutes(OPEN_MINUTE + (idx + 1) * STEP_MINUTES),
);

function calcDefaultEndTime(startTime: string, durationMinutes: number) {
  const startMin = toMinutes(startTime);
  const stepDuration = Math.max(STEP_MINUTES, Math.ceil(durationMinutes / STEP_MINUTES) * STEP_MINUTES);
  return fromMinutes(Math.min(CLOSE_MINUTE, Math.max(startMin + STEP_MINUTES, startMin + stepDuration)));
}

export default function AgendaPage() {
  const staff = useStaff();
  const [date, setDate] = useState(todayLima);
  const [range, setRange] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [professional, setProfessional] = useState(staff.professionalId ?? "any");
  const [catalog, setCatalog] = useState<Catalog>({ services: [], professionals: [] });
  const [catalogError, setCatalogError] = useState("");
  const [result, setResult] = useState<CalendarResult>();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const [inlineBusyId, setInlineBusyId] = useState<string | null>(null);
  const [clock, setClock] = useState(0);
  const lastTrigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const mayManage = staff.role !== "ODONTOLOGO";
  const mayCreateAppointment = mayManage || Boolean(staff.professionalId);

  const query = new URLSearchParams({ date, days: String(range), professionalId: professional });
  const calendarKey = query.toString() + "#" + revision;
  const calendar = result?.key === calendarKey ? result : undefined;

  useEffect(() => {
    if (!mayCreateAppointment) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("nueva") !== "1") return;
    const timer = setTimeout(() => setSelection({ kind: "create" }), 0);
    return () => clearTimeout(timer);
  }, [mayCreateAppointment]);

  useEffect(() => {
    const initial = setTimeout(() => setClock(Date.now()), 0);
    const timer = setInterval(() => setClock(Date.now()), 30_000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    staffFetch<Catalog>("/api/catalogo", { signal: controller.signal })
      .then(setCatalog)
      .catch((problem) => {
        if (!controller.signal.aborted) setCatalogError(errorMessage(problem));
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const apiQuery = calendarKey.split("#")[0];
    staffFetch<Agenda>("/api/panel/agenda?" + apiQuery, { signal: controller.signal })
      .then((agenda) => {
        if (!controller.signal.aborted) setResult({ key: calendarKey, agenda });
      })
      .catch((problem) => {
        if (!controller.signal.aborted) setResult({ key: calendarKey, error: errorMessage(problem) });
      });
    return () => controller.abort();
  }, [calendarKey]);

  function open(value: Selection, trigger?: HTMLElement | null) {
    lastTrigger.current = trigger ?? null;
    setNotice("");
    setSelection(value);
  }

  function close() {
    setSelection(null);
    lastTrigger.current?.focus();
  }

  function finish(message: string, when?: string) {
    setNotice(message);
    setSelection(null);
    if (when) setDate(when);
    setRevision((value) => value + 1);
    heading.current?.focus();
  }

  const [inlineError, setInlineError] = useState("");

  async function quickStatus(appointmentId: string, status: Status, msg: string) {
    setInlineBusyId(appointmentId);
    setNotice("");
    setInlineError("");
    try {
      await postJson("/api/panel/agenda", { action: "status", appointmentId, status });
      setNotice(msg);
      setRevision((value) => value + 1);
    } catch (problem) {
      setInlineError(errorMessage(problem));
    } finally {
      setInlineBusyId(null);
    }
  }

  const days = Array.from({ length: range }, (_, index) => nextDate(date, index));
  const previous = nextDate(date, -range);
  const upcoming = nextDate(date, range);
  const allEntries: Entry[] = calendar?.agenda ? [
    ...calendar.agenda.appointments.map((value): Entry => ({ kind: "appointment", value })),
    ...calendar.agenda.blocks.map((value): Entry => ({ kind: "block", value })),
  ] : [];
  allEntries.sort((one, two) => one.value.time.localeCompare(two.value.time));

  const entries = allEntries.filter((entry) => {
    if (statusFilter === "ALL") return true;
    if (statusFilter === "BLOCKS") return entry.kind === "block";
    return entry.kind === "appointment" && entry.value.status === statusFilter;
  });

  const activeMode = statusFilter === "BLOCKS" ? "blocks" : range === 7 ? "week" : "day";

  return (
    <div className={styles.stack}>
      <header className={styles.intro}>
        <h1>{staff.role === "RECEPCION" ? "Agendar paciente" : mayManage ? "Agenda" : "Mi agenda"}</h1>
        <p>Horario de Lima · Navega entre días, filtra estados y gestiona turnos o bloqueos en vivo.</p>
      </header>

      <section className={`${styles.card} ${styles.stack} ${styles.masterDetailContainer}`} aria-labelledby="agenda-title" aria-busy={!calendar}>
        {/* Barra de navegación rápida y acciones principales */}
        <div className={styles.agendaNavBar}>
          <div className={styles.stack} style={{ gap: "0.45rem" }}>
            <h2 id="agenda-title" ref={heading} tabIndex={-1}>
              {range === 1 ? "Programación del día" : "Programación de la semana"}
            </h2>
            <div className={styles.segmentedGroup} role="group" aria-label="Vistas rápidas de agenda">
              <button
                type="button"
                className={`${styles.segBtn} ${activeMode === "day" ? styles.segBtnActive : ""}`}
                onClick={() => { setRange(1); setStatusFilter("ALL"); setSelection(null); }}
              >
                Vista día
              </button>
              <button
                type="button"
                className={`${styles.segBtn} ${activeMode === "week" ? styles.segBtnActive : ""}`}
                onClick={() => { setRange(7); setStatusFilter("ALL"); setSelection(null); }}
              >
                Vista semana
              </button>
              <button
                type="button"
                className={`${styles.segBtn} ${activeMode === "blocks" ? styles.segBtnActive : ""}`}
                onClick={() => { setStatusFilter(statusFilter === "BLOCKS" ? "ALL" : "BLOCKS"); setSelection(null); }}
              >
                Horas libres / Días libres ({allEntries.filter((e) => e.kind === "block").length})
              </button>
            </div>
          </div>

          <div className={styles.actions}>
            {mayCreateAppointment && (
              <button className={styles.primary} type="button" onClick={(event) => open({ kind: "create" }, event.currentTarget)}>
                {mayManage ? "Nueva cita" : "Programar cita (para asistente)"}
              </button>
            )}
            <button
              className={styles.secondary}
              type="button"
              onClick={(event) => open({ kind: "new-block" }, event.currentTarget)}
            >
              {mayManage ? "Horas libres / Días libres" : "Tomar día u horas libres"}
            </button>
          </div>
        </div>

        {/* Filtros siempre visibles cuando hay espacio */}
        <div className={styles.filtersBar} role="group" aria-label="Filtros de agenda">
          <label className={styles.field}>Periodo
            <select value={range} onChange={(event) => { setSelection(null); setRange(Number(event.target.value)); }}>
              <option value={1}>Por día</option>
              <option value={7}>Semana a partir de la fecha</option>
            </select>
          </label>
          <label className={styles.field}>Fecha
            <input type="date" min="1900-01-01" max="2100-12-31" value={date} onChange={(event) => {
              if (validDate(event.target.value)) { setSelection(null); setDate(event.target.value); }
            }} />
          </label>
          {mayManage && (
            <label className={styles.field}>Profesional
              <select value={professional} onChange={(event) => { setSelection(null); setProfessional(event.target.value); }}>
                <option value="any">Todos</option>
                {catalog.professionals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          <label className={styles.field}>Estado
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              <option value="ALL">Todos ({allEntries.length})</option>
              <option value="CONFIRMED">Confirmadas</option>
              <option value="CHECKED_IN">En sede / sala</option>
              <option value="IN_PROGRESS">En atención</option>
              <option value="COMPLETED">Asistió</option>
              <option value="NO_SHOW">No asistió</option>
              <option value="PENDING">Retenidas</option>
              <option value="BLOCKS">Horas libres / Días libres</option>
            </select>
          </label>
          <div className={styles.actions} role="group" aria-label="Navegación por fechas">
            <button className={styles.secondary} type="button" aria-label={range === 1 ? "Día anterior" : "Semana anterior"}
              disabled={!validDate(previous)} onClick={() => { setSelection(null); setDate(previous); }}>← Anterior</button>
            <button className={styles.secondary} type="button"
              onClick={() => { setSelection(null); setDate(todayLima()); }}>Hoy</button>
            <button className={styles.secondary} type="button" aria-label={range === 1 ? "Día siguiente" : "Semana siguiente"}
              disabled={!validDate(upcoming)} onClick={() => { setSelection(null); setDate(upcoming); }}>Siguiente →</button>
          </div>
        </div>

        {notice && <p className={styles.notice} role="status">{notice}</p>}
        {inlineError && <p className={styles.error} role="alert">{inlineError}</p>}
        {catalogError && <p className={styles.error} role="alert">{catalogError}</p>}
        {calendar?.error && (
          <div className={styles.stack}>
            <p className={styles.error} role="alert">{calendar.error}</p>
            <button className={styles.secondary} type="button" onClick={() => setRevision((value) => value + 1)}>Reintentar</button>
          </div>
        )}
        {!calendar && <p className={styles.muted} role="status">Cargando la agenda…</p>}

        {calendar?.agenda && (
          <div className={range === 7 && !selection ? styles.masterDetailWeekFull : styles.masterDetail}>
            {/* Columna izquierda o grilla semanal completa cuando no hay selección abierta */}
            <div className={`${styles.dayList} ${range === 7 ? styles.weekList : ""}`}>
              {days.map((day) => (
                <AgendaDay
                  key={day}
                  day={day}
                  week={range === 7}
                  entries={entries.filter((entry) => entry.value.date === day)}
                  selected={selection && "value" in selection ? selection.value.id : null}
                  mayManage={mayManage}
                  busyId={inlineBusyId}
                  clock={clock}
                  onOpen={open}
                  onQuickStatus={quickStatus}
                  onQuickSlot={(hour) => open(
                    mayManage ? { kind: "create", defaultTime: hour } : { kind: "new-block", defaultStart: hour },
                  )}
                />
              ))}
            </div>

            {/* Columna derecha: panel lateral de detalle o creación (siempre visible en vista día, o al seleccionar en semana) */}
            {(range === 1 || selection) && (
              <div className={styles.stickyCanvas}>
                {selection ? (
                  <AgendaDetail
                    key={
                      selection.kind === "appointment" || selection.kind === "block"
                        ? selection.value.id
                        : `${selection.kind}-${"defaultTime" in selection ? selection.defaultTime ?? "" : ""}-${"defaultStart" in selection ? selection.defaultStart ?? "" : ""}`
                    }
                    selection={selection}
                    mayManage={mayManage}
                    staffProfessionalId={staff.professionalId ?? null}
                    catalog={catalog}
                    date={date}
                    professional={professional}
                    onClose={close}
                    onSaved={finish}
                  />
                ) : (
                  <div className={styles.stack}>
                    <h3>Detalle y acciones rápidas</h3>
                    <p className={styles.muted}>
                      Haz clic en cualquier cita o bloqueo de la lista para ver sus detalles, cambiar su estado, reprogramar o abrir la ficha del paciente.
                    </p>
                    <div className={styles.actions}>
                      {mayCreateAppointment && (
                        <button type="button" className={styles.primary} onClick={(e) => open({ kind: "create" }, e.currentTarget)}>
                          {mayManage ? "Agendar nueva cita" : "Programar cita (para asistente)"}
                        </button>
                      )}
                      <button type="button" className={styles.secondary} onClick={(e) => open({ kind: "new-block" }, e.currentTarget)}>
                        {mayManage ? "Horas libres / Días libres" : "Registrar día u horas libres"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function AgendaDay({ day, week, entries, selected, mayManage, busyId, clock, onOpen, onQuickStatus, onQuickSlot }: {
  day: string;
  week: boolean;
  entries: Entry[];
  selected: string | null;
  mayManage: boolean;
  busyId: string | null;
  clock: number;
  onOpen: (entry: Entry, trigger: HTMLElement) => void;
  onQuickStatus: (appointmentId: string, status: Status, message: string) => void;
  onQuickSlot: (hour: string) => void;
}) {
  const orderMap = new Map(
    entries
      .filter(
        (entry) =>
          entry.kind === "appointment" &&
          !["CANCELLED", "EXPIRED", "RESCHEDULED"].includes(entry.value.status),
      )
      .map((entry, idx) => [entry.value.id, idx + 1]),
  );
  const hasEnded = (entry: Entry) =>
    entry.kind === "appointment" &&
    clock > 0 &&
    atLima(entry.value.date, entry.value.endTime).getTime() <= clock;
  const upcoming = entries.filter((entry) => !hasEnded(entry));
  const past = entries.filter(hasEnded);

  function renderEntry(entry: Entry, ended: boolean) {
    const { value } = entry;
    const orderNum = entry.kind === "appointment" ? orderMap.get(value.id) : undefined;
    const orderTag = orderNum ? `#${orderNum}` : null;
    const isAppointment = entry.kind === "appointment";
    const appt = isAppointment ? entry.value : null;
    const startMs = appt ? atLima(appt.date, appt.time).getTime() : 0;
    const openStatus = appt
      ? ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(appt.status)
      : false;

    return (
      <li key={value.id}>
        <button
          type="button"
          className={`${styles.event} ${selected === value.id ? styles.eventSelected : ""} ${ended ? styles.eventPast : ""}`}
          aria-expanded={selected === value.id}
          onClick={(event) => onOpen(entry, event.currentTarget)}
        >
          <time>{orderTag ? `${orderTag} · ` : ""}{value.time}–{value.endTime}</time>
          <span className={styles.eventTitle}>
            <strong>{isAppointment ? entry.value.patientName : entry.value.reason}</strong>
            <small>
              {isAppointment
                ? `${entry.value.serviceName}${entry.value.patientPhone ? ` · ${entry.value.patientPhone}` : ""} · `
                : "Horas libres · "}
              {value.professionalName}
              {ended ? " · Hora finalizada" : ""}
            </small>
          </span>
          <span className={styles.pill} data-status={isAppointment ? entry.value.status : undefined}>
            {isAppointment ? statusLabels[entry.value.status] : "Horas libres / Bloqueado"}
          </span>
        </button>
        {appt && openStatus && (
          <div className={styles.inlineActionBar}>
            {appt.status === "PENDING" && (
              <span className={styles.muted}>Provisional: el paciente debe confirmar desde su enlace.</span>
            )}
            {(appt.status === "CONFIRMED" || appt.status === "CHECKED_IN" || appt.status === "IN_PROGRESS") && (
              <button
                type="button"
                className={styles.miniBtn}
                disabled={busyId === appt.id}
                onClick={() => onQuickStatus(appt.id, "COMPLETED", "Asistencia registrada.")}
              >
                Asistió
              </button>
            )}
            {(appt.status === "CONFIRMED" || appt.status === "CHECKED_IN") && startMs <= clock && (
              <button
                type="button"
                className={styles.miniBtnDanger}
                disabled={busyId === appt.id}
                onClick={() => onQuickStatus(appt.id, "NO_SHOW", "Cita marcada como no asistida.")}
              >
                No asistió
              </button>
            )}
            {!mayManage && (
              <Link className={styles.miniBtn} href={`/panel/clinica?paciente=${encodeURIComponent(appt.patientId)}`}>
                Abrir ficha
              </Link>
            )}
          </div>
        )}
      </li>
    );
  }

  return (
    <section className={styles.dayCard} aria-labelledby={`day-${day}`}>
      <div className={styles.row} style={{ marginBottom: "0.55rem" }}>
        <h3 id={`day-${day}`} style={{ marginBottom: 0 }}><time dateTime={day}>{dateLabel(day, week)}</time></h3>
        <span className={styles.meta}>{entries.length} {entries.length === 1 ? "registro" : "registros"}</span>
      </div>
      {entries.length ? (
        <div className={styles.stack} style={{ gap: "0.5rem" }}>
          {upcoming.length > 0 && (
            <ul className={styles.eventList}>{upcoming.map((entry) => renderEntry(entry, false))}</ul>
          )}
          {past.length > 0 && (
            <>
              <h4 className={styles.subheading}>Hora finalizada ({past.length})</h4>
              <ul className={styles.eventList}>{past.map((entry) => renderEntry(entry, true))}</ul>
            </>
          )}
        </div>
      ) : (
        <div className={styles.stack} style={{ gap: "0.55rem" }}>
          <p className={styles.muted}>
            {mayManage ? "Día despejado. Selecciona una hora para agendar rápido:" : "Día despejado. Elige una franja si necesitas bloquear horas:"}
          </p>
          <div className={styles.quickChipRow}>
            {QUICK_HOURS.map((hour) => (
              <button
                key={hour}
                type="button"
                className={styles.chipBtn}
                onClick={() => onQuickSlot(hour)}
              >
                {mayManage ? `+ Cita ${hour}` : `Bloquear ${hour}`}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function AgendaDetail({ selection, mayManage, staffProfessionalId, catalog, date, professional, onClose, onSaved }: {
  selection: Selection; mayManage: boolean; staffProfessionalId: string | null;
  catalog: Catalog; date: string; professional: string;
  onClose: () => void; onSaved: (message: string, date?: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [moving, setMoving] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { heading.current?.focus(); }, []);

  async function mutate(fields: object, message: string) {
    setBusy(true);
    setError("");
    try {
      await postJson("/api/panel/agenda", fields);
      onSaved(message);
    } catch (problem) {
      setError(errorMessage(problem));
      setBusy(false);
    }
  }

  const appointment = selection.kind === "appointment" ? selection.value : null;
  const block = selection.kind === "block" ? selection.value : null;
  const title =
    appointment?.patientName ??
    (selection.kind === "create"
      ? (mayManage ? "Nueva cita" : "Programar cita (para asistente)")
      : block
        ? "Horas libres / Día libre"
        : "Registrar horas libres o día libre");
  const mayMove = appointment && mayManage && appointment.status === "CONFIRMED";
  const mayCancel = appointment && mayManage && !moving && ["PENDING", "CONFIRMED"].includes(appointment.status);
  const mayUnblock = block && (mayManage || (staffProfessionalId !== null && block.professionalId === staffProfessionalId));

  return (
    <section className={`${styles.stack} ${styles.detail}`} aria-labelledby="appointment-detail-title">
      <div className={styles.row}>
        <h3 ref={heading} tabIndex={-1} id="appointment-detail-title">{title}</h3>
        <button className={styles.secondary} type="button" onClick={onClose} disabled={busy}>Cerrar</button>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {appointment && (
        <>
          <dl className={styles.detailsGrid}>
            <div><dt>Servicio</dt><dd>{appointment.serviceName}</dd></div>
            <div><dt>Profesional</dt><dd>{appointment.professionalName}</dd></div>
            <div><dt>Fecha y hora</dt><dd>{dateLabel(appointment.date)} · {appointment.time}–{appointment.endTime}</dd></div>
            <div><dt>Estado</dt><dd>{statusLabels[appointment.status]}</dd></div>
            <div><dt>Teléfono</dt><dd>{appointment.patientPhone || "No registrado"}</dd></div>
            <div>
              <dt>Aviso 30m antes</dt>
              <dd>{appointment.reminder30mSentAt ? "Gestionado por asistente" : "Pendiente"}</dd>
            </div>
            {appointment.reason && (
              <div className={styles.detailsFull}>
                <dt>Observaciones</dt>
                <dd>{appointment.reason}</dd>
              </div>
            )}
          </dl>
          <div className={styles.actions}>
            {(mayManage || appointment.patientAssigned !== false) && (
              <Link className={styles.shortcutLink} href={`/panel/pacientes?paciente=${encodeURIComponent(appointment.patientId)}`}>
                Datos del paciente
              </Link>
            )}
            {!mayManage && appointment.patientAssigned !== false && !["PENDING", "EXPIRED"].includes(appointment.status) && (
              <Link className={styles.shortcutLink} href={`/panel/clinica?paciente=${encodeURIComponent(appointment.patientId)}`}>
                Ficha clínica
              </Link>
            )}
            {mayManage && appointment.status === "CONFIRMED" && !appointment.reminder30mSentAt && (
              <button
                type="button"
                className={styles.secondary}
                disabled={busy}
                onClick={() => mutate({ action: "mark_reminder_30m", appointmentId: appointment.id }, "Recordatorio de 30 min registrado.")}
              >
                Marcar aviso 30m enviado
              </button>
            )}
          </div>
          {!moving && transitions[appointment.status]?.length ? (
            <AppointmentStatusForm appointment={appointment} busy={busy} onSave={(status) => mutate(
              { action: "status", appointmentId: appointment.id, status }, "Estado de la cita actualizado.",
            )} />
          ) : null}
        </>
      )}
      {mayMove && (
        <>
          {!moving && <button className={styles.secondary} type="button" onClick={() => setMoving(true)} disabled={busy}>Reprogramar cita</button>}
          {moving && (
            <>
              <AppointmentForm catalog={catalog} date={appointment.date} professional={appointment.professionalId} appointment={appointment} onSaved={onSaved} />
              <button className={styles.secondary} type="button" onClick={() => setMoving(false)}>Volver a la cita</button>
            </>
          )}
        </>
      )}
      {mayCancel && (
        <details className={styles.options}>
          <summary>Cancelar cita</summary>
          <form className={styles.stack} onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim()) void mutate({ action: "cancel", appointmentId: appointment.id, reason: reason.trim() }, "Cita cancelada.");
          }}>
            <label className={styles.field}>Motivo
              <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={240} required />
            </label>
            <button className={styles.secondary} type="submit" disabled={busy || !reason.trim()}>Confirmar cancelación</button>
          </form>
        </details>
      )}
      {block && (
        <>
          <dl className={styles.detailsGrid}>
            <div><dt>Profesional</dt><dd>{block.professionalName}</dd></div>
            <div><dt>Horario</dt><dd>{dateLabel(block.date)} · {block.time}–{block.endTime}</dd></div>
            <div><dt>Motivo</dt><dd>{block.reason}</dd></div>
          </dl>
          {mayUnblock && (
            <details className={styles.options}>
              <summary>Quitar bloqueo</summary>
              <button className={styles.secondary} type="button" disabled={busy} onClick={() => mutate({ action: "unblock", blockId: block.id }, "Bloqueo retirado.")}>Confirmar desbloqueo</button>
            </details>
          )}
        </>
      )}
      {selection.kind === "create" && (
        <AppointmentForm
          catalog={catalog}
          date={date}
          professional={mayManage ? professional : (staffProfessionalId ?? professional)}
          defaultTime={selection.defaultTime}
          lockProfessional={!mayManage && Boolean(staffProfessionalId)}
          onSaved={onSaved}
        />
      )}
      {selection.kind === "new-block" && (
        <BlockForm
          catalog={catalog}
          date={date}
          professional={staffProfessionalId ?? professional}
          defaultStart={selection.defaultStart}
          lockProfessional={!mayManage && Boolean(staffProfessionalId)}
          onSaved={onSaved}
        />
      )}
    </section>
  );
}

const statusActionLabels: Partial<Record<Status, string>> = {
  COMPLETED: "Asistió",
  NO_SHOW: "No asistió",
  IN_PROGRESS: "En atención",
  CHECKED_IN: "En sede (espera)",
};

function AppointmentStatusForm({ appointment, busy, onSave }: {
  appointment: Appointment; busy: boolean; onSave: (status: Status) => void;
}) {
  const [clock, setClock] = useState(Date.now);
  const untilStart = atLima(appointment.date, appointment.time).getTime() - clock;
  const statuses = (transitions[appointment.status] ?? []).filter((status) => status !== "NO_SHOW" || untilStart <= 0);

  useEffect(() => {
    if (!["CONFIRMED", "CHECKED_IN"].includes(appointment.status) || untilStart <= 0) return;
    const timer = setTimeout(() => setClock(Date.now()), Math.min(untilStart, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [appointment.status, untilStart]);

  return (
    <div className={styles.stack}>
      <h4 className={styles.subheading}>Marcar estado</h4>
      <div className={styles.inlineActionBar}>
        {statuses.length > 0 ? statuses.map((status) => (
          <button
            key={status}
            type="button"
            className={status === "NO_SHOW" ? styles.miniBtnDanger : styles.miniBtn}
            disabled={busy}
            onClick={() => onSave(status)}
          >
            {statusActionLabels[status] ?? statusLabels[status]}
          </button>
        )) : (
          <p className={styles.muted}>Sin acciones disponibles para este estado.</p>
        )}
      </div>
      <p className={styles.muted}>Flujo recomendado: Programado → Confirmado → Asistió / No asistió.</p>
    </div>
  );
}

type SlotResult = { key: string; slots?: Slot[]; error?: string };
type DayAgendaResult = { key: string; agenda?: Agenda; error?: string };
type PatientResult = { key: string; patients?: Patient[]; error?: string };

const ACTIVE_APPT_STATUSES = new Set<Status>(["PENDING", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"]);

function AppointmentForm({ catalog, date, professional, defaultTime, appointment, lockProfessional = false, onSaved }: {
  catalog: Catalog; date: string; professional: string; defaultTime?: string; appointment?: Appointment;
  lockProfessional?: boolean; onSaved: (message: string, date?: string) => void;
}) {
  const initialServiceId = appointment?.serviceId ?? catalog.services[0]?.id ?? "";
  const initialService = catalog.services.find((s) => s.id === initialServiceId);
  const initialStart = appointment?.time ?? (defaultTime && START_TIMES.includes(defaultTime) ? defaultTime : "09:00");
  const initialEnd = appointment?.endTime && toMinutes(appointment.endTime) > toMinutes(initialStart)
    ? appointment.endTime
    : calcDefaultEndTime(initialStart, initialService?.duration ?? 30);

  const [serviceId, setServiceId] = useState(initialServiceId);
  const [preference, setPreference] = useState(
    lockProfessional ? professional : (appointment?.professionalId ?? professional),
  );
  const [scheduledDate, setScheduledDate] = useState(date);
  const [startTime, setStartTime] = useState(initialStart);
  const [endTime, setEndTime] = useState(initialEnd);
  const [slotRevision, setSlotRevision] = useState(0);
  const [patientId, setPatientId] = useState("");
  const [searchText, setSearchText] = useState("");
  const [patientSearch, setPatientSearch] = useState("");
  const [reason, setReason] = useState(appointment?.reason ?? "");
  const [dayAgendaResult, setDayAgendaResult] = useState<DayAgendaResult>();
  const [slotResult, setSlotResult] = useState<SlotResult>();
  const [patientResult, setPatientResult] = useState<PatientResult>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const activeServiceId = serviceId || catalog.services[0]?.id || "";
  const selectedService = catalog.services.find((item) => item.id === activeServiceId);
  const eligible = catalog.professionals.filter((item) => !activeServiceId || item.serviceIds.includes(activeServiceId));
  const professionalId = lockProfessional && professional !== "any"
    ? professional
    : eligible.some((item) => item.id === preference)
      ? preference
      : eligible.length === 1
        ? eligible[0].id
        : "any";

  const agendaQuery = scheduledDate
    ? new URLSearchParams({ date: scheduledDate, days: "1", professionalId }).toString()
    : "";
  const agendaKey = agendaQuery + "#" + slotRevision;
  const dayAgenda = dayAgendaResult?.key === agendaKey ? dayAgendaResult.agenda : undefined;
  const dayAgendaError = dayAgendaResult?.key === agendaKey ? dayAgendaResult.error : undefined;

  const availQuery = scheduledDate && activeServiceId
    ? new URLSearchParams({ date: scheduledDate, serviceId: activeServiceId, professionalId }).toString()
    : "";
  const slotKeyWithRevision = availQuery + "#" + slotRevision;
  const availSlots = slotResult?.key === slotKeyWithRevision ? slotResult.slots : undefined;
  const slotError = slotResult?.key === slotKeyWithRevision ? slotResult.error : undefined;

  const patients = patientResult?.key === patientSearch ? patientResult.patients : undefined;
  const patientError = patientResult?.key === patientSearch ? patientResult.error : undefined;

  useEffect(() => {
    if (!agendaQuery) return;
    const controller = new AbortController();
    staffFetch<Agenda>("/api/panel/agenda?" + agendaQuery, { signal: controller.signal })
      .then((agenda) => {
        if (!controller.signal.aborted) setDayAgendaResult({ key: agendaKey, agenda });
      })
      .catch((problem) => {
        if (!controller.signal.aborted) setDayAgendaResult({ key: agendaKey, error: errorMessage(problem) });
      });
    return () => controller.abort();
  }, [agendaQuery, agendaKey]);

  useEffect(() => {
    if (!availQuery) return;
    const controller = new AbortController();
    staffFetch<{ slots: Slot[] }>("/api/disponibilidad?" + availQuery, { signal: controller.signal })
      .then(({ slots }) => {
        if (!controller.signal.aborted) setSlotResult({ key: slotKeyWithRevision, slots });
      })
      .catch((problem) => {
        if (!controller.signal.aborted) setSlotResult({ key: slotKeyWithRevision, error: errorMessage(problem) });
      });
    return () => controller.abort();
  }, [availQuery, slotKeyWithRevision]);

  useEffect(() => {
    if (appointment) return;
    const controller = new AbortController();
    staffFetch<{ patients: Patient[] }>("/api/panel/pacientes?" + new URLSearchParams({ q: patientSearch }), { signal: controller.signal })
      .then(({ patients }) => {
        if (!controller.signal.aborted) setPatientResult({ key: patientSearch, patients });
      })
      .catch((problem) => {
        if (!controller.signal.aborted) setPatientResult({ key: patientSearch, error: errorMessage(problem) });
      });
    return () => controller.abort();
  }, [appointment, patientSearch]);

  function selectService(nextServiceId: string) {
    setServiceId(nextServiceId);
    const nextSvc = catalog.services.find((item) => item.id === nextServiceId);
    setEndTime(calcDefaultEndTime(startTime, nextSvc?.duration ?? 30));
  }

  function selectStartTime(nextStart: string) {
    setStartTime(nextStart);
    setEndTime(calcDefaultEndTime(nextStart, selectedService?.duration ?? 30));
  }

  const dayAppointments = (dayAgenda?.appointments ?? []).filter((item) =>
    item.date === scheduledDate &&
    item.id !== appointment?.id &&
    ACTIVE_APPT_STATUSES.has(item.status) &&
    (professionalId === "any" || item.professionalId === professionalId),
  );
  const dayBlocks = (dayAgenda?.blocks ?? []).filter((item) =>
    item.date === scheduledDate &&
    (professionalId === "any" || item.professionalId === professionalId),
  );

  const startMin = toMinutes(startTime);
  const endMin = toMinutes(endTime);
  const validRange = endMin > startMin;

  const overlapsRange = (itemStart: string, itemEnd: string) =>
    toMinutes(itemStart) < endMin && toMinutes(itemEnd) > startMin;

  const conflictSummary = (() => {
    if (!dayAgenda || !validRange) return null;
    if (professionalId !== "any" || eligible.length <= 1) {
      const hitAppt = dayAppointments.find((a) => overlapsRange(a.time, a.endTime));
      if (hitAppt) return `${hitAppt.time}–${hitAppt.endTime} (${hitAppt.patientName} · ${hitAppt.serviceName})`;
      const hitBlock = dayBlocks.find((b) => overlapsRange(b.time, b.endTime));
      if (hitBlock) return `${hitBlock.time}–${hitBlock.endTime} (Horas libres / Bloqueado: ${hitBlock.reason})`;
      return null;
    }
    const anyProfFree = eligible.some((prof) => {
      const busyAppt = dayAppointments.some((a) => a.professionalId === prof.id && overlapsRange(a.time, a.endTime));
      const busyBlock = dayBlocks.some((b) => b.professionalId === prof.id && overlapsRange(b.time, b.endTime));
      return !busyAppt && !busyBlock;
    });
    if (anyProfFree) return null;
    const hitAppt = dayAppointments.find((a) => overlapsRange(a.time, a.endTime));
    if (hitAppt) return `${hitAppt.time}–${hitAppt.endTime} (${hitAppt.patientName})`;
    const hitBlock = dayBlocks.find((b) => overlapsRange(b.time, b.endTime));
    return hitBlock ? `${hitBlock.time}–${hitBlock.endTime} (Horas libres / Bloqueado)` : "Horario ya marcado";
  })();

  const hasConflict = Boolean(conflictSummary);

  const startOptions = START_TIMES.includes(startTime) ? START_TIMES : [...START_TIMES, startTime].sort();
  const endOptionsBase = END_TIMES.filter((t) => toMinutes(t) > startMin);
  const endOptions = !endOptionsBase.includes(endTime) && toMinutes(endTime) > startMin
    ? [...endOptionsBase, endTime].sort()
    : endOptionsBase;

  function findPatient() {
    setPatientId("");
    setPatientSearch(searchText.trim());
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeServiceId || !scheduledDate || !validRange || hasConflict) return;
    if (appointment ? !reason.trim() : !patientId) return;
    setBusy(true);
    setError("");
    const targetProfessionalId = professionalId !== "any"
      ? professionalId
      : eligible.find((prof) =>
          !dayAppointments.some((a) => a.professionalId === prof.id && overlapsRange(a.time, a.endTime)) &&
          !dayBlocks.some((b) => b.professionalId === prof.id && overlapsRange(b.time, b.endTime)),
        )?.id ?? "any";
    const turn = { date: scheduledDate, time: startTime, endTime, professionalId: targetProfessionalId };
    const trimmedReason = reason.trim();
    try {
      await postJson("/api/panel/agenda", appointment ? {
        action: "reschedule", appointmentId: appointment.id, reason: trimmedReason, ...turn,
      } : {
        action: "create", patientId, serviceId: activeServiceId, ...turn,
        ...(trimmedReason ? { reason: trimmedReason } : {}),
      });
      onSaved(appointment ? "Cita reprogramada." : "Cita creada.", scheduledDate);
    } catch (problem) {
      setError(errorMessage(problem));
      setBusy(false);
      if (problem instanceof StaffRequestError && problem.status === 409) {
        setSlotRevision((value) => value + 1);
      }
    }
  }

  return (
    <form className={styles.stack} onSubmit={save}>
      {lockProfessional && (
        <p className={styles.notice}>
          Esta cita quedará registrada en tu agenda para coordinación de la asistente / recepción.
        </p>
      )}
      {!appointment && (
        <div className={styles.stack}>
          <div className={styles.search}>
            <label className={styles.field}>Buscar paciente
              <input type="search" value={searchText} onChange={(event) => setSearchText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); findPatient(); }
                }} />
            </label>
            <button className={styles.secondary} type="button" onClick={findPatient}>Buscar</button>
          </div>
          <label className={styles.field}>Paciente
            <select value={patientId} onChange={(event) => setPatientId(event.target.value)} required disabled={!patients?.length}>
              <option value="">{patients ? "Selecciona un paciente" : "Cargando pacientes…"}</option>
              {(patients ?? []).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.phone}</option>)}
            </select>
          </label>
          {patients?.length === 0 && <p className={styles.muted}>No se encontraron pacientes. <Link href="/panel/pacientes" className={styles.shortcutLink}>Registrar paciente</Link></p>}
          {patientError && <p className={styles.error} role="alert">{patientError}</p>}
          <label className={styles.field}>Servicio
            <select value={activeServiceId} onChange={(event) => selectService(event.target.value)} required>
              <option value="">Selecciona un servicio</option>
              {catalog.services.map((service) => (
                <option key={service.id} value={service.id}>{service.name} ({service.duration} min)</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className={styles.columns}>
        <label className={styles.field}>Doctor asignado
          <select
            value={professionalId}
            disabled={lockProfessional}
            onChange={(event) => setPreference(event.target.value)}
          >
            {eligible.length > 1 && <option value="any">Cualquier doctor disponible</option>}
            {eligible.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={styles.field}>Fecha
          <input type="date" value={scheduledDate} required onChange={(event) => setScheduledDate(event.target.value)} />
        </label>
      </div>
      <div className={styles.columns}>
        <label className={styles.field}>Hora inicio (Hora A)
          <select value={startTime} onChange={(event) => selectStartTime(event.target.value)} required>
            {startOptions.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className={styles.field}>Hora fin (Hora B)
          <select value={endTime} onChange={(event) => setEndTime(event.target.value)} required>
            {endOptions.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
      </div>

      {/* Mapa visual de horarios del día (15 min) y horarios ya marcados */}
      <div className={styles.slotMap} aria-live="polite">
        <div className={styles.row}>
          <strong>Horarios del día (bloques de 15 min)</strong>
          <span className={styles.meta}>
            Seleccionado: {startTime} → {endTime} ({Math.max(0, endMin - startMin)} min)
          </span>
        </div>
        <div className={styles.slotLegend}>
          <span className={styles.slotLegendItem}><i className={`${styles.slotSwatch} ${styles.slotSwatchFree}`} /> Libre (clic para Hora A)</span>
          <span className={styles.slotLegendItem}><i className={`${styles.slotSwatch} ${styles.slotSwatchSelected}`} /> Tu rango</span>
          <span className={styles.slotLegendItem}><i className={`${styles.slotSwatch} ${styles.slotSwatchOccupied}`} /> Ya marcado (cita)</span>
          <span className={styles.slotLegendItem}><i className={`${styles.slotSwatch} ${styles.slotSwatchBlocked}`} /> Horas libres / Bloqueado</span>
        </div>

        {dayAgendaError && (
          <div className={styles.stack}>
            <p className={styles.error} role="alert">{dayAgendaError}</p>
            <button className={styles.secondary} type="button" onClick={() => setSlotRevision((v) => v + 1)}>
              Reintentar carga de horarios
            </button>
          </div>
        )}

        {!dayAgenda && !dayAgendaError ? (
          <p className={styles.muted}>Consultando horarios ya marcados…</p>
        ) : dayAgenda ? (
          <>
            <div className={styles.slotGrid} role="group" aria-label="Bloques de 15 minutos del día">
              {START_TIMES.map((slotTime) => {
                const slotStart = toMinutes(slotTime);
                const slotEnd = slotStart + STEP_MINUTES;
                const overlappingAppts = dayAppointments.filter((a) => toMinutes(a.time) < slotEnd && toMinutes(a.endTime) > slotStart);
                const overlappingBlocks = dayBlocks.filter((b) => toMinutes(b.time) < slotEnd && toMinutes(b.endTime) > slotStart);

                let cellStatus: "free" | "occupied" | "blocked" = "free";
                if (professionalId !== "any" || eligible.length <= 1) {
                  if (overlappingAppts.length > 0) cellStatus = "occupied";
                  else if (overlappingBlocks.length > 0) cellStatus = "blocked";
                } else {
                  const busyIds = new Set([
                    ...overlappingAppts.map((a) => a.professionalId),
                    ...overlappingBlocks.map((b) => b.professionalId),
                  ]);
                  if (eligible.every((p) => busyIds.has(p.id))) {
                    cellStatus = overlappingAppts.length > 0 ? "occupied" : "blocked";
                  }
                }

                const inSelected = validRange && slotStart >= startMin && slotStart < endMin;
                const stateClass = inSelected && cellStatus !== "free"
                  ? styles.slotConflict
                  : inSelected
                    ? styles.slotSelected
                    : cellStatus === "occupied"
                      ? styles.slotOccupied
                      : cellStatus === "blocked"
                        ? styles.slotBlocked
                        : styles.slotFree;

                const titleText = cellStatus === "occupied"
                  ? `Ya marcado: ${overlappingAppts.map((a) => `${a.time}–${a.endTime} ${a.patientName} (${a.serviceName})`).join(", ")}`
                  : cellStatus === "blocked"
                    ? `Horas libres / Bloqueado: ${overlappingBlocks.map((b) => `${b.time}–${b.endTime} ${b.reason}`).join(", ")}`
                    : `Libre: clic para fijar Hora A en ${slotTime}`;

                return (
                  <button
                    key={slotTime}
                    type="button"
                    disabled={cellStatus !== "free"}
                    title={titleText}
                    aria-label={titleText}
                    aria-pressed={inSelected}
                    className={`${styles.slotCell} ${stateClass}`}
                    onClick={() => selectStartTime(slotTime)}
                  >
                    {slotTime}
                  </button>
                );
              })}
            </div>

            {(dayAppointments.length > 0 || dayBlocks.length > 0) ? (
              <div className={styles.stack} style={{ gap: "0.35rem" }}>
                <span className={styles.meta}>Horarios ya marcados el {dateLabel(scheduledDate, true)}:</span>
                <ul className={styles.markedList}>
                  {dayAppointments.map((appt) => (
                    <li key={appt.id} className={styles.markedItem}>
                      <strong>{appt.time}–{appt.endTime} · {appt.patientName}</strong>
                      <span>{appt.serviceName} · {appt.professionalName}</span>
                    </li>
                  ))}
                  {dayBlocks.map((blk) => (
                    <li key={blk.id} className={`${styles.markedItem} ${styles.markedItemBlock}`}>
                      <strong>{blk.time}–{blk.endTime} · Horas libres / Bloqueado</strong>
                      <span>{blk.reason} · {blk.professionalName}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className={styles.muted}>Sin horarios marcados aún para esta fecha: todo el horario está libre.</p>
            )}
          </>
        ) : null}
      </div>

      {hasConflict && (
        <p className={styles.error} role="alert">
          El rango {startTime}–{endTime} cruza un horario ya marcado: {conflictSummary}. Ajusta Hora A o Hora B.
        </p>
      )}
      {!hasConflict && !slotError && availSlots && availSlots.length === 0 && (
        <p className={styles.meta}>
          Nota: la disponibilidad web estándar no muestra turnos libres para esa fecha/duración (verifica si es día laborable o fuera de horario).
        </p>
      )}
      {slotError && (
        <div className={styles.stack}>
          <p className={styles.error} role="alert">{slotError}</p>
          <button className={styles.secondary} type="button" onClick={() => setSlotRevision((value) => value + 1)}>Volver a validar horarios</button>
        </div>
      )}

      <label className={styles.field}>
        {appointment ? "Observaciones / Motivo del cambio" : "Observaciones (opcional)"}
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          required={Boolean(appointment)}
          maxLength={240}
          placeholder={
            appointment
              ? "Indica el motivo de la reprogramación…"
              : "Notas para el doctor o recepción (ej. traer radiografía, sensibilidad, coordinación)…"
          }
        />
      </label>

      {error && <p className={styles.error} role="alert">{error}</p>}
      <button
        className={styles.primary}
        type="submit"
        disabled={
          busy ||
          !activeServiceId ||
          !scheduledDate ||
          !validRange ||
          hasConflict ||
          (appointment ? !reason.trim() : !patientId)
        }
      >
        {busy ? "Guardando…" : appointment ? "Guardar nuevo horario" : "Crear cita"}
      </button>
    </form>
  );
}

function addHour(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${String(Math.min(20, h + 1)).padStart(2, "0")}:${String(m || 0).padStart(2, "0")}`;
}

function BlockForm({ catalog, date, professional, defaultStart, lockProfessional = false, onSaved }: {
  catalog: Catalog; date: string; professional: string; defaultStart?: string; lockProfessional?: boolean;
  onSaved: (message: string, date?: string) => void;
}) {
  const defaultWho =
    professional !== "any"
      ? professional
      : catalog.professionals.length === 1
        ? catalog.professionals[0].id
        : "";
  const [when, setWhen] = useState(date);
  const [who, setWho] = useState(defaultWho);
  const [start, setStart] = useState(defaultStart ?? "09:00");
  const [end, setEnd] = useState(defaultStart ? addHour(defaultStart) : "11:00");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function applyPreset(kind: "dia-libre" | "horas-libres") {
    setError("");
    if (kind === "dia-libre") {
      setStart("09:00");
      setEnd("17:00");
      setReason("Día libre del profesional (sin atención)");
    } else {
      setStart("14:00");
      setEnd("17:00");
      setReason("Horas libres / permiso del profesional");
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (end <= start) { setError("La hora de fin debe ser posterior a la hora de inicio."); return; }
    if (!reason.trim()) return;
    setBusy(true);
    try {
      await postJson("/api/panel/agenda", {
        action: "block", professionalId: who, date: when, time: start, endTime: end, reason: reason.trim(),
      });
      onSaved("Horario bloqueado en la agenda.", when);
    } catch (problem) {
      setError(errorMessage(problem));
      setBusy(false);
    }
  }

  return (
    <form className={styles.stack} onSubmit={save}>
      <div className={styles.stack}>
        <span className={styles.muted}>Opciones rápidas:</span>
        <div className={styles.presetRow}>
          <button type="button" className={styles.secondary} onClick={() => applyPreset("dia-libre")}>
            Día libre completo (09:00–17:00)
          </button>
          <button type="button" className={styles.secondary} onClick={() => applyPreset("horas-libres")}>
            Horas libres / Permiso
          </button>
        </div>
      </div>
      <div className={styles.columns}>
        <label className={styles.field}>Profesional
          <select value={who} onChange={(event) => setWho(event.target.value)} disabled={lockProfessional} required>
            <option value="">Selecciona un profesional</option>
            {catalog.professionals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={styles.field}>Fecha<input type="date" value={when} onChange={(event) => setWhen(event.target.value)} required /></label>
        <label className={styles.field}>Desde<input type="time" value={start} onChange={(event) => setStart(event.target.value)} required /></label>
        <label className={styles.field}>Hasta<input type="time" value={end} onChange={(event) => setEnd(event.target.value)} required /></label>
      </div>
      <label className={styles.field}>Motivo (día libre, permiso u horas libres)
        <textarea value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={240} />
      </label>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button className={styles.primary} type="submit" disabled={busy || !who || !when || !start || !end || !reason.trim()}>
        {busy ? "Guardando…" : "Guardar bloqueo en agenda"}
      </button>
    </form>
  );
}
