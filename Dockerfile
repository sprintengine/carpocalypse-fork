FROM node:26-alpine AS build
WORKDIR /game
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:26-alpine
WORKDIR /game
COPY --from=build /game/dist dist
COPY --from=build /game/dist-server dist-server
ENV HOST=0.0.0.0 PORT=8080
EXPOSE 8080
USER node
CMD ["node", "dist-server/main.js"]
