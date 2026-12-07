# SWAYYSL

An independent, production-oriented AI-powered local marketplace inspired by modern classifieds workflows (buying, selling, real-time chat, moderation), enhanced with a Hindi/English/Hinglish Voice Assistant.

## Current Status: Phase 1 Complete
- **Backend (`backend/`)**: Node.js + Express MVC architecture, MongoDB/Mongoose `User` model, JWT access + refresh token rotation, bcrypt password hashing, Zod validation, NoSQL input sanitization, rate limiting, Helmet, CORS, and role-based routes (`BUYER`, `SELLER`, `ADMIN`).
- **Frontend (`frontend/`)**: React + Vite + TypeScript + Tailwind CSS with panel-based structure (`public`, `seller`, `admin`), React Hook Form + Zod auth pages, Axios 401 refresh interceptor, and protected role dashboards.

## Prerequisites
- Node.js 20+ (verified on v24.13.0)
- MongoDB 8+ (local `mongod` or MongoDB Atlas)

## Environment Setup
1. Backend:
   ```bash
   cd backend
   cp .env.example .env
   # Update MONGO_URI, JWT_SECRET, JWT_REFRESH_SECRET
   ```
2. Frontend:
   ```bash
   cd frontend
   cp .env.example .env
   ```

## Run Locally
```bash
# Terminal 1 - Backend
cd backend
npm install
npm run dev

# Terminal 2 - Frontend
cd frontend
npm install
npm run dev
```

## Run Tests
```bash
# Backend integration tests (uses mongodb-memory-server)
cd backend
npm test

# Frontend TypeScript & Vite production build check
cd frontend
npm run build
```
