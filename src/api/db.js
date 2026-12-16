// Local, browser-only data layer (localStorage). No server or account needed.
// Exposes: db.entities.<Name>.{filter,list,get,create,bulkCreate,update,bulkUpdate,delete,deleteMany},
//          db.auth.{me,getCurrentUser,register,login,logout,resetPassword}, db.files.upload

import {
  cachedSupabaseUser, clearSupabaseSession, reminderSettingsUpsert,
  requestPasswordReset, supabaseAuth, supabaseConfigured, supabaseData,
  supabaseSession, supabaseSharedDataEnabled,
} from "@/api/supabase";

const PREFIX = "famnest:";

const DEFAULTS = {
  Bill: { amount: 0, frequency: "monthly", status: "upcoming" },
  Budget: { budgeted_amount: 0, period: "monthly" },
  Document: { type: "other" },
  Expense: { amount: 0, recurring: false },
  Family: { currency: "RWF", is_demo: false },
  FamilyEvent: { type: "other" },
  FamilyMember: { role: "member", can_view_finance: false },
  FamilyRequest: { estimated_cost: 0, status: "pending" },
  FinancialGoal: { target_amount: 0, current_amount: 0, priority: "medium" },
  Income: { amount: 0, frequency: "one_time" },
  Notification: { type: "event", read: false },
  Requirement: { estimated_cost: 0, priority: "medium", recurring: false, status: "open" },
  SavingsContribution: { amount: 0 },
  SavingsGoal: { target_amount: 0, current_amount: 0, category: "custom" },
  ShoppingItem: { estimated_price: 0, actual_price: 0, category: "groceries", purchased: false },
  Task: { priority: "medium", status: "todo", recurring: false },
};

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function makeError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    throw makeError("Browser storage is full. Delete some data or documents and try again.", 507);
  }
}

function newId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return "id-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/* ---------------------------------- auth ---------------------------------- */

