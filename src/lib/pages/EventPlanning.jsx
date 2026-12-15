import React, { useCallback, useEffect, useMemo, useState } from "react";
import { db } from "@/api/db";
import { useFamily } from "@/lib/FamilyContext";
import FormModal from "@/Components/FormModal";
import { Badge, EmptyState, SectionCard } from "@/Components/uiBits";
import { RWF, formatDate } from "@/lib/famNestUtils";
import { CalendarDays, ClipboardList, Plus, Trash2, Loader2, Pencil } from "lucide-react";

const PLAN_FIELDS = [
  { name: "title", label: "What are you planning?", placeholder: "e.g. Aline's birthday party", required: true },
  { name: "date", label: "Date", type: "date", required: true },
  { name: "venue", label: "Place or venue" },
  { name: "guest_count", label: "Expected guests", type: "number" },
  { name: "budget_limit", label: "Budget limit (RWF)", type: "number" },
  { name: "notes", label: "Notes", type: "textarea", placeholder: "Ideas, reminders, or things to discuss" },
];

const ITEM_FIELDS = [
  { name: "name", label: "What do you need?", placeholder: "e.g. Cake", required: true },
  { name: "quantity", label: "Quantity or details", placeholder: "e.g. 2 cakes" },
  { name: "category", label: "Group", type: "select", options: ["Food", "Drinks", "Venue", "Decoration", "Clothing", "Transport", "Music", "Gifts", "Other"], required: true },
  { name: "estimated_cost", label: "Estimated cost (RWF)", type: "number", required: true },
];

const money = (value) => RWF(Number(value || 0));

