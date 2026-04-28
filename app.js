/* ============================================================
   FirstStep Travel Assistant — Application Logic
   Features: JSON DB loader, Auto-location, Live currency,
   Taxi shortcuts, Time suggestions, Offline mode, Panic mode,
   Travel history, User preferences persistence
   ============================================================ */

// ── Database Layer ────────────────────────────────────────────
const DB_PATH = 'db.json';
const LS_KEYS = {
  countries: 'fs_db_countries',
  preferences: 'fs_user_preferences',
  travelHistory: 'fs_travel_history',
  offlineCountry: 'fs_offline_country',
  liveRates: 'fs_live_rates',
  ratesTimestamp: 'fs_rates_timestamp',
  checkedItems: 'fs_checked_items',
  dbVersion: 'fs_db_version'
};

let COUNTRIES = [];
let db = null;

// ── State ─────────────────────────────────────────────────────
let selectedCountry = null;
let checkedItems = {};
let detectedCountryCode = null;
let liveRates = null;
let userCoords = null;
let userPreferences = {
  lastSelectedCountry: null,
  checkedItems: {},
  theme: 'dark',
  homeCurrency: 'USD'
};
let travelHistory = [];

// ══════════════════════════════════════════════════════════════
// DATABASE: Load, Cache, Sync
// ══════════════════════════════════════════════════════════════

/**
 * Load the JSON database. Tries fetch first, falls back to localStorage cache.
 * Caches the full DB in localStorage for offline use.
 */
async function loadDatabase() {
  try {
    const response = await fetch(DB_PATH);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    db = await response.json();

    // Cache entire DB in localStorage for offline
    localStorage.setItem(LS_KEYS.countries, JSON.stringify(db.countries));
    localStorage.setItem(LS_KEYS.dbVersion, db.version || '1.0.0');

    COUNTRIES = db.countries;
    console.log(`✅ Database loaded: ${COUNTRIES.length} countries (v${db.version})`);
  } catch (err) {
    console.warn('⚠️ Could not fetch db.json, loading from cache…', err.message);

    // Fallback: load from localStorage
    const cached = localStorage.getItem(LS_KEYS.countries);
    if (cached) {
      COUNTRIES = JSON.parse(cached);
      console.log(`📦 Loaded ${COUNTRIES.length} countries from cache`);
    } else {
      console.error('❌ No database available — app cannot function');
      COUNTRIES = [];
    }
  }

  // Load user preferences from localStorage
  loadUserPreferences();
  loadTravelHistory();
  loadCheckedItems();
}

/**
 * Save user preferences to localStorage (acts as local DB for user data)
 */
function saveUserPreferences() {
  localStorage.setItem(LS_KEYS.preferences, JSON.stringify(userPreferences));
}

function loadUserPreferences() {
  const stored = localStorage.getItem(LS_KEYS.preferences);
  if (stored) {
    try {
      userPreferences = { ...userPreferences, ...JSON.parse(stored) };
    } catch { /* ignore corrupted data */ }
  }
}

/**
 * Save / load checked items per country
 */
function saveCheckedItems() {
  if (!selectedCountry) return;
  const key = `checked_${selectedCountry.code}`;
  const allChecked = JSON.parse(localStorage.getItem(LS_KEYS.checkedItems) || '{}');
  allChecked[key] = checkedItems;
  localStorage.setItem(LS_KEYS.checkedItems, JSON.stringify(allChecked));
}

function loadCheckedItems() {
  const stored = localStorage.getItem(LS_KEYS.checkedItems);
  if (stored) {
    try {
      const allChecked = JSON.parse(stored);
      if (selectedCountry) {
        checkedItems = allChecked[`checked_${selectedCountry.code}`] || {};
      }
    } catch { /* ignore */ }
  }
}

/**
 * Travel history — tracks which countries the user has viewed
 */
