FROM node:20-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci --legacy-peer-deps

COPY . .

CMD ["node", "-e", "require('./rag.js'); console.log('SimpleRAG is ready')"]