async function hashPassword(password) {
  if (window.crypto?.subtle) {
    const bytes = new TextEncoder().encode("famnest|" + password);
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Fallback for non-secure contexts (plain http on a LAN address)
  let h = 5381;
  const s = "famnest|" + password;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return "weak-" + (h >>> 0).toString(16);
}

const publicUser = (u) => (u ? { id: u.id, email: u.email, full_name: u.full_name, role: u.role, created_date: u.created_date } : null);
const users = () => read("users", []);
const normEmail = (e) => String(e || "").trim().toLowerCase();

function currentUserSync() {
  if (supabaseConfigured) return cachedSupabaseUser();
  const session = read("session", null);
  if (!session) return null;
  return publicUser(users().find((u) => u.id === session.userId));
}

const auth = {
  getCurrentUser: currentUserSync,

  async me() {
    if (supabaseConfigured) {
      const session = await supabaseSession();
      if (!session?.user) throw makeError("Not signed in", 401);
      const user = cachedSupabaseUser();
      try { await reminderSettingsUpsert(user); } catch (err) { console.warn("Bill email reminders are not configured yet", err); }
      return user;
    }
    const u = currentUserSync();
    if (!u) throw makeError("Not signed in", 401);
    return u;
  },

  async register({ email, password, full_name }) {
    const e = normEmail(email);
    if (!e || !password) throw makeError("Email and password are required", 400);
    if (password.length < 6) throw makeError("Password must be at least 6 characters", 400);
    if (supabaseConfigured) {
      const { user, session } = await supabaseAuth("signup", { email: e, password, data: { full_name: (full_name || "").trim() } });
      if (!session) return { ...user, requiresEmailConfirmation: true };
      try { await reminderSettingsUpsert(user); } catch (err) { console.warn("Bill email reminders are not configured yet", err); }
      return user;
    }
    const list = users();
    if (list.some((u) => u.email === e)) throw makeError("An account with this email already exists", 409);
    const user = {
      id: newId(),
      email: e,
      full_name: (full_name || "").trim() || e.split("@")[0],
      role: list.length === 0 ? "admin" : "user",
      password_hash: await hashPassword(password),
      created_date: new Date().toISOString(),
    };
    write("users", [...list, user]);
    write("session", { userId: user.id });
    return publicUser(user);
  },

  async login(email, password) {
    if (supabaseConfigured) {
      const { user } = await supabaseAuth("token?grant_type=password", { email: normEmail(email), password });
      try { await reminderSettingsUpsert(user); } catch (err) { console.warn("Bill email reminders are not configured yet", err); }
      return user;
    }
    const user = users().find((u) => u.email === normEmail(email));
    if (!user || user.password_hash !== (await hashPassword(password))) {
      throw makeError("Invalid email or password", 401);
    }
    write("session", { userId: user.id });
    return publicUser(user);
  },

  async loginWithGoogle({ email, full_name, picture, credential }) {
    if (supabaseConfigured) {
      if (!credential) throw makeError("Google credential is missing", 400);
      const { user } = await supabaseAuth("token?grant_type=id_token", { provider: "google", id_token: credential });
      try { await reminderSettingsUpsert(user); } catch (err) { console.warn("Bill email reminders are not configured yet", err); }
      return user;
    }
    const e = normEmail(email);
    if (!e) throw makeError("Google did not provide an email address", 400);
    const list = users();
    let user = list.find((u) => u.email === e);
    if (!user) {
      user = {
        id: newId(),
        email: e,
        full_name: (full_name || "").trim() || e.split("@")[0],
        picture: picture || null,
        provider: "google",
        role: list.length === 0 ? "admin" : "user",
        created_date: new Date().toISOString(),
      };
      write("users", [...list, user]);
    }
    write("session", { userId: user.id });
    return publicUser(user);
  },

  async logout() {
    if (supabaseConfigured) {
      const session = await supabaseSession();
      if (session?.access_token) {
        const url = import.meta.env.VITE_SUPABASE_URL.replace(/\/$/, "");
        await fetch(`${url}/auth/v1/logout`, { method: "POST", headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` } }).catch(() => {});
      }
      clearSupabaseSession();
      return;
    }
    try { window.localStorage.removeItem(PREFIX + "session"); } catch { /* ignore */ }
  },

  // No email service exists, so a reset is done directly on this device.
  async resetPassword({ email, newPassword }) {
    if (supabaseConfigured) {
      if (newPassword && newPassword.length < 6) throw makeError("Password must be at least 6 characters", 400);
      return requestPasswordReset(normEmail(email), newPassword);
    }
    if (!newPassword || newPassword.length < 6) throw makeError("Password must be at least 6 characters", 400);
    const list = users();
    const idx = list.findIndex((u) => u.email === normEmail(email));
    if (idx === -1) throw makeError("No account found with this email on this device", 404);
    list[idx] = { ...list[idx], password_hash: await hashPassword(newPassword) };
    write("users", list);
  },
};

/* -------------------------------- entities -------------------------------- */

function matches(record, query) {
  if (!query) return true;
  return Object.entries(query).every(([field, cond]) => {
    const v = record[field];
    if (cond && typeof cond === "object" && !Array.isArray(cond)) {
      return Object.entries(cond).every(([op, arg]) => {
        switch (op) {
          case "$ne": return v !== arg;
          case "$in": return Array.isArray(arg) && arg.includes(v);
          case "$nin": return Array.isArray(arg) && !arg.includes(v);
          case "$gt": return v > arg;
          case "$gte": return v >= arg;
          case "$lt": return v < arg;
          case "$lte": return v <= arg;
          default: return false;
        }
      });
    }
    return v === cond;
  });
}

function sortRecords(list, sort) {
  if (!sort) return list;
  const desc = sort.startsWith("-");
  const field = desc ? sort.slice(1) : sort;
  return [...list].sort((a, b) => {
    const x = a[field], y = b[field];
    if (x === y) return 0;
    if (x === undefined || x === null) return 1;
    if (y === undefined || y === null) return -1;
    return (x > y ? 1 : -1) * (desc ? -1 : 1);
  });
}

function makeEntity(name) {
  const key = "entity:" + name;
  const all = () => read(key, []);
  const remoteBills = name === "Bill" && supabaseConfigured;
  const remoteRecords = supabaseSharedDataEnabled && !["Family", "Bill"].includes(name);
  const billFromRemote = (row) => ({ ...row, created_date: row.created_at, updated_date: row.updated_at });
  const billToRemote = (row) => {
    const bill = { ...row };
    const { created_date, updated_date } = bill;
    delete bill.created_date;
    delete bill.updated_date;
    delete bill.created_by;
    delete bill.created_by_id;
    return { ...bill, ...(created_date ? { created_at: created_date } : {}), ...(updated_date ? { updated_at: updated_date } : {}) };
  };
  const billFilter = (query = {}) => {
    const params = new URLSearchParams({ select: "*" });
    const operators = { $ne: "neq", $in: "in", $gt: "gt", $gte: "gte", $lt: "lt", $lte: "lte" };
    Object.entries(query).forEach(([field, value]) => {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const [op, arg] = Object.entries(value)[0] || [];
        if (op && operators[op]) params.set(field, `${operators[op]}.${Array.isArray(arg) ? `(${arg.join(",")})` : arg}`);
      } else params.set(field, `eq.${value}`);
    });
    return params.toString();
  };

  const build = (data) => {
    const now = new Date().toISOString();
    const user = currentUserSync();
    return {
      ...(DEFAULTS[name] || {}),
      ...data,
      id: newId(),
      created_date: now,
      updated_date: now,
      created_by: user?.email || null,
      created_by_id: user?.id || null,
    };
  };
  const recordFromRemote = (record) => ({ ...record.data, id: record.id, family_id: record.family_id, created_by_id: record.created_by, created_date: record.created_at, updated_date: record.updated_at });
  const recordToRemote = (row) => {
    const user = currentUserSync();
    if (!user?.id) throw makeError("Sign in is required to save family data.", 401);
    const { family_id, id, created_by_id, created_by, created_date, updated_date, ...data } = row;
    return { id, family_id, entity_type: name, data: { ...data, id, family_id, created_by, created_by_id, created_date, updated_date }, created_by: user.id };
  };
  const getRemoteRecords = async (familyId) => {
    const params = new URLSearchParams({ select: "id,family_id,entity_type,data,created_by,created_at,updated_at", entity_type: `eq.${name}` });
    if (familyId) params.set("family_id", `eq.${familyId}`);
    return (await supabaseData("family_records", params.toString())).map(recordFromRemote);
  };

  return {
    async filter(query, sort, limit) {
      if (remoteRecords) {
        const familyId = query?.family_id;
        let rows = sortRecords((await getRemoteRecords(familyId)).filter((row) => matches(row, query)), sort);
        if (limit) rows = rows.slice(0, limit);
        return rows;
      }
      if (remoteBills) {
        const params = new URLSearchParams(billFilter(query));
        if (sort) params.set("order", `${sort.startsWith("-") ? sort.slice(1) : sort}.${sort.startsWith("-") ? "desc" : "asc"}`);
        if (limit) params.set("limit", String(limit));
        return (await supabaseData("bills", params.toString())).map(billFromRemote);
      }
      let rows = sortRecords(all().filter((r) => matches(r, query)), sort);
      if (limit) rows = rows.slice(0, limit);
      return rows;
    },
    async list(sort, limit) {
      if (remoteRecords) return this.filter({}, sort, limit);
      if (remoteBills) return this.filter({}, sort, limit);
      let rows = sortRecords(all(), sort);
      if (limit) rows = rows.slice(0, limit);
      return rows;
    },
    async get(id) {
      if (remoteRecords) {
        const rows = await supabaseData("family_records", `select=id,family_id,entity_type,data,created_by,created_at,updated_at&id=eq.${encodeURIComponent(id)}&entity_type=eq.${encodeURIComponent(name)}&limit=1`);
        if (!rows.length) throw makeError(`${name} not found`, 404);
        return recordFromRemote(rows[0]);
      }
      if (remoteBills) {
        const rows = await supabaseData("bills", `select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
        if (!rows.length) throw makeError(`${name} not found`, 404);
        return billFromRemote(rows[0]);
      }
      const row = all().find((r) => r.id === id);
      if (!row) throw makeError(`${name} not found`, 404);
      return row;
    },
    async create(data) {
      const row = build(data);
      if (remoteRecords) {
        const saved = await supabaseData("family_records", "", { method: "POST", body: recordToRemote(row) });
        return recordFromRemote(saved[0]);
      }
      if (remoteBills) {
        const user = currentUserSync();
        const rows = await supabaseData("bills", "", { method: "POST", body: { ...billToRemote(row), user_id: user.id, created_by: user.id } });
        return billFromRemote(rows[0]);
      }
      write(key, [...all(), row]);
      return row;
    },
    async bulkCreate(items) {
      const rows = (items || []).map(build);
      if (remoteRecords) {
        if (!rows.length) return [];
        const saved = await supabaseData("family_records", "", { method: "POST", body: rows.map(recordToRemote) });
        return saved.map(recordFromRemote);
      }
      if (remoteBills) {
        if (!rows.length) return [];
        const user = currentUserSync();
        const saved = await supabaseData("bills", "", { method: "POST", body: rows.map((row) => ({ ...billToRemote(row), user_id: user.id, created_by: user.id })) });
        return saved.map(billFromRemote);
      }
      write(key, [...all(), ...rows]);
      return rows;
    },
    async update(id, patch) {
      if (remoteRecords) {
        const current = await this.get(id);
        const merged = { ...current, ...patch, id, updated_date: new Date().toISOString() };
        const data = { ...merged };
        delete data.created_by_id;
        const rows = await supabaseData("family_records", `id=eq.${encodeURIComponent(id)}&entity_type=eq.${encodeURIComponent(name)}`, { method: "PATCH", body: { data } });
        if (!rows.length) throw makeError(`${name} not found`, 404);
        return recordFromRemote(rows[0]);
      }
      if (remoteBills) {
        const rows = await supabaseData("bills", `id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: { ...patch, updated_at: new Date().toISOString() } });
        if (!rows.length) throw makeError(`${name} not found`, 404);
        return billFromRemote(rows[0]);
      }
      const rows = all();
      const idx = rows.findIndex((r) => r.id === id);
      if (idx === -1) throw makeError(`${name} not found`, 404);
      rows[idx] = { ...rows[idx], ...patch, id, updated_date: new Date().toISOString() };
      write(key, rows);
      return rows[idx];
    },
    async bulkUpdate(items) {
      if (remoteRecords) return Promise.all((items || []).map(({ id, ...patch }) => this.update(id, patch)));
      if (remoteBills) return Promise.all((items || []).map(({ id, ...patch }) => this.update(id, patch)));
      const rows = all();
      const now = new Date().toISOString();
      const updated = [];
      for (const { id, ...patch } of items || []) {
        const idx = rows.findIndex((r) => r.id === id);
        if (idx === -1) continue;
        rows[idx] = { ...rows[idx], ...patch, id, updated_date: now };
        updated.push(rows[idx]);
      }
      write(key, rows);
      return updated;
    },
    async delete(id) {
      if (remoteRecords) {
        await supabaseData("family_records", `id=eq.${encodeURIComponent(id)}&entity_type=eq.${encodeURIComponent(name)}`, { method: "DELETE", prefer: "return=minimal" });
        return { success: true };
      }
      if (remoteBills) {
        await supabaseData("bills", `id=eq.${encodeURIComponent(id)}`, { method: "DELETE", prefer: "return=minimal" });
        return { success: true };
      }
      write(key, all().filter((r) => r.id !== id));
      return { success: true };
    },
    async deleteMany(query) {
      if (remoteRecords) {
        const rows = (await getRemoteRecords(query?.family_id)).filter((row) => matches(row, query));
        if (!rows.length) return { deleted: 0 };
        const ids = rows.map((row) => row.id).join(",");
        await supabaseData("family_records", `id=in.(${ids})&entity_type=eq.${encodeURIComponent(name)}`, { method: "DELETE", prefer: "return=minimal" });
        return { deleted: rows.length };
      }
      if (remoteBills) {
        const params = new URLSearchParams(billFilter(query));
        params.delete("select");
        const deleted = await supabaseData("bills", params.toString(), { method: "DELETE" });
        return { deleted: deleted?.length || 0 };
      }
      const rows = all();
      const kept = rows.filter((r) => !matches(r, query));
      write(key, kept);
      return { deleted: rows.length - kept.length };
    },
    async importLocal(familyId) {
      if (!remoteBills) return { imported: 0 };
      const user = currentUserSync();
      const marker = `bill-imported:${user.id}`;
      if (read(marker, false)) return { imported: 0 };
      const legacyBills = all().filter((bill) => bill.family_id === familyId);
      let imported = 0;
      if (legacyBills.length) {
        const rows = legacyBills.map((bill) => ({
          ...billToRemote({ ...bill, id: newId(), family_id: familyId }),
          user_id: user.id,
        }));
        await supabaseData("bills", "", { method: "POST", body: rows });
        imported = rows.length;
      }
      write(marker, true);
      return { imported };
    },
  };
}

const entityCache = {};
const entities = new Proxy({}, {
  get(_, name) {
    if (typeof name !== "string") return undefined;
    if (!entityCache[name]) entityCache[name] = makeEntity(name);
    return entityCache[name];
  },
});

const LOCAL_ENTITY_PREFIX = PREFIX + "entity:";
const IMPORTED_PREFIX = PREFIX + "shared-imported:";
const validUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));

function getLegacyFamily(email) {
  const legacyFamilies = read("entity:Family", []);
  return legacyFamilies.find((family) => normEmail(family.created_by) === normEmail(email))
    || (legacyFamilies.length === 1 ? legacyFamilies[0] : null);
}

function collectLegacyFamilyData(localFamilyId) {
  const entitiesFound = [];
  for (let index = 0; index < window.localStorage.length; index++) {
    const key = window.localStorage.key(index);
    if (!key?.startsWith(LOCAL_ENTITY_PREFIX)) continue;
    const name = key.slice(LOCAL_ENTITY_PREFIX.length);
    if (name === "Family") continue;
    const rows = read(key.slice(PREFIX.length), []);
    const familyRows = (Array.isArray(rows) ? rows : []).filter((row) => row.family_id === localFamilyId);
    if (familyRows.length) entitiesFound.push({ name, rows: familyRows });
  }
  return entitiesFound;
}

export function previewLocalFamilyImport(email, remoteFamilyId, userId) {
  const localFamily = getLegacyFamily(email);
  if (!localFamily) return { localFamily: null, entities: [], total: 0, alreadyImported: false };
  const marker = IMPORTED_PREFIX + remoteFamilyId;
  const entitiesFound = collectLegacyFamilyData(localFamily.id)
    .filter(({ name }) => !(name === "Bill" && userId && read(`bill-imported:${userId}`, false)))
    .map(({ name, rows }) => ({ name, count: rows.length }));
  return {
    localFamily: { id: localFamily.id, name: localFamily.name, is_demo: Boolean(localFamily.is_demo) },
    entities: entitiesFound,
    total: entitiesFound.reduce((sum, item) => sum + item.count, 0),
    alreadyImported: read(marker, false),
  };
}

export async function importLocalFamilyData({ email, remoteFamilyId, userId, confirmed }) {
  if (confirmed !== true) throw makeError("Confirm the import before copying local data.", 400);
  if (!supabaseSharedDataEnabled) throw makeError("Shared family data is not enabled yet.", 400);
  if (!remoteFamilyId || !userId) throw makeError("A signed-in family and user are required.", 400);
  const marker = IMPORTED_PREFIX + remoteFamilyId;
  if (read(marker, false)) return { imported: 0, alreadyImported: true };
  const localFamily = getLegacyFamily(email);
  if (!localFamily) throw makeError("No matching FamNest family was found in this browser.", 404);
  const entitiesFound = collectLegacyFamilyData(localFamily.id)
    .filter(({ name }) => !(name === "Bill" && read(`bill-imported:${userId}`, false)));
  if (!entitiesFound.length) {
    write(marker, true);
    return { imported: 0, alreadyImported: false };
  }

  // Keep a stable ID map so retries after a network interruption update the
  // same remote rows. The original localStorage values are never modified.
  const mapKey = `shared-import-id-map:${remoteFamilyId}`;
  const idMap = read(mapKey, {});
  for (const { rows } of entitiesFound) {
    for (const row of rows) {
      if (!idMap[row.id]) idMap[row.id] = validUuid(row.id) ? row.id : newId();
    }
  }
  write(mapKey, idMap);
  const rewriteIds = (value) => {
    if (typeof value === "string") return idMap[value] || value;
    if (Array.isArray(value)) return value.map(rewriteIds);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rewriteIds(child)]));
    return value;
  };

  let imported = 0;
  for (const { name, rows } of entitiesFound) {
    if (name === "Bill") {
      const bills = rows.map((source) => {
        const row = rewriteIds(source);
        const bill = { ...row };
        const { created_date, updated_date } = bill;
        delete bill.created_date;
        delete bill.updated_date;
        delete bill.created_by;
        delete bill.created_by_id;
        return { ...bill, id: idMap[source.id], user_id: userId, created_by: userId, family_id: remoteFamilyId, ...(created_date ? { created_at: created_date } : {}), ...(updated_date ? { updated_at: updated_date } : {}) };
      });
      for (let start = 0; start < bills.length; start += 40) {
        await supabaseData("bills", "on_conflict=id", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: bills.slice(start, start + 40) });
      }
    } else {
      const records = rows.map((source) => {
        const data = rewriteIds(source);
        const id = idMap[source.id];
        return { id, family_id: remoteFamilyId, entity_type: name, data: { ...data, id, family_id: remoteFamilyId }, created_by: userId };
      });
      for (let start = 0; start < records.length; start += 40) {
        await supabaseData("family_records", "on_conflict=id", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: records.slice(start, start + 40) });
      }
    }
    imported += rows.length;
  }
  write(marker, true);
  return { imported, alreadyImported: false };
}

/* ---------------------------------- files --------------------------------- */

const files = {
  // Stores the file inside the browser as a data URL (max 2 MB).
  async upload(file) {
    if (file.size > MAX_FILE_BYTES) throw makeError("File is too large (maximum 2 MB).", 413);
    const file_url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(makeError("Could not read the file.", 400));
      reader.readAsDataURL(file);
    });
    return { file_url };
  },
};

export const db = { entities, auth, files };
