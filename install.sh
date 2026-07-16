#!/bin/bash
# LXC Helper Installer Script

set -e

# Define directories
BIN_DIR="$HOME/.local/bin"
ICON_DIR="$HOME/.local/share/icons"
APP_DIR="$HOME/.local/share/applications"

echo "============================================="
echo " Installing LXC Ephemeral Helper Application "
echo "============================================="

# 1. Create target directories if they don't exist
echo "Creating user directories..."
mkdir -p "$BIN_DIR"
mkdir -p "$ICON_DIR"
mkdir -p "$APP_DIR"

# 2. Build the binary
echo "Compiling Go binary..."
go build -o "$BIN_DIR/lxc-helper" main.go

# 3. Install the icon
echo "Installing application icon..."
cp lxc-helper.svg "$ICON_DIR/lxc-helper.svg"

# 4. Install the desktop entry
echo "Installing desktop launcher..."
cp lxc-helper.desktop "$APP_DIR/lxc-helper.desktop"

# 5. Make desktop launcher executable and update desktop database
chmod +x "$APP_DIR/lxc-helper.desktop"
if command -v update-desktop-database &> /dev/null; then
    echo "Updating desktop database..."
    update-desktop-database "$APP_DIR"
fi

echo "============================================="
echo "   Installation completed successfully!      "
echo "============================================="
echo "You can now run 'lxc-helper' from your application menu,"
echo "or type 'lxc-helper' in your terminal."
echo ""
echo "Note: If running in terminal for the first time, make sure"
echo "$HOME/.local/bin is in your PATH."
echo "============================================="
