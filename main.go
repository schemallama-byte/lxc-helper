package main

import (
	"bytes"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

//go:embed static/*
var staticEmbed embed.FS

type ContainerActionReq struct {
	Name string `json:"name"`
}

type CloneReq struct {
	Source            string   `json:"source"`
	Name              string   `json:"name"`
	Ephemeral         bool     `json:"ephemeral"`
	Mount             string   `json:"mount"`
	User              string   `json:"user"`
	BootstrapPackages []string `json:"bootstrapPackages"`
}

type CreateReq struct {
	Image             string   `json:"image"`
	Name              string   `json:"name"`
	Ephemeral         bool     `json:"ephemeral"`
	Mount             string   `json:"mount"`
	User              string   `json:"user"`
	BootstrapPackages []string `json:"bootstrapPackages"`
}

type BrowseResponse struct {
	CurrentPath string   `json:"currentPath"`
	ParentPath  string   `json:"parentPath"`
	Directories []string `json:"directories"`
}

func isPortOpen(port string) bool {
	conn, err := net.DialTimeout("tcp", "127.0.0.1:"+port, 200*time.Millisecond)
	if err != nil {
		return false
	}
	conn.Close()
	return true
}

func launchBrowser(url string) error {
	browsers := []struct {
		name string
		args []string
	}{
		{"google-chrome", []string{"--app=" + url}},
		{"chromium-browser", []string{"--app=" + url}},
		{"chromium", []string{"--app=" + url}},
		{"brave-browser", []string{"--app=" + url}},
		{"brave", []string{"--app=" + url}},
		{"microsoft-edge", []string{"--app=" + url}},
		{"firefox", []string{"--new-window", url}},
	}

	var cmd *exec.Cmd
	var chosenBrowser string
	for _, b := range browsers {
		path, err := exec.LookPath(b.name)
		if err == nil {
			cmd = exec.Command(path, b.args...)
			chosenBrowser = b.name
			break
		}
	}

	if cmd == nil {
		path, err := exec.LookPath("xdg-open")
		if err == nil {
			cmd = exec.Command(path, url)
			chosenBrowser = "xdg-open"
		} else {
			return fmt.Errorf("no browser launcher found")
		}
	}

	log.Printf("Launching standalone UI using %s...", chosenBrowser)
	startTime := time.Now()
	err := cmd.Run()
	
	// If the browser window blocks (e.g. Chrome app mode), keep running.
	// If it returns immediately (e.g. delegated to existing instance, or xdg-open),
	// we fall through to the signal block to keep the server alive.
	if err == nil && time.Since(startTime) > 2*time.Second {
		log.Println("Browser window closed. Exiting.")
		return nil
	}

	if err != nil {
		log.Printf("Browser launch returned or failed: %v", err)
	}

	// Keep server alive if the browser call was delegated or exited immediately
	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)
	log.Println("LXC Helper dashboard is running in the background. Press Ctrl+C to exit.")
	<-sigChan
	return nil
}

func main() {
	serverOnly := flag.Bool("server-only", false, "Run in background as HTTP server only, do not launch UI window")
	port := flag.String("port", "58090", "Port to run the dashboard server on")
	flag.Parse()

	// Serve API endpoints
	http.HandleFunc("/api/containers", handleListContainers)
	http.HandleFunc("/api/containers/start", handleStartContainer)
	http.HandleFunc("/api/containers/stop", handleStopContainer)
	http.HandleFunc("/api/containers/delete", handleDeleteContainer)
	http.HandleFunc("/api/containers/clone", handleCloneContainer)
	http.HandleFunc("/api/containers/create", handleCreateContainer)
	http.HandleFunc("/api/containers/purge", handlePurgeContainers)
	http.HandleFunc("/api/containers/exec", handleExecContainer)
	http.HandleFunc("/api/host-projects", handleListProjects)
	http.HandleFunc("/api/browse", handleBrowseDirectories)
	http.HandleFunc("/api/images", handleListImages)

	// Set up embedded file server for static files
	subFS, err := fs.Sub(staticEmbed, "static")
	if err != nil {
		log.Fatalf("Failed to initialize embedded static directory: %v", err)
	}
	fsServer := http.FileServer(http.FS(subFS))
	http.Handle("/static/", http.StripPrefix("/static/", fsServer))

	// Serve index.html at root
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		indexBytes, err := staticEmbed.ReadFile("static/index.html")
		if err != nil {
			http.Error(w, "Index page not found", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(indexBytes)
	})

	url := "http://localhost:" + *port

	// If server-only flag is set, just start the server and run synchronously
	if *serverOnly {
		log.Printf("LXC Helper UI running in server-only mode on %s\n", url)
		if err := http.ListenAndServe(":"+*port, nil); err != nil {
			log.Fatalf("Server failed to start: %v", err)
		}
		return
	}

	// Check if server is already running
	if isPortOpen(*port) {
		log.Printf("LXC Helper server is already running on %s. Launching browser...", url)
		if err := launchBrowser(url); err != nil {
			log.Fatalf("Failed to launch browser: %v", err)
		}
		return
	}

	// Start server in background
	go func() {
		log.Printf("LXC Helper UI running on %s\n", url)
		if err := http.ListenAndServe(":"+*port, nil); err != nil {
			log.Fatalf("Server failed to start: %v", err)
		}
	}()

	// Give server a moment to boot
	time.Sleep(150 * time.Millisecond)

	// Launch local browser window
	if err := launchBrowser(url); err != nil {
		log.Fatalf("Failed to launch UI: %v", err)
	}
}

