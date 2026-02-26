'use strict';

class OvertimeTracker {
  constructor() {
    this._entries         = this._load();
    this._mode            = 'add';   // 'add' | 'use'
    this._pendingDeleteId = null;
    this._pendingClearAll = false;
    this._deferredPrompt  = null;

    this._bindUI();
    this._setupPWA();
    this._render();

    // Handle app shortcuts / deep links (e.g. ?action=add)
    const action = new URLSearchParams(location.search).get('action');
    if (action === 'add' || action === 'use') {
      requestAnimationFrame(() => this._openSheet(action));
    }
  }

  // ── Storage ────────────────────────────────────────────────────────────────

  _load() {
    try { return JSON.parse(localStorage.getItem('ot_v1') || '[]'); }
    catch { return []; }
  }

  _save() {
    localStorage.setItem('ot_v1', JSON.stringify(this._entries));
  }

  // ── Calculations ───────────────────────────────────────────────────────────

  _total() {
    return this._entries.reduce((s, e) => s + e.h, 0);
  }

  // ── Formatting ─────────────────────────────────────────────────────────────

  _fmt(h) {
    if (h === 0) return '0h';
    const neg  = h < 0;
    const abs  = Math.abs(h);
    const hrs  = Math.floor(abs);
    const mins = Math.round((abs - hrs) * 60);
    const sign = neg ? '−' : '';
    if (hrs > 0 && mins > 0) return `${sign}${hrs}h ${mins}m`;
    if (hrs > 0)             return `${sign}${hrs}h`;
    return `${sign}${mins}m`;
  }