function addToTravelHistory(countryCode) {
  const existing = travelHistory.find(h => h.code === countryCode);
  if (existing) {
    existing.lastVisited = new Date().toISOString();
    existing.visitCount = (existing.visitCount || 1) + 1;
  } else {
    const country = COUNTRIES.find(c => c.code === countryCode);
    if (country) {
      travelHistory.unshift({
        code: country.code,
        name: country.name,
        firstVisited: new Date().toISOString(),
        lastVisited: new Date().toISOString(),
        visitCount: 1
      });
    }
  }
  // Keep only last 20 entries
  if (travelHistory.length > 20) travelHistory = travelHistory.slice(0, 20);
  saveTravelHistory();
}

function saveTravelHistory() {
  localStorage.setItem(LS_KEYS.travelHistory, JSON.stringify(travelHistory));
}

function loadTravelHistory() {
  const stored = localStorage.getItem(LS_KEYS.travelHistory);
  if (stored) {
    try {
      travelHistory = JSON.parse(stored);
    } catch { travelHistory = []; }
  }
}

// ── Flag Helper ───────────────────────────────────────────────
function flagImg(code, alt) {
  return `<img class="flag-img" src="https://flagcdn.com/w80/${code.toLowerCase()}.png" alt="${alt} flag" loading="lazy" />`;
}

// ── Screen Management ─────────────────────────────────────────
function showScreen(screenId) {
  const screens = document.querySelectorAll('.screen');
  const target = document.getElementById(screenId);

  screens.forEach(s => {
    if (s.classList.contains('active')) {
      s.classList.remove('active');
      s.classList.add('exit-left');
      setTimeout(() => s.classList.remove('exit-left'), 400);
    }
  });

  setTimeout(() => {
    target.classList.add('active');
    target.scrollTop = 0;
  }, 50);

  if (screenId === 'screen-dashboard' && selectedCountry) {
    renderDashboard();
  }
  if (screenId === 'screen-currency' && selectedCountry) {
    renderCurrency();
  }
}

