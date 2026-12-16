import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { db, importLocalFamilyData, previewLocalFamilyImport } from "@/api/db";
import { DataProvider } from "@/lib/useFamilyData";
import { supabaseConfigured, supabaseData, supabaseRpc, supabaseRealtimeClient, supabaseSharedDataEnabled } from "@/api/supabase";

const FamilyContext = createContext(null);

export function FamilyProvider({ children }) {
  const [family, setFamily] = useState(null);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [error, setError] = useState(null);
  const [needsFamilySetup, setNeedsFamilySetup] = useState(false);
  const [familyName, setFamilyName] = useState("");
  const [inviteCode, setInviteCode] = useState(() => new URLSearchParams(window.location.search).get("invite") || "");
  const [setupBusy, setSetupBusy] = useState(false);
  const [importPreview, setImportPreview] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState("");
  const [importDismissed, setImportDismissed] = useState(false);

  const setupFamily = async (action) => {
    setSetupBusy(true);
    setError(null);
    try {
      if (action === "create") {
        const legacy = previewLocalFamilyImport(user?.email, "new-family", user?.id).localFamily;
        const localFamilyId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(legacy?.id || "") ? legacy.id : null;
        const result = await supabaseRpc("create_family", { p_name: familyName.trim(), p_currency: "RWF", p_family_id: localFamilyId });
        if (!result?.id) throw new Error("Supabase did not return the new family. Check that the shared-family migration has been applied.");
      } else {
        if (!inviteCode.trim()) throw new Error("Enter the invite code you received.");
        await supabaseRpc("accept_family_invite", { p_code: inviteCode.trim(), p_display_name: user?.full_name || user?.email || null });
      }
      await refresh();
    } catch (e) { setError(e?.message || "Could not set up your family."); }
    finally { setSetupBusy(false); }
  };

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const me = await db.auth.me();
      setUser(me);
      if (supabaseSharedDataEnabled) {
        const memberships = await supabaseData("family_members", `select=family_id,user_id,role,display_name,created_at&user_id=eq.${encodeURIComponent(me.id)}&limit=1`);
        if (!memberships.length) {
          setFamily(null);
          setMembers([]);
          setNeedsFamilySetup(true);
          return;
        }
        const membership = memberships[0];
        const families = await supabaseData("families", `select=id,name,currency,created_by,created_at,updated_at&id=eq.${encodeURIComponent(membership.family_id)}&limit=1`);
        if (!families.length) throw new Error("Your family membership exists, but its family record could not be found.");
        const familyRows = await supabaseData("family_members", `select=family_id,user_id,role,display_name,created_at&family_id=eq.${encodeURIComponent(membership.family_id)}`);
        const accountMembers = familyRows.map((member) => ({
          id: member.user_id,
          name: member.display_name || (member.user_id === me.id ? me.full_name : "Family member"),
          role: member.role,
          relationship: member.role === "child" ? "child" : member.role,
          can_view_finance: ["admin", "parent"].includes(member.role),
          user_id: member.user_id,
        }));
        const family = { ...families[0], created_by_id: families[0].created_by, is_demo: false };
        setFamily(family);
        setMembers(accountMembers);
        setNeedsFamilySetup(false);
        const preview = previewLocalFamilyImport(me.email, family.id, me.id);
        setImportPreview(["admin", "parent"].includes(membership.role) && preview.total > 0 && !preview.alreadyImported ? preview : null);
        return;
      }
      let fams = await db.entities.Family.filter({ created_by_id: me.id });
      let fam = fams[0];
      // Keep this browser's existing family and linked local records when the
      // owner signs in through Supabase with the same email address.
      if (!fam && supabaseConfigured && me.email) {
        const legacy = await db.entities.Family.filter({ created_by: me.email });
        if (legacy[0]) fam = await db.entities.Family.update(legacy[0].id, { created_by_id: me.id });
      }
      if (!fam) {
        fam = await db.entities.Family.create({ name: `${me.full_name || me.email || "My"} Family`, currency: "RWF", is_demo: true });
      }
      // Seed demo data whenever a demo family has no members yet. This also
      // repairs a family whose earlier seeding was interrupted.
      let mems = await db.entities.FamilyMember.filter({ family_id: fam.id });
      if (fam.is_demo && mems.length === 0) {
        try {
          await seedDemoData(fam.id, me);
          mems = await db.entities.FamilyMember.filter({ family_id: fam.id });
        } catch (seedErr) {
          console.error("Demo data seeding failed", seedErr);
        }
      }
      await db.entities.Bill.importLocal(fam.id);
      setFamily(fam);
      setMembers(mems);
    } catch (e) {
      console.error("Family load error", e);
      const message = e?.message || "Could not load your family";
      setError(message.includes("public.bills") && message.includes("schema cache")
        ? "Supabase is connected, but FamNest’s bill tables haven’t been created yet. Run the SQL in supabase/migrations/20261002000000_bill_email_reminders.sql in your Supabase project’s SQL Editor, then select Try again."
        : message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (!supabaseSharedDataEnabled || !supabaseRealtimeClient || !family?.id) return undefined;
    const channel = supabaseRealtimeClient.channel(`family-members:${family.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "family_members", filter: `family_id=eq.${family.id}` }, () => refresh())
      .subscribe();
    return () => { supabaseRealtimeClient.removeChannel(channel); };
  }, [family?.id, refresh]);

  const value = {
    family, members, user, loading, refresh, needsFamilySetup, setupFamily, setupBusy,
    familyId: family?.id,
    setFamily,
  };
  return (
    <FamilyContext.Provider value={value}>
      {family ? (
        <DataProvider familyId={family.id} familyMembers={supabaseSharedDataEnabled ? members : undefined}>
          {children}
          {supabaseSharedDataEnabled && importPreview && !importDismissed && <LocalImportPrompt
            preview={importPreview}
            busy={importBusy}
            error={importError}
            onSkip={() => setImportDismissed(true)}
            onConfirm={async () => {
              setImportBusy(true);
              setImportError("");
              try {
                await importLocalFamilyData({ email: user?.email, remoteFamilyId: family.id, userId: user?.id, confirmed: true });
                window.location.reload();
              } catch (e) { setImportError(e?.message || "The import did not finish. Your browser data is still saved; you can retry."); }
              finally { setImportBusy(false); }
            }}
          />}
        </DataProvider>
      ) : needsFamilySetup && supabaseSharedDataEnabled ? (
        <div className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-stone-50 p-4 dark:bg-stone-950 sm:p-6">
          <div className="my-auto w-full max-w-xl space-y-5 rounded-3xl border border-stone-200 bg-white p-6 shadow-xl dark:border-stone-800 dark:bg-stone-900 sm:p-8">
            <div className="text-center"><div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950"><span className="text-2xl">⌂</span></div><h1 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Set up your family</h1><p className="mt-2 text-sm text-stone-500">Create a new family space, or join one with an invite code.</p></div>
            <label className="block space-y-1.5 text-sm font-medium text-stone-600 dark:text-stone-300">Family name<input value={familyName} onChange={(event) => setFamilyName(event.target.value)} placeholder={`${user?.full_name || "Our"} Family`} className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-stone-800 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100" /></label>
            <button disabled={setupBusy || !familyName.trim()} onClick={() => setupFamily("create")} className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{setupBusy ? "Working…" : "Create family as admin"}</button>
            <div className="flex items-center gap-3 text-xs text-stone-400"><span className="h-px flex-1 bg-stone-200 dark:bg-stone-700" />OR JOIN A FAMILY<span className="h-px flex-1 bg-stone-200 dark:bg-stone-700" /></div>
            <label className="block space-y-1.5 text-sm font-medium text-stone-600 dark:text-stone-300">Invite code<input value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} placeholder="Paste the code from your family admin" className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-stone-800 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100" /></label>
            <button disabled={setupBusy || !inviteCode.trim()} onClick={() => setupFamily("join")} className="w-full rounded-xl border border-emerald-200 px-4 py-3 font-semibold text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-emerald-300">Join with invite code</button>
            {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
            <p className="text-center text-xs text-stone-400">Signed in as {user?.email}</p>
          </div>
        </div>
      ) : loading ? (
        <div className="fixed inset-0 flex items-center justify-center">
          <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
        </div>
      ) : (
        <div className="fixed inset-0 flex items-center justify-center p-6">
          <div className="max-w-md w-full text-center space-y-3">
            <h1 className="text-xl font-semibold">Could not load your family</h1>
            <p className="text-sm text-stone-500 break-words">{error || "Something went wrong."}</p>
            <button
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
              onClick={() => { setLoading(true); refresh(); }}
            >
              Try again
            </button>
          </div>
        </div>
      )}
    </FamilyContext.Provider>
  );
}

function LocalImportPrompt({ preview, busy, error, onSkip, onConfirm }) {
  const [confirmed, setConfirmed] = useState(false);
  return <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
    <div className="my-auto w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl dark:bg-stone-900 sm:p-8">
      <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950">⇧</div>
      <h2 className="text-xl font-bold text-stone-800 dark:text-stone-100">Import this browser’s FamNest data?</h2>
      <p className="mt-2 text-sm text-stone-500">Found {preview.total} saved records in “{preview.localFamily.name}”. Importing copies them to this family. The original browser data will stay saved.</p>
      {preview.localFamily.is_demo && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">This family is marked as demo data. Review the listed records before importing.</p>}
      <div className="mt-4 max-h-40 space-y-1 overflow-y-auto rounded-xl border border-stone-200 p-3 dark:border-stone-700">{preview.entities.map((item) => <div key={item.name} className="flex justify-between text-sm"><span className="text-stone-600 dark:text-stone-300">{item.name}</span><span className="font-medium">{item.count}</span></div>)}</div>
      <label className="mt-4 flex items-start gap-2 text-sm text-stone-600 dark:text-stone-300"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 accent-emerald-600" /><span>I reviewed the counts and want to copy these records into the shared family.</span></label>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2"><button disabled={busy} onClick={onSkip} className="rounded-xl px-4 py-2.5 text-sm text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800">Not now</button><button disabled={busy || !confirmed} onClick={onConfirm} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Copying data…" : "Confirm import"}</button></div>
    </div>
  </div>;
}

export function useFamily() {
  const ctx = useContext(FamilyContext);
  if (!ctx) throw new Error("useFamily must be inside FamilyProvider");
  return ctx;
}

async function seedDemoData(familyId, me) {
  const today = new Date();
  const iso = (offset) => {
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const name = me?.full_name || "Parent";

  await db.entities.FamilyMember.bulkCreate([
    { family_id: familyId, name: name, relationship: "parent", role: "admin", can_view_finance: true },
    { family_id: familyId, name: "Claire Uwase", relationship: "spouse", role: "admin", can_view_finance: true },
    { family_id: familyId, name: "Sarah Uwase", relationship: "child", role: "child", date_of_birth: "2014-05-12", can_view_finance: false },
    { family_id: familyId, name: "Eric Uwase", relationship: "child", role: "child", date_of_birth: "2018-09-03", can_view_finance: false },
  ]);

  await db.entities.Income.bulkCreate([
    { family_id: familyId, name: "Monthly Salary", amount: 800000, source: "Salary", person_receiving: name, date: iso(-5), frequency: "monthly" },
    { family_id: familyId, name: "Small Business", amount: 500000, source: "Business", person_receiving: "Claire Uwase", date: iso(-2), frequency: "monthly" },
    { family_id: familyId, name: "Freelance Project", amount: 200000, source: "Freelance", person_receiving: name, date: iso(-10), frequency: "one_time" },
  ]);

  await db.entities.Expense.bulkCreate([
    { family_id: familyId, name: "Monthly Groceries", amount: 220000, category: "Food", date: iso(-3), person: "Claire Uwase", payment_method: "Cash" },
    { family_id: familyId, name: "School Fees", amount: 150000, category: "Education", date: iso(-7), person: name, payment_method: "Bank" },
    { family_id: familyId, name: "Transport", amount: 80000, category: "Transportation", date: iso(-1), person: name, payment_method: "Cash" },
    { family_id: familyId, name: "Electricity", amount: 35000, category: "Utilities", date: iso(-4), person: "Claire Uwase", payment_method: "Mobile Money" },
    { family_id: familyId, name: "Internet", amount: 25000, category: "Utilities", date: iso(-6), person: name, payment_method: "Mobile Money" },
    { family_id: familyId, name: "Medical Checkup", amount: 40000, category: "Health", date: iso(-12), person: "Sarah Uwase", payment_method: "Bank" },
  ]);

  const goals = await db.entities.SavingsGoal.bulkCreate([
    { family_id: familyId, name: "Emergency Fund", target_amount: 2000000, current_amount: 750000, category: "emergency", deadline: "2027-12-31" },
    { family_id: familyId, name: "Children's Education", target_amount: 3000000, current_amount: 1200000, category: "education", deadline: "2030-01-01" },
    { family_id: familyId, name: "New Laptop", target_amount: 1500000, current_amount: 600000, category: "laptop", deadline: "2027-12-01" },
  ]);

  await db.entities.SavingsContribution.bulkCreate([
    { family_id: familyId, savings_goal_id: goals[0].id, amount: 50000, date: iso(-2), contributor: name, notes: "Monthly contribution" },
    { family_id: familyId, savings_goal_id: goals[1].id, amount: 100000, date: iso(-5), contributor: "Claire Uwase" },
    { family_id: familyId, savings_goal_id: goals[2].id, amount: 30000, date: iso(-1), contributor: name },
  ]);

  await db.entities.Requirement.bulkCreate([
    { family_id: familyId, name: "School supplies for Sarah", description: "Books, pens, notebooks for new term", category: "Education", person_concerned: "Sarah Uwase", estimated_cost: 45000, priority: "high", deadline: iso(3), assigned_person: "Claire Uwase", status: "open" },
    { family_id: familyId, name: "Monthly Groceries", description: "Restock food supplies", category: "Food & Groceries", person_concerned: "Family", estimated_cost: 250000, priority: "medium", deadline: iso(2), assigned_person: "Claire Uwase", status: "open" },
    { family_id: familyId, name: "Electricity Bill", description: "Prepaid electricity token", category: "Household", person_concerned: "Family", estimated_cost: 35000, priority: "urgent", deadline: iso(1), assigned_person: name, status: "open" },
  ]);

  await db.entities.Task.bulkCreate([
    { family_id: familyId, title: "Buy groceries", assigned_to: "Claire Uwase", deadline: iso(2), priority: "medium", status: "todo" },
    { family_id: familyId, title: "Pay school fees", assigned_to: name, deadline: iso(1), priority: "high", status: "todo" },
    { family_id: familyId, title: "Take Sarah to doctor", assigned_to: name, deadline: iso(0), priority: "urgent", status: "in_progress" },
    { family_id: familyId, title: "Clean the house", assigned_to: "Eric Uwase", deadline: iso(-1), priority: "low", status: "todo" },
  ]);

  await db.entities.Bill.bulkCreate([
    { family_id: familyId, name: "Rent", amount: 300000, due_date: iso(5), frequency: "monthly", category: "Rent", responsible_person: name, status: "upcoming" },
    { family_id: familyId, name: "Electricity", amount: 35000, due_date: iso(1), frequency: "monthly", category: "Electricity", responsible_person: name, status: "due_today" },
    { family_id: familyId, name: "Internet", amount: 25000, due_date: iso(-2), frequency: "monthly", category: "Internet", responsible_person: name, status: "overdue" },
    { family_id: familyId, name: "School Fees", amount: 150000, due_date: iso(10), frequency: "monthly", category: "School fees", responsible_person: name, status: "upcoming" },
  ]);

  await db.entities.Budget.bulkCreate([
    { family_id: familyId, category: "Food", budgeted_amount: 250000, period: "monthly" },
    { family_id: familyId, category: "Education", budgeted_amount: 150000, period: "monthly" },
    { family_id: familyId, category: "Transportation", budgeted_amount: 100000, period: "monthly" },
    { family_id: familyId, category: "Utilities", budgeted_amount: 80000, period: "monthly" },
    { family_id: familyId, category: "Health", budgeted_amount: 50000, period: "monthly" },
  ]);

  await db.entities.FamilyRequest.bulkCreate([
    { family_id: familyId, requested_by: "Sarah Uwase", title: "New school shoes", description: "Need new school shoes", estimated_cost: 30000, reason: "Current shoes are too small", status: "pending" },
    { family_id: familyId, requested_by: "Eric Uwase", title: "School bag", description: "Need a new school bag", estimated_cost: 35000, reason: "Bag is damaged", status: "pending" },
  ]);

  await db.entities.ShoppingItem.bulkCreate([
    { family_id: familyId, name: "Rice", quantity: "10kg", estimated_price: 20000, category: "groceries", purchased: false },
    { family_id: familyId, name: "Cooking oil", quantity: "5L", estimated_price: 15000, category: "groceries", purchased: false },
    { family_id: familyId, name: "Notebooks", quantity: "6", estimated_price: 12000, category: "school", purchased: false },
  ]);

  await db.entities.FamilyEvent.bulkCreate([
    { family_id: familyId, title: "Sarah's Birthday", date: iso(20), type: "birthday" },
    { family_id: familyId, title: "Parent-teacher meeting", date: iso(4), type: "school" },
    { family_id: familyId, title: "Dental appointment", date: iso(6), type: "appointment" },
  ]);

  await db.entities.ActivityLog.bulkCreate([
    { family_id: familyId, action: "income_added", description: `${name} added monthly salary: 800,000 RWF`, user: name, date: new Date().toISOString() },
    { family_id: familyId, action: "expense_added", description: "Claire recorded electricity expense: 35,000 RWF", user: "Claire Uwase", date: new Date().toISOString() },
    { family_id: familyId, action: "request_submitted", description: "Sarah requested new school shoes", user: "Sarah Uwase", date: new Date().toISOString() },
    { family_id: familyId, action: "savings_contribution", description: "50,000 RWF added to Emergency Fund", user: name, date: new Date().toISOString() },
  ]);

  await db.entities.Notification.bulkCreate([
    { family_id: familyId, title: "Electricity bill due today", message: "Your electricity bill of 35,000 RWF is due today.", type: "bill" },
    { family_id: familyId, title: "New request from Sarah", message: "Sarah requested new school shoes (30,000 RWF).", type: "request" },
    { family_id: familyId, title: "Internet bill overdue", message: "Your internet bill of 25,000 RWF is overdue.", type: "bill" },
  ]);
}
