FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NODE_NO_WARNINGS=1 BIGCAL_DATA=/data BIGCAL_PORT=8377 BIGCAL_INGRESS_PORT=8378
# The address on this machine that only Home Assistant and its apps can reach.
ENV BIGCAL_INGRESS_HOST=172.30.32.1
# The only thing fetched is the drawing library, which has a build for each kind of processor.
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY app/ ./
EXPOSE 8377 8378
# Home Assistant reads these.
ARG BUILD_VERSION=dev
LABEL io.hass.version="$BUILD_VERSION" io.hass.type="app" io.hass.arch="aarch64|amd64"
CMD ["node", "main.js"]
