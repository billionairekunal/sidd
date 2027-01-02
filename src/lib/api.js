const TOKEN_KEY = "transport_erp_token";
const USER_KEY = "transport_erp_user";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  const raw = localStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

// I changed my own login: new token, and the menu shows the new login ID at once (AuthContext listens).
const keepMine = ({ token, loginId }) => {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify({ ...getStoredUser(), employeeId: loginId }));
  window.dispatchEvent(new StorageEvent("storage", { key: USER_KEY }));
};

export function setSession(token, user) {
  cache.clear();
  dropSaved();
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  cache.clear();
  dropSaved();
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

// Recent GET answers, so opening a page again shows at once. Any change (POST / PATCH / DELETE),
// login or logout clears it; answers expire after 15 s so other people's changes show soon.
const cache = new Map(); // path → { at, promise }
const FRESH_MS = 15000;

function request(path, opts = {}) {
  if ((opts.method || "GET") !== "GET") {
    cache.clear();
    return send(path, opts);
  }
  lastPath = path;
  const hit = cache.get(path);
  if (!hit || Date.now() - hit.at > FRESH_MS) {
    const promise = opts.auth === false ? send(path, opts) : batched(path);
    cache.set(path, { at: Date.now(), promise });
    promise.catch(() => cache.delete(path));
    return promise.then((d) => (d == null ? d : structuredClone(d)));
  }
  // A copy each time, so one screen changing its data can't change another's.
  return hit.promise.then((d) => (d == null ? d : structuredClone(d)));
}

// One trip for many: GETs asked for at the same moment (a screen opening asks 3–12 things) go to the
// server as ONE request (/api/batch runs them side by side there). Each trip
// costs ~0.1–0.5 s on a phone; one trip instead of many is the biggest speed-up. Anything the batch
// can't do (old server, a path it doesn't know) quietly goes on its own.
let queue = [];
function batched(path) {
  return new Promise((resolve, reject) => {
    queue.push({ path, resolve, reject });
    if (queue.length === 1) setTimeout(flush, 5);
  });
}
const alone = (x) => send(x.path).then(x.resolve, x.reject);
async function flush() {
  const q = queue;
  queue = [];
  if (q.length === 1) return alone(q[0]);
  let out;
  try {
    out = await send("/batch", { method: "POST", body: { paths: q.map((x) => x.path) } });
  } catch {
    return q.forEach(alone);
  }
  if (!out) return; // logged out (401): send() already went to the login page
  q.forEach((x, i) => {
    const r = out[i];
    if (!r || r.skip) return alone(x);
    if (r.s === 401) {
      clearSession();
      window.location.href = "/login";
      return;
    }
    if (r.s < 400) x.resolve(r.b);
    else x.reject(new Error(r.b?.error || `Request failed with status ${r.s}`));
  });
}

// Instant screens (stale-while-revalidate, like WhatsApp opening with your chats): swr() shows the
// answer this phone saved last time at once, then the fresh answer replaces it. Saved per login in
// localStorage, wiped on login / logout. Usage: swr(() => api.lrs.summary(), setSummary).
const SAVED = "c:";
let lastPath = null; // the GET path request() was last asked for (read right after the call)
const savedKey = (path) => `${SAVED}${getStoredUser()?.id ?? "x"}:${path}`;
function dropSaved() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(SAVED)) localStorage.removeItem(k);
  } catch {}
}
function peek(path) {
  try {
    const v = localStorage.getItem(savedKey(path));
    return v ? JSON.parse(v) : undefined;
  } catch {
    return undefined;
  }
}
function keep(path, data) {
  try {
    const v = JSON.stringify(data);
    if (v.length < 300_000) localStorage.setItem(savedKey(path), v); // ponytail: big answers aren't saved
  } catch {
    dropSaved(); // storage full: start again
  }
}
export function swr(call, set) {
  lastPath = null;
  const promise = call();
  const path = lastPath;
  const old = path && peek(path);
  if (old !== undefined && old !== null) set(old);
  return promise.then((d) => {
    if (path && d != null) keep(path, d);
    set(d);
    return d;
  });
}
// Fetch now and save, so the screen that needs it later opens instantly.
export const warm = (call) => swr(call, () => {}).catch(() => {});

