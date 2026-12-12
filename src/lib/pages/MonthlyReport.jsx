import React, { useMemo, useState } from "react";
import { useFamily } from "@/lib/FamilyContext";
import { useFamilyData } from "@/lib/useFamilyData";
import { SectionCard } from "@/Components/uiBits";
import FinanceNav from "@/Components/FinanceNav";
import { RWF } from "@/lib/famNestUtils";
import { FileText, Printer } from "lucide-react";

const localMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

const dateText = (value) => {
  if (!value) return "—";
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00`) : new Date(text);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const inMonth = (value, month) => typeof value === "string" && value.slice(0, 7) === month;

export default function MonthlyReport() {
  const { family } = useFamily();
  const data = useFamilyData();
  const [month, setMonth] = useState(localMonth);
  const report = useMemo(() => {
    const income = data.income.filter((item) => inMonth(item.date, month)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const expenses = data.expenses.filter((item) => inMonth(item.date, month)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const totalIncome = income.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const totalExpenses = expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    return { income, expenses, totalIncome, totalExpenses, net: totalIncome - totalExpenses };
  }, [data.income, data.expenses, month]);

  const monthLabel = month
    ? new Date(`${month}-01T00:00:00`).toLocaleDateString("en", { month: "long", year: "numeric" })
    : "Select a month";

  return (
    <div className="monthly-report mx-auto max-w-5xl space-y-5">
      <style>{`
        @media print {
          @page { size: auto; margin: 16mm; }
          body { background: #fff !important; }
          .monthly-report { max-width: none !important; padding: 0 !important; color: #111 !important; }
          .monthly-report .no-print { display: none !important; }
          .monthly-report .report-card { break-inside: avoid; border: 1px solid #bbb !important; box-shadow: none !important; background: #fff !important; }
          .monthly-report table { width: 100%; border-collapse: collapse; }
          .monthly-report th, .monthly-report td { border-bottom: 1px solid #ddd; padding: 7px 5px; text-align: left; }
          .monthly-report .amount { text-align: right; white-space: nowrap; }
        }
      `}</style>

      <div className="no-print"><FinanceNav /></div>
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-800 dark:text-stone-100">Monthly Finance Report</h1>
          <p className="mt-1 text-sm text-stone-500">Review every recorded income and expense, then print or save the statement as a PDF.</p>
        </div>
        <div className="flex items-end gap-2">
          <label className="grid gap-1 text-xs font-medium text-stone-500">Report month
            <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100" />
          </label>
          <button type="button" onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"><Printer size={16} /> Print / Save PDF</button>
        </div>
      </div>

      <section className="report-card rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4 dark:border-stone-700">
          <div>
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400"><FileText size={20} /><span className="text-sm font-semibold uppercase tracking-wide">FamNest household statement</span></div>
            <h2 className="mt-2 text-xl font-bold text-stone-900 dark:text-stone-100">{family?.name || "Family"} — {monthLabel}</h2>
            <p className="mt-1 text-xs text-stone-500">Prepared {new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })}</p>
          </div>
          <div className="no-print text-xs text-stone-400">{report.income.length + report.expenses.length} transactions recorded</div>
        </div>

        <div className="grid gap-3 py-4 sm:grid-cols-3">
          <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/30"><div className="text-xs text-stone-500">Total income</div><div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">{RWF(report.totalIncome)}</div></div>
          <div className="rounded-xl bg-rose-50 p-3 dark:bg-rose-950/30"><div className="text-xs text-stone-500">Total expenses</div><div className="mt-1 text-lg font-bold text-rose-700 dark:text-rose-300">{RWF(report.totalExpenses)}</div></div>
          <div className="rounded-xl bg-stone-100 p-3 dark:bg-stone-800"><div className="text-xs text-stone-500">Net for the month</div><div className="mt-1 text-lg font-bold text-stone-800 dark:text-stone-100">{RWF(report.net)}</div></div>
        </div>

        <div className="space-y-6">
          <div>
            <h3 className="mb-2 font-semibold text-stone-800 dark:text-stone-100">Income ({report.income.length})</h3>
            {report.income.length ? <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-xs text-stone-500"><th>Date</th><th>Income item</th><th>Source / recipient</th><th className="amount">Amount</th></tr></thead><tbody>{report.income.map((item) => <tr key={item.id}><td>{dateText(item.date)}</td><td className="font-medium">{item.name || "Income"}</td><td>{[item.source, item.person_receiving].filter(Boolean).join(" · ") || "—"}</td><td className="amount font-semibold">{RWF(item.amount)}</td></tr>)}</tbody><tfoot><tr><td colSpan="3" className="pt-2 font-semibold">Income total</td><td className="amount pt-2 font-bold">{RWF(report.totalIncome)}</td></tr></tfoot></table></div> : <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-500 dark:bg-stone-800">No income was recorded for this month.</p>}
          </div>

          <div>
            <h3 className="mb-2 font-semibold text-stone-800 dark:text-stone-100">Expenses ({report.expenses.length})</h3>
            {report.expenses.length ? <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-xs text-stone-500"><th>Date</th><th>Expense item</th><th>Category / details</th><th className="amount">Cost</th></tr></thead><tbody>{report.expenses.map((item) => <tr key={item.id}><td>{dateText(item.date)}</td><td className="font-medium">{item.name || "Expense"}</td><td>{[item.category, item.person, item.payment_method, item.description].filter(Boolean).join(" · ") || "—"}</td><td className="amount font-semibold">{RWF(item.amount)}</td></tr>)}</tbody><tfoot><tr><td colSpan="3" className="pt-2 font-semibold">Expense total</td><td className="amount pt-2 font-bold">{RWF(report.totalExpenses)}</td></tr></tfoot></table></div> : <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-500 dark:bg-stone-800">No expenses were recorded for this month.</p>}
          </div>
        </div>
        <p className="mt-6 border-t border-stone-200 pt-3 text-xs text-stone-500 dark:border-stone-700">This statement includes records dated in {monthLabel}. It reflects the income and expenses entered in FamNest.</p>
      </section>
    </div>
  );
}