export default function EventPlanning() {
  const { familyId } = useFamily();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [planOpen, setPlanOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState(null);
  const [itemPlan, setItemPlan] = useState(null);

  const reload = useCallback(async () => {
    if (!familyId) return;
    setLoading(true);
    try { setPlans(await db.entities.EventPlan.filter({ family_id: familyId }, "date")); }
    finally { setLoading(false); }
  }, [familyId]);

  useEffect(() => { reload(); }, [reload]);

  const savePlan = async (values) => {
    const planData = {
      title: values.title.trim(), date: values.date, venue: values.venue || "",
      guest_count: Number(values.guest_count || 0), budget_limit: Number(values.budget_limit || 0),
      notes: values.notes || "",
    };
    if (editingPlan) await db.entities.EventPlan.update(editingPlan.id, planData);
    else await db.entities.EventPlan.create({ family_id: familyId, ...planData, items: [], status: "draft" });
    setPlanOpen(false);
    setEditingPlan(null);
    await reload();
  };

  const addItem = async (values) => {
    const plan = itemPlan;
    if (!plan) return;
    const items = [...(plan.items || []), {
      id: crypto.randomUUID(), name: values.name.trim(), quantity: values.quantity || "",
      category: values.category, estimated_cost: Number(values.estimated_cost || 0),
    }];
    await db.entities.EventPlan.update(plan.id, { items });
    setItemPlan(null);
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Event budget drafts</h1>
          <p className="mt-1 text-sm text-stone-500">Plan a celebration on paper first: write down what you may need and estimate the costs.</p>
        </div>
        <button onClick={() => setPlanOpen(true)} className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"><Plus size={17} /> Start a draft</button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <SectionCard className="flex items-center gap-3"><div className="rounded-xl bg-emerald-50 p-3 text-emerald-600"><ClipboardList size={20} /></div><div><div className="text-xs text-stone-500">Draft plans</div><div className="text-xl font-bold">{plans.length}</div></div></SectionCard>
        <SectionCard className="flex items-center gap-3"><div className="rounded-xl bg-amber-50 p-3 text-amber-600"><CalendarDays size={20} /></div><div><div className="text-xs text-stone-500">Estimated across drafts</div><div className="text-xl font-bold">{money(totals)}</div></div></SectionCard>
      </div>

      {plans.length === 0 ? <SectionCard><EmptyState icon={ClipboardList} title="No event drafts yet" subtitle="Start with the event name and date, then add each item you might need." /></SectionCard> : (
        <div className="space-y-4">
          {plans.map((plan) => {
            const items = plan.items || [];
            const estimate = items.reduce((sum, item) => sum + Number(item.estimated_cost || 0), 0);
            const remaining = Number(plan.budget_limit || 0) - estimate;
            return (
              <SectionCard key={plan.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold text-stone-800 dark:text-stone-100">{plan.title}</h2><Badge className="bg-amber-100 text-amber-800">Draft</Badge></div>
                    <div className="mt-1 text-sm text-stone-500">{plan.date ? formatDate(plan.date) : "Date not set"}{plan.venue ? ` · ${plan.venue}` : ""}{plan.guest_count ? ` · ${plan.guest_count} guests` : ""}</div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => { setEditingPlan(plan); setPlanOpen(true); }} title="Edit draft details" className="rounded-lg p-2 text-stone-400 hover:bg-stone-100 hover:text-emerald-700"><Pencil size={16} /></button>
                    <button onClick={() => deletePlan(plan)} title="Delete draft" className="rounded-lg p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={17} /></button>
                  </div>
                </div>

                {plan.notes && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-amber-50/70 p-3 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">{plan.notes}</p>}

                <div className="mt-4 overflow-x-auto">
                  {items.length ? <table className="w-full min-w-[500px] text-left text-sm">
                    <thead><tr className="border-b text-xs text-stone-400"><th className="py-2">Item / idea</th><th>Group</th><th>Quantity / details</th><th className="text-right">Estimated cost</th><th /></tr></thead>
                    <tbody>{items.map((item) => <tr key={item.id} className="border-b border-stone-100 dark:border-stone-800"><td className="py-3 font-medium">{item.name}</td><td className="text-stone-500">{item.category}</td><td className="text-stone-500">{item.quantity || "—"}</td><td className="text-right font-medium">{money(item.estimated_cost)}</td><td className="text-right"><button onClick={() => removeItem(plan, item.id)} title={`Remove ${item.name}`} className="p-1 text-stone-400 hover:text-rose-600"><Trash2 size={15} /></button></td></tr>)}</tbody>
                  </table> : <p className="rounded-xl border border-dashed border-stone-300 p-5 text-center text-sm text-stone-500">Your budget page is ready. Add your first item or cost idea.</p>}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4 dark:border-stone-800">
                  <button onClick={() => setItemPlan(plan)} className="flex items-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50"><Plus size={16} /> Add budget line</button>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm"><span className="text-stone-500">Estimated total: <b className="text-stone-800 dark:text-stone-100">{money(estimate)}</b></span>{Number(plan.budget_limit) > 0 && <span className={remaining < 0 ? "text-rose-600" : "text-stone-500"}>Budget limit: {money(plan.budget_limit)} · {remaining < 0 ? `over by ${money(-remaining)}` : `${money(remaining)} left`}</span>}</div>
                </div>
              </SectionCard>
            );
          })}
        </div>
      )}

      <p className="text-xs text-stone-400">These are planning estimates only. They do not count as expenses or appear in finance reports unless an actual expense is recorded separately.</p>
      <FormModal open={planOpen} onClose={() => { setPlanOpen(false); setEditingPlan(null); }} title={editingPlan ? "Edit event budget draft" : "Start an event budget draft"} fields={PLAN_FIELDS} onSubmit={savePlan} initial={editingPlan || { date: new Date().toISOString().slice(0, 10) }} />
      <FormModal open={Boolean(itemPlan)} onClose={() => setItemPlan(null)} title={`Add a budget line${itemPlan ? ` · ${itemPlan.title}` : ""}`} fields={ITEM_FIELDS} onSubmit={addItem} initial={{ category: "Other", estimated_cost: 0 }} />
    </div>
  );
}
