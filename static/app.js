document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const grid = document.getElementById('containers-grid');
  const countBadge = document.getElementById('container-count');
  const btnRefresh = document.getElementById('btn-refresh');
  const btnShowDocs = document.getElementById('btn-show-docs');
  const btnCloseDocs = document.getElementById('btn-close-docs');
  const docsDrawer = document.getElementById('docs-drawer');
  const overlay = docsDrawer.querySelector('.drawer-overlay');
  
  // Tabs & Form Mode
  const tabClone = document.getElementById('tab-clone');
  const tabCreate = document.getElementById('tab-create');
  const groupCloneSource = document.getElementById('group-clone-source');
  const groupBaselineImage = document.getElementById('group-baseline-image');
  
  const launchForm = document.getElementById('launch-form');
  const launchSource = document.getElementById('launch-source');
  const baselineImage = document.getElementById('baseline-image');
  const customBaselineImage = document.getElementById('custom-baseline-image');
  const launchNameInput = document.getElementById('launch-name');
  const launchEphemeral = document.getElementById('launch-ephemeral');
  const mountDirInput = document.getElementById('mount-directory');
  const btnLaunchSubmit = document.getElementById('btn-launch-submit');
  const btnPurgeEphemeral = document.getElementById('btn-purge-ephemeral');
  
  const tabShowContainers = document.getElementById('tab-show-containers');
  const tabShowImages = document.getElementById('tab-show-images');
  const containersPanel = document.getElementById('containers-panel');
  const imagesPanel = document.getElementById('images-panel');
  const imagesGrid = document.getElementById('images-grid');
  const imageRemoteSelect = document.getElementById('image-remote-select');
  const imageSearchQuery = document.getElementById('image-search-query');
  const btnSearchImages = document.getElementById('btn-search-images');
  
  const terminalDrawer = document.getElementById('terminal-drawer');
  const terminalTitle = document.getElementById('terminal-title');
  const terminalScreen = document.getElementById('terminal-screen');
  const terminalPrompt = document.getElementById('terminal-prompt');
  const terminalInput = document.getElementById('terminal-input');
  const btnCloseTerminal = document.getElementById('btn-close-terminal');
  const terminalOverlay = terminalDrawer.querySelector('.drawer-overlay');
  
  const connectionBox = document.getElementById('connection-box');
  const connectionCommand = document.getElementById('connection-command');
  const btnCopyCommand = document.getElementById('btn-copy-command');
  const btnCloseConnection = document.getElementById('btn-close-connection');

  // Directory picker elements
  const pickerModal = document.getElementById('picker-modal');
  const btnBrowseDir = document.getElementById('btn-browse-dir');
  const btnClosePicker = document.getElementById('btn-close-picker');
  const btnPickerCancel = document.getElementById('btn-picker-cancel');
  const btnPickerSelect = document.getElementById('btn-picker-select');
  const pickerCurrentPath = document.getElementById('picker-current-path');
  const pickerList = document.getElementById('picker-list');
  const pickerOverlay = pickerModal.querySelector('.modal-overlay');

  let currentMode = 'clone'; // 'clone' or 'create'
  let activePath = '';
  let refreshInterval;
  let isFetching = false;
  let isSilentFetching = false;
  let lastContainersHash = '';
  let currentContainers = [];

  // Tab switching logic
  tabClone.addEventListener('click', () => {
    currentMode = 'clone';
    tabClone.classList.add('active');
    tabCreate.classList.remove('active');
    groupCloneSource.classList.remove('hidden');
    groupBaselineImage.classList.add('hidden');
    btnLaunchSubmit.textContent = 'Clone & Launch';
  });

  tabCreate.addEventListener('click', () => {
    currentMode = 'create';
    tabCreate.classList.add('active');
    tabClone.classList.remove('active');
    groupCloneSource.classList.add('hidden');
    groupBaselineImage.classList.remove('hidden');
    btnLaunchSubmit.textContent = 'Create & Launch';
  });

  // Handle baseline image dropdown selection change
  baselineImage.addEventListener('change', () => {
    if (baselineImage.value === 'custom') {
      customBaselineImage.classList.remove('hidden');
      customBaselineImage.focus();
    } else {
      customBaselineImage.classList.add('hidden');
      customBaselineImage.value = '';
    }
  });

  // Main Panel Tab Switching Logic
  tabShowContainers.addEventListener('click', () => {
    tabShowContainers.classList.add('active');
    tabShowImages.classList.remove('active');
    containersPanel.classList.remove('hidden');
    imagesPanel.classList.add('hidden');
  });

  tabShowImages.addEventListener('click', () => {
    tabShowImages.classList.add('active');
    tabShowContainers.classList.remove('active');
    imagesPanel.classList.remove('hidden');
    containersPanel.classList.add('hidden');
    // Auto-load local images if nothing is loaded yet
    if (imagesGrid.querySelector('p')?.textContent.includes('Select a registry')) {
      fetchImages();
    }
  });

  btnSearchImages.addEventListener('click', fetchImages);
  imageSearchQuery.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      fetchImages();
    }
  });

  // Purge Ephemeral Containers
  btnPurgeEphemeral.addEventListener('click', async () => {
    if (confirm("Are you absolutely sure you want to stop and destroy ALL ephemeral containers? This cannot be undone.")) {
      showToast("Purging all ephemeral containers...", "info");
      try {
        const response = await fetch("/api/containers/purge", { method: "POST" });
        if (!response.ok) throw new Error(await response.text());
        const data = await response.json();
        showToast(data.message || "Ephemeral containers purged successfully", "success");
        fetchContainers();
      } catch (err) {
        showToast(`Failed to purge: ${err.message}`, "error");
      }
    }
  });

  // Directory picker logic
  btnBrowseDir.addEventListener('click', () => {
    const initialPath = mountDirInput.value.trim();
    openPicker(initialPath);
  });

  btnClosePicker.addEventListener('click', closePicker);
  btnPickerCancel.addEventListener('click', closePicker);
  pickerOverlay.addEventListener('click', closePicker);

  btnPickerSelect.addEventListener('click', () => {
    if (activePath) {
      mountDirInput.value = activePath;
    }
    closePicker();
  });

  function openPicker(path) {
    pickerModal.classList.remove('hidden');
    loadPath(path);
  }

  function closePicker() {
    pickerModal.classList.add('hidden');
  }

  async function loadPath(path) {
    pickerList.innerHTML = '<li class="picker-item" style="cursor: default; justify-content: center; color: var(--text-secondary);">Loading directory...</li>';
    try {
      let url = '/api/browse';
      if (path) {
        url += `?path=${encodeURIComponent(path)}`;
      }
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(await response.text());
      }
      const data = await response.json();
      activePath = data.currentPath;
      pickerCurrentPath.textContent = activePath;
      renderPickerList(data);
    } catch (err) {
      pickerList.innerHTML = `<li class="picker-item" style="cursor: default; justify-content: center; color: var(--danger);">Error: ${err.message}</li>`;
    }
  }

  function renderPickerList(data) {
    pickerList.innerHTML = '';

    // Add "Go Up" option if parent exists
    if (data.parentPath) {
      const parentItem = document.createElement('li');
      parentItem.className = 'picker-item parent-dir';
      parentItem.innerHTML = `
        <span class="picker-item-icon">
          <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
        </span>
        <span>.. (Go Up)</span>
      `;
      parentItem.addEventListener('click', () => {
        loadPath(data.parentPath);
      });
      pickerList.appendChild(parentItem);
    }

    const directories = data.directories || [];

    if (directories.length === 0) {
      const emptyItem = document.createElement('li');
      emptyItem.className = 'picker-item';
      emptyItem.style.cursor = 'default';
      emptyItem.style.color = 'var(--text-dim)';
      emptyItem.innerHTML = '<span>No subdirectories</span>';
      pickerList.appendChild(emptyItem);
      return;
    }

    directories.sort().forEach(dir => {
      const item = document.createElement('li');
      item.className = 'picker-item';
      item.innerHTML = `
        <span class="picker-item-icon">
          <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
        </span>
        <span>${dir}</span>
      `;
      item.addEventListener('click', () => {
        let newPath = activePath;
        if (!newPath.endsWith('/')) {
          newPath += '/';
        }
        newPath += dir;
        loadPath(newPath);
      });
      pickerList.appendChild(item);
    });
  }

  // Load container list
  async function fetchContainers() {
    if (isFetching) return;
    isFetching = true;
    grid.innerHTML = '<div class="card skeleton"></div><div class="card skeleton"></div><div class="card skeleton"></div>';
    try {
      const response = await fetch('/api/containers');
      if (!response.ok) {
        throw new Error(await response.text());
      }
      const data = await response.json();
      lastContainersHash = JSON.stringify(data);
      renderContainers(data);
    } catch (err) {
      grid.innerHTML = `<div class="card" style="grid-column: 1/-1; text-align: center; border-color: var(--danger);"><p style="color: var(--danger);">Failed to load containers: ${err.message}</p></div>`;
      showToast('Error loading containers', 'error');
    } finally {
      isFetching = false;
    }
  }

  function getNextCloneName(containers, sourceName) {
    const prefix = sourceName + '-';
    let maxNum = 0;
    containers.forEach(c => {
      if (c.name.startsWith(prefix)) {
        const suffix = c.name.slice(prefix.length);
        const num = parseInt(suffix, 10);
        if (!isNaN(num) && num > maxNum) maxNum = num;
      }
    });
    return prefix + (maxNum + 1);
  }

  async function silentRefresh() {
    if (isSilentFetching || isFetching) return;
    isSilentFetching = true;
    try {
      const response = await fetch('/api/containers');
      if (!response.ok) return;
      const data = await response.json();
      const hash = JSON.stringify(data);
      if (hash === lastContainersHash) return;
      lastContainersHash = hash;
      renderContainers(data);
    } catch (err) {
      // silently ignore errors during background refresh
    } finally {
      isSilentFetching = false;
    }
  }

  // Render containers in grid
  function renderContainers(containers) {
    currentContainers = containers;
    grid.innerHTML = '';
    countBadge.textContent = containers.length;
    
    // Update clone source options
    const previousSelection = launchSource.value;
    launchSource.innerHTML = '';
    containers.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.name;
      opt.textContent = `${c.name} (${c.config['image.os'] || c.type})`;
      if (c.name === 'devbox') opt.textContent += ' [Recommended]';
      launchSource.appendChild(opt);
    });
    if (containers.some(c => c.name === previousSelection)) {
      launchSource.value = previousSelection;
    } else if (containers.some(c => c.name === 'devbox')) {
      launchSource.value = 'devbox';
    }

    if (containers.length === 0) {
      grid.innerHTML = '<div class="card" style="grid-column: 1/-1; text-align: center;"><p style="color: var(--text-secondary);">No containers found. Create one using the form or CLI.</p></div>';
      return;
    }

    containers.forEach(container => {
      const isRunning = container.status.toLowerCase() === 'running';
      const isEphemeral = container.ephemeral;
      
      // Extract IP address (IPv4 global)
      let ip = 'N/A';
      if (container.state && container.state.network) {
        const interfaces = Object.keys(container.state.network);
        for (const iface of interfaces) {
          if (iface === 'lo') continue;
          const addresses = container.state.network[iface].addresses || [];
          const ipv4 = addresses.find(addr => addr.family === 'inet');
          if (ipv4) {
            ip = ipv4.address;
            break;
          }
        }
      }
      // Determine proper shell based on OS metadata rather than just name
      let shellType = 'bash';
      const config = container.config || {};
      const customUser = config['user.username'];
      const osName = (config['image.os'] || '').toLowerCase();
      const desc = (config['image.description'] || '').toLowerCase();
      
      if (customUser && customUser !== 'root') {
        shellType = `su - ${customUser}`;
      } else {
        if (osName.includes('alpine') || desc.includes('alpine') || container.name.startsWith('jumpbox')) {
          shellType = 'sh';
        } else if (container.name === 'devbox' || container.name.startsWith('devbox')) {
          shellType = 'su - coder';
        } else {
          shellType = 'bash';
        }
      }
      let connectCmd = `lxc exec ${container.name} -- ${shellType}`;
      if (!isRunning) {
        connectCmd = `lxc start ${container.name} && ${connectCmd}`;
      }

      const card = document.createElement('div');
      card.className = `card ${isRunning ? 'running' : 'stopped'}`;
      
      // Calculate memory usage
      let memText = 'N/A';
      if (container.state && container.state.memory && isRunning) {
        const memMB = Math.round(container.state.memory.usage / (1024 * 1024));
        memText = `${memMB} MB`;
      }

      // Extract mount info
      let mountText = 'None';
      const devs = container.expanded_devices || container.devices || {};
      const mountPaths = [];
      for (const key in devs) {
        const dev = devs[key];
        if (dev && dev.type === 'disk' && dev.source && dev.path && dev.path !== '/') {
          mountPaths.push(dev.source);
        }
      }
      if (mountPaths.length > 0) {
        mountText = mountPaths.join(', ');
      }

      // Extract bootstrap packages info
      const bootstrapRaw = config['user.bootstrap'] || '';
      let bootstrapHTML = '<span style="color: var(--text-dim);">None</span>';
      if (bootstrapRaw) {
        const pkgs = bootstrapRaw.split(',');
        bootstrapHTML = pkgs.map(pkg => `<span style="background: rgba(59, 130, 246, 0.15); border: 1px solid rgba(59, 130, 246, 0.3); color: rgb(147, 197, 253); font-size: 0.65rem; font-weight: 600; padding: 0.05rem 0.3rem; border-radius: 4px;">${pkg}</span>`).join('');
      }

      card.innerHTML = `
        <div class="card-header">
          <div class="card-title-area">
            <span class="card-name">${container.name}</span>
            <div class="card-badges">
              <span class="status-badge ${isRunning ? 'running' : 'stopped'}">
                <span class="status-dot"></span>${container.status}
              </span>
              ${isEphemeral ? '<span class="ephemeral-badge">Ephemeral</span>' : ''}
            </div>
          </div>
          <button class="btn-icon btn-delete" data-name="${container.name}" title="Delete Container">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="var(--danger)" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
          </button>
        </div>
        <div class="card-body">
          <div class="info-row">
            <span class="info-label">IPv4 Address</span>
            <span class="info-value clickable-ip" data-ip="${ip}" title="Click to copy IP">${ip}</span>
          </div>
          <div class="info-row">
            <span class="info-label">Memory Usage</span>
            <span class="info-value">${memText}</span>
          </div>
          <div class="info-row">
            <span class="info-label">OS Image</span>
            <span class="info-value" style="font-family: inherit; font-size: 0.775rem;">${container.config['image.description'] || 'Unknown'}</span>
          </div>
          <div class="info-row">
            <span class="info-label">Mount</span>
            <span class="info-value" style="font-size: 0.75rem; max-width: 200px; overflow: hidden; text-overflow: ellipsis;" title="${mountText}">${mountText}</span>
          </div>
          <div class="info-row">
            <span class="info-label">Packages</span>
            <span class="info-value" style="display: flex; flex-wrap: wrap; gap: 0.25rem; max-width: 170px; justify-content: flex-end;">${bootstrapHTML}</span>
          </div>
          ${isEphemeral && container.host_rootfs_path ? `
          <div class="info-row">
            <span class="info-label">Host Storage</span>
            <span class="info-value clickable-path" data-path="${container.host_rootfs_path}" style="font-family: 'Fira Code', monospace; font-size: 0.625rem; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; color: var(--accent-secondary);" title="Click to copy: ${container.host_rootfs_path}">${container.host_rootfs_path}</span>
          </div>
          ` : ''}
        </div>
        <div class="card-actions">
          ${isRunning 
            ? `<button class="btn btn-secondary btn-sm btn-stop" data-name="${container.name}">Stop</button>`
            : `<button class="btn btn-primary btn-sm btn-start" data-name="${container.name}">Start</button>`
          }
          <button class="btn btn-secondary btn-sm btn-connect" 
                  data-name="${container.name}" 
                  data-status="${container.status}"
                  data-shell="${shellType}">
            <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" class="icon-left"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>
            Connect
          </button>
          <button class="btn btn-secondary btn-sm btn-clone" data-name="${container.name}">
            Clone
          </button>
        </div>
        <div class="tile-connect-script">
          <div class="connect-script-header">
            <span class="connect-script-title">
              <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; vertical-align: -1px; color: var(--accent-secondary);"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>
              Connect Script
            </span>
            <button class="btn-copy-tile-script" title="Copy connect command">
              <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
              Copy
            </button>
          </div>
          <div class="connect-script-code" title="Click to copy script">
            <code>${connectCmd}</code>
          </div>
        </div>
      `;

      // Copy IP address listener
      card.querySelector('.clickable-ip').addEventListener('click', (e) => {
        const ipVal = e.target.getAttribute('data-ip');
        if (ipVal && ipVal !== 'N/A') {
          navigator.clipboard.writeText(ipVal);
          showToast(`Copied IP: ${ipVal}`, 'success');
        }
      });

      // Copy connect script listener
      const copyScriptBtn = card.querySelector('.btn-copy-tile-script');
      const scriptCodeBox = card.querySelector('.connect-script-code');

      function copyScriptToClipboard(cmd, btnEl) {
        if (!cmd) return;
        navigator.clipboard.writeText(cmd);
        showToast(`Copied connect script for ${container.name}!`, 'success');
        if (btnEl) {
          const originalHTML = btnEl.innerHTML;
          btnEl.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg> Copied!`;
          setTimeout(() => {
            btnEl.innerHTML = originalHTML;
          }, 2000);
        }
      }

      if (copyScriptBtn) {
        copyScriptBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          copyScriptToClipboard(connectCmd, copyScriptBtn);
        });
      }

      if (scriptCodeBox) {
        scriptCodeBox.addEventListener('click', (e) => {
          e.stopPropagation();
          copyScriptToClipboard(connectCmd, copyScriptBtn);
        });
      }

      // Copy rootfs path listener
      const pathEl = card.querySelector('.clickable-path');
      if (pathEl) {
        pathEl.addEventListener('click', (e) => {
          const pathVal = e.currentTarget.getAttribute('data-path');
          if (pathVal) {
            navigator.clipboard.writeText(pathVal);
            showToast(`Copied storage path!`, 'success');
          }
        });
      }

      // Actions listeners
      if (isRunning) {
        card.querySelector('.btn-stop').addEventListener('click', () => handleAction('stop', container.name));
      } else {
        card.querySelector('.btn-start').addEventListener('click', () => handleAction('start', container.name));
      }

      card.querySelector('.btn-delete').addEventListener('click', () => {
        if (confirm(`Are you absolutely sure you want to force-delete container "${container.name}"?`)) {
          handleAction('delete', container.name);
        }
      });

      card.querySelector('.btn-connect').addEventListener('click', (e) => {
        const btn = e.currentTarget;
        const name = btn.getAttribute('data-name');
        const shell = btn.getAttribute('data-shell');
        
        let user = 'root';
        if (shell.startsWith('su - ')) {
          user = shell.substring(5);
        } else if (shell === 'sh' && name === 'jumpbox') {
          user = 'root';
        }

        showConnectionCommand(name, btn.getAttribute('data-status'), shell);
        openTerminal(name, user);
      });

      card.querySelector('.btn-clone').addEventListener('click', async () => {
        const sourceName = container.name;
        const nextName = getNextCloneName(containers, sourceName);
        const user = container.config['user.username'] || 'coder';
        showToast(`Cloning ${sourceName} as ${nextName}...`, 'info');
        try {
          const response = await fetch('/api/containers/clone', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ source: sourceName, name: nextName, ephemeral: false, mount: '', user })
          });
          if (!response.ok) {
            throw new Error(await response.text());
          }
          showToast(`Cloned ${sourceName} as ${nextName} successfully!`, 'success');
          fetchContainers();
        } catch (err) {
          showToast(`Clone failed: ${err.message}`, 'error');
        }
      });

      grid.appendChild(card);
    });
  }

  // Handle simple actions: start, stop, delete
  async function handleAction(action, name) {
    showToast(`Sending request to ${action} ${name}...`, 'info');
    try {
      const response = await fetch(`/api/containers/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      if (!response.ok) {
        throw new Error(await response.text());
      }
      showToast(`Successfully completed: ${action} ${name}`, 'success');
      fetchContainers();
    } catch (err) {
      showToast(`Action failed: ${err.message}`, 'error');
    }
  }

  // Form submission
  launchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawName = launchNameInput.value.trim();
    let name = rawName.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    
    let image = '';
    if (currentMode === 'create') {
      image = baselineImage.value;
      if (image === 'custom') {
        image = customBaselineImage.value.trim();
      }
      if (!image) {
        showToast('Please select or specify a baseline OS image', 'error');
        return;
      }
    }

    // Auto-generate name if not provided
    if (!name) {
      const randSuffix = Math.floor(1000 + Math.random() * 9000);
      if (currentMode === 'clone') {
        name = `${launchSource.value}-${randSuffix}`;
      } else {
        const prefix = image.includes(':') ? image.split(':')[1] : image;
        const cleanPrefix = prefix.toLowerCase().replace(/[^a-z0-9-]/g, '');
        name = `${cleanPrefix}-${randSuffix}`;
      }
    }

    const ephemeral = launchEphemeral.checked;
    const mount = mountDirInput.value.trim();

    let user = 'ubuntu';
    if (currentMode === 'clone') {
      const source = launchSource.value;
      const sourceContainer = currentContainers.find(c => c.name === source);
      if (sourceContainer && sourceContainer.config && sourceContainer.config['user.username']) {
        user = sourceContainer.config['user.username'];
      } else {
        const isAlpine = source === 'jumpbox' || source.startsWith('alpine');
        user = isAlpine ? 'alpine' : 'ubuntu';
      }
    } else {
      user = image.includes('alpine') ? 'alpine' : 'ubuntu';
    }

    // Collect bootstrap packages
    const bootstrapPackages = Array.from(document.querySelectorAll('input[name="bootstrap-pkg"]:checked')).map(cb => cb.value);

    const submitBtn = btnLaunchSubmit;
    const originalText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="status-dot" style="background: white; animation: skeleton-loading 1s infinite; margin-right: 8px;"></span>Launching...';

    try {
      let response;
      if (currentMode === 'clone') {
        const source = launchSource.value;
        showToast(`Cloning container from '${source}' to '${name}'...`, 'info');
        response = await fetch('/api/containers/clone', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source, name, ephemeral, mount, user, bootstrapPackages })
        });
      } else {
        showToast(`Creating new baseline '${image}' container '${name}'...`, 'info');
        response = await fetch('/api/containers/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image, name, ephemeral, mount, user, bootstrapPackages })
        });
      }

      if (!response.ok) {
        throw new Error(await response.text());
      }

      showToast(`Sandbox '${name}' created and started successfully!`, 'success');
      launchNameInput.value = '';
      mountDirInput.value = '';
      fetchContainers();

      // Determine proper shell command to connect based on baseline/clone details
      let launchedShell = 'bash';
      if (user !== 'root') {
        launchedShell = `su - ${user}`;
      } else {
        if (currentMode === 'clone') {
          const source = launchSource.value;
          if (source === 'jumpbox' || source.startsWith('jumpbox') || source.includes('alpine')) {
            launchedShell = 'sh';
          }
        } else {
          const image = baselineImage.value;
          if (image === 'alpine') {
            launchedShell = 'sh';
          }
        }
      }

      // Show real LXC connection command
      showConnectionCommand(name, 'Running', launchedShell);
    } catch (err) {
      showToast(`Launch failed: ${err.message}`, 'error');
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalText;
    }
  });

  // Display connection details card
  function showConnectionCommand(containerName, containerStatus = 'Running', shellType = 'bash') {
    connectionBox.classList.remove('hidden');
    let cmd = '';

    let shellCmd = `lxc exec ${containerName} -- ${shellType}`;

    if (containerStatus.toLowerCase() !== 'running') {
      cmd = `lxc start ${containerName} && ${shellCmd}`;
    } else {
      cmd = shellCmd;
    }

    connectionCommand.textContent = cmd;
    connectionBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // Connection card utility buttons
  btnCopyCommand.addEventListener('click', () => {
    navigator.clipboard.writeText(connectionCommand.textContent);
    showToast('Connection command copied!', 'success');
    btnCopyCommand.textContent = 'Copied!';
    setTimeout(() => {
      btnCopyCommand.textContent = 'Copy';
    }, 2000);
  });

  btnCloseConnection.addEventListener('click', () => {
    connectionBox.classList.add('hidden');
  });

  // Toast notifications
  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let iconSvg = '';
    if (type === 'success') {
      iconSvg = '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>';
    } else if (type === 'error') {
      iconSvg = '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>';
    } else {
      iconSvg = '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>';
    }

    toast.innerHTML = `${iconSvg}<span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.transform = 'translateX(120%)';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  // Auto-refresh helpers
  function startAutoRefresh() {
    if (refreshInterval) clearInterval(refreshInterval);
    refreshInterval = setInterval(() => {
      if (!document.hidden) {
        silentRefresh();
      }
    }, 10000);
  }

  function stopAutoRefresh() {
    if (refreshInterval) {
      clearInterval(refreshInterval);
      refreshInterval = null;
    }
  }

  // Drawer handlers
  function openDocs() {
    docsDrawer.classList.add('open');
  }

  function closeDocs() {
    docsDrawer.classList.remove('open');
  }

  btnShowDocs.addEventListener('click', openDocs);
  btnCloseDocs.addEventListener('click', closeDocs);
  overlay.addEventListener('click', closeDocs);

  btnRefresh.addEventListener('click', () => {
    showToast('Refreshing container list...', 'info');
    fetchContainers();
  });

  // Fetch available images
  async function fetchImages() {
    const remote = imageRemoteSelect.value;
    const query = imageSearchQuery.value.trim();

    imagesGrid.innerHTML = '<div class="card skeleton"></div><div class="card skeleton"></div><div class="card skeleton"></div>';
    
    try {
      let url = `/api/images?remote=${encodeURIComponent(remote)}&query=${encodeURIComponent(query)}`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(await response.text());
      }
      const data = await response.json();
      renderImages(data, remote);
    } catch (err) {
      imagesGrid.innerHTML = `<div class="card" style="grid-column: 1/-1; text-align: center; border-color: var(--danger);"><p style="color: var(--danger);">Failed to load images: ${err.message}</p></div>`;
      showToast('Error loading images', 'error');
    }
  }

  // Render images in grid
  function renderImages(images, remote) {
    imagesGrid.innerHTML = '';
    
    if (!images || images.length === 0) {
      imagesGrid.innerHTML = '<div class="card" style="grid-column: 1/-1; text-align: center; padding: 2rem;"><p style="color: var(--text-secondary);">No images found matching search criteria.</p></div>';
      return;
    }

    images.forEach(img => {
      // Find suitable alias
      let aliasRef = '';
      if (img.aliases && img.aliases.length > 0) {
        // Find the shortest name (which is usually the cleanest alias)
        const sortedAliases = img.aliases.map(a => a.name).sort((a, b) => a.length - b.length);
        aliasRef = sortedAliases[0];
      }

      // Prepend remote prefix if it is a remote repository query
      if (remote && aliasRef) {
        aliasRef = remote + aliasRef;
      }

      // If no alias, use fingerprint (prepended with remote if applicable)
      const fingerprint = img.fingerprint || '';
      const displayRef = aliasRef || (remote ? remote + fingerprint : fingerprint);

      const description = img.properties?.description || img.filename || 'No description';
      const osName = img.properties?.os || 'Unknown OS';
      const releaseName = img.properties?.release || 'latest';
      const arch = img.architecture || img.properties?.architecture || '';
      const type = img.type || 'container';

      // Format size in MB
      let sizeText = 'N/A';
      if (img.size) {
        sizeText = `${Math.round(img.size / (1024 * 1024))} MB`;
      }

      const card = document.createElement('div');
      card.className = 'card stopped'; // stopped styling fits baseline images
      
      card.innerHTML = `
        <div class="card-header">
          <div class="card-title-area">
            <span class="card-name">${osName}</span>
            <div class="card-badges">
              <span class="status-badge running">${releaseName}</span>
              ${type ? `<span class="ephemeral-badge">${type}</span>` : ''}
              ${arch ? `<span class="badge-arch" style="background: rgba(139, 92, 246, 0.1); border: 1px solid rgba(139, 92, 246, 0.2); color: rgb(167, 139, 250); font-size: 0.7rem; font-weight: 600; padding: 0.1rem 0.4rem; border-radius: 4px;">${arch}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="card-body">
          <div class="info-row">
            <span class="info-label">Description</span>
            <span class="info-value" style="font-size: 0.8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px;" title="${description}">${description}</span>
          </div>
          <div class="info-row">
            <span class="info-label">Alias / Ref</span>
            <span class="info-value" style="font-family: 'Fira Code', monospace; font-size: 0.725rem; max-width: 220px; overflow: hidden; text-overflow: ellipsis;" title="${displayRef}">${displayRef}</span>
          </div>
          <div class="info-row">
            <span class="info-label">Size</span>
            <span class="info-value">${sizeText}</span>
          </div>
          <div class="info-row">
            <span class="info-label">Fingerprint</span>
            <span class="info-value" style="font-family: 'Fira Code', monospace; font-size: 0.65rem; max-width: 220px; overflow: hidden; text-overflow: ellipsis;" title="${fingerprint}">${fingerprint.substring(0, 12)}...</span>
          </div>
        </div>
        <div class="card-actions" style="margin-top: 1rem;">
          <button class="btn btn-primary btn-sm btn-launch-image" data-ref="${displayRef}">
            <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" class="icon-left"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
            Use Image to Launch
          </button>
        </div>
      `;

      // Add click handler to use this image to launch
      card.querySelector('.btn-launch-image').addEventListener('click', (e) => {
        const btn = e.currentTarget;
        const ref = btn.getAttribute('data-ref');

        // Switch form to "Create Baseline"
        tabCreate.click();

        // Populate baseline image input
        let hasOption = false;
        for (let i = 0; i < baselineImage.options.length; i++) {
          if (baselineImage.options[i].value === ref) {
            hasOption = true;
            break;
          }
        }

        if (hasOption) {
          baselineImage.value = ref;
          customBaselineImage.classList.add('hidden');
          customBaselineImage.value = '';
        } else {
          baselineImage.value = 'custom';
          customBaselineImage.classList.remove('hidden');
          customBaselineImage.value = ref;
        }

        // Show feedback toast
        showToast(`Selected image ${ref}. Ready to launch!`, 'success');

        // Scroll form card into view
        const formCard = document.querySelector('.control-card');
        formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });

        // Add visual blink effect to highlight selected baseline-image field
        const targetEl = hasOption ? baselineImage : customBaselineImage;
        targetEl.style.borderColor = 'var(--accent-primary)';
        targetEl.style.boxShadow = '0 0 10px rgba(99, 102, 241, 0.4)';
        setTimeout(() => {
          targetEl.style.borderColor = '';
          targetEl.style.boxShadow = '';
        }, 1500);
      });

      imagesGrid.appendChild(card);
    });
  }

  // Terminal Drawer Utility Functions
  let terminalContainerName = '';
  let terminalUser = 'root';
  let terminalCurrentDir = '';

  function openTerminal(containerName, user) {
    terminalContainerName = containerName;
    terminalUser = user || 'root';
    terminalCurrentDir = '';
    
    terminalTitle.textContent = `Terminal: ${containerName}`;
    terminalScreen.innerHTML = `<div style="color: var(--text-dim);">[Session started for ${terminalUser}@${containerName}]</div>`;
    terminalPrompt.textContent = `${terminalUser}@${containerName}:~$`;
    terminalInput.value = '';
    
    terminalDrawer.classList.add('open');
    terminalInput.focus();

    // Query initial pwd
    runTerminalCommand('pwd', true);
  }

  function closeTerminal() {
    terminalDrawer.classList.remove('open');
  }

  btnCloseTerminal.addEventListener('click', closeTerminal);
  terminalOverlay.addEventListener('click', closeTerminal);

  async function runTerminalCommand(cmd, isInit = false) {
    let fullCmd = cmd;
    
    if (!isInit && terminalCurrentDir) {
      fullCmd = `cd ${terminalCurrentDir} && ${cmd}`;
    }
    
    fullCmd += ` && echo "__PWD_SEPARATOR__" && pwd`;

    if (!isInit) {
      const cmdLine = document.createElement('div');
      cmdLine.style.color = 'white';
      cmdLine.style.fontWeight = 'bold';
      cmdLine.textContent = `${terminalUser}@${terminalContainerName}:${getShortDir(terminalCurrentDir)}$ ${cmd}`;
      terminalScreen.appendChild(cmdLine);
      terminalScreen.scrollTop = terminalScreen.scrollHeight;
    }

    try {
      const response = await fetch('/api/containers/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: terminalContainerName,
          command: fullCmd,
          user: terminalUser
        })
      });
      
      const rawText = await response.text();
      
      let output = rawText;
      let newDir = terminalCurrentDir;
      
      if (rawText.includes('__PWD_SEPARATOR__')) {
        const parts = rawText.split('__PWD_SEPARATOR__');
        output = parts[0].trim();
        newDir = parts[1].trim();
      }

      if (!isInit && output) {
        const outputLine = document.createElement('pre');
        outputLine.style.margin = '0.5rem 0';
        outputLine.style.whiteSpace = 'pre-wrap';
        outputLine.style.wordBreak = 'break-all';
        outputLine.textContent = output;
        terminalScreen.appendChild(outputLine);
      }

      if (newDir) {
        terminalCurrentDir = newDir;
        terminalPrompt.textContent = `${terminalUser}@${terminalContainerName}:${getShortDir(terminalCurrentDir)}$`;
      }
      
    } catch (err) {
      if (!isInit) {
        const errorLine = document.createElement('div');
        errorLine.style.color = 'var(--danger)';
        errorLine.textContent = `Error: ${err.message}`;
        terminalScreen.appendChild(errorLine);
      }
    }
    
    terminalScreen.scrollTop = terminalScreen.scrollHeight;
  }

  function getShortDir(path) {
    if (!path) return '~';
    const homePrefix = `/home/${terminalUser}`;
    if (path === homePrefix) return '~';
    if (path.startsWith(homePrefix + '/')) {
      return '~' + path.substring(homePrefix.length);
    }
    if (path === '/root' && terminalUser === 'root') return '~';
    return path;
  }

  terminalInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const cmd = terminalInput.value.trim();
      if (cmd) {
        if (cmd === 'clear') {
          terminalScreen.innerHTML = '';
        } else if (cmd === 'exit') {
          closeTerminal();
        } else {
          runTerminalCommand(cmd);
        }
        terminalInput.value = '';
      }
    }
  });

  // Initial loads
  fetchContainers();
  startAutoRefresh();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopAutoRefresh();
    } else {
      startAutoRefresh();
    }
  });
});