// ══════════════════════════════════════════════════════════════
// FEATURE 1: AUTO LOCATION DETECTION
// ══════════════════════════════════════════════════════════════
function detectLocation() {
  if (!navigator.geolocation) return;

  const geoEl = document.getElementById('geo-detect');
  const geoText = document.getElementById('geo-detect-text');
  const geoBtn = document.getElementById('geo-detect-go');

  geoEl.classList.remove('hidden');
  geoText.textContent = 'Detecting location…';

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      try {
        const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${pos.coords.latitude}&longitude=${pos.coords.longitude}&localityLanguage=en`);
        const data = await res.json();
        const countryName = data.countryName || 'Unknown';
        const countryCode = data.countryCode;
        const city = data.city || data.locality || data.principalSubdivision || '';
        const locationStr = city ? `${city}, ${countryName}` : countryName;

        const match = COUNTRIES.find(c => c.code === countryCode);
        if (match) {
          detectedCountryCode = countryCode;
          geoText.innerHTML = `📍 You are in <strong>${locationStr}</strong>`;
          geoBtn.classList.remove('hidden');
        } else {
          // Global support: show location even for unsupported countries
          detectedCountryCode = null;
          geoText.innerHTML = `📍 You are in <strong>${locationStr}</strong>`;
        }
      } catch {
        geoText.textContent = '📍 Location detected';
      }
    },
    () => {
      geoEl.classList.add('hidden');
    },
    { timeout: 10000 }
  );
}

function useDetectedCountry() {
  if (detectedCountryCode) {
    selectCountry(detectedCountryCode);
  }
}

// ══════════════════════════════════════════════════════════════
// FEATURE 2: LIVE CURRENCY CONVERSION
// ══════════════════════════════════════════════════════════════
async function fetchLiveRates() {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD');
    const data = await res.json();
    if (data.rates) {
      liveRates = data.rates;
      // Update country rates with live data
      COUNTRIES.forEach(c => {
        if (liveRates[c.currency.code]) {
          c.currency.rate = liveRates[c.currency.code];
        }
      });
      localStorage.setItem(LS_KEYS.liveRates, JSON.stringify(liveRates));
      localStorage.setItem(LS_KEYS.ratesTimestamp, Date.now().toString());
    }
  } catch {
    // Fall back to cached rates
    const cached = localStorage.getItem(LS_KEYS.liveRates);
    if (cached) {
      liveRates = JSON.parse(cached);
      COUNTRIES.forEach(c => {
        if (liveRates[c.currency.code]) {
          c.currency.rate = liveRates[c.currency.code];
        }
      });
    }
  }
}

// ── Country Selection ─────────────────────────────────────────
function renderCountryList(filter = '') {
  const container = document.getElementById('country-list');

  if (COUNTRIES.length === 0) {
    container.innerHTML = `
      <div style="grid-column: 1/-1; text-align:center; padding:40px 20px; color:var(--text-secondary);">
        <p>⏳ Loading countries…</p>
      </div>
    `;
    return;
  }

  const filtered = COUNTRIES.filter(c =>
    c.name.toLowerCase().includes(filter.toLowerCase())
  );

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="grid-column: 1/-1; text-align:center; padding:40px 20px; color:var(--text-secondary);">
        <p>No countries found for "${filter}"</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(c => `
    <button class="country-card" onclick="selectCountry('${c.code}')" aria-label="Select ${c.name}">
      <span class="country-flag">${flagImg(c.code, c.name)}</span>
      <span class="country-name">${c.name}</span>
    </button>
  `).join('');
}

document.getElementById('country-search').addEventListener('input', (e) => {
  renderCountryList(e.target.value);
});

function selectCountry(code) {
  selectedCountry = COUNTRIES.find(c => c.code === code);
  if (!selectedCountry) return;

  // Load any previously checked items for this country
  const allChecked = JSON.parse(localStorage.getItem(LS_KEYS.checkedItems) || '{}');
  checkedItems = allChecked[`checked_${code}`] || {};

  // Update preferences
  userPreferences.lastSelectedCountry = code;
  saveUserPreferences();

  // Track in travel history
  addToTravelHistory(code);

  // Save for offline use
  saveOfflineData();

  showScreen('screen-dashboard');
}

// ── Dashboard ─────────────────────────────────────────────────
function renderDashboard() {
  const c = selectedCountry;
  document.getElementById('dash-flag').innerHTML = flagImg(c.code, c.name);
  document.getElementById('dash-country-name').textContent = c.name;
  document.getElementById('dash-welcome-name').textContent = c.name;
  renderChecklist();
  renderTimeSuggestion();
  renderPhrases();
}

function renderChecklist() {
  const container = document.getElementById('checklist');
  const c = selectedCountry;

  container.innerHTML = c.checklist.map((item, idx) => {
    const isChecked = checkedItems[item.id] || false;
    return `
      <div class="checklist-item ${isChecked ? 'checked' : ''}" onclick="toggleOrShowDetail(event, ${idx})">
        <div class="check-circle" onclick="event.stopPropagation(); toggleCheck('${item.id}')">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <div class="checklist-text">
          <h4>${item.title}</h4>
          <p>${item.subtitle}</p>
        </div>
        <div class="checklist-arrow">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
      </div>
    `;
  }).join('');
}

function toggleCheck(id) {
  checkedItems[id] = !checkedItems[id];
  saveCheckedItems();
  renderChecklist();
}

function toggleOrShowDetail(event, idx) {
  showDetail(idx);
}

// ══════════════════════════════════════════════════════════════
// FEATURE 4: CONTEXT-BASED TIME SUGGESTIONS
// ══════════════════════════════════════════════════════════════
function renderTimeSuggestion() {
  const el = document.getElementById('time-suggestion');
  const hour = new Date().getHours();
  let icon, text;

  if (hour >= 5 && hour < 10) {
    icon = '🌅';
    text = 'Good morning! Start by getting a SIM card and local currency.';
  } else if (hour >= 10 && hour < 14) {
    icon = '☀️';
    text = 'Great time to explore! Set up transport and grab lunch.';
  } else if (hour >= 14 && hour < 18) {
    icon = '🌤️';
    text = 'Afternoon tip: Check off payments and save emergency numbers.';
  } else if (hour >= 18 && hour < 21) {
    icon = '🌆';
    text = 'Evening ahead — find a safe dinner spot and save your hotel address.';
  } else {
    icon = '🌙';
    text = 'It\'s late — stay safe, save your hotel address, and note emergency numbers.';
  }

  el.innerHTML = `<span class="suggestion-icon">${icon}</span><span>${text}</span>`;
  el.classList.remove('hidden');
}

// ── Phrases ───────────────────────────────────────────────────
function renderPhrases() {
  const container = document.getElementById('phrases-list');
  const c = selectedCountry;
  if (!c.phrases || c.phrases.length === 0) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = c.phrases.map(p => `
    <div class="phrase-item">
      <span class="phrase-english">${p.en}</span>
      <span class="phrase-local">${p.local}</span>
      <span class="phrase-pronounce">${p.pronounce}</span>
    </div>
  `).join('');
}

// ── Detail Modal ──────────────────────────────────────────────
function showDetail(idx) {
  const item = selectedCountry.checklist[idx];
  const content = document.getElementById('detail-content');

  // SIM card item: add "Find SIM shops near me" Google Maps button
  const simAction = item.id === 'sim' ? `
    <a href="https://www.google.com/maps/search/SIM+card+shop+near+me" target="_blank" rel="noopener" class="detail-action-btn" id="find-sim-btn">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z" fill="currentColor"/></svg>
      Find SIM Shops Near Me
    </a>
  ` : '';

  content.innerHTML = `
    <h3>${item.title}</h3>
    <p class="detail-subtitle">${item.subtitle} in ${selectedCountry.name}</p>
    ${simAction}
    <ul class="tip-list">
      ${item.tips.map(t => `<li>${t}</li>`).join('')}
    </ul>
  `;

  document.getElementById('detail-modal').classList.add('open');
}

function closeDetail(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('detail-modal').classList.remove('open');
}

// ══════════════════════════════════════════════════════════════
// FEATURE 7: PANIC / EMERGENCY MODE
// ══════════════════════════════════════════════════════════════
function showPanicMode() {
  if (!selectedCountry) return;
  const c = selectedCountry;

  // Help me message
  const helpEl = document.getElementById('help-message');
  helpEl.innerHTML = `
    <span class="help-local">${c.helpMe.local}</span>
    <span class="help-pronounce">"${c.helpMe.pronounce}"</span>
    <span class="help-english">= "Help me!" in ${c.language}</span>
  `;

  // Location
  const locEl = document.getElementById('panic-location-text');
  if (userCoords) {
    locEl.textContent = `Your location: ${userCoords.lat.toFixed(5)}, ${userCoords.lng.toFixed(5)}`;
  } else {
    locEl.textContent = 'Getting your location…';
    navigator.geolocation?.getCurrentPosition(
      (pos) => {
        userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        locEl.textContent = `Your location: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
      },
      () => { locEl.textContent = 'Location unavailable'; },
      { timeout: 5000 }
    );
  }

  // Emergency numbers
  const content = document.getElementById('emergency-content');
  const numbers = [
    { label: 'Police', number: c.emergency.police },
    { label: 'Ambulance', number: c.emergency.ambulance },
    { label: 'Fire', number: c.emergency.fire },
    { label: 'Tourist Help', number: c.emergency.tourist },
  ];

  content.innerHTML = `
    ${numbers.map(n => `
      <a href="tel:${n.number}" class="emergency-number">
        <span class="em-label">${n.label}</span>
        <span class="em-number">${n.number}</span>
      </a>
    `).join('')}
    <a href="tel:${c.emergency.police}" class="emergency-call-btn">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      Call Emergency (${c.emergency.police})
    </a>
    <div class="emergency-tip">
      <p><strong>Tip:</strong> Show the "Help me" message above to locals. In most countries, <strong>112</strong> works from any mobile phone.</p>
    </div>
  `;

  document.getElementById('emergency-modal').classList.add('open');
}

