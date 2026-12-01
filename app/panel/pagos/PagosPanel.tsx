"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { parseSoles } from "@/lib/clinical-money";
import { useStaff } from "../agenda/staff";
import { useFinancePermissions } from "../panel-shell";
import {
  apiRequest, errorMessage, fileToBase64, formatDate, formatMoney, patientOption,
  statusLabel, type Balance, type Patient, type Payment,
} from "./pagos-data";
import styles from "./pagos.module.css";

type Method = { id: string; name: string; kind: string; referenceRequired: boolean; proofRequired: boolean; defaultAccountId: string | null };
type Account = { id: string; locationId: string; name: string; type: string };
type Location = { id: string; name: string };
type Collection = Payment & { conceptType: "APPOINTMENT" | "PLAN" | "OTHER"; conceptLabel: string; locationId: string; accountId: string; methodId: string };
type Legacy = { id: string; patientId: string; patientName: string; amountCents: number; method: string; reference: string; status: string; createdAt: string; locationId: string | null; accountId: string | null };
type Draft = { amount: string; methodId: string; reference: string; conceptType: "APPOINTMENT" | "PLAN" | "OTHER"; targetId: string; conceptLabel: string; locationId: string; accountId: string; proof: File | null };
type PendingAction = { payment: Payment; action: "approve" | "reject" | "refund" } | null;

