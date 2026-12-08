
FROM node:20-alpine

WORKDIR /app

# Install OpenSSL required by Prisma
RUN apk add --no-cache openssl libc6-compat

# Install Node.js dependencies
COPY package*.json ./
RUN npm install

# Generate Prisma client
COPY prisma ./prisma
RUN npx prisma generate

# Copy application source
COPY . .

# Build NestJS application
RUN npm run build

EXPOSE 3001

CMD ["npm", "run", "start:prod"]