function showEmergency() { showPanicMode(); }

function closeEmergency(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('emergency-modal').classList.remove('open');
}

// ══════════════════════════════════════════════════════════════
// FEATURE 3: SMART TAXI SHORTCUTS
// ══════════════════════════════════════════════════════════════
function showRideOptions() {
  if (!selectedCountry) return;
  const c = selectedCountry;
  const container = document.getElementById('ride-options');

  // Use country-specific taxi apps, or show global fallback
  const taxiApps = (c.taxi && c.taxi.length > 0) ? c.taxi : [
    { name: "Uber", icon: "uber", url: "https://m.uber.com", deepLink: "uber://" }
  ];

  let html = taxiApps.map(t => `
    <a href="${t.url}" target="_blank" rel="noopener" class="ride-option" onclick="tryDeepLink(event, '${t.deepLink}', '${t.url}')">
      <div class="ride-option-icon ${t.icon}">
        ${t.icon === 'uber' ? 'U' : '🚕'}
      </div>
      <div class="ride-option-text">
        <h4>${t.name}</h4>
        <p>Tap to open ${t.name}</p>
      </div>
      <div class="ride-option-arrow">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
    </a>
  `).join('');

  // Add Google Maps "taxi near me" fallback for all countries
  html += `
    <a href="https://www.google.com/maps/search/taxi+near+me" target="_blank" rel="noopener" class="ride-option">
      <div class="ride-option-icon local-app">📍</div>
      <div class="ride-option-text">
        <h4>Find Taxi Nearby</h4>
        <p>Search local taxis on Google Maps</p>
      </div>
      <div class="ride-option-arrow">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
    </a>
  `;

  container.innerHTML = html;
  document.getElementById('ride-modal').classList.add('open');
}

