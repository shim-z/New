(function() {
  const STORAGE_KEY = 'rabt-pro-links-v2';
  const SETTINGS_KEY = 'rabt-pro-settings-v2';
  
  let state = loadState();
  let settings = loadSettings();
  let currentLinkIndex = 0;
  let awaitingLinkId = null;
  let pendingFiles = [];
  let lastProcessedId = null;
  let sessionActive = false;
  let currentFilter = 'all';
  let pendingOpenUrl = null;

  init();

  function init() {
    applyTheme();
    applyLanguage();
    setupNavigation();
    setupEvents();
    render();
    renderLibrary();
    
    document.getElementById('defaultWhatsApp').value = settings.defaultWhatsApp;
    updateLangButtons();
    showSection('queue');
    
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  function showSection(name) {
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    const section = document.getElementById(name + 'Section');
    if (section) section.classList.add('active');
  }

  function setupNavigation() {
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        showSection(btn.dataset.nav);
        if (btn.dataset.nav === 'library') renderLibrary();
      });
    });
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.getElementById('themeToggle').textContent = settings.theme === 'light' ? '🌙' : '☀️';
  }

  function applyLanguage() {
    const lang = settings.lang;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      const translation = t(key);
      if (translation) el.textContent = translation;
    });
    
    const searchBox = document.getElementById('searchBox');
    if (searchBox) searchBox.placeholder = t('search');
    
    document.title = t('appName');
  }

  function updateLangButtons() {
    const enBtn = document.getElementById('setEnglish');
    const arBtn = document.getElementById('setArabic');
    if (enBtn && arBtn) {
      enBtn.style.opacity = settings.lang === 'en' ? '1' : '0.5';
      arBtn.style.opacity = settings.lang === 'ar' ? '1' : '0.5';
    }
  }

  function setupEvents() {
    document.getElementById('themeToggle').addEventListener('click', () => {
      settings.theme = settings.theme === 'light' ? 'dark' : 'light';
      saveSettings();
      applyTheme();
    });

    document.getElementById('langToggle').addEventListener('click', () => {
      settings.lang = settings.lang === 'en' ? 'ar' : 'en';
      saveSettings();
      applyLanguage();
      updateLangButtons();
    });

    document.getElementById('setEnglish').addEventListener('click', () => {
      settings.lang = 'en';
      saveSettings();
      applyLanguage();
      updateLangButtons();
    });

    document.getElementById('setArabic').addEventListener('click', () => {
      settings.lang = 'ar';
      saveSettings();
      applyLanguage();
      updateLangButtons();
    });

    document.getElementById('openLinkBtn').addEventListener('click', openCurrentLink);

    document.getElementById('validBtn').addEventListener('click', () => {
      classifyCurrentLink('valid');
    });

    document.getElementById('avoidedBtn').addEventListener('click', () => {
      classifyCurrentLink('avoided');
    });

    document.getElementById('undoBtn').addEventListener('click', undoLast);

    document.getElementById('startSessionBtn').addEventListener('click', startSession);
    document.getElementById('exportValidBtn').addEventListener('click', exportValidLinks);
    document.getElementById('deleteExpiredBtn').addEventListener('click', deleteByStatus('expired'));
    document.getElementById('deleteAvoidedBtn').addEventListener('click', deleteByStatus('avoided'));

    setupFileImport();

    document.getElementById('dateFilter').addEventListener('change', (e) => {
      settings.importDays = e.target.value === 'all' ? Infinity : parseInt(e.target.value);
      saveSettings();
    });

    setupWhatsAppSelector();

    document.getElementById('searchBox').addEventListener('input', renderLibrary);
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('.filter-btn').forEach(b => b.style.background = 'var(--panel)');
        document.querySelectorAll('.filter-btn').forEach(b => b.style.color = 'var(--text)');
        btn.style.background = 'var(--primary)';
        btn.style.color = 'white';
        currentFilter = btn.dataset.filter;
        renderLibrary();
      });
    });

    document.getElementById('clearAllBtn').addEventListener('click', clearAllData);

    document.getElementById('defaultWhatsApp').addEventListener('change', (e) => {
      settings.defaultWhatsApp = e.target.value;
      saveSettings();
    });

    document.addEventListener('visibilitychange', handleVisibilityChange);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSWMessage);
    }
  }

  function loadState() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {
        links: [],
        oldLinks: [],
        cursor: 0
      };
    } catch(e) {
      return { links: [], oldLinks: [], cursor: 0 };
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function loadSettings() {
    try {
      return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {
        defaultWhatsApp: 'whatsapp',
        importDays: 30,
        theme: 'light',
        lang: 'en'
      };
    } catch(e) {
      return { defaultWhatsApp: 'whatsapp', importDays: 30, theme: 'light', lang: 'en' };
    }
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  function openCurrentLink() {
    const idx = getNextPendingIndex();
    if (idx === -1) return;
    
    const link = state.links[idx];
    
    openInWhatsApp(link.url);
    
    awaitingLinkId = link.id;
    localStorage.setItem('linkOpenedAt', Date.now());
    
    if (sessionActive) {
      setTimeout(() => {
        document.getElementById('decisionActions').style.display = 'flex';
      }, 2000);
    }
  }

  function openInWhatsApp(url) {
    // تنظيف الرابط
    url = url.trim();
    url = url.replace('wa.me', 'chat.whatsapp.com');
    
    // إزالة أي معاملات إضافية من الرابط
    const cleanUrl = url.split('?')[0];
    
    switch (settings.defaultWhatsApp) {
      case 'business':
        // استخدام intent لفتح الرابط مباشرة في واتساب الأعمال
        window.location.href = `intent://${cleanUrl.replace('https://', '')}#Intent;scheme=https;package=com.whatsapp.w4b;end`;
        break;
      case 'dual':
        // استخدام intent لفتح الرابط مباشرة في واتساب المزدوج
        window.location.href = `intent://${cleanUrl.replace('https://', '')}#Intent;scheme=https;package=com.whatsapp;end`;
        break;
      case 'ask':
        document.getElementById('whatsAppModal').classList.add('show');
        pendingOpenUrl = cleanUrl;
        return;
      default:
        // استخدام intent لفتح الرابط مباشرة في واتساب
        window.location.href = `intent://${cleanUrl.replace('https://', '')}#Intent;scheme=https;package=com.whatsapp;end`;
    }
    
    // خطة بديلة: إذا لم يعمل الـ Intent، فتح الرابط مباشرة
    setTimeout(() => {
      const currentUrl = window.location.href;
      if (!currentUrl.includes('whatsapp') && !currentUrl.includes('intent')) {
        window.open(cleanUrl, '_blank');
      }
    }, 1000);
  }

  function classifyCurrentLink(status) {
    const idx = getNextPendingIndex();
    if (idx === -1) return;
    
    const link = state.links[idx];
    link.status = status;
    link.lastProcessed = Date.now();
    lastProcessedId = link.id;
    
    state.cursor = (idx + 1) % state.links.length;
    
    saveState();
    render();
    renderLibrary();
    
    document.getElementById('undoBtn').style.display = 'block';
    
    showToast(status === 'valid' ? t('toastValid') : t('toastAvoided'));
  }

  function startSession() {
    const idx = getNextPendingIndex();
    if (idx === -1) {
      showToast(t('toastNoPending'));
      return;
    }
    
    sessionActive = true;
    renderQueue();
    showToast(t('toastSessionStarted'));
    
    // فتح أول رابط تلقائياً
    openCurrentLink();
  }

  function undoLast() {
    if (!lastProcessedId) return;
    
    const link = state.links.find(l => l.id === lastProcessedId);
    if (link) {
      link.status = 'pending';
      state.cursor = state.links.findIndex(l => l.id === lastProcessedId);
    }
    
    lastProcessedId = null;
    saveState();
    render();
    renderLibrary();
    showToast(t('toastUndone'));
  }

  function exportValidLinks() {
    const validLinks = state.links.filter(l => l.status === 'valid');
    
    if (!validLinks.length) {
      showToast(t('toastNoValid'));
      return;
    }
    
    const text = validLinks.map(l => l.url).join('\n');
    navigator.clipboard.writeText(text).then(() => {
      showToast(t('toastCopied') + ` (${validLinks.length})`);
    }).catch(() => {
      showToast(t('toastCopyFailed'));
    });
  }

  function deleteByStatus(status) {
    const count = state.links.filter(l => l.status === status).length;
    
    if (!count) {
      showToast(t('toastNoDelete') + ` ${status}`);
      return;
    }
    
    if (confirm(t('confirmDelete') + ` ${count} ${status}?`)) {
      state.links = state.links.filter(l => l.status !== status);
      saveState();
      render();
      renderLibrary();
      showToast(t('toastDeleted') + ` ${count}`);
    }
  }

  function setupFileImport() {
    const fileInput = document.getElementById('fileInput');
    const fileDrop = document.getElementById('fileDrop');
    const importBtn = document.getElementById('importBtn');
    const fileList = document.getElementById('fileList');
    
    fileDrop.addEventListener('click', () => fileInput.click());
    fileDrop.addEventListener('dragover', (e) => {
      e.preventDefault();
      fileDrop.style.borderColor = 'var(--primary)';
    });
    fileDrop.addEventListener('dragleave', () => {
      fileDrop.style.borderColor = 'var(--border)';
    });
    fileDrop.addEventListener('drop', (e) => {
      e.preventDefault();
      fileDrop.style.borderColor = 'var(--border)';
      const files = Array.from(e.dataTransfer.files);
      if (files.length) handleFiles(files);
    });
    
    fileInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files);
      if (files.length) handleFiles(files);
    });
    
    importBtn.addEventListener('click', processImport);
  }

  async function handleFiles(files) {
    const importStatus = document.getElementById('importStatus');
    const fileList = document.getElementById('fileList');
    
    importStatus.textContent = '⏳';
    fileList.innerHTML = '';
    
    try {
      const processed = [];
      for (const file of files) {
        const text = await readFileAsText(file);
        processed.push({ name: file.name, text });
        
        const chip = document.createElement('span');
        chip.className = 'file-chip';
        chip.textContent = `📄 ${file.name}`;
        fileList.appendChild(chip);
      }
      
      pendingFiles = processed;
      importStatus.textContent = `✅ ${files.length}`;
      document.getElementById('importBtn').disabled = false;
    } catch (err) {
      console.error(err);
      importStatus.textContent = '❌';
      pendingFiles = [];
    }
  }

  async function processImport() {
    if (!pendingFiles.length) return;
    
    const importStatus = document.getElementById('importStatus');
    importStatus.textContent = '⏳';
    
    try {
      let added = 0, duplicates = 0, old = 0;
      
      for (const file of pendingFiles) {
        const links = extractLinksWithContext(file.text);
        const cutoff = Date.now() - (settings.importDays * 24 * 60 * 60 * 1000);
        
        links.forEach(linkData => {
          const linkDate = linkData.date || Date.now();
          
          if (linkDate < cutoff) {
            old++;
            state.oldLinks.push(linkData.url);
            return;
          }
          
          const result = addLink(linkData.url, file.name, linkData.context);
          if (result === 'added') added++;
          else if (result === 'duplicate') duplicates++;
        });
      }
      
      saveState();
      render();
      renderLibrary();
      
      importStatus.textContent = `✅ ${added}`;
      showToast(t('toastAdded') + `: ${added}`);
      
      pendingFiles = [];
      document.getElementById('fileInput').value = '';
      document.getElementById('fileList').innerHTML = '';
      document.getElementById('importBtn').disabled = true;
      
      showSection('queue');
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      document.querySelector('[data-nav="queue"]').classList.add('active');
    } catch (err) {
      console.error(err);
      importStatus.textContent = '❌';
    }
  }

  async function readFileAsText(file) {
    const name = file.name.toLowerCase();
    
    if (name.endsWith('.txt') || file.type === 'text/plain') {
      return await file.text();
    }
    
    if (name.endsWith('.pdf') || file.type === 'application/pdf') {
      return await extractPdfText(file);
    }
    
    if (name.endsWith('.docx')) {
      return await extractDocxText(file);
    }
    
    return await file.text();
  }

  async function extractPdfText(file) {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    let full = '';
    
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      full += content.items.map(it => it.str).join(' ') + '\n';
    }
    
    return full;
  }

  async function extractDocxText(file) {
    const buf = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer: buf });
    return result.value || '';
  }

  function extractLinksWithContext(text) {
    const re = /(https?:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]+|https?:\/\/wa\.me\/[A-Za-z0-9]+)/gi;
    const matches = [...text.matchAll(re)];
    
    return matches.map(match => {
      const url = match[0];
      const start = match.index;
      
      const contextStart = Math.max(0, start - 100);
      const contextEnd = Math.min(text.length, start + url.length + 100);
      const context = text.slice(contextStart, contextEnd);
      
      const dateMatch = context.match(/(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/);
      let date = null;
      
      if (dateMatch) {
        const parts = dateMatch[1].split(/[\/\-.]/);
        if (parts.length === 3) {
          date = new Date(parts[2], parts[1] - 1, parts[0]).getTime();
        }
      }
      
      return { url, context, date };
    });
  }

  function addLink(url, tag, context) {
    url = url.trim();
    
    if (state.links.some(l => l.url === url)) {
      return 'duplicate';
    }
    
    state.links.push({
      id: 'l' + Date.now() + Math.random().toString(36).slice(2, 7),
      url: url,
      tag: tag || '',
      status: 'pending',
      added: Date.now(),
      context: context || ''
    });
    
    return 'added';
  }

  function setupWhatsAppSelector() {
    document.querySelectorAll('.wa-option').forEach(option => {
      option.addEventListener('click', () => {
        document.querySelectorAll('.wa-option').forEach(o => o.classList.remove('selected'));
        option.classList.add('selected');
        settings.defaultWhatsApp = option.dataset.wa;
        saveSettings();
      });
    });
    
    const selected = document.querySelector(`.wa-option[data-wa="${settings.defaultWhatsApp}"]`);
    if (selected) selected.classList.add('selected');
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'visible' && awaitingLinkId) {
      const openedAt = parseInt(localStorage.getItem('linkOpenedAt') || Date.now());
      const elapsed = Date.now() - openedAt;
      
      const link = state.links.find(l => l.id === awaitingLinkId);
      
      if (link && link.status === 'pending') {
        if (elapsed >= 5000 && elapsed < 120000) {
          link.status = 'valid';
          link.lastProcessed = Date.now();
          lastProcessedId = link.id;
          state.cursor = (state.links.findIndex(l => l.id === link.id) + 1) % state.links.length;
          saveState();
          render();
          renderLibrary();
          showToast(t('toastAutoValid'));
        }
      }
      
      awaitingLinkId = null;
      localStorage.removeItem('linkOpenedAt');
    }
  }

  function handleSWMessage(event) {
    if (event.data && event.data.type === 'advance' && event.data.linkId) {
      const link = state.links.find(l => l.id === event.data.linkId);
      if (link && link.status === 'pending') {
        link.status = 'valid';
        lastProcessedId = link.id;
        saveState();
        render();
        renderLibrary();
      }
    }
  }

  function render() {
    const counts = { pending: 0, valid: 0, expired: 0, avoided: 0 };
    state.links.forEach(l => {
      counts[l.status] = (counts[l.status] || 0) + 1;
    });
    
    document.getElementById('pendingCount').textContent = counts.pending;
    document.getElementById('validCount').textContent = counts.valid;
    document.getElementById('expiredCount').textContent = counts.expired;
    document.getElementById('avoidedCount').textContent = counts.avoided;
    
    const badge = document.getElementById('queueBadge');
    if (counts.pending > 0) {
      badge.style.display = 'block';
      badge.textContent = counts.pending;
    } else {
      badge.style.display = 'none';
    }
    
    renderQueue();
  }

  function getNextPendingIndex() {
    const n = state.links.length;
    if (!n) return -1;
    for (let i = 0; i < n; i++) {
      const idx = (state.cursor + i) % n;
      if (state.links[idx].status === 'pending') return idx;
    }
    return -1;
  }

  function renderQueue() {
    const idx = getNextPendingIndex();
    
    if (idx === -1) {
      document.getElementById('currentLink').textContent = t('noPending');
      document.getElementById('queuePosition').textContent = t('allDone');
      document.getElementById('linkMeta').textContent = t('addLinksHint');
      document.getElementById('decisionActions').style.display = 'none';
      document.getElementById('undoBtn').style.display = 'none';
      
      if (sessionActive) {
        sessionActive = false;
        showToast(t('toastSessionComplete'));
      }
      return;
    }
    
    const link = state.links[idx];
    currentLinkIndex = idx;
    
    document.getElementById('currentLink').textContent = link.url;
    document.getElementById('queuePosition').textContent = `${t('linkOf')} ${idx + 1} ${t('linkOf2')} ${state.links.length}`;
    document.getElementById('linkMeta').textContent = link.tag ? `${t('tagLabel')}: ${link.tag}` : t('noTag');
    
    if (sessionActive) {
      document.getElementById('decisionActions').style.display = 'flex';
    } else {
      document.getElementById('decisionActions').style.display = 'none';
    }
    
    document.getElementById('undoBtn').style.display = lastProcessedId ? 'block' : 'none';
  }

  function renderLibrary() {
    const search = (document.getElementById('searchBox').value || '').toLowerCase();
    let items = state.links.slice().sort((a, b) => b.added - a.added);
    
    if (currentFilter !== 'all') {
      items = items.filter(l => l.status === currentFilter);
    }
    
    if (search) {
      items = items.filter(l => l.url.toLowerCase().includes(search) || (l.tag || '').toLowerCase().includes(search));
    }
    
    const list = document.getElementById('libraryList');
    
    if (!items.length) {
      list.innerHTML = '<div style="text-align: center; padding: 20px; color: var(--text-soft);">' + t('noMatch') + '</div>';
      return;
    }
    
    const statusIcons = {
      pending: '⏳',
      valid: '✅',
      expired: '❌',
      avoided: '🚫'
    };
    
    list.innerHTML = items.map(l => `
      <div class="link-item">
        <div class="status-icon ${l.status}">${statusIcons[l.status] || '•'}</div>
        <div class="link-info">
          <div class="link-url">${l.url}</div>
          <div class="link-meta">
            ${l.tag ? `🏷 ${l.tag} · ` : ''}${new Date(l.added).toLocaleDateString()}
          </div>
        </div>
        <div class="item-actions">
          <button class="action-btn delete" onclick="deleteLink('${l.id}')">🗑</button>
        </div>
      </div>
    `).join('');
  }

  function clearAllData() {
    if (confirm(t('confirmClear'))) {
      state = { links: [], oldLinks: [], cursor: 0 };
      saveState();
      render();
      renderLibrary();
      showToast(t('toastCleared'));
    }
  }

  function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  window.openInSelected = function(whatsapp) {
    if (pendingOpenUrl) {
      const url = pendingOpenUrl;
      
      switch (whatsapp) {
        case 'business':
          window.location.href = `intent://${url.replace('https://', '')}#Intent;scheme=https;package=com.whatsapp.w4b;end`;
          break;
        case 'dual':
          window.location.href = `intent://${url.replace('https://', '')}#Intent;scheme=https;package=com.whatsapp;end`;
          break;
        default:
          window.location.href = `intent://${url.replace('https://', '')}#Intent;scheme=https;package=com.whatsapp;end`;
      }
      
      // خطة بديلة: فتح الرابط مباشرة إذا لم يعمل الـ Intent
      setTimeout(() => {
        const currentUrl = window.location.href;
        if (!currentUrl.includes('whatsapp') && !currentUrl.includes('intent')) {
          window.open(url, '_blank');
        }
      }, 1000);
      
      pendingOpenUrl = null;
    }
    closeModal();
  };

  window.closeModal = function() {
    document.getElementById('whatsAppModal').classList.remove('show');
    pendingOpenUrl = null;
  };

  window.deleteLink = function(id) {
    state.links = state.links.filter(l => l.id !== id);
    saveState();
    render();
    renderLibrary();
  };
})();