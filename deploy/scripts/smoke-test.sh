#!/usr/bin/env sh
# Post-deploy smoke test (used by the deploy workflow). Usage: smoke-test.sh https://api.example.com https://app.example.com
set -eu
API=${1:-http://localhost:4013}; WEB=${2:-http://localhost:3013}
curl -fsS "$API/health" >/dev/null && echo "api health ok"
curl -fsS "$API/ready" | grep -q '"database":"up"' && echo "api ready ok"
curl -fsS "$API/api/v1/listings?limit=1" | grep -q '"success":true' && echo "listings ok"
curl -fsS -o /dev/null "$WEB/login" && echo "web ok"