  _esc(s) {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ── DOM helpers ────────────────────────────────────────────────────────────

  _q(sel) { return document.querySelector(sel); }

  // ── Bind UI ────────────────────────────────────────────────────────────────

  _bindUI() {
    this._q('#add-btn').addEventListener('click', () => this._openSheet('add'));
    this._q('#use-btn').addEventListener('click', () => this._openSheet('use'));
    this._q('#cancel-btn').addEventListener('click', () => this._closeSheet());
    this._q('#modal-backdrop').addEventListener('click', () => this._closeSheet());
    this._q('#clear-all-btn').addEventListener('click', () => this._promptClearAll());
    this._q('#entry-form').addEventListener('submit', e => { e.preventDefault(); this._submit(); });

    // Entry delete (event delegation on list)
    this._q('#entries-list').addEventListener('click', e => {
      const btn = e.target.closest('.delete-btn');
      if (!btn) return;
      const entry = btn.closest('.entry[data-id]');
      if (!entry) return;
      this.deleteEntry(parseInt(entry.dataset.id, 10));
    });

    // Confirm dialog
    this._q('#dialog-cancel').addEventListener('click', () => this._closeDialog());
    this._q('#dialog-confirm').addEventListener('click', () => this._execConfirm());

    // Install banner
    this._q('#install-btn').addEventListener('click', () => this._install());
    this._q('#install-dismiss').addEventListener('click', () => {
      this._q('#install-banner').classList.add('hidden');
    });
  }

  // ── Bottom sheet ───────────────────────────────────────────────────────────

  _openSheet(mode) {
    this._mode = mode;
    const isAdd = mode === 'add';

    this._q('#sheet-title').textContent     = isAdd ? 'Add Overtime' : 'Use Overtime';
    this._q('#submit-btn').textContent      = isAdd ? 'Add' : 'Use';
    this._q('#submit-btn').style.background = isAdd ? '#22c55e' : '#ef4444';

    // Reset form state
    this._q('#hours-input').value = '';
    this._q('#note-input').value  = '';

    const sheet    = this._q('#entry-sheet');
    const backdrop = this._q('#modal-backdrop');
    sheet.classList.remove('hidden');
    backdrop.classList.remove('hidden');

    // Double rAF ensures base styles are applied before transition starts
    requestAnimationFrame(() => requestAnimationFrame(() => {
      sheet.classList.add('show');
      backdrop.classList.add('show');
      this._q('#hours-input').focus();
    }));
  }

  _closeSheet() {
    const sheet    = this._q('#entry-sheet');
    const backdrop = this._q('#modal-backdrop');
    sheet.classList.remove('show');
    backdrop.classList.remove('show');
    setTimeout(() => {
      sheet.classList.add('hidden');
      backdrop.classList.add('hidden');
    }, 360);
  }

  // ── Submit entry ───────────────────────────────────────────────────────────

  _submit() {
    const h = parseFloat(this._q('#hours-input').value);
    if (!h || !isFinite(h) || h <= 0) return;

    const note  = this._q('#note-input').value.trim();
    const hours = this._mode === 'use' ? -h : h;

    this._entries.unshift({ id: Date.now(), h: hours, note });
    // Newest first by id
    this._entries.sort((a, b) => b.id - a.id);

    this._save();
    this._render();
    this._closeSheet();
  }

  // ── Delete / clear ─────────────────────────────────────────────────────────

  deleteEntry(id) {
    this._pendingDeleteId = id;
    this._pendingClearAll = false;
    this._q('#dialog-message').textContent = 'Delete this entry?';
    this._q('#confirm-dialog').classList.remove('hidden');
  }

  _promptClearAll() {
    if (this._entries.length === 0) return;
    this._pendingClearAll = true;
    this._pendingDeleteId = null;
    this._q('#dialog-message').textContent = 'Delete all entries? This cannot be undone.';
    this._q('#confirm-dialog').classList.remove('hidden');
  }

  _execConfirm() {
    if (this._pendingClearAll) {
      this._entries = [];
    } else if (this._pendingDeleteId !== null) {
      this._entries = this._entries.filter(e => e.id !== this._pendingDeleteId);
    }
    this._save();
    this._render();
    this._closeDialog();
  }

  _closeDialog() {
    this._q('#confirm-dialog').classList.add('hidden');
    this._pendingDeleteId = null;
    this._pendingClearAll = false;
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  _render() {
    const total = this._total();
    const balEl = this._q('#balance-value');
    balEl.textContent = this._fmt(total);
    balEl.className = 'balance-value ' + (total > 0 ? 'positive' : total < 0 ? 'negative' : 'zero');

    const n = this._entries.length;
    this._q('#balance-subtitle').textContent =
      n === 0 ? 'No entries yet' : `${n} entr${n === 1 ? 'y' : 'ies'}`;

    this._renderEntries();
  }

  _renderEntries() {
    const list = this._q('#entries-list');

    if (this._entries.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <svg width="46" height="46" viewBox="0 0 24 24" fill="none"
               stroke="currentColor" stroke-width="1.4"
               style="opacity:.3;margin-bottom:10px" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <polyline points="12 6 12 12 16 14"/>
          </svg>
          <p>No entries yet</p>
          <p class="empty-hint">Tap + to log your overtime hours</p>
        </div>`;
      return;
    }

    list.innerHTML = this._entries.map(e => {
      const cls    = e.h >= 0 ? 'entry-add' : 'entry-use';
      const sign   = e.h >= 0 ? '+' : '';
      const amount = `${sign}${this._fmt(e.h)}`;
      const note   = e.note
        ? `<span class="entry-note">${this._esc(e.note)}</span>`
        : '';

      return `
        <div class="entry ${cls}" data-id="${e.id}" role="listitem">
          <div class="entry-info">
            <span class="entry-amount">${amount}</span>
            ${note}
          </div>
          <button class="delete-btn" aria-label="Delete entry">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                 stroke="currentColor" stroke-width="2.4"
                 stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
            </svg>
          </button>
        </div>`;
    }).join('');
  }

  // ── PWA ────────────────────────────────────────────────────────────────────

  _setupPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      this._deferredPrompt = e;
      this._q('#install-banner').classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
      this._q('#install-banner').classList.add('hidden');
      this._deferredPrompt = null;
    });
  }

  _install() {
    if (!this._deferredPrompt) return;
    this._deferredPrompt.prompt();
    this._deferredPrompt.userChoice.then(() => {
      this._deferredPrompt = null;
      this._q('#install-banner').classList.add('hidden');
    });
  }
}

// Boot
const app = new OvertimeTracker(); // eslint-disable-line no-unused-vars
