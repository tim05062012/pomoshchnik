FROM node:24-alpine
WORKDIR /app
COPY server.mjs package.json ./
ENV PORT=47900
ENV DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 47900
CMD ["node", "server.mjs"]