// Executes an lxc command and returns the combined output
func runLXC(args ...string) ([]byte, error) {
	cmd := exec.Command("lxc", args...)
	return cmd.CombinedOutput()
}

func handleListContainers(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	output, err := runLXC("list", "--format", "json")
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to list containers: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	var containers []map[string]interface{}
	if err := json.Unmarshal(output, &containers); err == nil {
		platform := "lxd"
		if _, err := os.Stat("/var/snap/lxd/common/lxd"); err == nil {
			platform = "snap-lxd"
		} else if _, err := os.Stat("/var/lib/incus"); err == nil {
			platform = "incus"
		}

		for _, c := range containers {
			name, _ := c["name"].(string)
			pool := "default"
			if devices, ok := c["expanded_devices"].(map[string]interface{}); ok {
				if root, ok := devices["root"].(map[string]interface{}); ok {
					if p, ok := root["pool"].(string); ok {
						pool = p
					}
				}
			}

			var hostPath string
			switch platform {
			case "snap-lxd":
				hostPath = fmt.Sprintf("/var/snap/lxd/common/mntns/var/snap/lxd/common/lxd/storage-pools/%s/containers/%s/rootfs", pool, name)
			case "incus":
				hostPath = fmt.Sprintf("/var/lib/incus/storage-pools/%s/containers/%s/rootfs", pool, name)
			default: // standard lxd
				hostPath = fmt.Sprintf("/var/lib/lxd/storage-pools/%s/containers/%s/rootfs", pool, name)
			}
			c["host_rootfs_path"] = hostPath
		}

		if newOutput, err := json.Marshal(containers); err == nil {
			output = newOutput
		}
	}

	w.Header().Set("Content-Type", "application/json")
	w.Write(output)
}

func handleStartContainer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req ContainerActionReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	output, err := runLXC("start", req.Name)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to start container: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "success", "message": "Container started"})
}

func handleStopContainer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req ContainerActionReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	output, err := runLXC("stop", req.Name, "--force")
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to stop container: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "success", "message": "Container stopped"})
}

func handleDeleteContainer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req ContainerActionReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	output, err := runLXC("delete", req.Name, "--force")
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to delete container: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "success", "message": "Container deleted"})
}

