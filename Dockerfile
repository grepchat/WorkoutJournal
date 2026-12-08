FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    TRAINING_HOST=0.0.0.0 \
    TRAINING_PORT=3000 \
    TRAINING_DB=/data/training.sqlite

WORKDIR /app
RUN mkdir -p /data && chown node:node /data

COPY server.mjs coach.mjs seed.mjs technique.mjs giga-ca.pem ./
COPY TrainingApp_1.txt Training_app2.txt ./
COPY public/ ./public/

USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
