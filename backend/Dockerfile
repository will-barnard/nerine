FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
# npm install, not npm ci: Beachhead builds must tolerate a lockfile that lags package.json.
RUN npm install --omit=dev --no-audit --no-fund
COPY . .
EXPOSE 3001
USER node
CMD ["node", "src/index.js"]
