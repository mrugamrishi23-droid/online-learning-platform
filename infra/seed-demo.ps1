$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../apps/api')
npx prisma db push
if ($LASTEXITCODE -ne 0) { throw 'Prisma db push failed' }
npx prisma db seed
if ($LASTEXITCODE -ne 0) { throw 'Prisma seed failed' }
Pop-Location