async function send(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const baseUrl = "/api"; // API now lives in the same Next.js app
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  }).catch((e) => {
    // Stays a TypeError: some driver screens tell "no network" from other errors by it.
    throw e instanceof TypeError ? new TypeError("No internet. Check the connection and try again.") : e;
  });

  if (res.status === 401 && auth) {
    clearSession();
    window.location.href = "/login";
    return null;
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    throw Object.assign(new Error(data?.error || `Request failed with status ${res.status}`), { data });
  }
  return data;
}

export const api = {
  aiKey: {
    get: () => request("/settings/openai"),
    save: (key) => request("/settings/openai", { method: "PUT", body: { key } }),
    use: (ai) => request("/settings/openai", { method: "PUT", body: { ai } }),
    remove: () => request("/settings/openai", { method: "DELETE" }),
  },
  lrMail: {
    get: () => send("/settings/lr-mail"),
    save: (body) => request("/settings/lr-mail", { method: "PUT", body }),
    removePass: () => request("/settings/lr-mail", { method: "DELETE" }),
    test: () => request("/settings/lr-mail", { method: "POST" }),
    log: (id) => send(`/lrs/${id}/emails`),
    again: (id) => request(`/lrs/${id}/emails`, { method: "POST" }),
  },
  bookings: {
    list: () => request("/bookings"),
    open: () => request("/bookings/open"),
    create: (items) => request("/bookings", { method: "POST", body: { items } }),
    change: (id, body) => request(`/bookings/${id}`, { method: "PUT", body }),
    left: (id) => request(`/bookings/${id}`, { method: "POST", body: { action: "left" } }),
    mailAgain: (id) => request(`/bookings/${id}`, { method: "POST", body: { action: "mail" } }),
    cancel: (id) => request(`/bookings/${id}`, { method: "DELETE" }),
  },
  login: (employeeId, password) =>
    request("/auth/login", { method: "POST", body: { employeeId, password }, auth: false }),

  vehicles: {
    list: (all) => request(all ? "/vehicles?all=1" : "/vehicles"),
    create: (payload) => request("/vehicles", { method: "POST", body: payload }),
    update: (id, payload) => request(`/vehicles/${id}`, { method: "PATCH", body: payload }),
    remove: (id) => request(`/vehicles/${id}`, { method: "DELETE" }),
    renewals: (id) => request(`/vehicles/${id}/renewals`),
    renew: (id, payload) => request(`/vehicles/${id}/renewals`, { method: "POST", body: payload }),
  },

  expenses: {
    list: (range) => request(`/expenses?${new URLSearchParams(range)}`),
    bulk: (ids, category) => request("/expenses/bulk", { method: "POST", body: { ids, category } }),
    create: (payload) => request("/expenses", { method: "POST", body: payload }),
    update: (id, payload) => request(`/expenses/${id}`, { method: "PATCH", body: payload }),
    remove: (id) => request(`/expenses/${id}`, { method: "DELETE" }),
    photo: (id) => request(`/expenses/${id}/photo`),
    scan: (image, mimeType) => request("/expenses/scan", { method: "POST", body: { image, mimeType } }),
    suggest: () => request("/expenses/suggest"),
    voice: (payload) => request("/expenses/voice", { method: "POST", body: payload }),
  },

  clients: {
    list: () => request("/clients"),
    create: (payload) => request("/clients", { method: "POST", body: payload }),
    update: (id, payload) => request(`/clients/${id}`, { method: "PATCH", body: payload }),
    remove: (id) => request(`/clients/${id}`, { method: "DELETE" }),
  },

  logins: {
    list: () => request("/logins"),
    history: (id) => send(`/logins/${id}`),
    // Changing your own password gives a new token, so this phone stays logged in.
    change: (id, body) => request(`/logins/${id}`, { method: "PUT", body }).then((r) => (r?.token && keepMine(r), r)),
    see: (id) => send(`/logins/${id}`, { method: "POST" }),
  },
  employees: {
    list: () => request("/employees"),
    create: (payload) => request("/employees", { method: "POST", body: payload }),
    update: (id, payload) => request(`/employees/${id}`, { method: "PATCH", body: payload }),
    photo: (id) => request(`/employees/${id}/photo`),
    setPhoto: (id, payload) => request(`/employees/${id}/photo`, { method: "POST", body: payload }),
    docs: (id) => request(`/employees/${id}/docs`),
    addDoc: (id, payload) => request(`/employees/${id}/docs`, { method: "POST", body: payload }),
    removeDoc: (id, docId) => request(`/employees/${id}/docs/${docId}`, { method: "DELETE" }),
    setLogin: (id, payload) => request(`/employees/${id}/login`, { method: "POST", body: payload }),
  },
  payroll: {
    month: (month) => request(`/payroll/month?${new URLSearchParams({ month })}`),
    saveInputs: (payload) => request("/payroll/month", { method: "PATCH", body: payload }),
    pay: (payload) => request("/payroll/pay", { method: "POST", body: payload }),
    lineTrips: (month) => request(`/payroll/line-trips?${new URLSearchParams({ month })}`),
    saveSheet: (payload) => request("/payroll/line-trips", { method: "POST", body: payload }),
    people: () => request("/payroll/people"),
    createPerson: (payload) => request("/payroll/people", { method: "POST", body: payload }),
    updatePerson: (id, payload) => request(`/payroll/people/${id}`, { method: "PATCH", body: payload }),
    removePerson: (id) => request(`/payroll/people/${id}`, { method: "DELETE" }),
    norms: () => request("/payroll/norms"),
    createNorm: (payload) => request("/payroll/norms", { method: "POST", body: payload }),
    updateNorm: (id, payload) => request(`/payroll/norms/${id}`, { method: "PATCH", body: payload }),
    removeNorm: (id) => request(`/payroll/norms/${id}`, { method: "DELETE" }),
  },
  billing: {
    period: (client, month, half) => request(`/billing/period?${new URLSearchParams({ client, month, half })}`),
    generate: (payload) => request("/billing/generate", { method: "POST", body: payload }),
    // fields: route_id, pod_pending
    updateTrip: (lrId, fields) => request("/billing/lr-route", { method: "POST", body: { lrId, ...fields } }),
    createGroup: (payload) => request("/billing/groups", { method: "POST", body: payload }),
    updateGroup: (id, payload) => request(`/billing/groups/${id}`, { method: "PATCH", body: payload }),
    removeGroup: (id) => request(`/billing/groups/${id}`, { method: "DELETE" }),
    updateBill: (id, payload) => request(`/billing/bills/${id}`, { method: "PATCH", body: payload }),
    removeBill: (id) => request(`/billing/bills/${id}`, { method: "DELETE" }),
    rates: (client) => request(`/billing/rates?${new URLSearchParams({ client })}`),
    createRate: (payload) => request("/billing/rates", { method: "POST", body: payload }),
    updateRate: (id, payload) => request(`/billing/rates/${id}`, { method: "PATCH", body: payload }),
    removeRate: (id) => request(`/billing/rates/${id}`, { method: "DELETE" }),
    updateClient: (payload) => request("/billing/client", { method: "PATCH", body: payload }),
  },
  // Coil trucks: screen / unloaded = the truck's login; desk, save, remove, change = Office
  coil: {
    screen: (vehicleId) => request(`/coil${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
    unloaded: (id) => request(`/coil/${id}/unloaded`, { method: "POST" }),
    change: (id, payload) => request(`/coil/${id}`, { method: "PUT", body: payload }),
    desk: (month) => request(`/coil/desk?month=${month}`),
    save: (month, payload) => request(`/coil/desk?month=${month}`, { method: "POST", body: payload }),
    remove: (month, what, id) => request(`/coil/desk?month=${month}&what=${what}&id=${id}`, { method: "DELETE" }),
  },
  revenue: {
    list: () => request("/revenue"),
    trips: (month) => request(`/revenue/trips?month=${month}`),
    read: (files) => request("/revenue/read", { method: "POST", body: { files } }),
    create: (payload) => request("/revenue", { method: "POST", body: payload }),
    files: (id) => request(`/revenue/${id}/files`),
    remove: (id) => request(`/revenue/${id}`, { method: "DELETE" }),
  },
  transporters: {
    list: () => request("/transporters"),
    create: (payload) => request("/transporters", { method: "POST", body: payload }),
    update: (id, payload) => request(`/transporters/${id}`, { method: "PATCH", body: payload }),
    addVehicle: (id, payload) => request(`/transporters/${id}/vehicles`, { method: "POST", body: payload }),
    removeVehicle: (id, vid) => request(`/transporters/${id}/vehicles/${vid}`, { method: "DELETE" }),
    addRate: (id, payload) => request(`/transporters/${id}/rates`, { method: "POST", body: payload }),
    updateRate: (id, rid, payload) => request(`/transporters/${id}/rates/${rid}`, { method: "PATCH", body: payload }),
    removeRate: (id, rid) => request(`/transporters/${id}/rates/${rid}`, { method: "DELETE" }),
    setLogin: (id, payload) => request(`/transporters/${id}/login`, { method: "POST", body: payload }),
    summary: (month) => request(`/transporters/summary?${new URLSearchParams({ month })}`),
    // Shared Line rate list: { rates, routes } (routes = every client rate-card route).
    line: () => request("/transporters/line"),
    addLineRate: (payload) => request("/transporters/line/rates", { method: "POST", body: payload }),
    updateLineRate: (rid, payload) => request(`/transporters/line/rates/${rid}`, { method: "PATCH", body: payload }),
    removeLineRate: (rid) => request(`/transporters/line/rates/${rid}`, { method: "DELETE" }),
  },
  maintenance: {
    overview: () => request("/maintenance"),
    parts: () => request("/maintenance/parts"),
    upsertPart: (payload) => request("/maintenance", { method: "POST", body: payload }),
    removePart: (id) => request(`/maintenance/${id}`, { method: "DELETE" }),
    removeKm: (id) => request(`/maintenance/km/${id}`, { method: "DELETE" }),
    vehicleDetail: (id) => request(`/maintenance/${id}/detail`),
    submitKm: (payload) => request("/maintenance/submit-km", { method: "POST", body: payload }),
    submitMaintenance: (payload) => request("/maintenance/submit-maintenance", { method: "POST", body: payload }),
    submitFuel: (payload) => request("/maintenance/submit-fuel", { method: "POST", body: payload }),
  },
  driver: {
    me: () => request("/driver"),
    trips: (month) => request(`/driver/trips?month=${month}`),
    logs: () => request("/driver/logs"),
    kmHistory: () => request("/driver/km-history"),
    photo: (kind, id) => request(`/driver/photo?kind=${kind}&id=${id}`),
    salary: (month) => request(`/driver/salary?month=${month}`),
    scan: (kind, image, mimeType) => request("/scan-driver", { method: "POST", body: { kind, image, mimeType } }),
    submitKm: (payload) => request("/driver/submit-km", { method: "POST", body: payload }),
    submitFuel: (payload) => request("/driver/submit-fuel", { method: "POST", body: payload }),
    submitMaintenance: (payload) => request("/driver/submit-maintenance", { method: "POST", body: payload }),
    diesel: () => request("/driver/diesel"),
    claims: () => request("/driver/claims"),
    submitClaim: (payload) => request("/driver/claims", { method: "POST", body: payload }),
    claimVideo: (id, payload) => request(`/driver/claims/${id}/video`, { method: "POST", body: payload }),
    cancelClaim: (id) => request(`/driver/claims/${id}`, { method: "DELETE" }),
  },
  attendance: {
    mine: (month) => request(`/attendance/me?month=${month}`),
    check: (payload) => request("/attendance/me", { method: "POST", body: payload }),
    list: (month) => request(`/attendance?month=${month}`),
    mark: (payload) => request("/attendance", { method: "POST", body: payload }),
    photo: (which, id) => request(`/attendance/photo?which=${which}&id=${id}`),
    saveFace: (payload) => request("/attendance/face", { method: "POST", body: payload }),
    removeFace: (id) => request(`/attendance/face?payee_id=${id}`, { method: "DELETE" }),
    saveRules: (payload) => request("/attendance/rules", { method: "POST", body: payload }),
  },
  diesel: {
    list: () => request("/diesel"),
    cng: (month) => request(`/diesel/cng?month=${month}`),
    act: (payload) => request("/diesel", { method: "POST", body: payload }),
    receipt: (payload) => request("/diesel/receipt", { method: "POST", body: payload }),
    photo: (id) => request(`/diesel/receipt?id=${id}`),
  },
  inTransit: () => request("/in-transit"),
  gps: () => request("/gps"),
  track: (code) => send(`/track/${encodeURIComponent(code)}`, { auth: false }), // the client's tracking page, no login
  arrivals: () => request("/gps/arrivals"),
  trips: () => request("/gps/trips"),
  trip: (lrId) => request(`/gps/trips/${lrId}`),
  truckAlerts: () => request("/gps/alerts"),
  saveTruckAlerts: (s) => request("/gps/alerts", { method: "PUT", body: s }),
  notReached: (lrId, at) => request("/gps/arrivals", { method: "POST", body: { lrId, at } }),
  savePlace: (p) => request("/gps/places", { method: "PUT", body: p }),
  push: {
    info: () => send("/push"),
    subscribe: (payload) => request("/push", { method: "POST", body: payload }),
    unsubscribe: (endpoint) => request("/push", { method: "DELETE", body: { endpoint } }),
    // Who gets a phone alert when a driver asks to be paid.
    alerts: () => send("/push/alerts"),
    setAlerts: (ids) => request("/push/alerts", { method: "POST", body: { ids } }),
  },
  // "Send to my phone": get skips the 15 s memory, the computer checks it every 2 s.
  proof: {
    ask: (payload) => request("/proof", { method: "POST", body: payload }),
    get: (id) => send(`/proof/${encodeURIComponent(id)}`),
    answer: (id, photo) => request(`/proof/${encodeURIComponent(id)}`, { method: "POST", body: { photo } }),
  },
  claims: {
    list: () => request("/claims"),
    photos: (id) => request(`/claims/${id}/photo`),
    video: (id) => request(`/claims/${id}/video`),
    decide: (id, payload) => request(`/claims/${id}`, { method: "PATCH", body: payload }),
    pay: (payload) => request("/claims/pay", { method: "POST", body: payload }),
  },
  lrs: {
    list: (params = {}) => {
      const qs = new URLSearchParams(
        Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "" && v != null))
      ).toString();
      return request(`/lrs${qs ? `?${qs}` : ""}`);
    },
    places: (filters) => request(`/lrs/places?${new URLSearchParams(filters)}`), // History: the final locations + how many LRs
    get: (id) => request(`/lrs/${id}`),
    share: (id) => send(`/lrs/${id}/share`),
    startShare: (id) => send(`/lrs/${id}/share`, { method: "POST" }),
    stopShare: (id) => send(`/lrs/${id}/share`, { method: "DELETE" }),
    create: (payload) => request("/lrs", { method: "POST", body: payload }),
    update: (id, payload) => request(`/lrs/${id}`, { method: "PATCH", body: payload }),
    change: (id, payload) => request(`/lrs/${id}/change`, { method: "POST", body: payload }),
    others: () => request("/lrs/others"), // "Other" LR: outside truck companies + trucks used before
    extras: () => request("/lrs/extras"), // New LR: packing / seal boxes on or off (Settings)
    saveExtras: (v) => request("/lrs/extras", { method: "PUT", body: v }),
    crew: () => request("/lrs/crew"), // trucks with their driver, all drivers, names typed before
    // on = the real delivery day (YYYY-MM-DD) when it isn't today; bills use it as the unloading date
    setStatus: (id, status, note, on) =>
      request(`/lrs/${id}/status`, { method: "PATCH", body: { status, note, on } }),
    om: () => request("/om"), // Om Logistic login: everything its New LR needs
    photos: (id) => request(`/lrs/${id}/photos`), // the scanned photos, only when someone opens them
    summary: () => request("/lrs/stats/summary"),
    routes: (consignor) => request(`/lrs/routes?${new URLSearchParams({ consignor })}`),
    deliveryPending: () => request("/lrs/delivery/pending"),
    deliveryLog: (params = {}) => {
      const qs = new URLSearchParams(
        Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "" && v != null))
      ).toString();
      return request(`/lrs/delivery/log${qs ? `?${qs}` : ""}`);
    },
    updateItems: (id, items) => request(`/lrs/${id}/items`, { method: "PATCH", body: { items } }),
    reconciliationSummary: () => request("/lrs/reconciliation/summary"),
    scan: (payload) => request("/lrs/scan", { method: "POST", body: payload }),
    // History → Download: every LR the filters show, as one file (a Blob). kind = "pdf" or "excel". Not cached.
    download: async (kind, params) => {
      const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "" && v != null)));
      const r = await fetch(`/api/lrs/${kind}?${qs}`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || "Couldn't make the file. Please try again.");
      return r.blob();
    },
  },
};
