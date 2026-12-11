FROM node:22-alpine

WORKDIR /app

COPY . .

RUN mkdir -p /data /app/releases

ENV DATA_DIR=/data

EXPOSE 3000

CMD ["node", "cloud-server.js"]
