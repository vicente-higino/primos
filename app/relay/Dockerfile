# The relay alone: no screens, no restaurant data, no provider or OpenAI key. Build from app/: docker build -f relay/Dockerfile .
FROM node:26-slim
WORKDIR /relay
ENV NODE_ENV=production CHECKPOINT_DISABLE=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# Prisma's own tools are needed once at each start, to create the tables.
RUN DATABASE_URL=postgresql://none@localhost/none npm ci --include=dev --ignore-scripts && DATABASE_URL=postgresql://none@localhost/none npx prisma generate && chown -R node:node /relay
COPY server ./server
COPY src ./src
COPY shared ./shared
USER node
EXPOSE 35833
CMD ["sh", "-c", "npx prisma migrate deploy && exec node server/messaging/relayServer.ts --live"]
