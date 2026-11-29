FROM node:22-slim
WORKDIR /app
COPY package.json ./package.json
RUN npm install --omit=dev
COPY server.mjs ./server.mjs
ENV NODE_ENV=production
EXPOSE 8000
CMD ["npm", "start"]
