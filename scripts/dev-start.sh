#!/usr/bin/env bash
set -e

SPRINT0_DIR="/home/johnsmithlyi/edu-platform-sprint0"
WEB_DIR="/home/johnsmithlyi/edu-platform/apps/web"

echo "=== Starting edu-platform local dev ==="

# 1. 启动基础设施 + 所有真实服务（local-dev profile）
cd "$SPRINT0_DIR"
docker-compose --profile local-dev up -d

# 2. 等待 lms-core 健康
echo "Waiting for lms-core..."
for i in $(seq 1 30); do
  if curl -sf http://localhost:18000/health > /dev/null 2>&1; then
    echo "lms-core ready"
    break
  fi
  sleep 2
done

# 3. 更新 web .env.local 指向 Docker 暴露端口
cat > "$WEB_DIR/.env.local" << 'EOF'
API_BASE_URL=http://localhost:18000
COMMUNITY_API_URL=http://localhost:18001
DISCUSSION_API_URL=http://localhost:18002
AI_TUTOR_API_URL=http://localhost:18022
KG_API_URL=http://localhost:18020
PLATFORM_API_URL=http://localhost:18000
INTERNAL_SERVICE_TOKEN=sprint0-internal-2026
LMS_INTERNAL_URL=http://localhost:18000
EOF

# 4. 启动 Next.js dev server
echo "Starting web dev server..."
cd "$WEB_DIR"
npm run dev -- --port 3000 &
echo "Web: http://localhost:3000"

echo "=== All services started ==="
echo "lms-core:    http://localhost:18000"
echo "community:   http://localhost:18001"
echo "discussion:  http://localhost:18002"
echo "ai-tutor:    http://localhost:18022"
echo "lightrag:    http://localhost:18020"
echo "web:         http://localhost:3000"