function tryDeepLink(event, deepLink, fallbackUrl) {
  event.preventDefault();

  // Try deep link first (opens app if installed)
  const start = Date.now();
  const iframe = document.createElement('iframe');
  iframe.style.display = 'none';
  iframe.src = deepLink;
  document.body.appendChild(iframe);

  setTimeout(() => {
    document.body.removeChild(iframe);
    // If we're still here after 1.5s, app isn't installed — use web fallback
    if (Date.now() - start < 2000) {
      window.open(fallbackUrl, '_blank');
    }
  }, 1500);
}

function closeRideModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('ride-modal').classList.remove('open');
}

// ── Currency Converter ────────────────────────────────────────
function renderCurrency() {
  const c = selectedCountry;
  document.getElementById('local-currency-label').textContent =
    `${c.currency.code} (${c.currency.name})`;
  document.getElementById('converter-rate').textContent =
    `1 USD = ${c.currency.rate.toLocaleString(undefined, {maximumFractionDigits: 2})} ${c.currency.code}`;
  document.getElementById('input-usd').value = '';
  document.getElementById('input-local').value = '';

  // Show LIVE badge if we have live rates
  const badge = document.getElementById('live-badge');
  if (liveRates) {
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

function convertFromUSD() {
  if (!selectedCountry) return;
  const usd = parseFloat(document.getElementById('input-usd').value);
  if (isNaN(usd)) {
    document.getElementById('input-local').value = '';
    return;
  }
  const local = usd * selectedCountry.currency.rate;
  document.getElementById('input-local').value = local.toFixed(2);
}

function convertFromLocal() {
  if (!selectedCountry) return;
  const local = parseFloat(document.getElementById('input-local').value);
  if (isNaN(local)) {
    document.getElementById('input-usd').value = '';
    return;
  }
  const usd = local / selectedCountry.currency.rate;
  document.getElementById('input-usd').value = usd.toFixed(2);
}

function quickConvert(amount) {
  document.getElementById('input-usd').value = amount;
  convertFromUSD();
}

// ── Smart Shortcuts ───────────────────────────────────────────
function openMaps() {
  if (!selectedCountry) return;
  const query = encodeURIComponent(`airport ${selectedCountry.name}`);
  window.open(`https://www.google.com/maps/search/${query}`, '_blank');
}

function openTranslate() {
  if (!selectedCountry) return;
  window.open(`https://translate.google.com/?sl=en&tl=${selectedCountry.langCode}`, '_blank');
}

// ══════════════════════════════════════════════════════════════
// FEATURE 5 & 6: INTERNET STATUS + OFFLINE MODE
// ══════════════════════════════════════════════════════════════
function initOfflineDetection() {
  const banner = document.getElementById('offline-banner');

  function updateStatus() {
    if (!navigator.onLine) {
      banner.classList.remove('hidden');
      loadOfflineData();
    } else {
      banner.classList.add('hidden');
    }
  }

  window.addEventListener('online', updateStatus);
  window.addEventListener('offline', updateStatus);
  updateStatus();
}

function saveOfflineData() {
  if (!selectedCountry) return;
  const offlinePayload = {
    name: selectedCountry.name,
    code: selectedCountry.code,
    emergency: selectedCountry.emergency,
    helpMe: selectedCountry.helpMe,
    phrases: selectedCountry.phrases,
    currency: selectedCountry.currency,
    taxi: selectedCountry.taxi,
    checklist: selectedCountry.checklist,
    language: selectedCountry.language,
    langCode: selectedCountry.langCode
  };
  localStorage.setItem(LS_KEYS.offlineCountry, JSON.stringify(offlinePayload));
}

function loadOfflineData() {
  if (selectedCountry) return; // Already loaded
  const stored = localStorage.getItem(LS_KEYS.offlineCountry);
  if (stored) {
    const data = JSON.parse(stored);
    const match = COUNTRIES.find(c => c.code === data.code);
    if (match) {
      selectedCountry = match;
    }
  }
}

// ══════════════════════════════════════════════════════════════
// LOGIN & AUTHENTICATION
// ══════════════════════════════════════════════════════════════
function handleLogin(event) {
  event.preventDefault();
  const btn = document.getElementById('btn-login');
  
  // Show loading spinner safely
  btn.classList.add('loading');
  const spinnerSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  spinnerSvg.setAttribute("class", "spinner");
  spinnerSvg.setAttribute("width", "24");
  spinnerSvg.setAttribute("height", "24");
  spinnerSvg.setAttribute("viewBox", "0 0 24 24");
  spinnerSvg.setAttribute("fill", "none");
  spinnerSvg.innerHTML = `<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="31.4 31.4" stroke-dashoffset="0" opacity="0.3"/><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="31.4 31.4" stroke-dashoffset="31.4"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/></circle>`;
  
  btn.appendChild(spinnerSvg);
  btn.disabled = true;

  // Simulate network delay
  setTimeout(() => {
    btn.classList.remove('loading');
    btn.removeChild(spinnerSvg);
    btn.disabled = false;
    showScreen('screen-welcome');
  }, 1200);
}

function togglePasswordVisibility() {
  const input = document.getElementById('login-password');
  const iconEye = document.getElementById('icon-eye');
  const iconEyeOff = document.getElementById('icon-eye-off');

  if (input.type === 'password') {
    input.type = 'text';
    iconEye.classList.add('hidden');
    iconEyeOff.classList.remove('hidden');
  } else {
    input.type = 'password';
    iconEye.classList.remove('hidden');
    iconEyeOff.classList.add('hidden');
  }
}

// ══════════════════════════════════════════════════════════════
// BOOTSTRAP — Load DB first, then init everything
// ══════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', async () => {
  // Show loading state
  renderCountryList();

  // Load database from db.json (or localStorage fallback)
  await loadDatabase();

  // Now render country list with actual data
  renderCountryList();

  // Auto-restore last selected country if user had one
  if (userPreferences.lastSelectedCountry) {
    const lastCountry = COUNTRIES.find(c => c.code === userPreferences.lastSelectedCountry);
    if (lastCountry) {
      // Don't auto-navigate, just pre-select for quick access
      console.log(`🔄 Last visited: ${lastCountry.name}`);
    }
  }

  detectLocation();
  fetchLiveRates();
  initOfflineDetection();
});
