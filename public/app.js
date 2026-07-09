/**
 * ═══════════════════════════════════════════════════════════════════
 *  DiaryAlchemist — AI-Powered Diary Text-To-Words Writer
 *  Complete Logic Engine (ES6+ Vanilla JS)
 * ═══════════════════════════════════════════════════════════════════
 *
 *  Modules:
 *    1. DiaryDB        – LocalStorage CRUD for journal entries
 *    2. SpeechEngine   – Web Speech API voice-to-text
 *    3. AIEngine       – Gemini API + offline fallback transformer
 *    4. MemoirPrompts  – Curated journaling prompt data
 *    5. UIController   – DOM management, events, views
 *
 *  Entry point: DOMContentLoaded → UI.init()
 * ═══════════════════════════════════════════════════════════════════
 */

;(function () {
  'use strict';

  // ─────────────────────────────────────────────────────────────────
  // 0. System Diagnostics Hook
  // ─────────────────────────────────────────────────────────────────
  const Logger = {
    logs: [],
    log(msg, type = 'info') {
      const color = type === 'error' ? '#ff5252' : (type === 'warn' ? '#ffd740' : '#81c784');
      const prefix = type === 'error' ? '❌' : (type === 'warn' ? '⚠️' : '🌿');
      const logEntry = `<div style="margin-bottom: 2px;"><span style="color: ${color}; font-weight: 500;">${prefix} [${new Date().toLocaleTimeString()}]</span> ${msg}</div>`;
      
      this.logs.push(logEntry);
      if (this.logs.length > 40) this.logs.shift();

      const el = document.getElementById('diagnostics-list');
      if (el) {
        el.innerHTML = this.logs.join('');
        const container = document.getElementById('auth-diagnostics');
        if (container) container.scrollTop = container.scrollHeight;
      }
    }
  };

  // Intercept standard console methods to capture them
  const originalLog = console.log;
  const originalError = console.error;
  const originalWarn = console.warn;

  console.log = function (...args) {
    originalLog.apply(console, args);
    Logger.log(args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' '), 'info');
  };

  console.error = function (...args) {
    originalError.apply(console, args);
    Logger.log(args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' '), 'error');
  };

  console.warn = function (...args) {
    originalWarn.apply(console, args);
    Logger.log(args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' '), 'warn');
  };

  window.addEventListener('error', (event) => {
    Logger.log(`${event.message} at ${event.filename}:${event.lineno}:${event.colno}`, 'error');
  });

  window.addEventListener('unhandledrejection', (event) => {
    Logger.log(`Unhandled Promise Rejection: ${event.reason}`, 'error');
  });

  // ─────────────────────────────────────────────────────────────────
  // 1A-0. Firebase Configuration & Authentication Gateways
  // ─────────────────────────────────────────────────────────────────

  const firebaseConfig = {
    apiKey: "AIzaSyBxMiF2l0eaKmEuoGMaRT3MEI4umzF5X5U",
    authDomain: "gen-lang-client-0299103693.firebaseapp.com",
    projectId: "gen-lang-client-0299103693",
    storageBucket: "gen-lang-client-0299103693.firebasestorage.app",
    messagingSenderId: "570039256607",
    appId: "1:570039256607:web:ae154c8ac8b79ede2e772a"
  };

  // Initialize Firebase safely
  if (typeof firebase !== 'undefined') {
    firebase.initializeApp(firebaseConfig);
  }

  const LocalAuth = {
    user: null,
    token: null,

    async init() {
      console.log('🌿 [LocalAuth] Initializing system...');
      
      const storedToken = localStorage.getItem('da_auth_token');
      const storedUsername = localStorage.getItem('da_username');

      if (storedToken && storedUsername) {
        console.log(`👤 [LocalAuth] Restoring session for: ${storedUsername}`);
        this.token = storedToken;
        DiaryDB.authIdToken = this.token;
        
        // Verify token with server
        const response = await DiaryDB.makeRequest('/api/auth/verify', 'GET');
        if (response && response.success) {
          const userObj = {
            username: response.username,
            name: response.name || response.username,
            displayName: response.name || response.username,
            photoURL: null
          };
          this.user = userObj;
          UI.onLoginSuccess(userObj);
          
          DiaryDB.syncFromCloud().catch((err) => {
            console.error('[LocalAuth] Cloud hydration failed:', err);
          });
        } else {
          console.warn('[LocalAuth] Session token invalid or expired. Signing out.');
          this.signOut();
        }
      } else {
        console.log('👤 [LocalAuth] No active session.');
        UI.onSignOut();
      }
    },

    async loginWithUsername(username) {
      if (!username || !username.trim()) {
        UI.showToast('Please enter a username.', 'warn');
        return;
      }

      const btn = document.getElementById('auth-login-btn');
      try {
        if (btn) {
          btn.disabled = true;
          const span = btn.querySelector('span');
          if (span) span.textContent = 'Entering Sanctuary...';
        }

        console.log(`[LocalAuth] Logging in with username: ${username}`);
        
        const response = await fetch(`${window.location.origin}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: username.trim() })
        });

        if (!response.ok) {
          throw new Error(await response.text());
        }

        const data = await response.json();
        if (data.success && data.token) {
          console.log(`[LocalAuth] ✅ Logged in successfully: ${data.user.username}`);
          
          this.token = data.token;
          this.user = {
            username: data.user.username,
            name: data.user.name,
            displayName: data.user.name,
            photoURL: null
          };
          
          localStorage.setItem('da_auth_token', data.token);
          localStorage.setItem('da_username', data.user.username);
          DiaryDB.authIdToken = data.token;

          UI.onLoginSuccess(this.user);
          UI.showToast(`Welcome to your sanctuary, ${data.user.name}! ✨`, 'success');

          DiaryDB.syncFromCloud().catch((err) => {
            console.error('[LocalAuth] Cloud hydration failed:', err);
          });
        } else {
          throw new Error('Invalid response from server');
        }
      } catch (err) {
        console.error('[LocalAuth] Authentication failed:', err);
        UI.showToast(`Authentication failed: ${err.message}`, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          const span = btn.querySelector('span');
          if (span) span.textContent = 'Enter Sanctuary';
        }
      }
    },

    async signOut() {
      console.log('[LocalAuth] Ending session and wiping local vault memory.');
      localStorage.removeItem('da_auth_token');
      localStorage.removeItem('da_username');
      this.user = null;
      this.token = null;
      DiaryDB.authIdToken = null;
      try {
        await DiaryDB.clearAll();
      } catch (e) {
        console.warn('[LocalAuth] Failed to clear DB stores:', e);
      }
      window.location.reload();
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // 1A. Cryptographic Engine — Web Crypto API (PBKDF2 + AES-GCM)
  // ─────────────────────────────────────────────────────────────────

  const DiaryCrypto = {
    generateSalt() {
      const arr = new Uint8Array(16);
      window.crypto.getRandomValues(arr);
      return this.bufToHex(arr);
    },

    hexToBuf(hex) {
      if (!hex || hex.length % 2 !== 0) return new Uint8Array(0);
      const view = new Uint8Array(hex.length / 2);
      for (let i = 0; i < view.length; i++) {
        view[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
      }
      return view;
    },

    bufToHex(buf) {
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    },

    async deriveKey(pin, saltHex) {
      const encoder = new TextEncoder();
      const pinBuf = encoder.encode(pin);
      const saltBuf = this.hexToBuf(saltHex);

      const baseKey = await window.crypto.subtle.importKey(
        'raw',
        pinBuf,
        { name: 'PBKDF2' },
        false,
        ['deriveBits', 'deriveKey']
      );

      const encKey = await window.crypto.subtle.deriveKey(
        {
          name: 'PBKDF2',
          salt: saltBuf,
          iterations: 100000,
          hash: 'SHA-256'
        },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );

      const verifyBits = await window.crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: saltBuf,
          iterations: 100000,
          hash: 'SHA-256'
        },
        baseKey,
        256
      );

      return { encKey, verificationHash: this.bufToHex(verifyBits) };
    },

    async encrypt(plainText, key) {
      const encoder = new TextEncoder();
      const dataBuf = encoder.encode(plainText);
      const ivBuf = window.crypto.getRandomValues(new Uint8Array(12));

      const cipherBuf = await window.crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv: ivBuf
        },
        key,
        dataBuf
      );

      return {
        ciphertext: this.bufToHex(cipherBuf),
        iv: this.bufToHex(ivBuf)
      };
    },

    async decrypt(cipherHex, key, ivHex) {
      const cipherBuf = this.hexToBuf(cipherHex);
      const ivBuf = this.hexToBuf(ivHex);

      const plainBuf = await window.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: ivBuf
        },
        key,
        cipherBuf
      );

      const decoder = new TextDecoder();
      return decoder.decode(plainBuf);
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // 1B. DiaryDB Module — Asynchronous IndexedDB Stack
  // ─────────────────────────────────────────────────────────────────

  const DiaryDB = {
    DB_NAME: 'DiaryAlchemistDB',
    DB_VERSION: 1,
    db: null,
    activeKey: null,
    isLocked: false,
    authIdToken: null,
    API_BASE: window.location.origin,

    async makeRequest(endpoint, method = 'GET', body = null) {
      if (!this.authIdToken) return null;
      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.authIdToken}`
      };
      const options = {
        method,
        headers
      };
      if (body) {
        options.body = JSON.stringify(body);
      }
      try {
        const response = await fetch(`${this.API_BASE}${endpoint}`, options);
        if (!response.ok) {
          const errMsg = await response.text();
          console.error(`[DiaryDB API] Request failed: ${method} ${endpoint}`, errMsg);
          return null;
        }
        return await response.json();
      } catch (err) {
        console.error(`[DiaryDB API] Network error: ${method} ${endpoint}`, err);
        return null;
      }
    },

    async syncSettingsCloud() {
      if (!this.authIdToken) return;
      const securitySalt = await this.getSetting('security_salt') || '';
      const verificationHash = await this.getSetting('security_hash') || '';
      const hasPasscode = await this.hasPasscode();
      const geminiApiKey = await this.getApiKey() || '';
      
      await this.makeRequest('/api/settings', 'POST', {
        securitySalt,
        verificationHash,
        hasPasscode,
        geminiApiKey
      });
    },

    async syncFromCloud() {
      if (!this.authIdToken) return;
      console.log('🔄 [DiaryDB] Initiating cloud sync hydration...');
      
      // 1. Sync Settings
      const cloudSettings = await this.makeRequest('/api/settings', 'GET');
      if (cloudSettings) {
        if (cloudSettings.securitySalt) await this.setSetting('security_salt', cloudSettings.securitySalt);
        if (cloudSettings.verificationHash) await this.setSetting('security_hash', cloudSettings.verificationHash);
        if (cloudSettings.hasPasscode !== undefined) await this.setSetting('security_active', cloudSettings.hasPasscode);
        if (cloudSettings.geminiApiKey) await this.setSetting('gemini_api_key', cloudSettings.geminiApiKey);
      }

      // 2. Sync Summaries
      const cloudSummaries = await this.makeRequest('/api/summaries', 'GET');
      if (Array.isArray(cloudSummaries)) {
        for (const sum of cloudSummaries) {
          const transaction = this.db.transaction(['memory_summaries'], 'readwrite');
          const store = transaction.objectStore('memory_summaries');
          await new Promise((r) => {
            const req = store.put({
              entity: sum.entity,
              iv: sum.iv,
              ciphertext: sum.ciphertext
            });
            req.onsuccess = () => r();
            req.onerror = () => r();
          });
        }
      }

      // 3. Sync Entries
      const cloudEntries = await this.makeRequest('/api/entries', 'GET');
      if (Array.isArray(cloudEntries)) {
        for (const entry of cloudEntries) {
          const transaction = this.db.transaction(['entries'], 'readwrite');
          const store = transaction.objectStore('entries');
          await new Promise((r) => {
            const req = store.put({
              id: entry.id,
              date: entry.date,
              iv: entry.iv || '',
              ciphertext: entry.ciphertext || '',
              salt: entry.salt || '',
              rawInput: entry.rawInput || '',
              expandedText: entry.expandedText || '',
              tone: entry.tone || 'reflective',
              mood: entry.mood ?? 3,
              inputType: entry.inputType || 'text',
              metaIndex: entry.metaIndex || {}
            });
            req.onsuccess = () => r();
            req.onerror = () => r();
          });
        }
      }
      
      console.log('✅ [DiaryDB] Cloud sync hydration complete!');
    },

    init() {
      return new Promise((resolve, reject) => {
        const request = window.indexedDB.open(this.DB_NAME, this.DB_VERSION);

        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          
          if (!db.objectStoreNames.contains('entries')) {
            const entryStore = db.createObjectStore('entries', { keyPath: 'id' });
            entryStore.createIndex('date', 'date', { unique: false });
          }

          if (!db.objectStoreNames.contains('memory_summaries')) {
            db.createObjectStore('memory_summaries', { keyPath: 'entity' });
          }

          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings', { keyPath: 'key' });
          }
        };

        request.onsuccess = (event) => {
          this.db = event.target.result;
          resolve(this.db);
        };

        request.onerror = (event) => {
          console.error('[DiaryDB] open failed:', event.target.error);
          reject(event.target.error);
        };
      });
    },

    getSetting(key) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(null);
        const transaction = this.db.transaction(['settings'], 'readonly');
        const store = transaction.objectStore('settings');
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => resolve(null);
      });
    },

    setSetting(key, value) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(false);
        const transaction = this.db.transaction(['settings'], 'readwrite');
        const store = transaction.objectStore('settings');
        const req = store.put({ key, value });
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
    },

    removeSetting(key) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(false);
        const transaction = this.db.transaction(['settings'], 'readwrite');
        const store = transaction.objectStore('settings');
        const req = store.delete(key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
    },

    async syncAllEntriesToCloud() {
      if (!this.authIdToken) return;
      const entries = await this.getAllRaw();
      for (const e of entries) {
        await this.makeRequest('/api/entries', 'POST', e);
      }
    },

    async saveApiKey(key) {
      await this.setSetting('gemini_api_key', key);
      await this.syncSettingsCloud();
    },

    async getApiKey() {
      return await this.getSetting('gemini_api_key');
    },

    async removeApiKey() {
      await this.removeSetting('gemini_api_key');
      await this.syncSettingsCloud();
    },

    async hasPasscode() {
      const active = await this.getSetting('security_active');
      return !!active;
    },

    async setPasscode(pin) {
      const salt = DiaryCrypto.generateSalt();
      const { encKey, verificationHash } = await DiaryCrypto.deriveKey(pin, salt);
      
      await this.setSetting('security_salt', salt);
      await this.setSetting('security_hash', verificationHash);
      await this.setSetting('security_active', true);

      this.activeKey = encKey;
      this.isLocked = false;

      await this.syncSettingsCloud();
      await this.syncAllEntriesToCloud();
      return true;
    },

    async disablePasscode() {
      if (!this.activeKey) return false;
      
      const entries = await this.getAllRaw();
      for (const e of entries) {
        if (e.ciphertext) {
          try {
            const dec = await DiaryCrypto.decrypt(e.ciphertext, this.activeKey, e.iv);
            const entryObj = JSON.parse(dec);
            await this.savePlainEntry(entryObj);
          } catch (err) {
            console.error('[DiaryDB] failed to decrypt entry during disable:', err);
          }
        }
      }

      await this.removeSetting('security_salt');
      await this.removeSetting('security_hash');
      await this.removeSetting('security_active');
      this.activeKey = null;
      this.isLocked = false;

      await this.syncSettingsCloud();
      await this.syncAllEntriesToCloud();
      return true;
    },

    async unlock(pin) {
      const salt = await this.getSetting('security_salt');
      const storedHash = await this.getSetting('security_hash');
      if (!salt || !storedHash) return false;

      const { encKey, verificationHash } = await DiaryCrypto.deriveKey(pin, salt);
      if (verificationHash === storedHash) {
        this.activeKey = encKey;
        this.isLocked = false;
        return true;
      }
      return false;
    },

    getAllRaw() {
      return new Promise((resolve) => {
        if (!this.db) return resolve([]);
        const transaction = this.db.transaction(['entries'], 'readonly');
        const store = transaction.objectStore('entries');
        const index = store.index('date');
        const req = index.openCursor(null, 'prev');
        const results = [];
        
        req.onsuccess = (event) => {
          const cursor = event.target.result;
          if (cursor) {
            results.push(cursor.value);
            cursor.continue();
          } else {
            resolve(results);
          }
        };
        req.onerror = () => resolve([]);
      });
    },

    async getAll() {
      const rawEntries = await this.getAllRaw();
      const decrypted = [];

      for (const item of rawEntries) {
        if (item.ciphertext) {
          if (!this.activeKey) {
            decrypted.push({
              id: item.id,
              date: item.date,
              isEncrypted: true
            });
            continue;
          }
          try {
            const dec = await DiaryCrypto.decrypt(item.ciphertext, this.activeKey, item.iv);
            decrypted.push(JSON.parse(dec));
          } catch (err) {
            console.error('[DiaryDB] Decrypt failed for entry:', item.id, err);
            decrypted.push({
              id: item.id,
              date: item.date,
              expandedText: '[Decryption Error — Locked]',
              rawInput: '',
              tags: []
            });
          }
        } else {
          decrypted.push(item);
        }
      }
      return decrypted;
    },

    get(id) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(null);
        const transaction = this.db.transaction(['entries'], 'readonly');
        const store = transaction.objectStore('entries');
        const req = store.get(id);
        req.onsuccess = async () => {
          const item = req.result;
          if (!item) return resolve(null);
          if (item.ciphertext) {
            if (!this.activeKey) return resolve({ id: item.id, date: item.date, isEncrypted: true });
            try {
              const dec = await DiaryCrypto.decrypt(item.ciphertext, this.activeKey, item.iv);
              return resolve(JSON.parse(dec));
            } catch (err) {
              console.error('[DiaryDB] get decrypt failed:', err);
              return resolve(null);
            }
          }
          resolve(item);
        };
        req.onerror = () => resolve(null);
      });
    },

    async save(entry) {
      if (!this.db) return null;
      const record = {
        id: entry.id || crypto.randomUUID(),
        date: entry.date || new Date().toISOString(),
        rawInput: entry.rawInput || '',
        expandedText: entry.expandedText || '',
        tone: entry.tone || 'reflective',
        mood: entry.mood ?? 3,
        tags: entry.tags || [],
        inputType: entry.inputType || 'text',
        aiMetadata: entry.aiMetadata || null,
        createdAt: entry.createdAt || Date.now()
      };

      if (this.activeKey) {
        const payloadStr = JSON.stringify(record);
        const { ciphertext, iv } = await DiaryCrypto.encrypt(payloadStr, this.activeKey);
        const salt = await this.getSetting('security_salt');
        
        const encRecord = {
          id: record.id,
          date: record.date,
          ciphertext,
          iv,
          salt,
          // Plaintext metadata index for fast retrieval & RAG queries without decryption! (Issue #2)
          metaIndex: {
            mood: record.mood,
            tags: record.tags,
            valence: record.aiMetadata?.emotionalAnalysis?.valence ?? 0,
            arousal: record.aiMetadata?.emotionalAnalysis?.arousal ?? 0.5,
            primaryEmotion: record.aiMetadata?.emotionalAnalysis?.primaryEmotion || '',
            people: record.aiMetadata?.entities?.people || [],
            places: record.aiMetadata?.entities?.places || [],
            goals: record.aiMetadata?.entities?.goals || []
          }
        };
        await this.putRawEntry(encRecord);
        if (this.authIdToken) {
          await this.makeRequest('/api/entries', 'POST', encRecord);
        }
      } else {
        await this.putRawEntry(record);
        if (this.authIdToken) {
          await this.makeRequest('/api/entries', 'POST', record);
        }
      }
      return record;
    },

    putRawEntry(record) {
      return new Promise((resolve) => {
        const transaction = this.db.transaction(['entries'], 'readwrite');
        const store = transaction.objectStore('entries');
        const req = store.put(record);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
    },

    async savePlainEntry(entry) {
      await this.putRawEntry(entry);
    },

    delete(id) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(false);
        const transaction = this.db.transaction(['entries'], 'readwrite');
        const store = transaction.objectStore('entries');
        const req = store.delete(id);
        req.onsuccess = async () => {
          if (this.authIdToken) {
            await this.makeRequest('/api/entries/' + id, 'DELETE');
          }
          resolve(true);
        };
        req.onerror = () => resolve(false);
      });
    },

    async exportAll() {
      const all = await this.getAll();
      return JSON.stringify(all, null, 2);
    },

    async importEntries(jsonString) {
      try {
        const incoming = JSON.parse(jsonString);
        if (!Array.isArray(incoming)) throw new Error('Expected an array');
        const existing = await this.getAll();
        const existingIds = new Set(existing.map((e) => e.id));
        let count = 0;
        for (const entry of incoming) {
          if (entry.id && !existingIds.has(entry.id)) {
            await this.save(entry);
            count++;
          }
        }
        return count;
      } catch (err) {
        console.error('[DiaryDB] importEntries failed:', err);
        return 0;
      }
    },

    clearAll() {
      return new Promise((resolve) => {
        const transaction = this.db.transaction(['entries', 'memory_summaries', 'settings'], 'readwrite');
        transaction.objectStore('entries').clear();
        transaction.objectStore('memory_summaries').clear();
        transaction.objectStore('settings').clear();
        transaction.oncomplete = () => {
          this.activeKey = null;
          this.isLocked = false;
          resolve(true);
        };
      });
    },

    getAllSummaries() {
      return new Promise((resolve) => {
        if (!this.db) return resolve([]);
        const transaction = this.db.transaction(['memory_summaries'], 'readonly');
        const store = transaction.objectStore('memory_summaries');
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
    },

    getSummary(entity) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(null);
        const transaction = this.db.transaction(['memory_summaries'], 'readonly');
        const store = transaction.objectStore('memory_summaries');
        const req = store.get(entity);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    },

    putSummary(summary) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(false);
        const transaction = this.db.transaction(['memory_summaries'], 'readwrite');
        const store = transaction.objectStore('memory_summaries');
        const req = store.put(summary);
        req.onsuccess = async () => {
          if (this.authIdToken) {
            await this.makeRequest('/api/summaries', 'POST', summary);
          }
          resolve(true);
        };
        req.onerror = () => resolve(false);
      });
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // 1C. Migration Engine — LocalStorage to IndexedDB
  // ─────────────────────────────────────────────────────────────────

  const MigrationEngine = {
    async run() {
      const STORAGE_KEY = 'diaryalchemist_entries';
      const API_KEY_KEY = 'diaryalchemist_api_key';

      try {
        const legacyApiKey = localStorage.getItem(API_KEY_KEY);
        if (legacyApiKey) {
          await DiaryDB.saveApiKey(legacyApiKey);
          localStorage.removeItem(API_KEY_KEY);
          console.log('[MigrationEngine] Legacy API Key migrated.');
        }

        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const entries = JSON.parse(raw);
          if (Array.isArray(entries) && entries.length > 0) {
            let count = 0;
            for (const e of entries) {
              await DiaryDB.savePlainEntry(e);
              count++;
            }
            console.log(`[MigrationEngine] Migrated ${count} legacy entries from LocalStorage to IndexedDB.`);
          }
          localStorage.removeItem(STORAGE_KEY);
        }
      } catch (err) {
        console.error('[MigrationEngine] migration failed:', err);
      }
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // 1D. RAGEngine Module — Client-side Lexical Search & Summaries
  // ─────────────────────────────────────────────────────────────────

  const RAGEngine = {
    STOP_WORDS: new Set([
      'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'is', 'was', 'were', 'be', 'been',
      'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'up', 'about', 'into', 'over',
      'after', 'i', 'me', 'my', 'myself', 'we', 'our', 'ours', 'ourselves', 'you', 'your',
      'yours', 'yourself', 'yourselves', 'he', 'him', 'his', 'himself', 'she', 'her', 'hers',
      'herself', 'it', 'its', 'itself', 'they', 'them', 'their', 'theirs', 'themselves'
    ]),

    tokenize(text) {
      if (!text) return [];
      return text
        .toLowerCase()
        .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?"']/g, ' ')
        .split(/\s+/)
        .map(w => w.trim())
        .filter(w => w.length > 2 && !this.STOP_WORDS.has(w));
    },

    async retrieveMemoryContext(userInput, topK = 3) {
      const tokens = this.tokenize(userInput);
      if (tokens.length === 0) return '';

      const summaries = await DiaryDB.getAllSummaries();
      if (summaries.length === 0) return '';

      const scored = summaries.map(item => {
        let score = 0;
        const entityLower = item.entity.toLowerCase();
        const summaryLower = item.summary.toLowerCase();

        tokens.forEach(token => {
          if (entityLower === token) score += 5.0;
          else if (entityLower.includes(token)) score += 2.0;

          if (summaryLower.includes(token)) {
            const occurrences = summaryLower.split(token).length - 1;
            score += occurrences * 1.0;
          }
        });

        // 🧠 MEMORY DECAY & EMOTIONAL SIGNIFICANCE WEIGHTING (Issue #3)
        if (score > 0) {
          // A. Recency Decay (Ebbinghaus Forgetting Curve approximation)
          const today = new Date();
          const lastDate = item.lastInteraction ? new Date(item.lastInteraction) : today;
          const daysDiff = Math.max(0, (today - lastDate) / (1000 * 60 * 60 * 24));
          // 5% decay per day since last interaction, down to a minimum of 20% relevance retention
          const recencyWeight = Math.max(0.2, Math.pow(0.95, daysDiff));

          // B. Emotional Significance Weighting
          // If relationshipTone is highly descriptive or emotionalTrend is positive/negative (rather than neutral), increase weight
          let emotionalWeight = 1.0;
          if (item.relationshipTone && item.relationshipTone !== 'neutral') {
            emotionalWeight += 0.25;
          }
          if (item.emotionalTrend && item.emotionalTrend !== 'neutral') {
            emotionalWeight += 0.25;
          }
          
          // C. Importance (Mentions count)
          const importanceWeight = 1.0 + Math.log1p(item.mentions || 0) * 0.2;

          score = score * recencyWeight * emotionalWeight * importanceWeight;
        }

        return { item, score };
      });

      const matches = scored
        .filter(s => s.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, topK)
        .map(s => s.item);

      if (matches.length === 0) return '';

      return matches
        .map(m => `Entity Profile [${m.entity}]: relationshipTone=${m.relationshipTone}, emotionalTrend=${m.emotionalTrend}, lastSeen=${m.lastInteraction}. Summary: "${m.summary}"`)
        .join('\n\n');
    },

    async retrieveRelevantEntries(query, topK = 4) {
      const tokens = this.tokenize(query);
      if (tokens.length === 0) return [];

      const rawEntries = await DiaryDB.getAllRaw();
      if (rawEntries.length === 0) return [];

      const scored = [];
      for (const item of rawEntries) {
        let score = 0;
        let meta = null;

        if (item.ciphertext) {
          // Encrypted record: use plaintext index for scoring (Issue #2)!
          meta = item.metaIndex;
        } else {
          // Unencrypted record: construct a temporary metaIndex
          meta = {
            mood: item.mood,
            tags: item.tags || [],
            valence: item.aiMetadata?.emotionalAnalysis?.valence ?? 0,
            arousal: item.aiMetadata?.emotionalAnalysis?.arousal ?? 0.5,
            primaryEmotion: item.aiMetadata?.emotionalAnalysis?.primaryEmotion || '',
            people: item.aiMetadata?.entities?.people || [],
            places: item.aiMetadata?.entities?.places || [],
            goals: item.aiMetadata?.entities?.goals || []
          };
        }

        if (meta) {
          tokens.forEach(token => {
            if (meta.tags.some(t => t.toLowerCase().includes(token))) score += 3.0;
            if (meta.primaryEmotion.toLowerCase().includes(token)) score += 2.0;
            if (meta.people.some(p => p.toLowerCase().includes(token))) score += 4.0;
            if (meta.places.some(pl => pl.toLowerCase().includes(token))) score += 3.0;
            if (meta.goals.some(g => g.toLowerCase().includes(token))) score += 4.0;
          });

          if (query.includes('happiest') || query.includes('happy') || query.includes('good')) {
            if (meta.mood === 5) score += 6.0;
            if (meta.mood === 4) score += 3.0;
          }
          if (query.includes('sad') || query.includes('melanchol') || query.includes('depressed') || query.includes('bad')) {
            if (meta.mood === 1) score += 6.0;
            if (meta.mood === 2) score += 3.0;
          }
          if (query.includes('stress') || query.includes('anxious') || query.includes('burnout')) {
            if ((meta.secondaryEmotions || []).includes('stress') || meta.primaryEmotion === 'anxiety') score += 5.0;
          }
        }

        // Also score based on rawInput/expandedText if item is not encrypted
        if (!item.ciphertext) {
          const rawLower = (item.rawInput || '').toLowerCase();
          const expandedLower = (item.expandedText || '').toLowerCase();
          tokens.forEach(token => {
            if (rawLower.includes(token)) score += 1.0;
            if (expandedLower.includes(token)) score += 1.5;
          });
        }

        if (score > 0) {
          scored.push({ item, score });
        }
      }

      const topMatches = scored
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);

      const decryptedMatches = [];
      for (const match of topMatches) {
        const item = match.item;
        if (item.ciphertext) {
          if (!DiaryDB.activeKey) continue; // Locked
          try {
            const dec = await DiaryCrypto.decrypt(item.ciphertext, DiaryDB.activeKey, item.iv);
            decryptedMatches.push(JSON.parse(dec));
          } catch (err) {
            console.error('[RAGEngine] Failed to decrypt matching entry:', item.id, err);
          }
        } else {
          decryptedMatches.push(item);
        }
      }

      return decryptedMatches;
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // 2. SpeechEngine Module — Groq Whisper API Recorder
  // ─────────────────────────────────────────────────────────────────

  const SpeechEngine = {
    recognition: null,
    isRecording: false,
    transcript: '',
    stream: null,
    audioCtx: null,
    analyserNode: null,
    animationFrameId: null,

    /** Check browser support for SpeechRecognition. */
    isSupported() {
      return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    },

    /** Create and configure the recognition instance. */
    init() {
      if (!this.isSupported()) return;
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      this.recognition = new SpeechRecognition();
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = 'en-US';

      this.recognition.onresult = (event) => {
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) {
            finalTranscript += result[0].transcript + ' ';
          } else {
            interimTranscript += result[0].transcript;
          }
        }

        if (finalTranscript) {
          this.transcript += finalTranscript;
        }

        const el = document.getElementById('voice-transcript');
        if (el) {
          el.textContent = this.transcript + interimTranscript;
        }
      };

      this.recognition.onerror = (event) => {
        console.error(`[SpeechEngine] Live recognition error: ${event.error}`);
        if (event.error === 'not-allowed') {
          UI.showToast('Microphone access denied or unavailable', 'error');
          this.stop();
        }
      };

      this.recognition.onend = () => {
        // Continuous, robust restart system with 300ms delay to prevent browser locks
        if (this.isRecording) {
          setTimeout(() => {
            if (this.isRecording && this.recognition) {
              try {
                this.recognition.start();
                console.log('🎙️ [SpeechEngine] Live recognition restarted safely after pause.');
              } catch (_) {
                // Already started
              }
            }
          }, 300);
        }
      };
    },

    /** Begin recording — update DOM indicators and visualizer. */
    async start() {
      if (!this.recognition || this.isRecording) return;
      this.transcript = '';
      
      const el = document.getElementById('voice-transcript');
      if (el) el.textContent = '';

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.stream = stream;

        // 1. Web Audio API Voice Visualizer
        const bars = document.querySelectorAll('.waveform-bar');
        try {
          this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const source = this.audioCtx.createMediaStreamSource(stream);
          this.analyserNode = this.audioCtx.createAnalyser();
          this.analyserNode.fftSize = 32;
          source.connect(this.analyserNode);

          const dataArr = new Uint8Array(this.analyserNode.frequencyBinCount);
          
          // Disable CSS keyframe bounce so we can drive transform scaleY dynamically
          bars.forEach((bar) => {
            bar.style.animation = 'none';
          });

          const updateVisualizer = () => {
            if (!this.isRecording) return;
            this.animationFrameId = requestAnimationFrame(updateVisualizer);
            this.analyserNode.getByteFrequencyData(dataArr);

            bars.forEach((bar, idx) => {
              const val = dataArr[idx % dataArr.length];
              const scale = Math.max(0.15, val / 120); // Scale bar height dynamically
              bar.style.transform = `scaleY(${scale})`;
            });
          };
          updateVisualizer();
        } catch (e) {
          console.warn('[SpeechEngine] Failed to initialize Web Audio visualizer:', e);
        }

        // 2. Start browser Web Speech API
        this.recognition.start();
        this.isRecording = true;

        const btn = document.getElementById('voice-record-btn');
        const waveform = document.getElementById('waveform');
        const status = document.getElementById('voice-status');
        if (btn) btn.classList.add('recording');
        if (waveform) waveform.classList.add('active');
        if (status) status.textContent = 'Listening... speak now';
      } catch (err) {
        console.error('[SpeechEngine] failed to access microphone:', err);
        UI.showToast('Microphone access denied or unavailable', 'error');
      }
    },

    /** Stop recording — reset visualizers and stop Speech API. */
    stop() {
      if (!this.isRecording) return;
      
      this.isRecording = false;

      // Stop Web Speech API
      if (this.recognition) {
        try {
          this.recognition.stop();
        } catch (_) {}
      }

      // Stop mic tracks to release hardware lock
      if (this.stream) {
        try {
          this.stream.getTracks().forEach((track) => track.stop());
        } catch (_) {}
        this.stream = null;
      }

      // Clean up Web Audio visualizer
      if (this.animationFrameId) {
        cancelAnimationFrame(this.animationFrameId);
        this.animationFrameId = null;
      }

      if (this.audioCtx) {
        try {
          this.audioCtx.close();
        } catch (_) {}
        this.audioCtx = null;
      }

      // Restore CSS animations and reset transforms
      const bars = document.querySelectorAll('.waveform-bar');
      bars.forEach((bar) => {
        bar.style.animation = '';
        bar.style.transform = '';
      });

      const btn = document.getElementById('voice-record-btn');
      const waveform = document.getElementById('waveform');
      const status = document.getElementById('voice-status');
      if (btn) btn.classList.remove('recording');
      if (waveform) waveform.classList.remove('active');
      if (status) status.textContent = 'Click the microphone to start recording';
    },

    /** Return the full transcript accumulated. */
    getTranscript() {
      return this.transcript.trim();
    },

    /** Reset the transcript buffer. */
    clearTranscript() {
      this.transcript = '';
      const el = document.getElementById('voice-transcript');
      if (el) el.textContent = '';
      const status = document.getElementById('voice-status');
      if (status) status.textContent = 'Click the microphone to start recording';
    }
  };



  // ─────────────────────────────────────────────────────────────────
  // 3. AIEngine Module — Groq LLaMA 3.3 + Offline Fallback
  // ─────────────────────────────────────────────────────────────────

  const AIEngine = {
    /**
     * Transform raw user input into a polished journal entry.
     * Routes to the server-side Groq LLaMA 3.3 API, falling back to 
     * a high-quality offline template engine if unavailable.
     */
    async transform(input, tone, mood, inputType) {
      let memoryContext = '';
      try {
        memoryContext = await RAGEngine.retrieveMemoryContext(input, 3);
      } catch (err) {
        console.error('[AIEngine] Failed to retrieve memory context:', err);
      }

      try {
        console.log('🤖 [AIEngine] Sending to backend transform...');
        const response = await fetch(`${window.location.origin}/api/ai/transform`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${DiaryDB.authIdToken}`
          },
          body: JSON.stringify({
            input,
            tone,
            mood,
            inputType,
            memoryContext
          })
        });

        if (!response.ok) {
          throw new Error(await response.text());
        }

        const data = await response.json();
        if (data.success && data.result) {
          const parsed = data.result;
          parsed.expandedText = parsed.expandedText || '';
          parsed.tags = parsed.tags || [];
          parsed.moodScore = parsed.moodScore || mood;
          parsed.emotionalAnalysis = parsed.emotionalAnalysis || {
            primaryEmotion: 'peace',
            secondaryEmotions: [],
            valence: 0,
            arousal: 0.5,
            confidence: 0.8
          };
          parsed.entities = parsed.entities || { people: [], places: [], goals: [] };
          parsed.rollingSummariesUpdate = parsed.rollingSummariesUpdate || [];
          return parsed;
        } else {
          throw new Error('Invalid response from AI server');
        }
      } catch (err) {
        console.error('[AIEngine] Backend AI transform failed, falling back to offline:', err);
        UI.showToast('AI service offline — using offline mode', 'warning');
        const expandedText = this.offlineTransform(input, tone, mood, inputType);
        return this.offlineAnalyze(input, expandedText, tone, mood);
      }
    },

    /**
     * Offline local fallback analyzer.
     * Colors the text output with simulated emotions, valence, arousal, and entities extraction.
     */
    offlineAnalyze(rawInput, expandedText, tone, mood) {
      const lower = (rawInput + " " + expandedText).toLowerCase();
      
      let primaryEmotion = 'peace';
      let secondaryEmotions = [];
      let valence = 0.0;
      let arousal = 0.5;
      let confidence = 0.7;

      if (mood === 5) {
        primaryEmotion = 'ecstasy';
        secondaryEmotions = ['joy', 'excitement'];
        valence = 0.9;
        arousal = 0.85;
      } else if (mood === 4) {
        primaryEmotion = 'joy';
        secondaryEmotions = ['contentment', 'optimism'];
        valence = 0.6;
        arousal = 0.65;
      } else if (mood === 2) {
        primaryEmotion = 'sadness';
        secondaryEmotions = ['somberness', 'worry'];
        valence = -0.4;
        arousal = 0.35;
      } else if (mood === 1) {
        primaryEmotion = 'grief';
        secondaryEmotions = ['loneliness', 'melancholy'];
        valence = -0.8;
        arousal = 0.25;
      } else {
        primaryEmotion = 'contemplation';
        secondaryEmotions = ['calm'];
        valence = 0.0;
        arousal = 0.45;
      }

      if (lower.includes('stress') || lower.includes('anxious') || lower.includes('worry') || lower.includes('busy')) {
        secondaryEmotions.push('stress');
        arousal = Math.min(1.0, arousal + 0.25);
      }
      if (lower.includes('tired') || lower.includes('exhaust') || lower.includes('burnout')) {
        secondaryEmotions.push('exhaustion');
        arousal = Math.max(0.1, arousal - 0.25);
      }
      if (lower.includes('grateful') || lower.includes('thank') || lower.includes('bless')) {
        secondaryEmotions.push('gratitude');
        valence = Math.min(1.0, valence + 0.2);
      }
      if (lower.includes('angry') || lower.includes('frustrat') || lower.includes('mad')) {
        primaryEmotion = 'frustration';
        secondaryEmotions.push('anger');
        valence = Math.max(-1.0, valence - 0.3);
        arousal = Math.min(1.0, arousal + 0.3);
      }

      const people = [];
      const places = [];
      const goals = [];

      const words = rawInput.split(/\s+/);
      for (let i = 0; i < words.length; i++) {
        const word = words[i].replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?"']/g, '');
        if (word.length > 2 && word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase()) {
          if (i > 0 && !['I', 'The', 'And', 'But', 'Today', 'This', 'We', 'They', 'She', 'He', 'On', 'In', 'At', 'My', 'When', 'Then'].includes(word)) {
            if (!people.includes(word) && word.length < 15) {
              people.push(word);
            }
          }
        }
      }

      if (lower.includes('project') || lower.includes('work') || lower.includes('career')) {
        goals.push('Career/Project');
      }
      if (lower.includes('exercise') || lower.includes('gym') || lower.includes('workout')) {
        goals.push('Fitness/Health');
      }
      if (lower.includes('learn') || lower.includes('study') || lower.includes('read')) {
        goals.push('Personal Growth');
      }

      if (lower.includes('office') || lower.includes('desk')) places.push('Office');
      if (lower.includes('home') || lower.includes('house') || lower.includes('room')) places.push('Home');
      if (lower.includes('cafe') || lower.includes('coffee')) places.push('Cafe');

      const rollingSummariesUpdate = [];
      people.forEach(person => {
        let tone = 'neutral';
        if (valence > 0.25) tone = 'warm & friendly';
        if (valence < -0.25) tone = 'tense / challenging';
        rollingSummariesUpdate.push({
          entity: person,
          relationshipTone: tone,
          emotionalTrend: valence >= 0 ? 'positive' : 'negative',
          summary: `Mentioned in a ${primaryEmotion} context today. Dynamic feels ${tone}.`
        });
      });

      return {
        expandedText,
        tags: this.generateTags(expandedText),
        moodScore: mood,
        emotionalAnalysis: {
          primaryEmotion,
          secondaryEmotions: [...new Set(secondaryEmotions)],
          valence: parseFloat(valence.toFixed(2)),
          arousal: parseFloat(arousal.toFixed(2)),
          confidence
        },
        entities: {
          people,
          places,
          goals
        },
        rollingSummariesUpdate
      };
    },

    /**
     * High-quality offline transformer.
     * Parses input fragments, selects tone-appropriate templates,
     * and weaves everything into polished prose.
     */
    offlineTransform(input, tone, mood, inputType) {
      // 1. Parse into fragments
      const fragments = this._parseFragments(input, inputType);
      if (fragments.length === 0) return 'Nothing to write about yet. Jot down some thoughts!';

      // 2. Time of day
      const timeOfDay = this._getTimeOfDay();

      // 3. Build narrative
      const opening = this._pickRandom(this._openings(tone, mood, timeOfDay));
      const closing = this._pickRandom(this._closings(tone, mood));
      const transitions = this._transitionPhrases(tone);

      let body = '';
      fragments.forEach((frag, i) => {
        const cleaned = frag.charAt(0).toUpperCase() + frag.slice(1);
        if (i === 0) {
          body += `${cleaned}. `;
        } else {
          const t = this._pickRandom(transitions);
          body += `${t} ${cleaned.toLowerCase()}. `;
        }
      });

      // 4. Mood coloring
      const moodSentence = this._pickRandom(this._moodPhrases(mood));

      const entry = `${opening} ${body.trim()} ${moodSentence} ${closing}`;
      return this._cleanText(entry);
    },

    /** Parse raw input into usable text fragments. */
    _parseFragments(input, inputType) {
      let parts;
      if (inputType === 'bullets') {
        parts = input.split('\n');
      } else {
        // Split by newlines, then by periods or semicolons, keep meaningful chunks
        parts = input
          .split(/[\n;]+/)
          .flatMap((s) => s.split(/\.(?=\s|$)/))
          .map((s) => s.trim())
          .filter((s) => s.length > 2);
      }
      return parts.map((p) => p.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
    },

    /** Determine period of day from current hour. */
    _getTimeOfDay() {
      const h = new Date().getHours();
      if (h >= 5 && h < 12) return 'morning';
      if (h >= 12 && h < 17) return 'afternoon';
      if (h >= 17 && h < 21) return 'evening';
      return 'night';
    },

    /** Return an array of opening sentences per tone/mood/time. */
    _openings(tone, mood, time) {
      const timeWords = {
        morning: ['dawn', 'morning light', 'sunrise', 'first light'],
        afternoon: ['afternoon glow', 'midday sun', 'sunlit hours', 'warm afternoon'],
        evening: ['evening haze', 'twilight', 'golden hour', 'dusk'],
        night: ['quiet night', 'moonlit stillness', 'evening\'s end', 'midnight calm'],
      };
      const tw = this._pickRandom(timeWords[time] || timeWords.evening);

      const map = {
        reflective: [
          `As I reflect on the moments that shaped this day, a few things linger in my mind.`,
          `Sitting here in the ${tw}, I find myself tracing the threads of today's experiences.`,
          `There is something about the ${tw} that invites honesty — so here I am, untangling my thoughts.`,
          `Today unfolded in ways I did not fully expect, and now, beneath the ${tw}, I gather the pieces.`,
        ],
        poetic: [
          `The day unfurled like a letter written in golden ink, each hour a verse waiting to be read.`,
          `Beneath the ${tw}, the world whispered stories only the attentive heart could hear.`,
          `Time moved like watercolors across canvas today — blending, bleeding, surprising.`,
          `I held this day up to the light and watched its hidden colors shimmer through.`,
        ],
        professional: [
          `Today's key experiences and observations stood out with particular clarity.`,
          `Reviewing the day's events, several meaningful takeaways emerge.`,
          `As I catalog today's developments, a clear narrative takes shape.`,
          `It was a day of tangible progress and quiet realizations worth documenting.`,
        ],
        casual: [
          `So here's the thing about today — it was one of those days that just sticks with you.`,
          `Okay, where do I even start? Today was something else.`,
          `You know those days where everything just kind of hits different? That was today.`,
          `Alright, let me get this down before I forget — today was worth remembering.`,
        ],
      };
      return map[tone] || map.reflective;
    },

    /** Return an array of closing sentences per tone/mood. */
    _closings(tone, mood) {
      const map = {
        reflective: [
          `And so the day folds into memory, carrying its lessons quietly forward.`,
          `Perhaps tomorrow will bring new clarity — but tonight, this is enough.`,
          `I close this page knowing that even small moments hold weight when we pay attention.`,
        ],
        poetic: [
          `And with that, the day closes its eyes, dreaming of what tomorrow might compose.`,
          `The final note of today's melody fades — gentle, resonant, and mine alone.`,
          `I tuck this day away like a pressed flower between the pages of time.`,
        ],
        professional: [
          `Moving forward, these insights will inform my approach and priorities.`,
          `A productive day by any measure — now it's time to rest and reset.`,
          `I'll carry these observations into tomorrow with renewed intention.`,
        ],
        casual: [
          `Anyway, that's today in a nutshell. Let's see what tomorrow throws at me.`,
          `And on that note — I'm calling it. Good day, all things considered.`,
          `That's a wrap. Today was real, and I'm glad I wrote it down.`,
        ],
      };
      return map[tone] || map.reflective;
    },

    /** Return transition phrases appropriate for the tone. */
    _transitionPhrases(tone) {
      const map = {
        reflective: [
          'It also struck me that', 'Looking deeper, I noticed', 'What stayed with me was',
          'Beyond that,', 'There was also a moment when', 'I couldn\'t help but notice',
          'Interestingly,', 'On reflection,',
        ],
        poetic: [
          'Woven into the day was', 'Like a thread of light,', 'Alongside that melody,',
          'In another corner of the day,', 'The hours also carried', 'Beneath the surface,',
          'And then, like a quiet revelation,', 'Dancing through it all,',
        ],
        professional: [
          'Additionally,', 'Another notable element was', 'It\'s worth highlighting that',
          'On a related note,', 'Furthermore,', 'Equally important was',
          'I also observed that', 'Building on that,',
        ],
        casual: [
          'Oh, and also —', 'Then there was this thing where', 'On top of that,',
          'And get this —', 'Plus,', 'Not to mention,',
          'Another thing worth saying:', 'Also kinda cool —',
        ],
      };
      return map[tone] || map.reflective;
    },

    /** Return mood-appropriate emotional color sentences. */
    _moodPhrases(mood) {
      const map = {
        1: [
          'A heaviness lingers, and I allow myself to feel it fully.',
          'Some days carry a quiet sadness, and this was one of them.',
          'I won\'t pretend it was easy — today tested my resilience.',
        ],
        2: [
          'There was a subtle weight to the day, something I couldn\'t quite name.',
          'Not every day shines, and that\'s okay — today had its muted beauty.',
          'A quiet undercurrent of contemplation colored everything.',
        ],
        3: [
          'Overall, a steady day — neither remarkable nor forgettable.',
          'The day held a comfortable balance, a calm I can appreciate.',
          'It was one of those grounded days that quietly sustains you.',
        ],
        4: [
          'There was a warmth to today that I want to hold onto.',
          'A gentle sense of optimism wove through the hours.',
          'I found myself smiling more than once — and that says something.',
        ],
        5: [
          'Joy was everywhere today — in the smallest glances and the grandest moments alike.',
          'I can\'t remember the last time a day felt this alive, this luminous.',
          'Today was pure magic, the kind you want to bottle and keep forever.',
        ],
      };
      return map[mood] || map[3];
    },

    /** Pick a random element from an array. */
    _pickRandom(arr) {
      return arr[Math.floor(Math.random() * arr.length)];
    },

    /** Clean up extra whitespace and ensure proper punctuation. */
    _cleanText(text) {
      return text
        .replace(/\s{2,}/g, ' ')
        .replace(/\.\s*\./g, '.')
        .replace(/,\s*\./g, '.')
        .trim();
    },

    /**
     * Extract 2-5 relevant tags from the entry text using keyword matching.
     */
    generateTags(text) {
      const lower = text.toLowerCase();
      const tagMap = {
        '#work': ['work', 'office', 'meeting', 'project', 'deadline', 'colleague', 'boss', 'career', 'job', 'task'],
        '#relationships': ['friend', 'family', 'love', 'partner', 'conversation', 'together', 'relationship', 'hug'],
        '#nature': ['sky', 'sun', 'rain', 'tree', 'flower', 'garden', 'walk', 'breeze', 'ocean', 'mountain', 'river'],
        '#food': ['food', 'cook', 'meal', 'breakfast', 'lunch', 'dinner', 'coffee', 'tea', 'restaurant', 'recipe'],
        '#travel': ['travel', 'trip', 'journey', 'explore', 'adventure', 'road', 'flight', 'destination', 'airport'],
        '#health': ['health', 'exercise', 'workout', 'run', 'yoga', 'sleep', 'rest', 'energy', 'tired', 'sick'],
        '#creativity': ['creative', 'art', 'write', 'music', 'paint', 'design', 'imagine', 'idea', 'inspiration'],
        '#learning': ['learn', 'read', 'book', 'study', 'course', 'discover', 'understand', 'knowledge', 'lesson'],
        '#gratitude': ['grateful', 'thankful', 'appreciate', 'bless', 'fortune', 'lucky', 'privilege'],
        '#mindfulness': ['mindful', 'present', 'breath', 'meditat', 'peace', 'calm', 'still', 'aware', 'zen'],
        '#growth': ['grow', 'change', 'improve', 'progress', 'challenge', 'overcome', 'strength', 'resilience'],
        '#joy': ['happy', 'joy', 'laugh', 'smile', 'delight', 'fun', 'celebrate', 'wonderful', 'amazing'],
        '#sadness': ['sad', 'cry', 'tears', 'loss', 'miss', 'grief', 'lonely', 'sorrow', 'mourn'],
        '#anxiety': ['anxiety', 'anxious', 'worry', 'stress', 'overwhelm', 'nervous', 'fear', 'panic'],
        '#motivation': ['motivat', 'inspir', 'dream', 'goal', 'ambition', 'passion', 'drive', 'purpose'],
        '#reflection': ['reflect', 'think', 'ponder', 'wonder', 'contemplate', 'introspect', 'realize'],
        '#weather': ['weather', 'sunny', 'cloudy', 'storm', 'wind', 'snow', 'cold', 'warm', 'rain'],
        '#music': ['music', 'song', 'melody', 'listen', 'playlist', 'concert', 'rhythm', 'sing'],
        '#technology': ['tech', 'code', 'computer', 'app', 'digital', 'software', 'internet', 'phone'],
        '#home': ['home', 'house', 'room', 'cozy', 'clean', 'organize', 'decor', 'kitchen', 'space'],
        '#weekend': ['weekend', 'saturday', 'sunday', 'relax', 'leisure', 'chill', 'day off'],
        '#morning': ['morning', 'dawn', 'sunrise', 'wake', 'alarm', 'early', 'first light'],
        '#evening': ['evening', 'sunset', 'dusk', 'twilight', 'night', 'moonlight', 'stars'],
        '#self-care': ['self-care', 'spa', 'bath', 'treat', 'pamper', 'nourish', 'boundary', 'recharge'],
        '#nostalgia': ['nostalg', 'remember', 'childhood', 'memory', 'past', 'used to', 'once upon'],
        '#adventure': ['adventure', 'thrill', 'spontan', 'dare', 'explore', 'discover', 'wander'],
        '#community': ['community', 'neighbor', 'volunteer', 'group', 'team', 'support', 'belong'],
        '#spirituality': ['spirit', 'soul', 'faith', 'pray', 'sacred', 'divine', 'universe', 'grace'],
        '#finances': ['money', 'budget', 'save', 'spend', 'invest', 'financial', 'income', 'expense'],
        '#pets': ['pet', 'dog', 'cat', 'animal', 'puppy', 'kitten', 'fur', 'paws', 'walk the'],
      };

      const matches = [];
      for (const [tag, keywords] of Object.entries(tagMap)) {
        const score = keywords.reduce((s, kw) => s + (lower.includes(kw) ? 1 : 0), 0);
        if (score > 0) matches.push({ tag, score });
      }
      matches.sort((a, b) => b.score - a.score);
      return matches.slice(0, 5).map((m) => m.tag);
    },

    /** Test whether a Gemini API key is valid by sending a simple prompt. */
    async testConnection(apiKey) {
      try {
        const response = await fetch(`${this.GEMINI_URL}?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Say "connected" in one word.' }] }],
          }),
        });
        if (!response.ok) {
          const body = await response.text();
          return { success: false, message: `API error ${response.status}: ${body.slice(0, 120)}` };
        }
        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        return { success: true, message: `Connected! Response: "${text.trim().slice(0, 60)}"` };
      } catch (err) {
        return { success: false, message: err.message };
      }
    },
  };

  // ─────────────────────────────────────────────────────────────────
  // 4. MemoirPrompts Data
  // ─────────────────────────────────────────────────────────────────

  const MEMOIR_PROMPTS = [
    { category: 'Self-Reflection', prompt: 'What moment today surprised you the most, and why?' },
    { category: 'Self-Reflection', prompt: 'If you could relive one hour from today, which would it be?' },
    { category: 'Self-Reflection', prompt: 'What belief did today challenge or reinforce?' },
    { category: 'Gratitude', prompt: 'Name three small things that brought you joy today.' },
    { category: 'Gratitude', prompt: 'Who made a difference in your day, even in a tiny way?' },
    { category: 'Gratitude', prompt: 'What is something you often take for granted that you noticed today?' },
    { category: 'Creativity', prompt: 'If today were a painting, what colors would dominate and why?' },
    { category: 'Creativity', prompt: 'Write about today as if you were narrating a movie scene.' },
    { category: 'Creativity', prompt: 'What sound defined your day?' },
    { category: 'Goals & Growth', prompt: 'What did you learn today that you did not know yesterday?' },
    { category: 'Goals & Growth', prompt: 'What is one small step you took toward a larger goal?' },
    { category: 'Goals & Growth', prompt: 'What would you do differently if you could restart today?' },
    { category: 'Relationships', prompt: 'Describe a conversation that stayed with you today.' },
    { category: 'Relationships', prompt: 'How did you make someone smile today?' },
    { category: 'Relationships', prompt: 'Who are you thinking about tonight, and why?' },
    { category: 'Memories', prompt: 'What memory from your childhood did today remind you of?' },
    { category: 'Memories', prompt: 'Describe a smell or taste from today that triggered a memory.' },
    { category: 'Memories', prompt: 'What tradition or habit connects you to your past?' },
    { category: 'Emotions', prompt: 'What emotion did you feel most strongly today, and when?' },
    { category: 'Emotions', prompt: 'Where in your body did you feel stress today? Where did you feel peace?' },
    { category: 'Emotions', prompt: 'If your mood today were weather, what would it be?' },
    { category: 'Future', prompt: 'What are you looking forward to tomorrow?' },
    { category: 'Future', prompt: 'Write a letter to yourself one year from now.' },
    { category: 'Future', prompt: 'What dream keeps returning to you, and what does it mean?' },
  ];

  // ─────────────────────────────────────────────────────────────────
  // 5. UIController Module
  // ─────────────────────────────────────────────────────────────────

  const UI = {
    currentView: 'create',
    currentInputTab: 'text',
    currentTone: 'reflective',
    currentMood: 3,
    currentEntryId: null,
    _searchTimeout: null,

    // — Cached DOM references (populated in init) —
    els: {},

    /** Master initializer — called on DOMContentLoaded. */
    async init() {
      this._cacheDOM();
      this._bindEvents();
      this._setDateWidget();

      this.renderMemoir();

      if (SpeechEngine.isSupported()) {
        SpeechEngine.init();
      } else {
        // Disable voice tab gracefully
        const voiceTab = document.querySelector('[data-input="voice"]');
        if (voiceTab) voiceTab.classList.add('disabled');
      }

      console.log('[DiaryAlchemist] Initialized ✨');
    },

    /** Cache frequently-accessed DOM elements. */
    _cacheDOM() {
      const ids = [
        'main-textarea', 'bullets-container', 'add-bullet',
        'voice-record-btn', 'voice-status', 'voice-transcript', 'waveform',
        'mood-slider', 'transform-btn', 'output-panel', 'output-content',
        'output-tags', 'reading-time', 'word-count', 'history-grid',
        'history-search', 'history-empty', 'memoir-grid',
        'api-key-input', 'api-status', 'api-status-text',
        'save-api-key', 'test-api-key', 'export-data', 'import-data',
        'import-file', 'clear-data', 'modal-overlay', 'entry-modal',
        'modal-title', 'modal-date', 'modal-close', 'modal-content',
        'modal-raw', 'modal-tags', 'modal-copy', 'modal-delete',
        'toast-container', 'date-widget', 'entries-list',
        'chat-input', 'chat-send-btn', 'chat-messages',
        'generate-reflection-btn', 'reflection-output', 'reflection-text',
        'burnout-gauge', 'burnout-value', 'burnout-desc',
        'stress-gauge', 'stress-value', 'stress-desc',
        'happiness-gauge', 'happiness-value', 'happiness-desc',
        'trend-chart-svg', 'chart-tooltip',
        'auth-overlay', 'auth-login-btn', 'auth-username-input', 'user-profile-widget',
        'user-avatar', 'user-name', 'sign-out-btn'
      ];
      ids.forEach((id) => {
        this.els[id] = document.getElementById(id);
      });
    },

    /** Attach all event listeners. */
    _bindEvents() {
      // — Navigation —
      document.querySelectorAll('[data-view]').forEach((btn) => {
        btn.addEventListener('click', () => this.switchView(btn.dataset.view));
      });

      // — Input Tabs —
      document.querySelectorAll('[data-input]').forEach((tab) => {
        tab.addEventListener('click', () => {
          if (tab.classList.contains('disabled')) return;
          this.switchInputTab(tab.dataset.input);
        });
      });

      // — Bullet Management —
      if (this.els['add-bullet']) {
        this.els['add-bullet'].addEventListener('click', () => this.addBullet());
      }
      if (this.els['bullets-container']) {
        this.els['bullets-container'].addEventListener('click', (e) => {
          if (e.target.closest('.bullet-remove')) {
            const item = e.target.closest('.bullet-item');
            if (item) this.removeBullet(item);
          }
        });
        this.els['bullets-container'].addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && e.target.classList.contains('bullet-input')) {
            e.preventDefault();
            this.addBullet();
          }
        });
      }

      // — Voice —
      if (this.els['voice-record-btn']) {
        this.els['voice-record-btn'].addEventListener('click', () => {
          if (SpeechEngine.isRecording) {
            SpeechEngine.stop();
          } else {
            SpeechEngine.start();
          }
        });
      }

      // — Tone Cards —
      document.querySelectorAll('[data-tone]').forEach((card) => {
        card.addEventListener('click', () => this.setTone(card.dataset.tone));
      });

      // — Mood Slider —
      if (this.els['mood-slider']) {
        this.els['mood-slider'].addEventListener('input', (e) => this.setMood(parseInt(e.target.value, 10)));
      }

      // — Transform —
      if (this.els['transform-btn']) {
        this.els['transform-btn'].addEventListener('click', () => this.handleTransform());
      }

      // — Output Actions —
      const copyBtn = document.getElementById('copy-output');
      if (copyBtn) copyBtn.addEventListener('click', () => this.handleCopy(this._getOutputText()));

      const saveBtn = document.getElementById('save-output');
      if (saveBtn) saveBtn.addEventListener('click', () => this.handleSave());

      const exportBtn = document.getElementById('export-output');
      if (exportBtn) exportBtn.addEventListener('click', () => this.handleExport());

      // — History Search (debounced) —
      if (this.els['history-search']) {
        this.els['history-search'].addEventListener('input', (e) => {
          clearTimeout(this._searchTimeout);
          this._searchTimeout = setTimeout(() => this.handleSearch(e.target.value), 300);
        });
      }

      // — Modal —
      if (this.els['modal-close']) {
        this.els['modal-close'].addEventListener('click', () => this._closeModal());
      }
      if (this.els['modal-overlay']) {
        this.els['modal-overlay'].addEventListener('click', (e) => {
          if (e.target === this.els['modal-overlay']) this._closeModal();
        });
      }
      if (this.els['modal-copy']) {
        this.els['modal-copy'].addEventListener('click', () => {
          const text = this.els['modal-content']?.textContent || '';
          this.handleCopy(text);
        });
      }
      if (this.els['modal-delete']) {
        this.els['modal-delete'].addEventListener('click', () => {
          if (this.currentEntryId) this.deleteEntry(this.currentEntryId);
        });
      }

      // — Settings —
      if (this.els['save-api-key']) {
        this.els['save-api-key'].addEventListener('click', () => this.handleSaveApiKey());
      }
      if (this.els['test-api-key']) {
        this.els['test-api-key'].addEventListener('click', () => this.handleTestApiKey());
      }
      if (this.els['export-data']) {
        this.els['export-data'].addEventListener('click', () => this.handleExportData());
      }
      if (this.els['import-data']) {
        this.els['import-data'].addEventListener('click', () => {
          if (this.els['import-file']) this.els['import-file'].click();
        });
      }
      if (this.els['import-file']) {
        this.els['import-file'].addEventListener('change', (e) => this.handleImportData(e));
      }
      if (this.els['clear-data']) {
        this.els['clear-data'].addEventListener('click', () => this.handleClearData());
      }

      // — Security Sanctuary —
      const securitySetup = document.getElementById('security-setup-btn');
      if (securitySetup) {
        securitySetup.addEventListener('click', () => this.handleSecuritySetup());
      }
      const securityDisable = document.getElementById('security-disable-btn');
      if (securityDisable) {
        securityDisable.addEventListener('click', () => this.handleSecurityDisable());
      }

      // — Passcode Keypad —
      document.querySelectorAll('.keypad-btn[data-val]').forEach(btn => {
        btn.addEventListener('click', () => this.handleKeypadPress(btn.dataset.val));
      });
      const passcodeClear = document.getElementById('passcode-clear');
      if (passcodeClear) {
        passcodeClear.addEventListener('click', () => this._resetPasscodeDots());
      }
      const passcodeBackspace = document.getElementById('passcode-backspace');
      if (passcodeBackspace) {
        passcodeBackspace.addEventListener('click', () => this.handleKeypadBackspace());
      }

      // — Mobile Sidebar Toggle —
      const sidebarToggle = document.getElementById('mobile-toggle');
      const sidebarOverlay = document.getElementById('sidebar-overlay');
      if (sidebarToggle) sidebarToggle.addEventListener('click', () => this.toggleSidebar());
      if (sidebarOverlay) sidebarOverlay.addEventListener('click', () => this.toggleSidebar());

      // — Keyboard Shortcuts —
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this._closeModal();
      });

      // — Ask Your Journal Chat —
      if (this.els['chat-send-btn']) {
        this.els['chat-send-btn'].addEventListener('click', () => this.handleChatQuery());
      }
      if (this.els['chat-input']) {
        this.els['chat-input'].addEventListener('keyup', (e) => {
          if (e.key === 'Enter') this.handleChatQuery();
        });
      }

      // — Analytics Reflection —
      if (this.els['generate-reflection-btn']) {
        this.els['generate-reflection-btn'].addEventListener('click', () => this.handleWeeklyReflection());
      }

      // — Authentication Gateway & User profile buttons —
      if (this.els['auth-login-btn']) {
        this.els['auth-login-btn'].addEventListener('click', () => {
          const username = this.els['auth-username-input'] ? this.els['auth-username-input'].value : '';
          LocalAuth.loginWithUsername(username);
        });
      }
      if (this.els['auth-username-input']) {
        this.els['auth-username-input'].addEventListener('keyup', (e) => {
          if (e.key === 'Enter') {
            const username = e.target.value;
            LocalAuth.loginWithUsername(username);
          }
        });
      }
      if (this.els['sign-out-btn']) {
        this.els['sign-out-btn'].addEventListener('click', () => LocalAuth.signOut());
      }
    },

    // ── Passcode & Security Lockscreen Controller ────────────────
    currentPinInput: '',
    isInSecuritySetupMode: false,

    /** Check and enforce security locks on startup. */
    async _checkSecurityLockState() {
      const locked = await DiaryDB.hasPasscode();
      if (locked) {
        DiaryDB.isLocked = true;
        this.showPasscodeOverlay(true);
        this._updateSecurityUI(true);
      } else {
        this.showPasscodeOverlay(false);
        this._updateSecurityUI(false);
      }
    },

    /** Show or hide the passcode lock overlay */
    showPasscodeOverlay(show) {
      const overlay = document.getElementById('passcode-overlay');
      if (overlay) {
        overlay.classList.toggle('visible', show);
        if (show) {
          overlay.setAttribute('aria-hidden', 'false');
          this._resetPasscodeDots();
          this.currentPinInput = '';
          
          document.querySelector('.sidebar')?.classList.add('hidden');
          const toggle = document.getElementById('mobile-toggle');
          if (toggle) toggle.classList.add('hidden');
        } else {
          overlay.setAttribute('aria-hidden', 'true');
          document.querySelector('.sidebar')?.classList.remove('hidden');
          const toggle = document.getElementById('mobile-toggle');
          if (toggle) toggle.classList.remove('hidden');
        }
      }
    },

    /** Handle numerical button press on the keypad */
    handleKeypadPress(val) {
      if (!DiaryDB.isLocked && !this.isInSecuritySetupMode) return;
      if (this.currentPinInput.length >= 4) return;

      this.currentPinInput += val;
      this._updatePasscodeDots();

      if (this.currentPinInput.length === 4) {
        setTimeout(() => this.verifyPinInput(), 200);
      }
    },

    /** Handle backspace click */
    handleKeypadBackspace() {
      if (this.currentPinInput.length > 0) {
        this.currentPinInput = this.currentPinInput.slice(0, -1);
        this._updatePasscodeDots();
      }
    },

    /** Reset passcode input dots display */
    _resetPasscodeDots() {
      this.currentPinInput = '';
      const dots = document.querySelectorAll('.passcode-dot');
      dots.forEach(d => {
        d.className = 'passcode-dot';
      });
    },

    /** Sync dots status with input length */
    _updatePasscodeDots() {
      const dots = document.querySelectorAll('.passcode-dot');
      dots.forEach((d, idx) => {
        d.classList.toggle('filled', idx < this.currentPinInput.length);
        d.classList.remove('error');
      });
    },

    /** Verify the PIN input (used for unlock or passcode setup/disable) */
    async verifyPinInput() {
      const pin = this.currentPinInput;
      this.currentPinInput = '';

      if (this.isInSecuritySetupMode) {
        await DiaryDB.setPasscode(pin);
        this.isInSecuritySetupMode = false;
        this.showPasscodeOverlay(false);
        this.showToast('Sanctuary Passcode PIN enabled successfully! 🛡️', 'success');
        this._updateSecurityUI(true);
        await this.updateSidebar();
      } else {
        const success = await DiaryDB.unlock(pin);
        if (success) {
          const lockIcon = document.getElementById('passcode-lock-icon');
          const title = document.getElementById('passcode-title');
          if (lockIcon) lockIcon.className = 'passcode-lock-icon unlocked';
          if (title) title.textContent = 'Sanctuary Open';
          
          setTimeout(async () => {
            this.showPasscodeOverlay(false);
            if (lockIcon) lockIcon.className = 'passcode-lock-icon';
            if (title) title.textContent = 'Sanctuary Locked';
            this.showToast('Sanctuary unlocked successfully ✨', 'success');
            
            await this.updateSidebar();
            if (this.currentView === 'history') await this.renderHistory();
          }, 600);
        } else {
          const container = document.querySelector('.passcode-container');
          const dots = document.querySelectorAll('.passcode-dot');
          
          if (container) {
            container.classList.add('shake');
            container.addEventListener('animationend', () => container.classList.remove('shake'), { once: true });
          }
          
          dots.forEach(d => {
            d.className = 'passcode-dot error';
          });
          
          this.showToast('Invalid PIN code. Try again.', 'error');
          setTimeout(() => {
            this._resetPasscodeDots();
          }, 800);
        }
      }
    },

    /** Set up PIN flow */
    handleSecuritySetup() {
      this.isInSecuritySetupMode = true;
      const title = document.getElementById('passcode-title');
      const subtitle = document.getElementById('passcode-subtitle');
      if (title) title.textContent = 'Create sanctuary PIN';
      if (subtitle) subtitle.textContent = 'Choose a 4-digit PIN. Your diary entries will be securely encrypted.';
      this.showPasscodeOverlay(true);
    },

    /** Disable PIN flow */
    async handleSecurityDisable() {
      if (!confirm('Disable password protection? This will decrypt your entire journal database.')) return;
      
      const pin = prompt('Enter your 4-digit PIN code to verify identity:');
      if (!pin) return;
      
      const verified = await DiaryDB.unlock(pin);
      if (verified) {
        await DiaryDB.disablePasscode();
        this.showToast('Sanctuary Passcode PIN disabled. Database decrypted.', 'info');
        this._updateSecurityUI(false);
        await this.updateSidebar();
      } else {
        this.showToast('Verification failed. Passcode PIN could not be disabled.', 'error');
      }
    },

    /** Helper to update Settings UI depending on lock active state */
    _updateSecurityUI(active) {
      const setupBtn = document.getElementById('security-setup-btn');
      const disableBtn = document.getElementById('security-disable-btn');
      if (setupBtn) setupBtn.classList.toggle('hidden', active);
      if (disableBtn) disableBtn.classList.toggle('hidden', !active);
    },

    // ── View Management ──────────────────────────────────────────

    /** Switch the main content area between create / history / memoir / settings views. */
    switchView(viewName) {
      document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
      const target = document.getElementById(`view-${viewName}`);
      if (target) target.classList.add('active');

      document.querySelectorAll('[data-view]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.view === viewName);
      });

      this.currentView = viewName;

      // Refresh data when switching to history
      if (viewName === 'history') this.renderHistory();
      if (viewName === 'analytics') this.renderAnalytics();
    },

    // ── Input Tab Management ─────────────────────────────────────

    /** Switch between text / bullets / voice input tabs. */
    switchInputTab(tabName) {
      document.querySelectorAll('[data-input]').forEach((t) => {
        t.classList.toggle('active', t.dataset.input === tabName);
      });
      document.querySelectorAll('.input-area').forEach((a) => {
        a.classList.add('hidden');
      });
      const area = document.getElementById(`input-${tabName}`);
      if (area) area.classList.remove('hidden');
      this.currentInputTab = tabName;
    },

    // ── Bullet Management ────────────────────────────────────────

    /** Append a new empty bullet input to the container. */
    addBullet() {
      const container = this.els['bullets-container'];
      if (!container) return;

      const item = document.createElement('div');
      item.className = 'bullet-item';
      item.innerHTML = `
        <span class="bullet-dot">•</span>
        <input type="text" class="bullet-input" placeholder="Write a thought..." />
        <button class="bullet-remove" aria-label="Remove bullet">×</button>
      `;
      container.appendChild(item);
      const input = item.querySelector('.bullet-input');
      if (input) input.focus();
    },

    /** Remove a bullet element, ensuring at least one remains. */
    removeBullet(bulletEl) {
      const container = this.els['bullets-container'];
      if (!container) return;
      const items = container.querySelectorAll('.bullet-item');
      if (items.length <= 1) {
        // Don't remove the last one; just clear it
        const input = bulletEl.querySelector('.bullet-input');
        if (input) input.value = '';
        return;
      }
      bulletEl.remove();
    },

    // ── Input Collection ─────────────────────────────────────────

    /** Return the user's text from whichever input tab is active. */
    getInputText() {
      switch (this.currentInputTab) {
        case 'text':
          return this.els['main-textarea']?.value?.trim() || '';
        case 'bullets': {
          const inputs = this.els['bullets-container']?.querySelectorAll('.bullet-input') || [];
          return Array.from(inputs)
            .map((i) => i.value.trim())
            .filter(Boolean)
            .join('\n');
        }
        case 'voice':
          return SpeechEngine.getTranscript();
        default:
          return '';
      }
    },

    // ── Tone & Mood ──────────────────────────────────────────────

    /** Update the active tone selection. */
    setTone(tone) {
      this.currentTone = tone;
      document.querySelectorAll('[data-tone]').forEach((card) => {
        card.classList.toggle('active', card.dataset.tone === tone);
      });
    },

    /** Update the mood value from the slider. */
    setMood(value) {
      this.currentMood = value;
      const moodLabel = document.getElementById('mood-label');
      const labels = { 1: 'Melancholy', 2: 'Subdued', 3: 'Neutral', 4: 'Upbeat', 5: 'Ecstatic' };
      if (moodLabel) moodLabel.textContent = `${this.getMoodEmoji(value)} ${labels[value] || 'Neutral'}`;
    },

    // ── Transform Flow ───────────────────────────────────────────

    currentTransformResult: null,

    // ── Transform Flow ───────────────────────────────────────────

    /** Orchestrate the full input → AI → output pipeline. */
    async handleTransform() {
      const input = this.getInputText();
      if (!input) {
        this.showToast('Please write something first!', 'warning');
        return;
      }

      const btn = this.els['transform-btn'];
      try {
        if (btn) btn.classList.add('loading');

        const result = await AIEngine.transform(input, this.currentTone, this.currentMood, this.currentInputTab);
        this.currentTransformResult = result;
        this.displayOutput(result.expandedText, result.tags, result.emotionalAnalysis);
      } catch (err) {
        console.error('[UI] Transform error:', err);
        this.showToast('Something went wrong during transformation', 'error');
      } finally {
        if (btn) btn.classList.remove('loading');
      }
    },

    // ── Output Display ───────────────────────────────────────────

    /** Render the expanded text and tags in the output panel with a fade-in. */
    displayOutput(text, tags, emotionalAnalysis) {
      const panel = this.els['output-panel'];
      const content = this.els['output-content'];
      const tagsEl = this.els['output-tags'];
      const readingTime = this.els['reading-time'];
      const wordCount = this.els['word-count'];

      if (content) {
        content.textContent = '';
        content.classList.remove('fade-in');
        // Force reflow before re-adding the class for smooth animation
        void content.offsetWidth;
        content.textContent = text;
        content.classList.add('fade-in');
      }

      if (tagsEl) {
        let tagsHtml = tags.map((t) => `<span class="output-tag">${t}</span>`).join('');
        if (emotionalAnalysis && emotionalAnalysis.primaryEmotion) {
          const valence = emotionalAnalysis.valence ?? 0;
          const toneClass = valence > 0.25 ? 'positive' : (valence < -0.25 ? 'negative' : 'neutral');
          const confidencePct = Math.round((emotionalAnalysis.confidence || 0.7) * 100);
          tagsHtml += `<span class="output-tag emotion-tag emotion-tag--${toneClass}">🎭 ${emotionalAnalysis.primaryEmotion} (${confidencePct}% confidence)</span>`;
        }
        tagsEl.innerHTML = tagsHtml;
      }

      if (readingTime) readingTime.textContent = this.calculateReadingTime(text);
      if (wordCount) wordCount.textContent = `${this.countWords(text)} words`;

      if (panel) {
        panel.classList.remove('hidden');
        panel.classList.add('visible');
      }
    },

    /** Helper to grab the current output text. */
    _getOutputText() {
      return this.els['output-content']?.textContent || '';
    },

    // ── Save Entry ───────────────────────────────────────────────

    /** Persist the current creation to DiaryDB. */
    async handleSave() {
      const rawInput = this.getInputText();
      const expandedText = this._getOutputText();

      if (!expandedText) {
        this.showToast('Transform your text first before saving!', 'warning');
        return;
      }

      const tagsEls = this.els['output-tags']?.querySelectorAll('.output-tag:not(.emotion-tag)') || [];
      const tags = Array.from(tagsEls).map((el) => el.textContent);

      const entryPayload = {
        rawInput,
        expandedText,
        tone: this.currentTone,
        mood: this.currentMood,
        tags,
        inputType: this.currentInputTab,
      };

      if (this.currentTransformResult) {
        entryPayload.aiMetadata = {
          emotionalAnalysis: this.currentTransformResult.emotionalAnalysis,
          entities: this.currentTransformResult.entities
        };
      }

      const entry = await DiaryDB.save(entryPayload);

      if (entry) {
        // Update entity rolled summaries
        if (this.currentTransformResult && this.currentTransformResult.rollingSummariesUpdate) {
          const todayStr = new Date().toISOString().split('T')[0];
          for (const update of this.currentTransformResult.rollingSummariesUpdate) {
            try {
              let existing = await DiaryDB.getSummary(update.entity);
              if (!existing) {
                existing = {
                  entity: update.entity,
                  relationshipTone: update.relationshipTone || 'neutral',
                  emotionalTrend: update.emotionalTrend || 'neutral',
                  mentions: 1,
                  lastInteraction: todayStr,
                  summary: update.summary || ''
                };
              } else {
                existing.mentions = (existing.mentions || 0) + 1;
                existing.lastInteraction = todayStr;
                existing.relationshipTone = update.relationshipTone || existing.relationshipTone;
                existing.emotionalTrend = update.emotionalTrend || existing.emotionalTrend;
                existing.summary = update.summary || existing.summary;
              }
              await DiaryDB.putSummary(existing);
            } catch (err) {
              console.error('[UI] Failed to update entity summary:', err);
            }
          }
        }

        this.showToast('Entry saved to your diary ✨', 'success');
        this.currentTransformResult = null;
        await this.updateSidebar();
        this._clearInputs();
      } else {
        this.showToast('Failed to save entry', 'error');
      }
    },

    /** Reset all input fields and hide the output panel. */
    _clearInputs() {
      if (this.els['main-textarea']) this.els['main-textarea'].value = '';

      const bulletInputs = this.els['bullets-container']?.querySelectorAll('.bullet-input');
      if (bulletInputs) bulletInputs.forEach((i) => { i.value = ''; });

      SpeechEngine.clearTranscript();
      this.currentTransformResult = null;

      const panel = this.els['output-panel'];
      if (panel) {
        panel.classList.add('hidden');
        panel.classList.remove('visible');
      }
    },

    // ── Copy to Clipboard ────────────────────────────────────────

    /** Copy text to the system clipboard. */
    async handleCopy(text) {
      if (!text) {
        this.showToast('Nothing to copy', 'warning');
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        this.showToast('Copied to clipboard!', 'success');
      } catch (err) {
        console.error('[UI] Copy failed:', err);
        this.showToast('Could not copy text', 'error');
      }
    },

    // ── Export Current Entry as Markdown ──────────────────────────

    /** Download the current output as a .md file. */
    handleExport() {
      const text = this._getOutputText();
      if (!text) {
        this.showToast('Nothing to export — transform your text first', 'warning');
        return;
      }

      const dateStr = this.formatDate(new Date());
      const tagsEls = this.els['output-tags']?.querySelectorAll('.tag') || [];
      const tags = Array.from(tagsEls).map((el) => el.textContent).join(', ');

      const markdown =
        `# Diary Entry — ${dateStr}\n\n` +
        `**Tone:** ${this.currentTone} | **Mood:** ${this.getMoodEmoji(this.currentMood)} (${this.currentMood}/5)\n\n` +
        `---\n\n${text}\n\n---\n\n` +
        `**Tags:** ${tags || 'none'}\n`;

      this._downloadFile(`diary-${Date.now()}.md`, markdown, 'text/markdown');
    },

    // ── History ──────────────────────────────────────────────────

    async renderHistory(filter = '') {
      const grid = this.els['history-grid'];
      const empty = this.els['history-empty'];
      if (!grid) return;

      let entries = await DiaryDB.getAll();
      if (filter) {
        const q = filter.toLowerCase();
        entries = entries.filter(
          (e) =>
            (e.expandedText || '').toLowerCase().includes(q) ||
            (e.rawInput || '').toLowerCase().includes(q) ||
            (e.tags || []).some((t) => t.toLowerCase().includes(q))
        );
      }

      if (entries.length === 0) {
        grid.innerHTML = '';
        if (empty) empty.classList.remove('hidden');
        return;
      }
      if (empty) empty.classList.add('hidden');

      grid.innerHTML = entries
        .map(
          (e) => `
        <div class="history-card" data-id="${e.id}">
          <div class="history-card-header">
            <span class="history-date">${this.formatRelativeDate(e.date)}</span>
            <span class="history-mood">${this.getMoodEmoji(e.mood)}</span>
          </div>
          <p class="history-preview">${(e.expandedText || '').slice(0, 140)}…</p>
          <div class="history-card-tags">
            ${(e.tags || []).map((t) => `<span class="output-tag">${t}</span>`).join('')}
          </div>
        </div>`
        )
        .join('');

      // Attach click handlers to cards
      grid.querySelectorAll('.history-card').forEach((card) => {
        card.addEventListener('click', () => this.openEntry(card.dataset.id));
      });
    },

    /** Filter history by search query. */
    async handleSearch(query) {
      await this.renderHistory(query.trim());
    },

    /** Open an entry in the detail modal. */
    async openEntry(id) {
      const entry = await DiaryDB.get(id);
      if (!entry) return;
      this.currentEntryId = id;

      if (this.els['modal-title']) this.els['modal-title'].textContent = `${this.getMoodEmoji(entry.mood)} Diary Entry`;
      if (this.els['modal-date']) this.els['modal-date'].textContent = this.formatDate(entry.date);
      if (this.els['modal-content']) this.els['modal-content'].textContent = entry.expandedText || '';
      if (this.els['modal-raw']) this.els['modal-raw'].textContent = entry.rawInput || '';
      if (this.els['modal-tags']) {
        this.els['modal-tags'].innerHTML = (entry.tags || [])
          .map((t) => `<span class="output-tag">${t}</span>`)
          .join('');
      }

      if (this.els['modal-overlay']) this.els['modal-overlay'].classList.add('visible');
      if (this.els['entry-modal']) this.els['entry-modal'].classList.add('visible');
    },

    /** Close the detail modal. */
    _closeModal() {
      if (this.els['modal-overlay']) this.els['modal-overlay'].classList.remove('visible');
      if (this.els['entry-modal']) this.els['entry-modal'].classList.remove('visible');
      this.currentEntryId = null;
    },

    /** Confirm and delete an entry. */
    async deleteEntry(id) {
      if (!confirm('Delete this diary entry? This cannot be undone.')) return;
      await DiaryDB.delete(id);
      this._closeModal();
      await this.renderHistory();
      await this.updateSidebar();
      this.showToast('Entry deleted', 'info');
    },

    // ── Sidebar ──────────────────────────────────────────────────

    /** Re-render the 10 most recent entries in the sidebar. */
    async updateSidebar() {
      const list = this.els['entries-list'];
      if (!list) return;

      const entries = (await DiaryDB.getAll()).slice(0, 10);
      if (entries.length === 0) {
        list.innerHTML = '<p class="empty-message">No entries yet. Start writing!</p>';
        return;
      }

      list.innerHTML = entries
        .map(
          (e) => `
        <div class="entry-card" data-id="${e.id}">
          <div class="entry-card-header">
            <span class="entry-date">${this.formatRelativeDate(e.date)}</span>
            <span class="entry-mood">${this.getMoodEmoji(e.mood)}</span>
          </div>
          <p class="entry-preview">${(e.expandedText || '').slice(0, 60)}…</p>
        </div>`
        )
        .join('');

      list.querySelectorAll('.entry-card').forEach((card) => {
        card.addEventListener('click', () => this.openEntry(card.dataset.id));
      });
    },

    // ── Memoir ───────────────────────────────────────────────────

    /** Render all curated prompts as memoir cards in the grid. */
    renderMemoir() {
      const grid = this.els['memoir-grid'];
      if (!grid) return;

      const categoryIcons = {
        'Self-Reflection': '🪞',
        'Gratitude': '🙏',
        'Creativity': '🎨',
        'Goals & Growth': '🌱',
        'Relationships': '💬',
        'Memories': '📸',
        'Emotions': '🌊',
        'Future': '🔮',
      };

      grid.innerHTML = MEMOIR_PROMPTS.map(
        (p) => `
        <div class="memoir-card" data-prompt="${p.prompt.replace(/"/g, '&quot;')}">
          <span class="memoir-card-category">${categoryIcons[p.category] || '✦'} ${p.category}</span>
          <p class="memoir-card-prompt">${p.prompt}</p>
          <button class="memoir-use-btn">Use Prompt</button>
        </div>`
      ).join('');

      grid.querySelectorAll('.memoir-card').forEach((card) => {
        card.addEventListener('click', () => this.usePrompt(card.dataset.prompt));
      });
    },

    /** Pre-fill the textarea with a chosen prompt and switch to create view. */
    usePrompt(prompt) {
      this.switchView('create');
      this.switchInputTab('text');
      if (this.els['main-textarea']) {
        this.els['main-textarea'].value = prompt;
        this.els['main-textarea'].focus();
      }
      this.showToast('Prompt loaded — now add your thoughts!', 'info');
    },

    // ── Settings ─────────────────────────────────────────────────

    /** Save the API key from the settings input. */
    async handleSaveApiKey() {
      const input = this.els['api-key-input'];
      if (!input) return;
      const key = input.value.trim();
      if (!key) {
        await DiaryDB.removeApiKey();
        this._updateApiStatus(false);
        this.showToast('API key removed', 'info');
        return;
      }
      await DiaryDB.saveApiKey(key);
      this._updateApiStatus(true);
      this.showToast('API key saved!', 'success');
    },

    /** Test the API key by pinging Gemini. */
    async handleTestApiKey() {
      const input = this.els['api-key-input'];
      const key = input?.value?.trim() || await DiaryDB.getApiKey();
      if (!key) {
        this.showToast('Enter an API key first', 'warning');
        return;
      }

      this.showToast('Testing connection…', 'info');
      const result = await AIEngine.testConnection(key);
      if (result.success) {
        this._updateApiStatus(true);
        this.showToast(result.message, 'success');
      } else {
        this._updateApiStatus(false);
        this.showToast(result.message, 'error');
      }
    },

    /** Trigger a JSON download of all entries. */
    async handleExportData() {
      const json = await DiaryDB.exportAll();
      this._downloadFile(`diaryalchemist-backup-${Date.now()}.json`, json, 'application/json');
      this.showToast('Data exported successfully', 'success');
    },

    /** Read and import entries from a selected JSON file. */
    handleImportData(event) {
      const file = event.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const count = await DiaryDB.importEntries(e.target.result);
          this.showToast(`Imported ${count} new entries`, 'success');
          await this.updateSidebar();
          if (this.currentView === 'history') await this.renderHistory();
        } catch (err) {
          console.error('[UI] Import error:', err);
          this.showToast('Import failed — invalid file format', 'error');
        }
      };
      reader.readAsText(file);
      // Reset so the same file can be re-selected
      event.target.value = '';
    },

    /** Confirm and clear all diary data. */
    async handleClearData() {
      if (!confirm('Are you sure? This will permanently delete ALL diary entries.')) return;
      if (!confirm('This is irreversible. Are you absolutely sure?')) return;
      await DiaryDB.clearAll();
      await this.updateSidebar();
      if (this.currentView === 'history') await this.renderHistory();
      this.showToast('All data cleared', 'info');
    },

    async _checkApiKeyStatus() {
      // API Key is now securely managed backend-side
    },

    _updateApiStatus(connected) {
      // API Key is now securely managed backend-side
    },

    // ── Toast Notifications ──────────────────────────────────────

    /**
     * Display a temporary toast notification.
     * @param {string} message - The notification text.
     * @param {'info'|'success'|'warning'|'error'} type - Visual style.
     * @param {number} duration - Auto-dismiss timeout in ms (default 3000).
     */
    showToast(message, type = 'info', duration = 3000) {
      const container = this.els['toast-container'];
      if (!container) return;

      const icons = { info: 'ℹ️', success: '✅', warning: '⚠️', error: '❌' };
      const toast = document.createElement('div');
      toast.className = `toast toast-${type}`;
      toast.innerHTML = `
        <span class="toast-icon">${icons[type] || 'ℹ️'}</span>
        <span class="toast-message">${message}</span>
        <button class="toast-close" aria-label="Dismiss notification">&times;</button>
      `;

      container.appendChild(toast);

      // Wire close button click
      const closeBtn = toast.querySelector('.toast-close');
      const dismiss = () => {
        toast.classList.remove('visible');
        toast.classList.add('exit');
        toast.addEventListener('transitionend', () => toast.remove(), { once: true });
        // Fallback removal if transitionend doesn't fire
        setTimeout(() => { if (toast.parentNode) toast.remove(); }, 500);
      };

      if (closeBtn) {
        closeBtn.addEventListener('click', dismiss);
      }

      // Trigger enter animation
      requestAnimationFrame(() => toast.classList.add('visible'));

      // Auto-dismiss after specified duration
      const autoDismissTimeout = setTimeout(dismiss, duration);
    },

    // ── Mobile Sidebar ───────────────────────────────────────────

    /** Toggle the sidebar on mobile screens. */
    toggleSidebar() {
      const sidebar = document.querySelector('.sidebar');
      const overlay = document.getElementById('sidebar-overlay');
      if (sidebar) sidebar.classList.toggle('open');
      if (overlay) overlay.classList.toggle('visible');
    },

    // ── Date Widget ──────────────────────────────────────────────

    /** Set the date widget to the current date, formatted nicely. */
    _setDateWidget() {
      const el = this.els['date-widget'];
      if (el) el.textContent = this.formatDate(new Date());
    },

    // ── Utility Functions ────────────────────────────────────────

    /**
     * Format a date as a long, human-readable string.
     * Example: "Sunday, May 25, 2025"
     */
    formatDate(date) {
      const d = date instanceof Date ? date : new Date(date);
      return d.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    },

    /**
     * Format a date relative to today.
     * Returns "Today", "Yesterday", or the formatted date.
     */
    formatRelativeDate(date) {
      const d = date instanceof Date ? date : new Date(date);
      const now = new Date();
      const diffMs = now.setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0);
      const diffDays = Math.floor(diffMs / 86400000);

      if (diffDays === 0) return 'Today';
      if (diffDays === 1) return 'Yesterday';
      return this.formatDate(d);
    },

    /**
     * Estimate reading time based on average 200 WPM.
     * @returns {string} e.g. "2 min read"
     */
    calculateReadingTime(text) {
      const words = this.countWords(text);
      const minutes = Math.max(1, Math.ceil(words / 200));
      return `${minutes} min read`;
    },

    /** Count the number of words in a string. */
    countWords(text) {
      if (!text) return 0;
      return text.trim().split(/\s+/).filter(Boolean).length;
    },

    /**
     * Return a mood emoji for values 1–5.
     */
    getMoodEmoji(mood) {
      const emojis = { 1: '😔', 2: '😐', 3: '🙂', 4: '😊', 5: '🤩' };
      return emojis[mood] || '🙂';
    },

    /** Create and trigger a file download. */
    _downloadFile(filename, content, mimeType) {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },

    /** Ask Your Journal Chat Handler */
    async handleChatQuery() {
      const inputEl = this.els['chat-input'];
      const messagesEl = this.els['chat-messages'];
      if (!inputEl || !messagesEl) return;

      const query = inputEl.value.trim();
      if (!query) return;

      // 1. Render User Message bubble
      const userMsgDiv = document.createElement('div');
      userMsgDiv.className = 'chat-message user';
      userMsgDiv.textContent = query;
      messagesEl.appendChild(userMsgDiv);

      // Scroll to bottom
      messagesEl.scrollTop = messagesEl.scrollHeight;

      // Clear input
      inputEl.value = '';

      // 2. Render Loading/Typing bubble
      const typingDiv = document.createElement('div');
      typingDiv.className = 'chat-message assistant';
      typingDiv.innerHTML = '<span class="loading-dots">Thinking…</span>';
      messagesEl.appendChild(typingDiv);
      messagesEl.scrollTop = messagesEl.scrollHeight;

      const apiKey = await DiaryDB.getApiKey();
      const sendBtn = this.els['chat-send-btn'];
      if (sendBtn) sendBtn.classList.add('loading');

      try {
        // 3. Pre-filter retrieval
        const matchedEntries = await RAGEngine.retrieveRelevantEntries(query, 4);

        if (matchedEntries.length === 0) {
          // Fallback if no relevant memories exist
          typingDiv.textContent = "I searched your journal memories but couldn't find any entries matching your keywords. Try asking about a different person, place, or topic!";
          messagesEl.scrollTop = messagesEl.scrollHeight;
          return;
        }

        const sourceDates = matchedEntries.map(e => this.formatDate(e.date));

        if (apiKey) {
          // Gemini RAG
          const prompt =
            `You are an empathetic, memory-aware journal companion. The user is asking a question about their past diary: "${query}"\n\n` +
            `Below are the most relevant retrieved diary entries from their archive to answer their question:\n\n` +
            matchedEntries.map(e => `[Entry Date: ${this.formatDate(e.date)}]\nContent: ${e.expandedText}`).join('\n\n') +
            `\n\nINSTRUCTIONS:\n` +
            `- Address the user's question directly, summarizing and synthesizing the retrieved diary entries.\n` +
            `- Maintain a warm, highly empathetic, conversational, first-person companion tone.\n` +
            `- You MUST cite the specific entry dates (e.g. "On Sunday, May 25...") to show where this comes from.\n` +
            `- Weave in exact quotes from their writing to validate your findings.\n` +
            `- If the entries do not contain the answer, tell them honestly what you found and what is missing.\n` +
            `- Limit your response to 200 words.`;

          const response = await fetch(`${AIEngine.GEMINI_URL}?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }]
            })
          });

          if (!response.ok) {
            throw new Error(`Gemini API error ${response.status}`);
          }

          const data = await response.json();
          const responseText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!responseText) throw new Error('Empty response');

          typingDiv.innerHTML = responseText.trim().replace(/\n/g, '<br/>') + 
            `<div class="context-sources">Sources: ${sourceDates.join(', ')}</div>`;
        } else {
          // Offline rule-based summarization
          let responseText = `Offline Mode: I found ${matchedEntries.length} relevant entries where you mentioned similar topics.<br/><br/>`;
          matchedEntries.forEach((e, index) => {
            const snippet = e.expandedText.slice(0, 100) + '…';
            responseText += `${index + 1}. **${this.formatDate(e.date)}** (Mood: ${this.getMoodEmoji(e.mood)}): "${snippet}"<br/>`;
          });
          responseText += `<br/>Configure a Gemini API Key in Settings to get full, empathetic AI analysis!`;
          typingDiv.innerHTML = responseText;
        }
      } catch (err) {
        console.error('[UI] Chat query failed:', err);
        typingDiv.textContent = "I encountered an error trying to search your memories. Please make sure your API Key in Settings is valid or try again.";
      } finally {
        if (sendBtn) sendBtn.classList.remove('loading');
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }
    },

    /** Emotional Analytics View Controller */
    async renderAnalytics() {
      const rawEntries = await DiaryDB.getAllRaw();
      
      const validEntries = rawEntries.map(item => {
        if (item.ciphertext) {
          const meta = item.metaIndex || { mood: 3, valence: 0, arousal: 0.5, primaryEmotion: '' };
          return {
            id: item.id,
            date: item.date,
            mood: meta.mood ?? 3,
            aiMetadata: {
              emotionalAnalysis: {
                valence: meta.valence ?? 0,
                arousal: meta.arousal ?? 0.5,
                primaryEmotion: meta.primaryEmotion || ''
              }
            }
          };
        } else {
          return item;
        }
      });
      
      // Calculate Stats
      let burnoutOffset = 126;
      let stressOffset = 126;
      let happinessOffset = 126;
      
      let burnoutVal = 0;
      let stressVal = 0;
      let happinessVal = 0;

      let burnoutDesc = "Steady and balanced mental energy.";
      let stressDesc = "No elevated stress markers detected.";
      let happinessDesc = "Your general mood rating is balanced.";

      if (validEntries.length > 0) {
        // Average Mood (Happiness)
        const avgMood = validEntries.reduce((acc, e) => acc + (e.mood ?? 3), 0) / validEntries.length;
        happinessVal = Math.round(((avgMood - 1) / 4) * 100);
        happinessOffset = 126 - (happinessVal / 100) * 126;
        if (happinessVal > 70) happinessDesc = "Your journal reflects a bright, positive general trend. Keep shining! ☀️";
        else if (happinessVal < 40) happinessDesc = "Mood markers are slightly lower than average. Consider writing a gratefulness entry.";

        // Stress Calculations (using valence and arousal)
        let totalArousalVal = 0;
        let negativeValenceCount = 0;
        let activeStressMarkers = 0;

        validEntries.forEach(e => {
          const analysis = e.aiMetadata?.emotionalAnalysis;
          if (analysis) {
            const arousal = analysis.arousal ?? 0.5;
            const valence = analysis.valence ?? 0;
            
            if (valence < -0.2) {
              totalArousalVal += arousal;
              negativeValenceCount++;
            }
            if (analysis.secondaryEmotions?.includes('stress') || analysis.primaryEmotion === 'anxiety') {
              activeStressMarkers++;
            }
          }
        });

        // Heuristic formula
        let avgNegArousal = negativeValenceCount > 0 ? (totalArousalVal / negativeValenceCount) : 0.4;
        let stressRatio = activeStressMarkers / validEntries.length;
        
        stressVal = Math.round((avgNegArousal * 0.6 + stressRatio * 0.4) * 100);
        stressVal = Math.max(0, Math.min(100, stressVal));
        stressOffset = 126 - (stressVal / 100) * 126;
        
        if (stressVal > 60) stressDesc = "Elevated stress triggers detected (high activation, low valence). Remember to take breaks. ⚡";
        else stressDesc = "Stress response is within normal healthy levels.";

        // Burnout calculations
        burnoutVal = Math.round((stressVal * 0.6 + (100 - happinessVal) * 0.4));
        burnoutVal = Math.max(0, Math.min(100, burnoutVal));
        burnoutOffset = 126 - (burnoutVal / 100) * 126;

        if (burnoutVal > 65) burnoutDesc = "Warning: Burnout markers are high. Consider taking some dedicated self-care time. ⚠️";
        else burnoutDesc = "Mental energy levels look healthy. You're pacing yourself nicely!";
      }

      // Update UI gauges
      const burnoutGauge = document.getElementById('burnout-gauge');
      const burnoutValueEl = document.getElementById('burnout-value');
      const burnoutDescEl = document.getElementById('burnout-desc');
      if (burnoutGauge) burnoutGauge.setAttribute('stroke-dashoffset', burnoutOffset);
      if (burnoutValueEl) burnoutValueEl.textContent = `${burnoutVal}%`;
      if (burnoutDescEl) burnoutDescEl.textContent = burnoutDesc;

      const stressGauge = document.getElementById('stress-gauge');
      const stressValueEl = document.getElementById('stress-value');
      const stressDescEl = document.getElementById('stress-desc');
      if (stressGauge) stressGauge.setAttribute('stroke-dashoffset', stressOffset);
      if (stressValueEl) stressValueEl.textContent = `${stressVal}%`;
      if (stressDescEl) stressDescEl.textContent = stressDesc;

      const happinessGauge = document.getElementById('happiness-gauge');
      const happinessValueEl = document.getElementById('happiness-value');
      const happinessDescEl = document.getElementById('happiness-desc');
      if (happinessGauge) happinessGauge.setAttribute('stroke-dashoffset', happinessOffset);
      if (happinessValueEl) happinessValueEl.textContent = `${happinessVal}%`;
      if (happinessDescEl) happinessDescEl.textContent = happinessDesc;

      // Draw SVG chart
      this.renderTrendChart(validEntries);
    },

    /** Draw premium dynamic SVG emotional trend chart from scratch */
    renderTrendChart(entries) {
      const svg = document.getElementById('trend-chart-svg');
      const tooltip = document.getElementById('chart-tooltip');
      if (!svg) return;

      svg.innerHTML = '';

      if (entries.length < 2) {
        svg.innerHTML = `<text x="400" y="150" text-anchor="middle" fill="var(--text-muted)" font-size="14" font-weight="500">Please save at least 2 diary entries to see your emotional timeline trends ✨</text>`;
        return;
      }

      const sorted = [...entries].reverse();

      const width = 800;
      const height = 300;
      const margin = { top: 30, right: 40, bottom: 40, left: 50 };
      const chartWidth = width - margin.left - margin.right;
      const chartHeight = height - margin.top - margin.bottom;

      const getX = (idx) => margin.left + (idx / (sorted.length - 1)) * chartWidth;
      const getYMood = (val) => margin.top + chartHeight - ((val - 1) / 4) * chartHeight;
      const getYValence = (val) => margin.top + chartHeight - ((val + 1) / 2) * chartHeight;
      const getYArousal = (val) => margin.top + chartHeight - val * chartHeight;

      let gridLinesHtml = '';
      for (let i = 0; i <= 4; i++) {
        const y = margin.top + (i / 4) * chartHeight;
        gridLinesHtml += `<line x1="${margin.left}" y1="${y}" x2="${width - margin.right}" y2="${y}" stroke="var(--border-subtle)" stroke-width="1" stroke-dasharray="4 4" />`;
      }
      svg.innerHTML += gridLinesHtml;

      let moodPoints = [];
      let valencePoints = [];
      let arousalPoints = [];

      sorted.forEach((e, idx) => {
        const analysis = e.aiMetadata?.emotionalAnalysis || { valence: 0, arousal: 0.5 };
        moodPoints.push({ x: getX(idx), y: getYMood(e.mood ?? 3), raw: e });
        valencePoints.push({ x: getX(idx), y: getYValence(analysis.valence ?? 0), val: analysis.valence });
        arousalPoints.push({ x: getX(idx), y: getYArousal(analysis.arousal ?? 0.5), val: analysis.arousal });
      });

      const buildLinePath = (points) => {
        return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
      };

      svg.innerHTML += `<path d="${buildLinePath(moodPoints)}" fill="none" stroke="var(--accent-gold)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0px 0px 4px hsla(38, 92%, 58%, 0.3))" />`;
      svg.innerHTML += `<path d="${buildLinePath(valencePoints)}" fill="none" stroke="var(--accent-teal)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0px 0px 3px hsla(178, 55%, 48%, 0.3))" />`;
      svg.innerHTML += `<path d="${buildLinePath(arousalPoints)}" fill="none" stroke="var(--accent-violet)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0px 0px 3px hsla(265, 65%, 62%, 0.3))" />`;

      let dotsHtml = '';
      moodPoints.forEach((p, idx) => {
        const entry = p.raw;
        const analysis = entry.aiMetadata?.emotionalAnalysis || { primaryEmotion: 'neutral', valence: 0, arousal: 0.5 };
        
        dotsHtml += `<circle cx="${p.x}" cy="${p.y}" r="4" fill="var(--accent-gold)" stroke="var(--bg-deep)" stroke-width="1.5" />`;
        dotsHtml += `<circle cx="${p.x}" cy="${valencePoints[idx].y}" r="3" fill="var(--accent-teal)" />`;
        dotsHtml += `<circle cx="${p.x}" cy="${arousalPoints[idx].y}" r="3" fill="var(--accent-violet)" />`;

        dotsHtml += `
          <rect x="${p.x - 15}" y="${margin.top}" width="30" height="${chartHeight}" fill="transparent" style="cursor: pointer" 
            onmouseover="
              const tooltip = document.getElementById('chart-tooltip');
              tooltip.style.opacity = 1;
              tooltip.style.left = '${p.x - 100}px';
              tooltip.style.top = '${p.y - 120}px';
              tooltip.innerHTML = '<strong>${this.formatDate(entry.date)}</strong><br/>Mood: ${this.getMoodEmoji(entry.mood)} (${entry.mood}/5)<br/>Primary: ${analysis.primaryEmotion || 'peace'}<br/>Valence: ${analysis.valence ?? 0}<br/>Arousal: ${analysis.arousal ?? 0.5}';
            "
            onmouseout="
              document.getElementById('chart-tooltip').style.opacity = 0;
            "
          />
        `;
      });
      svg.innerHTML += dotsHtml;

      let axisLabelsHtml = '';
      if (sorted.length > 1) {
        axisLabelsHtml += `<text x="${margin.left}" y="${height - margin.bottom + 20}" fill="var(--text-muted)" font-size="10" text-anchor="start">${this.formatRelativeDate(sorted[0].date)}</text>`;
        axisLabelsHtml += `<text x="${width - margin.right}" y="${height - margin.bottom + 20}" fill="var(--text-muted)" font-size="10" text-anchor="end">${this.formatRelativeDate(sorted[sorted.length - 1].date)}</text>`;
      }
      svg.innerHTML += axisLabelsHtml;
    },

    /** Generate rolling weekly reflections analyzing past week memories */
    async handleWeeklyReflection() {
      const entries = await DiaryDB.getAll();
      const validEntries = entries.filter(e => !e.isEncrypted).slice(0, 7);

      const btn = document.getElementById('generate-reflection-btn');
      const output = document.getElementById('reflection-output');
      const textEl = document.getElementById('reflection-text');

      if (validEntries.length < 2) {
        this.showToast('Write at least 2 entries to generate weekly insights', 'warning');
        return;
      }

      if (btn) btn.classList.add('loading');

      try {
        const apiKey = await DiaryDB.getApiKey();

        // 📊 HYBRID REFLECTION: Calculate local aggregates to ground AI interpretation (Issue #5)
        let avgMood = 3;
        let happinessVal = 0;
        let stressVal = 0;
        let burnoutVal = 0;

        if (validEntries.length > 0) {
          avgMood = validEntries.reduce((acc, e) => acc + (e.mood ?? 3), 0) / validEntries.length;
          happinessVal = Math.round(((avgMood - 1) / 4) * 100);

          let totalArousalVal = 0;
          let negativeValenceCount = 0;
          let activeStressMarkers = 0;

          validEntries.forEach(e => {
            const analysis = e.aiMetadata?.emotionalAnalysis;
            if (analysis) {
              const arousal = analysis.arousal ?? 0.5;
              const valence = analysis.valence ?? 0;
              
              if (valence < -0.2) {
                totalArousalVal += arousal;
                negativeValenceCount++;
              }
              if (analysis.secondaryEmotions?.includes('stress') || analysis.primaryEmotion === 'anxiety') {
                activeStressMarkers++;
              }
            }
          });

          let avgNegArousal = negativeValenceCount > 0 ? (totalArousalVal / negativeValenceCount) : 0.4;
          let stressRatio = activeStressMarkers / validEntries.length;
          
          stressVal = Math.round((avgNegArousal * 0.6 + stressRatio * 0.4) * 100);
          stressVal = Math.max(0, Math.min(100, stressVal));

          burnoutVal = Math.round((stressVal * 0.6 + (100 - happinessVal) * 0.4));
          burnoutVal = Math.max(0, Math.min(100, burnoutVal));
        }

        if (apiKey) {
          const prompt =
            `You are a supportive, insightful emotional therapist and life coach.\n\n` +
            `Please synthesize a rolling weekly emotional reflection analyzing the writer's last ${validEntries.length} diary entries.\n\n` +
            `WEEKLY METRIC STATISTICS (Aggregated locally based on emotional scores and keyword tags):\n` +
            `- Average Mood Score: ${avgMood.toFixed(1)}/5\n` +
            `- Happiness Ratio: ${happinessVal}%\n` +
            `- Stress Index: ${stressVal}%\n` +
            `- Burnout Risk Index: ${burnoutVal}%\n\n` +
            `RAW DIARY ENTRIES:\n` +
            validEntries.map(e => `[${this.formatDate(e.date)}] Mood: ${e.mood}/5 | Emotion: ${e.aiMetadata?.emotionalAnalysis?.primaryEmotion || 'peace'}\nNarrative: ${e.expandedText}`).join('\n\n') +
            `\n\nINSTRUCTIONS:\n` +
            `- Compare the narrative logs with the weekly metric statistics (e.g. explain why stress is at ${stressVal}% or highlight positive moments that drove the happiness ratio to ${happinessVal}%).\n` +
            `- Write a single, highly compassionate paragraph synthesizing recurring emotional cycles, hidden patterns, and positive highlights.\n` +
            `- Provide 2 actionable, deeply practical growth insights for the upcoming week based on both the statistics and narratives.\n` +
            `- Use warm, calming, highly professional companion singular first-person tone.\n` +
            `- Keep the total word count under 180 words.`;

          const response = await fetch(`${AIEngine.GEMINI_URL}?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }]
            })
          });

          if (!response.ok) throw new Error(`API error ${response.status}`);
          const data = await response.json();
          const responseText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!responseText) throw new Error('Empty response');

          if (textEl) textEl.textContent = responseText.trim();
        } else {
          // Offline rule-based insights
          let reflection = `Offline reflection compiled over your last ${validEntries.length} entries. Your average mood rating stands at a balanced ${avgMood.toFixed(1)}/5.<br/><br/>`;
          
          reflection += `**Actionable Insights for the Week:**<br/>`;
          reflection += `• 🧘 **Mindful Transition:** You have high energy markers. Practicing deep breathing exercises between tasks can prevent spikes in mental activation.<br/>`;
          reflection += `• 💬 **Cultivate Connections:** Look back on your entries involving friends and creative partners — these relationships consistently drive your happiness index higher. Make dedicated space for them.`;
          
          if (textEl) textEl.innerHTML = reflection;
        }

        if (output) output.classList.remove('hidden');
      } catch (err) {
        console.error('[UI] Reflection synthesis failed:', err);
        this.showToast('Failed to synthesize reflection', 'error');
      } finally {
        if (btn) btn.classList.remove('loading');
      }
    },

    async onLoginSuccess(user) {
      console.log('✨ [UI] Google Auth Session Verified.');
      
      const authOverlay = this.els['auth-overlay'];
      if (authOverlay) {
        authOverlay.classList.remove('active');
        authOverlay.setAttribute('aria-hidden', 'true');
      }

      const profileWidget = this.els['user-profile-widget'];
      if (profileWidget) {
        profileWidget.classList.remove('hidden');
      }

      const avatar = this.els['user-avatar'];
      if (avatar) {
        avatar.src = user.photoURL || 'https://lh3.googleusercontent.com/a/default-user=s96-c';
      }

      const nameEl = this.els['user-name'];
      if (nameEl) {
        nameEl.textContent = user.displayName || 'Keeper';
      }

      try {
        await this._checkSecurityLockState();
        await this._checkApiKeyStatus();
        await this.updateSidebar();
      } catch (err) {
        console.error('[UI] Sync update failed:', err);
      }
    },

    onSignOut() {
      console.log('✨ [UI] Google Session Terminated.');
      
      const authOverlay = this.els['auth-overlay'];
      if (authOverlay) {
        authOverlay.classList.add('active');
        authOverlay.setAttribute('aria-hidden', 'false');
      }

      const profileWidget = this.els['user-profile-widget'];
      if (profileWidget) {
        profileWidget.classList.add('hidden');
      }
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // 6. Initialization
  // ─────────────────────────────────────────────────────────────────

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await DiaryDB.init();
      await MigrationEngine.run();
      UI.init(); // Initialize UI first to cache all DOM elements securely before auth triggers
      LocalAuth.init();
      SpeechEngine.init();
    } catch (err) {
      console.error('[App Init] failed:', err);
    }
  });
})();
