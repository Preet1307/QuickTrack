const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

let cachedClient = null;
let cachedKeySignature = null;

function trimEnv(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function getSupabaseConfig() {
  const url = trimEnv(process.env.SUPABASE_URL);
  const key = trimEnv(process.env.SUPABASE_SERVICE_ROLE_KEY) || trimEnv(process.env.SUPABASE_SECRET_KEY);
  return { url, key };
}

function getClient() {
  const { url, key } = getSupabaseConfig();
  if (!url || !key) {
    throw new Error(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) in backend/.env (local) or Vercel Environment Variables (production).'
    );
  }
  const signature = `${url}|${key}`;
  if (!cachedClient || cachedKeySignature !== signature) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedKeySignature = signature;
  }
  return cachedClient;
}

function toIso(value) {
  if (!value) return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    passwordHash: row.password_hash,
    age: Number(row.age),
    height: Number(row.height),
    weight: Number(row.weight),
    meds: row.meds ?? '',
    goal: row.goal,
    ...(row.email != null ? { email: row.email } : {}),
    ...(row.google_id != null ? { googleId: row.google_id } : {}),
    ...(row.email_verified != null ? { emailVerified: Boolean(row.email_verified) } : {}),
    ...(row.target_goal != null ? { targetGoal: row.target_goal } : {}),
    ...(row.target_weight != null ? { targetWeight: Number(row.target_weight) } : {}),
    ...(row.target_time_value != null ? { targetTimeValue: Number(row.target_time_value) } : {}),
    ...(row.target_time_unit != null ? { targetTimeUnit: row.target_time_unit } : {}),
    ...(row.measurements != null
      ? { measurements: typeof row.measurements === 'string' ? JSON.parse(row.measurements) : row.measurements }
      : {}),
    createdAt: toIso(row.created_at),
  };
}

function mapLog(row) {
  if (!row) return null;
  const entry = {
    id: row.id,
    userId: row.user_id,
    date: row.entry_date,
    type: row.type,
    name: row.name,
    cal: Number(row.cal),
    createdAt: toIso(row.created_at),
  };
  for (const field of ['protein', 'carbs', 'fat', 'fiber']) {
    if (row[field] != null) entry[field] = Number(row[field]);
  }
  if (row.nutrition_status != null) entry.nutritionStatus = row.nutrition_status;
  return entry;
}

function mapSupplement(row) {
  const nutrition = typeof row.nutrition === 'string' ? JSON.parse(row.nutrition) : (row.nutrition || {});
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    dose: row.dose,
    ...nutrition,
    createdAt: toIso(row.created_at),
  };
}

function isInvalidUuidError(error) {
  return error && error.code === '22P02';
}

async function initialize() {
  const client = getClient();
  const { error } = await client.from('qtusers').select('id', { count: 'exact', head: true });
  if (error) {
    throw new Error(`Supabase initialization failed: ${error.message}`);
  }
}

/* ---------------- users ---------------- */

async function findUserByUsername(username) {
  const client = getClient();
  const { data, error } = await client
    .from('qtusers')
    .select('*')
    .eq('username', String(username || '').trim().toLowerCase())
    .maybeSingle();
  if (error) throw error;
  return mapUser(data);
}

async function findUserById(userId) {
  const client = getClient();
  const { data, error } = await client
    .from('qtusers')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    if (isInvalidUuidError(error)) return null;
    throw error;
  }
  return mapUser(data);
}

async function findUserByGoogleId(googleId) {
  const client = getClient();
  const { data, error } = await client
    .from('qtusers')
    .select('*')
    .eq('google_id', googleId)
    .maybeSingle();
  if (error) throw error;
  return mapUser(data);
}

async function findUserByEmail(email) {
  const client = getClient();
  const { data, error } = await client
    .from('qtusers')
    .select('*')
    .eq('email', String(email || '').trim().toLowerCase())
    .maybeSingle();
  if (error) throw error;
  return mapUser(data);
}

