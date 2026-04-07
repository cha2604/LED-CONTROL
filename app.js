/* ═══════════════════════════════════════════════
   ESP32 LED Dashboard — JavaScript (FIXED)
   app.js
   ═══════════════════════════════════════════════ */

// ── Supabase Credentials ─────────────────────────
const SUPABASE_URL = 'https://cjpeiibazqwkxvwbnqoj.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNqcGVpaWJhenF3a3h2d2JucW9qIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1ODA1MTcsImV4cCI6MjA5MDE1NjUxN30.qqRMQWimCdtwOC59NGb0BQuSrnkF_4QZQufua7A8UNg'; // ⚠️ keep your real key

let sb = null;
let heartbeatInterval = null;
let realtimeChannel   = null;

// ── Auto-init on page load ─────────────────────
window.addEventListener('DOMContentLoaded', initSupabase);

async function initSupabase() {
  try {
    sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

    await ensureTable();
    subscribeRealtime();
    startHeartbeat();

    addLog('Connected to Supabase ✓', 'success');
  } catch (e) {
    addLog('Connection failed: ' + e.message, 'error');
  }
}

// ── Ensure DB Row ──────────────────────────────
async function ensureTable() {
  const { error } = await sb.from('led_states').upsert(
    { id: 1, is_on: false, red: false, blue: false },
    { onConflict: 'id', ignoreDuplicates: true }
  );
  if (error) console.warn('Upsert note:', error.message);

  const { data } = await sb.from('led_states').select('*').eq('id', 1).single();
  if (data) applyState(data);
}

// ── Real-time Subscription ─────────────────────
function subscribeRealtime() {
  if (realtimeChannel) sb.removeChannel(realtimeChannel);

  realtimeChannel = sb
    .channel('led-changes')
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'led_states' },
      payload => applyState(payload.new)
    )
    .subscribe();
}

// ── Apply DB State to UI ───────────────────────
function applyState(data) {
  const systemOn = data.is_on ?? false;

  const redState  = systemOn ? data.red  : false;
  const blueState = systemOn ? data.blue : false;

  setLedUI('red', redState);
  setLedUI('blue', blueState);

  const systemToggle = document.getElementById('systemToggle');
  if (systemToggle) systemToggle.checked = systemOn;
}

function setLedUI(color, on) {
  const bulb   = document.getElementById(color + 'Bulb');
  const toggle = document.getElementById(color + 'Toggle');

  if (!bulb || !toggle) return;

  toggle.checked = on;
  bulb.classList.toggle('on', on);
}

// ── Toggle Handlers ────────────────────────────
async function toggleLed(color) {
  const toggle = document.getElementById(color + 'Toggle');
  toggle.checked = !toggle.checked;
  await pushState(color, toggle.checked);
}

async function onToggleChange(color) {
  const val = document.getElementById(color + 'Toggle').checked;
  await pushState(color, val);
}

async function pushState(color, value) {
  if (!sb) {
    showToast('Not connected to Supabase');
    return;
  }

  // 🔥 Check if system is ON
  const { data: current } = await sb
    .from('led_states')
    .select('is_on')
    .eq('id', 1)
    .single();

  if (!current || !current.is_on) {
    showToast('System is OFF — cannot control LEDs');
    addLog('Blocked: system is OFF', 'error');
    setLedUI(color, false);
    return;
  }

  setLedUI(color, value);
  addLog(`${color.toUpperCase()} LED → ${value ? 'ON' : 'OFF'}`);

  const { error } = await sb
    .from('led_states')
    .update({ [color]: value })
    .eq('id', 1);

  if (error) {
    addLog('DB error: ' + error.message, 'error');
    showToast('DB write failed');
  } else {
    showToast(`${color.toUpperCase()} LED ${value ? 'ON' : 'OFF'}`);
  }
}

// ── System ON/OFF Toggle ───────────────────────
async function onSystemToggleChange() {
  const val = document.getElementById('systemToggle').checked;
  await pushSystemState(val);
}

async function pushSystemState(value) {
  if (!sb) {
    showToast('Not connected to Supabase');
    return;
  }

  // 🔥 KEY FIX: turn OFF also resets LEDs
  const updateData = value
    ? { is_on: true }
    : { is_on: false, red: false, blue: false };

  const { error } = await sb
    .from('led_states')
    .update(updateData)
    .eq('id', 1);

  if (error) {
    addLog('DB error: ' + error.message, 'error');
    showToast('DB write failed');
  } else {
    addLog(`System → ${value ? 'ON' : 'OFF'}`, value ? 'success' : 'error');
    showToast(`System ${value ? 'ON' : 'OFF'}`);

    // ✅ instant UI update (prevents delay confusion)
    applyState({
      is_on: value,
      red: false,
      blue: false
    });
  }
}

// ── ESP32 Heartbeat Check ──────────────────────
function startHeartbeat() {
  checkHeartbeat();
  heartbeatInterval = setInterval(checkHeartbeat, 5000);
}

async function checkHeartbeat() {
  if (!sb) return;

  const { data } = await sb
    .from('led_states')
    .select('heartbeat')
    .eq('id', 1)
    .single();

  const badge = document.getElementById('connBadge');
  const txt   = document.getElementById('connText');

  if (!badge || !txt) return;

  if (data && data.heartbeat) {
    const diff = (Date.now() - new Date(data.heartbeat).getTime()) / 1000;

    if (diff < 12) {
      badge.className = 'conn-bar connected';
      txt.textContent = 'ESP32 Connected';
    } else {
      badge.className = 'conn-bar disconnected';
      txt.textContent = `ESP32 Offline (${Math.round(diff)}s ago)`;
    }
  } else {
    badge.className = 'conn-bar disconnected';
    txt.textContent = 'ESP32 Not Seen';
  }
}

// ── Activity Log ───────────────────────────────
function addLog(msg, type = '') {
  const now  = new Date();
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map(n => String(n).padStart(2, '0'))
    .join(':');

  const list = document.getElementById('logList');
  if (!list) return;

  const li   = document.createElement('li');
  li.className = 'log-item';
  li.innerHTML = `<span class="log-time">${time}</span><span class="log-msg ${type}">${msg}</span>`;
  list.prepend(li);

  if (list.children.length > 50) list.removeChild(list.lastChild);
}

function clearLog() {
  const list = document.getElementById('logList');
  if (!list) return;
  list.innerHTML = '';
  addLog('Log cleared');
}

// ── Toast Notification ─────────────────────────
let toastTimer;

function showToast(msg) {
  const toast = document.getElementById('toast');
  if (!toast) return;

  toast.textContent = msg;
  toast.classList.add('show');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
}