func provisionUser(containerName string, username string, isAlpine bool) error {
	if username == "" || username == "root" {
		return nil
	}

	log.Printf("Provisioning passwordless sudo user '%s' in container '%s'...", username, containerName)

	if isAlpine {
		// 1. Install sudo
		output, err := runLXC("exec", containerName, "--", "apk", "add", "--no-cache", "sudo")
		if err != nil {
			return fmt.Errorf("failed to install sudo in Alpine: %v, output: %s", err, string(output))
		}
		// 2. Create user
		output, err = runLXC("exec", containerName, "--", "adduser", "-D", "-s", "/bin/sh", username)
		if err != nil {
			log.Printf("Notice: adduser command warning: %v, output: %s", err, string(output))
		}
		// 3. Add to wheel group
		runLXC("exec", containerName, "--", "addgroup", username, "wheel")
	} else {
		// Ubuntu/Debian
		// 1. Ensure sudo is installed
		runLXC("exec", containerName, "--", "apt-get", "update")
		runLXC("exec", containerName, "--", "apt-get", "install", "-y", "sudo")
		// 2. Create user: useradd -m -s /bin/bash <username>
		output, err := runLXC("exec", containerName, "--", "useradd", "-m", "-s", "/bin/bash", username)
		if err != nil {
			log.Printf("Notice: useradd command warning: %v, output: %s", err, string(output))
		}
		// 3. Add to sudo group
		runLXC("exec", containerName, "--", "usermod", "-aG", "sudo", username)
	}

	// 4. Configure passwordless sudo rule
	sudoersFile := "/etc/sudoers.d/90-passwordless-" + username
	sudoRule := fmt.Sprintf("%s ALL=(ALL) NOPASSWD:ALL", username)
	
	// Write rule inside container
	output, err := runLXC("exec", containerName, "--", "bash", "-c", fmt.Sprintf("echo '%s' > %s && chmod 0440 %s", sudoRule, sudoersFile, sudoersFile))
	if err != nil {
		output, err = runLXC("exec", containerName, "--", "sh", "-c", fmt.Sprintf("echo '%s' > %s && chmod 0440 %s", sudoRule, sudoersFile, sudoersFile))
		if err != nil {
			return fmt.Errorf("failed to write sudoers rule: %v, output: %s", err, string(output))
		}
	}

	return nil
}

func setupMount(name string, mountDir string, user string) error {
	if mountDir == "" {
		return nil
	}

	// Default container path based on user
	containerPath := "/home/" + user + "/workspace"
	if user == "root" {
		containerPath = "/root/workspace"
	}

	// Create workspace dir inside container
	output, err := runLXC("exec", name, "--", "mkdir", "-p", containerPath)
	if err != nil {
		return fmt.Errorf("failed to create directory in container: %v, output: %s", err, string(output))
	}

	// If not root, chown the folder
	if user != "root" {
		output, err = runLXC("exec", name, "--", "chown", "-R", user+":"+user, containerPath)
		if err != nil {
			return fmt.Errorf("failed to chown directory in container: %v, output: %s", err, string(output))
		}
	}

	// Add the device with shift=true
	output, err = runLXC("config", "device", "add", name, "workspace", "disk", "source="+mountDir, "path="+containerPath, "shift=true")
	if err != nil {
		return fmt.Errorf("failed to add mount device: %v, output: %s", err, string(output))
	}

	return nil
}

func handleCloneContainer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req CloneReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Source == "" || req.Name == "" {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	// Try to get username from source container metadata
	user := ""
	if userBytes, err := runLXC("config", "get", req.Source, "user.username"); err == nil {
		user = string(bytes.TrimSpace(userBytes))
	}
	if user == "" {
		isAlpine := req.Source == "jumpbox" || (len(req.Source) >= 6 && req.Source[:6] == "alpine")
		if isAlpine {
			user = "alpine"
		} else {
			user = "ubuntu"
		}
	}

	args := []string{"copy", req.Source, req.Name}
	if req.Ephemeral {
		args = append(args, "--ephemeral")
	}

	output, err := runLXC(args...)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to clone container: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	// Set custom user metadata so the UI remembers the connection username
	runLXC("config", "set", req.Name, "user.username", user)
	if len(req.BootstrapPackages) > 0 {
		runLXC("config", "set", req.Name, "user.bootstrap", strings.Join(req.BootstrapPackages, ","))
	}

	// Start the container
	output, err = runLXC("start", req.Name)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to start container after clone: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	// Wait a moment for container init
	time.Sleep(1 * time.Second)

	// Optionally provision the user if specified
	if user != "root" {
		isAlpine := req.Source == "jumpbox" || len(req.Source) >= 6 && req.Source[:6] == "alpine"
		if err := provisionUser(req.Name, user, isAlpine); err != nil {
			log.Printf("Warning: failed to provision user %s: %v", user, err)
		}
	}

	// Configure mount if specified
	if req.Mount != "" {
		if err := setupMount(req.Name, req.Mount, user); err != nil {
			http.Error(w, fmt.Sprintf("Failed to setup mount: %v", err), http.StatusInternalServerError)
			return
		}
	}

	// Bootstrap packages if specified
	isAlpine := req.Source == "jumpbox" || (len(req.Source) >= 6 && req.Source[:6] == "alpine")
	if err := bootstrapContainer(req.Name, req.BootstrapPackages, isAlpine); err != nil {
		log.Printf("Warning: failed to bootstrap packages for container %s: %v", req.Name, err)
	}

	// Write AI Agents README to workspace
	if err := writeWorkspaceReadme(req.Name, user); err != nil {
		log.Printf("Warning: failed to write workspace README for container %s: %v", req.Name, err)
	}

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "success", "message": fmt.Sprintf("Container %s cloned and started", req.Name)})
}

