#!/bin/sh
set -eu
cd "$(dirname "$0")/../apps/api"
npx prisma db push
npx prisma db seed
