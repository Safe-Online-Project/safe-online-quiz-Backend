FROM node:20-alpine

WORKDIR /app/backend
COPY --chown=node:node backend/package*.json ./
USER node
RUN npm ci --omit=dev
COPY --chown=node:node backend/ ./

WORKDIR /app
COPY --chown=node:node frontend/ ./frontend/

WORKDIR /app/backend
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "start"]