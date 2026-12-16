import { useState, useEffect, useCallback, useContext, createContext, useRef, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/api/db";
import { supabaseRealtimeClient, supabaseSharedDataEnabled } from "@/api/supabase";
import { formatDate } from "@/lib/famNestUtils";

const DataContext = createContext(null);

const EMPTY = {
  requirements: [], tasks: [], income: [], expenses: [],
  savingsGoals: [], savingsContributions: [], financialGoals: [],
  budgets: [], bills: [], events: [], shoppingItems: [],
  requests: [], documents: [], notifications: [], activity: [], members: [],
};
const NO_FAMILY_MEMBERS = [];

export function DataProvider({ familyId, familyMembers = NO_FAMILY_MEMBERS, children }) {
  const queryClient = useQueryClient();
  const [clock, setClock] = useState(0);
  const remindersInProgress = useRef(new Set());

  const load = useCallback(async () => {
    if (!familyId) return EMPTY;
    const [
      requirements, tasks, income, expenses, savingsGoals,
      savingsContributions, financialGoals, budgets, bills, events,
      shoppingItems, requests, documents, notifications, activity, members
    ] = await Promise.all([
      db.entities.Requirement.filter({ family_id: familyId }),
      db.entities.Task.filter({ family_id: familyId }),
      db.entities.Income.filter({ family_id: familyId }),
      db.entities.Expense.filter({ family_id: familyId }),
      db.entities.SavingsGoal.filter({ family_id: familyId }),
      db.entities.SavingsContribution.filter({ family_id: familyId }),
      db.entities.FinancialGoal.filter({ family_id: familyId }),
      db.entities.Budget.filter({ family_id: familyId }),
      db.entities.Bill.filter({ family_id: familyId }),
      db.entities.FamilyEvent.filter({ family_id: familyId }),
      db.entities.ShoppingItem.filter({ family_id: familyId }),
      db.entities.FamilyRequest.filter({ family_id: familyId }),
      db.entities.Document.filter({ family_id: familyId }),
      db.entities.Notification.filter({ family_id: familyId }),
      db.entities.ActivityLog.filter({ family_id: familyId }, "-created_date"),
      db.entities.FamilyMember.filter({ family_id: familyId }),
    ]);
    const mergedMembers = [...members, ...familyMembers.filter((account) => !members.some((member) => member.user_id === account.user_id))];
    return { requirements, tasks, income, expenses, savingsGoals, savingsContributions, financialGoals, budgets, bills, events, shoppingItems, requests, documents, notifications, activity, members: mergedMembers };
  }, [familyId, familyMembers]);

  const memberSignature = familyMembers.map((member) => `${member.user_id}:${member.role}:${member.name}`).sort().join("|");
  const queryKey = useMemo(() => ["family-data", familyId, memberSignature], [familyId, memberSignature]);
  const query = useQuery({ queryKey, queryFn: load, enabled: Boolean(familyId) });
  const data = query.data || EMPTY;
  const loading = query.isPending;
  const reload = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  useEffect(() => {
    if (!supabaseSharedDataEnabled || !supabaseRealtimeClient || !familyId) return undefined;
    const channel = supabaseRealtimeClient.channel(`family-data:${familyId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "family_records", filter: `family_id=eq.${familyId}` }, () => reload())
      .on("postgres_changes", { event: "*", schema: "public", table: "bills", filter: `family_id=eq.${familyId}` }, () => reload())
      .subscribe();
    return () => { supabaseRealtimeClient.removeChannel(channel); };
  }, [familyId, reload]);

  useEffect(() => { if (query.error) console.error("data load error", query.error); }, [query.error]);

  // Browser-only reminder delivery: while FamNest is open, create an in-app
  // notification when an event's scheduled date and time arrives.
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (loading || !familyId) return;
    const existing = new Set(data.notifications.flatMap((n) => [n.reminder_for_event_id, n.reminder_for_task_id]).filter(Boolean));
    const reminders = [
      ...data.events.map((event) => ({ ...event, reminderId: `event:${event.id}`, date: event.date, kind: "event" })),
      ...data.tasks.filter((task) => task.status !== "done").map((task) => ({ ...task, reminderId: `task:${task.id}`, date: task.deadline, kind: "task" })),
    ];
    const due = reminders.filter((item) => {
      if (!item.date || existing.has(item.id) || remindersInProgress.current.has(item.reminderId)) return false;
      const reminderTime = item.time || "09:00";
      const scheduled = new Date(`${item.date}T${reminderTime}`);
      return !Number.isNaN(scheduled.getTime()) && scheduled.getTime() <= clock;
    });
    if (!due.length) return;

    due.forEach((item) => remindersInProgress.current.add(item.reminderId));
    (async () => {
      try {
        await Promise.all(due.map((item) => db.entities.Notification.create({
          family_id: familyId,
          title: `${item.kind === "task" ? "Task due" : "Event reminder"}: ${item.title}`,
          message: `${item.title} is scheduled for ${formatDate(item.date)}${item.time ? ` at ${item.time}` : ""}.`,
          type: item.kind,
          ...(item.kind === "task" ? { reminder_for_task_id: item.id } : { reminder_for_event_id: item.id }),
        })));
        await reload();
      } catch (error) {
        console.error("Could not create event reminder", error);
      } finally {
        due.forEach((item) => remindersInProgress.current.delete(item.reminderId));
      }
    })();
  }, [clock, data.events, data.notifications, data.tasks, familyId, reload, loading]);

  return <DataContext.Provider value={{ ...data, loading, error: query.error, reload }}>
    {query.error ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-50 p-6 dark:bg-stone-950"><div className="max-w-md space-y-3 text-center"><h1 className="text-xl font-semibold text-stone-800 dark:text-stone-100">Could not load family data</h1><p className="break-words text-sm text-stone-500">{query.error.message || "Check your connection and try again."}</p><button onClick={() => query.refetch()} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white">Try again</button></div></div> : children}
  </DataContext.Provider>;
}

export function useFamilyData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useFamilyData must be inside DataProvider");
  return ctx;
}
