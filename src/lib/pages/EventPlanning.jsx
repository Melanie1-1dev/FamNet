import React, { useCallback, useEffect, useMemo, useState } from "react";
import { db } from "@/api/db";
import { useFamily } from "@/lib/FamilyContext";
import FormModal from "@/Components/FormModal";
import { Badge, EmptyState, SectionCard } from "@/Components/uiBits";
import { RWF, formatDate } from "@/lib/famNestUtils";
import { CalendarDays, ClipboardList, Plus, Trash2, Loader2, Pencil, PartyPopper, Sparkles, Check, X } from "lucide-react";

const PLAN_FIELDS = [
  { name: "title", label: "Party or ceremony name", placeholder: "e.g. Aline's birthday party", required: true },
  { name: "occasion", label: "Celebration type", type: "select", options: ["Birthday party", "Wedding", "Graduation", "Family ceremony", "Family gathering", "Other"] },
  { name: "date", label: "Date", type: "date", required: true },
  { name: "venue", label: "Place or venue" },
  { name: "guest_count", label: "Expected guests", type: "number" },
  { name: "budget_limit", label: "Budget limit (RWF)", type: "number" },
  { name: "notes", label: "Notes", type: "textarea", placeholder: "Ideas, reminders, or things to discuss" },
];

const money = (value) => RWF(Number(value || 0));
const newItemRow = () => ({ key: crypto.randomUUID(), name: "", quantity: "", estimated_cost: "" });

