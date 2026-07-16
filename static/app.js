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
  const launchNameInput = document.getElementById('launch-name');
  const launchEphemeral = document.getElementById('launch-ephemeral');
  const launchUserInput = document.getElementById('launch-user');
  const mountDirInput = document.getElementById('mount-directory');
  const btnLaunchSubmit = document.getElementById('btn-launch-submit');
  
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
      const card = document.createElement('div');
      card.className = `card ${isRunning ? 'running' : 'stopped'}`;
      
      // Calculate memory usage
      let memText = 'N/A';
      if (container.state && container.state.memory && isRunning) {
        const memMB = Math.round(container.state.memory.usage / (1024 * 1024));
        memText = `${memMB} MB`;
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
      `;

      // Copy IP address listener
      card.querySelector('.clickable-ip').addEventListener('click', (e) => {
        const ipVal = e.target.getAttribute('data-ip');
        if (ipVal && ipVal !== 'N/A') {
          navigator.clipboard.writeText(ipVal);
          showToast(`Copied IP: ${ipVal}`, 'success');
        }
      });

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
        showConnectionCommand(
          btn.getAttribute('data-name'),
          btn.getAttribute('data-status'),
          btn.getAttribute('data-shell')
        );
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
    
    // Auto-generate name if not provided
    if (!name) {
      const randSuffix = Math.floor(1000 + Math.random() * 9000);
      if (currentMode === 'clone') {
        name = `${launchSource.value}-${randSuffix}`;
      } else {
        name = `${baselineImage.value}-${randSuffix}`;
      }
    }

    const ephemeral = launchEphemeral.checked;
    const mount = mountDirInput.value.trim();
    const user = launchUserInput.value.trim() || 'coder';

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
          body: JSON.stringify({ source, name, ephemeral, mount, user })
        });
      } else {
        const image = baselineImage.value;
        showToast(`Creating new baseline '${image}' container '${name}'...`, 'info');
        response = await fetch('/api/containers/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image, name, ephemeral, mount, user })
        });
      }

      if (!response.ok) {
        throw new Error(await response.text());
      }

      showToast(`Sandbox '${name}' created and started successfully!`, 'success');
      launchNameInput.value = '';
      mountDirInput.value = '';
      launchUserInput.value = '';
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
