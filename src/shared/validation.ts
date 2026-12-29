export interface SearchRequest {
  city: string;
  checkIn: string;
  checkOut: string;
  scenario?: string;
  requestId?: string;
}

const SCENARIOS = new Set(["", "a-fails", "b-slow", "flaky-a", "a-empty", "both-empty", "both-fail"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// One place for request checks so the API, the demo function and the
// frontend all reject the same bad input the same way.
export function validateSearch(body: unknown): { ok: true; value: SearchRequest } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const city = typeof b.city === "string" ? b.city.trim() : "";
  if (!city) return { ok: false, error: "City is required" };
  if (city.length > 60) return { ok: false, error: "City name is too long" };

  const checkIn = typeof b.checkIn === "string" ? b.checkIn : "";
  const checkOut = typeof b.checkOut === "string" ? b.checkOut : "";
  if (!DATE_RE.test(checkIn) || !DATE_RE.test(checkOut) ||
      Number.isNaN(Date.parse(checkIn)) || Number.isNaN(Date.parse(checkOut))) {
    return { ok: false, error: "Check-in and check-out must be valid dates (YYYY-MM-DD)" };
  }
  if (checkOut <= checkIn) return { ok: false, error: "Check-out must be after check-in" };

  const scenario = typeof b.scenario === "string" ? b.scenario : "";
  if (!SCENARIOS.has(scenario)) return { ok: false, error: "Unknown scenario" };

  // requestId becomes part of the workflow id, so keep it to safe characters.
  const requestId = typeof b.requestId === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(b.requestId)
    ? b.requestId
    : undefined;

  return { ok: true, value: { city, checkIn, checkOut, scenario: scenario || undefined, requestId } };
}