export default function EventPlanning() {
  const { familyId } = useFamily();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [planOpen, setPlanOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState(null);
  const [itemPlanId, setItemPlanId] = useState(null);
  const [itemRows, setItemRows] = useState([]);

  const reload = useCallback(async () => {
    if (!familyId) return;
    setLoading(true);
    try { setPlans(await db.entities.EventPlan.filter({ family_id: familyId }, "date")); }
    finally { setLoading(false); }
  }, [familyId]);

  useEffect(() => { reload(); }, [reload]);

  const savePlan = async (values) => {
    const planData = {
      title: values.title.trim(), occasion: values.occasion || "Other", date: values.date, venue: values.venue || "",
      guest_count: Number(values.guest_count || 0), budget_limit: Number(values.budget_limit || 0),
      notes: values.notes || "",
    };
    if (editingPlan) await db.entities.EventPlan.update(editingPlan.id, planData);
    else await db.entities.EventPlan.create({ family_id: familyId, ...planData, items: [], status: "draft" });
    setPlanOpen(false);
    setEditingPlan(null);
    await reload();
  };

  const startAddingItems = (plan) => {
    setItemPlanId(plan.id);
    setItemRows([newItemRow()]);
  };

  const updateItemRow = (key, field, value) => {
    setItemRows((rows) => rows.map((row) => row.key === key ? { ...row, [field]: value } : row));
  };

  const saveItems = async () => {
    const plan = plans.find((entry) => entry.id === itemPlanId);
    if (!plan) return;
    const filled = itemRows.filter((row) => row.name.trim()).map((row) => ({
      id: crypto.randomUUID(), name: row.name.trim(), quantity: row.quantity.trim(),
      estimated_cost: row.estimated_cost === "" ? null : Number(row.estimated_cost),
    }));
    if (!filled.length) return;
    const items = [...(plan.items || []), ...filled];
    await db.entities.EventPlan.update(plan.id, { items });
    setItemPlanId(null);
    setItemRows([]);
    await reload();
  };

  const removeItem = async (plan, itemId) => {
    const items = (plan.items || []).filter((item) => item.id !== itemId);
    await db.entities.EventPlan.update(plan.id, { items });
    await reload();
  };

  const deletePlan = async (plan) => {
    if (!window.confirm(`Delete the draft “${plan.title}” and its budget notes?`)) return;
    await db.entities.EventPlan.delete(plan.id);
    await reload();
  };

  const totals = useMemo(() => plans.reduce((sum, plan) =>
    sum + (plan.items || []).reduce((part, item) => part + Number(item.estimated_cost || 0), 0), 0), [plans]);

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-emerald-600" /></div>;

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="party-hero relative overflow-hidden rounded-3xl bg-gradient-to-br from-fuchsia-600 via-rose-500 to-orange-400 p-6 text-white shadow-lg sm:p-8">
        <div className="party-confetti absolute -right-8 -top-10 opacity-15"><PartyPopper size={220} strokeWidth={1} /></div>
        <div className="party-hero-content relative max-w-2xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold tracking-wide"><Sparkles size={14} /> PARTY & CEREMONY PLANNER</div>
          <h1 className="party-title text-2xl font-bold sm:text-3xl">Plan your celebration</h1>
          <p className="mt-2 text-sm text-white/90 sm:text-base">A flexible party agenda for every idea, item, person, and task. Add a cost when you know it, or leave it blank.</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-stone-800 dark:text-stone-100">Your party drafts</h2>
          <p className="mt-1 text-sm text-stone-500">Start with a blank page and build the plan as ideas come up.</p>
        </div>
        <button onClick={() => setPlanOpen(true)} className="party-action flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"><Plus size={17} /> Start a draft</button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <SectionCard className="flex items-center gap-3"><div className="rounded-xl bg-emerald-50 p-3 text-emerald-600"><ClipboardList size={20} /></div><div><div className="text-xs text-stone-500">Draft plans</div><div className="text-xl font-bold">{plans.length}</div></div></SectionCard>
        <SectionCard className="flex items-center gap-3"><div className="rounded-xl bg-amber-50 p-3 text-amber-600"><CalendarDays size={20} /></div><div><div className="text-xs text-stone-500">Estimated across drafts</div><div className="text-xl font-bold">{money(totals)}</div></div></SectionCard>
      </div>

      {plans.length === 0 ? <SectionCard><EmptyState icon={ClipboardList} title="No event drafts yet" subtitle="Start with the event name and date, then add each item you might need." /></SectionCard> : (
        <div className="space-y-4">
          {plans.map((plan, planIndex) => {
            const items = plan.items || [];
            const estimate = items.reduce((sum, item) => sum + (item.estimated_cost == null ? 0 : Number(item.estimated_cost || 0)), 0);
            const unpricedCount = items.filter((item) => item.estimated_cost == null).length;
            const remaining = Number(plan.budget_limit || 0) - estimate;
            return (
              <SectionCard key={plan.id} className="party-plan-card" data-stagger={Math.min(planIndex, 5)}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold text-stone-800 dark:text-stone-100">{plan.title}</h2><Badge className="bg-rose-100 text-rose-700">{plan.occasion || "Celebration"}</Badge><Badge className="bg-amber-100 text-amber-800">Draft</Badge></div>
                    <div className="mt-1 text-sm text-stone-500">{plan.date ? formatDate(plan.date) : "Date not set"}{plan.venue ? ` · ${plan.venue}` : ""}{plan.guest_count ? ` · ${plan.guest_count} guests` : ""}</div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => { setEditingPlan(plan); setPlanOpen(true); }} title="Edit draft details" className="rounded-lg p-2 text-stone-400 hover:bg-stone-100 hover:text-emerald-700"><Pencil size={16} /></button>
                    <button onClick={() => deletePlan(plan)} title="Delete draft" className="rounded-lg p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={17} /></button>
                  </div>
                </div>

                {plan.notes && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-amber-50/70 p-3 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">{plan.notes}</p>}

                <div className="mt-4 overflow-x-auto">
                  {items.length ? <table className="w-full min-w-[430px] text-left text-sm">
                    <thead><tr className="border-b text-xs text-stone-400"><th className="py-2">Item / task / idea</th><th>Quantity / notes</th><th className="text-right">Estimated cost</th><th /></tr></thead>
                    <tbody>{items.map((item) => <tr key={item.id} className="border-b border-stone-100 dark:border-stone-800"><td className="py-3 font-medium">{item.name}</td><td className="whitespace-pre-wrap text-stone-500">{item.quantity || "—"}</td><td className="text-right font-medium">{item.estimated_cost == null ? <span className="text-xs font-normal text-stone-400">No cost added</span> : money(item.estimated_cost)}</td><td className="text-right"><button onClick={() => removeItem(plan, item.id)} title={`Remove ${item.name}`} className="p-1 text-stone-400 hover:text-rose-600"><Trash2 size={15} /></button></td></tr>)}</tbody>
                  </table> : <p className="rounded-xl border border-dashed border-stone-300 p-5 text-center text-sm text-stone-500">Your budget page is ready. Add your first item or cost idea.</p>}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4 dark:border-stone-800">
                  <button onClick={() => startAddingItems(plan)} className="flex items-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50"><Plus size={16} /> Add items</button>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm"><span className="text-stone-500">Estimated total: <b className="text-stone-800 dark:text-stone-100">{money(estimate)}</b></span>{unpricedCount > 0 && <span className="text-stone-400">{unpricedCount} item{unpricedCount === 1 ? "" : "s"} without a cost</span>}{Number(plan.budget_limit) > 0 && <span className={remaining < 0 ? "text-rose-600" : "text-stone-500"}>Budget limit: {money(plan.budget_limit)} · {remaining < 0 ? `over by ${money(-remaining)}` : `${money(remaining)} left`}</span>}</div>
                </div>
                {itemPlanId === plan.id && <div className="party-item-editor mt-4 space-y-3 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/20 sm:p-4">
                  <div><h3 className="font-semibold text-stone-800 dark:text-stone-100">Add items to your party list</h3><p className="text-xs text-stone-500">Enter as many lines as you need. Cost is optional.</p></div>
                  {itemRows.map((row, index) => <div key={row.key} className="grid animate-[partyRowIn_220ms_ease-out] grid-cols-1 gap-2 rounded-xl border border-stone-200 bg-white p-3 dark:border-stone-700 dark:bg-stone-900 sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:items-end">
                    <label className="block text-xs font-medium text-stone-500">Item or task<input autoFocus={index === 0} value={row.name} onChange={(event) => updateItemRow(row.key, "name", event.target.value)} placeholder="Cake, chairs, invitations…" className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100" /></label>
                    <label className="block text-xs font-medium text-stone-500">Quantity / details<input value={row.quantity} onChange={(event) => updateItemRow(row.key, "quantity", event.target.value)} placeholder="e.g. 30 chairs" className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100" /></label>
                    <label className="block text-xs font-medium text-stone-500">Estimated cost (RWF)<input type="number" min="0" value={row.estimated_cost} onChange={(event) => updateItemRow(row.key, "estimated_cost", event.target.value)} placeholder="Optional" className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100" /></label>
                    <button type="button" onClick={() => setItemRows((rows) => rows.length === 1 ? [newItemRow()] : rows.filter((entry) => entry.key !== row.key))} title="Remove this line" className="flex h-9 items-center justify-center rounded-lg px-2 text-stone-400 transition hover:bg-rose-50 hover:text-rose-600"><X size={17} /></button>
                  </div>)}
                  <div className="flex flex-wrap justify-between gap-2">
                    <button onClick={() => setItemRows((rows) => [...rows, newItemRow()])} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40"><Plus size={16} /> Add another line</button>
                    <div className="flex gap-2"><button onClick={() => { setItemPlanId(null); setItemRows([]); }} className="rounded-lg px-3 py-2 text-sm text-stone-500 transition hover:bg-stone-100 dark:hover:bg-stone-800">Cancel</button><button onClick={saveItems} className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"><Check size={16} /> Save items</button></div>
                  </div>
                </div>}
              </SectionCard>
            );
          })}
        </div>
      )}

      <p className="text-xs text-stone-400">These are planning estimates only. They do not count as expenses or appear in finance reports unless an actual expense is recorded separately.</p>
      <FormModal open={planOpen} onClose={() => { setPlanOpen(false); setEditingPlan(null); }} title={editingPlan ? "Edit party draft" : "Start a party or ceremony draft"} fields={PLAN_FIELDS} onSubmit={savePlan} initial={editingPlan || { date: new Date().toISOString().slice(0, 10), occasion: "Birthday party" }} />
    </div>
  );
}
