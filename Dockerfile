FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# Outils de compilation au cas où better-sqlite3 n'a pas de binaire précompilé
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV DATA_DIR=/data PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