function ConfirmationDialog({ title, children, onClose, error }: Readonly<{ title:string;children:ReactNode;onClose:()=>void;error:string }>) {
  const dialogRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    const root=dialogRef.current;
    const focusable=()=>Array.from(root?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')??[]);
    focusable()[0]?.focus();
    function onKeyDown(event:KeyboardEvent){
      if(event.key==="Escape"){event.preventDefault();onClose();return;}
      if(event.key==="Tab"){
        const items=focusable();if(!items.length){event.preventDefault();return;}
        const first=items[0],last=items[items.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    }
    document.addEventListener("keydown",onKeyDown);
    return ()=>{document.removeEventListener("keydown",onKeyDown);previous?.focus();};
  },[onClose]);
  return <div className={styles.previewBackdrop}><section ref={dialogRef} className={styles.confirmDialog} role="alertdialog" aria-modal="true" aria-labelledby="confirmacion-titulo" tabIndex={-1}><h2 id="confirmacion-titulo">{title}</h2>{error?<p className={styles.error} role="alert">{error}</p>:null}{children}</section></div>;
}

const emptyDraft: Draft = { amount: "", methodId: "", reference: "", conceptType: "OTHER", targetId: "", conceptLabel: "", locationId: "", accountId: "", proof: null };

function statusClass(status: string): string {
  switch (status.toUpperCase()) {
    case "PENDING": return styles.pending;
    case "CONFIRMED": return styles.confirmed;
    case "REJECTED": return styles.rejected;
    case "REFUNDED": return styles.refunded;
    default: return "";
  }
}

export default function PagosPanel({ initialPatientId }: Readonly<{ initialPatientId: string }>) {
  const user = useStaff();
  // Recepción no cobra ni revisa pagos: se bloquea antes de montar la vista y de pedir datos.
  if (user.role === "RECEPCION") {
    return (
      <main className={styles.frame}>
        <header className={styles.intro}>
          <div>
            <p className={styles.eyebrow}>Finanzas</p>
            <h1>Acceso exclusivo de Finanzas / Administración</h1>
            <p>Recepción no registra ni revisa cobros. Si necesitas consultar un pago, solicita apoyo a Administración.</p>
          </div>
        </header>
        <p>
          <Link className={styles.button} href="/panel" style={{ textDecoration: "none" }}>
            Volver al panel
          </Link>
        </p>
      </main>
    );
  }
  return <PagosWorkspace initialPatientId={initialPatientId} />;
}

function PagosWorkspace({ initialPatientId }: Readonly<{ initialPatientId: string }>) {
  const user = useStaff();
  const permissions = useFinancePermissions();
  const isAdmin = user.role === "ADMIN";
  const canCollect = isAdmin || permissions.includes("payments.collect");
  const canReviewPayments = isAdmin || permissions.includes("payments.review");
  const canReconcile = isAdmin && (permissions.length === 0 || permissions.includes("finance.manage"));
  const [patientQuery, setPatientQuery] = useState("");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [patientFilter, setPatientFilter] = useState(initialPatientId);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [methods, setMethods] = useState<Method[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [legacy, setLegacy] = useState<Legacy[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [pendingReason, setPendingReason] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [methodFilter, setMethodFilter] = useState("ALL");
  const [accountFilter, setAccountFilter] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [reconcileTarget, setReconcileTarget] = useState<Legacy | null>(null);
  const [reconcileLocation, setReconcileLocation] = useState("");
  const [reconcileAccount, setReconcileAccount] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const submitLockRef = useRef(false);
  const registerIdempotencyKeyRef=useRef("");
  const [dialogError,setDialogError]=useState("");
  const closeActionDialog=useCallback(()=>{setPendingAction(null);setDialogError("");},[]);
  const closeReconcileDialog=useCallback(()=>{setReconcileTarget(null);setDialogError("");},[]);
  const selectedMethod = methods.find((method) => method.id === draft.methodId);
  const referenceRequired = selectedMethod?.referenceRequired || selectedMethod?.kind === "DIGITAL";
  const locationAccounts = accounts.filter((account) => account.locationId === draft.locationId);
  const reconciliationAccounts = accounts.filter((account) => account.locationId === reconcileLocation);
  const patientName = patients.find((patient) => patient.id === patientFilter)?.name
    ?? payments.find((payment) => payment.patientId === patientFilter)?.patientName ?? patientQuery;
  const availableCharges = balances.filter((balance) => balance.patientId === patientFilter && balance.balanceCents > 0);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (patientQuery.trim().length < 2) { setPatients([]); return; }
      apiRequest<{ patients: Patient[] }>(`/api/panel/pacientes?q=${encodeURIComponent(patientQuery.trim())}`, { signal: controller.signal })
        .then((data) => { if (!controller.signal.aborted) setPatients(data.patients ?? []); })
        .catch(() => { if (!controller.signal.aborted) setPatients([]); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [patientQuery]);

  async function refresh(id = patientFilter) {
    const patientQueryString = id ? `?patientId=${encodeURIComponent(id)}` : "";
    const [history, collectionData] = await Promise.all([
      apiRequest<{ payments: Payment[]; balances: Balance[] }>(`/api/panel/pagos${patientQueryString}`),
      apiRequest<{ payments: Collection[] }>(`/api/panel/cobros${patientQueryString}`),
    ]);
    setPayments(history.payments ?? []);
    setBalances(history.balances ?? []);
    setCollections(collectionData.payments ?? []);
  }

  useEffect(() => {
    const controller = new AbortController();
    const query = patientFilter ? `?patientId=${encodeURIComponent(patientFilter)}` : "";
    Promise.all([
      apiRequest<{ payments: Payment[]; balances: Balance[] }>(`/api/panel/pagos${query}`, { signal: controller.signal }),
      apiRequest<{ payments: Collection[] }>(`/api/panel/cobros${query}`, { signal: controller.signal }),
      apiRequest<{ methods: Method[]; accounts: Account[]; locations: Location[] }>("/api/panel/cobros/opciones", { signal: controller.signal }),
      isAdmin ? apiRequest<{ payments: Legacy[] }>("/api/panel/cobros/conciliacion", { signal: controller.signal }) : Promise.resolve({ payments: [] as Legacy[] }),
    ]).then(([history, collectionData, options, reconciliation]) => {
      if (controller.signal.aborted) return;
      setPayments(history.payments ?? []); setBalances(history.balances ?? []); setCollections(collectionData.payments ?? []);
      setMethods(options.methods ?? []); setAccounts(options.accounts ?? []); setLocations(options.locations ?? []); setLegacy(reconciliation.payments ?? []);
      setDraft((current) => {
        const method = options.methods?.find((item) => item.id === current.methodId) ?? options.methods?.[0];
        const location = options.locations?.find((item) => item.id === current.locationId) ?? options.locations?.[0];
        const account = options.accounts?.find((item) => item.id === method?.defaultAccountId && item.locationId === location?.id)
          ?? options.accounts?.find((item) => item.locationId === location?.id);
        return { ...current, methodId: method?.id ?? "", locationId: location?.id ?? "", accountId: account?.id ?? "" };
      });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) { setError(errorMessage(cause)); setPayments([]); setBalances([]); setCollections([]); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [patientFilter, isAdmin]);

  function choosePatient(patient: Patient) {
    setPatientFilter(patient.id); setPatientQuery(patientOption(patient)); setPatients([]); setDraft((current) => ({ ...current, targetId: "" }));
    const url = new URL(window.location.href); url.searchParams.set("paciente", patient.id); window.history.replaceState(null, "", url);
    setError(""); setMessage(""); setLoading(true);
  }

  function clearPatient() {
    setPatientFilter(""); setPatientQuery(""); setPatients([]); setDraft((current) => ({ ...current, targetId: "" }));
    const url = new URL(window.location.href); url.searchParams.delete("paciente"); window.history.replaceState(null, "", url);
  }

  function startCharge(balance?: Balance) {
    if (!patientFilter) { setError("Primero elige al paciente del cobro."); return; }
    const target = balance ? `${balance.kind}:${balance.id}` : "";
    const method = methods.find((item) => item.id === draft.methodId) ?? methods[0];
    const account = accounts.find((item) => item.id === method?.defaultAccountId && item.locationId === draft.locationId)
      ?? accounts.find((item) => item.locationId === draft.locationId);
    setDraft((current) => ({ ...current, conceptType: balance?.kind ?? "OTHER", targetId: target, conceptLabel: balance ? balance.label : "", amount: balance ? (balance.balanceCents / 100).toFixed(2) : "", methodId: method?.id ?? "", accountId: account?.id ?? "" }));
    setShowReview(false); setMessage(""); setError("");
    document.getElementById("registro-cobro")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function submitRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || loading || submitLockRef.current) return;
    const amountCents = parseSoles(draft.amount);
    if (!patientFilter) { setError("Elige un paciente antes de registrar el cobro."); return; }
    if (!draft.methodId || !draft.accountId || !draft.locationId) { setError("Selecciona medio de pago, sede y cuenta de destino."); return; }
    if (amountCents === null || amountCents <= 0) { setError("Indica un monto válido en soles, con hasta dos decimales."); return; }
    if (draft.conceptType !== "OTHER") {
      const balance = balances.find((item) => item.id === draft.targetId.split(":")[1]);
      if (!balance || amountCents > balance.balanceCents) { setError("El cobro excede el saldo pendiente del cargo."); return; }
    }
    if (referenceRequired && !draft.reference.trim()) { setError(`${selectedMethod?.name ?? "Este método"} requiere una referencia.`); return; }
    if (selectedMethod?.proofRequired && !draft.proof) { setError(`${selectedMethod.name} requiere un comprobante.`); return; }
    if (draft.proof && draft.proof.size > 10 * 1024 * 1024) { setError("El comprobante debe pesar hasta 10 MB."); return; }
    setShowReview(true); setError("");
  }

  async function confirmRegister() {
    if (saving || submitLockRef.current || !patientFilter) return;
    submitLockRef.current = true; setSaving(true); setError(""); setMessage("");
    try {
      const payload: Record<string, unknown> = {
        action: "register", patientId: patientFilter, conceptType: draft.conceptType,
        locationId: draft.locationId, accountId: draft.accountId, methodId: draft.methodId,
        amountCents: parseSoles(draft.amount), idempotencyKey: registerIdempotencyKeyRef.current || (registerIdempotencyKeyRef.current=crypto.randomUUID()),
      };
      if (referenceRequired) payload.reference = draft.reference.trim();
      if (draft.conceptType === "APPOINTMENT") payload.appointmentId = draft.targetId.split(":")[1];
      if (draft.conceptType === "PLAN") payload.planId = draft.targetId.split(":")[1];
      if (draft.conceptType === "OTHER") payload.conceptLabel = draft.conceptLabel.trim();
      if (selectedMethod?.proofRequired && draft.proof) {
        payload.proofName = draft.proof.name; payload.proofMime = draft.proof.type || "application/octet-stream";
        payload.proofBase64 = await fileToBase64(draft.proof);
      }
      await apiRequest("/api/panel/cobros", { method: "POST", headers:{"X-Payment-Action":"register"}, body: JSON.stringify(payload) });
      await refresh(); setShowReview(false); setDraft((current) => ({ ...emptyDraft, methodId: current.methodId, locationId: current.locationId, accountId: current.accountId }));
      registerIdempotencyKeyRef.current="";
      setMessage("Cobro registrado como pendiente de revisión. Todavía no afecta el saldo ni la caja.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setSaving(false); submitLockRef.current = false; }
  }

  async function runAction() {
    if (!pendingAction || saving || submitLockRef.current) return;
    const reason = pendingReason.trim();
    if (pendingAction.action !== "approve" && !reason) { setError("Indica el motivo para continuar."); return; }
    submitLockRef.current = true; setSaving(true); setDialogError(""); setMessage("");
    try {
      await apiRequest("/api/panel/cobros", { method: "POST", headers:{"X-Payment-Action":pendingAction.action}, body: JSON.stringify({ action: pendingAction.action, id: pendingAction.payment.id, reason: reason || "Cobro revisado y aprobado." }) });
      await refresh(); setPendingAction(null); setPendingReason(""); setMessage(pendingAction.action === "approve" ? "Cobro confirmado y registrado en la cuenta de destino." : pendingAction.action === "reject" ? "Cobro rechazado." : "Reembolso registrado.");
    } catch (cause) { setDialogError(errorMessage(cause)); }
    finally { setSaving(false); submitLockRef.current = false; }
  }

  async function reconcile() {
    if (!reconcileTarget || !reconcileLocation || !reconcileAccount || saving || submitLockRef.current) return;
    submitLockRef.current = true; setSaving(true); setError("");
    try {
      setDialogError("");
      await apiRequest("/api/panel/cobros/conciliacion", { method: "POST", body: JSON.stringify({ paymentId: reconcileTarget.id, locationId: reconcileLocation, accountId: reconcileAccount, idempotencyKey: crypto.randomUUID() }) });
      setLegacy((items) => items.filter((item) => item.id !== reconcileTarget.id)); setReconcileTarget(null); setMessage("Cobro histórico conciliado.");
    } catch (cause) { setDialogError(errorMessage(cause)); }
    finally { setSaving(false); submitLockRef.current = false; }
  }

  async function previewProof(payment: Payment) {
    try {
      setError("");
      const response = await fetch(`/api/panel/pagos/${encodeURIComponent(payment.id)}/comprobante`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(typeof body?.error === "string" ? body.error : `No se pudo abrir el comprobante (${response.status}).`);
      }
      const blob = await response.blob();
      if (!["image/png","image/jpeg","application/pdf"].includes(blob.type.toLowerCase())) throw new Error("El formato del comprobante no admite vista previa.");
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (cause) { setError(errorMessage(cause)); }
  }

  function closePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
  }

  const allPayments = useMemo(() => [...payments].sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()), [payments]);
  const filteredPayments = allPayments.filter((payment) => {
    const date = payment.createdAt ? new Intl.DateTimeFormat("en-CA",{timeZone:"America/Lima",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(payment.createdAt)) : "";
    return (statusFilter === "ALL" || payment.status === statusFilter)
      && (methodFilter === "ALL" || payment.method.toLocaleLowerCase("es-PE") === methodFilter.toLocaleLowerCase("es-PE"))
      && (accountFilter === "ALL" || payment.accountId === accountFilter)
      && (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
  });
  const pendingCount = allPayments.filter((payment) => payment.status === "PENDING").length;

  return (
    <main className={styles.frame}>
      <header className={styles.intro}>
        <div><p className={styles.eyebrow}>Administración de ingresos</p><h1>Cobros y saldos</h1><p>Consulta deudas, registra a dónde entra cada cobro y revisa los pendientes.</p></div>
        {canCollect ? <button type="button" className={styles.button} onClick={() => startCharge()} disabled={loading}>Registrar cobro</button> : null}
      </header>
      <div className={styles.statusStack}>
        {pendingCount > 0 ? <p className={styles.alert} role="status">Hay {pendingCount} cobro{pendingCount === 1 ? "" : "s"} pendiente{pendingCount === 1 ? "" : "s"} de revisión. No suman al saldo ni a la caja hasta confirmarlos.</p> : null}
        {message ? <p className={styles.notice} role="status">{message}</p> : null}{error ? <p className={styles.error} role="alert">{error}</p> : null}
        {loading ? <p className={styles.hint} role="status">Cargando cobros y saldos…</p> : null}
      </div>

      <section className={styles.card} aria-labelledby="paciente-titulo">
        <div className={styles.sectionHead}><h2 id="paciente-titulo">1. Paciente</h2>{patientFilter ? <button type="button" className={styles.buttonQuiet} onClick={clearPatient}>Limpiar selección</button> : null}</div>
        <label className={styles.field}><span>Buscar por nombre, teléfono o DNI</span><input className={styles.input} role="combobox" aria-autocomplete="list" value={patientQuery} onChange={(event) => { setPatientQuery(event.target.value); if (patientFilter) setPatientFilter(""); }} placeholder="Escribe al menos 2 caracteres" autoComplete="off" aria-controls="resultados-pacientes" aria-expanded={patients.length > 0} /></label>
        {patientQuery.trim().length >= 2 && !patientFilter && patients.length === 0 ? <p className={styles.hint}>No encontramos pacientes con esa búsqueda.</p> : null}
        {patients.length > 0 && !patientFilter ? <ul className={styles.patientResults} id="resultados-pacientes" aria-label="Resultados de pacientes">{patients.map((patient) => <li key={patient.id}><button type="button" className={styles.patientOption} onClick={() => choosePatient(patient)}><strong>{patient.name}</strong><span>{patient.phone || "Sin teléfono"}{patient.dni ? ` · DNI ${patient.dni}` : ""}</span></button></li>)}</ul> : null}
        {patientFilter ? <p className={styles.selectedPatient}><strong>{patientName}</strong><span>Saldo pendiente de citas y planes: {formatMoney(availableCharges.reduce((sum, balance) => sum + balance.balanceCents, 0))}</span></p> : <p className={styles.hint}>Selecciona un resultado para consultar sus cargos.</p>}
      </section>

      <div className={styles.layout}>
        <section className={styles.card} aria-labelledby="saldos-titulo">
          <div className={styles.sectionHead}><h2 id="saldos-titulo">2. Cargos y saldos</h2><span className={styles.meta}>{availableCharges.length} pendientes</span></div>
          {!patientFilter ? <p className={styles.empty}>Elige un paciente para ver citas y planes pendientes.</p> : balances.length === 0 ? <p className={styles.empty}>No hay saldos de citas ni planes. Puedes registrar otro concepto.</p> : availableCharges.length === 0 ? <p className={styles.empty}>Este paciente no tiene deudas pendientes. Puedes registrar otro concepto.</p> : (
            <ul className={styles.list}>{availableCharges.map((balance) => <li className={styles.item} key={`${balance.kind}-${balance.id}`}><div className={styles.itemHead}><strong>{balance.label}</strong><span className={styles.tag}>{balance.kind === "APPOINTMENT" ? "Cita" : "Plan"}</span></div><div className={styles.balanceGrid}><span className={styles.meta}>Total del cargo</span><span className={styles.money}>{formatMoney(balance.totalCents)}</span><span className={styles.meta}>Pagado y confirmado</span><span className={styles.money}>{formatMoney(balance.paidCents)}</span><span className={styles.meta}>Pendiente</span><span className={styles.money}>{formatMoney(balance.balanceCents)}</span></div><button type="button" className={styles.buttonSecondary} onClick={() => startCharge(balance)}>Cobrar saldo · {formatMoney(balance.balanceCents)}</button></li>)}</ul>
          )}
        </section>

        {canCollect ? <section className={`${styles.card} ${styles.registerCard}`} id="registro-cobro" aria-labelledby="registro-titulo">
          <h2 id="registro-titulo">3. Registrar cobro</h2>
          <form className={styles.stack} onSubmit={submitRegister}>
            <p className={styles.hint}>Paciente: {patientFilter ? patientName : "Selecciona un paciente primero."}</p>
            <fieldset className={styles.fieldset}><legend>¿Qué se paga?</legend><div className={styles.choiceRow}>
              <label className={styles.radioChoice}><input type="radio" name="concepto" checked={draft.conceptType === "APPOINTMENT"} onChange={() => setDraft({ ...draft, conceptType: "APPOINTMENT", targetId: "", conceptLabel: "" })} /> Cita</label>
              <label className={styles.radioChoice}><input type="radio" name="concepto" checked={draft.conceptType === "PLAN"} onChange={() => setDraft({ ...draft, conceptType: "PLAN", targetId: "", conceptLabel: "" })} /> Plan</label>
              <label className={styles.radioChoice}><input type="radio" name="concepto" checked={draft.conceptType === "OTHER"} onChange={() => setDraft({ ...draft, conceptType: "OTHER", targetId: "", conceptLabel: "" })} /> Otro</label>
            </div></fieldset>
            {draft.conceptType === "OTHER" ? <label className={styles.field}><span>Detalle del concepto</span><input className={styles.input} value={draft.conceptLabel} maxLength={160} onChange={(event) => setDraft({ ...draft, conceptLabel: event.target.value })} placeholder="Producto, adelanto u otro cargo" required /></label> : <label className={styles.field}><span>Cargo del paciente y saldo pendiente</span><select className={styles.select} value={draft.targetId} onChange={(event) => { const target = event.target.value; const balance = availableCharges.find((item) => `${item.kind}:${item.id}` === target); setDraft({ ...draft, targetId: target, amount: balance ? (balance.balanceCents / 100).toFixed(2) : "" }); }} required><option value="">Selecciona un cargo</option>{availableCharges.filter((item) => item.kind === draft.conceptType).map((balance) => <option key={balance.id} value={`${balance.kind}:${balance.id}`}>{balance.label} · pendiente {formatMoney(balance.balanceCents)}</option>)}</select></label>}
            <div className={styles.twoColumns}><label className={styles.field}><span>Monto en soles</span><div className={styles.amountRow}><input className={styles.input} inputMode="decimal" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} placeholder="0.00" required />{draft.conceptType !== "OTHER" && draft.targetId ? <button type="button" className={styles.buttonQuiet} onClick={() => { const balance = availableCharges.find((item) => item.id === draft.targetId.split(":")[1]); if (balance) setDraft({ ...draft, amount: (balance.balanceCents / 100).toFixed(2) }); }}>Pagar saldo</button> : null}</div></label><label className={styles.field}><span>Método</span><select className={styles.select} value={draft.methodId} onChange={(event) => { const method = methods.find((item) => item.id === event.target.value); const account = accounts.find((item) => item.id === method?.defaultAccountId && item.locationId === draft.locationId) ?? accounts.find((item) => item.locationId === draft.locationId); setDraft({ ...draft, methodId: event.target.value, accountId: account?.id ?? "" }); }} required><option value="">Selecciona un método</option>{methods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}</select></label></div>
            <div className={styles.twoColumns}><label className={styles.field}><span>Sede</span><select className={styles.select} value={draft.locationId} onChange={(event) => { const account = accounts.find((item) => item.locationId === event.target.value && item.id === selectedMethod?.defaultAccountId) ?? accounts.find((item) => item.locationId === event.target.value); setDraft({ ...draft, locationId: event.target.value, accountId: account?.id ?? "" }); }} required><option value="">Selecciona una sede</option>{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><label className={styles.field}><span>Cuenta o caja de destino</span><select className={styles.select} value={draft.accountId} onChange={(event) => setDraft({ ...draft, accountId: event.target.value })} required><option value="">Selecciona una cuenta</option>{locationAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label></div>
            {referenceRequired ? <label className={styles.field}><span>Referencia obligatoria</span><input className={styles.input} value={draft.reference} onChange={(event) => setDraft({ ...draft, reference: event.target.value })} placeholder="Número de operación" required /></label> : null}
            {selectedMethod?.proofRequired ? <label className={styles.field}><span>Comprobante obligatorio</span><input className={styles.input} type="file" accept="application/pdf,image/png,image/jpeg" onChange={(event) => setDraft({ ...draft, proof: event.target.files?.[0] ?? null })} required />{draft.proof ? <span className={styles.hint}>Adjunto: {draft.proof.name}</span> : null}</label> : null}
            {showReview ? <div className={styles.confirmBox} role="group" aria-label="Resumen del cobro"><strong>Revisa antes de registrar</strong><p>{patientName} · {draft.conceptType === "OTHER" ? draft.conceptLabel : availableCharges.find((item) => item.id === draft.targetId.split(":")[1])?.label}</p><p>{formatMoney(parseSoles(draft.amount) ?? 0)} · {selectedMethod?.name} · {accounts.find((item) => item.id === draft.accountId)?.name} · {locations.find((item) => item.id === draft.locationId)?.name}</p><p>El cobro quedará pendiente y no afectará el saldo hasta su aprobación.</p><div className={styles.actions}><button className={styles.button} type="button" disabled={saving} onClick={() => void confirmRegister()}>{saving ? "Registrando…" : "Confirmar registro"}</button><button className={styles.buttonSecondary} type="button" onClick={() => setShowReview(false)} disabled={saving}>Volver a editar</button></div></div> : <button className={styles.button} type="submit" disabled={!patientFilter || loading || saving || !methods.length || !locations.length || !accounts.length}>{saving ? "Guardando…" : "Revisar cobro"}</button>}
          </form>
        </section> : null}
      </div>

      <section className={styles.card} aria-labelledby="historial-titulo">
        <div className={styles.sectionHead}><div><h2 id="historial-titulo">Cobros registrados</h2><p className={styles.hint}>Concepto, sede, cuenta y estado visibles en cada registro.</p></div><span className={styles.meta}>{filteredPayments.length} cobros</span></div>
        <div className={styles.filters}><label className={styles.field}><span>Estado</span><select className={styles.select} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="ALL">Todos</option><option value="PENDING">Pendientes de revisión</option><option value="CONFIRMED">Confirmados</option><option value="REJECTED">Rechazados</option><option value="REFUNDED">Reembolsados</option></select></label><label className={styles.field}><span>Método</span><select className={styles.select} value={methodFilter} onChange={(event) => setMethodFilter(event.target.value)}><option value="ALL">Todos</option>{methods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}</select></label><label className={styles.field}><span>Cuenta o caja</span><select className={styles.select} value={accountFilter} onChange={(event) => setAccountFilter(event.target.value)}><option value="ALL">Todas</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label><label className={styles.field}><span>Desde</span><input className={styles.input} type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label><label className={styles.field}><span>Hasta</span><input className={styles.input} type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label></div>
        {filteredPayments.length === 0 ? <p className={styles.empty}>No hay cobros que coincidan con estos filtros.</p> : <ul className={styles.list}>{filteredPayments.map((payment) => {
          const collection = collections.find((item) => item.id === payment.id);
          const methodName = methods.find((item) => item.id.toLocaleLowerCase("es-PE") === (collection?.methodId ?? payment.method).toLocaleLowerCase("es-PE"))?.name ?? payment.method;
          const account = accounts.find((item) => item.id === payment.accountId);
          const location = locations.find((item) => item.id === payment.locationId);
          const canReview = payment.status === "PENDING" && canReviewPayments;
          const canApprove = canReview && (isAdmin || (collection !== undefined && collection.enteredBy !== user.id));
          const concept = payment.conceptLabel || (payment.conceptType === "APPOINTMENT" ? "Cita" : payment.conceptType === "PLAN" ? "Plan" : "Otro concepto");
          return <li className={styles.item} key={payment.id}><div className={styles.itemHead}><strong>{concept}</strong><span className={`${styles.tag} ${statusClass(payment.status)}`}>{statusLabel(payment.status)}</span></div><div className={styles.paymentDetails}><span><b>Paciente:</b> {payment.patientName ?? "Sin nombre"}</span><span><b>Monto:</b> {formatMoney(payment.amountCents)}</span><span><b>Medio:</b> {methodName}</span><span><b>Destino:</b> {account ? `${account.name} · ${location?.name ?? "Sede"}` : "Cuenta por asignar"}</span>{payment.reference ? <span><b>Referencia:</b> {payment.reference}</span> : null}<span><b>Registrado:</b> {formatDate(payment.createdAt)}</span>{payment.reviewedAt ? <span><b>Confirmado:</b> {formatDate(payment.reviewedAt)}</span> : null}{payment.reviewerName ? <span><b>Revisó:</b> {payment.reviewerName}</span> : null}{payment.reason ? <span><b>Motivo:</b> {payment.reason}</span> : null}</div><div className={styles.actions}>{payment.proofName ? <button type="button" className={styles.buttonQuiet} onClick={() => void previewProof(payment)}>Ver comprobante</button> : <span className={styles.hint}>Sin comprobante</span>}{canReview ? <>{canApprove ? <button type="button" className={styles.button} disabled={saving || loading} onClick={() => { setPendingAction({ payment, action: "approve" }); setPendingReason(""); setDialogError(""); }}>Aprobar cobro</button> : null}<button type="button" className={styles.buttonSecondary} disabled={saving || loading} onClick={() => { setPendingAction({ payment, action: "reject" }); setPendingReason(""); setDialogError(""); }}>Rechazar</button></> : null}{payment.status === "CONFIRMED" && isAdmin && canReviewPayments ? <button type="button" className={styles.buttonSecondary} disabled={saving || loading} onClick={() => { setPendingAction({ payment, action: "refund" }); setPendingReason(""); setDialogError(""); }}>Reembolsar</button> : null}</div></li>;
        })}</ul>}
      </section>

      {canReconcile ? <section className={styles.card} aria-labelledby="conciliacion-titulo"><div className={styles.sectionHead}><h2 id="conciliacion-titulo">Cobros históricos por asignar</h2><span className={styles.tag}>{legacy.length} pendientes</span></div>{legacy.length === 0 ? <p className={styles.empty}>No hay cobros históricos por conciliar.</p> : <ul className={styles.list}>{legacy.map((payment) => <li className={styles.item} key={payment.id}><div className={styles.itemHead}><strong>{payment.patientName}</strong><span className={styles.alertTag}>Cuenta por asignar</span></div><p className={styles.meta}>{formatMoney(payment.amountCents)} · {payment.method} · {formatDate(payment.createdAt)}</p><button type="button" className={styles.buttonSecondary} onClick={() => { setReconcileTarget(payment); setReconcileLocation(""); setReconcileAccount(""); }}>Conciliar</button></li>)}</ul>}</section> : null}

      {pendingAction ? <ConfirmationDialog title={pendingAction.action === "approve" ? "¿Aprobar este cobro?" : pendingAction.action === "reject" ? "¿Rechazar este cobro?" : "¿Registrar el reembolso?"} onClose={closeActionDialog} error={dialogError}><p>{pendingAction.payment.patientName} · {formatMoney(pendingAction.payment.amountCents)}. Esta acción quedará en el historial.</p><label className={styles.field}><span>Motivo{pendingAction.action !== "approve" ? " (obligatorio)" : " (opcional)"}</span><input className={styles.input} value={pendingReason} onChange={(event) => setPendingReason(event.target.value)} maxLength={500} /></label><div className={styles.actions}><button type="button" className={styles.button} disabled={saving || (pendingAction.action !== "approve" && !pendingReason.trim())} onClick={() => void runAction()}>{saving ? "Procesando…" : "Confirmar acción"}</button><button type="button" className={styles.buttonSecondary} disabled={saving} onClick={closeActionDialog}>Cancelar</button></div></ConfirmationDialog> : null}
      {reconcileTarget ? <ConfirmationDialog title="Conciliar cobro histórico" onClose={closeReconcileDialog} error={dialogError}><p>{reconcileTarget.patientName} · {formatMoney(reconcileTarget.amountCents)}</p><div className={styles.twoColumns}><label className={styles.field}><span>Sede</span><select className={styles.select} value={reconcileLocation} onChange={(event) => { setReconcileLocation(event.target.value); setReconcileAccount(""); }}><option value="">Selecciona sede</option>{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><label className={styles.field}><span>Cuenta o caja</span><select className={styles.select} value={reconcileAccount} onChange={(event) => setReconcileAccount(event.target.value)}><option value="">Selecciona cuenta</option>{reconciliationAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label></div><div className={styles.actions}><button type="button" className={styles.button} disabled={saving || !reconcileLocation || !reconcileAccount} onClick={() => void reconcile()}>Confirmar conciliación</button><button type="button" className={styles.buttonSecondary} onClick={closeReconcileDialog}>Cancelar</button></div></ConfirmationDialog> : null}
      {previewUrl ? <div className={styles.previewBackdrop} role="presentation" onClick={closePreview}><section className={styles.previewDialog} role="dialog" aria-modal="true" aria-label="Vista previa del comprobante" onClick={(event) => event.stopPropagation()}><div className={styles.sectionHead}><h2>Comprobante</h2><button type="button" className={styles.buttonSecondary} onClick={closePreview}>Cerrar</button></div><iframe title="Vista previa del comprobante privado" src={previewUrl} className={styles.previewFrame} /></section></div> : null}
    </main>
  );
}