async function createUser({ name, username, passwordHash, age, height, weight, meds, goal, email, googleId, emailVerified = false }) {
  const client = getClient();
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
  const { data, error } = await client.rpc('create_qt_user', {
    p_id: id,
    p_name: name,
    p_username: String(username).trim().toLowerCase(),
    p_password_hash: passwordHash ?? null,
    p_email: normalizedEmail,
    p_email_verified: normalizedEmail ? Boolean(emailVerified) : null,
    p_google_id: googleId || null,
    p_age: age,
    p_height: height,
    p_weight: weight,
    p_meds: meds || '',
    p_goal: goal,
    p_created_at: createdAt,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return mapUser(row);
}

async function updateUserProfile(userId, fields) {
  const columns = {
    name: 'name',
    username: 'username',
    passwordHash: 'password_hash',
    age: 'age',
    height: 'height',
    weight: 'weight',
    meds: 'meds',
    goal: 'goal',
    email: 'email',
    googleId: 'google_id',
    emailVerified: 'email_verified',
    targetGoal: 'target_goal',
    targetWeight: 'target_weight',
    targetTimeValue: 'target_time_value',
    targetTimeUnit: 'target_time_unit',
    measurements: 'measurements',
  };
  const patch = {};
  for (const [field, value] of Object.entries(fields)) {
    const column = columns[field];
    if (!column) throw new Error(`Unsupported user profile field: ${field}`);
    if ((field === 'username' || field === 'email') && typeof value === 'string') {
      patch[column] = value.trim().toLowerCase();
    } else {
      patch[column] = value;
    }
  }
  if (!Object.keys(patch).length) {
    return findUserById(userId);
  }
  const client = getClient();
  const { data, error } = await client
    .from('qtusers')
    .update(patch)
    .eq('id', userId)
    .select('*')
    .maybeSingle();
  if (error) {
    if (isInvalidUuidError(error)) return null;
    throw error;
  }
  return mapUser(data);
}

async function removeUser(userId) {
  const client = getClient();
  const { count, error } = await client
    .from('qtusers')
    .delete({ count: 'exact' })
    .eq('id', userId);
  if (error) {
    if (isInvalidUuidError(error)) return false;
    throw error;
  }
  return (count || 0) > 0;
}

/* ---------------- logs ---------------- */

async function addLogEntry(userId, { date, type, name, cal, protein, carbs, fat, fiber }) {
  const client = getClient();
  const entry = {
    id: crypto.randomUUID(),
    userId,
    date,
    type,
    name,
    cal,
    createdAt: new Date().toISOString(),
  };
  if (protein != null) entry.protein = protein;
  if (carbs != null) entry.carbs = carbs;
  if (fat != null) entry.fat = fat;
  if (fiber != null) entry.fiber = fiber;

  const { error } = await client.from('logs').insert({
    id: entry.id,
    user_id: userId,
    entry_date: date,
    type,
    name,
    cal,
    protein: protein ?? null,
    carbs: carbs ?? null,
    fat: fat ?? null,
    fiber: fiber ?? null,
    created_at: entry.createdAt,
  });
  if (error) throw error;
  return entry;
}

async function removeLogEntry(userId, entryId) {
  const client = getClient();
  const { count, error } = await client
    .from('logs')
    .delete({ count: 'exact' })
    .eq('id', entryId)
    .eq('user_id', userId);
  if (error) {
    if (isInvalidUuidError(error)) return false;
    throw error;
  }
  return (count || 0) > 0;
}

async function updateLogNutrition(userId, entryId, nutrition) {
  const columns = {
    protein: 'protein',
    carbs: 'carbs',
    fat: 'fat',
    fiber: 'fiber',
    nutritionStatus: 'nutrition_status',
  };
  const patch = {};
  for (const [field, value] of Object.entries(nutrition)) {
    const column = columns[field];
    if (!column) throw new Error(`Unsupported nutrition field: ${field}`);
    patch[column] = value;
  }
  const client = getClient();
  if (Object.keys(patch).length) {
    const { data, error } = await client
      .from('logs')
      .update(patch)
      .eq('id', entryId)
      .eq('user_id', userId)
      .eq('type', 'food')
      .select('*')
      .maybeSingle();
    if (error) {
      if (isInvalidUuidError(error)) return null;
      throw error;
    }
    return mapLog(data);
  }
  const { data, error } = await client
    .from('logs')
    .select('*')
    .eq('id', entryId)
    .eq('user_id', userId)
    .eq('type', 'food')
    .maybeSingle();
  if (error) {
    if (isInvalidUuidError(error)) return null;
    throw error;
  }
  return mapLog(data);
}

async function getLogsForDate(userId, date) {
  const client = getClient();
  const { data, error } = await client
    .from('logs')
    .select('*')
    .eq('user_id', userId)
    .eq('entry_date', date)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []).map(mapLog);
}

async function getLogsInRange(userId, startDate, endDate) {
  const client = getClient();
  const { data, error } = await client
    .from('logs')
    .select('*')
    .eq('user_id', userId)
    .gte('entry_date', startDate)
    .lte('entry_date', endDate)
    .order('entry_date', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []).map(mapLog);
}

/* ---------------- devices ---------------- */

async function getDevices(userId) {
  const client = getClient();
  const { data, error } = await client
    .from('devices')
    .select('user_id, google, strava')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    if (isInvalidUuidError(error)) return { userId, google: false, strava: false };
    throw error;
  }
  return data
    ? { userId: data.user_id, google: Boolean(data.google), strava: Boolean(data.strava) }
    : { userId, google: false, strava: false };
}

async function setDevice(userId, deviceKey, connected) {
  if (!['google', 'strava'].includes(deviceKey)) throw new Error('Unsupported device key.');
  const client = getClient();
  const current = await getDevices(userId);
  const payload = {
    user_id: userId,
    google: current.google,
    strava: current.strava,
    [deviceKey]: Boolean(connected),
  };
  const { error } = await client
    .from('devices')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) throw error;
  return { userId, google: payload.google, strava: payload.strava };
}

/* ---------------- supplements ---------------- */

