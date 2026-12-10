/**
 * AuthManager - Mandatory Huntsville (PFSHSP4) PFS authentication gate, per-tab session token management,
 * authenticated fetch wrapper, and solution comment attribution helper.
 */
class AuthManager {
  constructor() {
    this.SESSION_TOKEN_KEY = 'DEFECT_APP_AUTH_TOKEN';
    this.SESSION_USER_KEY = 'DEFECT_APP_AUTH_USER';
    this.LAST_USER_KEY = 'DEFECT_APP_LAST_PFS_USER';

    this.token = '';
    this.user = null;
    this.isAuthenticated = false;
    this._onAuthenticatedCallback = null;
    this._handlingUnauthorized = false;
    this._submitting = false;
  }

  static normalizeUsername(rawUserId) {
    let cleaned = String(rawUserId || '').trim();
    if (cleaned.includes('\\')) {
      cleaned = cleaned.split('\\').pop();
    } else if (cleaned.includes('/')) {
      cleaned = cleaned.split('/').pop();
    }
    return cleaned.trim();
  }

  static formatCommentTimestamp(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '';
    const hr24 = d.getHours();
    const ampm = hr24 >= 12 ? 'PM' : 'AM';
    const hr12 = (hr24 % 12) || 12;
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()} ${hr12}:${mins} ${ampm}`;
  }

  static parseSolutionCommentLines(commentText) {
    const norm = String(commentText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const prefixRe = /^\[([^\[\]|]+?)(?:\s*\|\s*([^\[\]]+?))?\]:\s*(.*)$/;
    const items = [];
    for (const rawLine of norm.split('\n')) {
      const stripped = rawLine.trim();
      if (!stripped) continue;
      const match = prefixRe.exec(stripped);
      if (match) {
        items.push({
          raw: stripped,
          author: match[1].trim(),
          timestamp: (match[2] || '').trim(),
          text: (match[3] || '').trim(),
          isLegacy: false
        });
      } else {
        items.push({
          raw: stripped,
          author: '',
          timestamp: '',
          text: stripped,
          isLegacy: true
        });
      }
    }
    return items;
  }

  static stampSolutionComment(previousComment, newComment, username, timestamp = '') {
    const userClean = AuthManager.normalizeUsername(username);
    const newNorm = String(newComment || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (!newNorm.trim()) return '';

    const prevNorm = String(previousComment || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const prevLines = new Set(
      prevNorm
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
    );
    const ts = String(timestamp || '').trim() || AuthManager.formatCommentTimestamp();
    const prefixRe = /^\[([^\[\]|]+?)(?:\s*\|\s*([^\[\]]+?))?\]:\s*(.*)$/;
    const resultLines = [];

    for (const rawLine of newNorm.split('\n')) {
      const stripped = rawLine.trim();
      if (!stripped) continue;
      if (prevLines.has(stripped)) {
        resultLines.push(stripped);
        continue;
      }
      const match = prefixRe.exec(stripped);
      if (match) {
        const body = (match[3] || '').trim();
        if (!body) continue;
        resultLines.push(`[${userClean} | ${ts}]: ${body}`);
      } else {
        resultLines.push(`[${userClean} | ${ts}]: ${stripped}`);
      }
    }

    return resultLines.join('\n');
  }

  static appendSolutionComment(previousComment, newAddition, username, timestamp = '') {
    const userClean = AuthManager.normalizeUsername(username);
    const prevNorm = String(previousComment || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const existingLines = prevNorm.split('\n').map(l => l.trim()).filter(Boolean);

    const addNorm = String(newAddition || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (!addNorm.trim()) {
      return existingLines.join('\n');
    }

    const ts = String(timestamp || '').trim() || AuthManager.formatCommentTimestamp();
    const prefixRe = /^\[([^\[\]|]+?)(?:\s*\|\s*([^\[\]]+?))?\]:\s*(.*)$/;
    const addedLines = [];

    for (const rawLine of addNorm.split('\n')) {
      const stripped = rawLine.trim();
      if (!stripped) continue;
      const match = prefixRe.exec(stripped);
      if (match) {
        const body = (match[3] || '').trim();
        if (!body) continue;
        addedLines.push(`[${userClean} | ${ts}]: ${body}`);
      } else {
        addedLines.push(`[${userClean} | ${ts}]: ${stripped}`);
      }
    }

    if (addedLines.length === 0) {
      return existingLines.join('\n');
    }
    return existingLines.concat(addedLines).join('\n');
  }

  escapeHtml(str) {
    if (!str && str !== 0) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  getToken() {
    if (this.token) return this.token;
    try {
      const saved = sessionStorage.getItem(this.SESSION_TOKEN_KEY) || '';
      if (saved) this.token = saved;
    } catch (e) {}
    return this.token;
  }

  getUser() {
    if (this.user) return this.user;
    try {
      const raw = sessionStorage.getItem(this.SESSION_USER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.username) {
          this.user = parsed;
        }
      }
    } catch (e) {}
    return this.user;
  }

  getUsername() {
    const u = this.getUser();
    return (u && u.username) ? u.username : '';
  }

  getLastUsername() {
    try {
      return localStorage.getItem(this.LAST_USER_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  saveLastUsername(username) {
    try {
      const clean = String(username || '').trim();
      if (clean) {
        localStorage.setItem(this.LAST_USER_KEY, clean);
      }
    } catch (e) {}
  }

  getAuthHeaders(extraHeaders = {}) {
    const headers = Object.assign({}, extraHeaders || {});
    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  async authFetch(url, options = {}) {
    const opts = Object.assign({}, options || {});
    opts.headers = this.getAuthHeaders(opts.headers || {});
    const res = await fetch(url, opts);
    if (res.status === 401 && this.isAuthenticated && !this._handlingUnauthorized) {
      this.handleUnauthorized('Your PFS session expired or the server restarted. Please sign in again.');
    }
    return res;
  }

  setSession(token, user) {
    this.token = String(token || '').trim();
    this.user = user || null;
    this.isAuthenticated = Boolean(this.token && this.user && this.user.username);
    try {
      if (this.isAuthenticated) {
        sessionStorage.setItem(this.SESSION_TOKEN_KEY, this.token);
        sessionStorage.setItem(this.SESSION_USER_KEY, JSON.stringify(this.user));
        this.saveLastUsername(this.user.rawUserId || this.user.username);
      } else {
        sessionStorage.removeItem(this.SESSION_TOKEN_KEY);
        sessionStorage.removeItem(this.SESSION_USER_KEY);
      }
    } catch (e) {}
    this.syncHeaderBadge();
  }

  clearSession() {
    this.token = '';
    this.user = null;
    this.isAuthenticated = false;
    try {
      sessionStorage.removeItem(this.SESSION_TOKEN_KEY);
      sessionStorage.removeItem(this.SESSION_USER_KEY);
    } catch (e) {}
    this.syncHeaderBadge();
  }

  syncHeaderBadge() {
    if (window.mainPanel && window.mainPanel.pfsRouteDrawer && typeof window.mainPanel.pfsRouteDrawer.updateHeaderBadge === 'function') {
      window.mainPanel.pfsRouteDrawer.updateHeaderBadge();
    }
  }

  async resolveApiBaseUrl() {
    if (window.location && window.location.protocol && window.location.protocol.startsWith('http')) {
      return window.location.origin.replace(/\/$/, '');
    }
    if (window.dataStore && typeof window.dataStore.getActiveServerUrl === 'function') {
      try {
        const discovered = await window.dataStore.getActiveServerUrl();
        if (discovered) return discovered.replace(/\/$/, '');
      } catch (e) {}
    }
    return null;
  }

  _ensureGateElement() {
    let gate = document.getElementById('pfs-auth-gate');
    if (!gate) {
      gate = document.createElement('div');
      gate.id = 'pfs-auth-gate';
      gate.className = 'pfs-auth-gate';
      gate.setAttribute('aria-label', 'PFS Sign In Required');
      document.body.appendChild(gate);
    }
    return gate;
  }

  showLoginGate(reasonMsg = '', serverNotice = '') {
    document.body.classList.add('auth-locked');
    const loader = document.getElementById('app-startup-loader');
    if (loader) loader.classList.add('hidden');

    const gate = this._ensureGateElement();
    const lastUser = this.getLastUsername();

    const reasonHtml = reasonMsg
      ? `<div class="pfs-login-notice"><i data-lucide="info" style="width:15px; height:15px; flex-shrink:0;"></i><span>${this.escapeHtml(reasonMsg)}</span></div>`
      : '';

    const serverWarnHtml = serverNotice
      ? `<div class="pfs-login-error" style="display:block;">${this.escapeHtml(serverNotice)}</div>`
      : '';

    gate.innerHTML = `
      <div class="pfs-auth-card" role="dialog" aria-modal="true" aria-labelledby="pfs-auth-title">
        <div class="pfs-auth-brand">
          <img src="assets/benchmark_logo.png" alt="Benchmark Electronics" class="pfs-auth-logo" />
          <div class="pfs-auth-brand-text">
            <h1 id="pfs-auth-title">Defect Details Analytics</h1>
            <p>Interactive Customer &amp; Part Drill-Down System</p>
          </div>
        </div>

