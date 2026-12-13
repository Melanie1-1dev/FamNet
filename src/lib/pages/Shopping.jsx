import React, { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { db } from "@/api/db";
import { useFamily } from "@/lib/FamilyContext";
import { useFamilyData } from "@/lib/useFamilyData";
import { SectionCard, EmptyState, Badge } from "@/Components/uiBits";
import { RWF } from "@/lib/famNestUtils";
import { Plus, ShoppingCart, Check, Trash2, Loader2, X } from "lucide-react";
import { Button } from "@/Components/ui/button";
import { Input } from "@/Components/ui/input";
import { Label } from "@/Components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/Components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Components/ui/select";

export default function Shopping() {
  const { familyId } = useFamily();
  const d = useFamilyData();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([{ name: "", quantity: "", estimated_price: "" }]);
  const [category, setCategory] = useState("groceries");
  const [formError, setFormError] = useState("");

  useEffect(() => { if (params.get("new") === "item") setOpen(true); }, [params]);
  const close = () => { setOpen(false); setFormError(""); params.delete("new"); setParams(params); };

  const updateItem = (index, field, value) => setItems((current) => current.map((item, i) => i === index ? { ...item, [field]: value } : item));
  const submitItems = async (event) => {
    event.preventDefault();
    const filled = items.filter((item) => item.name.trim());
    const rows = filled.map((item) => ({
      name: item.name.trim(),
      quantity: item.quantity.trim(),
      estimated_price: item.estimated_price === "" ? 0 : Number(item.estimated_price),
      category,
      family_id: familyId,
      purchased: false,
    }));
    if (!rows.length || rows.some((row) => !Number.isFinite(row.estimated_price) || row.estimated_price < 0)) {
      setFormError("Add at least one item and enter a valid estimate of zero or more.");
      return;
    }
    await db.entities.ShoppingItem.bulkCreate(rows);
    setItems([{ name: "", quantity: "", estimated_price: "" }]);
    close(); d.reload();
  };

  const toggle = async (item) => {
    if (!item.purchased) {
      const actual = prompt(`Actual price for "${item.name}" (estimated ${RWF(item.estimated_price)}):`, item.estimated_price);
      if (actual === null) return;
      const amt = Number(actual) || 0;
      const exp = await db.entities.Expense.create({ family_id: familyId, name: item.name, amount: amt, category: "Shopping", date: new Date().toISOString().slice(0, 10), payment_method: "Cash" });
      await db.entities.ShoppingItem.update(item.id, { purchased: true, actual_price: amt, related_expense_id: exp.id });
      await db.entities.ActivityLog.create({ family_id: familyId, action: "shopping_purchased", description: `Purchased ${item.name} (${RWF(amt)})`, date: new Date().toISOString() });
    } else {
      await db.entities.ShoppingItem.update(item.id, { purchased: false });
    }
    d.reload();
  };

  const del = async (id, name) => { if (!confirm(`Delete "${name}"?`)) return; await db.entities.ShoppingItem.delete(id); d.reload(); };

  if (d.loading) return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-emerald-600" /></div>;

  const pending = d.shoppingItems.filter((i) => !i.purchased);
  const done = d.shoppingItems.filter((i) => i.purchased);
  const totalEst = pending.reduce((s, i) => s + i.estimated_price, 0);
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const spentThisMonth = d.expenses
    .filter((expense) => expense.category === "Shopping" && String(expense.date || "").slice(0, 7) === currentMonth)
    .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Shopping List</h1>
          <p className="text-sm text-stone-400">Estimated to buy: {RWF(totalEst)} · Bought this month: {RWF(spentThisMonth)}</p>
        </div>
        <button onClick={() => setOpen(true)} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"><Plus size={18} /> Add Items</button>
      </div>

      {d.shoppingItems.length === 0 ? (
        <SectionCard><EmptyState icon={ShoppingCart} title="Shopping list is empty" /></SectionCard>
      ) : (
        <>
          <SectionCard title="To Buy">
            {pending.length === 0 ? <EmptyState title="Everything purchased!" /> : (
              <div className="space-y-2">
                {pending.map((i) => (
                  <div key={i.id} className="flex items-center gap-3 p-3 rounded-xl hover:bg-stone-50 dark:hover:bg-stone-800">
                    <button onClick={() => toggle(i)} className="w-5 h-5 rounded-md border-2 border-stone-300 hover:border-emerald-500" />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-stone-800 dark:text-stone-100">{i.name}</div>
                      <div className="text-xs text-stone-400">{i.quantity} • <Badge className="bg-stone-100 text-stone-500 capitalize">{i.category}</Badge></div>
                    </div>
                    <div className="text-sm text-stone-500">{RWF(i.estimated_price)}</div>
                    <button onClick={() => del(i.id, i.name)} className="text-stone-300 hover:text-red-500"><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          {done.length > 0 && (
            <SectionCard title="Purchased">
              <div className="space-y-2">
                {done.map((i) => (
                  <div key={i.id} className="flex items-center gap-3 p-3 rounded-xl opacity-60">
                    <button onClick={() => toggle(i)} className="w-5 h-5 rounded-md bg-emerald-500 text-white flex items-center justify-center"><Check size={12} /></button>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-stone-800 dark:text-stone-100 line-through">{i.name}</div>
                      <div className="text-xs text-stone-400">{i.quantity} • Actual {RWF(i.actual_price)}</div>
                    </div>
                    <button onClick={() => del(i.id, i.name)} className="text-stone-300 hover:text-red-500"><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </>
      )}

      <Dialog open={open} onOpenChange={(value) => { if (!value) close(); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Add items to your shopping list</DialogTitle>
            <DialogDescription>Add several items below. Each row becomes its own item, and you can record its actual price when you mark it as bought.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitItems} className="space-y-5">
            <div className="hidden grid-cols-12 gap-3 px-2 text-xs font-semibold uppercase tracking-wide text-stone-500 sm:grid">
              <span className="col-span-5">Item</span><span className="col-span-3">Quantity</span><span className="col-span-3">Estimated cost (RWF)</span><span className="col-span-1" />
            </div>
            <div className="max-h-[45vh] space-y-3 overflow-y-auto pr-1">
              {items.map((item, index) => (
                <div key={index} className="grid grid-cols-12 items-end gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3 dark:border-stone-700 dark:bg-stone-800/50">
                  <div className="col-span-12 space-y-1 sm:col-span-5"><Label htmlFor={`shopping-name-${index}`} className="text-xs text-stone-500 sm:hidden">Item</Label><Input id={`shopping-name-${index}`} value={item.name} onChange={(event) => updateItem(index, "name", event.target.value)} placeholder="e.g. Rice" /></div>
                  <div className="col-span-5 space-y-1 sm:col-span-3"><Label htmlFor={`shopping-quantity-${index}`} className="text-xs text-stone-500 sm:hidden">Quantity</Label><Input id={`shopping-quantity-${index}`} value={item.quantity} onChange={(event) => updateItem(index, "quantity", event.target.value)} placeholder="e.g. 2 kg" /></div>
                  <div className="col-span-6 space-y-1 sm:col-span-3"><Label htmlFor={`shopping-cost-${index}`} className="text-xs text-stone-500 sm:hidden">Estimated cost (RWF)</Label><Input id={`shopping-cost-${index}`} type="number" min="0" step="any" value={item.estimated_price} onChange={(event) => updateItem(index, "estimated_price", event.target.value)} placeholder="Optional" /></div>
                  <div className="col-span-1 flex justify-end"><button type="button" aria-label={`Remove item ${index + 1}`} disabled={items.length === 1} onClick={() => setItems((current) => current.filter((_, i) => i !== index))} className="rounded-lg p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-950"><X size={17} /></button></div>
                </div>
              ))}
            </div>
            <Button type="button" variant="outline" onClick={() => setItems((current) => [...current, { name: "", quantity: "", estimated_price: "" }])}><Plus size={16} /> Add another item</Button>
            <div className="max-w-xs space-y-1.5"><Label>Category for these items</Label><Select value={category} onValueChange={setCategory}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["groceries", "household", "school", "clothing", "health", "custom"].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
            {formError && <p role="alert" className="text-sm text-rose-600">{formError}</p>}
            <DialogFooter><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit" className="bg-emerald-600 text-white hover:bg-emerald-700">Save list</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
