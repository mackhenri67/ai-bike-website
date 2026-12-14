"use client";
import { useActionState, useMemo, useState } from "react";
import { registerForEventAction } from "./action";
import type { EventRow } from "@/lib/data/types";
import styles from "./register.module.css";
const money = (value: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(value);
export default function RegisterView({ event, email, fullName }: { event: EventRow; email?: string; fullName?: string }) {
  const [state, formAction, pending] = useActionState(registerForEventAction, { error: null });
  const categories = event.registration_categories?.length ? event.registration_categories : [{ name: "General Admission", price: Number(event.price) || 0 }];
  const [selectedCategory, setSelectedCategory] = useState(categories[0].name);
  const [riderName, setRiderName] = useState(fullName ?? "");
  const [emergencyName, setEmergencyName] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const earlyBirdActive = Boolean(event.early_bird_enabled)
    && (event.early_bird_registration_limit == null || Number(event.early_bird_registrations_used ?? event.slots_booked ?? 0) < event.early_bird_registration_limit)
    && (!event.early_bird_deadline || Date.now() < new Date(event.early_bird_deadline).getTime());
  const selectedOption = useMemo(() => categories.find((item) => item.name === selectedCategory) ?? categories[0], [categories, selectedCategory]);
  const regularFee = Number(selectedOption.price) || 0;
  const earlyBirdFee = selectedOption.early_bird_price == null ? null : Number(selectedOption.early_bird_price);
  const hasEarlyBirdFee = earlyBirdActive && earlyBirdFee !== null && Number.isFinite(earlyBirdFee) && earlyBirdFee < regularFee;
  const selectedFee = hasEarlyBirdFee ? earlyBirdFee : regularFee;
  return <form action={formAction} className={styles.form} noValidate>
    <input type="hidden" name="slug" value={event.slug} />
    <div className={styles.layout}>
      <section className={styles.card}>
        <h2 className={styles.heading}>Rider details</h2>
        <label className={styles.field}><span className={styles.label}>Rider / participant name *</span><input name="rider_name" className={styles.input} placeholder="Enter rider’s full name" value={riderName} onChange={(event) => setRiderName(event.target.value)} autoComplete="off" maxLength={150} aria-describedby="rider-name-note" required /><small id="rider-name-note" className={styles.note}>Editable separately from your account name. Enter the person who will join the event.</small></label>
        <label className={styles.field}><span className={styles.label}>Account email</span><input className={styles.input} value={email ?? ""} readOnly aria-describedby="account-email-note" /><small id="account-email-note" className={styles.note}>This registration uses your signed-in account contact details.</small></label>
        <label className={styles.field}><span className={styles.label}>Registration category *</span><select name="category" className={styles.input} value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)} required>{categories.map((item) => { const regular=Number(item.price)||0; const early=item.early_bird_price==null?null:Number(item.early_bird_price); const discount=earlyBirdActive&&early!==null&&Number.isFinite(early)&&early<regular; return <option key={item.name} value={item.name}>{item.name} — {money(discount?early:regular)}{discount?` (Early bird; regular ${money(regular)})`:""}</option>; })}</select></label>
        <label className={styles.field}><span className={styles.label}>Emergency contact name *</span><input name="emergency_contact_name" className={styles.input} placeholder="Contact person's full name" value={emergencyName} onChange={(event) => setEmergencyName(event.target.value)} maxLength={120} autoComplete="off" required /></label>
        <label className={styles.field}><span className={styles.label}>Emergency contact phone number *</span><input name="emergency_contact_phone" className={styles.input} type="tel" placeholder="09XX XXX XXXX" value={emergencyPhone} onChange={(event) => setEmergencyPhone(event.target.value)} maxLength={30} autoComplete="tel" required /></label>
      </section>
      <aside className={styles.summary} aria-label="Order summary"><h2 className={styles.summaryLabel}>Order summary</h2><h3>{event.title}</h3><p>{new Date(event.event_date).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", dateStyle: "full" })}</p><dl><div><dt>Category</dt><dd>{selectedCategory}</dd></div><div><dt>Registration fee</dt><dd>{money(Number(selectedFee) || 0)}{hasEarlyBirdFee?<small className={styles.earlyBirdOriginal}>Regular fee: {money(regularFee)}</small>:null}</dd></div><div className={styles.total}><dt>Total</dt><dd>{money(Number(selectedFee) || 0)}</dd></div></dl></aside>
    </div>
    {state.error ? <p className={styles.error} role="alert">{state.error}</p> : null}
    {earlyBirdActive ? <p className={styles.earlyBirdNote}>Early-bird availability may end while this page is open. The final registration fee is confirmed when you submit.</p> : null}
    <div className={styles.actions}><button type="submit" className={styles.submit} disabled={pending}>{pending ? "Reserving…" : "Continue to Online Payment"}</button></div>
  </form>;
}
