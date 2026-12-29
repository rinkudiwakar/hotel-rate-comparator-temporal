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

const CITIES = ["Goa", "Delhi", "Mumbai", "Jaipur"];

const SCENARIOS = [
  ["", "Normal", "Both suppliers answer as usual."],
  ["a-fails", "A fails", "Supplier A errors out. B should still give a rate."],
  ["b-slow", "B is slow", "Supplier B takes over 5 seconds and gets cut off."],
  ["flaky-a", "A is flaky", "Supplier A fails twice, then succeeds on retry."],
  ["both-empty", "No hotels", "Both suppliers return empty lists."],
  ["both-fail", "Both fail", "Both suppliers error. You should see a clear error."],
] as const;

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

// Local dates, not UTC, so "today" is the user's today.
function toISODate(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}
function nightsBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
}
function prettyDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export default function App() {
  const today = toISODate(new Date());
  const [city, setCity] = useState("Goa");
  const [checkIn, setCheckIn] = useState(addDays(today, 1));
  const [checkOut, setCheckOut] = useState(addDays(today, 3));
  const [scenario, setScenario] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  const requestId = useRef("");
  // Set when the user cancels, so a late response does not overwrite
  // the "Search cancelled" message.
  const cancelled = useRef(false);

  const nights = nightsBetween(checkIn, checkOut);
  const scenarioHelp = SCENARIOS.find(([v]) => v === scenario)?.[2];

  function pickCheckIn(value: string) {
    if (!value) return;
    setCheckIn(value);
    // Keep the stay length the user already chose.
    const stay = Math.max(1, nights || 2);
    setCheckOut(addDays(value, stay));
  }

  function pickCheckOut(value: string) {
    if (!value) return;
    setCheckOut(value <= checkIn ? addDays(checkIn, 1) : value);
  }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setResult(null);
    if (!city.trim()) return setError("Enter a city, or pick one above.");
    if (checkOut <= checkIn)
      return setError("Check-out must be after check-in. Pick a later date.");

    cancelled.current = false;
    requestId.current = Math.random().toString(36).slice(2, 10);
    setLoading(true);
    try {
      const r = await fetch("/api/search-hotels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: city.trim(),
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
        setError(
          err instanceof Error
            ? `${err.message} Try again, or pick the Normal scenario.`
            : "Search failed. Please try again."
        );
      }
    } finally {
      if (!cancelled.current) setLoading(false);
    }
  }

  async function cancel() {
    cancelled.current = true;
    setLoading(false);
    setError("Search cancelled. Change anything above and search again.");
    await fetch(`/api/search-hotels/hotel-search-${requestId.current}`, {
      method: "DELETE",
    }).catch(() => {});
  }

  const resultNights = result ? nightsBetween(result.checkIn, result.checkOut) : 0;
  const other = result?.comparison.find(
    (r) => r.supplier !== result.best.supplier && r.cheapest
  );
  const saving = other?.cheapest ? other.cheapest.price - result!.best.price : 0;

  return (
    <main className="page">
      <header>
        <h1>Hotel Rate Comparator</h1>
        <p className="sub">
          Pick a city and dates. A Temporal workflow asks two suppliers at the
          same time, retries the flaky one, cuts off the slow one, and shows
          you the cheaper rate.
        </p>
      </header>

      <form className="panel" onSubmit={search} aria-busy={loading}>
        <div className="field">
          <label htmlFor="city">Where are you going?</label>
          <input
            id="city"
            className="city-input"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Type a city"
            autoComplete="off"
            list="city-suggestions"
          />
          <datalist id="city-suggestions">
            {CITIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="chips" role="group" aria-label="Popular cities">
            {CITIES.map((c) => (
              <button
                key={c}
                type="button"
                className={city.trim().toLowerCase() === c.toLowerCase() ? "chip on" : "chip"}
                aria-pressed={city.trim().toLowerCase() === c.toLowerCase()}
                onClick={() => setCity(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="dates">
          <div className="field">
            <label htmlFor="checkIn">Check-in</label>
            <input
              id="checkIn"
              type="date"
              value={checkIn}
              min={today}
              onChange={(e) => pickCheckIn(e.target.value)}
            />
            <span className="hint">{prettyDate(checkIn)}</span>
          </div>
          <div className="nights" aria-live="polite">
            {nights > 0 ? `${nights} ${nights === 1 ? "night" : "nights"}` : "—"}
          </div>
          <div className="field">
            <label htmlFor="checkOut">Check-out</label>
            <input
              id="checkOut"
              type="date"
              value={checkOut}
              min={addDays(checkIn, 1)}
              onChange={(e) => pickCheckOut(e.target.value)}
            />
            <span className="hint">{prettyDate(checkOut)}</span>
          </div>
        </div>

        <div className="chips stay" role="group" aria-label="Stay length">
          {[1, 2, 3, 5].map((n) => (
            <button
              key={n}
              type="button"
              className={nights === n ? "chip on" : "chip"}
              aria-pressed={nights === n}
              onClick={() => setCheckOut(addDays(checkIn, n))}
            >
              {n} {n === 1 ? "night" : "nights"}
            </button>
          ))}
        </div>

        <fieldset className="scenario">
          <legend>Demo scenario</legend>
          <p className="scenario-note">
            For testing failure handling. Leave it on Normal for a regular search.
          </p>
          <div className="chips" role="radiogroup" aria-label="Demo scenario">
            {SCENARIOS.map(([value, label]) => (
              <button
                key={value || "normal"}
                type="button"
                role="radio"
                aria-checked={scenario === value}
                className={scenario === value ? "chip on" : "chip"}
                onClick={() => setScenario(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="hint" aria-live="polite">
            {scenarioHelp}
          </p>
        </fieldset>

        <div className="actions">
          <button type="submit" className="primary" disabled={loading}>
            {loading ? "Checking both suppliers…" : "Search best rate"}
          </button>
          {loading && (
            <button type="button" className="ghost" onClick={cancel}>
              Cancel search
            </button>
          )}
        </div>
      </form>

      {loading && (
        <section className="panel status" aria-live="polite">
          <p className="status-title">Workflow running</p>
          <ul>
            <li>
              <span className="dot" /> Supplier A — checking rates
            </li>
            <li>
              <span className="dot" /> Supplier B — checking rates
            </li>
          </ul>
          <p className="hint">5 second budget each, automatic retries.</p>
        </section>
      )}

      {error && (
        <section className="panel error" role="alert">
          {error}
        </section>
      )}

      {result && (
        <section className="panel result" aria-live="polite">
          <p className="result-meta">
            Best rate in {result.city} · {prettyDate(result.checkIn)} to{" "}
            {prettyDate(result.checkOut)} · {resultNights}{" "}
            {resultNights === 1 ? "night" : "nights"}
          </p>
          <div className="winner-row">
            <h2>{result.best.name}</h2>
            <span className="badge">Cheapest</span>
          </div>
          <p className="price">
            {inr(result.best.price)}
            <span>
              {" "}
              per night, via Supplier {result.best.supplier}
              {saving > 0 && `. Saves ${inr(saving)} a night vs the other supplier.`}
            </span>
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Supplier</th>
                  <th scope="col">Status</th>
                  <th scope="col">Cheapest hotel</th>
                  <th scope="col" className="num">
                    Price
                  </th>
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
                    <td className="num">{r.cheapest ? inr(r.cheapest.price) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <footer>
        Built by Rinku Diwakar. React and TypeScript in front, Node and Temporal
        behind it.
      </footer>
    </main>
  );
}