async function getSupplements(userId) {
  const client = getClient();
  const { data, error } = await client
    .from('supplements')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []).map(mapSupplement);
}

async function addSupplement(userId, supplement) {
  const client = getClient();
  const entry = {
    id: crypto.randomUUID(),
    userId,
    ...supplement,
    createdAt: new Date().toISOString(),
  };
  const nutrition = { ...supplement };
  delete nutrition.name;
  delete nutrition.dose;

  const { error } = await client.from('supplements').insert({
    id: entry.id,
    user_id: userId,
    name: entry.name,
    dose: entry.dose,
    nutrition,
    created_at: entry.createdAt,
  });
  if (error) throw error;
  return entry;
}

async function removeSupplement(userId, supplementId) {
  const client = getClient();
  const { count, error } = await client
    .from('supplements')
    .delete({ count: 'exact' })
    .eq('id', supplementId)
    .eq('user_id', userId);
  if (error) {
    if (isInvalidUuidError(error)) return false;
    throw error;
  }
  return (count || 0) > 0;
}

/* ---------------- migration helper ---------------- */

async function migrateFromJson(data) {
  const client = getClient();
  const { data: marker, error: markerError } = await client
    .from('app_migrations')
    .select('name')
    .eq('name', 'json-file-import-v1')
    .maybeSingle();
  if (markerError) throw markerError;
  if (marker) return false;

  const [{ count: userCount, error: userErr }, { count: logCount, error: logErr }] = await Promise.all([
    client.from('qtusers').select('id', { count: 'exact', head: true }),
    client.from('logs').select('id', { count: 'exact', head: true }),
  ]);
  if (userErr) throw userErr;
  if (logErr) throw logErr;
  if (Number(userCount) || Number(logCount)) {
    throw new Error('JSON import stopped: Supabase already contains user or log data.');
  }

  const now = new Date().toISOString();
  const users = (data.users || []).map(user => ({
    id: user.id,
    name: user.name,
    username: String(user.username).trim().toLowerCase(),
    password_hash: user.passwordHash || null,
    email: user.email ? String(user.email).trim().toLowerCase() : null,
    email_verified: user.emailVerified == null ? null : Boolean(user.emailVerified),
    google_id: user.googleId || null,
    age: user.age,
    height: user.height,
    weight: user.weight,
    meds: user.meds || '',
    goal: user.goal || 'muscle',
    target_goal: user.targetGoal || null,
    target_weight: user.targetWeight ?? null,
    target_time_value: user.targetTimeValue ?? null,
    target_time_unit: user.targetTimeUnit || null,
    measurements: user.measurements ?? null,
    created_at: toIso(user.createdAt || now),
  }));
  if (users.length) {
    const { error } = await client.from('qtusers').insert(users);
    if (error) throw error;
  }

  const deviceMap = new Map();
  for (const user of data.users || []) {
    deviceMap.set(user.id, { user_id: user.id, google: false, strava: false });
  }
  for (const device of data.devices || []) {
    deviceMap.set(device.userId, {
      user_id: device.userId,
      google: Boolean(device.google),
      strava: Boolean(device.strava),
    });
  }
  if (deviceMap.size) {
    const { error } = await client.from('devices').upsert(Array.from(deviceMap.values()), { onConflict: 'user_id' });
    if (error) throw error;
  }

  const logs = (data.logs || []).map(entry => ({
    id: entry.id,
    user_id: entry.userId,
    entry_date: entry.date,
    type: entry.type,
    name: entry.name,
    cal: entry.cal,
    protein: entry.protein ?? null,
    carbs: entry.carbs ?? null,
    fat: entry.fat ?? null,
    fiber: entry.fiber ?? null,
    nutrition_status: entry.nutritionStatus || null,
    created_at: toIso(entry.createdAt || now),
  }));
  if (logs.length) {
    const { error } = await client.from('logs').insert(logs);
    if (error) throw error;
  }

  const supplements = (data.supplements || []).map(supplement => {
    const nutrition = { ...supplement };
    for (const field of ['id', 'userId', 'name', 'dose', 'createdAt']) delete nutrition[field];
    return {
      id: supplement.id,
      user_id: supplement.userId,
      name: supplement.name,
      dose: supplement.dose,
      nutrition,
      created_at: toIso(supplement.createdAt || now),
    };
  });
  if (supplements.length) {
    const { error } = await client.from('supplements').insert(supplements);
    if (error) throw error;
  }

  const { error: markErr } = await client.from('app_migrations').insert({ name: 'json-file-import-v1' });
  if (markErr) throw markErr;
  return true;
}

async function close() {
  // Supabase client uses stateless HTTPS requests; nothing to close.
}

module.exports = {
  initialize,
  close,
  migrateFromJson,
  findUserByUsername,
  findUserById,
  findUserByGoogleId,
  findUserByEmail,
  createUser,
  updateUserProfile,
  removeUser,
  addLogEntry,
  removeLogEntry,
  updateLogNutrition,
  getLogsForDate,
  getLogsInRange,
  getDevices,
  setDevice,
  getSupplements,
  addSupplement,
  removeSupplement,
};