func handleCreateContainer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req CreateReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Image == "" || req.Name == "" {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	user := "ubuntu"
	if req.Image == "alpine" {
		user = "alpine"
	}

	imageRef := ""
	switch req.Image {
	case "ubuntu":
		imageRef = "ubuntu:24.04"
	case "alpine":
		imageRef = "images:alpine/edge"
	default:
		// Accept arbitrary image references directly (e.g. images:debian/12)
		imageRef = req.Image
		lowerRef := strings.ToLower(req.Image)
		if strings.Contains(lowerRef, "alpine") {
			user = "alpine"
		} else if strings.Contains(lowerRef, "debian") {
			user = "debian"
		} else if strings.Contains(lowerRef, "ubuntu") {
			user = "ubuntu"
		} else {
			user = "ubuntu" // fallback
		}
	}

	args := []string{"init", imageRef, req.Name}
	if req.Ephemeral {
		args = append(args, "--ephemeral")
	}

	output, err := runLXC(args...)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to initialize container: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	// Set custom user metadata so the UI remembers the connection username
	runLXC("config", "set", req.Name, "user.username", user)
	if len(req.BootstrapPackages) > 0 {
		runLXC("config", "set", req.Name, "user.bootstrap", strings.Join(req.BootstrapPackages, ","))
	}

	// Start the container
	output, err = runLXC("start", req.Name)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to start container: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	// Wait a moment for container init
	time.Sleep(1 * time.Second)

	// Provision passwordless sudo user
	isAlpine := req.Image == "alpine" || strings.Contains(strings.ToLower(req.Image), "alpine")
	if user != "root" {
		if err := provisionUser(req.Name, user, isAlpine); err != nil {
			http.Error(w, fmt.Sprintf("Failed to provision user %s: %v", user, err), http.StatusInternalServerError)
			return
		}
	}

	// Configure mount if specified
	if req.Mount != "" {
		if err := setupMount(req.Name, req.Mount, user); err != nil {
			http.Error(w, fmt.Sprintf("Failed to setup mount: %v", err), http.StatusInternalServerError)
			return
		}
	}

	// Bootstrap packages if specified
	if err := bootstrapContainer(req.Name, req.BootstrapPackages, isAlpine); err != nil {
		log.Printf("Warning: failed to bootstrap packages for container %s: %v", req.Name, err)
	}

	// Write AI Agents README to workspace
	if err := writeWorkspaceReadme(req.Name, user); err != nil {
		log.Printf("Warning: failed to write workspace README for container %s: %v", req.Name, err)
	}

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "success", "message": fmt.Sprintf("Container %s created from %s and started", req.Name, imageRef)})
}

