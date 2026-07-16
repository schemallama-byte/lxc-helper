# LXC Ephemeral Helper Dashboard

A lightweight, high-performance Go-based web control panel to manage, clone, and launch isolated LXC containers and ephemeral sandboxes. Perfect for developers running untrusted AI agent harnesses or disposable test environments.

---

## Features

- **Instant Ephemeral Clones**: Clone pre-configured developer containers (like `devbox`) to a custom-named sandbox. Containers are automatically stopped and destroyed upon stopping.
- **Baseline OS Provisioning**: Easily spin up clean, baseline instances of **Ubuntu 24.04** or **Alpine Linux** directly from public LXD registries.
- **Automated Directory Mounting**: Automatically configures host directory mounts inside containers, handles directory initialization, and sets folder ownership (`chown`) for non-root users.
- **Server-Side Directory Picker**: An interactive browser-safe file picker modal to browse and select host directories for mounting.
- **Common Non-Root User Provisioning**: Provision default usernames (defaults to `ubuntu` for Ubuntu images and `alpine` for Alpine images) automatically equipped with passwordless `sudo` privileges.
- **Dynamic Shell Connections**: Reads metadata (`user.username`) off the container configuration to output the correct terminal connection command (`su - <user>` vs `sh` vs `bash`).
- **One-Click Clone on Tiles**: Each container card has a Clone button that duplicates the container with an auto-incrementing name (`devbox-1`, `devbox-2`, etc.).
- **Live Auto-Refresh**: The container list refreshes every 10 seconds in the background — only re-renders when something actually changes (no flickering). Pauses when the tab is hidden.
- **Interactive Reference Guides**: A sliding sidebar with quick copy-paste commands for networking fixes, MTU configurations, and standard LXC CLI operations.

---

## Prerequisites

- **Go**: Version 1.22+ installed and configured on the host.
- **LXD / Incus**: The host system must have `lxc` installed and configured.
- **User Permissions**: The user running this application must be in the `lxd` group (or have permissions to execute `lxc` commands without `sudo`).

---

## Quick Start

You can build and start the server using the provided helper shell script:

```bash
# 1. Navigate to the helper directory
cd ~/Projects/lxc-helper

# 2. Start the helper UI
./run.sh
```

The script will automatically compile the Go binary and start the HTTP server. Open your web browser and navigate to:
👉 **[http://localhost:58090](http://localhost:58090)**

---

## Manual Build and Run

If you prefer to compile the application manually:

### 1. Build the Binary
```bash
go build -o lxc-helper-server main.go
```

### 2. Run the Server
```bash
./lxc-helper-server
```

---

## Project Structure

```text
lxc-helper/
├── main.go            # Entry point & REST API server
├── go.mod             # Go module configuration
├── run.sh             # Helper build-and-run script
├── README.md          # Project documentation (this file)
└── static/            # Static assets for the frontend
    ├── index.html     # Dashboard layout & HTML templates
    ├── style.css      # Dark mode, glassmorphic layout stylesheet
    └── app.js         # Frontend controller & API fetch logic
```

---

## API Reference

The dashboard communicates with the host machine through a simple JSON API:

- `GET  /api/containers`: List all LXC containers (runs `lxc list --format json`).
- `POST /api/containers/start`: Start a container (`{"name": "container-name"}`).
- `POST /api/containers/stop`: Stop a container (`{"name": "container-name"}`).
- `POST /api/containers/delete`: Force-delete a container (`{"name": "container-name"}`).
- `POST /api/containers/clone`: Clone a container (`{"source": "...", "name": "...", "ephemeral": true, "mount": "..."}`).
- `POST /api/containers/create`: Spin up a baseline image (`{"image": "ubuntu|alpine", "name": "...", "ephemeral": true, "mount": "..."}`).
- `GET  /api/browse?path=<absolute-path>`: Traverse subdirectories on the host (returns breadcrumbs, current, parent, and subfolders).
- `GET  /api/host-projects`: Fallback project helper.

---

## Troubleshooting

### `Permission denied` when connecting to LXC
If the backend returns errors like `Permission denied` or `Failed to connect to LXD socket`, ensure your user belongs to the `lxd` user group:
```bash
sudo usermod -aG lxd $USER
newgrp lxd
```

### Baseline Alpine container returns `Command not found` on bash
The UI detects Alpine instances automatically and connection details will show `-- sh` instead of `-- bash`. If you connect manually, avoid typing `bash` as Alpine does not ship with it:
```bash
lxc exec <container-name> -- sh
```
