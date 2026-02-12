# BetaMind

**AI-Powered Self-Auditing Multi-Outlet Billing & Business Intelligence Software**

High-performance billing and accounting software that records transactions, prevents errors, detects faults in real time, and explains financial discrepancies in simple language.

## Quick Start

```bash
# Install dependencies
npm install
cd backend && npm install && cd ..
cd frontend && npm install && cd ..

# Setup database (SQLite for dev)
cd backend && npx prisma db push && npx prisma generate && cd ..

# Run development servers
npm run dev
```

- **Backend:** http://localhost:3001
- **Frontend:** http://localhost:5173

## Project Structure

```
For_BetaMind/
├── backend/          # Node.js + Express + Prisma API
├── frontend/         # React + Vite + TypeScript
└── README.md
```

## Tech Stack

- **Backend:** Node.js, Express, TypeScript, Prisma, PostgreSQL
- **Frontend:** React, Vite, TypeScript, Tailwind CSS
