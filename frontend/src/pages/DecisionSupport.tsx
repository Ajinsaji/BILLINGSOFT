import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface DecisionItem {
  id: string;
  title: string;
  detail: string;
  link?: string;
  priority?: "high" | "medium" | "low";
}

interface DecisionSupportData {
  recommends: DecisionItem[];
  warns: DecisionItem[];
  generatedAt: string;
}

function PriorityBadge({ priority }: { priority?: string }) {
  if (!priority) return null;
  const c = priority === "high" ? "bg-red-100 text-red-800" : priority === "medium" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700";
  return (
    <span className={`ml-2 px-1.5 py-0.5 rounded text-xs font-medium uppercase ${c}`}>
      {priority}
    </span>
  );
}

export default function DecisionSupport() {
  const { getHeaders } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<DecisionSupportData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchWithAuth("/api/decision-support", { headers: getHeaders() })
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load");
        return r.json();
      })
      .then(setData)
      .catch(() => setError("Could not load decision support."))
      .finally(() => setLoading(false));
  }, [getHeaders]);

  if (loading) {
    return (
      <Layout>
        <div className="p-8">
          <h1 className="text-2xl font-bold text-slate-800 mb-6">AI: What to Do & What Not to Do</h1>
          <div className="animate-pulse space-y-6">
            <div className="h-48 bg-slate-200 rounded-xl" />
            <div className="h-48 bg-slate-200 rounded-xl" />
          </div>
        </div>
      </Layout>
    );
  }

  if (error || !data) {
    return (
      <Layout>
        <div className="p-8">
          <h1 className="text-2xl font-bold text-slate-800 mb-6">AI: What to Do & What Not to Do</h1>
          <div className="p-8 bg-amber-50 border border-amber-200 rounded-xl text-amber-800">
            {error ?? "No data available."}
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="p-8">
        <h1 className="text-2xl font-bold text-slate-800 mb-2">AI: What to Do & What Not to Do</h1>
        <p className="text-slate-600 mb-6">Decision support based on your sales, inventory, peak hours, and cash data.</p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* AI RECOMMENDS */}
          <section className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-emerald-600 text-white">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <span>✓</span> AI recommends
              </h2>
              <p className="text-sm text-emerald-100 mt-0.5">What to do</p>
            </div>
            <ul className="divide-y divide-slate-100">
              {data.recommends.length === 0 ? (
                <li className="px-6 py-8 text-center text-slate-500">No specific recommendations right now. Keep up good practices.</li>
              ) : (
                data.recommends.map((item) => (
                  <li key={item.id} className="px-6 py-4 hover:bg-slate-50 transition-colors">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-800">
                          {item.title}
                          <PriorityBadge priority={item.priority} />
                        </p>
                        <p className="text-sm text-slate-600 mt-1">{item.detail}</p>
                      </div>
                      {item.link && (
                        <Link
                          to={item.link}
                          className="shrink-0 text-sm font-medium text-emerald-600 hover:text-emerald-500"
                        >
                          View →
                        </Link>
                      )}
                    </div>
                  </li>
                ))
              )}
            </ul>
          </section>

          {/* AI WARNS */}
          <section className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-amber-500 text-white">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <span>⚠</span> AI warns
              </h2>
              <p className="text-sm text-amber-100 mt-0.5">What not to do</p>
            </div>
            <ul className="divide-y divide-slate-100">
              {data.warns.length === 0 ? (
                <li className="px-6 py-8 text-center text-slate-500">No specific warnings right now.</li>
              ) : (
                data.warns.map((item) => (
                  <li key={item.id} className="px-6 py-4 hover:bg-slate-50 transition-colors">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-800">
                          {item.title}
                          <PriorityBadge priority={item.priority} />
                        </p>
                        <p className="text-sm text-slate-600 mt-1">{item.detail}</p>
                      </div>
                      {item.link && (
                        <Link
                          to={item.link}
                          className="shrink-0 text-sm font-medium text-amber-600 hover:text-amber-500"
                        >
                          View →
                        </Link>
                      )}
                    </div>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>

        <p className="mt-6 text-xs text-slate-500 text-center">
          Generated from your recent data. Refresh the page to update.
        </p>
      </div>
    </Layout>
  );
}