func handleListProjects(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	homeDir, err := os.UserHomeDir()
	if err != nil {
		homeDir = "/home/user"
	}
	projectsDir := filepath.Join(homeDir, "Projects")
	entries, err := os.ReadDir(projectsDir)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to read projects: %v", err), http.StatusInternalServerError)
		return
	}

	dirs := []string{}
	for _, entry := range entries {
		if entry.IsDir() {
			dirs = append(dirs, entry.Name())
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(dirs)
}

func handleBrowseDirectories(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	pathQuery := r.URL.Query().Get("path")
	if pathQuery == "" {
		var err error
		pathQuery, err = os.UserHomeDir()
		if err != nil {
			pathQuery = "/"
		}
	}

	absPath, err := filepath.Abs(pathQuery)
	if err != nil {
		http.Error(w, fmt.Sprintf("Invalid path: %v", err), http.StatusBadRequest)
		return
	}

	entries, err := os.ReadDir(absPath)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to read directory: %v", err), http.StatusInternalServerError)
		return
	}

	parentPath := filepath.Dir(absPath)
	if parentPath == absPath {
		parentPath = ""
	}

	dirs := []string{}
	for _, entry := range entries {
		if entry.IsDir() {
			name := entry.Name()
			if len(name) > 0 && name[0] == '.' {
				continue
			}
			dirs = append(dirs, name)
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(BrowseResponse{
		CurrentPath: absPath,
		ParentPath:  parentPath,
		Directories: dirs,
	})
}

func handleListImages(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	remote := r.URL.Query().Get("remote")
	query := r.URL.Query().Get("query")

	args := []string{"image", "list"}
	if remote != "" {
		if query != "" {
			args = append(args, remote, query)
		} else {
			args = append(args, remote)
		}
	} else if query != "" {
		args = append(args, query)
	}
	args = append(args, "--format", "json")

	output, err := runLXC(args...)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to list images: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Write(output)
}

func handlePurgeContainers(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// Get list of containers
	output, err := runLXC("list", "--format", "json")
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to list containers for purging: %v\nOutput: %s", err, string(output)), http.StatusInternalServerError)
		return
	}

	var containers []struct {
		Name      string `json:"name"`
		Ephemeral bool   `json:"ephemeral"`
	}

	if err := json.Unmarshal(output, &containers); err != nil {
		http.Error(w, fmt.Sprintf("Failed to parse container list: %v", err), http.StatusInternalServerError)
		return
	}

	purgedCount := 0
	for _, c := range containers {
		if c.Ephemeral {
			log.Printf("Purging ephemeral container: %s", c.Name)
			// Force stop and delete
			runLXC("stop", c.Name, "--force")
			runLXC("delete", c.Name, "--force")
			purgedCount++
		}
	}

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":  "success",
		"message": fmt.Sprintf("Purged %d ephemeral container(s)", purgedCount),
	})
}

func handleExecContainer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		Name    string `json:"name"`
		Command string `json:"command"`
		User    string `json:"user"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" || req.Command == "" {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	user := req.User
	if user == "" {
		user = "root"
	}

	var args []string
	if user == "root" {
		args = []string{"exec", req.Name, "--", "sh", "-c", req.Command}
	} else {
		args = []string{"exec", req.Name, "--", "su", "-", user, "-c", req.Command}
	}

	output, err := runLXC(args...)
	// Ignore err here since commands returning non-zero exit codes (like failing tests or invalid syntax)
	// will return error from exec.Cmd.Run but still populate stdout/stderr which we want the user to see.
	_ = err

	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Write(output)
}

func waitForNetwork(containerName string) error {
	log.Printf("Waiting for network to be ready in container '%s'...", containerName)
	for i := 0; i < 15; i++ {
		_, err := runLXC("exec", containerName, "--", "sh", "-c", "ping -c 1 -W 1 8.8.8.8 || ping -c 1 -W 1 1.1.1.1 || wget -q --spider --no-check-certificate https://github.com || curl -s -k -I https://github.com")
		if err == nil {
			log.Printf("Network is ready inside container '%s'.", containerName)
			return nil
		}
		time.Sleep(1 * time.Second)
	}
	return fmt.Errorf("timeout waiting for network inside container")
}

func bootstrapContainer(containerName string, packages []string, isAlpine bool) error {
	if len(packages) == 0 {
		return nil
	}

	// Wait for container network to be fully online before attempting package installation
	if err := waitForNetwork(containerName); err != nil {
		log.Printf("Warning: network check failed for container %s: %v. Bootstrapping might fail.", containerName, err)
	}

	log.Printf("Bootstrapping packages %v in container '%s'...", packages, containerName)

	var installCmd []string
	if isAlpine {
		installCmd = []string{"exec", containerName, "--", "apk", "add", "--no-cache"}
		for _, pkg := range packages {
			switch pkg {
			case "git":
				installCmd = append(installCmd, "git")
			case "python":
				installCmd = append(installCmd, "python3", "py3-pip")
			case "node":
				installCmd = append(installCmd, "nodejs", "npm")
			case "go":
				installCmd = append(installCmd, "go")
			case "curl":
				installCmd = append(installCmd, "curl")
			case "docker":
				installCmd = append(installCmd, "docker")
			case "build-tools":
				installCmd = append(installCmd, "build-base")
			}
		}
	} else {
		// Ubuntu/Debian
		runLXC("exec", containerName, "--", "apt-get", "update")
		installCmd = []string{"exec", containerName, "--", "apt-get", "install", "-y"}
		for _, pkg := range packages {
			switch pkg {
			case "git":
				installCmd = append(installCmd, "git")
			case "python":
				installCmd = append(installCmd, "python3", "python3-pip", "python3-venv")
			case "node":
				installCmd = append(installCmd, "nodejs", "npm")
			case "go":
				installCmd = append(installCmd, "golang")
			case "curl":
				installCmd = append(installCmd, "curl")
			case "docker":
				installCmd = append(installCmd, "docker.io")
			case "build-tools":
				installCmd = append(installCmd, "build-essential")
			}
		}
	}

	if len(installCmd) > 5 {
		output, err := runLXC(installCmd...)
		if err != nil {
			return fmt.Errorf("failed to bootstrap packages: %v, output: %s", err, string(output))
		}
	}

	// Add user to docker group if docker was installed
	if contains(packages, "docker") {
		var user string
		userBytes, err := runLXC("config", "get", containerName, "user.username")
		if err == nil {
			user = strings.TrimSpace(string(userBytes))
		}
		if user != "" && user != "root" {
			if isAlpine {
				runLXC("exec", containerName, "--", "addgroup", user, "docker")
			} else {
				runLXC("exec", containerName, "--", "usermod", "-aG", "docker", user)
			}
		}
	}

	return nil
}

func contains(slice []string, val string) bool {
	for _, item := range slice {
		if item == val {
			return true
		}
	}
	return false
}

func writeWorkspaceReadme(containerName string, user string) error {
	// Create workspace dir inside container (if it doesn't exist)
	containerPath := "/home/" + user + "/workspace"
	if user == "root" {
		containerPath = "/root/workspace"
	}

	_, _ = runLXC("exec", containerName, "--", "mkdir", "-p", containerPath)
	if user != "root" {
		_, _ = runLXC("exec", containerName, "--", "chown", "-R", user+":"+user, containerPath)
	}

	readmeContainerPath := containerPath + "/README-AI-Agents.md"

	// Check if it already exists
	checkCmd := fmt.Sprintf("[ -f %s ]", readmeContainerPath)
	_, err := runLXC("exec", containerName, "--", "sh", "-c", checkCmd)
	if err == nil {
		// File already exists, don't overwrite it
		return nil
	}

	// Create temp file on host
	tmpFile, err := os.CreateTemp("", "readme-*.md")
	if err != nil {
		return err
	}
	defer os.Remove(tmpFile.Name())
	defer tmpFile.Close()

	// README content
	content := `# AI Coding Agents

