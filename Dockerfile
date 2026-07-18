# Rein — open-source core. Runs TypeScript directly on Node (no build step).
FROM node:24-slim

WORKDIR /app
COPY package.json package-lock.json* ./
COPY packages ./packages
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

# Node >= 23.6 strips TS types natively, so we run the .ts entry directly.
ENTRYPOINT ["node", "packages/cli/src/index.ts"]
CMD ["help"]
