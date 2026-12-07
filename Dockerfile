FROM node:latest
WORKDIR /app
COPY package.json package-lock.json ./
COPY server.js ./
RUN chmod -R 777 /app
USER node
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
