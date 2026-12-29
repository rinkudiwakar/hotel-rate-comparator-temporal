import { useRef, useState } from "react";

interface Best {
  hotelId: string;
  name: string;
  price: number;
  supplier: string;
}
interface Row {
  supplier: string;
  status: string;
  cheapest: { name: string; price: number } | null;
  error?: string;
}
interface Result {
  best: Best;
  comparison: Row[];
  city: string;
  checkIn: string;
  checkOut: string;
}

const SCENARIOS = [
  ["", "Normal search"],
  ["a-fails", "Demo: Supplier A fails"],
  ["b-slow", "Demo: Supplier B slow (>5s)"],
  ["flaky-a", "Demo: A fails twice, then succeeds"],
  ["both-empty", "Demo: No hotels"],
  ["both-fail", "Demo: Both fail"],
] as const;

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default function App() {
  const today = new Date().toISOString().slice(0, 10);
  const plus2 = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);

  const [city, setCity] = useState("Goa");
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(plus2);
  const [scenario, setScenario] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  const requestId = useRef("");
  // Set when the user cancels, so a late response does not overwrite
  // the "Search cancelled" message.
  const cancelled = useRef(false);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setResult(null);
    if (!city.trim()) return setError("Please enter a city.");
    if (checkOut <= checkIn) return setError("Check-out must be after check-in.");

    cancelled.current = false;
    requestId.current = Math.random().toString(36).slice(2, 10);
    setLoading(true);
    try {
      const r = await fetch("/api/search-hotels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city,
          checkIn,
          checkOut,
          scenario: scenario || undefined,
          requestId: requestId.current,
        }),
      });
      const data = await r.json();
      if (cancelled.current) return;
      if (!r.ok) throw new Error(data.error ?? "Search failed. Please try again.");
      setResult(data);
    } catch (err) {
      if (!cancelled.current) {
        setError(err instanceof Error ? err.message : "Search failed.");
      }
    } finally {
      if (!cancelled.current) setLoading(false);
    }
  }

  async function cancel() {
    cancelled.current = true;
    setLoading(false);
    setError("Search cancelled.");
    await fetch(`/api/search-hotels/hotel-search-${requestId.current}`, {
      method: "DELETE",
    }).catch(() => {});
  }

  const nights = result
    ? Math.round((Date.parse(result.checkOut) - Date.parse(result.checkIn)) / 864e5)
    : 0;
  const other = result?.comparison.find(
    (r) => r.supplier !== result.best.supplier && r.cheapest
  );
  const saving = other?.cheapest ? other.cheapest.price - result!.best.price : 0;

  return (
    <main className="page">
      <header>
        <p className="eyebrow">TRIPARE ASSIGNMENT · TEMPORAL WORKFLOWS</p>
        <h1>Hotel Rate Comparator</h1>
        <p className="sub">
          Two suppliers searched in parallel by a Temporal workflow. Retries,
          timeouts and partial failures handled. You see the cheapest rate.
        </p>
      </header>

      <form className="card" onSubmit={search} aria-busy={loading}>
        <label htmlFor="city">
          City
          <input
            id="city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Goa, Delhi, Mumbai, Jaipur"
            autoComplete="off"
          />
        </label>
        <label htmlFor="checkIn">
          Check-in
          <input
            id="checkIn"
            type="date"
            value={checkIn}
            min={today}
            onChange={(e) => setCheckIn(e.target.value)}
          />
        </label>
        <label htmlFor="checkOut">
          Check-out
          <input
            id="checkOut"
            type="date"
            value={checkOut}
            min={checkIn}
            onChange={(e) => setCheckOut(e.target.value)}
          />
        </label>
        <label htmlFor="scenario">
          Scenario
          <select
            id="scenario"
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
          >
            {SCENARIOS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button type="submit" className="primary" disabled={loading}>
            {loading ? "Searching suppliers…" : "Search best rate"}
          </button>
          {loading && (
            <button type="button" className="ghost" onClick={cancel}>
              Cancel search
            </button>
          )}
        </div>
      </form>

      {loading && (
        <section className="card status" aria-live="polite">
          <span className="dot" />
          <div>
            <strong>Workflow running</strong>
            <p>
              Supplier A and Supplier B called in parallel · 5s budget each ·
              automatic retries
            </p>
          </div>
        </section>
      )}

      {error && (
        <section className="card error" role="alert">
          {error}
        </section>
      )}

      {result && (
        <section className="card result" aria-live="polite">
          <p className="eyebrow">
            BEST RATE · {result.city.toUpperCase()} · {result.checkIn} →{" "}
            {result.checkOut} · {nights} {nights === 1 ? "night" : "nights"}
          </p>
          <h2>{result.best.name}</h2>
          <p className="price">
            {inr(result.best.price)}
            <span>
              {" "}
              / night · via Supplier {result.best.supplier}
              {saving > 0 && ` · saves ${inr(saving)} vs the other supplier`}
            </span>
          </p>
          <table>
            <thead>
              <tr>
                <th scope="col">Supplier</th>
                <th scope="col">Status</th>
                <th scope="col">Cheapest</th>
                <th scope="col">Price</th>
              </tr>
            </thead>
            <tbody>
              {result.comparison.map((r) => (
                <tr
                  key={r.supplier}
                  className={r.supplier === result.best.supplier ? "winner" : ""}
                >
                  <td>Supplier {r.supplier}</td>
                  <td>{r.status}</td>
                  <td>{r.cheapest?.name ?? r.error ?? "—"}</td>
                  <td>{r.cheapest ? inr(r.cheapest.price) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <footer>
        Built by Rinku Diwakar · React + TypeScript · Node + Temporal · Express
      </footer>
    </main>
  );
}
