#!/bin/bash
# LXC Helper UI runner

# Navigate to script directory
cd "$(dirname "$0")"

echo "Building LXC Helper UI..."
go build -o lxc-helper-server main.go

echo "Starting LXC Helper UI on http://localhost:58090..."
exec ./lxc-helper-server