        <div class="pfs-auth-site-banner">
          <span class="pfs-status-dot connected"></span>
          <span>Huntsville TestLink &middot; <strong class="mono">PFSHSP4</strong></span>
        </div>

        <p class="pfs-auth-subtitle">
          Sign in with your PFS operator credentials to access defect analytics and record solution comments under your username.
        </p>

        ${reasonHtml}
        ${serverWarnHtml}
        <div id="pfs-gate-error" class="pfs-login-error" style="display: none;"></div>

        <form id="pfs-gate-form" onsubmit="window.authManager.submitGateLogin(event)">
          <div class="pfs-form-group">
            <label for="pfs-gate-user">PFS User ID</label>
            <input type="text" id="pfs-gate-user" class="input-field pfs-input" autocomplete="username" value="${this.escapeHtml(lastUser)}" placeholder="e.g. jdoe or BEI\\jdoe" required />
          </div>

          <div class="pfs-form-group">
            <label for="pfs-gate-password">PFS Password</label>
            <input type="password" id="pfs-gate-password" class="input-field pfs-input" autocomplete="current-password" value="" placeholder="Enter PFS password" required />
          </div>

          <button type="submit" id="pfs-gate-submit-btn" class="btn btn-primary pfs-auth-submit-btn">
            <i data-lucide="log-in"></i> Sign In with PFS
          </button>
        </form>

