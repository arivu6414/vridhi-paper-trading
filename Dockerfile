FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY server ./server
COPY public ./public
COPY examples ./examples
COPY docs ./docs
COPY README.md ./

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server/index.js"]
