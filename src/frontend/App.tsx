import { useEffect, useRef, useState } from "react";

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
function fullDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
// Calendar helpers. Months are handled as a plain year/month pair so
// timezones never shift a date into the previous day.
function monthCells(year: number, month: number) {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array(first.getDay()).fill(null);
  for (let d = 1; d <= days; d++) cells.push(toISODate(new Date(year, month, d)));
  return cells;
}
function monthName(year: number, month: number) {
  return new Date(year, month, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
}

export default function App() {
  const today = toISODate(new Date());
  const [city, setCity] = useState("Goa");
  const [checkIn, setCheckIn] = useState(addDays(today, 1));
  const [checkOut, setCheckOut] = useState(addDays(today, 3));
  const [scenario, setScenario] = useState("");
  // Date picker: draft range is only committed on Done or a preset,
  // so closing the calendar never leaves a half-picked stay behind.
  const [calOpen, setCalOpen] = useState(false);
  const [draftIn, setDraftIn] = useState<string | null>(null);
  const [draftOut, setDraftOut] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const now = new Date();
  const [view, setView] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const calRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  const requestId = useRef("");
  // Set when the user cancels, so a late response does not overwrite
  // the "Search cancelled" message.
  const cancelled = useRef(false);

  const nights = nightsBetween(checkIn, checkOut);
  const scenarioHelp = SCENARIOS.find(([v]) => v === scenario)?.[2];

  function openCalendar() {
    setDraftIn(checkIn);
    setDraftOut(checkOut);
    setHover(null);
    const d = new Date(`${checkIn}T00:00:00`);
    setView({ y: d.getFullYear(), m: d.getMonth() });
    setCalOpen(true);
  }
  function closeCalendar() {
    setCalOpen(false);
    setHover(null);
  }
  // First click starts a range, second click finishes it. Clicking on or
  // before the start simply restarts, which is what hotel sites do.
  function pickDay(iso: string) {
    if (!draftIn || draftOut || iso <= draftIn) {
      setDraftIn(iso);
      setDraftOut(null);
    } else {
      setDraftOut(iso);
    }
    setHover(null);
  }
  function applyRange(a: string, b: string) {
    setCheckIn(a);
    setCheckOut(b);
    closeCalendar();
  }
  function doneCalendar() {
    if (draftIn && draftOut) applyRange(draftIn, draftOut);
  }
  const presets: [string, string, string][] = (() => {
    const dow = new Date(`${today}T00:00:00`).getDay();
    const toFriday = (5 - dow + 7) % 7;
    const friday = addDays(today, toFriday === 0 && dow !== 5 ? 7 : toFriday);
    return [
      ["Tonight · 1 night", today, addDays(today, 1)],
      ["Tomorrow · 2 nights", addDays(today, 1), addDays(today, 3)],
      ["This weekend", friday, addDays(friday, 2)],
      ["Next week · 3 nights", addDays(today, 7), addDays(today, 10)],
    ];
  })();

  useEffect(() => {
    if (!calOpen) return;
    function onDown(e: MouseEvent) {
      if (calRef.current && !calRef.current.contains(e.target as Node))
        closeCalendar();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeCalendar();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [calOpen]);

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

        <div className="date-wrap" ref={calRef}>
          <div className="dates">
            <button
              type="button"
              className="date-seg"
              aria-haspopup="dialog"
              aria-expanded={calOpen}
              onClick={openCalendar}
            >
              <span className="date-label">Check-in</span>
              <span className="date-value">{prettyDate(checkIn)}</span>
              <span className="hint">{checkIn.slice(0, 4)}</span>
            </button>
            <div className="nights" aria-live="polite">
              {nights > 0 ? `${nights} ${nights === 1 ? "night" : "nights"}` : "—"}
            </div>
            <button
              type="button"
              className="date-seg"
              aria-haspopup="dialog"
              aria-expanded={calOpen}
              onClick={openCalendar}
            >
              <span className="date-label">Check-out</span>
              <span className="date-value">{prettyDate(checkOut)}</span>
              <span className="hint">{checkOut.slice(0, 4)}</span>
            </button>
          </div>

          {calOpen && (
            <div className="calendar" role="dialog" aria-label="Choose your dates">
              <div className="cal-head">
                <div>
                  <p className="cal-title">
                    {!draftIn
                      ? "Select check-in"
                      : !draftOut
                        ? "Select check-out"
                        : `${prettyDate(draftIn)} to ${prettyDate(draftOut)}`}
                  </p>
                  <p className="hint" aria-live="polite">
                    {draftIn && draftOut
                      ? `${nightsBetween(draftIn, draftOut)} ${nightsBetween(draftIn, draftOut) === 1 ? "night" : "nights"} selected`
                      : draftIn
                        ? "Now pick your check-out day"
                        : "Pick the day you arrive"}
                  </p>
                </div>
                <div className="cal-nav">
                  <button
                    type="button"
                    aria-label="Previous month"
                    disabled={view.y === now.getFullYear() && view.m === now.getMonth()}
                    onClick={() =>
                      setView(view.m === 0 ? { y: view.y - 1, m: 11 } : { y: view.y, m: view.m - 1 })
                    }
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() =>
                      setView(view.m === 11 ? { y: view.y + 1, m: 0 } : { y: view.y, m: view.m + 1 })
                    }
                  >
                    ›
                  </button>
                </div>
              </div>

              <div className="chips cal-presets" role="group" aria-label="Quick dates">
                {presets.map(([label, a, b]) => (
                  <button
                    key={label}
                    type="button"
                    className="chip"
                    onClick={() => applyRange(a, b)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="cal-months">
                {[0, 1].map((offset) => {
                  const y = view.m + offset > 11 ? view.y + 1 : view.y;
                  const m = (view.m + offset) % 12;
                  const rangeEnd =
                    draftOut ?? (draftIn && hover && hover > draftIn ? hover : null);
                  return (
                    <div className="cal-month" key={offset}>
                      <p className="cal-month-name">{monthName(y, m)}</p>
                      <div className="cal-week" aria-hidden="true">
                        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                          <span key={d}>{d}</span>
                        ))}
                      </div>
                      <div className="cal-grid">
                        {monthCells(y, m).map((iso, i) =>
                          iso === null ? (
                            <span key={`blank-${i}`} />
                          ) : (
                            <button
                              key={iso}
                              type="button"
                              disabled={iso < today}
                              aria-label={fullDate(iso)}
                              aria-pressed={iso === draftIn || iso === draftOut}
                              className={[
                                "cal-day",
                                iso === today ? "today" : "",
                                draftIn && rangeEnd && iso > draftIn && iso < rangeEnd
                                  ? "in-range"
                                  : "",
                                iso === draftIn ? "range-start" : "",
                                iso === draftOut ? "range-end" : "",
                              ]
                                .filter(Boolean)
                                .join(" ")}
                              onClick={() => pickDay(iso)}
                              onMouseEnter={() => setHover(iso)}
                              onFocus={() => setHover(iso)}
                            >
                              {Number(iso.slice(8))}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="cal-foot">
                <button
                  type="button"
                  className="ghost cal-clear"
                  onClick={() => {
                    setDraftIn(null);
                    setDraftOut(null);
                  }}
                >
                  Clear
                </button>
                <button
                  type="button"
                  className="primary cal-done"
                  disabled={!draftIn || !draftOut}
                  onClick={doneCalendar}
                >
                  Done
                </button>
              </div>
            </div>
          )}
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
