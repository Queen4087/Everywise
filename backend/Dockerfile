FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache openssl font-noto-ethiopic

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN npm run build

RUN mkdir -p /app/.uploads

EXPOSE 3000

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/main.js"]
