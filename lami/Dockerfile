FROM node:24-alpine
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3000
COPY --chown=node:node index.html styles.css app.mjs rules.mjs server.mjs ./
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