Welcome to your LXC Developer Sandbox! 

Here are the installation commands for the coding agents you can run inside this container:

## 1. Hermes Agent
An autonomous agent designed by Nous Research.
` + "```bash" + `
curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash
` + "```" + `

## 2. OMP Agent
An open-source multi-processing agent environment.
` + "```bash" + `
curl -fsSL https://omp.sh/install | sh
` + "```" + `

## 3. OpenCode Agent
An AI coding assistant for developers.
` + "```bash" + `
curl -fsSL https://opencode.ai/install | bash
` + "```" + `

---
*Note: Make sure your container has internet access before running these installers.*
`
	if _, err := tmpFile.WriteString(content); err != nil {
		return err
	}

	// Push file to container
	target := fmt.Sprintf("%s/%s", containerName, readmeContainerPath)
	output, err := runLXC("file", "push", tmpFile.Name(), target)
	if err != nil {
		return fmt.Errorf("failed to push README: %v, output: %s", err, string(output))
	}

	// Ensure permissions and ownership are correct
	if user != "root" {
		runLXC("exec", containerName, "--", "chown", user+":"+user, readmeContainerPath)
	}

	// Ensure common agent binary paths are added to shell profiles
	log.Printf("Configuring profile paths in container '%s'...", containerName)
	pathCmd := `export PATH="$HOME/.local/bin:$HOME/.hermes/bin:$HOME/.omp/bin:$HOME/.opencode/bin:/usr/local/bin:$PATH"`
	if user != "root" {
		runLXC("exec", containerName, "--", "sh", "-c", fmt.Sprintf("echo '%s' >> /home/%s/.profile && echo '%s' >> /home/%s/.bashrc", pathCmd, user, pathCmd, user))
		runLXC("exec", containerName, "--", "chown", user+":"+user, fmt.Sprintf("/home/%s/.profile", user), fmt.Sprintf("/home/%s/.bashrc", user))
	}
	runLXC("exec", containerName, "--", "sh", "-c", fmt.Sprintf("echo '%s' >> /root/.profile && echo '%s' >> /root/.bashrc", pathCmd, pathCmd))

	return nil
}
