FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/scoring-engine/package.json packages/scoring-engine/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY packages/scoring-engine packages/scoring-engine
COPY apps/api apps/api
RUN npm run build --workspace=@criccampus/scoring-engine && cd apps/api && npx prisma generate && npx nest build

FROM node:22-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo /repo
WORKDIR /repo/apps/api
EXPOSE 4000
# apply migrations, then start (seed manually: docker compose exec api node dist/seed/seed.js)
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