        <div class="pfs-session-security-note" style="margin-top: 1rem;">
          <i data-lucide="lock" style="width: 13px; height: 13px; flex-shrink: 0;"></i>
          <span>Validated via <code>PfsVerifyUserInput</code> on Huntsville (<code>PFSHSP4</code>). Passwords are never saved to browser storage.</span>
        </div>
      </div>
    `;

    gate.style.display = 'flex';
    if (window.lucide) window.lucide.createIcons({ el: gate });

    setTimeout(() => {
      const userEl = document.getElementById('pfs-gate-user');
      const passEl = document.getElementById('pfs-gate-password');
      if (userEl && !userEl.value) {
        userEl.focus();
      } else if (passEl) {
        passEl.focus();
      }
    }, 30);
  }

  hideLoginGate() {
    document.body.classList.remove('auth-locked');
    const gate = document.getElementById('pfs-auth-gate');
    if (gate) {
      gate.style.display = 'none';
      gate.innerHTML = '';
    }
  }

  async _isOutdatedBackend(baseUrl) {
    if (!baseUrl) return false;
    try {
      const probe = await fetch(`${baseUrl}/api/status`, { cache: 'no-store' });
      if (!probe.ok) return false;
      const data = await probe.json();
      return !data || data.auth_required !== true;
    } catch (e) {
      return false;
    }
  }

  _showOutdatedBackendError(errEl) {
    if (!errEl) return;
    errEl.innerHTML = `
      <div>The running local backend server is an older version without mandatory PFS authentication.</div>
      <div style="margin-top:0.5rem;">
        <button type="button" class="btn btn-sm btn-primary" onclick="window.authManager.restartBackendFromGate()">Restart Local Backend Now</button>
      </div>
    `;
    errEl.style.display = 'block';
  }

  async restartBackendFromGate() {
    const errEl = document.getElementById('pfs-gate-error');
    const baseUrl = await this.resolveApiBaseUrl();
    if (!baseUrl) return;
    if (errEl) {
      errEl.textContent = 'Restarting local backend server...';
      errEl.style.display = 'block';
    }
    try {
      await fetch(`${baseUrl}/api/restart`, { method: 'POST' });
    } catch (e) {}

    for (let i = 0; i < 20; i++) {
      await new Promise(resolve => setTimeout(resolve, 400));
      try {
        const res = await fetch(`${baseUrl}/api/status?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data && data.auth_required) {
            if (errEl) errEl.style.display = 'none';
            if (window.mainPanel && typeof window.mainPanel.showToast === 'function') {
              window.mainPanel.showToast('⚡ Local backend updated! Please sign in with PFS.');
            }
            return;
          }
        }
      } catch (e) {}
    }

    if (errEl) {
      errEl.textContent = 'Local backend did not restart with auth enabled. Re-run Launch_Dashboard.bat.';
      errEl.style.display = 'block';
    }
  }

  async bootstrap(options = {}) {
    if (typeof options.onAuthenticated === 'function') {
      this._onAuthenticatedCallback = options.onAuthenticated;
    }

    document.body.classList.add('auth-locked');
    const existingToken = this.getToken();
    const baseUrl = await this.resolveApiBaseUrl();

    if (!baseUrl) {
      this.clearSession();
      this.showLoginGate(
        '',
        'Local backend server not running — launch via Launch_Dashboard.bat to sign in with PFS.'
      );
      return false;
    }

    if (existingToken) {
      try {
        const res = await fetch(`${baseUrl}/api/auth/session`, {
          headers: { 'Authorization': `Bearer ${existingToken}` },
          cache: 'no-store'
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.authenticated && data.user) {
            this.setSession(existingToken, data.user);
            this.hideLoginGate();
            if (typeof this._onAuthenticatedCallback === 'function') {
              this._onAuthenticatedCallback(this.user);
            }
            return true;
          }
        }
      } catch (e) {}
    }

    this.clearSession();
    this.showLoginGate();
    return false;
  }

  async submitGateLogin(event) {
    if (event) event.preventDefault();
    if (this._submitting) return;

    const userEl = document.getElementById('pfs-gate-user');
    const passEl = document.getElementById('pfs-gate-password');
    const errEl = document.getElementById('pfs-gate-error');
    const submitBtn = document.getElementById('pfs-gate-submit-btn');

    const userId = userEl ? userEl.value.trim() : '';
    const password = passEl ? passEl.value : '';

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.style.display = 'block';
      }
    };

    if (!userId || !password) {
      showErr('Please enter your PFS User ID and Password.');
      return;
    }

    if (errEl) errEl.style.display = 'none';
    this._submitting = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span>Verifying with Huntsville PFS...</span>';
    }

    let resolvedBaseUrl = null;
    try {
      resolvedBaseUrl = await this.resolveApiBaseUrl();
      if (!resolvedBaseUrl) {
        showErr('Local backend server not running — launch via Launch_Dashboard.bat to sign in with PFS.');
        return;
      }

      const res = await fetch(`${resolvedBaseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, password })
      });

      const rawText = await res.text();
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch (eParse) {}

      if (res.status === 404 || !data) {
        if (await this._isOutdatedBackend(resolvedBaseUrl)) {
          this._showOutdatedBackendError(errEl);
        } else {
          showErr(`Unexpected server response (HTTP ${res.status}).`);
        }
        return;
      }

      if (!res.ok || !data.ok || !data.token || !data.user) {
        showErr(data.message || data.error || 'PFS authentication failed.');
        if (passEl) {
          passEl.value = '';
          passEl.focus();
        }
        return;
      }

      if (passEl) passEl.value = '';
      this.setSession(data.token, data.user);
      this.hideLoginGate();

      if (window.mainPanel && typeof window.mainPanel.showToast === 'function') {
        window.mainPanel.showToast(`⚡ Signed in to Huntsville PFS as ${data.user.username}`);
      }

      if (typeof this._onAuthenticatedCallback === 'function') {
        this._onAuthenticatedCallback(data.user);
      }
    } catch (err) {
      if (resolvedBaseUrl && await this._isOutdatedBackend(resolvedBaseUrl)) {
        this._showOutdatedBackendError(errEl);
      } else {
        showErr(`Connection error: ${err.message || err}`);
      }
    } finally {
      this._submitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<i data-lucide="log-in"></i> Sign In with PFS`;
        if (window.lucide) window.lucide.createIcons({ el: submitBtn });
      }
    }
  }

  async logout(reasonMsg = '') {
    const token = this.getToken();
    const baseUrl = await this.resolveApiBaseUrl();

    if (token && baseUrl) {
      try {
        await fetch(`${baseUrl}/api/auth/logout`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` }
        });
      } catch (e) {}
    }

    this.clearSession();

    if (window.dataStore && typeof window.dataStore.resetForLogout === 'function') {
      window.dataStore.resetForLogout();
    }
    if (window.mainPanel) {
      if (window.mainPanel.pfsRouteDrawer) {
        window.mainPanel.pfsRouteDrawer.cache.clear();
        window.mainPanel.pfsRouteDrawer.currentData = null;
        window.mainPanel.pfsRouteDrawer.currentContext = null;
        window.mainPanel.pfsRouteDrawer.closeDrawer();
      }
      if (typeof window.mainPanel.closePfsLoginModal === 'function') {
        window.mainPanel.closePfsLoginModal();
      }
      if (typeof window.mainPanel.closeRecordCommentsModal === 'function') {
        window.mainPanel.closeRecordCommentsModal();
      }
      if (typeof window.mainPanel.closeServerSettingsModal === 'function') {
        window.mainPanel.closeServerSettingsModal();
      }
    }

    const treeEl = document.getElementById('tree-content');
    if (treeEl) treeEl.innerHTML = '';
    const commentsEl = document.getElementById('comments-feed');
    if (commentsEl) commentsEl.innerHTML = '';
    const tableEl = document.getElementById('table-body');
    if (tableEl) tableEl.innerHTML = '';

    this.showLoginGate(reasonMsg);
  }

  handleUnauthorized(reasonMsg = 'Your PFS session expired. Please sign in again.') {
    if (this._handlingUnauthorized) return;
    this._handlingUnauthorized = true;
    Promise.resolve(this.logout(reasonMsg)).finally(() => {
      this._handlingUnauthorized = false;
    });
  }
}

window.DefectApp = window.DefectApp || {};
window.DefectApp.AuthManager = AuthManager;
window.authManager = new AuthManager();
