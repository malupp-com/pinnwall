FROM node:22-alpine

ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY public ./public

# Create the data directory and hand it to the node user before dropping root.
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

VOLUME /app/data
EXPOSE 3000

# Shell form on purpose: $PORT has to be expanded at runtime.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/login.html" || exit 1

CMD ["node", "server/index.js"]
